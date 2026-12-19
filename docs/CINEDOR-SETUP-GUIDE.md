# CINEDOR API: পুরো সেটআপ গাইড

এই গাইড দেখে যেকোনো **ওয়েবসাইট** বা **অ্যাপে** (Android, Flutter, Sketchware, Kodular, AI Studio) তোমার CINEDOR API লাগাতে পারবে।

**তোমার API-এর ঠিকানা:**
```
https://official.cinedor-api.workers.dev
```

**এই ফোল্ডারের ফাইলগুলো:**

| ফাইল | কী কাজে লাগে |
|---|---|
| `CINEDOR-SETUP-GUIDE.md` | এই গাইড |
| `cinedor-setup.json` | ছোট সেটআপ ফাইল: সব লিংক এক জায়গায়। অ্যাপ বানানোর লোক বা AI-কে দিলেই বুঝবে |
| `cinedor-openapi.json` | পুরো API-এর বিবরণ (OpenAPI)। Postman, Swagger, AI Studio, FlutterFlow, ChatGPT-এ **Import** করা যায় |
| `../examples/website.html` | রেডি ওয়েবসাইট পেজ: সার্চ, প্লেয়ার, এপিসোড, ডাউনলোড সব আছে |

---

## ধাপ ১: চাবি (API key) বানাও

API চালাতে একটা চাবি লাগে। চাবি ছাড়া অনুরোধ করলে `401` আসবে।

1. খোলো `https://official.cinedor-api.workers.dev/admin`, পাসওয়ার্ড দিয়ে ঢোকো।
2. **Keys** ট্যাবে **Create** চাপো।
3. নাম দাও, যেমন `My website` বা `My app`।
4. **Only these websites** ঘরটা:
   - **ওয়েবসাইটের চাবি হলে:** সাইটের ঠিকানা দাও, যেমন `https://mysite.com`। শেষে `/` দিবে না। তাহলে অন্য কেউ তোমার চাবি চুরি করে নিজের সাইটে লাগালে কাজ করবে না।
   - **অ্যাপের চাবি হলে:** ঘরটা **খালি** রাখো।
5. চাবিটা কপি করো। দেখতে এমন: `cd_xxxxxxxxxxxxxxxx`।

> **পরামর্শ:** প্রতিটা সাইট আর অ্যাপের জন্য **আলাদা চাবি** বানাও। কোনোটায় সমস্যা হলে শুধু সেটা বন্ধ করলেই হবে, বাকিগুলো চলবে।

প্রতিটা অনুরোধে চাবিটা এই হেডারে পাঠাতে হয়:
```
X-Api-Key: cd_xxxxxxxxxxxxxxxx
```

---

## ধাপ ২: API কিভাবে কাজ করে (৩ লাইনে)

1. **তালিকা নাও:** `/home`, `/list` বা `/search` থেকে মুভির তালিকা আসে। প্রতিটা মুভির সাথে `src` আর `id` থাকে।
2. **মুভি খোলো:** `/u/resolve`-এ ওই `src` আর `id` দিলে আসে `playerUrl` (তোমার Cinedor প্লেয়ার), স্ট্রিম, ডাউনলোড আর সিজনের তালিকা।
3. **চালাও:** `playerUrl` iframe বা WebView-এ খুললেই ভিডিও চলবে।

### সব লিংক

| কাজ | লিংক |
|---|---|
| API চালু আছে কিনা | `GET /health` (চাবি লাগে না) |
| অ্যাপের সেটিং | `GET /config` (চাবি লাগে না) |
| হোম পেজ | `GET /home` |
| ভাগ অনুযায়ী তালিকা | `GET /list?cat=movies&page=1` |
| খোঁজা | `GET /search?q=avatar` |
| মুভি/সিরিজ খোলা | `GET /u/resolve?src=s2&id=...&name=Avatar&year=2009&kind=movie` |
| একটা এপিসোড | `GET /u/episode?src=s2&id=...&se=1&ep=3&name=...` |
| প্লেয়ার পেজ | `/watch?src=s2&id=...&name=...` (সিরিজে `&se=1&ep=3`) |
| ডাউনলোড পেজের লিংক বানানো | `POST /links/generate` |
| লাইভ টিভি | `GET /tv` |

