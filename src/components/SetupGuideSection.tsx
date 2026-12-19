import { useState } from 'react';
import { Check, Copy, Lock, Smartphone, Globe, FileJson, Play } from 'lucide-react';

export function SetupGuideSection() {
  const [copiedId, setCopiedId] = useState('');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com';

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const configUrl = `${origin}/api/u/config`;
  const iframeCode = `<iframe\n  src="${origin}/watch?src=s1&id=lucifer-UQASHYbVPB2"\n  width="100%"\n  height="480"\n  frameborder="0"\n  allowfullscreen\n  allow="autoplay; fullscreen; picture-in-picture">\n</iframe>`;

  const webJsCode = `// 1. Load live Remote Config JSON (servers, player, ads, update)
const cfg = await fetch("${configUrl}").then(r => r.json());

if (cfg.maintenanceMode) {
  alert(cfg.maintenanceMessage || "Under maintenance");
} else {
  // 2. Search movies using endpoints from JSON
  const res = await fetch(\`\${cfg.apiBaseUrl}/api/u/search?q=pushpa\`);
  const { items } = await res.json();

  // 3. Play ONLY inside CINEDOR Player (direct raw URLs are blocked!)
  const first = items[0];
  const playerUrl = \`\${cfg.apiBaseUrl}/watch?src=\${first.src}&id=\${encodeURIComponent(first.id)}\`;
  document.getElementById("playerFrame").src = playerUrl;
}`;

  const androidCode = `// Android (Kotlin) — 1. Fetch Remote JSON on App Start
val configUrl = "${configUrl}"
val req = Request.Builder().url(configUrl).build()
val json = JSONObject(client.newCall(req).execute().body!!.string())
val apiBase = json.getString("apiBaseUrl")
val maintenance = json.getBoolean("maintenanceMode")

// 2. Play video strictly inside your WebView using CINEDOR Player
val playerUrl = "$apiBase/watch?src=$src&id=\${Uri.encode(id)}&name=\${Uri.encode(title)}"
webView.settings.javaScriptEnabled = true
webView.settings.mediaPlaybackRequiresUserGesture = false
webView.loadUrl(playerUrl)`;

  const flutterCode = `// Flutter (Dart) — 1. Load Remote JSON
final res = await http.get(Uri.parse('${configUrl}'));
final cfg = jsonDecode(res.body);
final apiBase = cfg['apiBaseUrl'];

// 2. Open locked CINEDOR Player in WebView
final playerUrl = '\$apiBase/watch?src=\$src&id=\${Uri.encodeComponent(id)}';
// Load playerUrl inside WebViewController (javaScriptMode: unrestricted)`;

  const sampleJson = `{
  "appName": "CINEDOR",
  "apiBaseUrl": "${origin}",
  "maintenanceMode": false,
  "player": {
    "brandName": "CINEDOR",
    "accentColor": "#E50914",
    "watermarkEnabled": true,
    "watermarkText": "CINEDOR",
    "lockToMyPlayer": true,
    "allowIframeEmbed": true,
    "allowedEmbedOrigins": "",
    "proxyMode": "auto",
    "defaultQuality": "best"
  },
  "endpoints": {
    "config": "${origin}/api/u/config",
    "home": "${origin}/api/u/home",
    "search": "${origin}/api/u/search?q={query}",
    "resolve": "${origin}/api/u/resolve?src={src}&id={id}",
    "playerEmbed": "${origin}/watch?src={src}&id={id}"
  }
}`;

  const renderCopyBtn = (id: string, text: string) => (
    <button
      type="button"
      onClick={() => copy(id, text)}
      className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-[11px] font-medium text-[#F2F2F3] cursor-pointer shrink-0"
    >
      {copiedId === id ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
      {copiedId === id ? 'Copied' : 'Copy'}
    </button>
  );

  return (
    <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3] flex items-center gap-2">
          <Lock className="w-5 h-5 text-[#E50914] shrink-0" />
          <span>API, Remote JSON &amp; Locked Player Setup Guide (বাংলা &amp; English)</span>
        </h2>
        <p className="text-xs text-[#A3A3AB] leading-relaxed">
          Complete setup rules for connecting any external App or Website while keeping playback strictly locked inside your CINEDOR Player.
          {' '}/ অন্য যেকোনো App বা Website-এ API এবং Remote JSON সেটআপ ও ভিডিও শুধু আপনার প্লেয়ারে চালানোর পূর্ণাঙ্গ নিয়ম।
        </p>
      </div>

      {/* Player Lock Rules — Bilingual */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#E50914]/35 space-y-2">
          <div className="font-bold text-sm text-[#F2F2F3]">🔒 Player-Only Lock Rules (English)</div>
          <ul className="space-y-1.5 text-[#C8C8D0] list-disc pl-4 leading-relaxed">
            <li>When <strong>Lock to My Player Only</strong> is enabled in Admin → Remote JSON Config, raw CDN stream URLs are hidden and signed with expiring HMAC tokens.</li>
            <li>Anyone pasting a stream link into VLC, MX Player, IDM, or another website&apos;s <code>&lt;video&gt;</code> tag gets <strong>HTTP 403 Forbidden</strong>.</li>
            <li>Always play videos via <code>/watch?src=...&amp;id=...</code> (in an <code>iframe</code> on websites or a WebView inside Android/Flutter apps).</li>
            <li>Optional: fill <strong>Allowed Embed Domains</strong> in Admin so only your own domain can embed the player.</li>
          </ul>
        </div>
        <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#E50914]/35 space-y-2">
          <div className="font-bold text-sm text-[#F2F2F3]">🔒 শুধু আপনার প্লেয়ারে চলার নিয়ম (বাংলা)</div>
          <ul className="space-y-1.5 text-[#C8C8D0] list-disc pl-4 leading-relaxed">
            <li>অ্যাডমিন প্যানেলের <strong>Remote JSON Config</strong> থেকে <strong>Lock to My Player Only</strong> চালু থাকলে আসল CDN ভিডিও লিংক লুকানো থাকে ও মেয়াদযুক্ত HMAC টোকেন দিয়ে লক করা হয়।</li>
            <li>কেউ সরাসরি লিংক কপি করে VLC, MX Player, IDM বা অন্য কোনো ওয়েবসাইটের প্লেয়ারে চালাতে চাইলে <strong>HTTP 403 Blocked</strong> দেখাবে।</li>
            <li>ওয়েবসাইটে <code>iframe</code> দিয়ে এবং Android/Flutter অ্যাপে WebView-তে শুধুমাত্র <code>/watch?src=...&amp;id=...</code> লিংক দিয়ে ভিডিও চালাবেন।</li>
            <li>চাইলে অ্যাডমিন থেকে <strong>Allowed Embed Domains</strong>-এ শুধু আপনার ডোমেইন দিয়ে দিলে অন্য কোনো সাইটে এমবেডও বন্ধ হয়ে যাবে।</li>
          </ul>
        </div>
      </div>

      {/* Step 1: Remote JSON URL */}
      <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm text-[#F2F2F3] flex items-center gap-2">
            <FileJson className="w-4 h-4 text-[#E50914]" />
            <span>Step 1 · Remote JSON URL (ধাপ ১ · রিমোট JSON লিংক)</span>
          </div>
          {renderCopyBtn('cfgUrl', configUrl)}
        </div>
        <p className="text-[#A3A3AB]">
          EN: Fetch this URL whenever your app or website opens to load server status, maintenance mode, updates, notices, ads, and player branding automatically.
          <br />
          BN: আপনার App বা Website ওপেন হলেই এই লিংক কল করলে সার্ভার লিস্ট, মেইনটেনেন্স মোড, অ্যাপ আপডেট, নোটিশ, অ্যাড এবং প্লেয়ার ডিজাইন অটোমেটিক সেটআপ হয়ে যাবে।
        </p>
        <code className="block bg-[#17171B] border border-[#26262C] rounded-lg px-3 py-2 font-mono text-[#2FBF71] break-all">
          {configUrl}
        </code>
        <div className="flex items-center justify-between pt-1">
          <span className="text-[#A3A3AB] font-medium">Sample JSON Structure / নমুনা JSON:</span>
          {renderCopyBtn('sampleJson', sampleJson)}
        </div>
        <pre className="bg-[#17171B] border border-[#26262C] rounded-lg p-3 font-mono text-[#C8C8D0] overflow-x-auto max-h-56">
          {sampleJson}
        </pre>
      </div>

      {/* Step 2: Website Iframe + JS */}
      <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm text-[#F2F2F3] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#E50914]" />
            <span>Step 2 · Website Setup (ধাপ ২ · ওয়েবসাইটে সেটআপ)</span>
          </div>
          {renderCopyBtn('iframe', iframeCode)}
        </div>
        <p className="text-[#A3A3AB]">
          EN: Paste the embed snippet on any movie page to play exclusively inside CINEDOR Player.
          {' '}/ BN: যেকোনো মুভি পেজে নিচের <code>iframe</code> কোড বসালে ভিডিও শুধু আপনার ব্র্যান্ডেড প্লেয়ারেই চলবে।
        </p>
        <pre className="bg-[#17171B] border border-[#26262C] rounded-lg p-3 font-mono text-[#C8C8D0] overflow-x-auto">
          {iframeCode}
        </pre>
        <div className="flex items-center justify-between pt-1">
          <span className="text-[#A3A3AB] font-medium">JavaScript API + Remote JSON Example:</span>
          {renderCopyBtn('webJs', webJsCode)}
        </div>
        <pre className="bg-[#17171B] border border-[#26262C] rounded-lg p-3 font-mono text-[#C8C8D0] overflow-x-auto">
          {webJsCode}
        </pre>
      </div>

      {/* Step 3: Android & Flutter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-sm text-[#F2F2F3] flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#E50914]" />
              <span>Android (Kotlin / WebView)</span>
            </div>
            {renderCopyBtn('android', androidCode)}
          </div>
          <p className="text-[#A3A3AB]">
            EN: Load JSON on splash screen, then play every movie/episode in WebView with <code>/watch</code>.
            <br />
            BN: অ্যাপ চালু হলে JSON লোড করুন এবং প্রতিটি মুভি/এপিসোড WebView-তে <code>/watch</code> দিয়ে চালান।
          </p>
          <pre className="bg-[#17171B] border border-[#26262C] rounded-lg p-3 font-mono text-[#C8C8D0] overflow-x-auto">
            {androidCode}
          </pre>
        </div>

        <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-sm text-[#F2F2F3] flex items-center gap-2">
              <Play className="w-4 h-4 text-[#E50914]" />
              <span>Flutter (Dart / WebView)</span>
            </div>
            {renderCopyBtn('flutter', flutterCode)}
          </div>
          <p className="text-[#A3A3AB]">
            EN: Use <code>http.get</code> for Remote Config and open <code>/watch</code> in <code>webview_flutter</code>.
            <br />
            BN: <code>http.get</code> দিয়ে JSON এনে <code>webview_flutter</code>-এ <code>/watch</code> লিংক ওপেন করুন।
          </p>
          <pre className="bg-[#17171B] border border-[#26262C] rounded-lg p-3 font-mono text-[#C8C8D0] overflow-x-auto">
            {flutterCode}
          </pre>
        </div>
      </div>

      {/* Quick Admin Note */}
      <div className="p-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs text-[#C8C8D0] leading-relaxed">
        <strong>Admin Tip / অ্যাডমিন টিপস:</strong> Open <strong>Admin Console → Remote JSON Config</strong> to edit app name, colors, watermark, server on/off switches, maintenance mode, force update, ads, and player lock — every connected app and website updates automatically within 60 seconds (or immediately with <code>?fresh=1</code>).
        {' '}/ <strong>অ্যাডমিন প্যানেল → রিমোট JSON কনফিগ</strong> থেকে যেকোনো কিছু পরিবর্তন করলেই সব কানেক্টেড App ও Website-এ অটোমেটিক আপডেট হয়ে যাবে।
      </div>
    </div>
  );
}
