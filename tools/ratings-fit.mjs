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
export function shape(rows, opt = {}) {
  let u = new Float64Array(N + 1).fill(1), w = new Float64Array(N + 1).fill(1), p = Object.assign({ sT: 13, sD: 13, gT: 0, gD: 0 }, opt); const fitR = rows.filter((r) => !r.b), mT = mean(fitR.map((r) => r.T1));
  const sd = (r, q) => [q.sT * Math.exp(q.gT * (r.T1 - mT) / 10), q.sD * Math.exp(q.gD * (r.T1 - mT) / 10)];
  /* loss of the exact score, of the total, of the margin, of each side's points */
  const loss = (l, q, uu, ww) => { let s = [0, 0, 0, 0]; for (const r of l) { const [sT, sD] = sd(r, q); let t = 0, d = 0, h = 0, x = 0; const all = grid(r.T1, r.D1, sT, sD, uu, ww, (i, j, z) => { if (i + j === r.T) t += z; if (i - j === r.D) d += z; if (i === r.h) h += z; if (i === r.h && j === r.a) x = z; }); s[0] -= Math.log(Math.max(1e-12, x / all)); s[1] -= Math.log(Math.max(1e-12, t / all)); s[2] -= Math.log(Math.max(1e-12, d / all)); s[3] -= Math.log(Math.max(1e-12, h / all)); } return s.map((y) => y / l.length); };
  const one = new Float64Array(N + 1).fill(1), sample = fitR.filter((_r, i) => i % Math.max(1, Math.floor(fitR.length / 1500)) === 0), tune = (uu, ww) => { let best = loss(sample, p, uu, ww)[0]; for (const step of [0.08, 0.03, 0.01]) for (const k of ["sT", "sD", "gT", "gD"]) for (const dir of [1, -1]) for (;;) { const q = Object.assign({}, p, { [k]: k[0] === "s" ? p[k] * (1 + dir * step) : p[k] + dir * step / 2 }), l = loss(sample, q, uu, ww)[0]; if (l < best - 1e-6) { best = l; p = q; } else break; } };
  tune(one, one); const plain = Object.assign({}, p), P0 = [0, 1].map((b) => loss(rows.filter((r) => r.b === b), plain, one, one));
  for (let round = 0; round < 14; round++) {
    const eu = new Float64Array(N + 1), ew = new Float64Array(N + 1), ou = new Float64Array(N + 1), ow = new Float64Array(N + 1), bu = new Float64Array(N + 1), bw = new Float64Array(N + 1);
    for (const r of fitR) { const [sT, sD] = sd(r, p); bu.fill(0); bw.fill(0); const all = grid(r.T1, r.D1, sT, sD, u, w, (i, j, z) => { bu[i] += z; bu[j] += z; bw[Math.abs(i - j)] += z; }); for (let i = 0; i <= N; i++) { eu[i] += bu[i] / all; ew[i] += bw[i] / all; } ou[Math.min(N, r.h)]++; ou[Math.min(N, r.a)]++; ow[Math.min(N, Math.abs(r.D))]++; }
    u = u.map((x, i) => x * ((ou[i] + 8) / (eu[i] + 8)) ** 0.7); w = w.map((x, i) => x * ((ow[i] + 8) / (ew[i] + 8)) ** 0.7); if (round === 4 || round === 9) tune(u, w);
  }
  return { u, w, p, plain, P0, P1: [0, 1].map((b) => loss(rows.filter((r) => r.b === b), p, u, w)), mT };
}
async function run() {
  const store = openStore();
  for (const L of AF_LEAGUES) {
    const file = await store.json(SEASONS + L.key + ".json.gz"), lines = await store.json(SEASONS + L.key + "-lines.json.gz"), rows = rowsOf(file, lines); beside(L.name, rows);
    const t = Date.now(), have = rows.filter((r) => r.T1 !== null && r.D1 !== null), s = shape(have), g = (v) => v.map((x) => f(x, 4)).join(" "); console.log(L.name + " SHAPE around the last line, " + have.length + " games, " + Math.round((Date.now() - t) / 1000) + " s; loss of the exact score, total, margin, home points");
    console.log("   plain normal " + JSON.stringify(s.plain) + ": before " + g(s.P0[0]) + " | since " + g(s.P0[1])); console.log("   with football's own scores " + JSON.stringify(s.p) + ": before " + g(s.P1[0]) + " | since " + g(s.P1[1])); console.log("   mean total " + f(s.mT, 2) + "; points " + Array.from(s.u.slice(0, 61)).map((x) => f(x, 3)).join(",")); console.log("   margins " + Array.from(s.w.slice(0, 41)).map((x) => f(x, 3)).join(","));
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch((e) => { console.log("::error::Fit: " + ((e && e.stack) || e)); process.exit(1); });
