// Full-screen web player.
// Films: MP4 copies play directly; HLS goes through the Cinedor 2 relay. Copies the browser cannot
// show (HEVC on most desktop browsers plays sound with no picture) are tried last.
// Settings sheet: Quality, Audio (tracks, dialogue boost, sound booster), Subs (tracks, own file,
// sync delay, style) and More (speed, screen fit, lock screen, picture in picture).
import { relay, cfg, store, site } from "./api.js";

const $ = (id) => document.getElementById(id);
const box = $("player");
const video = $("video");
const pTitle = $("pTitle"), pMenu = $("pMenu"), pBody = $("pSheetBody"), pDown = $("pDown"), pMsg = $("pMsg");
const pNext = $("pNext"), pClose = $("pClose"), pGear = $("pGear"), pCC = $("pCC"), pLock = $("pLock");
const pQText = $("pQText"), pAText = $("pAText"), pSText = $("pSText"), pSub = $("pSub"), pRate = $("pRate");
const pTap = $("pTap"), pFlash = $("pFlash"), pBig = $("pBig"), pPlay = $("pPlay"), pMute = $("pMute"), pTime = $("pTime"), pLive = $("pLive");
const pSeek = $("pSeek"), pFill = $("pFill"), pBuf = $("pBuf"), pFull = $("pFull");
const pBack10 = $("pBack10"), pFwd10 = $("pFwd10"), pSubFile = $("pSubFile");
const pPromo = $("pPromo");

let hls = null;
let now = null; // { key, options, cur, live, lang, dl, onNext, onProgress }
let lastSave = 0;
let loadTimer = 0;
let backTo = null;

