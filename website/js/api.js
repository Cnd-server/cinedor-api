// Data for the website: the app's config (Admin panel), Cinedor 2 and Cinedor 4.
// Items everywhere look like: { src, id, path, title, name, year, poster, kind, lang, dub }

const CONFIG_URL = "https://firestore.googleapis.com/v1/projects/cinedor-60aac/databases/(default)/documents/config/app?key=AIzaSyCddEpMsakf5vHeLlHuJLMPUCC50uTYOpY";
const DEFAULT_S2 = "https://cinedor-server2.khanbhai19u.workers.dev";
const DEFAULT_S4 = "https://serverofficial3.cinedor.workers.dev";
// A test page may point the site at other workers before it loads.
const OVERRIDE = (typeof window !== "undefined" && window.CINEDOR_OVERRIDES) || {};
import { apiList, apiSearch, API, postSeen, postView } from "./cinedor.js";

export const enc = encodeURIComponent;

export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};

async function getJson(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Small memory + session cache so moving between pages is instant.
const mem = new Map();
async function cached(key, minutes, fn) {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < minutes * 60000) return hit.value;
  try {
    const s = JSON.parse(sessionStorage.getItem("c:" + key) || "null");
    if (s && Date.now() - s.at < minutes * 60000) { mem.set(key, s); return s.value; }
  } catch (e) {}
  const p = fn();
  mem.set(key, { at: Date.now(), value: p });
  const value = await p;
  if (value == null || (Array.isArray(value) && !value.length)) { mem.delete(key); return value; }
  mem.set(key, { at: Date.now(), value });
  try { sessionStorage.setItem("c:" + key, JSON.stringify({ at: Date.now(), value })); } catch (e) {}
  return value;
}

// ---------- config ----------
export const cfg = { s2: OVERRIDE.s2 || DEFAULT_S2, s4: OVERRIDE.s4 || DEFAULT_S4, s1On: true, s3On: false, s4On: true, raw: {} };

export async function loadConfig() {
  const saved = store.get("cd_cfg", null);
  const savedSite = store.get("cd_site", null);
  if (savedSite) site.c = savedSite;
  const savedTitles = store.get("cd_titles", null);
  if (savedTitles) setTitles(savedTitles);
  if (saved || savedSite) apply(saved || {});
  // The app's config and the Website Admin settings, both at once.
  const [j, sc, st] = await Promise.all([getJson(CONFIG_URL, 10000), getJson(API + "/site/config", 8000), getJson(API + "/site/titles", 10000)]);
  if (sc && typeof sc === "object" && sc.v) { site.c = sc; store.set("cd_site", sc); }
  if (st && st.ok && Array.isArray(st.items)) { setTitles(st); store.set("cd_titles", st); }
  let raw = saved || {};
  try {
    raw = JSON.parse(j.fields.json.stringValue);
    store.set("cd_cfg", raw);
  } catch (e) {}
  apply(raw);
  return cfg;
}

// ---------- Website Admin (API /site-admin) ----------
// Ads, Facebook / Telegram links, notice, servers, sections, maintenance, site name and app links.
// Once it has been saved there, it is used in place of the app's notice and maintenance switch.
export const site = { c: {} };
export function srvOn(src) { const s = site.c.servers || {}; return s[src] !== false; }
export function rowOn(id) { const r = (site.c.sections && site.c.sections.rows) || {}; return r[id] !== false; }
export function partOn(name) { const s = site.c.sections || {}; return s[name] !== false; }
// ---------- Website Admin: posters ----------
// Each title the Admin touched: added (live), hidden, deleted, edited, pinned or Trending.
// A title is found by its server and address, or by its name (the same film on another server).
const T = { byK: new Map(), byN: new Map(), live: [] };
function setTitles(st) {
  T.byK = new Map(); T.byN = new Map();
  const rank = { deleted: 4, hidden: 3, live: 2, pending: 1 };
  for (const x of st.items || []) {
    if (!x || !x.k) continue;
    T.byK.set(x.k, x);
    const o = x.nk && T.byN.get(x.nk);
    // By name, the strongest choice wins (deleted > hidden > live).
    if (x.nk && (!o || (rank[x.s] || 0) > (rank[o.s] || 0))) T.byN.set(x.nk, x);
  }
  T.live = (st.items || []).filter((x) => x.s === "live" && x.it);
}
export const siteMode = () => (site.c.mode === "home" || site.c.mode === "site" ? site.c.mode : "all");
export function siteEntry(it) {
  if (!it) return null;
  return T.byK.get(it.src + ":" + (it.path || it.id)) || T.byN.get(viewKey(it)) || null;
}
function withEntry(it, x) {
  if (!x) return it;
  const e = x.e || {};
  const o = { ...it };
  if (e.name) o.name = e.name;
  if (e.poster) o.poster = e.poster;
  if (e.year) o.year = e.year;
  if (e.kind) o.kind = e.kind;
  if (e.caption) o.caption = e.caption;
  if (e.story) o._story = e.story;
  if (e.rating) o.rating = e.rating;
  if (e.badge) o._badge = e.badge;
  if (e.lang) { o.lang = e.lang.replace(/\s*dub(bed)?$/i, ""); if (/dub/i.test(e.lang)) o.dub = true; }
  if (x.pin) o._pin = x.pin;
  if (x.tr) o._tr = 1;
  o._q = x.q || null;
  return o;
}
/** The title as the website shows it (with the Admin's edits), or null when it must not show. */
export function siteShow(it, scope) {
  const x = siteEntry(it);
  if (x && (x.s === "hidden" || x.s === "deleted")) return null;
  const m = siteMode();
  if ((m === "site" || (m === "home" && scope === "home")) && (!x || x.s !== "live")) return null;
  return withEntry(it, x);
}
const fromEntry = (x) => withEntry(x.it, x);
/** Added titles, newest first; pinned; Trending. */
export function siteLive() { return T.live.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).map(fromEntry); }
export function sitePinned() { return [...T.byK.values()].filter((x) => x.pin && x.it && x.s !== "hidden" && x.s !== "deleted").sort((a, b) => b.pin - a.pin).map(fromEntry); }
export function siteTrending() { return [...T.byK.values()].filter((x) => x.tr && x.it && x.s !== "hidden" && x.s !== "deleted").sort((a, b) => (b.pin || 0) - (a.pin || 0) || (b.at || 0) - (a.at || 0)).map(fromEntry); }
/** Download files after the Admin's rules (all titles) and this title's own choice, plus the Admin's own links. */
export function siteFiles(it, files, se, ep) {
  const rule = (site.c.quality && site.c.quality.dl) || {};
  const x = siteEntry(it), q = (x && x.q) || {};
  const offQ = (rule.offQ || []).map((v) => String(v).toLowerCase());
  const pass = (f) => {
    if ((rule.offSrc || []).includes(f.src)) return false;
    if (offQ.includes(String(f.rawQuality || f.quality || "").trim().toLowerCase())) return false;
    if (Array.isArray(q.dl)) {
      const s = f.src + "|" + String(f.rawQuality || f.quality || "").trim();
      if (!q.dl.includes(s) && !q.dl.includes(s + "|" + String(f.size || "").trim())) return false;
    }
    return true;
  };
  const mine = (q.add || []).filter((a) => a.t === "dl" && (!(se > 0 && ep > 0) ? !a.ep : !a.ep || (a.ep === ep && (a.se || 1) === se)))
    .map((a) => ({ quality: a.quality || "HD", rawQuality: a.quality || "", size: a.size || "", src: "my", url: a.url, format: /\.mkv(\?|$)/i.test(a.url) ? "MKV" : "", mkv: /\.mkv(\?|$)/i.test(a.url), own: true }));
  return mine.concat((files || []).filter(pass));
}
/** Titles the website showed go to Website Admin once, to wait there (new ones only). */
const told = new Set();
let tellList = [], tellT = 0;
export function tellNew(items) {
  if (site.c.collect === false) return;
  for (const it of items || []) {
    if (!it || !it.src || !(it.path || it.id) || !/^(s[1-7]|rt)$/.test(it.src)) continue;
    const k = it.src + ":" + (it.path || it.id);
    if (told.has(k) || T.byK.has(k)) continue;
    told.add(k);
    tellList.push({ nk: viewKey(it), src: it.src, id: it.id, path: it.path || it.id, title: it.title, name: it.name, year: it.year, poster: it.poster, kind: it.kind, lang: it.lang, dub: !!it.dub, adult: !!it.adult });
  }
  if (!tellList.length || tellT) return;
  tellT = setTimeout(() => {
    tellT = 0;
    let sent = {};
    try { sent = JSON.parse(sessionStorage.getItem("cd_told") || "{}"); } catch (e) {}
    const list = tellList.filter((x) => !sent[x.src + ":" + x.path]).slice(0, 40);
    tellList = tellList.slice(40);
    if (!list.length) return;
    for (const x of list) sent[x.src + ":" + x.path] = 1;
    try { sessionStorage.setItem("cd_told", JSON.stringify(sent)); } catch (e) {}
    postSeen(list);
    if (tellList.length) tellNew([]);
  }, 4000);
}

