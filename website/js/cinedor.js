// Cinedor API: every video and download on this website comes from here.
// The API address and the website key are set in index.html (window.CINEDOR_API).
// The key only works on the websites written on it in Admin → API keys, so copying it is no use.
const C = (typeof window !== "undefined" && window.CINEDOR_API) || {};
export const API = String(C.url || "https://official.cinedor-api.workers.dev").replace(/\/+$/, "");
// Until a real key is pasted in index.html, no key is sent (the API works without one when "Require key" is off).
const KEY = /^cd_[A-Za-z0-9]{8,}$/.test(String(C.key || "").trim()) ? String(C.key).trim() : "";
const enc = encodeURIComponent;

async function call(path, init = {}, ms = 25000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const headers = { ...(init.headers || {}) };
    if (KEY) headers["X-Api-Key"] = KEY;
    const r = await fetch(API + path, { ...init, headers, signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (!j) return { ok: false, error: "The server did not answer (" + r.status + ")" };
    return j;
  } catch (e) {
    return { ok: false, error: "The server did not answer" };
  } finally {
    clearTimeout(t);
  }
}

// Every other site's data comes through the Cinedor API too: the website never calls a server itself.
export const viaApi = (u) => API + "/w/get?u=" + enc(u);
export function apiFetch(u, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (KEY) headers["X-Api-Key"] = KEY;
  return fetch(viaApi(u), { ...init, headers });
}
// Posters and photos, through the Cinedor API.
export const apiImg = (u) => (u && /^https?:\/\//i.test(u) ? API + "/w/img?u=" + enc(u) : u || "");
// MovieBox only for the rating, cast, genre and story (no posters, titles or videos from it).
export async function mbSearch(q) {
  const r = await call("/w/mb/search?q=" + enc(q), {}, 15000);
  return r && r.ok ? r.items || [] : null;
}
export async function mbDetail(path) {
  const r = await call("/w/mb/detail?path=" + enc(path), {}, 15000);
  return r && r.ok ? r : null;
}

// Everything about a title: its episodes, the qualities it has and if it plays or downloads.
// The answer never holds a real video address (the API seals them for website keys).
const known = new Map();
// The audio of one file, in plain words: "Bangla Dubbed", "Hindi", "Dual Audio"…
export function audioOf(f) {
  let l = String((f && f.language) || "").trim();
  if (!l || /^(unknown|n\/a|-)$/i.test(l)) return "";
  l = l.replace(/\bbengali\b/i, "Bangla").replace(/\s+/g, " ");
  if (/dual|multi/i.test(l)) return /multi/i.test(l) ? "Multi Audio" : "Dual Audio";
  const dub = (f && f.dub) || /dub/i.test(l);
  l = l.replace(/\b(org(inal)?|dubbed|dub|audio)\b/gi, "").replace(/\s+/g, " ").trim();
  l = l.charAt(0).toUpperCase() + l.slice(1);
  return l ? l + (dub ? " Dubbed" : "") : "";
}
const fileOf = (f, i) => ({ i, quality: f.quality || "HD", rawQuality: f.quality || "", size: f.size || "", src: f.src || "", format: f.format || "", mkv: !!f.mkv || /mkv/i.test(f.format || ""), lang: audioOf(f) });
// A video our player plays itself (mp4, m3u8 ...), not another site's player page.
const isDirect = (x) => x && !/embed|iframe/i.test(String(x.type || ""));
export function resolveTitle(it) {
  const k = it.src + ":" + (it.path || it.id);
  if (known.has(k)) return known.get(k);
  const q = "/u/resolve?src=" + enc(it.src) + "&id=" + enc(it.path || it.id) + "&name=" + enc(it.title || it.name || "") +
    "&year=" + enc(it.year || "") + "&kind=" + enc(it.kind === "movie" ? "movie" : "series");
  const p = call(q).then((r) => {
    if (!r || !r.ok) { known.delete(k); return null; }
    // MovieBox (Cinedor 1) videos are never used here: its files refuse browsers (HTTP 429).
    // Its posters stay; the film plays and downloads from the other servers that have it.
    const no1 = (l) => (l || []).filter((x) => x && x.src !== "s1");
    // Files keep their number in the API's list (the download page picks by it): numbered first, then left out.
    const files1 = (l) => (l || []).map(fileOf).filter((f) => f.src !== "s1");
    r = { ...r, streamOptions: no1(r.streamOptions), episodes: (r.episodes || []).map((e) => (e ? { ...e, streams: no1(e.streams) } : e)) };
    const eps = (r.episodes || []).filter((e) => e && e.episode > 0);
    // The API sends the first episodes with their videos and, in "seasons", how many each season has.
    // The others are listed too (their videos and files come when they are opened), in order.
    const have = new Set(eps.map((e) => (e.season || 1) + ":" + e.episode));
    for (const sn of r.seasons || []) {
      const se = Number(sn && sn.season) || 0, n = Math.min(Number(sn && sn.episodeCount) || 0, 500);
      const got = eps.filter((e) => (e.season || 1) === se && !e.later);
      // Some servers give the last episode's number here, not a count (Gopal Bhar S13: episodes
      // 1221-1351, "1351"). Only a few missing episodes are added; never hundreds that do not exist.
      const firstGot = got.length ? Math.min(...got.map((e) => e.episode)) : 1;
      if (!se || n <= got.length || n - got.length > Math.max(got.length, 12) || firstGot > 30) continue;
      for (let ep = 1; ep <= n; ep++) if (!have.has(se + ":" + ep)) { have.add(se + ":" + ep); eps.push({ season: se, episode: ep, title: "", streams: [], downloads: [], later: true }); }
    }
    eps.sort((a, b) => (a.season || 1) - (b.season || 1) || a.episode - b.episode);
    const playsEp = eps.some((e) => !e.later && (e.streams || []).length);
    const files = files1(r.downloadOptions).length + eps.reduce((n, e) => n + files1(e.downloads).length, 0);
    return {
      item: r.item || null,
      synopsis: r.synopsis || "",
      // Only the qualities the other servers have (MovieBox's are not offered here).
      qualities: (r.qualities || []).filter((q) => (r.streamOptions || []).concat(r.downloadOptions || [], ...eps.map((e) => (e.streams || []).concat(e.downloads || [])))
        .some((x) => x && x.src !== "s1" && String(x.quality || "").toLowerCase() === String(q).toLowerCase())),
      languages: r.languages || [],
      episodes: eps.map((e) => ({ season: e.season || 1, episode: e.episode, title: e.title || "", plays: e.later || (e.streams || []).length > 0, files: files1(e.downloads),
        direct: (e.streams || []).some(isDirect), outside: (e.streams || []).length > 0 && !(e.streams || []).some(isDirect) })),
      // Only another site's player (embed), no video of our own: the page then looks on the other servers first.
      outside: (() => { const all = (r.streamOptions || []).concat(...eps.map((e) => e.streams || [])); return all.length > 0 && !all.some(isDirect); })(),
      plays: (r.streamOptions || []).length > 0 || playsEp,
      downloads: files > 0,
      files: files1(r.downloadOptions),
    };
  });
  known.set(k, p);
  return p;
}

// The Cinedor player for a title (or one episode). It opens only inside this website.
export function playerUrl(it, se, ep) {
  return API + "/watch?src=" + enc(it.src) + "&id=" + enc(it.path || it.id) + "&name=" + enc(it.title || it.name || "") +
    "&year=" + enc(it.year || "") + "&kind=" + enc(it.kind === "movie" ? "movie" : "series") +
    (se > 0 && ep > 0 ? "&se=" + se + "&ep=" + ep : "") + "&ui=site";
}

// A Cinedor download page for the title: the files on it carry the Cinedor name.
// One page is made per title and kept for 6 hours on this device.
export async function downloadPage(it) {
  const k = "cd_dlpage2:" + it.src + ":" + (it.path || it.id);
  try {
    const old = JSON.parse(localStorage.getItem(k) || "null");
    if (old && old.url && old.until > Date.now() + 10 * 60000) return old.url;
  } catch (e) {}
  const r = await call("/links/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ src: it.src, externalId: it.path || it.id, title: it.title || it.name || "Cinedor", poster: it.poster || "", year: it.year || "", kind: it.kind === "movie" ? "movie" : "series", ttlSeconds: 6 * 3600 }),
  });
  if (!r || !r.ok || !r.link || !r.link.url) throw new Error((r && r.error) || "Could not make the download page");
  const url = API + r.link.url;
  try { localStorage.setItem(k, JSON.stringify({ url, until: Date.now() + 6 * 3600 * 1000 })); } catch (e) {}
  return url;
}

// Titles from one server of the API (used for Cinedor 7: MovieDokan + EXdokan).
// cat: new, movies, series, adult
export async function apiList(src, cat, page) {
  const r = await call("/list?src=" + enc(src) + "&cat=" + enc(cat || "new") + "&page=" + (page || 1), {}, 20000);
  return { items: (r && r.ok && r.items) || [], more: !!(r && r.ok && (r.items || []).length) };
}
export async function apiSearch(src, q) {
  const r = await call("/search?src=" + enc(src) + "&q=" + enc(q), {}, 15000);
  return (r && r.ok && r.items) || [];
}

// The file of one quality, straight away: the download page sends the browser on to that file.
export async function downloadFile(it, f, se, ep) {
  const page = await downloadPage(it);
  return page + "&pick=" + (f.i || 0) + "&q=" + enc(f.rawQuality || "") + "&sz=" + enc(f.size || "") + "&srv=" + enc(f.src || "") +
    (se > 0 && ep > 0 ? "&se=" + se + "&ep=" + ep : "");
}

// The files of one episode that was not opened yet (the API gives the first ones with the title).
export async function episodeFiles(it, se, ep) {
  const r = await call("/u/episode?src=" + enc(it.src) + "&id=" + enc(it.path || it.id) + "&name=" + enc(it.title || it.name || "") + "&se=" + se + "&ep=" + ep, {}, 30000);
  return ((r && r.ok && r.episode && r.episode.downloads) || []).map(fileOf).filter((f) => f.src !== "s1");
}

// New titles this website showed: they wait in Website Admin → Posters until the owner adds them.
/** One view of a title page (the API counts it once per visitor every 6 hours). */
export function postView(nk, kind = "page") {
  if (!KEY || !nk) return;
  call("/site/view", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nk, kind }), keepalive: true }, 15000).catch(() => {});
}
export function postSeen(items) {
  if (!KEY || !items.length) return;
  call("/site/seen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) }, 15000).catch(() => {});
}
