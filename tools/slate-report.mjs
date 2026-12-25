/* Design: What lies ready for today and tomorrow. The background run is only worth something when its predictions wait in the app before the owner opens it, so after every run this counts them:
   games, games with a line, games with a pick, and why the other markets have no pick. A technical reason (no rating, statistics not read, league records not loaded, a game that broke) in
   more than a tenth of the games, and in more than one, ends as an error, because then the run works and nobody gets anything from it; a single game is a warning. A page whose games all
   have a normal reason is fine. Only totals and leagues are printed: no team, no line and no pick. The run (tools/shadow-run.js) leaves its games in the file SLATE_FILE:
     [{ l: league, t: start, at: made, names: [home, away], failed: why the game was not predicted, m: [{ p: 1 with a pick, w: why not }] }]
   The same file stands in ice hockey, American football, tennis and baseball; basketball reads its own from the storage.   SLATE_FILE=... node tools/slate-report.mjs */
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
export const FAULT = /no rating of both teams|ratings of today have not been loaded|last 10 incomplete|market validator|TRUST NOT LOADED|Provider details|last-30 0\/|last-30 \d+\/0\b|not loaded|could not be (read|loaded)|(fetch|request) failed|fetch did not start|timed out|not selected|list changed|not in its league|HTTP \d|broke: |^run: /i;
/* ice hockey: a team of a friendly tournament that has too few finished matches of its own is normal; a list that the provider did not send ("Provider details", no raw records) is a fault */
const day = (ms) => new Date(ms).toISOString().slice(0, 10), top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
/* the reason of a no-play in a few general words: no name and no number */
export function reasonOf(why, names) {
  let t = String(why || "").replace(/^NO PLAY\s*[—-]+\s*/i, "").trim(); for (const n of names || []) if (n) t = t.split(String(n)).join("TEAM"); const tech = FAULT.test(t); if (!t) return ["no reason saved", false];
  t = t.replace(/^(stats|run|broke): /i, ""); const cut = /No pick: (.+)$/.exec(t); if (cut) t = cut[1]; /* tennis writes the chance first and the reason after it */
  t = t.replace(/ for .*?\. Accepted completed matches:.*$/, "").replace(/(history for|Accepted completed matches:?) .*$/, "$1").replace(/[-+−±]?\d+([.,]\d+)?%?/g, "#").replace(/\s+/g, " ").trim(); return [t.split(/[:;(]| — /)[0].trim().slice(0, 90) || "other", tech];
}
export function summary(rows, now) {
  const out = {}; for (const g of rows || []) {
    if (!(Number(g.t) > now)) continue; const d = out[day(g.t)] || (out[day(g.t)] = { games: 0, line: 0, pick: 0, picks: 0, none: 0, failed: 0, technical: 0, why: {}, broke: {}, league: {}, empty: {} }), L = d.league[g.l] || (d.league[g.l] = [0, 0]), M = g.m || []; d.games++; L[0]++; let tech = false;
    if (g.failed) { d.failed++; const [w, t] = reasonOf(g.failed, g.names); d.broke[w] = (d.broke[w] || 0) + 1; tech = t; } if (M.length || tech) d.line++; if (M.some((m) => m.p)) { d.pick++; L[1]++; }
    for (const m of M) { if (m.p) { d.picks++; continue; } d.none++; const [w, t] = reasonOf(m.w, g.names); d.why[w] = (d.why[w] || 0) + 1; tech = tech || t; if (!M.some((x) => x.p)) { const e = d.empty[g.l] || (d.empty[g.l] = {}); e[w] = (e[w] || 0) + 1; } }
    if (tech) d.technical++;
  } return out;
}
const list = (o, n) => top(o, n).map(([w, k]) => k + "x " + w).join(" | ");
export function tell(rows, now) {
  const S = summary(rows, now), out = []; let games = 0, tech = 0;
  for (const d of Object.keys(S).sort()) { const x = S[d]; games += x.line; tech += x.technical; out.push(d + " (still to start): " + x.games + " games, " + x.line + " with a line, " + x.pick + " with at least one pick. Markets with a line: " + x.picks + " picks, " + x.none + " without.", "  why no pick: " + (list(x.why, 14) || "-")); if (x.failed) out.push("  not predicted: " + x.failed + " games: " + list(x.broke, 6)); if (x.technical) out.push("  games stopped by a technical reason: " + x.technical);
    for (const [l, n] of Object.entries(x.league).sort((a, b) => b[1][0] - a[1][0]).slice(0, 14)) if (x.empty[l] && !n[1]) out.push("  no pick at all in " + l + " (" + n[0] + " games): " + list(x.empty[l], 4)); out.push("  leagues (games, with a pick): " + Object.entries(x.league).sort((a, b) => b[1][0] - a[1][0]).slice(0, 14).map(([l, n]) => l + " " + n.join("/")).join(", ")); }
  if (!games) out.push("Nothing is ready: no game with a line until the end of tomorrow."); const red = tech > 1 && tech > 0.1 * games; if (tech) out.push((red ? "::error::" : "::warning::") + tech + " of " + games + " games have markets without a pick for a technical reason."); return { out, red, games, tech };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const f = process.env.SLATE_FILE || ""; if (!f || !fs.existsSync(f)) console.log("The run left no list of its games: it ended before.");
  else { const r = tell(JSON.parse(fs.readFileSync(f, "utf8")), Date.now()); r.out.forEach((x) => console.log(x)); if (r.red) process.exitCode = 1; }
}
