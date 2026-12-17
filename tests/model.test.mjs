/* Model tests: every formula is checked against an independent calculation. Run: node tests/model.test.mjs */
import * as M from "../engine/tt-model.js";

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);
const comb = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
const fmt5 = M.makeFormat({ gamesToWin: 3 }), fmt7 = M.makeFormat({ gamesToWin: 4 }), fmt3 = M.makeFormat({ gamesToWin: 2 });

/* 1. Gauss-Hermite integrates N(0,1) moments exactly */
for (const n of [7, 9, 24, 32]) {
  const { z, p } = M.normalNodes(n, 0, 1); let s0 = 0, s2 = 0, s4 = 0;
  for (let i = 0; i < n; i++) { s0 += p[i]; s2 += p[i] * z[i] ** 2; s4 += p[i] * z[i] ** 4; }
  near(s0, 1, 1e-12, "GH" + n + " mass"); near(s2, 1, 1e-10, "GH" + n + " var"); near(s4, 3, 1e-9, "GH" + n + " 4th moment");
}

/* 2. Single game, kappa = 0: closed form (binomial endings + deuce) */
for (const pi of [0.3, 0.45, 0.5, 0.55, 0.62]) {
  const g = M.gameDist(pi, pi, true, fmt5), q = 1 - pi;
  let win = 0; for (let k = 0; k < 10; k++) { const pk = comb(10 + k, k) * pi ** 11 * q ** k; near(g.a[11 + k], pk, 1e-13, `P(A 11-${k}) pi=${pi}`); win += pk; }
  const D = comb(20, 10) * pi ** 10 * q ** 10; win += (D * pi * pi) / (pi * pi + q * q);
  near(g.pA, win, 1e-12, "game win prob pi=" + pi);
  near(g.a[21] + g.b[21], 0, 0, "a game can never total 21");
  for (let t = 23; t < g.a.length; t += 2) near(g.a[t] + g.b[t], 0, 0, "deuce games total an even number");
  let tot = 0; for (let i = 0; i < g.a.length; i++) tot += g.a[i] + g.b[i]; near(tot, 1, 1e-12, "game distribution sums to 1");
  near(g.a[22], D * pi * pi, 1e-13, "P(A wins 12-10)");
  near(g.a[24], D * 2 * pi * q * pi * pi, 1e-13, "P(A wins 13-11)");
}

/* 3. Single game with serve advantage: brute-force point-by-point check */
function bruteGame(s, r, aFirst, fmt) {
  const memo = new Map(); const out = { a: {}, b: {} };
  const P = fmt.target, n0 = 2 * (P - 1);
  const aServe = (n) => n < n0 ? ((Math.floor(n / 2) % 2 === 0) === aFirst) : (((Math.floor(n0 / 2) % 2 === 0) === aFirst) === ((n - n0) % 2 === 0));
  let layer = new Map([["0,0", 1]]);
  for (let n = 0; n < 200 && layer.size; n++) {
    const nx = new Map();
    layer.forEach((v, k) => { const [x, y] = k.split(",").map(Number); const w = aServe(n) ? s : r;
      for (const [xx, yy, pr] of [[x + 1, y, w], [x, y + 1, 1 - w]]) { const val = v * pr;
        if ((xx >= P || yy >= P) && Math.abs(xx - yy) >= 2) { const side = xx > yy ? out.a : out.b; side[xx + yy] = (side[xx + yy] || 0) + val; }
        else nx.set(xx + "," + yy, (nx.get(xx + "," + yy) || 0) + val); } });
    layer = nx;
  }
  return out;
}
for (const [s, r, f] of [[0.62, 0.41, true], [0.62, 0.41, false], [0.55, 0.5, true]]) {
  const g = M.gameDist(s, r, f, fmt5), b = bruteGame(s, r, f, fmt5);
  for (let t = 11; t < 40; t++) { near(g.a[t] || 0, b.a[t] || 0, 1e-12, `serve DP A t=${t}`); near(g.b[t] || 0, b.b[t] || 0, 1e-12, `serve DP B t=${t}`); }
}

/* 4. Exact game log-probability agrees with the distribution, for kappa = 0 and kappa != 0 */
for (const [x, y] of [[11, 0], [11, 9], [9, 11], [12, 10], [10, 12], [15, 13]]) {
  const eta = 0.17, pi = M.sigmoid(eta), g = M.gameDist(pi, pi, true, fmt5), t = x + y;
  near(M.gameLogProbIid(x, y, eta, fmt5), Math.log(x > y ? g.a[t] : g.b[t]), 1e-10, `iid log prob ${x}-${y}`);
  const gk = M.gameDist(M.sigmoid(eta + 0.2), M.sigmoid(eta - 0.2), false, fmt5);
  near(M.gameLogProb(x, y, eta, 0.2, false, fmt5), Math.log(x > y ? gk.a[t] : gk.b[t]), 1e-10, `serve log prob ${x}-${y}`);
}
ok(M.gameLogProbIid(11, 10, 0, fmt5) === -Infinity && M.gameLogProbIid(13, 10, 0, fmt5) === -Infinity, "illegal scores have probability 0");

