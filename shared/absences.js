/* === ABSENCES BEGIN === */
/* Design: Who is missing tonight. The server reads the lists of missing players every hour (tools/players-job.mjs) and says for each coming game what the new absences are worth, in points or
   goals. Only what made the engine's own numbers better on past games is in that file, so nothing here has to be judged again. A player who was out for weeks counts for nothing: the last
   games were played without him. Without the file, with an old one, or for a game that is not in it, the prediction is the one without absences. Nothing of it is shown.
   The same file stands in basketball, ice hockey and American football: shared/absences.js, copied into the page as it is.
   window.ABSENCES_CFG = { base: a function that gives the server's address, path: the engine's own route }
   window.engineAbsences.find({ event, a, b, start }) -> { t: on the total, d: on the margin seen from team a, id, at, since: when they last changed } or null */
(function () {
  "use strict";
  var EVERY = 20 * 6e4, AGAIN = 6e4, OLD = 6 * 36e5, NEAR = 36 * 36e5, st = { file: null, at: 0, tried: 0, error: null }, busy = null;
  function pull(force) {
    if (busy) return busy; if (!force && (st.file && Date.now() - st.at < EVERY - AGAIN || st.tried && Date.now() - st.tried < AGAIN)) return Promise.resolve(st.file); st.tried = Date.now();
    busy = (async function () {
      var ctl = new AbortController(), stop = setTimeout(function () { ctl.abort(); }, 15000);
      try { var r = await fetch(String(window.ABSENCES_CFG.base()).replace(/\/+$/, "") + window.ABSENCES_CFG.path + "?players=1", { credentials: "omit", signal: ctl.signal }); if (!r.ok) throw new Error("HTTP " + r.status); var f = await r.json(); if (!f || f.v !== 1 || !Array.isArray(f.games)) throw new Error("not a file of absences"); st.file = f; st.at = Date.now(); st.error = null; }
      catch (e) { st.error = String(e && e.message || e); } finally { clearTimeout(stop); busy = null; }
      return st.file;
    })();
    return busy;
  }
  /* a prediction waits for the newest list, but never longer than ms */
  function ready(ms) { return Promise.race([pull(false), new Promise(function (f) { setTimeout(f, ms || 4000); })]).then(function () { return st.file; }, function () { return st.file; }); }
  function id(x) { return String(x === undefined || x === null ? "" : x).replace(/^sr:(match|competitor):/i, ""); }
  /* a row: { id, start (s), at (ms), h: [every number of the home team], a: [the away team's], t, d }. The team numbers say which side is which; the game's number, or the nearest start, which game */
  function find(m) {
    if (!st.file || !m) return null; var a = id(m.a), b = id(m.b), ev = id(m.event), start = Number(m.start), now = Date.now(), best = null; if (!a || !b || a === b) return null;
    st.file.games.forEach(function (g) {
      /* LOCKED NOTE #283: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (!g || typeof g !== "object" || !(now - Number(g.at) < OLD)) return; var has = function (l, x) { return (Array.isArray(l) ? l : []).map(String).indexOf(x) >= 0; }, side = has(g.h, a) && has(g.a, b) ? 1 : has(g.a, a) && has(g.h, b) ? -1 : 0; if (!side) return;
      var named = ev !== "" && String(g.id) === ev, off = start > 0 ? Math.abs(g.start * 1000 - start) : Infinity; if (!named && !(off < NEAR)) return; if (named) off = -1;
      if (!best || off < best.off) best = { off: off, side: side, g: g };
    });
    if (!best || typeof best.g.t !== "number" || typeof best.g.d !== "number" || !isFinite(best.g.t + best.g.d)) return null;
    return { t: best.g.t, d: best.g.d ? best.side * best.g.d : 0, id: String(best.g.id), at: Number(best.g.at), since: Number(best.g.since) || 0 };
  }
  window.engineAbsences = { state: st, pull: pull, ready: ready, find: find };
  if (typeof document !== "undefined") { setTimeout(function () { pull(false); }, 5000); setInterval(function () { if (!document.hidden) pull(false); }, EVERY); }
})();
/* === ABSENCES END === */
