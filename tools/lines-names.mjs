/* Design: How the line history finds American football games: the server's own name rule (worker/cb-fallback.js), so app, server and history always agree. */
import { srPair, teamSim } from "../worker/cb-fallback.js"; import { PREFIX } from "../worker/store.js";
export function findGame(pool, g, sure) {
  const cb = { home: { name: g.h, key: g.hk }, away: { name: g.a, key: g.ak } }, games = pool.map((x) => ({ id: x.id, uts: x.t / 1000, h: { n: (x.hn && x.hn[0]) || x.h, m: (x.hn && x.hn[1]) || x.h }, a: { n: (x.an && x.an[0]) || x.a, m: (x.an && x.an[1]) || x.a } }));
  if (sure && games.length === 1) { const x = games[0]; return { g: pool[0], swapped: Math.min(teamSim(cb.home, x.a), teamSim(cb.away, x.h)) > Math.min(teamSim(cb.home, x.h), teamSim(cb.away, x.a)) }; }
  const hit = srPair(games, cb, g.t); return hit ? { g: pool.find((x) => x.id === hit.g.id), swapped: hit.swapped } : null;
}
/* the numbers the server found already: Cloudbet's -> Sportradar's */
export async function known(store) { const f = await store.json(PREFIX + "sb/cb-supplement.json"), out = {}; for (const e of (f && f.events) || []) { const n = /(\d+)$/.exec(String(e.eventId || "")); if (n && e.cbId) out[String(e.cbId)] = n[1]; } return out; }
/* when SportyBet last answered the Worker: times and counts only */
export async function sportyHealth(store, now) {
  const s = (await store.json(PREFIX + "sb/state.json")) || {}, p = (await store.json(PREFIX + "sb/snapshot.json")) || {}, jobs = s.jobs || [], ok = jobs.filter((x) => x.res && x.res.ok), ago = (t) => (Number(t) > 0 ? Math.round((now - t) / 60e3) + " min ago" : "never");
  return "SportyBet list: asked " + ago(jobs[0] && jobs[0].at) + ", last answer " + ago(ok[0] && ok[0].at) + ", " + Object.values(p.pages || {}).reduce((n, x) => n + (x.events || []).length, 0) + " games on " + (p.nPages || 0) + " pages; last error " + ((jobs.find((x) => !(x.res && x.res.ok)) || { res: {} }).res.error || "none") + "; answered " + ok.length + " of its last " + jobs.length + " reads.";
}
