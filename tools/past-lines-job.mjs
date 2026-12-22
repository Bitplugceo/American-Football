/* Design: Stores the bookmakers' lines of the past games (tools/past-lines.mjs), so many a run, and keeps what it has when the source stops answering.
   CF_TOKEN=... R2_BUCKET=... node tools/past-lines-job.mjs [--write] [--max=6000] */
import { fileURLToPath } from "url"; import path from "path"; import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES, source } from "./season-store.mjs"; import { readLines } from "./past-lines.mjs";
export async function runLines(store = openStore(), src = source(), now = Date.now(), WRITE = process.argv.includes("--write"), max = Number((process.argv.find((x) => x.startsWith("--max=")) || "").slice(6)) || 6000) {
  let bad = 0;
  for (const L of AF_LEAGUES) {
    const file = await store.json(SEASONS + L.key + ".json.gz"); if (!file) continue; const key = SEASONS + L.key + "-lines.json.gz", had = (await store.json(key)) || { v: 1, at: 0, games: {} }, r = await readLines(src.ask, "football/leagues/" + L.espn, file.games, had.games, now, max);
    had.at = now; if (WRITE && r.got + r.none) await store.save(key, had); const all = Object.values(had.games), by = {}; for (const g of file.games) { const x = by[g[9]] || (by[g[9]] = [0, 0, 0]), o = had.games[g[0]]; x[0]++; if (o) x[1]++; if (o && o[2]) x[2]++; }
    console.log(L.name + ": asked " + r.asked + " games, " + r.got + " with lines, " + r.none + " without, " + r.failed + " not answered, " + r.left + " still to ask" + (r.stop ? " (stopped: " + r.stop + ")" : "") + ". Stored " + all.length + "; by season (games/with a last line/with a first line): " + Object.entries(by).map(([s, x]) => s + ":" + x.join("/")).join(" "));
    if (r.stop || r.failed > 0.05 * r.asked + 5) bad++;
  }
  console.log("Asked the source " + src.count.asked + " times (" + (src.count.bytes / 1e6).toFixed(0) + " MB). " + (WRITE ? "Stored." : "Nothing was stored.")); if (bad) throw new Error("the source did not answer for many games");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runLines().catch((e) => { console.log("::error::Past lines: " + ((e && e.stack) || e)); process.exit(1); });
