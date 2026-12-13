# NOORAA Online Shop — শুরু করার ফাইল

এই প্রজেক্টটি GitHub + Cloudflare Pages + Workers + D1 ব্যবহার করে।
Cloudflare R2 ব্যবহার করা হয়নি। Product image-এর জন্য আপাতত বাহ্যিক image URL ব্যবহার করা হয়েছে।

## ফোল্ডার
- `public/` — Customer website
- `worker/index.js` — Backend API
- `schema.sql` — D1 database tables
- `wrangler.toml` — Cloudflare Worker configuration

## Android Chrome থেকে সেটআপের ক্রম
1. GitHub-এ `nooraa-shop` নামে একটি নতুন repository তৈরি করুন।
2. ZIP Extract করে সব ফাইল repository-তে Upload করুন।
3. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git।
4. GitHub repository নির্বাচন করুন। Build command ফাঁকা রাখুন, Build output directory দিন `public`।
5. Pages deploy হলে `*.pages.dev` ঠিকানা পাবেন।
6. Cloudflare Dashboard → Workers & Pages → Create Worker। Worker-এ `worker/index.js` কোড দিন এবং Deploy করুন।
7. Worker Settings → Bindings → D1 Database binding যোগ করুন:
   - Variable name: `DB`
   - আপনার তৈরি D1 database নির্বাচন করুন।
8. Worker Settings → Variables and Secrets-এ Secret যোগ করুন:
   - `JWT_SECRET` — দীর্ঘ, এলোমেলো গোপন মান
   - `ADMIN_SETUP_KEY` — আলাদা দীর্ঘ গোপন মান
   - `ALLOWED_ORIGIN` — আপনার Pages URL, যেমন `https://your-project.pages.dev`
9. D1 → Console-এ `schema.sql`-এর SQL চালান।
10. Worker URL-টি `public/app.js` ফাইলের একদম উপরের `API_BASE`-এ বসান।
11. Pages-এ আবার commit/push করুন।

## প্রথম Admin তৈরি
Worker deploy ও D1 schema চালানোর পর নিচের API-তে POST করুন:
`https://YOUR-WORKER.workers.dev/api/setup-admin`

JSON body:
```json
{
  "setupKey": "আপনার ADMIN_SETUP_KEY",
  "name": "NOORAA Admin",
  "email": "আপনার ইমেইল",
  "password": "কমপক্ষে 12 অক্ষরের শক্তিশালী পাসওয়ার্ড"
}
```
এই setup endpoint একবারই Admin তৈরি করতে দেবে। Admin login একই Login পেজ থেকে হবে।

## গুরুত্বপূর্ণ
- `JWT_SECRET` ও `ADMIN_SETUP_KEY` কখনো GitHub-এ লিখবেন না।
- bKash/Nagad এখন checkout-এ payment method হিসেবে দেখানো আছে; প্রকৃত payment collection চালুর আগে অনুমোদিত Merchant API integration প্রয়োজন।
- এই starter-এ image URL দেওয়া যায়; Cloudinary upload API পরের ধাপে যুক্ত করতে হবে।
- Production-এ চালুর আগে নিজের domain, privacy/return policy, courier charge, payment merchant account এবং security testing সম্পন্ন করুন।