function applySite() {
  const c = site.c || {};
  if (!c.saved) return;
  const m = c.maintenance || {}, n = c.notice || {};
  cfg.raw = { ...cfg.raw };
  cfg.raw.maintenance = { enabled: !!m.on, title: m.title || "", message: m.message || "" };
  cfg.raw.announcement = { enabled: !!n.on, id: n.id || "site", title: n.title || "", message: n.text || "", link: n.link || "", linkText: n.linkText || "" };
  if (!srvOn("s1")) cfg.s1On = false;
  if (!srvOn("s4")) cfg.s4On = false;
  if (!srvOn("s3")) cfg.s3On = false;
}

function apply(raw) {
  cfg.raw = raw || {};
  const clean = (u) => String(u || "").trim().replace(/\/+$/, "");
  if (!OVERRIDE.s2 && clean(raw.server2Url).startsWith("http")) cfg.s2 = clean(raw.server2Url);
  if (!OVERRIDE.s4 && clean(raw.server3Url).startsWith("http")) cfg.s4 = clean(raw.server3Url);
  const on = raw.serversOn || {};
  // Admin panel switches: server1 = Cinedor 1 (MovieBox), server3 = Cinedor 4 (MovieNestBD),
  // server4 = Cinedor 3 (bdhdmusic23, off unless turned on).
  cfg.s1On = on.server1 !== false;
  cfg.s4On = on.server3 !== false;
  // Cinedor 3 (BDHD) is on for the website (download-only); Website Admin → Servers turns it off.
  cfg.s3On = OVERRIDE.s3On !== false;
  applySite();
  cfg.s3Urls = String(raw.server4Url || "").split(/[\s,;]+/).map((u) => u.replace(/\/+$/, "")).filter((u) => u.startsWith("https://"));
}

export function sectionOn(name) {
  const s = (cfg.raw && cfg.raw.sections) || {};
  return s[name] !== false;
}

// ---------- names ----------
const LANG_WORDS = [
  ["Bangla", /\b(bangla|bengali)\b/i], ["Hindi", /\bhindi\b/i], ["Tamil", /\btamil\b/i],
  ["Telugu", /\btelugu\b/i], ["English", /\benglish\b/i], ["Korean", /\bkorean\b/i],
];

// Some titles come with HTML codes in them ("I&rsquo;m").
const ENT = { amp: "&", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", nbsp: " " };
export const unEntity = (t) => String(t || "").replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, c) =>
  c[0] === "#" ? String.fromCodePoint(c[1].toLowerCase() === "x" ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : ENT[c.toLowerCase()] || m);

export function cleanName(t) {
  return unEntity(t)
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, " ")
    .replace(/[\s–-]+(hindi|bangla|tamil|telugu|english)\s+not\s+available\b/gi, " ")
    .replace(/\b(org\s+)?(bangla|bengali|hindi|tamil|telugu|english|korean)\s+(dubbed|dub)\b.*$/i, " ")
    .replace(/\((19|20)\d{2}\)/g, " ")
    .replace(/\b(full\s*hd|hdtc|hdts|hdcam|hdrip|web-?dl|web-?rip|bluray|brrip|dvdrip|hevc|x26[45]|10bit|1080p|720p|480p|4k|uhd|org|dual audio|multi audio|esub|a special look|best quality.*|new)\b/gi, " ")
    .replace(/\[[^\]]*$/, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/[\s,&+|:–-]+$/, "")
    .replace(/(\S)\s+(bangla|bengali|hindi|english|tamil|telugu)$/i, "$1")
    .replace(/[\s,&+|:–-]+$/, "");
}

export function yearOf(t) { const m = String(t || "").match(/\b(19|20)\d{2}\b/); return m ? m[0] : ""; }
export function seasonOf(t) { const m = String(t || "").match(/\bS(?:eason)?\s?0*(\d{1,2})\b/i); return m ? Number(m[1]) : 0; }
export function langOf(t) { for (const [n, re] of LANG_WORDS) if (re.test(t)) return n; return ""; }
export function isDub(t) { return /dubbed|\bdub\b|dual audio/i.test(t); }
export function keyOf(t) {
  return String(t || "").toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/[^a-z0-9ঀ-৿]+/g, " ")
    .trim();
}
// One title on every server: the same key whatever the server calls it ("O.M: Operation Mole",
// "O M Operation Mole 2026 Bengali Dubbed…", "OM Operation Mole Hindi ORG"): no language, dub or
// quality words, no spaces or dots. Years may differ by one (release vs. upload) or be missing.
const bareOf = (it) => keyOf(cleanName(it.title || it.name || "")).replace(/\band\b/g, "").replace(/\s+/g, "") || keyOf(it.name || "").replace(/\s+/g, "");
const seasonKey = (it) => seasonOf(it.title || "") || seasonOf(it.name || "");
const yearNum = (it) => Number(it.year || yearOf(it.title || "")) || 0;
const nearYear = (a, b) => !a || !b || Math.abs(a - b) <= 1;
// Every copy seen on this page: one name and one poster for each title, from the best server.
const NAME_RANK = { s1: 7, s4: 6, s2: 5, s7: 4, s5: 3, s6: 3, rt: 2, s3: 1 };
const CANON = new Map();
function canonEntry(it) {
  const k = bareOf(it) + "|" + seasonKey(it);
  if (k.length < 3) return null;
  const y = yearNum(it);
  let list = CANON.get(k);
  if (!list) CANON.set(k, (list = []));
  let c = list.find((x) => nearYear(x.year, y));
  if (!c) { c = { key: k + "|" + list.length, year: y, name: "", nameRank: -1, poster: "", posterRank: -1, rating: "" }; list.push(c); }
  if (!c.rating && it.src !== "rt" && Number(it.rating) > 0) c.rating = String(it.rating);
  if (!c.year && y) c.year = y;
  const r = NAME_RANK[it.src] || 0;
  if (it.name && r > c.nameRank) { c.name = it.name; c.nameRank = r; }
  const good = it.poster && !GOOGLE_THUMB.test(it.poster);
  const pr = it.poster ? r + (good ? 10 : 0) : -1;
  if (pr > c.posterRank) { c.poster = it.poster; c.posterRank = pr; }
  return c;
}
/** The one name and poster this title has on the whole site (the Admin's edits still come after). */
export function canon(it) {
  if (!it || it._canon) return it;
  const c = canonEntry(it);
  if (!c) return it;
  return { ...it, name: c.name || it.name, poster: c.poster || it.poster, year: it.year || (c.year ? String(c.year) : ""), rating: Number(it.rating) > 0 && it.src !== "rt" ? it.rating : c.rating || (it.src === "rt" ? "" : it.rating), _canon: c.key };
}
/** The name and poster a title has now (more servers may have answered since its card was drawn). */
export function canonNow(key) {
  const k = String(key || "").replace(/\|\d+$/, ""), i = Number((String(key || "").match(/\|(\d+)$/) || [])[1] || 0);
  const c = (CANON.get(k) || [])[i];
  return c ? { name: c.name, poster: c.poster, rating: c.rating } : null;
}
const matchKey = (it) => { const c = canonEntry(it); return c ? c.key : keyOf(cleanName(it.title)) + "|" + (it.year || "") + "|" + seasonOf(it.title); };

