/* Design: The backtest of every setting for American football (tools/settings-core.mjs, tools/settings-run.mjs): brings in the stored past seasons, the ratings that play in the app, its
   older formula from the last ten games, and the bookmakers' first and last lines. It only reads; the log shows totals.  CF_TOKEN=... CF_ACC=... R2_BUCKET=... node tools/settings-job.mjs */
import fs from "fs"; import { fileURLToPath } from "url"; import { SEASONS, AF_LEAGUES } from "./season-store.mjs"; import { lists, lastTen, LATER_FROM, MIN_GAMES } from "./backtest-core.mjs"; import { prepare, follow } from "./ratings-core.mjs"; import { thread, main, isMainThread, workerData } from "./settings-run.mjs";
const pair = (h, a) => [h + a, h - a]; export const PARTS = ["full game", "1st half"];
/* LOCKED NOTE #265: fixed for good, do not review or change. See LOCKED-NOTES.md. */
export function bring(file, lines) {
  const P = prepare(file), K = follow(P), raw = new Map(file.games.map((g) => [g[0], g])), L = lists(file, P.wait);
  const games = P.rows.map((p) => {
    const g = raw.get(p.id), ok = K.until(p.t), l = lines && lines.games[p.id], [last, first] = [l && l[1], l && l[2]], T = (x) => (x && x[1] !== null ? x[1] : null), D = (x) => (x && x[0] !== null ? -x[0] : null); L.until(p.t); let now = null, old = null;
    if (ok && !p.small && K.games(p) >= MIN_GAMES) { const r = K.rate(p), any = L.at(g, 1e9), N = L.numbers(p.t), ten = N.n >= 60 && any.gH.length >= 10 && any.gA.length >= 10 ? lastTen(N, any.gH, any.gA, p.neutral) : null; now = [[r.t, r.d], [r.h, NaN]]; old = ten ? [[ten.t, ten.d], [NaN, NaN]] : null; }
    return { t: p.t, known: p.t + P.wait, a: p.a, b: p.b, neutral: p.neutral, skip: p.small, y: [pair(g[6], g[7]), pair(g[10][0] + g[10][1], g[11][0] + g[11][1])], now, rate: now, old: old && [old[0], now[1]], line: l ? { t: [T(first), T(last)], d: [D(first), D(last)] } : null };
  });
  return { key: file.lk, name: file.name, years: 6, games };
}
const load = async (store, lk) => { const file = await store.json(SEASONS + lk + ".json.gz"); return file && bring(file, await store.json(SEASONS + lk + "-lines.json.gz")); };
const plan = async () => ({ list: AF_LEAGUES.map((L) => L.key), parts: PARTS, valid: Date.UTC(2021, 6, 1) / 1000, later: LATER_FROM, groups: Object.fromEntries(AF_LEAGUES.map((L) => [L.name, [L.key]])), scale: 1, detail: AF_LEAGUES.map((L) => L.key) });
if (!isMainThread && workerData && workerData.settings) await thread(load); else if (isMainThread && process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(fileURLToPath(import.meta.url), plan).catch((e) => { console.log("::error::Settings: " + ((e && e.stack) || e)); process.exit(1); });