/* 5. Match: winner closed form (equal game probabilities), totals sum to 1, support rules */
for (const [fmt, N] of [[fmt3, 2], [fmt5, 3], [fmt7, 4]]) {
  const params = { tauM: 0, tauG: 0, kappa: 0 };
  const pr = M.predictMatch({ m: 0.12, V: 1e-12 }, fmt, params, { nodes: 1 });
  const g = M.gameDist(M.sigmoid(0.12), M.sigmoid(0.12), true, fmt).pA;
  let pw = 0; for (let y = 0; y < N; y++) pw += comb(N - 1 + y, y) * g ** N * (1 - g) ** y;
  near(pr.winner.pA, pw, 1e-9, "match win closed form bo" + fmt.bestOf);
  let s = 0; pr.total.dist.forEach((v) => (s += v)); near(s, 1, 1e-9, "total distribution sums to 1");
  let below = 0; for (let t = 0; t < N * 11; t++) below += pr.total.dist[t] || 0; near(below, 0, 1e-15, "total >= gamesToWin*11");
  let gs = 0; Object.values(pr.total.games).forEach((v) => (gs += v)); near(gs, 1, 1e-9, "game-count distribution sums to 1");
}
/* symmetry: swapping players mirrors the winner and leaves totals unchanged */
{
  const P = { tauM: 0.1, tauG: 0.1 }, a = M.predictMatch({ m: 0.2, V: 0.01 }, fmt5, P), b = M.predictMatch({ m: -0.2, V: 0.01 }, fmt5, P);
  near(a.winner.pA, b.winner.pB, 1e-12, "winner symmetry"); near(a.total.mean, b.total.mean, 1e-9, "total symmetry"); near(a.firstGame.mean, b.firstGame.mean, 1e-9, "first game symmetry");
  ok(a.winner.intervalA[0] < a.winner.pA && a.winner.pA < a.winner.intervalA[1], "epistemic interval brackets the probability");
}
/* evenly matched players produce longer matches than a mismatch */
{
  const P = { tauM: 0.05, tauG: 0.05 }, even = M.predictMatch({ m: 0, V: 0.001 }, fmt5, P), mis = M.predictMatch({ m: 0.5, V: 0.001 }, fmt5, P);
  ok(even.total.mean > mis.total.mean && even.firstGame.mean > mis.firstGame.mean, "closer matchup -> more points");
  ok(mis.winner.pA > 0.9, "a 0.5 logit gap is a heavy favourite");
}
/* integration consistency: predictMatch with V and tauM equals a brute mixture over eta */
{
  const P = { tauM: 0.07, tauG: 0 }, pr = M.predictMatch({ m: 0.1, V: 0.02 }, fmt5, P);
  const sd = Math.sqrt(0.02 + 0.07 * 0.07); let s = 0, n = 4000;
  for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, z = Math.sqrt(2) * erfinv(2 * u - 1); s += M.winProbAtEta(0.1 + sd * z, fmt5, P) / n; }
  near(pr.winner.pA, s, 2e-4, "quadrature vs fine-grid mixture");
}
function erfinv(x) { const a = 0.147, l = Math.log(1 - x * x), t = 2 / (Math.PI * a) + l / 2; let y = Math.sign(x) * Math.sqrt(Math.sqrt(t * t - l / a) - t); for (let k = 0; k < 3; k++) { const e = erf(y) - x; y -= e / ((2 / Math.sqrt(Math.PI)) * Math.exp(-y * y)); } return y; }
function erf(x) { let s = 0, t = x, n = 0; while (Math.abs(t) > 1e-17 && n < 200) { s += t / (2 * n + 1); n++; t *= -x * x / n; } return (2 / Math.sqrt(Math.PI)) * s; }

/* 6. over / under / push */
{
  const d = [0, 0.2, 0.3, 0.5]; const h = M.overUnder(d, 1.5); near(h.over, 0.8, 1e-15, "over"); near(h.under, 0.2, 1e-15, "under");
  const w = M.overUnder(d, 2); near(w.push, 0.3, 1e-15, "push on whole line"); near(w.over, 0.5, 1e-15, "over whole line");
}