// ---------- Admin title edits ----------
function edits() { return (cfg.raw && cfg.raw.titleEdits) || {}; }
function editFor(title) {
  const map = edits();
  const k = keyOf(title);
  if (map["t:" + k]) return map["t:" + k];
  if (map[k]) return map[k];
  for (const e of Object.values(map)) if (e && e.title && keyOf(e.title) === k) return e;
  return null;
}
function withEdits(list) {
  if (!Object.keys(edits()).length) return list;
  return list.flatMap((it) => {
    const e = editFor(it.title);
    if (!e) return [it];
    if (e.hidden) return [];
    const link = (v) => (typeof v === "string" && v.startsWith("http") ? v : "");
    return [{ ...it, name: e.title ? e.title : it.name, poster: link(e.poster) || it.poster, story: e.overview || "", caption: e.caption || "" }];
  });
}
// ---------- website look and stats (Admin app: System -> Website) ----------
// cfg.raw.web: { statsUrl, views, dates, rating, quality, badges, pinBadge, caption } (each true unless turned off)
export function webOpt(name) { const w = (cfg.raw && cfg.raw.web) || {}; return w[name] !== false; }
const DEFAULT_STATS = "https://fragrant-dust-19c9.khanbhai19u.workers.dev";
function statsBase() {
  const w = (cfg.raw && cfg.raw.web) || {};
  const u = String(OVERRIDE.stats || w.statsUrl || DEFAULT_STATS).trim().replace(/\/+$/, "");
  return u.startsWith("https://") || u.startsWith("http://127.") ? u : "";
}
export const viewKey = (it) => keyOf(cleanName(it.title || it.name)).slice(0, 100);
let statsP = null;
/** View counts and "added" dates for titles, from the Admin worker (refreshed every 5 minutes). */
export function webStats() {
  if (!statsP) {
    const base = statsBase();
    // Views and dates from the Cinedor API, added to the old Admin worker's if it still answers.
    const mine = cached("sitestats", 2, () => getJson(API + "/site/stats", 8000)).then((j) => (j && j.ok ? j : { views: {}, seen: {} })).catch(() => ({ views: {}, seen: {} }));
    const old = !base ? Promise.resolve({ views: {}, seen: {} }) : cached("webstats", 5, () => getJson(base + "/web/stats", 8000)).then((j) => j || { views: {}, seen: {} }).catch(() => ({ views: {}, seen: {} }));
    statsP = Promise.all([mine, old]).then(([a, b]) => {
      const views = { ...(b.views || {}) }, seen = { ...(b.seen || {}) };
      for (const [k, n] of Object.entries(a.views || {})) views[k] = (views[k] || 0) + n;
      for (const [k, t] of Object.entries(a.seen || {})) if (!seen[k] || t < seen[k]) seen[k] = t;
      return { views, seen, hot: a.hot || [] };
    });
    setTimeout(() => { statsP = null; }, 5 * 60000);
  }
  return statsP;
}
/** One view when someone starts a video here. */
export function countView(it, kind = "play") {
  const base = statsBase();
  const k = viewKey(it);
  if (!k) return;
  // Opening the page and watching the video each count (once per visitor every 6 hours).
  const day = (kind === "page" ? "cd_vp:" : "cd_v:") + k;
  try { if (Date.now() - Number(localStorage.getItem(day) || 0) < 6 * 3600000) return; localStorage.setItem(day, String(Date.now())); } catch (e) {}
  postView(k, kind);
  if (base && kind === "play") fetch(base + "/web/view", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, name: it.name || "" }), keepalive: true }).catch(() => {});
}
/** Tells the worker which titles are on the first page of new uploads, so each gets an "added" date. */
export function reportSeen(items) {
  const base = statsBase();
  if (!base || !items.length) return;
  try { if (Date.now() - Number(sessionStorage.getItem("cd_seen_at") || 0) < 30 * 60000) return; sessionStorage.setItem("cd_seen_at", String(Date.now())); } catch (e) {}
  const keys = [...new Set(items.map(viewKey).filter(Boolean))].slice(0, 60);
  fetch(base + "/web/seen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys }) }).catch(() => {});
}
/** The Admin's pin for this title (same "pinned" list the app uses), with its caption. */
export function pinOf(it) {
  const raw = keyOf(it.title || it.name), k = viewKey(it);
  return ((cfg.raw && cfg.raw.pinned) || []).find((p) => p && (p.key === raw || p.key === k || keyOf(cleanName(p.title || "")) === k)) || null;
}
/** WEB-DL, HDRip, 4K… from the file name. */
export function qualityTag(title) {
  const m = String(title || "").match(/\b(web[- ]?dl|web[- ]?rip|hd[- ]?rip|blu[- ]?ray|br[- ]?rip|hdtc|hdts|hd[- ]?cam|cam[- ]?rip|dvd[- ]?rip|hdtv|4k|2160p)\b/i);
  if (!m) return "";
  const v = m[1].toLowerCase().replace(/[- ]/g, "");
  return { webdl: "WEB-DL", webrip: "WEBRip", hdrip: "HDRip", bluray: "BluRay", brrip: "BluRay", hdtc: "HDTC", hdts: "HDTS", hdcam: "CAM", camrip: "CAM", dvdrip: "DVDRip", hdtv: "HDTV", "4k": "4K", "2160p": "4K" }[v] || m[1].toUpperCase();
}

export function storyEdit(title) { const e = editFor(title); return (e && e.overview) || ""; }

// ---------- 18+ filter ----------
const ADULT_WORDS = /\b(18\+|adults?|sex|sexy|sexual|bdsm|fetish|milf|nsfw|jav|r-?18|softcore|hardcore|lust|hentai|ecchi|xxx|porn\w*|erotic\w*|short\s*films?|uncut|hot\s+(web|short)|ullu|kooku|primeplay|xprime|hunters|rabbit\s+movies|bindastimes|nueflicks|nuefliks|besharams|fugi|moodx|navarasa)\b/i;
const ADULT_POSTER = /hentai|\.xxx\b|porn|xvideo|xnxx/i;
// Cinedor 4's 18+ list (kept 6 hours). The first visit waits for it (a few seconds at most),
// so its titles never show up, not even once.
let adult = null;
let adultLoading = null;
async function adultSet() {
  if (adult && !adultLoading) return adult;
  if (adultLoading) return adultLoading;
  const saved = store.get("cd_adult", null);
  adult = new Set(saved ? saved.ids : []);
  if (saved && Date.now() - saved.at < 6 * 3600000) return adult;
  const fetchIt = getJson(cfg.s4 + "/all?path=" + enc("/adult") + "&pages=20", 30000).then((j) => {
    const ids = ((j && j.items) || []).map((x) => x.id || x.path).filter(Boolean);
    if (ids.length) { ids.forEach((i) => adult.add(i)); store.set("cd_adult", { at: Date.now(), ids: [...adult] }); }
    return adult;
  });
  adultLoading = Promise.race([fetchIt, new Promise((ok) => setTimeout(() => ok(adult), saved ? 1500 : 4000))])
    .finally(() => { adultLoading = null; });
  return adultLoading;
}
export function isAdult(it) {
  // Cinedor 3 (BDHD) writes "UNCUT" on dubbed films (the full cut): that word alone is not 18+ there.
  const t = it.src === "s3" ? String(it.title || "").replace(/\buncut\b/gi, "") : it.title || "";
  return ADULT_WORDS.test(t) || ADULT_POSTER.test(it.poster || "") || (it.src === "s4" && !!adult && adult.has(it.id));
}
export async function isAdultTitle(it) { await adultSet(); return isAdult(it); }
// 18+ titles stay in the lists, marked: their posters are blurred and they open only after
// the visitor says they are 18 or older. Home never shows them.
// Never on the site at all: hentai and porn-site titles.
const NEVER = /hentai|\.xxx\b|porn|xvideo|xnxx|\bjav\b|loli|shota/i;
const never = (it) => NEVER.test((it.title || "") + " " + (it.poster || "") + " " + (it.path || ""));
function clean(list) {
  return withEdits(list.filter((it) => !never(it)).map((it) => (isAdult(it) ? { ...it, adult: true } : it))
    .filter((it) => !it.adult || (!NOT_OK.test((it.title || "") + " " + (it.path || "")) && !DRAWN.test((it.title || "") + " " + (it.path || "") + " " + (it.poster || "")))));
}
export async function adultList(page = 1) {
  const [r, r7] = await Promise.all([s4List("/adult", page), s7List("adult", page)]);
  // Cinedor 7's 18+ titles are live-action (EXdokan): only the word rules, no anime check.
  const s7ok = r7.items.filter((it) => it.adult && !NOT_OK.test((it.title || "") + " " + (it.path || "")) && !DRAWN.test((it.title || "") + " " + (it.poster || "")));
  const items = merge(await noAnimation(r.items), s7ok);
  return { items: items.map((it) => ({ ...it, adult: true })), more: r.more || r7.more };
}

// ---------- Cinedor 7 (MovieDokan + EXdokan 18+), from the Cinedor API ----------
// Its titles already carry "adult" when they are 18+; the site's own 18+ rules still apply.
const s7Mem = new Map();
export function s7List(cat = "new", page = 1) {
  const k = cat + ":" + page;
  if (!s7Mem.has(k)) s7Mem.set(k, cached("s7_" + k, 15, () => apiList("s7", cat, page).then((r) => (r.items.length ? r : null)))
    .then((r) => ({ items: clean((r && r.items) || []), more: !!(r && r.more) })).catch(() => ({ items: [], more: false })));
  return s7Mem.get(k);
}
export async function s7Search(q) {
  return q ? clean(await apiSearch("s7", q).catch(() => [])) : [];
}

// ---------- Cinedor 2 ----------
function fromS2(x) {
  const path = x.path || "";
  const kind = path.startsWith("/series/") ? "series" : path.startsWith("/anime/") ? "anime" : path.startsWith("/drama/") ? (seasonOf(x.title) ? "series" : "movie") : "movie";
  return {
    src: "s2", id: path, path, title: x.title || "", name: cleanName(x.title) || x.title, year: yearOf(x.title),
    poster: x.poster || "", kind: kind !== "anime" && (/\bS\d{1,2}\b|season/i.test(x.title) || isShow(x.title)) ? "series" : kind,
    lang: langOf(x.title), dub: isDub(x.title),
  };
}
export async function s2Home() {
  return cached("s2home", 15, async () => ((await getJson(cfg.s2 + "/home")) || {}).items?.map(fromS2) || []).then(clean);
}
export async function s2List(page) {
  return cached("s2list" + page, 15, async () => {
    const j = await getJson(cfg.s2 + "/list?page=" + page);
    // total: a safe lower count of all titles (every full page before the last one).
    return j ? { items: (j.items || []).map(fromS2), more: (j.maxPage || 0) > page, maxPage: j.maxPage || 0, total: Math.max(0, ((j.maxPage || 1) - 1) * (j.items || []).length) } : null;
  }).then((r) => (r ? { ...r, items: clean(r.items) } : { items: [], more: false }));
}
export async function s2Search(q) {
  return cached("s2q" + q, 10, async () => ((await getJson(cfg.s2 + "/search?q=" + enc(q))) || {}).items?.map(fromS2) || []).then(clean);
}
export async function s2Detail(path) {
  return cached("s2d" + path, 20, () => getJson(cfg.s2 + "/detail?path=" + enc(path), 25000));
}
// One request per film or episode: the download list, screenshots and the player share it
// (links stay good for a while, so it is kept for 20 minutes).
const qAsk = new Map();
export function s2Qualities(path, se, ep) {
  const url = cfg.s2 + "/qualities?path=" + enc(path) + (ep ? "&season=" + se + "&ep=" + ep : "");
  const hit = qAsk.get(url);
  let p = hit && Date.now() - hit.at < 20 * 60000 ? hit.p : null;
  if (!p) {
    p = getJson(url, 20000).then((j) => {
      const list = (j && j.streams) || [];
      if (!list.length) qAsk.delete(url);
      return list;
    });
    qAsk.set(url, { at: Date.now(), p });
  }
  return p.then((l) => l.map((x) => ({ ...x })));
}
export function relay(url, ref) { return cfg.s2 + "/stream?url=" + enc(url) + "&ref=" + enc(ref || ""); }

// Which copies are MKV files: the host says so in the first byte's answer (type and file name).
// Only these are offered as downloads. Each file is asked once.
const mkvAsk = new Map();
function isMkv(url) {
  if (!mkvAsk.has(url)) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    mkvAsk.set(url, fetch(url, { headers: { Range: "bytes=0-0" }, signal: ctl.signal, credentials: "omit" }).then((r) => {
      const type = r.headers.get("content-type") || "", cd = r.headers.get("content-disposition") || "";
      try { ctl.abort(); } catch (e) {}
      // Only a clear answer leaves a file out: a check that fails or is slow (phones on a weak
      // connection) keeps the file, since nearly every copy on this host is MKV.
      if (!r.ok) return true;
      if (/matroska/i.test(type) || /\.mkv\b/i.test(cd)) return true;
      return !(/video\/mp4|\.mp4\b/i.test(type + " " + cd));
    }).catch(() => { mkvAsk.delete(url); return true; }).finally(() => clearTimeout(t)));
  }
  return mkvAsk.get(url);
}
export async function mkvOnly(files) {
  const list = (files || []).filter((f) => f && f.url && f.type !== "hls" && !/m3u8/i.test(f.url));
  const ok = await Promise.all(list.map((f) => isMkv(f.url)));
  return list.filter((f, i) => ok[i]);
}

