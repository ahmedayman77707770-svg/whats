// نقطة Vercel Cron: تُستدعى دورياً لتشغيل الحملات المجدولة
const { buildApp } = require('../src/app');
const campaigns = require('../src/campaigns');
const { isValidBearerToken } = require('../src/auth');

let app;
module.exports = async (req, res) => {
  if (!process.env.CRON_SECRET) {
    return res.status(503).json({ ok: false, error: 'cron_auth_not_configured' });
  }
  if (!isValidBearerToken(process.env.CRON_SECRET, req.headers.authorization)) {
    return res.status(401).json({ ok: false, error: 'unauthorized' });
  }
  try {
    app = app || buildApp();
    await campaigns.tick();
    res.status(200).json({ ok: true, ts: Date.now() });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
};
