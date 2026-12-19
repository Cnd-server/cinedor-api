# CINEDOR S1 সার্ভার (Hugging Face) — সেটআপ গাইড

**কেন লাগবে:** MovieBox (Cinedor 1) এর ভিডিও লিংক শুধু সেই সার্ভার থেকে খোলে, যে সার্ভার
লিংকটা এনেছে। আর MovieBox Cloudflare-কে ঢুকতেই দেয় না। তাই Hugging Face-এ একটা ফ্রি
সার্ভার চালাব — সে-ই লিংক আনবে, সে-ই ভিডিও চালাবে (ঠিক AI Studio-র মতো)।

- পুরো ফ্রি, **কোনো কার্ড লাগে না**।
- শুধু **২টা ফাইল** বানাতে হবে: `Dockerfile` আর `server.js`।
- এই সার্ভার শুধু S1 (MovieBox) এর জন্য। বাকি সার্ভার আগের মতো Cloudflare দিয়েই চলে।

---

## ধাপ ১ — নতুন Hugging Face account

1. huggingface.co → **Sign Up**।
2. **নতুন একটা ইমেইল** দিয়ে account খোলো (আলাদা রাখা নিরাপদ)।
3. ইমেইলে যাওয়া লিংকে চাপ দিয়ে account **verify** করো (না করলে Space বানানো যায় না)।

## ধাপ ২ — Space বানাও

1. উপরে ডানে প্রোফাইল ছবি → **New Space**।
2. **Space name:** `cinedor-s1`
3. **Select the Space SDK:** **Docker** → **Blank**।
4. **Space hardware:** **CPU basic · FREE** (যেটা আগে থেকেই বাছা থাকে)।
5. **Public** রাখো (Private করলে Worker ঢুকতে পারবে না। কোডে কোনো গোপন জিনিস নেই)।
6. **Create Space** চাপো।

## ধাপ ৩ — গোপন key বসাও

1. Space এর উপরে **Settings** ট্যাব।
2. নিচে **Variables and secrets** → **New secret**।
3. **Name:** `RELAY_KEY`
4. **Value:** আগের key টাই দাও (Vercel-এ যেটা দিয়েছিলে — Notes-এ রাখা)।
   নতুন বানাতে চাইলে Admin → Settings → **Make a key** → Copy।
5. **Save** চাপো।

## ধাপ ৪ — ২টা ফাইল বানাও

Space এর **Files** ট্যাব → **+ Contribute** (বা **Add file**) → **Create a new file**।

**ফাইল ১:** নাম `Dockerfile` → নিচের লেখা paste → নিচে **Commit new file to main**:

```
FROM node:20-alpine
WORKDIR /app
COPY server.js .
ENV PORT=7860
EXPOSE 7860
USER node
CMD ["node", "server.js"]
```

**ফাইল ২:** আবার **Create a new file** → নাম `server.js` → এই repo-র
`relay-hf/server.js` ফাইলের **পুরো কোড** paste → **Commit new file to main**।

(README.md ফাইল আগে থেকেই আছে, ওটা বদলাতে হবে না।)

## ধাপ ৫ — চালু হওয়ার জন্য অপেক্ষা

- **App** ট্যাবে উপরে লেখা **Building** দেখাবে। ২–৫ মিনিট লাগে।
- **Running** (সবুজ) হলে App ট্যাবে দেখাবে: **"CINEDOR S1 Server ✅"**।
- **Build error** / **Runtime error** দেখালে স্ক্রিনশট দাও।

## ধাপ ৬ — Space এর ঠিকানা নাও

ঠিকানা হয় এমন: `https://তোমার-ইউজারনেম-cinedor-s1.hf.space`

খুঁজে পেতে: Space এর উপরে ডানে **⋮** → **Embed this Space** → **Direct URL** কপি।

চেক করো (ব্রাউজারে):
```
https://তোমার-ইউজারনেম-cinedor-s1.hf.space/api/relay?ping=1
```
দেখাবে: `{"ok":true,"relay":"cinedor","files":true,"keySet":true}`
- `keySet:false` → ধাপ ৩ আবার করো, তারপর Settings → **Restart this Space**।

## ধাপ ৭ — Admin-এ বসাও

1. Admin → **Settings** → **MovieBox relay (Cinedor 1)**।
2. **Relay address:** Vercel এর ঠিকানা মুছে Space এর ঠিকানা দাও।
3. **Relay key:** নতুন key বানিয়ে থাকলে সেটা দাও; একই key হলে খালি রাখো।
4. **Save** → **Test the relay** → **Test S1 video**।
5. **"Through the S1 server: ✅ 206"** আর **"WORKING: S1 videos play and download…"** আসলে কাজ শেষ। 🎉

---

## মনে রাখো

- কেউ ২ দিন S1 ব্যবহার না করলে Space ঘুমিয়ে যায়। পরের বার কেউ ঢুকলে নিজেই জাগে
  (প্রথমবার ৩০–৬০ সেকেন্ড লাগতে পারে)।
- Space বন্ধ/ঘুমন্ত/ব্লক হলে শুধু S1 এর ভিডিও আটকাবে — বাকি সব আগের মতো চলবে।
- Vercel relay এখন আর লাগবে না। চাইলে রেখে দিতে পারো (কোনো খরচ নেই)।
