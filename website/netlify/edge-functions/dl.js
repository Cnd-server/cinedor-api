// /dl when the browser does not use sw.js (some phones hand downloads to their own download
// manager): send the visitor straight to the film host's file. A redirect only; no file passes here.
const HOSTS = /(^|\.)movielinkbdcdn\d*\.workers\.dev$|(^|\.)xdl\./i;

const notHere = (host) => new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px sans-serif;padding:24px;background:#111;color:#eee">' +
  "<h3>This file can’t be downloaded here</h3><p>Server: " + String(host || "unknown").replace(/[<>&"]/g, "") + '</p><p><a style="color:#e50914" href="javascript:history.back()">Go back</a></p>',
  { status: 403, headers: { "Content-Type": "text/html; charset=utf-8" } });

export default async (request) => {
  const u = new URL(request.url).searchParams.get("u") || "";
  let host = "";
  try { const x = new URL(u); if (x.protocol === "https:") host = x.hostname; } catch (e) {}
  if (!host || !HOSTS.test(host)) return notHere(host);
  return new Response(null, { status: 302, headers: { Location: u, "Cache-Control": "no-store" } });
};

export const config = { path: "/dl" };
