# دليل نشر `n8n-nodes-gutenberg-blocks` (GitHub + npm + n8n)

المشروع جاهز محليًا بالكامل في:
`C:\Users\HP\.gemini\antigravity\scratch\n8n-nodes-gutenberg-blocks`

> **ملحوظة مهمة لـ Windows PowerShell:** لو ظهرت رسالة إن `npm.ps1` معطّل، استخدم `npm.cmd` و`npx.cmd` بدل `npm` و`npx`.

---

## الخطوة 1: إنشاء حساب على npm وتجهيز الـ Token (مرة واحدة)
1. ادخل على https://www.npmjs.com/signup واعمل حساب مجاني (واختر يوزر موحّد زي `elalmy`).
2. فعّل **المصادقة الثنائية (2FA)** من إعدادات الحساب (**Account → Two-Factor Authentication**).
3. أنشئ **Granular Access Token** للنشر التلقائي من GitHub Actions:
   - ادخل **Access Tokens → Generate New Token → Granular Access Token**.
   - الاسم: `github-actions-gutenberg-blocks`.
   - الصلاحية: اختر مدة مناسبة (مثلاً 90 يوم أو سنة).
   - **Packages and scopes:** اختر **Read and write** على **All packages** *(أو على الباكدج بعد أول نشر)*.
   - فعّل خيار **Bypass two-factor authentication (2FA)** للـ Automation token ده عشان GitHub Actions يقدر ينشر تلقائيًا.
   - انسخ الـ Token واحفظه في مكان آمن مؤقتًا (بيظهر مرة واحدة بس).

---

## الخطوة 2: رفع الكود على GitHub (ريبو عام)
1. ادخل https://github.com/new (بحسابك `elalmy`).
2. **Repository name:** `n8n-nodes-gutenberg-blocks`
3. خليه **Public** (إلزامي لـ npm provenance وتوثيق n8n).
4. **متضيفش** README أو LICENSE من GitHub (موجودين عندنا بالفعل).
5. اضغط **Create repository**.
6. افتح PowerShell جوه فولدر المشروع وشغّل:
   ```powershell
   cd "C:\Users\HP\.gemini\antigravity\scratch\n8n-nodes-gutenberg-blocks"
   git init -b main
   git add .
   git commit -m "Initial release v1.0.0"
   git remote add origin https://github.com/elalmy/n8n-nodes-gutenberg-blocks.git
   git push -u origin main
   ```

---

## الخطوة 3: إضافة `NPM_TOKEN` في GitHub Secrets
1. افتح الريبو على GitHub ← **Settings** ← **Secrets and variables** ← **Actions**.
2. اضغط **New repository secret**.
3. **Name:** `NPM_TOKEN`
4. **Secret:** الصق الـ Token اللي نسخته من npm ← اضغط **Add secret**.

---

## الخطوة 4: النشر التلقائي على npm (مع Provenance!)
> **ليه بننشر من GitHub Actions مش من جهازك؟** لأن n8n بتشترط وجود **npm Provenance** (إثبات مشفر إن الباكدج اتبنت من ريبو GitHub العام بتاعك) عشان تتقبل في برنامج التوثيق.

1. افتح الريبو على GitHub ← اضغط **Releases** (يمين الصفحة) ← **Create a new release**.
2. اضغط **Choose a tag** ← اكتب `v1.0.0` ← **Create new tag: v1.0.0 on publish**.
3. **Release title:** `v1.0.0 — Initial Release`
4. اضغط **Publish release**.
5. افتح تبويب **Actions** وتابع Workflow اسمه **`Publish to npm`** — هيشغّل `npm ci` + `build` + `lint` + `test` + `npm publish --provenance --access public` تلقائيًا!
6. بعد ~دقيقة هتلاقي الباكدج لايف على:
   `https://www.npmjs.com/package/n8n-nodes-gutenberg-blocks`
7. *(فحص أمان اختياري بعد النشر مباشرة)* شغّل الفاحص الرسمي بتاع n8n على الباكدج المنشورة:
   ```powershell
   npx.cmd --yes @n8n/scan-community-package n8n-nodes-gutenberg-blocks
   ```

---

## الخطوة 5: تجربة النود جوه n8n
- **في أي n8n Self-Hosted:** `Settings → Community Nodes → Install` ← اكتب `n8n-nodes-gutenberg-blocks` ← **Install**.
- **أو محليًا على جهازك قبل/بعد النشر:**
  ```powershell
  npm.cmd run dev
  ```

---

## الخطوة 6: التقديم للتوثيق في n8n Creator Portal *(اختياري)*
1. ادخل على **n8n Creator Portal** (https://n8n.io/creators/ أو من حسابك على `n8n.io`).
2. سجّل/كمّل بروفايل الـ Creator (بنفس الصورة والبايو ورابط `https://ahmed-abdelhamed.com/`).
3. ادخل **Nodes → Submit node package** وابعت رابط:
   `https://www.npmjs.com/package/n8n-nodes-gutenberg-blocks`
4. *(ملحوظة أمانة: بعض مراحل التوثيق في n8n Cloud بتركّز على النودز اللي بتربط خدمة API خارجية؛ فلو اتأخرت أو ما اتوثقتش لـ Cloud، الباكدج **شغالة 100%** على `npm` لكل مستخدمي n8n Self-Hosted فورًا وبتظهر صفحتها على `npmjs.com` و`github.com`!).*

---

## الخطوة 7: التحديثات المستقبلية + ربط الـ `sameAs`
- **لتحديث النسخة:** عدّل الكود ← غيّر `version` في `package.json` (مثلاً `1.0.1`) ← اعمل commit & push ← اعمل Release جديد `v1.0.1` على GitHub.
- **للسيو:** ضيف رابط صفحة بروفايلك على **npm** (`https://www.npmjs.com/~<username>`) وصفحة **n8n Creator** (أول ما تتعمل) في `Person.sameAs` على `ahmed-abdelhamed.com`، واضف `n8n-nodes-gutenberg-blocks` في صفحة `/developer/`!
