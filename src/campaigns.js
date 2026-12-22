// محرك الحملات الجماعية: بناء المستلمين مع منع التكرار، إرسال تجريبي،
// جدولة، إرسال بمعدل منظم، إيقاف تلقائي عند ارتفاع نسبة الفشل، وإعادة استهداف.

const db = require('./db');
const wa = require('./whatsapp');
const { normalizePhone, isValidE164 } = require('./number');
const { MessageQueue } = require('./queue');

const queue = new MessageQueue({
  msgPerMinute: Number(process.env.MSG_PER_MINUTE || 60),
  onError: (task, err) => console.error('[campaign] send error', task.campaignId, err.message)
});

// بناء شرائح جهات الاتصال ديناميكياً من فلتر
async function querySegment(segment) {
  segment = segment || {};
  const where = ['opt_in_status <> "opted_out"'];
  const params = {};
  if (Array.isArray(segment.tags) && segment.tags.length) {
    // مطابقة وسوم داخل JSON (تبسيط: أول وسم موجود)
    where.push('JSON_CONTAINS(tags, :tag)');
    params.tag = JSON.stringify(segment.tags[0]);
  }
  if (segment.onlyValid !== false) where.push('phone LIKE "+%"');
  return db.query('SELECT * FROM contacts WHERE ' + where.join(' AND '), params);
}

// إنشاء حملة وبناء المستلمين (يستبعد Opt-out وغير الصالح والرقم المكرر في نفس الحملة)
async function createCampaign({ name, templateId, segmentFilter, scheduledAt, msgPerMinute, autoStopFailRate, createdBy }) {
  const campaignId = await db.insert(
    `INSERT INTO campaigns (name, template_id, segment_filter, status, scheduled_at, msg_per_minute, auto_stop_fail_rate, created_by)
     VALUES (:name, :tpl, :seg, :status, :sched, :rate, :stop, :by)`,
    {
      name, tpl: templateId || null, seg: JSON.stringify(segmentFilter || {}),
      status: scheduledAt ? 'scheduled' : 'draft',
      sched: scheduledAt || null,
      rate: msgPerMinute || Number(process.env.MSG_PER_MINUTE || 60),
      stop: autoStopFailRate == null ? Number(process.env.AUTO_STOP_FAIL_RATE || 0.15) : autoStopFailRate,
      by: createdBy || null
    }
  );

  const contacts = await querySegment(segmentFilter);
  let count = 0;
  for (const c of contacts) {
    if (!isValidE164(c.phone)) continue;
    const key = `${campaignId}:${c.id}`;
    // UNIQUE (campaign_id, contact_id) + UNIQUE idempotency_key يمنعان التكرار عند إعادة التشغيل
    try {
      await db.insert(
        'INSERT INTO campaign_recipients (campaign_id, contact_id, status, idempotency_key) VALUES (:c, :cid, "pending", :key)',
        { c: campaignId, cid: c.id, key }
      );
      count++;
    } catch (e) {
      if (!String(e.message).includes('Duplicate')) throw e;
    }
  }
  await db.query('UPDATE campaigns SET recipients_count=:n WHERE id=:id', { n: count, id: campaignId });
  return { id: campaignId, recipients_count: count };
}

// إرسال رسالة تجريبية لرقم معيّن (عرض العينة قبل الإطلاق)
async function testSend(campaignId, testPhoneRaw) {
  const phone = normalizePhone(testPhoneRaw);
  if (!phone) throw new Error('رقم تجريبي غير صالح (E.164)');
  const camp = await db.getOne('SELECT * FROM campaigns WHERE id = :id', { id: campaignId });
  const tpl = camp.template_id ? await db.getOne('SELECT * FROM templates WHERE id = :id', { id: camp.template_id }) : null;
  if (!tpl) throw new Error('لا يوجد قالب معتمد مرتبط بالحملة');
  return wa.sendTemplate(phone, tpl.name, tpl.language, []);
}

function buildTemplateComponents(template, contact) {
  // القالب يحوي متغيرات {{1}}..{{n}}؛ نملأها من بيانات العميل (الاسم أولاً)
  const n = Number(template.variables || 0);
  const params = [];
  if (n > 0) {
    for (let i = 1; i <= n; i++) {
      params.push({ type: 'text', text: i === 1 ? (contact.name || 'عميلنا') : '' });
    }
  }
  return params.length ? [{ type: 'body', parameters: params }] : [];
}