// ---------- Cinedor 4 ----------
// TV shows that the sites file as movies (wrestling weeks and the like).
export const isShow = (t) => /\bWWE\b|smackdown|night raw\b|\bAEW\b|wrestlemania|royal rumble/i.test(String(t || ""));
const GOOGLE_THUMB = /encrypted-tbn|gstatic\.com\/images/i;
function fromS4(x) {
  // "dark-s1": the season is only in the address; put it in the title so the same show on other servers matches.
  const sm = String(x.path || x.id || "").match(/-s(\d{1,2})$/);
  const t0 = x.title || "";
  const t = sm && !seasonOf(t0) && (x.type === "series" || x.type === "tv" || x.type === "anime") ? t0 + " S" + sm[1].padStart(2, "0") : t0;
  return {
    src: "s4", id: x.id || x.path, path: x.path || x.id, title: t, name: cleanName(t) || t, year: x.year || yearOf(t),
    poster: x.poster || "", kind: x.type === "series" || x.type === "tv" || isShow(t) ? "series" : x.type === "anime" ? "anime" : "movie",
    lang: langOf(t), dub: isDub(t),
  };
}
// Cinedor 4 (MovieNestBD): its titles are listed here like in the app. Its own player host blocks
// other sites, so a title plays through the same title on Cinedor 2 or the embed server, else in the app.
// Its 18+ list keeps those titles off the site.
export const WEB_S4 = true;
export async function s4List(path, page = 1) {
  if (!WEB_S4) return { items: [], more: false };
  await adultSet();
  const r = await cached("s4" + path + page, 15, async () => {
    const j = await getJson(cfg.s4 + (path === "/home" ? "/home?page=" + page : "/list?path=" + enc(path) + "&page=" + page), 20000);
    return j ? { items: (j.items || []).map(fromS4), more: !!j.hasMore } : null;
  });
  return r ? { items: clean(r.items), more: r.more } : { items: [], more: false };
}
export async function s4Search(q) {
  if (!WEB_S4) return [];
  await adultSet();
  return cached("s4q" + q, 10, async () => ((await getJson(cfg.s4 + "/search?q=" + enc(q), 20000)) || {}).items?.map(fromS4) || []).then(clean);
}
export async function s4Detail(path) {
  await adultSet();
  return cached("s4d" + path, 20, () => getJson(cfg.s4 + "/detail?path=" + enc(path), 25000));
}

// ---------- Cinedor 1 (MovieBox) ----------
// Its catalog is open to web pages. Its videos only come with MovieBox's own page as the referrer,
// which a web page cannot send, so its titles play through the same title on Cinedor 2 / 4 here.
const MB_HOSTS = ["https://h5-api.aoneroom.com", "https://moviebox01.com"];
let mbHost = MB_HOSTS[0];
let mbBearer = "";
async function mbFetch(path, body) {
  for (const h of [mbHost].concat(MB_HOSTS.filter((x) => x !== mbHost))) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const headers = { Accept: "application/json" };
      if (body) headers["Content-Type"] = "application/json";
      if (mbBearer) headers.Authorization = "Bearer " + mbBearer;
      const r = await fetch(h + path, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      const xu = r.headers.get("x-user");
      if (xu) { try { const tok = JSON.parse(xu).token; if (tok) mbBearer = tok; } catch (e) {} }
      if (!r.ok) continue;
      const j = await r.json();
      if (j && j.code === 0) { mbHost = h; return j.data || {}; }
    } catch (e) {
    } finally {
      clearTimeout(t);
    }
  }
  return null;
}
async function mbSession() { if (!mbBearer) await mbFetch("/wefeed-h5api-bff/subject/everyone-search"); }