export const qNum = (q) => {
  const m = String(q || "").match(/(\d{3,4})/);
  return m ? Number(m[1]) : /4k|uhd/i.test(q) ? 2160 : /auto/i.test(q) ? 9999 : 0;
};
export const isHevc = (label) => /hevc|x265|h\.?265/i.test(label || "");
export const hevcOk = (() => {
  try {
    const v = document.createElement("video");
    return !!(v.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"') ||
      (window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"')));
  } catch (e) { return false; }
})();

const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function msg(text, err) {
  pMsg.hidden = !text;
  pMsg.innerHTML = text ? (err ? "" : '<span class="spin"></span>') + "<span>" + esc(text) + "</span>" : "";
  pMsg.classList.toggle("err", !!err);
}

// Which copy to try first: one the browser can show, best quality first; HLS (needs the relay) after.
// Phones start at 720p (starts much faster than 1080p); a quality picked by hand is remembered.
function target() {
  const saved = Number(store.get("cd_q", 0));
  if (saved) return saved;
  // A slow or data-saving connection starts at 480p: a big copy may not even begin there.
  const net = navigator.connection || {};
  if (net.saveData || /(^|-)2g|3g/.test(net.effectiveType || "") || (net.downlink && net.downlink < 1.5)) return 480;
  return Math.min(screen.width, screen.height) < 700 || innerWidth < 900 ? 720 : 1080;
}
function rank(o) {
  if (now && now.live) return 0;
  const q = qNum(o.label), t = target();
  let r = q === 9999 ? 400 : q <= t ? t - q : (q - t) * 2;
  if (o.hls) r += 5000;
  if (isHevc(o.label) && !hevcOk) r += 20000;
  return r;
}

/** Opens the player with a spinner while the copies are still being found. */
export function preparePlayer(title, extra = {}) {
  place(extra);
  pTitle.textContent = title;
  msg("Loading…");
}
function place(extra) {
  if (extra.inline) { extra.inline.appendChild(box); box.classList.add("inline"); }
  else { document.body.appendChild(box); box.classList.remove("inline"); document.body.style.overflow = "hidden"; }
  box.hidden = false;
  showControls();
}
export function play(title, options, extra = {}) {
  backTo = document.activeElement;
  // On a title page the player sits inside the page; live TV opens full screen.
  place(extra);
  pTitle.textContent = title;
  box.classList.toggle("live", !!extra.live);
  pLive.hidden = !extra.live;
  setRate(1);
  pNext.hidden = !extra.onNext;
  closeMenu();
  setLock(false);
  custom = null;
  subPick = store.get("cd_sub_on", false) ? "auto" : "off";
  const seen = new Set();
  const list = options.filter((o) => o && o.url && !seen.has(o.url) && seen.add(o.url));
  now = { key: extra.key, dl: extra.dl || [], options: list, live: !!extra.live, lang: extra.lang || langIn(title), onNext: extra.onNext, onProgress: extra.onProgress, onFail: extra.onFail, dlName: extra.dlName || title, cur: -1 };
  list.sort((a, b) => rank(a) - rank(b));
  if (!list.length) {
    pDown.hidden = true;
    msg("This video isn’t available right now. Try again later or watch in the app.", true);
    return;
  }
  const at = extra.at > 0 ? extra.at : extra.key ? (store.get("cd_pos", {})[extra.key] || 0) : 0;
  load(0, at, 0);
  pClose.focus();
}

// ---------- names ----------
const LANGS = ["Bangla", "Hindi", "English", "Tamil", "Telugu", "Malayalam", "Kannada", "Urdu", "Korean", "Japanese", "Chinese", "Spanish", "French", "Arabic", "Turkish", "Punjabi", "Marathi"];
const LANG_CODES = { bn: "Bangla", ben: "Bangla", hi: "Hindi", hin: "Hindi", en: "English", eng: "English", ta: "Tamil", tam: "Tamil", te: "Telugu", tel: "Telugu", ml: "Malayalam", mal: "Malayalam", kn: "Kannada", kan: "Kannada", ur: "Urdu", urd: "Urdu", ko: "Korean", kor: "Korean", ja: "Japanese", jpn: "Japanese", zh: "Chinese", chi: "Chinese", zho: "Chinese", es: "Spanish", spa: "Spanish", fr: "French", fre: "French", fra: "French", ar: "Arabic", ara: "Arabic", tr: "Turkish", tur: "Turkish" };
function langIn(t) {
  t = String(t || "");
  if (/bengali|bangla/i.test(t)) return "Bangla";
  return LANGS.find((l) => new RegExp("\\b" + l + "\\b", "i").test(t)) || "";
}
function trackName(t, n) {
  const name = String((t && (t.name || t.label)) || "").trim();
  const code = String((t && (t.lang || t.language)) || "").toLowerCase().split("-")[0];
  if (name && !/^(und|track ?\d*|audio ?\d*|subtitle ?\d*)$/i.test(name)) return name;
  return LANG_CODES[code] || (code && code !== "und" ? code.toUpperCase() : "Track " + (n + 1));
}
const shortQ = (label) => { const q = qNum(label); return q && q !== 9999 ? q + "p" : String(label || "").slice(0, 14); };

// ---------- top chips ----------
function hlsLevelText() {
  if (!hls || !hls.levels || !hls.levels.length) return "";
  const lv = hls.levels[hls.currentLevel >= 0 ? hls.currentLevel : hls.nextLoadLevel] || null;
  return lv && lv.height ? lv.height + "p" : "";
}
function drawChips() {
  const o = now && now.options[now.cur];
  if (!o) { pQText.textContent = "—"; } else if (o.hls) {
    const h = hlsLevelText();
    pQText.textContent = hls && hls.autoLevelEnabled === false ? h || "Auto" : "Auto" + (h ? " (" + h + ")" : "");
  } else pQText.textContent = shortQ(o.label);
  const a = audioList();
  pAText.textContent = (a.find((x) => x.on) || a[0] || { name: "Original" }).name;
  const s = subList().find((x) => x.on);
  pSText.textContent = s ? s.name : "Off";
  pCC.classList.toggle("on", !!s);
}
function drawDown() {
  const o = now && now.options[now.cur];
  // A plain-named copy (Cinedor 3) of the nearest quality is used for the download when there is one.
  const q = o ? qNum(o.label) : 0;
  const alt = now && now.dl.length ? now.dl.slice().sort((a, b) => Math.abs(qNum(a.quality) - q) - Math.abs(qNum(b.quality) - q))[0] : null;
  // Only a Recommended (plain-name) file downloads from the player; other copies are in the app.
  pDown.hidden = !o || now.live || !alt;
  if (alt) { pDown.href = alt.url; pDown.dataset.dl = alt.url; pDown.dataset.n = now.dlName + " " + (alt.quality || ""); }
}
function drawMenu() {
  drawChips();
  drawDown();
  if (!pMenu.hidden) drawTab();
}

// ---------- audio: tracks, dialogue boost, sound booster ----------
function audioList() {
  if (hls && hls.audioTracks && hls.audioTracks.length > 1) {
    return hls.audioTracks.map((t, i) => ({ name: trackName(t, i), on: i === hls.audioTrack, pick: () => { hls.audioTrack = i; } }));
  }
  const at = video.audioTracks;
  if (at && at.length > 1) {
    return Array.from(at).map((t, i) => ({ name: trackName(t, i), on: t.enabled, pick: () => { Array.from(at).forEach((x, n) => (x.enabled = n === i)); } }));
  }
  // Other language copies of the same film: picking one plays that copy from the same second.
  if (now && now.dubs && now.dubs.length > 1) {
    return now.dubs.map((d) => ({ name: d.name, on: d.path === now.dubPath, pick: () => { if (d.path !== now.dubPath && now.onDub) now.onDub(d, video.currentTime || 0); } }));
  }
  return [{ name: (now && now.lang) || "Original", on: true, pick: () => {} }];
}
/** The film's language copies for the Audio menu (see dubsOnS2). */
export function setDubs(list, onDub, current) {
  if (!now || now.live) return;
  now.dubs = list || [];
  now.onDub = onDub;
  now.dubPath = current;
  drawChips();
  drawMenu();
}
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const AC = window.AudioContext || window.webkitAudioContext;
let fx = null; // the Web Audio chain, built the first time a boost is turned on
let boost = 1, dialog = false;
function fxOk() {
  const o = now && now.options[now.cur];
  return !!AC && !IOS && !!o && !now.live && !o.noCors;
}
function fxBuild() {
  if (fx) return fx;
  const ctx = new AC();
  const src = ctx.createMediaElementSource(video);
  const low = ctx.createBiquadFilter(); low.type = "lowshelf"; low.frequency.value = 180;
  const voice = ctx.createBiquadFilter(); voice.type = "peaking"; voice.frequency.value = 2600; voice.Q.value = 0.9;
  const air = ctx.createBiquadFilter(); air.type = "peaking"; air.frequency.value = 900; air.Q.value = 1.2;
  const gain = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  src.connect(low); low.connect(air); air.connect(voice); voice.connect(gain); gain.connect(comp); comp.connect(ctx.destination);
  fx = { ctx, low, voice, air, gain, comp };
  return fx;
}
function fxApply() {
  if (!fx && boost === 1 && !dialog) return;
  const f = fxBuild();
  if (f.ctx.state === "suspended") f.ctx.resume().catch(() => {});
  const t = f.ctx.currentTime;
  // Dialogue boost: lift the voice range, calm the bass.
  f.low.gain.setTargetAtTime(dialog ? -7 : 0, t, 0.05);
  f.voice.gain.setTargetAtTime(dialog ? 6 : 0, t, 0.05);
  f.air.gain.setTargetAtTime(dialog ? 2.5 : 0, t, 0.05);
  f.gain.gain.setTargetAtTime(boost, t, 0.05);
  // The compressor keeps loud parts from cracking when sound is raised.
  const on = boost > 1 || dialog;
  f.comp.threshold.value = on ? -16 : 0;
  f.comp.ratio.value = on ? 6 : 1;
  f.comp.knee.value = on ? 12 : 0;
  f.comp.attack.value = 0.004;
  f.comp.release.value = 0.2;
}

// ---------- subtitles ----------
// Cues are drawn by the player itself, so they can be moved in time (sync) and styled.
let custom = null; // { name, cues: [{ s, e, t }] } from a file on the device
let subPick = "off"; // "off" | "custom" | "auto" (first track) | track index
let subDelay = 0;
let subStyle = store.get("cd_sub_style", { size: "m", bg: true });
function textTracks() {
  return Array.from(video.textTracks || []).filter((t) => t.kind === "subtitles" || t.kind === "captions");
}
function subList() {
  const list = [];
  if (hls && hls.subtitleTracks && hls.subtitleTracks.length) {
    hls.subtitleTracks.forEach((t, i) => list.push({ id: "h" + i, name: trackName(t, i), on: subPick !== "off" && subPick !== "custom" && hls.subtitleTrack === i, pick: () => { hls.subtitleTrack = i; } }));
  } else {
    textTracks().forEach((t, i) => list.push({ id: "t" + i, name: trackName(t, i), on: subPick !== "off" && subPick !== "custom" && t.mode !== "disabled", pick: () => { textTracks().forEach((x, n) => (x.mode = n === i ? "hidden" : "disabled")); } }));
  }
  if (custom) list.push({ id: "c", name: custom.name, on: subPick === "custom", custom: true, pick: () => {} });
  return list;
}
function subsOff() {
  if (hls) hls.subtitleTrack = -1;
  textTracks().forEach((x) => (x.mode = "disabled"));
}
function pickSub(id) {
  const s = subList().find((x) => x.id === id);
  if (!s) { subPick = "off"; subsOff(); store.set("cd_sub_on", false); }
  else {
    if (!s.custom) { subPick = id; s.pick(); } else { subsOff(); subPick = "custom"; }
    store.set("cd_sub_on", true);
  }
  drawSub();
  drawMenu();
}
// A new copy loaded: keep subtitles on if they were on.
function subAuto() {
  if (subPick === "custom") return;
  const l = subList().filter((x) => !x.custom);
  if (subPick === "off" || !l.length) { subsOff(); return; }
  const want = store.get("cd_sub_lang", "English");
  const s = l.find((x) => x.name.toLowerCase().indexOf(want.toLowerCase()) >= 0) || l[0];
  subPick = s.id; s.pick();
}
function liveCues() {
  if (subPick === "off") return null;
  if (subPick === "custom") return custom ? custom.cues : null;
  const t = textTracks().find((x) => x.mode !== "disabled");
  if (!t || !t.cues) return null;
  if (t.mode === "showing") t.mode = "hidden"; // the player draws them itself
  return Array.from(t.cues).map((c) => ({ s: c.startTime, e: c.endTime, t: c.text }));
}
let lastSubHtml = "";
function drawSub() {
  const cues = liveCues();
  let html = "";
  if (cues) {
    const t = video.currentTime - subDelay;
    const on = cues.filter((c) => c.s <= t && t < c.e);
    html = on.map((c) => esc(String(c.t).replace(/<[^>]+>/g, "")).replace(/\n/g, "<br>")).join("<br>");
  }
  if (html !== lastSubHtml) { pSub.innerHTML = html ? "<span>" + html + "</span>" : ""; lastSubHtml = html; }
  pSub.className = "p-sub size-" + subStyle.size + (subStyle.bg ? " bg" : "");
}
["timeupdate", "seeked"].forEach((ev) => video.addEventListener(ev, drawSub));
setInterval(() => { if (!box.hidden && !video.paused && subPick !== "off") drawSub(); }, 150);

const toSec = (h, m, s, ms) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(String(ms || 0).padEnd(3, "0").slice(0, 3)) / 1000;
function parseSubs(text) {
  const cues = [];
  const re = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|$)/g;
  const src = String(text).replace(/\r/g, "").replace(/^﻿/, "");
  let m;
  while ((m = re.exec(src))) {
    const t = m[9].trim();
    if (t) cues.push({ s: toSec(m[1], m[2], m[3], m[4]), e: toSec(m[5], m[6], m[7], m[8]), t });
  }
  return cues;
}
pSubFile.addEventListener("change", () => {
  const f = pSubFile.files && pSubFile.files[0];
  if (!f) return;
  f.text().then((txt) => {
    const cues = parseSubs(txt);
    pSubFile.value = "";
    if (!cues.length) { flash("No subtitles found in that file"); return; }
    custom = { name: f.name.replace(/\.(srt|vtt)$/i, "").slice(0, 28) || "My subtitles", cues };
    pickSub("c");
  });
});

// ---------- speed, screen fit, lock ----------
function setRate(r) {
  video.playbackRate = r;
  pRate.hidden = r === 1;
  pRate.textContent = r + "×";
}
const FITS = { fit: "contain", fill: "cover", stretch: "fill" };
function setFit(k) {
  if (!FITS[k]) k = "fit";
  video.style.objectFit = FITS[k];
  store.set("cd_fit", k);
}
setFit(store.get("cd_fit", "fit"));
let lockT = 0;
function setLock(on) {
  box.classList.toggle("locked", on);
  pLock.hidden = !on;
  if (on) { closeMenu(); box.classList.remove("show"); peekLock(); }
  else { showControls(); }
}
function peekLock() {
  box.classList.add("lock-peek");
  clearTimeout(lockT);
  lockT = setTimeout(() => box.classList.remove("lock-peek"), 2600);
}
pLock.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!box.classList.contains("lock-peek")) { peekLock(); return; }
  setLock(false);
});
function flash(text) {
  pFlash.textContent = text;
  pFlash.className = "p-flash mid";
  pFlash.hidden = false;
  clearTimeout(jump.t);
  jump.t = setTimeout(() => { pFlash.hidden = true; }, 1400);
}

