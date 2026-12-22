/* === AF-FORMULA BEGIN === */
/* Design: The one formula of the American football engine. The app, its learner and the backtest on past seasons all work with this file, so a setting that
   was proven is the setting that plays. The app carries a copy in index.html (node tools/sync-formula.mjs). Points count with overtime, as the bookmaker's
   markets do. A game is two numbers: the points of both teams together (t) and the home side less the away side (d). They start from the bookmaker's own
   line, and our number moves them only as far as past games have shown that our difference to a line is real. From the two numbers come the chances of
   every score, and from those the chance of every line of every market. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api; else root.AFFormula = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var MARKETS = ["ft", "h1", "tth", "tta", "hcp"], MAX = 80;
  function fin(x) { return typeof x === "number" && isFinite(x); }
  function mean(a) { var s = 0, i; for (i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : NaN; }
  function sd(a) { if (a.length < 2) return NaN; var m = mean(a); return Math.sqrt(a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (a.length - 1)); }

  /* Design: Football is not a smooth curve. A side scores 3 or 7 at a time, so 20, 24 and 27 points happen far more often than 22 or 25, and a game is
     decided by 3 points twice as often as by 2 or 4. st, sm: the spread of the total and of the margin around the expected ones, and how it grows with ten
     more expected points (gt, gm); u: how much more or less often than the smooth curve a side ends on 0, 1, 2 ... points; w: the same for the winner's
     margin; half: the points before half time: share of the total, points per point of margin, spread, and how often each total happens. Fitted on 9,693
     games before July 2024 around the bookmakers' last lines, and held on the 3,118 since. */
  var SHAPE = {
    nfl: { st: 13.86, sm: 13.01, gt: 0.055, gm: -0.03, u: [2.97, 0.02, 0.05, 2.57, 0.01, 0.05, 1.4, 1.8, 0.1, 0.94, 2.35, 0.16, 0.51, 1.45, 1.13, 0.35, 1.25, 1.8, 0.25, 0.65, 1.64, 0.9, 0.53, 1.07, 1.54, 0.36, 0.74, 1.47, 0.88, 0.46, 1.07, 1.52, 0.31, 0.75, 1.31, 0.94, 0.43, 0.93, 1.56, 0.32, 0.66, 1.26, 1.39, 0.56, 0.7, 1.87, 0.29, 0.59, 1.45, 1.55, 0.35, 0.95, 1.75, 0.39, 0.73, 1.23, 2.11, 0.36, 0.74, 1.95, 0.37, 0.44, 1.4, 2.38, 0.53, 0.69, 2.03, 0.54, 0.79, 1.28, 1.64, 0.76, 0.78, 0.99, 0.76, 0.78, 0.81, 1.92, 1.06, 0.89, 0.92], w: [0.08, 0.83, 0.99, 2.17, 0.73, 0.97, 1.28, 1.32, 0.96, 0.45, 0.94, 0.54, 0.54, 0.54, 1.2, 0.6, 0.96, 0.97, 0.83, 0.66, 0.9, 0.98, 0.62, 0.91, 1.15, 0.77, 0.92, 0.88, 1.28, 0.93, 0.93, 1.38, 0.8, 0.99, 1.33, 1.48, 0.65, 1.2, 1.53, 1.12, 0.95, 0.96, 1.36, 0.56, 0.82, 1.39, 0.96, 0.79, 1.11, 1.99, 1.25, 0.82, 1.98, 0.94, 0.73, 1.89, 1.7, 0.99, 0.9, 1.65, 1.03, 1.35, 1.15, 1.09, 0.88, 0.9, 1.06, 0.92, 0.94, 0.94, 0.94], half: { t: 0.495, d: 0.1, s: 8.8, w: [] } },
    ncaaf: { st: 15.68, sm: 15.21, gt: 0.06, gm: 0.02, u: [3.05, 0.02, 0.07, 2.46, 0.01, 0.02, 1.22, 2.43, 0.07, 0.58, 2.32, 0.1, 0.39, 1.57, 2.02, 0.3, 0.91, 1.87, 0.18, 0.52, 1.45, 1.34, 0.46, 0.98, 1.88, 0.21, 0.56, 1.37, 1.2, 0.4, 0.95, 1.75, 0.2, 0.51, 1.26, 1.27, 0.31, 0.76, 1.6, 0.29, 0.58, 1.32, 1.45, 0.37, 0.7, 2.02, 0.24, 0.51, 1.36, 1.63, 0.38, 0.75, 1.8, 0.36, 0.67, 1.24, 2.12, 0.33, 0.75, 1.97, 0.35, 0.43, 1.42, 2.42, 0.51, 0.68, 2.09, 0.52, 0.78, 1.29, 1.65, 0.75, 0.77, 0.99, 0.74, 0.77, 0.79, 2, 1.07, 0.89, 0.91], w: [0.02, 0.91, 1, 2.21, 0.7, 0.99, 1.11, 1.62, 0.82, 0.43, 1.1, 0.62, 0.46, 0.62, 1.13, 0.63, 0.83, 1.09, 0.92, 0.81, 0.75, 1.18, 0.64, 0.82, 1.29, 0.78, 0.75, 0.89, 1.23, 0.96, 0.88, 1.29, 0.77, 0.99, 1.35, 1.3, 0.71, 1.04, 1.48, 1.18, 0.8, 0.92, 1.38, 0.5, 0.8, 1.41, 0.98, 0.79, 1.13, 2, 1.24, 0.81, 2, 0.94, 0.72, 1.95, 1.73, 0.99, 0.89, 1.7, 1.03, 1.38, 1.16, 1.09, 0.87, 0.89, 1.06, 0.91, 0.94, 0.94, 0.94], half: { t: 0.495, d: 0.1, s: 10.9, w: [] } }
  };
  function spread(K, t) { var x = (Math.max(30, Math.min(80, t)) - 48) / 10; return [K.st * Math.exp(K.gt * x), K.sm * Math.exp(K.gm * x)]; }
  /* the chances of every score around an expected total t and margin d: { home, away: points of each side; total: of both; margin: home less away, from
     -80 (first) to 80; half: total before half time; t, d } */
  function scores(lk, t, d) {
    var K = SHAPE[lk] || SHAPE.nfl, s = spread(K, t), n = MAX, i, h, a, pt = [], pd = [], home = [], away = [], total = [], margin = [], all = 0;
    for (i = 0; i <= 2 * n; i++) { var x = (i - t) / s[0], y = (i - n - d) / s[1]; pt[i] = Math.exp(-0.5 * x * x); pd[i] = Math.exp(-0.5 * y * y); total[i] = 0; margin[i] = 0; if (i <= n) { home[i] = 0; away[i] = 0; } }
    for (h = 0; h <= n; h++) { var uh = K.u[h] || 0.9; for (a = 0; a <= n; a++) { var m = h > a ? h - a : a - h, p = pt[h + a] * pd[n + h - a] * uh * (K.u[a] || 0.9) * (K.w[m] || 0.94); all += p; home[h] += p; away[a] += p; total[h + a] += p; margin[n + h - a] += p; } }
    function part(v) { for (var j = 0; j < v.length; j++) v[j] /= all; return v; }
    return { lk: lk, t: t, d: d, home: part(home), away: part(away), total: part(total), margin: part(margin), half: halfOf(K, t, d) };
  }
  function halfOf(K, t, d) { var H = K.half, mu = H.t * t + H.d * Math.abs(d), out = [], all = 0, k; for (k = 0; k <= MAX; k++) { var x = (k - mu) / H.s; out[k] = Math.exp(-0.5 * x * x) * (H.w[k] || 1); all += out[k]; } for (k = 0; k <= MAX; k++) out[k] /= all; return out; }
  /* the list of a market and where its first entry stands */
  function listOf(m, mk) { return mk === "ft" ? [m.total, 0] : mk === "h1" ? [m.half, 0] : mk === "tth" ? [m.home, 0] : mk === "tta" ? [m.away, 0] : [m.margin, -MAX]; }
  /* the chances over and under a line, and exactly on it. The handicap's line is the margin the home side has to beat */
  function chance(m, mk, line) { var l = listOf(m, mk), o = 0, u = 0, e = 0, L = Number(line) - l[1]; for (var k = 0; k < l[0].length; k++) { if (k > L + 1e-9) o += l[0][k]; else if (k < L - 1e-9) u += l[0][k]; else e += l[0][k]; } return { over: o, under: u, push: e }; }
  function expected(m, mk) { var l = listOf(m, mk), s = 0; for (var k = 0; k < l[0].length; k++) s += (k + l[1]) * l[0][k]; return s; }
  /* chance that a side wins when a push gives the money back */
  function over(m, mk, line) { var c = chance(m, mk, line); return c.over / Math.max(1e-9, c.over + c.under); }

  /* the bookmaker's own numbers: the total and margin around which his main lines are an even bet. A line that is missing leaves our number in its place */
  function bookNumbers(lk, lines, x) {
    var t = fin(lines.ft) ? lines.ft : x ? x.t : NaN, d = fin(lines.hcp) ? lines.hcp : x ? x.d : NaN; if (!fin(t) || !fin(d)) return null;
    for (var round = 0; round < 2; round++) {
      if (fin(lines.ft)) t = even(function (v) { return over(scores(lk, v, d), "ft", lines.ft); }, t);
      if (fin(lines.hcp)) d = even(function (v) { return over(scores(lk, t, v), "hcp", lines.hcp); }, d);
    }
    return { t: t, d: d, own: { t: !fin(lines.ft), d: !fin(lines.hcp) } };
  }
  /* the value at which f is one half; f grows with it */
  function even(f, at) { var a = at - 6, b = at + 6; for (var i = 0; i < 9; i++) { var c = (a + b) / 2; if (f(c) < 0.5) a = c; else b = c; } return (a + b) / 2; }

  /* Design: How much of our difference to a line is real. Measured on past games beside the bookmakers' first line (days before) and their last one (at the
     start), and measured again every day by tools/ratings-job.mjs, whose newest numbers go before these. t: total, d: margin, each [first line, last line];
     part: how much of the gap between a line for one side, or for the first half, and what the game's own two lines say about it is real */
  var TRUST = { nfl: { t: [0, 0], d: [0.14, 0] }, ncaaf: { t: [0.29, 0.14], d: [0.11, 0.02] }, part: 0.5 };
  function trustOf(T, lk, what, hours) { var k = ((T && T[lk]) || TRUST[lk] || TRUST.nfl)[what], early = Math.max(0, Math.min(1, (fin(hours) ? hours : 0) / 96)); return k[1] + (k[0] - k[1]) * early; }
  /* a game: x: our numbers { t, d } or null; lines: the bookmaker's main lines by market; hours: until the start; T: the newest trust */
  function honest(lk, x, lines, hours, T) {
    var b = bookNumbers(lk, lines, x); if (!b) return null; var kt = x && !b.own.t ? trustOf(T, lk, "t", hours) : 0, kd = x && !b.own.d ? trustOf(T, lk, "d", hours) : 0;
    var m = scores(lk, b.t + (x ? kt * (x.t - b.t) : 0), b.d + (x ? kd * (x.d - b.d) : 0)); m.book = b; m.ours = x || null; m.trust = { t: kt, d: kd, part: T && fin(T.part) ? T.part : TRUST.part }; m.lines = lines; return m;
  }
  /* the honest chance over a line of a market. For the total and the margin it is read from the scores. For one side's points and the first half the
     bookmaker has a line of his own: there the chance starts at one half, and only part of the gap counts */
  function honestOver(m, mk, line) {
    var p = over(m, mk, line), own = m.lines && m.lines[mk]; if (mk === "ft" || mk === "hcp" || !fin(own)) return p; var shift = own - shiftTo(m, mk, own), k = m.trust.part;
    /* the line at which the scores call his line even; between it and his own line the truth is thought to stand */
    return over(m, mk, line) + (1 - k) * (overAt(m, mk, line - shift) - p);
  }
  function overAt(m, mk, line) { var a = Math.floor(line), w = line - a, lo = over(m, mk, a - 0.5 + (w >= 0.5 ? 1 : 0)), hi = over(m, mk, a + 0.5 + (w >= 0.5 ? 1 : 0)), f = w >= 0.5 ? w - 0.5 : w + 0.5; return lo + (hi - lo) * f; }
  /* the line at which the scores say one half */
  function shiftTo(m, mk, near) { var a = near - 30, b = near + 30; for (var i = 0; i < 14; i++) { var c = (a + b) / 2; if (overAt(m, mk, c) > 0.5) a = c; else b = c; } return (a + b) / 2; }

  /* Design: what the app did before it had ratings: a team's points for and against come from its last ten games, each measured against that opponent's own
     last ten and the home side, and pulled toward the league's average, which counts for four games. n: the league's numbers, games: the app's lists */
  var LAST = { shrink: 4 };
  function rate(games, n, half) {
    var avg = Number(half ? n.avgTeamH1 : n.avgTeam), he = Number(half ? n.homeEdgeH1 : n.homeEdge) || 0, off = [], def = [];
    (games || []).forEach(function (g) {
      var pf = half ? g.pf1 : g.pf, pa = half ? g.pa1 : g.pa; if (!fin(pf) || !fin(pa)) return; var oa = half ? g.oppPA1 : g.oppPA, of = half ? g.oppPF1 : g.oppPF, v = g.home === true && !g.ns ? 1 : g.home === false && !g.ns ? -1 : 0;
      off.push(pf - (fin(oa) ? oa - avg : 0) - v * he / 2); def.push(pa - (fin(of) ? of - avg : 0) + v * he / 2);
    });
    var k = off.length, w = k / (k + LAST.shrink); return { n: k, off: k ? avg + w * (mean(off) - avg) : avg, def: k ? avg + w * (mean(def) - avg) : avg };
  }
  function lastTen(n, gH, gA, neutral) {
    var hv = neutral ? 0 : 1, avg = Number(n.avgTeam), H = rate(gH, n, false), A = rate(gA, n, false), he = Number(n.homeEdge) || 0, h = Math.max(3, avg + (H.off - avg) + (A.def - avg) + hv * he / 2), a = Math.max(3, avg + (A.off - avg) + (H.def - avg) - hv * he / 2);
    return fin(h) && fin(a) ? { t: h + a, d: h - a, h: h, a: a, n: Math.min(H.n, A.n) } : null;
  }

  /* Design: every pick carries the version of the formula that made it: a number, and a code made from the formula's own text, so no change goes unseen */
  function codeId(parts) {
    var s = parts.map(function (f) { return (typeof f === "string" ? f : typeof f === "function" ? String(f) : JSON.stringify(f)).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, ""); }).join("|"), h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36);
  }
  var NO = 2, ID = NO + "." + codeId([SHAPE, LAST, spread, scores, halfOf, listOf, chance, over, bookNumbers, even, trustOf, honest, honestOver, overAt, shiftTo, rate, lastTen]);
  return { NO: NO, ID: ID, MARKETS: MARKETS, MAX: MAX, SHAPE: SHAPE, TRUST: TRUST, fin: fin, mean: mean, sd: sd, scores: scores, chance: chance, expected: expected, over: over, bookNumbers: bookNumbers, honest: honest, honestOver: honestOver, trustOf: trustOf, lastTen: lastTen, rate: rate, codeId: codeId };
});
/* === AF-FORMULA END === */
