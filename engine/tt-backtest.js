/* Table tennis engine v3: point-in-time backtest, parameter fitting and promotion gates. Pure (no I/O).

   Replay rule: a match is predicted at its start time t using only matches KNOWN before t. A match is
   known at its knowledge time: finalAt when it was ingested live (within 6 h of the start), otherwise
   (backfilled history) start + 2 h. At equal times the prediction comes first. The best-of used for a
   prediction is the league's format profile from earlier matches only, never the match's own result.
   Parameters are fitted on the training window only; evidence comes from the later test window only. */
import { RatingUniverse, DEFAULT_PARAMS, MODEL_VERSION, predictMatch, makeFormat } from "./tt-model.js";
import { knownAt } from "./tt-data.js";
import { IdentityBook, learnKey, predictKey } from "./tt-identity.js";
export { knownAt };

/* Who is who comes from every row's ids (identity, never outcomes), as in the worker's rating rebuild. */
export function bookFromRows(rows) { const b = new IdentityBook(); (rows || []).forEach((r) => r && b.learnRow(r)); return b; }
const usable = (r) => r && (r.ok || (r.partial && r.games && r.games.length)) && r.h && r.a;

/* ------------------------------------------------------------------ replay */
/* rows: archive rows of ONE league. Returns per-match predictions (with outcomes) inside [evalFrom, evalTo). */
export function replay(rows, params, opt) {
  const o = Object.assign({ evalFrom: -Infinity, evalTo: Infinity, predict: true, nodes: 16 }, opt || {}), book = o.book || bookFromRows(rows);
  const P = Object.assign({}, DEFAULT_PARAMS, params || {}), u = new RatingUniverse(P);
  const ev = [];
  rows.forEach((r) => { if (!usable(r)) return; ev.push({ time: knownAt(r), kind: 1, r }); if (r.ok && o.predict && r.t >= o.evalFrom && r.t < o.evalTo) ev.push({ time: r.t, kind: 0, r }); });
  ev.sort((x, y) => x.time - y.time || x.kind - y.kind || String(x.r.id).localeCompare(String(y.r.id)));
  const formats = {}; let nFmt = 0; const out = []; let logPred = 0, nLL = 0; const skipped = { learn: 0, predict: 0 };
  for (const e of ev) {
    const r = e.r;
    if (e.kind === 0) {
      const has = (k) => u.has(k), ka = predictKey(r.h, r.league, book, has), kb = predictKey(r.a, r.league, book, has);
      if (ka.blocked || kb.blocked) { skipped.predict++; continue; }
      const a = ka.key, b = kb.key;
      const top = Object.entries(formats).sort((x, y) => y[1] - x[1])[0];
      const prof = top && nFmt >= 200 && top[1] / nFmt >= 0.995 ? Number(top[0]) : null;
      const prior = u.matchup(a, b, r.t), fmtP = prof ? makeFormat({ gamesToWin: (prof + 1) / 2 }) : makeFormat({ gamesToWin: 3 });
      const p = predictMatch(prior, fmtP, P, { nodes: o.nodes });
      const T1 = r.games[0][0] + r.games[0][1], T = r.games.reduce((s, g) => s + g[0] + g[1], 0), aWon = r.sa > r.sb || (r.sa == null && r.games.filter((g) => g[0] > g[1]).length > r.games.length / 2);
      out.push({ id: r.id, t: r.t, day: Math.floor(r.t / 864e5), pA: p.winner.pA, yA: aWon ? 1 : 0, sdDiff: Math.sqrt(prior.V), nA: prior.n.A, nB: prior.n.B,
        formatKnown: !!prof, formatMatches: prof === r.bestOf, first: { dist: p.firstGame.dist, y: T1 }, total: prof === r.bestOf ? { dist: p.total.dist, y: T } : null });
    } else {
      if (r.ok) { formats[r.bestOf] = (formats[r.bestOf] || 0) + 1; nFmt++; }
      const a = learnKey(r.h, r.league, book), b = learnKey(r.a, r.league, book);
      if (a === null || b === null) { skipped.learn++; continue; }
      const gtw = r.gamesToWin || (r.partial ? (() => { const top = Object.entries(formats).sort((x, y) => y[1] - x[1])[0]; return top ? (Number(top[0]) + 1) / 2 : null; })() : null);
      if (!gtw) continue;
      const res = u.observe(a, b, r.t, r.games, makeFormat({ gamesToWin: gtw }));
      if (r.t >= o.evalFrom && r.t < o.evalTo) { logPred += res.logPred; nLL++; }
    }
  }
  return { predictions: out, logPred, nLL, universe: u, skipped };
}

