/* Design: Reads and stores the past football seasons (tools/season-store.mjs), once whole and then day by day. It asks ESPN and the storage directly, so it
   uses none of the Worker's daily requests. CF_TOKEN=... R2_BUCKET=... node tools/season-fill.mjs [--write] */
import { fileURLToPath } from "url"; import path from "path"; import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES, source, fillLeague } from "./season-store.mjs"; import { ESPN_BASE, rowsOf, validFinal } from "../worker/espn.js";
export async function runFill(store = openStore(), src = source(), now = Date.now(), WRITE = process.argv.includes("--write")) {
  const index = (await store.json(SEASONS + "index.json")) || { v: 1, at: 0, leagues: {} }; let bad = 0;
  for (const L of AF_LEAGUES) {
    const was = index.leagues[L.key], r = await fillLeague(src.ask, L, was, was ? await store.json(SEASONS + L.key + ".json.gz") : null, now); if (!r.file.games.length) { bad++; continue; }
    if (WRITE) await store.save(SEASONS + L.key + ".json.gz", r.file); index.leagues[L.key] = r.note; if (Object.values(r.note.seasons).some((s) => !s.at)) bad++;
    console.log(L.name + ": " + r.file.games.length + " games, " + Object.keys(r.file.names).length + " teams, " + r.file.next.length + " to come; seasons (stored/finished): " + Object.entries(r.note.seasons).map(([s, x]) => s + ":" + x.games + "/" + x.listed + (x.done ? "" : "*")).join(" "));
  }
  index.at = now; if (WRITE) await store.save(SEASONS + "index.json", index); console.log("Asked the source " + src.count.asked + " times (" + (src.count.bytes / 1e6).toFixed(0) + " MB), no answer " + src.count.failed + (src.count.failed ? " (" + Object.entries(src.count.why).map((x) => x.join(" x")).join(", ") + ")" : "") + ". " + (WRITE ? "Stored." : "Nothing was stored.")); if (bad) throw new Error(bad + " leagues could not be read whole"); return index;
}
/* how the source answers different ways of asking for the same games (only reads) */
async function probe() {
  const nfl = ESPN_BASE + "nfl/scoreboard", ncaa = ESPN_BASE + "college-football/scoreboard", ua = { Accept: "application/json", "User-Agent": "Mozilla/5.0" };
  const wk = (y, t, w) => "?dates=" + y + "&seasontype=" + t + "&week=" + w, fbs = "&groups=80&limit=300";
  const list = [nfl + wk(2014, 2, 17), nfl + wk(2024, 2, 18), nfl + wk(2024, 2, 19), nfl + wk(2024, 3, 1), nfl + wk(2024, 3, 2), nfl + wk(2024, 3, 3), nfl + wk(2024, 3, 4), nfl + wk(2024, 3, 5), nfl + wk(2026, 2, 16), nfl + "?dates=202410&limit=300", nfl + "?dates=2024&limit=900", nfl + "?dates=2024&seasontype=2&limit=900",
    ncaa + wk(2014, 2, 1) + fbs, ncaa + wk(2014, 2, 6) + fbs, ncaa + wk(2014, 2, 15) + fbs, ncaa + wk(2014, 2, 16) + fbs, ncaa + wk(2014, 3, 1) + fbs, ncaa + wk(2014, 3, 2) + fbs, ncaa + wk(2024, 2, 1) + fbs, ncaa + wk(2024, 2, 15) + fbs, ncaa + wk(2024, 2, 16) + fbs, ncaa + wk(2024, 2, 17) + fbs, ncaa + wk(2024, 3, 1) + fbs, ncaa + wk(2024, 3, 2) + fbs, ncaa + wk(2025, 3, 1) + fbs, ncaa + "?dates=202410" + fbs, ncaa + "?dates=2024&seasontype=2&groups=80&limit=900"];
  for (const u of list) {
    const h = ua;
    let text = ""; try { const r = await fetch(u, { headers: h, signal: AbortSignal.timeout(30000) }), t = await r.text(); text = "HTTP " + r.status + ", " + t.length + " bytes"; try { const j = JSON.parse(t); text += j.events ? ", " + j.events.length + " games, " + rowsOf(j, null).filter(validFinal).length + " with all quarters, " + (() => { const t = rowsOf(j, null).map((x) => x.t).sort((a, b) => a - b), d = (x) => new Date(x).toISOString().slice(0, 10); return t.length ? d(t[0]) + " to " + d(t[t.length - 1]) + ", kinds " + [...new Set(rowsOf(j, null).map((x) => x.ty))].join("/") : ""; })() : ", " + t.slice(0, 160); } catch (_e) { text += ", " + t.slice(0, 160).replace(/\s+/g, " "); } } catch (e) { text = String((e && e.cause && e.cause.code) || e); }
    console.log(u.replace(ESPN_BASE, "") + (h === ua ? "" : " (no browser name)") + ": " + text);
  }
}
if (process.argv.includes("--probe")) await probe();
else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runFill().catch((e) => { console.log("::error::Past seasons: " + ((e && e.stack) || e)); process.exit(1); });
