// Cinedor downloads: the file comes straight from its host to the visitor's browser; this worker
// only gives it a Cinedor file name ("Cinedor - Title (2026) 720p.mkv"). Nothing passes through
// any Cinedor server. Only the film hosts the site already plays from are allowed here.
const HOSTS = /(^|\.)movielinkbdcdn\d*\.workers\.dev$|(^|\.)xdl\./i;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// A file from another host is not named here: a short page says so and names the host.
const notHere = (host) => new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px sans-serif;padding:24px;background:#111;color:#eee">' +
  "<h3>This file can’t be downloaded here</h3><p>Server: " + String(host || "unknown").replace(/[<>&"]/g, "") + '</p><p><a style="color:#e50914" href="javascript:history.back()">Go back</a></p>',
  { status: 403, headers: { "Content-Type": "text/html; charset=utf-8" } });
const safeName = (s) => String(s || "Cinedor").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) || "Cinedor";
function extOf(res, url) {
  const cd = res.headers.get("content-disposition") || "";
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i) || String(url).match(/\.([a-z0-9]{2,4})(?:$|\?)/i);
  const e = m ? (String(m[1]).match(/\.([a-z0-9]{2,4})$/i) || [, m[1]])[1] : "";
  if (/^(mp4|mkv|webm|avi|mov|m4v)$/i.test(e || "")) return "." + e.toLowerCase();
  return /matroska/i.test(res.headers.get("content-type") || "") ? ".mkv" : ".mp4";
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || url.pathname !== "/dl") return;
  const src = url.searchParams.get("u") || "";
  let host = "";
  try { host = new URL(src).hostname; } catch (err) {}
  if (!host || !HOSTS.test(host)) { e.respondWith(notHere(host)); return; }
  e.respondWith((async () => {
    try {
      const res = await fetch(src, { mode: "cors", credentials: "omit", redirect: "follow" });
      if (!res.ok || !res.body) throw new Error("bad");
      const name = safeName(url.searchParams.get("n")) + extOf(res, res.url || src);
      const h = new Headers({
        "Content-Type": res.headers.get("content-type") || "application/octet-stream",
        "Content-Disposition": "attachment; filename=\"" + name.replace(/[^\x20-\x7e]/g, "_") + "\"; filename*=UTF-8''" + encodeURIComponent(name),
      });
      const len = res.headers.get("content-length");
      if (len) h.set("Content-Length", len);
      return new Response(res.body, { status: 200, headers: h });
    } catch (err) {
      // The host would not hand the file to the page: download it from the host as it is.
      return Response.redirect(src, 302);
    }
  })());
});