/* Prequential log-likelihood of the game scores on [from, to): the fitting objective. */
export function prequential(rows, params, from, to) { const r = replay(rows, params, { predict: false, evalFrom: from, evalTo: to }); return r.nLL ? r.logPred / r.nLL : -Infinity; }
/* Coordinate ascent over small grids, training window only. */
export const GRID = { tauM: [0, 0.04, 0.08, 0.12, 0.18], tauG: [0, 0.04, 0.08, 0.12, 0.18], omega2: [2.5e-5, 1e-4, 4e-4, 1.6e-3], v0: [0.01, 0.02, 0.04, 0.08] };
export function fitParams(rows, trainFrom, trainTo, opt) {
  const sweeps = (opt && opt.sweeps) || 2, trace = [];
  let best = Object.assign({}, DEFAULT_PARAMS), bestLL = prequential(rows, best, trainFrom, trainTo);
  for (let s = 0; s < sweeps; s++) for (const k of Object.keys(GRID)) for (const v of GRID[k]) {
    if (best[k] === v) continue; const cand = Object.assign({}, best, { [k]: v }), ll = prequential(rows, cand, trainFrom, trainTo); trace.push({ [k]: v, ll });
    if (ll > bestLL + 1e-9) { best = cand; bestLL = ll; }
  }
  return { params: Object.assign({}, best, { fitted: true }), trainLogPredPerMatch: bestLL, trace };
}

/* ------------------------------------------------------------------ scoring */
const clip = (p) => Math.min(1 - 1e-12, Math.max(1e-12, p));
export function rps(dist, y) { let c = 0, s = 0; const L = Math.max(dist.length, y + 1); for (let i = 0; i < L; i++) { c += dist[i] || 0; const d = c - (i >= y ? 1 : 0); s += d * d; } return s; }
export function randomPit(dist, y, u) { let below = 0; for (let i = 0; i < y && i < dist.length; i++) below += dist[i] || 0; return below + u * (dist[y] || 0); }
/* Coverage from the randomised PIT: exactly nominal under a correct model, even for whole-number totals
   (plain central intervals on a discrete distribution over-cover). */
export const pitCovered = (pit, level) => (pit >= (1 - level) / 2 && pit <= (1 + level) / 2 ? 1 : 0);
export function centralCovered(dist, y, level) { let c = 0, lo = null, hi = null; const a = (1 - level) / 2; for (let i = 0; i < dist.length; i++) { c += dist[i] || 0; if (lo === null && c > a) lo = i; if (hi === null && c >= 1 - a) { hi = i; break; } } return y >= lo && y <= hi ? 1 : 0; }
/* Logistic recalibration y ~ sigmoid(a + b logit p) by Newton. */
export function calibration(ps, ys) {
  let a = 0, b = 1;
  for (let it = 0; it < 50; it++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (let i = 0; i < ps.length; i++) { const x = Math.log(clip(ps[i]) / (1 - clip(ps[i]))), q = 1 / (1 + Math.exp(-(a + b * x))), w = q * (1 - q); ga += ys[i] - q; gb += (ys[i] - q) * x; haa += w; hab += w * x; hbb += w * x * x; }
    const det = haa * hbb - hab * hab; if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det; a += da; b += db; if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { intercept: a, slope: b };
}
/* Block bootstrap by day: resamples whole days (matches on one day share players). */
export function blockBootstrap(items, stat, B, seed) {
  const days = new Map(); items.forEach((x) => { if (!days.has(x.day)) days.set(x.day, []); days.get(x.day).push(x); });
  const keys = [...days.keys()], rng = mulberry(seed || 1), vals = [];
  for (let b = 0; b < (B || 200); b++) { const sample = []; for (let k = 0; k < keys.length; k++) sample.push(...days.get(keys[Math.floor(rng() * keys.length)])); vals.push(stat(sample)); }
  vals.sort((x, y) => x - y); const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))];
  return { lo90: q(0.05), hi90: q(0.95), lo95: q(0.025), hi95: q(0.975) };
}
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ------------------------------------------------------------------ baselines (as-of, same replay order) */
/* Winner: match-level Elo (K 24 on a 400 scale). Totals: the league's empirical distribution so far (add-0.5 smoothing over the seen support). */
export function baselines(rows, evalFrom, evalTo) {
  const elo = new Map(), book = bookFromRows(rows), emp1 = new Map(), empT = new Map(); let n1 = 0, nT = 0; const out = new Map();
  const ev = []; rows.forEach((r) => { if (!r || !r.ok) return; ev.push({ time: knownAt(r), kind: 1, r }); if (r.t >= evalFrom && r.t < evalTo) ev.push({ time: r.t, kind: 0, r }); });
  ev.sort((x, y) => x.time - y.time || x.kind - y.kind || String(x.r.id).localeCompare(String(y.r.id)));
  const emp = (m, n, y) => { const keys = [...m.keys()]; const lo = Math.min(10, ...keys), hi = Math.max(60, ...keys, y); const tot = n + 0.5 * (hi - lo + 1); return { p: ((m.get(y) || 0) + 0.5) / tot, dist: (() => { const d = []; for (let i = 0; i <= hi; i++) d[i] = i >= lo ? ((m.get(i) || 0) + 0.5) / tot : 0; return d; })() }; };
  for (const e of ev) {
    const r = e.r, a = learnKey(r.h, r.league, book), b = learnKey(r.a, r.league, book); if (a === null || b === null) continue; const ra = elo.get(a) || 1500, rb = elo.get(b) || 1500, T1 = r.games[0][0] + r.games[0][1], T = r.games.reduce((s, g) => s + g[0] + g[1], 0);
    if (e.kind === 0) out.set(r.id, { pA: 1 / (1 + Math.pow(10, (rb - ra) / 400)), first: emp(emp1, n1, T1).dist, total: emp(empT.get(r.bestOf) || new Map(), [...(empT.get(r.bestOf) || new Map()).values()].reduce((s, x) => s + x, 0), T).dist });
    else { const ea = 1 / (1 + Math.pow(10, (rb - ra) / 400)), s = r.sa > r.sb ? 1 : 0; elo.set(a, ra + 24 * (s - ea)); elo.set(b, rb - 24 * (s - ea)); emp1.set(T1, (emp1.get(T1) || 0) + 1); n1++; if (!empT.has(r.bestOf)) empT.set(r.bestOf, new Map()); empT.get(r.bestOf).set(T, (empT.get(r.bestOf).get(T) || 0) + 1); nT++; }
  }
  return out;
}