// ---------- volume and brightness ----------
// Volume: the video's own volume (phones keep their side buttons too). Brightness: the picture only.
const pVol = $("pVol"), pLevel = $("pLevel"), pLevelFill = $("pLevelFill"), pLevelText = $("pLevelText");
let bright = 1;
function setBright(v, quiet) {
  bright = Math.max(0.2, Math.min(1.5, v));
  video.style.filter = bright === 1 ? "" : "brightness(" + bright.toFixed(2) + ")";
  if (!quiet) level("sun", (bright - 0.2) / 1.3, Math.round(bright * 100) + "%");
}
function setVol(v, quiet) {
  v = Math.max(0, Math.min(1, v));
  video.volume = v;
  video.muted = v === 0;
  if (autoMuted && v > 0) autoMuted = false;
  if (!quiet) level("vol", v, Math.round(v * 100) + "%");
}
let levelT = 0;
function level(kind, frac, text) {
  pLevel.className = "p-level " + kind;
  pLevel.hidden = false;
  pLevelFill.style.height = Math.round(Math.max(0, Math.min(1, frac)) * 100) + "%";
  pLevelText.textContent = text;
  clearTimeout(levelT);
  levelT = setTimeout(() => { pLevel.hidden = true; }, 900);
}
pVol.addEventListener("input", () => setVol(Number(pVol.value) / 100, true));
video.addEventListener("volumechange", () => { pVol.value = String(Math.round((video.muted ? 0 : video.volume) * 100)); pVol.style.setProperty("--v", pVol.value + "%"); });
// Swipe up or down: left side brightness, right side volume.
let sw = null;
box.addEventListener("touchstart", (e) => {
  if (e.touches.length !== 1 || box.classList.contains("locked") || !pMenu.hidden || e.target.closest("button, a, input, .p-sheet, .p-seek")) { sw = null; return; }
  const t = e.touches[0], r = box.getBoundingClientRect();
  sw = { x: t.clientX, y: t.clientY, h: r.height, left: t.clientX - r.left < r.width / 2, on: false, b: bright, v: video.muted ? 0 : video.volume };
}, { passive: true });
box.addEventListener("touchmove", (e) => {
  if (!sw) return;
  const t = e.touches[0], dy = sw.y - t.clientY, dx = Math.abs(t.clientX - sw.x);
  if (!sw.on) {
    if (Math.abs(dy) < 12 || dx > Math.abs(dy)) { if (dx > 24) sw = null; return; }
    if (!sw.left && IOS) { sw = null; return; } // iPhones do not let a page set the volume
    sw.on = true;
  }
  e.preventDefault();
  const d = dy / Math.max(140, sw.h * 0.8);
  if (sw.left) setBright(sw.b + d * 1.3); else setVol(sw.v + d);
}, { passive: false });
box.addEventListener("touchend", () => { if (sw && sw.on) { sw.swiped = Date.now(); lastSwipe = Date.now(); } sw = null; });
let lastSwipe = 0;
// Two fingers inside the player: spread apart -> Fit, Zoom, Stretch; pinch together -> back the other way.
let pinch = 0;
const fingers = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
const FIT_ORDER = ["fit", "fill", "stretch"];
const FIT_SAY = { fit: "Fit", fill: "Zoom", stretch: "Stretch" };
box.addEventListener("touchstart", (e) => { if (e.touches.length === 2) { pinch = fingers(e); sw = null; } }, { passive: true });
box.addEventListener("touchmove", (e) => {
  if (e.touches.length !== 2 || !pinch) return;
  e.preventDefault();
  const d = fingers(e) - pinch;
  if (Math.abs(d) < 40) return;
  const at = Math.max(0, FIT_ORDER.indexOf(store.get("cd_fit", "fit")));
  const k = FIT_ORDER[Math.max(0, Math.min(2, at + (d > 0 ? 1 : -1)))];
  setFit(k);
  flash(FIT_SAY[k]);
  pinch = 0; // one step per gesture
}, { passive: false });
box.addEventListener("touchend", (e) => { if (e.touches.length < 2) pinch = 0; });

