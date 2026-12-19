# CINEDOR MovieBox Relay (Vercel) — সেটআপ গাইড

**কেন লাগবে:** MovieBox (Cinedor 1 / S1) প্রায়ই Cloudflare-এর সার্ভারকে "HTTP 429"
(আস্তে চালাও) বলে দেয়। এই relay টা Vercel-এ চলে, আর Worker-এর হয়ে MovieBox-কে
জিজ্ঞেস করে। শুধু ছোট তথ্য (নাম, পোস্টার, লিংক) এর ভেতর দিয়ে যায় — **ভিডিও যায় না**,
ভিডিও আগের মতো Cloudflare দিয়েই চলে।

relay বন্ধ হলে বা কাজ না করলে Worker নিজে থেকেই আগের মতো সরাসরি MovieBox-এ যায়,
তাই API কখনো পুরো বন্ধ হবে না।

এই ফোল্ডারে ৩টা ফাইল:

| ফাইল | কাজ |
|---|---|
| `api/relay.js` | আসল relay কোড |
| `vercel.json` | সার্ভার সিঙ্গাপুরে চালায় (বাংলাদেশের কাছে, তাই দ্রুত) |
| `package.json` | Vercel-কে বলে এটা একটা ছোট Node প্রজেক্ট |

---

## ধাপ ১ — Admin থেকে একটা key বানাও

1. `https://official.cinedor-api.workers.dev/admin` এ ঢোকো।
2. **Settings** ট্যাব → নিচে **MovieBox relay (Cinedor 1)** কার্ড।
3. **Make a key** চাপো → **Copy** চাপো।
4. key টা ফোনের Notes-এ রেখে দাও (পরে ২ জায়গায় লাগবে)।

## ধাপ ২ — GitHub-এ relay-এর জন্য আলাদা repo

1. github.com → উপরে **+** → **New repository**।
2. নাম দাও: `cinedor-relay` → **Private** বাছো → **Create repository**।
3. **creating a new file** লিংকে চাপো (বা **Add file → Create new file**)।
4. ফাইলের নামের ঘরে লেখো: `api/relay.js`
   (`/` লিখলে GitHub নিজেই `api` ফোল্ডার বানাবে)।
5. এই repo-র `relay-vercel/api/relay.js` ফাইলের **পুরো কোড** কপি করে paste করো →
   **Commit changes**।
6. আবার **Add file → Create new file** → নাম `vercel.json` → নিচের লেখা paste → Commit:
   ```json
   {
     "regions": ["sin1"]
   }
   ```
7. আবার **Add file → Create new file** → নাম `package.json` → নিচের লেখা paste → Commit:
   ```json
   {
     "name": "cinedor-relay",
     "private": true
   }
   ```

শেষে repo-তে থাকবে: `api/relay.js`, `vercel.json`, `package.json`।

## ধাপ ৩ — আলাদা Vercel account খুলে চালু করো

1. vercel.com → **Sign Up** → **Hobby** (ফ্রি) বাছো → নাম দাও।
2. **নতুন একটা ইমেইল দিয়ে** account খোলো (তোমার মূল সাইটের Vercel account না)।
3. ঢোকার পর **Add New… → Project**।
4. **Import Git Repository** → **Continue with GitHub** / **Install** চাপো →
   শুধু `cinedor-relay` repo টা বাছো (**Only select repositories**) → Install।
5. লিস্টে `cinedor-relay` এর পাশে **Import** চাপো।
6. **Environment Variables** খোলো:
   - **Key (Name):** `RELAY_KEY`
   - **Value:** ধাপ ১-এর key টা paste করো
   - **Add** চাপো
7. **Deploy** চাপো। ১ মিনিটের মধ্যে "Congratulations" আসবে।
8. **Continue to Dashboard** → উপরে **Domains**-এ যে ঠিকানা আছে সেটা কপি করো,
   যেমন: `https://cinedor-relay.vercel.app`

## ধাপ ৪ — relay চলছে কিনা দেখো

ব্রাউজারে খোলো (নিজের ঠিকানা বসিয়ে):

```
https://cinedor-relay.vercel.app/api/relay?ping=1
```

দেখাবে: `{"ok":true,"relay":"cinedor","keySet":true}`

- `keySet:false` আসলে → Vercel-এ RELAY_KEY ঠিকমতো দেওয়া হয়নি। Vercel → Project →
  **Settings → Environment Variables**-এ ঠিক করো → **Deployments** → সবচেয়ে উপরেরটার
  **⋯ → Redeploy**।
- Vercel-এর লগইন পেজ আসলে → Project → **Settings → Deployment Protection** →
  **Vercel Authentication** বন্ধ করো → Save।
- 404 আসলে → GitHub-এ ফাইলের নাম ঠিক `api/relay.js` কিনা দেখো।

## ধাপ ৫ — Admin-এ relay বসাও

1. Admin → **Settings** → **MovieBox relay (Cinedor 1)**।
2. **Relay address:** Vercel-এর ঠিকানা paste (যেমন `https://cinedor-relay.vercel.app`)।
3. **Relay key:** ধাপ ১-এর একই key paste।
4. **Save** → তারপর **Test the relay**।
5. সবুজ লেখা **"Working: MovieBox answers through the relay."** আসলে কাজ শেষ। ✅

এখন **Servers** ট্যাবে Cinedor 1 (MovieBox) আবার কাজ করার কথা।

---

## সমস্যা হলে

| Test-এ যা লেখা আসে | মানে / কী করবে |
|---|---|
| No CINEDOR relay at this address | ঠিকানা ভুল। ধাপ ৪-এর ping লিংক খুলে দেখো |
| RELAY_KEY is not set on Vercel | Vercel-এ RELAY_KEY দাও, তারপর Redeploy |
| Relay said: Wrong relay key | Admin আর Vercel-এ key এক না। একই key দুই জায়গায় বসাও |
| MovieBox also asked it to slow down (HTTP 429) | relay ঠিক আছে, কিন্তু MovieBox Vercel-কেও আটকাচ্ছে। কয়েক মিনিট পর আবার Test করো; বারবার আসলে জানাও |
| MovieBox sent no login | MovieBox উত্তর দিয়েছে কিন্তু লগইন দেয়নি। কিছুক্ষণ পর আবার চেষ্টা করো |

**relay বন্ধ করতে:** Admin-এ Relay address এর ঘর খালি করে **Save**।
Worker আবার আগের মতো সরাসরি MovieBox-এ যাবে।

**নিরাপত্তা:** RELAY_KEY ছাড়া কেউ এই relay ব্যবহার করতে পারবে না, আর এটা শুধু
MovieBox-এর API-তেই যায় — অন্য কোনো সাইটে না। key কাউকে দিও না।
