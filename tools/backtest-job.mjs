/* Design: The backtest. Every stored past game with a bookmaker's line is played again as the app would have seen it that day (tools/backtest-core.mjs):
   how near were the ratings, the last ten games, the league's average and the bookmakers, and what would each way of picking have won at the real first
   and last lines. It asks the storage directly, so it uses none of the Worker's daily requests.
   CF_TOKEN=... R2_BUCKET=... node tools/backtest-job.mjs [--write] */
import { Worker, isMainThread, parentPort, workerData } from "worker_threads"; import { fileURLToPath } from "url"; import path from "path"; import fs from "fs"; import { createRequire } from "module"; const require = createRequire(import.meta.url), F = require("../shared/af-formula.js");
import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES } from "./season-store.mjs"; import { newCells, addCells, readCells, newCalls, addCalls, tellCalls } from "./scoreboard.mjs"; import { MARKETS, BOOKED, WAYS, PICKS, HONEST, LATER_FROM, newBook, replay, appRules } from "./backtest-core.mjs"; import { RATING_ID } from "./ratings-core.mjs";
const PAGE = fileURLToPath(new URL("../index.html", import.meta.url)), day = (s) => new Date(s * 1000).toISOString().slice(0, 10), r4 = (x) => Math.round(x * 1e4) / 1e4, names = PICKS.map((p) => p[0]).concat(HONEST.map(([h, w]) => "honest chance from " + 100 * h + "%" + (w.form ? ", last ten games as gate" : "") + (w.met ? ", last meetings as gate (from two on)" : "")));
export const addBook = (to, from) => { from.forEach((r, i) => r.forEach((m, j) => m.forEach((l, k) => l.forEach((b, n) => b.forEach((v, x) => { to[i][j][k][n][x] += v; }))))); return to; };
/* picks, and the share won with its uncertainty; a push counts for neither */
export const share = ([n, won, push]) => { const k = n - push; return k ? n + " picks " + (100 * won / k).toFixed(1) + "%" + (k >= 20 ? " +-" + (50 / Math.sqrt(k)).toFixed(1) : "") : "none"; };
if (!isMainThread && workerData && workerData.lk) {
  const store = openStore(), { lk, part, parts } = workerData, file = await store.json(SEASONS + lk + ".json.gz"), lines = await store.json(SEASONS + lk + "-lines.json.gz"); parentPort.postMessage(replay(file, lines, appRules(fs.readFileSync(PAGE, "utf8")), part, parts));
}
async function run() {
  const at = Date.now(), WRITE = process.argv.includes("--write"), N = 4, res = { v: 1, at, formula: F.ID, ratings: RATING_ID, laterFrom: LATER_FROM * 1000, ways: WAYS, picks: names, leagues: {} };
  for (const L of AF_LEAGUES) {
    const o = { games: 0, judged: 0, app: 0, first: 0, last: 0, cells: newCells(MARKETS.length, WAYS.length), book: newBook(), calls: [0, 1].map(() => WAYS.slice(0, 2).map(() => BOOKED.map(newCalls))) };
    await Promise.all(Array.from({ length: N }, (_, part) => new Promise((done, stop) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { lk: L.key, part, parts: N } }); w.on("error", stop); w.on("exit", (c) => (c ? stop(new Error("a thread stopped")) : done()));
      w.on("message", (r) => { o.games = r.games; o.trust = r.trust; o.judged += r.judged; o.app += r.app; if (r.first) { o.first = Math.min(o.first || 1e12, r.first); o.last = Math.max(o.last, r.last); } addCells(o.cells, r.cells); addBook(o.book, r.book); r.calls.forEach((b, i) => b.forEach((w2, j) => w2.forEach((c, k) => addCalls(o.calls[i][j][k], c)))); }); })));
    if (!o.judged) throw new Error(L.name + ": no past game could be judged"); const before = readCells(o.cells, MARKETS, WAYS, [0]), since = readCells(o.cells, MARKETS, WAYS, [1]);
    console.log(L.name + ": " + o.judged + " of " + o.games + " past games judged (" + day(o.first) + " to " + day(o.last) + "); in " + o.app + " of them the app could have predicted until now (ten games of both teams within 120 days). Formula " + F.ID + ", ratings " + RATING_ID + ". Share of our difference that is real today, [first line, last line]: " + JSON.stringify(o.trust) + ".");
    console.log("Loss, smaller is better; behind it the difference to the ratings and its uncertainty; before " + day(LATER_FROM) + " | since:");
    for (const m of MARKETS) if (before[m] && since[m]) console.log("  " + m + " (" + before[m].n + " | " + since[m].n + " games): " + WAYS.map((w, i) => w + " " + before[m].ways[i].loss.toFixed(4) + (i ? " (" + before[m].ways[i].d.toFixed(4) + " +-" + before[m].ways[i].se.toFixed(4) + ")" : "") + " | " + since[m].ways[i].loss.toFixed(4) + (i ? " (" + since[m].ways[i].d.toFixed(4) + " +-" + since[m].ways[i].se.toFixed(4) + ")" : "") + ", miss " + before[m].ways[i].miss.toFixed(2) + " | " + since[m].ways[i].miss.toFixed(2)).join("; "));
    console.log("Picks at the real lines, before " + day(LATER_FROM) + " | since (52.4% pays the usual price of 1.91):"); BOOKED.forEach((mk, k) => ["first line", "last line"].forEach((w, i) => { console.log("  " + (mk === "ft" ? "Total points" : "Handicap") + ", " + w); names.forEach((n, r) => console.log("    " + n + ": " + share(o.book[r][k][i][0]) + " | " + share(o.book[r][k][i][1]))); }));
    console.log("Called chance against what came true at the last line, since " + day(LATER_FROM) + ":"); BOOKED.forEach((mk, k) => ["ratings", "last ten games"].forEach((w, i) => console.log("  " + mk + ", " + w + ": " + tellCalls(o.calls[1][i][k]))));
    const tidy = (t) => Object.fromEntries(Object.entries(t).map(([m, x]) => [m, { n: x.n, loss: x.ways.map((w) => r4(w.loss)), se: x.ways.map((w) => r4(w.se)), miss: x.ways.map((w) => r4(w.miss)) }])); res.leagues[L.key] = { name: L.name, trust: o.trust, games: o.games, judged: o.judged, app: o.app, from: o.first * 1000, to: o.last * 1000, before: tidy(before), since: tidy(since), book: o.book, calls: o.calls };
  }
  if (WRITE) await store().save(SEASONS + "backtest.json.gz", res); console.log((WRITE ? "The result is stored. " : "Nothing was stored. ") + Math.round((Date.now() - at) / 1000) + " s.");
}
const store = () => openStore();
if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch((e) => { console.log("::error::Backtest: " + ((e && e.stack) || e)); process.exit(1); });
