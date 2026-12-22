// Cinedor website: pages and navigation (hash routes, so any static host works).
{ const fy = document.getElementById("footYear"); if (fy) fy.textContent = String(new Date().getFullYear()); }
import {
  cfg, loadConfig, sectionOn, store, enc, merge, s2Home, s2List, s2Search, s2Detail, s2Qualities, mkvOnly, dubsOnS2, vixFor, vixUrl,
  s4List, s4Detail, findOnS2, findOnS3, isAdultTitle, searchAll, s1Home, s1Detail, s3List, s3Detail, channels, cleanName, yearOf, langOf, isDub, storyEdit,
  site, srvOn, rowOn, partOn, siteMode, siteShow, siteLive, sitePinned, siteTrending, siteFiles, tellNew, s7List, webOpt, webStats, countView, reportSeen, pinOf, qualityTag, viewKey, canon, canonNow, siteEntry, infoFor, ratingFor, keepRating, rtFor, rtLinks, rtList, rtTitle, s1Genre, keyOf, onlyAnime, adultList, s1Total,
} from "./api.js";
import { play, qNum, closePlayer, preparePlayer, showFail, setDubs } from "./player.js";
import { resolveTitle, playerUrl, downloadFile, episodeFiles, apiImg } from "./cinedor.js";
import { startSite, sitePopup } from "./site.js";

const view = document.getElementById("view");
// The app files: Website Admin → Site & app can point them elsewhere.
const apkOf = (k, d) => (site.c.apps && site.c.apps[k]) || d;
const phoneApk = () => apkOf("phone", "/app.apk");
// The website shows the catalog only: no video plays and nothing downloads here, every title is
// watched in the Cinedor app (the owner's choice). Set to true to bring playing back.
const WEB_PLAY = true;
const tvApk = () => apkOf("tv", "/tv.apk");
const PKG = "com.aistudio.cinepulse.kxmrvq";

// ---------- helpers ----------
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 20h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  tv: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="m8 2 4 4 4-4"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v7"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  audio: '<svg viewBox="0 0 24 24"><path d="M4 14v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/></svg>',
  hd: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9v6M11 9v6M7 12h4M14 9h2a3 3 0 0 1 0 6h-2z"/></svg>',
  speed: '<svg viewBox="0 0 24 24"><path d="M12 20a8 8 0 1 1 8-8M12 12l4-4"/><circle cx="12" cy="12" r="1.5"/></svg>',
  cc: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10.5 10.2a2.5 2.5 0 1 0 0 3.6M17 10.2a2.5 2.5 0 1 0 0 3.6"/></svg>',
};
let toastTimer = 0;
function toast(t) {
  const el = document.getElementById("toast");
  el.textContent = t;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 2200);
}

// Items shown on screen are kept so the title page opens instantly with the same name and poster.
const known = new Map();
const itemKey = (it) => it.src + ":" + it.path;
const titleHref = (it) => "#/t/" + it.src + "/" + enc(it.path);
function remember(list) { for (const it of list) known.set(itemKey(it), it); return list; }

const LANG_BN = {};
const langBn = (l) => LANG_BN[l] || l || "";
// The language tag on a title page: what its files really are when the API listed them
// (one server may call a film "Bangla Dubbed" while every file found is Hindi).
function audioTag(it, d) {
  const own = it.dub ? (langBn(it.lang) + " Dubbed").trim() : langBn(it.lang);
  const files = ((d && d.files) || []).concat(...((d && d.episodes) || []).map((e) => e.files || []));
  const langs = [...new Set(files.map((f) => f.lang).filter(Boolean))];
  if (!langs.length) return own;
  langs.sort((a, b) => (/bangla/i.test(b) ? 1 : 0) - (/bangla/i.test(a) ? 1 : 0));
  return langs.slice(0, 3).join(" / ");
}
const kindLabel = { series: "Series", anime: "Anime", movie: "" };
// Posters and photos: through the Cinedor API, like everything else on the site.
function thumb(u, w) {
  let url = String(u || "");
  if (!/^https?:\/\//.test(url)) return url;
  // The embed server's images come in the asked size.
  if (/img\.rtally\.xyz\//.test(url)) url = url.replace(/([?&])w=\d+/, "$1w=" + w).replace(/([?&])auto=format/, "$1auto=format&fm=webp");
  return apiImg(url);
}
// onerror: try the original once, then give up (the placeholder name shows).
const IMG_FALLBACK = "this.remove()";
let eagerLeft = 0;
const posterImg = (src, w, cls = "") => {
  const eager = eagerLeft > 0 && eagerLeft--;
  return '<img' + (cls ? ' class="' + cls + '"' : "") + ' src="' + esc(thumb(src, w)) + '" alt=""' +
    (eager ? ' fetchpriority="high"' : ' loading="lazy"') + ' decoding="async" referrerpolicy="no-referrer" onload="this.classList.add(\'ld\')" onerror="' + IMG_FALLBACK + '">';
};

// Poster card: pin, quality, rating, the Admin's caption, language and type on the poster;
// views and "added" time under it (filled in by fillStats). The Admin app can turn each part off.
// The yellow note on a poster when the Admin wrote none: what the file is, from its name.
function autoCap(it) {
  const t = String(it.title || "");
  const L = (x) => (x ? langBn(x) + " " : "");
  if (/\bmulti\s*audio\b/i.test(t)) return "Multi Audio";
  if (/\bdual\s*audio\b/i.test(t)) return "Dual Audio" + (/\besubs?\b/i.test(t) ? " · ESub" : "");
  if (it.dub || /\bdubbed\b/i.test(t)) return (L(it.lang) + (/\borg\b/i.test(t) ? "ORG Dub" : "Dubbed")).trim();
  if (/\besubs?\b/i.test(t)) return "ESub";
  return "";
}
function card(it, extra = "") {
  if (it && it.src && !srvOn(it.src)) return "";
  // Every title shown goes to Website Admin → Posters once (new ones wait there).
  tellNew([it]);
  // One name and one poster for a title, whichever server it came from.
  const raw = it;
  it = canon(it);
  // Website Admin: hidden or deleted titles do not show; edits, Pin and Trending do.
  it = siteShow(it);
  if (!it) return "";
  const own = !!(siteEntry(raw) && ((siteEntry(raw).e || {}).name || (siteEntry(raw).e || {}).poster));
  const pin = (webOpt("pinBadge") ? pinOf(it) : null) || (it._pin ? {} : null);
  const cap = webOpt("caption") ? ((pinOf(it) || {}).caption || it.caption || autoCap(it)) : "";
  const q = webOpt("quality") ? it._badge || qualityTag(it.title) : "";
  const realRating = it.src !== "rt" && it.rating && Number(it.rating) > 0;
  const rate = webOpt("rating") && realRating ? '<span class="b-rate">' + icon.star + esc(Number(it.rating).toFixed(1)) + "</span>" : "";
  const lang = !webOpt("badges") ? "" : it.dub ? '<span class="b-lang dub">' + esc(it.lang ? langBn(it.lang) + " Dub" : "Dubbed") + "</span>"
    : it.lang ? '<span class="b-lang">' + esc(langBn(it.lang)) + "</span>" : "";
  // Bottom of the poster, kept short: the yellow note, then one row with the language (only when the
  // note does not already say it) and the type, or "Download" for a download-only title.
  const kind = it.src === "s3" ? '<span class="b-kind b-dl">' + icon.down + "Download</span>"
    : webOpt("badges") ? '<span class="b-kind">' + esc(kindLabel[it.kind] || "Movie") + "</span>" : "";
  const langShown = "";
  const pic = it.poster
    ? posterImg(it.poster, 360)
    : "";
  return '<a class="card' + (it.adult ? " adult" : "") + '" href="' + titleHref(it) + '" aria-label="' + esc(it.name) + '" data-k="' + esc(viewKey(it)) + '"' + (it._canon && !own ? ' data-c="' + esc(it._canon) + '"' : "") +
    (!rate && webOpt("rating") ? ' data-rn="' + esc(it.name) + '" data-ry="' + esc(it.year || "") + '" data-rk="' + esc(it.kind || "") + '"' : "") + ">" +
    '<div class="pic"><div class="ph">' + esc(it.name) + "</div>" + pic +
    // Top-left corner: pin, then the rating under it. Top-right: quality.
    '<div class="b-top"><div class="b-left">' + (pin ? '<span class="b-pin">' + icon.pin + "PINNED</span>" : "") + (it._tr || HOT.has(viewKey(it)) ? TREND_BADGE : "") + "</div>" + (q ? '<span class="b-q">' + esc(q) + "</span>" : "") + "</div>" +
    '<div class="b-bottom">' + (cap ? '<span class="b-cap">' + esc(cap) + "</span>" : "") + '<div class="b-row">' + (langShown || "<i></i>") + kind + "</div></div>" +
    (it.adult ? '<span class="b-18">18+</span>' : "") + extra + "</div>" +
    // Ticket stub (design V): a dashed cut, then the name, rating · year and the language.
    '<div class="tk-cut"></div><div class="tk-stub"><div class="tk-tx">' +
    '<p class="name">' + esc(it.name) + (it.year ? ' <span class="yr">(' + esc(it.year) + ")</span>" : "") + "</p>" +
    '<p class="tk-meta"><span class="tk-rate">' + rate + "</span>" + (it.year ? '<span class="tk-yr">' + esc(it.year) + "</span>" : "") +
    // The language, unless the yellow note on the poster already says it.
    (lang && !cap ? '<span class="tk-lang' + (it.dub || /bangla|bengali/i.test(it.lang || "") ? " bn" : "") + '">' + lang.replace(/<[^>]+>/g, "") + "</span>" : "") + "</p>" +
    '<p class="stat" hidden></p></div></div></a>';
}
// TRENDING (as on the big movie sites): titles the Admin marked, the most viewed ones and the
// first new uploads. The most viewed list comes with the view counts, so cards drawn earlier get it then.
const TREND_BADGE = '<span class="b-trend">TRENDING</span>';
const HOT = new Set();
// Views and "added" time under each card, from the Admin worker.
const fmtViews = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1000 ? (n / 1000).toFixed(n >= 1e4 ? 1 : 2).replace(/\.?0+$/, "") + "K" : String(n));
function ago(ms) {
  const d = Math.floor((Date.now() - ms) / 86400000);
  const say = (n, u) => n + " " + u + (n === 1 ? "" : "s") + " ago";
  if (d < 1) return "Today";
  if (d < 30) return say(d, "day");
  if (d < 365) return say(Math.floor(d / 30), "month");
  return say(Math.floor(d / 365), "year");
}
let statsTimer = 0;
function fillStats() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(async () => {
    const showV = webOpt("views"), showD = webOpt("dates");
    if (!showV && !showD) return;
    const st = await webStats();
    (st.hot || []).forEach((k) => HOT.add(k));
    if (HOT.size) document.querySelectorAll(".card[data-k]").forEach((a) => {
      if (!HOT.has(a.dataset.k) || a.querySelector(".b-trend")) return;
      const left = a.querySelector(".b-left");
      if (left) left.insertAdjacentHTML(left.querySelector(".b-pin") ? "beforeend" : "afterbegin", TREND_BADGE);
    });
    document.querySelectorAll(".card[data-k] .stat[hidden]").forEach((el) => {
      const k = el.closest(".card").dataset.k;
      const n = showV ? (st.views || {})[k] || 0 : 0;
      const at = showD ? (st.seen || {})[k] || 0 : 0;
      const parts = [];
      if (n > 0) parts.push('<span class="v">' + icon.eye + fmtViews(n) + "</span>");
      if (at > 0) parts.push("<span>" + ago(at) + "</span>");
      if (!parts.length) return;
      el.innerHTML = parts.join('<span class="dot">•</span>');
      el.hidden = false;
    });
  }, 120);
}
// IMDb rating on posters from other servers: asked for when a card comes into view (a few at a time).
const rateQueue = [];
let rateBusy = 0;
function rateNext() {
  while (rateBusy < 4 && rateQueue.length) {
    const el = rateQueue.shift();
    if (!el.isConnected) continue;
    rateBusy++;
    ratingFor({ name: el.dataset.rn, year: el.dataset.ry, kind: el.dataset.rk }).then((r) => {
      const left = el.querySelector(".tk-rate") || el.querySelector(".b-left");
      if (r && el.isConnected && left && !el.querySelector(".b-rate")) left.insertAdjacentHTML("beforeend", '<span class="b-rate">' + icon.star + esc(r) + "</span>");
    }).catch(() => {}).finally(() => { rateBusy--; rateNext(); });
  }
}
const rateSeen = "IntersectionObserver" in window ? new IntersectionObserver((list) => {
  list.forEach((e) => { if (e.isIntersecting) { rateSeen.unobserve(e.target); rateQueue.push(e.target); } });
  rateNext();
}, { rootMargin: "200px" }) : null;
function watchRatings() {
  if (!rateSeen) return;
  document.querySelectorAll(".card[data-rn]:not([data-rw])").forEach((el) => { el.dataset.rw = "1"; rateSeen.observe(el); });
}
// A card drawn before a better server answered gets that title's one name and poster afterwards.
let canonTimer = 0;
function fixCanon() {
  clearTimeout(canonTimer);
  canonTimer = setTimeout(() => {
    document.querySelectorAll(".card[data-c]").forEach((a) => {
      const c = canonNow(a.dataset.c);
      if (!c) return;
      const nm = a.querySelector(".name");
      if (nm && c.name && nm.firstChild && nm.firstChild.nodeType === 3 && nm.firstChild.nodeValue.trim() !== c.name) {
        nm.firstChild.nodeValue = c.name + (nm.querySelector(".yr") ? " " : "");
        a.setAttribute("aria-label", c.name);
        const ph = a.querySelector(".ph"); if (ph) ph.textContent = c.name;
      }
      const img = a.querySelector(".pic img");
      if (c.poster && img && img.dataset.o !== c.poster) { img.dataset.o = c.poster; img.src = thumb(c.poster, 360); }
      else if (c.poster && !img) { const pic = a.querySelector(".pic .ph"); if (pic) pic.insertAdjacentHTML("afterend", posterImg(c.poster, 360)); }
      // Another server's copy of this title has a rating: the poster shows it too.
      const left = a.querySelector(".tk-rate") || a.querySelector(".b-left");
      if (c.rating && Number(c.rating) > 0 && webOpt("rating") && left && !a.querySelector(".b-rate")) left.insertAdjacentHTML("beforeend", '<span class="b-rate">' + icon.star + esc(Number(c.rating).toFixed(1)) + "</span>");
    });
  }, 300);
}
new MutationObserver(() => { fillStats(); watchRatings(); fixCanon(); }).observe(view, { childList: true, subtree: true });
const skeletons = (n) => Array.from({ length: n }, () => '<div class="skel"></div>').join("");

function setNav(name) {
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === name));
}

// ---------- categories ----------
const isBangla = (it) => it.lang === "Bangla";
// Dubbed in Bangla (not films made in Bangla).
const isBanglaDub = (it) => (it.lang === "Bangla" && (it.dub || /\bdub/i.test(it.title || ""))) || /\b(bangla|bengali)\s+dub/i.test(it.title || "");
const CATS = {
  new: { title: "Latest Updates", sub: "The newest movies and series", s2: () => true, s4: "/home" },
  movies: { title: "Movies", sub: "All movies, new and old", s2: (it) => it.kind === "movie", s4: "/movies" },
  series: { title: "Series", sub: "Web series and TV shows", s2: (it) => it.kind === "series", s4: "/series" },
  anime: { title: "Anime", sub: "Popular anime", s2: (it) => it.kind === "anime", s4: "/anime" , rt: "/genres/animation" },
  bangla: { title: "Bangla & Dubbed", sub: "Bangla movies and everything dubbed in Bangla", s2: isBangla, s4: "/language/bengali" , rt: "/categories/bengali" },
  korean: { title: "Korean", sub: "Korean movies and dramas", s2: (it) => it.lang === "Korean", s4: "/category/korean" , rt: "/categories/korean" },
  hindi: { title: "Hindi", sub: "Bollywood and Hindi dubbed", s2: (it) => it.lang === "Hindi", s4: "/category/bollywood" , rt: "/categories/bollywood" },
  south: { title: "South Indian", sub: "Tamil, Telugu, Malayalam", s2: (it) => it.lang === "Tamil" || it.lang === "Telugu", s4: "/category/south-indian" , rt: "/categories/tamil" },
  dubbed: { title: "Bangla Dubbed", sub: "Every film and series dubbed in Bangla, from every server", s2: isBanglaDub, s4: "/language/bengali" },
  adult: { title: "18+", sub: "Only for adults (18 or older)", s2: () => false, s4: "/adult" },
  hollywood: { title: "Hollywood", sub: "English movies and series", s2: (it) => it.lang === "English", s4: "/category/hollywood" , rt: "/categories/hollywood" },
};

