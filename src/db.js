// طبقة الوصول لقاعدة البيانات (MySQL) عبر mysql2/promise
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'whatsapp_crm',
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: true,
  charset: 'utf8mb4'
});

// query(sql, params) => rows (مصفوفة)
async function query(sql, params = {}) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function getOne(sql, params = {}) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function insert(sql, params = {}) {
  const [res] = await pool.execute(sql, params);
  return res.insertId;
}

module.exports = { pool, query, getOne, insert };