async function enqueueCampaign(camp) {
  const tpl = camp.template_id ? await db.getOne('SELECT * FROM templates WHERE id = :id', { id: camp.template_id }) : null;
  const recipients = await db.query(
    'SELECT r.*, c.name, c.phone FROM campaign_recipients r JOIN contacts c ON c.id = r.contact_id WHERE r.campaign_id = :id AND r.status = "pending"',
    { id: camp.id }
  );
  for (const r of recipients) {
    if (!isValidE164(r.phone)) {
      await db.query('UPDATE campaign_recipients SET status="skipped", fail_reason="رقم غير صالح" WHERE id=:id', { id: r.id });
      continue;
    }
    queue.enqueue({
      key: r.idempotency_key,
      campaignId: camp.id,
      handler: async () => {
        await db.query('UPDATE campaign_recipients SET status="queued" WHERE id=:id', { id: r.id });
        if (!tpl) throw new Error('لا قالب');
        const comp = buildTemplateComponents(tpl, r);
        const sent = await wa.sendTemplate(r.phone, tpl.name, tpl.language, comp);
        const wamid = sent?.messages?.[0]?.id || null;
        await db.query('UPDATE campaign_recipients SET status="sent", sent_at=NOW() WHERE id=:id', { id: r.id });
        await db.query('UPDATE campaigns SET sent_count=sent_count+1 WHERE id=:id', { id: camp.id });
        await db.query('UPDATE contacts SET last_interaction_at=NOW() WHERE id=:id', { id: r.contact_id });
        // ارتباط الرسالة بالحملة عبر idempotency_key = wamid لربط التحديثات
        await db.query(
          'INSERT INTO messages (conversation_id, direction, type, content, meta_message_id, status) VALUES (:cv, "out", "template", :content, :meta, "sent")',
          { cv: null, content: tpl.name, meta: wamid }
        ).catch(() => {});
        return wamid;
      }
    });
  }
}

async function runCampaign(campaignId) {
  const camp = await db.getOne('SELECT * FROM campaigns WHERE id = :id', { id: campaignId });
  if (!camp || (camp.status !== 'running' && camp.status !== 'scheduled')) return;
  await db.query('UPDATE campaigns SET status="running" WHERE id=:id', { id: campaignId });
  await enqueueCampaign(camp);
}

async function startCampaign(campaignId) {
  const camp = await db.getOne('SELECT * FROM campaigns WHERE id = :id', { id: campaignId });
  if (!camp) throw new Error('حملة غير موجودة');
  if (camp.status === 'running') return { ok: true, message: 'تعمل بالفعل' };
  await db.insert('INSERT INTO audit_logs (action, detail) VALUES (:a, :d)', {
    a: 'campaign.start', d: JSON.stringify({ campaignId, name: camp.name })
  });
  await runCampaign(campaignId);
  return { ok: true };
}

async function pauseCampaign(campaignId) {
  queue.pause();
  await db.query('UPDATE campaigns SET status="paused" WHERE id=:id', { id: campaignId });
  return { ok: true };
}

async function resumeCampaign(campaignId) {
  queue.resume();
  await runCampaign(campaignId);
  return { ok: true };
}

async function cancelCampaign(campaignId) {
  await db.query('UPDATE campaigns SET status="cancelled" WHERE id=:id', { id: campaignId });
  return { ok: true };
}

// إعادة استهداف من لم يردّوا (حالة sent/delivered/read)
async function retargetNonResponders(campaignId) {
  await db.query(
    'UPDATE campaign_recipients SET status="pending", attempt_count=attempt_count+1 WHERE campaign_id=:id AND status IN ("sent","delivered","read")',
    { id: campaignId }
  );
  await runCampaign(campaignId);
  return { ok: true };
}

// فحص سقف الفشل وإيقاف الحملة تلقائياً
async function checkAutoStop(campaignId) {
  const c = await db.getOne('SELECT * FROM campaigns WHERE id = :id', { id: campaignId });
  if (!c || c.status !== 'running') return;
  const done = c.sent_count + c.failed_count;
  if (done >= 10) {
    const rate = done ? c.failed_count / done : 0;
    if (rate >= Number(c.auto_stop_fail_rate || 0.15)) {
      queue.pause();
      await db.query('UPDATE campaigns SET status="failed" WHERE id=:id', { id: campaignId });
      await db.insert('INSERT INTO audit_logs (action, detail) VALUES ("campaign.auto_stop", :d)', {
        d: JSON.stringify({ campaignId, failRate: rate })
      });
    }
  }
}

// الموقّت: يُشغَّل في server.js كل 30 ثانية
let lastCheck = 0;
async function tick() {
  const active = await db.query('SELECT * FROM campaigns WHERE status IN ("scheduled","running")');
  const now = Date.now();
  for (const c of active) {
    if (c.status === 'scheduled' && c.scheduled_at && new Date(c.scheduled_at).getTime() <= now) {
      await runCampaign(c.id);
    }
    if (c.status === 'running' && Date.now() - lastCheck > 10000) {
      await checkAutoStop(c.id);
    }
  }
  lastCheck = Date.now();
}

module.exports = {
  queue, createCampaign, testSend, startCampaign, pauseCampaign,
  resumeCampaign, cancelCampaign, retargetNonResponders, tick
};
