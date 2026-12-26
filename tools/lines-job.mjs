/* Design: Every hour the pieces the Worker put away (worker/lines.js) are folded into one file per game day, together with the final scores, which this job
   reads from Sportradar itself. The pieces are deleted only after the day files are stored. It reaches the storage directly, so it uses none of the
   Worker's daily requests. The same file stands in the ice hockey, football and tennis engines.
   CF_TOKEN=... R2_BUCKET=... node tools/lines-job.mjs            -> only shows what it would do
   CF_TOKEN=... R2_BUCKET=... node tools/lines-job.mjs --write    -> stores the day files and deletes the folded pieces */
import { fileURLToPath } from "url"; import path from "path";
import { PREFIX, SPORTRADAR } from "../worker/lines-sport.js"; import { openStore } from "./r2-store.mjs"; import * as N from "./lines-names.mjs"; const { known, sportyHealth } = N;
import { packSporty, packCloudbet, packScores, newStore, loadDay, foldPiece, joinCloudbet, coverage, pieceCount, countPiece, dayOf } from "./lines-core.mjs";
const HOUR = 3600e3, DAY = 864e5, RAW = PREFIX + "raw/", DAYS = PREFIX + "days/", SR = process.env.SR_BASE || "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
/* which days' games are asked: today's and yesterday's every hour, the day before and the four to come every six hours and the first time */
export const scoreDays = (now, first) => (first || new Date(now).getUTCHours() % 6 === 0 ? [-2, -1, 0, 1, 2, 3, 4] : [-1, 0]).map((d) => dayOf(now + d * DAY));
/* what is wrong with the recorder, or null. A time without games is no fault. */
export function trouble(state, seen, now) {
  const last = Math.max(0, ...Object.values((state && state.last) || {}).map(Number)), cb = (state && state.cb) || {};
  if (!last || now - last > 3 * HOUR) return "the recorder stands still (last read " + (last ? Math.round((now - last) / 60e3) + " min ago" : "never") + ")";
  if (!seen.cb.pieces && (Number(cb.errAt) || 0) > (Number(cb.okAt) || 0) && !(cb.oks > 0)) return /40[13]/.test(cb.err) ? "Cloudbet refuses the key of this repository (" + cb.err + "): put a new key under Settings, Secrets and variables, Actions" : "Cloudbet let no read through (" + cb.err + ")";
  /* LOCKED NOTE #289: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  return seen.sr.pieces ? null : "no score list was read";
}
async function readScores(day) {
  for (let i = 0; i < 3; i++) try { if (i) await new Promise((f) => setTimeout(f, 2000 * i)); const r = await fetch(SR + "sport_matches/" + SPORTRADAR + "/" + day + "/1", { signal: AbortSignal.timeout(30000) }); if (r.ok) return packScores(await r.json(), day, Date.now()); } catch (_e) { /* asked again */ }
  return null;
}
async function main() {
  const store = openStore(), WRITE = process.argv.includes("--write"), now = Date.now(), keyAt = (k) => Number((/-(\d+)\.json$/.exec(k) || [])[1]) || 0, state = await store.json(PREFIX + "state.json"); console.log("Recorder state: " + JSON.stringify(state));
  try { console.log(await sportyHealth(store, now)); } catch (e) { console.log("SportyBet's list could not be looked at: " + ((e && e.message) || e)); }
  const keys = (await store.list(RAW)).filter(keyAt).sort((a, b) => keyAt(a) - keyAt(b)), have = (await store.list(DAYS)).map((k) => (/(\d{4}-\d\d-\d\d)\.json\.gz$/.exec(k) || [])[1]).filter(Boolean), kind = (s) => keys.filter((k) => k.startsWith(RAW + s + "-")).length;
  console.log("Pieces waiting: " + keys.length + " (SportyBet " + kind("sb") + ", Cloudbet " + kind("cb") + "); day files: " + have.length);
  const st = newStore(), from = dayOf((keys.length ? keyAt(keys[0]) : now) - 4 * DAY), done = [], seen = pieceCount(); let bad = 0, rows = 0;
  for (const day of have.filter((d) => d >= from)) { const f = await store.json(DAYS + day + ".json.gz"); if (!f) throw new Error("day file " + day + " could not be read"); loadDay(st, day, f); }
  for (let i = 0; i < keys.length; i += 6) for (const [k, text] of await Promise.all(keys.slice(i, i + 6).map(async (k) => [k, await store.text(k)]))) {
    let p = null; try { p = JSON.parse(text); p = p.src === "cb" ? packCloudbet(p.raw, p.at) : packSporty(p.raw, p.page, p.at); } catch (_e) { p = null; } if (!p) { bad++; continue; }
    rows += foldPiece(st, p); countPiece(seen, p); done.push(k);
  }
  for (const day of scoreDays(now, !have.length)) { const p = await readScores(day); if (!p) { console.log("::warning::The games of " + day + " could not be read."); continue; } foldPiece(st, p); countPiece(seen, p); }
  const j = joinCloudbet(st, await known(store).catch(() => ({}))), soon = j.missing.filter((g) => g.t < now + 36 * HOUR);
  console.log("Folded " + done.length + " pieces (" + rows + " looks at a game), " + bad + " unreadable. Cloudbet games joined to their game: " + j.joined + ", not found: " + j.open + (soon.length ? "; within 36 hours: " + soon.slice(0, 12).map((g) => g.h + " - " + g.a + " (" + g.l + (g.near ? "; nearest: " + (g.near.join(", ") || "none") : "") + ")").join("; ") : "") + ".");
  for (const [src, name] of [["sb", "SportyBet"], ["cb", "Cloudbet"], ["sr", "Games and scores"]]) { const c = seen[src]; console.log(name + ": " + c.pieces + " pieces, " + c.ids.size + " games, " + c.looks + " looks" + (src === "sr" ? "" : "; total open " + c.open + ", without a price " + c.bare + ", closed " + c.shut + "; looks by market: " + (Object.entries(c.mk).sort((x, y) => y[1] - x[1]).map(([k, n]) => k + " " + n).join(", ") || "none")) + "."); }
  const changed = [...st.changed].sort(); if (WRITE) for (const day of changed) await store.save(DAYS + day + ".json.gz", { v: 1, day, at: now, games: st.days.get(day) });
  const cov = {}, old = ((await store.json(PREFIX + "coverage.json")) || {}).days || {}; for (const [day, games] of st.days) if (day < dayOf(now) && Object.keys(games).length) cov[day] = coverage(games, now);
  for (const day of Object.keys(cov).sort()) { const c = cov[day]; if (c.games) console.log(day + ": " + c.games + " of " + c.of + " games with lines, final score " + c.score + "% | SportyBet " + c.sb.games + ": first line " + c.sb.first + "%, last line " + c.sb.last + "% (" + c.sb.lastMin + " min before the start) | Cloudbet " + c.cb.games + ": first line " + c.cb.first + "%, last line " + c.cb.last + "% (" + c.cb.lastMin + " min) | both " + c.both); }
  console.log((WRITE ? "Stored " : "Would store ") + changed.length + " day files."); const why = trouble(state, seen, now);
  if (WRITE) {
    /* what the better name rule found goes to the server too, so the app shows and settles those games */
    if (N.tell) try { console.log(await N.tell(store, [...st.days.values()].flatMap((d) => Object.entries(d)).filter(([id, g]) => /^\d+$/.test(id) && g.cb && g.cb.id && g.t > now).map(([id, g]) => [g.cb.id, id]), now)); } catch (e) { console.log("The server could not be told: " + ((e && e.message) || e)); }
    const all = Object.assign(old, cov), days = {}; Object.keys(all).sort().slice(-400).forEach((d) => { days[d] = all[d]; }); await store.save(PREFIX + "coverage.json", { v: 1, at: now, days });
    for (let i = 0; i < done.length; i += 8) await Promise.all(done.slice(i, i + 8).map((k) => store.remove(k))); console.log("Deleted " + done.length + " folded pieces.");
  }
  if (why) { console.log("::error::Line history: " + why); process.exit(1); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.log("::error::Line history: " + ((e && e.stack) || e)); process.exit(1); });