// ---------- settings sheet ----------
let tab = "q";
const row = (attrs, main, sub, on) =>
  '<button type="button" class="p-opt' + (on ? " on" : "") + '" ' + attrs + ' aria-pressed="' + !!on + '"><b>' + esc(main) + "</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") + '<i class="tick"></i></button>';
const chip = (attrs, text, on) => '<button type="button" class="p-pill' + (on ? " on" : "") + '" ' + attrs + ' aria-pressed="' + !!on + '">' + esc(text) + "</button>";
const kbps = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1) + " Mbps" : Math.round(b / 1e3) + " kbps");

function drawTab() {
  pMenu.querySelectorAll("[role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
  let h = "";
  const o = now && now.options[now.cur];
  if (tab === "q") {
    if (o && o.hls && hls && hls.levels && hls.levels.length > 1) {
      const auto = hls.autoLevelEnabled;
      h += '<p class="p-group">This stream</p>';
      h += row('data-lv="-1"', "Auto", "Picks the best for your internet" + (auto && hlsLevelText() ? " · now " + hlsLevelText() : ""), auto);
      hls.levels.map((l, i) => ({ l, i })).sort((a, b) => (b.l.height || 0) - (a.l.height || 0)).forEach(({ l, i }) => {
        h += row('data-lv="' + i + '"', (l.height ? l.height + "p" : "Level " + (i + 1)), l.bitrate ? kbps(l.bitrate) : "", !auto && hls.currentLevel === i);
      });
    }
    const opts = now ? now.options.map((x, i) => ({ x, i })).sort((a, b) => qNum(b.x.label) - qNum(a.x.label)) : [];
    if (opts.length > 1 || !(o && o.hls)) {
      if (h) h += '<p class="p-group">Other copies</p>';
      opts.forEach(({ x, i }) => {
        const name = x.hls ? "Auto" + (i === now.cur && hlsLevelText() ? " (" + hlsLevelText() + ")" : "") : shortQ(x.label);
        const sub = [x.size, x.hls ? "Adjusts to your internet" : "", isHevc(x.label) && !hevcOk ? "May show no picture here" : ""].filter(Boolean).join(" · ");
        h += row('data-i="' + i + '"', name, sub, i === now.cur);
      });
    }
    if (!h) h = '<p class="p-note">Only one quality for this video.</p>';
    if (now && !now.live && !now.options.some((x) => qNum(x.label) >= 1080 && qNum(x.label) !== 9999)) h += '<p class="p-note">Want Full HD 1080p? Every quality is in the Cinedor app.</p>';
  } else if (tab === "a") {
    const a = audioList();
    h += '<p class="p-group">Language</p>' + a.map((x, i) => row('data-at="' + i + '"', x.name, "", x.on)).join("");
    if (a.length < 2 && now && !now.live) h += '<p class="p-note">This copy has one language. Other dubs are in the Cinedor app.</p>';
    if (fxOk()) {
      h += '<p class="p-group">Sound</p>';
      h += '<button type="button" class="p-switch' + (dialog ? " on" : "") + '" data-dialog aria-pressed="' + dialog + '"><span><b>Dialogue Boost</b><small>Clearer voices, softer bass</small></span><i></i></button>';
      h += '<div class="p-line"><span><b>Sound Booster</b><small>Louder than the device limit</small></span></div><div class="p-pills">' +
        [1, 1.5, 2.5].map((v) => chip('data-boost="' + v + '"', Math.round(v * 100) + "%", boost === v)).join("") + "</div>";
    } else if (now && !now.live) {
      h += '<p class="p-note">Dialogue Boost and Sound Booster aren’t available for this video in this browser.</p>';
    }
  } else if (tab === "s") {
    const l = subList();
    h += row('data-sub="off"', "Off", "", !l.some((x) => x.on));
    l.forEach((x) => (h += row('data-sub="' + x.id + '"', x.name, x.custom ? "From your device" : "", x.on)));
    h += '<button type="button" class="p-opt add" data-subfile><b>Add from device</b><span>.srt or .vtt file</span></button>';
    if (!l.length) h += '<p class="p-note">This video has no subtitles of its own. You can add a subtitle file from your device.</p>';
    h += '<p class="p-group">Sync</p><div class="p-step"><button type="button" data-delay="-0.5" aria-label="Show earlier">−</button><b>' +
      (subDelay > 0 ? "+" : "") + subDelay.toFixed(1) + ' s</b><button type="button" data-delay="0.5" aria-label="Show later">+</button>' +
      (subDelay ? '<button type="button" class="p-reset" data-delay="0">Reset</button>' : "") + "</div>";
    h += '<p class="p-group">Style</p><div class="p-pills">' +
      [["s", "Small"], ["m", "Medium"], ["l", "Large"]].map(([k, n]) => chip('data-size="' + k + '"', n, subStyle.size === k)).join("") +
      chip("data-subbg", "Shade", subStyle.bg) + "</div>";
  } else {
    h += '<p class="p-group">Speed</p><div class="p-pills">' +
      [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => chip('data-rate="' + r + '"', r === 1 ? "Normal" : r + "×", video.playbackRate === r)).join("") + "</div>";
    h += '<p class="p-group">Brightness</p><div class="p-slide"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v1M12 20v1M3 12h1M20 12h1"/></svg><input type="range" min="20" max="150" step="1" value="' + Math.round(bright * 100) + '" data-bright aria-label="Brightness"><b>' + Math.round(bright * 100) + '%</b></div>';
    if (!IOS) h += '<p class="p-group">Volume</p><div class="p-slide"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/></svg><input type="range" min="0" max="100" step="1" value="' + Math.round((video.muted ? 0 : video.volume) * 100) + '" data-volume aria-label="Volume"><b>' + Math.round((video.muted ? 0 : video.volume) * 100) + '%</b></div>';
    const fit = store.get("cd_fit", "fit");
    h += '<p class="p-group">Screen fit</p><div class="p-pills">' +
      [["fit", "Fit"], ["fill", "Zoom"], ["stretch", "Stretch"]].map(([k, n]) => chip('data-fit="' + k + '"', n, fit === k)).join("") + "</div>";
    h += '<p class="p-group">Screen</p>';
    h += '<button type="button" class="p-opt" data-lock><b>Lock screen</b><span>Stops taps while you watch</span></button>';
    if (document.pictureInPictureEnabled && video.requestPictureInPicture)
      h += '<button type="button" class="p-opt" data-pip><b>Picture in picture</b><span>Keep watching in a small window</span></button>';
  }
  pBody.innerHTML = h;
}

pBody.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.bright !== undefined) setBright(Number(t.value) / 100, true);
  if (t.dataset.volume !== undefined) setVol(Number(t.value) / 100, true);
  const out = t.parentElement && t.parentElement.querySelector("b");
  if (out) out.textContent = t.value + "%";
});
pBody.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !now) return;
  e.stopPropagation();
  const d = b.dataset;
  if (d.lv !== undefined) {
    const i = Number(d.lv);
    if (hls) { if (i < 0) hls.currentLevel = -1; else hls.currentLevel = i; }
    setTimeout(drawMenu, 50);
  } else if (d.i !== undefined) {
    const i = Number(d.i);
    const q = qNum(now.options[i].label);
    if (q && q !== 9999) store.set("cd_q", q);
    closeMenu();
    if (i !== now.cur) load(i, video.currentTime || 0, 0, undefined, true);
  } else if (d.at !== undefined) {
    const a = audioList()[Number(d.at)];
    if (a) a.pick();
    setTimeout(drawMenu, 50);
  } else if (d.dialog !== undefined) {
    dialog = !dialog; fxApply(); drawTab();
  } else if (d.boost) {
    boost = Number(d.boost); fxApply(); drawTab();
  } else if (d.sub) {
    if (d.sub !== "off") { const s = subList().find((x) => x.id === d.sub); if (s && !s.custom) store.set("cd_sub_lang", s.name); }
    pickSub(d.sub === "off" ? "" : d.sub);
  } else if (d.subfile !== undefined) {
    pSubFile.click();
  } else if (d.delay !== undefined) {
    subDelay = Number(d.delay) === 0 ? 0 : Math.round((subDelay + Number(d.delay)) * 10) / 10;
    drawSub(); drawTab();
  } else if (d.size) {
    subStyle = { ...subStyle, size: d.size }; store.set("cd_sub_style", subStyle); drawSub(); drawTab();
  } else if (d.subbg !== undefined) {
    subStyle = { ...subStyle, bg: !subStyle.bg }; store.set("cd_sub_style", subStyle); drawSub(); drawTab();
  } else if (d.rate) {
    setRate(Number(d.rate)); drawTab();
  } else if (d.fit) {
    setFit(d.fit); drawTab();
  } else if (d.lock !== undefined) {
    setLock(true);
  } else if (d.pip !== undefined) {
    closeMenu();
    (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(() => {});
  }
});

