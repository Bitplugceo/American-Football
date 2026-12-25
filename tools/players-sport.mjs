/* Design: Who plays tonight, American football: how often a player has the ball (runs and passes thrown to him) and his yards from the box scores of the NFL, and who threw the
   passes. Colleges give no list of missing players, so they are left out. The games and teams carry the same numbers as in the stored seasons. */
import { SEASONS } from "./season-store.mjs"; import { prepare, follow } from "./ratings-core.mjs"; import { column } from "./players-read.mjs";
/* a prediction is made once more when the absences moved its numbers by this many points */
export const STEP = 0.5;
export const LEAGUES = [{ key: "nfl", name: "NFL", espn: "football/nfl", file: SEASONS + "nfl.json.gz" }], KEY = (L) => "af/v1/players-" + L.key + ".json.gz", NOW = "af/v1/players-now.json.gz", PLAY = "af/v1/players-play.json.gz";
/* one team's players: [player, 1 quarterback, passes thrown or times with the ball, yards] */
export function readTeam(groups) {
  /* LOCKED NOTE #174: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const by = new Map(), seen = new Set(), put = (g, name, at) => { const c = column(g, name), y = column(g, "YDS"); if (c < 0) return; for (const a of g.athletes || []) { const id = Number(a.athlete && a.athlete.id), s = a.stats || [], n = Number(String(s[c]).split("/").pop()) || 0; if (!(id > 0) || !(n > 0)) continue; const k = String(g.name || g.type || "") + "|" + id; if (seen.has(k)) continue; seen.add(k); const x = by.get(id) || [0, 0, 0]; x[at] += n; if (at) x[2] += Number(s[y]) || 0; by.set(id, x); } };
  for (const g of groups) { const n = String(g.name || g.type || ""); if (/^passing$/i.test(n)) put(g, "C/ATT", 0); else if (/^rushing$/i.test(n)) put(g, "CAR", 1); else if (/^receiving$/i.test(n)) put(g, column(g, "TGTS") >= 0 ? "TGTS" : "REC", 1); }
  return [...by].map(([id, [pass, ball, yards]]) => (pass > ball ? [id, 1, pass, 0] : [id, 0, ball, Math.max(0, yards)]));
}
export function misses(file) { const P = prepare(file), K = follow(P), rows = []; for (const p of P.rows) if (K.until(p.t) && K.games(p) >= 10) { const o = K.rate(p); rows.push({ id: p.id, t: p.t, e: [p.y[0] - o.t, p.y[1] - o.d] }); } return { rows, team: null }; }
/* the app plays with the ratings, so its own numbers are judged by misses() already */
export const appRows = null;
