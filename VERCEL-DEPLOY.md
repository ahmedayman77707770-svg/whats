# النشر على Vercel — دليل خطوة بخطوة (مشروع جديد منفصل)

> تنبيه مهم: ارفع هذا كـ **مشروع Vercel جديد مستقل**، ولا تعدّل البرنامج الآخر الذي يعمل حالياً على Vercel. النشر هنا لا يلمسه إطلاقاً.

> ملاحظة صادقة عن مدى صلاحية Vercel لهذا النظام: Vercel serverless ممتاز لطبقة الواجهة والـ API وصندوق الوارد والحملات الصغيرة، لكنه ليس مثالياً لمحرك حملات جماعية كبير (قوائم انتظار في الذاكرة لا تبقى بين الاستدعاءات، وحدود زمنية للدوال). لذلك:
> - قاعدة البيانات يجب أن تكون **خارجية (MySQL مُدار)** — لا يوجد MySQL مدمج على Vercel.
> - الجدولة تتم عبر **Vercel Cron** (`api/cron.js`).
> - للحملات الكبيرة جداً يُفضَّل VPS (تغطيه حزمة `whatsapp-crm-backend.zip` العادية).

## الخطوات

### 1) جهّز المشروع على جهازك
```bash
npm install
# جرّب محلياً إن أردت:
npm run dev    # ثم افتح http://localhost:4000/api/health
```

### 2) قاعدة بيانات خارجية
- أنهِ MySQL مُداراً (Aiven / Railway / PlanetScale أو مزوّدك).
- نفّذ `schema.sql` عليه.
- دوّن بيانات الاتصال لوضعها في متغيرات البيئة.

### 3) الرفع على Vercel
1. ارفع المجلد إلى مستودع **Git جديد**.
2. في Vercel Dashboard ← **Add New Project** ← استورد مستودع `whats` كمشروع مستقل.
3. Framework Preset: **Other**. اترك Build Command وOutput Directory على الإعدادات الافتراضية؛ سيُثبّت Vercel الحزم من `package-lock.json`.
4. ضع متغيرات البيئة التالية (أنشئ `API_AUTH_TOKEN` و`CRON_SECRET` بقيمتين عشوائيتين مختلفتين):
   `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`,
   `WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET`, `API_AUTH_TOKEN`, `CRON_SECRET`,
   `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`,
   `ENCRYPTION_KEY`, `MSG_PER_MINUTE`, `AUTO_STOP_FAIL_RATE`, `DEFAULT_COUNTRY_CODE`
5. **Deploy** — ستحصل على رابط مثل `https://project.vercel.app`.

كل مسارات `/api/*` تتطلب ترويسة `Authorization: Bearer <API_AUTH_TOKEN>` باستثناء `GET /api/health`.
نقطة `/api/cron` تتطلب `CRON_SECRET` (يرسله Vercel تلقائياً مع Cron)، وPOST `/webhook` يتحقق من توقيع Meta باستخدام `META_APP_SECRET`.
لا تضع `API_AUTH_TOKEN` في كود الواجهة أو المتصفح؛ استدعِ الـ API من خادم موثوق.

### 4) تحقق من نقطة الصحة
افتح `https://project.vercel.app/api/health` ← يجب أن ترى `{"ok":true}`.
(إن رأيت 404 راجع "استكشاف الأخطاء".)

### 5) ربط Webhook في ميتا
1. Callback URL: `https://project.vercel.app/webhook`.
2. Verify Token = `WEBHOOK_VERIFY_TOKEN`.
3. فعّل `messages` و `message_template_status_update`.

### 6) Cron للحملات المجدولة
على خطة Hobby، Vercel Cron مضبوط في `vercel.json` لتشغيل `/api/cron` مرة يوميًا عند 00:00 UTC. الحملات المجدولة قد تتأخر حتى موعد التشغيل اليومي التالي؛ التشغيل كل دقيقة يتطلب خطة Pro. تأكد من تفعيل Cron في: Vercel ← Settings ← **Cron Jobs**.

## استكشاف الأخطاء الشائعة
- `/api/health` يعطي 404: اضبط توجيه المسارات في `vercel.json` أو غيّر نقطة الدخول؛ الحل الأكيد هو النشر واختبار المسار فعلياً.
- Webhook verify يفشل: تأكد من تطابق `WEBHOOK_VERIFY_TOKEN` وأن الرابط قابل للفتح في المتصفح.
- الحملات تتوقف/لا تكتمل: على serverless استخدم `/api/cron` واخفض `MSG_PER_MINUTE`، أو انقل المحرك الكبير إلى VPS.
- أخطاء DB: تأكد أن منفذ/أمان قاعدة البيانات يسمح بالاتصال من Vercel.

## التنبيه النهائي
هذا المشروع مستقل عن برنامجك الآخر. وبسبب طبيعة serverless، لبيئة الإنتاج الحقيقية ذات الحملات الكبيرة يُفضَّل استخدام `whatsapp-crm-backend.zip` على VPS (Docker/PM2) وليس Vercel.
