// طابور رسائل بسيط في الذاكرة مع تنظيم السرعة (rate limit) ومنع التكرار (idempotency)
// ملاحظة: للإنتاج الموزّع يُستبدل بـ BullMQ/Redis ليتشارك عبر عدّة عمليات.

class MessageQueue {
  constructor({ msgPerMinute = 60, onError = () => {} } = {}) {
    this.msgPerMinute = msgPerMinute;
    this.onError = onError;
    this.waiting = [];
    this.processing = false;
    this.paused = false;
    this.windowStart = Date.now();
    this.sentInWindow = 0;
    this.done = new Set();      // مفاتيح منع التكرار (تُنظَّف بعد ساعة)

    setInterval(() => {
      this.windowStart = Date.now();
      this.sentInWindow = 0;
      this.drain();
    }, 60000).unref();

    setInterval(() => { if (this.done.size > 10000) this.done.clear(); }, 3600000).unref();
  }

  // task: { key, handler: async () => void }
  enqueue(task) {
    if (!task.key || this.done.has(task.key)) return 'duplicate';
    this.waiting.push(task);
    this.drain();
    return 'queued';
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; this.drain(); }

  async drain() {
    if (this.processing || this.paused) return;
    if (this.waiting.length === 0) return;

    // نافذة دقيقة جديدة؟ صفّر العدّاد نحن نعيد ضبطه عبر setInterval أعلاه.
    if (this.sentInWindow >= this.msgPerMinute) return;   // بلغنا السقف → انتظار الدقيقة التالية

    this.processing = true;
    try {
      const task = this.waiting.shift();
      this.sentInWindow++;
      try {
        await task.handler();
        this.done.add(task.key);
      } catch (err) {
        this.onError(task, err);
        // دون إضافته إلى done ليُعاد إرساله عند إعادة التشغيل
      }
    } finally {
      this.processing = false;
      // إن بقي سقف الدقيقة يسمح، تابع فوراً
      if (this.sentInWindow < this.msgPerMinute) {
        setTimeout(() => this.drain(), 0);
      } else {
        // انتظر حتى الدقيقة التالية
        setTimeout(() => this.drain(), 1500);
      }
    }
  }

  pendingCount() { return this.waiting.length; }
}

module.exports = { MessageQueue };
