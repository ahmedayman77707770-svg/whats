// نقطة دخول Vercel serverless — تُصدِّر تطبيق Express كـ handler
const { buildApp } = require('../src/app');
const app = buildApp();

// على Vercel، الـ /webhook GET يجب أن يعيد نصاً صرفاً (challenge) ليس JSON
module.exports = app;
