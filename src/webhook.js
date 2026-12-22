// استقبال Webhook من ميتا: التحقق من الرمز، الرسائل الواردة، تحديثات الحالة
// يتعامل أيضاً مع: نافذة الـ24 ساعة، إلغاء الاشتراك التلقائي، قواعد الأتمتة

const db = require('./db');
const { normalizePhone } = require('./number');
const { isOptOut } = require('./optout');
const wa = require('./whatsapp');
const { isValidMetaSignature } = require('./auth');

const WINDOW_MS = 24 * 60 * 60 * 1000;

async function upsertContact(phoneRaw) {
  const phone = normalizePhone(phoneRaw);
  if (!phone) return null;
  let c = await db.getOne('SELECT * FROM contacts WHERE phone = :phone', { phone });
  if (!c) {
    const id = await db.insert('INSERT INTO contacts (phone, opt_in_status) VALUES (:phone, :opt)', {
      phone, opt: 'unknown'
    });
    c = { id, phone, opt_in_status: 'unknown' };
  }
  return c;
}

async function getOrCreateConversation(contactId) {
  let conv = await db.getOne('SELECT * FROM conversations WHERE contact_id = :id AND status <> "closed" ORDER BY id DESC LIMIT 1', { id: contactId });
  if (!conv) {
    const id = await db.insert('INSERT INTO conversations (contact_id, status) VALUES (:c, "unassigned")', { c: contactId });
    conv = { id, contact_id: contactId, status: 'unassigned', agent_id: null };
  }
  return conv;
}

function messageText(msg) {
  if (!msg) return '';
  if (msg.type === 'text' && msg.text) return msg.text.body || '';
  if (msg.type === 'button' && msg.button) return '[' + (msg.button.text || 'زر') + ']';
  if (msg.type === 'interactive') return '[تفاعلي]';
  return '';
}

async function handleAutomation(contact, conv, text) {
  // 1) إلغاء الاشتراك التلقائي
  if (isOptOut(text)) {
    await db.query('UPDATE contacts SET opt_in_status = "opted_out" WHERE id = :id', { id: contact.id });
    // إن كانت هناك قاعدة رد oout اقرأها
    const rule = await getActiveRule('optout', null);
    return rule || { kind: 'optout', reply: 'تم إيقاف الرسائل الإعلانية، لن تصلك أي رسالة تسويقية بعد الآن.' };
  }

  // 2) قواعد الكلمات المفتاحية
  if (text) {
    const rules = await db.query('SELECT * FROM automation_rules WHERE kind="keyword" AND active=1');
    for (const r of rules) {
      const kw = (r.keyword || '').toLowerCase();
      const t = text.toLowerCase();
      const hit = r.match_type === 'exact' ? t === kw : (kw && t.includes(kw));
      if (hit) return r;
    }
  }

  // 3) ترحيب لأول رسالة من محادثة جديدة لم يرد عليها أحد
  const replies = await db.query('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = :id AND direction="out"', { id: conv.id });
  if (Number(replies[0].n) === 0) {
    const rule = await getActiveRule('welcome', null);
    if (rule) return rule;
  }
  return null;
}

async function getActiveRule(kind, keyword) {
  const r = await db.getOne('SELECT * FROM automation_rules WHERE kind = :kind AND active=1 ORDER BY id ASC LIMIT 1', { kind });
  return r || null;
}

