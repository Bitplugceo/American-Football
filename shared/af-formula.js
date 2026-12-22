/* === AF-FORMULA BEGIN === */
/* Design: The one formula of the American football engine. The app, its learner and the backtest on past seasons all work with this file, so a setting that
   was proven is the setting that plays. The app carries a copy in index.html (node tools/sync-formula.mjs). Points count with overtime, as the bookmaker's
   markets do. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api; else root.AFFormula = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function fin(x) { return typeof x === "number" && isFinite(x); }
  function mean(a) { var s = 0, i; for (i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : NaN; }
  /* Design: every pick carries the version of the formula that made it: a number, and a code made from the formula's own text, so no change goes unseen */
  function codeId(parts) {
    var s = parts.map(function (f) { return (typeof f === "string" ? f : typeof f === "function" ? String(f) : JSON.stringify(f)).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, ""); }).join("|"), h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36);
  }
  var NO = 1, ID = NO + ".draft";
  return { NO: NO, ID: ID, fin: fin, mean: mean, codeId: codeId };
});
/* === AF-FORMULA END === */