function fromMB(x) {
  const t = x.title || "";
  const genre = x.genre || "";
  const lang = langOf(t) || "";
  return {
    src: "s1", id: String(x.subjectId || ""), path: x.detailPath || "", title: t, name: cleanName(t) || t,
    year: String(x.releaseDate || "").slice(0, 4), poster: (x.cover && x.cover.url) || "",
    kind: /anime/i.test(genre) ? "anime" : x.subjectType === 2 ? "series" : "movie",
    lang, dub: /\[(hindi|bengali|bangla|tamil|telugu)\]/i.test(t), rating: x.imdbRatingValue || "", genre,
  };
}
const mbSafe = (it) => !ADULT_WORDS.test(it.title + " " + it.genre + " " + it.path);
export async function s1Home() {
  if (!cfg.s1On) return [];
  return cached("s1home", 30, async () => {
    const d = await mbFetch("/wefeed-h5api-bff/home?host=moviebox.ph");
    if (!d) return null;
    return (d.operatingList || [])
      .filter((op) => op.type === "SUBJECTS_MOVIE" && (op.subjects || []).length && !ADULT_WORDS.test(op.title || ""))
      .map((op) => ({ title: String(op.title || "").replace(/[^\p{L}\p{N}\s:&'-]/gu, "").trim(), items: op.subjects.map(fromMB).filter((i) => i.path && mbSafe(i)) }))
      .filter((r) => r.items.length)
      // MovieBox sometimes sends the same row twice ("Trending Now" and "Trending now").
      .filter((r, i, a) => a.findIndex((x) => x.title.toLowerCase() === r.title.toLowerCase()) === i);
  }).then((rows) => (rows || []).map((r) => ({ ...r, items: clean(r.items) })));
}
// MovieBox lists by genre: series (channel 2) or movies (channel 1), one page of 24.
// Not tied to the admin's Cinedor 1 switch (that switch is for the app).
export async function s1Genre(channelId, genre, sort, page) {
  const r = await cached("s1g" + channelId + genre + sort + page, 30, async () => {
    await mbSession();
    const d = await mbFetch("/wefeed-h5api-bff/subject/filter", { channelId, page, perPage: 24, sort, genre });
    return d ? { items: (d.items || []).filter((x) => x.subjectType === 1 || x.subjectType === 2).map(fromMB).filter((i) => i.path && mbSafe(i)), more: !!(d.pager && d.pager.hasMore) } : null;
  });
  return r ? { items: clean(r.items), more: r.more } : { items: [], more: false };
}
// How many movies and series Cinedor 1 (MovieBox) lists in all (kept a day).
export async function s1Total() {
  const old = store.get("cd_s1total", null);
  if (old && Date.now() - old.at < 864e5) return old.n;
  await mbSession();
  const [m, t] = await Promise.all([1, 2].map((ch) => mbFetch("/wefeed-h5api-bff/subject/filter", { channelId: ch, page: 1, perPage: 1, sort: "Latest" })));
  const n = (Number(m && m.pager && m.pager.totalCount) || 0) + (Number(t && t.pager && t.pager.totalCount) || 0);
  if (n) store.set("cd_s1total", { at: Date.now(), n });
  return n;
}
export async function s1Search(q) {
  if (!cfg.s1On) return [];
  return cached("s1q" + q, 10, async () => {
    await mbSession();
    const d = await mbFetch("/wefeed-h5api-bff/subject/search", { keyword: q, page: 1, perPage: 24, subjectType: 0 });
    return ((d && d.items) || []).filter((x) => x.subjectType === 1 || x.subjectType === 2).map(fromMB).filter((i) => i.path && mbSafe(i));
  }).then((l) => {
    // MovieBox also returns loosely related films; keep only names that contain the words searched.
    const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
    return clean(l || []).filter((i) => { const n = (i.name || "").toLowerCase(); return words.every((w) => n.includes(w)); });
  });
}
export async function s1Detail(path) {
  return cached("s1d" + path, 30, async () => {
    const d = await mbFetch("/wefeed-h5api-bff/detail?detailPath=" + enc(path));
    if (!d || !d.subject) return null;
    const it = fromMB(d.subject);
    if (!mbSafe(it)) return null;
    const cast = (d.stars || []).filter((x) => x && x.name).slice(0, 14).map((x) => ({ name: x.name, role: x.character || "", photo: (x.avatarUrl || "").replace(/^http:/, "https:") }));
    const dubs = (d.subject.dubs || []).map((x) => x && x.lanName).filter(Boolean);
    const subs = String(d.subject.subtitles || "").split(",").map((x) => x.trim()).filter(Boolean);
    return { item: it, synopsis: d.subject.description || "", country: d.subject.countryName || "", genre: d.subject.genre || "", cast, dubs, subs,
      seasons: ((d.resource && d.resource.seasons) || []).filter((x) => x.se > 0).length };
  });
}

// Rating, story and cast for a title from another server: the same title on MovieBox.
// Series names there carry the seasons ("Panchayat S1-S5"), so the season is not compared for series.
export async function infoFor(it) {
  if (!it || !it.name) return null;
  if (it.src === "s1") return s1Detail(it.path);
  const k = "cd_inf:" + keyOf(it.name) + "|" + (it.year || "");
  const old = store.get(k, null);
  if (old && Date.now() - old.at < 3 * 864e5) return old.path ? s1Detail(old.path) : null;
  const series = it.kind !== "movie";
  // "Panchayat S05" is searched as "Panchayat".
  const base = series ? String(it.name).replace(/\s*\b(S\d{1,2}|Season\s*\d+)\b.*$/i, "").trim() || it.name : it.name;
  const hits = await s1Search(base);
  const name = keyOf(base);
  const hit = hits.find((h) => keyOf(h.name.replace(/\s*\b(S\d+(-S?\d+)?|Season\s*\d+)\b.*$/i, "")) === name && (series || !h.year || !it.year || h.year === it.year) && (h.kind === "movie") === !series);
  store.set(k, { at: Date.now(), path: hit ? hit.path : "" });
  return hit ? s1Detail(hit.path) : null;
}

// Just the IMDb rating for a poster (kept 3 days per name). MovieBox's search already gives it,
// so one search is enough; the year may differ by one (release vs. upload year).
export async function ratingFor(it) {
  const k = "cd_rt2:" + keyOf(it.name) + "|" + (it.year || "");
  const old = store.get(k, null);
  if (old && Date.now() - old.at < (old.r ? 3 * 864e5 : old.fail ? 10 * 60000 : 864e5)) return old.r;
  const series = it.kind !== "movie";
  const base = String(it.name).replace(/\s*\b(S\d{1,2}|Season\s*\d+)\b.*$/i, "").replace(/\s*\(\d{4}\)\s*$/, "").replace(/\s*[:\-–]\s*$/, "").trim() || it.name;
  const want = keyOf(base);
  const y = Number(it.year) || 0;
  // Only the rating is read here, so MovieBox's search is used even when its videos are turned off.
  const res = await rateSearch(base);
  const hits = res || [];
  const strip = (n) => keyOf(String(n).replace(/\s*\b(S\d+(-S?\d+)?|Season\s*\d+)\b.*$/i, "").replace(/\s*\[[^\]]*\]/g, "").replace(/\s*\(\d{4}\)\s*$/, ""));
  const same = (h) => strip(h.name) === want || strip(h.title || "") === want;
  const yearOk = (h) => !y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1 || series;
  const kindOk = (h) => (h.kind === "movie") === !series || h.kind === "anime" || it.kind === "anime";
  const hit = hits.find((h) => same(h) && yearOk(h) && kindOk(h) && Number(h.rating) > 0) || hits.find((h) => same(h) && yearOk(h) && Number(h.rating) > 0);
  let r = hit ? Number(hit.rating).toFixed(1) : "";
  if (!r && res && cfg.s1On) { const d = await infoFor(it).catch(() => null); r = d && d.item && Number(d.item.rating) > 0 ? Number(d.item.rating).toFixed(1) : ""; }
  store.set(k, { at: Date.now(), r, fail: !res });
  return r;
}
/** Remembers a rating found on a title page, so its poster shows it too. */
export function keepRating(it, r) {
  if (!it || !it.name || !(Number(r) > 0)) return;
  store.set("cd_rt2:" + keyOf(it.name) + "|" + (it.year || ""), { at: Date.now(), r: Number(r).toFixed(1) });
}
// MovieBox search for ratings: null when MovieBox did not answer (tried again in 10 minutes).
async function rateSearch(q) {
  const hit = mem.get("s1q" + q);
  if (hit && Array.isArray(hit.value) && hit.value.length) return hit.value;
  try {
    await mbSession();
    const d = await mbFetch("/wefeed-h5api-bff/subject/search", { keyword: q, page: 1, perPage: 24, subjectType: 0 });
    if (!d) return null;
    return (d.items || []).filter((x) => x.subjectType === 1 || x.subjectType === 2).map(fromMB);
  } catch (e) { return null; }
}

// ---------- Cinedor 3 (bdhdmusic23): download-only ----------
// Its pages give a "1 Click" link per quality that is the MP4 file itself. Off unless the Admin
// panel turns it on. 18+ categories, ad-step pages and .zip packs are never used.
const BD_DEFAULT = ["https://bdhdmusic23.hair", "https://bdhdmusic23.casa"];
const BD_FIELDS = "id,slug,title,date,categories,content";
let bdWorking = "";
async function bdFetch(query) {
  const bases = [bdWorking].concat(cfg.s3Urls || [], BD_DEFAULT).filter((b, i, a) => b && a.indexOf(b) === i);
  for (const b of bases) {
    const j = await getJson(b + "/wp-json/wp/v2/posts?" + query, 15000);
    if (Array.isArray(j)) { bdWorking = b; return j; }
  }
  return null;
}
const decode = (h) => { const el = document.createElement("textarea"); el.innerHTML = h; return el.value; };
function bdRead(o) {
  const raw = decode((o.title && o.title.rendered) || "").replace(/\s+/g, " ").trim();
  if (!raw || /zip/i.test(raw)) return null;
  // "UNCUT" on this site means the full cut of a dubbed film, not an adult one.
  if ((o.categories || []).some((c) => c === 7 || c === 8 || c === 2163) || ADULT_WORDS.test(raw.replace(/\buncut\b/gi, ""))) return null;
  const html = (o.content && o.content.rendered) || "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  const m = raw.match(/^(.*?)[\s(\[]*\b((?:19|20)\d\d)\b/);
  const name = ((m && m[1]) || raw.replace(/\b(full\s+)?(movie|web\s*series|\d{3,4}p|web-?dl|org|1\s*click|download)\b.*$/i, "")).replace(/[\s\-–:|([]+$/, "").trim() || raw;
  const dubM = raw.match(/\b(hindi|bengali|bangla|tamil|telugu|english)\s+dubbed\b/i);
  const lang = dubM ? (/beng|bangla/i.test(dubM[1]) ? "Bangla" : dubM[1][0].toUpperCase() + dubM[1].slice(1).toLowerCase()) : langOf(raw);
  const files = [];
  let quality = "HD", size = "";
  doc.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach((h) => {
    const text = h.textContent.replace(/\s+/g, " ").trim();
    const links = [...h.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    if (!links.length) {
      if (/download link/i.test(text)) {
        const q = (text.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i) || [])[1] || "HD";
        quality = /4k/i.test(q) ? "2160p" : q.toLowerCase() === "hd" ? "HD" : q.toLowerCase();
        size = ((text.split(q)[1] || text).match(/(\d+(?:\.\d+)?)\s*(gb|mb)/i) || []).slice(1, 3).join(" ").toUpperCase();
      }
      return;
    }
    for (const u of links) {
      const low = String(u || "").toLowerCase();
      const isFile = low.startsWith("https://") && !low.includes(".zip") && (low.includes("instant.xdl.") || (/1\s*click/i.test(text) && !low.includes("new.xdl.")));
      if (isFile && !files.some((f) => f.url === u)) files.push({ quality, size, url: u });
    }
  });
  if (!files.length) return null;
  const img = doc.querySelector("img[src]");
  return {
    src: "s3", id: String(o.id), path: String(o.id), title: raw, name: cleanName(name) || name, year: m ? m[2] : "",
    poster: img ? img.getAttribute("src") : "", kind: /\b(web\s*series|season|s\d{1,2}\b)/i.test(raw) ? "series" : "movie",
    lang, dub: !!dubM, files,
  };
}
export async function s3List(page = 1, extra = "", always = false) {
  if (!cfg.s3On && !always) return [];
  return cached("s3l" + page + extra, 15, async () =>
    ((await bdFetch("per_page=24&page=" + page + "&categories_exclude=7,8,2163&_fields=" + BD_FIELDS + extra)) || []).map(bdRead).filter(Boolean)
  ).then((l) => clean(l || []));
}
export async function s3Search(q) { return q ? s3List(1, "&search=" + enc(q)) : []; }
export async function s3Detail(id) {
  if (!cfg.s3On || !/^\d+$/.test(id)) return null;
  const j = await bdFetch("include=" + id + "&_fields=" + BD_FIELDS);
  const it = j && j[0] ? bdRead(j[0]) : null;
  return it && clean([it]).length ? it : null;
}

// ---------- Embed server (rtally): the site's own web players, shown in an iframe ----------
// Used for titles no other server can play on the website. 18+ posts are never used.
const RT = OVERRIDE.rt || "/rt";
const RT_PLAYERS = [
  ["Server 1", "vidaraUrl", "vidaraMultiUrl", (id) => "https://vidara.to/e/" + id],
  ["Server 2", "streamoriginUrl", "streamoriginMultiUrl", (id) => "https://embedorigin.cc/e/" + id],
  ["Server 3", "filemoonUrl", "multiLinksDl", (id) => "https://bysewihe.com/e/" + id],
  ["Server 4", "abyssUrl", "abyssMultiUrl", (id) => "https://abyss.rtally.xyz/?v=" + id],
  ["Server 5", "xUrl", "xMultiUrl", (id) => /^https?:/.test(id) ? id : "https://play.ghostnet.click/e/" + id.replace(/^e\//, "")],
  ["Server 6", "lulustreamUrl", "lulustreamMultiUrl", (id) => "https://lulustream.com/e/" + id],
  ["Server 7", "turboUrl", "turboMultiUrl", (id) => "https://turbonewvid.com/t/" + id],
  ["Server 8", "vidhideUrl", "multiLinksSl", (id) => "https://vidhideplus.com/v/" + id],
  ["Server 9", "streamwishUrl", "streamwishMultiUrl", (id) => "https://hglink.to/e/" + id],
  ["Server 10", "vidmolyUrl", "vidmolyMultiUrl", (id) => "https://vidmoly.org/embed-" + id + ".html"],
];
const rtAdult = (title, o) => /^18\+/.test(title) || ADULT_WORDS.test(title) ||
  ((o && o.categories) || []).some((c) => c && c.slug && /adult/i.test(c.slug.current || "")) || ((o && o.genres) || []).some((g) => g && g.slug && /erotic/i.test(g.slug.current || ""));
async function rtPost(slug) {
  return cached("rtp" + slug, 30, async () => {
    try {
      const r = await fetch(RT + "/post/" + encodeURIComponent(slug));
      if (!r.ok) return null;
      const h = await r.text();
      let data = "";
      for (const m of h.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) { try { data += JSON.parse('"' + m[1] + '"'); } catch (e) {} }
      // The post is the JSON object after "post": (balanced braces, strings skipped).
      let i = data.indexOf('"post":{');
      while (i >= 0) {
        const j = i + 7;
        let depth = 0, inStr = false, k = j;
        for (; k < data.length; k++) {
          const ch = data[k];
          if (inStr) { if (ch === "\\") k++; else if (ch === '"') inStr = false; continue; }
          if (ch === '"') inStr = true; else if (ch === "{") depth++; else if (ch === "}" && --depth === 0) break;
        }
        try { const o = JSON.parse(data.slice(j, k + 1)); if (o.slug && o.slug.current === slug) return o; } catch (e) {}
        i = data.indexOf('"post":{', k);
      }
      return null;
    } catch (e) { return null; }
  });
}
const rtIds = (v) => String(v || "").split(",").map((x) => x.trim());
// Players of a movie (ep 0) or of one episode.
export function rtLinks(o, ep) {
  const out = [];
  for (const [label, single, multi, url] of RT_PLAYERS) {
    const id = ep > 0 ? rtIds(o[multi])[ep - 1] || (rtIds(o[multi]).filter(Boolean).length ? "" : ep === 1 ? String(o[single] || "") : "") : String(o[single] || "");
    if (id && id !== "null") out.push({ label, url: url(id.trim()) });
  }
  // Numbered in order, so there is no gap when a player is missing.
  return out.map((x, i) => ({ ...x, label: "Server " + (i + 1) }));
}
function rtEpisodes(o) {
  const counts = RT_PLAYERS.map(([, , multi]) => rtIds(o[multi]).filter((x) => x && x !== "null").length).filter((n) => n > 0);
  return counts.length ? Math.max(...counts) : 0;
}
// The same title on the embed server: name, year (movies) and season must match.
export async function rtFor(it) {
  if (!it || !it.name) return null;
  const series = it.kind !== "movie";
  const se = seasonOf(it.title || "") || (series ? 1 : 0);
  const base = String(it.name).replace(/\s*\b(S\d{1,2}|Season\s*\d+)\b.*$/i, "").trim() || it.name;
  const name = keyOf(base);
  const j = await cached("rts" + name, 30, () => getJson(RT + "/api/search?q=" + enc(base), 12000));
  const hits = ((j && j.results) || []).filter((h) => h && h.slug && !rtAdult(h.title || ""));
  const ok = (h) => {
    const t = String(h.title || "");
    const isSeries = /series|tv|show/i.test(h.type || "");
    if (isSeries !== series) return false;
    if (keyOf(cleanName(t).replace(/\s*\b(S\d{1,2}|Season\s*\d+)\b.*$/i, "")) !== name) return false;
    if (!series && it.year && h.year && String(h.year) !== String(it.year)) return false;
    return !series || (seasonOf(t) || 1) === se;
  };
  for (const h of hits.filter(ok).slice(0, 3)) {
    const o = await rtPost(h.slug);
    if (!o || rtAdult(String(o.title || ""), o)) continue;
    const episodes = series ? rtEpisodes(o) : 0;
    const first = rtLinks(o, series ? 1 : 0);
    if (first.length) return { post: o, series, season: se, episodes: series ? Math.max(episodes, 1) : 0 };
  }
  return null;
}

// A post on the embed server as it is, for its own title page (no search needed).
export function rtFromPost(o) {
  if (!o) return null;
  const series = rtIsSeries(o);
  const se = series ? seasonOf(String(o.title || "")) || Number((String(o.title || "").match(/season\s*(\d{1,2})/i) || [])[1]) || 1 : 0;
  return { post: o, series, season: se, episodes: series ? Math.max(rtEpisodes(o), 1) : 0 };
}
const rtSlugs = (o, k) => ((o && o[k]) || []).map((x) => (x && x.slug && x.slug.current) || "").filter(Boolean);
const rtTitles = (o, k) => ((o && o[k]) || []).map((x) => (x && x.title) || "").filter(Boolean);
const rtIsSeries = (o) => rtSlugs(o, "type").includes("web-series") || rtTitles(o, "type").some((t) => /web series/i.test(t)) || /\bseason\s*\d/i.test(String(o.title || ""));
export function rtImg(ref, w = 500) {
  const m = String(ref || "").trim().match(/^image-([a-f0-9]+)-(\d+x\d+)-([a-z0-9]+)$/);
  return m ? "https://img.rtally.xyz/" + m[1] + "-" + m[2] + "." + m[3] + "?w=" + w + "&q=70&auto=format" : "";
}
const RT_SEASON = /[\s:–-]*\(?\s*season\s*(\d{1,2})(?:\s*[-–&]\s*(\d{1,2}))?\s*\)?.*$/i;
export function rtItem(o) {
  const slug = (o.slug && o.slug.current) || o.slug || "";
  const raw = String(o.title || "").trim();
  if (!slug || !raw || rtAdult(raw, o)) return null;
  const series = rtIsSeries(o);
  const show = series ? raw.replace(RT_SEASON, "").trim() || raw : raw;
  const langs = rtTitles(o, "language").join(" ");
  const se = series ? Number((raw.match(/season\s*(\d{1,2})/i) || [])[1]) || 1 : 0;
  const year = rtTitles(o, "year")[0] || "";
  return {
    src: "rt", id: slug, path: slug, title: series ? show + " S" + String(se).padStart(2, "0") + (year ? " (" + year + ")" : "") : raw + (year ? " (" + year + ")" : ""),
    name: cleanName(show) || show, year, poster: rtImg(o.mainImage && o.mainImage.asset && o.mainImage.asset._ref),
    kind: series || isShow(raw) ? "series" : rtSlugs(o, "genres").includes("animation") ? "anime" : "movie",
    lang: langOf(langs) || langOf(slug.replace(/-/g, " ")), dub: /dubb/i.test(slug + " " + langs),
    // (The site's own "rating" is not IMDb's: every title has 8.5–9. The real one is looked up.)
    rating: "", story: o.description || "",
  };
}
// One page of a list on the embed server (16 titles a page) and how many pages it has.
export async function rtList(path, page = 1) {
  const r = await cached("rtl" + path + page, 20, async () => {
    try {
      const res = await fetch(RT + path + (page > 1 ? "?page=" + page : ""));
      if (!res.ok) return null;
      const h = await res.text();
      let data = "";
      for (const m of h.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) { try { data += JSON.parse('"' + m[1] + '"'); } catch (e) {} }
      const i = data.indexOf('"posts":[');
      if (i < 0) return null;
      let depth = 0, inStr = false, k = i + 8;
      for (; k < data.length; k++) {
        const ch = data[k];
        if (inStr) { if (ch === "\\") k++; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true; else if (ch === "[" || ch === "{") depth++; else if ((ch === "]" || ch === "}") && --depth === 0) break;
      }
      const posts = JSON.parse(data.slice(i + 8, k + 1));
      const tail = data.slice(k, k + 200);
      const total = Number((tail.match(/"total":(\d+)/) || [])[1]) || 0;
      const limit = Number((tail.match(/"limit":(\d+)/) || [])[1]) || 16;
      return { posts: posts.filter((o) => o && o.hasAvailableLink !== false), pages: total ? Math.ceil(total / limit) : 0 };
    } catch (e) { return null; }
  });
  if (!r) return { items: [], pages: 0 };
  return { items: clean(r.posts.map(rtItem).filter(Boolean)), pages: r.pages };
}
export async function rtTitle(slug) { const o = await rtPost(slug); return o && !rtAdult(String(o.title || ""), o) ? { item: rtItem(o), rt: rtFromPost(o), post: o } : null; }

// ---------- merge: one poster per title ----------
// Cinedor 2 copies come first (they play on the web); a Google thumbnail poster takes a better one.
export function merge(...lists) {
  const out = new Map();
  for (const list of lists) for (const it of list || []) {
    const k = matchKey(it);
    const have = out.get(k);
    if (!have) { out.set(k, { ...it, also: [] }); continue; }
    // Cinedor 3 (BDHD) only downloads: a copy from a server that plays takes its place.
    if (have.src === "s3" && it.src !== "s3") {
      const { also, ...old } = have;
      out.set(k, { ...it, also: [...also, old], poster: it.poster || have.poster, dub: have.dub || it.dub, adult: have.adult || it.adult, lang: it.lang || have.lang });
      continue;
    }
    have.also.push(it);
    if ((!have.poster || isGoogleThumb(have.poster)) && it.poster && !isGoogleThumb(it.poster)) have.poster = it.poster;
    if (!have.dub && it.dub) have.dub = true;
    if (it.adult) have.adult = true;
    if (!have.lang && it.lang) have.lang = it.lang;
  }
  return [...out.values()].map((x) => { const c = canon(x); return { ...c, also: x.also }; });
}
const isGoogleThumb = (u) => GOOGLE_THUMB.test(u);

// Looks for the same title on Cinedor 2 (it plays on the web).
// A series is matched on its name and season (each season of a show has its own year there);
// a movie on its name and year (one year either way: release vs. upload year).
const noSeason = (t) => String(t || "").replace(/\s*\b(S(?:eason)?\s?\d{1,2}|Season\s*\d+)\b.*$/i, "").trim();
const seasonWanted = (it) => seasonOf(it.title || "") || seasonOf(it.name || "") || Number((String(it.path || it.id || "").match(/-s(\d{1,2})$/) || [])[1]) || 0;
// Names that differ only in spaces or "and"/"&" are the same title ("DeSu 7" / "DeSu7").
const tight = (t) => keyOf(t).replace(/\band\b/g, "").replace(/\s+/g, "");
// Every language copy of a film on Cinedor 2 ("… Hindi ORG", "… [ORG Bengali Dubbed]"), for the
// player's Audio menu. The copy playing now is in the list too.
export async function dubsOnS2(it, path, title) {
  // Copies differ by language words ("Hindi ORG", "Bengali Dubbed"), and Cinedor 2 gives a new
  // address each time, so copies are matched on the name without those words.
  const bare = (t) => tight(noSeason(cleanName(t)).replace(/\b(hindi|bangla|bengali|tamil|telugu|english|korean|org|original|dubbed|dub|dual|audio|multi|full\s*hd|hd)\b/gi, " "));
  const base = noSeason(it.name || cleanName(it.title));
  const hits = await s2Search(base);
  const want = bare(title || it.title), y = Number(it.year) || 0;
  const seen = new Set();
  const out = [];
  const add = (p, t) => {
    const name = langOf(t) || "Original";
    if (seen.has(name)) return;
    seen.add(name);
    out.push({ name, path: p });
  };
  add(path, title || it.title);
  for (const h of hits) {
    if (h.path === path || h.kind !== "movie" || bare(h.title) !== want) continue;
    if (y && Number(h.year) && Math.abs(Number(h.year) - y) > 1) continue;
    add(h.path, h.title);
  }
  return out.length > 1 ? out : [];
}
export async function findOnS2(it) {
  const base = noSeason(it.name || cleanName(it.title));
  const hits = await s2Search(base);
  const k = matchKey(it);
  const exact = hits.find((h) => matchKey(h) === k);
  if (exact) return exact;
  const want = tight(base);
  const same = hits.filter((h) => tight(noSeason(h.name)) === want);
  const series = it.kind !== "movie" || seasonWanted(it) > 0;
  if (series) {
    const shows = same.filter((h) => h.kind !== "movie" || seasonOf(h.title));
    const se = seasonWanted(it);
    return shows.find((h) => (seasonOf(h.title) || 1) === (se || 1)) || (se ? null : shows.sort((a, b) => (seasonOf(a.title) || 1) - (seasonOf(b.title) || 1))[0]) || null;
  }
  const y = Number(it.year) || 0;
  return same.find((h) => h.kind === "movie" && (!y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1)) || null;
}

// Looks for the same movie on Cinedor 3. Its files carry a plain name (no other site's name in it),
// so the website offers them first for downloads. This does not follow the Admin's Cinedor 3 switch
// (that switch also turns the server on in the app).
export async function findOnS3(it) {
  if (!it || !it.name) return null;
  const name = keyOf(it.name);
  // The site search trips on punctuation ("O.M: Operation Mole"), so plain words are sent.
  const words = name.split(" ").filter((w) => w.length > 2).join(" ") || name;
  const hits = await s3List(1, "&search=" + enc(words), true);
  const same = (h) => (!h.year || !it.year || h.year === it.year) && seasonOf(h.title) === seasonOf(it.title || "");
  const k = (h) => keyOf(h.name);
  return hits.find((h) => same(h) && k(h) === name)
    || hits.find((h) => same(h) && h.year && it.year && name.length >= 6 && k(h).length >= 6 && (name.endsWith(" " + k(h)) || k(h).endsWith(" " + name)))
    || null;
}

// Looks for the same title on Cinedor 4 (MovieNestBD). Its names often add the actor
// ("Toofan Shakib Khan"), so a name that starts with ours and has the same year counts too.
export async function findOnS4(it) {
  const hits = await s4Search(it.name);
  const k = matchKey(it), name = keyOf(it.name);
  return hits.find((h) => matchKey(h) === k)
    || hits.find((h) => keyOf(h.name) === name && (!h.year || !it.year || h.year === it.year) && seasonOf(h.title) === seasonOf(it.title))
    || hits.find((h) => name.length >= 4 && h.year && it.year && h.year === it.year && keyOf(h.name).startsWith(name + " "))
    || null;
}

export async function searchAll(q) {
  const [a, b, c, d, e] = await Promise.all([s2Search(q), s4Search(q), s1Search(q), s3Search(q), s7Search(q)]);
  const all = merge(a, b, d, c, e);
  const words = keyOf(q).split(" ").filter(Boolean);
  const score = (it) => {
    const k = keyOf(it.name);
    if (k === keyOf(q)) return 0;
    if (k.startsWith(keyOf(q))) return 1;
    return words.every((w) => k.includes(w)) ? 2 : 3;
  };
  return all.sort((x, y) => score(x) - score(y));
}

// ---------- Live TV ----------
export function parseM3u(text, group) {
  const out = [];
  let cur = null;
  for (const line of String(text || "").split(/\r?\n/)) {
    const l = line.trim();
    if (l.startsWith("#EXTINF")) {
      const name = l.slice(l.lastIndexOf(",") + 1).trim();
      const logo = (l.match(/tvg-logo="([^"]*)"/) || [])[1] || "";
      cur = { name, logo, group };
    } else if (l.startsWith("#EXTVLCOPT")) {
      const ref = l.match(/http-referr?er=(.*)$/i);
      if (cur && ref) cur.referer = ref[1].trim();
    } else if (l && !l.startsWith("#") && cur) {
      cur.url = l;
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

export async function channels() {
  return cached("tv", 60, async () => {
    const files = [["tv/tv_channels.m3u", "Bangladesh"], ["tv/tv_bdxi.m3u", "More Channels"], ["tv/tv_more.m3u", "International"]];
    const extra = cfg.raw.tvPlaylistUrl ? [[cfg.raw.tvPlaylistUrl, "More Channels"]] : [];
    const logos = await fetch("tv/logos.json").then((r) => r.json()).catch(() => ({}));
    const texts = await Promise.all(files.concat(extra).map(async ([u, g]) => {
      try { const r = await fetch(u); return r.ok ? parseM3u(await r.text(), g) : []; } catch (e) { return []; }
    }));
    const admin = (cfg.raw.tvChannels || []).filter((c) => c && c.url && !c.hidden).map((c) => ({
      name: c.name || "Channel", url: c.url, logo: c.logo || "", group: c.group || "Bangladesh", referer: c.referer || "",
    }));
    // One entry per channel name (the first, usually best, copy), extra copies kept as backups.
    const byName = new Map();
    for (const c of admin.concat(...texts)) {
      const k = c.name.replace(/\((\d{3,4}p|sd|hd|fhd)\)|\[[^\]]*\]/gi, "").trim().toLowerCase();
      if (!k) continue;
      if (!byName.has(k)) byName.set(k, { ...c, name: c.name.replace(/\s*\((\d{3,4}p|sd|hd|fhd)\)/gi, "").replace(/\s*\[[^\]]*\]/g, "").trim(), backups: [] });
      else byName.get(k).backups.push(c);
    }
    const out = [...byName.values()];
    for (const c of out) if (!c.logo) c.logo = logos[c.name.toLowerCase()] || "";
    return out;
  });
}

// ---------- is it really anime? ----------
// Some servers file Western cartoons (Sing, Wildwood...) as anime. AniList (free, public, no key)
// knows every anime: a title is kept only if AniList has an anime of that name. Answers are
// remembered in the browser; if AniList can't be reached, nothing is dropped.
const AL_URL = "https://graphql.anilist.co";
const alKey = (t) => keyOf(cleanName(String(t || "").replace(/\bS(?:eason)?\s?\d{1,2}\b/gi, "")));
async function alVerdicts(items) {
  const memo = store.get("cd_al", {});
  const ask = [...new Set(items.map((it) => alKey(it.name || it.title)).filter((k) => k && !(k in memo)))];
  const names = {};
  items.forEach((it) => { const k = alKey(it.name || it.title); if (!names[k]) names[k] = cleanName(String(it.name || it.title).replace(/\bS(?:eason)?\s?\d{1,2}\b/gi, "")); });
  let failed = false;
  for (let i = 0; i < ask.length; i += 20) {
    const part = ask.slice(i, i + 20);
    const q = "{" + part.map((k, j) => "a" + j + ":Page(perPage:3){media(search:" + JSON.stringify(names[k]) + ",type:ANIME){title{romaji english} synonyms}}").join(" ") + "}";
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(AL_URL, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query: q }), signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json();
      if (!j || !j.data) { failed = true; continue; }
      part.forEach((k, j2) => {
        const media = ((j.data["a" + j2] || {}).media) || [];
        memo[k] = media.some((m) => [m.title && m.title.english, m.title && m.title.romaji].concat(m.synonyms || []).filter(Boolean)
          .map((x) => keyOf(x)).some((x) => x.length >= 3 && (x === k || (k.length >= 5 && x.includes(k)) || (x.length >= 6 && k.includes(x)))));
      });
    } catch (e) { failed = true; }
  }
  try { const keys = Object.keys(memo); if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach((k) => delete memo[k]); store.set("cd_al", memo); } catch (e) {}
  return { memo, failed };
}
export async function onlyAnime(items) {
  const { memo, failed } = await alVerdicts(items);
  return items.filter((it) => { const k = alKey(it.name || it.title); return k in memo ? memo[k] : failed || !k; });
}
// 18+ list: no animation of any kind (hentai). A title AniList knows as anime is dropped; when
// AniList can't be asked, a title not checked before is dropped too.
// Never: titles about force or about anyone who may be under 18.
const NOT_OK = /\brap(e|ed|ist)\b|forced|\bforce\b|abuse|drugged|sleeping|\bteen|\byoung|school|student|college|campus|innocent|virgin|\bstep|sister|brother|daughter|\bniece|\bminor|\bkid|\bchild|\bbaby|\blittle\b|\bpetite\b|incest|family|teacher|tutor|schoolgirl/i;
const DRAWN = /animation|anime|\bova\b|\bona\b|hentai|cartoon|3d\s*cg|\bcg\b|manga|doujin/i;
const hostOf = (u) => (String(u || "").match(/^https?:\/\/([^/]+)/i) || [])[1] || "";
// Picture hosts of anime / hentai sites, and hosts that only carry live-action 18+ films.
const DRAWN_HOST = /myanimelist|wikia|nocookie|hentai|doujin|animeoshi|pmgstatic|anilist|kitsu|anidb/i;
const LIVE_HOST = /xprimehub|themoviedb|tmdb\.org|atrangii|ullu|kooku|primeplay|rogmovies|maza18|imageflix/i;
// Japanese-looking names ("Akane wa Tsumare...", "Hitori Tsuma"): in this list they are hentai.
const JAPANESE = /tsu|\bshi|chi\b|ryo|kyo|\b(no|wa|ga|wo|ni|de|to|ka)\b|(zuma|suke|hime|chan|kun|sama|sensei|onee|nii)\b/i;
async function noAnimation(items) {
  const left = items.filter((it) => {
    const t = (it.title || "") + " " + (it.path || "");
    return !NOT_OK.test(t) && !DRAWN.test(t + " " + (it.poster || "")) && !DRAWN_HOST.test(hostOf(it.poster)) && !JAPANESE.test(it.name || it.title || "");
  });
  const { memo } = await alVerdicts(left);
  return left.filter((it) => {
    const k = alKey(it.name || it.title);
    if (k && k in memo) return memo[k] === false;
    // AniList could not be asked: only films whose picture comes from a live-action 18+ host.
    return LIVE_HOST.test(hostOf(it.poster));
  });
}

// ---------- vixsrc (embed player, last try) ----------
// vixsrc lists only its TMDB/IMDb numbers. A title's IMDb number comes from IMDb's search; both
// are read through Netlify (/vx/, /imdb/) because neither lets another site read them directly.
const VX = OVERRIDE.vx || "/vx";
const IMDB = OVERRIDE.imdb || "/imdb";
const vxLists = {};
function vxList(type) {
  if (!vxLists[type]) {
    vxLists[type] = getJson(VX + "/list/" + type + "/?lang=", 30000).then((l) => {
      const m = new Map();
      (Array.isArray(l) ? l : []).forEach((x) => { if (x && x.imdb_id && x.tmdb_id) m.set(x.imdb_id, x.tmdb_id); });
      if (!m.size) delete vxLists[type];
      return m;
    }).catch(() => { delete vxLists[type]; return new Map(); });
  }
  return vxLists[type];
}
/** {type: "movie"|"tv", tmdb, season} for a title vixsrc has, or null. */
export async function vixFor(it) {
  const series = it.kind !== "movie";
  const raw = String(it.name || it.title || "");
  const se = Number((String(it.title || raw).match(/\bS(\d{1,2})\b|season\s*(\d{1,2})/i) || [])[1] || (String(it.title || raw).match(/season\s*(\d{1,2})/i) || [])[1] || 1);
  const base = raw.replace(/\s*\b(S\d{1,2}|Season\s*\d+)\b.*$/i, "").replace(/\s*\(\d{4}\)\s*$/, "").replace(/\s*\[[^\]]*\]/g, "").trim();
  if (!base) return null;
  const k = "cd_vx:" + keyOf(base) + "|" + (it.year || "") + "|" + (series ? "tv" : "movie");
  const old = store.get(k, null);
  if (old && Date.now() - old.at < 3 * 864e5) return old.v ? { ...old.v, season: se } : null;
  const q = base.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  const d = await getJson(IMDB + "/" + (q[0] || "x") + "/" + encodeURIComponent(q) + ".json", 12000);
  const want = keyOf(base), y = Number(it.year) || 0;
  const kinds = series ? /tvSeries|tvMiniSeries/ : /^movie$|tvMovie/;
  const hit = ((d && d.d) || []).find((h) => h.id && /^tt/.test(h.id) && kinds.test(h.qid || "") && keyOf(h.l) === want &&
    (series || !y || !h.y || Math.abs(h.y - y) <= 1));
  let v = null;
  if (hit) {
    const tmdb = (await vxList(series ? "tv" : "movie")).get(hit.id);
    if (tmdb) v = { type: series ? "tv" : "movie", tmdb };
  }
  store.set(k, { at: Date.now(), v });
  return v ? { ...v, season: se } : null;
}
export const vixUrl = (v, ep) => "https://vixsrc.to/" + (v.type === "tv" ? "tv/" + v.tmdb + "/" + (v.season || 1) + "/" + (ep || 1) : "movie/" + v.tmdb);
