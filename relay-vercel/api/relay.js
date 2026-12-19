// CINEDOR MovieBox relay for Vercel.
// The CINEDOR worker sends its MovieBox (S1) requests here, and this sends them on to MovieBox
// from Vercel's servers instead of Cloudflare's. Only small JSON passes through; videos never do.
// Needs one setting on Vercel: RELAY_KEY (the same key you type in the CINEDOR admin).
const crypto = require("crypto");

const BASE = "https://h5-api.aoneroom.com";
const PASS = ["accept", "authorization", "cookie", "origin", "referer", "content-type", "user-agent",
  "x-client-info", "x-request-lang", "x-source", "x-vip-restrict", "x-no-high-risk-restrict"];
const PATH_RE = /^\/wefeed-h5api-bff\/[A-Za-z0-9/_\-.~?=&%,:+]*$/;

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("x-cinedor-relay", status === 200 ? "ok" : "error");
  res.end(JSON.stringify(obj));
}

function sameKey(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

module.exports = async (req, res) => {
  const q = new URL(req.url, "http://relay").searchParams;
  const key = process.env.RELAY_KEY || "";
  if (q.get("ping") === "1") return send(res, 200, { ok: true, relay: "cinedor", keySet: key.length >= 16 });
  if (key.length < 16) return send(res, 500, { ok: false, error: "RELAY_KEY is not set on Vercel (it needs at least 16 characters)" });
  if (!sameKey(req.headers["x-relay-key"], key)) return send(res, 401, { ok: false, error: "Wrong relay key" });
  // Video check for the CINEDOR admin: can Vercel open a MovieBox file? (only the first 2 bytes)
  const probe = q.get("probe") || "";
  if (probe) {
    let host = "";
    try { const u = new URL(probe); if (u.protocol === "https:") host = u.hostname; } catch {}
    if (!/(^|\.)(hakunaymatata|aoneroom)\.com$/i.test(host)) return send(res, 400, { ok: false, error: "Only MovieBox files" });
    const refs = ["https://moviebox01.com/", "https://fmoviesunblocked.net/", "https://h5.aoneroom.com/", "https://moviebox.ph/", ""];
    const results = await Promise.all(refs.map(async (ref) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 7000);
      try {
        const h = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", Range: "bytes=0-1" };
        if (ref) h.Referer = ref;
        const r = await fetch(probe, { headers: h, signal: ctl.signal, redirect: "follow" });
        if (r.body) await r.body.cancel().catch(() => {});
        return { referer: ref || "(none)", status: r.status };
      } catch (e) {
        return { referer: ref || "(none)", status: 0 };
      } finally { clearTimeout(t); }
    }));
    return send(res, 200, { ok: true, results });
  }
  const p = q.get("p") || "";
  if (!PATH_RE.test(p) || p.includes("..")) return send(res, 400, { ok: false, error: "Path not allowed" });
  const method = req.method === "POST" ? "POST" : "GET";

  const headers = {};
  for (const h of PASS) if (typeof req.headers[h] === "string") headers[h] = req.headers[h];
  let body;
  if (method === "POST") {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 256 * 1024) return send(res, 413, { ok: false, error: "Body too big" }); chunks.push(c); }
    body = Buffer.concat(chunks);
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const up = await fetch(BASE + p, { method, headers, body, signal: ctl.signal, redirect: "follow" });
    const text = await up.text();
    res.statusCode = up.status;
    res.setHeader("Content-Type", up.headers.get("content-type") || "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("x-cinedor-relay", "ok");
    for (const h of ["x-user", "retry-after"]) { const v = up.headers.get(h); if (v) res.setHeader(h, v); }
    const cookies = typeof up.headers.getSetCookie === "function" ? up.headers.getSetCookie() : [up.headers.get("set-cookie") || ""];
    const joined = cookies.filter(Boolean).join(", ");
    if (joined) res.setHeader("x-relay-set-cookie", joined);
    res.end(text);
  } catch (e) {
    send(res, 502, { ok: false, error: e && e.name === "AbortError" ? "MovieBox timed out" : "Could not reach MovieBox" });
  } finally {
    clearTimeout(timer);
  }
};
