/* === MATCH-OPEN BEGIN === */
/* the same text in all five engines: shared/match-open.js */
/* Design (owner's order of 24 Dec 2026): a tap on the name of a match, in Auto Parlay or in Tracked Picks, opens its full prediction page: the home page with that match chosen and its table.
   It does what a hand would do there: league, day, match, Run. So the page is the engine's own and nothing is worked out a second way.
   c = { leave(): closes the windows and pauses a run that needs the home page (true when it did), busy(): the engine is still working on another match,
         load(x, day): brings the match list of that league and day (0 today, 1 tomorrow), of(option): { ids, home, away }, same(a, b, x): the same two teams, run(): presses Run }
   x = { league, id, home, away, start } */
(function (root, make) { var m = make(root); if (typeof module === "object" && module.exports) module.exports = m; root.MatchOpen = m; })(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";
  var going = 0, conf = null;
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function name(x) { return (x.home || "?") + " vs " + (x.away || "?"); }
  /* the name as a link; shown: the text when it is not simply "home vs away" */
  function link(x, shown) {
    var t = shown == null ? (x ? name(x) : "? vs ?") : shown; if (!x || !x.league || !(x.id || x.home && x.away)) return esc(t);
    var start = typeof x.start === "number" ? x.start : Date.parse(String(x.start || "")) || Number(x.start) || 0;
    return '<span class="match-open" role="link" tabindex="0" style="cursor:pointer" title="Open the full prediction of this match" data-match-open="' + esc(JSON.stringify({ league: String(x.league), id: String(x.id || ""), home: String(x.home || ""), away: String(x.away || ""), start: start })) + '">' + esc(t) + "</span>";
  }
  var hide = null;
  function say(text, stay) {
    var doc = root.document, el = doc.getElementById("matchOpenNote"); if (hide) { clearTimeout(hide); hide = null; }
    if (!text) { if (el) el.remove(); return; }
    if (!el) { el = doc.createElement("div"); el.id = "matchOpenNote"; el.setAttribute("role", "status"); el.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom, 0px) + 18px);z-index:2147483000;background:#11151c;color:#fff;font-size:13px;font-weight:700;line-height:1.35;padding:12px 14px;border-radius:10px;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.35)"; el.onclick = function () { say(""); }; doc.body.appendChild(el); }
    el.textContent = text; if (!stay) hide = setTimeout(function () { say(""); }, 6000);
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function open(x) {
    if (!conf || !x) return false; var my = ++going;
    if (x.start > 0 && x.start <= Date.now()) { say(name(x) + " has started or is over. Its prediction page is only open before the start."); return false; }
    var paused = conf.leave(); say("Opening " + name(x) + "…", true);
    try {
      for (var i = 0; i < 100 && conf.busy && conf.busy(); i++) await wait(200);
      if (my !== going) return false;
      /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (conf.busy && conf.busy()) { say("The engine is still working on another match. Try " + name(x) + " again in a moment."); return false; }
      var ok = false, days = [dayOf(x.start), 0, 1].filter(function (d, n, all) { return d >= 0 && all.indexOf(d) === n; }), last = null;
      for (var k = 0; k < days.length && !ok; k++) { try { await conf.load(x, days[k]); ok = choose(root.document.getElementById("fixtureSelect"), x); } catch (e) { last = e; } if (my !== going) return false; }
      if (!ok) { say(name(x) + " is not in the match list right now. Try again in a minute." + (last ? " (" + String(last && last.message || last).slice(0, 80) + ")" : "")); return false; }
      await conf.run(); if (my !== going) return false;
      var t = root.document.getElementById("results"); for (var w = 0; w < 200 && t && !(t.offsetHeight && t.rows && t.rows.length > 1) && my === going; w++) await wait(200);
      if (my !== going) return false; say(paused ? "The Auto Parlay run is paused. Open Auto Parlay and tap Resume to go on." : ""); if (t && t.scrollIntoView) t.scrollIntoView({ block: "center", behavior: "smooth" });
      return true;
    } catch (e) { if (my === going) say(name(x) + " could not be opened: " + String(e && e.message || e).slice(0, 120)); return false; }
  }
  /* chooses a match in the list of the home page by its number, else by both names */
  function choose(sel, x) {
    var bare = function (v) { return String(v == null ? "" : v).trim().replace(/^sr:match:/i, ""); }, low = function (v) { return String(v || "").trim().toLowerCase(); };
    var all = Array.prototype.filter.call(sel.options, function (o) { return o.value !== ""; }).map(function (o) { return Object.assign({ o: o }, conf && conf.of ? conf.of(o) : { ids: [o.value, o.dataset.srMatchId], home: o.dataset.home, away: o.dataset.away }); });
    var same = conf && conf.same || function (h, a) { return low(h) === low(x.home) && low(a) === low(x.away); };
    var hit = all.filter(function (f) { return x.id && f.ids.map(bare).indexOf(bare(x.id)) >= 0; })[0] || all.filter(function (f) { return f.home && f.away && same(f.home, f.away, x); })[0];
    if (!hit) return false; sel.value = hit.o.value; if (sel.value !== hit.o.value) return false;
    sel.dispatchEvent(new Event("change", { bubbles: true })); return true;
  }
  function dayOf(t) { if (!(t > 0)) return 0; var a = new Date(), b = new Date(t); a.setHours(12, 0, 0, 0); b.setHours(12, 0, 0, 0); return Math.round((b - a) / 864e5); }
  function start(c) {
    conf = c; if (start.on || !root.document) return; start.on = true;
    var go = function (e) { var t = e.target && e.target.closest && e.target.closest("[data-match-open]"); if (!t) return; if (e.type === "keydown" && e.key !== "Enter") return; e.preventDefault(); e.stopPropagation(); var x = null; try { x = JSON.parse(t.getAttribute("data-match-open")); } catch (_j) {} open(x); };
    root.document.addEventListener("click", go, true); root.document.addEventListener("keydown", go, true);
  }
  return { start: start, open: open, link: link, choose: choose, say: say };
});
/* === MATCH-OPEN END === */
