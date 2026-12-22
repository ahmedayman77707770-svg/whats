# دليل النشر الفعلي (تشغيل النظام ضد واتساب الحقيقي)

> هذا الدليل هو الخطوة الأخيرة لجعل النظام "فعلياً". الباك-إند جاهز؛ النشر يتم على خادم HTTPS خاص بك وتدخل مفاتيح ميتا الحقيقية أنت.

## أ) الاختبار المحلي أولاً
```bash
cp .env.example .env      # ثم املأ القيم
npm install
npm run migrate
npm start                 # يعمل على http://localhost:4000
curl http://localhost:4000/api/health
```
يجب أن ترى `{"ok":true}`.

## ب) النشر على منصة (اختر واحدة)
### 1) Render / Railway (الأسهل — Node.js)
- ادفع المشروع إلى مستودع Git.
- أنشئ خدمة Web من هذا المستودع (Build: `npm install`, Start: `npm start`).
- أضف متغيرات البيئة من `.env` في لوحة المنصة (Port = 4000).
- عيّن `API_AUTH_TOKEN` و`CRON_SECRET` كقيمتين عشوائيتين مختلفتين، و`META_APP_SECRET` من إعدادات تطبيق Meta.
- أضف **MySQL مجاني/مدار** على نفس المنصة واملأ `DB_*` بقيمه، ثم نفّذ `npm run migrate` (أو نفّذ `schema.sql` يدوياً على قاعدة البيانات).

### 2) سيرفر خاص (VPS — DigitalOcean / Hetzner / أي host)
```bash
# تثبيت Node 18 و MySQL ثم:
git clone <repo> && cd <repo>
cp .env.example .env && nano .env
npm install && npm run migrate
# تشغيل دائم عبر PM2
npm i -g pm2
pm2 start src/server.js --name whatsapp-crm
pm2 save && pm2 startup
```
أمام السيرفر ضع **Nginx + SSL (HTTPS)**:
```nginx
server {
  listen 443 ssl;
  server_name yourdomain.com;
  # ssl_certificate / ssl_certificate_key ...
  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

### 3) عبر Docker
```bash
docker build -t whatsapp-crm .
docker run -d -p 4000:4000 --env-file .env whatsapp-crm
```

## ج) ربط ميتا (Webhook)
1. في Meta Business: **WhatsApp ← Configuration ← Webhook**.
2. Callback URL: `https://yourdomain.com/webhook` (يجب HTTPS عام).
3. Verify Token = قيمة `WEBHOOK_VERIFY_TOKEN` في `.env`.
4. فعّل الحقول `messages` و `message_template_status_update` ثم Verify.

## د) تجربة الإرسال
```bash
# من الملقم/محلياً:
curl -X POST https://yourdomain.com/api/send \
  -H "Authorization: Bearer $API_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"to":"+201234567890","text":"مرحباً، هذا اختبار من الخادم"}'
```
إذا كان الرقم لم يفتح نافذة 24 ساعة، سيعيد `window_closed` — جرّبه بعد رسالة واردة من العميل، أو استخدم قالباً معتمداً عبر الحملات.

## هـ) تشغيل أول حملة فعلية
1. `curl -X POST https://yourdomain.com/api/templates/sync` لسحب قوالبك المعتمدة.
2. أنشئ حملة عبر `/api/campaigns` (اختر slice وقوالب).
3. أرسل عينة للمدير عبر `/api/campaigns/:id/test`.
4. شغّلها عبر `/api/campaigns/:id/start`.

## ملاحظات أمان
- HTTPS إلزامي لميتا.
- لا ترفع `.env` إلى Git (مستثنى في `.gitignore`).
- جميع `/api/*` تتطلب `API_AUTH_TOKEN`، عدا `GET /api/health`. لا تكشف الرمز داخل كود المتصفح.
- Webhook POST يتحقق من توقيع Meta عبر `META_APP_SECRET`، وجدولة Vercel تتطلب `CRON_SECRET`.
- راقب `/api/logs/webhook` عند ظهور أخطاء حفظ ميتا.