function openMenu(kind) {
  tab = kind || tab;
  pMenu.hidden = false;
  box.classList.add("menu-open");
  pGear.setAttribute("aria-expanded", "true");
  drawTab();
  showControls();
  (pMenu.querySelector('[role=tab][aria-selected="true"]') || pMenu.querySelector("button"))?.focus({ preventScroll: true });
}
function closeMenu() {
  pMenu.hidden = true;
  box.classList.remove("menu-open");
  pGear.setAttribute("aria-expanded", "false");
  showControls();
}
pMenu.querySelectorAll("[role=tab]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); tab = b.dataset.tab; drawTab(); }));
$("pSheetX").addEventListener("click", (e) => { e.stopPropagation(); closeMenu(); });
box.querySelectorAll(".p-tag").forEach((b) => b.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!pMenu.hidden && tab === b.dataset.tab) closeMenu(); else openMenu(b.dataset.tab);
}));
pGear.addEventListener("click", (e) => { e.stopPropagation(); pMenu.hidden ? openMenu(tab === "s" ? "q" : tab) : closeMenu(); });
pCC.addEventListener("click", (e) => { e.stopPropagation(); !pMenu.hidden && tab === "s" ? closeMenu() : openMenu("s"); });

function load(i, at, tries, direct, chosen) {
  const opt = now.options[i];
  now.cur = i;
  drawMenu();
  msg("Loading…");
  if (hls) { hls.destroy(); hls = null; }
  video.onerror = null;
  video.onloadedmetadata = null;
  video.removeAttribute("src");
  // Films load with CORS so Dialogue Boost and Sound Booster can work; live channels as they are.
  if (now.live || opt.noCors) video.removeAttribute("crossorigin"); else video.crossOrigin = "anonymous";
  lastSubHtml = "";
  pSub.innerHTML = "";
  const fail = (stuck) => {
    clearTimeout(loadTimer);
    if (!now || now.cur !== i) return;
    // A copy that refuses CORS: try it once more without (sound boost then stays off for it).
    if (stuck !== true && !opt.hls && !opt.noCors && !now.live && !fx) { opt.noCors = true; load(i, at, tries, direct, chosen); return; }
    if (opt.hls && direct === false && window.Hls && Hls.isSupported()) { load(i, at, tries, true, chosen); return; }
    // A copy the person picked that fails: say so instead of jumping elsewhere.
    if (!chosen && i + 1 < now.options.length && tries < 6) { load(i + 1, video.currentTime || at, tries + 1); return; }
    // Every copy failed: the title page can still offer its other servers.
    if (!chosen && now.onFail && !now.failed) { now.failed = true; now.onFail(); return; }
    msg(now && now.live ? "This channel isn’t playing right now. Try another channel, or watch in the Cinedor app." : "This video isn’t playing. Pick another quality, or watch in the Cinedor app.", true);
  };
  // A copy that never starts (stuck on loading) is given up after a while so the next one is tried.
  clearTimeout(loadTimer);
  // Phones on a slow connection need longer to read the start of a big MKV file.
  loadTimer = setTimeout(() => { if (now && now.cur === i && video.readyState < 1) fail(true); }, now.live ? 20000 : 25000);
  const ready = () => {
    clearTimeout(loadTimer);
    if (!now || now.cur !== i) return;
    // Sound but no picture: this browser cannot show this copy. Phones often report the picture
    // size only once the first frame is out, so this is judged a few seconds into playback.
    if (!now.live && !opt.hls && video.videoWidth === 0) {
      const look = () => {
        if (!now || now.cur !== i) { video.removeEventListener("timeupdate", look); return; }
        if (video.currentTime < 3) return;
        video.removeEventListener("timeupdate", look);
        if (video.videoWidth === 0 && video.videoHeight === 0) fail(true);
      };
      video.addEventListener("timeupdate", look);
    }
    msg("");
    promo();
    subAuto();
    drawMenu();
    if (at > 5 && !now.live) { try { video.currentTime = at; } catch (e) {} }
    video.play().catch(() => {});
  };
  // Live channels try their own address first; film HLS goes through the relay first.
  if (direct === undefined) direct = now.live;
  if (opt.hls && window.Hls && Hls.isSupported()) {
    hls = new Hls({
      maxBufferLength: 30,
      manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 1, fragLoadingMaxRetry: 1,
      xhrSetup(xhr, url) { if (!direct && url.indexOf(cfg.s2) !== 0) xhr.open("GET", relay(url, opt.ref), true); },
    });
    hls.subtitleDisplay = false; // the player draws subtitles itself
    [Hls.Events.LEVEL_SWITCHED, Hls.Events.AUDIO_TRACK_SWITCHED, Hls.Events.AUDIO_TRACKS_UPDATED, Hls.Events.SUBTITLE_TRACK_SWITCH].forEach((ev) => hls.on(ev, drawMenu));
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => { subAuto(); drawMenu(); });
    hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal) fail(); });
    hls.on(Hls.Events.MANIFEST_PARSED, ready);
    hls.loadSource(opt.url);
    hls.attachMedia(video);
  } else {
    video.onloadedmetadata = ready;
    video.onerror = fail;
    video.src = opt.hls && !direct ? relay(opt.url, opt.ref) : opt.url;
  }
}

