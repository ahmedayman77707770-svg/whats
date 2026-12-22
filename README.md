# ماستر واتساب — الباك-إند الرسمي (WhatsApp Cloud API)

باك-إند Node.js جاهز للنشر يربط نظام "ماستر واتساب" رسمياً بـ **WhatsApp Business Cloud API** من ميتا (وليس أدوات غير رسمية ولا ربط QR). يوفر إرسال الرسائل والقوالب، استقبال Webhook، نافذة الـ 24 ساعة، محرك الحملات، إلغاء الاشتراك التلقائي، توحيد الأرقام E.164، تنظيم سرعة الإرسال ومنع التكرار.

> ملاحظة مهمة: الربط الرسمي للحسابات التجارية لا يستخدم مسح QR (هذا خاص فقط بتطبيق واتساب الشخصي). الاتصال هنا عبر المفاتيح الرسمية من Meta.

---

## 1) المتطلبات
- Node.js **18 أو أحدث** (يستخدم `fetch` المدمج).
- MySQL 8+ وقاعدة بيانات فارغة (مثلاً `whatsapp_crm`).
- حساب أعمال + **WhatsApp Cloud API** مفعّل من Meta (Graph API).
  - تحتاجه: `Phone Number ID`, `Business Account ID (WABA ID)`, `Access Token`, `App Secret`، ورمز Verify Token تختاره أنت.
- رموز عشوائية طويلة وفريدة لـ `API_AUTH_TOKEN` و`CRON_SECRET`.

## 2) التثبيت
```bash
# 1) انسخ ملف الإعدادات
cp .env.example .env

# 2) عدّل .env وضع قيم ميتا وقاعدة البيانات ومفتاح التشفير
nano .env

# 3) ثبّت الحزم
npm install

# 4) أنشئ أولاً قاعدة البيانات في MySQL، ثم نفّذ المخطط
npm run migrate

# 5) شغّل
npm start
```

**توليد مفتاح التشفير** (ضع ناتجه في `ENCRYPTION_KEY`):
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 3) إعداد Webhook في Meta
1. في لوحة Meta Business، افتح حسابك ← **WhatsApp** ← **Configuration / Webhook**.
2. `Callback URL`: `https://yourdomain.com/webhook` (يجب أن يكون HTTPS عاماً)
3. `Verify Token`: نفس القيمة التي وضعتها في `.env` كـ `WEBHOOK_VERIFY_TOKEN`.
4. فعّل الحقول: `messages` و `message_template_status_update`.
5. اضغط "Verify and Save". سيتحقق السيرفر تلقائياً من الرمز ويرد بالـ challenge.
6. اضبط `META_APP_SECRET` من إعدادات تطبيق Meta؛ يتم التحقق من توقيع كل طلب POST.

## 4) جِد نقطة النهاية (Endpoints)
| الطريقة | المسار | الوصف |
|---|---|---|
| GET | `/api/health` | فحص التوفر |
| GET | `/api/dashboard` | إحصائيات اللوحة + جودة الرقم |
| GET/POST | `/api/contacts` | قائمة/إنشاء جهات اتصال (`/import` للاستيراد بتنظيف الأرقام) |
| GET | `/api/conversations` | المحادثات |
| GET | `/api/conversations/:id/messages` | رسائل محادثة |
| POST | `/api/send` | إرسال رد (يتحقق من نافذة الـ24 ساعة) |
| POST | `/api/campaigns` | إنشاء حملة وبناء المستلمين (مع منع التكرار) |
| POST | `/api/campaigns/:id/start` `/pause` `/resume` `/cancel` `/retarget` `/test` | تشغيل الحملة |
| GET | `/api/templates/sync` | مزامنة القوالب من ميتا |
| GET | `/api/logs/webhook` `/api/logs/audit` | السجلات |
| GET/POST | `/webhook` | استقبال أحداث ميتا |

## 5) ربط لوحة التحكم (HTML) بالباك-إند
ملف الواجهة الحالي يعمل بوضع عرض ببيانات تجريبية. لربطه بالبيانات الفعلية:
1. بدّل قاعدة `DB` التجريبية داخل الملف بطلبات `fetch` إلى هذه الواجهة، مثل:
   ```js
   async function loadContacts(){ const r = await fetch(API + '/contacts'); return r.json(); }
   ```
2. ضع `API = 'https://yourdomain.com/api'` (اهتم بـ CORS: فعّل من جهة الباك-إند أو استضف الواجهة على نفس النطاق).
3. استبدل دوال العرض التجريبية (`renderContacts`, `renderCampaigns`…) بقراءة ناتج الـ API.

## 6) ميزات الحماية المطبقة
- **تنظيم السرعة**: طابور `MessageQueue` يُرسل بعدد أقصى في الدقيقة (من `.env`).
- **إلغاء الاشتراك التلقائي**: أي رد يحوي "إيقاف/إلغاء/STOP..." يضع العميل `opted_out` ويرد بتأكيد.
- **منع التكرار**: مفتاح `idempotency_key` فريد لكل مستلم في الحملة + قيد فريد في قاعدة البيانات، فلا تصل الحملة مرتين عند إعادة التشغيل.
- **توحيد E.164**: يحوّل أرقام مصر (010/011/012/015...) إلى `+20...` ويستبعد الخاطئ.
- **تشفير الرموز**: `AES-256-GCM` لرموز الوصول (أُضيف في `encrypt.js`).
- **إيقاف تلقائي**: تتوقف الحملة إن تجاوزت نسبة الفشل الحد المحدد.

## 7) ملاحظات للنشر
- استخدم HTTPS (عبر استضافة/Proxy مثل Nginx + Certbot أو منصات مثل Render/Railway).
- لا تحتفظ بمفاتيح ميتا في الكود؛ كلها في `.env` الذي استُثني من git.
- تتطلب جميع مسارات `/api/*` ترويسة `Authorization: Bearer <API_AUTH_TOKEN>` باستثناء `GET /api/health`. لا تضع الرمز في كود المتصفح.
- يتطلب `/api/cron` ترويسة `CRON_SECRET`، وWebhook POST توقيع Meta صالحاً.
- للتهيئة الموزعة لعدة عمليات استبدل الطابور الداخلي بـ **BullMQ/Redis**.
- افحص `/api/logs/webhook` عند ظهور أخطاء من ميتا (كود الخطأ وسببه).
