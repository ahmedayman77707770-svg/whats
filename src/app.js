// بناء تطبيق Express جاهز للتصدير (يعمل محلياً وعلى Vercel serverless)
require('dotenv').config();

const express = require('express');
const api = require('../routes/api');
const { registerWebhook } = require('./webhook');
const { isValidBearerToken } = require('./auth');

function buildApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({
    limit: '10mb',
    verify: (req, res, buffer) => {
      req.rawBody = Buffer.from(buffer);
    }
  }));

  app.get('/', (req, res) =>
    res.send('ماستر واتساب — الباك-إند يعمل ✓ — انظر /api/health و /webhook')
  );

  registerWebhook(app);
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' && req.path === '/health') return next();
    if (!process.env.API_AUTH_TOKEN) {
      return res.status(503).json({ error: 'api_auth_not_configured' });
    }
    if (!isValidBearerToken(process.env.API_AUTH_TOKEN, req.get('authorization'))) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    return next();
  }, api);
  return app;
}

module.exports = { buildApp };
