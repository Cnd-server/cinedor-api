// CINEDOR API v2.1.0 — Universal Server Download Management System (Cloudflare Worker)
// Preserves 100% compatibility with existing Android app routes & D1 tables (settings, keys, logs, daily)
// Adds unified server normalization, HLS vs Download separation, link tokens, /d/:linkId branded page, and admin diagnostics.

const DEFAULTS = {
  S2_URL: "https://cinedor-server2.khanbhai19u.workers.dev",
  S4_URL: "https://serverofficial3.cinedor.workers.dev",
  S5_URL: "https://filmsoo.vip",
  S6_URL: "https://moviehubbd.net",
  S7_URL: "https://moviedokan.vip",
  TV_BASE: "https://cinedor.netlify.app/tv/",
};
const RT_BASE = "https://rtally.site";
const MB_API_BASE = "https://h5-api.aoneroom.com";
const MB_WEB_ORIGIN = "https://moviebox01.com";
const BD_HOSTS = ["https://bdhdmusic23.hair", "https://bdhdmusic23.casa"];
const MH_HOSTS = ["https://moviehubbd.net", "https://moviehubbd.one", "https://moviehubbd.org"];
const TV_FALLBACK = [
  ["https://iptv-org.github.io/iptv/countries/bd.m3u", "Bangladesh"],
  ["https://iptv-org.github.io/iptv/countries/in.m3u", "International"],
];
const VERSION = "3.6.0";
const HOSTS_OF = {
  s1: ["aoneroom", "moviebox", "hakunaymatata"],
  s2: ["cinedor-server2"],
  s3: ["bdhdmusic"],
  s4: ["serverofficial3"],
  s5: ["filmsoo"],
  s6: ["moviehubbd", "driveshare", "mhbcloud"],
  s7: ["moviedokan", "exdokan", "dldokan"],
  rt: ["rtally"],
  tv: ["netlify", "iptv-org", "moviehubbd"],
};
const SERVERS = [
  ["s1", "Cinedor 1 (MovieBox)"],
  ["s2", "Cinedor 2"],
  ["s3", "Cinedor 3"],
  ["s4", "Cinedor 4 (MovieNestBD)"],
  ["s5", "Cinedor 5 (FilmSoo)"],
  ["s6", "Cinedor 6 (MovieHubBD)"],
  ["s7", "Cinedor 7 (MovieDokan)"],
  ["rt", "Embed server"],
  ["tv", "Live TV"],
];
const SERVER_NAMES = Object.fromEntries(SERVERS);
const PUBLIC_SERVER_NAMES = {
  s1: "Cinedor Server 1",
  s2: "Cinedor Server 2",
  s3: "Cinedor Server 3",
  s4: "Cinedor Server 4",
  s5: "Cinedor Server 5",
  s6: "Cinedor Server 6",
  s7: "Cinedor Server 7",
  rt: "Cinedor Stream Server",
  tv: "Cinedor Live TV",
};

let E = {};
let DB = null;
let SET = {};
const enc = encodeURIComponent;
const off = (s) => SET["off_" + s] === "1";

export default {
  async fetch(request, env, ctx) {
    E = { ...DEFAULTS, ...pick(env) };
    DB = env && env.DB && typeof env.DB.prepare === "function" ? env.DB : null;
    const url = new URL(request.url);
    const route = url.pathname.replace(/\/+$/, "") || "/";

    if (route === "/admin" || route.startsWith("/admin/")) return admin(request, url, route);
    if (route === "/site-admin" || route.startsWith("/site-admin/")) return siteAdmin(request, url, route);
    if (route === "/favicon.ico" || route === "/robots.txt") {
      return new Response(route === "/robots.txt" ? "User-agent: *\nDisallow: /\n" : null, {
        status: route === "/robots.txt" ? 200 : 204,
        headers: { "Content-Type": "text/plain", "Cache-Control": "public, max-age=86400" },
      });
    }

    const t0 = Date.now();
    await loadSettings();

    // Branded CINEDOR Download Page (/d/:linkId)
    if (route.startsWith("/d/")) {
      const linkId = route.slice(3).split("/")[0];
      const res = await renderBrandedDownloadPage(linkId, url, request);
      if (DB) ctx.waitUntil(logRequest({ id: "page" }, "/d/:linkId", url, res.status, Date.now() - t0, request).catch(() => {}));
      return res;
    }

    // Watch and Download buttons for other websites: <script src="/links.js" data-key="...">
    if (route === "/links.js" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null : LINKS_JS, { headers: {
        "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600",
        "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" } });
    }

    // Standalone Branded CINEDOR Player (/watch)
    if (route === "/watch" && request.method === "GET") {
      return renderWatchPlayerPage(url, ctx, request);
    }

    const r = await serve(request, url, route, ctx);
    if (DB && route !== "/health" && route !== "/" && (request.method === "GET" || request.method === "POST")) {
      ctx.waitUntil(logRequest(r.who, route, url, r.res.status, Date.now() - t0, request).catch(() => {}));
    }
    return r.res;
  },
};

async function serve(request, url, route, ctx) {
  const origin = request.headers.get("Origin") || "";
  const out = (res, who) => ({ res, who: who || { id: "-" } });
  const cors0 = corsHeaders(origin, null);

  if (request.method === "OPTIONS") return out(new Response(null, { status: 204, headers: cors0 }));
  if (route === "/health" || route === "/") return out(json({ ok: true, name: "Cinedor API", version: VERSION }, 200, cors0));
  const workerCfgQuick = getWorkerRemoteConfig(url.origin);
  if ((route === "/config" || route === "/u/config" || (workerCfgQuick.customConfigPath && route === workerCfgQuick.customConfigPath)) && request.method === "GET") {
    const fresh = url.searchParams.get("fresh") === "1";
    return out(
      json(workerCfgQuick, 200, {
        ...cors0,
        "Cache-Control": fresh ? "no-store" : "public, max-age=60, stale-while-revalidate=300",
      })
    );
  }
  // The website's settings from Website Admin (/site-admin): ads, social links, notice, servers...
  if (route === "/site/config" && request.method === "GET") {
    return out(json(siteConfigNow(), 200, { ...cors0, "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" }));
  }
  // View counts and "added" dates shown under every poster.
  if (route === "/site/stats" && request.method === "GET") {
    return out(json(await siteStatsPublic(), 200, { ...cors0, "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" }));
  }
  if (route === "/site/titles" && request.method === "GET") {
    return out(json(await siteTitlesPublic(), 200, { ...cors0, "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" }));
  }
  if ((route === "/stream" || route === "/u/stream") && (request.method === "GET" || request.method === "HEAD")) {
    return out(await handleStreamProxy(request, url, cors0));
  }
  // Posters and pictures for the website: <img> cannot send a key, so only pictures come through here.
  if (route === "/w/img" && (request.method === "GET" || request.method === "HEAD")) {
    return out(await webImg(request, url, ctx), { id: "img" });
  }
  if (SET.api_off === "1") return out(json({ ok: false, error: "The API is paused" }, 503, cors0));

  // The Download button on the /d page is a plain browser click, so it cannot send X-Api-Key.
  // The link itself is signed (id + token, checked in handleLinkGo), so it needs no key.
  if (route === "/links/go" && (request.method === "GET" || request.method === "HEAD")) {
    const gip = request.headers.get("CF-Connecting-IP") || "0";
    if (!rateOk(gip + "|go", 60)) return out(json({ ok: false, error: "Too many requests, wait a minute" }, 429, { ...cors0, "Retry-After": "60" }));
    return out(await handleLinkGo(url.searchParams, cors0, ctx, request), { id: "link" });
  }

  const who = await checkKey(request.headers.get("X-Api-Key") || "", origin);
  const cors = corsHeaders(origin, who);
  if (!who.ok) return out(json({ ok: false, error: who.error }, who.status, cors), who);

  const ip = request.headers.get("CF-Connecting-IP") || "0";
  if (!rateOk(ip + "|" + who.id, who.rate)) {
    return out(json({ ok: false, error: "Too many requests, wait a minute" }, 429, { ...cors, "Retry-After": "60" }), who);
  }

  try {
    // Public signed link verification & download click redirect
    if (route === "/links/verify" && request.method === "GET") {
      return out(await handleVerifyLink(url.searchParams, cors), who);
    }
    if (route === "/links/go" && (request.method === "GET" || request.method === "HEAD")) {
      return out(await handleLinkGo(url.searchParams, cors, ctx, request), who);
    }
    if (route === "/links/generate" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return out(await handleGenerateLink(body, who, cors, origin), who);
    }

    // New titles the website showed: they wait in Website Admin → Posters.
    if (route === "/site/seen" && request.method === "POST") {
      if (!(who.origins && who.origins.length)) return out(json({ ok: false, error: "Website keys only" }, 403, cors), who);
      if (!rateOk(ip + "|seen", 30)) return out(json({ ok: false, error: "Too many requests" }, 429, cors), who);
      return out(json(await siteSeen(request, who), 200, { ...cors, "Cache-Control": "no-store" }), who);
    }
    // One view when a visitor opens a title page on the website (once per title per visitor every 6 hours).
    if (route === "/site/view" && request.method === "POST") {
      if (!(who.origins && who.origins.length)) return out(json({ ok: false, error: "Website keys only" }, 403, cors), who);
      if (!rateOk(ip + "|view", 20)) return out(json({ ok: false, error: "Too many requests" }, 429, cors), who);
      return out(json(await siteView(request, ip), 200, { ...cors, "Cache-Control": "no-store" }), who);
    }
    // The website reads every server through this API: it never calls the servers itself.
    if (route === "/w/get" && (request.method === "GET" || request.method === "POST")) {
      if (!(who.origins && who.origins.length)) return out(json({ ok: false, error: "Website keys only" }, 403, cors), who);
      return out(await webGet(request, url, cors, ctx), who);
    }
    // MovieBox only gives the website its rating, cast, genre and story (no posters, titles or videos).
    if ((route === "/w/mb/search" || route === "/w/mb/detail") && request.method === "GET") {
      if (!(who.origins && who.origins.length)) return out(json({ ok: false, error: "Website keys only" }, 403, cors), who);
      const body = await edgeJson("mb" + route + "?" + sortedQuery(url), 6 * 3600, () => (route === "/w/mb/search" ? webMbSearch(url.searchParams) : webMbDetail(url.searchParams)), ctx);
      return out(json(body, 200, { ...cors, "Cache-Control": "public, max-age=3600" }), who);
    }
    if (request.method !== "GET") return out(json({ ok: false, error: "Only GET" }, 405, cors));

    if (route === "/token") return out(json(await makeToken(ip), 200, { ...cors, "Cache-Control": "no-store" }), who);
    if ((route === "/detail" || route === "/play" || route === "/u/resolve") && SET.require_token === "1") {
      if (!(await tokenOk(request.headers.get("X-Token") || "", ip))) {
        return out(json({ ok: false, error: "Missing or expired token, get a new one from /token" }, 401, cors), who);
      }
    }
    // Website keys never get real file addresses: the old app routes that return them are closed for them.
    const isWebKey = !!(who.origins && who.origins.length);
    if (isWebKey && ["/u/resolve", "/u/episode", "/list", "/search", "/home"].includes(route)) url.searchParams.set("nos1", "1");
    if (isWebKey && (route.startsWith("/raw/") || route === "/detail" || route === "/play")) {
      return out(json({ ok: false, error: "Websites use /u/resolve and /u/episode" }, 403, cors), who);
    }
    if (route.startsWith("/raw/")) return out(await raw(route, url, cors, ctx), who);

    const handler = ROUTES[route];
    if (!handler) return out(json({ ok: false, error: "Unknown route" }, 404, cors), who);

    const isLockRoute = route === "/u/resolve" || route === "/u/episode";
    const ttl = TTL[route] || (isLockRoute ? 300 : 0);
    const cacheKey = isLockRoute ? resolveCacheKey(route, url.searchParams) : new Request("https://cache.cinedor-api/v" + (SET.ver || "0") + route + "?" + sortedQuery(url), { method: "GET" });
    const fresh = url.searchParams.get("fresh") === "1";
    let body = null;
    if (ttl && !fresh) {
      let hit = await caches.default.match(cacheKey);
      let hitText = null;
      if (hit) {
        try { hitText = await hit.clone().text(); } catch { hitText = null; }
        // Drop edge-cached answers whose signed S1 video links have already expired
        if (hitText == null || hasStaleSignedUrl(hitText)) {
          ctx.waitUntil(caches.default.delete(cacheKey).catch(() => {}));
          hit = null;
        }
      }
      if (hit) {
        if (!isLockRoute) {
          const r = new Response(hitText, hit);
          for (const [k, v] of Object.entries(cors)) r.headers.set(k, v);
          r.headers.set("Cache-Control", `public, max-age=120, s-maxage=${ttl}, stale-while-revalidate=1800`);
          return out(r, who);
        }
        try { body = JSON.parse(hitText); } catch { body = null; }
      }
    }
    if (!body) {
      body = await handler(url.searchParams, ctx);
      if (ttl && body && body.ok !== false) {
        const keep = new Response(JSON.stringify(body), {
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${ttl}, stale-while-revalidate=1800` },
        });
        ctx.waitUntil(caches.default.put(cacheKey, keep));
      }
    }
    let outBody = isLockRoute && body && body.ok
      ? await applyWorkerPlayerLock(body, url.origin, route === "/u/episode" ? url.searchParams : null, viewerIpk(request))
      : body;
    if (isWebKey && outBody && typeof outBody === "object") outBody = await sealForWeb(outBody, url.origin, viewerIpk(request));
    const cacheHeader = isLockRoute
      ? "private, max-age=90, stale-while-revalidate=600"
      : `public, max-age=${Math.min(ttl || 60, 120)}, s-maxage=${ttl || 60}, stale-while-revalidate=1800`;
    const res = json(outBody, 200, { ...cors, "Cache-Control": cacheHeader });
    return out(res, who);
  } catch (e) {
    return out(json({ ok: false, error: "Server error" }, 500, cors), who);
  }
}

// ====================================================================================
// Database Schema (Existing + Additive Universal Download Tables)
// ====================================================================================
let schemaReady = false;
async function schema() {
  if (!DB || schemaReady) return;
  await DB.batch([
    DB.prepare("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS keys (id TEXT PRIMARY KEY, key TEXT UNIQUE, name TEXT, created INTEGER, expires INTEGER, enabled INTEGER, origins TEXT, rate INTEGER)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kid TEXT, route TEXT, q TEXT, status INTEGER, ms INTEGER, country TEXT)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS daily (day TEXT, kid TEXT, n INTEGER, err INTEGER, PRIMARY KEY (day, kid))"),
    DB.prepare("CREATE INDEX IF NOT EXISTS logs_at ON logs (at)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS server_records (id TEXT PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unknown', ms INTEGER NOT NULL DEFAULT 0, avg_ms INTEGER NOT NULL DEFAULT 0, total_checks INTEGER NOT NULL DEFAULT 0, failed_checks INTEGER NOT NULL DEFAULT 0, last_checked_at INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '')"),
    DB.prepare("CREATE TABLE IF NOT EXISTS source_records (source_key TEXT PRIMARY KEY, src TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, clean_name TEXT NOT NULL, kind TEXT NOT NULL, year TEXT NOT NULL DEFAULT '', poster TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT '', dub INTEGER NOT NULL DEFAULT 0, subtitles_json TEXT NOT NULL DEFAULT '[]', metadata_json TEXT NOT NULL DEFAULT '{}', last_synced_at INTEGER NOT NULL)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS download_records (id TEXT PRIMARY KEY, source_key TEXT NOT NULL, src TEXT NOT NULL, media_role TEXT NOT NULL, format TEXT NOT NULL, quality TEXT NOT NULL DEFAULT '', size_label TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT '', target_url TEXT NOT NULL, verified_ok INTEGER NOT NULL DEFAULT 0, verify_status INTEGER NOT NULL DEFAULT 0, content_type TEXT NOT NULL DEFAULT '', last_verified_at INTEGER NOT NULL)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS link_tokens (link_id TEXT PRIMARY KEY, source_key TEXT NOT NULL, src TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, poster TEXT NOT NULL DEFAULT '', year TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'movie', token_hash TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_by TEXT NOT NULL DEFAULT 'admin', allow_share INTEGER NOT NULL DEFAULT 1, max_clicks INTEGER NOT NULL DEFAULT 0, click_count INTEGER NOT NULL DEFAULT 0, last_clicked_at INTEGER NOT NULL DEFAULT 0, meta_json TEXT NOT NULL DEFAULT '{}')"),
    DB.prepare("CREATE TABLE IF NOT EXISTS download_stats (day TEXT NOT NULL, link_id TEXT NOT NULL, src TEXT NOT NULL, clicks INTEGER NOT NULL DEFAULT 0, success_count INTEGER NOT NULL DEFAULT 0, fail_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, link_id, src))"),
    DB.prepare("CREATE TABLE IF NOT EXISTS error_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, src TEXT NOT NULL, route TEXT NOT NULL, item_id TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '', message TEXT NOT NULL, retry_count INTEGER NOT NULL DEFAULT 0, resolved_by_src TEXT NOT NULL DEFAULT '')"),
  ]);
  schemaReady = true;
}

const SETTING_DEFAULTS = { direct_dl_sites: "https://cinedorchak.netlify.app", require_key: "1", require_token: "0", api_off: "0", rate: "300", ver: "0", default_link_ttl_sec: "3600" };
let setAt = 0;
async function loadSettings(force) {
  if (!DB) { SET = { ...SETTING_DEFAULTS, require_key: "0" }; return; }
  if (!force && Date.now() - setAt < 30000) return;
  try {
    await schema();
    const { results } = await DB.prepare("SELECT k, v FROM settings").all();
    SET = { ...SETTING_DEFAULTS };
    for (const r of results || []) SET[r.k] = String(r.v);
    setAt = Date.now();
  } catch (e) {
    SET = { ...SETTING_DEFAULTS };
  }
}

const dayOf = (ms) => new Date(ms + 6 * 3600000).toISOString().slice(0, 10);

function pick(env) {
  const out = {};
  for (const k of ["ADMIN_PASSWORD", "SITE_ADMIN_PASSWORD", "TOKEN_SECRET", "S2_URL", "S4_URL", "S5_URL", "S6_URL", "S7_URL", "TV_BASE"]) {
    if (env && typeof env[k] === "string" && env[k].trim()) out[k] = k === "ADMIN_PASSWORD" || k === "SITE_ADMIN_PASSWORD" ? env[k] : env[k].trim().replace(/\/+$/, "");
  }
  if (out.TV_BASE) out.TV_BASE += "/";
  return out;
}

function corsHeaders(origin, who) {
  const list = (who && who.origins) || [];
  const allow = list.length ? (origin && list.includes(origin.replace(/\/+$/, "")) ? origin : "null") : "*";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "X-Api-Key, X-Token, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}

function sortedQuery(url) {
  const p = [...url.searchParams.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return new URLSearchParams(p).toString();
}

const hits = new Map();
function rateOk(who, limit) {
  const max = Number(limit) || Number(SET.rate) || 300;
  const now = Date.now();
  const h = hits.get(who);
  if (!h || now - h.at > 60000) {
    hits.set(who, { at: now, n: 1 });
    if (hits.size > 5000) hits.clear();
    return true;
  }
  h.n++;
  return h.n <= max;
}

const keyMem = new Map();
// Every website named in an enabled key's "Only these websites" (kept a minute).
let keySitesCache = { at: 0, list: [] };
async function keyWebsites() {
  if (!DB) return [];
  if (Date.now() - keySitesCache.at < 60000) return keySitesCache.list;
  let list = [];
  try {
    await schema();
    const { results } = await DB.prepare("SELECT origins FROM keys WHERE enabled = 1 AND origins IS NOT NULL AND origins != ''").all();
    list = [...new Set((results || []).flatMap((r) => String(r.origins || "").split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean)))];
  } catch {}
  keySitesCache = { at: Date.now(), list };
  return list;
}

async function checkKey(key, origin) {
  const need = SET.require_key === "1" && DB;
  if (!key) return need ? { ok: false, status: 401, error: "API key needed (X-Api-Key header)", id: "-" } : { ok: true, id: "open" };
  let row = null;
  if (DB) {
    const hit = keyMem.get(key);
    if (hit && Date.now() - hit.at < 60000) row = hit.row;
    else {
      try { await schema(); row = await DB.prepare("SELECT * FROM keys WHERE key = ?").bind(key).first(); } catch (e) { row = null; }
      keyMem.set(key, { at: Date.now(), row });
      if (keyMem.size > 2000) keyMem.clear();
    }
  }
  if (!row) return need ? { ok: false, status: 401, error: "Wrong API key", id: "-" } : { ok: true, id: "open" };
  const origins = String(row.origins || "").split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean);
  const who = { ok: true, id: row.id, name: row.name, rate: row.rate || 0, origins };
  if (!row.enabled) return { ...who, ok: false, status: 403, error: "This key is turned off" };
  if (row.expires && row.expires < Date.now()) return { ...who, ok: false, status: 403, error: "This key has expired" };
  if (origins.length && origin && !origins.includes(origin.replace(/\/+$/, ""))) return { ...who, ok: false, status: 403, error: "This website is not allowed for this key" };
  return who;
}

async function logRequest(who, route, url, status, ms, request) {
  await schema();
  const now = Date.now();
  const q = [...url.searchParams.entries()].map(([k, v]) => k + "=" + v).join("&").slice(0, 160);
  const country = (request.cf && request.cf.country) || "";
  const kid = (who && who.id) || "-";
  await DB.batch([
    DB.prepare("INSERT INTO logs (at, kid, route, q, status, ms, country) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(now, kid, route, q, status, ms, country),
    DB.prepare("INSERT INTO daily (day, kid, n, err) VALUES (?, ?, 1, ?) ON CONFLICT (day, kid) DO UPDATE SET n = n + 1, err = err + excluded.err").bind(dayOf(now), kid, status >= 400 ? 1 : 0),
  ]);
}

async function logErr(src, route, itemId, code, msg, retryCount = 0, resolvedBy = "") {
  if (!DB) return;
  try {
    await schema();
    await DB.prepare("INSERT INTO error_logs (at, src, route, item_id, error_code, message, retry_count, resolved_by_src) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(Date.now(), src, route, itemId || "", code, String(msg || "").slice(0, 300), retryCount, resolvedBy).run();
  } catch (e) {}
}

// ====================================================================================
// Crypto & Token Security
// ====================================================================================
async function hmac(secret, text) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const tokenSecret = () => E.TOKEN_SECRET || (E.ADMIN_PASSWORD ? "tok:" + E.ADMIN_PASSWORD : "");
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function makeToken(ip) {
  if (SET.require_token !== "1" || !tokenSecret()) return { ok: true, token: "", expires: 0, note: "Tokens are off" };
  const exp = Math.floor(Date.now() / 1000) + 600;
  return { ok: true, token: exp + "." + (await hmac(tokenSecret(), exp + "." + ip)), expires: exp };
}
async function tokenOk(t, ip) {
  if (!tokenSecret()) return true;
  const [exp, sig] = String(t).split(".");
  if (!exp || !sig || Number(exp) * 1000 < Date.now()) return false;
  return sameText(await hmac(tokenSecret(), exp + "." + ip), sig);
}
function isSafePublicUrl(u) {
  try {
    const p = new URL(u);
    if (p.protocol !== "https:") return false;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\])/i.test(p.hostname)) return false;
    return true;
  } catch (e) {
    return false;
  }
}

// ====================================================================================
// Universal Link Generation, Verification & Branded Download Page
// ====================================================================================
const randomKey = (n) => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => abc[x % abc.length]).join("");
};

async function signLinkToken(linkId, expiresAt, src, externalId) {
  const sec = tokenSecret() || (await streamSigningSecret());
  return hmac("dl:" + sec, linkId + "." + expiresAt + "." + src + "." + externalId);
}

// One-tap download (a quality button that starts its file at once) is only for the websites
// in Admin → Settings → "One-tap download websites", and only with a key made for that website.
function directDlOk(who, origin) {
  const o = String(origin || "").trim().replace(/\/+$/, "");
  if (!o) return false;
  const sites = String(SET.direct_dl_sites || "").split(/[\s,]+/).map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean);
  return sites.includes(o) && Array.isArray(who && who.origins) && who.origins.includes(o);
}

async function handleGenerateLink(body, who, cors, origin) {
  if (!DB) return json({ ok: false, error: "D1 database required" }, 503, cors);
  await schema();
  const src = String(body.src || "");
  const externalId = String(body.externalId || body.id || "").trim();
  const title = String(body.title || "").trim().slice(0, 180);
  if (!["s1", "s2", "s3", "s4", "s5", "s6", "s7", "rt"].includes(src) || !externalId || !title) {
    return json({ ok: false, error: "src, externalId, and title are required" }, 400, cors);
  }
  const hasTtl = body.ttlSeconds !== undefined && body.ttlSeconds !== null && String(body.ttlSeconds) !== "";
  const reqTtl = hasTtl ? Number(body.ttlSeconds) : Number(SET.default_link_ttl_sec);
  const isUnlimited = Number.isFinite(reqTtl) && reqTtl === 0;
  const ttlSec = isUnlimited ? 0 : Math.max(60, Math.min(30 * 86400, Number.isFinite(reqTtl) && reqTtl > 0 ? reqTtl : 3600));
  const now = Date.now();
  const expiresAt = isUnlimited ? 0 : now + ttlSec * 1000;
  const linkId = "cd_" + randomKey(10);
  const token = await signLinkToken(linkId, expiresAt, src, externalId);
  const tokenHash = await sha256Hex(token);
  const poster = body.poster && isSafePublicUrl(body.poster) ? body.poster : "";

  await DB.prepare("INSERT INTO link_tokens (link_id, source_key, src, external_id, title, poster, year, kind, token_hash, created_at, expires_at, status, created_by, allow_share, max_clicks, click_count, last_clicked_at, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 0, 0, '{}')")
    .bind(linkId, src + ":" + externalId, src, externalId, title, poster, String(body.year || "").slice(0, 8), String(body.kind || "movie"), tokenHash, now, expiresAt, who.id || "api", body.allowShare === false ? 0 : 1, Math.max(0, Number(body.maxClicks) || 0)).run();

  return json({
    ok: true,
    link: {
      link_id: linkId,
      src,
      external_id: externalId,
      title,
      expires_at: expiresAt,
      status: "active",
      token,
      direct: directDlOk(who, origin),
      url: "/d/" + linkId + "?token=" + enc(token) + (directDlOk(who, origin) ? "&dd=" + (await sealLink({ dd: linkId })) : ""),
    },
  }, 200, cors);
}

async function verifyLinkRecord(linkId, token) {
  if (!DB) return { ok: false, code: "NOT_FOUND", error: "Database unavailable" };
  await schema();
  const row = await DB.prepare("SELECT * FROM link_tokens WHERE link_id = ?").bind(String(linkId || "")).first();
  if (!row) return { ok: false, code: "NOT_FOUND", error: "Link not found" };
  const expected = await signLinkToken(row.link_id, row.expires_at, row.src, row.external_id);
  const hash = await sha256Hex(String(token || ""));
  if (!token || !sameText(String(token), expected) || !sameText(hash, row.token_hash)) {
    return { ok: false, code: "INVALID_TOKEN", error: "Invalid or tampered token" };
  }
  if (row.status === "revoked") return { ok: false, code: "REVOKED", error: "Link revoked", link: row };
  if (row.expires_at > 0 && (row.expires_at < Date.now() || row.status === "expired")) {
    await DB.prepare("UPDATE link_tokens SET status = 'expired' WHERE link_id = ?").bind(row.link_id).run();
    return { ok: false, code: "EXPIRED", error: "Link expired", link: row };
  }
  if (row.max_clicks > 0 && row.click_count >= row.max_clicks) {
    return { ok: false, code: "LIMIT_REACHED", error: "Click limit reached", link: row };
  }
  return { ok: true, link: row };
}

async function handleVerifyLink(q, cors) {
  const res = await verifyLinkRecord(q.get("id") || "", q.get("token") || "");
  if (!res.ok) return json(res, res.code === "NOT_FOUND" ? 404 : 403, cors);
  const media = await resolveUniversal(res.link.src, res.link.external_id, res.link.title, res.link.year, res.link.kind);
  return json({ ok: true, link: res.link, media }, 200, cors);
}

function buildBrandedFilename(title, quality, format, season, episode, contentType, url) {
  const cleanTitle = String(title || "Media")
    .replace(/\|.*$/g, "")
    .replace(/\b(download|watch\s+online|full\s+movie|full\s+series)\b/gi, " ")
    .replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 96) || "Media";
  const se = Number(season) || 0;
  const ep = Number(episode) || 0;
  const epTag = se > 0 && ep > 0 ? ` S${String(se).padStart(2, "0")}E${String(ep).padStart(2, "0")}` : ep > 0 ? ` E${String(ep).padStart(2, "0")}` : "";
  const qClean = String(quality || "").replace(/[^A-Za-z0-9._ -]/g, "").trim().slice(0, 24);
  const qTag = qClean && !/^hd$/i.test(qClean) ? ` (${qClean})` : "";
  const ct = String(contentType || "").toLowerCase();
  const fmt = String(format || "").toLowerCase();
  const urlLow = String(url || "").toLowerCase();
  const ext = ct.includes("matroska") || ct.includes("mkv") || fmt === "mkv" || /\.mkv(\?|$)/.test(urlLow)
    ? "mkv"
    : ct.includes("webm") || fmt === "webm" || /\.webm(\?|$)/.test(urlLow)
    ? "webm"
    : "mp4";
  const utf8 = `Cinedor - ${cleanTitle}${epTag}${qTag}.${ext}`.replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, "").replace(/\s{2,}/g, " ").trim();
  const asciiBase = utf8.replace(/[^\x20-\x7E]/g, "").replace(/\s{2,}/g, " ").trim();
  const ascii = asciiBase.startsWith("Cinedor - .") || asciiBase.length < 14 ? `Cinedor - Video${epTag}${qTag}.${ext}`.replace(/[^\x20-\x7E]/g, "") : asciiBase;
  return { ascii, utf8 };
}

// ---------- Download trim: S2 (MovieLinkBD) and S4 (MovieNestBD) MP4 files start 3.5 s later ----------
// No re-encoding: only the file's index (the moov box) is rewritten. Each track gets an edit list that
// starts playback at 3.5 s, so players skip the source's sound at the start. Video data is streamed as is.
// Anything that is not a plain MP4 (MKV, fragmented MP4, no Range support) is sent unchanged.
const TRIM_SEC = 3.5;
const TRIM_HOSTS = /movielinkbd|movienestbd/i;
function needsDownloadTrim(src, target) {
  const s = String(src || "").toLowerCase();
  return s === "s2" || s === "s4" || TRIM_HOSTS.test(String(target || ""));
}
const trimMem = new Map();
// A "free" box inside moov saying the file is already trimmed, so nothing cuts it twice.
const TRIM_MARK = new Uint8Array([0, 0, 0, 20, 102, 114, 101, 101, ...Array.from("CINEDOR-TRIM", (c) => c.charCodeAt(0))]);
function hasTrimMark(u8) {
  for (let i = 0; i + 12 <= u8.length; i++) {
    if (u8[i] === 67 && u8[i + 1] === 73 && u8[i + 2] === 78 && u8[i + 3] === 69 && u8[i + 4] === 68 && u8[i + 7] === 45 && u8[i + 8] === 84 && u8[i + 11] === 77) return true;
  }
  return false;
}

function mp4Boxes(u8, from, to) {
  const out = [];
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = from;
  while (p + 8 <= to) {
    let size = dv.getUint32(p);
    const type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    let hdr = 8;
    if (size === 1) { if (p + 16 > to) break; size = Number(dv.getBigUint64(p + 8)); hdr = 16; }
    else if (size === 0) size = to - p;
    if (size < hdr || p + size > to) return null;
    out.push({ type, start: p, hdr, end: p + size });
    p += size;
  }
  return p === to ? out : null;
}
function mp4Box(type, payload) {
  const b = new Uint8Array(8 + payload.length);
  new DataView(b.buffer).setUint32(0, b.length);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  b.set(payload, 8);
  return b;
}
function mp4Join(parts) {
  const n = parts.reduce((a, x) => a + x.length, 0), out = new Uint8Array(n);
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}
// Reads a time field (32 or 64 bit) and writes it back.
const tGet = (dv, off, v1) => (v1 ? Number(dv.getBigUint64(off)) : dv.getUint32(off));
const tSet = (dv, off, v1, val) => { val = Math.max(0, Math.round(val)); if (v1) dv.setBigUint64(off, BigInt(val)); else dv.setUint32(off, Math.min(val, 0xffffffff)); };

// Returns the new moov bytes, or null when this file cannot be trimmed safely.
function mp4TrimMoov(moov, moovEnd, delta0) {
  const top = mp4Boxes(moov, 8, moov.length);
  if (!top) return null;
  if (top.some((b) => b.type === "mvex")) return null; // fragmented MP4
  const mvhd = top.find((b) => b.type === "mvhd");
  if (!mvhd) return null;
  const mv = moov.slice(mvhd.start, mvhd.end), mdv = new DataView(mv.buffer);
  const mv1 = mv[8] === 1, movieTs = mdv.getUint32(mv1 ? 28 : 20);
  if (!movieTs) return null;
  const trimMovie = TRIM_SEC * movieTs;
  const durOff = mv1 ? 32 : 24;
  const movieDur = tGet(mdv, durOff, mv1);
  if (movieDur && movieDur <= trimMovie * 2) return null; // too short to trim
  tSet(mdv, durOff, mv1, movieDur - trimMovie);
  const stcoFix = []; // [Uint8Array, offset, is64]
  const parts = [];
  let trakCount = 0;
  for (const b of top) {
    if (b.type === "mvhd") { parts.push(mv); continue; }
    if (b.type !== "trak") { parts.push(moov.slice(b.start, b.end)); continue; }
    const kids = mp4Boxes(moov, b.start + b.hdr, b.end);
    if (!kids) return null;
    const tkhdB = kids.find((k) => k.type === "tkhd"), mdiaB = kids.find((k) => k.type === "mdia");
    if (!tkhdB || !mdiaB) return null;
    // media timescale
    const mkids = mp4Boxes(moov, mdiaB.start + mdiaB.hdr, mdiaB.end);
    const mdhdB = mkids && mkids.find((k) => k.type === "mdhd");
    if (!mdhdB) return null;
    const md1 = moov[mdhdB.start + 8] === 1;
    const mediaTs = new DataView(moov.buffer, moov.byteOffset).getUint32(mdhdB.start + (md1 ? 28 : 20));
    if (!mediaTs) return null;
    // start offset already in the file (e.g. audio priming)
    let baseMedia = 0;
    const edtsB = kids.find((k) => k.type === "edts");
    if (edtsB) {
      const ek = mp4Boxes(moov, edtsB.start + edtsB.hdr, edtsB.end);
      const elst = ek && ek.find((k) => k.type === "elst");
      if (elst) {
        const dv = new DataView(moov.buffer, moov.byteOffset), e1 = moov[elst.start + 8] === 1;
        const n = dv.getUint32(elst.start + 12), sz = e1 ? 20 : 12;
        for (let i = 0; i < n; i++) {
          const o = elst.start + 16 + i * sz;
          const mt = e1 ? Number(dv.getBigInt64(o + 8)) : dv.getInt32(o + 4);
          if (mt >= 0) { baseMedia = mt; break; }
        }
      }
    }
    // track duration (movie timescale), shortened
    const tk = moov.slice(tkhdB.start, tkhdB.end), tdv = new DataView(tk.buffer), tk1 = tk[8] === 1;
    const tdOff = tk1 ? 36 : 28;
    const trackDur = tGet(tdv, tdOff, tk1);
    const newDur = Math.max(0, trackDur - trimMovie);
    tSet(tdv, tdOff, tk1, newDur);
    // new edit list: one entry that starts 3.5 s into the media
    const el = new Uint8Array(4 + 4 + 20), edv = new DataView(el.buffer);
    el[0] = 1; // version 1, 64-bit fields
    edv.setUint32(4, 1);
    edv.setBigUint64(8, BigInt(Math.round(newDur)));
    edv.setBigInt64(16, BigInt(Math.round(baseMedia + TRIM_SEC * mediaTs)));
    edv.setInt16(24, 1); edv.setInt16(26, 0);
    const edts = mp4Box("edts", mp4Box("elst", el));
    const tparts = [tk, edts];
    for (const k of kids) {
      if (k.type === "tkhd" || k.type === "edts") continue;
      const raw = moov.slice(k.start, k.end);
      if (k.type === "mdia") collectChunkOffsets(raw, stcoFix);
      tparts.push(raw);
    }
    parts.push(tparts);
    trakCount++;
  }
  if (!trakCount) return null;
  parts.push(TRIM_MARK); // tells the app (and a second pass) that this file is already cut
  // sizes do not change when chunk offsets are edited, so the new moov size is known now
  const size = (x) => (Array.isArray(x) ? 8 + x.reduce((a, y) => a + y.length, 0) : x.length);
  const newLen = 8 + parts.reduce((a, x) => a + size(x), 0);
  const delta = newLen - moov.length + (delta0 || 0);
  // chunk offsets that point past the old moov move by the size change
  for (const [buf, off, is64] of stcoFix) {
    const dv = new DataView(buf.buffer, buf.byteOffset);
    const n = dv.getUint32(off + 4);
    for (let i = 0; i < n; i++) {
      const o = off + 8 + i * (is64 ? 8 : 4);
      if (is64) { const v = dv.getBigUint64(o); if (Number(v) >= moovEnd) dv.setBigUint64(o, v + BigInt(delta)); }
      else { const v = dv.getUint32(o); if (v >= moovEnd) { if (v + delta > 0xffffffff || v + delta < 0) return null; dv.setUint32(o, v + delta); } }
    }
  }
  const out = mp4Box("moov", mp4Join(parts.map((x) => (Array.isArray(x) ? mp4Box("trak", mp4Join(x)) : x))));
  return out.length === newLen ? out : null;
}
// Finds stco/co64 tables inside an mdia box copy; edits happen in place on that copy.
function collectChunkOffsets(mdia, list) {
  const walk = (from, to) => {
    const bs = mp4Boxes(mdia, from, to);
    if (!bs) return;
    for (const b of bs) {
      if (b.type === "minf" || b.type === "stbl") walk(b.start + b.hdr, b.end);
      else if (b.type === "stco" || b.type === "co64") list.push([mdia, b.start + b.hdr, b.type === "co64"]);
    }
  };
  walk(8, mdia.length);
}

async function rangeGet(target, headers, a, b) {
  const r = await fetch(target, { headers: { ...headers, Range: "bytes=" + a + "-" + b }, redirect: "follow" });
  if (r.status !== 206) { if (r.body && r.body.cancel) r.body.cancel().catch(() => {}); return null; }
  const total = Number(((r.headers.get("Content-Range") || "").split("/")[1]) || 0);
  return { total, bytes: new Uint8Array(await r.arrayBuffer()) };
}

// Works out the trimmed file once: where the moov is and its new bytes. Cached for 6 hours.
async function trimPlan(target, headers) {
  const key = "https://cinedor.internal/trim/v1?u=" + enc(target);
  const mem = trimMem.get(key);
  if (mem && Date.now() - mem.at < 6 * 3600e3) return mem.plan;
  try {
    const hit = await caches.default.match(key);
    if (hit) {
      const plan = { total: Number(hit.headers.get("x-total")), moovStart: Number(hit.headers.get("x-ms")), moovEnd: Number(hit.headers.get("x-me")), moov: new Uint8Array(await hit.arrayBuffer()) };
      if (plan.total > 0 && plan.moov.length) { trimMem.set(key, { at: Date.now(), plan }); return plan; }
    }
  } catch {}
  const first = await rangeGet(target, headers, 0, 65535);
  if (!first || !first.total || first.bytes.length < 16) return null;
  const total = first.total;
  const t0 = String.fromCharCode(...first.bytes.slice(4, 8));
  if (t0 !== "ftyp") return null; // not an MP4
  // walk the top-level boxes to find moov
  let p = 0, moovStart = -1, moovEnd = -1, guard = 0;
  while (p < total && guard++ < 64) {
    let h = p + 16 <= first.bytes.length ? first.bytes.slice(p, p + 16) : (await rangeGet(target, headers, p, Math.min(total - 1, p + 15)) || {}).bytes;
    if (!h || h.length < 8) return null;
    const dv = new DataView(h.buffer, h.byteOffset);
    let size = dv.getUint32(0);
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (size === 1) { if (h.length < 16) return null; size = Number(dv.getBigUint64(8)); }
    else if (size === 0) size = total - p;
    if (size < 8 || p + size > total) return null;
    if (type === "moof") return null; // fragmented
    if (type === "moov") { moovStart = p; moovEnd = p + size; break; }
    p += size;
  }
  if (moovStart < 0 || moovEnd - moovStart > 64 * 1024 * 1024) return null;
  const moovBytes = moovEnd <= first.bytes.length ? first.bytes.slice(moovStart, moovEnd) : (await rangeGet(target, headers, moovStart, moovEnd - 1) || {}).bytes;
  if (!moovBytes || moovBytes.length !== moovEnd - moovStart) return null;
  if (new DataView(moovBytes.buffer, moovBytes.byteOffset).getUint32(0) === 1) return null; // 64-bit moov header: leave it
  if (hasTrimMark(moovBytes)) return null; // already cut
  const moov = mp4TrimMoov(moovBytes, moovEnd, 0);
  if (!moov) return null;
  const plan = { total, moovStart, moovEnd, moov };
  trimMem.set(key, { at: Date.now(), plan });
  if (trimMem.size > 50) trimMem.delete(trimMem.keys().next().value);
  try {
    await caches.default.put(key, new Response(moov, { headers: { "Cache-Control": "max-age=21600", "x-total": String(total), "x-ms": String(moovStart), "x-me": String(moovEnd) } }));
  } catch {}
  return plan;
}

// Serves the trimmed file, Range requests included. Returns null to send the original instead.
async function serveTrimmedMp4(target, upHeaders, request, baseHeaders) {
  const headers = { ...upHeaders };
  delete headers.Range;
  const plan = await trimPlan(target, headers).catch(() => null);
  if (!plan) return null;
  const delta = plan.moov.length - (plan.moovEnd - plan.moovStart);
  const outTotal = plan.total + delta;
  // the output file: [0, moovStart) from upstream, the new moov, [moovEnd, total) from upstream
  const segs = [
    { up: true, a: 0, b: plan.moovStart },
    { up: false, data: plan.moov },
    { up: true, a: plan.moovEnd, b: plan.total },
  ];
  let start = 0, end = outTotal - 1, partial = false;
  const rh = (request && request.headers.get("Range")) || "";
  const m = rh.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(outTotal - 1, Number(m[2])); }
    else { start = Math.max(0, outTotal - Number(m[2])); }
    if (start > end || start >= outTotal) {
      return new Response(null, { status: 416, headers: { ...baseHeaders, "Content-Range": "bytes */" + outTotal } });
    }
    partial = true;
  }
  const pieces = [];
  let pos = 0;
  for (const s of segs) {
    const len = s.up ? s.b - s.a : s.data.length;
    const from = Math.max(start, pos), to = Math.min(end + 1, pos + len);
    if (from < to) pieces.push(s.up ? { up: true, a: s.a + (from - pos), b: s.a + (to - pos) } : { up: false, data: s.data.subarray(from - pos, to - pos) });
    pos += len;
  }
  const out = new Headers(baseHeaders);
  out.set("Content-Type", "video/mp4");
  out.set("Accept-Ranges", "bytes");
  out.set("Content-Length", String(end - start + 1));
  if (partial) out.set("Content-Range", "bytes " + start + "-" + end + "/" + outTotal);
  if (request && request.method === "HEAD") return new Response(null, { status: partial ? 206 : 200, headers: out });
  let i = 0, reader = null;
  const body = new ReadableStream({
    async pull(ctl) {
      while (true) {
        if (reader) {
          const r = await reader.read();
          if (!r.done) { ctl.enqueue(r.value); return; }
          reader = null; i++;
          continue;
        }
        if (i >= pieces.length) { ctl.close(); return; }
        const pc = pieces[i];
        if (!pc.up) { ctl.enqueue(pc.data); i++; return; }
        const r = await fetch(target, { headers: { ...headers, Range: "bytes=" + pc.a + "-" + (pc.b - 1) }, redirect: "follow" });
        if (r.status !== 206 || !r.body) { ctl.error(new Error("upstream range failed")); return; }
        reader = r.body.getReader();
      }
    },
    cancel() { if (reader) reader.cancel().catch(() => {}); },
  });
  return new Response(body, { status: partial ? 206 : 200, headers: out });
}

async function handleLinkGo(q, cors, ctx, request) {
  const linkId = q.get("id") || "";
  const token = q.get("token") || "";
  const ttTok = q.get("tt") || "";
  const opened = ttTok ? await openLink(ttTok) : null;
  if (ttTok && !(opened && typeof opened.u === "string")) return json({ ok: false, error: "This download link is not valid" }, 403, cors);
  const target = opened ? opened.u : (q.get("target") || "");
  const fileId = (q.get("fileId") || "").trim();
  const src = q.get("src") || "s2";
  const qHint = q.get("q") || "";
  let fmtHint = q.get("fmt") || "";
  const seHint = parseInt(q.get("se") || "0", 10) || 0;
  const epHint = parseInt(q.get("ep") || "0", 10) || 0;
  const res = await verifyLinkRecord(linkId, token);
  if (!res.ok) return json(res, 403, cors);
  let finalTarget = target;
  if (src === "s6") {
    const safeId = /^[A-Za-z0-9]{4,32}$/.test(fileId)
      ? fileId
      : (target.match(/^https:\/\/(?:mhbcloud\.xyz|new\.driveshare\.top)\/(?:file|instant)\/([A-Za-z0-9]{4,32})/i) || [])[1] || "";
    if (safeId) {
      const inst = await resolveS6InstantFile(safeId).catch(() => null);
      if (inst && inst.directUrl && isSafePublicUrl(inst.directUrl)) { finalTarget = inst.directUrl; fmtHint = ""; }
      else if (inst && inst.mirrors[0] && isSafePublicUrl(inst.mirrors[0].url)) finalTarget = inst.mirrors[0].url;
      else if (inst && inst.pageUrl && isSafePublicUrl(inst.pageUrl)) finalTarget = inst.pageUrl;
    }
  } else if (src === "s7" || DLDOKAN_FILE.test(target)) {
    const direct = await s7Direct(target).catch(() => "");
    if (direct) { finalTarget = direct; fmtHint = "mkv"; }
  } else if (src === "s4" && /^https:\/\/(?:[a-z0-9-]+\.)*movienestbd\.[a-z]{2,}\/file\/[^/]+$/i.test(target)) {
    const s4Res = await resolveS4DirectTarget(target).catch(() => null);
    if (s4Res && s4Res.directUrl && isSafePublicUrl(s4Res.directUrl)) {
      finalTarget = s4Res.directUrl;
      fmtHint = "";
    } else if (s4Res && s4Res.pageUrl && isSafePublicUrl(s4Res.pageUrl)) {
      finalTarget = s4Res.pageUrl;
    }
  }
  if (!isSafePublicUrl(finalTarget) || /\.m3u8(\?|$)/i.test(finalTarget)) {
    return json({ ok: false, error: "Invalid or non-downloadable target URL" }, 400, cors);
  }
  const now = Date.now();
  const isHead = request && request.method === "HEAD";
  const recordClick = () => {
    if (!DB) return;
    ctx.waitUntil(DB.batch([
      DB.prepare("UPDATE link_tokens SET click_count = click_count + 1, last_clicked_at = ? WHERE link_id = ?").bind(now, linkId),
      DB.prepare("INSERT INTO download_stats (day, link_id, src, clicks, success_count, fail_count) VALUES (?, ?, ?, 1, 1, 0) ON CONFLICT (day, link_id, src) DO UPDATE SET clicks = clicks + 1, success_count = success_count + 1").bind(dayOf(now), linkId, src),
    ]).catch(() => {}));
  };
  if (fmtHint.toUpperCase() === "PAGE") {
    if (!isHead) recordClick();
    return Response.redirect(finalTarget, 302);
  }
  try {
    const upHeaders = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" };
    const rangeHeader = (request && request.headers.get("Range")) || "";
    if (rangeHeader) upHeaders.Range = rangeHeader;
    if (src === "s5") upHeaders.Referer = "https://filmsoo.vip/";
    else if (src === "s1" || /hakunaymatata\.com/i.test(finalTarget)) upHeaders.Referer = "https://moviebox01.com/";
    // S2/S4: the downloaded MP4 starts 3.5 s later (cuts the source's intro sound)
    if (needsDownloadTrim(src, finalTarget) && !/\.(mkv|webm|avi)(\?|$)/i.test(finalTarget) && !/^(mkv|webm|avi)$/i.test(fmtHint)) {
      const tn = buildBrandedFilename(res.link.title, qHint, "mp4", seHint, epHint, "video/mp4", finalTarget);
      const trimmed = await serveTrimmedMp4(finalTarget, upHeaders, request, {
        ...cors,
        "Content-Disposition": `attachment; filename="${tn.ascii}"; filename*=UTF-8''${enc(tn.utf8)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Expose-Headers": "Content-Disposition, Content-Length, Content-Range, Accept-Ranges",
      }).catch(() => null);
      if (trimmed) {
        if (!isHead && (!rangeHeader || /^bytes=0-/i.test(rangeHeader))) recordClick();
        return trimmed;
      }
    }
    const upRes = isS1File(finalTarget, src)
      ? await s1FetchFile(finalTarget, { method: isHead ? "HEAD" : "GET", headers: upHeaders })
      : await fetch(finalTarget, { method: isHead ? "HEAD" : "GET", headers: upHeaders, redirect: "follow" });
    const ct = String(upRes.headers.get("Content-Type") || "").toLowerCase();
    // A stream list (HLS) or a picture is not a video file: send nothing, so the page that asked stays as it is.
    if (upRes.ok && (ct.includes("mpegurl") || ct.startsWith("image/"))) {
      return new Response(null, { status: 204, headers: { ...cors, "X-Cinedor-Note": "This copy can only be watched online" } });
    }
    if (!upRes.ok || ct.includes("text/html") || ct.includes("application/xhtml+xml")) {
      if (!isHead) recordClick();
      return Response.redirect(finalTarget, 302);
    }
    if (!isHead && (!rangeHeader || /^bytes=0-/i.test(rangeHeader))) recordClick();
    const names = buildBrandedFilename(res.link.title, qHint, fmtHint, seHint, epHint, ct, finalTarget);
    const outHeaders = new Headers({
      ...cors,
      "Content-Disposition": `attachment; filename="${names.ascii}"; filename*=UTF-8''${enc(names.utf8)}`,
      "Content-Type": ct || "application/octet-stream",
      "Accept-Ranges": upRes.headers.get("Accept-Ranges") || "bytes",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Expose-Headers": "Content-Disposition, Content-Length, Content-Range, Accept-Ranges",
    });
    const len = upRes.headers.get("Content-Length");
    const cr = upRes.headers.get("Content-Range");
    if (len) outHeaders.set("Content-Length", len);
    if (cr) outHeaders.set("Content-Range", cr);
    return new Response(isHead ? null : upRes.body, { status: upRes.status, headers: outHeaders });
  } catch {
    if (!isHead) recordClick();
    return Response.redirect(finalTarget, 302);
  }
}

async function renderBrandedDownloadPage(linkId, url, request) {
  const token = url.searchParams.get("token") || "";
  const lang = url.searchParams.get("lang") === "bn" ? "bn" : "en";
  const verified = await verifyLinkRecord(linkId, token);
  const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>\"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

  if (!verified.ok) {
    const title = verified.code === "EXPIRED" || verified.code === "REVOKED"
      ? (lang === "bn" ? "লিংকের মেয়াদ শেষ বা বাতিল হয়েছে" : "Link Expired or Revoked")
      : (lang === "bn" ? "অকার্যকর ডাউনলোড লিংক" : "Invalid Download Link");
    return new Response(
      `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CINEDOR — ${escHtml(title)}</title><style>*{box-sizing:border-box}body{margin:0;background:#0b0b0d;color:#f2f2f3;font:15px/1.5 system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;padding:20px}.box{width:100%;max-width:460px;background:#17171b;border:1px solid #26262c;border-radius:18px;padding:28px;text-align:center}.brand{font-weight:800;font-size:20px;letter-spacing:.04em}.brand b{color:#e50914}h1{font-size:20px;margin:18px 0 8px}p{color:#a3a3ab;margin:0;font-size:14px}</style></head><body><div class="box"><div class="brand">CINE<b>DOR</b></div><h1>${escHtml(title)}</h1><p>${escHtml(verified.error)}</p></div></body></html>`,
      { status: verified.code === "NOT_FOUND" ? 404 : 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
    );
  }

  const media = await resolveUniversal(verified.link.src, verified.link.external_id, verified.link.title, verified.link.year, verified.link.kind);
  const item = (media && media.item) || { title: verified.link.title, year: verified.link.year, poster: verified.link.poster };
  const poster = item.poster || verified.link.poster || "";
  const dls = (media && media.downloadOptions) || [];
  const sts = (media && media.streamOptions) || [];
  const eps = (media && media.episodes) || [];
  const pubSrv = (s) => PUBLIC_SERVER_NAMES[s] || ("Cinedor " + String(s || "").toUpperCase());
  // MP4/HLS links need Referer headers upstream, so they must play through the signed /stream proxy inside /watch.
  const stHref = new Map();
  const playTitle = String(item.name || item.title || verified.link.title || "");
  const addHref = async (s, se, ep) => {
    if (!s || !s.url || stHref.has(s)) return;
    if (s.type !== "mp4" && s.type !== "hls") { stHref.set(s, s.url); return; }
    const signed = await buildSignedWorkerStreamUrl(url.origin, String(s.url), String(s.src || ""), false, viewerIpk(request));
    const epTag = se > 0 && ep > 0 ? " S" + String(se).padStart(2, "0") + "E" + String(ep).padStart(2, "0") : "";
    stHref.set(s, url.origin + "/watch?url=" + enc(signed) + "&type=" + s.type + "&src=" + enc(s.src || "") + "&title=" + enc(playTitle + epTag));
  };
  await Promise.all([
    ...sts.map((s) => addHref(s, 0, 0)),
    ...eps.flatMap((ep) => (ep.streams || []).map((s) => addHref(s, ep.season, ep.episode))),
  ]);
  const hrefOf = (s) => stHref.get(s) || s.url;
  // Download buttons carry the file address sealed, never in plain text
  const sealedT = new Map();
  for (const d of [...dls, ...eps.flatMap((ep) => ep.downloads || [])]) {
    if (d && d.url && !sealedT.has(d.url)) sealedT.set(d.url, await sealLink({ u: String(d.url) }));
  }
  // ?pick=<n>&q=<quality>&sz=<size>: the website's quality button starts that file at once.
  const ddOpen = url.searchParams.get("dd") ? await openLink(url.searchParams.get("dd")) : null;
  if (url.searchParams.has("pick") && ddOpen && ddOpen.dd === linkId) {
    const norm = (x) => String(x || "").trim().toLowerCase();
    const wq = norm(url.searchParams.get("q")), wsz = norm(url.searchParams.get("sz")), wsrc = norm(url.searchParams.get("srv"));
    const n = parseInt(url.searchParams.get("pick") || "-1", 10);
    // An episode's file: ?se=&ep= picks from that episode's downloads.
    const pse = parseInt(url.searchParams.get("se") || "0", 10) || 0, pep = parseInt(url.searchParams.get("ep") || "0", 10) || 0;
    let epRow = pse > 0 && pep > 0 ? eps.find((e) => Number(e.season || 1) === pse && Number(e.episode) === pep && (e.downloads || []).length) : null;
    // An episode the title page did not open yet: look it up now.
    if (pse > 0 && pep > 0 && !epRow) {
      const one = await within(resolveUniversalEpisodeWorker(verified.link.src, verified.link.external_id, pse, pep, verified.link.title), 25000).catch(() => null);
      const got = one && one.episode;
      if (got && (got.downloads || []).length) {
        epRow = got;
        for (const d of got.downloads) if (d && d.url && !sealedT.has(d.url)) sealedT.set(d.url, await sealLink({ u: String(d.url) }));
      }
    }
    const pool = epRow ? (epRow.downloads || []) : (pse > 0 && pep > 0 ? [] : dls);
    const same = (d) => d && norm(d.quality) === wq && (!wsz || norm(d.size) === wsz) && (!wsrc || norm(d.src) === wsrc);
    const d = same(pool[n]) ? pool[n] : (pool.find(same) || pool.find((x) => x && norm(x.quality) === wq && (!wsz || norm(x.size) === wsz)) || pool.find((x) => x && norm(x.quality) === wq));
    if (d && d.url && sealedT.get(d.url)) {
      const go = url.origin + "/links/go?id=" + enc(linkId) + "&token=" + enc(token) + "&src=" + enc(d.src) + "&tt=" + sealedT.get(d.url) + "&q=" + enc(d.quality || "") + "&fmt=" + enc(d.format || "") + (epRow ? "&se=" + pse + "&ep=" + pep : "");
      return new Response(null, { status: 302, headers: { Location: go, "Cache-Control": "no-store" } });
    }
  }
  const dlHtml = dls.length
    ? dls.map((d) => `<a class="opt" href="/links/go?id=${enc(linkId)}&token=${enc(token)}&src=${enc(d.src)}&tt=${sealedT.get(d.url) || ""}&q=${enc(d.quality || "")}&fmt=${enc(d.format || "")}"><div class="info"><b>${escHtml(d.quality)} · ${escHtml(d.format)}${d.language ? " · " + escHtml(d.language) : ""}</b><small>${escHtml(pubSrv(d.src))}${d.size ? " · " + escHtml(d.size) : ""}</small></div><span class="act">${lang === "bn" ? "ডাউনলোড" : "Download"}</span></a>`).join("")
    : `<p class="mute">${lang === "bn" ? "এই টাইটেলের জন্য অনুমোদিত ডাউনলোড ফাইল পাওয়া যায়নি।" : "No verified direct download file available for this title."}</p>`;
  const stHtml = sts.length
    ? sts.map((s) => `<a class="opt sec" href="${escHtml(hrefOf(s))}" target="_blank" rel="noopener noreferrer"><div class="info"><b>${escHtml(s.quality)} · ${escHtml(s.type.toUpperCase())}${s.language ? " · " + escHtml(s.language) : ""}</b><small>${escHtml(pubSrv(s.src))}</small></div><span class="act">${lang === "bn" ? "স্ট্রিম" : "Watch"}</span></a>`).join("")
    : "";
  const epHtml = eps.length
    ? `<div class="card" style="margin-top:18px"><h2>${lang === "bn" ? "এপিসোড তালিকা" : "Episodes"} (${eps.length})</h2>${eps.map((ep) => `<div style="padding:12px 0;border-top:1px solid #26262c"><div style="font-weight:700;margin-bottom:8px">S${String(ep.season).padStart(2, "0")}E${String(ep.episode).padStart(2, "0")} — ${escHtml(ep.title || ("Episode " + ep.episode))}</div><div style="display:flex;flex-wrap:wrap;gap:8px">${(ep.downloads || []).map((d) => `<a class="act" style="text-decoration:none;min-height:36px;padding:0 12px;font-size:12px" href="/links/go?id=${enc(linkId)}&token=${enc(token)}&src=${enc(d.src)}&tt=${sealedT.get(d.url) || ""}&q=${enc(d.quality || "")}&fmt=${enc(d.format || "")}&se=${ep.season}&ep=${ep.episode}">${escHtml(d.src.toUpperCase())} · ${escHtml(d.quality)} ${escHtml(d.format)}${d.language ? " · " + escHtml(d.language) : ""}${d.size ? " (" + escHtml(d.size) + ")" : ""}</a>`).join("")}${(ep.streams || []).map((s) => `<a class="act" style="text-decoration:none;min-height:36px;padding:0 12px;font-size:12px;background:#26262c" href="${escHtml(hrefOf(s))}" target="_blank" rel="noopener noreferrer">${escHtml(s.src.toUpperCase())} · ${escHtml(s.quality)} ${escHtml(s.type.toUpperCase())}${s.language ? " · " + escHtml(s.language) : ""}</a>`).join("")}</div></div>`).join("")}</div>`
    : "";

  return new Response(
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(item.title)} — CINEDOR</title><style>*{box-sizing:border-box}body{margin:0;background:#0b0b0d;color:#f2f2f3;font:15px/1.5 system-ui,-apple-system,sans-serif}.wrap{max-width:920px;margin:0 auto;padding:16px 16px 48px}header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:14px;border-bottom:1px solid #26262c}.brand{font-weight:800;font-size:20px;letter-spacing:-.02em}.brand b{color:#e50914}.h-acts{display:flex;gap:8px;align-items:center}.btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;color:#f2f2f3;background:#17171b;text-decoration:none;border:1px solid #26262c;padding:0 14px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer}.hero{position:relative;overflow:hidden;background:#17171b;border:1px solid #26262c;border-radius:18px;padding:20px;margin-top:18px;display:grid;gap:20px}.hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.22;filter:blur(28px);transform:scale(1.1);pointer-events:none}.hero-scrim{position:absolute;inset:0;background:linear-gradient(to top,#17171b,rgba(23,23,27,.82),rgba(23,23,27,.58));pointer-events:none}.hero>*:not(.hero-bg):not(.hero-scrim){position:relative;z-index:1}@media(min-width:680px){.hero{grid-template-columns:190px 1fr;padding:24px}}.poster{width:168px;margin:0 auto;aspect-ratio:2/3;object-fit:cover;border-radius:12px;background:#0f0f12;border:1px solid rgba(255,255,255,.12);display:block}@media(min-width:680px){.poster{width:100%}}h1{margin:6px 0 8px;font-size:24px;line-height:1.25;text-align:center}@media(min-width:680px){h1{font-size:28px;text-align:left}}.meta{color:#a3a3ab;font-size:13px;margin-bottom:12px;text-align:center}@media(min-width:680px){.meta{text-align:left}}.grid{display:grid;gap:18px;margin-top:18px}@media(min-width:760px){.grid{grid-template-columns:1fr 1fr}}.card{background:#17171b;border:1px solid #26262c;border-radius:18px;padding:18px}.card h2{margin:0 0 12px;font-size:16px}.opt{display:flex;flex-direction:column;gap:10px;padding:14px;background:#0f0f12;border:1px solid #26262c;border-radius:12px;color:#f2f2f3;text-decoration:none;margin-top:10px}@media(min-width:520px){.opt{flex-direction:row;align-items:center;justify-content:space-between}}.info{min-width:0}.opt small{display:block;color:#a3a3ab;font-size:12px;margin-top:2px}.act{display:inline-flex;align-items:center;justify-content:center;min-height:44px;background:#e50914;color:#fff;padding:0 18px;border-radius:10px;font-weight:600;font-size:13px;white-space:nowrap}@media(min-width:520px){.act{min-height:38px}}.opt.sec .act{background:#26262c}.mute{color:#c8c8d0;font-size:14px;margin:0;line-height:1.55}</style></head><body><div class="wrap"><header><div class="brand">CINE<b>DOR</b></div><div class="h-acts"><button type="button" class="btn" onclick="navigator.clipboard&&navigator.clipboard.writeText(location.href).then(()=>{this.textContent='${lang === "bn" ? "কপি হয়েছে" : "Copied"}'})">${lang === "bn" ? "লিংক কপি" : "Copy Link"}</button><a class="btn" href="?token=${enc(token)}&lang=${lang === "en" ? "bn" : "en"}">${lang === "en" ? "বাংলা" : "EN"}</a></div></header><div class="hero">${poster ? `<img class="hero-bg" src="${escHtml(poster)}" referrerpolicy="no-referrer" alt="">` : ""}<div class="hero-scrim"></div>${poster ? `<img class="poster" src="${escHtml(poster)}" referrerpolicy="no-referrer" alt="${escHtml(item.title)}">` : `<div class="poster"></div>`}<div><div class="meta">CINEDOR · ${escHtml((item.kind || "movie").toUpperCase())}${item.year ? " · " + escHtml(item.year) : ""}${verified.link.expires_at === 0 ? (lang === "bn" ? " · মেয়াদ: আনলিমিটেড (স্থায়ী লিংক)" : " · Expires: Unlimited") : ""}</div><h1>${escHtml(item.name || item.title)}</h1><div class="meta">${escHtml([(media.qualities || []).join(" · "), (media.languages || []).join(", ")].filter(Boolean).join(" · "))}</div><p class="mute">${escHtml(media.synopsis || "")}</p></div></div><div class="grid"><div class="card"><h2>${lang === "bn" ? "অনুমোদিত ডাউনলোড" : "Authorized Downloads"}</h2>${dlHtml}</div>${stHtml ? `<div class="card"><h2>${lang === "bn" ? "স্ট্রিম ও এমবেড" : "Stream & Embed"}</h2>${stHtml}</div>` : ""}</div>${epHtml}</div></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

// ====================================================================================
// Upstream Helpers + Legacy Routes (Preserved for Android App)
// ====================================================================================
const UA = { "User-Agent": "CinedorAPI/2.1" };
const LAST = new Map();
const hostKey = (u) => (String(u).match(/^https?:\/\/([^/]+)/) || [])[1] || String(u);
function note(u, why) {
  if (why && u === MB_API_BASE && typeof mbRelayErr === "string" && mbRelayErr && !/relay/i.test(why)) why = mbRelayErr + " · direct: " + why;
  if (why) LAST.set(hostKey(u), why); else LAST.delete(hostKey(u));
}

async function getJson(url, ms = 12000) {
  for (let attempt = 0; attempt <= 1; attempt++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { headers: { ...UA, Accept: "application/json" }, signal: ctl.signal });
      note(url, r.ok ? "" : "HTTP " + r.status);
      if (r.ok) return await r.json();
      if (r.status < 500) return null;
    } catch (e) {
      note(url, e && e.name === "AbortError" ? "Timed out" : "Could not connect");
    } finally {
      clearTimeout(t);
    }
  }
  return null;
}

async function getText(url, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { ...UA, Accept: "text/html,*/*" } });
    note(url, r.ok ? "" : "HTTP " + r.status);
    return r.ok ? await r.text() : null;
  } catch (e) {
    note(url, e && e.name === "AbortError" ? "Timed out" : "Could not connect");
    return null;
  } finally {
    clearTimeout(t);
  }
}

const mem = new Map();
// MovieBox (S1) CDN URLs carry a signed ?t=<unix seconds> timestamp and expire.
// Cached data still holding such a URL older than this is never served again.
const SIGNED_URL_MAX_AGE_SEC = 20 * 60;
const SIGNED_HOST_RE = /hakunaymatata\.com|aoneroom\.com/i;
function hasStaleSignedUrl(value, maxAgeSec = SIGNED_URL_MAX_AGE_SEC) {
  if (value == null) return false;
  let text = "";
  try { text = typeof value === "string" ? value : JSON.stringify(value); } catch { return false; }
  if (!text || !SIGNED_HOST_RE.test(text)) return false;
  const plain = text.replace(/%3A/gi, ":").replace(/%2F/gi, "/").replace(/%3F/gi, "?").replace(/%26/gi, "&").replace(/%3D/gi, "=");
  const cutoff = Math.floor(Date.now() / 1000) - maxAgeSec;
  for (const m of plain.matchAll(/https?:\/\/[^"'\s\\<>]+/gi)) {
    if (!SIGNED_HOST_RE.test(m[0])) continue;
    const t = m[0].match(/[?&]t=(\d{9,11})(?!\d)/);
    if (t && Number(t[1]) < cutoff) return true;
  }
  return false;
}

async function cached(key, minutes, fn) {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < minutes * 60000 && !hasStaleSignedUrl(hit.value)) return hit.value;
  const value = await fn().catch(() => null);
  if (value != null && (!Array.isArray(value) || value.length)) mem.set(key, { at: Date.now(), value });
  return value;
}
const within = (p, ms, fallback = null) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(fallback), ms))]);

const ENT = { amp: "&", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", nbsp: " ", "#039": "'" };
const unEntity = (t) => String(t || "").replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, c) =>
  c[0] === "#" ? String.fromCodePoint(c[1].toLowerCase() === "x" ? parseInt(c.slice(2), 16) : Number(c.slice(1))) : ENT[c.toLowerCase()] || m);
function cleanName(t) {
  return unEntity(t).replace(/\|.*$/g, " ").replace(/\[[^\]]*\]|\{[^}]*\}/g, " ").replace(/\((19|20)\d{2}\)/g, " ").replace(/\b(full\s*hd|hdtc|hdts|hdcam|hdrip|pre-?dvd|cam-?rip|dvdscr|tsrip|telesync|telecine|hq-?rip|web-?dl|web-?rip|bluray|brrip|dvdrip|hevc|x26[45]|10bit|1080p|720p|480p|4k|uhd|org|dual audio|multi audio|esub|ddp?5\.?1|dd5\.?1|aac|atmos|hdr10\+?)\b/gi, " ").replace(/\s{2,}/g, " ").trim().replace(/[\s,&+|:–-]+$/, "");
}
const LANG_WORDS = [["Bangla", /\b(bangla|bengali)\b/i], ["Hindi", /\bhindi\b/i], ["Tamil", /\btamil\b/i], ["Telugu", /\btelugu\b/i], ["English", /\benglish\b/i], ["Korean", /\bkorean\b/i]];
const yearOf = (t) => (String(t || "").match(/\b(19|20)\d{2}\b/) || [""])[0];
const seasonOf = (t) => { const m = String(t || "").match(/\bS(?:eason)?\s?0*(\d{1,2})\b/i); return m ? Number(m[1]) : 0; };
const langOf = (t) => { for (const [n, re] of LANG_WORDS) if (re.test(t)) return n; return ""; };
const isDub = (t) => /dubbed|\bdub\b|dual audio/i.test(t);
const keyOf = (t) => String(t || "").toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\b(19|20)\d{2}\b/g, " ").replace(/[^a-z0-9ঀ-৿]+/g, " ").trim();
// Release tags that do not change which title it is ("Clean HQ", "AMZN", ...): ignored when matching titles.
const RELEASE_TAGS = /\b(clean|hq|amzn|nf|dsnp|hmax|zee5|hotstar|proper|repack)\b/gi;
const nameKey = (it) => keyOf(cleanName(it.title).replace(RELEASE_TAGS, " ")) + "|" + seasonOf(it.title);
const matchKey = (it) => nameKey(it) + "|" + (it.year || "");
const noSeason = (t) => String(t || "").replace(/\s*\b(S(?:eason)?\s?\d{1,2}|Season\s*\d+)\b.*$/i, "").trim();

function fromS2(x) {
  const p = String(x.path || "");
  const kind = /^\/anime\//.test(p) ? "anime" : /^\/(series|drama)\//.test(p) ? "series" : "movie";
  return { src: "s2", id: p, path: p, title: x.title || "", name: cleanName(x.title) || x.title || "", year: yearOf(x.title), poster: x.poster || "", kind, lang: langOf(x.title), dub: isDub(x.title) };
}
const s2Home = () => off("s2") ? Promise.resolve([]) : cached("s2home", 15, async () => ((await getJson(E.S2_URL + "/home")) || {}).items?.map(fromS2) || []);
const s2List = async (page = 1) => off("s2") ? { items: [], maxPage: 0 } : (await cached("s2list" + page, 15, async () => { const j = await getJson(E.S2_URL + "/list?page=" + page); return j ? { items: (j.items || []).map(fromS2), maxPage: j.maxPage || 0 } : null; })) || { items: [], maxPage: 0 };
const s2Search = (q) => off("s2") ? Promise.resolve([]) : cached("s2q" + q, 10, async () => ((await getJson(E.S2_URL + "/search?q=" + enc(q))) || {}).items?.map(fromS2) || []);
const s2Detail = (path) => off("s2") ? Promise.resolve(null) : cached("s2d" + path, 20, () => getJson(E.S2_URL + "/detail?path=" + enc(path), 18000));
const s2Qualities = async (path, se, ep) => {
  if (off("s2")) return [];
  const res = await cached("s2q_" + path + "_" + (se || 0) + "_" + (ep || 0), 10, async () => ((await getJson(E.S2_URL + "/qualities?path=" + enc(path) + (ep ? "&season=" + se + "&ep=" + ep : ""), 15000)) || {}).streams || []);
  return res || [];
};

function fromS4(x) {
  const t = x.title || "";
  return { src: "s4", id: x.id || x.path, path: x.path || x.id, title: t, name: cleanName(t) || t, year: x.year || yearOf(t), poster: x.poster || "", kind: x.type === "series" || x.type === "tv" ? "series" : x.type === "anime" ? "anime" : "movie", lang: langOf(t), dub: isDub(t) };
}
const s4List = async (path, page = 1) => off("s4") ? { items: [], more: false } : (await cached("s4" + path + page, 15, async () => { const j = await getJson(E.S4_URL + (path === "/home" ? "/home?page=" + page : "/list?path=" + enc(path) + "&page=" + page), 15000); return j ? { items: (j.items || []).map(fromS4), more: !!j.hasMore } : null; })) || { items: [], more: false };
const s4Search = (q) => off("s4") ? Promise.resolve([]) : cached("s4q" + q, 10, async () => ((await getJson(E.S4_URL + "/search?q=" + enc(q), 15000)) || {}).items?.map(fromS4) || []);
const s4Detail = (path) => off("s4") ? Promise.resolve(null) : cached("s4d" + path, 20, () => getJson(E.S4_URL + "/detail?path=" + enc(path), 18000));

let mbSession = null;
// MovieBox answers 429 when asked too often. Share the login token between
// worker copies (edge cache) and wait before asking again after a 429.
let mbCoolUntil = 0;
const MB_TOKEN_KEY = "https://cinedor.internal/mb-token";
const MB_COOL_KEY = "https://cinedor.internal/mb-cool";
async function mbCacheGet(key) {
  try { const r = await caches.default.match(key); return r ? await r.text() : ""; } catch { return ""; }
}
async function mbCachePut(key, value, sec) {
  try { await caches.default.put(key, new Response(String(value), { headers: { "Cache-Control": "max-age=" + Math.max(1, Math.round(sec)) } })); } catch {}
}
async function mbCooling() {
  const v = Number(await mbCacheGet(MB_COOL_KEY)) || 0;
  if (v > Date.now()) mbCoolUntil = v;
  if (Date.now() >= mbCoolUntil) return false;
  note(MB_API_BASE, "Waiting: MovieBox asked to slow down (HTTP 429), trying again in " + Math.max(1, Math.round((mbCoolUntil - Date.now()) / 60000)) + " min");
  return true;
}
async function mbSlowDown(res) {
  if (res && res.headers && res.headers.get("x-cinedor-relay") === "ok") {
    const ra0 = Number(res.headers.get("retry-after")) || 0;
    const sec0 = Math.min(900, Math.max(90, ra0));
    mbCoolUntil = Date.now() + sec0 * 1000;
    await mbCachePut(MB_COOL_KEY, mbCoolUntil, sec0);
    note(MB_API_BASE, "HTTP 429 through the relay too: MovieBox asked to slow down, trying again in " + Math.round(sec0 / 60) + " min");
    return;
  }
  const ra = Number(res && res.headers && res.headers.get("retry-after")) || 0;
  const sec = Math.min(900, Math.max(90, ra));
  mbCoolUntil = Date.now() + sec * 1000;
  await mbCachePut(MB_COOL_KEY, mbCoolUntil, sec);
  note(MB_API_BASE, "HTTP 429: MovieBox asked to slow down, trying again in " + Math.round(sec / 60) + " min");
}
function formatByteSize(bytesVal) {
  const n = Number(bytesVal || 0);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  if (n >= 1024 * 1024) return Math.round(n / (1024 * 1024)) + " MB";
  return "";
}
// MovieBox often answers Cloudflare's servers with HTTP 429. With a relay set in the admin
// (Settings, "MovieBox relay"), S1 requests go through that server instead. If the relay is down
// or its key is wrong, the worker asks MovieBox directly, as before.
function mbRelay() {
  const u = String(SET.mb_relay_url || "").trim().replace(/\/+$/, "");
  const k = String(SET.mb_relay_key || "");
  return /^https:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(u) && k.length >= 16 ? { url: u, key: k } : null;
}
let mbRelayErr = "";
async function mbRequest(apiPath, init) {
  const r = mbRelay();
  if (r) {
    try {
      const res = await fetch(r.url + "/api/relay?p=" + enc(apiPath), { ...init, headers: { ...(init.headers || {}), "X-Relay-Key": r.key }, redirect: "follow" });
      if (res.headers.get("x-cinedor-relay") === "ok") { mbRelayErr = ""; return res; }
      let why = "HTTP " + res.status;
      try { const j = await res.json(); if (j && j.error) why = String(j.error).slice(0, 80); } catch {}
      mbRelayErr = "Relay: " + why;
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      mbRelayErr = "Relay: could not connect";
    }
  }
  return fetch(MB_API_BASE + apiPath, init);
}
function mbSetCookie(res) {
  return res.headers.get("set-cookie") || res.headers.get("x-relay-set-cookie") || "";
}
async function mbGetSession(force = false) {
  if (!force && mbSession && Date.now() - mbSession.at < 5 * 3600000) return mbSession;
  if (!force) {
    const shared = await mbCacheGet(MB_TOKEN_KEY);
    if (shared) { mbSession = { token: shared, cookie: "token=" + shared, at: Date.now() }; return mbSession; }
  }
  if (await mbCooling()) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await mbRequest("/wefeed-h5api-bff/home", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "application/json",
        Origin: MB_WEB_ORIGIN,
        Referer: MB_WEB_ORIGIN + "/",
        "X-Client-Info": JSON.stringify({ timezone: "Asia/Dhaka" }),
        "X-Request-Lang": "en",
      },
      signal: ctl.signal,
    });
    if (res.status === 429) { await mbSlowDown(res); return null; }
    if (!res.ok) { note(MB_API_BASE, "HTTP " + res.status + (res.status === 403 ? " (MovieBox blocks this server)" : "")); return null; }
    let tok = "";
    try { tok = String((JSON.parse(res.headers.get("x-user") || "{}") || {}).token || "").trim(); } catch {}
    if (!tok) {
      const m = mbSetCookie(res).match(/(?:^|,\s*|;\s*)token=([^;\s]+)/i);
      if (m) tok = m[1];
    }
    if (res.body && res.body.cancel) await res.body.cancel().catch(() => {});
    if (!tok) { note(MB_API_BASE, "No login token from MovieBox"); return null; }
    mbSession = { token: tok, cookie: "token=" + tok, at: Date.now() };
    await mbCachePut(MB_TOKEN_KEY, tok, 5 * 3600);
    return mbSession;
  } catch (e) { note(MB_API_BASE, e && e.name === "AbortError" ? "Timed out" : "Could not connect"); return null; } finally { clearTimeout(t); }
}
async function mbFetch(apiPath, opts = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await mbCooling()) return null;
    const sess = await mbGetSession(attempt > 0);
    if (!sess) return null;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), opts.ms || 10000);
    try {
      const headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "application/json",
        Authorization: "Bearer " + sess.token,
        Cookie: sess.cookie,
        Origin: MB_WEB_ORIGIN,
        Referer: MB_WEB_ORIGIN + (opts.refererPath || "/"),
        "X-Client-Info": JSON.stringify({ timezone: "Asia/Dhaka" }),
        "X-Request-Lang": "en",
        "X-Source": "hola",
        "X-Vip-Restrict": "0",
        "X-No-High-Risk-Restrict": "1",
      };
      if (opts.body !== undefined) headers["Content-Type"] = "application/json";
      const res = await mbRequest(apiPath, {
        method: opts.method || "GET",
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctl.signal,
      });
      if ((res.status === 400 || res.status === 401) && attempt === 0) {
        if (res.body && res.body.cancel) await res.body.cancel().catch(() => {});
        continue;
      }
      if (res.status === 429) { await mbSlowDown(res); return null; }
      if (!res.ok) { note(MB_API_BASE, "HTTP " + res.status); return null; }
      const j = await res.json();
      if (j && (j.code === 401 || /invalid token/i.test(String(j.message || ""))) && attempt === 0) continue;
      if (!j || j.code !== 0) { note(MB_API_BASE, "MovieBox said: " + String((j && (j.message || j.code)) || "bad answer").slice(0, 80)); return null; }
      note(MB_API_BASE, "");
      return j.data || null;
    } catch (e) { note(MB_API_BASE, e && e.name === "AbortError" ? "Timed out" : "Could not connect"); } finally { clearTimeout(t); }
  }
  return null;
}
function fromMbSubject(x) {
  const dp = String((x && x.detailPath) || "").trim();
  const title = unEntity(String((x && x.title) || "")).trim();
  if (!dp || !title || (x && x.subjectType === 6)) return null;
  const genre = String((x && x.genre) || "");
  const country = String((x && x.countryName) || "");
  const coverUrl = String((x && x.cover && x.cover.url) || "").trim();
  const year = (String((x && x.releaseDate) || "").match(/\b(19|20)\d{2}\b/) || [])[0] || yearOf(title);
  const anime = /\banime\b|\banimation\b/i.test(genre + " " + title);
  const series = (x && x.subjectType === 2) || /\b(s\d{1,2}|season\s*\d+)\b/i.test(title);
  const cLang = country === "Bangladesh" ? "Bangla" : /korea/i.test(country) ? "Korean" : country === "India" ? "Hindi" : /united states|united kingdom/i.test(country) ? "English" : "";
  return { src: "s1", id: dp, path: dp, title, name: cleanName(title) || title, year, poster: coverUrl && isSafePublicUrl(coverUrl) ? coverUrl : "", kind: anime ? "anime" : series ? "series" : "movie", lang: langOf(title + " " + genre) || cLang, dub: isDub(title), rating: (x && x.imdbRatingValue) ? String(x.imdbRatingValue) : "" };
}
const s1Home = () => off("s1") ? Promise.resolve([]) : cached("s1home", 15, async () => {
  const d = await mbFetch("/wefeed-h5api-bff/subject/trending?page=1&perPage=18");
  return ((d && d.subjectList) || []).map(fromMbSubject).filter(Boolean);
});
const s1List = async (cat = "new", page = 1) => off("s1") ? { items: [], more: false } : (await cached("s1l" + cat + page, 15, async () => {
  if (cat === "new") {
    const d = await mbFetch("/wefeed-h5api-bff/subject/trending?page=" + page + "&perPage=18");
    const items = ((d && d.subjectList) || []).map(fromMbSubject).filter(Boolean);
    return { items, more: items.length >= 16 };
  }
  const map = { movies: { channelId: 1 }, series: { channelId: 2 }, anime: { channelId: 1006 }, bangla: { channelId: 1, country: "Bangladesh" }, korean: { country: "Korea" }, hindi: { channelId: 1, country: "India" }, hollywood: { channelId: 1, country: "United States" } };
  const body = map[cat] || { channelId: 1 };
  const d = await mbFetch("/wefeed-h5api-bff/subject/filter", { method: "POST", body: { page, perPage: 18, ...body } });
  const items = ((d && d.items) || []).map(fromMbSubject).filter(Boolean);
  return { items, more: items.length >= 16 };
})) || { items: [], more: false };
const s1Search = (q) => (off("s1") || !q) ? Promise.resolve([]) : cached("s1q" + keyOf(q), 10, async () => {
  const d = await mbFetch("/wefeed-h5api-bff/subject/search", { method: "POST", body: { keyword: q, page: 1, perPage: 18, subjectType: 0 } });
  return ((d && d.items) || []).map(fromMbSubject).filter(Boolean);
});
function normalizeMbLang(raw) {
  const clean = String(raw || "").replace(/\s*dub(bed)?\s*$/i, "").trim();
  if (!clean) return "";
  if (/bangla|bengali/i.test(clean)) return "Bangla";
  if (/hindi/i.test(clean)) return "Hindi";
  if (/english/i.test(clean)) return "English";
  if (/tamil/i.test(clean)) return "Tamil";
  if (/telugu/i.test(clean)) return "Telugu";
  if (/korean/i.test(clean)) return "Korean";
  return clean;
}
async function mbEpisodeFiles(subjectId, detailPath, se, ep, langLabel = "", isDubFlag = false) {
  const refPath = "/detail/" + detailPath;
  const [playD, dlD] = await Promise.all([
    mbFetch(`/wefeed-h5api-bff/subject/play?subjectId=${enc(subjectId)}&se=${se}&ep=${ep}&detailPath=${enc(detailPath)}&streamSignType=1`, { refererPath: refPath, ms: 9000 }),
    mbFetch(`/wefeed-h5api-bff/subject/download?subjectId=${enc(subjectId)}&se=${se}&ep=${ep}&detailPath=${enc(detailPath)}`, { refererPath: refPath, ms: 9000 }),
  ]);
  const byRes = new Map();
  for (const r of [...((playD && playD.streams) || []), ...((dlD && dlD.downloads) || [])]) {
    const rawR = String((r && (r.resolutions || r.resolution)) || "").replace(/p$/i, "").trim();
    const quality = /^\d{3,4}$/.test(rawR) ? rawR + "p" : rawR || "HD";
    const size = formatByteSize(r && r.size);
    const u = String((r && r.url) || "").trim();
    const have = byRes.get(quality);
    if (!u || !isSafePublicUrl(u) || /\.m3u8(\?|$)/i.test(u)) {
      if (have && !have.size && size) byRes.set(quality, { ...have, size });
      continue;
    }
    const fmt = String(r.format || "MP4").toUpperCase();
    if (!have) byRes.set(quality, { quality, format: fmt, size, url: u, language: langLabel, dub: isDubFlag });
    else if (!have.size && size) byRes.set(quality, { ...have, size });
  }
  const files = [...byRes.values()].sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
  const subtitles = [...new Set(((dlD && dlD.captions) || []).map((c) => String((c && (c.lanName || c.lan)) || "").trim()).filter(Boolean))];
  return { files, subtitles };
}
async function s1Detail(rawId, targetSeason = 0, targetEp = 0) {
  if (off("s1") || !rawId) return null;
  const dp = String(rawId).trim().replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "").replace(/^detail\//i, "").replace(/\/+$/, "");
  if (!dp) return null;
  return cached(`s1d_${dp}_${targetSeason}_${targetEp}`, 15, async () => {
    const d = await mbFetch("/wefeed-h5api-bff/detail?detailPath=" + enc(dp), { refererPath: "/detail/" + dp, ms: 10000 });
    const subj = d && d.subject;
    const item = subj ? fromMbSubject(subj) : null;
    const sid = String((subj && subj.subjectId) || "").trim();
    if (!item || !sid) return null;
    const seasons = ((d && d.resource && d.resource.seasons) || []).filter((s) => Number(s && s.se) > 0);
    const isSeries = (subj && subj.subjectType === 2) || seasons.some((s) => Number(s.maxEp) > 0);
    const audioDubs = ((subj && subj.dubs) || []).filter((x) => x && (x.type === 0 || x.type === undefined) && x.subjectId && x.detailPath);
    const origDub = audioDubs.find((x) => x.original) || audioDubs.find((x) => x.detailPath === dp);
    const origLang = normalizeMbLang((origDub && origDub.lanName) || item.lang || "");
    const altDubs = audioDubs.filter((x) => !x.original && x.detailPath !== dp);
    const banglaDub = altDubs.find((x) => /bangla|bengali/i.test(String(x.lanName || "")));
    const hindiDub = altDubs.find((x) => /hindi/i.test(String(x.lanName || "")) && (!banglaDub || x.detailPath !== banglaDub.detailPath));
    const selectedDubs = [];
    if (banglaDub) selectedDubs.push(banglaDub);
    if (hindiDub) selectedDubs.push(hindiDub);
    if (!selectedDubs.length && altDubs[0]) selectedDubs.push(altDubs[0]);

    const dubLanguages = [...new Set([origLang, ...audioDubs.map((x) => normalizeMbLang(x.lanName || ""))].filter(Boolean))];
    if (selectedDubs.length) item.dub = true;
    if (!item.lang && origLang) item.lang = origLang;

    const fetchCombined = async (seNum, epNum) => {
      const [oRes, ...dResults] = await Promise.all([
        mbEpisodeFiles(sid, dp, seNum, epNum, origLang || item.lang || "", false),
        ...selectedDubs.map((dub) => mbEpisodeFiles(dub.subjectId, dub.detailPath, seNum, epNum, normalizeMbLang(dub.lanName || "") || "Dub", true)),
      ]);
      const seen = new Set(), files = [];
      for (const f of [...dResults.flatMap((r) => r.files), ...oRes.files]) {
        if (!f.url || seen.has(f.url)) continue;
        seen.add(f.url);
        files.push(f);
      }
      files.sort((a, b) => parseResNum(b.quality) - parseResNum(a.quality));
      return { files, subtitles: [...new Set([...oRes.subtitles, ...dResults.flatMap((r) => r.subtitles)])] };
    };

    if (!isSeries) {
      const top = await fetchCombined(0, 0);
      return { item, synopsis: String((subj && subj.description) || "").slice(0, 650), seasons, dubLanguages, files: top.files, subtitles: top.subtitles, episodes: [] };
    }
    const pickedSe = (targetSeason > 0 ? seasons.find((s) => Number(s.se) === targetSeason) : null) || seasons[0] || { se: 1, maxEp: 1 };
    const seNum = Number(pickedSe.se || 1);
    const maxEp = Number(pickedSe.maxEp || 1);
    const epNums = targetEp > 0 ? [targetEp] : Array.from({ length: Math.min(maxEp, 3) }, (_, i) => i + 1);
    const episodes = await Promise.all(epNums.map(async (epNum) => {
      const m = await fetchCombined(seNum, epNum);
      return { season: seNum, episode: epNum, title: `Season ${seNum} Episode ${epNum}`, files: m.files, subtitles: m.subtitles };
    }));
    return { item, synopsis: String((subj && subj.description) || "").slice(0, 650), seasons, dubLanguages, files: [], subtitles: episodes[0] ? episodes[0].subtitles : [], episodes: episodes.filter((e) => e.files.length > 0) };
  });
}

const S5_HDR = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://filmsoo.vip/",
  Accept: "text/html,application/xhtml+xml,*/*",
};
async function getTextS5(url, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: S5_HDR });
    note(url, r.ok ? "" : "HTTP " + r.status);
    return r.ok ? await r.text() : null;
  } catch (e) {
    note(url, e && e.name === "AbortError" ? "Timed out" : "Could not connect");
    return null;
  } finally {
    clearTimeout(t);
  }
}
function parseS5Cards(html) {
  if (!html) return [];
  const items = [], seen = new Set();
  for (const m of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const blk = m[1];
    const hm = blk.match(/href\s*=\s*["']https?:\/\/[^/"']+\/(movies|tvshows)\/([^/"'?#]+)\/?["']/i);
    if (!hm) continue;
    const typeSeg = hm[1].toLowerCase(), slug = hm[2];
    if (!slug || /^(page|feed|wp-)/i.test(slug)) continue;
    const normId = typeSeg + "/" + slug;
    if (seen.has(normId)) continue;
    seen.add(normId);
    const tHtml = (blk.match(/<div\s+class="title"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) || blk.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) || [])[1];
    const imgM = (blk.match(/<img\b[^>]*>/i) || [])[0] || "";
    const alt = (imgM.match(/\balt\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    const title = stripTags(tHtml || alt || slug.replace(/-/g, " "));
    if (!title) continue;
    const posterRaw = (imgM.match(/\bdata-src\s*=\s*["']([^"']+)["']/i) || imgM.match(/\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    const poster = posterRaw && /^https?:\/\//i.test(posterRaw) && !posterRaw.startsWith("data:") ? unEntity(posterRaw) : "";
    const year = (blk.match(/<span\s+class="year"[^>]*>(\d{4})<\/span>/i) || [])[1] || yearOf(title);
    const series = typeSeg === "tvshows" || /\b(s\d{1,2}|season\s*\d+)\b/i.test(title);
    items.push({ src: "s5", id: normId, path: normId, title, name: cleanName(title) || title, year, poster, kind: series ? "series" : "movie", lang: langOf(title), dub: isDub(title) });
  }
  return items;
}
const s5List = async (path = "/movies/", page = 1) => off("s5") ? { items: [], more: false } : (await cached("s5" + path + page, 15, async () => {
  const cleanP = "/" + String(path || "/movies/").replace(/^\/+|\/+$/g, "") + "/";
  const html = await getTextS5(E.S5_URL + cleanP + (page > 1 ? "page/" + page + "/" : ""));
  if (!html) return null;
  const items = parseS5Cards(html);
  return { items, more: items.length >= 20 };
})) || { items: [], more: false };
const s5Search = (q) => (off("s5") || !q) ? Promise.resolve([]) : cached("s5q" + keyOf(q), 10, async () => parseS5Cards(await getTextS5(E.S5_URL + "/?s=" + enc(q))));
async function s5Detail(rawId) {
  if (off("s5") || !rawId) return null;
  const norm = String(rawId).replace(/^https?:\/\/[^/]+/, "").replace(/^\/+|\/+$/g, "");
  if (!norm) return null;
  return cached("s5d" + norm, 20, async () => {
    const cands = /^(movies|tvshows)\//i.test(norm) ? [norm] : ["movies/" + norm, "tvshows/" + norm];
    let html = null, resolvedPath = norm;
    for (const cand of cands) {
      const body = await getTextS5(E.S5_URL + "/" + cand + "/");
      if (body && /<h1[^>]*>/i.test(body)) { html = body; resolvedPath = cand; break; }
    }
    if (!html) return null;
    const title = stripTags((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || "") || resolvedPath;
    const pm = (html.match(/<div\s+class="poster"[^>]*>[\s\S]*?<img\b[^>]*>/i) || [])[0] || "";
    const posterRaw = (pm.match(/\bdata-src\s*=\s*["']([^"']+)["']/i) || pm.match(/\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    const poster = posterRaw && /^https?:\/\//i.test(posterRaw) ? unEntity(posterRaw) : "";
    const descRaw = (html.match(/itemprop=["']description["'][^>]*>([\s\S]*?)<\/div>/i) || [])[1] || "";
    const synopsis = stripTags(descRaw.replace(/<style\b[\s\S]*?<\/style>|<script\b[\s\S]*?<\/script>/gi, " ")).slice(0, 600);
    const dld = unEntity((html.match(/https?:\/\/[^"'\s<>]+\/\?dldokan_play=[^"'\s<>]+/i) || [])[0] || "");
    let sources = [];
    if (dld && isSafePublicUrl(dld)) {
      const ph = await getTextS5(dld);
      const hm = ph && ph.match(/window\.__HLS_SOURCES\s*=\s*(\[[\s\S]*?\]);/);
      if (hm) { try { sources = JSON.parse(hm[1]); } catch (e) {} }
    }
    const series = resolvedPath.startsWith("tvshows/") || /\b(s\d{1,2}|season\s*\d+)\b/i.test(title);
    return { item: { src: "s5", id: resolvedPath, path: resolvedPath, title, name: cleanName(title) || title, year: yearOf(title), poster, kind: series ? "series" : "movie", lang: langOf(title), dub: isDub(title) }, synopsis, playerUrl: dld, sources };
  });
}

let mhWorking = "";
const S6_HDR = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://moviehubbd.net/",
  Accept: "application/json,text/html,*/*",
};
async function mhFetchJson(pathAndQuery, ms = 12000) {
  const hosts = [mhWorking, E.S6_URL, ...MH_HOSTS].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const h of hosts) {
    const j = await getJson(h + pathAndQuery, ms);
    if (j) { mhWorking = h; return j; }
  }
  return null;
}
function fromS6(x) {
  const slug = String(x.slug || x.id || "").trim();
  const title = unEntity(String(x.title || slug)).replace(/\s*\|\s*$/, "").trim();
  const langStr = Array.isArray(x.language) ? x.language.join(" ") : String(x.language || "");
  const series = x.type === "series" || x.type === "tv" || /\b(s\d{1,2}|season\s*\d+|ep\s*\d+)\b/i.test(title);
  return { src: "s6", id: slug, path: slug, title, name: cleanName(title) || title, year: String(x.releaseYear || yearOf(title) || ""), poster: x.posterPath && /^https?:\/\//i.test(x.posterPath) ? x.posterPath : "", kind: /\banime\b|\banimation\b/i.test(title) ? "anime" : series ? "series" : "movie", lang: langOf(langStr + " " + title), dub: isDub(langStr + " " + title) };
}
const s6List = async (apiPath = "/api/movies", page = 1) => off("s6") ? { items: [], more: false } : (await cached("s6" + apiPath + page, 15, async () => {
  const sep = apiPath.includes("?") ? "&" : "?";
  const j = await mhFetchJson(apiPath + sep + "page=" + page);
  if (!j || !Array.isArray(j.data)) return null;
  const items = j.data.map(fromS6).filter((it) => it.id);
  return { items, more: items.length >= 20 };
})) || { items: [], more: false };
const s6Search = (q) => (off("s6") || !q) ? Promise.resolve([]) : cached("s6q" + keyOf(q), 10, async () => {
  const j = await mhFetchJson("/api/search?q=" + enc(q));
  return (j && j.data ? j.data : []).map(fromS6).filter((it) => it.id);
});
const s6Detail = (rawId) => {
  if (off("s6") || !rawId) return Promise.resolve(null);
  const slug = String(rawId).replace(/^https?:\/\/[^/]+/, "").replace(/^\/+|\/+$/g, "").replace(/^post\//i, "");
  return slug ? cached("s6d" + slug, 15, async () => { const j = await mhFetchJson("/api/movies/" + enc(slug), 14000); return (j && j.data) || null; }) : Promise.resolve(null);
};
async function resolveS6InstantFile(fileUrlOrId) {
  const clean = String(fileUrlOrId || "").trim();
  const idMatch = clean.match(/\/(?:file|instant|stream)\/([A-Za-z0-9]{4,32})/) || clean.match(/^([A-Za-z0-9]{4,32})$/);
  if (!idMatch) return { fileId: "", directUrl: "", pageUrl: isSafePublicUrl(clean) ? clean : "", mirrors: [] };
  const fileId = idMatch[1];
  const pageUrl = "https://new.driveshare.top/file/" + fileId;
  return cached("s6inst" + fileId, 8, async () => {
    let directUrl = "";
    const mirrors = [];
    const instHtml = await getText("https://new.driveshare.top/instant/" + fileId, 9000);
    const gm = instHtml && instHtml.match(/https:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>\\]+/i);
    if (gm && isSafePublicUrl(gm[0])) directUrl = gm[0];
    if (!directUrl) {
      const ph = await getText(pageUrl, 9000);
      if (ph) {
        for (const [label, re] of [["Gofile", /https:\/\/gofile\.io\/d\/[A-Za-z0-9]+/i], ["Vikingfile", /https:\/\/vikingfile\.com\/f\/[A-Za-z0-9]+/i], ["FilePress", /https:\/\/filebee\.live\/file\/[A-Za-z0-9]+/i]]) {
          const mm = ph.match(re);
          if (mm && isSafePublicUrl(mm[0])) mirrors.push({ name: label, url: mm[0] });
        }
      }
    }
    return { fileId, directUrl, pageUrl, mirrors };
  });
}

// ---------- Cinedor 7: MovieDokan (movies, series) and EXdokan (18+) ----------
// Both are WordPress sites with the same video system (dldokan): each post has a player page
// "/?dldokan_play=<post id>&ep=<episode key>" holding HLS links, and every HLS token is also the
// file's download token (dldokan.biz/download/instant.php?token=… gives the MKV on R2).
// Ids: "v<post id>" = MovieDokan, "x<post id>" = EXdokan.
const MD_HOSTS = ["https://moviedokan.vip", "https://moviedokan.net"];
const EX_HOSTS = ["https://exdokan.lat", "https://exdokan.lol"];
let mdWorking = "", exWorking = "";
// Never listed, whatever the site has: anything that points at minors, at sex without consent,
// at incest, or at "viral"/"leaked" videos of real private people.
const S7_BLOCK = /\b(teen|teens|teenage|young\s*girl|school\s*girl|schoolgirl|school|student|college\s*girl|minor|underage|child|kid|kids|loli|lolita|shota|rape|raped|raping|forced|forcing|drugged|sleeping|unconscious|incest|step[\s-]*(sister|brother|daughter|son|mom|mother|dad|father|sis|bro)|sister|daughter|niece|nephew|viral|leak|leaked|mms|scandal|hidden\s*cam|spy\s*cam|desi\s*girl|bd\s*girl|village\s*girl|real\s*couple|taboo)\b/i;
const s7Ok = (t) => !S7_BLOCK.test(String(t || ""));
async function s7Text(hosts, which, pathAndQuery, ms = 12000, headers = {}) {
  const first = which === "x" ? exWorking : mdWorking;
  for (const h of [first, E.S7_URL && which === "v" ? E.S7_URL : "", ...hosts].filter((v, i, a) => v && a.indexOf(v) === i)) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(h + pathAndQuery, { headers: { "User-Agent": BROWSER_UA, Accept: "text/html,application/json,*/*", ...headers }, signal: ctl.signal, redirect: "follow" });
      note(h + pathAndQuery, r.ok ? "" : "HTTP " + r.status);
      if (r.ok) { const txt = await r.text(); if (which === "x") exWorking = h; else mdWorking = h; return { text: txt, base: h, url: r.url }; }
    } catch (e) {
      note(h + pathAndQuery, e && e.name === "AbortError" ? "Timed out" : "Could not connect");
    } finally { clearTimeout(t); }
  }
  return null;
}
const s7Get = (which, p, ms) => s7Text(which === "x" ? EX_HOSTS : MD_HOSTS, which, p, ms);
const s7Kind = (title, type) => type === "tvshows" || /\bS\d{1,2}\b|\bseason\s*\d+|\bEP?\s?\d+\s*-\s*\d+|\[ep/i.test(title) ? "series" : /\banime\b/i.test(title) ? "anime" : "movie";
function s7Item(which, id, title, poster, year, type, adult) {
  const t = unEntity(String(title || "")).trim();
  return { src: "s7", id: which + id, path: which + id, title: t, name: cleanName(t) || t, year: String(year || yearOf(t) || ""), poster: isSafePublicUrl(poster) ? poster : "",
    kind: s7Kind(t, type), lang: langOf(t), dub: isDub(t), adult: which === "x" || !!adult };
}
// MovieDokan list pages: <article id="post-N" class="item …"><img src=poster alt=title> … <a href=link>
function mdArticles(html) {
  const out = [];
  for (const m of String(html || "").matchAll(/<article id="post-(\d+)" class="item[^"]*">([\s\S]*?)<\/article>/g)) {
    const body = m[2];
    const img = (body.match(/<img[^>]+src="([^"]+)"/) || [])[1] || "";
    const link = (body.match(/<a href="([^"]+)"/) || [])[1] || "";
    const title = (body.match(/<h3><a [^>]*>([^<]+)<\/a>/) || body.match(/alt="([^"]+)"/) || [])[1] || "";
    if (!title || !s7Ok(title)) continue;
    out.push(s7Item("v", m[1], title, img, "", /\/tvshows\//.test(link) ? "tvshows" : "movies", false));
  }
  return out;
}
// EXdokan posts (WordPress API): the poster is the first picture in the post.
function exPosts(list) {
  return (Array.isArray(list) ? list : []).map((p) => {
    const title = unEntity(String((p.title && p.title.rendered) || ""));
    const html = String((p.content && p.content.rendered) || "");
    const poster = (html.match(/class="poster"[\s\S]{0,300}?<img[^>]+src="(https:[^"]+)"/) || html.match(/<img[^>]+src="(https:[^"]+)"/) || [])[1] || "";
    return title && s7Ok(title) && s7Ok(stripTags(html).slice(0, 600)) ? s7Item("x", p.id, title, poster, "", "", true) : null;
  }).filter(Boolean);
}
const EX_FIELDS = "id,title,content";
// cat: "new" (both), "movies", "series", "adult"
const s7List = async (cat = "new", page = 1) => off("s7") ? { items: [], more: false } : (await cached("s7l" + cat + page, 15, async () => {
  const wantMd = cat !== "adult", wantEx = cat === "new" || cat === "adult" || cat === "hot" || cat === "18";
  const mdPath = cat === "series" ? "/tvshows/page/" + page + "/" : cat === "movies" ? "/movies/page/" + page + "/" : (page > 1 ? "/page/" + page + "/" : "/");
  const [md, ex] = await Promise.all([
    wantMd ? s7Get("v", mdPath, 12000) : null,
    wantEx ? s7Get("x", "/wp-json/wp/v2/posts?per_page=20&page=" + page + "&_fields=" + EX_FIELDS, 12000) : null,
  ]);
  let exList = [];
  if (ex) { try { exList = exPosts(JSON.parse(ex.text)); } catch {} }
  const mdList = md ? mdArticles(md.text) : [];
  const items = merge(interleave(mdList, exList));
  return items.length ? { items, more: true } : null;
})) || { items: [], more: false };
const s7Search = (q) => (off("s7") || !q) ? Promise.resolve([]) : cached("s7q" + keyOf(q), 10, async () => {
  const [md, ex] = await Promise.all([
    s7Get("v", "/wp-json/md/v1/live-search?q=" + enc(q), 10000),
    s7Get("x", "/wp-json/wp/v2/posts?per_page=20&search=" + enc(q) + "&_fields=" + EX_FIELDS, 10000),
  ]);
  let a = [], b = [];
  if (md) { try { a = (JSON.parse(md.text).items || []).filter((x) => x && x.id && s7Ok(x.title)).map((x) => s7Item("v", x.id, x.title, x.img, x.year, x.type, x.adult)); } catch {} }
  if (ex) { try { b = exPosts(JSON.parse(ex.text)); } catch {} }
  return interleave(a, b);
});
// One player page: its HLS links (one per quality) and, for series, the next episode.
const S7_TOKEN = /[?&]token=([A-Za-z0-9_-]{8,64})/;
async function s7Player(which, postId, epKey) {
  return cached("s7p" + which + postId + "_" + (epKey || 0), 20, async () => {
    const r = await s7Get(which, "/?dldokan_play=" + enc(postId) + "&ep=" + enc(epKey || 0), 12000);
    if (!r) return null;
    let sources = [], info = {};
    try { sources = JSON.parse((r.text.match(/__HLS_SOURCES\s*=\s*(\[[\s\S]*?\]);/) || [])[1] || "[]"); } catch {}
    try { info = JSON.parse((r.text.match(/__DLDOKAN\s*=\s*(\{[\s\S]*?\});\s*(?:<\/script>|window\.)/) || [])[1] || "{}"); } catch {}
    sources = sources.filter((s) => s && s.url && isSafePublicUrl(s.url)).map((s) => ({ quality: String(s.q || "HD"), url: s.url, token: (s.url.match(S7_TOKEN) || [])[1] || "" }));
    return { sources, title: String(info.title || ""), poster: isSafePublicUrl(info.poster) ? info.poster : "", adult: !!info.adult };
  });
}
// The download for one HLS token: the dldokan file page (opened through the worker, it becomes the MKV).
const s7FilePage = (token) => token ? "https://dldokan.biz/file/" + token : "";
const DLDOKAN_FILE = /^https:\/\/(?:www\.)?dldokan\.(?:biz|com)\/file\/([A-Za-z0-9_-]{8,64})\/?$/i;
// dldokan file page → the MKV file itself (public R2 link). Remembered for 6 hours.
async function s7Direct(fileUrl) {
  const m = String(fileUrl || "").match(DLDOKAN_FILE);
  if (!m) return "";
  return (await cached("s7f" + m[1], 360, async () => {
    for (const host of ["https://dldokan.biz", "https://dldokan.com"]) {
      try {
        const r = await fetch(host + "/download/instant.php?token=" + enc(m[1]), { headers: { "User-Agent": BROWSER_UA, Referer: host + "/file/" + m[1] }, redirect: "follow" });
        if (!r.ok) continue;
        const u = ((await r.text()).match(/https:\/\/pub-[a-z0-9]+\.r2\.dev\/[^"'\s<>\\]+/i) || [])[0] || "";
        if (u && isSafePublicUrl(u)) return u;
      } catch {}
    }
    return null;
  })) || "";
}
// A whole post: name, picture, story, download sizes and the episode list.
const s7Detail = (rawId) => {
  const m = String(rawId || "").match(/^([vx])(\d{1,9})$/);
  if (off("s7") || !m) return Promise.resolve(null);
  const [, which, postId] = m;
  return cached("s7d" + which + postId, 15, async () => {
    const page = await s7Get(which, "/?p=" + postId, 14000);
    if (!page) return null;
    const h = page.text;
    const og = [...h.matchAll(/property="og:image" content="([^"]+)"/g)].map((x) => x[1]).filter((u) => !/banner|logo/i.test(u));
    const title = unEntity(((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || (h.match(/property="og:title" content="([^"]+)"/) || [])[1] || "").replace(/<[^>]+>/g, "")).replace(/\s*[-|]\s*(MovieDokan|EXdokan|EXDOKAN).*$/i, "").trim();
    if (!title || !s7Ok(title)) return null;
    const poster = (h.match(/<div class="poster">\s*(?:<picture>\s*)?<img[^>]+src="(https:[^"]+)"/) || [])[1] || og[og.length - 1] || "";
    const descHtml = (h.match(/itemprop="description"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || "";
    const synopsis = stripTags(descHtml).split(/\n+/).map((x) => x.trim()).filter((x) => x && !/^download\b|moviedokan|exdokan|480p|720p|1080p/i.test(x)).join(" ").slice(0, 650);
    // Download cards: quality, language and size, in page order.
    const sizes = [];
    for (const c of h.matchAll(/class='qua'>([^<]*)<\/strong>\s*<strong class='lan'>([^<]*)<\/strong>\s*<strong class='siz'>([^<]*)</g)) sizes.push({ quality: c[1].trim(), language: c[2].trim(), size: c[3].trim() });
    // EXdokan download buttons: quality – language – size, then the dldokan file page.
    const files = [];
    for (const c of h.matchAll(/class="quality">([^<]*)<\/span>[\s\S]{0,40}?class="lang">([^<]*)<\/span>[\s\S]{0,40}?class="size">([^<]*)<\/span>[\s\S]{0,200}?href="(https:\/\/(?:www\.)?dldokan\.(?:biz|com)\/file\/[A-Za-z0-9_-]{8,64})"/g)) {
      files.push({ quality: c[1].trim() || "HD", language: c[2].trim(), size: c[3].trim(), url: c[4] });
    }
    const eps = [];
    for (const e of h.matchAll(/class="dldokan-ep"[^>]*data-ep="(\d+)"[^>]*data-label="([^"]*)"(?:[^>]*title="([^"]*)")?/g)) {
      const label = e[2], ft = unEntity(e[3] || "");
      const se = Number((ft.match(/S(\d{1,2})-?E\d{1,3}/i) || [])[1]) || seasonOf(title) || 1;
      const epNum = Number((ft.match(/S\d{1,2}-?E(\d{1,3})/i) || [])[1]) || Number(label) || eps.length + 1;
      eps.push({ key: e[1], season: se, episode: epNum, title: "Episode " + epNum });
    }
    const type = /\/tvshows\//.test(page.url) || eps.length ? "tvshows" : "movies";
    const item = s7Item(which, postId, title, poster, (h.match(/\/dtyear\/((?:19|20)\d{2})\//) || [])[1] || "", type, which === "x");
    return { item, synopsis, sizes, files, episodes: eps, base: page.base };
  });
};
// Streams and downloads of a player page, for resolveUniversal.
function s7Options(sources, sizes, lang) {
  const sizeOf = (q) => (sizes.find((s) => s.quality.toLowerCase() === q.toLowerCase()) || {}).size || "";
  const streams = sources.map((s) => ({ src: "s7", serverName: SERVER_NAMES.s7, type: "hls", quality: s.quality, language: lang, url: s.url }));
  const downloads = sources.filter((s) => s.token).map((s) => ({ src: "s7", serverName: SERVER_NAMES.s7, quality: s.quality, format: "MKV", size: sizeOf(s.quality), language: lang, url: s7FilePage(s.token), verified: true }));
  return { streams, downloads };
}
// Downloads as the real MKV (public link, no headers needed); if it can't be found, the dldokan page opens.
const s7Real = (list) => Promise.all(list.map(async (d) => {
  const u = await within(s7Direct(d.url), 9000, "");
  return u ? { ...d, url: u } : { ...d, format: "PAGE", verified: false };
}));
const s7PageFiles = (d) => (d.files || []).map((f) => ({ src: "s7", serverName: SERVER_NAMES.s7, quality: f.quality, format: "MKV", size: f.size, language: f.language || d.item.lang, url: f.url, verified: true }));

// MovieNest's "Direct Download" goes through its cloud pages before the file:
// xcloud.asia → xcloud1.space (page) → xcloud1.sbs/…?token= (page) → /redirect/cloud2/… → the file.
// The names of those sites change, so each step is found by its shape, not by its name.
async function s4CloudFile(startUrl) {
  const ua = { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" };
  const id = (String(startUrl).match(/\/([A-Za-z0-9]{8,40})(?:[?#]|$)/) || [])[1] || "";
  if (!id) return "";
  const page = async (u, ref) => {
    const r = await fetch(u, { headers: { ...ua, ...(ref ? { Referer: ref } : {}) }, redirect: "follow" });
    const ct = String(r.headers.get("Content-Type") || "");
    if (!r.ok || !ct.includes("text/html")) { if (r.body && r.body.cancel) r.body.cancel().catch(() => {}); return null; }
    return { url: r.url || u, html: await r.text() };
  };
  // 1) the first cloud page: it links to the next one with a token
  const p1 = await within(page(startUrl, ""), 8000);
  if (!p1) return "";
  const next = (p1.html.match(new RegExp('href="(https://[^"/]+/' + id + '\\?token=[^"]+)"')) || [])[1] || "";
  if (!next || !isSafePublicUrl(next)) return "";
  // 2) the download page: its "cloud" buttons send the browser to the file
  const p2 = await within(page(next.replace(/&amp;/g, "&"), p1.url), 8000);
  if (!p2) return "";
  const reds = [...p2.html.matchAll(/href="(\/redirect\/cloud\d*\/[^"]+)"/g)].map((m) => new URL(m[1], p2.url).href);
  for (const r of reds) {
    const res = await within(fetch(r, { headers: { ...ua, Referer: p2.url }, redirect: "manual" }), 8000);
    const to = res && res.headers ? String(res.headers.get("Location") || "").trim() : "";
    if (res && res.body && res.body.cancel) res.body.cancel().catch(() => {});
    if (to && isSafePublicUrl(to) && !/\.(?:php|html?)(?:[?#]|$)/i.test(new URL(to).pathname)) return to;
  }
  return "";
}

async function resolveS4DirectTarget(filePageUrl) {
  const clean = String(filePageUrl || "").trim();
  if (!isSafePublicUrl(clean)) return { directUrl: "", pageUrl: "" };
  let origin = "";
  try {
    const u = new URL(clean);
    if (!/(?:^|\.)movienestbd\.[a-z]{2,}$/i.test(u.hostname) || !/^\/file\/[^/]+$/i.test(u.pathname)) return { directUrl: "", pageUrl: clean };
    origin = u.origin;
  } catch { return { directUrl: "", pageUrl: "" }; }
  try {
    const html = await getText(clean, 9000);
    if (!html) return { directUrl: "", pageUrl: clean };
    const fid = (html.match(/FILE_ID\s*=\s*["']([A-Za-z0-9_-]{8,64})["']/) || [])[1] || "";
    const tok = (html.match(/DL_TOKEN\s*=\s*["']([A-Za-z0-9._-]{16,256})["']/) || [])[1] || "";
    if (!fid || !tok) return { directUrl: "", pageUrl: clean };
    const hdrs = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", Referer: clean };
    try {
      const tj = await fetch(`${origin}/file/${enc(fid)}/task?token=${enc(tok)}&_t=${Date.now()}`, { headers: hdrs }).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (tj && tj.status && tj.downloadLink && isSafePublicUrl(tj.downloadLink)) return { directUrl: tj.downloadLink, pageUrl: tj.downloadLink };
    } catch {}
    const dr = await fetch(`${origin}/file/${enc(fid)}/download?token=${enc(tok)}&mode=direct&_t=${Date.now()}`, { headers: hdrs, redirect: "manual" }).catch(() => null);
    const loc = dr && dr.headers ? String(dr.headers.get("Location") || "").trim() : "";
    if (dr && dr.body && dr.body.cancel) await dr.body.cancel().catch(() => {});
    if (loc && isSafePublicUrl(loc)) {
      const file = await s4CloudFile(loc).catch(() => "");
      return file ? { directUrl: file, pageUrl: file } : { directUrl: "", pageUrl: loc };
    }
    return { directUrl: "", pageUrl: clean };
  } catch {
    return { directUrl: "", pageUrl: clean };
  }
}

let bdWorking = "";
async function bdFetch(query) {
  for (const b of [bdWorking].concat(BD_HOSTS).filter((v, i, a) => v && a.indexOf(v) === i)) {
    const j = await getJson(b + "/wp-json/wp/v2/posts?" + query, 12000);
    if (Array.isArray(j)) { bdWorking = b; return j; }
  }
  return null;
}
const stripTags = (h) => unEntity(String(h || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
function bdRead(o) {
  const raw = stripTags((o.title && o.title.rendered) || "");
  if (!raw || /zip/i.test(raw)) return null;
  const html = (o.content && o.content.rendered) || "";
  const m = raw.match(/^(.*?)[\s(\[]*\b((?:19|20)\d\d)\b/);
  const files = [];
  let quality = "HD", size = "";
  for (const hm of html.matchAll(/<(?:h[1-6]|p|div|li|strong)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|p|div|li|strong)>/gi)) {
    const inner = hm[1], text = stripTags(inner);
    const qm = text.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
    if (qm && (/download|1\s*click|web-?dl|mb|gb/i.test(text) || inner.includes("<a"))) {
      quality = /4k/i.test(qm[1]) ? "2160p" : qm[1].toLowerCase();
      const sm = (text.split(qm[1])[1] || text).match(/(\d+(?:\.\d+)?)\s*(gb|mb)/i);
      if (sm) size = sm[1] + " " + sm[2].toUpperCase();
    }
    const links = [...inner.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)].map((x) => unEntity(x[1]));
    for (const u of links) {
      const low = String(u || "").toLowerCase();
      if (low.startsWith("https://") && !low.includes(".zip") && (low.includes("instant.xdl.") || (/1\s*click/i.test(text) && !low.includes("new.xdl.")))) {
        if (!files.some((f) => f.url === u)) files.push({ quality, size, url: u });
      }
    }
  }
  if (!files.length) return null;
  const img = (html.match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
  return { src: "s3", id: String(o.id), path: String(o.id), title: raw, name: cleanName((m && m[1]) || raw), year: m ? m[2] : "", poster: img, kind: /\b(web\s*series|season|s\d{1,2}\b)/i.test(raw) ? "series" : "movie", lang: langOf(raw), dub: isDub(raw), files };
}
const s3Detail = async (id) => (off("s3") || !/^\d+$/.test(id)) ? null : ((await bdFetch("include=" + id + "&_fields=id,slug,title,date,categories,content")) || []).map(bdRead)[0] || null;
const s3Search = async (q) => off("s3") || !q ? [] : ((await bdFetch("per_page=16&search=" + enc(q) + "&_fields=id,slug,title,date,categories,content")) || []).map(bdRead).filter(Boolean);

function flight(h) {
  let data = "";
  for (const m of String(h || "").matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) { try { data += JSON.parse('"' + m[1] + '"'); } catch (e) {} }
  return data;
}
function balanced(data, start) {
  let depth = 0, inStr = false, k = start;
  for (; k < data.length; k++) {
    const ch = data[k];
    if (inStr) { if (ch === "\\") k++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === "[" || ch === "{") depth++; else if ((ch === "]" || ch === "}") && --depth === 0) break;
  }
  return k;
}
const RT_PLAYERS = [
  ["vidaraUrl", "vidaraMultiUrl", (id) => "https://vidara.to/e/" + id],
  ["streamoriginUrl", "streamoriginMultiUrl", (id) => "https://embedorigin.cc/e/" + id],
  ["filemoonUrl", "multiLinksDl", (id) => "https://bysewihe.com/e/" + id],
  ["abyssUrl", "abyssMultiUrl", (id) => "https://abyss.rtally.xyz/?v=" + id],
];
async function rtPost(slug) {
  if (off("rt")) return null;
  return cached("rtp" + slug, 30, async () => {
    const data = flight(await getText(RT_BASE + "/post/" + enc(slug)));
    let i = data.indexOf('"post":{');
    while (i >= 0) {
      const j = i + 7, k = balanced(data, j);
      try { const o = JSON.parse(data.slice(j, k + 1)); if (o.slug && o.slug.current === slug) return o; } catch (e) {}
      i = data.indexOf('"post":{', k);
    }
    return null;
  });
}

function parseResNum(q) {
  const s = String(q || "").toLowerCase();
  if (/4k|2160|uhd/.test(s)) return 2160;
  if (/2k|1440|qhd/.test(s)) return 1440;
  if (/\b1080\b|fhd/.test(s)) return 1080;
  if (/\b720\b/.test(s)) return 720;
  if (/\bhd\b/.test(s) && !/embed/.test(s)) return 710;
  if (/auto/.test(s)) return 650;
  if (/embed/.test(s)) return 500;
  if (/\b480\b|\bsd\b/.test(s)) return 480;
  if (/\b360\b/.test(s)) return 360;
  if (/\b240\b/.test(s)) return 240;
  const m = s.match(/\d{3,4}/);
  return m ? parseInt(m[0], 10) : 0;
}
function langPrio(lang) {
  const l = String(lang || "").toLowerCase();
  if (/bangla|bengali/.test(l)) return 0;
  if (/dual/.test(l)) return 1;
  if (/hindi/.test(l)) return 2;
  if (/original|english/.test(l)) return 3;
  return l ? 4 : 5;
}
function dedupeAndSortDownloads(list) {
  const seen = new Set(), out = [];
  for (const d of list || []) {
    if (!d || !d.url) continue;
    const key = d.src + "|" + d.url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  const tier = (d) => (d.format === "PAGE" ? 2 : d.verified === false ? 1 : 0);
  const fmtRank = (f) => (f === "MP4" ? 0 : f === "MKV" ? 1 : f === "WEBM" ? 2 : f === "FILE" ? 3 : 4);
  return out.sort((a, b) =>
    (tier(a) - tier(b)) ||
    (parseResNum(b.quality) - parseResNum(a.quality)) ||
    (fmtRank(a.format) - fmtRank(b.format)) ||
    (langPrio(a.language) - langPrio(b.language)) ||
    ((b.size ? 1 : 0) - (a.size ? 1 : 0))
  );
}
function dedupeAndSortStreams(list) {
  const seen = new Set(), out = [];
  for (const s of list || []) {
    if (!s || !s.url) continue;
    const key = s.src + "|" + s.url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  const tier = (s) => (s.type === "mp4" || s.type === "hls" ? 0 : s.type === "embed" ? 1 : 2);
  const tyRank = (s) => (s.type === "mp4" ? 0 : s.type === "hls" ? 1 : s.type === "embed" ? 2 : 3);
  return out.sort((a, b) =>
    (tier(a) - tier(b)) ||
    (parseResNum(b.quality) - parseResNum(a.quality)) ||
    (tyRank(a) - tyRank(b)) ||
    (langPrio(a.language) - langPrio(b.language))
  );
}
function mergeEpGroup(epMap, entry) {
  const se = Number(entry.season) || 1, ep = Number(entry.episode) || 1, key = se + ":" + ep;
  let target = epMap.get(key);
  if (!target) {
    target = { season: se, episode: ep, title: entry.title || ("Episode " + ep), streams: [], downloads: [] };
    epMap.set(key, target);
  }
  target.downloads = dedupeAndSortDownloads([...target.downloads, ...(entry.downloads || [])]);
  target.streams = dedupeAndSortStreams([...target.streams, ...(entry.streams || [])]);
  target.bestDownload = target.downloads[0] || null;
  target.bestStream = target.streams[0] || null;
}

function addS2StreamList(list, downloadOptions, streamOptions, se, ep, itemLang = "") {
  const seen = new Set();
  for (const st of list || []) {
    const u = String((st && st.url) || "").trim();
    if (!u || !isSafePublicUrl(u) || seen.has(u)) continue;
    seen.add(u);
    const q = st.quality || st.label || "HD";
    const lang = st.lang || st.language || itemLang || "";
    const isDownloadCdn = /fsl-cdn\.[^/]+\/d\//i.test(u) || /\/d\/[^/]+\.[A-Za-z0-9]{3,5}(\?|$)/.test(u);
    const isMkv = /\.mkv(\?|$)/i.test(u) || /\bmkv\b|matroska/i.test(String(st.type || st.format || "")) || isDownloadCdn;
    // "Auto" on MovieLinkBD is an HLS list dressed up as a picture (image/jpeg): it plays, but it is not a file to save.
    const hlsLike = /\.m3u8(\?|$)/i.test(u) || /hls|m3u8|mpegurl/i.test(String(st.type || st.format || "")) || /^auto$/i.test(String(q).trim());
    if (hlsLike && !isDownloadCdn) {
      streamOptions.push({ id: `s2_st_${se || 0}_${ep || 0}_${streamOptions.length}`, src: "s2", serverName: SERVER_NAMES.s2, label: q + " HLS Stream", type: "hls", quality: q, language: lang, url: u, season: se, episode: ep });
    } else {
      if (!isMkv) {
        streamOptions.push({ id: `s2_mp4_${se || 0}_${ep || 0}_${streamOptions.length}`, src: "s2", serverName: SERVER_NAMES.s2, label: q + " (MP4)", type: "mp4", quality: q, language: lang, url: u, season: se, episode: ep });
      }
      const fmt = isMkv ? "MKV" : "MP4";
      downloadOptions.push({ id: `s2_dl_${se || 0}_${ep || 0}_${downloadOptions.length}`, src: "s2", serverName: SERVER_NAMES.s2, label: `${q} ${fmt}`, quality: q, format: fmt, size: st.size || "", language: lang, url: u, verified: true, season: se, episode: ep });
    }
  }
}

async function resolveS2Worker(s2Path, d, epMap, seasonMap, downloadOptions, streamOptions, wantedSe = 1, onlyEp = 0) {
  const s2It = fromS2({ title: d.title, path: s2Path, poster: d.poster });
  let rawEps = (d.episodes || []).filter((e) => e && Number(e.episode) > 0);
  // A post for one season ("Dark (2017) S02 [Ep 01 Added]") often lists its episodes as season 1:
  // they belong to the season in the post's name.
  const postSe = seasonOf(d.title || "");
  const rawSes = new Set(rawEps.map((e) => Number(e.season) || 1));
  if (postSe > 1 && rawSes.size === 1 && !rawSes.has(postSe)) rawEps = rawEps.map((e) => ({ ...e, season: postSe }));
  const isS2Movie = s2Path.startsWith("/movie/") || (rawEps.length === 1 && /^movie$/i.test(String((rawEps[0] && rawEps[0].title) || "").trim()));
  if (isS2Movie || !rawEps.length || (d.streams || []).length > 0) {
    const qStreams = (isS2Movie || !rawEps.length) ? await within(s2Qualities(s2Path, 0, 0), 13000, []) : [];
    const mergedTop = isS2Movie ? [...(qStreams || []), ...(d.streams || []), ...((rawEps[0] && rawEps[0].streams) || [])] : [...(qStreams || []), ...(d.streams || [])];
    addS2StreamList(mergedTop, downloadOptions, streamOptions, undefined, undefined, s2It.lang);
  }
  if (!isS2Movie && rawEps.length) {
    for (const e of rawEps) {
      const se = Number(e.season) || 1;
      seasonMap.set(se, (seasonMap.get(se) || 0) + 1);
    }
    const seMatches = rawEps.filter((e) => (Number(e.season) || 1) === wantedSe);
    const pool = seMatches.length ? seMatches : rawEps;
    const picked = onlyEp > 0 ? pool.filter((e) => Number(e.episode) === onlyEp) : pool.slice().sort((a, b) => (Number(a.episode) || 0) - (Number(b.episode) || 0)).slice(0, 3);
    const targets = picked.length > 0 ? picked : (onlyEp > 0 ? [{ season: wantedSe, episode: onlyEp, title: "Episode " + onlyEp, streams: [] }] : []);
    await Promise.all(targets.map(async (ep) => {
      const seNum = Number(ep.season) || wantedSe, epNum = Number(ep.episode) || onlyEp || 1;
      const qStreams = await within(s2Qualities(s2Path, seNum, epNum), onlyEp > 0 ? 12000 : 10000, []);
      const combined = [];
      const seenU = new Set();
      for (const st of [...(qStreams || []), ...(ep.streams || [])]) {
        const u = String((st && st.url) || "").trim();
        if (!u || seenU.has(u)) continue;
        seenU.add(u);
        combined.push(st);
      }
      const epDls = [], epSts = [];
      addS2StreamList(combined, epDls, epSts, seNum, epNum, s2It.lang);
      if (epDls.length || epSts.length) {
        mergeEpGroup(epMap, { season: seNum, episode: epNum, title: ep.title || ("Episode " + epNum), streams: epSts, downloads: epDls });
      }
    }));
    // Every other episode is listed too; its videos and files come when it is opened (/u/episode).
    if (onlyEp <= 0) {
      for (const e of rawEps) {
        const seNum = Number(e.season) || 1, epNum = Number(e.episode) || 0;
        if (epNum > 0 && !epMap.has(seNum + ":" + epNum)) mergeEpGroup(epMap, { season: seNum, episode: epNum, title: e.title || ("Episode " + epNum), streams: [], downloads: [] });
      }
    }
  }
  return s2It;
}

// The names a title may carry on the other servers, and a test for "this hit is the same title".
// Exact names: the title's own name, the name the website sent and the one in its address
// ("om-operation-mole"). Part names ("Avengers" of "Avengers: Doomsday") only count when the year matches too.
function twinNames(item, nameHint, src, id) {
  // "O.M: Operation Mole Hindi Dubbed ORG" and "O M Operation Mole" are one film: language, dub and
  // release words are left out of the comparison.
  const EXTRA = /\b(?:(?:hindi|bangla|bengali|english|tamil|telugu|malayalam|kannada|korean|japanese|chinese|dual|multi)\s*(?:dubbed|dub|audio)|dubbed|dual audio|multi audio|org|uncut|web[\s-]?dl|webrip|hdtc|hdts|hdrip|bluray|\d{3,4}p|4k|full hd|hd)\b/gi;
  const tight = (k) => keyOf(String(k).replace(RELEASE_TAGS, " ").replace(EXTRA, " ")).replace(/\s+/g, "");
  const full = new Set(), part = new Set(), queries = [];
  const addFull = (n) => { const k = tight(noSeason(n)); if (k.length >= 2) full.add(k); };
  const addPart = (n) => { const k = tight(noSeason(n)); if (k.length >= 4) part.add(k); };
  const names = [item.name, cleanName(nameHint || "")].filter(Boolean);
  // A readable address: "om-operation-mole" or "movies/o-m-operation-mole" (not MovieBox's "…-smUtDaFJ5L4" ids).
  let slug = String(src === "s4" || src === "s5" ? id || "" : "").split("/").filter(Boolean).pop() || "";
  slug = /^[a-z0-9-]+$/.test(slug) && /[a-z]{2}/.test(slug) ? slug.replace(/-(s\d+(-\d+)?|\d{4})$/i, "").replace(/-/g, " ") : "";
  if (slug) names.push(slug);
  for (const n of names) {
    addFull(n);
    for (const bit of String(n).split(/\s*(?::|\s[-–|]\s)\s*/)) if (bit && bit !== n) addPart(bit);
  }
  for (const n of [noSeason(item.name), slug && noSeason(slug), cleanName(nameHint || "") && noSeason(cleanName(nameHint))]) {
    if (n && queries.length < 2 && !queries.some((q) => tight(q) === tight(n))) queries.push(n);
  }
  // The short head of a long name: "OM Chapter 1: Udhiram - The Blood Wood" and "O.M: Operation Mole" are
  // both "OM". It only counts with the same year and type, and is searched as a third try.
  const headOf = (n) => tight(String(noSeason(n) || "").split(/\s*(?::|\s[-–|]\s)\s*/)[0].replace(/\b(chapter|part|vol(ume)?)\s*\d+\b/gi, " "));
  const heads = new Set(names.map(headOf).filter((k) => k.length >= 2 && k.length <= 5));
  const headQ = String(noSeason(item.name || "")).split(/\s*(?::|\s[-–|]\s)\s*/)[0].replace(/\b(chapter|part|vol(ume)?)\s*\d+\b/gi, " ").replace(/\s+/g, " ").trim();
  // Short heads are searched with dots ("O.M"): the sites write the name that way, and "OM" finds other films.
  const headDot = /^[a-z]{2,4}$/i.test(headQ) ? headQ.toUpperCase().split("").join(".") : headQ;
  if (heads.has(tight(headQ)) && item.year && !queries.some((q) => tight(q) === tight(headQ))) queries.push(headDot);
  const same = (h) => {
    const k = tight(noSeason((h && (h.name || h.title)) || ""));
    if (!k) return false;
    if (full.has(k)) return true;
    const sameYear = !!item.year && !!h.year && String(h.year) === String(item.year);
    if (part.has(k) && sameYear) return true;
    const kindOk = !h.kind || !item.kind || (h.kind === "movie") === (item.kind === "movie");
    return sameYear && kindOk && heads.has(headOf(h.name || h.title || ""));
  };
  return { queries, same };
}

async function resolveUniversal(src, id, nameHint = "", yearHint = "", kindHint = "movie", noS1 = false) {
  const downloadOptions = [], s4PageDownloads = [], streamOptions = [], audioList = [];
  const episodeMap = new Map(), seasonMap = new Map();
  let item = { src, id, path: id, title: nameHint || id, name: cleanName(nameHint || id), year: yearHint, poster: "", kind: kindHint, lang: "", dub: false };
  let synopsis = "";

  if (src === "s1" && noS1) {
    // Websites: MovieBox gives only the name and story here; the videos come from the other servers.
    const m = await within(webMbDetail(new URLSearchParams({ path: id })), 12000);
    if (m && m.ok && m.item) {
      item = { ...item, title: m.item.title || item.title, name: m.item.name || item.name, year: m.item.year || item.year, kind: m.item.kind || item.kind, rating: m.item.rating || "" };
      synopsis = m.synopsis || "";
    }
  } else if (src === "s1") {
    const d = await within(s1Detail(id, seasonOf(nameHint) || 0), 14000);
    if (d) {
      item = d.item;
      synopsis = d.synopsis || "";
      audioList.push(...(d.dubLanguages || []));
      for (const s of d.seasons || []) if (Number(s.se) > 0) seasonMap.set(Number(s.se), Math.max(seasonMap.get(Number(s.se)) || 0, Number(s.maxEp) || 0));
      for (const f of d.files || []) {
        if (!isSafePublicUrl(f.url)) continue;
        const l = f.language || item.lang || "";
        downloadOptions.push({ id: `s1_dl_${downloadOptions.length}`, src: "s1", serverName: SERVER_NAMES.s1, quality: f.quality, format: f.format || "MP4", size: f.size || "", language: l, dub: f.dub, url: f.url, verified: true });
        streamOptions.push({ id: `s1_st_${streamOptions.length}`, src: "s1", serverName: SERVER_NAMES.s1, type: "mp4", quality: f.quality, language: l, url: f.url });
      }
      for (const ep of d.episodes || []) {
        mergeEpGroup(episodeMap, {
          season: ep.season,
          episode: ep.episode,
          title: ep.title,
          downloads: ep.files.filter((f) => isSafePublicUrl(f.url)).map((f, i) => ({ id: `s1_ep_dl_${ep.season}_${ep.episode}_${i}`, src: "s1", serverName: SERVER_NAMES.s1, quality: f.quality, format: f.format || "MP4", size: f.size || "", language: f.language || item.lang || "", dub: f.dub, url: f.url, verified: true, season: ep.season, episode: ep.episode })),
          streams: ep.files.filter((f) => isSafePublicUrl(f.url)).map((f, i) => ({ id: `s1_ep_st_${ep.season}_${ep.episode}_${i}`, src: "s1", serverName: SERVER_NAMES.s1, type: "mp4", quality: f.quality, language: f.language || item.lang || "", url: f.url, season: ep.season, episode: ep.episode })),
        });
      }
    }
  } else if (src === "s2") {
    const [d] = await Promise.all([
      within(s2Detail(id), 15000),
      !id.startsWith("/series/") ? within(s2Qualities(id, 0, 0), 13000, []) : Promise.resolve([]),
    ]);
    if (d) {
      item = await resolveS2Worker(id, d, episodeMap, seasonMap, downloadOptions, streamOptions, seasonOf(nameHint) || 1);
      synopsis = d.synopsis || "";
    }
  } else if (src === "s3") {
    const it = await within(s3Detail(id), 12000);
    if (it) {
      item = it;
      for (const f of it.files) if (isSafePublicUrl(f.url)) downloadOptions.push({ src: "s3", serverName: SERVER_NAMES.s3, quality: f.quality, format: "MP4", size: f.size, language: it.lang, url: f.url, verified: true });
    }
  } else if (src === "s4") {
    const d = await within(s4Detail(id), 12000);
    if (d && d.item) {
      item = fromS4(d.item);
      synopsis = d.synopsis || "";
      if (Array.isArray(d.audio)) audioList.push(...d.audio.filter(Boolean));
      for (const st of d.streams || []) {
        if (st.url && isSafePublicUrl(st.url)) streamOptions.push({ src: "s4", serverName: SERVER_NAMES.s4, type: st.type === "hls" ? "hls" : "embed", quality: st.quality || "HD", language: st.language || item.lang, url: st.url });
        if (st.download && isSafePublicUrl(st.download)) s4PageDownloads.push({ src: "s4", serverName: SERVER_NAMES.s4, quality: st.quality || "HD", format: "PAGE", size: st.size || "", language: st.language || item.lang, url: st.download });
      }
      for (const dl of d.downloads || []) {
        const u = dl.page_url || dl.url;
        if (u && isSafePublicUrl(u) && !s4PageDownloads.some((x) => x.url === u)) s4PageDownloads.push({ src: "s4", serverName: SERVER_NAMES.s4, quality: dl.quality || "HD", format: "PAGE", size: dl.size || "", language: dl.language || item.lang, url: u });
      }
      for (const ep of (d.episodes || []).slice(0, 24)) {
        const seNum = ep.season || 1, epNum = ep.episode || 1;
        seasonMap.set(seNum, Math.max(seasonMap.get(seNum) || 0, epNum));
        const raw = [...(ep.streams || [])];
        if (!raw.length && ep.player) raw.push({ url: ep.player, quality: "HD", type: "embed" });
        mergeEpGroup(episodeMap, {
          season: seNum,
          episode: epNum,
          title: ep.title || ("Episode " + epNum),
          streams: raw.filter((st) => st.url && isSafePublicUrl(st.url)).map((st, idx) => ({ id: `s4_ep_st_${seNum}_${epNum}_${idx}`, src: "s4", serverName: SERVER_NAMES.s4, type: st.type === "hls" ? "hls" : "embed", quality: st.quality || "HD", language: st.language || item.lang, url: st.url, season: seNum, episode: epNum })),
          downloads: raw.filter((st) => st.download && isSafePublicUrl(st.download)).map((st, idx) => ({ id: `s4_ep_dl_${seNum}_${epNum}_${idx}`, src: "s4", serverName: SERVER_NAMES.s4, quality: st.quality || "HD", format: "PAGE", size: st.size || "", language: st.language || item.lang, url: st.download, season: seNum, episode: epNum })),
        });
      }
    }
  } else if (src === "s5") {
    const d = await within(s5Detail(id), 14000);
    if (d) {
      item = d.item;
      synopsis = d.synopsis || "";
      for (const s of d.sources || []) {
        const u = String(s.url || "").trim();
        if (!isSafePublicUrl(u)) continue;
        const fmt = (s.t || (u.includes(".mkv") ? "MKV" : u.includes(".m3u8") ? "HLS" : "MP4")).toUpperCase();
        if (fmt === "HLS" || /\.m3u8(\?|$)/i.test(u)) streamOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, type: "hls", quality: s.q || "HD", language: item.lang, url: u });
        else {
          downloadOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, quality: s.q || "HD", format: fmt, size: "", language: item.lang, url: u, verified: true });
          if (fmt === "MP4") streamOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, type: "mp4", quality: s.q || "HD", language: item.lang, url: u });
        }
      }
      if (d.playerUrl && isSafePublicUrl(d.playerUrl) && !streamOptions.length) {
        streamOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, type: "embed", quality: "HD Embed", language: item.lang, url: d.playerUrl });
      }
    }
  } else if (src === "s6") {
    const d = await within(s6Detail(id), 14000);
    if (d) {
      item = fromS6(d);
      synopsis = stripTags(d.overview || "").slice(0, 650);
      if (Array.isArray(d.language)) audioList.push(...d.language.filter(Boolean));
      for (const sv of d.servers || []) {
        if (sv && sv.url && isSafePublicUrl(sv.url)) streamOptions.push({ src: "s6", serverName: SERVER_NAMES.s6, type: /\.m3u8(\?|$)/i.test(sv.url) ? "hls" : "embed", quality: "HD Embed", language: item.lang, url: sv.url });
      }
      const dlHits = await Promise.all(((d.downloadLinks || []).filter((dl) => dl && !dl.is_uploading && dl.url && isSafePublicUrl(dl.url)).slice(0, 8)).map(async (dl) => ({ dl, inst: await resolveS6InstantFile(dl.url) })));
      for (const { dl, inst } of dlHits) {
        const u = inst.directUrl || (inst.mirrors[0] && inst.mirrors[0].url) || inst.pageUrl || dl.url;
        if (u && isSafePublicUrl(u)) downloadOptions.push({ src: "s6", serverName: SERVER_NAMES.s6, quality: dl.quality || "HD", format: inst.directUrl ? "MKV" : "PAGE", size: dl.size || "", language: dl.language || item.lang, url: u, verified: !!inst.directUrl });
      }
    }
  } else if (src === "s7") {
    const d = await within(s7Detail(id), 14000);
    if (d) {
      item = d.item;
      synopsis = d.synopsis;
      const w = id[0], pid = id.slice(1);
      if (d.episodes.length) {
        // Episodes: the first ones get their videos now (the others when they are opened, by /u/episode).
        const firstEps = d.episodes.slice(0, 12);
        const players = await Promise.all(firstEps.map((e) => within(s7Player(w, pid, e.key), 12000)));
        d.episodes.forEach((e, i) => {
          seasonMap.set(e.season, Math.max(seasonMap.get(e.season) || 0, e.episode));
          const pl = players[i];
          const o = s7Options((pl && pl.sources) || [], [], item.lang);
          mergeEpGroup(episodeMap, { season: e.season, episode: e.episode, title: e.title, streams: o.streams, downloads: o.downloads.map((x) => ({ ...x, format: "PAGE", verified: false })) });
        });
      } else {
        const pl = await within(s7Player(w, pid, 0), 12000);
        const o = s7Options((pl && pl.sources) || [], d.sizes, item.lang);
        streamOptions.push(...o.streams);
        downloadOptions.push(...(await s7Real(o.downloads.length ? o.downloads : s7PageFiles(d))));
      }
    }
  } else if (src === "rt") {
    const o = await within(rtPost(id), 12000);
    if (o) {
      item = { src: "rt", id, path: id, title: o.title || id, name: cleanName(o.title || id), year: yearHint, poster: "", kind: kindHint, lang: "", dub: false };
      synopsis = o.description || "";
      for (const [single, , urlFn] of RT_PLAYERS) {
        if (o[single] && o[single] !== "null") streamOptions.push({ src: "rt", serverName: SERVER_NAMES.rt, type: "embed", quality: "Web Embed", url: urlFn(String(o[single])) });
      }
    }
  }

  // Twin fallback / download enrichment across every other server in parallel.
  // A title can carry another name on each server ("OM Chapter 1: Udhiram" here, "O.M: Operation Mole"
  // there), so each server is searched with up to two names and a hit is accepted on any of them.
  if (item.name) {
    const nm = twinNames(item, nameHint, src, id);
    const look = (fn) => Promise.all(nm.queries.map((q) => within(fn(q), 6000, []))).then((r) => r.flat());
    const [s1Hits, s3Hits, s2Hits, s5Hits, s6Hits, s7Hits] = await Promise.all([
      src !== "s1" && !noS1 ? look(s1Search) : Promise.resolve([]),
      src !== "s3" && item.kind === "movie" ? look(s3Search) : Promise.resolve([]),
      src !== "s2" ? look(s2Search) : Promise.resolve([]),
      src !== "s5" ? look(s5Search) : Promise.resolve([]),
      src !== "s6" ? look(s6Search) : Promise.resolve([]),
      src !== "s7" && item.kind === "movie" ? look(s7Search) : Promise.resolve([]),
    ]);
    // The other servers' files: at most 9 seconds, so a slow server never keeps the page waiting
    // (what came in by then is shown; the rest is there on the next visit).
    await within(Promise.all([
      (async () => {
        const s1Match = s1Hits.find(nm.same);
        if (!s1Match) return;
        const s1d = await within(s1Detail(s1Match.path, seasonOf(item.title) || 0), 9000);
        if (!s1d) return;
        if (!item.poster && s1d.item.poster) item.poster = s1d.item.poster;
        audioList.push(...(s1d.dubLanguages || []));
        for (const s of s1d.seasons || []) if (Number(s.se) > 0) seasonMap.set(Number(s.se), Math.max(seasonMap.get(Number(s.se)) || 0, Number(s.maxEp) || 0));
        for (const f of s1d.files || []) {
          if (!isSafePublicUrl(f.url)) continue;
          const l = f.language || s1d.item.lang || "";
          downloadOptions.push({ id: `s1_t_dl_${downloadOptions.length}`, src: "s1", serverName: SERVER_NAMES.s1, quality: f.quality, format: f.format || "MP4", size: f.size || "", language: l, dub: f.dub, url: f.url, verified: true });
          streamOptions.push({ id: `s1_t_st_${streamOptions.length}`, src: "s1", serverName: SERVER_NAMES.s1, type: "mp4", quality: f.quality, language: l, url: f.url });
        }
        for (const ep of s1d.episodes || []) {
          mergeEpGroup(episodeMap, {
            season: ep.season,
            episode: ep.episode,
            title: ep.title,
            downloads: ep.files.filter((f) => isSafePublicUrl(f.url)).map((f, i) => ({ id: `s1_t_ep_dl_${ep.season}_${ep.episode}_${i}`, src: "s1", serverName: SERVER_NAMES.s1, quality: f.quality, format: f.format || "MP4", size: f.size || "", language: f.language || s1d.item.lang || "", dub: f.dub, url: f.url, verified: true, season: ep.season, episode: ep.episode })),
            streams: ep.files.filter((f) => isSafePublicUrl(f.url)).map((f, i) => ({ id: `s1_t_ep_st_${ep.season}_${ep.episode}_${i}`, src: "s1", serverName: SERVER_NAMES.s1, type: "mp4", quality: f.quality, language: f.language || s1d.item.lang || "", url: f.url, season: ep.season, episode: ep.episode })),
          });
        }
      })(),
      (async () => {
        const s3Match = s3Hits.find(nm.same);
        if (s3Match) for (const f of s3Match.files) if (isSafePublicUrl(f.url)) downloadOptions.push({ src: "s3", serverName: SERVER_NAMES.s3, quality: f.quality, format: "MP4", size: f.size, language: s3Match.lang, url: f.url, verified: true });
      })(),
      (async () => {
        const s2Match = s2Hits.find(nm.same);
        if (!s2Match) return;
        const s2d = await within(s2Detail(s2Match.path), 9000);
        if (s2d) await resolveS2Worker(s2Match.path, s2d, episodeMap, seasonMap, downloadOptions, streamOptions, seasonOf(item.title) || 1);
      })(),
      (async () => {
        const s5Match = s5Hits.find(nm.same);
        if (!s5Match) return;
        const s5d = await within(s5Detail(s5Match.path), 9000);
        if (!s5d) return;
        for (const s of s5d.sources || []) {
          const u = String(s.url || "").trim();
          if (!isSafePublicUrl(u)) continue;
          const fmt = (s.t || (u.includes(".mkv") ? "MKV" : u.includes(".m3u8") ? "HLS" : "MP4")).toUpperCase();
          if (fmt === "HLS" || /\.m3u8(\?|$)/i.test(u)) streamOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, type: "hls", quality: s.q || "HD", language: s5d.item.lang, url: u });
          else downloadOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, quality: s.q || "HD", format: fmt, size: "", language: s5d.item.lang, url: u, verified: true });
        }
        if (s5d.playerUrl && isSafePublicUrl(s5d.playerUrl)) streamOptions.push({ src: "s5", serverName: SERVER_NAMES.s5, type: "embed", quality: "HD Embed", language: s5d.item.lang, url: s5d.playerUrl });
      })(),
      (async () => {
        const s6Match = s6Hits.find(nm.same);
        if (!s6Match) return;
        const s6d = await within(s6Detail(s6Match.id), 9000);
        if (!s6d) return;
        for (const sv of s6d.servers || []) if (sv && sv.url && isSafePublicUrl(sv.url)) streamOptions.push({ src: "s6", serverName: SERVER_NAMES.s6, type: /\.m3u8(\?|$)/i.test(sv.url) ? "hls" : "embed", quality: "HD Embed", url: sv.url });
        const dlHits = await Promise.all(((s6d.downloadLinks || []).filter((dl) => dl && !dl.is_uploading && dl.url && isSafePublicUrl(dl.url)).slice(0, 6)).map(async (dl) => ({ dl, inst: await resolveS6InstantFile(dl.url) })));
        for (const { dl, inst } of dlHits) {
          const u = inst.directUrl || (inst.mirrors[0] && inst.mirrors[0].url) || inst.pageUrl || dl.url;
          if (u && isSafePublicUrl(u)) downloadOptions.push({ src: "s6", serverName: SERVER_NAMES.s6, quality: dl.quality || "HD", format: inst.directUrl ? "MKV" : "PAGE", size: dl.size || "", language: dl.language || "", url: u, verified: !!inst.directUrl });
        }
      })(),
      (async () => {
        // Cinedor 7: the same film (movies only; its series are season packs with their own episode keys).
        const m7 = s7Hits.find((h) => h.kind === "movie" && nm.same(h) && (!item.year || !h.year || h.year === item.year));
        if (!m7) return;
        const pl = await within(s7Player(m7.id[0], m7.id.slice(1), 0), 9000);
        const o = s7Options((pl && pl.sources) || [], [], m7.lang || item.lang);
        streamOptions.push(...o.streams);
        downloadOptions.push(...o.downloads.map((x) => ({ ...x, format: "PAGE", verified: false })));
      })(),
    ]), 9000, null);
  }

  const episodes = [...episodeMap.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
  for (const ep of episodes) seasonMap.set(ep.season, Math.max(seasonMap.get(ep.season) || 0, ep.episode));
  const seasons = [...seasonMap.entries()].filter(([se]) => se > 0).sort((a, b) => a[0] - b[0]).map(([season, episodeCount]) => ({ season, episodeCount }));

  const hasDirectFiles = downloadOptions.some((d) => d.format !== "PAGE") || episodes.some((e) => e.downloads.some((d) => d.format !== "PAGE"));
  if (!hasDirectFiles && s4PageDownloads.length > 0) downloadOptions.push(...s4PageDownloads);

  const rankedDownloads = dedupeAndSortDownloads(downloadOptions);
  const rankedStreams = dedupeAndSortStreams(streamOptions);

  const allDls = [...rankedDownloads, ...episodes.flatMap((e) => e.downloads)];
  const allSts = [...rankedStreams, ...episodes.flatMap((e) => e.streams)];

  const topDl = rankedDownloads[0] || null;
  const epDl = (episodes[0] && (episodes[0].bestDownload || episodes[0].downloads?.[0])) || null;
  const bestDownload = topDl && epDl ? (dedupeAndSortDownloads([topDl, epDl])[0] || topDl) : (topDl || epDl);

  const topSt = rankedStreams[0] || null;
  const epSt = (episodes[0] && (episodes[0].bestStream || episodes[0].streams?.[0])) || null;
  const bestStream = topSt && epSt ? (dedupeAndSortStreams([topSt, epSt])[0] || topSt) : (topSt || epSt);

  return {
    ok: true,
    item,
    synopsis,
    qualities: [...new Set([...allDls.map((d) => d.quality), ...allSts.map((s) => s.quality)].filter(Boolean))].sort((a, b) => parseResNum(b) - parseResNum(a)),
    languages: [...new Set([item.lang, ...audioList, ...allDls.map((d) => d.language), ...allSts.map((s) => s.language)].filter(Boolean))],
    bestDownload,
    bestStream,
    downloadOptions: rankedDownloads,
    streamOptions: rankedStreams,
    episodes,
    seasons: seasons.length > 0 ? seasons : undefined,
  };
}

async function resolveUniversalEpisodeWorker(src, id, se, ep, nameHint = "", noS1 = false) {
  const seNum = Math.max(1, Number(se) || 1), epNum = Math.max(1, Number(ep) || 1);
  if (src === "s7") {
    const d = await within(s7Detail(id), 14000);
    const e = d && (d.episodes.find((x) => x.season === seNum && x.episode === epNum) || (d.episodes.length ? null : { key: 0, season: seNum, episode: epNum, title: "Episode " + epNum }));
    const pl = e ? await within(s7Player(id[0], id.slice(1), e.key), 12000) : null;
    const o = s7Options((pl && pl.sources) || [], [], (d && d.item.lang) || "");
    const streams = dedupeAndSortStreams(o.streams), downloads = dedupeAndSortDownloads(await s7Real(o.downloads));
    return { ok: true, episode: { season: seNum, episode: epNum, title: (e && e.title) || `Season ${seNum} Episode ${epNum}`, bestDownload: downloads[0] || null, bestStream: streams[0] || null, streams, downloads } };
  }
  const baseName = nameHint || cleanName(id.replace(/-[A-Za-z0-9]{8,}$/, "").replace(/[-_]+/g, " ").trim());
  const epMap = new Map();
  const [s1Hits, s2Hits] = await Promise.all([
    src !== "s1" && !noS1 && baseName ? within(s1Search(noSeason(baseName)), 7000, []) : Promise.resolve([]),
    // Server 2 has one post per season: for another season than this post's, its own post is looked up.
    baseName && (src !== "s2" || (seasonOf(nameHint) || 1) !== seNum) ? within(s2Search(noSeason(baseName)), 7000, []) : Promise.resolve([]),
  ]);
  const wantKey = keyOf(noSeason(baseName));
  const s1Id = noS1 ? "" : src === "s1" ? id : ((s1Hits.find((h) => keyOf(noSeason(h.name)) === wantKey) || {}).path || "");
  const s2Same = s2Hits.filter((h) => keyOf(noSeason(h.name)) === wantKey);
  const s2SeMatch = s2Same.find((h) => (seasonOf(h.title) || 1) === seNum) || s2Same[0];
  const s2Id = src === "s2" && (seasonOf(nameHint) || 1) === seNum ? id : ((s2Same.find((h) => (seasonOf(h.title) || 1) === seNum) || {}).path || (src === "s2" ? id : (s2SeMatch && s2SeMatch.path) || ""));
  await Promise.all([
    s1Id ? (async () => {
      const d = await within(s1Detail(s1Id, seNum, epNum), 10000);
      const match = d && d.episodes && (d.episodes.find((e) => e.season === seNum && e.episode === epNum) || d.episodes[0]);
      if (d && match) {
        mergeEpGroup(epMap, {
          season: seNum,
          episode: epNum,
          title: match.title,
          downloads: match.files.filter((f) => isSafePublicUrl(f.url)).map((f, i) => ({ id: `s1_od_dl_${seNum}_${epNum}_${i}`, src: "s1", serverName: SERVER_NAMES.s1, quality: f.quality, format: f.format || "MP4", size: f.size || "", language: f.language || d.item.lang || "", dub: f.dub, url: f.url, verified: true, season: seNum, episode: epNum })),
          streams: match.files.filter((f) => isSafePublicUrl(f.url)).map((f, i) => ({ id: `s1_od_st_${seNum}_${epNum}_${i}`, src: "s1", serverName: SERVER_NAMES.s1, type: "mp4", quality: f.quality, language: f.language || d.item.lang || "", url: f.url, season: seNum, episode: epNum })),
        });
      }
    })() : Promise.resolve(),
    s2Id ? (async () => {
      const d = await within(s2Detail(s2Id), 9000);
      if (d) await resolveS2Worker(s2Id, d, epMap, new Map(), [], [], seNum, epNum);
    })() : Promise.resolve(),
  ]);
  // Nothing found that way (Cinedor 4, 5, 6 series): the episode as the title's own server lists it.
  const gotEp = epMap.get(seNum + ":" + epNum);
  if ((!gotEp || !((gotEp.streams || []).length || (gotEp.downloads || []).length)) && src !== "s1" && src !== "s2") {
    const full = await within(resolveUniversal(src, id, nameHint, "", "series", noS1), 20000).catch(() => null);
    const e = full && (full.episodes || []).find((x) => Number(x.season || 1) === seNum && Number(x.episode) === epNum);
    if (e && ((e.streams || []).length || (e.downloads || []).length)) {
      const streams = e.streams || [], downloads = e.downloads || [];
      return { ok: true, episode: { ...e, season: seNum, episode: epNum, title: e.title || `Season ${seNum} Episode ${epNum}`, streams, downloads, bestStream: streams[0] || null, bestDownload: downloads[0] || null } };
    }
  }
  return { ok: true, episode: epMap.get(seNum + ":" + epNum) || { season: seNum, episode: epNum, title: `Season ${seNum} Episode ${epNum}`, bestDownload: null, bestStream: null, streams: [], downloads: [] } };
}

function interleave(...lists) {
  const out = [];
  const max = Math.max(0, ...lists.map((l) => (l || []).length));
  for (let i = 0; i < max; i++) for (const l of lists) if (l && i < l.length) out.push(l[i]);
  return out;
}

// One card per title: same name and season, and the same year (a missing year matches any year).
function merge(...lists) {
  const groups = [];
  const byName = new Map();
  for (const list of lists) for (const it of list || []) {
    const nk = nameKey(it);
    const y = String(it.year || "");
    const same = byName.get(nk) || [];
    const g = same.find((x) => !x.year || !y || String(x.year) === y);
    if (!g) {
      const fresh = { ...it, also: [] };
      groups.push(fresh);
      same.push(fresh);
      byName.set(nk, same);
    } else {
      g.also.push({ src: it.src, id: it.id, path: it.path });
      if (!g.year && y) g.year = y;
      if (!g.poster && it.poster) g.poster = it.poster;
    }
  }
  return groups;
}

const TTL = { "/home": 900, "/list": 900, "/search": 600, "/detail": 1200, "/play": 600, "/tv": 3600 };
const num = (v, d, max) => Math.min(max, Math.max(1, parseInt(v, 10) || d));
const ROUTES = {
  async "/home"(q) {
    const f = q.get("src") || "";
    const [s1, a, s5, s6, b, c, s7] = await Promise.all([
      (!f || f === "s1") && q.get("nos1") !== "1" ? within(s1Home(), 9000, []) : Promise.resolve([]),
      !f || f === "s2" ? s2Home() : Promise.resolve([]),
      !f || f === "s5" ? s5List("/movies/", 1) : Promise.resolve({ items: [] }),
      !f || f === "s6" ? s6List("/api/movies", 1) : Promise.resolve({ items: [] }),
      !f || f === "s4" ? s4List("/home", 1) : Promise.resolve({ items: [] }),
      !f || f === "s3" ? within(bdFetch("per_page=16&_fields=id,slug,title,date,categories,content").then((r) => (r || []).map(bdRead).filter(Boolean)), 8000, []) : Promise.resolve([]),
      !f || f === "s7" ? within(s7List("new", 1), 12000, { items: [] }) : Promise.resolve({ items: [] }),
    ]);
    return { ok: true, sections: [{ id: "new", title: "Latest Updates", items: merge(interleave(a, s1, s5.items, s6.items, b.items, c, s7.items)).slice(0, 56) }] };
  },
  async "/list"(q) {
    const f = q.get("src") || "";
    const cat = String(q.get("cat") || "new");
    const page = num(q.get("page"), 1, 5000);
    const [s1, a, s5, s6, b, s7] = await Promise.all([
      (!f || f === "s1") && q.get("nos1") !== "1" ? within(s1List(cat, page), 9000, { items: [] }) : Promise.resolve({ items: [] }),
      !f || f === "s2" ? s2List(page) : Promise.resolve({ items: [] }),
      !f || f === "s5" ? s5List("/movies/", page) : Promise.resolve({ items: [] }),
      !f || f === "s6" ? s6List("/api/movies", page) : Promise.resolve({ items: [] }),
      !f || f === "s4" ? s4List("/home", page) : Promise.resolve({ items: [] }),
      !f || f === "s7" ? within(s7List(cat, page), 12000, { items: [] }) : Promise.resolve({ items: [] }),
    ]);
    return { ok: true, cat, page, items: merge(interleave(a.items, s1.items, s5.items, s6.items, b.items, s7.items)) };
  },
  async "/search"(q) {
    const f = q.get("src") || "";
    const text = String(q.get("q") || "").trim().slice(0, 80);
    if (text.length < 2) return { ok: true, q: text, items: [] };
    const [s1Hits, a, s5Hits, s6Hits, b, d, s7Hits] = await Promise.all([
      (!f || f === "s1") && q.get("nos1") !== "1" ? within(s1Search(text), 9000, []) : Promise.resolve([]),
      !f || f === "s2" ? s2Search(text) : Promise.resolve([]),
      !f || f === "s5" ? s5Search(text) : Promise.resolve([]),
      !f || f === "s6" ? s6Search(text) : Promise.resolve([]),
      !f || f === "s4" ? s4Search(text) : Promise.resolve([]),
      !f || f === "s3" ? within(s3Search(text), 8000, []) : Promise.resolve([]),
      !f || f === "s7" ? within(s7Search(text), 10000, []) : Promise.resolve([]),
    ]);
    return { ok: true, q: text, items: merge(interleave(a, s1Hits, s5Hits, s6Hits, b, d, s7Hits)) };
  },
  async "/detail"(q) {
    const src = String(q.get("src") || ""), id = String(q.get("id") || "");
    if (!id) return { ok: false, error: "id is needed" };
    if (src === "s1") {
      const d = await within(s1Detail(id), 14000);
      if (!d) return { ok: false, error: "Not found" };
      return { ok: true, src, id, item: d.item, synopsis: d.synopsis || "", subtitles: d.subtitles || [], play: { type: "file", streams: d.files, episodes: d.episodes }, download: { type: "file", files: d.files } };
    }
    if (src === "s2") {
      const d = await within(s2Detail(id), 18000);
      if (!d) return { ok: false, error: "Not found" };
      return { ok: true, src, item: fromS2({ title: d.title, path: id, poster: d.poster }), synopsis: d.synopsis || "", play: { type: "file", streams: d.streams || [], episodes: d.episodes || [], more: "/play?id=" + enc(id) }, download: { type: "file" } };
    }
    if (src === "s3") {
      const it = await within(s3Detail(id), 12000);
      if (!it) return { ok: false, error: "Not found" };
      return { ok: true, src, item: it, download: { type: "file", files: it.files } };
    }
    if (src === "s4") {
      const d = await within(s4Detail(id), 15000);
      if (!d || !d.item) return { ok: false, error: "Not found" };
      return { ok: true, src, item: fromS4(d.item), synopsis: d.synopsis || "", play: { type: "app", provider: "movienestbd", path: id } };
    }
    if (src === "s5") {
      const d = await within(s5Detail(id), 14000);
      if (!d) return { ok: false, error: "Not found" };
      return { ok: true, src, item: d.item, synopsis: d.synopsis || "", play: { type: "embed", url: d.playerUrl, streams: d.sources }, download: { type: "file", files: d.sources } };
    }
    if (src === "s6") {
      const d = await within(s6Detail(id), 14000);
      if (!d) return { ok: false, error: "Not found" };
      const files = await Promise.all(((d.downloadLinks || []).filter((dl) => dl && !dl.is_uploading && dl.url && isSafePublicUrl(dl.url)).slice(0, 8)).map(async (dl) => {
        const inst = await resolveS6InstantFile(dl.url);
        return { quality: dl.quality || "HD", size: dl.size || "", format: inst.directUrl ? "MKV" : "PAGE", url: inst.directUrl || (inst.mirrors[0] && inst.mirrors[0].url) || inst.pageUrl || dl.url };
      }));
      return { ok: true, src, item: fromS6(d), synopsis: stripTags(d.overview || "").slice(0, 650), play: { type: "embed", streams: d.servers || [] }, download: { type: "file", files } };
    }
    if (src === "s7") {
      const d = await within(s7Detail(id), 14000);
      if (!d) return { ok: false, error: "Not found" };
      const w = id[0], pid = id.slice(1);
      if (d.episodes.length) return { ok: true, src, item: d.item, synopsis: d.synopsis, play: { type: "hls", episodes: d.episodes.map((e) => ({ season: e.season, episode: e.episode, title: e.title })) }, download: { type: "file" } };
      const pl = await within(s7Player(w, pid, 0), 12000);
      const o = s7Options((pl && pl.sources) || [], d.sizes, d.item.lang);
      return { ok: true, src, item: d.item, synopsis: d.synopsis, play: { type: "hls", streams: o.streams }, download: { type: "file", files: await s7Real(o.downloads.length ? o.downloads : s7PageFiles(d)) } };
    }
    if (src === "rt") {
      const o = await within(rtPost(id), 12000);
      if (!o) return { ok: false, error: "Not found" };
      return { ok: true, src, item: { src: "rt", id, path: id, title: o.title || id }, play: { type: "embed", links: [] } };
    }
    return { ok: false, error: "src must be s1, s2, s3, s4, s5, s6, s7 or rt" };
  },
  async "/tv"() {
    if (off("tv")) return { ok: true, count: 0, channels: [], off: true };
    const parseM3u = (txt, group) => {
      const out = []; let cur = null;
      for (const l0 of String(txt || "").split(/\r?\n/)) {
        const l = l0.trim();
        if (l.startsWith("#EXTINF")) cur = { name: l.slice(l.lastIndexOf(",") + 1).trim(), logo: (l.match(/tvg-logo="([^"]*)"/) || [])[1] || "", group };
        else if (l && !l.startsWith("#") && cur) { cur.url = l; out.push(cur); cur = null; }
      }
      return out;
    };
    const [m3us, mhHtml] = await Promise.all([
      Promise.all([["tv_channels.m3u", "Bangladesh"], ["tv_bdxi.m3u", "More Channels"], ["tv_more.m3u", "International"]].map(async ([f, g]) => parseM3u(await getText(E.TV_BASE + f, 8000), g))),
      within(getText("https://livetv.moviehubbd.com/", 8000), 8500, ""),
    ]);
    const mh = [];
    if (mhHtml) {
      const lf = flight(mhHtml);
      for (const m of lf.matchAll(/"name":"([^"]+)","logo":"([^"]*)","category":"([^"]*)","streams":\[([^\]]+)\]/g)) {
        const um = m[4].match(/"url":"(https:[^"]+\.m3u8[^"]*)"/i);
        if (um && isSafePublicUrl(um[1])) mh.push({ name: unEntity(m[1]).trim(), logo: isSafePublicUrl(m[2]) ? m[2] : "", group: m[3] || "MovieHubBD Live", url: um[1] });
      }
    }
    const list = [].concat(...m3us, mh);
    return { ok: true, count: list.length, channels: list };
  },
  async "/play"(q) {
    const id = String(q.get("id") || "");
    const se = num(q.get("season"), 1, 99), ep = q.get("ep") ? num(q.get("ep"), 1, 9999) : 0;
    return { ok: true, id, season: ep ? se : 0, ep, streams: await within(s2Qualities(id, se, ep), 15000, []) };
  },
  async "/u/resolve"(q) {
    return resolveUniversal(String(q.get("src") || ""), String(q.get("id") || ""), String(q.get("name") || ""), String(q.get("year") || ""), String(q.get("kind") || "movie"), q.get("nos1") === "1");
  },
  async "/u/episode"(q) {
    return resolveUniversalEpisodeWorker(String(q.get("src") || ""), String(q.get("id") || ""), q.get("se"), q.get("ep"), String(q.get("name") || ""), q.get("nos1") === "1");
  },
  async "/u/servers"() {
    if (!DB) return { ok: true, servers: [] };
    await schema();
    const { results } = await DB.prepare("SELECT * FROM server_records ORDER BY id ASC").all();
    return { ok: true, servers: results || [] };
  },
};

const RAW = {
  s2: { base: () => [E.S2_URL], ok: /^\/(home|list|search|detail|qualities)$/ },
  s4: { base: () => [E.S4_URL], ok: /^\/(home|list|search|detail|all|show)$/ },
};
async function raw(route, url, cors) {
  const m = route.match(/^\/raw\/(s2|s4)(\/.*)?$/);
  const src = m && m[1], path = (m && m[2]) || "/";
  if (!src || !RAW[src] || !RAW[src].ok.test(path)) return json({ ok: false, error: "Not allowed" }, 404, cors);
  const res = await fetch(RAW[src].base()[0] + path + url.search, { headers: UA });
  return new Response(await res.text(), { status: res.status, headers: { "Content-Type": res.headers.get("Content-Type") || "application/json", ...cors } });
}

// ====================================================================================
// Admin control panel (/admin): password login, API keys, live requests, servers,
// download links, app config and settings. Needs the ADMIN_PASSWORD secret and the D1 binding "DB".
// ====================================================================================
const adminTries = new Map();
function adminPage(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: https: http:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
const aj = (body, status = 200, extra) => json(body, status, { "Cache-Control": "no-store", ...(extra || {}) });
async function adminSessionOk(request) {
  const c = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)cd_admin=([^;]+)/);
  if (!c) return false;
  const [exp, sig] = decodeURIComponent(c[1]).split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sameText(await hmac("admin:" + E.ADMIN_PASSWORD, exp), sig);
}
function adminSetupPage() {
  return "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Cinedor API setup</title>" +
    "<body style='margin:0;background:#0b0b0d;color:#f2f2f3;font:16px/1.5 system-ui,sans-serif;padding:24px'>" +
    "<div style='max-width:520px;margin:auto;background:#17171b;border-radius:16px;padding:24px'><h1 style='font-size:20px;margin:0 0 8px'>One step left</h1>" +
    "<p style='color:#a3a3ab'>Add a password for this control panel in Cloudflare:</p><ol style='padding-left:20px'>" +
    "<li>This Worker &rarr; <b>Settings</b> &rarr; <b>Variables and Secrets</b> &rarr; <b>Add</b></li>" +
    "<li>Type: <b>Secret</b>, Name: <b>ADMIN_PASSWORD</b>, Value: your password</li><li><b>Deploy</b>, then open this page again.</li></ol></div></body>";
}

async function admin(request, url, route) {
  if (!E.ADMIN_PASSWORD) return adminPage(adminSetupPage());
  if ((route === "/admin" || route === "/admin/") && request.method === "GET") return adminPage(ADMIN_HTML);

  const ip = request.headers.get("CF-Connecting-IP") || "0";
  if (route === "/admin/login" && request.method === "POST") {
    const t = adminTries.get(ip) || { n: 0, at: Date.now() };
    if (Date.now() - t.at > 15 * 60000) { t.n = 0; t.at = Date.now(); }
    if (t.n >= 8) return aj({ ok: false, error: "Too many wrong tries. Wait 15 minutes." }, 429);
    let body = {};
    try { body = await request.json(); } catch (e) {}
    if (!sameText(String(body.password || ""), String(E.ADMIN_PASSWORD))) {
      t.n++; adminTries.set(ip, t);
      if (adminTries.size > 5000) adminTries.clear();
      return aj({ ok: false, error: "Wrong password" }, 401);
    }
    adminTries.delete(ip);
    const exp = String(Date.now() + 7 * 864e5);
    const cookie = "cd_admin=" + enc(exp + "." + (await hmac("admin:" + E.ADMIN_PASSWORD, exp))) + "; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=604800";
    return aj({ ok: true }, 200, { "Set-Cookie": cookie });
  }
  if (route === "/admin/logout" && request.method === "POST") {
    return aj({ ok: true }, 200, { "Set-Cookie": "cd_admin=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0" });
  }
  if (!route.startsWith("/admin/api/")) return aj({ ok: false, error: "Not found" }, 404);
  if (request.headers.get("X-Admin") !== "1" || !(await adminSessionOk(request))) return aj({ ok: false, error: "login" }, 401);
  if (!DB) return aj({ ok: false, needDb: true, error: "No database. Add the D1 binding named DB." }, 200);
  await schema();
  await loadSettings(true);
  let body = {};
  if (request.method === "POST") { try { body = await request.json(); } catch (e) {} }
  const name = route.slice("/admin/api/".length);
  try {
    const fn = Object.prototype.hasOwnProperty.call(ADMIN_API, name) ? ADMIN_API[name] : null;
    if (!fn) return aj({ ok: false, error: "Not found" }, 404);
    return aj(await fn(body, url.searchParams, url));
  } catch (e) {
    return aj({ ok: false, error: String((e && e.message) || e) }, 500);
  }
}

async function bumpVersion() {
  await DB.prepare("INSERT INTO settings (k, v) VALUES ('ver', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(String(Date.now())).run();
}
const cleanOrigins = (v) => String(v || "").split(/[\s,]+/).map((x) => x.trim().replace(/\/+$/, "")).filter((x) => /^https?:\/\/[^/]+$/.test(x)).slice(0, 20).join(",");
const keyView = (k, use) => ({
  id: k.id, key: k.key, name: k.name, created: k.created, expires: k.expires || 0, enabled: !!k.enabled,
  origins: k.origins || "", rate: k.rate || 0,
  today: (use[k.id] && use[k.id].today) || 0, total: (use[k.id] && use[k.id].total) || 0, last: (use[k.id] && use[k.id].last) || 0,
  state: !k.enabled ? "off" : k.expires && k.expires < Date.now() ? "expired" : "active",
});
// For the admin Catalog: a player address for each stream and a working address for each file.
async function adminPlayable(payload, origin) {
  const title = String((payload.item && (payload.item.name || payload.item.title)) || "");
  const tagOf = (e) => (e && e.season && e.episode ? " S" + String(e.season).padStart(2, "0") + "E" + String(e.episode).padStart(2, "0") : "");
  const addSt = (st, tag) => {
    if (!st || !st.url) return st;
    if ((st.type === "mp4" || st.type === "hls") && st.proxyUrl) {
      return { ...st, playUrl: origin + "/watch?url=" + enc(st.proxyUrl) + "&type=" + st.type + "&src=" + enc(st.src || "") + "&title=" + enc(title + tag) };
    }
    return { ...st, playUrl: isSafePublicUrl(st.url) ? st.url : "" };
  };
  const addDl = async (d, e) => {
    if (!d || !d.url || !isSafePublicUrl(d.url)) return d;
    const fmt = String(d.format || "").toUpperCase();
    // Source pages, and unchecked S4/S6 file pages, open as they are.
    if (fmt === "PAGE" || /\.m3u8(\?|$)/i.test(d.url) || ((d.src === "s4" || d.src === "s6") && !d.verified && !/\.(mp4|mkv|webm)(\?|$)/i.test(d.url))) return { ...d, openUrl: d.url };
    // Video files: the download is saved as "Cinedor - Title S01E02 (1080p).mp4", and Play opens the Cinedor player.
    const ext = fmt === "MKV" || /\.mkv(\?|$)/i.test(d.url) ? "mkv" : fmt === "WEBM" ? "webm" : "mp4";
    const named = "&title=" + enc(title) + (d.quality ? "&q=" + enc(String(d.quality)) : "") + "&fmt=" + ext +
      (e && e.season ? "&se=" + enc(String(e.season)) : "") + (e && e.episode ? "&ep=" + enc(String(e.episode)) : "");
    const openUrl = (await buildSignedWorkerStreamUrl(origin, String(d.url), String(d.src || ""), true)) + named;
    const playUrl = origin + "/watch?url=" + enc(await buildSignedWorkerStreamUrl(origin, String(d.url), String(d.src || ""), false)) + "&type=mp4&src=" + enc(d.src || "") + "&title=" + enc(title + tagOf(e));
    return { ...d, openUrl, playUrl };
  };
  const out = { ...payload };
  if (Array.isArray(out.streamOptions)) out.streamOptions = out.streamOptions.map((x) => addSt(x, ""));
  if (Array.isArray(out.downloadOptions)) out.downloadOptions = await Promise.all(out.downloadOptions.map((d) => addDl(d, null)));
  if (Array.isArray(out.episodes)) out.episodes = await Promise.all(out.episodes.map(async (e) => ({ ...e, streams: (e.streams || []).map((x) => addSt(x, tagOf(e))), downloads: await Promise.all((e.downloads || []).map((d) => addDl(d, e))) })));
  if (out.episode) out.episode = { ...out.episode, streams: (out.episode.streams || []).map((x) => addSt(x, tagOf(out.episode))), downloads: await Promise.all((out.episode.downloads || []).map((d) => addDl(d, out.episode))) };
  return out;
}

// Fields of /config that the API works out itself: never stored from the editor.
const CONFIG_COMPUTED = ["endpoints", "requireApiKey", "updatedAt", "schemaVersion"];

const ADMIN_API = {
  async overview() {
    const now = Date.now();
    const today = dayOf(now);
    // The log keeps 3 days.
    await DB.prepare("DELETE FROM logs WHERE at < ?").bind(now - 3 * 864e5).run();
    const days = Array.from({ length: 14 }, (_, i) => dayOf(now - (13 - i) * 864e5));
    const [d, k, routes, countries, last, lk, dsAll, dsToday, dsDays, errs] = await DB.batch([
      DB.prepare("SELECT day, SUM(n) AS n, SUM(err) AS err FROM daily WHERE day >= ? GROUP BY day").bind(days[0]),
      DB.prepare("SELECT enabled, expires FROM keys"),
      DB.prepare("SELECT route, COUNT(*) AS n FROM logs WHERE at >= ? GROUP BY route ORDER BY n DESC LIMIT 10").bind(now - 864e5),
      DB.prepare("SELECT country, COUNT(*) AS n FROM logs WHERE at >= ? AND country != '' GROUP BY country ORDER BY n DESC LIMIT 8").bind(now - 864e5),
      DB.prepare("SELECT COUNT(*) AS n, AVG(ms) AS ms FROM logs WHERE at >= ?").bind(now - 3600000),
      DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'active' AND (expires_at = 0 OR expires_at >= ?) THEN 1 ELSE 0 END) AS active FROM link_tokens").bind(now),
      DB.prepare("SELECT COALESCE(SUM(clicks), 0) AS n FROM download_stats"),
      DB.prepare("SELECT COALESCE(SUM(clicks), 0) AS n FROM download_stats WHERE day = ?").bind(today),
      DB.prepare("SELECT day, SUM(clicks) AS n FROM download_stats WHERE day >= ? GROUP BY day").bind(days[0]),
      DB.prepare("SELECT COUNT(*) AS n FROM error_logs WHERE at >= ?").bind(now - 864e5),
    ]);
    const byDay = Object.fromEntries((d.results || []).map((r) => [r.day, r]));
    const dlByDay = Object.fromEntries((dsDays.results || []).map((r) => [r.day, r.n || 0]));
    const first = (r, f) => (r && r.results && r.results[0] && r.results[0][f]) || 0;
    const ks = k.results || [];
    const settings = { ...SET };
    delete settings._stream_secret;
    delete settings.remote_config_json;
    settings.mb_relay_key_set = settings.mb_relay_key ? "1" : "0";
    delete settings.mb_relay_key;
    return {
      ok: true,
      today: { n: (byDay[today] && byDay[today].n) || 0, err: (byDay[today] && byDay[today].err) || 0 },
      lastHour: { n: (last.results[0] && last.results[0].n) || 0, ms: Math.round((last.results[0] && last.results[0].ms) || 0) },
      keys: { active: ks.filter((x) => x.enabled && !(x.expires && x.expires < now)).length, expired: ks.filter((x) => x.expires && x.expires < now).length, off: ks.filter((x) => !x.enabled).length, all: ks.length },
      days: days.map((x) => ({ day: x, n: (byDay[x] && byDay[x].n) || 0, err: (byDay[x] && byDay[x].err) || 0, dl: dlByDay[x] || 0 })),
      links: { active: first(lk, "active"), total: first(lk, "total") },
      downloads: { total: first(dsAll, "n"), today: first(dsToday, "n") },
      errors24h: first(errs, "n"),
      routes: routes.results || [],
      countries: countries.results || [],
      settings,
    };
  },

  async keys() {
    const now = Date.now();
    const [k, t, a, l] = await DB.batch([
      DB.prepare("SELECT * FROM keys ORDER BY created DESC"),
      DB.prepare("SELECT kid, n FROM daily WHERE day = ?").bind(dayOf(now)),
      DB.prepare("SELECT kid, SUM(n) AS n FROM daily GROUP BY kid"),
      DB.prepare("SELECT kid, MAX(at) AS at FROM logs GROUP BY kid"),
    ]);
    const use = {};
    for (const r of t.results || []) (use[r.kid] = use[r.kid] || {}).today = r.n;
    for (const r of a.results || []) (use[r.kid] = use[r.kid] || {}).total = r.n;
    for (const r of l.results || []) (use[r.kid] = use[r.kid] || {}).last = r.at;
    return { ok: true, keys: (k.results || []).map((x) => keyView(x, use)), open: use.open || {} };
  },

  async "keys/create"(b) {
    const name = String(b.name || "").trim().slice(0, 60);
    if (!name) return { ok: false, error: "Give the key a name" };
    const days = Math.max(0, Math.min(36500, Number(b.days) || 0));
    const row = {
      id: randomKey(10), key: "cd_" + randomKey(32), name, created: Date.now(), expires: days ? Date.now() + days * 864e5 : 0,
      enabled: 1, origins: cleanOrigins(b.origins), rate: Math.max(0, Math.min(100000, Number(b.rate) || 0)),
    };
    await DB.prepare("INSERT INTO keys (id, key, name, created, expires, enabled, origins, rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(row.id, row.key, row.name, row.created, row.expires, row.enabled, row.origins, row.rate).run();
    keyMem.clear(); keySitesCache.at = 0;
    return { ok: true, key: keyView(row, {}) };
  },

  async "keys/update"(b) {
    const k = await DB.prepare("SELECT * FROM keys WHERE id = ?").bind(String(b.id || "")).first();
    if (!k) return { ok: false, error: "Key not found" };
    let expires = k.expires || 0;
    if (b.never) expires = 0;
    if (Number(b.addDays) > 0) expires = Math.max(Date.now(), expires || Date.now()) + Math.min(36500, Number(b.addDays)) * 864e5;
    if (b.setDays !== undefined && b.setDays !== null && b.setDays !== "") expires = Number(b.setDays) > 0 ? Date.now() + Math.min(36500, Number(b.setDays)) * 864e5 : 0;
    const enabled = b.enabled === undefined ? k.enabled : b.enabled ? 1 : 0;
    const name = b.name !== undefined ? String(b.name).trim().slice(0, 60) || k.name : k.name;
    const origins = b.origins !== undefined ? cleanOrigins(b.origins) : k.origins;
    const rate = b.rate !== undefined ? Math.max(0, Math.min(100000, Number(b.rate) || 0)) : k.rate;
    let key = k.key;
    if (b.newKey) key = "cd_" + randomKey(32);
    await DB.prepare("UPDATE keys SET name = ?, expires = ?, enabled = ?, origins = ?, rate = ?, key = ? WHERE id = ?").bind(name, expires, enabled, origins, rate, key, k.id).run();
    keyMem.clear(); keySitesCache.at = 0;
    return { ok: true };
  },

  async "keys/delete"(b) {
    await DB.prepare("DELETE FROM keys WHERE id = ?").bind(String(b.id || "")).run();
    keyMem.clear(); keySitesCache.at = 0;
    return { ok: true };
  },

  async logs(b, q) {
    const after = Number(q.get("after")) || 0;
    const kid = q.get("kid") || "";
    const st = q.get("status") || "";
    let sql = "SELECT logs.*, keys.name AS kname FROM logs LEFT JOIN keys ON keys.id = logs.kid WHERE logs.id > ?";
    const args = [after];
    if (kid) { sql += " AND logs.kid = ?"; args.push(kid); }
    if (st === "err") sql += " AND logs.status >= 400";
    sql += " ORDER BY logs.id DESC LIMIT 80";
    const { results } = await DB.prepare(sql).bind(...args).all();
    return { ok: true, logs: results || [] };
  },

  async servers() {
    const time = async (id, fn) => {
      const t = Date.now();
      let ok = false, note = "";
      try { const r = await within(fn(), 15000, null); ok = !!(r && r.ok); note = (r && r.note) || (ok ? "" : "No answer"); } catch (e) { note = "Error"; }
      if (!ok) {
        const why = [...LAST.entries()].filter(([h]) => (HOSTS_OF[id] || []).some((x) => h.includes(x))).map(([h, w]) => h + ": " + w);
        if (why.length) note = why.join(", ");
      }
      return { id, name: SERVER_NAMES[id] || id, ok, ms: Date.now() - t, note, switchedOff: off(id) };
    };
    const items = (r) => (Array.isArray(r) ? r : (r && r.items) || []);
    const results = await Promise.all([
      time("s1", async () => { const r = items(await s1Home()); return { ok: r.length > 0, note: r.length ? r.length + " titles on home" : "" }; }),
      time("s2", async () => { const r = await s2List(1); return { ok: items(r).length > 0, note: r && r.maxPage ? r.maxPage + " pages" : "" }; }),
      time("s3", async () => { const j = await bdFetch("per_page=1&_fields=id"); return { ok: Array.isArray(j), note: String(bdWorking || "").replace(/^https:\/\//, "") }; }),
      time("s4", async () => { const r = items(await s4List("/home", 1)); return { ok: r.length > 0, note: r.length ? r.length + " on first page" : "" }; }),
      time("s5", async () => { const r = items(await s5List("/movies/", 1)); return { ok: r.length > 0, note: r.length ? r.length + " on first page" : "" }; }),
      time("s6", async () => { const r = items(await s6List("/api/movies", 1)); return { ok: r.length > 0, note: r.length ? r.length + " on first page" : "" }; }),
      time("s7", async () => { const r = items(await s7List("new", 1)); return { ok: r.length > 0, note: r.length ? r.length + " on first page (MovieDokan + EXdokan)" : "" }; }),
      time("rt", async () => { const h = await getText(RT_BASE + "/categories/bengali", 12000); return { ok: !!(h && h.includes("__next_f")), note: "" }; }),
      time("tv", async () => {
        const t = await getText(E.TV_BASE + "tv_channels.m3u", 10000);
        if (t && t.includes("#EXTINF")) return { ok: true, note: "Own lists" };
        const f = await getText(TV_FALLBACK[0][0], 10000);
        return { ok: !!(f && f.includes("#EXTINF")), note: f ? "Backup lists" : "" };
      }),
    ]);
    return { ok: true, servers: results };
  },

  async settings(b) {
    const allowed = ["require_key", "require_token", "api_off", "rate", "default_link_ttl_sec", "bind_ip", "direct_dl_sites"].concat(SERVERS.map(([id]) => "off_" + id));
    // MovieBox relay: address and key (the key is never sent back to the browser)
    const relayStmts = [];
    if (b && typeof b.mb_relay_url === "string") {
      const u = b.mb_relay_url.trim().replace(/\/+$/, "");
      if (u && !/^https:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(u)) return { ok: false, error: "The relay address must start with https://" };
      relayStmts.push(DB.prepare("INSERT INTO settings (k, v) VALUES ('mb_relay_url', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(u.slice(0, 300)));
    }
    if (b && typeof b.mb_relay_key === "string" && b.mb_relay_key !== "") {
      const k = b.mb_relay_key.trim();
      if (k.length < 16 || k.length > 200) return { ok: false, error: "The relay key needs 16 to 200 characters" };
      relayStmts.push(DB.prepare("INSERT INTO settings (k, v) VALUES ('mb_relay_key', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(k));
    }
    if (relayStmts.length) {
      await DB.batch(relayStmts);
      // a new route to MovieBox: forget the old wait and the old login
      mbCoolUntil = 0; mbSession = null; mbRelayErr = "";
      try { await caches.default.delete(MB_COOL_KEY); await caches.default.delete(MB_TOKEN_KEY); } catch {}
    }
    const TTL_CHOICES = ["900", "3600", "21600", "86400", "604800", "2592000", "0"];
    const stmts = [];
    for (const [k, v] of Object.entries(b || {})) {
      if (!allowed.includes(k)) continue;
      if (k === "default_link_ttl_sec" && !TTL_CHOICES.includes(String(v))) continue;
      if (k === "direct_dl_sites") {
        const list = String(v || "").split(/[\s,]+/).map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean);
        if (list.some((x) => !/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(x))) return { ok: false, error: "Write each website like https://example.com" };
        stmts.push(DB.prepare("INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(k, list.join(",").slice(0, 2000)));
        continue;
      }
      const val = k === "rate" ? String(Math.max(1, Math.min(100000, Number(v) || 120))) : k === "default_link_ttl_sec" ? String(v) : v ? "1" : "0";
      stmts.push(DB.prepare("INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(k, val));
    }
    if (stmts.length) await DB.batch(stmts);
    await bumpVersion();
    await loadSettings(true);
    const settings = { ...SET };
    delete settings._stream_secret;
    delete settings.remote_config_json;
    settings.mb_relay_key_set = settings.mb_relay_key ? "1" : "0";
    delete settings.mb_relay_key;
    return { ok: true, settings };
  },

  async try(b, q) {
    const path = String(q.get("path") || "/home");
    const u = new URL("https://x" + (path.startsWith("/") ? path : "/" + path));
    const fn = Object.prototype.hasOwnProperty.call(ROUTES, u.pathname) ? ROUTES[u.pathname] : null;
    if (!fn) return { ok: false, error: "Unknown route" };
    const t = Date.now();
    const body = await fn(u.searchParams, { waitUntil() {} });
    return { ok: true, ms: Date.now() - t, body };
  },

  async "logs/clear"() {
    await DB.batch([DB.prepare("DELETE FROM logs"), DB.prepare("DELETE FROM daily")]);
    return { ok: true };
  },

  async links(b, q, url) {
    const { results } = await DB.prepare(
      "SELECT link_id, src, external_id, title, kind, created_at, expires_at, status, click_count, max_clicks, last_clicked_at FROM link_tokens ORDER BY created_at DESC LIMIT 100"
    ).all();
    // The token is a signature of the link, so the full address can be rebuilt for Copy / Open.
    const links = await Promise.all((results || []).map(async (l) => ({
      ...l,
      url: url.origin + "/d/" + l.link_id + "?token=" + enc(await signLinkToken(l.link_id, l.expires_at, l.src, l.external_id)),
    })));
    return { ok: true, links };
  },

  async "links/extend"(b, q, url) {
    const row = await DB.prepare("SELECT * FROM link_tokens WHERE link_id = ?").bind(String(b.id || "")).first();
    if (!row) return { ok: false, error: "Link not found" };
    const unlimited = !!b.unlimited;
    const addSec = Math.max(60, Math.min(365 * 86400, Number(b.addSeconds) || 86400));
    const base = row.expires_at > 0 ? Math.max(Date.now(), row.expires_at) : Date.now();
    const newExp = unlimited ? 0 : base + addSec * 1000;
    const token = await signLinkToken(row.link_id, newExp, row.src, row.external_id);
    await DB.prepare("UPDATE link_tokens SET expires_at = ?, status = 'active', token_hash = ? WHERE link_id = ?")
      .bind(newExp, await sha256Hex(token), row.link_id).run();
    return { ok: true, expires_at: newExp, url: url.origin + "/d/" + row.link_id + "?token=" + enc(token) };
  },

  async errors(b, q) {
    const src = String(q.get("src") || "");
    let sql = "SELECT id, at, src, route, item_id, error_code, message, retry_count, resolved_by_src FROM error_logs";
    const args = [];
    if (/^(s[1-7]|rt|tv)$/.test(src)) { sql += " WHERE src = ?"; args.push(src); }
    sql += " ORDER BY id DESC LIMIT 150";
    const { results } = await DB.prepare(sql).bind(...args).all();
    return { ok: true, errors: results || [] };
  },

  async "errors/clear"() {
    await DB.prepare("DELETE FROM error_logs").run();
    return { ok: true };
  },

  async "links/revoke"(b) {
    const id = String(b.id || "").trim();
    if (!id) return { ok: false, error: "Missing link id" };
    const r = await DB.prepare("UPDATE link_tokens SET status = 'revoked' WHERE link_id = ?").bind(id).run();
    if (!r || !r.meta || !r.meta.changes) return { ok: false, error: "Link not found" };
    return { ok: true };
  },

  // ---------- Catalog: browse, open a title, play, episodes, make a link ----------
  async catalog(b, q) {
    const text = String(q.get("q") || "").trim();
    const src = String(q.get("src") || "");
    const cat = String(q.get("cat") || "home");
    const page = Math.max(1, Math.min(500, Number(q.get("page")) || 1));
    const p = new URLSearchParams();
    if (/^(s[1-7]|rt)$/.test(src)) p.set("src", src);
    let body;
    if (text) { p.set("q", text); body = await ROUTES["/search"](p); }
    else if (cat === "home" && page === 1) {
      body = await ROUTES["/home"](p);
      body = { ok: true, items: ((body && body.sections) || []).flatMap((x) => x.items || []) };
    } else { p.set("cat", cat === "home" ? "new" : cat); p.set("page", String(page)); body = await ROUTES["/list"](p); }
    const items = ((body && body.items) || []).filter((it) => it && it.id);
    return { ok: true, page, items };
  },

  async resolve(b, q, url) {
    const body = await ROUTES["/u/resolve"](q, { waitUntil() {} });
    if (!body || !body.ok) return { ok: false, error: (body && body.error) || "Nothing found for this title" };
    return adminPlayable(await applyWorkerPlayerLock(body, url.origin, null), url.origin);
  },

  async episode(b, q, url) {
    const body = await ROUTES["/u/episode"](q, { waitUntil() {} });
    if (!body || !body.ok) return { ok: false, error: (body && body.error) || "Nothing found for this episode" };
    return adminPlayable(await applyWorkerPlayerLock(body, url.origin, q), url.origin);
  },

  // Checks one real S1 video file: which Referer works, from Cloudflare and from the relay.
  async "s1/videotest"() {
    await loadSettings(true);
    let fileUrl = "", title = "", pickedDp = "";
    const home = await s1Home().catch(() => []);
    for (const it of (home || []).slice(0, 6)) {
      const d = await s1Detail(it.id || it.detailPath || "").catch(() => null);
      const f = d && ((d.files && d.files[0]) || (d.episodes && d.episodes[0] && d.episodes[0].files[0]));
      if (f && f.url) { fileUrl = f.url; title = it.title || it.name || ""; pickedDp = String(it.id || it.detailPath || ""); break; }
    }
    if (!fileUrl) return { ok: false, error: "Could not get any S1 video link (MovieBox gave no files). " + (LAST.get(hostKey(MB_API_BASE)) || "") };
    const probe = async (ref) => {
      try {
        const h = { "User-Agent": BROWSER_UA, Range: "bytes=0-1" };
        if (ref) h.Referer = ref;
        const r = await fetch(fileUrl, { headers: h, redirect: "follow" });
        if (r.body && r.body.cancel) r.body.cancel().catch(() => {});
        return r.status;
      } catch { return 0; }
    };
    const cf = [];
    for (const ref of S1_REFERERS) cf.push({ referer: ref || "(none)", status: await probe(ref) });
    let relay = null;
    const rl = mbRelay();
    if (rl) {
      try {
        const r = await fetch(rl.url + "/api/relay?probe=" + enc(fileUrl), { headers: { "X-Relay-Key": rl.key } });
        const j = await r.json();
        relay = j && j.ok ? j.results : { error: (j && j.error) || "HTTP " + r.status };
      } catch { relay = { error: "Could not reach the relay" }; }
    }
    // Through the S1 server (/file): how real playback and downloads will go
    let viaFile = null;
    if (rl) {
      try {
        const r = await fetch(rl.url + "/file?u=" + enc(fileUrl), { headers: { "X-Relay-Key": rl.key, Range: "bytes=0-1" } });
        if (r.body && r.body.cancel) r.body.cancel().catch(() => {});
        viaFile = r.headers.get("x-cinedor-relay") === "ok" ? r.status : r.status === 404 ? "this relay cannot play files (Vercel)" : "HTTP " + r.status;
      } catch { viaFile = "could not reach"; }
    }
    // Third check: Cloudflare asks MovieBox itself (not through the relay) and opens that link at once.
    let direct = null;
    try {
      const sess = await mbGetSession();
      const dp = pickedDp.replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "").replace(/^detail\//i, "");
      const H = {
        "User-Agent": BROWSER_UA, Accept: "application/json", Authorization: "Bearer " + (sess && sess.token), Cookie: (sess && sess.cookie) || "",
        Origin: MB_WEB_ORIGIN, Referer: MB_WEB_ORIGIN + "/detail/" + dp, "X-Client-Info": JSON.stringify({ timezone: "Asia/Dhaka" }),
        "X-Request-Lang": "en", "X-Source": "hola", "X-Vip-Restrict": "0", "X-No-High-Risk-Restrict": "1",
      };
      const dr = await fetch(MB_API_BASE + "/wefeed-h5api-bff/detail?detailPath=" + enc(dp), { headers: H });
      const dj = dr.ok ? await dr.json() : null;
      const subj = dj && dj.data && dj.data.subject;
      const seasons = ((dj && dj.data && dj.data.resource && dj.data.resource.seasons) || []).filter((x) => Number(x && x.se) > 0);
      if (!dr.ok) direct = { api: dr.status };
      else if (!subj) direct = { api: "no subject" };
      else {
        const se = seasons.length ? Number(seasons[0].se) : 0, ep = seasons.length ? 1 : 0;
        const r = await fetch(MB_API_BASE + "/wefeed-h5api-bff/subject/download?subjectId=" + enc(subj.subjectId) + "&se=" + se + "&ep=" + ep + "&detailPath=" + enc(dp), { headers: H });
        const j = r.ok ? await r.json() : null;
        const u = j && j.data && ((j.data.downloads || [])[0] || {}).url;
        if (!r.ok) direct = { api: r.status };
        else if (!u) direct = { api: "no file" };
        else {
          let st = 0;
          try {
            const fr = await fetch(u, { headers: { "User-Agent": BROWSER_UA, Referer: "https://moviebox01.com/", Range: "bytes=0-1" }, redirect: "follow" });
            if (fr.body && fr.body.cancel) fr.body.cancel().catch(() => {});
            st = fr.status;
          } catch {}
          direct = { api: 200, file: st };
        }
      }
    } catch { direct = { api: "error" }; }
    const good = (x) => x.status === 200 || x.status === 206;
    const cfOk = cf.find(good), rlOk = Array.isArray(relay) ? relay.find(good) : null;
    let verdict;
    if (cfOk) verdict = "Videos work from Cloudflare with Referer " + cfOk.referer + ". Downloads and playback will use it.";
    else if (rlOk) verdict = "Cloudflare is refused, but the relay can open the file: the links are locked to the server that asked MovieBox (the relay).";
    else verdict = "Neither Cloudflare nor the relay can open the file.";
    if (viaFile === 200 || viaFile === 206) verdict = "WORKING: S1 videos play and download through the S1 server.";
    if (!cfOk && direct && (direct.file === 200 || direct.file === 206)) verdict += " GOOD NEWS: when Cloudflare asks MovieBox itself, it can open the file.";
    else if (!cfOk && direct && direct.api === 429) verdict += " Cloudflare cannot ask MovieBox itself (HTTP 429).";
    return { ok: !!cfOk || viaFile === 200 || viaFile === 206, viaFile, direct, title, host: (() => { try { return new URL(fileUrl).hostname; } catch { return ""; } })(), cloudflare: cf, relay, verdict };
  },

  // Checks the MovieBox relay set in Settings: can it reach MovieBox and get a login?
  async "relay/test"() {
    await loadSettings(true);
    const r = mbRelay();
    if (!r) return { ok: false, error: "Add the relay address and key first, then save." };
    const t0 = Date.now();
    let ping = null;
    try { ping = await (await fetch(r.url + "/api/relay?ping=1", { redirect: "follow" })).json(); } catch {}
    if (!ping || ping.relay !== "cinedor") return { ok: false, error: "No CINEDOR relay at this address. Check the address." };
    if (!ping.keySet) return { ok: false, error: "The relay is running, but RELAY_KEY is not set on the relay (or is shorter than 16 characters). Add it in the Space secrets (or on Vercel), then restart it." };
    try {
      const res = await fetch(r.url + "/api/relay?p=" + enc("/wefeed-h5api-bff/home"), {
        headers: {
          "X-Relay-Key": r.key,
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "application/json", Origin: MB_WEB_ORIGIN, Referer: MB_WEB_ORIGIN + "/",
          "X-Client-Info": JSON.stringify({ timezone: "Asia/Dhaka" }), "X-Request-Lang": "en",
        },
      });
      const ms = Date.now() - t0;
      if (res.headers.get("x-cinedor-relay") !== "ok") {
        let why = "HTTP " + res.status; try { const j = await res.json(); if (j && j.error) why = j.error; } catch {}
        return { ok: false, error: "Relay said: " + why, ms };
      }
      if (res.status === 429) return { ok: false, error: "The relay works, but MovieBox also asked it to slow down (HTTP 429). Try again in a few minutes.", ms };
      if (!res.ok) return { ok: false, error: "The relay works, but MovieBox answered HTTP " + res.status + ".", ms };
      let tok = "";
      try { tok = String((JSON.parse(res.headers.get("x-user") || "{}") || {}).token || ""); } catch {}
      if (!tok && /token=/i.test(mbSetCookie(res))) tok = "1";
      if (res.body && res.body.cancel) await res.body.cancel().catch(() => {});
      if (!tok) return { ok: false, error: "The relay works, but MovieBox sent no login.", ms };
      mbCoolUntil = 0; mbSession = null; mbRelayErr = "";
      try { await caches.default.delete(MB_COOL_KEY); await caches.default.delete(MB_TOKEN_KEY); } catch {}
      return { ok: true, ms, message: "Working: MovieBox answers through the relay." };
    } catch (e) {
      return { ok: false, error: "Could not reach the relay." };
    }
  },

  async "links/generate"(b, q, url) {
    const ttl = String(b.ttlSeconds ?? "");
    const res = await handleGenerateLink({
      src: b.src, externalId: b.id, title: b.title, poster: b.poster, year: b.year, kind: b.kind,
      ttlSeconds: ttl === "" ? undefined : Number(ttl),
    }, { id: "admin" }, {});
    const j = await res.json();
    if (j && j.ok && j.link) j.link.fullUrl = url.origin + j.link.url;
    return j;
  },

  async config(b, q, url) {
    return { ok: true, config: getWorkerRemoteConfig(url.origin) };
  },

  async "config/save"(b, q, url) {
    let toStore = "";
    if (!b.reset) {
      const cfg = b.config;
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return { ok: false, error: "The config must be one { ... } object." };
      const clean = { ...cfg };
      for (const k of CONFIG_COMPUTED) delete clean[k];
      // Server on/off lives on the Servers tab; only names and order are stored here.
      if (clean.servers && typeof clean.servers === "object") {
        const sv = {};
        for (const [id] of SERVERS) {
          const x = clean.servers[id];
          if (x && typeof x === "object") sv[id] = { name: String(x.name || "").slice(0, 60), priority: Math.max(1, Math.min(99, Number(x.priority) || 1)) };
        }
        clean.servers = sv;
      } else delete clean.servers;
      toStore = JSON.stringify(clean);
      if (toStore.length > 60000) return { ok: false, error: "The config is too big (more than 60 KB)." };
    }
    if (toStore) {
      await DB.prepare("INSERT INTO settings (k, v) VALUES ('remote_config_json', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(toStore).run();
    } else {
      await DB.prepare("DELETE FROM settings WHERE k = 'remote_config_json'").run();
    }
    await bumpVersion();
    await loadSettings(true);
    return { ok: true, config: getWorkerRemoteConfig(url.origin) };
  },
};

// Source: examples/cinedor-links.js
const LINKS_JS = "/*!\n * CINEDOR Links: adds \"Watch\" and \"Download\" buttons to any page.\n *\n * Use:\n *   <div class=\"cinedor-links\" data-title=\"Avatar\" data-year=\"2009\"></div>\n *   <script src=\"https://official.cinedor-api.workers.dev/links.js\" data-key=\"YOUR_API_KEY\"></script>\n *\n * (Loaded from the API itself it needs no data-api. A copy on your own site needs\n *  data-api=\"https://official.cinedor-api.workers.dev\".)\n *\n * Box options (data-...):\n *   data-title   name of the movie or series (needed, unless src + id are given)\n *   data-year    year, helps pick the right title (optional)\n *   data-kind    movie | series | anime (optional)\n *   data-src, data-id   exact title from the API (optional, skips the search)\n *   data-player  inline (default: player opens in the page) | popup (opens in a window over the page)\n *   data-lang    bn = download page in Bangla (optional)\n */\n(function () {\n  \"use strict\";\n  var me = document.currentScript || (function () { var s = document.getElementsByTagName(\"script\"); return s[s.length - 1]; })();\n  var fromSrc = \"\"; try { fromSrc = me && me.src ? new URL(me.src).origin : \"\"; } catch (e) {}\n  var API = String((me && me.getAttribute(\"data-api\")) || fromSrc || \"https://official.cinedor-api.workers.dev\").replace(/\\/+$/, \"\");\n  var KEY = String((me && me.getAttribute(\"data-key\")) || \"\");\n\n  var css = \".cdl{font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:inherit;margin:12px 0}\" +\n    \".cdl-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}\" +\n    \".cdl-btn{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:10px 18px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;background:#e50914;color:#fff}\" +\n    \".cdl-btn.cdl-alt{background:#1f1f24;color:#fff}\" +\n    \".cdl-btn:disabled{opacity:.55;cursor:default}\" +\n    \".cdl-sel{border:1px solid #33333a;background:#111114;color:#fff;border-radius:999px;padding:9px 14px;font:inherit}\" +\n    \".cdl-msg{font-size:13px;opacity:.75;margin-top:6px}\" +\n    \".cdl-player{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:12px;overflow:hidden;margin-top:10px}\" +\n    \".cdl-player iframe{position:absolute;inset:0;width:100%;height:100%;border:0}\" +\n    \".cdl-modal{position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:12px}\" +\n    \".cdl-modal .cdl-player{max-width:1100px;margin:0}\" +\n    \".cdl-x{position:absolute;top:10px;right:14px;background:none;border:0;color:#fff;font-size:30px;cursor:pointer;line-height:1}\";\n  var st = document.createElement(\"style\"); st.textContent = css; document.head.appendChild(st);\n\n  function get(path) {\n    return fetch(API + path, { headers: { \"X-Api-Key\": KEY } }).then(function (r) {\n      return r.json().catch(function () { return { ok: false, error: \"Bad answer from the API\" }; });\n    });\n  }\n  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }\n  function norm(t) { return String(t || \"\").toLowerCase().replace(/\\(?\\b(19|20)\\d{2}\\b\\)?/g, \" \").replace(/[^a-z0-9\\u0980-\\u09ff]+/g, \" \").trim(); }\n\n  // Pick the search result that fits the name, year and kind best.\n  function pick(items, title, year, kind) {\n    var want = norm(title), best = null, bestScore = -1;\n    (items || []).forEach(function (it, i) {\n      var n = norm(it.name || it.title), s = 0;\n      if (n === want) s += 100; else if (n.indexOf(want) === 0 || want.indexOf(n) === 0) s += 60; else if (n.indexOf(want) >= 0) s += 30; else return;\n      if (year && String(it.year) === String(year)) s += 40; else if (year && it.year) s -= 25;\n      if (kind && it.kind === kind) s += 15;\n      s += (it.also || []).length * 2 - i * 0.1; // on more servers = more links\n      if (s > bestScore) { bestScore = s; best = it; }\n    });\n    return best;\n  }\n\n  function Box(root) {\n    this.root = root; this.item = null; this.data = null; this.se = 0; this.ep = 0;\n    root.classList.add(\"cdl\"); root.innerHTML = \"\";\n    this.row = el(\"div\", \"cdl-row\"); this.msg = el(\"div\", \"cdl-msg\", \"Loading links...\");\n    root.appendChild(this.row); root.appendChild(this.msg);\n    this.mode = root.getAttribute(\"data-player\") === \"popup\" ? \"popup\" : \"inline\";\n    this.find();\n  }\n  Box.prototype.say = function (t) { this.msg.textContent = t || \"\"; this.msg.style.display = t ? \"\" : \"none\"; };\n  Box.prototype.find = function () {\n    var self = this, r = this.root;\n    var src = r.getAttribute(\"data-src\"), id = r.getAttribute(\"data-id\");\n    var title = r.getAttribute(\"data-title\") || \"\", year = r.getAttribute(\"data-year\") || \"\", kind = r.getAttribute(\"data-kind\") || \"\";\n    var start = src && id ? Promise.resolve({ src: src, id: id, name: title, year: year, kind: kind || \"movie\" })\n      : get(\"/search?q=\" + encodeURIComponent(title)).then(function (j) {\n          if (!j.ok) throw new Error(j.error || \"Search failed\");\n          return pick(j.items, title, year, kind);\n        });\n    start.then(function (it) {\n      if (!it) { self.say(\"No links found for this title yet.\"); return; }\n      self.item = it;\n      var q = \"?src=\" + encodeURIComponent(it.src) + \"&id=\" + encodeURIComponent(it.id) + \"&name=\" + encodeURIComponent(it.name || it.title || \"\") +\n        \"&year=\" + encodeURIComponent(it.year || \"\") + \"&kind=\" + encodeURIComponent(it.kind || \"movie\");\n      return get(\"/u/resolve\" + q).then(function (j) {\n        if (!j.ok) { self.say(j.error || \"No links found for this title yet.\"); return; }\n        self.data = j; self.draw();\n      });\n    }).catch(function (e) { self.say(e && e.message ? e.message : \"Could not reach the API\"); });\n  };\n  Box.prototype.draw = function () {\n    var self = this, j = this.data, row = this.row;\n    row.innerHTML = \"\";\n    var seasons = (j.seasons || []).filter(function (s) { return s.season > 0; });\n    if (seasons.length) {\n      this.seSel = el(\"select\", \"cdl-sel\"); this.epSel = el(\"select\", \"cdl-sel\");\n      seasons.forEach(function (s) { var o = el(\"option\", null, \"Season \" + s.season); o.value = s.season; o.setAttribute(\"data-n\", s.episodeCount || 1); self.seSel.appendChild(o); });\n      var fillEps = function () {\n        var n = +self.seSel.selectedOptions[0].getAttribute(\"data-n\") || 1; self.epSel.innerHTML = \"\";\n        for (var i = 1; i <= n; i++) { var o = el(\"option\", null, \"Episode \" + i); o.value = i; self.epSel.appendChild(o); }\n      };\n      this.seSel.onchange = function () { fillEps(); self.closePlayer(); };\n      this.epSel.onchange = function () { self.closePlayer(); };\n      fillEps(); row.appendChild(this.seSel); row.appendChild(this.epSel);\n    }\n    var hasStream = !!j.playerUrl && ((j.streamOptions || []).length || (j.episodes || []).length || seasons.length);\n    var hasDl = (j.downloadOptions || []).length || (j.episodes || []).length || seasons.length;\n    if (hasStream) { var w = el(\"button\", \"cdl-btn\", \"\\u25B6 Watch online\"); w.type = \"button\"; w.onclick = function () { self.watch(); }; row.appendChild(w); }\n    if (hasDl) { var d = el(\"button\", \"cdl-btn cdl-alt\", \"\\u2B07 Download\"); d.type = \"button\"; d.onclick = function () { self.download(d); }; row.appendChild(d); }\n    this.say(hasStream || hasDl ? \"\" : \"No links found for this title yet.\");\n  };\n  Box.prototype.playerUrl = function () {\n    if (!this.seSel) return Promise.resolve(this.data.playerUrl);\n    var it = this.item, se = this.seSel.value, ep = this.epSel.value;\n    return get(\"/u/episode?src=\" + encodeURIComponent(it.src) + \"&id=\" + encodeURIComponent(it.id) + \"&se=\" + se + \"&ep=\" + ep + \"&name=\" + encodeURIComponent(it.name || it.title || \"\"))\n      .then(function (j) { return j.playerUrl || \"\"; });\n  };\n  Box.prototype.closePlayer = function () { if (this.box) { this.box.remove(); this.box = null; } };\n  Box.prototype.watch = function () {\n    var self = this;\n    this.closePlayer();\n    this.playerUrl().then(function (u) {\n      if (!u) { self.say(\"This episode has no stream yet.\"); return; }\n      var wrap = el(\"div\", \"cdl-player\"), f = document.createElement(\"iframe\");\n      f.src = u; f.allow = \"autoplay; fullscreen; picture-in-picture\"; f.setAttribute(\"allowfullscreen\", \"\"); f.referrerPolicy = \"origin\";\n      wrap.appendChild(f);\n      if (self.mode === \"popup\") {\n        var m = el(\"div\", \"cdl-modal\"), x = el(\"button\", \"cdl-x\", \"\\u00D7\");\n        x.type = \"button\"; x.setAttribute(\"aria-label\", \"Close\");\n        x.onclick = function () { self.closePlayer(); };\n        m.onclick = function (e) { if (e.target === m) self.closePlayer(); };\n        m.appendChild(x); m.appendChild(wrap); document.body.appendChild(m); self.box = m;\n      } else { self.root.appendChild(wrap); self.box = wrap; }\n      self.say(\"\");\n    });\n  };\n  // Makes a CINEDOR download page link (/d/...), which lists every quality with the Cinedor file name.\n  Box.prototype.download = function (btn) {\n    var self = this, it = this.item, win = window.open(\"about:blank\", \"_blank\"); // open now, or the browser blocks it\n    btn.disabled = true;\n    var body = { src: it.src, externalId: it.id, title: it.name || it.title, poster: it.poster || \"\", year: it.year || \"\", kind: it.kind || \"movie\" };\n    fetch(API + \"/links/generate\", { method: \"POST\", headers: { \"X-Api-Key\": KEY, \"Content-Type\": \"application/json\" }, body: JSON.stringify(body) })\n      .then(function (r) { return r.json(); })\n      .then(function (j) {\n        btn.disabled = false;\n        if (!j.ok || !j.link) { if (win) win.close(); self.say(j.error || \"Could not make the download link\"); return; }\n        var u = API + j.link.url + (self.root.getAttribute(\"data-lang\") === \"bn\" ? \"&lang=bn\" : \"\");\n        if (win) win.location.href = u; else location.href = u;\n      })\n      .catch(function () { btn.disabled = false; if (win) win.close(); self.say(\"Could not reach the API\"); });\n  };\n\n  function boot() {\n    var list = document.querySelectorAll(\".cinedor-links:not([data-cdl-done])\");\n    for (var i = 0; i < list.length; i++) { list[i].setAttribute(\"data-cdl-done\", \"1\"); new Box(list[i]); }\n  }\n  window.CinedorLinks = { refresh: boot };\n  if (document.readyState === \"loading\") document.addEventListener(\"DOMContentLoaded\", boot); else boot();\n})();\n";

// ====================================================================================
// Website Admin (/site-admin): a separate control panel for the website (not the API admin).
// It saves one settings row "site_config"; the website reads it from GET /site/config.
// Password: the SITE_ADMIN_PASSWORD secret, or ADMIN_PASSWORD when that is not set.
// ====================================================================================
const SITE_SERVERS = ["s1", "s2", "s3", "s4", "s5", "s6", "s7"];
const SITE_ROWS = ["cont", "bangla", "dubbed", "mb", "bd", "s7", "series", "anime", "korean", "hindi", "south", "hollywood", "explore"];
const SITE_SOCIAL = ["facebook", "fbgroup", "telegram", "youtube", "whatsapp", "instagram", "tiktok", "other"];
const siteTries = new Map();
const sitePw = () => String(E.SITE_ADMIN_PASSWORD || E.ADMIN_PASSWORD || "");
const sTxt = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const sUrl = (v) => {
  const s = sTxt(v, 600);
  try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? u.href : ""; } catch (e) { return ""; }
};
const sBool = (v, d) => (v === true || v === false ? v : d);
const sInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function siteClean(c) {
  c = c && typeof c === "object" ? c : {};
  const m = c.maintenance || {}, n = c.notice || {}, a = c.ads || {}, ap = c.apps || {}, sec = c.sections || {}, sv = c.servers || {};
  const where = a.where || {};
  const rows = sec.rows || {};
  const social = (Array.isArray(c.social) ? c.social : []).slice(0, 12).map((x) => ({
    kind: SITE_SOCIAL.includes(x && x.kind) ? x.kind : "other",
    label: sTxt(x && x.label, 40),
    url: sUrl(x && x.url),
    inAds: !!(x && x.inAds),
  })).filter((x) => x.url);
  const links = (Array.isArray(a.links) ? a.links : []).slice(0, 30).map((x) => ({ label: sTxt(x && x.label, 40), url: sUrl(x && x.url), on: sBool(x && x.on, true) })).filter((x) => x.url);
  const noticeText = sTxt(n.text, 600);
  return {
    v: 1,
    siteName: sTxt(c.siteName, 40) || "Cinedor",
    maintenance: { on: !!m.on, title: sTxt(m.title, 80), message: sTxt(m.message, 600) },
    notice: { on: !!n.on, title: sTxt(n.title, 80), text: noticeText, link: sUrl(n.link), linkText: sTxt(n.linkText, 30), id: sTxt(n.id, 40) },
    social,
    socialFooter: sBool(c.socialFooter, true),
    ads: {
      on: !!a.on, links,
      where: { poster: sBool(where.poster, true), play: sBool(where.play, true), download: sBool(where.download, true) },
      cooldownMin: sInt(a.cooldownMin, 0, 1440, 30),
      perDay: sInt(a.perDay, 0, 200, 10),
    },
    servers: Object.fromEntries(SITE_SERVERS.map((s) => [s, sBool(sv[s], true)])),
    sections: { adult: sBool(sec.adult, true), liveTv: sBool(sec.liveTv, true), rows: Object.fromEntries(SITE_ROWS.map((r) => [r, sBool(rows[r], true)])) },
    apps: { phone: sUrl(ap.phone), tv: sUrl(ap.tv) },
    // Posters: "home" = Home shows only added titles, "site" = the whole site shows only added titles,
    // "all" = everything shows, hidden and deleted ones do not.
    mode: ["home", "site", "all"].includes(c.mode) ? c.mode : "all",
    collect: sBool(c.collect, true),
    // TRENDING on posters: the most viewed titles of the last days, and the first new uploads.
    trend: { auto: sBool((c.trend || {}).auto, true), top: sInt((c.trend || {}).top, 1, 60, 12), days: sInt((c.trend || {}).days, 1, 30, 7), newest: sInt((c.trend || {}).newest, 0, 24, 4) },
    quality: { dl: siteRule((c.quality || {}).dl), st: siteRule((c.quality || {}).st) },
    popups: sitePopups(c.popups),
    saved: sInt(c.saved, 0, 9e15, 0),
  };
}
function siteRule(r) {
  r = r && typeof r === "object" ? r : {};
  return {
    offSrc: (Array.isArray(r.offSrc) ? r.offSrc : []).filter((x) => SITE_SERVERS.includes(x)),
    offQ: (Array.isArray(r.offQ) ? r.offQ : []).map((x) => sTxt(x, 20)).filter(Boolean).slice(0, 20),
  };
}
function sitePopups(p) {
  p = p && typeof p === "object" ? p : {};
  const a = p.app || {}, c = p.custom || {}, m = p.promo || {};
  return {
    app: { on: sBool(a.on, true), title: sTxt(a.title, 80), text: sTxt(a.text, 300), delaySec: sInt(a.delaySec, 0, 600, 5), everyDays: sInt(a.everyDays, 0, 60, 2) },
    custom: { on: !!c.on, image: sUrl(c.image), title: sTxt(c.title, 80), text: sTxt(c.text, 500), button: sTxt(c.button, 30), link: sUrl(c.link),
      delaySec: sInt(c.delaySec, 0, 600, 3), everyHours: sInt(c.everyHours, 0, 720, 24), where: c.where === "all" ? "all" : "home", id: sTxt(c.id, 40) },
    promo: { on: sBool(m.on, true), text: sTxt(m.text, 120), sub: sTxt(m.sub, 120), button: sTxt(m.button, 30), link: sUrl(m.link), sec: sInt(m.sec, 3, 60, 9) },
  };
}
function siteConfigNow() {
  let raw = {};
  try { raw = JSON.parse(SET.site_config || "{}"); } catch (e) {}
  return siteClean(raw);
}
async function siteSessionOk(request) {
  const c = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)cd_site=([^;]+)/);
  if (!c) return false;
  const [exp, sig] = decodeURIComponent(c[1]).split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sameText(await hmac("site:" + sitePw(), exp), sig);
}
async function siteAdmin(request, url, route) {
  if (!sitePw()) return adminPage(adminSetupPage());
  if ((route === "/site-admin") && request.method === "GET") return adminPage(SITE_ADMIN_HTML);
  const ip = request.headers.get("CF-Connecting-IP") || "0";
  if (route === "/site-admin/login" && request.method === "POST") {
    const t = siteTries.get(ip) || { n: 0, at: Date.now() };
    if (Date.now() - t.at > 15 * 60000) { t.n = 0; t.at = Date.now(); }
    if (t.n >= 8) return aj({ ok: false, error: "Too many wrong tries. Wait 15 minutes." }, 429);
    let body = {};
    try { body = await request.json(); } catch (e) {}
    if (!sameText(String(body.password || ""), sitePw())) {
      t.n++; siteTries.set(ip, t);
      if (siteTries.size > 5000) siteTries.clear();
      return aj({ ok: false, error: "Wrong password" }, 401);
    }
    siteTries.delete(ip);
    const exp = String(Date.now() + 7 * 864e5);
    const cookie = "cd_site=" + enc(exp + "." + (await hmac("site:" + sitePw(), exp))) + "; Path=/site-admin; HttpOnly; Secure; SameSite=Strict; Max-Age=604800";
    return aj({ ok: true }, 200, { "Set-Cookie": cookie });
  }
  if (route === "/site-admin/logout" && request.method === "POST") {
    return aj({ ok: true }, 200, { "Set-Cookie": "cd_site=; Path=/site-admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0" });
  }
  if (route !== "/site-admin/config" && !route.startsWith("/site-admin/api/")) return aj({ ok: false, error: "Not found" }, 404);
  if (request.headers.get("X-Admin") !== "1" || !(await siteSessionOk(request))) return aj({ ok: false, error: "login" }, 401);
  if (route.startsWith("/site-admin/api/")) {
    if (!DB) return aj({ ok: false, error: "No database. Add the D1 binding named DB." }, 200);
    await schema();
    await loadSettings(true);
    const name = route.slice("/site-admin/api/".length);
    const fn = Object.prototype.hasOwnProperty.call(SITE_API, name) ? SITE_API[name] : null;
    if (!fn) return aj({ ok: false, error: "Not found" }, 404);
    let body = {};
    if (request.method === "POST") { try { body = await request.json(); } catch (e) {} }
    try { return aj(await fn(body, url.searchParams)); } catch (e) { return aj({ ok: false, error: String((e && e.message) || e) }, 500); }
  }
  if (!DB) return aj({ ok: false, error: "No database. Add the D1 binding named DB." }, 200);
  await schema();
  await loadSettings(true);
  if (request.method === "GET") return aj({ ok: true, config: siteConfigNow(), servers: SITE_SERVERS.map((s) => [s, SERVER_NAMES[s] || s]) });
  if (request.method !== "POST") return aj({ ok: false, error: "Not found" }, 404);
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const cfgNew = siteClean(body.config);
  cfgNew.saved = Date.now();
  const v = JSON.stringify(cfgNew);
  if (v.length > 60000) return aj({ ok: false, error: "Too much text" }, 400);
  await DB.prepare("INSERT INTO settings (k, v) VALUES ('site_config', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(v).run();
  SET.site_config = v;
  return aj({ ok: true, config: cfgNew });
}

// ---------- Website Admin: posters ----------
// Every title the website shows is sent here once (POST /site/seen) and waits as "pending".
// From /site-admin it is added to the site, hidden, deleted, edited, pinned or marked Trending,
// and its download and stream qualities can be chosen. The website reads GET /site/titles.
let siteTitlesReady = false;
async function siteTitlesSchema() {
  if (!DB || siteTitlesReady) return;
  await DB.batch([
    DB.prepare("CREATE TABLE IF NOT EXISTS site_titles (k TEXT PRIMARY KEY, nk TEXT NOT NULL DEFAULT '', src TEXT NOT NULL, item TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', pinned INTEGER NOT NULL DEFAULT 0, trending INTEGER NOT NULL DEFAULT 0, edits TEXT NOT NULL DEFAULT '', q TEXT NOT NULL DEFAULT '', seen_at INTEGER NOT NULL, added_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)"),
    DB.prepare("CREATE INDEX IF NOT EXISTS site_titles_status ON site_titles (status, seen_at)"),
    DB.prepare("CREATE INDEX IF NOT EXISTS site_titles_nk ON site_titles (nk)"),
    DB.prepare("CREATE TABLE IF NOT EXISTS site_views (nk TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, first_at INTEGER NOT NULL DEFAULT 0, last_at INTEGER NOT NULL DEFAULT 0)"),
    DB.prepare("CREATE INDEX IF NOT EXISTS site_views_n ON site_views (n)"),
  ]);
  siteTitlesReady = true;
}
const SITE_SRCS = /^(s[1-7]|rt)$/;
// The same name key the website uses (viewKey): lower case, no brackets, no year, letters and digits.
function siteNameKey(t) {
  return String(t || "").toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, " ").trim().slice(0, 100);
}
function siteItemClean(x) {
  if (!x || typeof x !== "object") return null;
  const src = sTxt(x.src, 4), path = sTxt(x.path || x.id, 300);
  if (!SITE_SRCS.test(src) || !path) return null;
  const poster = sUrl(x.poster);
  const it = {
    src, id: sTxt(x.id || path, 300), path, title: sTxt(x.title || x.name, 200), name: sTxt(x.name || x.title, 160),
    year: /^(19|20)\d{2}$/.test(String(x.year || "")) ? String(x.year) : "", poster: poster.startsWith("https://") ? poster : "",
    kind: ["movie", "series", "anime"].includes(x.kind) ? x.kind : "movie", lang: sTxt(x.lang, 20), dub: !!x.dub, adult: !!x.adult,
  };
  if (!it.title) return null;
  // The website's own name key (the same film on another server has the same one).
  const nk = String(x.nk || "").toLowerCase().replace(/[^a-z0-9\u0980-\u09ff ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (nk) it.nk = nk;
  return it;
}
function siteEditsClean(e) {
  e = e && typeof e === "object" ? e : {};
  const out = {};
  const name = sTxt(e.name, 160); if (name) out.name = name;
  const poster = sUrl(e.poster); if (poster) out.poster = poster;
  if (/^(19|20)\d{2}$/.test(String(e.year || ""))) out.year = String(e.year);
  if (["movie", "series", "anime"].includes(e.kind)) out.kind = e.kind;
  const cap = sTxt(e.caption, 40); if (cap) out.caption = cap;
  const rt = Number(e.rating); if (e.rating !== "" && e.rating != null && rt > 0 && rt <= 10) out.rating = String(Math.round(rt * 10) / 10);
  const badge = sTxt(e.badge, 14); if (badge) out.badge = badge;
  const lang = sTxt(e.lang, 24); if (lang) out.lang = lang;
  const story = sTxt(e.story, 1500); if (story) out.story = story;
  return out;
}
// q: { dl: ["s2|720p|900 MB", ...] or null (all), st: [...] or null, add: [{ t: "dl"|"st", quality, size, url, se, ep }] }
function siteQClean(q) {
  q = q && typeof q === "object" ? q : {};
  const sigs = (a) => (Array.isArray(a) ? a.slice(0, 80).map((s) => sTxt(s, 120)).filter(Boolean) : null);
  const add = (Array.isArray(q.add) ? q.add : []).slice(0, 40).map((x) => ({
    t: x && x.t === "st" ? "st" : "dl", quality: sTxt(x && x.quality, 20) || "HD", size: sTxt(x && x.size, 20), url: sUrl(x && x.url),
    se: sInt(x && x.se, 0, 99, 0), ep: sInt(x && x.ep, 0, 9999, 0),
  })).filter((x) => x.url);
  const out = {};
  if (Array.isArray(q.dl)) out.dl = sigs(q.dl);
  if (Array.isArray(q.st)) out.st = sigs(q.st);
  if (add.length) out.add = add;
  return out;
}
const parseJ = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
function siteRowOut(r) {
  return { k: r.k, nk: r.nk, s: r.status, it: parseJ(r.item, {}), pin: r.pinned || 0, tr: r.trending ? 1 : 0, e: parseJ(r.edits, {}), q: parseJ(r.q, {}), seen: r.seen_at, at: r.added_at || 0 };
}

// POST /site/seen { items: [...] } from the website (with its key). New titles only; at most 40 a call.
async function siteSeen(request, who) {
  if (!DB) return { ok: false, error: "No database" };
  const c = siteConfigNow();
  if (c.collect === false) return { ok: true, added: 0 };
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 40).map(siteItemClean).filter(Boolean);
  if (!items.length) return { ok: true, added: 0 };
  await siteTitlesSchema();
  const n = await DB.prepare("SELECT COUNT(*) AS n FROM site_titles WHERE status = 'pending'").first().catch(() => null);
  if (n && n.n > 30000) return { ok: true, added: 0, full: true };
  const now = Date.now();
  await DB.batch(items.map((it) => DB.prepare("INSERT OR IGNORE INTO site_titles (k, nk, src, item, status, seen_at) VALUES (?, ?, ?, ?, 'pending', ?)")
    .bind(it.src + ":" + it.path, it.nk || siteNameKey(it.name || it.title), it.src, JSON.stringify({ ...it, nk: undefined }), now)));
  return { ok: true, added: items.length };
}

// ---------- Views and "added" dates under the posters ----------
const viewSeen = new Map();
async function siteView(request, ip) {
  if (!DB) return { ok: false, error: "No database" };
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const nk = String(body.nk || "").toLowerCase().replace(/[^a-z0-9\u0980-\u09ff ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (nk.length < 2) return { ok: false, error: "No title" };
  // Opening the page and watching the video are counted apart (each once per visitor every 6 hours).
  const now = Date.now(), dk = ip + "|" + (body.kind === "play" ? "p|" : "") + nk;
  if (now - (viewSeen.get(dk) || 0) < 6 * 3600000) return { ok: true, counted: false };
  viewSeen.set(dk, now);
  if (viewSeen.size > 50000) viewSeen.clear();
  await siteTitlesSchema();
  await DB.prepare("INSERT INTO site_views (nk, n, first_at, last_at) VALUES (?, 1, ?, ?) ON CONFLICT (nk) DO UPDATE SET n = n + 1, last_at = excluded.last_at").bind(nk, now, now).run();
  return { ok: true, counted: true };
}
let siteStatsCache = { at: 0, body: null };
async function siteStatsPublic() {
  const tc = siteConfigNow().trend || { auto: true, top: 12, days: 7 };
  const tv = JSON.stringify(tc);
  if (siteStatsCache.body && siteStatsCache.tv === tv && Date.now() - siteStatsCache.at < 60000) return siteStatsCache.body;
  const views = {}, seen = {}, hot = [];
  if (DB) {
    await siteTitlesSchema();
    const [v, d] = await Promise.all([
      DB.prepare("SELECT nk, n FROM site_views WHERE n > 0 ORDER BY n DESC LIMIT 8000").all().catch(() => ({ results: [] })),
      // The first time the website showed a title (any server): newest 8000.
      DB.prepare("SELECT nk, MIN(seen_at) AS at FROM site_titles WHERE nk != '' AND status != 'deleted' GROUP BY nk ORDER BY at DESC LIMIT 8000").all().catch(() => ({ results: [] })),
    ]);
    if (tc.auto) {
      const h = await DB.prepare("SELECT nk FROM site_views WHERE last_at > ? AND n > 0 ORDER BY n DESC LIMIT ?").bind(Date.now() - tc.days * 86400000, tc.top).all().catch(() => ({ results: [] }));
      for (const r of h.results || []) hot.push(r.nk);
    }
    for (const r of v.results || []) views[r.nk] = r.n;
    for (const r of d.results || []) if (r.at > 0) seen[r.nk] = r.at;
  }
  const body = { ok: true, views, seen, hot };
  siteStatsCache = { at: Date.now(), body, tv };
  return body;
}

// GET /site/titles: everything the website needs to show, hide, edit, pin and mark Trending.
let siteTitlesCache = { at: 0, ver: "", body: null };
async function siteTitlesPublic() {
  const c = siteConfigNow();
  const ver = String(c.saved || 0) + ":" + String(SET.site_titles_ver || 0);
  if (siteTitlesCache.body && siteTitlesCache.ver === ver && Date.now() - siteTitlesCache.at < 30000) return siteTitlesCache.body;
  let rows = [];
  if (DB) {
    await siteTitlesSchema();
    const r = await DB.prepare("SELECT * FROM site_titles WHERE status != 'pending' OR pinned > 0 OR trending > 0 OR edits != '' OR q != '' ORDER BY added_at DESC LIMIT 6000").all().catch(() => ({ results: [] }));
    rows = r.results || [];
  }
  const body = { ok: true, mode: c.mode || "all", v: ver, items: rows.map((r) => {
    const o = siteRowOut(r);
    delete o.seen;
    if (o.s !== "live") { delete o.at; }
    if (o.s === "hidden" || o.s === "deleted") return { k: o.k, nk: o.nk, s: o.s };
    return o;
  }) };
  siteTitlesCache = { at: Date.now(), ver, body };
  return body;
}

async function siteTitlesBump() {
  const v = String(Date.now());
  await DB.prepare("INSERT INTO settings (k, v) VALUES ('site_titles_ver', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(v).run();
  SET.site_titles_ver = v;
}

// Global rule + this title's choice, for the player (/watch) and the admin's file list.
const sigOf = (x) => [String(x.src || ""), String(x.quality || "").trim(), String(x.size || x.sizeLabel || "").trim()];
function sigPass(list, x) {
  if (!Array.isArray(list)) return true;
  const [s, q, z] = sigOf(x);
  return list.includes(s + "|" + q + "|" + z) || list.includes(s + "|" + q);
}
function ruleAllows(rule, x) {
  if (!rule) return true;
  const src = String(x.src || "");
  if (Array.isArray(rule.offSrc) && rule.offSrc.includes(src)) return false;
  const q = String(x.quality || "").trim().toLowerCase();
  if (Array.isArray(rule.offQ) && rule.offQ.some((o) => o && (q === o.toLowerCase() || (o.toLowerCase() === "auto" && /^auto$/i.test(q))))) return false;
  return true;
}
async function siteRowFor(src, id) {
  if (!DB || !src || !id) return null;
  await siteTitlesSchema();
  return DB.prepare("SELECT * FROM site_titles WHERE k = ?").bind(src + ":" + id).first().catch(() => null);
}
// Streams the player may show for this title (keeps at least one when every copy would go).
async function siteFilterStreams(body, src, id, se, ep) {
  if (!body || !body.ok) return body;
  const c = siteConfigNow();
  const rule = c.quality && c.quality.st;
  const row = await siteRowFor(src, id);
  const q = row ? parseJ(row.q, {}) : {};
  const keep = (list) => {
    if (!Array.isArray(list)) return list;
    const out = list.filter((x) => ruleAllows(rule, x) && sigPass(q.st, x));
    return out.length ? out : list;
  };
  const mine = (q.add || []).filter((x) => x.t === "st" && (!se || !x.ep || (x.ep === ep && (x.se || 1) === se)))
    .map((x) => ({ type: /\.m3u8(\?|$)/i.test(x.url) ? "hls" : "mp4", quality: x.quality, url: x.url, src: "my", label: x.quality }));
  const out = { ...body };
  if (Array.isArray(body.streamOptions)) { out.streamOptions = mine.concat(keep(body.streamOptions)); out.bestStream = out.streamOptions[0] || null; }
  if (body.episode && Array.isArray(body.episode.streams)) {
    const st = mine.concat(keep(body.episode.streams));
    out.episode = { ...body.episode, streams: st, bestStream: st[0] || null };
  }
  if (Array.isArray(body.episodes)) out.episodes = body.episodes.map((e) => (e && Array.isArray(e.streams) ? { ...e, streams: keep(e.streams) } : e));
  return out;
}

const SITE_API = {
  async titles(body, p) {
    await siteTitlesSchema();
    const st = String(p.get("status") || "pending");
    const qtxt = siteNameKey(p.get("q") || "");
    const page = sInt(p.get("page"), 1, 100000, 1);
    const where = [], args = [];
    if (st === "pinned") where.push("pinned > 0");
    else if (st === "trending") where.push("trending > 0");
    else if (["pending", "live", "hidden", "deleted"].includes(st)) { where.push("status = ?"); args.push(st); }
    if (qtxt) { where.push("nk LIKE ?"); args.push("%" + qtxt + "%"); }
    const src = String(p.get("src") || "");
    if (SITE_SRCS.test(src)) { where.push("src = ?"); args.push(src); }
    const w = where.length ? " WHERE " + where.join(" AND ") : "";
    const order = st === "pinned" ? "pinned DESC" : st === "live" ? "added_at DESC" : "seen_at DESC";
    const [rows, tot, counts] = await Promise.all([
      DB.prepare("SELECT * FROM site_titles" + w + " ORDER BY " + order + " LIMIT 40 OFFSET ?").bind(...args, (page - 1) * 40).all(),
      DB.prepare("SELECT COUNT(*) AS n FROM site_titles" + w).bind(...args).first(),
      DB.prepare("SELECT status, COUNT(*) AS n, SUM(pinned > 0) AS p, SUM(trending > 0) AS t FROM site_titles GROUP BY status").all(),
    ]);
    const cnt = { pending: 0, live: 0, hidden: 0, deleted: 0, pinned: 0, trending: 0 };
    for (const r of counts.results || []) { cnt[r.status] = r.n; cnt.pinned += r.p || 0; cnt.trending += r.t || 0; }
    const items = (rows.results || []).map(siteRowOut);
    // Each title's view count, for the list and the edit sheet.
    const nks = [...new Set(items.map((x) => x.nk).filter(Boolean))];
    if (nks.length) {
      const v = await DB.prepare("SELECT nk, n FROM site_views WHERE nk IN (" + nks.map(() => "?").join(",") + ")").bind(...nks).all().catch(() => ({ results: [] }));
      const m = new Map((v.results || []).map((r) => [r.nk, r.n]));
      for (const x of items) x.views = m.get(x.nk) || 0;
    }
    return { ok: true, items, total: (tot && tot.n) || 0, page, counts: cnt };
  },
  async act(body) {
    await siteTitlesSchema();
    const keys = (Array.isArray(body.keys) ? body.keys : [body.k]).map((k) => sTxt(k, 310)).filter(Boolean).slice(0, 200);
    const a = String(body.action || "");
    const now = Date.now();
    const sql = {
      add: ["UPDATE site_titles SET status = 'live', added_at = CASE WHEN added_at > 0 THEN added_at ELSE ? END, updated_at = ? WHERE k = ?", true],
      top: ["UPDATE site_titles SET status = 'live', added_at = ?, updated_at = ? WHERE k = ?", true],
      hide: ["UPDATE site_titles SET status = 'hidden', updated_at = ? WHERE k = ?"],
      pending: ["UPDATE site_titles SET status = 'pending', updated_at = ? WHERE k = ?"],
      delete: ["UPDATE site_titles SET status = 'deleted', pinned = 0, trending = 0, updated_at = ? WHERE k = ?"],
      pin: ["UPDATE site_titles SET pinned = ?, updated_at = ? WHERE k = ?", true],
      unpin: ["UPDATE site_titles SET pinned = 0, updated_at = ? WHERE k = ?"],
      trend: ["UPDATE site_titles SET trending = 1, updated_at = ? WHERE k = ?"],
      untrend: ["UPDATE site_titles SET trending = 0, updated_at = ? WHERE k = ?"],
      forget: ["DELETE FROM site_titles WHERE k = ? AND ? > 0", false, true],
    }[a];
    if (!sql || !keys.length) return { ok: false, error: "Nothing to do" };
    await DB.batch(keys.map((k, i) => {
      const st = DB.prepare(sql[0]);
      if (sql[2]) return st.bind(k, now);
      return sql[1] ? st.bind(now + (a === "pin" ? keys.length - i : 0), now, k) : st.bind(now, k);
    }));
    await siteTitlesBump();
    return { ok: true, done: keys.length };
  },
  async edit(body) {
    await siteTitlesSchema();
    const k = sTxt(body.k, 310);
    const e = siteEditsClean(body.e), q = siteQClean(body.q);
    const r = await DB.prepare("UPDATE site_titles SET edits = ?, q = ?, updated_at = ? WHERE k = ?")
      .bind(Object.keys(e).length ? JSON.stringify(e) : "", Object.keys(q).length ? JSON.stringify(q) : "", Date.now(), k).run();
    // Views: the Admin can set the number (more or fewer).
    let views;
    if (body.views !== undefined && body.views !== null && body.views !== "") {
      const n = Math.floor(Number(body.views));
      const row = await DB.prepare("SELECT nk FROM site_titles WHERE k = ?").bind(k).first().catch(() => null);
      if (row && row.nk && Number.isFinite(n) && n >= 0 && n <= 1e9) {
        const now = Date.now();
        await DB.prepare("INSERT INTO site_views (nk, n, first_at, last_at) VALUES (?, ?, ?, ?) ON CONFLICT (nk) DO UPDATE SET n = excluded.n").bind(row.nk, n, now, now).run();
        siteStatsCache = { at: 0, body: null };
        views = n;
      }
    }
    await siteTitlesBump();
    return { ok: true, e, q, views, changed: !!(r && r.meta ? r.meta.changes : 1) };
  },
  // Every file and stream of a title from all servers, for choosing what the website shows.
  async files(body, p) {
    const row = await siteRowFor(String(p.get("src") || ""), String(p.get("id") || ""));
    if (!row) return { ok: false, error: "Not found" };
    const it = parseJ(row.item, {});
    const qp = new URLSearchParams({ src: it.src, id: it.path || it.id, name: it.title || it.name || "", year: it.year || "", kind: it.kind === "movie" ? "movie" : "series" });
    const r = await within(ROUTES["/u/resolve"](qp, { waitUntil() {} }), 30000, null);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || "The servers did not answer" };
    const slim = (x) => ({ src: x.src || "", server: SERVER_NAMES[x.src] || x.src || "", quality: String(x.quality || "").trim(), size: String(x.size || x.sizeLabel || "").trim(), format: x.format || x.type || "" });
    const uniq = (list) => { const seen = new Set(); return list.filter((x) => { const s = x.src + "|" + x.quality + "|" + x.size; if (seen.has(s)) return false; seen.add(s); return true; }); };
    const eps = (r.episodes || []).filter((e) => e && e.episode > 0);
    const dl = uniq((r.downloadOptions || []).map(slim).concat(eps.flatMap((e) => (e.downloads || []).map((x) => ({ ...slim(x), size: "" })))));
    const st = uniq((r.streamOptions || []).map(slim).concat(eps.flatMap((e) => (e.streams || []).map((x) => ({ ...slim(x), size: "" })))));
    return { ok: true, series: eps.length > 0, downloads: dl, streams: st };
  },
};

// "Watch in Full HD in the app" bar at the start of a video (Website Admin → Popups).
function watchPromo() {
  const m = (siteConfigNow().popups || {}).promo || {};
  if (!m.on || !siteConfigNow().saved) return "";
  const e = (x) => String(x || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const link = m.link || (siteConfigNow().apps || {}).phone || "";
  return '<div id="cdPromo" style="position:absolute;left:12px;right:12px;bottom:86px;z-index:8;display:none;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:rgba(18,18,22,.94);border:1px solid rgba(255,255,255,.12);max-width:520px;margin:auto">' +
    '<div style="flex:1;min-width:0"><b style="display:block;font-size:13.5px">' + e(m.text || "Full HD তে দেখতে Cinedor App ইনস্টল করুন") + '</b>' + (m.sub ? '<span style="font-size:12px;color:rgba(255,255,255,.7)">' + e(m.sub) + '</span>' : '') + '</div>' +
    (link ? '<a href="' + e(link) + '" target="_blank" rel="noopener" style="flex:none;padding:8px 12px;border-radius:10px;background:var(--ac);color:#fff;font-weight:700;font-size:13px;text-decoration:none">' + e(m.button || "ইনস্টল") + '</a>' : '') +
    '<button type="button" aria-label="Close" onclick="this.parentNode.style.display=\'none\'" style="flex:none;width:30px;height:30px;font-size:18px;color:#fff">&times;</button></div>' +
    '<script>(function(){var p=document.getElementById("cdPromo"),v=document.querySelector("video"),done=0;function show(){if(done)return;done=1;p.style.display="flex";setTimeout(function(){p.style.display="none"},' + (m.sec * 1000) + ')}if(v)v.addEventListener("playing",function(){setTimeout(show,1500)},{once:true})})()</script>';
}

const SITE_ADMIN_HTML = "<!doctype html>\n<html lang=\"bn\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<meta name=\"robots\" content=\"noindex, nofollow\">\n<title>Cinedor Website Admin<\/title>\n<style>\n:root{\n  --bg:#09090b;--bg2:#0f0f13;--card:#141419;--card2:#191920;--line:rgba(255,255,255,.07);--line2:rgba(255,255,255,.12);\n  --field:#0c0c10;--text:#f4f4f6;--mute:#9b9ba6;--dim:#6c6c78;\n  --red:#e50914;--red2:#ff3b45;--redsoft:rgba(229,9,20,.14);\n  --ok:#22c55e;--oksoft:rgba(34,197,94,.14);--bad:#f43f5e;--badsoft:rgba(244,63,94,.14);\n  --amber:#f59e0b;--ambersoft:rgba(245,158,11,.15);--blue:#3b82f6;--bluesoft:rgba(59,130,246,.15);\n  --r:16px;--shadow:0 10px 30px rgba(0,0,0,.35)\n}\n*{box-sizing:border-box}\nhtml,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 \"Inter\",system-ui,-apple-system,\"Segoe UI\",Roboto,\"Noto Sans Bengali\",sans-serif;-webkit-font-smoothing:antialiased}\nbody{background:radial-gradient(900px 420px at 15% -10%,rgba(229,9,20,.16),transparent 60%),radial-gradient(700px 380px at 110% 0%,rgba(59,130,246,.08),transparent 60%),var(--bg);background-attachment:fixed;min-height:100vh}\nbutton,input,select,textarea{font:inherit;color:inherit}\nsvg.ic{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;display:block}\n[hidden]{display:none!important}\n\n/* layout */\n.shell{max-width:1180px;margin:auto;padding:16px 16px 120px}\n.top{display:flex;align-items:center;gap:12px;padding:4px 2px 16px}\n.logo{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;flex:none;background:linear-gradient(145deg,#ff2a36,#b00610);box-shadow:0 8px 24px rgba(229,9,20,.4),inset 0 1px 0 rgba(255,255,255,.25)}\n.logo svg{width:20px;height:20px;fill:#fff;stroke:none}\n.top h1{font-size:18px;margin:0;flex:1;letter-spacing:-.01em;line-height:1.25}\n.top small{display:block;color:var(--mute);font-size:12.5px;font-weight:400;margin-top:2px}\n.iconbtn{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;background:var(--card);border:1px solid var(--line);cursor:pointer;color:var(--mute);transition:.15s}\n.iconbtn:hover{color:var(--text);border-color:var(--line2)}\n.layout{display:block}\n.tabs{display:flex;gap:6px;overflow-x:auto;padding:6px;margin:0 -2px 6px;position:sticky;top:8px;z-index:10;scrollbar-width:none;background:rgba(15,15,19,.82);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid var(--line);border-radius:16px}\n.tabs::-webkit-scrollbar{display:none}\n.tab{flex:none;display:flex;align-items:center;gap:8px;border:0;background:transparent;color:var(--mute);border-radius:11px;padding:9px 13px;cursor:pointer;white-space:nowrap;font-weight:500;font-size:14px;transition:.15s}\n.tab:hover{color:var(--text);background:rgba(255,255,255,.04)}\n.tab.on{background:var(--red);color:#fff;font-weight:600;box-shadow:0 6px 18px rgba(229,9,20,.35)}\n@media (min-width:960px){\n  .layout{display:grid;grid-template-columns:230px 1fr;gap:22px;align-items:start}\n  .tabs{flex-direction:column;position:sticky;top:16px;margin:0;padding:8px;overflow:visible}\n  .tab{padding:11px 14px;font-size:14.5px}\n}\n\n/* cards */\n.card{background:linear-gradient(180deg,var(--card2),var(--card));border:1px solid var(--line);border-radius:var(--r);padding:18px;margin:0 0 14px;box-shadow:var(--shadow)}\n.card h2{display:flex;align-items:center;gap:11px;font-size:16px;margin:0 0 6px;letter-spacing:-.01em}\n.hi{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:var(--redsoft);color:var(--red2);flex:none}\n.card p.h{color:var(--mute);margin:0 0 14px;font-size:13.5px}\n.card h2+p.h{margin-left:45px}\nlabel.f{display:block;margin:12px 0 6px;color:var(--mute);font-size:13px;font-weight:500}\ninput[type=text],input[type=url],input[type=number],input[type=password],select,textarea{width:100%;background:var(--field);border:1px solid var(--line2);border-radius:11px;padding:11px 13px;outline:none;transition:border-color .15s,box-shadow .15s}\ninput::placeholder,textarea::placeholder{color:var(--dim)}\ninput:focus,select:focus,textarea:focus{border-color:var(--red);box-shadow:0 0 0 3px var(--redsoft)}\nselect{appearance:none;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239b9ba6' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 12px center;background-size:16px;padding-right:36px}\ntextarea{min-height:90px;resize:vertical}\n.row{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--line)}\n.row:first-of-type{border-top:0}\n.row .t{flex:1;min-width:0}\n.row .t b{display:block;font-weight:600;font-size:14.5px}\n.row .t span{color:var(--mute);font-size:12.5px}\n.sw{position:relative;width:48px;height:28px;flex:none}\n.sw input{opacity:0;width:0;height:0;position:absolute}\n.sw i{position:absolute;inset:0;background:#2b2b33;border-radius:99px;transition:.2s;cursor:pointer;box-shadow:inset 0 0 0 1px var(--line2)}\n.sw i:after{content:\"\";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:.2s;box-shadow:0 2px 6px rgba(0,0,0,.35)}\n.sw input:checked+i{background:var(--ok);box-shadow:none}\n.sw input:checked+i:after{transform:translateX(20px)}\n.sw input:focus-visible+i{box-shadow:0 0 0 3px var(--oksoft)}\n\n/* buttons */\n.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid var(--line2);border-radius:11px;padding:10px 14px;background:rgba(255,255,255,.04);cursor:pointer;font-weight:600;font-size:14px;transition:.15s;white-space:nowrap}\n.btn:hover{background:rgba(255,255,255,.08)}\n.btn:disabled{opacity:.45;cursor:default}\n.btn.red{background:linear-gradient(180deg,#ff2a36,#d10812);border-color:transparent;color:#fff;box-shadow:0 8px 22px rgba(229,9,20,.35)}\n.btn.red:hover{filter:brightness(1.08)}\n.btn.sm{padding:7px 11px;font-size:13px;border-radius:10px}\n.btn.sm svg.ic{width:16px;height:16px}\n.btn.x{background:transparent;border-color:transparent;color:var(--bad);padding:8px}\n.btn.x:hover{background:var(--badsoft)}\n.btn.add{border-style:dashed;color:var(--mute);width:100%;padding:11px}\n.btn.add:hover{color:var(--text)}\n\n/* list items */\n.item{display:grid;grid-template-columns:1fr auto;gap:10px;background:var(--field);border:1px solid var(--line);border-radius:13px;padding:12px;margin:10px 0}\n.item .full{grid-column:1/-1}\n.item .two{display:grid;grid-template-columns:150px 1fr;gap:8px}\n.item .side{display:flex;align-items:center;gap:4px}\n.chk{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--mute);cursor:pointer}\n.chk input{accent-color:var(--ok);width:17px;height:17px}\n.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}\n.views-ed{display:flex;gap:8px;align-items:center;flex-wrap:wrap}\n.views-ed input{flex:1;min-width:110px;text-align:center;font-weight:700;font-size:16px}\n.trow .vw{display:inline-flex;align-items:center;gap:4px;color:#38d0f0;font-weight:700}\n.trow .vw svg.ic{width:14px;height:14px}\n.empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 10px;color:var(--mute);text-align:center;font-size:13.5px}\n.empty .hi{width:46px;height:46px;border-radius:14px;background:rgba(255,255,255,.05);color:var(--dim)}\n\n/* save bar */\n.save{position:fixed;left:0;right:0;bottom:0;z-index:20;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:rgba(9,9,11,.82);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-top:1px solid var(--line)}\n.save-in{max-width:1180px;margin:auto;display:flex;gap:14px;align-items:center;justify-content:flex-end}\n.save .msg{display:flex;align-items:center;gap:8px;color:var(--mute);font-size:13px;flex:1}\n.save .msg:before{content:\"\";width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none;box-shadow:0 0 0 4px var(--oksoft)}\n.save .msg.dirty:before{background:var(--amber);box-shadow:0 0 0 4px var(--ambersoft)}\n.save .btn{min-width:150px;padding:12px 18px}\n\n/* login */\n.login{max-width:400px;margin:14vh auto;padding:0 16px}\n.login .card{padding:26px}\n.login .top{flex-direction:column;text-align:center;padding-bottom:20px}\n.login .logo{width:56px;height:56px;border-radius:17px}\n.login .logo svg{width:26px;height:26px}\n.field{position:relative}\n.field svg.ic{position:absolute;left:13px;top:50%;transform:translateY(-50%);color:var(--dim)}\n.field input{padding-left:40px}\n.err{color:var(--bad);font-size:13px;min-height:20px;margin-top:8px}\n.toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-8px);display:flex;align-items:center;gap:9px;background:#1d1d24;border:1px solid var(--line2);padding:11px 16px;border-radius:13px;z-index:60;opacity:0;pointer-events:none;transition:.2s;box-shadow:var(--shadow);font-size:14px;font-weight:500}\n.toast.on{opacity:1;transform:translate(-50%,0)}\n.toast .ti{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:var(--oksoft);color:var(--ok)}\n.toast .ti svg.ic{width:14px;height:14px;stroke-width:3}\n\n/* posters */\n.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}\n@media (min-width:700px){.stats{grid-template-columns:repeat(6,1fr)}}\n.chip{display:flex;flex-direction:column;align-items:flex-start;gap:4px;border:1px solid var(--line);background:var(--field);border-radius:13px;padding:10px 12px;cursor:pointer;text-align:left;transition:.15s;color:var(--mute)}\n.chip:hover{border-color:var(--line2);color:var(--text)}\n.chip .cl{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:500}\n.chip .cl svg.ic{width:15px;height:15px}\n.chip b{font-size:20px;font-weight:700;color:var(--text);letter-spacing:-.02em;line-height:1.1}\n.chip.on{border-color:var(--red);background:var(--redsoft);color:#fff}\n.radio{display:flex;gap:12px;align-items:flex-start;padding:12px;border:1px solid var(--line);border-radius:12px;margin:8px 0;cursor:pointer;transition:.15s;background:var(--field)}\n.radio:hover{border-color:var(--line2)}\n.radio:has(input:checked){border-color:var(--red);background:var(--redsoft)}\n.radio input{margin-top:4px;accent-color:var(--red);width:17px;height:17px;flex:none}\n.radio b{font-weight:600}\n.radio span{font-size:14px;color:var(--mute)}\n.radio span b{color:var(--text)}\n.tools{display:grid;grid-template-columns:1fr 180px;gap:8px}\n@media (max-width:520px){.tools{grid-template-columns:1fr}}\n.trow{display:flex;gap:12px;padding:14px 0;border-top:1px solid var(--line);align-items:flex-start}\n.trow:first-child{border-top:0}\n.trow img,.trow .ph{width:58px;height:86px;border-radius:10px;object-fit:cover;background:var(--field);flex:none;border:1px solid var(--line)}\n.trow .ph{display:grid;place-items:center;color:var(--dim)}\n.trow .ti{flex:1;min-width:0}\n.trow .ti b{display:block;font-size:14.5px;line-height:1.35;word-break:break-word;font-weight:600}\n.trow .ti small{color:var(--mute);font-size:12.5px}\n.trow input[type=checkbox]{margin-top:4px;accent-color:var(--red);width:18px;height:18px;flex:none}\n.tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}\n.badge{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:600;padding:3px 8px;border-radius:7px;background:rgba(255,255,255,.06);color:var(--mute)}\n.badge svg.ic{width:12px;height:12px;stroke-width:2.4}\n.badge.live{background:var(--oksoft);color:var(--ok)}\n.badge.pending{background:var(--bluesoft);color:#93c5fd}\n.badge.hidden,.badge.deleted,.badge.adult{background:var(--badsoft);color:var(--bad)}\n.badge.pin{background:rgba(168,85,247,.16);color:#d8b4fe}\n.badge.tr{background:var(--ambersoft);color:#fcd34d}\n.acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}\n.ib{width:36px;height:36px;padding:0;border-radius:10px}\n.ib svg.ic{width:17px;height:17px}\n.ib.on.pin{background:rgba(168,85,247,.2);border-color:rgba(168,85,247,.45);color:#d8b4fe}\n.ib.on.tr{background:var(--ambersoft);border-color:rgba(245,158,11,.45);color:#fcd34d}\n.ib.del:hover{background:var(--badsoft);color:var(--bad);border-color:rgba(244,63,94,.4)}\n.btn.green{background:var(--ok);border-color:transparent;color:#05150b}\n.btn.green:hover{filter:brightness(1.08)}\n.pager{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:14px;color:var(--mute);font-size:13px}\n.bulk{display:flex;gap:6px;align-items:center;flex-wrap:wrap;background:var(--redsoft);border:1px solid rgba(229,9,20,.3);border-radius:12px;padding:8px 10px;margin-top:12px;font-size:13px;font-weight:600}\n.bulk span{margin-right:auto}\n.sub{font-size:11.5px;color:var(--dim);text-transform:uppercase;letter-spacing:.08em;margin:16px 0 8px;font-weight:600}\n.chks{display:flex;flex-wrap:wrap;gap:8px}\n.chks label{display:flex;gap:8px;align-items:center;background:var(--field);border:1px solid var(--line2);border-radius:11px;padding:8px 12px;font-size:13.5px;cursor:pointer;transition:.15s}\n.chks label:has(input:checked){border-color:rgba(34,197,94,.45);background:var(--oksoft)}\n.chks input{accent-color:var(--ok);width:16px;height:16px}\n\n/* edit sheet */\n.modal{position:fixed;inset:0;background:rgba(0,0,0,.66);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);z-index:40;display:flex;align-items:flex-end;justify-content:center}\n@media (min-width:700px){.modal{align-items:center;padding:20px}}\n.modal .sheet{background:var(--card);border:1px solid var(--line2);width:100%;max-width:660px;max-height:92vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px 18px calc(22px + env(safe-area-inset-bottom));box-shadow:0 -20px 60px rgba(0,0,0,.5)}\n@media (min-width:700px){.modal .sheet{border-radius:20px}}\n.sheet-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}\n.sheet-head h1{font-size:17px;margin:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.edhead{display:flex;gap:14px}\n.edhead img{width:92px;height:136px;border-radius:12px;object-fit:cover;background:var(--field);flex:none;border:1px solid var(--line)}\n.frow{display:flex;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--line);border-radius:11px;margin:6px 0;font-size:14px;cursor:pointer;background:var(--field)}\n.frow:has(input:checked){border-color:rgba(34,197,94,.4)}\n.frow input{accent-color:var(--ok);width:18px;height:18px}\n.frow small{color:var(--mute);margin-left:auto;text-align:right}\n.sec{margin-top:18px;padding-top:16px;border-top:1px solid var(--line)}\n.sec-t{display:flex;align-items:center;gap:8px;font-weight:600;font-size:14.5px;margin-bottom:4px}\n.sec-t svg.ic{color:var(--red2)}\n@media (max-width:560px){.grid2,.item .two{grid-template-columns:1fr}}\n<\/style>\n<\/head>\n<body>\n<div class=\"toast\" id=\"toast\"><\/div>\n\n<div class=\"login\" id=\"loginBox\" hidden>\n  <div class=\"card\">\n    <div class=\"top\"><div class=\"logo\"><svg viewBox=\"0 0 24 24\"><path d=\"M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z\"/><\/svg><\/div><h1>Website Admin<small>Cinedor ওয়েবসাইট কন্ট্রোল<\/small><\/h1><\/div>\n    <label class=\"f\" for=\"pw\">পাসওয়ার্ড<\/label>\n    <div class=\"field\"><i data-i=\"lock\"><\/i><input type=\"password\" id=\"pw\" autocomplete=\"current-password\" placeholder=\"তোমার পাসওয়ার্ড\"><\/div>\n    <div class=\"err\" id=\"loginErr\"><\/div>\n    <button class=\"btn red\" id=\"loginBtn\" style=\"width:100%;margin-top:6px\"><i data-i=\"logIn\"><\/i>লগইন<\/button>\n  <\/div>\n<\/div>\n\n<div id=\"app\" hidden>\n<div class=\"shell\">\n  <div class=\"top\"><div class=\"logo\"><svg viewBox=\"0 0 24 24\"><path d=\"M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z\"/><\/svg><\/div><h1>Website Admin<small id=\"savedAt\">Cinedor ওয়েবসাইট কন্ট্রোল<\/small><\/h1><button class=\"iconbtn\" id=\"logout\" title=\"বের হও\" aria-label=\"বের হও\"><i data-i=\"logOut\"><\/i><\/button><\/div>\n  <div class=\"layout\">\n  <nav class=\"tabs\" id=\"tabs\">\n    <button class=\"tab on\" data-tab=\"posters\"><i data-i=\"film\"><\/i><span>পোস্টার<\/span><\/button>\n    <button class=\"tab\" data-tab=\"ads\"><i data-i=\"megaphone\"><\/i><span>বিজ্ঞাপন লিংক<\/span><\/button>\n    <button class=\"tab\" data-tab=\"social\"><i data-i=\"share\"><\/i><span>Facebook / Telegram<\/span><\/button>\n    <button class=\"tab\" data-tab=\"notice\"><i data-i=\"bell\"><\/i><span>নোটিশ<\/span><\/button>\n    <button class=\"tab\" data-tab=\"quality\"><i data-i=\"sliders\"><\/i><span>Quality<\/span><\/button>\n    <button class=\"tab\" data-tab=\"popups\"><i data-i=\"window\"><\/i><span>Popup<\/span><\/button>\n    <button class=\"tab\" data-tab=\"servers\"><i data-i=\"server\"><\/i><span>সার্ভার ও সেকশন<\/span><\/button>\n    <button class=\"tab\" data-tab=\"site\"><i data-i=\"globe\"><\/i><span>সাইট ও অ্যাপ<\/span><\/button>\n  <\/nav>\n  <main>\n\n  <!-- POSTERS -->\n  <section data-page=\"posters\">\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"layers\"><\/span><span>সাইটে কোন পোস্টার দেখাবে<\/span><\/h2>\n      <label class=\"radio\"><input type=\"radio\" name=\"mode\" value=\"all\"> <span><b>সব দেখাবে<\/b>, আমি যেটা লুকাবো বা মুছবো সেটা দেখাবে না<\/span><\/label>\n      <label class=\"radio\"><input type=\"radio\" name=\"mode\" value=\"home\"> <span><b>হোম পেজে শুধু আমার Add করা<\/b>, Search আর অন্য পেজে সব<\/span><\/label>\n      <label class=\"radio\"><input type=\"radio\" name=\"mode\" value=\"site\"> <span><b>পুরা সাইটে শুধু আমার Add করা<\/b><\/span><\/label>\n      <div class=\"row\"><div class=\"t\"><b>নতুন পোস্টার জমা হবে<\/b><span>ওয়েবসাইটে যে নতুন পোস্টার আসে, সেটা নিচে \"জমা\" তে চলে আসে<\/span><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"collect\"><i><\/i><\/label><\/div>\n      <p class=\"h\">এই দুইটা বদলালে নিচের \"সেভ\" চাপো। পোস্টারের Add / Pin / Trending বাটন চাপলে সাথে সাথে হয়ে যায়।<\/p>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"flame\"><\/span><span>TRENDING লেখা<\/span><\/h2>\n      <p class=\"h\">পোস্টারের উপরে বামে \"TRENDING\" লেখা আসবে। নিচের বাটনে নিজে Trending করলে সেটাও আসবে।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>বেশি দেখা ভিডিও নিজে থেকে Trending<\/b><span>যেগুলোর View সবচেয়ে বেশি, সেগুলো<\/span><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"trAuto\"><i><\/i><\/label><\/div>\n      <div class=\"grid2\"><div><label class=\"f\" for=\"trTop\">কয়টা পোস্টার<\/label><input type=\"number\" id=\"trTop\" min=\"1\" max=\"60\"><\/div>\n      <div><label class=\"f\" for=\"trDays\">গত কত দিনের View ধরে<\/label><input type=\"number\" id=\"trDays\" min=\"1\" max=\"30\"><\/div><\/div>\n      <label class=\"f\" for=\"trNew\">Latest Updates এর প্রথম কয়টা পোস্টারে Trending (0 = কোনোটায় না)<\/label><input type=\"number\" id=\"trNew\" min=\"0\" max=\"24\">\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"film\"><\/span><span>সব পোস্টার<\/span><\/h2>\n      <p class=\"h\">নতুন পোস্টার \"জমা\" তে আসে। Add চাপলে সাইটে যায়।<\/p>\n      <div class=\"stats\" id=\"stChips\"><\/div>\n      <div class=\"tools\">\n        <div class=\"field\"><i data-i=\"search\"><\/i><input type=\"text\" id=\"tq\" placeholder=\"নাম দিয়ে খুঁজো…\"><\/div>\n        <select id=\"tsrc\"><option value=\"\">সব সার্ভার<\/option><\/select>\n      <\/div>\n      <div class=\"bulk\" id=\"bulk\" hidden><span id=\"bulkN\"><\/span><button class=\"btn sm green\" data-bulk=\"add\"><i data-i=\"check\"><\/i>Add<\/button><button class=\"btn sm\" data-bulk=\"hide\"><i data-i=\"eyeOff\"><\/i>লুকাও<\/button><button class=\"btn sm\" data-bulk=\"delete\"><i data-i=\"trash\"><\/i>মুছো<\/button><button class=\"btn sm\" data-bulk=\"clear\"><i data-i=\"x\"><\/i>বাদ<\/button><\/div>\n      <div id=\"tList\"><\/div>\n      <div class=\"pager\"><button class=\"btn sm\" id=\"tPrev\"><i data-i=\"chevL\"><\/i>আগের<\/button><span id=\"tPage\"><\/span><button class=\"btn sm\" id=\"tNext\">পরের<i data-i=\"chevR\"><\/i><\/button><\/div>\n    <\/div>\n  <\/section>\n\n  <!-- QUALITY -->\n  <section data-page=\"quality\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"download\"><\/span><span>ডাউনলোড Quality (সব মুভির জন্য)<\/span><\/h2>\n      <p class=\"h\">টিক তুলে দিলে ওই সার্ভার বা ওই Quality এর ডাউনলোড বাটন সাইটে দেখাবে না। কোনো একটা মুভিতে আলাদা করতে চাইলে পোস্টার ট্যাবে Edit চাপো।<\/p>\n      <div class=\"sub\">সার্ভার<\/div><div class=\"chks\" id=\"qDlSrc\"><\/div>\n      <div class=\"sub\">Quality<\/div><div class=\"chks\" id=\"qDlQ\"><\/div>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"play\"><\/span><span>Stream Quality (প্লেয়ারে)<\/span><\/h2>\n      <p class=\"h\">প্লেয়ারের Quality লিস্টে কোনগুলো থাকবে। সব বন্ধ হয়ে গেলে প্লেয়ার যেন খালি না থাকে, তাই তখন আগের মতো সব থাকবে।<\/p>\n      <div class=\"sub\">সার্ভার<\/div><div class=\"chks\" id=\"qStSrc\"><\/div>\n      <div class=\"sub\">Quality<\/div><div class=\"chks\" id=\"qStQ\"><\/div>\n    <\/div>\n  <\/section>\n\n  <!-- POPUPS -->\n  <section data-page=\"popups\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"phone\"><\/span><span>\"Get the App\" popup<\/span><\/h2>\n      <div class=\"row\"><div class=\"t\"><b>চালু<\/b><span>হোম পেজে কিছুক্ষণ পর অ্যাপ নামানোর popup<\/span><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"paOn\"><i><\/i><\/label><\/div>\n      <label class=\"f\" for=\"paTitle\">শিরোনাম (খালি = আগের মতো)<\/label><input type=\"text\" id=\"paTitle\" maxlength=\"80\">\n      <label class=\"f\" for=\"paText\">লেখা<\/label><textarea id=\"paText\" maxlength=\"300\"><\/textarea>\n      <div class=\"grid2\"><div><label class=\"f\" for=\"paDelay\">কত সেকেন্ড পর আসবে<\/label><input type=\"number\" id=\"paDelay\" min=\"0\" max=\"600\"><\/div>\n      <div><label class=\"f\" for=\"paDays\">আবার কত দিন পর (একজনের জন্য)<\/label><input type=\"number\" id=\"paDays\" min=\"0\" max=\"60\"><\/div><\/div>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"window\"><\/span><span>নিজের popup<\/span><\/h2>\n      <p class=\"h\">ছবি, লেখা আর বাটন দিয়ে নিজের popup। যেমন \"Telegram এ যোগ দিন\"।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>চালু<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"pcOn\"><i><\/i><\/label><\/div>\n      <label class=\"f\" for=\"pcImage\">ছবির লিংক (না দিলেও হবে)<\/label><input type=\"url\" id=\"pcImage\" placeholder=\"https://...jpg\">\n      <label class=\"f\" for=\"pcTitle\">শিরোনাম<\/label><input type=\"text\" id=\"pcTitle\" maxlength=\"80\">\n      <label class=\"f\" for=\"pcText\">লেখা<\/label><textarea id=\"pcText\" maxlength=\"500\"><\/textarea>\n      <div class=\"grid2\"><div><label class=\"f\" for=\"pcButton\">বাটনের লেখা<\/label><input type=\"text\" id=\"pcButton\" maxlength=\"30\" placeholder=\"Join Now\"><\/div>\n      <div><label class=\"f\" for=\"pcLink\">বাটনের লিংক<\/label><input type=\"url\" id=\"pcLink\" placeholder=\"https://t.me/...\"><\/div><\/div>\n      <div class=\"grid2\"><div><label class=\"f\" for=\"pcDelay\">কত সেকেন্ড পর আসবে<\/label><input type=\"number\" id=\"pcDelay\" min=\"0\" max=\"600\"><\/div>\n      <div><label class=\"f\" for=\"pcHours\">আবার কত ঘণ্টা পর (একজনের জন্য)<\/label><input type=\"number\" id=\"pcHours\" min=\"0\" max=\"720\"><\/div><\/div>\n      <label class=\"f\" for=\"pcWhere\">কোথায় দেখাবে<\/label><select id=\"pcWhere\"><option value=\"home\">শুধু হোম পেজে<\/option><option value=\"all\">সব পেজে<\/option><\/select>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"tv\"><\/span><span>প্লেয়ারের App promo<\/span><\/h2>\n      <p class=\"h\">ভিডিও চালু হওয়ার একটু পর প্লেয়ারের নিচে কিছুক্ষণ দেখায়।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>চালু<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"ppOn\"><i><\/i><\/label><\/div>\n      <label class=\"f\" for=\"ppText\">লেখা<\/label><input type=\"text\" id=\"ppText\" maxlength=\"120\" placeholder=\"Full HD তে দেখতে Cinedor App ইনস্টল করুন\">\n      <label class=\"f\" for=\"ppSub\">ছোট লেখা<\/label><input type=\"text\" id=\"ppSub\" maxlength=\"120\" placeholder=\"বিজ্ঞাপন ছাড়া · সব ডাব · সাবটাইটেল\">\n      <div class=\"grid2\"><div><label class=\"f\" for=\"ppButton\">বাটনের লেখা<\/label><input type=\"text\" id=\"ppButton\" maxlength=\"30\" placeholder=\"ইনস্টল\"><\/div>\n      <div><label class=\"f\" for=\"ppLink\">বাটনের লিংক (খালি = অ্যাপ লিংক)<\/label><input type=\"url\" id=\"ppLink\"><\/div><\/div>\n      <label class=\"f\" for=\"ppSec\">কত সেকেন্ড থাকবে<\/label><input type=\"number\" id=\"ppSec\" min=\"3\" max=\"60\">\n    <\/div>\n  <\/section>\n\n  <!-- ADS -->\n  <section data-page=\"ads\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"pointer\"><\/span><span>পোস্টারে চাপলে লিংক খুলবে<\/span><\/h2>\n      <p class=\"h\">চালু থাকলে কেউ পোস্টার / Watch / Download এ প্রথম চাপ দিলে নতুন ট্যাবে নিচের একটা লিংক খুলবে (একটার পর একটা ঘুরে ঘুরে)। আবার চাপ দিলে আসল কাজ হবে।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>চালু<\/b><span>বন্ধ করলে কোনো লিংক খুলবে না<\/span><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"adsOn\"><i><\/i><\/label><\/div>\n      <div class=\"row\"><div class=\"t\"><b>পোস্টারে চাপলে<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"adPoster\"><i><\/i><\/label><\/div>\n      <div class=\"row\"><div class=\"t\"><b>Watch / Play চাপলে<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"adPlay\"><i><\/i><\/label><\/div>\n      <div class=\"row\"><div class=\"t\"><b>Download চাপলে<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"adDownload\"><i><\/i><\/label><\/div>\n      <div class=\"grid2\">\n        <div><label class=\"f\" for=\"adCool\">কত মিনিট পর পর আবার খুলবে<\/label><input type=\"number\" id=\"adCool\" min=\"0\" max=\"1440\"><\/div>\n        <div><label class=\"f\" for=\"adDay\">দিনে সর্বোচ্চ কতবার (একজনের জন্য)<\/label><input type=\"number\" id=\"adDay\" min=\"0\" max=\"200\"><\/div>\n      <\/div>\n      <p class=\"h\" style=\"margin-top:8px\">0 মিনিট = প্রতি চাপে। 0 বার = দিনে কোনো সীমা নাই।<\/p>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"link\"><\/span><span>বিজ্ঞাপন লিংক (Direct link / Popunder)<\/span><\/h2>\n      <p class=\"h\">Adsterra / Monetag এর Direct Link বা যেকোনো লিংক। নিচে Facebook / Telegram ট্যাবে যেগুলোতে \"বিজ্ঞাপনের সাথে খুলবে\" টিক দিবে, ওগুলোও ঘুরে ঘুরে খুলবে।<\/p>\n      <div id=\"adList\"><\/div>\n      <button class=\"btn add\" id=\"adAdd\"><i data-i=\"plus\"><\/i>লিংক যোগ করো<\/button>\n    <\/div>\n  <\/section>\n\n  <!-- SOCIAL -->\n  <section data-page=\"social\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"share\"><\/span><span>Facebook, Telegram, Group, Page<\/span><\/h2>\n      <p class=\"h\">এগুলো ওয়েবসাইটের নিচে বাটন হয়ে দেখাবে। চাইলে বিজ্ঞাপনের সাথে ঘুরে ঘুরেও খুলবে।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>ওয়েবসাইটের নিচে বাটন দেখাবে<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"socialFooter\"><i><\/i><\/label><\/div>\n      <div id=\"socList\"><\/div>\n      <button class=\"btn add\" id=\"socAdd\"><i data-i=\"plus\"><\/i>লিংক যোগ করো<\/button>\n    <\/div>\n  <\/section>\n\n  <!-- NOTICE -->\n  <section data-page=\"notice\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"bell\"><\/span><span>নোটিশ<\/span><\/h2>\n      <p class=\"h\">হোম পেজের উপরে একটা বার্তা দেখাবে। কেউ OK চাপলে আর দেখাবে না (নতুন নোটিশ দিলে আবার দেখাবে)।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>নোটিশ চালু<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"nOn\"><i><\/i><\/label><\/div>\n      <label class=\"f\" for=\"nTitle\">শিরোনাম<\/label><input type=\"text\" id=\"nTitle\" maxlength=\"80\">\n      <label class=\"f\" for=\"nText\">বার্তা<\/label><textarea id=\"nText\" maxlength=\"600\"><\/textarea>\n      <div class=\"grid2\">\n        <div><label class=\"f\" for=\"nLink\">বাটনের লিংক (না দিলেও হবে)<\/label><input type=\"url\" id=\"nLink\" placeholder=\"https://t.me/...\"><\/div>\n        <div><label class=\"f\" for=\"nLinkText\">বাটনের লেখা<\/label><input type=\"text\" id=\"nLinkText\" maxlength=\"30\" placeholder=\"Join Telegram\"><\/div>\n      <\/div>\n    <\/div>\n  <\/section>\n\n  <!-- SERVERS -->\n  <section data-page=\"servers\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"server\"><\/span><span>সার্ভার<\/span><\/h2>\n      <p class=\"h\">বন্ধ করলে ওই সার্ভারের পোস্টার আর ডাউনলোড ফাইল ওয়েবসাইটে দেখাবে না।<\/p>\n      <div id=\"srvList\"><\/div>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"shield\"><\/span><span>সেকশন<\/span><\/h2>\n      <div class=\"row\"><div class=\"t\"><b>18+<\/b><span>বন্ধ করলে 18+ বাটন আর পেজ থাকবে না<\/span><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"secAdult\"><i><\/i><\/label><\/div>\n      <div class=\"row\"><div class=\"t\"><b>Live TV<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"secTv\"><i><\/i><\/label><\/div>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"rows\"><\/span><span>হোম পেজের সারি<\/span><\/h2>\n      <div id=\"rowList\"><\/div>\n    <\/div>\n  <\/section>\n\n  <!-- SITE -->\n  <section data-page=\"site\" hidden>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"power\"><\/span><span>সাইট বন্ধ (Maintenance)<\/span><\/h2>\n      <p class=\"h\">চালু করলে ওয়েবসাইটে শুধু এই বার্তা দেখাবে, আর কিছু না।<\/p>\n      <div class=\"row\"><div class=\"t\"><b>সাইট বন্ধ<\/b><\/div><label class=\"sw\"><input type=\"checkbox\" id=\"mOn\"><i><\/i><\/label><\/div>\n      <label class=\"f\" for=\"mTitle\">শিরোনাম<\/label><input type=\"text\" id=\"mTitle\" maxlength=\"80\" placeholder=\"Under maintenance\">\n      <label class=\"f\" for=\"mMsg\">বার্তা<\/label><textarea id=\"mMsg\" maxlength=\"600\" placeholder=\"We will be back soon.\"><\/textarea>\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"tag\"><\/span><span>সাইটের নাম<\/span><\/h2>\n      <label class=\"f\" for=\"siteName\">নাম (ট্যাবে আর পেজে দেখাবে)<\/label><input type=\"text\" id=\"siteName\" maxlength=\"40\">\n    <\/div>\n    <div class=\"card\">\n      <h2><span class=\"hi\" data-i=\"phone\"><\/span><span>অ্যাপ লিংক<\/span><\/h2>\n      <p class=\"h\">খালি রাখলে ওয়েবসাইটের নিজের /app.apk আর /tv.apk থাকবে।<\/p>\n      <label class=\"f\" for=\"apPhone\">ফোন অ্যাপ (APK) লিংক<\/label><input type=\"url\" id=\"apPhone\" placeholder=\"https://...\">\n      <label class=\"f\" for=\"apTv\">TV অ্যাপ (APK) লিংক<\/label><input type=\"url\" id=\"apTv\" placeholder=\"https://...\">\n    <\/div>\n  <\/section>\n  <\/main>\n  <\/div>\n<\/div>\n<div class=\"save\"><div class=\"save-in\"><span class=\"msg\" id=\"saveMsg\">পরিবর্তন করে \"সেভ\" চাপো। ১-২ মিনিটের মধ্যে ওয়েবসাইটে চলে আসবে।<\/span><button class=\"btn red\" id=\"saveBtn\"><i data-i=\"save\"><\/i><span>সেভ<\/span><\/button><\/div><\/div>\n<\/div>\n\n<div class=\"modal\" id=\"edModal\" hidden>\n  <div class=\"sheet\">\n    <div class=\"sheet-head\"><span class=\"hi\" data-i=\"pencil\"><\/span><h1 id=\"edName\">Edit<\/h1><button class=\"iconbtn\" id=\"edClose\" aria-label=\"বন্ধ\"><i data-i=\"x\"><\/i><\/button><\/div>\n    <div class=\"edhead\"><img id=\"edImg\" alt=\"\"><div style=\"flex:1\">\n      <label class=\"f\" for=\"eName\">নাম<\/label><input type=\"text\" id=\"eName\" maxlength=\"160\">\n      <div class=\"grid2\"><div><label class=\"f\" for=\"eYear\">সাল<\/label><input type=\"text\" id=\"eYear\" maxlength=\"4\"><\/div>\n      <div><label class=\"f\" for=\"eKind\">ধরন<\/label><select id=\"eKind\"><option value=\"\">আগের মতো<\/option><option value=\"movie\">Movie<\/option><option value=\"series\">Series<\/option><option value=\"anime\">Anime<\/option><\/select><\/div><\/div>\n    <\/div><\/div>\n    <label class=\"f\" for=\"ePoster\">পোস্টারের লিংক (খালি = আসলটা)<\/label><input type=\"url\" id=\"ePoster\">\n    <label class=\"f\" for=\"eCaption\">পোস্টারের উপর ছোট লেখা (যেমন NEW, HD)<\/label><input type=\"text\" id=\"eCaption\" maxlength=\"40\">\n    <div class=\"grid2\"><div><label class=\"f\" for=\"eRating\">Rating (IMDb, 0-10)<\/label><input type=\"number\" id=\"eRating\" min=\"0\" max=\"10\" step=\"0.1\" inputmode=\"decimal\"><\/div>\n    <div><label class=\"f\" for=\"eBadge\">Quality লেখা (যেমন WEB-DL, HDTC, 4K)<\/label><input type=\"text\" id=\"eBadge\" maxlength=\"14\"><\/div><\/div>\n    <label class=\"f\" for=\"eLang\">ভাষা (যেমন Hindi, Bangla Dub)<\/label><input type=\"text\" id=\"eLang\" maxlength=\"24\">\n    <label class=\"f\" for=\"eStory\">গল্প (Story line)<\/label><textarea id=\"eStory\" maxlength=\"1500\"><\/textarea>\n    <div class=\"sec\"><div class=\"sec-t\"><i data-i=\"eye\"><\/i>View<\/div>\n    <p class=\"h\">পোস্টারের নিচে যত View দেখাবে। ছবির পেজ খুললে আর ভিডিও চালালে নিজে থেকে বাড়ে। এখানে বাড়াতে বা কমাতে পারো।<\/p>\n    <div class=\"views-ed\"><button class=\"btn sm\" type=\"button\" data-vd=\"-1000\">-1K<\/button><button class=\"btn sm\" type=\"button\" data-vd=\"-100\">-100<\/button>\n    <input type=\"number\" id=\"eViews\" min=\"0\" step=\"1\" inputmode=\"numeric\" aria-label=\"View\">\n    <button class=\"btn sm\" type=\"button\" data-vd=\"100\">+100<\/button><button class=\"btn sm\" type=\"button\" data-vd=\"1000\">+1K<\/button><\/div><\/div>\n    <div class=\"sec\"><div class=\"sec-t\"><i data-i=\"sliders\"><\/i>ডাউনলোড আর Stream Quality (সব সার্ভার মিলিয়ে)<\/div>\n    <p class=\"h\">\"ফাইল দেখাও\" চাপলে সব সার্ভারের ফাইল আসবে। যেগুলোতে টিক থাকবে শুধু সেগুলো সাইটে দেখাবে।<\/p>\n    <button class=\"btn sm\" id=\"edLoad\"><i data-i=\"search\"><\/i>ফাইল দেখাও<\/button> <button class=\"btn sm\" id=\"edAll\"><i data-i=\"restore\"><\/i>সব আগের মতো<\/button>\n    <div id=\"edFiles\"><\/div><\/div>\n    <div class=\"sec\"><div class=\"sec-t\"><i data-i=\"link\"><\/i>নিজের লিংক<\/div>\n    <p class=\"h\">নিজের ডাউনলোড বা ভিডিও লিংক যোগ করো। সিরিজ হলে এপিসোড নম্বর দাও।<\/p>\n    <div id=\"edAdd\"><\/div>\n    <button class=\"btn add\" id=\"edAddBtn\"><i data-i=\"plus\"><\/i>লিংক যোগ করো<\/button><\/div>\n    <div style=\"display:flex;gap:10px;margin-top:18px\"><button class=\"btn red\" id=\"edSave\" style=\"flex:1\"><i data-i=\"save\"><\/i>সেভ<\/button><\/div>\n  <\/div>\n<\/div>\n\n<script>\n(function () {\n  \"use strict\";\n  var $ = function (id) { return document.getElementById(id); };\n  var BASE = location.pathname.replace(/\\/+$/, \"\");\n  var cfg = null, servers = [];\n  var ROWS = [[\"cont\",\"Continue Watching\"],[\"bangla\",\"New Bangla & Dubbed\"],[\"dubbed\",\"Bangla Dubbed\"],[\"mb\",\"Cinedor 1 সারি (MovieBox)\"],[\"bd\",\"Cinedor 3 সারি (BDHD, শুধু ডাউনলোড)\"],[\"s7\",\"New on Cinedor 7\"],[\"series\",\"Series\"],[\"anime\",\"Anime\"],[\"korean\",\"Korean\"],[\"hindi\",\"Hindi\"],[\"south\",\"South Indian\"],[\"hollywood\",\"Hollywood\"],[\"explore\",\"নিচের অংশ: পেজ, Collection, Categories, Genres, Languages\"]];\n  var KINDS = [[\"facebook\",\"Facebook Page\"],[\"fbgroup\",\"Facebook Group\"],[\"telegram\",\"Telegram\"],[\"youtube\",\"YouTube\"],[\"whatsapp\",\"WhatsApp\"],[\"instagram\",\"Instagram\"],[\"tiktok\",\"TikTok\"],[\"other\",\"অন্য\"]];\n  var dirty = false;\n  // Icons (24×24 line drawings), drawn here so the panel needs nothing from outside.\n  var ICONS = {\n    film: '<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4\"/>',\n    megaphone: '<path d=\"M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z\"/><path d=\"M16.5 8.5a5 5 0 0 1 0 7M19.5 5.5a9 9 0 0 1 0 13\"/>',\n    share: '<circle cx=\"18\" cy=\"5\" r=\"3\"/><circle cx=\"6\" cy=\"12\" r=\"3\"/><circle cx=\"18\" cy=\"19\" r=\"3\"/><path d=\"m8.6 13.5 6.8 4M15.4 6.5l-6.8 4\"/>',\n    bell: '<path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9\"/><path d=\"M10.3 21a1.9 1.9 0 0 0 3.4 0\"/>',\n    sliders: '<path d=\"M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6\"/>',\n    window: '<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 9h18M6.5 6.5h.01M9.5 6.5h.01\"/>',\n    server: '<rect x=\"3\" y=\"3\" width=\"18\" height=\"8\" rx=\"2\"/><rect x=\"3\" y=\"13\" width=\"18\" height=\"8\" rx=\"2\"/><path d=\"M7 7h.01M7 17h.01\"/>',\n    globe: '<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18\"/>',\n    logOut: '<path d=\"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9\"/>',\n    logIn: '<path d=\"M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3\"/>',\n    check: '<path d=\"M20 6 9 17l-5-5\"/>',\n    arrowUp: '<path d=\"M12 19V5M5 12l7-7 7 7\"/>',\n    eyeOff: '<path d=\"M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6\"/>',\n    eye: '<path d=\"M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>',\n    pin: '<path d=\"M12 17v5M9 3h6l-1 7 4 3v2H6v-2l4-3z\"/>',\n    flame: '<path d=\"M12 22c4 0 7-3 7-7 0-4-3-6.5-4-10-2 1.5-3.5 3.5-3.5 6-1-.8-1.8-2-2-3.5C6.5 9.5 5 12 5 15c0 4 3 7 7 7z\"/>',\n    pencil: '<path d=\"M4 20h4L19 9l-4-4L4 16z\"/><path d=\"m13.5 6.5 4 4\"/>',\n    trash: '<path d=\"M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6\"/>',\n    restore: '<path d=\"M3 12a9 9 0 1 0 3-6.7L3 8\"/><path d=\"M3 3v5h5\"/>',\n    search: '<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>',\n    plus: '<path d=\"M12 5v14M5 12h14\"/>',\n    x: '<path d=\"M6 6l12 12M18 6 6 18\"/>',\n    lock: '<rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>',\n    inbox: '<path d=\"M3 13h5l2 3h4l2-3h5\"/><path d=\"M5.5 5h13L21 13v6H3v-6z\"/>',\n    play: '<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m10 8.5 5.5 3.5-5.5 3.5z\"/>',\n    save: '<path d=\"M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z\"/><path d=\"M7 3v5h8M7 21v-7h10v7\"/>',\n    download: '<path d=\"M12 3v12M7 10l5 5 5-5M5 21h14\"/>',\n    phone: '<rect x=\"7\" y=\"2\" width=\"10\" height=\"20\" rx=\"2\"/><path d=\"M11 18h2\"/>',\n    tv: '<rect x=\"3\" y=\"6\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M8 2.5l4 3.5 4-3.5M8 21h8\"/>',\n    power: '<path d=\"M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0\"/>',\n    tag: '<path d=\"M3 12V3h9l9 9-9 9z\"/><circle cx=\"7.5\" cy=\"7.5\" r=\"1.5\"/>',\n    rows: '<rect x=\"3\" y=\"4\" width=\"18\" height=\"6\" rx=\"1.5\"/><rect x=\"3\" y=\"14\" width=\"18\" height=\"6\" rx=\"1.5\"/>',\n    layers: '<path d=\"m12 2 10 5-10 5L2 7z\"/><path d=\"m2 12 10 5 10-5M2 17l10 5 10-5\"/>',\n    shield: '<path d=\"M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z\"/>',\n    link: '<path d=\"M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1\"/>',\n    pointer: '<path d=\"M9 3v10l-2.5-2.5a1.8 1.8 0 0 0-2.5 2.5L9 18c1 1.5 2.5 3 5 3h1a5 5 0 0 0 5-5v-4a2 2 0 0 0-4 0v-1a2 2 0 0 0-4 0V3a1.5 1.5 0 0 0-3 0z\"/>',\n    chevL: '<path d=\"m15 6-6 6 6 6\"/>',\n    chevR: '<path d=\"m9 6 6 6-6 6\"/>',\n    info: '<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5M12 8h.01\"/>',\n    image: '<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><circle cx=\"9\" cy=\"9\" r=\"2\"/><path d=\"m21 15-5-5L5 21\"/>',\n    alert: '<path d=\"M12 3 2 20h20z\"/><path d=\"M12 10v4M12 17h.01\"/>',\n  };\n  function ic(name) {\n    var t = document.createElement(\"template\");\n    t.innerHTML = '<svg class=\"ic\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">' + (ICONS[name] || ICONS.info) + \"<\/svg>\";\n    return t.content.firstChild;\n  }\n  function fillIcons(root) {\n    (root || document).querySelectorAll(\"[data-i]\").forEach(function (x) {\n      if (x.firstChild && x.firstChild.nodeName === \"svg\") return;\n      var svg = ic(x.getAttribute(\"data-i\"));\n      if (x.tagName === \"I\") x.replaceWith(svg); else x.insertBefore(svg, x.firstChild);\n    });\n  }\n  fillIcons();\n\n  function toast(t, bad) {\n    var el = $(\"toast\"); el.innerHTML = \"\";\n    var b = el.appendChild(document.createElement(\"span\")); b.className = \"ti\";\n    if (bad) { b.style.background = \"var(--badsoft)\"; b.style.color = \"var(--bad)\"; }\n    b.appendChild(ic(bad ? \"alert\" : \"check\"));\n    el.appendChild(document.createTextNode(t));\n    el.classList.add(\"on\"); clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.remove(\"on\"); }, 2400);\n  }\n  function req(path, opt) {\n    opt = opt || {};\n    opt.headers = Object.assign({ \"X-Admin\": \"1\", \"Content-Type\": \"application/json\" }, opt.headers || {});\n    opt.credentials = \"same-origin\";\n    return fetch(BASE + path, opt).then(function (r) { return r.json().catch(function () { return { ok: false, error: \"HTTP \" + r.status }; }).then(function (j) { j._status = r.status; return j; }); });\n  }\n  function el(tag, attrs, kids) {\n    var e = document.createElement(tag);\n    for (var k in attrs || {}) { if (k === \"text\") e.textContent = attrs[k]; else if (k === \"value\") e.value = attrs[k]; else if (k === \"checked\") e.checked = !!attrs[k]; else e.setAttribute(k, attrs[k]); }\n    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });\n    return e;\n  }\n  function sw(checked, onchange) {\n    var i = el(\"input\", { type: \"checkbox\", checked: checked });\n    i.addEventListener(\"change\", function () { onchange(i.checked); mark(); });\n    return el(\"label\", { class: \"sw\" }, [i, el(\"i\")]);\n  }\n  function emptyBox(icon, text) { var h = el(\"span\", { class: \"hi\" }, [ic(icon)]); return el(\"div\", { class: \"empty\" }, [h, el(\"span\", { text: text })]); }\n  function mark() { dirty = true; $(\"saveMsg\").textContent = \"সেভ করা হয়নি এমন পরিবর্তন আছে।\"; $(\"saveMsg\").classList.add(\"dirty\"); }\n\n  // ---------- tabs ----------\n  $(\"tabs\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\".tab\"); if (!b) return;\n    document.querySelectorAll(\".tab\").forEach(function (x) { x.classList.toggle(\"on\", x === b); });\n    document.querySelectorAll(\"[data-page]\").forEach(function (s) { s.hidden = s.getAttribute(\"data-page\") !== b.getAttribute(\"data-tab\"); });\n    scrollTo(0, 0);\n  });\n\n  // ---------- simple fields ----------\n  var FIELDS = [\n    [\"adsOn\", \"ads.on\", \"b\"], [\"adPoster\", \"ads.where.poster\", \"b\"], [\"adPlay\", \"ads.where.play\", \"b\"], [\"adDownload\", \"ads.where.download\", \"b\"],\n    [\"adCool\", \"ads.cooldownMin\", \"n\"], [\"adDay\", \"ads.perDay\", \"n\"], [\"socialFooter\", \"socialFooter\", \"b\"],\n    [\"nOn\", \"notice.on\", \"b\"], [\"nTitle\", \"notice.title\"], [\"nText\", \"notice.text\"], [\"nLink\", \"notice.link\"], [\"nLinkText\", \"notice.linkText\"],\n    [\"secAdult\", \"sections.adult\", \"b\"], [\"secTv\", \"sections.liveTv\", \"b\"],\n    [\"mOn\", \"maintenance.on\", \"b\"], [\"mTitle\", \"maintenance.title\"], [\"mMsg\", \"maintenance.message\"], [\"siteName\", \"siteName\"],\n    [\"apPhone\", \"apps.phone\"], [\"apTv\", \"apps.tv\"], [\"collect\", \"collect\", \"b\"], [\"trAuto\", \"trend.auto\", \"b\"], [\"trTop\", \"trend.top\", \"n\"], [\"trDays\", \"trend.days\", \"n\"], [\"trNew\", \"trend.newest\", \"n\"],\n    [\"paOn\", \"popups.app.on\", \"b\"], [\"paTitle\", \"popups.app.title\"], [\"paText\", \"popups.app.text\"], [\"paDelay\", \"popups.app.delaySec\", \"n\"], [\"paDays\", \"popups.app.everyDays\", \"n\"],\n    [\"pcOn\", \"popups.custom.on\", \"b\"], [\"pcImage\", \"popups.custom.image\"], [\"pcTitle\", \"popups.custom.title\"], [\"pcText\", \"popups.custom.text\"], [\"pcButton\", \"popups.custom.button\"],\n    [\"pcLink\", \"popups.custom.link\"], [\"pcDelay\", \"popups.custom.delaySec\", \"n\"], [\"pcHours\", \"popups.custom.everyHours\", \"n\"], [\"pcWhere\", \"popups.custom.where\"],\n    [\"ppOn\", \"popups.promo.on\", \"b\"], [\"ppText\", \"popups.promo.text\"], [\"ppSub\", \"popups.promo.sub\"], [\"ppButton\", \"popups.promo.button\"], [\"ppLink\", \"popups.promo.link\"], [\"ppSec\", \"popups.promo.sec\", \"n\"],\n  ];\n  function getP(o, p) { return p.split(\".\").reduce(function (a, k) { return a == null ? a : a[k]; }, o); }\n  function setP(o, p, v) { var ks = p.split(\".\"), last = ks.pop(); ks.forEach(function (k) { if (!o[k] || typeof o[k] !== \"object\") o[k] = {}; o = o[k]; }); o[last] = v; }\n  FIELDS.forEach(function (f) {\n    var e = $(f[0]);\n    e.addEventListener(f[2] === \"b\" || e.tagName === \"SELECT\" ? \"change\" : \"input\", function () {\n      setP(cfg, f[1], f[2] === \"b\" ? e.checked : f[2] === \"n\" ? Number(e.value || 0) : e.value);\n      mark();\n    });\n  });\n\n  // ---------- lists ----------\n  function drawAds() {\n    var box = $(\"adList\"); box.innerHTML = \"\";\n    if (!cfg.ads.links.length) box.appendChild(emptyBox(\"link\", \"এখনো কোনো লিংক নাই।\"));\n    cfg.ads.links.forEach(function (x, i) {\n      var u = el(\"input\", { type: \"url\", value: x.url || \"\", placeholder: \"https://...\" });\n      u.addEventListener(\"input\", function () { x.url = u.value; mark(); });\n      var n = el(\"input\", { type: \"text\", value: x.label || \"\", placeholder: \"নাম (যেমন Adsterra 1)\", maxlength: \"40\" });\n      n.addEventListener(\"input\", function () { x.label = n.value; mark(); });\n      var del = el(\"button\", { class: \"btn x\", type: \"button\", title: \"মুছো\", \"aria-label\": \"মুছো\" }, [ic(\"trash\")]);\n      del.addEventListener(\"click\", function () { cfg.ads.links.splice(i, 1); mark(); drawAds(); });\n      box.appendChild(el(\"div\", { class: \"item\" }, [\n        el(\"div\", { class: \"two\" }, [n, u]),\n        el(\"div\", { class: \"side\" }, [sw(x.on !== false, function (v) { x.on = v; }), del]),\n      ]));\n    });\n  }\n  function drawSocial() {\n    var box = $(\"socList\"); box.innerHTML = \"\";\n    if (!cfg.social.length) box.appendChild(emptyBox(\"share\", \"এখনো কোনো লিংক নাই।\"));\n    cfg.social.forEach(function (x, i) {\n      var k = el(\"select\", {}, KINDS.map(function (kv) { var o = el(\"option\", { value: kv[0], text: kv[1] }); if (kv[0] === x.kind) o.selected = true; return o; }));\n      k.addEventListener(\"change\", function () { x.kind = k.value; mark(); });\n      var u = el(\"input\", { type: \"url\", value: x.url || \"\", placeholder: \"https://facebook.com/...\" });\n      u.addEventListener(\"input\", function () { x.url = u.value; mark(); });\n      var n = el(\"input\", { type: \"text\", value: x.label || \"\", placeholder: \"বাটনের লেখা (না দিলেও হবে)\", maxlength: \"40\" });\n      n.addEventListener(\"input\", function () { x.label = n.value; mark(); });\n      var ad = el(\"input\", { type: \"checkbox\", checked: !!x.inAds });\n      ad.addEventListener(\"change\", function () { x.inAds = ad.checked; mark(); });\n      var del = el(\"button\", { class: \"btn x\", type: \"button\", title: \"মুছো\", \"aria-label\": \"মুছো\" }, [ic(\"trash\")]);\n      del.addEventListener(\"click\", function () { cfg.social.splice(i, 1); mark(); drawSocial(); });\n      box.appendChild(el(\"div\", { class: \"item\" }, [\n        el(\"div\", { class: \"two\" }, [k, u]), del,\n        el(\"div\", { class: \"full two\" }, [n, el(\"label\", { class: \"chk\" }, [ad, el(\"span\", { text: \"বিজ্ঞাপনের সাথে ঘুরে ঘুরে খুলবে\" })])]),\n      ]));\n    });\n  }\n  function drawSwitches() {\n    var sb = $(\"srvList\"); sb.innerHTML = \"\";\n    servers.forEach(function (s) {\n      sb.appendChild(el(\"div\", { class: \"row\" }, [el(\"div\", { class: \"t\" }, [el(\"b\", { text: s[1] })]), sw(cfg.servers[s[0]] !== false, function (v) { cfg.servers[s[0]] = v; })]));\n    });\n    var rb = $(\"rowList\"); rb.innerHTML = \"\";\n    ROWS.forEach(function (r) {\n      rb.appendChild(el(\"div\", { class: \"row\" }, [el(\"div\", { class: \"t\" }, [el(\"b\", { text: r[1] })]), sw(cfg.sections.rows[r[0]] !== false, function (v) { cfg.sections.rows[r[0]] = v; })]));\n    });\n  }\n  $(\"adAdd\").addEventListener(\"click\", function () { cfg.ads.links.push({ label: \"\", url: \"\", on: true }); mark(); drawAds(); });\n  $(\"socAdd\").addEventListener(\"click\", function () { cfg.social.push({ kind: \"facebook\", label: \"\", url: \"\", inAds: false }); mark(); drawSocial(); });\n\n  function fill() {\n    FIELDS.forEach(function (f) { var e = $(f[0]), v = getP(cfg, f[1]); if (f[2] === \"b\") e.checked = !!v; else e.value = v == null ? \"\" : v; });\n    drawAds(); drawSocial(); drawSwitches(); drawRules();\n    document.querySelectorAll(\"input[name=mode]\").forEach(function (r) { r.checked = r.value === (cfg.mode || \"all\"); });\n    $(\"savedAt\").textContent = cfg.saved ? \"শেষ সেভ: \" + new Date(cfg.saved).toLocaleString() : \"এখনো সেভ করা হয়নি\";\n  }\n\n  // ---------- save ----------\n  function badUrl(u) { return u && !/^https?:\\/\\/[^\\s]+\\.[^\\s]+/i.test(u); }\n  $(\"saveBtn\").addEventListener(\"click\", function () {\n    var bad = cfg.ads.links.concat(cfg.social).filter(function (x) { return badUrl(x.url); });\n    if (badUrl(cfg.popups.custom.image) || badUrl(cfg.popups.custom.link) || badUrl(cfg.popups.promo.link) || badUrl(cfg.notice.link) || badUrl(cfg.apps.phone) || badUrl(cfg.apps.tv) || bad.length) { toast(\"একটা লিংক ঠিক নাই — https:// দিয়ে শুরু করো\", true); return; }\n    var psig = [cfg.popups.custom.title, cfg.popups.custom.text, cfg.popups.custom.image, cfg.popups.custom.link].join(\"|\");\n    if (psig !== (cfg._psig || \"\")) cfg.popups.custom.id = \"p\" + Date.now();\n    if (cfg.notice.on) {\n      var sig = cfg.notice.title + \"|\" + cfg.notice.text + \"|\" + cfg.notice.link;\n      if (sig !== (cfg._nsig || \"\")) cfg.notice.id = \"n\" + Date.now();\n    }\n    var b = $(\"saveBtn\"), bl = b.querySelector(\"span\"); b.disabled = true; bl.textContent = \"সেভ হচ্ছে…\";\n    req(\"/config\", { method: \"POST\", body: JSON.stringify({ config: cfg }) }).then(function (j) {\n      b.disabled = false; bl.textContent = \"সেভ\";\n      if (j._status === 401) { showLogin(); return; }\n      if (!j.ok) { toast(j.error || \"সেভ হয়নি\", true); return; }\n      load(j.config); dirty = false;\n      $(\"saveMsg\").textContent = \"সেভ হয়েছে। ১-২ মিনিটের মধ্যে ওয়েবসাইটে চলে আসবে।\"; $(\"saveMsg\").classList.remove(\"dirty\");\n      toast(\"সেভ হয়েছে\");\n    }, function () { b.disabled = false; bl.textContent = \"সেভ\"; toast(\"ইন্টারনেট নাই?\", true); });\n  });\n  addEventListener(\"beforeunload\", function (e) { if (dirty) { e.preventDefault(); e.returnValue = \"\"; } });\n\n  // ---------- login ----------\n  function load(c) {\n    cfg = c;\n    cfg._nsig = cfg.notice.title + \"|\" + cfg.notice.text + \"|\" + cfg.notice.link;\n    cfg._psig = [cfg.popups.custom.title, cfg.popups.custom.text, cfg.popups.custom.image, cfg.popups.custom.link].join(\"|\");\n    fill();\n  }\n  function showLogin() { $(\"app\").hidden = true; $(\"loginBox\").hidden = false; $(\"pw\").focus(); }\n  function start() {\n    req(\"/config\").then(function (j) {\n      if (j._status === 401) { showLogin(); return; }\n      if (!j.ok) { showLogin(); $(\"loginErr\").textContent = j.error || \"Error\"; return; }\n      servers = j.servers || [];\n      servers.forEach(function (s) { SRV_NAME[s[0]] = s[1]; if (!$(\"tsrc\").querySelector('option[value=\"' + s[0] + '\"]')) $(\"tsrc\").appendChild(el(\"option\", { value: s[0], text: s[1] })); });\n      load(j.config);\n      loadTitles();\n      $(\"loginBox\").hidden = true; $(\"app\").hidden = false;\n    }, function () { showLogin(); $(\"loginErr\").textContent = \"ইন্টারনেট নাই?\"; });\n  }\n  function login() {\n    $(\"loginErr\").textContent = \"\";\n    req(\"/login\", { method: \"POST\", body: JSON.stringify({ password: $(\"pw\").value }) }).then(function (j) {\n      if (!j.ok) { $(\"loginErr\").textContent = j.error === \"Wrong password\" ? \"পাসওয়ার্ড ভুল\" : j.error || \"হয়নি\"; return; }\n      $(\"pw\").value = \"\"; start();\n    });\n  }\n  $(\"loginBtn\").addEventListener(\"click\", login);\n  $(\"pw\").addEventListener(\"keydown\", function (e) { if (e.key === \"Enter\") login(); });\n  $(\"logout\").addEventListener(\"click\", function () { req(\"/logout\", { method: \"POST\" }).then(function () { dirty = false; showLogin(); }); });\n  // ---------- posters ----------\n  var SRV_NAME = {};\n  var ST_TABS = [[\"pending\",\"জমা\",\"inbox\"],[\"live\",\"সাইটে আছে\",\"play\"],[\"pinned\",\"Pinned\",\"pin\"],[\"trending\",\"Trending\",\"flame\"],[\"hidden\",\"লুকানো\",\"eyeOff\"],[\"deleted\",\"মুছে ফেলা\",\"trash\"]];\n  var T = { status: \"pending\", q: \"\", src: \"\", page: 1, total: 0, items: [], counts: {}, sel: {} };\n  function api(name, query, body) {\n    return req(\"/api/\" + name + (query ? \"?\" + query : \"\"), body ? { method: \"POST\", body: JSON.stringify(body) } : {}).then(function (j) {\n      if (j._status === 401) { showLogin(); throw new Error(\"login\"); }\n      return j;\n    });\n  }\n  function drawChips() {\n    var box = $(\"stChips\"); box.innerHTML = \"\";\n    ST_TABS.forEach(function (s) {\n      var b = el(\"button\", { class: \"chip\" + (T.status === s[0] ? \" on\" : \"\"), type: \"button\" }, [el(\"span\", { class: \"cl\" }, [ic(s[2]), el(\"span\", { text: s[1] })]), el(\"b\", { text: String(T.counts[s[0]] || 0) })]);\n      b.addEventListener(\"click\", function () { T.status = s[0]; T.page = 1; T.sel = {}; loadTitles(); });\n      box.appendChild(b);\n    });\n  }\n  function loadTitles() {\n    drawChips();\n    $(\"tList\").innerHTML = \"\"; $(\"tList\").appendChild(emptyBox(\"film\", \"লোড হচ্ছে…\"));\n    var q = \"status=\" + T.status + \"&page=\" + T.page + \"&q=\" + encodeURIComponent(T.q) + \"&src=\" + T.src;\n    return api(\"titles\", q).then(function (j) {\n      if (!j.ok) { $(\"tList\").innerHTML = \"\"; $(\"tList\").appendChild(el(\"p\", { class: \"err\", text: j.error || \"Error\" })); return; }\n      T.items = j.items; T.total = j.total; T.counts = j.counts || {};\n      drawChips(); drawTitles();\n    }).catch(function () {});\n  }\n  function act(keys, action) {\n    return api(\"act\", \"\", { keys: keys, action: action }).then(function (j) {\n      if (!j.ok) { toast(j.error || \"হয়নি\", true); return; }\n      toast({ add: \"সাইটে যোগ হয়েছে\", top: \"সবার উপরে আনা হয়েছে\", hide: \"লুকানো হয়েছে\", delete: \"মুছে ফেলা হয়েছে\", pending: \"জমা তে ফেরত গেছে\", pin: \"Pin হয়েছে\", unpin: \"Pin তুলে দেওয়া হয়েছে\", trend: \"Trending এ দেওয়া হয়েছে\", untrend: \"Trending তুলে দেওয়া হয়েছে\" }[action] || \"হয়েছে\");\n      T.sel = {}; loadTitles();\n    }).catch(function () {});\n  }\n  function fmtN(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\\.0$/, \"\") + \"M\" : n >= 1000 ? (n / 1000).toFixed(n >= 1e4 ? 1 : 2).replace(/\\.?0+$/, \"\") + \"K\" : String(n); }\n  function drawTitles() {\n    var box = $(\"tList\"); box.innerHTML = \"\";\n    if (!T.items.length) box.appendChild(emptyBox(T.status === \"pending\" ? \"inbox\" : \"film\", T.status === \"pending\" ? \"এখন জমা কিছু নাই। ওয়েবসাইটে নতুন পোস্টার আসলে এখানে চলে আসবে।\" : \"এখানে কিছু নাই।\"));\n    T.items.forEach(function (x) {\n      var it = x.it || {}, e = x.e || {};\n      var name = e.name || it.name || it.title || \"\";\n      var img = (e.poster || it.poster) ? el(\"img\", { src: e.poster || it.poster, alt: \"\", loading: \"lazy\", referrerpolicy: \"no-referrer\" }) : el(\"div\", { class: \"ph\" }, [ic(\"image\")]);\n      var cb = el(\"input\", { type: \"checkbox\", checked: !!T.sel[x.k] });\n      cb.addEventListener(\"change\", function () { if (cb.checked) T.sel[x.k] = 1; else delete T.sel[x.k]; drawBulk(); });\n      function badge(cls, icon, text) { return el(\"span\", { class: \"badge \" + cls }, [icon ? ic(icon) : null, el(\"span\", { text: text })]); }\n      var badges = el(\"div\", { class: \"tags\" }, [\n        badge(x.s, { pending: \"inbox\", live: \"play\", hidden: \"eyeOff\", deleted: \"trash\" }[x.s], { pending: \"জমা\", live: \"সাইটে\", hidden: \"লুকানো\", deleted: \"মুছে ফেলা\" }[x.s] || x.s),\n        x.pin ? badge(\"pin\", \"pin\", \"Pinned\") : null,\n        x.tr ? badge(\"tr\", \"flame\", \"Trending\") : null,\n        (Object.keys(e).length || (x.q && Object.keys(x.q).length)) ? badge(\"\", \"pencil\", \"Edit করা\") : null,\n        it.adult ? badge(\"adult\", \"\", \"18+\") : null,\n      ]);\n      var acts = el(\"div\", { class: \"acts\" });\n      // label \"\" = a button with only its icon (the name shows on long press / hover).\n      function b(icon, label, cls, action, tip) {\n        var bt = el(\"button\", { class: \"btn sm \" + (label ? \"\" : \"ib \") + (cls || \"\"), type: \"button\", title: tip || label, \"aria-label\": tip || label }, [ic(icon), label ? el(\"span\", { text: label }) : null]);\n        bt.addEventListener(\"click\", function () { action === \"edit\" ? openEdit(x) : act([x.k], action); });\n        acts.appendChild(bt);\n      }\n      if (x.s === \"pending\" || x.s === \"hidden\") b(\"check\", \"Add\", \"green\", \"add\");\n      if (x.s === \"live\") b(\"arrowUp\", \"উপরে আনো\", \"\", \"top\");\n      if (x.s === \"deleted\") b(\"restore\", \"ফেরত আনো\", \"\", \"pending\");\n      b(\"pencil\", \"Edit\", \"\", \"edit\");\n      if (x.s !== \"hidden\" && x.s !== \"deleted\") b(\"eyeOff\", \"\", \"\", \"hide\", \"লুকাও\");\n      b(\"pin\", \"\", \"pin\" + (x.pin ? \" on\" : \"\"), x.pin ? \"unpin\" : \"pin\", x.pin ? \"Pin তুলে দাও\" : \"Pin করো\");\n      b(\"flame\", \"\", \"tr\" + (x.tr ? \" on\" : \"\"), x.tr ? \"untrend\" : \"trend\", x.tr ? \"Trending তুলে দাও\" : \"Trending করো\");\n      if (x.s !== \"deleted\") b(\"trash\", \"\", \"del\", \"delete\", \"মুছো\");\n      box.appendChild(el(\"div\", { class: \"trow\" }, [cb, img, el(\"div\", { class: \"ti\" }, [\n        el(\"b\", { text: name + (e.year || it.year ? \" (\" + (e.year || it.year) + \")\" : \"\") }),\n        el(\"small\", {}, [el(\"span\", { text: (SRV_NAME[it.src] || it.src || \"\") + \" · \" + ({ movie: \"Movie\", series: \"Series\", anime: \"Anime\" }[e.kind || it.kind] || \"\") + ((e.lang || it.lang) ? \" · \" + (e.lang || it.lang) : \"\") + \" · \" }), el(\"span\", { class: \"vw\" }, [ic(\"eye\"), el(\"span\", { text: fmtN(x.views || 0) })])]),\n        badges, acts,\n      ])]));\n    });\n    var pages = Math.max(1, Math.ceil(T.total / 40));\n    $(\"tPage\").textContent = T.page + \" / \" + pages + \" (\" + T.total + \")\";\n    $(\"tPrev\").disabled = T.page <= 1; $(\"tNext\").disabled = T.page >= pages;\n    drawBulk();\n  }\n  function drawBulk() {\n    var n = Object.keys(T.sel).length;\n    $(\"bulk\").hidden = !n; $(\"bulkN\").textContent = n + \" টা বাছাই করা:\";\n  }\n  $(\"bulk\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-bulk]\"); if (!b) return;\n    var a = b.getAttribute(\"data-bulk\");\n    if (a === \"clear\") { T.sel = {}; drawTitles(); return; }\n    act(Object.keys(T.sel), a);\n  });\n  $(\"tPrev\").addEventListener(\"click\", function () { if (T.page > 1) { T.page--; loadTitles(); scrollTo(0, 0); } });\n  $(\"tNext\").addEventListener(\"click\", function () { T.page++; loadTitles(); scrollTo(0, 0); });\n  var tqT = 0;\n  $(\"tq\").addEventListener(\"input\", function () { clearTimeout(tqT); tqT = setTimeout(function () { T.q = $(\"tq\").value.trim(); T.page = 1; loadTitles(); }, 400); });\n  $(\"tsrc\").addEventListener(\"change\", function () { T.src = $(\"tsrc\").value; T.page = 1; loadTitles(); });\n  document.querySelectorAll('input[name=mode]').forEach(function (r) { r.addEventListener(\"change\", function () { if (r.checked) { cfg.mode = r.value; mark(); } }); });\n\n  // ---------- edit one title ----------\n  var ED = null;\n  var sigOf = function (f) { return f.src + \"|\" + f.quality + (f.size ? \"|\" + f.size : \"\"); };\n  function openEdit(x) {\n    ED = { x: x, files: null, q: JSON.parse(JSON.stringify(x.q || {})) };\n    var it = x.it || {}, e = x.e || {};\n    $(\"edName\").textContent = it.name || it.title || \"Edit\";\n    setEdImg(e.poster || it.poster || \"\");\n    $(\"eName\").value = e.name || \"\"; $(\"eName\").placeholder = it.name || it.title || \"\";\n    $(\"eYear\").value = e.year || \"\"; $(\"eYear\").placeholder = it.year || \"\";\n    $(\"eKind\").value = e.kind || \"\";\n    $(\"ePoster\").value = e.poster || \"\"; $(\"ePoster\").placeholder = it.poster || \"https://...\";\n    $(\"eCaption\").value = e.caption || \"\"; $(\"eStory\").value = e.story || \"\";\n    $(\"eRating\").value = e.rating || \"\"; $(\"eRating\").placeholder = it.rating || \"\";\n    $(\"eBadge\").value = e.badge || \"\"; $(\"eLang\").value = e.lang || \"\"; $(\"eLang\").placeholder = it.lang || \"\";\n    $(\"eViews\").value = x.views || 0; ED.views0 = x.views || 0;\n    ED.q.add = ED.q.add || [];\n    $(\"edFiles\").innerHTML = (ED.q.dl || ED.q.st) ? '<p class=\"h\">এই মুভির Quality বাছাই করা আছে। দেখতে \"ফাইল দেখাও\" চাপো।<\/p>' : \"\";\n    drawAdd();\n    $(\"edModal\").hidden = false; document.body.style.overflow = \"hidden\";\n  }\n  function closeEdit() { $(\"edModal\").hidden = true; document.body.style.overflow = \"\"; ED = null; }\n  $(\"edClose\").addEventListener(\"click\", closeEdit);\n  $(\"ePoster\").addEventListener(\"input\", function () { setEdImg($(\"ePoster\").value || (ED.x.it || {}).poster || \"\"); });\n  // No poster (or a broken link): an empty frame, not a broken-image icon.\n  function setEdImg(u) { var im = $(\"edImg\"); im.style.visibility = \"hidden\"; if (u) { im.onload = function () { im.style.visibility = \"\"; }; im.src = u; } else im.removeAttribute(\"src\"); }\n  $(\"edLoad\").addEventListener(\"click\", function () {\n    var it = ED.x.it || {};\n    $(\"edFiles\").innerHTML = '<p class=\"h\">সব সার্ভার থেকে খোঁজা হচ্ছে… (৩০ সেকেন্ড পর্যন্ত লাগতে পারে)<\/p>';\n    api(\"files\", \"src=\" + encodeURIComponent(it.src) + \"&id=\" + encodeURIComponent(it.path || it.id)).then(function (j) {\n      if (!ED) return;\n      if (!j.ok) { $(\"edFiles\").innerHTML = \"\"; $(\"edFiles\").appendChild(el(\"p\", { class: \"err\", text: j.error || \"পাওয়া যায়নি\" })); return; }\n      ED.files = j; drawFiles();\n    }).catch(function () {});\n  });\n  $(\"edAll\").addEventListener(\"click\", function () { delete ED.q.dl; delete ED.q.st; if (ED.files) drawFiles(); else $(\"edFiles\").innerHTML = '<p class=\"h\">সব Quality আগের মতো দেখাবে।<\/p>'; });\n  function drawFiles() {\n    var box = $(\"edFiles\"); box.innerHTML = \"\";\n    [[\"dl\", \"ডাউনলোড\", ED.files.downloads], [\"st\", \"Stream (প্লেয়ার)\", ED.files.streams]].forEach(function (g) {\n      box.appendChild(el(\"div\", { class: \"sub\", text: g[1] + \" · \" + g[2].length + \" টা\" }));\n      if (!g[2].length) box.appendChild(el(\"p\", { class: \"h\", text: \"কিছু পাওয়া যায়নি\" }));\n      g[2].forEach(function (f) {\n        var s = sigOf(f);\n        var on = !Array.isArray(ED.q[g[0]]) || ED.q[g[0]].indexOf(s) >= 0 || ED.q[g[0]].indexOf(f.src + \"|\" + f.quality) >= 0;\n        var c = el(\"input\", { type: \"checkbox\", checked: on });\n        c.addEventListener(\"change\", function () {\n          var all = g[2].map(sigOf);\n          var cur = Array.isArray(ED.q[g[0]]) ? ED.q[g[0]].slice() : all.slice();\n          if (c.checked) { if (cur.indexOf(s) < 0) cur.push(s); } else cur = cur.filter(function (v) { return v !== s && v !== f.src + \"|\" + f.quality; });\n          if (cur.length >= all.length && all.every(function (v) { return cur.indexOf(v) >= 0; })) delete ED.q[g[0]]; else ED.q[g[0]] = cur;\n        });\n        box.appendChild(el(\"label\", { class: \"frow\" }, [c, el(\"b\", { text: f.quality || \"?\" }), el(\"small\", { text: [f.server, f.size, f.format].filter(Boolean).join(\" · \") })]));\n      });\n    });\n  }\n  function drawAdd() {\n    var box = $(\"edAdd\"); box.innerHTML = \"\";\n    ED.q.add.forEach(function (a, i) {\n      var t = el(\"select\", {}, [el(\"option\", { value: \"dl\", text: \"ডাউনলোড\" }), el(\"option\", { value: \"st\", text: \"Stream\" })]); t.value = a.t || \"dl\";\n      t.addEventListener(\"change\", function () { a.t = t.value; });\n      var q = el(\"input\", { type: \"text\", value: a.quality || \"\", placeholder: \"1080p\", maxlength: \"20\" }); q.addEventListener(\"input\", function () { a.quality = q.value; });\n      var z = el(\"input\", { type: \"text\", value: a.size || \"\", placeholder: \"1.2 GB\", maxlength: \"20\" }); z.addEventListener(\"input\", function () { a.size = z.value; });\n      var u = el(\"input\", { type: \"url\", value: a.url || \"\", placeholder: \"https://...mp4\" }); u.addEventListener(\"input\", function () { a.url = u.value; });\n      var ep = el(\"input\", { type: \"number\", value: a.ep || \"\", placeholder: \"এপিসোড\", min: \"0\" }); ep.addEventListener(\"input\", function () { a.ep = Number(ep.value || 0); });\n      var d = el(\"button\", { class: \"btn x\", type: \"button\", title: \"মুছো\", \"aria-label\": \"মুছো\" }, [ic(\"trash\")]); d.addEventListener(\"click\", function () { ED.q.add.splice(i, 1); drawAdd(); });\n      box.appendChild(el(\"div\", { class: \"item\" }, [el(\"div\", { class: \"full grid2\" }, [t, q, z, ep]), u, d]));\n    });\n  }\n  document.querySelectorAll(\"[data-vd]\").forEach(function (bt) {\n    bt.addEventListener(\"click\", function () { var v = Math.max(0, (parseInt($(\"eViews\").value, 10) || 0) + Number(bt.getAttribute(\"data-vd\"))); $(\"eViews\").value = v; });\n  });\n  $(\"edAddBtn\").addEventListener(\"click\", function () { ED.q.add.push({ t: \"dl\", quality: \"\", size: \"\", url: \"\", ep: 0 }); drawAdd(); });\n  $(\"edSave\").addEventListener(\"click\", function () {\n    var bad = ED.q.add.filter(function (a) { return badUrl(a.url) || !a.url; });\n    if (badUrl($(\"ePoster\").value) || bad.length) { toast(\"একটা লিংক ঠিক নাই — https:// দিয়ে শুরু করো\", true); return; }\n    var e = { name: $(\"eName\").value.trim(), year: $(\"eYear\").value.trim(), kind: $(\"eKind\").value, poster: $(\"ePoster\").value.trim(), caption: $(\"eCaption\").value.trim(), story: $(\"eStory\").value.trim(),\n      rating: $(\"eRating\").value.trim(), badge: $(\"eBadge\").value.trim(), lang: $(\"eLang\").value.trim() };\n    var vw = parseInt($(\"eViews\").value, 10);\n    var body = { k: ED.x.k, e: e, q: ED.q };\n    if (Number.isFinite(vw) && vw >= 0 && vw !== ED.views0) body.views = vw;\n    api(\"edit\", \"\", body).then(function (j) {\n      if (!j.ok) { toast(j.error || \"হয়নি\", true); return; }\n      toast(\"সেভ হয়েছে\"); closeEdit(); loadTitles();\n    }).catch(function () {});\n  });\n\n  // ---------- quality rules ----------\n  var QS = [\"Auto\", \"360p\", \"480p\", \"720p\", \"1080p\", \"2160p\", \"4K\"];\n  function drawRules() {\n    [[\"dl\", \"qDlSrc\", \"qDlQ\"], [\"st\", \"qStSrc\", \"qStQ\"]].forEach(function (g) {\n      var r = cfg.quality[g[0]];\n      var sb = $(g[1]); sb.innerHTML = \"\";\n      servers.forEach(function (s) {\n        var c = el(\"input\", { type: \"checkbox\", checked: r.offSrc.indexOf(s[0]) < 0 });\n        c.addEventListener(\"change\", function () { r.offSrc = r.offSrc.filter(function (v) { return v !== s[0]; }); if (!c.checked) r.offSrc.push(s[0]); mark(); });\n        sb.appendChild(el(\"label\", {}, [c, el(\"span\", { text: s[1] })]));\n      });\n      var qb = $(g[2]); qb.innerHTML = \"\";\n      QS.forEach(function (q) {\n        var c = el(\"input\", { type: \"checkbox\", checked: r.offQ.indexOf(q) < 0 });\n        c.addEventListener(\"change\", function () { r.offQ = r.offQ.filter(function (v) { return v !== q; }); if (!c.checked) r.offQ.push(q); mark(); });\n        qb.appendChild(el(\"label\", {}, [c, el(\"span\", { text: q })]));\n      });\n    });\n  }\n  start();\n})();\n<\/script>\n<\/body>\n<\/html>\n";

const ADMIN_HTML = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<meta name=\"robots\" content=\"noindex, nofollow\">\n<title>Cinedor API control<\/title>\n<style>\n:root{\n  --bg:#0b0b0d; --card:#17171b; --line:#26262c; --field:#0f0f12;\n  --text:#f2f2f3; --mute:#a3a3ab; --red:#e50914; --red-dim:#7a0a10;\n  --ok:#2fbf71; --bad:#ff5a5f; --warn:#f5b13d;\n}\n*{box-sizing:border-box}\nhtml,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;-webkit-text-size-adjust:100%}\nbody{min-height:100vh}\nbutton,input,select{font:inherit;color:inherit}\n.wrap{max-width:980px;margin:0 auto;padding:0 16px 40px}\nheader{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line)}\n.top{display:flex;align-items:center;gap:12px;max-width:980px;margin:0 auto;padding:12px 16px}\n.brand{font-weight:800;font-size:18px;letter-spacing:.2px}\n.brand b{color:var(--red)}\n.live{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--mute);margin-left:auto}\n.dot{width:8px;height:8px;border-radius:50%;background:var(--ok);display:inline-block}\n.dot.bad{background:var(--bad)} .dot.off{background:#5b5b63}\n.tabs{display:flex;gap:8px;overflow-x:auto;max-width:980px;margin:0 auto;padding:0 16px 12px;scrollbar-width:none}\n.tabs::-webkit-scrollbar{display:none}\n.tab{flex:none;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:7px 14px;cursor:pointer;color:var(--mute)}\n.tab.on{color:var(--text);border-color:var(--red)}\n.btn{background:var(--red);color:#fff;border:0;border-radius:999px;padding:9px 16px;font-weight:600;cursor:pointer;white-space:nowrap}\n.btn.sm{padding:6px 12px;font-size:13px}\n.btn:disabled{opacity:.5;cursor:default}\n.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;margin-top:16px}\n.card h2{font-size:15px;margin:0 0 12px;font-weight:700}\n.muted{color:var(--mute)}\n.small{font-size:13px}\n.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}\n@media (min-width:720px){.tiles{grid-template-columns:repeat(4,minmax(0,1fr))}}\n.tile{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px}\n.tile .k{font-size:13px;color:var(--mute)}\n.tile .v{font-size:28px;font-weight:800;margin-top:2px;font-variant-numeric:tabular-nums}\n.tile .s{font-size:12px;color:var(--mute)}\n.chart{position:relative;height:170px;display:flex;align-items:flex-end;gap:2px;padding-top:8px;border-bottom:1px solid var(--line)}\n.bar{flex:1;min-width:0;height:100%;display:flex;align-items:flex-end;cursor:pointer;position:relative}\n.bar i{display:block;width:100%;background:var(--red);border-radius:4px 4px 0 0;min-height:0}\n.bar:hover i,.bar.on i{background:#ff3b45}\n.axis{display:flex;gap:2px;font-size:11px;color:var(--mute);margin-top:4px}\n.axis span{flex:1;text-align:center;min-width:0;overflow:hidden}\n.tip{position:absolute;top:0;transform:translateX(-50%);background:#000;border:1px solid var(--line);border-radius:10px;padding:6px 10px;font-size:12px;white-space:nowrap;pointer-events:none;z-index:2}\n.rows{display:flex;flex-direction:column;gap:8px}\n.row{display:flex;align-items:center;gap:10px;min-width:0}\n.row .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.row .num{font-variant-numeric:tabular-nums;color:var(--mute)}\n.grid2{display:grid;gap:16px}\n@media (min-width:720px){.grid2{grid-template-columns:1fr 1fr}}\nlabel.f{display:block;font-size:13px;color:var(--mute);margin:10px 0 4px}\ninput.i,select.i{width:100%;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 12px;outline:none}\ninput.i:focus,select.i:focus{border-color:var(--red)}\n.chips{display:flex;flex-wrap:wrap;gap:8px}\n.chip{border:1px solid var(--line);background:var(--field);border-radius:999px;padding:6px 12px;cursor:pointer;font-size:13px;color:var(--mute)}\n.chip.on{border-color:var(--red);color:var(--text)}\n.pgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px}\n@media (min-width:560px){.pgrid{grid-template-columns:repeat(4,minmax(0,1fr))}}\n@media (min-width:900px){.pgrid{grid-template-columns:repeat(6,minmax(0,1fr))}}\n.pc{background:none;border:0;padding:0;text-align:left;cursor:pointer;min-width:0}\n.pc .ph{position:relative;aspect-ratio:2/3;border-radius:10px;overflow:hidden;background:var(--field);border:1px solid var(--line)}\n.pc img{width:100%;height:100%;object-fit:cover;display:block}\n.pc .sb{position:absolute;left:5px;top:5px;display:flex;gap:3px;flex-wrap:wrap}\n.pc .sb span{background:rgba(0,0,0,.72);color:#fff;font-size:10px;font-weight:700;border-radius:6px;padding:2px 5px}\n.pc .pt{font-size:12.5px;margin-top:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.pc .py{font-size:11px;color:var(--mute)}\n.dh{display:flex;gap:14px;align-items:flex-start}\n.dh img{width:110px;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:var(--field);flex:none}\n.dh h2{font-size:18px;margin:0 0 4px}\n.optl{display:flex;flex-direction:column;gap:8px;margin-top:8px}\n.opt{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:12px;padding:9px 12px;background:var(--field);min-width:0}\n.opt .ot{flex:1;min-width:0;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.opt .ot b{margin-right:6px}\n.eps{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}\n.eps .chip{min-width:44px;text-align:center}\n.h3{font-size:14px;font-weight:700;margin:18px 0 4px}\n.key{border:1px solid var(--line);border-radius:14px;padding:14px;margin-top:12px}\n.key .head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.key .title{font-weight:700;font-size:15px}\n.badge{font-size:12px;border-radius:999px;padding:2px 9px;border:1px solid var(--line)}\n.badge.active{color:var(--ok);border-color:#1f5a3a}\n.badge.expired{color:var(--warn);border-color:#5c4419}\n.badge.off{color:var(--mute)}\n.code{display:flex;gap:8px;align-items:center;margin-top:10px;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:8px 10px}\n.code code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:13px ui-monospace,Menlo,Consolas,monospace}\n.meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px;margin-top:10px;font-size:13px}\n@media (min-width:720px){.meta{grid-template-columns:repeat(4,minmax(0,1fr))}}\n.meta b{display:block;font-weight:600;color:var(--text)}\n.meta span{color:var(--mute)}\n.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}\n.log{font-size:13px;border-top:1px solid var(--line);padding:9px 0;display:grid;grid-template-columns:auto 1fr auto;gap:2px 10px;align-items:center}\n.log:first-child{border-top:0}\n.st{font-weight:700;font-variant-numeric:tabular-nums}\n.st.ok{color:var(--ok)} .st.bad{color:var(--bad)}\n.log .what{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.log .when{color:var(--mute);font-variant-numeric:tabular-nums}\n.log .sub{grid-column:2 / 4;color:var(--mute);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.srv{display:flex;align-items:center;gap:10px;border-top:1px solid var(--line);padding:12px 0}\n.srv:first-child{border-top:0}\n.srv .name{flex:1;min-width:0}\n.srv .name small{display:block;color:var(--mute);font-size:12px}\n.lnk-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}\n.lnk{border-top:1px solid var(--line);padding:12px 0}\n.lnk:first-child{border-top:0}\n.lnk .t{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.lnk small{display:block;color:var(--mute);font-size:12px;margin-top:2px;word-break:break-all}\n.st-active{color:var(--ok)} .st-expired{color:#e0a23b} .st-revoked{color:var(--bad)}\n.err-row{border-top:1px solid var(--line);padding:10px 0;font-size:13px;word-break:break-word}\n.err-row:first-child{border-top:0}\n.err-row b{color:var(--bad);font-family:ui-monospace,Menlo,Consolas,monospace;margin-right:6px}\n.err-row small{display:block;color:var(--mute);font-size:12px;margin-top:2px}\n.ve h3{font-size:15px;margin:18px 0 6px}\n.ve .fld{margin-top:10px}\n.ve .two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}\n.ve .bx{display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:8px 10px;font-size:13px}\n.ve .clr{display:flex;gap:8px;align-items:center}\n.ve .clr input[type=color]{width:46px;height:40px;border:1px solid var(--line);border-radius:10px;background:var(--field);padding:2px;flex:none}\n.ve .srvrow{display:grid;grid-template-columns:40px minmax(0,1fr) 70px;gap:8px;align-items:center;margin-top:8px}\n.ve .srvrow b{color:var(--red);font-size:13px}\n.seg{display:inline-flex;border:1px solid var(--line);border-radius:999px;overflow:hidden}\n.seg button{border:0;background:transparent;color:var(--mute);padding:7px 14px;cursor:pointer;font-size:13px}\n.seg button.on{background:var(--red);color:#fff}\n.switch{position:relative;width:46px;height:26px;flex:none}\n.switch input{opacity:0;width:0;height:0;position:absolute}\n.switch span{position:absolute;inset:0;background:#3a3a42;border-radius:999px;cursor:pointer;transition:.15s}\n.switch span:before{content:\"\";position:absolute;width:20px;height:20px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.15s}\n.switch input:checked+span{background:var(--red)}\n.switch input:checked+span:before{transform:translateX(20px)}\n.set{display:flex;align-items:center;gap:12px;border-top:1px solid var(--line);padding:12px 0}\n.set:first-child{border-top:0}\n.set .name{flex:1;min-width:0}\n.set .name small{display:block;color:var(--mute);font-size:12px}\npre.out{background:var(--field);border:1px solid var(--line);border-radius:12px;padding:12px;overflow:auto;max-height:420px;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-all;margin:12px 0 0}\n.login{max-width:380px;margin:12vh auto 0;padding:0 16px}\n.login .card{padding:24px}\n.err{color:var(--bad);font-size:13px;min-height:18px;margin-top:8px}\n.toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#000;border:1px solid var(--line);border-radius:999px;padding:9px 16px;font-size:14px;z-index:20;max-width:calc(100% - 32px)}\n.hide{display:none!important}\n.empty{color:var(--mute);font-size:14px;padding:8px 0}\n.filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center}\n.filters select{width:auto}\ntable.t{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}\ntable.t td,table.t th{text-align:left;padding:6px 4px;border-top:1px solid var(--line)}\ntable.t th{color:var(--mute);font-weight:600}\ntable.t td.n{text-align:right;font-variant-numeric:tabular-nums}\ndetails summary{cursor:pointer;color:var(--mute);font-size:13px;margin-top:10px}\n<\/style>\n<\/head>\n<body>\n\n<div id=\"loginView\" class=\"login hide\">\n  <div class=\"brand\" style=\"text-align:center;font-size:22px\">Cinedor <b>API<\/b><\/div>\n  <div class=\"card\">\n    <h2>Sign in<\/h2>\n    <form id=\"loginForm\">\n      <label class=\"f\" for=\"pw\">Password<\/label>\n      <input class=\"i\" id=\"pw\" type=\"password\" autocomplete=\"current-password\" required>\n      <div class=\"err\" id=\"loginErr\"><\/div>\n      <button class=\"btn\" style=\"width:100%;margin-top:6px\" type=\"submit\">Sign in<\/button>\n    <\/form>\n  <\/div>\n<\/div>\n\n<div id=\"appView\" class=\"hide\">\n  <header>\n    <div class=\"top\">\n      <div class=\"brand\">Cinedor <b>API<\/b><\/div>\n      <div class=\"live\"><span class=\"dot\" id=\"liveDot\"><\/span><span id=\"liveText\">Live<\/span><\/div>\n      <button class=\"btn sm\" id=\"logout\" type=\"button\">Sign out<\/button>\n    <\/div>\n    <nav class=\"tabs\" id=\"tabs\">\n      <button class=\"tab on\" data-t=\"overview\" type=\"button\">Overview<\/button>\n      <button class=\"tab\" data-t=\"catalog\" type=\"button\">Catalog<\/button>\n      <button class=\"tab\" data-t=\"setup\" type=\"button\">Website setup<\/button>\n      <button class=\"tab\" data-t=\"keys\" type=\"button\">Keys<\/button>\n      <button class=\"tab\" data-t=\"live\" type=\"button\">Live requests<\/button>\n      <button class=\"tab\" data-t=\"errors\" type=\"button\">Errors<\/button>\n      <button class=\"tab\" data-t=\"servers\" type=\"button\">Servers<\/button>\n      <button class=\"tab\" data-t=\"test\" type=\"button\">Test<\/button>\n      <button class=\"tab\" data-t=\"links\" type=\"button\">Links<\/button>\n      <button class=\"tab\" data-t=\"config\" type=\"button\">App config<\/button>\n      <button class=\"tab\" data-t=\"settings\" type=\"button\">Settings<\/button>\n    <\/nav>\n  <\/header>\n\n  <main class=\"wrap\">\n    <div id=\"needDb\" class=\"card hide\">\n      <h2>One step left: the database<\/h2>\n      <p class=\"muted\">Keys, settings and the live log are saved in a Cloudflare D1 database.<\/p>\n      <ol>\n        <li>Cloudflare &rarr; <b>Storage &amp; Databases<\/b> &rarr; <b>D1<\/b> &rarr; <b>Create<\/b> &rarr; name it <b>cinedor-api<\/b> &rarr; <b>Create<\/b><\/li>\n        <li>This Worker &rarr; <b>Bindings<\/b> &rarr; <b>Add binding<\/b> &rarr; <b>D1 database<\/b><\/li>\n        <li>Variable name: <b>DB<\/b>, database: <b>cinedor-api<\/b> &rarr; <b>Add binding<\/b><\/li>\n        <li>Open this page again.<\/li>\n      <\/ol>\n    <\/div>\n\n    <!-- Overview -->\n    <section data-p=\"overview\">\n      <div class=\"tiles\">\n        <div class=\"tile\"><div class=\"k\">Requests today<\/div><div class=\"v\" id=\"tToday\">–<\/div><div class=\"s\" id=\"tTodayErr\">&nbsp;<\/div><\/div>\n        <div class=\"tile\"><div class=\"k\">Last hour<\/div><div class=\"v\" id=\"tHour\">–<\/div><div class=\"s\" id=\"tHourMs\">&nbsp;<\/div><\/div>\n        <div class=\"tile\"><div class=\"k\">Active keys<\/div><div class=\"v\" id=\"tKeys\">–<\/div><div class=\"s\" id=\"tKeysSub\">&nbsp;<\/div><\/div>\n        <div class=\"tile\"><div class=\"k\">Servers working<\/div><div class=\"v\" id=\"tSrv\">–<\/div><div class=\"s\" id=\"tSrvSub\">&nbsp;<\/div><\/div>\n        <div class=\"tile\"><div class=\"k\">Active links<\/div><div class=\"v\" id=\"tLinks\">–<\/div><div class=\"s\" id=\"tLinksSub\">&nbsp;<\/div><\/div>\n        <div class=\"tile\"><div class=\"k\">Download clicks<\/div><div class=\"v\" id=\"tDl\">–<\/div><div class=\"s\" id=\"tDlSub\">&nbsp;<\/div><\/div>\n      <\/div>\n      <div class=\"card\">\n        <h2>Requests, last 14 days<\/h2>\n        <div class=\"chart\" id=\"chart\" role=\"img\" aria-label=\"Requests per day\"><\/div>\n        <div class=\"axis\" id=\"axis\"><\/div>\n        <details><summary>Show as a table<\/summary><table class=\"t\" id=\"dayTable\"><\/table><\/details>\n      <\/div>\n      <div class=\"grid2\">\n        <div class=\"card\"><h2>Most used routes (24 hours)<\/h2><div class=\"rows\" id=\"routes\"><\/div><\/div>\n        <div class=\"card\"><h2>Countries (24 hours)<\/h2><div class=\"rows\" id=\"countries\"><\/div><\/div>\n      <\/div>\n    <\/section>\n\n    <!-- Keys -->\n    <!-- Catalog -->\n    <section data-p=\"catalog\" class=\"hide\">\n      <div class=\"card\" id=\"catBrowse\">\n        <form id=\"catForm\" style=\"display:flex;gap:8px\">\n          <input class=\"i\" id=\"catQ\" placeholder=\"Search movies, series, anime...\" autocomplete=\"off\" spellcheck=\"false\">\n          <button class=\"btn\" type=\"submit\">Search<\/button>\n        <\/form>\n        <div class=\"filters\" style=\"margin-top:12px\">\n          <div class=\"chips\" id=\"catChips\" style=\"flex:1\">\n            <button type=\"button\" class=\"chip on\" data-c=\"home\">Latest<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"movies\">Movies<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"series\">Series<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"anime\">Anime<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"bangla\">Bangla<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"hindi\">Hindi<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"english\">English<\/button>\n            <button type=\"button\" class=\"chip\" data-c=\"korean\">Korean<\/button>\n          <\/div>\n          <select class=\"i\" id=\"catSrc\" style=\"width:auto\"><option value=\"\">All servers<\/option><option value=\"s1\">S1<\/option><option value=\"s2\">S2<\/option><option value=\"s3\">S3<\/option><option value=\"s4\">S4<\/option><option value=\"s5\">S5<\/option><option value=\"s6\">S6<\/option><option value=\"s7\">S7<\/option><\/select>\n        <\/div>\n        <div class=\"muted small\" id=\"catInfo\" style=\"margin-top:10px\"><\/div>\n        <div class=\"pgrid\" id=\"catGrid\"><\/div>\n        <div style=\"text-align:center;margin-top:14px\"><button class=\"btn sm hide\" id=\"catMore\" type=\"button\">Load more<\/button><\/div>\n      <\/div>\n      <div class=\"card hide\" id=\"catDetail\"><\/div>\n    <\/section>\n\n    <!-- Setup -->\n    <section data-p=\"setup\" class=\"hide\">\n      <div class=\"card\">\n        <h2>Add Watch and Download buttons to a website<\/h2>\n        <div class=\"muted small\">Fill this in once. You get the code to paste into your site. No file to upload.<\/div>\n        <label class=\"f\" for=\"suWeb\">Your website address<\/label>\n        <input class=\"i\" id=\"suWeb\" placeholder=\"https://mysite.com\" autocapitalize=\"off\" spellcheck=\"false\" inputmode=\"url\">\n        <label class=\"f\" for=\"suKey\">Key<\/label>\n        <select class=\"i\" id=\"suKey\"><option value=\"\">Make a new key for this website<\/option><\/select>\n        <div class=\"two\" style=\"display:grid;grid-template-columns:1fr 1fr;gap:10px\">\n          <div><label class=\"f\" for=\"suPlayer\">Player opens<\/label>\n            <select class=\"i\" id=\"suPlayer\"><option value=\"inline\">Inside the post<\/option><option value=\"popup\">Big, over the page<\/option><\/select><\/div>\n          <div><label class=\"f\" for=\"suLang\">Download page language<\/label>\n            <select class=\"i\" id=\"suLang\"><option value=\"\">English<\/option><option value=\"bn\">Bangla<\/option><\/select><\/div>\n        <\/div>\n        <button class=\"btn\" id=\"suMake\" type=\"button\" style=\"margin-top:14px\">Make my setup<\/button>\n        <div class=\"small\" id=\"suErr\" style=\"color:var(--red);margin-top:8px\"><\/div>\n      <\/div>\n\n      <div id=\"suOut\" class=\"hide\">\n        <div class=\"card\">\n          <h2>Step 1: paste once in your site<\/h2>\n          <div class=\"muted small\">Put it at the bottom of your theme, just before <code>&lt;/body&gt;<\/code>.<\/div>\n          <pre class=\"out\" id=\"suCode1\" style=\"margin-top:8px\"><\/pre>\n          <button class=\"btn sm\" type=\"button\" data-copy=\"suCode1\">Copy<\/button>\n          <div class=\"muted small\" id=\"suKeyNote\" style=\"margin-top:8px\"><\/div>\n        <\/div>\n        <div class=\"card\">\n          <h2>Step 2: one line in each movie post<\/h2>\n          <div class=\"muted small\">Type the name. Paste the line where the buttons should show.<\/div>\n          <label class=\"f\" for=\"suTitle\">Movie or series name<\/label>\n          <input class=\"i\" id=\"suTitle\" placeholder=\"Avatar\">\n          <div style=\"display:grid;grid-template-columns:1fr 1fr;gap:10px\">\n            <div><label class=\"f\" for=\"suYear\">Year (optional)<\/label><input class=\"i\" id=\"suYear\" placeholder=\"2009\" inputmode=\"numeric\"><\/div>\n            <div><label class=\"f\" for=\"suKind\">Type<\/label><select class=\"i\" id=\"suKind\"><option value=\"\">Movie<\/option><option value=\"series\">Series<\/option><option value=\"anime\">Anime<\/option><\/select><\/div>\n          <\/div>\n          <pre class=\"out\" id=\"suCode2\" style=\"margin-top:10px\"><\/pre>\n          <button class=\"btn sm\" type=\"button\" data-copy=\"suCode2\">Copy<\/button>\n        <\/div>\n        <div class=\"card\">\n          <h2>Where to paste<\/h2>\n          <div class=\"small\" style=\"line-height:1.7\">\n            <b>WordPress:<\/b> Step 1 in the \"WPCode\" or \"Insert Headers and Footers\" plugin, Footer box. Step 2 in a \"Custom HTML\" block in each post.<br>\n            <b>Blogger:<\/b> Step 1 in Theme &gt; Edit HTML, just before <code>&lt;/body&gt;<\/code>. Step 2 in each post, HTML view.<br>\n            <b>Any other site:<\/b> Step 1 once in the page template, Step 2 in each movie page.<br>\n            Downloads save as <b>\"Cinedor - Name (1080p).mp4\"<\/b>. Series show season and episode pickers by themselves.\n          <\/div>\n        <\/div>\n      <\/div>\n    <\/section>\n\n    <section data-p=\"keys\" class=\"hide\">\n      <div class=\"card\">\n        <h2>New key<\/h2>\n        <form id=\"newKey\">\n          <label class=\"f\" for=\"kName\">Name (who uses it)<\/label>\n          <input class=\"i\" id=\"kName\" maxlength=\"60\" placeholder=\"Cinedor app\" required>\n          <label class=\"f\">How long it works<\/label>\n          <div class=\"chips\" id=\"kDays\">\n            <button type=\"button\" class=\"chip\" data-d=\"1\">1 day<\/button>\n            <button type=\"button\" class=\"chip\" data-d=\"7\">7 days<\/button>\n            <button type=\"button\" class=\"chip on\" data-d=\"30\">1 month<\/button>\n            <button type=\"button\" class=\"chip\" data-d=\"90\">3 months<\/button>\n            <button type=\"button\" class=\"chip\" data-d=\"180\">6 months<\/button>\n            <button type=\"button\" class=\"chip\" data-d=\"365\">1 year<\/button>\n            <button type=\"button\" class=\"chip\" data-d=\"0\">No end<\/button>\n            <button type=\"button\" class=\"chip\" data-d=\"c\">Other<\/button>\n          <\/div>\n          <input class=\"i hide\" id=\"kCustom\" type=\"number\" min=\"1\" max=\"36500\" inputmode=\"numeric\" placeholder=\"Number of days\" style=\"margin-top:8px\">\n          <label class=\"f\" for=\"kRate\">Requests per minute (empty = the default)<\/label>\n          <input class=\"i\" id=\"kRate\" type=\"number\" min=\"1\" max=\"100000\" inputmode=\"numeric\" placeholder=\"300\">\n          <label class=\"f\" for=\"kOrigins\">Only these websites (optional, for browser use)<\/label>\n          <input class=\"i\" id=\"kOrigins\" placeholder=\"https://cinedor.netlify.app\">\n          <button class=\"btn\" type=\"submit\" style=\"margin-top:14px\">Make key<\/button>\n        <\/form>\n      <\/div>\n      <div class=\"card\">\n        <div class=\"filters\"><h2 style=\"margin:0;flex:1\">All keys<\/h2>\n          <select class=\"i\" id=\"kFilter\"><option value=\"\">All<\/option><option value=\"active\">Active<\/option><option value=\"expired\">Expired<\/option><option value=\"off\">Off<\/option><\/select>\n        <\/div>\n        <div id=\"keyList\"><\/div>\n        <div class=\"muted small\" id=\"openUse\" style=\"margin-top:12px\"><\/div>\n      <\/div>\n    <\/section>\n\n    <!-- Live -->\n    <section data-p=\"live\" class=\"hide\">\n      <div class=\"card\">\n        <div class=\"filters\">\n          <h2 style=\"margin:0;flex:1\">Live requests<\/h2>\n          <select class=\"i\" id=\"lKey\"><option value=\"\">All keys<\/option><\/select>\n          <select class=\"i\" id=\"lStatus\"><option value=\"\">All<\/option><option value=\"err\">Errors only<\/option><\/select>\n          <button class=\"btn sm\" id=\"lPause\" type=\"button\">Pause<\/button>\n        <\/div>\n        <div class=\"muted small\" style=\"margin-top:6px\">New requests show up every 3 seconds. The log keeps 3 days.<\/div>\n        <div id=\"logList\" style=\"margin-top:8px\"><\/div>\n      <\/div>\n    <\/section>\n\n    <!-- Errors -->\n    <section data-p=\"errors\" class=\"hide\">\n      <div class=\"card\">\n        <div class=\"filters\"><h2 style=\"margin:0;flex:1\">Server error &amp; failover log<\/h2>\n          <select class=\"i\" id=\"eSrc\"><option value=\"\">All servers<\/option><option value=\"s1\">S1<\/option><option value=\"s2\">S2<\/option><option value=\"s3\">S3<\/option><option value=\"s4\">S4<\/option><option value=\"s5\">S5<\/option><option value=\"s6\">S6<\/option><option value=\"s7\">S7<\/option><option value=\"rt\">RT<\/option><option value=\"tv\">TV<\/option><\/select>\n          <button class=\"btn sm\" id=\"eReload\" type=\"button\">Reload<\/button>\n          <button class=\"btn sm\" id=\"eClear\" type=\"button\">Clear<\/button>\n        <\/div>\n        <div class=\"muted small\" style=\"margin-top:6px\">Problems the API had while asking the servers (HTTP errors, timeouts, failover to another server). The newest 150.<\/div>\n        <div id=\"errList\" style=\"margin-top:8px\"><\/div>\n      <\/div>\n    <\/section>\n\n    <!-- Servers -->\n    <section data-p=\"servers\" class=\"hide\">\n      <div class=\"card\">\n        <div class=\"filters\"><h2 style=\"margin:0;flex:1\">Servers<\/h2><button class=\"btn sm\" id=\"sCheck\" type=\"button\">Check now<\/button><\/div>\n        <div class=\"muted small\" style=\"margin-top:6px\">Checked every 60 seconds while this page is open. The switch turns a server on or off in the API.<\/div>\n        <div id=\"srvList\" style=\"margin-top:8px\"><\/div>\n      <\/div>\n    <\/section>\n\n    <!-- Test -->\n    <section data-p=\"test\" class=\"hide\">\n      <div class=\"card\">\n        <h2>Try the API<\/h2>\n        <div class=\"chips\" id=\"tryChips\">\n          <button type=\"button\" class=\"chip\" data-p=\"/home\">Home<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/list?cat=new&page=1\">Latest<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/list?cat=movies&page=1\">Movies<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/list?cat=series&page=1\">Series<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/list?cat=anime&page=1\">Anime<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/list?cat=bangla&page=1\">Bangla<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/search?q=avatar\">Search<\/button>\n          <button type=\"button\" class=\"chip\" data-p=\"/tv\">Live TV<\/button>\n                  <\/div>\n        <form id=\"tryForm\" style=\"display:flex;gap:8px;margin-top:12px\">\n          <input class=\"i\" id=\"tryPath\" value=\"/home\" spellcheck=\"false\" autocapitalize=\"off\">\n          <button class=\"btn\" type=\"submit\">Run<\/button>\n        <\/form>\n        <div class=\"muted small\" id=\"tryInfo\" style=\"margin-top:8px\"><\/div>\n        <div id=\"tryCards\"><\/div>\n        <pre class=\"out hide\" id=\"tryOut\"><\/pre>\n      <\/div>\n    <\/section>\n\n    <!-- Links -->\n    <section data-p=\"links\" class=\"hide\">\n      <div class=\"card\">\n        <div class=\"filters\"><h2 style=\"margin:0;flex:1\">Download links<\/h2>\n          <select class=\"i\" id=\"lnFilter\"><option value=\"\">All<\/option><option value=\"active\">Active<\/option><option value=\"expired\">Expired<\/option><option value=\"revoked\">Revoked<\/option><\/select>\n          <button class=\"btn sm\" id=\"lnReload\" type=\"button\">Reload<\/button>\n        <\/div>\n        <div class=\"muted small\" style=\"margin-top:6px\">The newest 100 links made with /links/generate. Revoke stops a link at once.<\/div>\n        <div id=\"linkList\" style=\"margin-top:8px\"><\/div>\n      <\/div>\n    <\/section>\n\n    <!-- App config -->\n    <section data-p=\"config\" class=\"hide\">\n      <div class=\"card\">\n        <div class=\"filters\"><h2 style=\"margin:0;flex:1\">Remote JSON config &amp; player<\/h2>\n          <div class=\"seg\" id=\"cfgMode\"><button type=\"button\" class=\"on\" data-m=\"visual\">Visual editor<\/button><button type=\"button\" data-m=\"raw\">Raw JSON<\/button><\/div>\n        <\/div>\n        <p class=\"muted small\">Your app and website read this from <b>/config<\/b>. Change it here and press <b>Save<\/b>. Servers are switched on or off on the Servers tab; \"Key required\" is on the Settings tab.<\/p>\n        <label class=\"f\">Config link for your app<\/label>\n        <div class=\"code\"><code id=\"cfgLink\"><\/code><button class=\"btn sm\" type=\"button\" data-copy=\"cfgLink\">Copy<\/button><a class=\"btn sm\" id=\"cfgLinkOpen\" target=\"_blank\" rel=\"noopener\" style=\"text-decoration:none\">Open<\/a><\/div>\n        <label class=\"f\">Player embed (iframe)<\/label>\n        <div class=\"code\"><code id=\"cfgEmbed\"><\/code><button class=\"btn sm\" type=\"button\" data-copy=\"cfgEmbed\">Copy<\/button><\/div>\n        <div style=\"display:flex;gap:8px;flex-wrap:wrap;margin-top:12px\">\n          <button class=\"btn\" id=\"cfgSave\" type=\"button\">Save config<\/button>\n          <button class=\"btn sm\" id=\"cfgReload\" type=\"button\">Reload<\/button>\n          <button class=\"btn sm\" id=\"cfgCopy\" type=\"button\">Copy JSON<\/button>\n          <button class=\"btn sm\" id=\"cfgDownload\" type=\"button\">Download<\/button>\n          <button class=\"btn sm\" id=\"cfgReset\" type=\"button\">Reset to defaults<\/button>\n        <\/div>\n        <div class=\"err\" id=\"cfgErr\"><\/div>\n      <\/div>\n      <div class=\"card ve\" id=\"cfgVisual\"><\/div>\n      <div class=\"card hide\" id=\"cfgRawCard\">\n        <h2>Raw JSON<\/h2>\n        <textarea class=\"i\" id=\"cfgText\" spellcheck=\"false\" autocapitalize=\"off\" style=\"display:block;width:100%;box-sizing:border-box;min-height:460px;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre\"><\/textarea>\n      <\/div>\n    <\/section>\n\n    <!-- Settings -->\n    <section data-p=\"settings\" class=\"hide\">\n      <div class=\"card\">\n        <h2>Protection<\/h2>\n        <div class=\"set\"><div class=\"name\">Key required<small>Without a working key the API answers nothing.<\/small><\/div>\n          <label class=\"switch\"><input type=\"checkbox\" data-s=\"require_key\"><span><\/span><\/label><\/div>\n        <div class=\"set\"><div class=\"name\">Token for videos<small>/detail and /play also need a 10-minute token from /token.<\/small><\/div>\n          <label class=\"switch\"><input type=\"checkbox\" data-s=\"require_token\"><span><\/span><\/label><\/div>\n        <div class=\"set\"><div class=\"name\">Links only work on the viewer's device<small>A video link opened on one phone does not play anywhere else. If a viewer switches between WiFi and mobile data, the video may stop; reopening it fixes that.<\/small><\/div>\n          <label class=\"switch\"><input type=\"checkbox\" data-s=\"bind_ip\"><span><\/span><\/label><\/div>\n        <div class=\"set\"><div class=\"name\">Pause the whole API<small>Every app and website gets \"The API is paused\".<\/small><\/div>\n          <label class=\"switch\"><input type=\"checkbox\" data-s=\"api_off\"><span><\/span><\/label><\/div>\n        <div class=\"set\"><div class=\"name\">Default download link expiry<small>How long a new /d/ link works when the app does not say.<\/small><\/div>\n          <select class=\"i\" id=\"sTtl\" style=\"width:auto\"><option value=\"900\">15 minutes<\/option><option value=\"3600\">1 hour<\/option><option value=\"21600\">6 hours<\/option><option value=\"86400\">24 hours<\/option><option value=\"604800\">7 days<\/option><option value=\"2592000\">30 days<\/option><option value=\"0\">Unlimited<\/option><\/select><\/div>\n        <div class=\"set\"><div class=\"name\">One-tap download websites<small>On these websites a quality button starts its file at once. Other websites get the download page. The website's key must have it in \"Only these websites\". Separate with commas.<\/small><\/div>\n          <input class=\"i\" id=\"sDirect\" type=\"text\" placeholder=\"https://cinedorchak.netlify.app\" style=\"width:260px;max-width:100%\"><\/div>\n        <div class=\"set\"><div class=\"name\">Default requests per minute<small>For keys without their own number.<\/small><\/div>\n          <input class=\"i\" id=\"sRate\" type=\"number\" min=\"1\" max=\"100000\" inputmode=\"numeric\" style=\"width:110px\"><\/div>\n      <\/div>\n      <div class=\"card\">\n        <h2>MovieBox relay (Cinedor 1)<\/h2>\n        <p class=\"muted small\" style=\"margin-top:0\">MovieBox refuses Cloudflare, and its video links only open from the server that asked for them. The S1 server on Hugging Face does both for the worker. Leave the address empty to go without it.<\/p>\n        <label class=\"small muted\" for=\"rlUrl\">Relay address (your Hugging Face Space, like https://name-cinedor-s1.hf.space)<\/label>\n        <input class=\"i\" id=\"rlUrl\" type=\"url\" inputmode=\"url\" autocapitalize=\"off\" spellcheck=\"false\" placeholder=\"https://name-cinedor-s1.hf.space\" style=\"display:block;width:100%;box-sizing:border-box;margin:4px 0 12px\">\n        <label class=\"small muted\" for=\"rlKey\">Relay key (the same RELAY_KEY you put in the Space secrets)<\/label>\n        <div style=\"display:flex;gap:8px;margin:4px 0 4px\">\n          <input class=\"i\" id=\"rlKey\" type=\"text\" autocapitalize=\"off\" autocomplete=\"off\" spellcheck=\"false\" placeholder=\"16 or more letters and numbers\" style=\"flex:1;min-width:0\">\n          <button class=\"btn sm\" id=\"rlNew\" type=\"button\">Make a key<\/button>\n          <button class=\"btn sm\" id=\"rlCopy\" type=\"button\">Copy<\/button>\n        <\/div>\n        <p class=\"muted small\" id=\"rlKeyInfo\" style=\"margin:0 0 12px\"><\/p>\n        <div style=\"display:flex;gap:8px;flex-wrap:wrap\">\n          <button class=\"btn\" id=\"rlSave\" type=\"button\">Save<\/button>\n          <button class=\"btn\" id=\"rlTest\" type=\"button\">Test the relay<\/button>\n          <button class=\"btn\" id=\"vdTest\" type=\"button\">Test S1 video<\/button>\n        <\/div>\n        <p class=\"small\" id=\"rlStatus\" style=\"margin:10px 0 0\"><\/p>\n        <div class=\"small\" id=\"vdOut\" style=\"margin-top:10px;white-space:pre-wrap;font-family:ui-monospace,Menlo,Consolas,monospace;line-height:1.5\"><\/div>\n      <\/div>\n      <div class=\"card\">\n        <h2>Log<\/h2>\n        <p class=\"muted small\" style=\"margin-top:0\">Deletes the request log and the day counts. Keys stay.<\/p>\n        <button class=\"btn\" id=\"clearLog\" type=\"button\">Clear the log<\/button>\n      <\/div>\n      <div class=\"card\">\n        <h2>Address for apps<\/h2>\n        <div class=\"code\"><code id=\"apiBase\"><\/code><button class=\"btn sm\" type=\"button\" data-copy=\"apiBase\">Copy<\/button><\/div>\n        <p class=\"muted small\">Send the key in the <b>X-Api-Key<\/b> header with every request.<\/p>\n      <\/div>\n    <\/section>\n  <\/main>\n<\/div>\n\n<div class=\"toast hide\" id=\"toast\"><\/div>\n\n<script>\n(function () {\n  \"use strict\";\n  var $ = function (id) { return document.getElementById(id); };\n  var esc = function (s) { return String(s == null ? \"\" : s).replace(/[&<>\"']/g, function (c) { return { \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", '\"': \"&quot;\", \"'\": \"&#39;\" }[c]; }); };\n  var fmt = function (n) { return Number(n || 0).toLocaleString(\"en\"); };\n  var tab = \"overview\";\n  var timers = [];\n  var lastLog = 0, paused = false, keyNames = {};\n  var SERVER_NAMES = { s1: \"Cinedor 1 (MovieBox)\", s2: \"Cinedor 2\", s3: \"Cinedor 3\", s4: \"Cinedor 4 (MovieNestBD)\", s5: \"Cinedor 5 (FilmSoo)\", s6: \"Cinedor 6 (MovieHubBD)\", s7: \"Cinedor 7 (MovieDokan)\", rt: \"Embed server\", tv: \"Live TV\", al: \"AniList (anime check)\" };\n\n  function toast(t) { var el = $(\"toast\"); el.textContent = t; el.classList.remove(\"hide\"); clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.add(\"hide\"); }, 2200); }\n  function ago(ms) {\n    if (!ms) return \"never\";\n    var s = Math.round((Date.now() - ms) / 1000);\n    if (s < 60) return s + \"s ago\"; if (s < 3600) return Math.round(s / 60) + \"m ago\"; if (s < 86400) return Math.round(s / 3600) + \"h ago\";\n    return Math.round(s / 86400) + \"d ago\";\n  }\n  function when(ms) { return ms ? new Date(ms).toLocaleString(\"en-GB\", { day: \"numeric\", month: \"short\", year: \"numeric\", hour: \"2-digit\", minute: \"2-digit\" }) : \"No end\"; }\n  function left(ms) {\n    if (!ms) return \"No end\";\n    var d = (ms - Date.now()) / 864e5;\n    if (d < 0) return \"Ended \" + Math.ceil(-d) + \" days ago\";\n    if (d < 1) return Math.max(1, Math.round(d * 24)) + \" hours left\";\n    return Math.ceil(d) + \" days left\";\n  }\n\n  function api(path, body) {\n    return fetch(\"/admin/api/\" + path, {\n      method: body ? \"POST\" : \"GET\", credentials: \"same-origin\",\n      headers: body ? { \"X-Admin\": \"1\", \"Content-Type\": \"application/json\" } : { \"X-Admin\": \"1\" },\n      body: body ? JSON.stringify(body) : undefined,\n    }).then(function (r) { return r.json().catch(function () { return { ok: false, error: \"Bad answer\" }; }).then(function (j) { if (r.status === 401 && j.error === \"login\") { showLogin(); throw new Error(\"login\"); } setLive(true); return j; }); },\n      function (e) { setLive(false); throw e; });\n  }\n  function setLive(ok) { $(\"liveDot\").className = \"dot\" + (ok ? \"\" : \" bad\"); $(\"liveText\").textContent = ok ? \"Live\" : \"Offline\"; }\n\n  // ---------- login ----------\n  function showLogin() { stopTimers(); $(\"appView\").classList.add(\"hide\"); $(\"loginView\").classList.remove(\"hide\"); $(\"pw\").focus(); }\n  function showApp() { $(\"loginView\").classList.add(\"hide\"); $(\"appView\").classList.remove(\"hide\"); go(tab); }\n  $(\"loginForm\").addEventListener(\"submit\", function (e) {\n    e.preventDefault();\n    $(\"loginErr\").textContent = \"\";\n    fetch(\"/admin/login\", { method: \"POST\", credentials: \"same-origin\", headers: { \"Content-Type\": \"application/json\" }, body: JSON.stringify({ password: $(\"pw\").value }) })\n      .then(function (r) { return r.json(); }).then(function (j) { if (j.ok) { $(\"pw\").value = \"\"; showApp(); } else $(\"loginErr\").textContent = j.error || \"Could not sign in\"; })\n      .catch(function () { $(\"loginErr\").textContent = \"No connection\"; });\n  });\n  $(\"logout\").addEventListener(\"click\", function () { fetch(\"/admin/logout\", { method: \"POST\", credentials: \"same-origin\" }).then(showLogin); });\n\n  // ---------- tabs ----------\n  function stopTimers() { timers.forEach(clearInterval); timers = []; }\n  function go(t) {\n    tab = t; stopTimers();\n    document.querySelectorAll(\".tab\").forEach(function (b) { b.classList.toggle(\"on\", b.getAttribute(\"data-t\") === t); });\n    document.querySelectorAll(\"section[data-p]\").forEach(function (s) { s.classList.toggle(\"hide\", s.getAttribute(\"data-p\") !== t); });\n    if (t === \"overview\") { loadOverview(); loadServers(true); timers.push(setInterval(loadOverview, 10000)); }\n    if (t === \"keys\") { loadKeys(); timers.push(setInterval(loadKeys, 15000)); }\n    if (t === \"live\") { lastLog = 0; $(\"logList\").innerHTML = \"\"; loadKeyNames().then(loadLogs); timers.push(setInterval(function () { if (!paused) loadLogs(); }, 3000)); }\n    if (t === \"servers\") { loadServers(); timers.push(setInterval(loadServers, 60000)); }\n    if (t === \"catalog\" && !cat.items.length && !cat.busy) loadCatalog(false);\n    if (t === \"setup\") loadSetup();\n    if (t === \"links\") loadLinks();\n    if (t === \"errors\") loadErrors();\n    if (t === \"config\") loadConfig();\n    if (t === \"settings\") loadSettings();\n  }\n  $(\"tabs\").addEventListener(\"click\", function (e) { var b = e.target.closest(\".tab\"); if (b) go(b.getAttribute(\"data-t\")); });\n\n  function dbCheck(j) { var need = j && j.needDb; $(\"needDb\").classList.toggle(\"hide\", !need); return !need; }\n\n  // ---------- catalog ----------\n  var cat = { c: \"home\", q: \"\", src: \"\", page: 1, items: [], busy: false, cur: null, data: null };\n  function srcBadges(it) {\n    var list = [it.src].concat((it.also || []).map(function (a) { return a.src; }));\n    var seen = {}; return list.filter(function (s) { if (!s || seen[s]) return false; seen[s] = 1; return true; }).map(function (s) { return \"<span>\" + esc(String(s).toUpperCase()) + \"<\/span>\"; }).join(\"\");\n  }\n  function catCard(it, i) {\n    return '<button type=\"button\" class=\"pc\" data-i=\"' + i + '\"><div class=\"ph\">' + (it.poster ? '<img loading=\"lazy\" referrerpolicy=\"no-referrer\" src=\"' + esc(it.poster) + '\" alt=\"\">' : \"\") +\n      '<div class=\"sb\">' + srcBadges(it) + '<\/div><\/div><div class=\"pt\">' + esc(it.name || it.title) + '<\/div><div class=\"py\">' + esc([it.year, it.kind === \"series\" ? \"Series\" : it.kind === \"movie\" ? \"Movie\" : it.kind].filter(Boolean).join(\" · \")) + \"<\/div><\/button>\";\n  }\n  function loadCatalog(more) {\n    if (cat.busy) return;\n    if (!more) { cat.page = 1; cat.items = []; $(\"catGrid\").innerHTML = \"\"; }\n    cat.busy = true; $(\"catMore\").classList.add(\"hide\");\n    $(\"catInfo\").textContent = \"Loading...\";\n    var qs = \"catalog?page=\" + cat.page + \"&cat=\" + encodeURIComponent(cat.c) + (cat.q ? \"&q=\" + encodeURIComponent(cat.q) : \"\") + (cat.src ? \"&src=\" + cat.src : \"\");\n    api(qs).then(function (j) {\n      cat.busy = false;\n      if (!j.ok) { $(\"catInfo\").textContent = j.error || \"Could not load\"; return; }\n      var start = cat.items.length;\n      var have = {}; cat.items.forEach(function (x) { have[x.src + \":\" + x.id] = 1; });\n      var add = (j.items || []).filter(function (x) { return !have[x.src + \":\" + x.id]; });\n      cat.items = cat.items.concat(add);\n      $(\"catGrid\").insertAdjacentHTML(\"beforeend\", add.map(function (it, k) { return catCard(it, start + k); }).join(\"\"));\n      $(\"catInfo\").textContent = cat.items.length ? cat.items.length + \" titles\" + (cat.q ? ' for \"' + cat.q + '\"' : \"\") : \"Nothing found. The servers may be down; check the Servers tab.\";\n      var canMore = add.length > 0 && !cat.q;\n      $(\"catMore\").classList.toggle(\"hide\", !canMore);\n    }, function () { cat.busy = false; $(\"catInfo\").textContent = \"No connection\"; });\n  }\n  $(\"catForm\").addEventListener(\"submit\", function (e) { e.preventDefault(); cat.q = $(\"catQ\").value.trim(); closeDetail(); loadCatalog(false); });\n  $(\"catChips\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\".chip\"); if (!b) return;\n    document.querySelectorAll(\"#catChips .chip\").forEach(function (x) { x.classList.toggle(\"on\", x === b); });\n    cat.c = b.getAttribute(\"data-c\"); cat.q = \"\"; $(\"catQ\").value = \"\"; closeDetail(); loadCatalog(false);\n  });\n  $(\"catSrc\").addEventListener(\"change\", function () { cat.src = $(\"catSrc\").value; closeDetail(); loadCatalog(false); });\n  $(\"catMore\").addEventListener(\"click\", function () { cat.page++; loadCatalog(true); });\n  $(\"catGrid\").addEventListener(\"click\", function (e) { var b = e.target.closest(\".pc\"); if (b) openTitle(cat.items[Number(b.getAttribute(\"data-i\"))]); });\n\n  function closeDetail() { $(\"catDetail\").classList.add(\"hide\"); $(\"catBrowse\").classList.remove(\"hide\"); }\n  function optRow(label, sub, actions) {\n    return '<div class=\"opt\"><div class=\"ot\"><b>' + esc(label) + \"<\/b><span class='muted'>\" + esc(sub) + \"<\/span><\/div>\" + actions + \"<\/div>\";\n  }\n  function actBtn(kind, url, text) { return url ? '<button type=\"button\" class=\"btn sm\" data-act=\"' + kind + '\" data-u=\"' + esc(url) + '\">' + text + \"<\/button>\" : \"\"; }\n  function streamRows(list) {\n    list = (list || []).filter(function (s) { return s && s.playUrl; });\n    if (!list.length) return '<div class=\"muted small\">No streams.<\/div>';\n    // Cinedor player first; other sites' players last, marked as such.\n    var own = function (s) { return s.type === \"mp4\" || s.type === \"hls\"; };\n    list = list.filter(own).concat(list.filter(function (s) { return !own(s); }));\n    return list.map(function (s) {\n      var label = own(s) ? (s.quality || (s.type === \"hls\" ? \"Auto\" : \"\")) + \" \" + String(s.type).toUpperCase() : \"Other site's player\";\n      return optRow(label, [s.src && s.src.toUpperCase(), own(s) ? \"Cinedor player\" : s.quality, s.language].filter(Boolean).join(\" · \"),\n        actBtn(\"open\", s.playUrl, \"Play\") + ' <button type=\"button\" class=\"chip\" data-act=\"copy\" data-u=\"' + esc(s.playUrl) + '\">Copy<\/button>');\n    }).join(\"\");\n  }\n  function dlRows(list) {\n    list = (list || []).filter(function (d) { return d && d.openUrl; });\n    if (!list.length) return '<div class=\"muted small\">No downloads.<\/div>';\n    return list.map(function (d) {\n      return optRow((d.quality || \"\") + \" \" + (d.format || \"\"), [d.src && d.src.toUpperCase(), d.size, d.language].filter(Boolean).join(\" · \"),\n        (d.playUrl ? actBtn(\"open\", d.playUrl, \"Play\") + \" \" : \"\") + actBtn(\"open\", d.openUrl, d.playUrl ? \"Save\" : \"Open\") + ' <button type=\"button\" class=\"chip\" data-act=\"copy\" data-u=\"' + esc(d.openUrl) + '\">Copy<\/button>');\n    }).join(\"\");\n  }\n  function openTitle(it) {\n    if (!it) return;\n    cat.cur = it; cat.data = null;\n    $(\"catBrowse\").classList.add(\"hide\");\n    var el = $(\"catDetail\"); el.classList.remove(\"hide\");\n    el.innerHTML = '<button type=\"button\" class=\"chip\" data-act=\"back\">&larr; Back<\/button><div class=\"dh\" style=\"margin-top:12px\">' + (it.poster ? '<img referrerpolicy=\"no-referrer\" src=\"' + esc(it.poster) + '\" alt=\"\">' : \"\") +\n      '<div style=\"min-width:0\"><h2>' + esc(it.name || it.title) + '<\/h2><div class=\"muted small\">' + esc([it.year, it.kind, (it.src || \"\").toUpperCase()].filter(Boolean).join(\" · \")) + '<\/div><div class=\"small\" id=\"dSyn\" style=\"margin-top:8px\">Loading...<\/div><\/div><\/div><div id=\"dBody\"><\/div>';\n    window.scrollTo(0, 0);\n    var qs = \"resolve?src=\" + encodeURIComponent(it.src) + \"&id=\" + encodeURIComponent(it.id) + \"&name=\" + encodeURIComponent(it.name || it.title || \"\") + \"&year=\" + encodeURIComponent(it.year || \"\") + \"&kind=\" + encodeURIComponent(it.kind || \"movie\");\n    api(qs).then(function (j) {\n      if (cat.cur !== it) return;\n      if (!j.ok) { $(\"dSyn\").textContent = j.error || \"Could not open this title\"; return; }\n      cat.data = j; renderDetail();\n    }, function () { $(\"dSyn\").textContent = \"No connection\"; });\n  }\n  function renderDetail() {\n    var j = cat.data, it = cat.cur;\n    $(\"dSyn\").textContent = j.synopsis || \"\";\n    var h = \"\";\n    var seasons = (j.seasons || []).filter(function (s) { return s.season > 0; });\n    if (seasons.length || (j.episodes || []).length) {\n      if (!seasons.length) { var m = {}; j.episodes.forEach(function (e) { m[e.season] = Math.max(m[e.season] || 0, e.episode); }); seasons = Object.keys(m).map(function (k) { return { season: Number(k), episodeCount: m[k] }; }); }\n      h += '<div class=\"h3\">Episodes<\/div><select class=\"i\" id=\"dSeason\" style=\"width:auto\">' + seasons.map(function (s) { return '<option value=\"' + s.season + '\">Season ' + s.season + \"<\/option>\"; }).join(\"\") + '<\/select><div class=\"eps\" id=\"dEps\"><\/div><div id=\"dEp\"><\/div>';\n    } else {\n      h += '<div class=\"h3\">Play<\/div><div class=\"optl\">' + streamRows(j.streamOptions) + '<\/div><div class=\"h3\">Download<\/div><div class=\"optl\">' + dlRows(j.downloadOptions) + \"<\/div>\";\n    }\n    h += '<div class=\"h3\">Download page link<\/div><div class=\"muted small\">Makes a /d link to share. It stops at the time you choose.<\/div>' +\n      '<div style=\"display:flex;gap:8px;margin-top:8px;flex-wrap:wrap\"><select class=\"i\" id=\"dTtl\" style=\"width:auto\"><option value=\"\">Default time<\/option><option value=\"3600\">1 hour<\/option><option value=\"21600\">6 hours<\/option><option value=\"86400\">1 day<\/option><option value=\"604800\">7 days<\/option><option value=\"2592000\">30 days<\/option><option value=\"0\">No end<\/option><\/select>' +\n      '<button type=\"button\" class=\"btn sm\" data-act=\"gen\">Generate link<\/button><\/div><div id=\"dGen\" class=\"small\" style=\"margin-top:8px;word-break:break-all\"><\/div>';\n    $(\"dBody\").innerHTML = h;\n    if ($(\"dSeason\")) { $(\"dSeason\").addEventListener(\"change\", renderEps); renderEps(); }\n\n  }\n  function epList(se) {\n    var j = cat.data, s = (j.seasons || []).filter(function (x) { return x.season === se; })[0];\n    var max = s ? s.episodeCount : 0;\n    (j.episodes || []).forEach(function (e) { if (e.season === se) max = Math.max(max, e.episode); });\n    var out = []; for (var i = 1; i <= max; i++) out.push(i); return out;\n  }\n  function renderEps() {\n    var se = Number($(\"dSeason\").value);\n    $(\"dEps\").innerHTML = epList(se).map(function (n) { return '<button type=\"button\" class=\"chip\" data-act=\"ep\" data-se=\"' + se + '\" data-ep=\"' + n + '\">' + n + \"<\/button>\"; }).join(\"\") || '<span class=\"muted small\">No episodes listed.<\/span>';\n    $(\"dEp\").innerHTML = \"\";\n  }\n  function showEp(se, ep) {\n    document.querySelectorAll(\"#dEps .chip\").forEach(function (b) { b.classList.toggle(\"on\", Number(b.getAttribute(\"data-ep\")) === ep); });\n    var el = $(\"dEp\"), it = cat.cur;\n    var local = (cat.data.episodes || []).filter(function (e) { return e.season === se && e.episode === ep; })[0];\n    var draw = function (e) { el.innerHTML = '<div class=\"h3\">' + esc(e.title || (\"Season \" + se + \" Episode \" + ep)) + '<\/div><div class=\"optl\">' + streamRows(e.streams) + '<\/div><div class=\"h3\">Download<\/div><div class=\"optl\">' + dlRows(e.downloads) + \"<\/div>\"; };\n    if (local && ((local.streams || []).length || (local.downloads || []).length)) return draw(local);\n    el.innerHTML = '<div class=\"muted small\" style=\"margin-top:10px\">Loading episode...<\/div>';\n    api(\"episode?src=\" + encodeURIComponent(it.src) + \"&id=\" + encodeURIComponent(it.id) + \"&se=\" + se + \"&ep=\" + ep + \"&name=\" + encodeURIComponent(it.name || it.title || \"\")).then(function (j) {\n      if (cat.cur !== it) return;\n      if (!j.ok || !j.episode) { el.innerHTML = '<div class=\"muted small\">' + esc(j.error || \"Nothing found for this episode\") + \"<\/div>\"; return; }\n      draw(j.episode);\n    }, function () { el.innerHTML = '<div class=\"muted small\">No connection<\/div>'; });\n  }\n  function genLink(btn) {\n    var it = cat.cur; btn.disabled = true; $(\"dGen\").textContent = \"Making link...\";\n    api(\"links/generate\", { src: it.src, id: it.id, title: it.name || it.title, poster: it.poster || \"\", year: it.year || \"\", kind: it.kind || \"movie\", ttlSeconds: $(\"dTtl\").value }).then(function (j) {\n      btn.disabled = false;\n      if (!j.ok || !j.link) { $(\"dGen\").textContent = j.error || \"Could not make the link\"; return; }\n      var u = j.link.fullUrl;\n      $(\"dGen\").innerHTML = '<a href=\"' + esc(u) + '\" target=\"_blank\" rel=\"noopener\">' + esc(u) + '<\/a><div style=\"margin-top:6px;display:flex;gap:8px\"><button type=\"button\" class=\"chip\" data-act=\"copy\" data-u=\"' + esc(u) + '\">Copy<\/button><button type=\"button\" class=\"chip\" data-act=\"open\" data-u=\"' + esc(u) + '\">Open<\/button><\/div>';\n      copyText(u);\n    }, function () { btn.disabled = false; $(\"dGen\").textContent = \"No connection\"; });\n  }\n  $(\"catDetail\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-act]\"); if (!b) return;\n    var a = b.getAttribute(\"data-act\");\n    if (a === \"back\") closeDetail();\n    else if (a === \"open\") window.open(b.getAttribute(\"data-u\"), \"_blank\", \"noopener\");\n    else if (a === \"copy\") copyText(b.getAttribute(\"data-u\"));\n    else if (a === \"ep\") showEp(Number(b.getAttribute(\"data-se\")), Number(b.getAttribute(\"data-ep\")));\n    else if (a === \"gen\") genLink(b);\n  });\n\n  // ---------- setup (website buttons) ----------\n  var suKeys = [];\n  function loadSetup() {\n    api(\"keys\").then(function (j) {\n      if (!j.ok) return;\n      suKeys = (j.keys || []).filter(function (k) { return k.state === \"active\"; });\n      var sel = $(\"suKey\"), keep = sel.value;\n      sel.innerHTML = '<option value=\"\">Make a new key for this website<\/option>' + suKeys.map(function (k) {\n        return '<option value=\"' + esc(k.id) + '\">Use \"' + esc(k.name) + '\"' + (k.origins ? \" (\" + esc(k.origins) + \")\" : \" (any website)\") + \"<\/option>\";\n      }).join(\"\");\n      sel.value = keep;\n    }).catch(function () {});\n  }\n  function suOrigin(v) {\n    v = String(v || \"\").trim(); if (!v) return \"\";\n    if (!/^https?:\\/\\//i.test(v)) v = \"https://\" + v;\n    try { var u = new URL(v); return u.protocol + \"//\" + u.host; } catch (e) { return \"\"; }\n  }\n  function suAttr(v) { return String(v).replace(/&/g, \"&amp;\").replace(/\"/g, \"&quot;\").replace(/<\/g, \"&lt;\"); }\n  function suShow(key, site) {\n    var extra = ($(\"suPlayer\").value === \"popup\" ? ' data-player=\"popup\"' : \"\") + ($(\"suLang\").value === \"bn\" ? ' data-lang=\"bn\"' : \"\");\n    $(\"suOut\").setAttribute(\"data-extra\", extra);\n    $(\"suCode1\").textContent = '<script src=\"' + location.origin + '/links.js\" data-key=\"' + key.key + '\"><\\/script>';\n    $(\"suKeyNote\").textContent = key.origins ? \"This key works only on \" + key.origins.split(\",\").join(\", \") + \". Change it on the Keys tab.\" : \"This key works on any website. To lock it to your site, set \\\"Only these websites\\\" on the Keys tab.\";\n    $(\"suOut\").classList.remove(\"hide\");\n    suLine();\n    $(\"suOut\").scrollIntoView({ behavior: \"smooth\", block: \"start\" });\n    void site;\n  }\n  function suLine() {\n    var t = $(\"suTitle\").value.trim() || \"Avatar\", y = $(\"suYear\").value.replace(/\\D/g, \"\").slice(0, 4), k = $(\"suKind\").value;\n    $(\"suCode2\").textContent = '<div class=\"cinedor-links\" data-title=\"' + suAttr(t) + '\"' + (y ? ' data-year=\"' + y + '\"' : \"\") + (k ? ' data-kind=\"' + k + '\"' : \"\") + ($(\"suOut\").getAttribute(\"data-extra\") || \"\") + \"><\/div>\";\n  }\n  [\"suTitle\", \"suYear\", \"suKind\"].forEach(function (id) { $(id).addEventListener(\"input\", suLine); $(id).addEventListener(\"change\", suLine); });\n  $(\"suMake\").addEventListener(\"click\", function () {\n    $(\"suErr\").textContent = \"\";\n    var site = suOrigin($(\"suWeb\").value), kid = $(\"suKey\").value;\n    if (kid) { var k = suKeys.filter(function (x) { return x.id === kid; })[0]; if (k) suShow(k, site); return; }\n    if (!site) { $(\"suErr\").textContent = \"Type your website address, like https://mysite.com\"; $(\"suWeb\").focus(); return; }\n    var btn = $(\"suMake\"); btn.disabled = true;\n    api(\"keys/create\", { name: \"Website \" + site.replace(/^https?:\\/\\//, \"\"), origins: site }).then(function (j) {\n      btn.disabled = false;\n      if (!j.ok || !j.key) { $(\"suErr\").textContent = j.error || \"Could not make the key\"; return; }\n      toast(\"Key made for \" + site); loadSetup(); suShow(j.key, site);\n    }, function () { btn.disabled = false; $(\"suErr\").textContent = \"No connection\"; });\n  });\n\n  // ---------- overview ----------\n  function loadOverview() {\n    api(\"overview\").then(function (j) {\n      if (!dbCheck(j) || !j.ok) return;\n      $(\"tToday\").textContent = fmt(j.today.n);\n      $(\"tTodayErr\").textContent = fmt(j.today.err) + \" with an error\";\n      $(\"tHour\").textContent = fmt(j.lastHour.n);\n      $(\"tHourMs\").textContent = j.lastHour.n ? \"about \" + fmt(j.lastHour.ms) + \" ms each\" : \"no requests\";\n      $(\"tKeys\").textContent = fmt(j.keys.active);\n      $(\"tKeysSub\").textContent = fmt(j.keys.expired) + \" expired, \" + fmt(j.keys.off) + \" off\";\n      if (j.links) { $(\"tLinks\").textContent = fmt(j.links.active); $(\"tLinksSub\").textContent = fmt(j.links.total) + \" made in total\"; }\n      if (j.downloads) { $(\"tDl\").textContent = fmt(j.downloads.total); $(\"tDlSub\").textContent = fmt(j.downloads.today) + \" today\" + (j.errors24h ? \" · \" + fmt(j.errors24h) + \" server errors in 24h\" : \"\"); }\n      drawChart(j.days);\n      list($(\"routes\"), j.routes.map(function (r) { return [r.route, r.n]; }));\n      list($(\"countries\"), j.countries.map(function (r) { return [r.country, r.n]; }));\n    }).catch(function () {});\n  }\n  function list(el, rows) {\n    if (!rows.length) { el.innerHTML = '<div class=\"empty\">Nothing yet<\/div>'; return; }\n    el.innerHTML = rows.map(function (r) { return '<div class=\"row\"><span class=\"name\">' + esc(r[0]) + '<\/span><span class=\"num\">' + fmt(r[1]) + \"<\/span><\/div>\"; }).join(\"\");\n  }\n  function drawChart(days) {\n    var max = Math.max.apply(null, days.map(function (d) { return d.n; }).concat([1]));\n    var c = $(\"chart\");\n    c.innerHTML = days.map(function (d, i) {\n      var h = d.n ? Math.max(2, Math.round(d.n / max * 100)) : 0;\n      return '<div class=\"bar\" data-i=\"' + i + '\"><i style=\"height:' + h + '%\"><\/i><\/div>';\n    }).join(\"\") + '<div class=\"tip hide\" id=\"tip\"><\/div>';\n    $(\"axis\").innerHTML = days.map(function (d, i) { return \"<span>\" + (i % 2 === 1 || days.length < 8 ? Number(d.day.slice(8)) : \"\") + \"<\/span>\"; }).join(\"\");\n    $(\"dayTable\").innerHTML = \"<tr><th>Day<\/th><th class='n'>Requests<\/th><th class='n'>Errors<\/th><th class='n'>DL clicks<\/th><\/tr>\" + days.slice().reverse().map(function (d) { return \"<tr><td>\" + esc(d.day) + \"<\/td><td class='n'>\" + fmt(d.n) + \"<\/td><td class='n'>\" + fmt(d.err) + \"<\/td><td class='n'>\" + fmt(d.dl) + \"<\/td><\/tr>\"; }).join(\"\");\n    var show = function (bar) {\n      var tip = $(\"tip\"); if (!bar) { tip.classList.add(\"hide\"); return; }\n      var d = days[Number(bar.getAttribute(\"data-i\"))];\n      c.querySelectorAll(\".bar\").forEach(function (b) { b.classList.toggle(\"on\", b === bar); });\n      tip.innerHTML = \"<b>\" + esc(new Date(d.day + \"T00:00:00\").toLocaleDateString(\"en-GB\", { day: \"numeric\", month: \"short\" })) + \"<\/b> &nbsp;\" + fmt(d.n) + \" requests, \" + fmt(d.err) + \" errors, \" + fmt(d.dl || 0) + \" downloads\";\n      tip.classList.remove(\"hide\");\n      var x = bar.offsetLeft + bar.offsetWidth / 2, w = tip.offsetWidth;\n      tip.style.left = Math.min(Math.max(x, w / 2), c.offsetWidth - w / 2) + \"px\";\n    };\n    c.onmousemove = function (e) { show(e.target.closest(\".bar\")); };\n    c.onclick = function (e) { show(e.target.closest(\".bar\")); };\n    c.onmouseleave = function () { show(null); c.querySelectorAll(\".bar\").forEach(function (b) { b.classList.remove(\"on\"); }); };\n  }\n\n  // ---------- keys ----------\n  var kDays = \"30\";\n  $(\"kDays\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\".chip\"); if (!b) return;\n    kDays = b.getAttribute(\"data-d\");\n    $(\"kDays\").querySelectorAll(\".chip\").forEach(function (x) { x.classList.toggle(\"on\", x === b); });\n    $(\"kCustom\").classList.toggle(\"hide\", kDays !== \"c\");\n  });\n  $(\"newKey\").addEventListener(\"submit\", function (e) {\n    e.preventDefault();\n    var days = kDays === \"c\" ? Number($(\"kCustom\").value) : Number(kDays);\n    if (kDays === \"c\" && !(days > 0)) { toast(\"Type the number of days\"); return; }\n    api(\"keys/create\", { name: $(\"kName\").value, days: days, rate: $(\"kRate\").value, origins: $(\"kOrigins\").value }).then(function (j) {\n      if (!j.ok) { toast(j.error || \"Could not make the key\"); return; }\n      $(\"kName\").value = \"\"; $(\"kRate\").value = \"\"; $(\"kOrigins\").value = \"\";\n      toast(\"Key made\"); loadKeys();\n    }).catch(function () {});\n  });\n  $(\"kFilter\").addEventListener(\"change\", function () { loadKeys(); });\n  function loadKeys() {\n    api(\"keys\").then(function (j) {\n      if (!dbCheck(j) || !j.ok) return;\n      var f = $(\"kFilter\").value;\n      var ks = j.keys.filter(function (k) { return !f || k.state === f; });\n      var stateName = { active: \"Active\", expired: \"Expired\", off: \"Off\" };\n      $(\"keyList\").innerHTML = ks.length ? ks.map(function (k) {\n        return '<div class=\"key\" data-id=\"' + esc(k.id) + '\">' +\n          '<div class=\"head\"><span class=\"title\">' + esc(k.name) + '<\/span><span class=\"badge ' + k.state + '\">' + stateName[k.state] + \"<\/span><\/div>\" +\n          '<div class=\"code\"><code id=\"k_' + esc(k.id) + '\">' + esc(k.key) + '<\/code><button class=\"btn sm\" type=\"button\" data-copy=\"k_' + esc(k.id) + '\">Copy<\/button><\/div>' +\n          '<div class=\"meta\">' +\n          \"<div><span>Ends<\/span><b>\" + esc(when(k.expires)) + \"<\/b><\/div>\" +\n          \"<div><span>Time left<\/span><b>\" + esc(left(k.expires)) + \"<\/b><\/div>\" +\n          \"<div><span>Today<\/span><b>\" + fmt(k.today) + \"<\/b><\/div>\" +\n          \"<div><span>All time<\/span><b>\" + fmt(k.total) + \"<\/b><\/div>\" +\n          \"<div><span>Last used<\/span><b>\" + esc(ago(k.last)) + \"<\/b><\/div>\" +\n          \"<div><span>Per minute<\/span><b>\" + (k.rate ? fmt(k.rate) : \"Default\") + \"<\/b><\/div>\" +\n          '<div style=\"grid-column:span 2\"><span>Websites<\/span><b>' + esc(k.origins ? k.origins.split(\",\").join(\", \") : \"Any\") + \"<\/b><\/div>\" +\n          \"<\/div>\" +\n          '<div class=\"actions\">' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"toggle\" data-v=\"' + (k.enabled ? 0 : 1) + '\">' + (k.enabled ? \"Turn off\" : \"Turn on\") + \"<\/button>\" +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"add\" data-v=\"30\">+1 month<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"add\" data-v=\"365\">+1 year<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"days\">Set days<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"never\">No end<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"edit\">Edit<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"new\">New key text<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-a=\"del\">Delete<\/button>' +\n          \"<\/div><\/div>\";\n      }).join(\"\") : '<div class=\"empty\">No keys' + (f ? \" here\" : \" yet. Make one above.\") + \"<\/div>\";\n      var o = j.open || {};\n      $(\"openUse\").textContent = o.total ? \"Requests without a key: \" + fmt(o.today || 0) + \" today, \" + fmt(o.total) + \" in all.\" : \"\";\n    }).catch(function () {});\n  }\n  $(\"keyList\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-a]\"); if (!b) return;\n    var id = b.closest(\".key\").getAttribute(\"data-id\"), a = b.getAttribute(\"data-a\"), v = b.getAttribute(\"data-v\");\n    var send = function (body, msg) { api(\"keys/update\", Object.assign({ id: id }, body)).then(function (j) { toast(j.ok ? msg : j.error || \"Could not save\"); loadKeys(); }).catch(function () {}); };\n    if (a === \"toggle\") send({ enabled: v === \"1\" }, v === \"1\" ? \"Key on\" : \"Key off\");\n    if (a === \"add\") send({ addDays: Number(v) }, \"Time added\");\n    if (a === \"never\") send({ never: true }, \"The key has no end now\");\n    if (a === \"days\") { var d = prompt(\"Days from now (0 = no end)\", \"30\"); if (d !== null && d !== \"\" && Number(d) >= 0) send({ setDays: Number(d) }, \"Saved\"); }\n    if (a === \"edit\") {\n      var name = prompt(\"Name\", b.closest(\".key\").querySelector(\".title\").textContent); if (name === null) return;\n      var rate = prompt(\"Requests per minute (empty = default)\", \"\"); if (rate === null) return;\n      var orig = prompt(\"Only these websites (comma between, empty = any)\", \"\"); if (orig === null) return;\n      send({ name: name, rate: rate, origins: orig }, \"Saved\");\n    }\n    if (a === \"new\" && confirm(\"Make new key text? The old text stops working at once.\")) send({ newKey: true }, \"New key text made\");\n    if (a === \"del\" && confirm(\"Delete this key? Apps using it stop working.\")) api(\"keys/delete\", { id: id }).then(function () { toast(\"Key deleted\"); loadKeys(); }).catch(function () {});\n  });\n\n  // ---------- live requests ----------\n  function loadKeyNames() {\n    return api(\"keys\").then(function (j) {\n      if (!dbCheck(j) || !j.ok) return;\n      keyNames = { open: \"No key\", \"-\": \"Refused\" };\n      j.keys.forEach(function (k) { keyNames[k.id] = k.name; });\n      var sel = $(\"lKey\"), cur = sel.value;\n      sel.innerHTML = '<option value=\"\">All keys<\/option><option value=\"open\">No key<\/option><option value=\"-\">Refused<\/option>' + j.keys.map(function (k) { return '<option value=\"' + esc(k.id) + '\">' + esc(k.name) + \"<\/option>\"; }).join(\"\");\n      sel.value = cur;\n    }).catch(function () {});\n  }\n  function loadLogs() {\n    var q = \"logs?after=\" + lastLog + \"&kid=\" + encodeURIComponent($(\"lKey\").value) + \"&status=\" + $(\"lStatus\").value;\n    api(q).then(function (j) {\n      if (!dbCheck(j) || !j.ok) return;\n      if (!j.logs.length) { if (!$(\"logList\").children.length) $(\"logList\").innerHTML = '<div class=\"empty\" id=\"noLogs\">No requests yet<\/div>'; return; }\n      var nl = $(\"noLogs\"); if (nl) nl.remove();\n      lastLog = Math.max(lastLog, j.logs[0].id);\n      var html = j.logs.map(function (l) {\n        var ok = l.status < 400;\n        return '<div class=\"log\"><span class=\"st ' + (ok ? \"ok\" : \"bad\") + '\">' + l.status + '<\/span><span class=\"what\">' + esc(l.route) + (l.q ? '<span class=\"muted\"> ?' + esc(l.q) + \"<\/span>\" : \"\") + '<\/span><span class=\"when\">' + new Date(l.at).toLocaleTimeString(\"en-GB\") + \"<\/span>\" +\n          '<span><\/span><span class=\"sub\">' + esc(l.kname || keyNames[l.kid] || l.kid) + \" · \" + fmt(l.ms) + \" ms\" + (l.country ? \" · \" + esc(l.country) : \"\") + \"<\/span><\/div>\";\n      }).join(\"\");\n      var box = $(\"logList\");\n      box.insertAdjacentHTML(\"afterbegin\", html);\n      while (box.children.length > 300) box.lastChild.remove();\n    }).catch(function () {});\n  }\n  [\"lKey\", \"lStatus\"].forEach(function (id) { $(id).addEventListener(\"change\", function () { lastLog = 0; $(\"logList\").innerHTML = \"\"; loadLogs(); }); });\n  $(\"lPause\").addEventListener(\"click\", function () { paused = !paused; this.textContent = paused ? \"Resume\" : \"Pause\"; });\n\n  // ---------- servers ----------\n  var settings = {};\n  function loadServers(tilesOnly) {\n    if (!tilesOnly) $(\"srvList\").innerHTML = '<div class=\"empty\">Checking…<\/div>';\n    api(\"servers\").then(function (j) {\n      if (!dbCheck(j) || !j.ok) return;\n      var mine = j.servers.filter(function (s) { return !s.byApp; });\n      var up = mine.filter(function (s) { return s.ok; }).length;\n      $(\"tSrv\").textContent = up + \" / \" + mine.length;\n      var down = mine.filter(function (s) { return !s.ok; }).map(function (s) { return s.name; });\n      $(\"tSrvSub\").textContent = down.length ? \"Not answering: \" + down.join(\", \") : \"All answering\";\n      if (tilesOnly) return;\n      $(\"srvList\").innerHTML = j.servers.map(function (s) {\n        var sw = s.id !== \"al\" ? '<label class=\"switch\" title=\"On in the API\"><input type=\"checkbox\" data-sv=\"' + s.id + '\"' + (s.switchedOff ? \"\" : \" checked\") + \"><span><\/span><\/label>\" : \"\";\n        if (s.byApp) return '<div class=\"srv\"><span class=\"dot off\"><\/span><div class=\"name\">' + esc(s.name) + \"<small>\" + esc(s.note) + \"<\/small><\/div><\/div>\";\n        return '<div class=\"srv\"><span class=\"dot' + (s.ok ? \"\" : \" bad\") + '\"><\/span><div class=\"name\">' + esc(s.name) +\n          \"<small>\" + (s.ok ? \"Working\" : \"Not answering\") + \" · \" + fmt(s.ms) + \" ms\" + (s.note ? \" · \" + esc(s.note) : \"\") + (s.switchedOff ? \" · switched off in the API\" : \"\") + \"<\/small><\/div>\" + sw + \"<\/div>\";\n      }).join(\"\");\n    }).catch(function () {});\n  }\n  $(\"sCheck\").addEventListener(\"click\", function () { loadServers(); });\n  $(\"srvList\").addEventListener(\"change\", function (e) {\n    var i = e.target.closest(\"[data-sv]\"); if (!i) return;\n    var body = {}; body[\"off_\" + i.getAttribute(\"data-sv\")] = !i.checked;\n    api(\"settings\", body).then(function (j) { toast(j.ok ? (i.checked ? \"Server on\" : \"Server off\") : \"Could not save\"); loadServers(); }).catch(function () {});\n  });\n\n  // ---------- test ----------\n  $(\"tryChips\").addEventListener(\"click\", function (e) { var b = e.target.closest(\".chip\"); if (!b) return; $(\"tryPath\").value = b.getAttribute(\"data-p\"); runTry(); });\n  $(\"tryForm\").addEventListener(\"submit\", function (e) { e.preventDefault(); runTry(); });\n  function runTry() {\n    var p = $(\"tryPath\").value.trim() || \"/home\";\n    $(\"tryInfo\").textContent = \"Running…\"; $(\"tryOut\").classList.add(\"hide\"); $(\"tryCards\").innerHTML = \"\";\n    api(\"try?path=\" + encodeURIComponent(p)).then(function (j) {\n      if (!dbCheck(j)) return;\n      if (!j.ok) { $(\"tryInfo\").textContent = j.error || \"Error\"; return; }\n      var b = j.body || {};\n      var items = b.items || (b.sections ? [].concat.apply([], b.sections.map(function (s) { return s.items; })) : []);\n      $(\"tryInfo\").textContent = \"Took \" + fmt(j.ms) + \" ms\" + (items.length ? \" · \" + fmt(items.length) + \" titles\" : \"\") + (b.channels ? \" · \" + fmt(b.channels.length) + \" channels\" : \"\") + (b.ok === false ? \" · \" + (b.error || \"\") : \"\");\n      $(\"tryCards\").innerHTML = items.length ? '<div class=\"rows\" style=\"margin-top:10px\">' + items.slice(0, 12).map(function (it) {\n        return '<div class=\"row\"><span class=\"badge\">' + esc(it.src) + '<\/span><span class=\"name\">' + esc(it.name || it.title) + '<\/span><span class=\"num\">' + esc(it.year || \"\") + \"<\/span><\/div>\";\n      }).join(\"\") + \"<\/div>\" : \"\";\n      var out = $(\"tryOut\"); out.textContent = JSON.stringify(b, null, 2).slice(0, 60000); out.classList.remove(\"hide\");\n    }).catch(function () { $(\"tryInfo\").textContent = \"No connection\"; });\n  }\n\n  // ---------- settings ----------\n  function loadSettings() {\n    api(\"overview\").then(function (j) {\n      if (!dbCheck(j) || !j.ok) return;\n      settings = j.settings || {};\n      document.querySelectorAll(\"[data-s]\").forEach(function (i) { i.checked = settings[i.getAttribute(\"data-s\")] === \"1\"; });\n      $(\"sRate\").value = settings.rate || 300;\n      $(\"sDirect\").value = String(settings.direct_dl_sites || \"\").split(\",\").filter(Boolean).join(\", \");\n      $(\"sTtl\").value = settings.default_link_ttl_sec != null ? String(settings.default_link_ttl_sec) : \"3600\";\n      $(\"rlUrl\").value = settings.mb_relay_url || \"\";\n      $(\"rlKeyInfo\").textContent = settings.mb_relay_key_set === \"1\" ? \"A key is saved. Leave the box empty to keep it.\" : \"No key saved yet.\";\n    }).catch(function () {});\n  }\n  function rlSay(ok, text) { var e = $(\"rlStatus\"); e.textContent = text; e.style.color = ok ? \"#34c759\" : \"#ff6b6b\"; }\n  $(\"rlNew\").addEventListener(\"click\", function () {\n    var a = new Uint8Array(24), abc = \"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789\", k = \"\";\n    crypto.getRandomValues(a); for (var n = 0; n < a.length; n++) k += abc[a[n] % abc.length];\n    $(\"rlKey\").value = k; rlSay(true, \"New key made. Copy it, put it in the Space secrets as RELAY_KEY, then press Save here.\");\n  });\n  $(\"rlCopy\").addEventListener(\"click\", function () {\n    var t = $(\"rlKey\").value; if (!t) { toast(\"The key box is empty\"); return; }\n    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast(\"Copied\"); }, function () { prompt(\"Copy this:\", t); });\n  });\n  $(\"rlSave\").addEventListener(\"click\", function () {\n    var body = { mb_relay_url: $(\"rlUrl\").value.trim() };\n    var k = $(\"rlKey\").value.trim(); if (k) body.mb_relay_key = k;\n    api(\"settings\", body).then(function (j) {\n      if (!j.ok) { rlSay(false, j.error || \"Could not save\"); return; }\n      settings = j.settings || settings; $(\"rlKey\").value = \"\";\n      $(\"rlKeyInfo\").textContent = settings.mb_relay_key_set === \"1\" ? \"A key is saved. Leave the box empty to keep it.\" : \"No key saved yet.\";\n      rlSay(true, body.mb_relay_url ? \"Saved. Press \\u201cTest the relay\\u201d to check it.\" : \"Saved. The relay is off; the worker asks MovieBox directly.\");\n    }).catch(function () { rlSay(false, \"Could not save\"); });\n  });\n  $(\"vdTest\").addEventListener(\"click\", function () {\n    var o = $(\"vdOut\"); o.style.color = \"\"; o.textContent = \"Testing one S1 video\\u2026 (up to 30 seconds)\";\n    api(\"s1/videotest\", {}).then(function (j) {\n      if (!j.cloudflare) { o.style.color = \"#ff6b6b\"; o.textContent = j.error || \"Test failed\"; return; }\n      var mark = function (st) { return (st === 200 || st === 206) ? \"\\u2705 \" + st : \"\\u274c \" + (st || \"no answer\"); };\n      var lines = [\"Video: \" + (j.title || \"?\") + \" (\" + j.host + \")\", \"\", \"From Cloudflare:\"];\n      j.cloudflare.forEach(function (x) { lines.push(\"  \" + mark(x.status) + \"  \" + x.referer); });\n      if (Array.isArray(j.relay)) { lines.push(\"\", \"From the relay:\"); j.relay.forEach(function (x) { lines.push(\"  \" + mark(x.status) + \"  \" + x.referer); }); }\n      else if (j.relay && j.relay.error) lines.push(\"\", \"Relay: \" + j.relay.error + \" (update the relay on GitHub to get this check)\");\n      if (j.viaFile !== null && j.viaFile !== undefined) { lines.push(\"\", \"Through the S1 server (how videos play):\"); lines.push(\"  \" + (typeof j.viaFile === \"number\" ? mark(j.viaFile) : \"\\u274c \" + j.viaFile)); }\n      if (j.direct) { lines.push(\"\", \"Cloudflare asks MovieBox itself:\"); lines.push(\"  MovieBox: \" + (j.direct.api === 200 ? \"\\u2705 answered\" : \"\\u274c \" + j.direct.api)); if (j.direct.file !== undefined) lines.push(\"  File: \" + mark(j.direct.file)); }\n      lines.push(\"\", j.verdict);\n      o.style.color = j.ok ? \"#34c759\" : \"\"; o.textContent = lines.join(\"\\n\");\n    }).catch(function () { o.style.color = \"#ff6b6b\"; o.textContent = \"Could not test\"; });\n  });\n  $(\"rlTest\").addEventListener(\"click\", function () {\n    rlSay(true, \"Testing\\u2026\");\n    api(\"relay/test\", {}).then(function (j) {\n      rlSay(!!j.ok, (j.ok ? j.message : j.error || \"Not working\") + (j.ms ? \" (\" + j.ms + \" ms)\" : \"\"));\n    }).catch(function () { rlSay(false, \"Could not test\"); });\n  });\n  document.querySelectorAll(\"[data-s]\").forEach(function (i) {\n    i.addEventListener(\"change\", function () {\n      var k = i.getAttribute(\"data-s\");\n      if (k === \"api_off\" && i.checked && !confirm(\"Pause the API for every app and website?\")) { i.checked = false; return; }\n      var body = {}; body[k] = i.checked;\n      api(\"settings\", body).then(function (j) { toast(j.ok ? \"Saved\" : \"Could not save\"); }).catch(function () {});\n    });\n  });\n  $(\"sTtl\").addEventListener(\"change\", function () { api(\"settings\", { default_link_ttl_sec: $(\"sTtl\").value }).then(function (j) { toast(j.ok ? \"Saved\" : \"Could not save\"); }).catch(function () {}); });\n  $(\"sDirect\").addEventListener(\"change\", function () { api(\"settings\", { direct_dl_sites: $(\"sDirect\").value }).then(function (j) { toast(j.ok ? \"Saved\" : (j.error || \"Could not save\")); }).catch(function () {}); });\n  $(\"sRate\").addEventListener(\"change\", function () { api(\"settings\", { rate: $(\"sRate\").value }).then(function (j) { toast(j.ok ? \"Saved\" : \"Could not save\"); }).catch(function () {}); });\n  $(\"clearLog\").addEventListener(\"click\", function () { if (confirm(\"Delete the whole request log?\")) api(\"logs/clear\", {}).then(function () { toast(\"Log cleared\"); }).catch(function () {}); });\n  $(\"apiBase\").textContent = location.origin;\n\n  // ---------- links ----------\n  var linkRows = {};\n  function linkState(l) { return l.status === \"revoked\" ? \"revoked\" : l.expires_at && l.expires_at < Date.now() ? \"expired\" : \"active\"; }\n  function loadLinks() {\n    if (!$(\"linkList\").innerHTML) $(\"linkList\").innerHTML = '<div class=\"empty\">Loading…<\/div>';\n    api(\"links\").then(function (j) {\n      if (!dbCheck(j)) return;\n      if (!j.ok) { $(\"linkList\").innerHTML = '<div class=\"empty\">' + esc(j.error || \"Could not load\") + \"<\/div>\"; return; }\n      var f = $(\"lnFilter\").value;\n      linkRows = {};\n      var list = (j.links || []).filter(function (l) { return !f || linkState(l) === f; });\n      if (!list.length) { $(\"linkList\").innerHTML = '<div class=\"empty\">No links.<\/div>'; return; }\n      $(\"linkList\").innerHTML = list.map(function (l) {\n        linkRows[l.link_id] = l;\n        var st = linkState(l), id = esc(l.link_id);\n        return '<div class=\"lnk\"><div class=\"t\">' + esc(l.title) + '<\/div><small><span class=\"st-' + st + '\">' + esc(st) + \"<\/span> · \" + id + \" · \" + esc(String(l.src || \"\").toUpperCase()) +\n          \" · \" + fmt(l.click_count) + \" clicks\" + (l.max_clicks ? \" of \" + fmt(l.max_clicks) : \"\") + \" · \" + (l.expires_at ? (st === \"expired\" ? \"ended \" : \"expires \") + when(l.expires_at) : \"never expires\") +\n          \" · made \" + ago(l.created_at) + (l.last_clicked_at ? \" · last click \" + ago(l.last_clicked_at) : \"\") + \"<\/small>\" +\n          '<div class=\"lnk-actions\">' +\n          '<button class=\"btn sm\" type=\"button\" data-la=\"copy\" data-id=\"' + id + '\">Copy<\/button>' +\n          '<button class=\"btn sm\" type=\"button\" data-la=\"open\" data-id=\"' + id + '\">Open<\/button>' +\n          (l.expires_at ? '<button class=\"btn sm\" type=\"button\" data-la=\"unlimited\" data-id=\"' + id + '\">Make unlimited<\/button>' : \"\") +\n          '<button class=\"btn sm\" type=\"button\" data-la=\"h24\" data-id=\"' + id + '\">+24h<\/button>' +\n          (st !== \"revoked\" ? '<button class=\"btn sm\" type=\"button\" data-la=\"revoke\" data-id=\"' + id + '\">Revoke<\/button>' : \"\") +\n          \"<\/div><\/div>\";\n      }).join(\"\");\n    }).catch(function () {});\n  }\n  function copyText(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast(\"Copied\"); }, function () { prompt(\"Copy this:\", t); }); }\n  $(\"lnFilter\").addEventListener(\"change\", loadLinks);\n  $(\"lnReload\").addEventListener(\"click\", loadLinks);\n  $(\"linkList\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-la]\"); if (!b) return;\n    var id = b.getAttribute(\"data-id\"), act = b.getAttribute(\"data-la\"), l = linkRows[id];\n    if (act === \"copy\" && l) return copyText(l.url);\n    if (act === \"open\" && l) return void window.open(l.url, \"_blank\", \"noopener\");\n    if (act === \"revoke\") {\n      if (!confirm(\"Revoke this link? It stops working at once.\")) return;\n      return void api(\"links/revoke\", { id: id }).then(function (j) { toast(j.ok ? \"Link revoked\" : j.error || \"Could not save\"); loadLinks(); }).catch(function () {});\n    }\n    if (act === \"unlimited\" || act === \"h24\") {\n      var body = act === \"unlimited\" ? { id: id, unlimited: true } : { id: id, addSeconds: 86400 };\n      api(\"links/extend\", body).then(function (j) {\n        if (!j.ok) { toast(j.error || \"Could not save\"); return; }\n        toast(act === \"unlimited\" ? \"Link never expires now — new address copied\" : \"24 hours added — new address copied\");\n        if (j.url) copyText(j.url);\n        loadLinks();\n      }).catch(function () {});\n    }\n  });\n\n  // ---------- errors ----------\n  function loadErrors() {\n    $(\"errList\").innerHTML = '<div class=\"empty\">Loading…<\/div>';\n    api(\"errors\" + ($(\"eSrc\").value ? \"?src=\" + encodeURIComponent($(\"eSrc\").value) : \"\")).then(function (j) {\n      if (!dbCheck(j)) return;\n      if (!j.ok) { $(\"errList\").innerHTML = '<div class=\"empty\">' + esc(j.error || \"Could not load\") + \"<\/div>\"; return; }\n      var list = j.errors || [];\n      if (!list.length) { $(\"errList\").innerHTML = '<div class=\"empty\">No errors. All good.<\/div>'; return; }\n      $(\"errList\").innerHTML = list.map(function (r) {\n        return '<div class=\"err-row\"><b>[' + esc(String(r.src || \"\").toUpperCase()) + \"]<\/b>\" + esc(r.error_code || \"\") + \" &nbsp;\" + esc(r.message || \"\") +\n          (r.resolved_by_src ? ' <span class=\"st-active\">→ Failover: ' + esc(String(r.resolved_by_src).toUpperCase()) + \"<\/span>\" : \"\") +\n          \"<small>\" + esc(new Date(r.at).toLocaleString()) + \" · \" + esc(r.route || \"\") + (r.item_id ? \" · \" + esc(r.item_id) : \"\") + (r.retry_count ? \" · \" + fmt(r.retry_count) + \" retries\" : \"\") + \"<\/small><\/div>\";\n      }).join(\"\");\n    }).catch(function () {});\n  }\n  $(\"eSrc\").addEventListener(\"change\", loadErrors);\n  $(\"eReload\").addEventListener(\"click\", loadErrors);\n  $(\"eClear\").addEventListener(\"click\", function () { if (confirm(\"Delete the whole error log?\")) api(\"errors/clear\", {}).then(function () { toast(\"Error log cleared\"); loadErrors(); }).catch(function () {}); });\n\n  // ---------- app config (visual editor + raw JSON) ----------\n  var cfg = null, cfgMode = \"visual\";\n  var BOOL = \"bool\", TEXT = \"text\", AREA = \"area\", COLOR = \"color\", SEL = \"select\";\n  var CFG_FORM = [\n    { h: \"App identity & maintenance\", f: [\n      [\"appName\", TEXT, \"App name\"],\n      [\"apiBaseUrl\", TEXT, \"API base URL (optional custom domain)\"],\n      [\"customConfigPath\", TEXT, \"Custom JSON link path (e.g. /cinedor.json)\"],\n      [\"maintenanceMode\", BOOL, \"Maintenance mode (pauses apps & player)\"],\n      [\"maintenanceMessage\", AREA, \"Maintenance message\"] ] },\n    { h: \"My video player branding & rules\", f: [\n      [\"player.brandName\", TEXT, \"Brand name\"],\n      [\"player.logoText\", TEXT, \"Logo text\"],\n      [\"player.watermarkText\", TEXT, \"Watermark text\"],\n      [\"player.accentColor\", COLOR, \"Accent color\"],\n      [\"player.defaultQuality\", SEL, \"Default quality\", [[\"best\", \"Best (Auto HLS first)\"], [\"auto\", \"Auto (HLS first)\"], [\"1080p\", \"1080p\"], [\"720p\", \"720p\"], [\"480p\", \"480p\"], [\"360p\", \"360p\"]]],\n      [\"player.proxyMode\", SEL, \"Stream proxy mode\", [[\"auto\", \"Auto (fallback to proxy)\"], [\"always\", \"Always proxy via API\"], [\"direct\", \"Direct only\"]]],\n      [\"player.embedUrlTemplate\", TEXT, \"Embed URL template\"],\n      [\"player.allowedEmbedOrigins\", TEXT, \"Allowed embed domains (comma separated, empty = any)\"],\n      [\"@two\", [\n        [\"player.lockToMyPlayer\", \"Lock to my player\"], [\"player.watermarkEnabled\", \"Watermark\"],\n        [\"player.autoplay\", \"Autoplay\"], [\"player.allowDownloadButton\", \"Download button\"],\n        [\"player.allowQualitySwitch\", \"Quality switch\"], [\"player.allowSpeedControl\", \"Speed control\"],\n        [\"player.allowPip\", \"Picture-in-picture\"], [\"player.allowIframeEmbed\", \"Allow iframe embed\"] ]] ] },\n    { h: \"Feature switches\", f: [\n      [\"@two\", [[\"features.home\", \"Home\"], [\"features.search\", \"Search\"], [\"features.downloads\", \"Downloads\"], [\"features.streaming\", \"Streaming\"],\n        [\"features.liveTv\", \"Live TV\"], [\"features.sports\", \"Sports\"], [\"features.subtitles\", \"Subtitles\"]]] ] },\n    { h: \"Server names & order\", servers: true },\n    { h: \"App update\", f: [\n      [\"appUpdate.latestVersion\", TEXT, \"Latest version\"],\n      [\"appUpdate.minVersion\", TEXT, \"Minimum version\"],\n      [\"appUpdate.updateUrl\", TEXT, \"APK / store URL\"],\n      [\"appUpdate.message\", AREA, \"Update message\"],\n      [\"appUpdate.forceUpdate\", BOOL, \"Force update\"] ] },\n    { h: \"In-app notice\", f: [\n      [\"notice.enabled\", BOOL, \"Show the notice\"],\n      [\"notice.title\", TEXT, \"Notice title\"],\n      [\"notice.message\", AREA, \"Notice message\"],\n      [\"notice.ctaText\", TEXT, \"Button text (optional)\"],\n      [\"notice.ctaUrl\", TEXT, \"Button URL (optional)\"] ] },\n    { h: \"Ads / VAST\", f: [\n      [\"ads.enabled\", BOOL, \"Ads on\"],\n      [\"ads.provider\", SEL, \"Provider\", [[\"none\", \"None\"], [\"admob\", \"AdMob\"], [\"unity\", \"Unity Ads\"], [\"applovin\", \"AppLovin\"], [\"vast\", \"VAST video tag\"], [\"custom\", \"Custom\"]]],\n      [\"ads.bannerId\", TEXT, \"Banner ID\"],\n      [\"ads.interstitialId\", TEXT, \"Interstitial ID\"],\n      [\"ads.vastUrl\", TEXT, \"VAST tag URL (optional)\"] ] }\n  ];\n  var SRV_IDS = [\"s1\", \"s2\", \"s3\", \"s4\", \"s5\", \"s6\", \"s7\", \"rt\", \"tv\"];\n  function getPath(o, p) { return p.split(\".\").reduce(function (a, k) { return a == null ? undefined : a[k]; }, o); }\n  function setPath(o, p, v) { var ks = p.split(\".\"), a = o; for (var i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null || typeof a[ks[i]] !== \"object\") a[ks[i]] = {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }\n  function uid(p) { return \"cf_\" + p.replace(/[^a-zA-Z0-9]/g, \"_\"); }\n  function boolBox(p, label) {\n    return '<label class=\"bx\"><span>' + esc(label) + '<\/span><span class=\"switch\"><input type=\"checkbox\" data-cp=\"' + esc(p) + '\" data-ct=\"bool\"' + (getPath(cfg, p) ? \" checked\" : \"\") + \"><span><\/span><\/span><\/label>\";\n  }\n  function renderVisual() {\n    if (!cfg) return;\n    var h = \"\";\n    CFG_FORM.forEach(function (sec) {\n      h += \"<h3>\" + esc(sec.h) + \"<\/h3>\";\n      if (sec.servers) {\n        h += '<p class=\"muted small\" style=\"margin:0\">Name shown in the app and the order (1 = first). Switch servers on or off on the Servers tab.<\/p>';\n        SRV_IDS.forEach(function (id) {\n          var sv = (cfg.servers && cfg.servers[id]) || {};\n          h += '<div class=\"srvrow\"><b>' + id.toUpperCase() + '<\/b><input class=\"i\" data-cp=\"servers.' + id + '.name\" data-ct=\"text\" value=\"' + esc(sv.name || \"\") + '\" maxlength=\"60\">' +\n            '<input class=\"i\" type=\"number\" min=\"1\" max=\"99\" inputmode=\"numeric\" data-cp=\"servers.' + id + '.priority\" data-ct=\"num\" value=\"' + esc(sv.priority || \"\") + '\"><\/div>';\n        });\n        return;\n      }\n      sec.f.forEach(function (fd) {\n        if (fd[0] === \"@two\") { h += '<div class=\"two fld\">' + fd[1].map(function (x) { return boolBox(x[0], x[1]); }).join(\"\") + \"<\/div>\"; return; }\n        var p = fd[0], type = fd[1], label = fd[2], v = getPath(cfg, p), id = uid(p);\n        if (type === BOOL) { h += '<div class=\"fld\">' + boolBox(p, label) + \"<\/div>\"; return; }\n        h += '<div class=\"fld\"><label class=\"f\" for=\"' + id + '\">' + esc(label) + \"<\/label>\";\n        if (type === AREA) h += '<textarea class=\"i\" id=\"' + id + '\" rows=\"3\" data-cp=\"' + esc(p) + '\" data-ct=\"text\">' + esc(v == null ? \"\" : v) + \"<\/textarea>\";\n        else if (type === SEL) h += '<select class=\"i\" id=\"' + id + '\" data-cp=\"' + esc(p) + '\" data-ct=\"text\">' + fd[3].map(function (o) { return '<option value=\"' + esc(o[0]) + '\"' + (String(v) === o[0] ? \" selected\" : \"\") + \">\" + esc(o[1]) + \"<\/option>\"; }).join(\"\") + \"<\/select>\";\n        else if (type === COLOR) {\n          var c = /^#[0-9a-fA-F]{6}$/.test(String(v || \"\")) ? v : \"#E50914\";\n          h += '<div class=\"clr\"><input type=\"color\" value=\"' + esc(c) + '\" data-cp=\"' + esc(p) + '\" data-ct=\"color\"><input class=\"i\" id=\"' + id + '\" value=\"' + esc(v || \"\") + '\" data-cp=\"' + esc(p) + '\" data-ct=\"text\" maxlength=\"7\"><\/div>';\n        } else h += '<input class=\"i\" id=\"' + id + '\" value=\"' + esc(v == null ? \"\" : v) + '\" data-cp=\"' + esc(p) + '\" data-ct=\"text\" spellcheck=\"false\" autocapitalize=\"off\">';\n        h += \"<\/div>\";\n      });\n    });\n    $(\"cfgVisual\").innerHTML = h;\n  }\n  function onVisualInput(e) {\n    var el = e.target.closest(\"[data-cp]\"); if (!el || !cfg) return;\n    var p = el.getAttribute(\"data-cp\"), t = el.getAttribute(\"data-ct\"), v;\n    if (t === \"bool\") v = el.checked;\n    else if (t === \"num\") v = Math.max(1, Math.min(99, Number(el.value) || 1));\n    else v = el.value;\n    setPath(cfg, p, v);\n    if (t === \"color\") { var tx = $(uid(p)); if (tx) tx.value = v; }\n    if (p === \"player.accentColor\" && t === \"text\" && /^#[0-9a-fA-F]{6}$/.test(v)) { var cp = $(\"cfgVisual\").querySelector('input[type=color][data-cp=\"player.accentColor\"]'); if (cp) cp.value = v; }\n    updateCfgLinks();\n  }\n  $(\"cfgVisual\").addEventListener(\"input\", onVisualInput);\n  $(\"cfgVisual\").addEventListener(\"change\", onVisualInput);\n  function updateCfgLinks() {\n    if (!cfg) return;\n    var base = String(cfg.apiBaseUrl || location.origin).replace(/\\/+$/, \"\");\n    var link = (cfg.endpoints && cfg.endpoints.customConfig) || base + (cfg.customConfigPath || \"/config\");\n    $(\"cfgLink\").textContent = link; $(\"cfgLinkOpen\").href = link;\n    var tpl = String((cfg.player && cfg.player.embedUrlTemplate) || base + \"/watch?src={src}&id={id}\").replace(\"{base}\", base);\n    $(\"cfgEmbed\").textContent = '<iframe src=\"' + tpl.replace(\"{src}\", \"s2\").replace(\"{id}\", \"MOVIE-PATH\") + '\" width=\"100%\" height=\"480\" allow=\"autoplay; fullscreen; picture-in-picture\" allowfullscreen frameborder=\"0\"><\/iframe>';\n  }\n  function currentCfg() {\n    if (cfgMode === \"raw\") {\n      var obj = JSON.parse($(\"cfgText\").value);\n      if (!obj || typeof obj !== \"object\" || Array.isArray(obj)) throw new Error(\"The config must be one { ... } object.\");\n      return obj;\n    }\n    return cfg;\n  }\n  function setMode(m) {\n    $(\"cfgErr\").textContent = \"\";\n    if (m === \"visual\" && cfgMode === \"raw\") {\n      try { cfg = currentCfg(); } catch (e) { $(\"cfgErr\").textContent = \"Fix the JSON first: \" + e.message; return; }\n    }\n    if (m === \"raw\") $(\"cfgText\").value = JSON.stringify(cfg, null, 2);\n    cfgMode = m;\n    document.querySelectorAll(\"#cfgMode button\").forEach(function (b) { b.classList.toggle(\"on\", b.getAttribute(\"data-m\") === m); });\n    $(\"cfgVisual\").classList.toggle(\"hide\", m !== \"visual\");\n    $(\"cfgRawCard\").classList.toggle(\"hide\", m !== \"raw\");\n    if (m === \"visual\") renderVisual();\n    updateCfgLinks();\n  }\n  $(\"cfgMode\").addEventListener(\"click\", function (e) { var b = e.target.closest(\"button[data-m]\"); if (b) setMode(b.getAttribute(\"data-m\")); });\n  function showCfg(c) { cfg = c; if (cfgMode === \"raw\") $(\"cfgText\").value = JSON.stringify(cfg, null, 2); else renderVisual(); updateCfgLinks(); }\n  function loadConfig() {\n    $(\"cfgErr\").textContent = \"\";\n    api(\"config\").then(function (j) {\n      if (!dbCheck(j)) return;\n      if (!j.ok) { $(\"cfgErr\").textContent = j.error || \"Could not load\"; return; }\n      showCfg(j.config);\n    }).catch(function () {});\n  }\n  $(\"cfgReload\").addEventListener(\"click\", loadConfig);\n  $(\"cfgSave\").addEventListener(\"click\", function () {\n    var obj;\n    $(\"cfgErr\").textContent = \"\";\n    try { obj = currentCfg(); } catch (e) { $(\"cfgErr\").textContent = \"Not valid JSON: \" + e.message; return; }\n    api(\"config/save\", { config: obj }).then(function (j) {\n      if (!j.ok) { $(\"cfgErr\").textContent = j.error || \"Could not save\"; return; }\n      toast(\"Config saved\"); showCfg(j.config);\n    }).catch(function () {});\n  });\n  $(\"cfgReset\").addEventListener(\"click\", function () {\n    if (!confirm(\"Remove every change and go back to the default config?\")) return;\n    api(\"config/save\", { reset: true }).then(function (j) { toast(j.ok ? \"Back to defaults\" : j.error || \"Could not save\"); if (j.ok) showCfg(j.config); }).catch(function () {});\n  });\n  $(\"cfgCopy\").addEventListener(\"click\", function () {\n    try { copyText(JSON.stringify(currentCfg(), null, 2)); } catch (e) { $(\"cfgErr\").textContent = \"Not valid JSON: \" + e.message; }\n  });\n  $(\"cfgDownload\").addEventListener(\"click\", function () {\n    var obj; try { obj = currentCfg(); } catch (e) { $(\"cfgErr\").textContent = \"Not valid JSON: \" + e.message; return; }\n    var a = document.createElement(\"a\");\n    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: \"application/json\" }));\n    a.download = \"cinedor-config.json\"; document.body.appendChild(a); a.click();\n    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);\n  });\n\n  // ---------- copy ----------\n  document.addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-copy]\"); if (!b) return;\n    var t = $(b.getAttribute(\"data-copy\")).textContent;\n    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast(\"Copied\"); }, function () { prompt(\"Copy this:\", t); });\n  });\n\n  // Start: signed in already?\n  api(\"overview\").then(function () { showApp(); }).catch(function () {});\n})();\n<\/script>\n<\/body>\n<\/html>\n";

// ---------- Remote JSON Config, Stream Proxy & Standalone Watch Player ----------

function getWorkerRemoteConfig(originBase) {
  const baseDefault = String(originBase || "").replace(/\/+$/, "");
  const def = {
    schemaVersion: 1,
    updatedAt: Date.now(),
    appName: "CINEDOR",
    apiBaseUrl: baseDefault,
    maintenanceMode: SET.api_off === "1",
    maintenanceMessage: "",
    requireApiKey: SET.require_key === "1",
    features: { home: true, search: true, downloads: true, streaming: true, liveTv: true, sports: true, subtitles: true },
    servers: {
      s1: { enabled: !off("s1"), priority: 1, name: "Cinedor Server 1" },
      s2: { enabled: !off("s2"), priority: 2, name: "Cinedor Server 2" },
      s3: { enabled: !off("s3"), priority: 3, name: "Cinedor Server 3" },
      s4: { enabled: !off("s4"), priority: 4, name: "Cinedor Server 4" },
      s5: { enabled: !off("s5"), priority: 5, name: "Cinedor Server 5" },
      s6: { enabled: !off("s6"), priority: 6, name: "Cinedor Server 6" },
      s7: { enabled: !off("s7"), priority: 7, name: "Cinedor Server 7" },
      rt: { enabled: !off("rt"), priority: 8, name: "Cinedor Stream Server" },
      tv: { enabled: !off("tv"), priority: 9, name: "Cinedor Live TV" },
    },
    player: {
      brandName: "CINEDOR",
      accentColor: "#E50914",
      logoText: "CINEDOR",
      watermarkText: "CINEDOR",
      watermarkEnabled: true,
      autoplay: false,
      allowDownloadButton: true,
      allowQualitySwitch: true,
      allowSpeedControl: true,
      allowPip: true,
      allowIframeEmbed: true,
      embedUrlTemplate: baseDefault + "/watch?src={src}&id={id}",
      defaultQuality: "best",
      proxyMode: "auto",
      lockToMyPlayer: true,
      allowedEmbedOrigins: "",
    },
    appUpdate: { latestVersion: "1.0.0", minVersion: "1.0.0", forceUpdate: false, updateUrl: "", message: "" },
    notice: { enabled: false, title: "", message: "", ctaText: "", ctaUrl: "" },
    ads: { enabled: false, provider: "none", bannerId: "", interstitialId: "", vastUrl: "" },
    extra: {},
  };
  let stored = {};
  if (SET.remote_config_json) {
    try { stored = JSON.parse(SET.remote_config_json) || {}; } catch { stored = {}; }
  }
  const merged = {
    ...def,
    ...stored,
    features: { ...def.features, ...(stored.features || {}) },
    player: { ...def.player, ...(stored.player || {}) },
    appUpdate: { ...def.appUpdate, ...(stored.appUpdate || {}) },
    notice: { ...def.notice, ...(stored.notice || {}) },
    ads: { ...def.ads, ...(stored.ads || {}) },
    servers: { ...def.servers },
  };
  for (const sid of ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "rt", "tv"]) {
    const ss = stored.servers && stored.servers[sid];
    merged.servers[sid] = {
      enabled: !off(sid),
      priority: (ss && Number(ss.priority)) || def.servers[sid].priority,
      name: (ss && ss.name) || def.servers[sid].name,
    };
  }
  const base = (merged.apiBaseUrl && isSafePublicUrl(merged.apiBaseUrl) ? merged.apiBaseUrl : baseDefault).replace(/\/+$/, "");
  const rawCp = String(merged.customConfigPath || "/cinedor.json").trim();
  const customPath = /^\/[a-zA-Z0-9._\-\/]{1,80}$/.test(rawCp) && !rawCp.includes("..") ? rawCp.replace(/\/+$/, "") : "/cinedor.json";
  merged.apiBaseUrl = base;
  merged.customConfigPath = customPath;
  merged.requireApiKey = SET.require_key === "1";
  merged.maintenanceMode = Boolean(merged.maintenanceMode) || SET.api_off === "1";
  merged.player.embedUrlTemplate = String(merged.player.embedUrlTemplate || "{base}/watch?src={src}&id={id}").replace("{base}", base);
  merged.endpoints = {
    config: base + "/config",
    customConfig: base + customPath,
    health: base + "/health",
    home: base + "/home",
    list: base + "/list?cat=movies&page=1",
    search: base + "/search?q={query}",
    resolve: base + "/u/resolve?src={src}&id={id}",
    episode: base + "/u/episode?src={src}&id={id}&se={se}&ep={ep}&name={name}",
    servers: base + "/u/servers",
    tv: base + "/tv",
    generateLink: base + "/links/generate",
    streamProxy: base + "/stream?url={encodedUrl}&src={src}",
    playerEmbed: base + "/watch?src={src}&id={id}",
    playerDirect: base + "/watch?url={encodedUrl}&title={title}",
  };
  return merged;
}

// MovieBox file servers sometimes change which "Referer" they accept. The worker tries these in
// order and remembers the one that worked (for 6 hours), so videos keep working on their own.
const S1_REFERERS = ["https://moviebox01.com/", "https://fmoviesunblocked.net/", "https://h5.aoneroom.com/", "https://moviebox.ph/", ""];
const S1_REF_KEY = "https://cinedor.internal/s1-referer";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
let s1RefGood = null;
function isS1File(target, src) { return src === "s1" || /hakunaymatata\.com|aoneroom\.com/i.test(String(target || "")); }
async function s1FetchFile(target, init) {
  // The S1 server (Hugging Face) asked MovieBox for this link, so only it can open the file: ask it first.
  const rl = mbRelay();
  if (rl) {
    try {
      const h = { "X-Relay-Key": rl.key };
      const rg = init.headers && (init.headers.Range || init.headers.range);
      if (rg) h.Range = rg;
      const r = await fetch(rl.url + "/file?u=" + enc(target), { method: init.method || "GET", headers: h, redirect: "follow" });
      if (r.headers.get("x-cinedor-relay") === "ok" && ![401, 403, 427, 429].includes(r.status) && r.status < 500) return r;
      if (r.body && r.body.cancel) r.body.cancel().catch(() => {});
    } catch {}
  }
  if (s1RefGood === null) { const v = await mbCacheGet(S1_REF_KEY); s1RefGood = v === "" ? null : v === "(none)" ? "" : v || null; }
  const order = s1RefGood !== null ? [s1RefGood, ...S1_REFERERS.filter((r) => r !== s1RefGood)] : S1_REFERERS.slice();
  let last = null;
  for (const ref of order) {
    const headers = { ...(init.headers || {}), "User-Agent": BROWSER_UA };
    if (ref) headers.Referer = ref; else delete headers.Referer;
    const r = await fetch(target, { ...init, headers, redirect: "follow" });
    if (r.status !== 401 && r.status !== 403 && r.status !== 427 && r.status !== 429) {
      if (r.ok && ref !== s1RefGood) { s1RefGood = ref; await mbCachePut(S1_REF_KEY, ref || "(none)", 6 * 3600); }
      return r;
    }
    if (last && last.body && last.body.cancel) last.body.cancel().catch(() => {});
    last = r;
  }
  return last;
}

function refererForStream(rawUrl, src) {
  if (src === "s1" || /hakunaymatata\.com|aoneroom\.com/i.test(rawUrl)) return MB_WEB_ORIGIN + "/";
  if (src === "s5" || /filmsoo\.vip/i.test(rawUrl)) return "https://filmsoo.vip/";
  if (src === "s2" || /movielinkbd/i.test(rawUrl)) return "https://movielinkbd.work/";
  return "";
}

// Secret for signing /stream proxy links. Never a value written in this file: with no TOKEN_SECRET or
// ADMIN_PASSWORD set, a random secret is created once and kept in D1 so every worker instance agrees on it.
let streamSecretCache = "";
function randomSecretHex() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
async function streamSigningSecret() {
  const configured = String(E.TOKEN_SECRET || E.ADMIN_PASSWORD || "").trim();
  if (configured) return configured;
  if (streamSecretCache) return streamSecretCache;
  if (DB) {
    try {
      await DB.prepare("INSERT OR IGNORE INTO settings (k, v) VALUES (?, ?)").bind("_stream_secret", randomSecretHex()).run();
      const row = await DB.prepare("SELECT v FROM settings WHERE k = ?").bind("_stream_secret").first();
      if (row && row.v) streamSecretCache = String(row.v);
    } catch {
      // fall through to an instance-only secret
    }
  }
  if (!streamSecretCache) streamSecretCache = randomSecretHex();
  return streamSecretCache;
}

async function workerStreamHmac(rawUrl, src, expMs) {
  const secret = await streamSigningSecret();
  const encTxt = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encTxt.encode("stream_player:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encTxt.encode(expMs + "." + String(src || "").toLowerCase() + "." + rawUrl));
  return btoa(String.fromCharCode(...new Uint8Array(sigBuf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------- Sealed links ----------
// The real file address is encrypted (AES-GCM) inside the link, so no page, app or visitor ever sees it,
// and nobody can change it. A sealed link can also carry the viewer's IP (Settings: "Links only work on
// the viewer's device"); then it plays only for that viewer.
let sealKeyCache = null, sealKeyFor = "";
async function sealKey() {
  const secret = await streamSigningSecret();
  if (sealKeyCache && sealKeyFor === secret) return sealKeyCache;
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("cinedor_seal_v1:" + secret));
  sealKeyCache = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  sealKeyFor = secret;
  return sealKeyCache;
}
function b64uEnc(u8) {
  let bin = "";
  for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uDec(str) {
  let t = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function sealLink(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealKey(), new TextEncoder().encode(JSON.stringify(obj))));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv); all.set(ct, 12);
  return b64uEnc(all);
}
async function openLink(tok) {
  try {
    const all = b64uDec(tok);
    if (all.length < 29) return null;
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.subarray(0, 12) }, await sealKey(), all.subarray(12));
    const o = JSON.parse(new TextDecoder().decode(pt));
    return o && typeof o === "object" ? o : null;
  } catch { return null; }
}
// IPv4 as is; IPv6 by its first 64 bits (phones change the rest often).
function ipKey(ip) {
  const v = String(ip || "").trim().toLowerCase();
  if (!v.includes(":")) return v;
  const [a, b] = v.split("::");
  const A = a ? a.split(":") : [], B = b ? b.split(":") : [];
  const all = v.includes("::") ? [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill("0"), ...B] : A;
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}
function viewerIpk(request) {
  return SET.bind_ip === "1" && request ? ipKey(request.headers.get("CF-Connecting-IP") || "") : "";
}
const isMkvUrl = (u) => /\.mkv(\?|#|$)/i.test(String(u || ""));

async function buildSignedWorkerStreamUrl(origin, rawUrl, src, forDownload, ipk = "") {
  const cleanSrc = String(src || "").trim().toLowerCase();
  const tok = await sealLink({ u: String(rawUrl), s: cleanSrc, e: Date.now() + 3 * 3600 * 1000, ...(ipk ? { i: ipk } : {}) });
  return origin + "/stream?t=" + tok + (forDownload ? "&dl=1" : "");
}

// For websites (keys with "Only these websites"): the answer keeps no real file address at all.
// Videos become sealed /stream links; downloads go through the CINEDOR download page (/links/generate).
async function sealForWeb(body, origin, ipk) {
  const walk = async (v, inDownloads) => {
    if (Array.isArray(v)) return Promise.all(v.map((x) => walk(x, inDownloads)));
    if (!v || typeof v !== "object") return v;
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = (x && typeof x === "object") ? await walk(x, inDownloads || k === "downloads" || k === "downloadOptions") : x;
    const u = typeof v.url === "string" ? v.url : "";
    if (/^https?:\/\//i.test(u) && !u.startsWith(origin + "/")) {
      if (inDownloads || v.format) {
        o.url = ""; o.locked = true; o.mkv = isMkvUrl(u) || String(v.format || "").toUpperCase() === "MKV";
        delete o.proxyUrl; delete o.directUrl; delete o.pageUrl;
      } else if (v.type === "mp4" || v.type === "hls") {
        o.mkv = isMkvUrl(u);
        o.url = await buildSignedWorkerStreamUrl(origin, u, String(v.src || ""), false, ipk);
        o.proxyUrl = o.url;
      }
    } else if (typeof v.proxyUrl === "string" && /[?&]url=/.test(v.proxyUrl)) {
      delete o.proxyUrl;
    }
    return o;
  };
  return walk(body, false);
}

async function applyWorkerPlayerLock(payload, originBase, epParams, ipk = "") {
  const cfg = getWorkerRemoteConfig(originBase);
  const lockEnabled = Boolean(cfg.player.lockToMyPlayer);
  const srcId = (epParams && epParams.get("src")) || payload.resolvedSrc || payload.primarySrc || (payload.item && payload.item.src) || "";
  const itemId = (epParams && epParams.get("id")) || (payload.item && payload.item.id) || "";
  const name = (epParams && epParams.get("name")) || (payload.item && (payload.item.name || payload.item.title)) || "";
  const seP = epParams ? String(epParams.get("se") || "").replace(/\D/g, "") : "";
  const epP = epParams ? String(epParams.get("ep") || "").replace(/\D/g, "") : "";
  const watchUrl = originBase + "/watch?src=" + enc(srcId) + "&id=" + enc(itemId) + (name ? "&name=" + enc(name) : "") + (seP && epP ? "&se=" + seP + "&ep=" + epP : "");
  const lockSt = async (st) => {
    if (!st || !st.url) return st;
    const out = { ...st, playerUrl: watchUrl };
    if (st.type === "mp4" || st.type === "hls") {
      const signed = await buildSignedWorkerStreamUrl(originBase, String(st.url), String(st.src || ""), false, ipk);
      out.proxyUrl = signed;
      if (lockEnabled) out.url = signed;
    }
    return out;
  };
  const out = { ...payload, playerUrl: watchUrl, playerLocked: lockEnabled };
  if (Array.isArray(payload.streamOptions)) out.streamOptions = await Promise.all(payload.streamOptions.map(lockSt));
  if (Array.isArray(payload.streams)) out.streams = await Promise.all(payload.streams.map(lockSt));
  if (payload.bestStream) out.bestStream = await lockSt(payload.bestStream);
  if (payload.episode && Array.isArray(payload.episode.streams)) {
    out.episode = {
      ...payload.episode,
      streams: await Promise.all(payload.episode.streams.map(lockSt)),
      bestStream: payload.episode.bestStream ? await lockSt(payload.episode.bestStream) : null,
    };
  }
  if (Array.isArray(payload.episodes)) {
    out.episodes = await Promise.all(payload.episodes.map(async (ep) => (ep && Array.isArray(ep.streams)
      ? { ...ep, streams: await Promise.all(ep.streams.map(lockSt)), bestStream: ep.bestStream ? await lockSt(ep.bestStream) : (ep.bestStream || null) }
      : ep)));
  }
  return out;
}

async function handleStreamProxy(request, url, cors) {
  let target = String(url.searchParams.get("url") || "").trim();
  let src = String(url.searchParams.get("src") || "").trim().toLowerCase();
  const pe = String(url.searchParams.get("pe") || "").trim();
  const pt = String(url.searchParams.get("pt") || "").trim();
  const isDl = url.searchParams.get("dl") === "1";
  const tParam = url.searchParams.get("t");
  let sealed = null;
  if (tParam) {
    sealed = await openLink(tParam);
    if (!sealed || typeof sealed.u !== "string") return json({ ok: false, error: "This video link is not valid." }, 403, cors);
    if (!(Number(sealed.e) >= Date.now())) return json({ ok: false, error: "This video link has expired. Open the video again." }, 403, cors);
    if (sealed.i && sealed.i !== ipKey(request.headers.get("CF-Connecting-IP") || "")) {
      return json({ ok: false, error: "This video link only works on the device that opened it. Open the video again." }, 403, cors);
    }
    target = sealed.u;
    src = String(sealed.s || "").toLowerCase();
  }

  if (!target || !isSafePublicUrl(target)) {
    return json({ ok: false, error: "Invalid or disallowed stream URL" }, 400, cors);
  }
  const cfg = getWorkerRemoteConfig(url.origin);
  if (sealed) {
    if (isDl && cfg.player.lockToMyPlayer && !cfg.player.allowDownloadButton) return json({ ok: false, error: "Downloads disabled by administrator." }, 403, cors);
    if (cfg.player.lockToMyPlayer && String(request.headers.get("Sec-Fetch-Dest") || "").toLowerCase() === "document" && !isDl) {
      return json({ ok: false, error: "Direct browser playback blocked. Use CINEDOR Player.", playerUrl: url.origin + "/watch" }, 403, cors);
    }
  } else if (cfg.player.lockToMyPlayer) {
    const expNum = Number(pe);
    const expected = pe && pt && Number.isFinite(expNum) && expNum >= Date.now()
      ? await workerStreamHmac(target, src, expNum)
      : "";
    if (!expected || expected !== pt) {
      return json({ ok: false, error: "Playback is locked to CINEDOR Player only.", playerUrl: url.origin + "/watch" }, 403, cors);
    }
    if (isDl && !cfg.player.allowDownloadButton) {
      return json({ ok: false, error: "Downloads disabled by administrator." }, 403, cors);
    }
    if (String(request.headers.get("Sec-Fetch-Dest") || "").toLowerCase() === "document" && !isDl) {
      return json({ ok: false, error: "Direct browser playback blocked. Use CINEDOR Player.", playerUrl: url.origin + "/watch" }, 403, cors);
    }
  }

  // Cinedor 7 downloads point at the dldokan file page: the MKV itself is found here.
  if (DLDOKAN_FILE.test(target)) {
    const direct = await s7Direct(target);
    if (direct) target = direct;
    else if (isDl) return Response.redirect(target, 302);
  }
  const hdrs = { "User-Agent": UA["User-Agent"], Accept: "*/*" };
  const ref = refererForStream(target, src);
  if (ref) hdrs.Referer = ref;
  const range = request.headers.get("Range");
  if (range) hdrs.Range = range;

  const dlName = (ext) => {
    const brandRaw = String((cfg.player && cfg.player.brandName) || "Cinedor").replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, " ").trim().slice(0, 32) || "Cinedor";
    const titleRaw = String(url.searchParams.get("title") || url.searchParams.get("name") || "Video").replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, " ").trim().slice(0, 96) || "Video";
    const qRaw = String(url.searchParams.get("q") || "").replace(/[^A-Za-z0-9._ -]/g, "").trim().slice(0, 24);
    const qTag = qRaw && !/^hd$/i.test(qRaw) ? ` (${qRaw})` : "";
    const seN = Number(url.searchParams.get("se") || 0);
    const epN = Number(url.searchParams.get("ep") || 0);
    const epTag = seN > 0 && epN > 0 ? ` S${String(seN).padStart(2, "0")}E${String(epN).padStart(2, "0")}` : epN > 0 ? ` E${String(epN).padStart(2, "0")}` : "";
    const utf8 = `${brandRaw} - ${titleRaw}${epTag}${qTag}.${ext}`.replace(/\s{2,}/g, " ").trim();
    const ascii = utf8.replace(/[^\x20-\x7E]/g, "").trim() || `${brandRaw} - Video.${ext}`;
    return `attachment; filename="${ascii}"; filename*=UTF-8''${enc(utf8)}`;
  };
  // S2/S4 downloads: the MP4 starts 3.5 s later (cuts the source's intro sound)
  const fmtLow = String(url.searchParams.get("fmt") || "").toLowerCase();
  if (isDl && (request.method === "GET" || request.method === "HEAD") && needsDownloadTrim(src, target) && !/\.(mkv|webm|avi|m3u8)(\?|$)/i.test(target) && !/^(mkv|webm|avi)$/.test(fmtLow)) {
    const trimmed = await serveTrimmedMp4(target, hdrs, request, {
      ...cors,
      "Content-Disposition": dlName("mp4"),
      "Access-Control-Expose-Headers": "Content-Disposition, Content-Length, Content-Range, Accept-Ranges",
    }).catch(() => null);
    if (trimmed) return trimmed;
  }

  const upMethod = request.method === "HEAD" ? "HEAD" : "GET";
  const upHost = (u) => { try { return new URL(u).hostname; } catch { return "file server"; } };
  let up;
  try {
    up = isS1File(target, src)
      ? await s1FetchFile(target, { method: upMethod, headers: hdrs })
      : await fetch(target, { method: upMethod, headers: hdrs, redirect: "follow" });
  } catch (e) {
    if (isDl) { await logErr(src || "?", "/stream download", "", "NETWORK", "Could not reach " + upHost(target)); return Response.redirect(target, 302); }
    return json({ ok: false, error: "Could not reach the video server." }, 502, cors);
  }
  // A download must never carry an error page as the "file" (the browser shows ERR_INVALID_RESPONSE).
  // If the file server refuses the worker, send the browser straight to the file instead.
  if (isDl && (!up.ok || /text\/html/i.test(up.headers.get("Content-Type") || ""))) {
    if (up.body && up.body.cancel) up.body.cancel().catch(() => {});
    await logErr(src || "?", "/stream download", "", "HTTP " + up.status, upHost(target) + " refused the download (HTTP " + up.status + "), sent the browser to the file directly");
    return Response.redirect(target, 302);
  }
  const ct = (up.headers.get("Content-Type") || "").toLowerCase();
  const clNum = Number(up.headers.get("Content-Length") || "0");
  let isPlaylist = /\.m3u8(\?|$)/i.test(target) || ct.includes("mpegurl");
  let peekedText = null;
  let passthroughBody = up.body;
  let overrideCt = null;

  if (!isPlaylist && request.method === "GET" && up.ok && !ct.startsWith("video/") && !ct.startsWith("audio/") && (ct.startsWith("image/") || clNum === 0 || clNum < 2 * 1024 * 1024) && up.body) {
    const reader = up.body.getReader();
    const first = await reader.read();
    if (!first.done && first.value) {
      const head = new TextDecoder().decode(first.value.slice(0, 64)).trimStart();
      if (head.startsWith("#EXTM3U") && (clNum === 0 || clNum < 2 * 1024 * 1024)) {
        isPlaylist = true;
        const parts = [first.value];
        while (true) {
          const nxt = await reader.read();
          if (nxt.done) break;
          if (nxt.value) parts.push(nxt.value);
        }
        const total = parts.reduce((n, a) => n + a.length, 0);
        const merged = new Uint8Array(total);
        let off = 0;
        for (const a of parts) { merged.set(a, off); off += a.length; }
        peekedText = new TextDecoder().decode(merged);
      } else {
        if (ct.startsWith("image/")) {
          const box = first.value.length >= 8 ? String.fromCharCode(first.value[4], first.value[5], first.value[6], first.value[7]) : "";
          if (box === "ftyp" || box === "moof" || box === "styp" || box === "sidx" || box === "moov" || box === "mdat") {
            overrideCt = "video/mp4";
          } else if (first.value[0] === 0x47) {
            overrideCt = "video/mp2t";
          }
        }
        passthroughBody = new ReadableStream({
          start(c) { c.enqueue(first.value); },
          async pull(c) {
            const nxt = await reader.read();
            if (nxt.done) c.close();
            else if (nxt.value) c.enqueue(nxt.value);
          },
          cancel(r) { return reader.cancel(r); },
        });
      }
    }
  }

  if (isPlaylist && request.method === "GET" && up.ok) {
    const text = peekedText !== null ? peekedText : await up.text();
    const signRef = async (rawRef) => {
      const abs = new URL(rawRef.trim(), (up && up.url) || target).toString();
      if (!isSafePublicUrl(abs)) return null;
      return (sealed || cfg.player.lockToMyPlayer)
        ? await buildSignedWorkerStreamUrl(url.origin, abs, src, false, (sealed && sealed.i) || "")
        : url.origin + "/stream?url=" + enc(abs) + (src ? "&src=" + enc(src) : "");
    };
    const lines = text.split(/\r?\n/);
    const rewrittenLines = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { rewrittenLines.push(line); continue; }
      if (trimmed.startsWith("#")) {
        let outLine = line;
        for (const m of line.matchAll(/URI="([^"]+)"/gi)) {
          try {
            const rep = await signRef(m[1]);
            if (rep) outLine = outLine.replace(m[0], `URI="${rep}"`);
          } catch {}
        }
        rewrittenLines.push(outLine);
        continue;
      }
      try {
        const rep = await signRef(trimmed);
        rewrittenLines.push(rep || line);
      } catch {
        rewrittenLines.push(line);
      }
    }
    return new Response(rewrittenLines.join("\n"), {
      status: up.status,
      headers: { ...cors, "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "no-store" },
    });
  }

  const outHeaders = new Headers(cors);
  for (const k of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
    const v = up.headers.get(k);
    if (v) outHeaders.set(k, v);
  }
  if (overrideCt) outHeaders.set("Content-Type", overrideCt);
  if (url.searchParams.get("dl") === "1") {
    const brandRaw = String((cfg.player && cfg.player.brandName) || "Cinedor").replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, " ").trim().slice(0, 32) || "Cinedor";
    const titleRaw = String(url.searchParams.get("title") || url.searchParams.get("name") || "Video").replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, " ").trim().slice(0, 96) || "Video";
    const qRaw = String(url.searchParams.get("q") || "").replace(/[^A-Za-z0-9._ -]/g, "").trim().slice(0, 24);
    const qTag = qRaw && !/^hd$/i.test(qRaw) ? ` (${qRaw})` : "";
    const seN = Number(url.searchParams.get("se") || 0);
    const epN = Number(url.searchParams.get("ep") || 0);
    const epTag = seN > 0 && epN > 0 ? ` S${String(seN).padStart(2, "0")}E${String(epN).padStart(2, "0")}` : epN > 0 ? ` E${String(epN).padStart(2, "0")}` : "";
    const effCt = (overrideCt || ct || "").toLowerCase();
    const fmtRaw = String(url.searchParams.get("fmt") || "").toLowerCase();
    const ext = effCt.includes("matroska") || fmtRaw === "mkv" || /\.mkv(\?|$)/i.test(target) ? "mkv" : effCt.includes("webm") || fmtRaw === "webm" ? "webm" : "mp4";
    const utf8 = `${brandRaw} - ${titleRaw}${epTag}${qTag}.${ext}`.replace(/\s{2,}/g, " ").trim();
    const ascii = utf8.replace(/[^\x20-\x7E]/g, "").trim() || `${brandRaw} - Video.${ext}`;
    outHeaders.set("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${enc(utf8)}`);
    outHeaders.set("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Range, Accept-Ranges");
  }
  return new Response(request.method === "HEAD" ? null : passthroughBody, { status: up.status, headers: outHeaders });
}

// The player page resolves the video on the server and puts the (signed) streams into the page,
// so it works while "Key required" is on and no API key ever reaches the browser.
// One cache key for a title, whether the website asked (/u/resolve) or the player page did (/watch):
// only what picks the title counts, so the player opens at once after the title page found it.
// ====================================================================================
// Website gateway: the website reads every server through these routes, never by itself.
// ====================================================================================
const W_STATS_HOST = "fragrant-dust-19c9.khanbhai19u.workers.dev";
const W_POST_HOSTS = ["graphql.anilist.co", W_STATS_HOST];
// The app's settings (Firestore) can move Cinedor 2, 3 and 4 to new addresses: those are allowed too.
const W_CFG_URL = "https://firestore.googleapis.com/v1/projects/cinedor-60aac/databases/(default)/documents/config/app?key=AIzaSyCddEpMsakf5vHeLlHuJLMPUCC50uTYOpY";
let wCfgHosts = [], wCfgAt = 0;
async function webCfgHosts() {
  if (Date.now() - wCfgAt < 600000) return wCfgHosts;
  wCfgAt = Date.now();
  try {
    const r = await within(fetch(W_CFG_URL), 6000);
    const f = (r && r.ok && (await r.json()).fields) || {};
    const val = (k) => String((f[k] && f[k].stringValue) || "");
    const urls = [val("server2Url"), val("server3Url"), ...val("server4Url").split(/[\s,;]+/)];
    wCfgHosts = urls.map((u) => { try { const x = new URL(u.trim()); return x.protocol === "https:" ? x.hostname : ""; } catch { return ""; } }).filter(Boolean);
  } catch {}
  return wCfgHosts;
}
async function webHosts() {
  const h = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
  return new Set([h(E.S2_URL), h(E.S4_URL), ...BD_HOSTS.map(h), ...(await webCfgHosts()), "rtally.site", "vixsrc.to", "v3.sg.media-imdb.com",
    "iptv-org.github.io", "firestore.googleapis.com", "graphql.anilist.co", W_STATS_HOST].filter(Boolean));
}
const W_MAX = 6 * 1024 * 1024;
async function webGet(request, url, cors, ctx) {
  let u;
  try { u = new URL(String(url.searchParams.get("u") || "")); } catch { return json({ ok: false, error: "Bad address" }, 400, cors); }
  if (u.protocol !== "https:" || !(await webHosts()).has(u.hostname) || !isSafePublicUrl(u.href)) return json({ ok: false, error: "This address is not allowed" }, 403, cors);
  if (u.hostname === "firestore.googleapis.com" && !u.pathname.startsWith("/v1/projects/cinedor-60aac/")) return json({ ok: false, error: "This address is not allowed" }, 403, cors);
  const isPost = request.method === "POST";
  if (isPost && !W_POST_HOSTS.includes(u.hostname)) return json({ ok: false, error: "Only GET for this address" }, 405, cors);
  const cacheable = !isPost && u.hostname !== W_STATS_HOST;
  const ck = new Request("https://cache.cinedor-api/w" + (SET.ver || "0") + "?u=" + enc(u.href), { method: "GET" });
  const safe = { ...cors, "Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff" };
  if (cacheable) {
    const hit = await caches.default.match(ck).catch(() => null);
    if (hit) return new Response(hit.body, { status: hit.status, headers: { ...safe, "Content-Type": hit.headers.get("Content-Type") || "application/octet-stream", "Cache-Control": "public, max-age=120" } });
  }
  const init = { method: isPost ? "POST" : "GET", headers: { "User-Agent": BROWSER_UA, Accept: request.headers.get("Accept") || "*/*" }, redirect: "follow" };
  if (isPost) {
    init.headers["Content-Type"] = request.headers.get("Content-Type") || "application/json";
    init.body = await request.text();
    if (init.body.length > 64000) return json({ ok: false, error: "Too big" }, 413, cors);
  }
  let up = null;
  try { up = await within(fetch(u.href, init), 25000); } catch { up = null; }
  if (!up) return json({ ok: false, error: "The server did not answer" }, 504, cors);
  if (Number(up.headers.get("Content-Length") || 0) > W_MAX) { if (up.body && up.body.cancel) up.body.cancel().catch(() => {}); return json({ ok: false, error: "Too big" }, 413, cors); }
  const body = await up.arrayBuffer();
  if (body.byteLength > W_MAX) return json({ ok: false, error: "Too big" }, 413, cors);
  const ct = up.headers.get("Content-Type") || "application/octet-stream";
  if (cacheable && up.ok) ctx.waitUntil(caches.default.put(ck, new Response(body, { status: up.status, headers: { "Content-Type": ct, "Cache-Control": "public, max-age=600" } })).catch(() => {}));
  return new Response(body, { status: up.status, headers: { ...safe, "Content-Type": ct, "Cache-Control": cacheable && up.ok ? "public, max-age=120" : "no-store" } });
}
// Pictures only (posters, cast photos): anything that is not a picture is refused.
async function webImg(request, url, ctx) {
  const bad = (m, st = 400) => new Response(m, { status: st, headers: { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
  let u;
  try { u = new URL(String(url.searchParams.get("u") || "")); } catch { return bad("Bad address"); }
  if (!/^https?:$/.test(u.protocol) || !isSafePublicUrl(u.href.replace(/^http:/, "https:"))) return bad("Not allowed", 403);
  const ck = new Request("https://cache.cinedor-api/img?u=" + enc(u.href), { method: "GET" });
  const head = { "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "public, max-age=604800, immutable" };
  const hit = await caches.default.match(ck).catch(() => null);
  if (hit) return new Response(request.method === "HEAD" ? null : hit.body, { status: 200, headers: { ...head, "Content-Type": hit.headers.get("Content-Type") || "image/jpeg" } });
  let up = null;
  try { up = await within(fetch(u.href, { headers: { "User-Agent": BROWSER_UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" }, redirect: "follow" }), 15000); } catch { up = null; }
  if (!up || !up.ok) return bad("No picture", 404);
  const ct = String(up.headers.get("Content-Type") || "").toLowerCase();
  if (!ct.startsWith("image/") || Number(up.headers.get("Content-Length") || 0) > 10 * 1024 * 1024) { if (up.body && up.body.cancel) up.body.cancel().catch(() => {}); return bad("Not a picture", 415); }
  const buf = await up.arrayBuffer();
  if (buf.byteLength > 10 * 1024 * 1024) return bad("Too big", 413);
  ctx.waitUntil(caches.default.put(ck, new Response(buf, { headers: { "Content-Type": ct, "Cache-Control": "public, max-age=604800" } })).catch(() => {}));
  return new Response(request.method === "HEAD" ? null : buf, { status: 200, headers: { ...head, "Content-Type": ct } });
}
// A JSON answer kept at the edge for a while (failed answers are not kept).
async function edgeJson(key, ttl, fn, ctx) {
  const ck = new Request("https://cache.cinedor-api/e" + (SET.ver || "0") + "/" + enc(key), { method: "GET" });
  const hit = await caches.default.match(ck).catch(() => null);
  if (hit) { try { return await hit.json(); } catch {} }
  const body = await fn();
  if (body && body.ok) ctx.waitUntil(caches.default.put(ck, new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + ttl } })).catch(() => {}));
  return body;
}
// MovieBox for the website: only names, years, ratings, genres, story and cast (no posters or videos).
async function webMbSearch(q) {
  const text = String(q.get("q") || "").trim().slice(0, 80);
  if (text.length < 2) return { ok: true, items: [] };
  const d = await mbFetch("/wefeed-h5api-bff/subject/search", { method: "POST", body: { keyword: text, page: 1, perPage: 24, subjectType: 0 } });
  if (!d) return { ok: false, error: "MovieBox did not answer" };
  const items = ((d && d.items) || []).filter((x) => x && (x.subjectType === 1 || x.subjectType === 2)).map((x) => {
    const it = fromMbSubject(x);
    return it && { name: it.name, title: it.title, year: it.year, kind: it.kind, rating: it.rating, path: it.path, genre: String(x.genre || "") };
  }).filter(Boolean);
  return { ok: true, items };
}
async function webMbDetail(q) {
  const dp = String(q.get("path") || "").trim().replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "").replace(/^detail\//i, "").replace(/\/+$/, "");
  if (!dp) return { ok: false, error: "path is needed" };
  const d = await mbFetch("/wefeed-h5api-bff/detail?detailPath=" + enc(dp), { refererPath: "/detail/" + dp, ms: 10000 });
  const x = d && d.subject;
  const it = x ? fromMbSubject(x) : null;
  if (!it) return { ok: false, error: d ? "Not found" : "MovieBox did not answer" };
  return {
    ok: true,
    item: { name: it.name, title: it.title, year: it.year, kind: it.kind, rating: it.rating, genre: String(x.genre || ""), path: it.path },
    synopsis: String(x.description || "").slice(0, 1200),
    country: String(x.countryName || ""),
    genre: String(x.genre || ""),
    cast: ((d && d.stars) || []).filter((s) => s && s.name).slice(0, 14).map((s) => ({ name: String(s.name), role: String(s.character || ""), photo: String(s.avatarUrl || "").replace(/^http:/, "https:") })),
    dubs: (x.dubs || []).map((v) => v && v.lanName).filter(Boolean),
    subs: String(x.subtitles || "").split(",").map((v) => v.trim()).filter(Boolean),
  };
}

function resolveCacheKey(route, sp) {
  const keys = route === "/u/episode" ? ["src", "id", "name", "se", "ep", "nos1"] : ["src", "id", "name", "year", "kind", "se", "ep", "nos1"];
  const q = keys.filter((k) => sp.get(k)).map((k) => k + "=" + enc(sp.get(k))).join("&");
  return new Request("https://cache.cinedor-api/v" + (SET.ver || "0") + route + "?" + q, { method: "GET" });
}
async function cachedResolve(route, sp, ctx) {
  const key = resolveCacheKey(route, sp);
  try {
    const hit = await caches.default.match(key);
    if (hit) {
      const text = await hit.text();
      if (text && !hasStaleSignedUrl(text)) return JSON.parse(text);
    }
  } catch (e) {}
  const body = await ROUTES[route](sp, ctx);
  if (body && body.ok !== false) {
    const keep = new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" } });
    const put = caches.default.put(key, keep).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
  }
  return body;
}

async function preloadWatchData(url, ctx, request) {
  const p = url.searchParams;
  const src = String(p.get("src") || "").trim().toLowerCase();
  const id = String(p.get("id") || "").trim();
  if (p.get("url") || !id || !/^(s[1-7]|rt)$/.test(src)) return null;
  try {
    await loadSettings();
    const se = Number(p.get("se") || 0), ep = Number(p.get("ep") || 0);
    const isEp = se > 0 && ep > 0;
    if (p.get("ui") === "site") p.set("nos1", "1");
    let body = await cachedResolve(isEp ? "/u/episode" : "/u/resolve", p, ctx);
    if (!body || !body.ok) return { ok: false, error: (body && body.error) || "Could not find this video." };
    body = await siteFilterStreams(body, src, id, se, ep).catch(() => body);
    const locked = await applyWorkerPlayerLock(body, url.origin, isEp ? p : null, viewerIpk(request));
    return await sealForWeb(locked, url.origin, viewerIpk(request));
  } catch (e) {
    return { ok: false, error: "Could not load this video right now." };
  }
}

async function renderWatchPlayerPage(url, ctx, request) {
  const preData = await preloadWatchData(url, ctx, request);
  const preJson = JSON.stringify(preData).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cfg = getWorkerRemoteConfig(url.origin);
  const accent = /^#[0-9a-fA-F]{6}$/.test(cfg.player.accentColor) ? cfg.player.accentColor : "#E50914";
  const brand = esc(cfg.player.logoText || cfg.player.brandName || "CINEDOR");
  const wm = cfg.player.watermarkEnabled ? esc(cfg.player.watermarkText || cfg.player.brandName || "CINEDOR") : "";
  const cfgJson = JSON.stringify({ proxyMode: cfg.player.proxyMode || "auto", allowDl: Boolean(cfg.player.allowDownloadButton), brand: String(cfg.player.logoText || cfg.player.brandName || "CINEDOR") }).replace(/</g, "\\u003c");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/>
<title>${brand} Player</title>
<script src="https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js"></script>
<style>
:root{--ac:${accent};--fg:#fff;--mut:rgba(255,255,255,.72);--pan:rgba(18,18,22,.94);--line:rgba(255,255,255,.12)}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{height:100%;background:#000}
body{-webkit-touch-callout:none;color:var(--fg);font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden;user-select:none;-webkit-user-select:none}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
svg{width:22px;height:22px;fill:currentColor;display:block}
#wrap{position:fixed;inset:0;background:#000;overflow:hidden}
video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
#wrap.fill video{object-fit:cover}
/* top */
#top{position:absolute;top:0;left:0;right:0;padding:12px 14px 34px;display:flex;align-items:center;gap:10px;background:linear-gradient(180deg,rgba(0,0,0,.82),rgba(0,0,0,0));z-index:6;transition:opacity .25s}
#brand{font-weight:900;color:var(--ac);letter-spacing:.06em;font-size:13px;flex:none}
#title{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
#wm{position:absolute;top:46px;right:16px;color:rgba(255,255,255,.28);font-weight:800;font-size:12px;letter-spacing:.14em;text-transform:uppercase;pointer-events:none;z-index:4}
/* center */
#mid{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;gap:34px;z-index:6;transition:opacity .25s}
.cbtn{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;background:rgba(0,0,0,.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:transform .15s,background .15s}
.cbtn:active{transform:scale(.9)}
.cbtn svg{width:26px;height:26px}
#big{width:72px;height:72px;background:var(--ac);box-shadow:0 8px 28px rgba(0,0,0,.45)}
#big svg{width:34px;height:34px}
/* bottom */
#bot{position:absolute;left:0;right:0;bottom:0;padding:40px 14px max(10px,env(safe-area-inset-bottom));background:linear-gradient(0deg,rgba(0,0,0,.88),rgba(0,0,0,0));z-index:6;transition:opacity .25s}
#seek{position:relative;height:22px;display:flex;align-items:center;cursor:pointer;touch-action:none}
#track{position:relative;width:100%;height:4px;border-radius:4px;background:rgba(255,255,255,.22);transition:height .12s}
#seek:hover #track,#seek.drag #track{height:6px}
#buf,#played{position:absolute;left:0;top:0;bottom:0;border-radius:4px}
#buf{background:rgba(255,255,255,.38)}
#played{background:var(--ac)}
#thumb{position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:var(--ac);box-shadow:0 0 0 4px rgba(255,255,255,.15);transform:scale(.9);transition:transform .12s}
#seek.drag #thumb{transform:scale(1.25)}
#tip{position:absolute;bottom:24px;padding:4px 8px;border-radius:6px;background:var(--pan);font-size:12px;font-weight:600;transform:translateX(-50%);pointer-events:none;opacity:0;transition:opacity .12s;white-space:nowrap}
#seek:hover #tip,#seek.drag #tip{opacity:1}
#row{display:flex;align-items:center;gap:4px;margin-top:4px}
.ib{width:40px;height:40px;border-radius:10px;display:grid;place-items:center;flex:none;transition:background .15s}
.ib:hover{background:rgba(255,255,255,.1)}
.ib[hidden]{display:none}
#time{font-size:13px;font-variant-numeric:tabular-nums;color:var(--mut);margin-left:6px;white-space:nowrap}
#time b{color:#fff;font-weight:600}
#vol{display:flex;align-items:center}
#volr{width:0;opacity:0;transition:width .2s,opacity .2s;accent-color:var(--ac)}
#vol:hover #volr{width:80px;opacity:1;margin-right:6px}
.sp{flex:1}
#qchip{height:30px;padding:0 10px;border-radius:8px;background:rgba(255,255,255,.12);font-size:12px;font-weight:700;letter-spacing:.02em;white-space:nowrap;max-width:110px;overflow:hidden;text-overflow:ellipsis}
#qchip[hidden]{display:none}
#dl{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;color:#fff;text-decoration:none}
#dl[hidden]{display:none}
video::-internal-media-controls-overlay-cast-button{display:none!important}
video::-webkit-media-controls-overlay-cast-button{display:none!important}
video::-webkit-media-controls{display:none!important}
#wrap.site #dl,#wrap.site #set,#wrap.site #qchip{display:none!important}
#dl:hover{background:rgba(255,255,255,.1)}
/* hide */
#wrap.hide #top,#wrap.hide #mid,#wrap.hide #bot{opacity:0;pointer-events:none}
#wrap.hide{cursor:none}
/* spinner */
#spin{position:absolute;left:50%;top:50%;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;border:4px solid rgba(255,255,255,.18);border-top-color:var(--ac);animation:r .8s linear infinite;z-index:5;display:none;pointer-events:none}
#wrap.wait #spin{display:block}
#wrap.wait #big{opacity:0}
@keyframes r{to{transform:rotate(360deg)}}
/* double tap ripple */
.rip{position:absolute;top:0;bottom:0;width:38%;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:6px;font-size:13px;font-weight:700;z-index:5;pointer-events:none;opacity:0;transition:opacity .3s}
.rip.on{opacity:1}
#ripL{left:0;border-radius:0 50% 50% 0;background:radial-gradient(circle at 30% 50%,rgba(255,255,255,.16),transparent 70%)}
#ripR{right:0;border-radius:50% 0 0 50%;background:radial-gradient(circle at 70% 50%,rgba(255,255,255,.16),transparent 70%)}
#fast{position:absolute;top:56px;left:50%;transform:translateX(-50%);padding:6px 12px;border-radius:20px;background:var(--pan);font-size:12px;font-weight:700;z-index:7;display:none}
/* settings sheet */
#sheet{position:absolute;right:12px;bottom:78px;width:270px;max-width:calc(100% - 24px);max-height:calc(100% - 110px);overflow:auto;background:var(--pan);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid var(--line);border-radius:14px;padding:6px;z-index:9;transform-origin:bottom right;transition:transform .16s,opacity .16s}
#sheet.off{opacity:0;transform:scale(.94);pointer-events:none}
.it{display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border-radius:10px;font-size:14px;text-align:left}
.it:hover{background:rgba(255,255,255,.08)}
.it .v{margin-left:auto;color:var(--mut);font-size:13px;display:flex;align-items:center;gap:4px}
.it .v svg{width:16px;height:16px}
.it .ck{width:18px;height:18px;flex:none;color:var(--ac);visibility:hidden}
.it.on .ck{visibility:visible}
.it.on{font-weight:700}
.hd{display:flex;align-items:center;gap:6px;padding:8px 8px 8px 4px;font-weight:700;font-size:14px;border-bottom:1px solid var(--line);margin-bottom:4px}
.hd button{width:32px;height:32px;display:grid;place-items:center;border-radius:8px}
.sub{font-size:11px;color:var(--mut);padding:8px 12px 2px;text-transform:uppercase;letter-spacing:.08em}
/* messages */
#msg{position:absolute;inset:0;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;background:#0b0b0d;color:#c8c8d0;font-size:14px;z-index:10;padding:20px;text-align:center}
#msg .lg{font-weight:900;letter-spacing:.12em;color:var(--ac);font-size:18px}
#msg button{padding:10px 18px;border-radius:10px;background:var(--ac);color:#fff;font-weight:700}
#note{position:absolute;top:48px;left:50%;transform:translateX(-50%);max-width:calc(100% - 28px);z-index:8;background:var(--pan);border:1px solid var(--line);border-radius:10px;padding:8px 12px;font-size:12.5px;color:#eee;display:flex;align-items:center;gap:10px}
#note[hidden]{display:none}
#note button{color:var(--ac);font-weight:700;font-size:12.5px;white-space:nowrap}
@media (max-width:520px){
  .ib{width:36px;height:36px}
  #vol #volr,#bk10b,#fw10b{display:none}
  #time{font-size:12px}
  #mid{gap:26px}
  .cbtn{width:46px;height:46px}
  #big{width:64px;height:64px}
}
@media (max-height:260px){#mid .cbtn:not(#big){display:none}#top{padding-bottom:16px}}
</style></head><body>
<div id="wrap" class="wait">
  <video id="v" playsinline webkit-playsinline preload="auto" disableremoteplayback x-webkit-airplay="deny" controlslist="nodownload noremoteplayback"></video>
  <div id="ripL" class="rip"><svg viewBox="0 0 24 24"><path d="M11 18V6l-8.5 6 8.5 6zm.5-6 8.5 6V6l-8.5 6z"/></svg><span>-10s</span></div>
  <div id="ripR" class="rip"><svg viewBox="0 0 24 24"><path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/></svg><span>+10s</span></div>
  <div id="spin"></div>
  <div id="fast">2× speed</div>
  <div id="top"><span id="brand">${brand}</span><span id="title">Loading…</span></div>
  ${wm ? `<div id="wm">${wm}</div>` : ""}
  <div id="mid">
    <button class="cbtn" id="bk10" aria-label="Back 10 seconds"><svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/><text x="12" y="15.5" font-size="6.5" text-anchor="middle" font-weight="700" font-family="sans-serif">10</text></svg></button>
    <button class="cbtn" id="big" aria-label="Play"><svg viewBox="0 0 24 24" id="bigI"><path d="M8 5v14l11-7z"/></svg></button>
    <button class="cbtn" id="fw10" aria-label="Forward 10 seconds"><svg viewBox="0 0 24 24"><path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z"/><text x="12" y="15.5" font-size="6.5" text-anchor="middle" font-weight="700" font-family="sans-serif">10</text></svg></button>
  </div>
  <div id="bot">
    <div id="seek"><div id="track"><div id="buf"></div><div id="played"></div><div id="thumb"></div></div><div id="tip">0:00</div></div>
    <div id="row">
      <button class="ib" id="pp" aria-label="Play"><svg viewBox="0 0 24 24" id="ppI"><path d="M8 5v14l11-7z"/></svg></button>
      <button class="ib" id="bk10b" aria-label="Back 10 seconds"><svg viewBox="0 0 24 24"><path d="M11 18V6l-8.5 6 8.5 6zm.5-6 8.5 6V6l-8.5 6z"/></svg></button>
      <button class="ib" id="fw10b" aria-label="Forward 10 seconds"><svg viewBox="0 0 24 24"><path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/></svg></button>
      <div id="vol"><button class="ib" id="mute" aria-label="Mute"><svg viewBox="0 0 24 24" id="muteI"></svg></button><input id="volr" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume"/></div>
      <div id="time"><b id="cur">0:00</b> / <span id="dur">0:00</span></div>
      <div class="sp"></div>
      <button id="qchip" hidden aria-label="Quality"></button>
      <a id="dl" hidden download aria-label="Download" title="Download"><svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg></a>
      <button class="ib" id="set" aria-label="Settings"><svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg></button>
      <button class="ib" id="pip" hidden aria-label="Picture in picture"><svg viewBox="0 0 24 24"><path d="M19 7h-8v6h8V7zm2-4H3c-1.1 0-2 .9-2 2v14c0 1.1.9 1.98 2 1.98h18c1.1 0 2-.88 2-1.98V5c0-1.1-.9-2-2-2zm0 16.01H3V4.98h18v14.03z"/></svg></button>
      <button class="ib" id="fs" aria-label="Full screen"><svg viewBox="0 0 24 24" id="fsI"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg></button>
    </div>
  </div>
  <div id="sheet" class="off" role="menu"></div>
  <div id="note" hidden></div>
  <div id="msg"><div class="lg">${brand}</div><div id="msgT">Preparing player…</div></div>
</div>
<script type="application/json" id="cd-cfg">${cfgJson}</script>
<script type="application/json" id="cd-data">${preJson}</script>
<script>
(function(){
  var CFG = {}; try { CFG = JSON.parse(document.getElementById('cd-cfg').textContent || '{}'); } catch (e) {}
  var $ = function(id){ return document.getElementById(id); };
  var p = new URLSearchParams(location.search);
  var wrap = $('wrap'), v = $('v'), msg = $('msg'), msgT = $('msgT'), titleEl = $('title'), dl = $('dl'), sheet = $('sheet'), qchip = $('qchip');
  var proxyMode = CFG.proxyMode || 'auto';
  // ui=site: the website shows Settings and Quality under the player, and has its own Download button
  var SITE = p.get('ui') === 'site';
  try { v.disableRemotePlayback = true; } catch (e) {}
  if(SITE){ wrap.classList.add('site'); }
  var streams = [], cur = null, hls = null, triedProxy = false;
  var ICON = {
    play: '<path d="M8 5v14l11-7z"/>',
    pause: '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>',
    replay: '<path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/>',
    vol: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>',
    low: '<path d="M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z"/>',
    mute: '<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>',
    fs: '<path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>',
    fsx: '<path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/>',
    chev: '<path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/>',
    back: '<path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>',
    check: '<path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>'
  };
  var svg = function(k){ return '<svg viewBox="0 0 24 24">' + ICON[k] + '</svg>'; };
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function(t){ if(!isFinite(t) || t < 0) t = 0; t = Math.floor(t); var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  function showMsg(t, retry){ msg.style.display = 'flex'; msgT.textContent = t; var old = msg.querySelector('button'); if(old) old.remove(); if(retry){ var b = document.createElement('button'); b.textContent = 'Try again'; b.onclick = function(){ location.reload(); }; msg.appendChild(b); } }

  // ---------- note (small message at the top) ----------
  var noteEl = $('note');
  function showNote(t, btnText, btnFn, ms){
    noteEl.innerHTML = '<span></span>'; noteEl.firstChild.textContent = t;
    if(btnText){ var b = document.createElement('button'); b.textContent = btnText; b.onclick = function(){ noteEl.hidden = true; btnFn(); }; noteEl.appendChild(b); }
    noteEl.hidden = false; clearTimeout(showNote.t); showNote.t = setTimeout(function(){ noteEl.hidden = true; }, ms || 6000);
  }

  // ---------- first 3.5 s silent for MovieLinkBD (S2) and MovieNestBD (S4) ----------
  var MUTE_SEC = 3.5, muteIntro = false, forcing = false, userMuted = v.muted;
  function needsIntroMute(st){
    if(!st) return false;
    var s = String(st.src || '').toLowerCase(), u = String(st.url || ''); try { u = decodeURIComponent(u); } catch (e) {}
    return s === 's2' || s === 's4' || /movielinkbd|movienestbd/i.test(u);
  }
  function applyIntroMute(){
    if(!muteIntro) return;
    if(v.currentTime < MUTE_SEC){ if(!v.muted){ forcing = true; v.muted = true; } }
    else if(forcing){ forcing = false; v.muted = userMuted; }
  }
  ['loadedmetadata','play','playing','seeking','seeked','timeupdate'].forEach(function(ev){ v.addEventListener(ev, applyIntroMute); });
  v.addEventListener('volumechange', function(){
    if(muteIntro && v.currentTime < MUTE_SEC){ if(!v.muted){ userMuted = false; forcing = true; v.muted = true; } }
    else if(!forcing){ userMuted = v.muted; }
    drawVol();
  });

  // ---------- HEVC: many phone browsers play only its sound ----------
  var HEVC_RE = /hevc|x265|h\\.?265/i;
  var isHevc = function(st){ return HEVC_RE.test(String(st.quality || '') + ' ' + String(st.label || '') + ' ' + String(st.codec || '')); };
  var hevcOk = false;
  try { var hc = 'video/mp4; codecs="hvc1.1.6.L93.B0"'; hevcOk = !!v.canPlayType(hc) || !!(window.MediaSource && MediaSource.isTypeSupported && MediaSource.isTypeSupported(hc)); } catch (e) {}
  var tried = new Set(), loadNo = 0;
  function nextStream(why){
    var t = v.currentTime, i = streams.findIndex(function(s){ return !tried.has(s); });
    if(i < 0){ showNote(why + ' Download it, or watch in the Cinedor app.'); return; }
    showNote(why + ' Trying ' + (streams[i].quality || 'another copy') + '…');
    switchTo(i, t, true);
  }
  v.addEventListener('playing', function(){
    var my = loadNo;
    setTimeout(function(){
      if(my !== loadNo || v.paused) return;
      if(v.currentTime > 0.3 && v.videoWidth === 0 && v.videoHeight === 0) nextStream('This copy has no picture on this device.');
    }, 2500);
  });

  // ---------- loading a copy ----------
  function labelOf(s){ return (s.quality || 'HD') + (s.language ? ' · ' + s.language : ''); }
  // The language of a copy, in plain words ("Hindi", "Bangla", "Original"): dubs come as separate copies.
  function langOf(s){
    var l = String((s && s.language) || '').trim();
    if(!l) return '';
    if(/original/i.test(l)) return 'Original';
    if(/dual|multi/i.test(l)) return /multi/i.test(l) ? 'Multi Audio' : 'Dual Audio';
    l = l.replace(/\bbengali\b/i, 'Bangla').replace(/\b(org(inal)?|dubbed|dub|audio)\b/gi, '').replace(/\s+/g, ' ').trim();
    return l ? l.charAt(0).toUpperCase() + l.slice(1) : '';
  }
  function dubList(){ var seen = [], out = []; streams.forEach(function(s){ var l = langOf(s); if(l && seen.indexOf(l) < 0){ seen.push(l); out.push(l); } }); return out.length > 1 ? out : []; }
  // The copy of one language closest to the quality playing now.
  function pickLang(l){
    var want = cur ? (parseInt(String(cur.quality).match(/\d{3,4}/) || [0], 10) || 0) : 0, best = -1, bd = 1e9;
    streams.forEach(function(s, i){ if(langOf(s) !== l) return; var q = parseInt(String(s.quality).match(/\d{3,4}/) || [0], 10) || 0; var d = Math.abs(q - want) + (s.type === 'hls' && cur && cur.type !== 'hls' ? 1 : 0); if(d < bd){ bd = d; best = i; } });
    return best;
  }
  function shortQ(s){ var m = String(s.quality || '').match(/\\d{3,4}p|4k|best|auto|hd/i); return m ? m[0].toUpperCase().replace('P', 'p') : (s.quality || 'HD'); }
  function loadStream(st, useProxy){
    if(!st) return;
    cur = st; tried.add(st); loadNo++;
    muteIntro = needsIntroMute(st);
    if(muteIntro){ if(!v.muted){ forcing = true; v.muted = true; } }
    else if(forcing){ forcing = false; v.muted = userMuted; }
    if(hls){ hls.destroy(); hls = null; }
    wrap.classList.add('wait');
    var already = /\\/stream\\?/i.test(st.url);
    var u = already ? st.url : (useProxy ? '/stream?url=' + encodeURIComponent(st.url) + '&src=' + encodeURIComponent(st.src || '') : st.url);
    var isHls = st.type === 'hls' || /\\.m3u8(\\?|$)/i.test(st.url);
    if(isHls && window.Hls && Hls.isSupported()){
      hls = new Hls({ capLevelToPlayerSize: false, maxBufferLength: 40 });
      hls.loadSource(u); hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, drawChip);
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, drawChip);
      hls.on(Hls.Events.LEVEL_SWITCHED, drawChip);
      hls.on(Hls.Events.ERROR, function(_, d){
        if(!d.fatal) return;
        if(d.type === Hls.ErrorTypes.MEDIA_ERROR && !hls._rec){ hls._rec = 1; hls.recoverMediaError(); return; }
        if(!already && !useProxy && proxyMode !== 'direct'){ triedProxy = true; loadStream(st, true); }
        else if(streams.length > 1) nextStream('This copy would not play.');
        else showMsg('This video would not play right now.', true);
      });
    } else { v.src = u; v.load(); }
    if(st.type === 'mp4' && CFG.allowDl){
      dl.href = already ? (st.url.indexOf('dl=1') >= 0 ? st.url : st.url + '&dl=1') : ('/stream?url=' + encodeURIComponent(st.url) + '&src=' + encodeURIComponent(st.src || '') + '&dl=1');
      dl.hidden = SITE;
    } else dl.hidden = true;
    drawChip();
  }
  function switchTo(i, at, play){
    var st = streams[i]; if(!st) return;
    var was = play != null ? play : !v.paused, t = at != null ? at : v.currentTime, rate = v.playbackRate;
    triedProxy = false;
    loadStream(st, proxyMode === 'always' || st.src === 's1');
    v.addEventListener('loadedmetadata', function(){ if(t > 0) v.currentTime = t; v.playbackRate = rate; if(was) v.play().catch(function(){}); }, { once: true });
  }
  v.addEventListener('error', function(){
    if(!cur) return;
    if(!triedProxy && proxyMode !== 'direct' && !/\\/stream\\?/i.test(cur.url)){ triedProxy = true; loadStream(cur, true); }
    else if(streams.length > 1) nextStream(isHevc(cur) && !hevcOk ? 'This browser cannot show HEVC video.' : 'This copy would not play.');
    else { wrap.classList.remove('wait'); showMsg('This video would not play right now.', true); }
  });

  // ---------- controls ----------
  function drawPlay(){
    var k = v.ended ? 'replay' : (v.paused ? 'play' : 'pause');
    $('ppI').innerHTML = ICON[k]; $('bigI').innerHTML = ICON[k];
    $('pp').setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
    wrap.classList.toggle('paused', v.paused);
  }
  function drawVol(){
    var k = v.muted || v.volume === 0 ? 'mute' : (v.volume < .5 ? 'low' : 'vol');
    $('muteI').innerHTML = ICON[k]; $('volr').value = v.muted ? 0 : v.volume;
  }
  function toggle(){ if(v.paused || v.ended) v.play().catch(function(){}); else v.pause(); }
  function skip(s){ if(!isFinite(v.duration)) return; v.currentTime = Math.max(0, Math.min(v.duration - .3, v.currentTime + s)); poke(); }
  $('big').onclick = function(e){ e.stopPropagation(); toggle(); };
  $('pp').onclick = toggle;
  $('bk10').onclick = function(e){ e.stopPropagation(); skip(-10); };
  $('fw10').onclick = function(e){ e.stopPropagation(); skip(10); };
  $('bk10b').onclick = function(){ skip(-10); };
  $('fw10b').onclick = function(){ skip(10); };
  $('mute').onclick = function(){ if(forcing){ forcing = false; userMuted = false; muteIntro = false; v.muted = false; } else v.muted = !v.muted; if(!v.muted && v.volume === 0) v.volume = 1; };
  $('volr').oninput = function(e){ v.volume = Number(e.target.value); v.muted = v.volume === 0; };
  ['play','pause','ended'].forEach(function(ev){ v.addEventListener(ev, function(){ drawPlay(); poke(); }); });
  ['waiting','loadstart','seeking'].forEach(function(ev){ v.addEventListener(ev, function(){ if(!v.paused || ev !== 'waiting') wrap.classList.add('wait'); }); });
  ['playing','canplay','seeked','pause','loadeddata'].forEach(function(ev){ v.addEventListener(ev, function(){ wrap.classList.remove('wait'); }); });
  v.addEventListener('loadedmetadata', function(){ $('dur').textContent = fmt(v.duration); msg.style.display = 'none'; });

  // seek bar
  var seek = $('seek'), track = $('track'), played = $('played'), buf = $('buf'), thumb = $('thumb'), tip = $('tip'), dragging = false;
  function drawTime(){
    var d = v.duration, c = dragging ? dragT : v.currentTime;
    var pc = isFinite(d) && d > 0 ? c / d * 100 : 0;
    played.style.width = pc + '%'; thumb.style.left = pc + '%';
    $('cur').textContent = fmt(c); if(isFinite(d)) $('dur').textContent = fmt(d);
    var b = 0; try { for(var i = 0; i < v.buffered.length; i++){ if(v.buffered.start(i) <= v.currentTime + 1) b = v.buffered.end(i); } } catch (e) {}
    buf.style.width = (isFinite(d) && d > 0 ? Math.min(100, b / d * 100) : 0) + '%';
  }
  v.addEventListener('timeupdate', drawTime); v.addEventListener('progress', drawTime); v.addEventListener('durationchange', drawTime);
  var dragT = 0;
  function posT(x){ var r = track.getBoundingClientRect(), f = Math.max(0, Math.min(1, (x - r.left) / r.width)); return { f: f, t: f * (v.duration || 0) }; }
  function tipAt(x){ var q = posT(x), r = seek.getBoundingClientRect(); tip.textContent = fmt(q.t); var w = tip.offsetWidth / 2; tip.style.left = Math.max(w, Math.min(r.width - w, x - r.left)) + 'px'; return q; }
  seek.addEventListener('pointermove', function(e){ var q = tipAt(e.clientX); if(dragging){ dragT = q.t; drawTime(); } });
  seek.addEventListener('pointerdown', function(e){ if(!isFinite(v.duration)) return; dragging = true; seek.classList.add('drag'); seek.setPointerCapture(e.pointerId); dragT = tipAt(e.clientX).t; drawTime(); poke(); });
  function endDrag(e){ if(!dragging) return; dragging = false; seek.classList.remove('drag'); v.currentTime = dragT; drawTime(); poke(); }
  seek.addEventListener('pointerup', endDrag); seek.addEventListener('pointercancel', endDrag);

  // auto-hide
  var hideT = 0;
  function poke(){ wrap.classList.remove('hide'); clearTimeout(hideT); hideT = setTimeout(function(){ if(!v.paused && !dragging && sheet.classList.contains('off')) wrap.classList.add('hide'); }, 3000); }
  // only a real mouse wakes the controls by moving; a phone sends a fake mouse move after each tap
  wrap.addEventListener('pointermove', function(e){ if(e.pointerType === 'mouse') poke(); });

  // taps: one tap shows or hides the controls (phone) or plays/pauses (mouse); a double tap on a side skips 10 s; holding plays at 2×
  var lastTap = 0, tapT = 0, holdT = 0, holding = false, wasHidden = false, oldRate = 1, downX = 0, downY = 0, moved = false;
  function onLayer(e){ var t = e.target; if(!t || !t.closest) return false; if(t.closest('button,a,input,#seek,#sheet,#note,#msg,#vol')) return false; return wrap.contains(t); }
  wrap.addEventListener('pointerdown', function(e){
    if(!onLayer(e)) return;
    downX = e.clientX; downY = e.clientY; moved = false; wasHidden = wrap.classList.contains('hide');
    clearTimeout(holdT);
    holdT = setTimeout(function(){ if(v.paused || moved) return; holding = true; oldRate = v.playbackRate; v.playbackRate = 2; $('fast').style.display = 'block'; }, 550);
  });
  wrap.addEventListener('pointermove', function(e){ if(Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 12) moved = true; });
  function endHold(){ clearTimeout(holdT); if(holding){ holding = false; v.playbackRate = oldRate; $('fast').style.display = 'none'; return true; } return false; }
  wrap.addEventListener('pointercancel', endHold);
  wrap.addEventListener('pointerup', function(e){
    if(!onLayer(e)){ return; }
    if(endHold() || moved) return;
    if(!sheet.classList.contains('off')){ closeSheet(); return; }
    var now = Date.now(), r = wrap.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, touch = e.pointerType !== 'mouse';
    if(now - lastTap < 300 && (x < .38 || x > .62)){
      clearTimeout(tapT); lastTap = 0;
      var right = x > .62; skip(right ? 10 : -10);
      var rp = $(right ? 'ripR' : 'ripL'); rp.classList.add('on'); clearTimeout(rp._t); rp._t = setTimeout(function(){ rp.classList.remove('on'); }, 450);
      return;
    }
    lastTap = now;
    clearTimeout(tapT);
    // a tap on the middle button counts even while it fades in or out (it lets taps through then)
    var bb = $('big').getBoundingClientRect(), pad = 10;
    if(bb.width > 0 && e.clientX > bb.left - pad && e.clientX < bb.right + pad && e.clientY > bb.top - pad && e.clientY < bb.bottom + pad){
      clearTimeout(tapT); lastTap = 0; toggle(); poke(); return;
    }
    tapT = setTimeout(function(){
      if(touch){ if(v.paused || v.ended){ toggle(); poke(); } else if(wasHidden) poke(); else { clearTimeout(hideT); wrap.classList.add('hide'); } }
      else { toggle(); }
    }, touch ? 260 : 200);
  });
  wrap.addEventListener('dblclick', function(e){ if(onLayer(e)) { var r = wrap.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; if(x >= .38 && x <= .62) toggleFs(); } });

  // full screen (turns the phone sideways when it can)
  function isFs(){ return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function toggleFs(){
    if(isFs()){ (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    var el = wrap, rq = el.requestFullscreen || el.webkitRequestFullscreen;
    if(rq){ Promise.resolve(rq.call(el)).then(function(){ try { screen.orientation.lock('landscape').catch(function(){}); } catch (e) {} }).catch(function(){ if(v.webkitEnterFullscreen) v.webkitEnterFullscreen(); }); }
    else if(v.webkitEnterFullscreen) v.webkitEnterFullscreen();
  }
  $('fs').onclick = toggleFs;
  ['fullscreenchange','webkitfullscreenchange'].forEach(function(ev){ document.addEventListener(ev, function(){ $('fsI').innerHTML = ICON[isFs() ? 'fsx' : 'fs']; if(!isFs()){ try { screen.orientation.unlock(); } catch (e) {} } }); });

  // picture in picture
  if(document.pictureInPictureEnabled && !v.disablePictureInPicture){ $('pip').hidden = false; $('pip').onclick = function(){ (document.pictureInPictureElement ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(function(){}); }; }

  // keys
  document.addEventListener('keydown', function(e){
    if(e.target && /input|select|textarea/i.test(e.target.tagName) && e.target.id !== 'volr') return;
    var k = e.key.toLowerCase(), done = true;
    if(k === ' ' || k === 'k') toggle();
    else if(k === 'arrowright' || k === 'l') skip(k === 'l' ? 10 : 5);
    else if(k === 'arrowleft' || k === 'j') skip(k === 'j' ? -10 : -5);
    else if(k === 'arrowup'){ v.muted = false; v.volume = Math.min(1, v.volume + .1); }
    else if(k === 'arrowdown'){ v.volume = Math.max(0, v.volume - .1); }
    else if(k === 'f') toggleFs();
    else if(k === 'm') $('mute').onclick();
    else if(/^[0-9]$/.test(k) && isFinite(v.duration)) v.currentTime = v.duration * Number(k) / 10;
    else done = false;
    if(done){ e.preventDefault(); poke(); }
  });

  // ---------- settings: quality, audio, speed, subtitles, fit ----------
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  function closeSheet(){ sheet.classList.add('off'); poke(); }
  function openSheet(page){ drawSheet(page || 'main'); sheet.classList.remove('off'); clearTimeout(hideT); wrap.classList.remove('hide'); }
  $('set').onclick = function(e){ e.stopPropagation(); if(sheet.classList.contains('off')) openSheet('main'); else closeSheet(); };
  qchip.onclick = function(e){ e.stopPropagation(); openSheet('quality'); };
  function audioList(){ return hls && hls.audioTracks && hls.audioTracks.length > 1 ? hls.audioTracks.map(function(a, i){ return { i: i, name: a.name || a.lang || ('Track ' + (i + 1)), on: hls.audioTrack === i }; }) : []; }
  function levelList(){ return hls && hls.levels && hls.levels.length > 1 ? hls.levels.map(function(l, i){ return { i: i, name: (l.height ? l.height + 'p' : Math.round((l.bitrate || 0) / 1000) + ' kbps') }; }) : []; }
  function textList(){ var out = []; for(var i = 0; i < v.textTracks.length; i++){ var t = v.textTracks[i]; if(t.kind === 'subtitles' || t.kind === 'captions') out.push({ i: i, name: t.label || t.language || ('Subtitle ' + (i + 1)), on: t.mode === 'showing' }); } return out; }
  function qName(){
    if(hls && hls.levels && hls.levels.length > 1){ var l = hls.levels[hls.currentLevel]; var auto = hls.autoLevelEnabled; return (auto ? 'Auto' : '') + (l && l.height ? (auto ? ' · ' : '') + l.height + 'p' : ''); }
    return cur ? shortQ(cur) : '';
  }
  function drawChip(){
    var name = qName();
    qchip.hidden = !(streams.length > 1 || levelList().length) || !name;
    qchip.textContent = name;
    if(!sheet.classList.contains('off')) drawSheet(sheet._page);
    tell();
  }
  function tell(){ if(!SITE || window.parent === window) return; try { window.parent.postMessage({ cdp: 'state', q: qName(), hasQ: streams.length > 1 || levelList().length > 0, rate: v.playbackRate, subs: textList().length, audio: audioList().length, dubs: dubList().length || audioList().length, lang: langOf(cur) || ((audioList().filter(function(x){ return x.on; })[0] || {}).name || '') }, '*'); } catch (e) {} }
  v.addEventListener('ratechange', tell);
  window.addEventListener('message', function(e){
    if(e.source !== window.parent) return;
    var d = e.data || {}; if(typeof d !== 'object' || !d.cdp) return;
    if(d.cdp === 'open'){ var pg = ['main','quality','speed','audio','subs','dub'].indexOf(d.page) >= 0 ? d.page : 'main'; if(pg === 'dub' && !dubList().length) pg = audioList().length ? 'audio' : 'main'; if(!sheet.classList.contains('off') && sheet._page === pg) closeSheet(); else openSheet(pg); }
    else if(d.cdp === 'hello') tell();
  });
  function item(label, value, fn, on){ var b = document.createElement('button'); b.className = 'it' + (on ? ' on' : ''); b.innerHTML = (on != null ? '<span class="ck">' + svg('check') + '</span>' : '') + '<span></span>' + (value != null ? '<span class="v"></span>' : ''); b.children[on != null ? 1 : 0].textContent = label; if(value != null){ var vv = b.querySelector('.v'); vv.textContent = value; vv.insertAdjacentHTML('beforeend', svg('chev')); } b.onclick = function(e){ e.stopPropagation(); fn(); }; return b; }
  function head(t){ var h = document.createElement('div'); h.className = 'hd'; h.innerHTML = '<button aria-label="Back">' + svg('back') + '</button><span></span>'; h.lastChild.textContent = t; h.firstChild.onclick = function(e){ e.stopPropagation(); drawSheet('main'); }; return h; }
  function sub(t){ var d = document.createElement('div'); d.className = 'sub'; d.textContent = t; return d; }
  function drawSheet(page){
    sheet._page = page; sheet.innerHTML = '';
    var a = audioList(), lv = levelList(), tx = textList();
    if(page === 'main'){
      if(streams.length > 1 || lv.length) sheet.appendChild(item('Quality', qName() || '—', function(){ drawSheet('quality'); }));
      var dl2 = dubList();
      if(dl2.length) sheet.appendChild(item('Audio / Dub', langOf(cur) || '—', function(){ drawSheet('dub'); }));
      if(a.length) sheet.appendChild(item(dl2.length ? 'Audio track' : 'Audio', (a.filter(function(x){ return x.on; })[0] || {}).name || '—', function(){ drawSheet('audio'); }));
      sheet.appendChild(item('Speed', v.playbackRate === 1 ? 'Normal' : v.playbackRate + '×', function(){ drawSheet('speed'); }));
      if(tx.length) sheet.appendChild(item('Subtitles', (tx.filter(function(x){ return x.on; })[0] || { name: 'Off' }).name, function(){ drawSheet('subs'); }));
      sheet.appendChild(item('Screen', wrap.classList.contains('fill') ? 'Fill' : 'Fit', function(){ wrap.classList.toggle('fill'); drawSheet('main'); }));
    } else if(page === 'quality'){
      sheet.appendChild(head('Quality'));
      if(lv.length){
        if(streams.length > 1) sheet.appendChild(sub('This copy'));
        sheet.appendChild(item('Auto', null, function(){ hls.currentLevel = -1; drawChip(); closeSheet(); }, hls.autoLevelEnabled));
        lv.slice().reverse().forEach(function(l){ sheet.appendChild(item(l.name, null, function(){ hls.currentLevel = l.i; drawChip(); closeSheet(); }, !hls.autoLevelEnabled && hls.currentLevel === l.i)); });
      }
      if(streams.length > 1){
        if(lv.length) sheet.appendChild(sub('Other copies'));
        streams.forEach(function(s, i){ sheet.appendChild(item(labelOf(s) + (isHevc(s) && !hevcOk ? ' (may not show)' : ''), null, function(){ closeSheet(); if(s !== cur) switchTo(i); }, s === cur)); });
      }
    } else if(page === 'dub'){
      sheet.appendChild(head('Audio / Dub'));
      dubList().forEach(function(l){ sheet.appendChild(item(l, null, function(){ closeSheet(); try { localStorage.setItem('cd_lang', l); } catch (e) {} var i = pickLang(l); if(i >= 0 && streams[i] !== cur) switchTo(i); }, langOf(cur) === l)); });
    } else if(page === 'audio'){
      sheet.appendChild(head('Audio'));
      a.forEach(function(x){ sheet.appendChild(item(x.name, null, function(){ hls.audioTrack = x.i; closeSheet(); }, x.on)); });
    } else if(page === 'speed'){
      sheet.appendChild(head('Speed'));
      SPEEDS.forEach(function(s){ sheet.appendChild(item(s === 1 ? 'Normal' : s + '×', null, function(){ v.playbackRate = s; closeSheet(); }, v.playbackRate === s)); });
    } else if(page === 'subs'){
      sheet.appendChild(head('Subtitles'));
      sheet.appendChild(item('Off', null, function(){ for(var i = 0; i < v.textTracks.length; i++) v.textTracks[i].mode = 'disabled'; closeSheet(); }, !tx.some(function(x){ return x.on; })));
      tx.forEach(function(x){ sheet.appendChild(item(x.name, null, function(){ for(var i = 0; i < v.textTracks.length; i++) v.textTracks[i].mode = i === x.i ? 'showing' : 'disabled'; closeSheet(); }, x.on)); });
    }
  }
  document.addEventListener('click', function(e){ if(!sheet.contains(e.target) && e.target !== $('set') && !sheet.classList.contains('off')) closeSheet(); });

  // ---------- remember where you stopped ----------
  var resumeKey = 'cd_pos:' + (p.get('src') || '') + ':' + (p.get('id') || p.get('title') || '') + ':' + (p.get('se') || 0) + ':' + (p.get('ep') || 0);
  var lastSave = 0;
  v.addEventListener('timeupdate', function(){
    var now = Date.now(); if(now - lastSave < 5000 || !isFinite(v.duration)) return; lastSave = now;
    try { if(v.currentTime > 30 && v.duration - v.currentTime > 60) localStorage.setItem(resumeKey, String(Math.floor(v.currentTime))); else if(v.duration - v.currentTime <= 60) localStorage.removeItem(resumeKey); } catch (e) {}
  });
  v.addEventListener('loadedmetadata', function(){
    var at = 0; try { at = Number(localStorage.getItem(resumeKey) || 0); } catch (e) {}
    if(at > 30 && isFinite(v.duration) && at < v.duration - 60 && v.currentTime < 5) showNote('Continue from ' + fmt(at) + '?', 'Resume', function(){ v.currentTime = at; v.play().catch(function(){}); }, 9000);
  }, { once: true });

  drawPlay(); drawVol();
  v.addEventListener('contextmenu', function(e){ e.preventDefault(); });

  // ---------- what to play ----------
  var direct = p.get('url');
  if(direct){
    titleEl.textContent = p.get('title') || CFG.brand || 'CINEDOR';
    streams = [{ url: direct, src: p.get('src') || '', type: p.get('type') === 'hls' || p.get('type') === 'mp4' ? p.get('type') : (/\\.m3u8(\\?|$|%3F|&)/i.test(direct) ? 'hls' : 'mp4'), quality: 'HD' }];
    msg.style.display = 'none';
    loadStream(streams[0], proxyMode === 'always');
    return;
  }
  var id = p.get('id') || '';
  if(!id){ showMsg('Missing video id or url parameter.'); return; }
  var data = null;
  try { data = JSON.parse(document.getElementById('cd-data').textContent || 'null'); } catch (e) { data = null; }
  if(!data){ showMsg('Could not load this video.', true); return; }
  if(!data.ok){ showMsg(data.error || 'Could not load this video.', true); return; }
  titleEl.textContent = (data.item && (data.item.name || data.item.title)) || p.get('name') || id;
  document.title = titleEl.textContent + ' · ' + (CFG.brand || 'CINEDOR');
  var playable = function(list){ return (list || []).filter(function(s){ return s && s.url && (s.type === 'mp4' || s.type === 'hls') && !s.mkv && !/\\.mkv(\\?|%3F|&|$)/i.test(s.url); }); };
  streams = playable(data.streamOptions);
  if(!streams.length && data.episode){ streams = playable(data.episode.streams); if(data.episode.season && data.episode.episode) titleEl.textContent += ' · S' + String(data.episode.season).padStart(2, '0') + 'E' + String(data.episode.episode).padStart(2, '0'); }
  if(!streams.length && data.episodes && data.episodes[0]){ streams = playable(data.episodes[0].streams); }
  if(!streams.length){ showMsg('No playable copy of this video was found. Try the download, or the Cinedor app.'); return; }
  if(!hevcOk) streams = streams.filter(function(s){ return !isHevc(s); }).concat(streams.filter(isHevc));
  // The language chosen last time (or asked for with &lang=) plays first when this film has it.
  var wantLang = ''; try { wantLang = langOf({ language: p.get('lang') || localStorage.getItem('cd_lang') || '' }); } catch (e) {}
  if(wantLang && dubList().indexOf(wantLang) >= 0){ var mine = streams.filter(function(s){ return langOf(s) === wantLang; }); streams = mine.concat(streams.filter(function(s){ return langOf(s) !== wantLang; })); }
  msg.style.display = 'none';
  loadStream(streams[0], proxyMode === 'always' || streams[0].src === 's1');
  poke();
})();
</script>${watchPromo()}</body></html>`;
  const hdrs = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
  if (!cfg.player.allowIframeEmbed) {
    hdrs["Content-Security-Policy"] = "frame-ancestors 'none'";
  } else {
    // Sites set in App config, else the websites of your API keys ("Only these websites").
    // With none of either, any site may show the player (as before).
    const fromCfg = String(cfg.player.allowedEmbedOrigins || "").split(/[\s,]+/).map((s) => s.trim());
    const list = (fromCfg.some(Boolean) ? fromCfg : await keyWebsites()).filter((s) => /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(s));
    if (list.length) hdrs["Content-Security-Policy"] = "frame-ancestors 'self' " + [...new Set(list)].join(" ");
  }
  return new Response(html, { status: 200, headers: hdrs });
}