// "Watch in Full HD in the app": shown once at the start of each film for a few seconds.
let promoTimer = 0;
function promo() {
  if (!pPromo || !now || now.live || now.promoed) return;
  // Website Admin → Popup → the player's App promo: off, or its own words and link.
  const pm = (site.c.saved && site.c.popups && site.c.popups.promo) || null;
  if (pm && pm.on === false) return;
  if (pm) {
    const b = pPromo.querySelector(".p-promo-tx b"), sp = pPromo.querySelector(".p-promo-tx span"), go = pPromo.querySelector("#pPromoGo");
    if (b && pm.text) b.textContent = pm.text;
    if (sp && pm.sub) sp.textContent = pm.sub;
    if (go && pm.button) go.textContent = pm.button;
    const link = pm.link || (site.c.apps && site.c.apps.phone);
    if (go && link) go.href = link;
  }
  now.promoed = true;
  pPromo.hidden = false;
  requestAnimationFrame(() => pPromo.classList.add("on"));
  clearTimeout(promoTimer);
  promoTimer = setTimeout(hidePromo, 9000);
  sayPromo();
}
// The same line said out loud, like the app's voice (the Admin's Voice switch turns it off).
// A Bangla voice is used when the phone has one, else the clearest English voice.
const SAY_BN = "ফুল এইচডি তে এই মুভিটি দেখতে চাইলে, সিনেডর অ্যাপ ইনস্টল করুন।";
const SAY_EN = "To watch this movie in Full HD, install the Cinedor app.";
function sayPromo() {
  const v = cfg.raw && cfg.raw.voiceIntro;
  if ((v && v.enabled === false) || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
  try {
    const voices = speechSynthesis.getVoices();
    const bn = voices.find((x) => /^bn/i.test(x.lang));
    const en = voices.find((x) => /^en/i.test(x.lang) && /google|natural|neural|samantha/i.test(x.name)) || voices.find((x) => /^en/i.test(x.lang));
    const u = new SpeechSynthesisUtterance(bn ? SAY_BN : SAY_EN);
    u.lang = bn ? bn.lang : "en-US";
    if (bn || en) u.voice = bn || en;
    u.rate = bn ? 0.95 : 1;
    // The film plays quietly while Cinedor is talking.
    const was = video.volume;
    u.onstart = () => { video.volume = Math.min(was, 0.25); };
    u.onend = u.onerror = () => { video.volume = was; };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch (e) {}
}
if (window.speechSynthesis) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); } catch (e) {} }
function hidePromo() {
  clearTimeout(promoTimer);
  if (!pPromo) return;
  pPromo.classList.remove("on");
  setTimeout(() => { if (!pPromo.classList.contains("on")) pPromo.hidden = true; }, 400);
}
if (pPromo) {
  $("pPromoX").onclick = (e) => { e.stopPropagation(); hidePromo(); };
  pPromo.addEventListener("click", (e) => e.stopPropagation());
}

