// CINEDOR S1 server for Hugging Face Spaces.
// MovieBox video links only open from the server that asked for them, so this one server does both:
// it asks MovieBox for the worker (/api/relay) and plays/downloads the S1 files (/file).
// Needs one secret in the Space settings: RELAY_KEY (the same key as in the CINEDOR admin).
"use strict";
const http = require("http");
const crypto = require("crypto");
const { Readable } = require("stream");

const PORT = Number(process.env.PORT) || 7860;
const BASE = "https://h5-api.aoneroom.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PASS = ["accept", "authorization", "cookie", "origin", "referer", "content-type", "user-agent",
  "x-client-info", "x-request-lang", "x-source", "x-vip-restrict", "x-no-high-risk-restrict"];
const PATH_RE = /^\/wefeed-h5api-bff\/[A-Za-z0-9/_\-.~?=&%,:+]*$/;
const FILE_HOST_RE = /(^|\.)(hakunaymatata|aoneroom)\.com$/i;
const REFERERS = ["https://moviebox01.com/", "https://fmoviesunblocked.net/", "https://h5.aoneroom.com/", "https://moviebox.ph/", ""];
let goodRef = null; // the Referer the file server accepted last

function send(res, status, obj) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "x-cinedor-relay": status === 200 ? "ok" : "error" });
  res.end(JSON.stringify(obj));
}
function sameKey(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
function fileHostOk(u) {
  try { const x = new URL(u); return x.protocol === "https:" && FILE_HOST_RE.test(x.hostname); } catch { return false; }
}
async function readBody(req, max) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) return null; chunks.push(c); }
  return Buffer.concat(chunks);
}

// ---- MovieBox API (small JSON only) ----
async function relayApi(req, res, q) {
  const p = q.get("p") || "";
  if (!PATH_RE.test(p) || p.includes("..")) return send(res, 400, { ok: false, error: "Path not allowed" });
  const method = req.method === "POST" ? "POST" : "GET";
  const headers = {};
  for (const h of PASS) if (typeof req.headers[h] === "string") headers[h] = req.headers[h];
  let body;
  if (method === "POST") { body = await readBody(req, 256 * 1024); if (!body) return send(res, 413, { ok: false, error: "Body too big" }); }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const up = await fetch(BASE + p, { method, headers, body, signal: ctl.signal, redirect: "follow" });
    const text = await up.text();
    const out = { "Content-Type": up.headers.get("content-type") || "application/json", "Cache-Control": "no-store", "x-cinedor-relay": "ok" };
    for (const h of ["x-user", "retry-after"]) { const v = up.headers.get(h); if (v) out[h] = v; }
    const cookies = typeof up.headers.getSetCookie === "function" ? up.headers.getSetCookie() : [up.headers.get("set-cookie") || ""];
    const joined = cookies.filter(Boolean).join(", ");
    if (joined) out["x-relay-set-cookie"] = joined;
    res.writeHead(up.status, out);
    res.end(text);
  } catch (e) {
    send(res, 502, { ok: false, error: e && e.name === "AbortError" ? "MovieBox timed out" : "Could not reach MovieBox" });
  } finally { clearTimeout(timer); }
}

// ---- Check for the admin: which Referer opens a file (first 2 bytes only) ----
async function probe(res, u) {
  if (!fileHostOk(u)) return send(res, 400, { ok: false, error: "Only MovieBox files" });
  const results = await Promise.all(REFERERS.map(async (ref) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    try {
      const h = { "User-Agent": UA, Range: "bytes=0-1" }; if (ref) h.Referer = ref;
      const r = await fetch(u, { headers: h, signal: ctl.signal, redirect: "follow" });
      if (r.body) await r.body.cancel().catch(() => {});
      return { referer: ref || "(none)", status: r.status };
    } catch { return { referer: ref || "(none)", status: 0 }; } finally { clearTimeout(t); }
  }));
  send(res, 200, { ok: true, results });
}

// ---- S1 video file: streamed to the worker, Range requests included ----
async function file(req, res, u) {
  if (!fileHostOk(u)) return send(res, 400, { ok: false, error: "Only MovieBox files" });
  const method = req.method === "HEAD" ? "HEAD" : "GET";
  const order = goodRef !== null ? [goodRef, ...REFERERS.filter((r) => r !== goodRef)] : REFERERS.slice();
  const ctl = new AbortController();
  req.on("close", () => { if (!res.writableEnded) ctl.abort(); });
  let up = null;
  for (const ref of order) {
    const h = { "User-Agent": UA, Accept: "*/*" };
    if (ref) h.Referer = ref;
    if (typeof req.headers.range === "string") h.Range = req.headers.range;
    try {
      const t = setTimeout(() => ctl.abort(), 20000);
      up = await fetch(u, { method, headers: h, signal: ctl.signal, redirect: "follow" });
      clearTimeout(t);
    } catch (e) {
      return send(res, 502, { ok: false, error: "Could not reach the file server" });
    }
    if (![401, 403, 427, 429].includes(up.status)) { if (up.ok) goodRef = ref; break; }
    if (up.body) await up.body.cancel().catch(() => {});
  }
  const out = { "Cache-Control": "no-store", "x-cinedor-relay": "ok" };
  for (const k of ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"]) {
    const v = up.headers.get(k); if (v) out[k] = v;
  }
  res.writeHead(up.status, out);
  if (method === "HEAD" || !up.body) return res.end();
  const s = Readable.fromWeb(up.body);
  s.on("error", () => res.destroy());
  s.pipe(res);
}

const HOME = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CINEDOR S1 Server</title>
<style>body{margin:0;background:#0b0b0d;color:#f2f2f3;font:16px/1.6 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;padding:20px;text-align:center}b{color:#e50914}code{background:#1c1c21;padding:2px 6px;border-radius:6px}</style></head>
<body><div><h1>CINE<b>DOR</b> S1 Server ✅</h1><p>Running. Check: <code>/api/relay?ping=1</code></p></div></body></html>`;

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://s1");
    const q = url.searchParams;
    const key = process.env.RELAY_KEY || "";
    if (url.pathname === "/" || url.pathname === "") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(HOME); }
    if (url.pathname !== "/api/relay" && url.pathname !== "/file") return send(res, 404, { ok: false, error: "Not found" });
    if (q.get("ping") === "1") return send(res, 200, { ok: true, relay: "cinedor", files: true, keySet: key.length >= 16 });
    if (key.length < 16) return send(res, 500, { ok: false, error: "RELAY_KEY is not set in the Space secrets (it needs at least 16 characters)" });
    if (!sameKey(req.headers["x-relay-key"], key)) return send(res, 401, { ok: false, error: "Wrong relay key" });
    if (url.pathname === "/file") return await file(req, res, q.get("u") || "");
    if (q.get("probe")) return await probe(res, q.get("probe"));
    return await relayApi(req, res, q);
  } catch (e) {
    send(res, 500, { ok: false, error: "Server error" });
  }
}).listen(PORT, () => console.log("CINEDOR S1 server on port " + PORT));