**ভাগগুলো (`cat`):** `new`, `movies`, `series`, `anime`, `bangla`, `hindi`, `korean`, `hollywood`

**শুধু একটা সার্ভার চাইলে:** লিংকের শেষে `&src=s2` জুড়ে দাও (`s1` থেকে `s7`; `s7` = MovieDokan + EXdokan 18+)।

### একটা মুভি দেখতে যেমন আসে
```json
{
  "src": "s2",
  "id": "/movie/avatar-2009",
  "name": "Avatar",
  "year": "2009",
  "poster": "https://.../avatar.jpg",
  "kind": "movie",
  "also": [{ "src": "s5", "id": "..." }]
}
```
`also` মানে একই মুভি অন্য সার্ভারেও আছে।

---

## ধাপ ৩: ওয়েবসাইটে লাগানো

### সবচেয়ে সহজ উপায়: রেডি পেজ
1. `examples/website.html` ফাইলটা খোলো।
2. এই দুইটা লাইন বদলাও:
   ```js
   var API = "https://official.cinedor-api.workers.dev";
   var KEY = "PUT_YOUR_API_KEY_HERE";   // এখানে ধাপ ১-এর চাবি
   ```
3. ফাইলটা সাইটে আপলোড করো: Netlify, GitHub Pages, Blogger, বা নিজের হোস্টিং।

এতেই হোম, সার্চ, প্লেয়ার, সিজন-এপিসোড আর ডাউনলোড সব চলবে।

### সবচেয়ে সহজ: Admin-এর "Website setup" ট্যাব
1. Admin খুলে **Website setup** ট্যাবে যাও।
2. সাইটের ঠিকানা দাও, তারপর **Make my setup** চাপো। চাবি নিজেই তৈরি হবে, আর শুধু তোমার সাইটে চলবে।
3. **Step 1**-এর কোড সাইটে একবার বসাও। কোনো ফাইল আপলোড করতে হবে না।
4. **Step 2**-এ মুভির নাম লিখলে লাইন তৈরি হবে। সেটা প্রতিটা পোস্টে বসাও।

### সাইট আগে থেকেই আছে, শুধু Watch আর Download বাটন লাগবে
1. সাইটের নিচে (`</body>`-এর আগে) একবার এটা বসাও। ফাইল আপলোড লাগবে না:
   ```html
   <script src="https://official.cinedor-api.workers.dev/links.js" data-key="cd_xxxxxxxx"></script>
   ```
2. (ঐচ্ছিক) চাইলে `examples/cinedor-links.js` নিজের সাইটে রেখেও চালাতে পারো, তখন `data-api="https://official.cinedor-api.workers.dev"` জুড়ে দিতে হবে।
3. প্রতিটা মুভির পোস্টে যেখানে বাটন চাও, সেখানে এক লাইন বসাও:
   ```html
   <div class="cinedor-links" data-title="Avatar" data-year="2009"></div>
   ```
   সিরিজ হলে: `data-kind="series"` জুড়ে দাও। তাহলে Season আর Episode বাছাইয়ের ঘর আসবে।

**অপশন:**
- `data-player="popup"`: Watch চাপলে প্লেয়ার পেজের উপরে বড় করে খুলবে।
- `data-lang="bn"`: ডাউনলোড পেজ বাংলায় খুলবে।

### নিজের সাইটে শুধু প্লেয়ার বসাতে চাইলে
```html
<iframe
  src="https://official.cinedor-api.workers.dev/watch?src=s2&id=MOVIE_ID&name=Avatar"
  allow="autoplay; fullscreen; picture-in-picture" allowfullscreen
  style="width:100%;aspect-ratio:16/9;border:0">
</iframe>
```

### JavaScript দিয়ে ডেটা আনা
```js
fetch("https://official.cinedor-api.workers.dev/search?q=avatar", {
  headers: { "X-Api-Key": "cd_xxxxxxxx" }
})
  .then(r => r.json())
  .then(j => console.log(j.items));
```

