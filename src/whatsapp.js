// عميل WhatsApp Cloud API الرسمي (Graph API) — عبر fetch المدمج في Node 18+
// يتعامل مع: إرسال نصوص/قوالب/وسائط، تعليم القراءة، جلب القوالب وجودة الرقم

const GRAPH = 'https://graph.facebook.com/v19.0';

function token() {
  return process.env.WHATSAPP_ACCESS_TOKEN;
}

async function graph(path, { method = 'GET', body, params = {} } = {}) {
  const url = new URL(GRAPH + path);
  url.searchParams.set('access_token', token());
  for (const k of Object.keys(params)) url.searchParams.set(k, params[k]);
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error('Graph API error ' + res.status);
    err.code = data?.error?.code;
    err.errsubcode = data?.error?.error_subcode;
    err.msg = data?.error?.message;
    err.payload = data;
    throw err;
  }
  return data;
}

// إرسال رسالة نصية (ضمن نافذة الـ 24 ساعة)
async function sendText(to, text, extra = {}) {
  return graph('/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages', {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: true, body: text },
      ...extra
    }
  });
}

// إرسال قالب معتمد (خدمي/تسويقي) — يُستخدم خارج نافذة الـ 24 ساعة
function sendTemplate(to, templateName, language, components = [], extra = {}) {
  return graph('/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages', {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: { name: templateName, language: { code: language }, components },
      ...extra
    }
  });
}

// إرسال وسائط (صورة/فيديو/مستند/صوت/موقع)
function sendMedia(to, type, idOrLink, caption, extra = {}) {
  const key = type === 'location' ? undefined : (type === 'document' ? 'document' : type);
  const payload = { messaging_product: 'whatsapp', recipient_type: 'individual', to, type };
  if (type === 'location') {
    payload[type] = idOrLink;
  } else {
    const node = { link: idOrLink };
    if (caption) node.caption = caption;
    if (type === 'document') node.filename = 'file.pdf';
    payload[key] = node;
  }
  Object.assign(payload, extra);
  return graph('/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages', { method: 'POST', body: payload });
}

// تعليم رسالة كمقروءة
function markRead(waMessageId) {
  return graph('/' + process.env.WHATSAPP_PHONE_NUMBER_ID + '/messages', {
    method: 'POST',
    body: { messaging_product: 'whatsapp', status: 'read', message_id: waMessageId }
  });
}

// جلب قوالب الحساب ومزامنتها
async function fetchTemplates() {
  const data = await graph('/' + process.env.WHATSAPP_BUSINESS_ACCOUNT_ID + '/message_templates', {
    params: { limit: 100 }
  });
  return data.data || [];
}

// جودة رقم الهاتف والحدود
async function phoneNumberInfo() {
  const data = await graph('/' + process.env.WHATSAPP_PHONE_NUMBER_ID, {
    params: { fields: 'verified_name,display_phone_number,quality_rating,code_verification_status,throughput' }
  });
  return data;
}

// رفع وسيط إلى ميتا للحصول على معرّف قابل للإرسال
async function uploadMedia(fileBuffer, mimeType, filename) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([fileBuffer], { type: mimeType }), filename);
  const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media?access_token=${token()}`, {
    method: 'POST',
    body: form
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Upload media error ' + res.status + ' ' + JSON.stringify(data));
  return data;
}

module.exports = {
  graph, sendText, sendTemplate, sendMedia, markRead,
  fetchTemplates, phoneNumberInfo, uploadMedia
};
