// Website Admin settings that work on every page: the site's name, Facebook / Telegram buttons in
// the footer, Live TV and 18+ switched off, and the ad links that open on a first tap.
import { site, store, partOn } from "./api.js";
import { apiImg } from "./cinedor.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const okUrl = (u) => /^https?:\/\/[^\s"'<>]+$/i.test(String(u || ""));

const SOCIAL = {
  facebook: { name: "Facebook Page", color: "#1877f2", svg: '<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v2H8v4h2v7h4v-7h3l1-4h-4V8z"/>' },
  fbgroup: { name: "Facebook Group", color: "#1877f2", svg: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c0-3.3 2.7-6 6-6s6 2.7 6 6M14.5 14.2A5 5 0 0 1 21 19"/>' },
  telegram: { name: "Telegram", color: "#229ed9", svg: '<path d="M21 4 3 11l6 2 2 6 3-4 5 4z"/><path d="m9 13 8-6"/>' },
  youtube: { name: "YouTube", color: "#ff0000", svg: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="m10 9 5 3-5 3z"/>' },
  whatsapp: { name: "WhatsApp", color: "#25d366", svg: '<path d="M4 20l1.3-4A8 8 0 1 1 8 19z"/><path d="M9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z"/>' },
  instagram: { name: "Instagram", color: "#e1306c", svg: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>' },
  tiktok: { name: "TikTok", color: "#111", svg: '<path d="M14 3v12a3 3 0 1 1-3-3M14 3c.5 2.5 2.5 4.5 5 5"/>' },
  other: { name: "Link", color: "#555", svg: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>' },
};

let baseTitle = "";
function applyName() {
  const name = String(site.c.siteName || "").trim();
  if (!baseTitle) baseTitle = document.title;
  if (!name || name === "Cinedor") { document.title = baseTitle; return; }
  document.title = baseTitle.replace(/Cinedor/g, name);
  const b = document.querySelector(".brand span");
  if (b) b.textContent = name.toUpperCase();
  const fb = document.querySelector(".foot-brand b");
  if (fb) fb.textContent = name.toUpperCase();
  // "Cinedor App", "© 2026 Cinedor"… in the footer: only the text, never the links.
  document.querySelectorAll(".foot-app b, .foot-bottom span").forEach((el) => {
    if (!el.children.length && /Cinedor/.test(el.textContent)) el.textContent = el.textContent.replace(/Cinedor/g, name);
  });
  const fn = document.querySelector(".foot-name");
  if (fn) fn.textContent = name.toUpperCase();
  const fy = document.querySelector(".foot-copy > span:first-child");
  if (fy && fy.firstChild && fy.firstChild.nodeType === 3) fy.firstChild.textContent = "© ";
  if (fy && fy.lastChild && fy.lastChild.nodeType === 3) fy.lastChild.textContent = " " + name;
}

function applySocial() {
  let box = document.getElementById("footSocial");
  const list = (site.c.social || []).filter((x) => x && okUrl(x.url));
  if (site.c.socialFooter === false || !list.length) { if (box) box.remove(); return; }
  if (!box) {
    const foot = document.querySelector("footer .foot-bottom");
    if (!foot) return;
    box = document.createElement("div");
    box.id = "footSocial";
    box.className = "foot-social";
    foot.parentNode.insertBefore(box, foot);
  }
  box.innerHTML = '<h4>Join us</h4><div class="foot-social-in">' + list.map((x) => {
    const k = SOCIAL[x.kind] || SOCIAL.other;
    return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener" style="--c:' + k.color + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + k.svg + "</svg><span>" + esc(x.label || k.name) + "</span></a>";
  }).join("") + "</div>";
}

function applyApps() {
  const phone = site.c.apps && okUrl(site.c.apps.phone) ? site.c.apps.phone : "";
  if (phone) document.querySelectorAll('a[href="/app.apk"]').forEach((x) => { x.href = phone; });
}

function applyParts() {
  const tv = partOn("liveTv");
  document.querySelectorAll('a[href="#/tv"], a[href^="#/tv?"]').forEach((a) => { if (!a.closest("#view")) a.hidden = !tv; });
}

// ---------- ad links ----------
// The first tap on a poster, Watch or Download opens the next link (ads, then Facebook / Telegram if
// ticked) in a new tab, and this page stays. The tap after that does its own job. Then nothing opens
// again until the wait set in Website Admin is over, and never more than the day's limit.
function adPool() {
  const a = site.c.ads || {};
  const ads = (a.links || []).filter((x) => x && x.on !== false && okUrl(x.url)).map((x) => x.url);
  const soc = (site.c.social || []).filter((x) => x && x.inAds && okUrl(x.url)).map((x) => x.url);
  return ads.concat(soc);
}
function adKind(t) {
  if (t.closest("a.card")) return "poster";
  if (t.closest("#playBtn, #epPrev, #epNext, #eps [data-ep], .hero-play, [data-play]")) return "play";
  if (t.closest("[data-f], #dlPage, a[data-dl], .dl-file, #dlBtn")) return "download";
  return "";
}
function adDue() {
  const a = site.c.ads || {};
  const now = Date.now();
  const day = new Date().toISOString().slice(0, 10);
  const st = store.get("cd_ad", { last: 0, day: "", n: 0, i: 0 });
  if (st.day !== day) { st.day = day; st.n = 0; }
  if (a.perDay > 0 && st.n >= a.perDay) return null;
  if (now - (st.last || 0) < (Number(a.cooldownMin) || 0) * 60000) return null;
  return st;
}
function onTap(e) {
  const a = site.c.ads || {};
  if (!a.on || e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const t = e.target && e.target.closest ? e.target : null;
  if (!t) return;
  const kind = adKind(t);
  if (!kind || (a.where && a.where[kind] === false)) return;
  const pool = adPool();
  if (!pool.length) return;
  const st = adDue();
  if (!st) return;
  const url = pool[(st.i || 0) % pool.length];
  const w = window.open(url, "_blank");
  // The browser blocked the new tab: the tap does its own job instead of nothing.
  if (!w) return;
  try { w.opener = null; } catch (err) {}
  st.i = ((st.i || 0) + 1) % pool.length;
  st.last = Date.now();
  st.n = (st.n || 0) + 1;
  store.set("cd_ad", st);
  e.preventDefault();
  e.stopImmediatePropagation();
}

// ---------- the owner's own popup (Website Admin → Popup) ----------
// Shown once, after the wait set there; again only after the hours set there (or when it changes).
let popT = 0;
export function sitePopup(isHome) {
  clearTimeout(popT);
  const c = (site.c.popups && site.c.popups.custom) || {};
  if (!site.c.saved || !c.on || (!c.title && !c.text && !c.image) || (c.where !== "all" && !isHome)) return;
  const k = "cd_pop:" + (c.id || "x");
  const last = store.get(k, 0);
  if (last && (!c.everyHours || Date.now() - last < c.everyHours * 3600000)) return;
  popT = setTimeout(() => {
    if (document.getElementById("myPop") || document.getElementById("appPop")) return;
    store.set(k, Date.now());
    const el = document.createElement("div");
    el.id = "myPop";
    el.className = "my-pop";
    el.innerHTML = '<div class="mp-card" role="dialog" aria-modal="true">' + '<button class="mp-x" type="button" aria-label="Close">×</button>' +
      (okUrl(c.image) ? '<img src="' + esc(apiImg(c.image)) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : "") +
      '<div class="mp-body">' + (c.title ? "<h2>" + esc(c.title) + "</h2>" : "") + (c.text ? "<p>" + esc(c.text) + "</p>" : "") +
      (okUrl(c.link) ? '<a class="btn red" href="' + esc(c.link) + '" target="_blank" rel="noopener">' + esc(c.button || "Open") + "</a>" : "") + "</div></div>";
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("on"));
    const close = () => { el.classList.remove("on"); setTimeout(() => el.remove(), 220); };
    el.querySelector(".mp-x").onclick = close;
    el.addEventListener("click", (e) => { if (e.target === el) close(); });
    const a = el.querySelector("a.btn");
    if (a) a.addEventListener("click", () => setTimeout(close, 100));
  }, (Number(c.delaySec) || 0) * 1000);
}

let started = false;
export function startSite() {
  applyName();
  applySocial();
  applyParts();
  applyApps();
  if (!started) {
    started = true;
    document.addEventListener("click", onTap, true);
  }
}