// One page of a category from both servers, one poster per title.
async function catPage(key, page, noS4) {
  const c = CATS[key];
  const s7cat = key === "new" ? "new" : key === "movies" ? "movies" : key === "series" ? "series" : "";
  const [a, b, d] = await Promise.all([s2List(page), noS4 ? { items: [] } : s4List(c.s4, page), s7cat ? s7List(s7cat, page) : { items: [] }]);
  const s2 = a.items.filter(c.s2);
  const s7 = d.items.filter((it) => !it.adult && (key !== "new" || c.s2(it)));
  const s4 = key === "dubbed" ? b.items.filter(isBanglaDub) : b.items;
  return { items: remember(merge(s2, s4, s7)), more: a.more || b.more || d.more, maxPage: a.maxPage || 0 };
}

// ---------- home ----------
// Category buttons under the hero (each with its own colour dot).
// Only what the tabs above do not already have (All, Movies, Series, Anime, Bangla, Live TV, My List).
const CHIPS = [
  ["#/c/hindi", "Hindi", "#ff8a3d"], ["#/c/hollywood", "Hollywood", "#6ea8ff"], ["#/c/south", "South Hindi", "#ff6b6b"],
  ["#/c/dubbed", "Bangla Dubbed", "#22c55e"], ["#/c/korean", "Korean", "#f472b6"], ["#/c/adult", "18+", "#e50914"],
];
function catChips() {
  return '<nav class="cats" aria-label="Categories">' + CHIPS.filter((c) => partOn("adult") || c[0] !== "#/c/adult").map(([href, label, color, kind]) =>
    '<a class="cat' + (kind ? " " + kind : "") + '" href="' + href + '" style="--c:' + color + '">' +
    (kind === "info" ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>' : "<i></i>") +
    esc(label) + "</a>").join("") + "</nav>";
}
async function home() {
  setNav("home");
  const notice = cfg.raw.announcement;
  view.innerHTML =
    catChips() +
    '<div id="rows"></div>';
  const rows = document.getElementById("rows");
  const plan = [];
  const cont = store.get("cd_cont", []);
  if (WEB_PLAY && sectionOn("continueWatching") && rowOn("cont") && cont.length) plan.push({ id: "cont", title: "Continue Watching", items: Promise.resolve(cont), more: "#/list" });
  // New uploads as a big grid, the Admin's pinned titles first.
  const pinned = (cfg.raw.pinned || []).filter((p) => p && p.title);
  const s2h = s2Home();
  const s4h = s4List("/home", 1).then((r) => r.items);
  const s7h = s7List("new", 1).then((r) => r.items.filter((x) => !x.adult)).catch(() => []);
  const fresh = Promise.all([s2h, s4h, s7h]).then(([a, b, c]) => { const l = merge(a, b, c); reportSeen(l); tellNew(l); return l; });
  // Pinned in Website Admin first, then the app's pinned titles.
  const pinP = (pinned.length ? pinnedItems(pinned) : Promise.resolve([])).then((l) => merge(sitePinned(), l)).catch(() => sitePinned());
  // Latest Updates fills in as each server answers (the fastest first), pinned titles on top.
  const got = { s2: null, s4: null, s7: null, pin: null };
  const newNow = () => merge(got.pin || [], got.s2 || [], got.s4 || [], got.s7 || []).slice(0, 12);
  const partial = [s2h.then((l) => (got.s2 = l)), s4h.then((l) => (got.s4 = l)), s7h.then((l) => (got.s7 = l)), pinP.then((l) => (got.pin = l))].map((p) => p.catch(() => null).then(newNow));
  plan.push({ id: "new", title: "Latest Updates", grid: true, items: Promise.all([pinP, fresh]).then(([p, l]) => merge(p, l).slice(0, 12)), partial, more: "#/c/new" });
  if (sectionOn("banglaLatest") && rowOn("bangla")) plan.push({ id: "bangla", title: "New Bangla & Dubbed", items: Promise.all([s2h, s2List(1), s2List(2), s4List("/language/bengali", 1)]).then(([h, a, b, c]) => merge(h.filter(isBangla), a.items.filter(isBangla), b.items.filter(isBangla), c.items)), more: "#/bangla" });
  // Cinedor 1 (MovieBox) sections, then Cinedor 3 (download-only) when the Admin turned it on.
  if (cfg.s3On && rowOn("bd")) plan.push({ id: "bd", title: "Download Only", items: s3List(1) });
  if (rowOn("s7") && srvOn("s7")) plan.push({ id: "s7", title: "New Releases", items: s7List("new", 1).then((r) => r.items.filter((x) => !x.adult).slice(0, 24)) });
  for (const k of ["dubbed", "series", "anime", "korean", "hindi", "south", "hollywood"]) {
    if (!rowOn(k)) continue;
    plan.push({ id: k, title: CATS[k].title, items: catPageN(k, 1).then((r) => r.items.slice(0, 24)), more: k === "series" || k === "anime" ? "#/" + k : "#/c/" + k });
  }
  const trending = siteTrending();
  if (siteMode() !== "all") {
    // Website Admin: Home shows only the titles added there. The lists above still load, so new
    // titles keep coming in to Website Admin → Posters.
    const pins = sitePinned(), live = siteLive();
    plan.length = 0;
    if (pins.length) plan.push({ id: "pins", title: "Pinned", items: Promise.resolve(pins) });
    if (trending.length) plan.push({ id: "trend", title: "Trending Now", items: Promise.resolve(trending) });
    plan.push({ id: "new", title: "Latest Updates", grid: true, items: Promise.resolve(live.slice(0, 24)), more: live.length > 24 ? "#/added" : "" });
  } else if (trending.length) plan.splice(plan.findIndex((r) => r.id === "new") + 1, 0, { id: "trend", title: "Trending Now", items: Promise.resolve(trending) });
  rows.innerHTML = plan.map((r) =>
    '<section class="row" id="row-' + r.id + '"><div class="row-head"><h3>' + esc(r.title) + "</h3>" + (r.id === "new" ? '<span class="count" id="newCount" hidden></span>' : "") +
    (r.more ? '<a href="' + r.more + '">VIEW ALL' + icon.right + "</a>" : "") +
    '</div><div class="' + (r.grid ? "grid big" : "strip") + '">' + skeletons(r.grid ? 6 : 8) + "</div></section>").join("");
  // Explore at the bottom: pages, collections, categories, genres and languages.
  if (rowOn("explore") && siteMode() !== "site") {
    document.querySelectorAll("#explore").forEach((el) => el.remove());
    rows.insertAdjacentHTML("afterend", exploreHTML(""));
    const ex = document.getElementById("explore");
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fillWorlds(); } }, { rootMargin: "400px" });
    io.observe(ex);
    route.cleanup = () => io.disconnect();
  }
  // Each row shows what it had last visit at once (saved in this browser), then the fresh list.
  const saved = store.get("cd_home", {});
  const keep = {};
  const fill = (r, items, final) => {
    items = (items || []).filter((x) => !x.adult).map((x) => siteShow(x)).filter(Boolean);
    const sec = document.getElementById("row-" + r.id);
    if (!sec) return;
    if (!items.length) { if (final && !sec.dataset.filled) sec.remove(); return; }
    remember(items);
    sec.dataset.filled = "1";
    // The first posters on the page load straight away; the rest when scrolled to.
    eagerLeft = r.id === "new" ? 6 : 0;
    const nT = r.id === "new" ? Number(((site.c || {}).trend || {}).newest ?? 4) : 0;
    if (nT > 0) items = items.map((it, i) => (i < nT ? { ...it, _tr: 1 } : it));
    sec.querySelector(".strip, .grid").innerHTML = items.slice(0, 24).map((it) =>
      card(it, r.id === "cont" && it.pct ? '<span class="bar"><i style="width:' + Math.round(it.pct * 100) + '%"></i></span>' : "")).join("");
    if (final && r.id !== "cont") { keep[r.id] = items.slice(0, 24).map(slim); store.set("cd_home", { ...store.get("cd_home", {}), ...keep }); }
  };
  for (const r of plan) {
    if (r.titleFrom) r.titleFrom.then((t) => { const h = document.querySelector("#row-" + r.id + " h3"); if (h && t) h.textContent = t; });
    let done = false;
    if (saved[r.id] && saved[r.id].length) fill(r, saved[r.id], false);
    (r.partial || []).forEach((p) => p.then((items) => { if (!done && items.length) fill(r, items, false); }));
    r.items.then((items) => { done = true; fill(r, items, true); }).catch(() => { done = true; });
  }
  // Titles on the site: the biggest server's own count (the others share most of their titles with it),
  // so the number is never more than what is really there.
  s2List(1).then((r) => r.total || 0).catch(() => 0).then((n) => {
    const el = document.getElementById("newCount");
    const pg = document.getElementById("exPages");
    if (pg && n > 0) pg.textContent = Math.max(2, Math.ceil(n / 24)).toLocaleString("en-US");
    if (el && n > 100) { el.textContent = (n >= 1e5 ? Math.floor(n / 1000) * 1000 : Math.floor(n / 100) * 100).toLocaleString("en-US") + "+ titles"; el.hidden = false; }
  });
  // (No sliding poster banner on top: the user asked for none.)
  clearInterval(heroTimer);
  if (notice && notice.enabled && notice.message && store.get("cd_seen_notice", "") !== notice.id) showNotice(notice);
  const pa = (site.c.popups && site.c.popups.app) || {};
  if (!site.c.saved || pa.on !== false) setTimeout(() => { if (document.getElementById("rows")) appPopup(); }, (site.c.saved ? pa.delaySec || 0 : 5) * 1000);
}

async function pinnedItems(pins) {
  const found = await Promise.all(pins.slice(0, 12).map(async (p) => {
    const hits = await searchAll(cleanName(p.title));
    const hit = hits[0];
    if (!hit) return null;
    return { ...hit, poster: p.poster || hit.poster, caption: p.caption || "" };
  }));
  return found.filter(Boolean);
}

function showNotice(n) {
  const el = document.getElementById("notice");
  const link = /^https?:\/\//.test(n.link || "") ? ' <a class="btn red" style="height:34px;margin-top:8px" href="' + esc(n.link) + '" target="_blank" rel="noopener">' + esc(n.linkText || "Open") + "</a>" : "";
  el.innerHTML = "<b>" + esc(n.title || "") + "</b>" + esc(n.message) +
    ' <button class="btn" style="height:34px;margin-top:8px" type="button">' + esc(n.buttonText || "OK") + "</button>" + link;
  el.hidden = false;
  el.querySelector("button").onclick = () => { el.hidden = true; store.set("cd_seen_notice", n.id || "x"); };
}

// ---------- "Get the app" popup ----------
// Shown on Home a few seconds after the page opens, at most once in two days. Two phone frames
// on top show real posters from the site.
function appPopup() {
  const pa = (site.c.saved && site.c.popups && site.c.popups.app) || {};
  const days = pa.everyDays == null ? 2 : pa.everyDays;
  if (document.getElementById("appPop") || Date.now() - store.get("cd_apppop", 0) < days * 864e5) return;
  const released = Date.now() >= releaseAt();
  s2Home().then((list) => {
    const ps = list.filter((x) => x.poster && !x.adult).slice(0, 7);
    if (ps.length < 3 || !document.getElementById("rows") || document.getElementById("appPop")) return;
    store.set("cd_apppop", Date.now());
    const img = (it, w) => '<img src="' + esc(thumb(it.poster, w)) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">';
    const feats = [
      [icon.tv, "Live TV channels, one tap away"],
      [icon.bolt, "Every quality up to 4K · Bangla, Hindi, English audio"],
      [icon.down, "Download movies and episodes, watch offline"],
      [icon.play, "Every Cinedor server in one place"],
    ];
    const el = document.createElement("div");
    el.id = "appPop";
    el.className = "app-pop";
    el.innerHTML = '<div class="ap-card" role="dialog" aria-modal="true" aria-label="Get the Cinedor app">' +
      '<button class="ap-x" type="button" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '<div class="ap-top">' +
        '<div class="ap-phone back"><div class="ap-bar"><img src="/assets/logo.png" alt=""><b>Cinedor</b></div><div class="ap-grid">' + ps.slice(3, 7).map((it) => img(it, 160)).join("") + "</div></div>" +
        '<div class="ap-phone front"><div class="ap-bar"><img src="/assets/logo.png" alt=""><b>Cinedor</b></div><div class="ap-hero">' + img(ps[0], 360) +
          '<div class="ap-hero-t"><b>' + esc(ps[0].name) + "</b><span>" + icon.play + " Watch Now</span></div></div>" +
          '<div class="ap-row">' + ps.slice(1, 3).map((it) => img(it, 160)).join("") + "</div></div>" +
        '<span class="ap-live"><i></i>Live TV inside</span>' +
      "</div>" +
      '<div class="ap-body"><p class="ap-kicker">THE CINEDOR APP</p>' +
      (pa.title ? "<h2>" + esc(pa.title) + "</h2>" : "<h2>Everything you watch here, <em>better</em> in the app.</h2>") +
      "<p class=\"ap-sub\">" + esc(pa.text || "Faster and smoother on your phone, and free.") + "</p>" +
      '<ul class="ap-list">' + feats.map((f) => '<li><span class="ic">' + f[0] + "</span>" + esc(f[1]) + "</li>").join("") + "</ul>" +
      '<div class="ap-actions">' + (released
        ? '<a class="btn red ap-go" href="' + phoneApk() + '">' + icon.down + " Get the free app</a>"
        : '<a class="btn red ap-go" href="#/app">' + icon.phone + " See the release time</a>") +
      '<button class="ap-later" type="button">Not now</button></div>' +
      '<p class="ap-foot"><b>Free</b> · No signup · No Play Store needed</p></div></div>';
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("on"));
    const close = () => { el.classList.remove("on"); setTimeout(() => el.remove(), 250); document.removeEventListener("keydown", esc1); };
    const esc1 = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc1);
    el.querySelector(".ap-x").onclick = close;
    el.querySelector(".ap-later").onclick = close;
    el.querySelector(".ap-go").addEventListener("click", () => setTimeout(close, 300));
    el.addEventListener("click", (e) => { if (e.target === el) close(); });
  }).catch(() => {});
}

