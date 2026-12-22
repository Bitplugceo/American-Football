/* Design: Our own numbers beside the bookmakers' lines, and how real scores spread around an expected one. For every stored game the ratings as they stood
   before it, the bookmakers' first and last line (tools/past-lines.mjs) and the result are put side by side: who was nearer, how much of our difference
   to the line is real, whether the line moves toward our number, and what a bet at the first line would have won. Then the chances of every score: a
   normal curve around the line, and the same with the scores and margins that football really makes more often (3, 7, 10 ...). It only reads.
   CF_TOKEN=... R2_BUCKET=... node tools/ratings-fit.mjs */
import { fileURLToPath } from "url"; import path from "path"; import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES } from "./season-store.mjs"; import { prepare, follow } from "./ratings-core.mjs"; import { LATER_FROM } from "./ratings-bench.mjs";
const f = (x, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : "-"), add = (v) => v.reduce((a, b) => a + b, 0), mean = (v) => add(v) / Math.max(1, v.length);
export function rowsOf(file, lines) {
  const P = prepare(file), K = follow(P), raw = new Map(file.games.map((g) => [g[0], g])), out = [];
  for (const g of P.rows) {
    const x = K.until(g.t) && !g.small && K.games(g) >= 5 ? K.rate(g) : null, w = raw.get(g.id), l = lines && lines.games[g.id], last = l && l[1], first = l && l[2]; if (!x) continue;
    out.push({ id: g.id, t: g.t, h: w[6], a: w[7], half: g.y[2], T: g.y[0], D: g.y[1], x, neutral: g.neutral, ty: w[8], season: w[9], b: g.t >= LATER_FROM ? 1 : 0, T1: last && last[1] !== null ? last[1] : null, D1: last && last[0] !== null ? -last[0] : null, T0: first && first[1] !== null ? first[1] : null, D0: first && first[0] !== null ? -first[0] : null, last, first });
  }
  return out;
}
/* the share of our difference to the line that is real: k in result = line + k * (ours - line), with its uncertainty */
export function trust(rows, real, line, ours) { let xy = 0, xx = 0, n = 0; for (const r of rows) { const l = line(r); if (l === null) continue; const d = ours(r) - l, e = real(r) - l; xy += d * e; xx += d * d; n++; } const k = xy / xx; let s = 0; for (const r of rows) { const l = line(r); if (l === null) continue; const d = ours(r) - l, e = real(r) - l - k * d; s += d * d * e * e; } return { n, k, se: Math.sqrt(s) / xx, gap: Math.sqrt(xx / n) }; }
function beside(name, rows) {
  for (const [what, real, ours, line, first] of [["TOTAL", (r) => r.T, (r) => r.x.t, (r) => r.T1, (r) => r.T0], ["MARGIN", (r) => r.D, (r) => r.x.d, (r) => r.D1, (r) => r.D0]]) for (const b of [0, 1]) {
    const all = rows.filter((r) => r.b === b), has = all.filter((r) => line(r) !== null), two = has.filter((r) => first(r) !== null), sq = (l, g) => mean(l.map((r) => (real(r) - g(r)) ** 2)), k1 = trust(has, real, line, ours), k0 = trust(two, real, first, ours);
    console.log(name + " " + what + (b ? " since " : " before ") + new Date(LATER_FROM * 1000).toISOString().slice(0, 10) + ": " + has.length + " games with a last line: squared miss line " + f(sq(has, line)) + ", ours " + f(sq(has, ours)) + "; line leans " + f(mean(has.map((r) => real(r) - line(r)))) + "; share of our difference that is real beside the last line " + f(k1.k) + " +-" + f(k1.se) + " (typical difference " + f(k1.gap, 2) + ")");
    if (two.length < 50) continue; const mv = trust(two, line, first, ours), side = two.filter((r) => line(r) !== first(r) && ours(r) !== first(r)), to = side.filter((r) => line(r) > first(r) === ours(r) > first(r)).length;
    console.log("   " + two.length + " with a first line: squared miss first line " + f(sq(two, first)) + ", last " + f(sq(two, line)) + ", ours " + f(sq(two, ours)) + "; real beside the first line " + f(k0.k) + " +-" + f(k0.se) + "; the line moves " + f(mv.k) + " +-" + f(mv.se) + " of the way to us; it moved to our side " + to + " of " + side.length + " (" + f(100 * to / side.length, 1) + "%)");
    for (const [w, l] of [["first", first], ["last", line]]) console.log("   betting our side at the " + w + " line, by our difference: " + [1, 2, 3, 4, 6, 8, 10].map((lo, i, L) => { let n = 0, won = 0; for (const r of two) { const d = ours(r) - l(r), e = real(r) - l(r); if (Math.abs(d) < lo || Math.abs(d) >= (L[i + 1] || 99) || !e) continue; n++; if (d > 0 === e > 0) won++; } return lo + "+: " + won + "/" + n + " " + f(100 * won / n, 1) + "%"; }).join(", "));
  }
  /* how well the last line says who wins, and what is left when both are mixed */
  const pr = rows.filter((r) => r.last && r.last[2] && r.last[3] && r.D); console.log(name + " winner price: " + pr.length + " games");
}
/* the chances of every score around an expected total and margin: normal curves times how often football makes a score (u) and a margin (w) */
const N = 80;
function grid(T, D, sT, sD, u, w, each) {
  const pt = new Float64Array(2 * N + 1), pd = new Float64Array(2 * N + 1); for (let i = 0; i <= 2 * N; i++) { pt[i] = Math.exp(-0.5 * ((i - T) / sT) ** 2); pd[i] = Math.exp(-0.5 * ((i - N - D) / sD) ** 2); } let all = 0;
  for (let h = 0; h <= N; h++) { const uh = u[h]; for (let a = 0; a <= N; a++) { const p = pt[h + a] * pd[N + h - a] * uh * u[a] * w[Math.abs(h - a)]; all += p; each(h, a, p); } } return all;
}
const sdOf = (r, q) => [q.sT * Math.exp(q.gT * (r.T1 - 48) / 10), q.sD * Math.exp(q.gD * (r.T1 - 48) / 10)];
/* loss of the exact score, of the total, of the margin, of the home side's points */
function lossOf(l, q, uu, ww) { const s = [0, 0, 0, 0]; for (const r of l) { const [sT, sD] = sdOf(r, q); let t = 0, d = 0, h = 0, x = 0; const all = grid(r.T1, r.D1, sT, sD, uu, ww, (i, j, z) => { if (i + j === r.T) t += z; if (i - j === r.D) d += z; if (i === r.h) h += z; if (i === r.h && j === r.a) x = z; }); s[0] -= Math.log(Math.max(1e-12, x / all)); s[1] -= Math.log(Math.max(1e-12, t / all)); s[2] -= Math.log(Math.max(1e-12, d / all)); s[3] -= Math.log(Math.max(1e-12, h / all)); } return s.map((y) => y / l.length); }
const some = (l, n) => l.filter((_r, i) => i % Math.max(1, Math.floor(l.length / n)) === 0);
function tune(l, p, uu, ww) { const few = some(l, 1200); let best = lossOf(few, p, uu, ww)[0]; for (const step of [0.08, 0.03, 0.01]) for (const k of ["sT", "sD", "gT", "gD"]) for (const dir of [1, -1]) for (;;) { const q = Object.assign({}, p, { [k]: k[0] === "s" ? p[k] * (1 + dir * step) : p[k] + dir * step / 2 }), x = lossOf(few, q, uu, ww)[0]; if (x < best - 1e-6) { best = x; p = q; } else break; } return p; }
/* how often football makes each score and each margin, against the plain curves: from: where the search starts, sure: how many games that start counts for */
export function weights(lists, ps, from, sure, rounds = 12) {
  let u = from ? from.u.slice() : new Float64Array(N + 1).fill(1), w = from ? from.w.slice() : new Float64Array(N + 1).fill(1); const u0 = u.slice(), w0 = w.slice(), ou = new Float64Array(N + 1), ow = new Float64Array(N + 1); lists.forEach((l) => l.forEach((r) => { ou[Math.min(N, r.h)]++; ou[Math.min(N, r.a)]++; ow[Math.min(N, Math.abs(r.D))]++; }));
  for (let round = 0; round < rounds; round++) {
    const eu = new Float64Array(N + 1), ew = new Float64Array(N + 1), bu = new Float64Array(N + 1), bw = new Float64Array(N + 1);
    lists.forEach((l, k) => { for (const r of l) { const [sT, sD] = sdOf(r, ps[k]); bu.fill(0); bw.fill(0); const all = grid(r.T1, r.D1, sT, sD, u, w, (i, j, z) => { bu[i] += z; bu[j] += z; bw[Math.abs(i - j)] += z; }); for (let i = 0; i <= N; i++) { eu[i] += bu[i] / all; ew[i] += bw[i] / all; } } });
    /* `sure` games at the start's own weight stand beside the real ones */
    u = u.map((x, i) => x * ((ou[i] + sure * u0[i]) / (eu[i] + sure * x)) ** 0.8); w = w.map((x, i) => x * ((ow[i] + sure * w0[i]) / (ew[i] + sure * x)) ** 0.8);
  }
  return { u, w };
}
async function run() {
  const store = openStore(), all = {}; for (const L of AF_LEAGUES) all[L.key] = rowsOf(await store.json(SEASONS + L.key + ".json.gz"), await store.json(SEASONS + L.key + "-lines.json.gz")); if (process.argv.includes("--beside")) for (const L of AF_LEAGUES) beside(L.name, all[L.key]);
  const t0 = Date.now(), keys = Object.keys(all), rows = keys.map((k) => all[k].filter((r) => r.T1 !== null && r.D1 !== null)), fit = rows.map((l) => some(l.filter((r) => !r.b), 3500)), late = rows.map((l) => l.filter((r) => r.b)), one = new Float64Array(N + 1).fill(1), g = (v) => v.map((x) => f(x, 4)).join(" "), tell = (name, ps, ws) => keys.forEach((k, i) => console.log("SHAPE " + k + " " + name + " " + JSON.stringify(ps[i]) + ": before " + g(lossOf(some(rows[i].filter((r) => !r.b), 2500), ps[i], ws[i].u, ws[i].w)) + " | since " + g(lossOf(late[i], ps[i], ws[i].u, ws[i].w))));
  let ps = keys.map((_k, i) => tune(fit[i], { sT: 14, sD: 14, gT: 0, gD: 0 }, one, one)); tell("plain normal", ps, keys.map(() => ({ u: one, w: one })));
  let both = weights(fit, ps, null, 10); ps = keys.map((_k, i) => tune(fit[i], ps[i], both.u, both.w)); both = weights(fit, ps, both, 10, 8); tell("one set of scores for both leagues", ps, keys.map(() => both));
  for (const sure of [15, 60]) { const own = keys.map((_k, i) => weights([fit[i]], [ps[i]], both, sure)); tell("own scores, the common ones count for " + sure, ps, own); if (sure === 60) keys.forEach((k, i) => console.log("WEIGHTS " + k + " u " + Array.from(own[i].u.slice(0, 81)).map((x) => f(x, 2)).join(",") + " w " + Array.from(own[i].w.slice(0, 71)).map((x) => f(x, 2)).join(","))); }
  console.log("WEIGHTS both u " + Array.from(both.u.slice(0, 81)).map((x) => f(x, 2)).join(",") + " w " + Array.from(both.w.slice(0, 71)).map((x) => f(x, 2)).join(",") + "; " + Math.round((Date.now() - t0) / 1000) + " s");
  /* the first half: how much of the full game's points it holds, and what is left of our own number for it */
  keys.forEach((k, i) => { for (const b of [0, 1]) { const l = rows[i].filter((r) => r.b === b), X = l.map((r) => [1, r.T1, Math.abs(r.D1), r.x.h - r.x.t * 0.5]), y = l.map((r) => r.half), c = solve(X, y), e = l.map((r, n) => y[n] - add(X[n].map((v, m) => v * c[m]))), sd = Math.sqrt(mean(e.map((v) => v * v))), plain = Math.sqrt(mean(l.map((r) => (r.half - 0.5 * r.T1) ** 2))); console.log("HALF " + k + (b ? " since" : " before") + ": first half = " + f(c[0], 2) + " + " + f(c[1], 4) + " x total line + " + f(c[2], 4) + " x size of the handicap + " + f(c[3], 3) + " x (our half - half of our total); spread " + f(sd, 3) + ", with half of the total line " + f(plain, 3) + ", mean " + f(mean(y), 2) + " of " + f(mean(l.map((r) => r.T)), 2)); } });
}
/* least squares */
export function solve(X, y) { const n = X[0].length, A = Array.from({ length: n }, () => new Float64Array(n + 1)); X.forEach((x, r) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j]; A[i][n] += x[i] * y[r]; } }); for (let i = 0; i < n; i++) { A[i][i] += 1e-9; for (let k = i + 1; k < n; k++) { const m = A[k][i] / A[i][i]; for (let j = i; j <= n; j++) A[k][j] -= m * A[i][j]; } } const c = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { c[i] = A[i][n]; for (let j = i + 1; j < n; j++) c[i] -= A[i][j] * c[j]; c[i] /= A[i][i]; } return c; }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch((e) => { console.log("::error::Fit: " + ((e && e.stack) || e)); process.exit(1); });
