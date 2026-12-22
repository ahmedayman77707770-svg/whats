// كشف طلب إلغاء الاشتراك (Auto Opt-out)
const STOP_WORDS = [
  'إيقاف', 'ايقاف', 'إلغاء', 'الغاء', 'إلغاء الاشتراك', 'إيقاف الرسائل',
  'stop', 'unsubscribe', 'quit', 'cancel', 'optout', 'opt out'
];

function isOptOut(text) {
  if (!text) return false;
  const t = String(text).toLowerCase().trim();
  return STOP_WORDS.some((w) => {
    const wl = w.toLowerCase();
    if (t === wl) return true;
    if (wl.length >= 4 && t.includes(wl)) return true;   // مطابقة جزئية للكلمات الواضحة
    return false;
  });
}

module.exports = { isOptOut, STOP_WORDS };