/* 7. posterior1D against a conjugate case: Gaussian likelihood -> exact Gaussian posterior */
{
  const m = 0.1, V = 0.04, y = 0.3, s2 = 0.01, post = M.posterior1D(m, V, (x) => -((x - y) ** 2) / (2 * s2));
  const pv = 1 / (1 / V + 1 / s2), pm = pv * (m / V + y / s2);
  near(post.mean, pm, 1e-9, "posterior mean"); near(post.var, pv, 1e-9, "posterior variance");
  const logZ = -0.5 * Math.log(2 * Math.PI * (V + s2)) - ((y - m) ** 2) / (2 * (V + s2)) + 0.5 * Math.log(2 * Math.PI * s2);
  near(post.logZ, logZ, 1e-8, "marginal likelihood");
}

/* 8. Rating projection: covariance formula and exact variance of the difference */
{
  const u = new M.RatingUniverse({ v0: 0.04, omega2: 0, tauM: 0, tauG: 0 }), t = 0;
  const i = u.add("A", t), j = u.add("B", t), k = u.add("C", t), pr = u.prior(i, j, t);
  const post = { mean: 0.15, var: 0.03 }; u.project(i, j, pr, post);
  const V = 0.08, Vp = 0.03, vi = 0.04, vj = 0.04;
  near(u.cov(i, j), (vi * vj * (V - Vp)) / (V * V), 1e-15, "Cov(theta_A, theta_B) after a match");
  near(u.cov(i, i) + u.cov(j, j) - 2 * u.cov(i, j), Vp, 1e-15, "Var(theta_A - theta_B) equals the 1-D posterior");
  near(u.mu[i] - u.mu[j], 0.15, 1e-15, "mean difference equals the 1-D posterior");
  near(u.cov(k, k), 0.04, 0, "an unrelated player is untouched"); near(u.cov(i, k), 0, 0, "no spurious covariance");
  const Laplace = { mean: 0, var: V / (1 + V * 30) }, u2 = new M.RatingUniverse({ v0: 0.04, omega2: 0 }); const a = u2.add("A", 0), b = u2.add("B", 0);
  u2.project(a, b, u2.prior(a, b, 0), Laplace); near(u2.cov(a, b), (vi * vj * 30) / (1 + V * 30), 1e-15, "review formula v_i v_j h / (1 + V h)");
  const back = M.RatingUniverse.fromJSON(JSON.parse(JSON.stringify(u.toJSON()))); near(back.cov(i, j), u.cov(i, j), 0, "serialisation round trip");
}

/* 9. Recovery: ratings learned from simulated matches recover the true strength order */
{
  const rng = M.mulberry32(7), params = { tauM: 0.05, tauG: 0.05, omega2: 0, v0: 0.04 }, truth = {};
  for (let p = 0; p < 12; p++) truth["p" + p] = (p - 5.5) * 0.04;
  const u = new M.RatingUniverse(params); let t = 0, lp = 0, n = 0;
  for (let r = 0; r < 70; r++) for (let a = 0; a < 12; a++) { const b = (a + 1 + Math.floor(rng() * 11)) % 12; t += 6e4;
    const games = M.simulateMatch(truth["p" + a] - truth["p" + b], fmt5, params, rng); const o = u.observe("p" + a, "p" + b, t, games, fmt5); lp += o.logPred; n++; }
  let ord = 0, cnt = 0; for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) { cnt++; if ((u.rating("p" + b).mean - u.rating("p" + a).mean) > 0) ord++; }
  ok(ord / cnt > 0.9, "recovered strength order " + (ord / cnt).toFixed(3));
  const err = Object.keys(truth).map((k) => u.rating(k).mean - truth[k]); const meanErr = err.reduce((s, x) => s + x, 0) / err.length;
  const rmse = Math.sqrt(err.reduce((s, x) => s + (x - meanErr) ** 2, 0) / err.length); ok(rmse < 0.03, "rating RMSE " + rmse.toFixed(4));
  ok(Number.isFinite(lp / n), "predictive log-probability finite");
}

/* 10. unordered games: orderings respect the clincher rule */
{
  const o = M.validOrderings([[11, 5], [5, 11], [11, 7], [11, 9]], 3);
  ok(o.length > 0 && o.every((ord) => ord[3][0] > ord[3][1]), "winner takes the last game in every ordering");
  const L1 = M.matchLogLik(0.1, [[11, 5], [5, 11], [11, 7], [11, 9]], fmt5, { kappa: 0.2, tauM: 0, tauG: 0 }, { orderKnown: false });
  ok(Number.isFinite(L1), "unordered likelihood with serve advantage is finite");
}

/* 11. formats */
ok(M.formatFromBestOf(4) === null && M.formatFromBestOf(5).gamesToWin === 3, "format from best-of");
ok(M.legalGame(11, 9, fmt5) && !M.legalGame(11, 10, fmt5) && M.legalGame(14, 12, fmt5) && !M.legalGame(14, 11, fmt5), "legal game scores");

console.log(`model tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
