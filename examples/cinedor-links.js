/*!
 * CINEDOR Links: adds "Watch" and "Download" buttons to any page.
 *
 * Use:
 *   <div class="cinedor-links" data-title="Avatar" data-year="2009"></div>
 *   <script src="https://official.cinedor-api.workers.dev/links.js" data-key="YOUR_API_KEY"></script>
 *
 * (Loaded from the API itself it needs no data-api. A copy on your own site needs
 *  data-api="https://official.cinedor-api.workers.dev".)
 *
 * Box options (data-...):
 *   data-title   name of the movie or series (needed, unless src + id are given)
 *   data-year    year, helps pick the right title (optional)
 *   data-kind    movie | series | anime (optional)
 *   data-src, data-id   exact title from the API (optional, skips the search)
 *   data-player  inline (default: player opens in the page) | popup (opens in a window over the page)
 *   data-lang    bn = download page in Bangla (optional)
 */
(function () {
  "use strict";
  var me = document.currentScript || (function () { var s = document.getElementsByTagName("script"); return s[s.length - 1]; })();
  var fromSrc = ""; try { fromSrc = me && me.src ? new URL(me.src).origin : ""; } catch (e) {}
  var API = String((me && me.getAttribute("data-api")) || fromSrc || "https://official.cinedor-api.workers.dev").replace(/\/+$/, "");
  var KEY = String((me && me.getAttribute("data-key")) || "");

  var css = ".cdl{font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:inherit;margin:12px 0}" +
    ".cdl-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}" +
    ".cdl-btn{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:10px 18px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;background:#e50914;color:#fff}" +
    ".cdl-btn.cdl-alt{background:#1f1f24;color:#fff}" +
    ".cdl-btn:disabled{opacity:.55;cursor:default}" +
    ".cdl-sel{border:1px solid #33333a;background:#111114;color:#fff;border-radius:999px;padding:9px 14px;font:inherit}" +
    ".cdl-msg{font-size:13px;opacity:.75;margin-top:6px}" +
    ".cdl-player{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:12px;overflow:hidden;margin-top:10px}" +
    ".cdl-player iframe{position:absolute;inset:0;width:100%;height:100%;border:0}" +
    ".cdl-modal{position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:12px}" +
    ".cdl-modal .cdl-player{max-width:1100px;margin:0}" +
    ".cdl-x{position:absolute;top:10px;right:14px;background:none;border:0;color:#fff;font-size:30px;cursor:pointer;line-height:1}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  function get(path) {
    return fetch(API + path, { headers: { "X-Api-Key": KEY } }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "Bad answer from the API" }; });
    });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function norm(t) { return String(t || "").toLowerCase().replace(/\(?\b(19|20)\d{2}\b\)?/g, " ").replace(/[^a-z0-9\u0980-\u09ff]+/g, " ").trim(); }

  // Pick the search result that fits the name, year and kind best.
  function pick(items, title, year, kind) {
    var want = norm(title), best = null, bestScore = -1;
    (items || []).forEach(function (it, i) {
      var n = norm(it.name || it.title), s = 0;
      if (n === want) s += 100; else if (n.indexOf(want) === 0 || want.indexOf(n) === 0) s += 60; else if (n.indexOf(want) >= 0) s += 30; else return;
      if (year && String(it.year) === String(year)) s += 40; else if (year && it.year) s -= 25;
      if (kind && it.kind === kind) s += 15;
      s += (it.also || []).length * 2 - i * 0.1; // on more servers = more links
      if (s > bestScore) { bestScore = s; best = it; }
    });
    return best;
  }

  function Box(root) {
    this.root = root; this.item = null; this.data = null; this.se = 0; this.ep = 0;
    root.classList.add("cdl"); root.innerHTML = "";
    this.row = el("div", "cdl-row"); this.msg = el("div", "cdl-msg", "Loading links...");
    root.appendChild(this.row); root.appendChild(this.msg);
    this.mode = root.getAttribute("data-player") === "popup" ? "popup" : "inline";
    this.find();
  }
  Box.prototype.say = function (t) { this.msg.textContent = t || ""; this.msg.style.display = t ? "" : "none"; };
  Box.prototype.find = function () {
    var self = this, r = this.root;
    var src = r.getAttribute("data-src"), id = r.getAttribute("data-id");
    var title = r.getAttribute("data-title") || "", year = r.getAttribute("data-year") || "", kind = r.getAttribute("data-kind") || "";
    var start = src && id ? Promise.resolve({ src: src, id: id, name: title, year: year, kind: kind || "movie" })
      : get("/search?q=" + encodeURIComponent(title)).then(function (j) {
          if (!j.ok) throw new Error(j.error || "Search failed");
          return pick(j.items, title, year, kind);
        });
    start.then(function (it) {
      if (!it) { self.say("No links found for this title yet."); return; }
      self.item = it;
      var q = "?src=" + encodeURIComponent(it.src) + "&id=" + encodeURIComponent(it.id) + "&name=" + encodeURIComponent(it.name || it.title || "") +
        "&year=" + encodeURIComponent(it.year || "") + "&kind=" + encodeURIComponent(it.kind || "movie");
      return get("/u/resolve" + q).then(function (j) {
        if (!j.ok) { self.say(j.error || "No links found for this title yet."); return; }
        self.data = j; self.draw();
      });
    }).catch(function (e) { self.say(e && e.message ? e.message : "Could not reach the API"); });
  };
  Box.prototype.draw = function () {
    var self = this, j = this.data, row = this.row;
    row.innerHTML = "";
    var seasons = (j.seasons || []).filter(function (s) { return s.season > 0; });
    if (seasons.length) {
      this.seSel = el("select", "cdl-sel"); this.epSel = el("select", "cdl-sel");
      seasons.forEach(function (s) { var o = el("option", null, "Season " + s.season); o.value = s.season; o.setAttribute("data-n", s.episodeCount || 1); self.seSel.appendChild(o); });
      var fillEps = function () {
        var n = +self.seSel.selectedOptions[0].getAttribute("data-n") || 1; self.epSel.innerHTML = "";
        for (var i = 1; i <= n; i++) { var o = el("option", null, "Episode " + i); o.value = i; self.epSel.appendChild(o); }
      };
      this.seSel.onchange = function () { fillEps(); self.closePlayer(); };
      this.epSel.onchange = function () { self.closePlayer(); };
      fillEps(); row.appendChild(this.seSel); row.appendChild(this.epSel);
    }
    var hasStream = !!j.playerUrl && ((j.streamOptions || []).length || (j.episodes || []).length || seasons.length);
    var hasDl = (j.downloadOptions || []).length || (j.episodes || []).length || seasons.length;
    if (hasStream) { var w = el("button", "cdl-btn", "\u25B6 Watch online"); w.type = "button"; w.onclick = function () { self.watch(); }; row.appendChild(w); }
    if (hasDl) { var d = el("button", "cdl-btn cdl-alt", "\u2B07 Download"); d.type = "button"; d.onclick = function () { self.download(d); }; row.appendChild(d); }
    this.say(hasStream || hasDl ? "" : "No links found for this title yet.");
  };
  Box.prototype.playerUrl = function () {
    if (!this.seSel) return Promise.resolve(this.data.playerUrl);
    var it = this.item, se = this.seSel.value, ep = this.epSel.value;
    return get("/u/episode?src=" + encodeURIComponent(it.src) + "&id=" + encodeURIComponent(it.id) + "&se=" + se + "&ep=" + ep + "&name=" + encodeURIComponent(it.name || it.title || ""))
      .then(function (j) { return j.playerUrl || ""; });
  };
  Box.prototype.closePlayer = function () { if (this.box) { this.box.remove(); this.box = null; } };
  Box.prototype.watch = function () {
    var self = this;
    this.closePlayer();
    this.playerUrl().then(function (u) {
      if (!u) { self.say("This episode has no stream yet."); return; }
      var wrap = el("div", "cdl-player"), f = document.createElement("iframe");
      f.src = u; f.allow = "autoplay; fullscreen; picture-in-picture"; f.setAttribute("allowfullscreen", ""); f.referrerPolicy = "origin";
      wrap.appendChild(f);
      if (self.mode === "popup") {
        var m = el("div", "cdl-modal"), x = el("button", "cdl-x", "\u00D7");
        x.type = "button"; x.setAttribute("aria-label", "Close");
        x.onclick = function () { self.closePlayer(); };
        m.onclick = function (e) { if (e.target === m) self.closePlayer(); };
        m.appendChild(x); m.appendChild(wrap); document.body.appendChild(m); self.box = m;
      } else { self.root.appendChild(wrap); self.box = wrap; }
      self.say("");
    });
  };
  // Makes a CINEDOR download page link (/d/...), which lists every quality with the Cinedor file name.
  Box.prototype.download = function (btn) {
    var self = this, it = this.item, win = window.open("about:blank", "_blank"); // open now, or the browser blocks it
    btn.disabled = true;
    var body = { src: it.src, externalId: it.id, title: it.name || it.title, poster: it.poster || "", year: it.year || "", kind: it.kind || "movie" };
    fetch(API + "/links/generate", { method: "POST", headers: { "X-Api-Key": KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        btn.disabled = false;
        if (!j.ok || !j.link) { if (win) win.close(); self.say(j.error || "Could not make the download link"); return; }
        var u = API + j.link.url + (self.root.getAttribute("data-lang") === "bn" ? "&lang=bn" : "");
        if (win) win.location.href = u; else location.href = u;
      })
      .catch(function () { btn.disabled = false; if (win) win.close(); self.say("Could not reach the API"); });
  };

  function boot() {
    var list = document.querySelectorAll(".cinedor-links:not([data-cdl-done])");
    for (var i = 0; i < list.length; i++) { list[i].setAttribute("data-cdl-done", "1"); new Box(list[i]); }
  }
  window.CinedorLinks = { refresh: boot };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