let heroTimer = 0;
function hero(list) {
  const el = document.getElementById("hero");
  if (!el) return;
  if (!list.length) { el.remove(); return; }
  remember(list);
  el.innerHTML = list.map((it, i) =>
    '<div class="slide' + (i ? "" : " on") + '"><div class="bg" style="background-image:url(\'' + esc(thumb(it.poster, 240)) + '\')"></div><div class="shade"></div>' +
    '<img class="poster" src="' + esc(thumb(it.poster, 720)) + '" alt=""' + (i ? ' loading="lazy"' : ' fetchpriority="high"') + ' referrerpolicy="no-referrer" onerror="' + IMG_FALLBACK + '">' +
    '<div class="copy"><span class="tag">' + icon.star + " " + (i === 0 ? "Today’s Pick" : "New") + "</span>" +
    "<h2>" + esc(it.name) + "</h2><p>" + esc([it.year, it.dub ? (langBn(it.lang) + " Dubbed").trim() : langBn(it.lang), kindLabel[it.kind]].filter(Boolean).join(" · ")) + "</p>" +
    '<div class="actions"><a class="btn red" href="' + titleHref(it) + '">' + icon.play + ' Watch Now</a>' +
    '<button class="btn glass" type="button" data-add="' + i + '">' + icon.plus + " My List</button></div></div></div>").join("") +
    '<div class="dots">' + list.map((_, i) => '<button type="button" aria-label="Slide ' + (i + 1) + '"' + (i ? "" : ' class="on"') + "></button>").join("") + "</div>" +
    '<button class="hero-arrow prev" type="button" aria-label="Previous">' + '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>' +
    '<button class="hero-arrow next" type="button" aria-label="Next">' + icon.right + "</button>";
  let at = 0;
  const go = (n) => {
    const s = el.querySelectorAll(".slide"), d = el.querySelectorAll(".dots button");
    s[at].classList.remove("on"); d[at].classList.remove("on");
    at = (n + list.length) % list.length;
    s[at].classList.add("on"); d[at].classList.add("on");
  };
  el.querySelectorAll(".dots button").forEach((b, i) => (b.onclick = () => { go(i); restart(); }));
  el.querySelector(".hero-arrow.prev").onclick = () => { go(at - 1); restart(); };
  el.querySelector(".hero-arrow.next").onclick = () => { go(at + 1); restart(); };
  // Swipe left / right on phones.
  let x0 = null;
  el.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 40) { go(at + (dx < 0 ? 1 : -1)); restart(); }
  }, { passive: true });
  el.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => toggleList(list[Number(b.dataset.add)])));
  const restart = () => { clearInterval(heroTimer); heroTimer = setInterval(() => document.getElementById("hero") ? go(at + 1) : clearInterval(heroTimer), 6000); };
  restart();
}

// ---------- every title in its own category ----------
// Newest first on every page (titles of one year keep the order the servers gave).
const byNewest = (list) => list.map((it, i) => [it, i]).sort((a, b) => (Number(b[0].year) || 0) - (Number(a[0].year) || 0) || a[1] - b[1]).map((x) => x[0]);
const nameKey = (it) => keyOf(cleanName(String(it.name || it.title || "").replace(/\bS(?:eason)?\s?\d{1,2}\b/gi, "")));
// Titles the servers file as anime (Cinedor 1 anime, Cinedor 4 anime): they stay out of Series and Movies.
let animeSet = null;
function animeKeys() {
  if (animeSet) return animeSet;
  const lists = [1, 2, 3, 4].map((n) => s4List("/anime", n).then((r) => onlyAnime(r.items)).catch(() => []));
  animeSet = Promise.race([Promise.all(lists), new Promise((ok) => setTimeout(() => ok([]), 8000))])
    .then((ls) => new Set([].concat(...ls).map(nameKey)));
  return animeSet;
}
// A Cinedor 4 list of another category, to keep its titles out of this one (Hollywood films in
// Hindi dub are filed under Bollywood there, Indian films under Hollywood...).
const otherCats = { hindi: ["/category/hollywood", "/category/korean"], hollywood: ["/category/bollywood", "/category/south-indian", "/category/korean"], south: ["/category/hollywood", "/category/korean"], korean: ["/category/bollywood", "/category/hollywood"] };
const otherSets = {};
function otherKeys(key) {
  const paths = otherCats[key];
  if (!paths) return Promise.resolve(new Set());
  if (otherSets[key]) return otherSets[key];
  const lists = [].concat(...paths.map((p) => [1, 2, 3].map((n) => s4List(p, n).then((r) => r.items).catch(() => []))));
  otherSets[key] = Promise.race([Promise.all(lists), new Promise((ok) => setTimeout(() => ok([]), 8000))])
    .then((ls) => new Set([].concat(...ls).map(nameKey)));
  return otherSets[key];
}

// ---------- browse (numbered pages) ----------
// One page here is a few pages of the Cinedor 2 list (fewer titles per list page in small
// categories), so every page is about equally full. The page number is kept in the address.
const SPAN = { dubbed: 6, new: 1, movies: 1, series: 3, anime: 6, bangla: 6, korean: 6, hindi: 3, south: 6, hollywood: 3 };
let lastMax = store.get("cd_maxpage", 650);
// One page here: a page of the embed server's own category list (16 titles, real page count),
// or for Latest / Movies / Series a page of the Cinedor 2 list.
// Cinedor 3 (BDHD, download-only) in every category: its titles that fit, by their names
// (the site's own search finds the language ones: "hindi", "korean", "bangla dubbed"…).
const S3_CAT = {
  new: ["", () => true], movies: ["", (it) => it.kind === "movie"], series: ["", (it) => it.kind === "series"],
  bangla: ["bangla", (it) => isBangla(it) || /\b(bangla|bengali)\b/i.test(it.title)], dubbed: ["bangla dubbed", isBanglaDub],
  hindi: ["hindi", (it) => it.lang === "Hindi" || /\bhindi\b/i.test(it.title)], korean: ["korean", (it) => it.lang === "Korean" || /\bkorean\b/i.test(it.title)],
  south: ["tamil", (it) => /\b(tamil|telugu|malayalam|kannada)\b/i.test(it.title) || it.lang === "Tamil" || it.lang === "Telugu"],
  hollywood: ["english", (it) => it.lang === "English" || /\benglish\b/i.test(it.title)],
};
async function s3For(key, n) {
  const m = S3_CAT[key];
  if (!m || !cfg.s3On || !srvOn("s3")) return [];
  const list = await within(s3List(n, m[0] ? "&search=" + enc(m[0]) : ""), 15000).catch(() => null);
  return (list || []).filter((it) => !it.adult && m[1](it));
}
async function catPageN(key, n, onPart) {
  const s3 = s3For(key, n);
  let last = null;
  const part = onPart ? (items, total, fin) => { last = [items, total]; onPart(items, total, false); } : null;
  const r = await catPageN0(key, n, part);
  const extra = await s3;
  const items = extra.length ? merge(r.items, extra) : r.items;
  extra.forEach((it) => known.set(it.src + ":" + it.path, it));
  if (onPart) onPart(items, (last && last[1]) || r.total, true);
  return { ...r, items };
}
async function catPageN0(key, n, onPart) {
  const c = CATS[key];
  if (key === "adult") {
    const r = await adultList(n);
    r.items.forEach((it) => known.set(it.src + ":" + it.path, it));
    const total = Math.max(store.get("cd_adultpages", 1), n + (r.more ? 1 : 0));
    if (total > store.get("cd_adultpages", 1)) store.set("cd_adultpages", total);
    if (onPart) onPart(r.items, total, true);
    return { items: r.items, total };
  }
  // Anime: MovieBox's anime series (most watched first) and anime films (newest), then the embed server's.
  if (key === "anime") {
    // Cinedor 2's anime too (a few of its list pages per page here): every server the app has.
    const k = SPAN.anime;
    const s2 = Promise.all(Array.from({ length: k }, (_, i) => catPage("anime", (n - 1) * k + i + 1, true).catch(() => ({ items: [] }))))
      .then((rs) => rs.flatMap((x) => x.items));
    // (The embed server's "animation" list is left out: it mixes anime with cartoons and Pixar films.)
    const m = await s4List(c.s4, n).then(async (r) => ({ ...r, items: await onlyAnime(r.items) }));
    const first = merge(m.items);
    let total = Math.max(store.get("cd_animepages", 1), n + (m.more ? 1 : 0));
    if (total > store.get("cd_animepages", 1)) store.set("cd_animepages", total);
    if (onPart && first.length) onPart(first.map((it) => ({ ...it, kind: "anime" })), total, false);
    const items = merge(first, await onlyAnime(await s2)).map((it) => ({ ...it, kind: "anime" }));
    items.forEach((it) => known.set(it.src + ":" + it.path, it));
    if (onPart) onPart(items, total, true);
    if (items.length) return { items, total };
  }
  const [r0, m0] = c.rt ? await Promise.all([rtList(c.rt, n), s4List(c.s4, n)]) : [null, null];
  // The embed server is down or empty: the Cinedor 2 list instead.
  if (r0 && (r0.items.length || m0.items.length)) {
    const away = await otherKeys(key);
    const r = { ...r0, items: byNewest(merge(r0.items, m0.items).filter((it) => !away.has(nameKey(it)))) };
    r.items.forEach((it) => known.set(it.src + ":" + it.path, it));
    const total = Math.max(1, r.pages || store.get("cd_rtpages:" + key, 1));
    if (r.pages) store.set("cd_rtpages:" + key, r.pages);
    if (onPart) onPart(r.items, total, true);
    return { items: r.items, total };
  }
  const k = SPAN[key] || 1;
  const pages = Array.from({ length: k }, (_, i) => (n - 1) * k + i + 1);
  const all = [];
  let max = 0;
  // Series and Movies: no anime (it has its own page), no shows among the movies; newest first.
  const an = key === "movies" || key === "series" ? await animeKeys() : null;
  const tidy = (list) => (an ? byNewest(list.filter((it) => it.kind !== "anime" && !an.has(nameKey(it)) && (key === "series" ? it.kind === "series" : it.kind === "movie"))) : list);
  for (let i = 0; i < pages.length; i += 6) {
    const rs = await Promise.all(pages.slice(i, i + 6).map((p) => catPage(key, p).catch(() => ({ items: [] }))));
    rs.forEach((r) => { max = Math.max(max, r.maxPage || 0); all.push(...r.items); });
    if (onPart) onPart(tidy(merge(all)), Math.max(1, Math.ceil((max || lastMax) / k)), i + 6 >= pages.length);
  }
  if (max) { lastMax = max; store.set("cd_maxpage", max); }
  return { items: tidy(merge(all)), total: Math.max(1, Math.ceil((max || lastMax) / k)) };
}
const catHref = (k) => (["movies", "series", "anime", "bangla"].includes(k) ? "#/" + k : "#/c/" + k);
function pageList(n, total) {
  const set = new Set([1, total, n - 1, n, n + 1]);
  if (n <= 3) [2, 3, 4].forEach((x) => set.add(x));
  if (n >= total - 2) [total - 3, total - 2, total - 1].forEach((x) => set.add(x));
  const nums = [...set].filter((x) => x >= 1 && x <= total).sort((a, b) => a - b);
  const out = [];
  nums.forEach((x, i) => { if (i && x - nums[i - 1] > 1) out.push(0); out.push(x); });
  return out;
}
function pager(key, n, total) {
  const href = (x) => catHref(key) + "?p=" + x;
  const arrow = (x, ok, label, path) => ok
    ? '<a class="pg-btn arrow" href="' + href(x) + '" aria-label="' + label + '"><svg viewBox="0 0 24 24"><path d="' + path + '"/></svg></a>'
    : '<span class="pg-btn arrow off" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="' + path + '"/></svg></span>';
  return '<nav class="pager" aria-label="Pages"><div class="pg-row">' +
    arrow(n - 1, n > 1, "Previous page", "m15 6-6 6 6 6") +
    pageList(n, total).map((x) => (x ? '<a class="pg-btn' + (x === n ? " on" : "") + '" href="' + href(x) + '"' + (x === n ? ' aria-current="page"' : "") + ">" + x + "</a>" : '<span class="pg-gap">…</span>')).join("") +
    arrow(n + 1, n < total, "Next page", "m9 6 6 6-6 6") +
    '</div><form class="pg-go" id="pgGo"><div class="pg-now">Page <b>' + n + "</b> of " + total + '</div><div class="pg-field">' +
    '<input type="number" inputmode="numeric" min="1" max="' + total + '" placeholder="Page 1 – ' + total + '" aria-label="Page number"><button type="submit">Go<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button></div>' +
    '<p class="pg-hint">Tap a number above, or type a page number and press Go.</p></form></nav>';
}
function browse(key, nav, pageNo) {
  const c = CATS[key];
  if (!c || (key === "adult" && !partOn("adult"))) return notFound();
  if (key === "adult" && !ageOk()) return ageGate(() => browse(key, nav, pageNo));
  setNav(nav || key);
  const n = Math.max(1, Math.floor(Number(pageNo) || 1));
  document.getElementById("pageBack").hidden = true;
  view.innerHTML = '<section class="cat-hero"><button class="ch-back" id="chBack" type="button" aria-label="Back"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>' +
    '<div class="ch-text"><h1>' + esc(c.title) + '</h1><p>' + esc(c.sub) + '</p><span class="ch-live"><i></i>Updated today' + (n > 1 ? " · page " + n : "") + '</span></div>' +
    '<div class="ch-stack" id="chStack" aria-hidden="true"></div></section><div class="pills cat-pills" id="catPills"></div>' +
    '<div class="grid" id="grid">' + skeletons(24) + '</div><div id="pagerBox"></div>';
  document.getElementById("chBack").onclick = () => document.getElementById("backBtn").click();
  let stacked = false;
  document.getElementById("catPills").innerHTML = Object.entries(CATS).map(([k, v]) =>
    '<a class="pill' + (k === key ? " on" : "") + '" href="' + catHref(k) + '">' + esc(v.title) + "</a>").join("");
  const pillRow = document.getElementById("catPills"), onPill = pillRow.querySelector(".pill.on");
  if (onPill) pillRow.scrollLeft = onPill.offsetLeft - pillRow.offsetLeft - (pillRow.clientWidth - onPill.offsetWidth) / 2;
  const grid = document.getElementById("grid");
  const token = route.token;
  let shown = -1;
  const draw = (items, total, last) => {
    if (token !== route.token) return;
    // The last answer always redraws, so no empty grey boxes stay behind.
    if (!stacked) {
      const ps = items.filter((it) => it.poster).slice(0, 3);
      if (ps.length === 3) {
        stacked = true;
        document.getElementById("chStack").innerHTML = [ps[1], ps[2], ps[0]].map((it) => '<img src="' + esc(thumb(it.poster, 240)) + '" alt="" loading="eager" onerror="this.remove()">').join("");
      }
    }
    if (items.length !== shown || (last && grid.querySelector(".skel"))) { grid.innerHTML = items.map((it) => card(it)).join("") + (last ? "" : skeletons(Math.max(0, 6 - (items.length % 6)))); shown = items.length; }
    if (last && !items.length) grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Nothing on this page</b>Try the next page, or another one.</div>';
    const box = document.getElementById("pagerBox");
    if (box.dataset.total === String(total)) return;
    box.dataset.total = String(total);
    total = Math.max(total, n);
    box.innerHTML = pager(key, n, total);
    const form = document.getElementById("pgGo");
    form.onsubmit = (e) => {
      e.preventDefault();
      const v = Math.floor(Number(form.querySelector("input").value));
      if (!v) { form.querySelector("input").focus(); return; }
      location.hash = catHref(key) + "?p=" + Math.min(total, Math.max(1, v));
    };
  };
  catPageN(key, n, draw);
  // A server that never answers: the grey boxes go after 25 seconds all the same.
  setTimeout(() => { if (token === route.token) grid.querySelectorAll(".skel").forEach((x) => x.remove()); }, 25000);
}

// ---------- 18+ ----------
const ageOk = () => store.get("cd_18", false) === true;
function ageGate(onYes) {
  view.innerHTML = '<div class="age-gate"><span class="age-badge">18+</span><h2>Adults only</h2>' +
    "<p>This part has films and series made for adults. Please confirm that you are 18 years old or older.</p>" +
    '<div class="actions"><button class="btn red" id="ageYes" type="button">I am 18 or older</button><button class="btn glass" id="ageNo" type="button">Go back</button></div></div>';
  document.getElementById("ageYes").onclick = () => { store.set("cd_18", true); onYes(); };
  document.getElementById("ageNo").onclick = () => (history.length > 1 ? history.back() : (location.hash = "#/"));
}

