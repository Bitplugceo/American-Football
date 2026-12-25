/* === DATA-QUALITY BEGIN === */
/* the same text in all five engines: shared/data-quality.js */
/* Design: the DQ badge beside the grade, the same on every screen. It says how much there was to look at, not how good the pick is:
   H enough recent games of both sides and past meetings, M enough recent games but no meetings (or few games with meetings), L little of both.
   dq = [tier, meetings]: tier "full" / "thin" / "insufficient" as the engine counted its recent games, meetings 1 or 0. It is saved with every prediction, so each screen shows the same. */
(function (root, make) { var d = make(root); if (typeof module === "object" && module.exports) module.exports = d; root.DataQuality = d; })(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";
  var low = function (v) { return String(v == null ? "" : v).toLowerCase(); }, TIERS = { full: 2, thin: 1, insufficient: 0 };
  /* LOCKED NOTE #157: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function make(tier, met) { tier = low(tier); return Object.prototype.hasOwnProperty.call(TIERS, tier) ? [tier, met ? 1 : 0] : null; }
  /* from the number of recent games of the side with fewer of them */
  function count(games, met, full) { return make(games >= (full || 8) ? "full" : games >= 5 ? "thin" : "insufficient", met); }
  /* what a pick carries, in any of the forms the engines keep it */
  function pack(p) {
    if (!p) return null; if (Array.isArray(p.dq)) return make(p.dq[0], p.dq[1]);
    var q = p.dataQuality; if (q && q.tier) return make(q.tier, q.h2h);
    var x = p.diagnostics || {}, half = /^(h1|q1|q2)/.test(low(p.marketKey)), g = p.godsEyeMemory || {};
    var tier = p.sampleTier || (half ? x.h1SampleTier || x.sampleTier : x.ftSampleTier || x.sampleTier) || g.sampleTier, met = p.hasH2H != null ? p.hasH2H : half && x.h1HasH2H != null ? x.h1HasH2H : x.ftHasH2H != null ? x.ftHasH2H : x.hasH2H != null ? x.hasH2H : g.hasH2H != null ? g.hasH2H : p.snapshot && p.snapshot.hasH2H;
    return make(tier, met);
  }
  function level(d) { if (!d) return ""; var n = TIERS[d[0]] + (d[1] ? 1 : 0); return !TIERS[d[0]] ? "LOW" : n >= 3 ? "HIGH" : n === 2 ? "MEDIUM" : "LOW"; }
  function why(d) { var c = root.DATA_QUALITY_CFG || {}; return "Recent games: " + (d[0] === "full" ? (c.full || "8 or more for each") : d[0] === "thin" ? (c.thin || "5 to 7 (few)") : "too few") + " · Past meetings: " + (d[1] ? "yes" : "none recent"); }
  function html(p) { try { var d = pack(p), l = level(d); return l ? ' <span class="dq-badge dq-' + (l === "MEDIUM" ? "med" : low(l)) + '" title="' + why(d) + '">DQ ' + l.charAt(0) + "</span>" : ""; } catch (_e) { return ""; } }
  return { make: make, count: count, pack: pack, level: function (p) { return level(pack(p)); }, why: why, html: html };
});
/* === DATA-QUALITY END === */