// Silent start: the first 3.5 seconds of a film play without sound (the source's voice line
// sits there), also after a jump back to the start. A video the viewer muted stays muted.
const SILENT_SECONDS = 3.5;
let autoMuted = false;
function silentStart() {
  if (!now || now.live) { if (autoMuted) { video.muted = false; autoMuted = false; } return; }
  if (video.currentTime < SILENT_SECONDS) {
    if (!video.muted) { video.muted = true; autoMuted = true; }
  } else if (autoMuted) {
    video.muted = false;
    autoMuted = false;
  }
}
["play", "playing", "seeking", "seeked", "timeupdate", "loadedmetadata"].forEach((ev) => video.addEventListener(ev, silentStart));
video.addEventListener("volumechange", () => { if (autoMuted && !video.muted) autoMuted = false; });

video.addEventListener("timeupdate", () => {
  if (!now || now.live || !now.key || !video.duration) return;
  const t = Date.now();
  if (t - lastSave < 4000) return;
  lastSave = t;
  const pos = store.get("cd_pos", {});
  pos[now.key] = video.currentTime > video.duration - 30 ? 0 : Math.floor(video.currentTime);
  store.set("cd_pos", pos);
  if (now.onProgress) now.onProgress(video.currentTime / video.duration);
});
video.addEventListener("waiting", () => { if (now && !pMsg.classList.contains("err")) msg("Loading…"); });
video.addEventListener("playing", () => { if (!pMsg.classList.contains("err")) msg(""); });
video.addEventListener("ended", () => { if (now && now.onNext) now.onNext(); });
pNext.addEventListener("click", () => { if (now && now.onNext) now.onNext(); });

/** Every copy and every other server failed. */
export function showFail() { msg("This video isn’t playing. Pick another quality, or watch in the Cinedor app.", true); }
export function closePlayer() {
  clearTimeout(loadTimer);
  hidePromo();
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
  if (box.hidden) return;
  const wasInline = box.classList.contains("inline");
  const holder = wasInline && box.parentElement ? box.parentElement.closest(".watch") : null;
  if (fsEl()) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {} }
  if (hls) { hls.destroy(); hls = null; }
  video.pause();
  video.onerror = null;
  video.onloadedmetadata = null;
  video.removeAttribute("src");
  video.load();
  box.hidden = true;
  box.classList.remove("inline");
  document.body.appendChild(box);
  if (holder) holder.hidden = true;
  closeMenu();
  setLock(false);
  pSub.innerHTML = "";
  lastSubHtml = "";
  document.body.style.overflow = "";
  now = null;
  if (!wasInline && backTo && backTo.focus) backTo.focus();
}
pClose.addEventListener("click", closePlayer);
document.addEventListener("click", (e) => {
  if (!pMenu.hidden && !pMenu.contains(e.target) && !pGear.contains(e.target) && !pCC.contains(e.target) && !e.target.closest(".p-tag")) closeMenu();
});
document.addEventListener("keydown", (e) => {
  if (box.hidden || (box.classList.contains("inline") && !box.contains(document.activeElement))) return;
  if (e.key === "Escape" || e.key === "Backspace" || e.key === "GoBack") {
    e.preventDefault();
    if (box.classList.contains("locked")) { peekLock(); return; }
    if (!pMenu.hidden) { closeMenu(); pGear.focus(); } else closePlayer();
    return;
  }
  if (box.classList.contains("locked")) { peekLock(); return; }
  if (document.activeElement === video || document.activeElement === document.body) {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); video.paused ? video.play() : video.pause(); }
    if (e.key === "ArrowRight") { e.preventDefault(); video.currentTime += 10; }
    if (e.key === "ArrowLeft") { e.preventDefault(); video.currentTime -= 10; }
    if (e.key === "f") toggleFull();
    if (e.key === "m") video.muted = !video.muted;
    if (e.key === "ArrowUp") { e.preventDefault(); setVol((video.muted ? 0 : video.volume) + 0.1); }
    if (e.key === "ArrowDown") { e.preventDefault(); setVol((video.muted ? 0 : video.volume) - 0.1); }
    showControls();
  }
});

