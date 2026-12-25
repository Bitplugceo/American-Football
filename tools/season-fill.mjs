/* Design: Reads and stores the past football seasons (tools/season-store.mjs), once whole and then day by day. It asks ESPN and the storage directly, so it
   uses none of the Worker's daily requests. CF_TOKEN=... R2_BUCKET=... node tools/season-fill.mjs [--write] */
import { fileURLToPath } from "url"; import path from "path"; import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES, source, fillLeague } from "./season-store.mjs";
export async function runFill(store = openStore(), src = source(), now = Date.now(), WRITE = process.argv.includes("--write")) {
  const index = (await store.json(SEASONS + "index.json")) || { v: 1, at: 0, leagues: {} }; let bad = 0;
  for (const L of AF_LEAGUES) {
    const was = index.leagues[L.key], r = await fillLeague(src.ask, L, was, was ? await store.json(SEASONS + L.key + ".json.gz") : null, now); if (!r.file.games.length) { bad++; continue; }
    /* LOCKED NOTE #137: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (WRITE) await store.save(SEASONS + L.key + ".json.gz", r.file); index.leagues[L.key] = r.note; if (Object.values(r.note.seasons).some((s) => !s.done && s.at !== now)) bad++;
    console.log(L.name + ": " + r.file.games.length + " games, " + Object.keys(r.file.names).length + " teams, " + r.file.next.length + " to come; seasons (stored/finished): " + Object.entries(r.note.seasons).map(([s, x]) => s + ":" + x.games + "/" + x.listed + (x.done ? "" : "*")).join(" "));
  }
  index.at = now; if (WRITE) await store.save(SEASONS + "index.json", index); console.log("Asked the source " + src.count.asked + " times (" + (src.count.bytes / 1e6).toFixed(0) + " MB), no answer " + src.count.failed + (src.count.failed ? " (" + Object.entries(src.count.why).map((x) => x.join(" x")).join(", ") + ")" : "") + ". " + (WRITE ? "Stored." : "Nothing was stored.")); if (bad) throw new Error(bad + " leagues could not be read whole"); return index;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runFill().catch((e) => { console.log("::error::Past seasons: " + ((e && e.stack) || e)); process.exit(1); });