// ---------- search ----------
function search(q) {
  setNav("search");
  view.innerHTML = '<div class="page-head"><h1>Search</h1></div>' +
    '<form class="find" id="bigFind" style="display:flex;width:100%;height:50px;margin:12px 0 6px"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
    '<input id="bigInput" type="search" placeholder="Type a movie, series or anime name" value="' + esc(q) + '" aria-label="Search"></form>' +
    '<div id="results"></div>';
  const input = document.getElementById("bigInput");
  document.getElementById("bigFind").onsubmit = (e) => { e.preventDefault(); location.hash = "#/search?q=" + enc(input.value.trim()); };
  let t = 0;
  input.oninput = () => {
    const v = input.value.trim();
    // One letter: the posters below narrow at once; two or more: a real search a moment later.
    if (v.length < 2) { clearTimeout(t); history.replaceState(null, "", "#/search?q=" + enc(v)); run(v); return; }
    clearTimeout(t); t = setTimeout(() => history.replaceState(null, "", "#/search?q=" + enc(input.value.trim())) || run(input.value.trim()), 300);
  };
  const results = document.getElementById("results");
  // Posters shown before anything is typed: the newest uploads and what is popular now.
  const starters = s2Home().catch(() => [])
    .then((a) => remember(merge(a).filter((x) => x.poster && !x.adult)).slice(0, 60));
  const run = async (text) => {
    if (text.length < 2) {
      const recent = store.get("cd_recent", []);
      const token0 = route.token;
      results.innerHTML = (recent.length && !text ? '<div class="row"><div class="row-head"><h3>Recent searches</h3></div><div class="chips">' +
        recent.map((r) => '<a class="chip" href="#/search?q=' + enc(r) + '">' + esc(r) + "</a>").join("") + "</div></div>" : "") +
        '<div class="row-head" style="margin-top:14px"><h3>' + (text ? "Starts with “" + esc(text.toUpperCase()) + "”" : "Popular right now") + '</h3></div><div class="grid" id="startGrid">' + skeletons(12) + "</div>";
      const list = await starters;
      const g = document.getElementById("startGrid");
      if (token0 !== route.token || !g || input.value.trim() !== text) return;
      const shown = text ? list.filter((it) => String(it.name || "").toLowerCase().startsWith(text.toLowerCase())) : list;
      g.outerHTML = shown.length ? '<div class="grid" id="startGrid">' + shown.map((it) => card(it)).join("") + "</div>"
        : '<div class="empty" id="startGrid"><b>Keep typing…</b>Type one more letter to search every server.</div>';
      return;
    }
    results.innerHTML = '<div class="grid" style="margin-top:16px">' + skeletons(12) + "</div>";
    const token = route.token;
    // The exact name first, then names that start with it, then the rest.
    const want = keyOf(text);
    const rank = (it) => { const k = keyOf(it.name || ""); return k === want ? 0 : k.startsWith(want) ? 1 : k.includes(want) ? 2 : 3; };
    const items = remember((await searchAll(text)).map((it, i) => [it, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]));
    if (token !== route.token || input.value.trim() !== text) return;
    store.set("cd_recent", [text].concat(store.get("cd_recent", []).filter((r) => r !== text)).slice(0, 10));
    results.innerHTML = items.length
      ? '<p class="note" style="margin:14px 0">' + items.length + ' results</p><div class="grid">' + items.map((it) => card(it)).join("") + "</div>"
      : '<div class="empty"><b>"' + esc(text) + '" not found</b>Try another spelling, or type it in English.</div>';
  };
  run(q);
  if (!q) input.focus();
}

// ---------- my list ----------
function myList() { return store.get("cd_list", []); }
function inList(it) { return myList().some((x) => itemKey(x) === itemKey(it)); }
function slim(it) { return { src: it.src, id: it.id, path: it.path, title: it.title, name: it.name, year: it.year, poster: it.poster, kind: it.kind, lang: it.lang, dub: it.dub }; }
function toggleList(it) {
  const had = inList(it);
  const list = myList().filter((x) => itemKey(x) !== itemKey(it));
  if (!had) list.unshift(slim(it));
  store.set("cd_list", list.slice(0, 300));
  toast(had ? "Removed from your list" : "Added to My List");
  return !had;
}
function listPage() {
  setNav("list");
  const list = remember(myList());
  const cont = remember(store.get("cd_cont", []));
  view.innerHTML = '<div class="page-head"><h1>My List</h1><p>Saved in this browser.</p></div>' +
    (cont.length ? '<section class="row"><div class="row-head"><h3>Continue Watching</h3></div><div class="strip">' +
      cont.map((it) => card(it, it.pct ? '<span class="bar"><i style="width:' + Math.round(it.pct * 100) + '%"></i></span>' : "")).join("") + "</div></section>" : "") +
    '<section class="row"><div class="row-head"><h3>saved</h3></div>' +
    (list.length ? '<div class="grid">' + list.map((it) => card(it)).join("") + "</div>"
      : '<div class="empty"><b>Your list is empty</b>Tap "My List" on any title to add it here.</div>') + "</section>";
}

// ---------- every title added in Website Admin ----------
function addedPage(pageNo) {
  setNav("home");
  const all = siteLive().filter((x) => !x.adult);
  const per = 36, pages = Math.max(1, Math.ceil(all.length / per));
  const n = Math.min(pages, Math.max(1, Math.floor(Number(pageNo) || 1)));
  view.innerHTML = '<div class="page-head"><h1>Latest Updates</h1><p>' + all.length + " titles</p></div>" +
    '<div class="grid">' + all.slice((n - 1) * per, n * per).map((it) => card(it)).join("") + "</div>" +
    (pages > 1 ? '<div class="actions" style="justify-content:center;margin:22px 0">' +
      (n > 1 ? '<a class="btn glass" href="#/added?p=' + (n - 1) + '">‹ Previous</a>' : "") + '<span class="tag">' + n + " / " + pages + "</span>" +
      (n < pages ? '<a class="btn glass" href="#/added?p=' + (n + 1) + '">Next ›</a>' : "") + "</div>" : "");
}

// ---------- title page ----------
function appLink(it) {
  const id = it.src === "s4" ? "s3:" + it.path : it.src === "s3" ? "s4:" + it.id : it.src === "s1" ? it.id : it.path;
  const app = { s1: "moviebox", s2: "movielinkbd", s3: "bdhd", s4: "movienest" }[it.src] || "movielinkbd";
  const q = "id=" + enc(id) + "&t=" + enc(it.title || it.name) + "&p=" + enc(it.poster || "") +
    "&type=" + (it.kind === "movie" ? "movie" : it.kind === "anime" ? "anime" : "tv") + "&src=" + app + "&path=" + enc(it.path);
  return "intent://item?" + q + "#Intent;scheme=cinedor;package=" + PKG + ";S.browser_fallback_url=" + enc(location.origin + "/#/app") + ";end";
}

// Which audio the video on the website has: dubbed (and in what) or the original language.
function audioLine(it) {
  const lang = langBn(it.lang) || "";
  const chip = (t, red) => '<span class="a-chip' + (red ? " dub" : "") + '">' + esc(t) + "</span>";
  if (it.dub) return chip((lang || "Dubbed") + " Dub", true) + '<span class="note">This video is dubbed' + (lang ? " in " + esc(lang) : "") + ".</span>";
  return lang ? chip(lang) + '<span class="note">This video plays in ' + esc(lang) + ".</span>" : chip("Original Audio") + '<span class="note">This video plays in its original language.</span>';
}

