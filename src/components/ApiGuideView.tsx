import { useState } from 'react';
import {
  BookOpen,
  Play,
  Copy,
  Check,
  Terminal,
  Server,
  Link2,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import type { LangCode, ServerId } from '../types/cinedor';
import { SetupGuideSection } from './SetupGuideSection';
import { PlayerTesterCard } from './PlayerTesterCard';

interface ApiGuideViewProps {
  lang: LangCode;
  onOpenDownloadPage: (linkId: string, token: string) => void;
}

type PresetId = 'config' | 'home' | 'search' | 'resolve' | 'servers' | 'generate';

interface PresetDef {
  id: PresetId;
  method: 'GET' | 'POST';
  path: string;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
}

const PRESETS: PresetDef[] = [
  {
    id: 'config',
    method: 'GET',
    path: '/api/u/config',
    labelEn: 'Remote JSON Config',
    labelBn: 'রিমোট JSON কনফিগ',
    descEn: 'Live admin-controlled setup JSON for external apps, websites, and player branding.',
    descBn: 'অন্য যেকোনো App বা Website অটো-সেটআপের জন্য অ্যাডমিন নিয়ন্ত্রিত JSON।',
  },
  {
    id: 'home',
    method: 'GET',
    path: '/api/u/home',
    labelEn: 'Mixed Home Feed',
    labelBn: 'মিক্সড হোম ক্যাটালগ',
    descEn: 'Interleaves titles across S2, S5, S6, S4, S3, and RT in one response.',
    descBn: 'এক সাথে S2, S5, S6, S4, S3 এবং RT সার্ভার থেকে মিশ্রিত মুভি ও সিরিজ আনে।',
  },
  {
    id: 'search',
    method: 'GET',
    path: '/api/u/search',
    labelEn: 'Multi-Server Search',
    labelBn: 'সব সার্ভারে সার্চ',
    descEn: 'Searches S2, S5, S6, S4, S3, and RT in parallel and merges twins.',
    descBn: 'এক ক্লিকে সব সার্ভার থেকে একই মুভির লিংক ও টুইন ম্যাচ করে।',
  },
  {
    id: 'resolve',
    method: 'GET',
    path: '/api/u/resolve',
    labelEn: 'Resolve All Servers',
    labelBn: 'এক মুভির সব সার্ভার লিংক',
    descEn: 'Returns separated Downloads, Streams, Qualities, and Subtitles across servers.',
    descBn: 'একটি মুভির সব সার্ভারের ডাউনলোড ও স্ট্রিম আলাদা করে দেখায়।',
  },
  {
    id: 'servers',
    method: 'GET',
    path: '/api/u/servers',
    labelEn: 'Live Server Health',
    labelBn: 'সার্ভার হেলথ স্টেটাস',
    descEn: 'Shows real latency, availability, and error status for all servers.',
    descBn: 'কোন সার্ভার চালু, ধীর বা বন্ধ আছে তার লাইভ অবস্থা দেখায়।',
  },
  {
    id: 'generate',
    method: 'POST',
    path: '/api/links/generate',
    labelEn: 'Generate Secure Link',
    labelBn: '১টি ডাউনলোড লিংক তৈরি',
    descEn: 'Creates an HMAC-SHA256 tokenized CINEDOR download page URL.',
    descBn: 'সুরক্ষিত ও মেয়াদযুক্ত ডাউনলোড পেজের লিংক (/d/...) তৈরি করে।',
  },
];

const SERVER_GUIDE_ROWS: Array<{
  code: string;
  name: string;
  givesEn: string;
  givesBn: string;
  roleEn: string;
  roleBn: string;
}> = [
  {
    code: 'S2',
    name: 'Cinedor Server 2',
    givesEn: 'Direct MP4 Downloads + HLS (.m3u8) Streams + Episodes',
    givesBn: 'সরাসরি MP4 ডাউনলোড ফাইল + HLS (.m3u8) স্ট্রিম + সিরিজ এপিসোড',
    roleEn: 'Primary catalog & reliable direct MP4 source',
    roleBn: 'মূল ক্যাটালগ ও সরাসরি MP4 ডাউনলোডের প্রধান উৎস',
  },
  {
    code: 'S3',
    name: 'Cinedor Server 3 (BDHD)',
    givesEn: '1-Click Instant MP4 Direct Downloads (720p / 1080p)',
    givesBn: '১-ক্লিক ডাইরেক্ট MP4 ডাউনলোড ফাইল (720p / 1080p)',
    roleEn: 'WordPress instant.xdl direct MP4 mirror & auto-twin',
    roleBn: 'দ্রুত ডাইরেক্ট MP4 মিরর ও স্বয়ংক্রিয় টুইন সার্ভার',
  },
  {
    code: 'S4',
    name: 'MovieNestBD',
    givesEn: 'Web Player Embeds + Source Download Pages + Subtitles',
    givesBn: 'ওয়েব প্লেয়ার স্ট্রিম + সোর্স ডাউনলোড পেজ + সাবটাইটেল',
    roleEn: 'Multi-language Movie/Series catalog & web streams',
    roleBn: 'বহুভাষী মুভি/সিরিজ ক্যাটালগ, স্ট্রিম ও ডাউনলোড পেজ',
  },
  {
    code: 'S5',
    name: 'Cinedor Server 5 (FilmSoo)',
    givesEn: 'Direct Cloudflare R2 Downloads (480p / 720p / 1080p) + Clean Web Player',
    givesBn: 'সরাসরি Cloudflare R2 ফাইল (480p / 720p / 1080p) ও ক্লিন ওয়েব প্লেয়ার',
    roleEn: 'Bangla, Hindi & Dual Audio catalog with direct ad-free R2 downloads',
    roleBn: 'বাংলা ও হিন্দি ডাবড ক্যাটালগ এবং অ্যাড-ছাড়া সরাসরি R2 ডাউনলোড',
  },
  {
    code: 'S6',
    name: 'Cinedor Server 6 (MovieHubBD)',
    givesEn: 'Direct Google CDN Downloads (480p / 720p / 1080p MKV) + Web Embeds + Live TV',
    givesBn: 'সরাসরি Google CDN ডাউনলোড (480p / 720p / 1080p MKV) + ওয়েব প্লেয়ার + লাইভ টিভি',
    roleEn: 'Auto-failover (.net/.one/.org) catalog, instant DriveShare downloads & series episodes',
    roleBn: 'অটো-ফেইলওভার মিরর (.net/.one/.org), ইনস্ট্যান্ট ডাউনলোড ও সিরিজ এপিসোড',
  },
  {
    code: 'RT',
    name: 'Cinedor Web Embeds',
    givesEn: '4x Web Embed Players (Vidara / Origin / Filemoon / Abyss)',
    givesBn: '৪টি ওয়েব স্ট্রিম এমবেড প্লেয়ার (ডাউনলোড ফাইল নয়)',
    roleEn: 'Stream-only embed catalog + twin fallback to S2/S3 for downloads',
    roleBn: 'শুধুমাত্র স্ট্রিমিং এমবেড, আর ডাউনলোডের জন্য S2/S3 টুইন ম্যাচ করে',
  },
  {
    code: 'S1',
    name: 'MovieBox App Server',
    givesEn: 'Android App Native Stream/Download Hand-off',
    givesBn: 'অ্যান্ড্রয়েড অ্যাপ নেটিভ প্লেয়ার হ্যান্ডঅফ',
    roleEn: 'App-authenticated source; web auto-matches S2/S3/S4 twins',
    roleBn: 'অ্যান্ড্রয়েড অ্যাপে সরাসরি চলে; ওয়েবে S2/S3/S4 টুইন খুঁজে দেয়',
  },
  {
    code: 'TV',
    name: 'Live TV & Sports',
    givesEn: 'Live TV Channels (M3U + MovieHubBD HLS) & Live Sports Match Streams',
    givesBn: 'লাইভ টিভি চ্যানেল (M3U + MovieHubBD HLS) ও সরাসরি খেলা স্ট্রিম',
    roleEn: 'Dedicated live television & sports schedule feeds',
    roleBn: 'লাইভ টিভি ও স্পোর্টস চ্যানেল ফিড',
  },
];

export function ApiGuideView({ lang, onOpenDownloadPage }: ApiGuideViewProps) {
  const [preset, setPreset] = useState<PresetId>('home');
  const [srcParam, setSrcParam] = useState<ServerId>('s2');
  const [idParam, setIdParam] = useState('/movie/pushpa-2-the-rule-2024');
  const [queryParam, setQueryParam] = useState('pushpa');
  const [titleParam, setTitleParam] = useState('Pushpa');
  const [filterSrc, setFilterSrc] = useState<string>('all');

  const [running, setRunning] = useState(false);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [responseBody, setResponseBody] = useState<unknown>(null);
  const [responseText, setResponseText] = useState('');
  const [copiedType, setCopiedType] = useState<'url' | 'curl' | null>(null);

  const activePreset = PRESETS.find((p) => p.id === preset) || PRESETS[0];

  const buildRequestUrl = () => {
    if (preset === 'config') {
      return '/api/u/config';
    }
    if (preset === 'home') {
      return filterSrc !== 'all' ? `/api/u/home?src=${encodeURIComponent(filterSrc)}` : '/api/u/home';
    }
    if (preset === 'search') {
      const qs = new URLSearchParams({ q: queryParam || 'pushpa' });
      if (filterSrc !== 'all') qs.set('src', filterSrc);
      return `/api/u/search?${qs.toString()}`;
    }
    if (preset === 'resolve') {
      const qs = new URLSearchParams({
        src: srcParam,
        id: idParam || '/movie/pushpa-2-the-rule-2024',
        name: titleParam || '',
      });
      return `/api/u/resolve?${qs.toString()}`;
    }
    if (preset === 'servers') {
      return '/api/u/servers?probe=1';
    }
    return '/api/links/generate';
  };

  const requestUrl = buildRequestUrl();
  const fullRequestUrl = `${window.location.origin}${requestUrl}`;
  const curlSnippet =
    activePreset.method === 'POST'
      ? `curl -X POST "${fullRequestUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({
          src: srcParam,
          externalId: idParam || '/movie/pushpa-2-the-rule-2024',
          title: titleParam || 'Test Title',
          ttlSeconds: 3600,
          allowShare: true,
        })}'`
      : `curl "${fullRequestUrl}"`;

  const runLiveTest = async () => {
    setRunning(true);
    setHttpStatus(null);
    setLatencyMs(null);
    const t0 = performance.now();
    try {
      const res = await fetch(requestUrl, {
        method: activePreset.method,
        headers: activePreset.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body:
          activePreset.method === 'POST'
            ? JSON.stringify({
                src: srcParam,
                externalId: idParam || '/movie/pushpa-2-the-rule-2024',
                title: titleParam || 'Test Title',
                ttlSeconds: 3600,
                allowShare: true,
              })
            : undefined,
      });
      const elapsed = Math.round(performance.now() - t0);
      setHttpStatus(res.status);
      setLatencyMs(elapsed);
      const data = await res.json();
      setResponseBody(data);
      setResponseText(JSON.stringify(data, null, 2));
    } catch (err) {
      const elapsed = Math.round(performance.now() - t0);
      setHttpStatus(0);
      setLatencyMs(elapsed);
      const msg = err instanceof Error ? err.message : 'Network error';
      setResponseBody({ ok: false, error: msg });
      setResponseText(JSON.stringify({ ok: false, error: msg }, null, 2));
    } finally {
      setRunning(false);
    }
  };

  const copyText = async (text: string, type: 'url' | 'curl') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // ignore
    }
  };

  const extractServerSummary = () => {
    if (!responseBody || typeof responseBody !== 'object') return null;
    const obj = responseBody as Record<string, unknown>;
    const counts: Record<string, number> = {};

    const addItem = (item: { src?: string; also?: Array<{ src?: string }> }) => {
      const srcs = new Set<string>();
      if (item.src) srcs.add(item.src.toUpperCase());
      for (const a of item.also || []) {
        if (a.src) srcs.add(a.src.toUpperCase());
      }
      for (const s of srcs) counts[s] = (counts[s] || 0) + 1;
    };

    if (Array.isArray(obj.sections)) {
      const first = obj.sections[0] as { items?: Array<{ src?: string; also?: Array<{ src?: string }> }> } | undefined;
      for (const it of first?.items || []) addItem(it);
    } else if (Array.isArray(obj.items)) {
      for (const it of obj.items as Array<{ src?: string; also?: Array<{ src?: string }> }>) addItem(it);
    } else if (Array.isArray(obj.downloadOptions) || Array.isArray(obj.streamOptions)) {
      const dls = (obj.downloadOptions as Array<{ src?: string }>) || [];
      const sts = (obj.streamOptions as Array<{ src?: string }>) || [];
      for (const d of dls) {
        if (d.src) counts[`${d.src.toUpperCase()} DL`] = (counts[`${d.src.toUpperCase()} DL`] || 0) + 1;
      }
      for (const s of sts) {
        if (s.src) counts[`${s.src.toUpperCase()} Stream`] = (counts[`${s.src.toUpperCase()} Stream`] || 0) + 1;
      }
    } else if (Array.isArray(obj.servers)) {
      for (const sv of obj.servers as Array<{ status?: string }>) {
        const key = String(sv.status || 'unknown').toUpperCase();
        counts[key] = (counts[key] || 0) + 1;
      }
    }

    const entries = Object.entries(counts);
    return entries.length > 0 ? entries.map(([k, v]) => `${k}: ${v}`).join(' · ') : null;
  };

  const generatedLink =
    responseBody &&
    typeof responseBody === 'object' &&
    'link' in responseBody &&
    (responseBody as { link?: { link_id?: string; token?: string; url?: string } }).link
      ? (responseBody as { link: { link_id: string; token?: string; url?: string } }).link
      : null;

  const summaryLine = extractServerSummary();

  return (
    <div className="space-y-6">
      {/* Plain-language Answer Hero */}
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <BookOpen className="w-6 h-6 text-[#E50914] shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h1 className="text-lg sm:text-2xl font-extrabold text-[#F2F2F3] leading-snug">
              {lang === 'bn'
                ? 'CINEDOR সহজ API গাইড — ১টি লিংকে সব সার্ভার কীভাবে কাজ করে?'
                : 'CINEDOR Plain-Language API Guide — How One Link Combines All Servers'}
            </h1>
            <p className="text-sm text-[#C8C8D0] leading-relaxed">
              {lang === 'bn'
                ? 'হ্যাঁ! আপনি যখন কোনো মুভি বা সিরিজের জন্য ১টি CINEDOR ডাউনলোড লিংক (/d/...) তৈরি করেন, সেই ১টি পেজ খুললেই সিস্টেম স্বয়ংক্রিয়ভাবে S2, S3, S4, S5 (FilmSoo), S6 (MovieHubBD) এবং RT সার্ভার থেকে ওই মুভিটি খুঁজে বের করে এবং সব সার্ভারের যাচাইকৃত ডাউনলোড ফাইল ও স্ট্রিম এক জায়গায় দেখায়।'
                : 'Yes! When you create one CINEDOR download link (/d/...), opening that single page automatically checks S2, S3, S4, S5 (FilmSoo), S6 (MovieHubBD), and RT and shows every matched server’s verified downloads and streams together on one screen.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5">
            <div className="text-xs font-mono font-semibold text-[#E50914]">STEP 1 · CATALOG</div>
            <div className="text-sm font-bold text-[#F2F2F3]">
              {lang === 'bn' ? 'সব সার্ভারের মুভি একসাথে' : 'Mixed Multi-Server Feed'}
            </div>
            <p className="text-xs text-[#A3A3AB] leading-relaxed">
              {lang === 'bn'
                ? 'ক্যাটালগে S2, S5, S6, S4, S3 ও RT-এর মুভি মিশিয়ে দেখানো হয় এবং প্রতিটি পোস্টারের নিচে সার্ভার কোড (যেমন S2 · S5 · S6) লেখা থাকে।'
                : 'Home and Search interleave S2, S5, S6, S4, S3, and RT instead of showing only one server, and display all matched server codes on each card.'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5">
            <div className="text-xs font-mono font-semibold text-[#2FBF71]">STEP 2 · ONE LINK</div>
            <div className="text-sm font-bold text-[#F2F2F3]">
              {lang === 'bn' ? '১টি লিংকেই সব ডাউনলোড' : 'One Link = All Server Files'}
            </div>
            <p className="text-xs text-[#A3A3AB] leading-relaxed">
              {lang === 'bn'
                ? 'ডাউনলোড পেজে ডিফল্টভাবে "সব সার্ভার" চালু থাকে—তাই S2-এর MP4, S5-এর R2 ফাইল, S6-এর Google CDN ফাইল, S3-এর 1-Click ফাইল আর S4-এর প্লেয়ার সব একসাথেই দেখা যায়।'
                : 'The download page defaults to "All Servers" so S2 MP4 files, S5 R2 files, S6 Google CDN files, S3 1-Click files, and S4/RT links appear side-by-side without extra clicks.'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5">
            <div className="text-xs font-mono font-semibold text-[#F5B13D]">STEP 3 · HONEST VERIFY</div>
            <div className="text-sm font-bold text-[#F2F2F3]">
              {lang === 'bn' ? 'স্ট্রিম ও ডাউনলোড আলাদা' : 'Strict Stream vs File Check'}
            </div>
            <p className="text-xs text-[#A3A3AB] leading-relaxed">
              {lang === 'bn'
                ? 'HLS (.m3u8) বা ওয়েব এমবেড কখনোই ডাউনলোড বাটনে যায় না। আসল MP4 হলে "যাচাইকৃত ফাইল" এবং ওয়েব পেজ হলে "Source Download Page" লেখা থাকে।'
                : 'HLS streams and embeds stay in Stream Options. Real video files show "Verified File", while HTML mirror pages are honestly labeled "Source Download Page".'}
            </p>
          </div>
        </div>
      </div>

      {/* Interactive Live API Tester */}
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-[#E50914] shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3]">
              {lang === 'bn' ? 'লাইভ API টেস্টার (১ ক্লিকে পরীক্ষা করুন)' : 'Live API Tester (Real Upstream Probe)'}
            </h2>
          </div>
          <span className="text-xs font-mono text-[#A3A3AB]">
            {activePreset.method} · {activePreset.path}
          </span>
        </div>

        {/* Preset Buttons */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`min-h-[42px] sm:min-h-[36px] px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                preset === p.id
                  ? 'bg-[#E50914] border-[#E50914] text-white'
                  : 'bg-[#0F0F12] border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
              }`}
            >
              {p.method} · {lang === 'bn' ? p.labelBn : p.labelEn}
            </button>
          ))}
        </div>

        <p className="text-xs text-[#A3A3AB]">
          {lang === 'bn' ? activePreset.descBn : activePreset.descEn}
        </p>

        {/* Editable Parameters */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          {(preset === 'home' || preset === 'search') && (
            <select
              value={filterSrc}
              onChange={(e) => setFilterSrc(e.target.value)}
              className="sm:col-span-3 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
            >
              <option value="all">{lang === 'bn' ? 'সব সার্ভার মিশিয়ে' : 'All Servers Mixed'}</option>
              <option value="s2">s2 · Cinedor 2</option>
              <option value="s5">s5 · FilmSoo</option>
              <option value="s6">s6 · MovieHubBD</option>
              <option value="s4">s4 · MovieNestBD</option>
              <option value="s3">s3 · BDHD</option>
              <option value="rt">rt · Web Embed</option>
            </select>
          )}

          {preset === 'search' && (
            <input
              type="text"
              value={queryParam}
              onChange={(e) => setQueryParam(e.target.value)}
              placeholder={lang === 'bn' ? 'মুভির নাম লিখুন (যেমন: pushpa)' : 'Search query (e.g. pushpa)'}
              className="sm:col-span-6 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
            />
          )}

          {(preset === 'resolve' || preset === 'generate') && (
            <>
              <select
                value={srcParam}
                onChange={(e) => setSrcParam(e.target.value as ServerId)}
                className="sm:col-span-2 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-base sm:text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
              >
                <option value="s2">s2</option>
                <option value="s3">s3</option>
                <option value="s4">s4</option>
                <option value="s5">s5</option>
                <option value="s6">s6</option>
                <option value="rt">rt</option>
                <option value="s1">s1</option>
              </select>
              <input
                type="text"
                value={idParam}
                onChange={(e) => setIdParam(e.target.value)}
                placeholder="ID / Path (e.g. /movie/... or 12345)"
                className="sm:col-span-4 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm font-mono text-[#F2F2F3] outline-none focus:border-[#E50914]"
              />
              <input
                type="text"
                value={titleParam}
                onChange={(e) => setTitleParam(e.target.value)}
                placeholder={lang === 'bn' ? 'টাইটেল (টুইন ম্যাচের জন্য)' : 'Title hint (twin matching)'}
                className="sm:col-span-3 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
              />
            </>
          )}

          <button
            type="button"
            onClick={runLiveTest}
            disabled={running}
            className="sm:col-span-3 sm:col-start-10 min-h-[44px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{running ? (lang === 'bn' ? 'চলছে...' : 'Testing...') : lang === 'bn' ? 'লাইভ টেস্ট চালান' : 'Run Live Test'}</span>
          </button>
        </div>

        {/* Request URL & Copy Actions */}
        <div className="p-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs font-mono text-[#C8C8D0] truncate">
            <span className="text-[#E50914] font-semibold mr-2">{activePreset.method}</span>
            {fullRequestUrl}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyText(fullRequestUrl, 'url')}
              className="min-h-[36px] px-3 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-xs font-medium text-[#F2F2F3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedType === 'url' ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedType === 'url' ? (lang === 'bn' ? 'কপি হয়েছে' : 'Copied') : 'URL'}
            </button>
            <button
              type="button"
              onClick={() => copyText(curlSnippet, 'curl')}
              className="min-h-[36px] px-3 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-xs font-medium text-[#F2F2F3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedType === 'curl' ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
              cURL
            </button>
          </div>
        </div>

        {/* Response Output */}
        {(httpStatus !== null || responseText) && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                <span className={httpStatus && httpStatus < 400 ? 'text-[#2FBF71] font-semibold' : 'text-[#FF5A5F] font-semibold'}>
                  HTTP {httpStatus || 'ERR'}
                </span>
                {latencyMs !== null && <span className="text-[#A3A3AB]">{latencyMs} ms</span>}
                {summaryLine && <span className="text-[#F2F2F3]">{summaryLine}</span>}
              </div>

              {preset === 'resolve' && httpStatus && httpStatus < 400 && (
                <a
                  href={`/watch?src=${encodeURIComponent(srcParam)}&id=${encodeURIComponent(idParam)}&name=${encodeURIComponent(titleParam)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg bg-[#26262C] hover:bg-[#32323A] text-white text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  {lang === 'bn' ? 'আমার প্লেয়ারে চালান' : 'Open in My Player'}
                </a>
              )}
              {generatedLink?.link_id && (
                <button
                  type="button"
                  onClick={() => onOpenDownloadPage(generatedLink.link_id, generatedLink.token || '')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'ডাউনলোড পেজ খুলুন' : 'Open Download Page'}
                </button>
              )}
            </div>

            <pre className="p-4 rounded-xl bg-[#0B0B0D] border border-[#26262C] text-xs font-mono text-[#C8C8D0] overflow-x-auto max-h-96 leading-relaxed">
              {responseText}
            </pre>
          </div>
        )}
      </div>

      {/* Live Video Player Tester */}
      <PlayerTesterCard lang={lang} initialSrc="s1" initialId="lucifer-UQASHYbVPB2" />

      {/* 6-Server Reference */}
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Server className="w-5 h-5 text-[#A3A3AB] shrink-0" />
          <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3]">
            {lang === 'bn' ? 'কোন সার্ভার কী কাজ করে (S1, S2, S3, S4, S5, S6, RT, TV)' : 'Server Directory — What Each Server Provides'}
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {SERVER_GUIDE_ROWS.map((row) => (
            <div
              key={row.code}
              className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#F2F2F3]">
                  <span className="font-mono text-[#E50914] mr-2">{row.code}</span>
                  {row.name}
                </span>
              </div>
              <div className="text-xs font-medium text-[#C8C8D0]">
                {lang === 'bn' ? row.givesBn : row.givesEn}
              </div>
              <div className="text-xs text-[#A3A3AB]">
                {lang === 'bn' ? row.roleBn : row.roleEn}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Complete Bilingual API, Remote JSON & Player Lock Setup Guide */}
      <SetupGuideSection />

      {/* Endpoints Cheat Sheet */}
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Link2 className="w-5 h-5 text-[#A3A3AB] shrink-0" />
          <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3]">
            {lang === 'bn' ? 'গুরুত্বপূর্ণ Endpoint তালিকা (Web + Android App)' : 'Quick Endpoint Reference (Universal + Android App)'}
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-2.5">
            <div className="font-semibold text-sm text-[#F2F2F3]">
              {lang === 'bn' ? 'Universal Download API (সব সার্ভারের জন্য)' : 'Universal Download Management Endpoints'}
            </div>
            <div className="space-y-2 font-mono text-[#C8C8D0]">
              <div>
                <span className="text-[#2FBF71]">GET</span> /api/u/home?src=all|s2|s3|s4|s5|s6|rt
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /api/u/list?cat=movies&amp;page=1&amp;src=...
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /api/u/search?q=pushpa&amp;src=...
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /api/u/resolve?src=s2&amp;id=...
              </div>
              <div>
                <span className="text-[#F5B13D]">POST</span> /api/links/generate
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /api/u/config (Alias: /config)
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /api/u/stream?url=...&amp;src=...
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /watch?src=s1&amp;id=... (Embed Player)
              </div>
              <div>
                <span className="text-[#2FBF71]">GET</span> /d/:linkId?token=...
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-2.5">
            <div className="font-semibold text-sm text-[#F2F2F3]">
              {lang === 'bn' ? 'পুরোনো Android App Routes (অক্ষত আছে)' : 'Preserved Android App Routes (100% Backward Compatible)'}
            </div>
            <div className="space-y-2 font-mono text-[#A3A3AB]">
              <div>GET /home · GET /list?cat=...&amp;page=...</div>
              <div>GET /search?q=... · GET /detail?src=...&amp;id=...</div>
              <div>GET /play?src=...&amp;id=... · GET /tv · GET /sports</div>
              <div>GET /health · GET /rating?t=...</div>
              <div className="font-sans text-[#C8C8D0] pt-1">
                {lang === 'bn'
                  ? 'আপনার বিদ্যমান Android অ্যাপ এই রুটগুলো ব্যবহার করতেই থাকবে — কোনো কিছু ভাঙা হয়নি।'
                  : 'Your existing Android app continues calling these legacy routes with zero breaking changes.'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
