// توحيد والتحقق من أرقام الهواتف بصيغة دولية E.164
// يحوّل أرقام مصر (010/011/012/015...) إلى +20... ويستبعد الأرقام الخاطئة

function normalizePhone(input, countryCode) {
  if (!input) return null;
  const cc = String(countryCode || process.env.DEFAULT_COUNTRY_CODE || '20');
  let d = String(input).replace(/[^\d]/g, '');      // نُبقي الأرقام فقط
  if (!d) return null;

  let out = null;
  if (d.length >= 11 && d.length <= 15 && d.startsWith(cc)) {
    out = '+' + d;                                   // 201012345678 -> +201012345678
  } else if (d.length === 10 && d.startsWith('0')) {
    out = '+' + cc + d.slice(1);                     // 0101234567 -> +20101234567
  } else if (d.length === 11 && d.startsWith('0')) {
    out = '+' + cc + d.slice(1);                     // 01012345678 -> +201012345678
  } else if (d.length >= 8 && d.length <= 10) {
    out = '+' + cc + d;                              // رقم محلي قصير
  } else if (d.length >= 8 && d.length <= 15) {
    out = '+' + d;                                   // دولي مقتضب
  }
  return isValidE164(out) ? out : null;
}

function isValidE164(phone) {
  return /^\+[1-9]\d{7,14}$/.test(phone || '');
}

module.exports = { normalizePhone, isValidE164 };
