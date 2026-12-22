// REST API التي تستهلكها لوحة التحكم (dashboard) — تتمركز حول قاعدة البيانات الحقيقية

const express = require('express');
const db = require('../src/db');
const wa = require('../src/whatsapp');
const { normalizePhone, isValidE164 } = require('../src/number');
const campaigns = require('../src/campaigns');
const { syncTemplates } = require('../src/templates');

const router = express.Router();

router.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// ===== لوحة القيادة =====
router.get('/dashboard', async (req, res) => {
  try {
    const openToday = (await db.query('SELECT COUNT(*) n FROM conversations WHERE status <> "closed"'))[0].n;
    const unread = (await db.query('SELECT COALESCE(SUM(unread),0) n FROM conversations'))[0].n;
    const sent = (await db.query('SELECT COUNT(*) n FROM messages WHERE direction="out"'))[0].n;
    const received = (await db.query('SELECT COUNT(*) n FROM messages WHERE direction="in"'))[0].n;
    const failed = (await db.query('SELECT COUNT(*) n FROM messages WHERE status="failed"'))[0].n;
    const quality = await wa.phoneNumberInfo().catch(() => null);
    res.json({ openToday, unread, sent, received, failed, quality });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===== جهات الاتصال =====
router.get('/contacts', async (req, res) => {
  try {
    const { q, status, tag } = req.query;
    let sql = 'SELECT * FROM contacts WHERE 1=1';
    const p = {};
    if (q) { sql += ' AND (name LIKE :q OR phone LIKE :q)'; p.q = '%' + q + '%'; }
    if (status) { sql += ' AND opt_in_status = :st'; p.st = status; }
    if (tag) { sql += ' AND JSON_CONTAINS(tags, :tag)'; p.tag = JSON.stringify(tag); }
    sql += ' ORDER BY id DESC LIMIT 500';
    res.json(await db.query(sql, p));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/contacts/import', async (req, res) => {
  // req.body: { rows: [{phone,name,tags,...}] } — يُنظَّف ويُوحَّد ويُستبعد المكرر والخاطئ
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    let valid = 0, dup = 0, invalid = 0, skipped = 0;
    for (const r of rows) {
      const phone = normalizePhone(r.phone);
      if (!isValidE164(phone)) { invalid++; continue; }
      try {
        await db.insert(
          'INSERT IGNORE INTO contacts (phone, name, tags, opt_in_status) VALUES (:phone,:name,:tags,"opted_in")',
          { phone, name: r.name || null, tags: JSON.stringify(r.tags || []) }
        );
        const [existing] = await db.query('SELECT ROW_COUNT() AS n');
        if (Number(existing.n) === 0) dup++;
        else valid++;
      } catch (e) { skipped++; }
    }
    res.json({ valid, dup, invalid, skipped, total: rows.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===== المحادثات =====
router.get('/conversations', async (req, res) => {
  try {
    const rows = await db.query(
      `SELECT co.*, c.name AS contact_name, c.phone, c.tags,
              (SELECT content FROM messages WHERE conversation_id=co.id ORDER BY id DESC LIMIT 1) AS lastMsg
       FROM conversations co JOIN contacts c ON c.id=co.contact_id
       ORDER BY co.last_message_at DESC LIMIT 500`
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/conversations/:id/messages', async (req, res) => {
  try {
    const msgs = await db.query('SELECT * FROM messages WHERE conversation_id=:id AND is_internal_note=0 ORDER BY id', { id: req.params.id });
    res.json(msgs);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===== إرسال رسالة (يدوي أو رد) — ضمن نافذة الـ24 ساعة =====
router.post('/send', async (req, res) => {
  try {
    const { to, text, conversationId, internalNote } = req.body;
    const phone = normalizePhone(to);
    if (!isValidE164(phone)) return res.status(400).json({ error: 'رقم غير صالح' });

    if (internalNote) {
      await db.insert('INSERT INTO messages (conversation_id, direction, type, content, is_internal_note) VALUES (:cv,"out","text",:t,1)', {
        cv: conversationId || null, t: text
      });
      return res.json({ ok: true, internal: true });
    }

    // تحقق من نافذة الـ 24 ساعة قبل إرسال نص عادي
    if (conversationId) {
      const conv = await db.getOne('SELECT window_expires_at FROM conversations WHERE id=:id', { id: conversationId });
      if (conv && conv.window_expires_at && new Date(conv.window_expires_at).getTime() < Date.now()) {
        return res.status(409).json({ error: 'window_closed', message: 'انتهت نافذة الـ24 ساعة، استخدم قالباً معتمداً.' });
      }
    }

    const sent = await wa.sendText(phone, text);
    const wamid = sent?.messages?.[0]?.id || null;
    await db.insert(
      'INSERT INTO messages (conversation_id, direction, type, content, meta_message_id, status) VALUES (:cv,"out","text",:t,:meta,"sent")',
      { cv: conversationId || null, t: text, meta: wamid }
    );
    if (conversationId) await db.query('UPDATE conversations SET last_message_at=NOW(), window_expires_at=DATE_ADD(NOW(), INTERVAL 24 HOUR) WHERE id=:id', { id: conversationId });
    res.json({ ok: true, wamid });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===== الحملات =====
router.post('/campaigns', async (req, res) => {
  try {
    const created = await campaigns.createCampaign(req.body);
    res.json(created);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/campaigns/:id/test', async (req, res) => {
  try { res.json(await campaigns.testSend(req.params.id, req.body.to)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/campaigns/:id/start', async (req, res) => {
  try { res.json(await campaigns.startCampaign(req.params.id)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/campaigns/:id/pause', async (req, res) => {
  try { res.json(await campaigns.pauseCampaign(req.params.id)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/campaigns/:id/resume', async (req, res) => {
  try { res.json(await campaigns.resumeCampaign(req.params.id)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/campaigns/:id/cancel', async (req, res) => {
  try { res.json(await campaigns.cancelCampaign(req.params.id)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/campaigns/:id/retarget', async (req, res) => {
  try { res.json(await campaigns.retargetNonResponders(req.params.id)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/campaigns', async (req, res) => {
  try { res.json(await db.query('SELECT * FROM campaigns ORDER BY id DESC')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ===== القوالب =====
router.get('/templates/sync', async (req, res) => {
  try { res.json(await syncTemplates()); }
  catch (e) { res.status(500).json({ error: e.message, code: e.code, msg: e.msg }); }
});

router.get('/templates', async (req, res) => {
  try { res.json(await db.query('SELECT * FROM templates ORDER BY id DESC')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ===== السجلات =====
router.get('/logs/webhook', async (req, res) => {
  try { res.json(await db.query('SELECT * FROM webhook_logs ORDER BY id DESC LIMIT 200')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/logs/audit', async (req, res) => {
  try { res.json(await db.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200')); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
