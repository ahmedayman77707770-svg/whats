// نقطة تشغيل محلية — Express + Webhook + API + محرك الحملات
require('dotenv').config();
const { buildApp } = require('./app');
const campaigns = require('./campaigns');

const app = buildApp();

const port = Number(process.env.PORT || 4000);
app.listen(port, () => console.log('[server] يعمل على المنفذ ' + port));
