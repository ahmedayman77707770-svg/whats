// مزامنة قوالب الرسائل المعتمدة من Meta إلى الجدول المحلي

const db = require('./db');
const wa = require('./whatsapp');

async function syncTemplates() {
  const remote = await wa.fetchTemplates();
  let upserted = 0;
  for (const t of remote) {
    const buttons = (t.components || []).filter((c) => c.type === 'BUTTONS');
    const header = (t.components || []).find((c) => c.type === 'HEADER') || {};
    const body = (t.components || []).find((c) => c.type === 'BODY') || {};
    const footer = (t.components || []).find((c) => c.type === 'FOOTER') || {};
    const vars = (body.example ? String(JSON.stringify(body.example.body_parameter_names || [])).split(',').length : (body.text || '').match(/\{\{\d\}\}/g) || []).length;
    await db.query(
      `INSERT INTO templates
        (wa_template_id, name, category, language, header_type, body, footer, buttons, status, reject_reason, variables)
       VALUES (:id, :name, :cat, :lang, :htype, :body, :footer, :buttons, :status, :reason, :vars)
       ON DUPLICATE KEY UPDATE status=VALUES(status), body=VALUES(body), buttons=VALUES(buttons), reject_reason=VALUES(reject_reason), variables=VALUES(variables)`,
      {
        id: t.id || t.name, name: t.name, cat: t.category || 'UTILITY',
        lang: t.language || 'ar', htype: header.format || 'text',
        body: body.text || '', footer: footer.text || '',
        buttons: JSON.stringify(buttons), status: t.status || 'PENDING',
        reason: t.reject_reason ? JSON.stringify(t.reject_reason) : null, vars
      }
    );
    upserted++;
  }
  return { synced: upserted };
}

module.exports = { syncTemplates };