async function handleInbound(msg, value) {
  const from = msg.from;
  const contact = await upsertContact(from);
  if (!contact) return;
  const conv = await getOrCreateConversation(contact.id);

  const text = messageText(msg);
  // تحديث نافذة الـ 24 ساعة — كل رسالة واردة تفتح نافذة جديدة
  const windowExpires = new Date(Date.now() + WINDOW_MS);
  await db.query(
    'UPDATE conversations SET status="open", last_message_at=NOW(), window_expires_at=:we, unread=unread+1 WHERE id=:id',
    { we: windowExpires, id: conv.id }
  );
  await db.query('UPDATE contacts SET last_interaction_at=NOW() WHERE id=:id', { id: contact.id });

  const msgId = await db.insert(
    `INSERT INTO messages (conversation_id, direction, type, content, meta_message_id, status)
     VALUES (:conv, "in", :type, :text, :meta, "delivered")`,
    { conv: conv.id, type: msg.type || 'text', text: text || null, meta: msg.id || null }
  );

  // سجّل webhook
  await db.insert('INSERT INTO webhook_logs (event, status, payload) VALUES (:ev, "ok", :pl)', {
    ev: 'message.inbound', pl: JSON.stringify({ wamid: msg.id, from })
  });

  // أتمتة
  try {
    const rule = await handleAutomation(contact, conv, text);
    if (rule && rule.reply) {
      const sent = await wa.sendText(from, rule.reply);
      const wamid = sent?.messages?.[0]?.id || null;
      await db.insert(
        'INSERT INTO messages (conversation_id, direction, type, content, meta_message_id, status) VALUES (:conv, "out", "text", :text, :meta, "sent")',
        { conv: conv.id, text: rule.reply, meta: wamid }
      );
    }
  } catch (e) {
    console.error('[webhook] automation failed', e.message);
  }

  // تعليم الواردة كمقروءة (اختياري)
  if (msg.id) wa.markRead(msg.id).catch(() => {});
}

async function handleStatus(status) {
  if (!status.id) return;
  await db.query(
    'UPDATE messages SET status=:st, fail_reason=:fr WHERE meta_message_id=:id',
    { st: status.status || 'sent', fr: status.errors && status.errors[0] ? JSON.stringify(status.errors[0]) : null, id: status.id }
  );
  // تحديث عدّادات الحملة إن كانت الرسالة من حملة
  const row = await db.getOne(
    `SELECT cr.* FROM campaign_recipients cr
     LEFT JOIN messages m ON m.meta_message_id = :id
     WHERE cr.idempotency_key = :id`, { id: status.id }
  );
  if (row) {
    const col =
      status.status === 'delivered' ? 'delivered_count' :
      status.status === 'read' ? 'read_count' :
      status.status === 'failed' ? 'failed_count' : null;
    if (col) await db.query('UPDATE campaigns SET ' + col + ' = ' + col + ' + 1 WHERE id = :id', { id: row.campaign_id });
    await db.query('UPDATE campaign_recipients SET status=:st WHERE id=:id', { st: status.status || 'sent', id: row.id });
  }
  await db.insert('INSERT INTO webhook_logs (event, status, payload) VALUES (:ev, :st, :pl)', {
    ev: 'message.status', st: status.status === 'failed' ? 'error' : 'ok',
    pl: JSON.stringify({ wamid: status.id, status: status.status || null })
  });
}

function registerWebhook(app) {
  // التحقق عند إعداد Webhook من ميتا (GET)
  app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const verify = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (process.env.WEBHOOK_VERIFY_TOKEN && mode === 'subscribe' && verify === process.env.WEBHOOK_VERIFY_TOKEN) {
      return res.send(challenge);
    }
    return res.status(403).send('verify failed');
  });

  // استقبال الأحداث (POST)
  app.post('/webhook', async (req, res) => {
    if (!process.env.META_APP_SECRET) {
      return res.status(503).send('webhook signature verification is not configured');
    }
    if (!isValidMetaSignature(
      process.env.META_APP_SECRET,
      req.get('x-hub-signature-256'),
      req.rawBody
    )) {
      return res.status(401).send('invalid webhook signature');
    }
    res.status(200).send('EVENT_RECEIVED');   // أجب فوراً ليتجنب ميتا إعادة الإرسال
    try {
      const body = req.body;
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          const v = change.value || {};
          for (const msg of v.messages || []) await handleInbound(msg, v);
          for (const st of v.statuses || []) await handleStatus(st);
        }
      }
    } catch (e) {
      console.error('[webhook] processing error', e);
      await db.insert('INSERT INTO webhook_logs (event, status, payload) VALUES ("webhook.error", "error", :pl)',
        { pl: JSON.stringify({ message: e.message }) }).catch(() => {});
    }
  });
}

module.exports = { registerWebhook, handleInbound };