// ---------- own controls ----------
const fmt = (t) => {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = Math.floor(t % 60);
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(sec).padStart(2, "0");
};
let seeking = false;
function drawTime() {
  const d = video.duration;
  const t = seeking ? (Number(pSeek.value) / 1000) * (d || 0) : video.currentTime;
  pTime.textContent = fmt(t) + " / " + fmt(d);
  const pct = d ? (t / d) * 100 : 0;
  pFill.style.width = pct + "%";
  if (!seeking) pSeek.value = String(Math.round(pct * 10));
  let end = 0;
  for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 1) end = Math.max(end, video.buffered.end(i));
  pBuf.style.width = d ? Math.min(100, (end / d) * 100) + "%" : "0";
}
["timeupdate", "durationchange", "progress", "loadedmetadata", "seeked"].forEach((ev) => video.addEventListener(ev, drawTime));
// The small player takes the video's own shape, so the picture fills it (no black bars).
pSeek.addEventListener("input", () => { seeking = true; drawTime(); showControls(); });
pSeek.addEventListener("change", () => {
  seeking = false;
  if (video.duration) video.currentTime = (Number(pSeek.value) / 1000) * video.duration;
});
function drawPlay() {
  box.classList.toggle("paused", video.paused);
  const label = video.paused ? "Play" : "Pause";
  pPlay.setAttribute("aria-label", label);
  pBig.setAttribute("aria-label", label);
}
["play", "pause", "playing", "ended"].forEach((ev) => video.addEventListener(ev, () => { drawPlay(); showControls(); }));
const toggle = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
pPlay.onclick = toggle;
pBig.onclick = (e) => { e.stopPropagation(); toggle(); };
function jump(sec) {
  if (!now || now.live || box.classList.contains("locked")) return;
  video.currentTime = Math.max(0, Math.min((video.duration || 0) - 1, video.currentTime + sec));
  pFlash.textContent = (sec > 0 ? "+" : "") + sec + "s";
  pFlash.className = "p-flash " + (sec > 0 ? "right" : "left");
  pFlash.hidden = false;
  clearTimeout(jump.t);
  jump.t = setTimeout(() => { pFlash.hidden = true; }, 600);
}
pBack10.onclick = (e) => { e.stopPropagation(); jump(-10); showControls(); };
pFwd10.onclick = (e) => { e.stopPropagation(); jump(10); showControls(); };
function drawMute() { box.classList.toggle("muted", video.muted); pMute.setAttribute("aria-label", video.muted ? "Unmute" : "Mute"); }
video.addEventListener("volumechange", drawMute);
pMute.onclick = () => { video.muted = !video.muted; if (!video.muted && autoMuted) autoMuted = false; };

// Full screen on the whole player (keeps our controls); phones turn sideways when they can.
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function toggleFull() {
  if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  const req = box.requestFullscreen || box.webkitRequestFullscreen;
  if (req) {
    Promise.resolve(req.call(box)).then(() => { try { screen.orientation.lock("landscape").catch(() => {}); } catch (e) {} }).catch(() => {});
  } else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
}
pFull.onclick = toggleFull;
document.addEventListener("fullscreenchange", () => { box.classList.toggle("full", !!fsEl()); if (!fsEl()) { try { screen.orientation.unlock(); } catch (e) {} } });
document.addEventListener("webkitfullscreenchange", () => box.classList.toggle("full", !!fsEl()));
video.addEventListener("dblclick", () => { if (!box.classList.contains("locked")) toggleFull(); });


// Controls fade out while playing; a tap or mouse move brings them back.
let hideT = 0;
function showControls() {
  box.classList.add("show");
  clearTimeout(hideT);
  hideT = setTimeout(() => { if (!video.paused && pMenu.hidden && !seeking) box.classList.remove("show"); }, 3200);
  if (box.classList.contains("locked")) box.classList.remove("show");
}
box.addEventListener("mousemove", showControls);
box.addEventListener("keydown", showControls);
// Tap: show or hide the controls. Double tap on the left or right side: back or forward 10 s.
let lastTap = 0, tapT = 0;
pTap.addEventListener("click", (e) => {
  if (box.classList.contains("locked")) { peekLock(); return; }
  if (!pMenu.hidden) { closeMenu(); return; }
  if (Date.now() - lastSwipe < 400) return;
  const t = Date.now();
  const r = box.getBoundingClientRect();
  const side = e.clientX - r.left < r.width / 3 ? -1 : e.clientX - r.left > (r.width * 2) / 3 ? 1 : 0;
  if (t - lastTap < 300 && side) { clearTimeout(tapT); lastTap = 0; jump(side * 10); return; }
  lastTap = t;
  clearTimeout(tapT);
  tapT = setTimeout(() => {
    if (e.pointerType === "mouse" || !matchMedia("(hover: none)").matches) { toggle(); showControls(); return; }
    if (box.classList.contains("show") && !video.paused) { box.classList.remove("show"); } else showControls();
  }, side ? 260 : 0);
});
video.addEventListener("contextmenu", (e) => e.preventDefault());
// No "save video" / "copy video address" menu anywhere on the player (long press or right click).
box.addEventListener("contextmenu", (e) => { if (!e.target.closest("input")) e.preventDefault(); });
box.addEventListener("dragstart", (e) => e.preventDefault());
drawPlay();
drawMute();
if (video.textTracks) video.textTracks.addEventListener("addtrack", () => { if (!hls) { subAuto(); drawMenu(); } });
if (video.audioTracks && video.audioTracks.addEventListener) video.audioTracks.addEventListener("addtrack", () => drawMenu());