// "Tokyo Revengers S04" + episode 1 reads "Tokyo Revengers · S4 E1" (the name's own season wins).
function epTitle(it, series, se, ep) {
  if (!series) return it.name;
  const m = String(it.name).match(/\s*\b(?:S|Season\s*)0*(\d{1,2})\b.*$/i);
  const base = m ? it.name.slice(0, m.index).trim() || it.name : it.name;
  return base + " · S" + (m ? Number(m[1]) : se || 1) + " E" + ep;
}
// While watching, the player takes the poster's place at the top: one picture, not two.
function watchMode() {
  const st = view.querySelector(".detail .story");
  if (st && !st.dataset.tap) { st.dataset.tap = "1"; st.onclick = () => st.classList.toggle("open"); }
  const watch = document.getElementById("watchBox");
  const art = view.querySelector("article.detail");
  if (!watch || !art) return;
  if (!view.classList.contains("watching")) {
    view.classList.add("watching");
    art.before(watch);
  }
  requestAnimationFrame(() => watch.scrollIntoView({ behavior: "smooth", block: "start" }));
}
// A server that does not answer must not keep the page loading: give up on it after a while.
const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), ms))]);
async function titlePage(src, path) {
  setNav("");
  const base = known.get(src + ":" + path) || store.get("cd_list", []).concat(store.get("cd_cont", [])).find((x) => x.src === src && x.path === path);
  // Shown at once from what the poster already had (name, poster, year); the videos fill in after.
  const quick = base ? siteShow(canon(base)) : null;
  view.innerHTML = quick
    ? '<article class="detail quick"><div class="bg" style="background-image:url(\'' + esc(thumb(quick.poster || "", 240)) + '\')"></div><div class="detail-in">' +
      (quick.poster ? '<img class="poster" src="' + esc(thumb(quick.poster, 520)) + '" alt="" referrerpolicy="no-referrer" onerror="this.classList.add(\'gone\')">' : '<div class="poster"></div>') +
      '<div><span class="tag">' + esc(quick.kind === "movie" ? "Movie" : kindLabel[quick.kind] || "Title") + "</span><h1>" + esc(quick.name) + "</h1>" +
      '<div class="meta">' + [quick.year, quick.dub ? (langBn(quick.lang) + " Dubbed").trim() : langBn(quick.lang)].filter(Boolean).map((m) => '<span class="tag">' + esc(m) + "</span>").join("") + "</div>" +
      '<div class="actions"><button class="btn red" id="quickPlay" type="button">' + icon.play + " Watch Now</button></div></div></div></article>"
    : '<div class="detail"><div class="detail-in"><div class="skel"></div><div><div class="spin" style="margin:60px auto"></div></div></div></div>';
  const token = route.token;
  // Watch Now is there at once. Tapped before the servers answer: it waits, then plays by itself.
  let wantPlay = false;
  const qp = document.getElementById("quickPlay");
  if (qp) qp.onclick = () => {
    wantPlay = true;
    qp.disabled = true;
    qp.classList.add("loading-btn");
    qp.innerHTML = '<span class="spin sm"></span> Loading…';
  };
  let it = base, d = null, api = null, rtDirect = null;
  // Everything comes from the Cinedor API: the story, the episodes, the player and the download page.
  // No real video address ever reaches this page.
  const ask = it || { src, id: path, path, title: "", name: "", year: "", kind: path.startsWith("/series/") ? "series" : "movie" };
  isAdultTitle(ask).catch(() => {}); // the 18+ list loads while the API answers, not after
  api = WEB_PLAY ? await within(resolveTitle(ask), 30000) : null;
  if (api && api.item) {
    const x = api.item;
    if (!it) it = { src, id: path, path, title: x.title || "", name: x.name || cleanName(x.title || ""), year: x.year || yearOf(x.title), poster: x.poster || "", kind: x.kind || "movie", lang: x.lang || langOf(x.title), dub: x.dub || isDub(x.title), adult: !!x.adult };
    else { it = { ...it }; if (!it.poster && x.poster) it.poster = x.poster; if (!(Number(it.rating) > 0) && Number(x.rating) > 0) it.rating = x.rating; }
    d = { synopsis: api.synopsis, poster: x.poster, qualities: api.qualities };
  }
  if (src === "rt" && !it) {
    const r = await within(rtTitle(path), 15000);
    if (r && r.item) { it = { ...r.item }; d = { synopsis: r.item.story, poster: r.item.poster }; rtDirect = r.rt; }
  }
  if (token !== route.token) return;
  // 18+ titles open only after the visitor says they are 18 or older.
  if (it && (it.adult || (await isAdultTitle(it))) && !ageOk()) { if (token === route.token) ageGate(() => titlePage(src, path)); return; }
  if (token !== route.token) return;
  if (it) it = siteShow(canon(it));
  if (!it) { view.innerHTML = '<div class="empty"><b>This title was not found</b>It may have been removed. <a style="color:var(--accent)" href="#/search?q=">Search</a></div>'; return; }
  countView(it, "page"); // opening a title page is one view (once per visitor every 6 hours)
  const poster = it.poster || (d && d.poster) || "";
  // The site's own text is often only "Download … in HEVC 1080p…": that is not a story.
  const siteText = (d && d.synopsis) || "";
  const story = it._story || storyEdit(it.title) || it.story || (/^download\b/i.test(siteText) ? "" : siteText);
  const pd = WEB_PLAY && api && api.plays ? api : null;
  const hasDl = WEB_PLAY && ((api && api.downloads) || ((it._q && it._q.add) || []).some((a) => a.t === "dl"));
  // Seasons and episodes, as the API lists them.
  const eps = (api && api.episodes) || [];
  const isSeries = eps.length > 1 || (it.kind !== "movie" && eps.length > 0);
  const seasons = [...new Set(eps.map((e) => e.season || 1))].sort((a, b) => a - b);
  const state = { se: seasons[0] || 0, ep: 0 };
  const lastKey = "cd_last:" + itemKey(it);
  const last = store.get(lastKey, null);
  if (last && seasons.includes(last.se)) state.se = last.se;
  // Ticket card: the stub shows IMDb, year, type and the best quality; the chips show the rest.
  const quals = ((d && d.qualities) || []).filter((q) => !/^auto$/i.test(String(q).trim())).slice(0, 4);
  const rate = it.rating && Number(it.rating) > 0 ? Number(it.rating).toFixed(1) : "";
  const best = (quals[0] || "").replace(/^2160p.*/i, "4K").replace(/\s*HEVC/i, "") || "HD";
  const typeName = it.kind === "movie" ? "Movie" : kindLabel[it.kind] || "Title";
  const subLine = [audioTag(it, d), d && d.country, isSeries ? seasons.length + (seasons.length === 1 ? " season · " : " seasons · ") + eps.length + " episodes" : ""].filter(Boolean).join(" · ");
  const metas = quals;
  view.innerHTML =
    '<article class="detail tkt"><div class="bg" style="background-image:url(\'' + esc(thumb(poster, 240)) + '\')"></div><div class="detail-in">' +
    (poster ? '<img class="poster" src="' + esc(thumb(poster, 780)) + '" alt="" fetchpriority="high" referrerpolicy="no-referrer" onerror="if(this.dataset.o&&this.src!==this.dataset.o){this.src=this.dataset.o;this.dataset.o=\'\'}else{this.classList.add(\'gone\')}">' : '<div class="poster"></div>') +
    "<div><h1>" + esc(it.name) + "</h1>" + (subLine ? '<p class="dt-sub">' + esc(subLine) + "</p>" : "") +
    '<div class="meta">' + metas.map((m, i) => '<span class="tag' + (i ? "" : " q") + '">' + esc(m) + "</span>").join("") + "</div>" +
    (story ? '<p class="story">' + esc(story) + "</p>" : "") +
    '<div class="dt-cut"></div><div class="dt-stub">' +
    '<div class="r"><span>IMDb</span><b id="tkRate">' + esc(rate || "—") + "</b></div>" +
    "<div><span>YEAR</span><b>" + esc(it.year || "—") + "</b></div>" +
    "<div><span>TYPE</span><b>" + esc(typeName) + "</b></div>" +
    '<div class="r"><span>BEST</span><b>' + esc(best) + "</b></div></div>" +
    '<div class="actions">' +
    (pd ? '<button class="btn red" id="playBtn" type="button">' + icon.play + (last && isSeries ? " Continue S" + last.se + " E" + last.ep : " Watch Now") + "</button>"
      : hasDl ? '<a class="btn red" href="#files" id="s3Play">' + icon.down + " Download to Watch</a>"
      : '<a class="btn red" href="#appbox" id="s4Jump">' + icon.phone + " Watch in App</a>") +
    '<button class="btn glass" id="listBtn" type="button">' + (inList(it) ? icon.check + " In My List" : icon.plus + " My List") + "</button>" +
    (pd && hasDl ? '<a class="btn glass" href="#files" id="dlJump">' + icon.down + " Download</a>" : "") +
    '<button class="btn glass" id="shareBtn" type="button">' + icon.share + " Share</button>" +
    '<a class="btn glass" href="' + esc(appLink(it)) + '">' + icon.phone + " Open in App</a></div></div></div></article>" +
    '<section class="watch" id="watchBox" hidden><div id="inlineSlot"></div></section>' +
    (isSeries && pd ? '<section class="box"><h3>Episodes</h3>' + (seasons.length > 1 ? '<div class="chips" id="seasons" style="margin-bottom:12px"></div>' : "") + '<div class="chips" id="eps"></div></section>' : "") +
    (hasDl ? '<section class="box dl-box" id="files"><div class="dl-top">' + (poster ? '<div class="dl-bg" style="background-image:url(\'' + esc(thumb(poster, 240)) + '\')"></div><img src="' + esc(thumb(poster, 240)) + '" alt="" onerror="this.remove()">' : "") +
      '<div><h3>Download</h3><p id="dlSub"></p></div></div>' +
      // Cinedor 3 (BDHD) and other files with no stream: say plainly that they are watched after downloading.
      (pd ? "" : '<div class="dl-only-note">' + icon.down + "<div><b>এই ভিডিওটি শুধু ডাউনলোড করে দেখা যাবে</b><span>অনলাইনে চালানো যাবে না। নিচের যেকোনো Quality চাপলে ডাউনলোড শুরু হবে, তারপর ফোনের প্লেয়ারে দেখো।</span></div></div>") +
      '<div id="fileList"></div></section>' : "") +
    (pd || hasDl ? "" : '<section class="box" id="appbox"><h3>Watch in the Cinedor App</h3><p class="note">Watch and download it in the Cinedor app, free, in every quality.</p><div class="actions" style="margin-top:14px"><a class="btn primary" href="' + esc(appLink(it)) + '">' + icon.phone + " Open in App</a></div></section>") +
    '<section class="box" id="langBox"><h3>Audio</h3><div class="audio-row" id="audioRow">' + audioLine(it) + "</div></section>" +
    '<section class="box" id="castBox" hidden><h3>Cast</h3><div class="cast" id="castRow"></div></section>' +
    '<section class="row" id="similar"></section>';

  // Not on the Cinedor API: the embed servers' own web players, in an iframe.
  if (!pd && !hasDl && WEB_PLAY) (rtDirect && rtLinks(rtDirect.post, rtDirect.series ? 1 : 0).length ? Promise.resolve(rtDirect) : rtFor(it)).then((rt) => {
    if (token !== route.token) return;
    if (rt) { embedSetup(it, rt); return; }
    vixFor(it).then((v) => { if (v && token === route.token) vixSetup(it, v); }).catch(() => {});
  }).catch(() => {});

  // Rating, genre, story and cast from the same title on MovieBox.
  infoFor(it).then((m) => {
    if (!m || token !== route.token) return;
    const meta = document.querySelector(".detail .meta");
    if (Number(m.item.rating) > 0) keepRating(it, m.item.rating);
    const tkRate = document.getElementById("tkRate");
    if (tkRate && !(it.rating && Number(it.rating) > 0) && Number(m.item.rating) > 0) tkRate.textContent = Number(m.item.rating).toFixed(1);
    if (meta && m.genre) meta.insertAdjacentHTML("beforeend", m.genre.split(",").slice(0, 3).map((g) => '<span class="tag">' + esc(g.trim()) + "</span>").join(""));
    if (meta && m.country && !(d && d.country)) meta.insertAdjacentHTML("beforeend", '<span class="tag">' + esc(m.country) + "</span>");
    if (!story && m.synopsis && meta) meta.insertAdjacentHTML("afterend", '<p class="story">' + esc(m.synopsis) + "</p>");
    const extra = (m.dubs || []).filter((x) => !/original/i.test(x));
    const dubs = extra.filter((x) => !/\bsub\b/i.test(x)).map((x) => x.replace(/\s*dub$/i, ""));
    const subs = extra.filter((x) => /\bsub\b/i.test(x)).map((x) => x.replace(/\s*sub$/i, ""));
    const row = document.getElementById("audioRow");
    const line = (label, l) => l.length ? "<span><b>" + label + ":</b> " + esc(l.slice(0, 8).join(", ")) + "</span>" : "";
    if (row && (dubs.length || subs.length)) row.insertAdjacentHTML("beforeend", '<p class="note app-langs">In the Cinedor app ' + line("Dub", dubs) + line("Sub", subs) + "</p>");
    // One card per person: a host or actor listed for several roles shows once, with the roles together.
    const byName = new Map();
    for (const c of m.cast || []) {
      if (!c || !c.name) continue;
      const k = c.name.trim().toLowerCase();
      const role = String(c.role || "").replace(/^self\s*-\s*/i, "").trim();
      const have = byName.get(k);
      if (!have) { byName.set(k, { ...c, roles: role ? [role] : [] }); continue; }
      if (role && !have.roles.includes(role)) have.roles.push(role);
      if (!have.photo && c.photo) have.photo = c.photo;
    }
    const cast = [...byName.values()].map((c) => ({ ...c, role: c.roles.join(", ") || c.role || "" }));
    const box = document.getElementById("castBox");
    if (box && cast.length) {
      document.getElementById("castRow").innerHTML = cast.map((c) => '<div class="person"><span class="face">' +
        (c.photo ? '<img src="' + esc(thumb(c.photo, 120)) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">' : "") + esc(c.name.slice(0, 1)) + "</span>" +
        "<b>" + esc(c.name) + "</b>" + (c.role ? "<span>" + esc(c.role) + "</span>" : "") + "</div>").join("");
      box.hidden = false;
    }
  }).catch(() => {});

  document.getElementById("listBtn").onclick = (e) => {
    const on = toggleList(it);
    e.currentTarget.innerHTML = on ? icon.check + " In My List" : icon.plus + " My List";
  };
  const jump = (id) => (e) => { e.preventDefault(); const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const s3Btn = document.getElementById("s3Play");
  if (s3Btn) s3Btn.onclick = jump("files");
  const s4Jump = document.getElementById("s4Jump");
  if (s4Jump) s4Jump.onclick = jump("appbox");
  const dlJump = document.getElementById("dlJump");
  if (dlJump) dlJump.onclick = jump("files");
  document.getElementById("shareBtn").onclick = async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: it.name, url });
      else { await navigator.clipboard.writeText(url); toast("Link copied"); }
    } catch (e) {}
  };

  // Downloads: each quality is a button that starts its file at once (with the Cinedor name).
  // For a series the box shows the files of the chosen episode. The download page has everything.
  let drawFiles = () => {};
  if (hasDl) {
    const box = document.getElementById("fileList");
    const sub = (f) => [f.mkv || (f.src === "s7" && f.format === "PAGE") ? "MKV" : f.format && f.format !== "PAGE" ? f.format : "", f.size].filter(Boolean).join(" · ");
    const openWith = async (b, make) => {
      // The window is opened at once (phones block windows opened later) and gets the address when it is ready.
      const win = window.open("about:blank", "_blank");
      b.disabled = true;
      try {
        const u = await make();
        if (win && !win.closed) win.location.href = u; else location.href = u;
      } catch (err) {
        if (win) win.close();
        toast(err.message || "Try again in a moment");
      } finally {
        b.disabled = false;
      }
    };
    drawFiles = () => {
      let se = 0, ep = 0, list = api.files || [];
      if (isSeries && (api.episodes || []).length) {
        se = state.se || 1;
        ep = state.ep || ((api.episodes || []).filter((e) => e.season === se).sort((a, b) => a.episode - b.episode)[0] || {}).episode || 0;
        const e = (api.episodes || []).find((x) => x.season === se && x.episode === ep);
        list = (e && e.files) || [];
        // An episode not opened yet: its files come from the API now.
        if (e && !list.length && !e.asked) {
          e.asked = true;
          box.innerHTML = '<p class="note">Episode ' + String(ep).padStart(2, "0") + ": finding the files…</p>";
          episodeFiles(it, se, ep).then((files) => { e.files = files; if (state.se === se && (state.ep || ep) === ep) drawFiles(); });
          return;
        }
      }
      // Website Admin: the qualities chosen there, and its own links first.
      list = siteFiles(it, list, se, ep);
      // Cinedor 1 (MovieBox) files go after the others of the same quality:
      // their host often sends the video to play in the browser instead of saving it.
      const s1 = (f) => (f.src === "s1" ? 1 : 0);
      const bnFirst = (f) => (it.dub && /bangla/i.test(f.lang || "") ? 0 : 1);
      // Every quality, best first. "Auto" is a stream for the player, not a file.
      // MovieBox (Cinedor 1) files are never shown: they refuse browsers (HTTP 429).
      const fl = list.filter((f) => !/^auto$/i.test(String(f.quality || "").trim()) && (f.own || (f.src !== "s1" && (!f.src || srvOn(f.src)))))
        .sort((a, b) => qNum(b.quality) - qNum(a.quality) || bnFirst(a) - bnFirst(b) || s1(a) - s1(b) || (b.size ? 1 : 0) - (a.size ? 1 : 0));
      // The ticket header: episode, and the language when every file has the same one.
      const langs = [...new Set(fl.map((f) => f.lang).filter(Boolean))];
      const dlSub = document.getElementById("dlSub");
      if (dlSub) dlSub.innerHTML = [ep ? "Episode " + String(ep).padStart(2, "0") + (se > 1 ? " · Season " + se : "") : "", fl.length > 1 ? fl.length + " files" : "",
        langs.length === 1 ? '<i class="f-lang' + (/bangla/i.test(langs[0]) ? " bn" : "") + '">' + esc(langs[0]) + "</i>" : ""].filter(Boolean).join(" · ");
      const tier = (q) => { const v = qNum(q); return v >= 2160 ? "4K" : v >= 1080 ? "Full HD" : v >= 720 ? "HD" : v > 0 ? "SD" : ""; };
      box.innerHTML = fl.length
        ? '<div class="files tickets">' + fl.map((f, n) => '<button class="file tk' + (n === 0 && fl.length > 1 ? " best" : "") + '" type="button" data-f="' + n + '"><span class="tk-a"><b>' + esc(f.quality) + "</b>" +
          (f.lang && langs.length > 1 ? ' <i class="f-lang' + (/bangla/i.test(f.lang) ? " bn" : "") + '">' + esc(f.lang) + "</i>" : "") +
          "<span>" + esc([tier(f.quality) !== f.quality ? tier(f.quality) : "", sub(f) || "MP4"].filter(Boolean).join(" · ")) + '</span></span><span class="tk-cut"></span><span class="tk-b">' + icon.down + "GET</span></button>").join("") + "</div>"
        // No file for this one: say so plainly (no trip to another page).
        : '<div class="dl-none">' + icon.down + "<div><b>" + (isSeries ? "এই এপিসোডের ডাউনলোড ফাইল এখনো নাই" : "এই ভিডিওর ডাউনলোড ফাইল এখনো নাই") + "</b><span>" +
          (pd ? "উপরের Watch Now চাপলে অনলাইনে দেখা যাবে।" + (isSeries ? " অন্য এপিসোড চাপলে সেটার ফাইল দেখাবে।" : "") : "কিছুক্ষণ পরে আবার দেখো।") + "</span></div></div>";
      box.querySelectorAll("[data-f]").forEach((b) => {
        // Same tab, no new window: the file comes back as a download, so this page stays where it is.
        const f0 = fl[Number(b.dataset.f)];
        if (f0 && f0.own) { b.onclick = () => { toast("Starting download…"); location.href = f0.url; }; return; }
        if (f0 && f0.src === "s1") { b.onclick = () => { toast("Starting download…"); openWith(b, () => downloadFile(it, f0, se, ep)); }; return; }
        b.onclick = async () => {
          if (b.disabled) return;
          b.disabled = true;
          toast("Starting download…");
          try { location.href = await downloadFile(it, fl[Number(b.dataset.f)], se, ep); }
          catch (err) { toast(err.message || "Try again in a moment"); }
          finally { setTimeout(() => { b.disabled = false; }, 4000); }
        };
      });
    };
    drawFiles();
  }
  const epList = (se) => eps.filter((e) => (e.season || 1) === se).sort((a, b) => a.episode - b.episode);
  const seen = store.get("cd_seen:" + itemKey(it), []);
  function drawEps() {
    const sBox = document.getElementById("seasons");
    if (sBox) sBox.innerHTML = seasons.map((s) => '<button class="chip' + (s === state.se ? " on" : "") + '" type="button" data-se="' + s + '">Season ' + s + "</button>").join("");
    const eBox = document.getElementById("eps");
    if (!eBox) return;
    eBox.innerHTML = epList(state.se).map((e) => '<button class="chip' + (e.episode === state.ep ? " on" : "") + (seen.includes(state.se + ":" + e.episode) ? " seen" : "") +
      '" type="button" data-ep="' + e.episode + '" title="' + esc(e.title || "") + '">' + String(e.episode).padStart(2, "0") + "</button>").join("");
    if (sBox) sBox.querySelectorAll("[data-se]").forEach((b) => (b.onclick = () => { state.se = Number(b.dataset.se); state.ep = 0; drawEps(); }));
    eBox.querySelectorAll("[data-ep]").forEach((b) => (b.onclick = () => { state.ep = Number(b.dataset.ep); drawEps(); start(); }));
    drawFiles();
  }
  if (isSeries && pd) drawEps();

  // Another server first: when this title (or episode) has only another site's player, the same
  // title on the other servers is tried, and the first one with a video of its own plays instead.
  const twinCache = new Map();
  const normT = (t) => cleanName(String(t || "")).toLowerCase().replace(/\bs(eason)?\s*0*\d+\b.*$/i, "").replace(/[^a-z0-9]+/g, " ").trim();
  function outsideOnly(r, se, ep) {
    if (!r) return false;
    if (isSeries && ep) { const e = (r.episodes || []).find((x) => x.season === se && x.episode === ep); if (e && e.direct) return false; if (e && e.outside) return true; }
    return !!r.outside;
  }
  async function bestItem(se, ep) {
    if (!outsideOnly(api, se, ep)) return { it, outside: false };
    const key = se + ":" + ep;
    if (twinCache.has(key)) return twinCache.get(key);
    const job = (async () => {
      const name = normT(it.name);
      const hits = name ? ((await within(searchAll(cleanName(it.name)), 8000)) || []) : [];
      const twins = hits.filter((h) => h && h.src !== it.src && h.src !== "s1" && srvOn(h.src) && normT(h.name) === name &&
        (h.kind === "movie") === (it.kind === "movie") && (!it.year || !h.year || String(h.year) === String(it.year))).slice(0, 3);
      for (const t of twins) {
        const r = await within(resolveTitle(t), 12000);
        if (!r || outsideOnly(r, se, ep)) continue;
        if (isSeries && ep && !(r.episodes || []).some((x) => x.season === se && x.episode === ep && x.direct)) continue;
        if (!isSeries && !r.plays) continue;
        return { it: t, outside: false };
      }
      return { it, outside: true };
    })();
    twinCache.set(key, job);
    return job;
  }

  // Watch: the Cinedor player from the API, in a frame. It opens only on the websites of the API key.
  function start() {
    let se = state.se, ep = state.ep;
    if (isSeries && !ep) { ep = last && last.se === se ? last.ep : (epList(se)[0] || {}).episode; state.ep = ep; drawEps(); }
    const title = epTitle(it, isSeries, se, ep);
    const watch = document.getElementById("watchBox");
    if (!watch) return;
    closePlayer();
    watch.hidden = false;
    watchMode();
    watch.innerHTML = '<div class="embed-box"><div class="embed-bar"><b>' + esc(title) + '</b><button class="p-ic" type="button" id="embedClose" aria-label="Close">' +
      '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<p class="ext-note" id="extNote" hidden></p>' +
      '<div class="embed"><div class="embed-wait" id="embedWait"><i></i>Finding the best server…</div><iframe allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="origin" title="' + esc(title) + '"></iframe></div>' +
      '<div class="srv p-tools">' +
      (isSeries && prevNext(se, ep, -1) ? '<button class="chip" type="button" id="epPrev">‹ Previous</button>' : "") +
      (isSeries && prevNext(se, ep, 1) ? '<button class="chip" type="button" id="epNext">Next episode ›</button>' : "") +
      '<span class="p-sp"></span>' +
      '<button class="chip p-t" type="button" data-pg="dub" id="ptA" hidden>' + icon.audio + '<b id="ptAv">Audio</b></button>' +
      '<button class="chip p-t" type="button" data-pg="quality" id="ptQ" hidden>' + icon.hd + '<b id="ptQv">Quality</b></button>' +
      '<button class="chip p-t" type="button" data-pg="subs" id="ptS" hidden>' + icon.cc + '<b>Subtitles</b></button>' +
      '<button class="chip p-t" type="button" data-pg="speed" id="ptR">' + icon.speed + '<b id="ptRv">1×</b></button>' +
      '<button class="chip p-t" type="button" data-pg="main" aria-label="Settings">' + icon.gear + '<b>Settings</b></button>' +
      "</div></div>";
    document.getElementById("embedClose").onclick = () => { watch.hidden = true; watch.innerHTML = '<div id="inlineSlot"></div>'; };
    // The buttons under the player open the player's own menus (quality, speed, subtitles, settings).
    const frame = watch.querySelector(".embed iframe");
    const box = watch.querySelector(".embed-box");
    bestItem(isSeries ? se : 0, isSeries ? ep : 0).catch(() => ({ it, outside: true })).then((pick) => {
      if (!frame.isConnected) return;
      frame.src = playerUrl(pick.it, isSeries ? se : 0, isSeries ? ep : 0);
      const w = document.getElementById("embedWait"); if (w) w.remove();
      // Still another site's player: its own buttons can't be changed from here, so say how to use it,
      // and hide our speed and settings buttons (they only work with the Cinedor player).
      if (pick.outside) {
        box.classList.add("ext");
        const n = document.getElementById("extNote");
        if (n) { n.hidden = false; n.innerHTML = icon.play + "<span>মাঝের <b>Play</b> চাপো। না চললে প্লেয়ারের নিচের <b>Server 2</b> বা <b>Server 3</b> চাপো।</span>"; }
      }
    });
    const toPlayer = (m) => { try { frame.contentWindow.postMessage(m, "*"); } catch (e) {} };
    watch.querySelectorAll(".p-t").forEach((b) => { b.onclick = () => toPlayer({ cdp: "open", page: b.dataset.pg }); });
    frame.addEventListener("load", () => { toPlayer({ cdp: "hello" }); setTimeout(() => toPlayer({ cdp: "hello" }), 1500); });
    if (window._cdpMsg) window.removeEventListener("message", window._cdpMsg);
    window._cdpMsg = (e) => {
      const d = e.data;
      if (!d || d.cdp !== "state" || !frame.isConnected || e.source !== frame.contentWindow) return;
      const q = document.getElementById("ptQ"), qv = document.getElementById("ptQv"), s = document.getElementById("ptS"), rv = document.getElementById("ptRv");
      if (q) { q.hidden = !d.hasQ; if (qv) qv.textContent = d.q || "Quality"; }
      if (s) s.hidden = !(d.subs > 0);
      const a = document.getElementById("ptA"), av = document.getElementById("ptAv");
      if (a) { a.hidden = !(d.dubs > 0); if (av) av.textContent = d.lang || "Audio"; }
      if (rv) rv.textContent = (d.rate || 1) === 1 ? "1×" : d.rate + "×";
    };
    window.addEventListener("message", window._cdpMsg);
    const go = (dir) => () => { const n = prevNext(state.se, state.ep, dir); if (n) { state.se = n.season || 1; state.ep = n.episode; drawEps(); start(); } };
    const pv = document.getElementById("epPrev"), nx = document.getElementById("epNext");
    if (pv) pv.onclick = go(-1);
    if (nx) nx.onclick = go(1);
    if (isSeries) {
      store.set(lastKey, { se, ep });
      if (!seen.includes(se + ":" + ep)) { seen.push(se + ":" + ep); store.set("cd_seen:" + itemKey(it), seen.slice(-500)); }
      drawEps();
    }
    const cont = { ...slim(it), pct: 0 };
    store.set("cd_cont", [cont].concat(store.get("cd_cont", []).filter((x) => itemKey(x) !== itemKey(it))).slice(0, 30));
    countView(it);
    watch.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  // The episode before or after this one, across seasons.
  function prevNext(se, ep, dir) {
    const all = eps.slice().sort((a, b) => (a.season || 1) - (b.season || 1) || a.episode - b.episode);
    const i = all.findIndex((e) => (e.season || 1) === se && e.episode === ep);
    return i < 0 ? null : all[i + dir] || null;
  }
  const pb = document.getElementById("playBtn");
  if (pb) pb.onclick = () => { start(); };
  // Watch Now was tapped while the page was loading: play now (or show the files / the app box).
  if (wantPlay && token === route.token) {
    if (pb) start();
    else {
      const to = document.getElementById(hasDl ? "files" : "watchBox") || document.getElementById("appbox");
      if (to && !to.hidden) to.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // More like this: same kind and language.
  const key = it.lang === "Bangla" ? "bangla" : it.kind === "series" ? "series" : it.kind === "anime" ? "anime" : it.lang === "Hindi" ? "hindi" : it.lang === "Korean" ? "korean" : "movies";
  catPage(key, 1).then((r) => {
    const sec = document.getElementById("similar");
    if (!sec) return;
    const items = r.items.filter((x) => x.name !== it.name).slice(0, 18);
    if (items.length) sec.innerHTML = '<div class="row-head"><h3>More Like This</h3><a href="' + (["series", "anime", "bangla", "movies"].includes(key) ? "#/" + key : "#/c/" + key) + '">VIEW ALL' + icon.right + '</a></div><div class="strip">' + items.map((x) => card(x)).join("") + "</div>";
  });
}

// ---------- screenshots ----------
// Frames from the video: each tile is a paused video sought to a point in the film
// (no download of the file, only the bit around that point). Loaded one after another.
let shotStop = null;
const stopShots = () => { if (shotStop) shotStop(); shotStop = null; };
const playing = () => { const v = document.getElementById("video"); return !!(v && v.currentSrc && !v.closest("[hidden]")); };
function shotsFrom(url, name) {
  let stopped = false, cur = null;
  stopShots();
  shotStop = () => {
    stopped = true;
    if (cur) { cur.removeAttribute("src"); cur.load(); }
    const row = document.getElementById("shotRow");
    if (row) row.querySelectorAll(".shot.skel").forEach((t) => t.remove());
    const sec = document.getElementById("shots");
    if (sec && row && !row.querySelector(".shot")) sec.remove();
  };
  const row = document.getElementById("shotRow");
  const sec = document.getElementById("shots");
  if (!row || !sec) return;
  const marks = [0.12, 0.3, 0.5, 0.7, 0.86];
  row.innerHTML = marks.map(() => '<button class="shot skel" type="button" aria-label="Screenshot"></button>').join("");
  const tiles = [...row.children];
  let ok = 0;
  const done = () => {
    const left = row.querySelectorAll(".shot").length;
    if (!left) { sec.remove(); return; }
    const c = document.getElementById("shotCount");
    if (c && ok) { c.textContent = ok + " shots"; c.hidden = false; }
  };
  const one = (i) => {
    if (stopped) return;
    if (i >= tiles.length || !tiles[i].isConnected) { done(); return; }
    const t = tiles[i];
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "metadata"; v.crossOrigin = "anonymous"; v.setAttribute("playsinline", "");
    let finished = false;
    const end = (good) => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (good) {
        // Keep a small picture of the frame and let the video go, so the phone is not
        // holding five video decoders open while the page scrolls.
        t.dataset.at = String(v.currentTime);
        try {
          const w = 640, h = Math.round(w * (v.videoHeight || 9) / (v.videoWidth || 16));
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          cv.getContext("2d").drawImage(v, 0, 0, w, h);
          const img = new Image();
          img.alt = ""; img.decoding = "async";
          img.src = cv.toDataURL("image/jpeg", 0.8);
          t.replaceChildren(img);
        } catch (e) { good = false; }
        v.removeAttribute("src"); v.load();
      }
      if (good) { t.classList.remove("skel"); ok++; }
      else { v.removeAttribute("src"); v.load(); t.remove(); }
      done(); setTimeout(() => one(i + 1), 150);
    };
    cur = v;
    const timer = setTimeout(() => end(false), 20000);
    v.onloadedmetadata = () => { if (v.duration > 60) v.currentTime = Math.floor(v.duration * marks[i]); else end(false); };
    v.onseeked = () => end(true);
    v.onerror = () => end(false);
    v.src = url;
    t.appendChild(v);
    t.onclick = () => { if (!t.classList.contains("skel")) shotView(url, Number(t.dataset.at || 0), name); };
  };
  one(0);
}
function shotView(url, at, name) {
  const box = document.createElement("div");
  box.className = "shot-view";
  box.innerHTML = '<div class="shot-in"><video muted playsinline preload="auto"></video><p>' + esc(name) + "</p></div>" +
    '<button class="p-ic" type="button" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
  const v = box.querySelector("video");
  v.onloadedmetadata = () => { v.currentTime = at; };
  v.src = url;
  const close = () => { box.remove(); document.removeEventListener("keydown", key); };
  const key = (e) => { if (e.key === "Escape") close(); };
  box.onclick = (e) => { if (e.target === box || e.target.closest(".p-ic")) close(); };
  document.addEventListener("keydown", key);
  document.body.appendChild(box);
}

// ---------- embed player (for titles only the embed server has) ----------
// now: called when the site's own player could not play any copy; the embed servers open at once.
function embedSetup(it, rt, now) {
  const btn = (now && now.btn) || document.getElementById("s4Jump") || document.getElementById("s3Play");
  const watch = document.getElementById("watchBox");
  if (!btn || !watch) return;
  const app = document.getElementById("appbox");
  if (app) app.hidden = true;
  btn.id = "embedBtn";
  btn.innerHTML = icon.play + " Watch Now";
  const key = "cd_last:" + itemKey(it);
  const last = store.get(key, null);
  const state = { ep: rt.series ? (now && now.ep && now.ep <= rt.episodes ? now.ep : last && last.ep <= rt.episodes ? last.ep : 1) : 0, srv: store.get("cd_srv", 0) };
  if (rt.series && !(now && document.getElementById("eps"))) {
    watch.insertAdjacentHTML("afterend", '<section class="box" id="embedEps"><h3>Episodes' + (rt.season ? " · Season " + rt.season : "") + '</h3><div class="chips" id="eps"></div></section>');
  }
  const drawEps = () => {
    const box = document.getElementById("eps");
    if (!box) return;
    box.innerHTML = Array.from({ length: rt.episodes }, (_, i) => '<button class="chip' + (i + 1 === state.ep && !watch.hidden ? " on" : "") + '" type="button" data-ep="' + (i + 1) + '">' + String(i + 1).padStart(2, "0") + "</button>").join("");
    box.querySelectorAll("[data-ep]").forEach((b) => (b.onclick = () => { state.ep = Number(b.dataset.ep); show(); }));
  };
  function show() {
    closePlayer();
    const links = rtLinks(rt.post, state.ep);
    if (!links.length) { toast("This episode isn’t available yet"); return; }
    if (state.srv >= links.length) state.srv = 0;
    const title = epTitle(it, rt.series, rt.season || 1, state.ep);
    watch.hidden = false; watchMode();
    watch.innerHTML = '<div class="embed-box"><div class="embed-bar"><b>' + esc(title) + '</b><button class="p-ic" type="button" id="embedClose" aria-label="Close">' +
      '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<div class="embed"><iframe src="' + esc(links[state.srv].url) + '" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="origin" title="' + esc(title) + '"></iframe></div>' +
      '<div class="srv"><span>Servers</span>' + links.map((l, i) => '<button class="chip' + (i === state.srv ? " on" : "") + '" type="button" data-s="' + i + '">' + esc(l.label) + "</button>").join("") + "</div>" +
      '<p class="note">If a server doesn’t play, try the next one. Every quality is in the Cinedor app.</p></div>';
    watch.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { state.srv = Number(b.dataset.s); store.set("cd_srv", state.srv); show(); }));
    document.getElementById("embedClose").onclick = () => { watch.hidden = true; watch.innerHTML = '<div id="inlineSlot"></div>'; drawEps(); };
    if (rt.series) store.set(key, { se: rt.season || 1, ep: state.ep });
    countView(it);
    drawEps();
    watch.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  btn.onclick = (e) => { e.preventDefault(); show(); };
  if (now) { show(); return; }
  drawEps();
}