### ডাউনলোড বাটন
```js
fetch(API + "/links/generate", {
  method: "POST",
  headers: { "X-Api-Key": KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ src: item.src, externalId: item.id, title: item.name, poster: item.poster, year: item.year, kind: item.kind })
})
  .then(r => r.json())
  .then(j => { if (j.ok) location.href = API + j.link.url; });
```
এতে তোমার নিজের Cinedor ডাউনলোড পেজ খোলে, আর ফাইলের নাম হয় `Cinedor - নাম (1080p).mp4`।

> **WordPress/Blogger-এ:** একটা "Custom HTML" ব্লক নিয়ে `website.html`-এর `<style>`, `<div class="wrap">` আর `<script>` অংশ পেস্ট করো।

---

## ধাপ ৪: Android অ্যাপে লাগানো

অ্যাপের জন্য **আলাদা চাবি** নাও, আর তার Only these websites ঘর **খালি** রাখো।

### উপায় ক: WebView (সবচেয়ে সহজ)
প্লেয়ার পেজটা অ্যাপের ভেতরে খোলো।

**Kotlin:**
```kotlin
webView.settings.javaScriptEnabled = true
webView.settings.domStorageEnabled = true
webView.settings.mediaPlaybackRequiresUserGesture = false
webView.webChromeClient = WebChromeClient()   // full screen চালাতে লাগে
webView.loadUrl("https://official.cinedor-api.workers.dev/watch?src=s2&id=$id&name=$name")
```

### উপায় খ: নিজের প্লেয়ার (ExoPlayer / Media3)
1. `/u/resolve` থেকে `streamOptions` নাও।
2. যেগুলোর `type` হলো `mp4` বা `hls`, সেগুলোর `url` প্লেয়ারে দাও।
3. লিংকগুলো প্রায় **৩ ঘণ্টা** চলে। পরে চালাতে চাইলে আবার `/u/resolve` ডেকে নতুন লিংক নাও।

```kotlin
val req = Request.Builder()
    .url("https://official.cinedor-api.workers.dev/u/resolve?src=$src&id=$id&name=$name&kind=$kind")
    .header("X-Api-Key", API_KEY)
    .build()
OkHttpClient().newCall(req).execute().use { res ->
    val j = JSONObject(res.body!!.string())
    val streams = j.getJSONArray("streamOptions")
    // streams.getJSONObject(0).getString("url")  -> ExoPlayer-এ দাও
}
```

### Flutter
```dart
final res = await http.get(
  Uri.parse('https://official.cinedor-api.workers.dev/search?q=avatar'),
  headers: {'X-Api-Key': apiKey},
);
final items = jsonDecode(res.body)['items'];
// প্লেয়ার: webview_flutter দিয়ে item-এর playerUrl খোলো
```

### Sketchware / Kodular / Niotron (কোড ছাড়া)
1. **RequestNetwork** (Sketchware) বা **Web** (Kodular) কম্পোনেন্ট নাও।
2. **Headers**-এ বসাও: `X-Api-Key` = তোমার চাবি।
3. URL দাও: `https://official.cinedor-api.workers.dev/search?q=` + সার্চের লেখা।
4. উত্তর থেকে `items` তালিকা নিয়ে পোস্টার আর নাম দেখাও।
5. কোনো মুভিতে চাপলে **WebView**-এ খোলো:
   `https://official.cinedor-api.workers.dev/watch?src=` + src + `&id=` + id + `&name=` + name

---

## ধাপ ৫: অ্যাপ চালু হওয়ার সময় `/config` পড়ো

Admin-এর **App config**-এ যা বদলাবে, সেটা অ্যাপ নতুন আপডেট ছাড়াই পেয়ে যাবে:

| `/config`-এর ঘর | কী করবে |
|---|---|
| `maintenanceMode: true` | `maintenanceMessage` দেখিয়ে অ্যাপ থামাও |
| `notice.enabled: true` | `notice.title` আর `notice.message` পপআপে দেখাও |
| `appUpdate.minVersion` | অ্যাপের ভার্সন এর চেয়ে কম হলে `appUpdate.updateUrl` দেখিয়ে আপডেট করতে বলো |
| `features.liveTv: false` | লাইভ টিভির বাটন লুকাও |
| `ads.enabled` | বিজ্ঞাপন চালু বা বন্ধ |