/* ------------------------------------------------------------------ evaluation + gates */
export const GATES = Object.freeze({ slope: [0.9, 1.1], intercept: [-0.1, 0.1], pitMaxDev: 0.02, coverageTol: 0.03, minDays: 20 });
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export function evaluate(preds, base, opt) {
  const B = (opt && opt.bootstrap) || 200, out = {};
  const half = (arr) => { const days = [...new Set(arr.map((x) => x.day))].sort((a, b) => a - b), mid = days[Math.floor(days.length / 2)]; return [arr.filter((x) => x.day < mid), arr.filter((x) => x.day >= mid)]; };
  const nDays = (arr) => new Set(arr.map((x) => x.day)).size;
  /* winner */
  { const W = preds.filter((p) => p.formatKnown).map((p) => { const b = base.get(p.id); return { day: p.day, p: p.pA, y: p.yA, ll: -Math.log(clip(p.yA ? p.pA : 1 - p.pA)), llBase: -Math.log(clip(p.yA ? b.pA : 1 - b.pA)), brier: (p.pA - p.yA) ** 2 }; });
    if (W.length >= 50) {
      const cal = calibration(W.map((x) => x.p), W.map((x) => x.y)), ciS = blockBootstrap(W, (s) => calibration(s.map((x) => x.p), s.map((x) => x.y)).slope, B, 11), ciI = blockBootstrap(W, (s) => calibration(s.map((x) => x.p), s.map((x) => x.y)).intercept, B, 12);
      const imp = blockBootstrap(W, (s) => mean(s.map((x) => x.llBase - x.ll)), B, 13), halves = half(W).map((h) => h.length >= 25 ? { slope: calibration(h.map((x) => x.p), h.map((x) => x.y)).slope, improvement: mean(h.map((x) => x.llBase - x.ll)) } : null);
      const pass = ciS.lo90 >= GATES.slope[0] && ciS.hi90 <= GATES.slope[1] && ciI.lo90 >= GATES.intercept[0] && ciI.hi90 <= GATES.intercept[1] && imp.lo95 > 0 && nDays(W) >= GATES.minDays && halves.every((h) => h && h.slope >= GATES.slope[0] && h.slope <= GATES.slope[1] && h.improvement > 0);
      out.winner = { pass, model: MODEL_VERSION, n: W.length, days: nDays(W), logLoss: mean(W.map((x) => x.ll)), logLossBaseline: mean(W.map((x) => x.llBase)), brier: mean(W.map((x) => x.brier)), slope: cal.slope, slopeCI90: [ciS.lo90, ciS.hi90], intercept: cal.intercept, interceptCI90: [ciI.lo90, ciI.hi90], improvementCI95: [imp.lo95, imp.hi95], halves, baseline: "match-level Elo" };
    } else out.winner = { pass: false, n: W.length, reason: "fewer than 50 predictions with a known format" };
  }
  /* totals */
  const totals = (key, baseKey, label) => {
    const rng = mulberry(key === "first" ? 21 : 22);
    const X = preds.filter((p) => p[key]).map((p) => { const d = p[key].dist, y = p[key].y, b = base.get(p.id)[baseKey]; const pit = randomPit(d, y, rng()); return { c50: pitCovered(pit, 0.5), c80: pitCovered(pit, 0.8), c95: pitCovered(pit, 0.95), day: p.day, ls: -Math.log(clip(d[y] || 0)), lsBase: -Math.log(clip(b[y] || 0)), rps: rps(d, y), rpsBase: rps(b, y), pit, err: (() => { let m = 0; for (let i = 0; i < d.length; i++) m += i * (d[i] || 0); return m - y; })() }; });
    if (X.length < 50) return { pass: false, n: X.length, reason: "fewer than 50 predictions" };
    const pitDev = (s) => { const bins = new Array(10).fill(0); s.forEach((x) => bins[Math.min(9, Math.floor(x.pit * 10))]++); return Math.max(...bins.map((c) => Math.abs(c / s.length - 0.1))); };
    const dev = blockBootstrap(X, pitDev, B, 31), imp = blockBootstrap(X, (s) => mean(s.map((x) => x.lsBase - x.ls)), B, 32);
    const cov = {}; let covOk = true; for (const [k, lvl] of [["c50", 0.5], ["c80", 0.8], ["c95", 0.95]]) { const ci = blockBootstrap(X, (s) => mean(s.map((x) => x[k])), B, 33); cov[k] = { rate: mean(X.map((x) => x[k])), ci90: [ci.lo90, ci.hi90] }; if (ci.lo90 < lvl - GATES.coverageTol || ci.hi90 > lvl + GATES.coverageTol) covOk = false; }
    const halves = half(X).map((h) => h.length >= 25 ? { improvement: mean(h.map((x) => x.lsBase - x.ls)), pitMaxDev: pitDev(h) } : null);
    const pass = dev.hi95 <= GATES.pitMaxDev && covOk && imp.lo95 > 0 && nDays(X) >= GATES.minDays && halves.every((h) => h && h.improvement > 0);
    return { pass, model: MODEL_VERSION, n: X.length, days: nDays(X), logScore: mean(X.map((x) => x.ls)), logScoreBaseline: mean(X.map((x) => x.lsBase)), rps: mean(X.map((x) => x.rps)), rpsBaseline: mean(X.map((x) => x.rpsBase)), bias: mean(X.map((x) => x.err)), mae: mean(X.map((x) => Math.abs(x.err))), pitMaxDev: pitDev(X), pitMaxDevCI95hi: dev.hi95, coverage: cov, improvementCI95: [imp.lo95, imp.hi95], halves, baseline: label };
  };
  out.firstGame = totals("first", "first", "league empirical first-game distribution (as-of)");
  out.total = totals("total", "total", "league empirical match-total distribution by best-of (as-of)");
  return out;
}

/* Whole pipeline for one league: fit on the first `trainShare` of days, evaluate on the rest. */
export function runLeague(rows, opt) {
  const o = Object.assign({ trainShare: 0.5, fit: true, bootstrap: 200 }, opt || {});
  const valid = rows.filter((r) => r && r.ok).sort((a, b) => a.t - b.t); if (valid.length < 100) return { skipped: true, reason: "fewer than 100 valid finals", n: valid.length };
  const t0 = valid[0].t, t1 = valid[valid.length - 1].t + 1, split = t0 + (t1 - t0) * o.trainShare;
  const fit = o.fit ? fitParams(rows, t0, split, o) : { params: Object.assign({}, DEFAULT_PARAMS, o.params || {}) };
  const rp = replay(rows, fit.params, { evalFrom: split, evalTo: t1, nodes: o.nodes || 16 });
  const base = baselines(rows, split, t1);
  return { n: valid.length, trainFrom: t0, split, testTo: t1, params: fit.params, trainLogPredPerMatch: fit.trainLogPredPerMatch, testLogPredPerMatch: rp.nLL ? rp.logPred / rp.nLL : null, evidence: evaluate(rp.predictions, base, o), predictions: o.keepPredictions ? rp.predictions : undefined };
}