// ---------- vixsrc player (last try) ----------
function vixSetup(it, v, now) {
  const btn = (now && now.btn) || document.getElementById("s4Jump") || document.getElementById("s3Play");
  const watch = document.getElementById("watchBox");
  if (!btn || !watch) return;
  const app = document.getElementById("appbox");
  if (app) app.hidden = true;
  btn.id = "embedBtn";
  btn.innerHTML = icon.play + " Watch Now";
  const tv = v.type === "tv";
  const key = "cd_last:" + itemKey(it);
  const last = store.get(key, null);
  let ep = tv ? (now && now.ep) || (last && last.ep) || 1 : 0;
  function show() {
    closePlayer();
    const title = epTitle(it, tv, v.season || 1, ep);
    watch.hidden = false; watchMode();
    watch.innerHTML = '<div class="embed-box"><div class="embed-bar"><b>' + esc(title) + '</b><button class="p-ic" type="button" id="embedClose" aria-label="Close">' +
      '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<div class="embed"><iframe src="' + esc(vixUrl(v, ep)) + '" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="origin" title="' + esc(title) + '"></iframe></div>' +
      (tv ? '<div class="srv"><span>Episode ' + ep + '</span>' + (ep > 1 ? '<button class="chip" type="button" data-e="-1">Previous</button>' : "") + '<button class="chip" type="button" data-e="1">Next</button></div>' : "") +
      '<p class="note">This is another site’s player. Every quality is in the Cinedor app.</p></div>';
    watch.querySelectorAll("[data-e]").forEach((b) => (b.onclick = () => { ep = Math.max(1, ep + Number(b.dataset.e)); show(); }));
    document.getElementById("embedClose").onclick = () => { watch.hidden = true; watch.innerHTML = '<div id="inlineSlot"></div>'; };
    if (tv) store.set(key, { se: v.season || 1, ep });
    countView(it);
    watch.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  btn.onclick = (e) => { e.preventDefault(); show(); };
  if (now) show();
}

// ---------- live tv ----------
async function tvPage(group) {
  setNav("tv");
  view.innerHTML = '<div class="page-head"><h1>Live TV</h1><p>Channels from Bangladesh and the world</p></div>' +
    '<section class="watch tv-watch" id="tvWatch" hidden><div id="tvSlot"></div></section><div class="pills" id="tvPills"></div><div class="tv-grid" id="tvGrid">' +
    Array.from({ length: 18 }, () => '<div class="skel" style="aspect-ratio:1"></div>').join("") + "</div>";
  const token = route.token;
  const all = await channels();
  if (token !== route.token) return;
  const groups = [...new Set(all.map((c) => c.group))];
  const g = groups.includes(group) ? group : "";
  const shown = g ? all.filter((c) => c.group === g) : all;
  document.getElementById("tvPills").innerHTML = ['<a class="pill' + (g ? "" : " on") + '" href="#/tv">All (' + all.length + ")</a>"]
    .concat(groups.map((x) => '<a class="pill' + (x === g ? " on" : "") + '" href="#/tv?g=' + enc(x) + '">' + esc(x) + "</a>")).join("");
  const grid = document.getElementById("tvGrid");
  grid.innerHTML = shown.map((c, i) => '<button class="channel" type="button" data-i="' + i + '"><span class="logo">' +
    (c.logo ? '<img src="' + esc(thumb(c.logo, 120)) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : "") +
    (c.logo ? "" : esc(c.name.slice(0, 2).toUpperCase())) + "</span>" + esc(c.name) + '<span class="live-dot">LIVE</span></button>').join("") ||
    '<div class="empty"><b>No channels found</b></div>';
  grid.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => {
    const c = shown[Number(b.dataset.i)];
    const copies = [c].concat(c.backups || []);
    grid.querySelectorAll(".channel.on").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    // The channel plays at the top of the page, with the list under it to switch.
    const w = document.getElementById("tvWatch");
    w.hidden = false;
    play(c.name, copies.map((x, n) => ({ url: x.url, ref: x.referer || "", label: n ? "Copy " + (n + 1) : "Copy 1", hls: /m3u8|\.m3u|mpegurl/i.test(x.url) || !/\.mp4/i.test(x.url) })), { live: true, inline: document.getElementById("tvSlot") });
    w.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}

// ---------- app download ----------
// Phone app release time: Admin app (System -> Website -> "Phone app release"). Empty or past = available now.
const DEFAULT_RELEASE = "2026-12-16T13:30:00+06:00";
function releaseAt() {
  const w = cfg.raw.web || {};
  const v = "appRelease" in w ? String(w.appRelease || "").trim() : DEFAULT_RELEASE;
  // The Admin app saves "2026-12-16 13:30" (Bangladesh time).
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/);
  const t = m ? Date.parse(m[1] + "T" + m[2].padStart(2, "0") + ":" + m[3] + ":00+06:00") : v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : 0;
}
// "Dec 16, 1:30 PM" in Bangladesh time.
function bnTime(ms) {
  return new Date(ms).toLocaleString("en-US", { timeZone: "Asia/Dhaka", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) + " (BD time)";
}
const sparkle = '<svg viewBox="0 0 24 24"><path d="M12 2c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z" fill="currentColor" stroke="none"/></svg>';

function appCard(o) {
  return '<section class="dl-card ' + o.cls + '">' +
    '<div class="dl-top"><img class="dl-icon" src="/assets/logo.png" alt=""><div>' +
    '<p class="dl-kicker">' + sparkle + esc(o.kicker) + "</p><h2>" + esc(o.name) + '</h2><span class="dl-free">100% FREE</span>' +
    '<p class="dl-line">' + esc(o.line) + '</p><p class="dl-dev">' + esc(o.devices) + "</p></div></div>" +
    '<div class="dl-box">' + o.box + "</div></section>";
}

function appPage() {
  setNav("app");
  const rel = releaseAt();
  const phoneBox = () => Date.now() < rel
    ? '<div class="count-head">RELEASING IN</div><div class="countdown" id="countdown">' +
      ["Days", "Hours", "Minutes", "Seconds"].map((u) => '<div><b>00</b><span>' + u + "</span></div>").join("") + "</div>" +
      '<p class="dl-note">Release: ' + esc(bnTime(rel)) + '</p><button class="dl-btn wait" type="button" disabled>' + icon.down + "<span>Available after release</span></button>"
    : '<a class="dl-btn" href="' + phoneApk() + '">' + icon.down + "<span>Download App</span>" + icon.right + '</a><p class="dl-note">Tap the button to download</p>';
  const feats = [
    [icon.bolt, "Fast & Smooth", "One-tap play, Bangla, Hindi and English audio, 480p up to 4K."],
    [icon.down, "Download & Watch", "Save movies and episodes on your phone to watch offline."],
    [icon.tv, "Live TV", "Bangladeshi news, sports and entertainment channels, live."],
  ];
  view.innerHTML =
    '<div class="dl-head"><h1>Cinedor App</h1><p>Movies, Series, Anime, <em>Bangla Dub</em> and <em>Live TV</em> on your phone and TV, totally free.</p></div>' +
    '<div class="dl-grid">' +
    appCard({ cls: "phone", kicker: Date.now() < rel ? "COMING SOON" : "NOW AVAILABLE", name: "Cinedor Mobile App", line: "Your favourite Cinedor, all new on your phone", devices: "Android Phone · Tablet", box: '<div id="phoneBox">' + phoneBox() + "</div>" }) +
    appCard({ cls: "tv", kicker: "NOW AVAILABLE", name: "Cinedor TV App", line: "Movies and live TV on the big screen, all with your remote", devices: "Android TV · Google TV · TV Box",
      box: '<a class="dl-btn tv" href="' + tvApk() + '">' + icon.tv + "<span>Download TV App</span>" + icon.right + '</a><p class="dl-note">On your TV, open the Downloader app and type: <b>' + esc(/^https?:/.test(tvApk()) ? tvApk().replace(/^https?:\/\//, "") : location.host + tvApk()) + "</b></p>" }) +
    "</div>" +
    '<div class="cards3">' + feats.map((f) => '<div class="feature"><div class="ic">' + f[0] + "</div><h3>" + f[1] + "</h3><p>" + f[2] + "</p></div>").join("") + "</div>" +
    '<div class="cards3"><section class="box" style="margin:0"><h3>Install on Phone</h3><ol class="steps">' +
    "<li>Tap <b>Download App</b>.</li><li>When it finishes, open <b>Cinedor.apk</b>.</li>" +
    "<li>If asked, turn on <b>Allow from this source</b>.</li><li>Tap <b>Install</b>, then open it.</li></ol></section>" +
    '<section class="box" style="margin:0"><h3>Install on TV</h3><ol class="steps">' +
    "<li>Open the <b>Downloader</b> app on your TV.</li><li>Type the TV app link shown above.</li>" +
    "<li>When it finishes, tap <b>Install</b>.</li><li>Everything works with your remote.</li></ol></section></div>";
  // Live countdown: days, hours, minutes, seconds (Bangladesh time).
  if (Date.now() < rel) {
    const tick = () => {
      const left = rel - Date.now();
      const box = document.getElementById("phoneBox");
      if (!box) return;
      if (left <= 0) { clearInterval(t); box.innerHTML = phoneBox(); const k = view.querySelector(".phone .dl-kicker"); if (k) k.innerHTML = sparkle + "NOW AVAILABLE"; return; }
      const sec = Math.floor(left / 1000);
      const parts = [Math.floor(sec / 86400), Math.floor(sec / 3600) % 24, Math.floor(sec / 60) % 60, sec % 60];
      document.querySelectorAll("#countdown b").forEach((b, i) => { b.textContent = String(parts[i]).padStart(2, "0"); });
    };
    const t = setInterval(tick, 1000);
    tick();
    route.cleanup = () => clearInterval(t);
  }
}

function howtoPage() {
  setNav("");
  view.innerHTML = '<div class="page-head"><h1>How to Download</h1><p>The easy way to download movies and episodes</p></div>' +
    '<div class="cards3"><section class="box" style="margin:0"><h3>Download a Movie</h3><ol class="steps">' +
    "<li>Search for the movie or pick it from Home.</li><li>Tap the poster to open its page.</li>" +
    "<li>Tap <b>Download</b> to see every quality below.</li><li>Tap the green <b>Download</b> button of the quality you want.</li></ol></section>" +
    '<section class="box" style="margin:0"><h3>Series Episodes</h3><ol class="steps">' +
    "<li>On the series page, pick a season and episode.</li><li>Its files appear in the <b>Download</b> section below.</li>" +
    "<li>Pick a quality and tap <b>Download</b>.</li></ol></section>" +
    '<section class="box" style="margin:0"><h3>Good to Know</h3><ol class="steps">' +
    "<li>Big files need a good connection and free space.</li><li>If a file won’t download, try another quality.</li>" +
    '<li>The easiest way is the <a style="color:var(--accent)" href="#/app">Cinedor App</a>.</li></ol></section></div>';
}

function aboutPage() {
  setNav("");
  view.innerHTML = '<div class="page-head"><h1>About us</h1></div><section class="box"><p class="note">' +
    "Cinedor is a free app and website with new movies, series, anime, Bangla dubbed and live TV in one place. " +
    "Cinedor does not host any videos; they come from other sites. If you object to a title, tell us from Me → About in the app and we will remove it.</p></section>" +
    '<section class="box"><h3>Help</h3><p class="note">If a video doesn’t play, pick another quality or open it in the Cinedor app, which has more servers.</p></section>';
}

function notFound() {
  view.innerHTML = '<div class="empty"><b>Page not found</b><a style="color:var(--accent)" href="#/">Back to Home</a></div>';
}

function maintenance(m) {
  view.innerHTML = '<div class="empty" style="padding:90px 16px"><b>' + esc(m.title || "Under maintenance") + "</b>" + esc(m.message || "") + "</div>";
}

// ---------- router ----------
const route = { token: 0, cleanup: null };
let navDepth = 0;
document.getElementById("backBtn").onclick = () => { if (navDepth > 1 && history.length > 1) history.back(); else location.hash = "#/"; };
function router() {
  route.token += 1;
  if (route.cleanup) { route.cleanup(); route.cleanup = null; }
  clearInterval(heroTimer);
  closePlayer();
  const h = location.hash.replace(/^#/, "") || "/";
  const [p, qs] = h.split("?");
  const q = new URLSearchParams(qs || "");
  const parts = p.split("/").filter(Boolean);
  view.classList.remove("watching");
  document.getElementById("pageBack").hidden = !parts.length;
  // Search and the section tabs only on Home; other pages open with a Back button.
  document.body.classList.toggle("sub", !!parts.length);
  navDepth += 1;
  const m = cfg.raw.maintenance;
  if (m && m.enabled) { maintenance(m); return; }
  scrollTo(0, 0);
  sitePopup(!parts.length);
  if (!parts.length) home();
  else if (["movies", "series", "anime", "bangla"].includes(parts[0])) browse(parts[0], undefined, q.get("p"));
  else if (parts[0] === "c") browse(parts[1], "", q.get("p"));
  else if (parts[0] === "x" && parts.length >= 3) explorePage(parts[1], parts[2], q.get("p"));
  else if (parts[0] === "search") search(q.get("q") || "");
  else if (parts[0] === "t" && parts.length >= 3) titlePage(parts[1], decodeURIComponent(parts.slice(2).join("/")));
  else if (parts[0] === "tv") { if (partOn("liveTv")) tvPage(q.get("g") || ""); else notFound(); }
  else if (parts[0] === "list") listPage();
  else if (parts[0] === "added") addedPage(q.get("p"));
  else if (parts[0] === "app") appPage();
  else if (parts[0] === "about") aboutPage();
  else if (parts[0] === "howto") appPage();
  else notFound();
  view.focus({ preventScroll: true });
}

// Header search and theme
for (const [f, i] of [["findForm", "findInput"], ["findFormM", "findInputM"]]) {
  document.getElementById(f).onsubmit = (e) => {
    e.preventDefault();
    const v = document.getElementById(i).value.trim();
    location.hash = "#/search?q=" + enc(v);
  };
}
document.getElementById("themeBtn").onclick = () => {
  const dark = getComputedStyle(document.documentElement).colorScheme === "dark";
  document.documentElement.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("cd_theme", dark ? "light" : "dark"); } catch (e) {}
};

addEventListener("hashchange", router);
// With a saved config the page opens at once; the fresh config is read in the background.

// ---------- downloads with a Cinedor name ----------
// sw.js names the file while it comes straight from its host. Without it, the host's own link is used.
const DL_HOSTS = /(^|\.)movielinkbdcdn\d*\.workers\.dev$|(^|\.)xdl\./i;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[data-dl]");
  if (!a) return;
  const url = a.dataset.dl;
  let host = "";
  try { host = new URL(url).hostname; } catch (err) {}
  // Only the film hosts get a Cinedor name (sw.js and /dl allow just those); any other file opens as it is.
  if (navigator.serviceWorker && DL_HOSTS.test(host)) {
    // Opened in this tab: the file is saved and the page stays. sw.js gives it the Cinedor name;
    // where the phone skips sw.js, /dl sends it to the host's file as it is.
    e.preventDefault();
    toast("Starting download…");
    const go = () => { location.href = "/dl?u=" + encodeURIComponent(url) + "&n=" + encodeURIComponent(a.dataset.n || "Cinedor"); };
    // First visit: sw.js may still be starting; wait a moment for it so the name is given.
    if (navigator.serviceWorker.controller) go();
    else {
      let sent = false;
      const once = () => { if (!sent) { sent = true; go(); } };
      navigator.serviceWorker.addEventListener("controllerchange", once, { once: true });
      navigator.serviceWorker.ready.then(() => setTimeout(once, navigator.serviceWorker.controller ? 0 : 1500)).catch(once);
      setTimeout(once, 4000);
    }
  } else { a.href = url; a.target = "_blank"; }
}, true);

// ---------- Explore (bottom of Home): pages, collections, categories, genres, languages ----------
// The lists come from Cinedor 4 (its site sorts every title by genre, language, category and collection);
// a title page still looks for the same film on every server.
// Small round flags, drawn (no emoji). Each is a 24×24 picture made round in CSS.
const FL = (body) => '<svg class="flag" viewBox="0 0 24 24" aria-hidden="true">' + body + "</svg>";
const hS = (...c) => c.map((x, i) => '<rect y="' + (24 / c.length) * i + '" width="24" height="' + (24 / c.length + 0.3) + '" fill="' + x + '"/>').join("");
const vS = (...c) => c.map((x, i) => '<rect x="' + (24 / c.length) * i + '" width="' + (24 / c.length + 0.3) + '" height="24" fill="' + x + '"/>').join("");
const nordic = (bg, cr, inner) => '<rect width="24" height="24" fill="' + bg + '"/><rect x="6" width="5" height="24" fill="' + cr + '"/><rect y="9.5" width="24" height="5" fill="' + cr + '"/>' + (inner ? '<rect x="7.4" width="2.2" height="24" fill="' + inner + '"/><rect y="10.9" width="24" height="2.2" fill="' + inner + '"/>' : "");
const star = (cx, cy, r, fill) => { let d = ""; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.42 : r; d += (i ? "L" : "M") + (cx + rr * Math.cos(a)).toFixed(2) + " " + (cy + rr * Math.sin(a)).toFixed(2); } return '<path d="' + d + 'Z" fill="' + fill + '"/>'; };
const FLAGS = {
  in: hS("#ff9933", "#fff", "#138808") + '<circle cx="12" cy="12" r="2.6" fill="none" stroke="#000080" stroke-width="0.9"/>',
  bd: '<rect width="24" height="24" fill="#006a4e"/><circle cx="10.8" cy="12" r="5.4" fill="#f42a41"/>',
  us: hS("#b22234", "#fff", "#b22234", "#fff", "#b22234", "#fff", "#b22234") + '<rect width="12" height="12" fill="#3c3b6e"/><circle cx="3.5" cy="3.5" r=".8" fill="#fff"/><circle cx="7.5" cy="3.5" r=".8" fill="#fff"/><circle cx="5.5" cy="6.5" r=".8" fill="#fff"/><circle cx="3.5" cy="9" r=".8" fill="#fff"/><circle cx="7.5" cy="9" r=".8" fill="#fff"/>',
  cn: '<rect width="24" height="24" fill="#de2910"/>' + star(7, 8, 4, "#ffde00") + star(13, 4.5, 1.3, "#ffde00") + star(15.5, 8, 1.3, "#ffde00") + star(15.5, 12, 1.3, "#ffde00") + star(13, 15, 1.3, "#ffde00"),
  kr: '<rect width="24" height="24" fill="#fff"/><path d="M7 12a5 5 0 0 1 10 0z" fill="#cd2e3a"/><path d="M7 12a5 5 0 0 0 10 0z" fill="#0047a0"/><g stroke="#000" stroke-width="1.2"><path d="M3 5l3 3M2 7l3 3M18 16l3 3M19 14l3 3M18 8l3-3M19 10l3-3M3 19l3-3M2 17l3-3"/></g>',
  jp: '<rect width="24" height="24" fill="#fff"/><circle cx="12" cy="12" r="5.5" fill="#bc002d"/>',
  sa: '<rect width="24" height="24" fill="#006c35"/><rect x="5" y="9" width="14" height="2" rx="1" fill="#fff"/><rect x="6" y="14" width="12" height="1.3" fill="#fff"/>',
  cz: hS("#fff", "#d7141a") + '<path d="M0 0l13 12L0 24z" fill="#11457e"/>',
  dk: nordic("#c8102e", "#fff"), no: nordic("#ba0c2f", "#fff", "#00205b"), se: nordic("#006aa7", "#fecc00"),
  ph: hS("#0038a8", "#ce1126") + '<path d="M0 0l13 12L0 24z" fill="#fff"/>' + star(4.5, 12, 2.2, "#fcd116"),
  fr: vS("#0055a4", "#fff", "#ef4135"), it: vS("#009246", "#fff", "#ce2b37"),
  de: hS("#000", "#dd0000", "#ffce00"), hu: hS("#ce2939", "#fff", "#477050"), id: hS("#ce1126", "#fff"), pl: hS("#fff", "#dc143c"), ru: hS("#fff", "#0039a6", "#d52b1e"),
  ir: hS("#239f40", "#fff", "#da0000") + '<circle cx="12" cy="12" r="2" fill="none" stroke="#da0000" stroke-width="1"/>',
  pt: '<rect width="24" height="24" fill="#ff0000"/><rect width="9.6" height="24" fill="#006600"/><circle cx="9.6" cy="12" r="3.6" fill="#ffcc00"/><circle cx="9.6" cy="12" r="2.2" fill="#ff0000"/>',
  es: hS("#aa151b", "#f1bf00", "#f1bf00", "#aa151b"),
  th: hS("#a51931", "#fff", "#2d2a4a", "#2d2a4a", "#fff", "#a51931"),
  tr: '<rect width="24" height="24" fill="#e30a17"/><circle cx="10" cy="12" r="5" fill="#fff"/><circle cx="11.3" cy="12" r="4" fill="#e30a17"/>' + star(16, 12, 2.4, "#fff"),
  pk: '<rect width="24" height="24" fill="#01411c"/><rect width="6" height="24" fill="#fff"/><circle cx="15" cy="12" r="5" fill="#fff"/><circle cx="16.4" cy="10.8" r="4.2" fill="#01411c"/>' + star(18, 9, 1.6, "#fff"),
  vn: '<rect width="24" height="24" fill="#da251d"/>' + star(12, 12.5, 6, "#ffff00"),
  va: vS("#ffe000", "#fff") + '<circle cx="17" cy="12" r="2.4" fill="none" stroke="#c9a227" stroke-width="1"/>',
  gb: '<rect width="24" height="24" fill="#012169"/><path d="M0 0l24 24M24 0L0 24" stroke="#fff" stroke-width="4"/><path d="M0 0l24 24M24 0L0 24" stroke="#c8102e" stroke-width="1.6"/><path d="M12 0v24M0 12h24" stroke="#fff" stroke-width="6"/><path d="M12 0v24M0 12h24" stroke="#c8102e" stroke-width="3.4"/>',
};
const flag = (c) => FL(FLAGS[c] || '<rect width="24" height="24" fill="#2a2f3a"/>');
// Line icons for genres and the parts that are not a country.
const GI = (d, color) => '<svg class="gi" viewBox="0 0 24 24" aria-hidden="true" style="color:' + color + '">' + d + "</svg>";
const G = {
  action: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  adventure: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  animation: '<circle cx="12" cy="5" r="2"/><path d="M12 7v6M8 21l4-8 4 8M6 10h12"/>',
  biographical: '<path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM4 19V5M9 7h6"/>',
  comedy: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2.5 4 2.5 4-2.5 4-2.5M9 9h.01M15 9h.01"/>',
  crime: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
  documentary: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/>',
  drama: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  family: '<circle cx="8" cy="7" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M2 20a6 6 0 0 1 12 0M14 20a4 4 0 0 1 8 0"/>',
  fantasy: '<path d="m5 19 9-9M14 4l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM19 13l.6 1.4L21 15l-1.4.6L19 17l-.6-1.4L17 15l1.4-.6z"/>',
  historical: '<path d="M3 21h18M5 21V10M9 21V10M15 21V10M19 21V10M2 10l10-6 10 6z"/>',
  horror: '<path d="M12 3a7 7 0 0 0-7 7v10l2.5-2 2.5 2 2-2 2 2 2.5-2 2.5 2V10a7 7 0 0 0-7-7zM9 10h.01M15 10h.01"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  mystery: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01"/>',
  romance: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  scifi: '<path d="M12 3 3 20h18z"/><path d="M12 10v4M12 17h.01"/>',
  sports: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM5 5H3v2a3 3 0 0 0 3 3M19 5h2v2a3 3 0 0 1-3 3M12 13v4M8 21h8M10 17h4"/>',
  superhero: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16h.01"/>',
  suspense: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  thriller: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16h.01"/>',
  war: '<path d="M12 2v20M5 9l7-3 7 3M3 15l9-3 9 3"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>',
  live: '<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  book: '<path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/>',
  ninja: '<circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0M3 8h18"/>',
  headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><rect x="2" y="15" width="5" height="6" rx="1.5"/><rect x="17" y="15" width="5" height="6" rx="1.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  dot: '<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
};
const GENRES = [["action", "Action", "#38bdf8"], ["adventure", "Adventure", "#34d399"], ["animation", "Animation", "#fbbf24"], ["biographical", "Biographical", "#fbbf24"],
  ["comedy", "Comedy", "#fbbf24"], ["crime", "Crime", "#c084fc"], ["documentary", "Documentary", "#22d3ee"], ["drama", "Drama", "#f472b6"], ["family", "Family", "#60a5fa"],
  ["fantasy", "Fantasy", "#a78bfa"], ["historical", "Historical", "#fbbf24"], ["horror", "Horror", "#f87171"], ["music", "Music", "#34d399"], ["musical", "Musical", "#34d399", "music"],
  ["mystery", "Mystery", "#a78bfa"], ["romance", "Romance", "#fb7185"], ["sci-fi", "Sci-Fi", "#60a5fa", "scifi"], ["sports", "Sports", "#fbbf24"], ["superhero", "Superhero", "#38bdf8"],
  ["suspense", "Suspense", "#fb923c"], ["thriller", "Thriller", "#facc15"], ["war", "War", "#94a3b8"]];
const LANGS = [["arabic", "Arabic", "sa"], ["assamese", "Assamese", "in"], ["bengali", "Bengali", "bd"], ["chinese", "Chinese", "cn"], ["czech", "Czech", "cz"], ["danish", "Danish", "dk"],
  ["dual-audio", "Dual Audio", "", "headphones"], ["english", "English", "us"], ["filipino", "Filipino", "ph"], ["french", "French", "fr"], ["german", "German", "de"], ["gujrati", "Gujrati", "in"],
  ["hindi", "Hindi", "in"], ["hungarian", "Hungarian", "hu"], ["indonesian", "Indonesian", "id"], ["italian", "Italian", "it"], ["japanese", "Japanese", "jp"], ["kannada", "Kannada", "in"],
  ["korean", "Korean", "kr"], ["latin", "Latin", "va"], ["malayalam", "Malayalam", "in"], ["mandarin", "Mandarin", "cn"], ["marathi", "Marathi", "in"], ["multi-audio", "Multi Audio", "", "globe"],
  ["norwegian", "Norwegian", "no"], ["oriya", "Oriya", "in"], ["others", "Others", "", "globe"], ["panjabi", "Panjabi", "in"], ["persian", "Persian", "ir"], ["polish", "Polish", "pl"],
  ["portuguese", "Portuguese", "pt"], ["russian", "Russian", "ru"], ["spanish", "Spanish", "es"], ["swedish", "Swedish", "se"], ["tagalog", "Tagalog", "ph"], ["tamil", "Tamil", "in"],
  ["telugu", "Telugu", "in"], ["thai", "Thai", "th"], ["turkish", "Turkish", "tr"], ["urdu", "Urdu", "pk"], ["vietnamese", "Vietnamese", "vn"]];
// Categories: the site's own pages where it has one (they search every server), else Cinedor 4's.
const ECATS = [["#/c/hollywood", "Hollywood", flag("us")], ["#/x/category/bollywood", "Bollywood", flag("in")], ["#/c/south", "South Indian", flag("in")],
  ["#/x/category/chinese", "Chinese", flag("cn")], ["#/c/korean", "Korean", flag("kr")], ["#/x/category/web-series", "Web Series", GI(G.tv, "#a78bfa")],
  ["#/bangla", "Bangla", flag("bd")], ["#/c/dubbed", "Bangla Dubbed", flag("bd")], ["#/series", "Series", GI(G.book, "#60a5fa")], ["#/anime", "Anime", GI(G.ninja, "#fbbf24")]];
const COLLECTIONS = [
  ["marvel-mcu", "Marvel - MCU", "Marvel is a global entertainment powerhouse built on the legacy of Marvel Comics: the Avengers, Spider-Man, Iron Man and the whole MCU."],
  ["dc", "DC", "DC Comics is one of the largest and oldest American comic book publishers: Batman, Superman, Wonder Woman, the Justice League and more."],
];
const EXPLORE_NAMES = { genre: Object.fromEntries(GENRES.map((g) => [g[0], g[1]])), language: Object.fromEntries(LANGS.map((l) => [l[0], l[1]])),
  category: { bollywood: "Bollywood", chinese: "Chinese", "web-series": "Web Series", "south-indian": "South Indian", korean: "Korean", hollywood: "Hollywood" },
  collection: Object.fromEntries(COLLECTIONS.map((c) => [c[0], c[1]])) };
const exHead = (ic, title, extra = "") => '<div class="ex-head"><span class="ex-ic">' + ic + "</span><h3>" + esc(title) + "</h3>" + extra + "</div>";
const btn = (href, ic, label) => '<a class="ex-btn" href="' + href + '">' + ic + "<span>" + esc(label) + "</span></a>";
function exploreHTML(pages) {
  const s4 = srvOn("s4");
  return '<section class="explore" id="explore">' +
    '<nav class="ex-pager" aria-label="Pages"><span class="ex-pg off">' + icon.left + "Prev</span><span class=\"ex-pg on\">1</span><span class=\"ex-of\">of <b id=\"exPages\">" + (pages || "…") + '</b></span><a class="ex-pg" href="#/c/new?p=2">Next' + icon.right + "</a></nav>" +
    (s4 ? '<div class="ex-box"><div class="ex-title"><i></i><div><h3>Collection Worlds <span class="ex-tag">UNIVERSES</span></h3><p>Movies, series and anime from the big cinematic worlds</p></div></div>' +
      COLLECTIONS.map(([slug, name, about]) => '<a class="ex-world" href="#/x/collection/' + slug + '" data-world="' + slug + '"><div class="ex-wpic"></div><b>' + esc(name) + "</b><p>" + esc(about) + '</p><div class="ex-counts"><span data-n="movie">' + GI(G.tv, "#38d0f0") + '<em>…</em> Movies</span><span data-n="series">' + GI(G.book, "#38d0f0") + '<em>…</em> Series</span><span data-n="anime">' + GI(G.ninja, "#38d0f0") + '<em>…</em> Anime</span></div><span class="ex-total"><em>…</em> Total</span></a>').join("") + "</div>" : "") +
    '<div class="ex-box">' + exHead(GI('<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5"/>', "#a78bfa"), "Categories") + '<div class="ex-grid">' + ECATS.map(([h, l, ic]) => btn(h, ic, l)).join("") + "</div></div>" +
    (s4 ? '<div class="ex-box">' + exHead(GI('<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01"/>', "#fbbf24"), "Genres") +
      '<div class="ex-grid sm">' + GENRES.map(([slug, l, c, k]) => btn("#/x/genre/" + slug, GI(G[k || slug] || G.dot, c), l)).join("") + "</div></div>" +
      '<div class="ex-box">' + exHead(GI('<path d="M4 5h8M8 3v2M5.5 5c0 4 3 7 6.5 8M10.5 5c-.5 3-3 6.5-6.5 8M13 21l4-10 4 10M14.5 18h5"/>', "#38d0f0"), "Languages") +
      '<div class="ex-grid sm">' + LANGS.map(([slug, l, f, k]) => btn("#/x/language/" + slug, f ? flag(f) : GI(G[k], "#38d0f0"), l)).join("") + "</div></div>" : "") +
    "</section>";
}
// Collection cards: a poster and how many movies, series and anime (counted over its pages).
async function fillWorlds() {
  await Promise.all(COLLECTIONS.map(async ([slug]) => {
    const card = document.querySelector('.ex-world[data-world="' + slug + '"]');
    if (!card) return;
    const all = [];
    for (let p = 1; p <= 8; p++) {
      let r = await s4List("/collection/" + slug, p).catch(() => ({ items: [], more: false }));
      // A slow answer on the first page: ask once more before showing 0.
      if (p === 1 && !r.items.length) { await new Promise((ok) => setTimeout(ok, 1500)); r = await s4List("/collection/" + slug, p).catch(() => ({ items: [], more: false })); }
      all.push(...r.items);
      if (!r.more) break;
    }
    if (!card.isConnected) return;
    const n = { movie: 0, series: 0, anime: 0 };
    for (const it of all) n[it.kind === "anime" ? "anime" : it.kind === "movie" ? "movie" : "series"]++;
    card.querySelectorAll("[data-n]").forEach((el) => { el.querySelector("em").textContent = n[el.dataset.n]; });
    card.querySelector(".ex-total em").textContent = all.length;
    const pics = all.filter((x) => x.poster).slice(0, 3);
    card.querySelector(".ex-wpic").innerHTML = pics.map((x) => '<img src="' + esc(thumb(x.poster, 160)) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">').join("");
  }));
}
// One genre, language, category or collection: Cinedor 4's list, page by page.
async function explorePage(group, slug, pageNo) {
  const name = (EXPLORE_NAMES[group] || {})[slug];
  if (!name || !srvOn("s4")) return notFound();
  setNav("");
  const n = Math.max(1, Math.floor(Number(pageNo) || 1));
  const word = { genre: "Genre", language: "Language", category: "Category", collection: "Collection" }[group];
  view.innerHTML = '<div class="page-head"><h1>' + esc(name) + "</h1><p>" + word + " · page " + n + '</p></div><div class="grid" id="grid">' + skeletons(24) + '</div><div id="pagerBox"></div>';
  const token = route.token;
  const r = await s4List("/" + group + "/" + slug, n).catch(() => ({ items: [], more: false }));
  if (token !== route.token) return;
  const items = merge(r.items).filter((x) => !x.adult || partOn("adult"));
  remember(items);
  document.getElementById("grid").innerHTML = items.length ? items.map((it) => card(it)).join("") : '<div class="empty" style="grid-column:1/-1"><b>Nothing here yet</b>Try another one.</div>';
  const href = (x) => "#/x/" + group + "/" + slug + "?p=" + x;
  document.getElementById("pagerBox").innerHTML = '<nav class="ex-pager">' +
    (n > 1 ? '<a class="ex-pg" href="' + href(n - 1) + '">' + icon.left + "Prev</a>" : '<span class="ex-pg off">' + icon.left + "Prev</span>") +
    '<span class="ex-pg on">' + n + "</span>" +
    (r.more ? '<a class="ex-pg" href="' + href(n + 1) + '">Next' + icon.right + "</a>" : '<span class="ex-pg off">Next' + icon.right + "</span>") + "</nav>";
}

// A finger on a poster: the API starts looking for its videos before the page opens.
view.addEventListener("pointerdown", (e) => {
  const a = e.target.closest && e.target.closest('a.card[href^="#/t/"]');
  if (!a || !WEB_PLAY) return;
  const m = a.getAttribute("href").match(/^#\/t\/([^/]+)\/(.+)$/);
  if (!m) return;
  const src = m[1], path = decodeURIComponent(m[2]);
  const it = known.get(src + ":" + path);
  if (it) resolveTitle(it).catch(() => {});
}, { passive: true });

// ---------- start ----------
// Last in the file: a return visit draws the page at once, and every list above must exist by then.
const hadConfig = !!store.get("cd_cfg", null);
const wasDown = !!(cfg.raw.maintenance && cfg.raw.maintenance.enabled);
const ready = loadConfig();
if (hadConfig) router();
ready.then(() => {
  startSite();
  const down = !!(cfg.raw.maintenance && cfg.raw.maintenance.enabled);
  if (!hadConfig || down !== wasDown) router();
});