---

## ধাপ ৬: AI বা টুলে ইমপোর্ট

- **Postman:** Import চেপে `cinedor-openapi.json` দাও। সব লিংক তৈরি হয়ে যাবে। Authorization-এ API Key দাও: `X-Api-Key`।
- **AI Studio / ChatGPT / Claude:** `cinedor-setup.json` বা `cinedor-openapi.json` ফাইল দিয়ে বলো:
  "এই API দিয়ে আমার জন্য একটা মুভি অ্যাপ বানাও।"
- **FlutterFlow / Swagger:** `cinedor-openapi.json` ইমপোর্ট করো।

---

## ধাপ ৭: Admin-এ জরুরি সেটিং

| জায়গা | কী করবে |
|---|---|
| **Settings → Key required** | চালু রাখো, তাহলে চাবি ছাড়া কেউ API চালাতে পারবে না |
| **App config → Player → Allow iframe embed** | চালু রাখো, তাহলে অন্য সাইটে প্লেয়ার চলবে |
| **App config → Player → Allowed embed domains** | শুধু তোমার সাইটগুলোর ঠিকানা দাও, তাহলে অন্যরা তোমার প্লেয়ার বসাতে পারবে না |
| **App config → Player → Lock to my player** | চালু রাখো, তাহলে ভিডিও লিংক শুধু তোমার প্লেয়ারে চলবে |
| **Settings → Default download link expiry** | ডাউনলোড লিংক কতক্ষণ চলবে |
| **Keys → Requests per minute** | একটা চাবি মিনিটে কতবার ডাকতে পারবে |

---

## সমস্যা হলে

| যা দেখাচ্ছে | মানে | কী করবে |
|---|---|---|
| `401 API key needed` | চাবি পাঠানো হয়নি | হেডারে `X-Api-Key` দাও |
| `401 Wrong API key` | চাবি ভুল | Admin → Keys থেকে আবার কপি করো |
| `403 This website is not allowed for this key` | সাইটের ঠিকানা চাবির তালিকায় নাই | Keys-এ Only these websites ঠিক করো (`https://` সহ, শেষে `/` ছাড়া) |
| `403 This key is turned off` / `expired` | চাবি বন্ধ বা মেয়াদ শেষ | Keys-এ চালু করো বা নতুন বানাও |
| `429 Too many requests` | খুব বেশিবার ডাকা হয়েছে | ১ মিনিট পর আবার চেষ্টা করো, বা Keys-এ Requests per minute বাড়াও |
| প্লেয়ার সাদা বা খালি | iframe বন্ধ | App config → Allow iframe embed চালু করো |
| `Playback is locked to CINEDOR Player only` | ভিডিও লিংক পুরনো বা প্লেয়ারের বাইরে খোলা | আবার `/u/resolve` ডেকে নতুন লিংক নাও |
| তালিকা খালি | সার্ভার বন্ধ | Admin → Servers-এ দেখো কোনটা লাল |

---

## মনে রাখো

- **চাবি:** কাউকে দিও না। ওয়েবসাইটের চাবিতে সবসময় Only these websites দিও।
- **API-এর ঠিকানা:** কখনো বদলালে `website.html`, অ্যাপ আর `cinedor-setup.json`-এ নতুন ঠিকানা বসাতে হবে।
- **সার্ভার:** কোনো সার্ভার বন্ধ থাকলে API নিজেই অন্য সার্ভার থেকে মুভি আনে। একই মুভি কোন কোন সার্ভারে আছে, সেটা `also`-তে দেখায়।

---

## MovieBox (Cinedor 1) "HTTP 429" দেখালে — Vercel relay

Cloudflare থেকে MovieBox প্রায়ই "HTTP 429" দেয়। সমাধান: Vercel-এ একটা ছোট relay।
পুরো ধাপে ধাপে গাইড: [`relay-vercel/README.md`](../relay-vercel/README.md)।
Admin → **Settings** → **MovieBox relay (Cinedor 1)** থেকে ঠিকানা আর key বসাও,
তারপর **Test the relay**।
