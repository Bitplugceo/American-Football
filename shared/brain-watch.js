/* === BRAIN-WATCH BEGIN === */
/* Design: How far the brain is. The private brain (tools/brain-open.mjs) runs on the server every hour and leaves a few totals about itself; the Learning page shows them, so its owner can
   follow its test. Nothing here touches a prediction. The same file stands in all five engines: shared/brain-watch.js, copied into the page as it is.
   window.BRAIN_WATCH_CFG = { base: a function that gives the server's address, path: the engine's own route }     window.engineBrain.rows() -> [[name, text], ...] as plain text */
(function () {
  "use strict";
  var EVERY = 30 * 6e4, AGAIN = 6e4, OLD = 5 * 36e5, st = { file: null, at: 0, tried: 0, error: null }, busy = null;
  function pull(force) {
    if (busy) return busy; if (!force && (st.file && Date.now() - st.at < EVERY - AGAIN || Date.now() - st.tried < AGAIN)) return Promise.resolve(st.file); st.tried = Date.now();
    busy = (async function () {
      var ctl = new AbortController(), stop = setTimeout(function () { ctl.abort(); }, 15000);
      try { var r = await fetch(String(window.BRAIN_WATCH_CFG.base()).replace(/\/+$/, "") + window.BRAIN_WATCH_CFG.path + "?brain=1", { credentials: "omit", signal: ctl.signal }); if (!r.ok) throw new Error("HTTP " + r.status); var f = await r.json(); if (!f || f.v !== 1 || !(f.at > 0)) throw new Error("not a status file"); st.file = f; st.at = Date.now(); st.error = null; }
      catch (e) { st.error = String(e && e.message || e); } finally { clearTimeout(stop); busy = null; }
      return st.file;
    })();
    return busy;
  }
  var num = function (x) { return Number(x || 0).toLocaleString(); }, pts = function (x) { return (x > 0 ? "+" : "") + (100 * x).toFixed(1); }, when = function (t) { return new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
  function rows() {
    pull(false); var f = st.file; if (!f) return [["Brain", st.error && !/HTTP 40[13]/.test(st.error) ? "could not be read from the server (" + st.error + ")" : "being read from the server; open this page again in a moment"]];
    var live = f.state === "LIVE", out = [["Brain", (live ? "PROVEN on its own test picks" : "TESTING itself, nothing is proven yet") + ". It changes no pick you see."], ["Games with a finished test pick", num(f.games) + " of " + num(f.need)]];
    out.push(["Games learnt with lines to the end", num(f.learnt) + (f.learnt < f.enough ? " (it needs " + num(f.enough) + " before it makes test picks)" : "")]);
    if (f.picks > 0) out.push(["Finished test picks", num(f.picks) + (f.graded > 0 ? "; won " + num(f.won) + " of " + num(f.graded) + " (" + (100 * f.won / f.graded).toFixed(1) + "%)" : "")]); if (f.gain !== null && f.gain !== undefined) out.push(["Better than the bookmaker's own chance by", pts(f.gain) + " ±" + (100 * (f.se || 0)).toFixed(1) + " points (it needs +" + (100 * f.goal).toFixed(1) + ")"]);
    out.push(["Test picks waiting for their game", num(f.waiting)]); if (f.ideas) out.push(["Patterns it looks for in past games", num(f.ideas.tried) + " tried, " + num(f.ideas.testing) + " in their last test on new games, " + num(f.ideas.live) + " proven"]);
    out.push(["Last run", when(f.at) + (Date.now() - st.at > 2 * EVERY ? ". This is what the page read last, at " + when(st.at) + (st.error ? "; a newer one could not be read (" + st.error + ")" : "; a newer one is being read, open this page again in a moment") : st.at - f.at > OLD ? ". That is long ago: it should run every hour" : "")]); return out;
  }
  window.engineBrain = { state: st, pull: pull, rows: rows };
  if (typeof document !== "undefined") { setTimeout(function () { pull(false); }, 6000); setInterval(function () { if (!document.hidden) pull(false); }, EVERY); }
})();
/* === BRAIN-WATCH END === */
