// تنفيذ مخطط قاعدة البيانات (schema.sql) عبر mysql2
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'whatsapp_crm',
    multipleStatements: true
  });
  await conn.query(sql);
  console.log('[migrate] تم تطبيق مخطط قاعدة البيانات بنجاح');
  await conn.end();
})().catch((e) => { console.error('[migrate] فشل', e.message); process.exit(1); });
