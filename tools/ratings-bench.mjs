/* Design: A bench for the team ratings. It follows the total, the margin and the first half of all stored games with many settings at the same time and
   prints how far each was from the results (squared, because that shows small differences best): on the seasons on which a setting is chosen, and on the
   later ones. It only reads. CF_TOKEN=... R2_BUCKET=... node tools/ratings-bench.mjs */
import { fileURLToPath } from "url"; import path from "path"; import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES } from "./season-store.mjs"; import { prepare, track, blend, RATING, SPORT, TOTAL, MARGIN, HALF } from "./ratings-core.mjs";
export const LATER_FROM = Date.UTC(2024, 6, 1) / 1000;
const all = (...lists) => lists.reduce((a, l) => a.flatMap((x) => l.map((y) => [...x, y])), [[]]);
const TRY = { nfl: [all([0.02, 0.04, 0.08, 0.15], [200, 400, 800, 3000], [0.4, 0.6, 0.8]), all([0.1, 0.2, 0.3, 0.5], [150, 300, 600, 3000], [0.3, 0.45, 0.6, 0.75]), all([0.01, 0.02, 0.04, 0.08], [200, 400, 800, 3000], [0.4, 0.6, 0.8])], ncaaf: [all([0.08, 0.15, 0.25, 0.4], [200, 400, 800, 3000], [0.4, 0.6, 0.75, 0.9]), all([0.4, 0.7, 1, 1.5], [200, 400, 800, 3000], [0.5, 0.65, 0.8, 0.9]), all([0.05, 0.1, 0.2, 0.3], [200, 400, 800, 3000], [0.4, 0.6, 0.75, 0.9])] };
/* the league's level or home side: slower and faster */
const HOW = [[{}, { level: 0, levelNew: 0 }, { level: 0, levelNew: 0.002 }, { level: 1e-4, levelNew: 0.002 }, { level: 2e-5, levelNew: 0.01 }, { level: 5e-5, levelNew: 0.03 }], [{}, { level: 0, levelNew: 0 }, { level: 0, levelNew: 0.002 }, { level: 1e-5, levelNew: 0.0005 }, { level: 0, levelNew: 0.005 }]];
const f = (x) => x.toFixed(3);
export function bench(file) {
  const P = prepare(file), n = P.team.size, count = new Int32Array(n), sport = SPORT[file.lk], base = RATING[file.lk], lists = TRY[file.lk].map((l, s) => l.map((x) => Object.assign({}, base[s][0], { spread: x[0], fade: x[1], keep: x[2] })).concat(HOW[s === MARGIN ? 1 : 0].slice(1).map((h) => Object.assign({}, base[s][0], h))));
  const T = lists.map((l, s) => l.map((c) => track(n, s, c, sport)).concat([blend(n, s, base[s], sport)])), out = [TOTAL, MARGIN, HALF].map((s) => [0, 1].map(() => ({ n: 0, e: new Float64Array(T[s].length), plain: 0 }))); let known = 0;
  for (const g of P.rows) {
    for (; known < P.rows.length && P.rows[known].t + P.wait <= g.t; known++) { const x = P.rows[known]; for (const l of T) for (const t of l) t.learn(x); count[x.a]++; count[x.b]++; }
    if (g.small || Math.min(count[g.a], count[g.b]) < 5) continue; const b = g.t >= LATER_FROM ? 1 : 0;
    for (const s of [TOTAL, MARGIN, HALF]) { const o = out[s][b]; o.n++; T[s].forEach((t, i) => { const e = g.y[s] - t.before(g).y; o.e[i] += e * e; }); const e = g.y[s] - (s === MARGIN && g.neutral ? 0 : T[s][0].base); o.plain += e * e; }
  }
  [TOTAL, MARGIN, HALF].forEach((s) => {
    const [a, b] = out[s]; console.log(file.name + " " + ["TOTAL", "MARGIN", "FIRST HALF"][s] + ": squared miss before " + new Date(LATER_FROM * 1000).toISOString().slice(0, 10) + " (" + a.n + " games) and since (" + b.n + "); the league's average alone " + f(a.plain / a.n) + " and " + f(b.plain / b.n) + "; the mix of memories " + f(a.e[T[s].length - 1] / a.n) + " and " + f(b.e[T[s].length - 1] / b.n) + "; level " + T[s][0].base.toFixed(2) + ", luck " + T[s][0].luck.toFixed(1) + ", spread " + T[s][0].spread.toFixed(3));
    const rows = lists[s].map((x, i) => [x, a.e[i] / a.n, b.e[i] / b.n, i]), own = rows.slice(0, TRY[file.lk][s].length).sort((x, y) => x[1] - y[1]); own.filter((_x, i) => i < 14 || i > own.length - 3).forEach(([x, p, q]) => console.log("  spread " + x.spread + ", fade " + x.fade + ", keep " + x.keep + ": " + f(p) + " " + f(q)));
    rows.slice(TRY[file.lk][s].length).forEach(([x, p, q]) => console.log("  level " + x.level + "/" + x.levelNew + ": " + f(p) + " " + f(q)));
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const store = openStore(); for (const L of AF_LEAGUES) bench(await store.json(SEASONS + L.key + ".json.gz")); }
