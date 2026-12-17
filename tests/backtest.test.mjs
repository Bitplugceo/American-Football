/* Backtest tests on synthetic data with known truth. Run: node tests/backtest.test.mjs */
import * as BT from "../engine/tt-backtest.js";
import * as M from "../engine/tt-model.js";

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };

/* synthetic league: 24 players, strengths drift slowly, 60 matches/day for 40 days, best-of-5 */
const truth = { tauM: 0.06, tauG: 0.06, kappa: 0 }, fmt = M.makeFormat({ gamesToWin: 3 }), rng = M.mulberry32(42);
const N = 24, theta = Array.from({ length: N }, () => 0.12 * M.normalSample(rng)), rows = [], t0 = Date.UTC(2026, 8, 1);
for (let d = 0; d < 40; d++) {
  for (let i = 0; i < N; i++) theta[i] += 0.004 * M.normalSample(rng);
  for (let k = 0; k < 60; k++) {
    const a = Math.floor(rng() * N); let b = Math.floor(rng() * (N - 1)); if (b >= a) b++;
    const games = M.simulateMatch(theta[a] - theta[b], fmt, truth, rng), sa = games.filter((g) => g[0] > g[1]).length, t = t0 + d * 864e5 + k * 12 * 60e3;
    rows.push({ id: "m" + d + "-" + k, t, league: "Synthetic", h: { id: "p" + a, name: "P" + a }, a: { id: "p" + b, name: "P" + b }, st: "ended", ok: true, games, sa, sb: games.length - sa, gamesToWin: 3, bestOf: 5, finalAt: t + 25 * 60e3 });
  }
}

/* 1. no future leakage: predictions for early matches are identical with and without the later data */
{
  const cut = t0 + 20 * 864e5, early = rows.filter((r) => r.t < cut);
  const full = BT.replay(rows, truth, { evalFrom: t0 + 15 * 864e5, evalTo: cut, nodes: 8 }).predictions, part = BT.replay(early, truth, { evalFrom: t0 + 15 * 864e5, evalTo: cut, nodes: 8 }).predictions;
  ok(full.length === part.length && full.length > 0 && full.every((p, i) => p.id === part[i].id && p.pA === part[i].pA && p.first.dist.every((v, j) => v === part[i].first.dist[j])), "replay uses no information from after the prediction time");
}
/* 2. a match never informs its own prediction: corrupting its result leaves its prediction unchanged */
{
  const target = rows[1500], alt = rows.map((r) => (r === target ? Object.assign({}, r, { games: [[11, 0], [11, 0], [11, 0]], sa: 3, sb: 0 }) : r));
  const pr = (rs) => BT.replay(rs, truth, { evalFrom: target.t, evalTo: target.t + 1, nodes: 8 }).predictions.find((p) => p.id === target.id);
  ok(pr(rows).pA === pr(alt).pA, "own result does not leak into own prediction");
}
/* 3. knowledge time: a backfilled row (finalAt days later) is known only 2 h after its start */
ok(BT.knownAt({ t: 1000, finalAt: 1000 + 5 * 864e5 }) === 1000 + 2 * 3600e3 && BT.knownAt({ t: 1000, finalAt: 1000 + 30 * 60e3 }) === 1000 + 30 * 60e3, "knowledge time rule");

/* 4. full pipeline with the TRUE parameters: the model should beat the baselines and be calibrated */
const res = BT.runLeague(rows, { fit: false, params: truth, trainShare: 0.5, bootstrap: 100, nodes: 12 });
const W = res.evidence.winner, F = res.evidence.firstGame, T = res.evidence.total;
console.log("winner", JSON.stringify({ n: W.n, ll: W.logLoss, base: W.logLossBaseline, slope: W.slope, ci: W.slopeCI90, pass: W.pass }));
console.log("first ", JSON.stringify({ n: F.n, ls: F.logScore, base: F.logScoreBaseline, pit: F.pitMaxDev, cov: F.coverage.c95.rate, pass: F.pass }));
console.log("total ", JSON.stringify({ n: T.n, ls: T.logScore, base: T.logScoreBaseline, pit: T.pitMaxDev, cov: T.coverage.c95.rate, pass: T.pass }));
ok(W.n > 1000 && W.logLoss < W.logLossBaseline, "winner: true model beats match-level Elo");
ok(W.slope > 0.8 && W.slope < 1.2, "winner: calibration slope near 1 (" + W.slope.toFixed(3) + ")");
ok(F.logScore < F.logScoreBaseline + 0.01 && T.logScore < T.logScoreBaseline, "totals: true model at least as good as the empirical distribution");
ok(Math.abs(T.coverage.c80.rate - 0.8) < 0.04 && Math.abs(F.coverage.c80.rate - 0.8) < 0.06, "totals: 80% intervals cover about 80%");
ok(T.pitMaxDev < 0.04, "total PIT close to uniform (" + T.pitMaxDev.toFixed(3) + ")");

/* 5. a deliberately overconfident model is caught by the calibration gate */
{
  const over = BT.replay(rows, { tauM: 0, tauG: 0, v0: 0.04, omega2: 1e-4 }, { evalFrom: res.split, evalTo: res.testTo, nodes: 12 }).predictions.map((p) => Object.assign({}, p, { pA: M.sigmoid(3 * Math.log(p.pA / (1 - p.pA))) }));
  const ev = BT.evaluate(over, BT.baselines(rows, res.split, res.testTo), { bootstrap: 100 });
  ok(!ev.winner.pass && ev.winner.slope < 0.6, "overconfident probabilities fail the gate (slope " + ev.winner.slope.toFixed(3) + ")");
}
/* 6. scoring helpers */
ok(Math.abs(BT.rps([0, 0.5, 0.5], 1) - 0.25) < 1e-12, "RPS");
{ const c = BT.calibration([0.2, 0.2, 0.8, 0.8, 0.8, 0.2, 0.8, 0.2, 0.8, 0.2], [0, 0, 1, 1, 1, 0, 0, 1, 1, 0]); ok(Number.isFinite(c.slope), "calibration fit"); }

/* 7. parameter fitting on a small window prefers the true neighbourhood over no shocks at all */
{
  const small = rows.filter((r) => r.t < t0 + 12 * 864e5);
  const llTrue = BT.prequential(small, truth, t0, t0 + 12 * 864e5), llZero = BT.prequential(small, { tauM: 0, tauG: 0 }, t0, t0 + 12 * 864e5);
  ok(Number.isFinite(llTrue) && llTrue > llZero, "prequential likelihood prefers the true shocks (" + llTrue.toFixed(4) + " vs " + llZero.toFixed(4) + ")");
}

console.log(`backtest tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
