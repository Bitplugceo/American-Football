/* Design: The numbers of the coming football games, made anew every day from every past game. For both leagues all games are followed in order of time
   (tools/ratings-core.mjs), and two files come out: the coming games, for the app, and the games since the lines are recorded, with the numbers as they
   stood on the morning of the game, for the learner. It asks the storage directly and uses none of the Worker's daily requests.
     af/v1/seasons/next.json.gz    { v, id, at, trust, open, numbers, games: [[game, start (s), home, away, league, total, margin, 1 neutral, earlier games
                                   of the team that has fewer, home's last ten games, away's, last meetings]], past }
                                   a last game: [game, start (s), opponent, 1 home + 2 neutral ground, for, against, first half for, against]
                                   a meeting: [game, start (s), points of the coming game's home side, of its away side, first half home, away]
     af/v1/seasons/rated.json.gz   { v, id, at, games: { "<game>": [total, margin, first half, earlier games, league] } }
     trust: the share of our difference to a line that past games have shown to be real (honest() in the formula)
     open: the markets that may be played, by league: { nfl: { ft: [1 or 0, picks, share won, picks since July 2024, share won] } }
     numbers: the league's averages and spreads over its last twelve months, for the app's tables
   CF_TOKEN=... R2_BUCKET=... node tools/ratings-job.mjs [--write] */
import { fileURLToPath } from "url"; import path from "path"; import { createRequire } from "module"; const require = createRequire(import.meta.url), F = require("../shared/af-formula.js");
import { openStore } from "./r2-store.mjs"; import { SEASONS, AF_LEAGUES } from "./season-store.mjs"; import { leagueNumbers, H2H_MAX, H2H_SEASONS } from "../worker/espn.js"; import { prepare, follow, RATING_ID } from "./ratings-core.mjs"; import { BOOKED, SIDES, PICKS, HONEST, MIN_GAMES } from "./backtest-core.mjs";
export const ID = F.ID + "/" + RATING_ID, SINCE = Date.UTC(2026, 11, 20) / 1000, RUN = 6.4 * 3600, DAY = 86400; /* the ratings of a day are ready at about this time (UTC) */
const day = (s) => new Date(s * 1000).toISOString().slice(0, 10), r3 = (x) => Math.round(x * 1e3) / 1e3;
export const ready = (start) => Math.floor((start - RUN) / DAY) * DAY + RUN;
/* Design: The past seasons decide which market plays. Every day all past games are played again at the bookmakers' first and last lines
   (tools/backtest-job.mjs). A market is open when its picks won at least what the usual price of 1.91 needs, over all seasons and also in the newer ones,
   and when there were enough of them to say so. The others are predicted and shown, but not played, until they pass. */
export const OPEN = { picks: 100, won: 0.524 };
export function openOf(league) {
  const at = PICKS.length + HONEST.findIndex(([lo, w]) => lo === F.PLAY.from && w.cap === F.PLAY.cap && !w.form && !w.met), out = {};
  BOOKED.concat(SIDES).forEach((mk, k) => { const c = league.book[at][k], add = (blocks) => { let n = 0, won = 0; for (const line of c) for (const b of blocks) { n += line[b][0] - line[b][2]; won += line[b][1]; } return [n, n ? won / n : 0]; }, all = add([0, 1]), since = add([1]); out[mk] = [all[0] >= OPEN.picks && all[1] >= OPEN.won && since[1] >= OPEN.won ? 1 : 0, all[0], r3(all[1]), since[0], r3(since[1])]; });
  return out;
}
/* the last ten finished games of a team before a time, and the last meetings of two teams, the newest first, over the end of a season */
export function lastGames(file, before) {
  const of = new Map(), put = (k, x) => { if (!of.has(k)) of.set(k, []); of.get(k).push(x); }, pair = (a, b) => Math.min(a, b) + "/" + Math.max(a, b);
  for (const g of file.games) {
    if (g[1] + 4.5 * 3600 > before) break; const H = g[10][0] + g[10][1], A = g[11][0] + g[11][1], ns = g[8] & 1 ? 2 : 0;
    put(g[2], [g[0], g[1], g[3], 1 + ns, g[6], g[7], H, A]); put(g[3], [g[0], g[1], g[2], ns, g[7], g[6], A, H]); put(pair(g[2], g[3]), [g[2], [g[0], g[1], g[6], g[7], H, A], [g[0], g[1], g[7], g[6], A, H]]);
  }
  return { last: (t) => (of.get(t) || []).slice(-10).reverse(), met: (home, away) => (of.get(pair(home, away)) || []).filter((x) => x[1][1] > before - H2H_SEASONS * 365 * DAY).slice(-H2H_MAX).reverse().map((x) => (x[0] === home ? x[1] : x[2])) };
}
/* the league's averages and spreads over the last twelve months it played in, made by the server's own function */
export const numbersOf = (file, now) => leagueNumbers(file.games.filter((g) => g[1] * 1000 > now - 365 * 864e5).map((g) => ({ id: String(g[0]), t: g[1] * 1000, done: true, ty: g[8] & 4 ? 3 : 2, ns: !!(g[8] & 1), ot: g[8] & 2 ? 1 : 0, hs: g[6], as: g[7], q: g[10].map((x, i) => [x, g[11][i]]), qt: [g[6], g[7]] })));
export function rateNext(file, now) {
  const next = (file.next || []).filter((g) => g[1] * 1000 > now - 6 * 36e5); if (!next.length) return []; const P = prepare(file), K = follow(P), { last, met } = lastGames(file, now / 1000); if (!K.until(now / 1000)) return [];
  return next.map((g) => { const team = (id) => { const i = P.team.get(P.key(id, g[7])); return i === undefined ? -1 : i; }, x = { t: g[1], a: team(g[2]), b: team(g[3]), neutral: g[6], season: P.season.has(g[7]) ? P.season.get(g[7]) : P.season.size }, small = [g[2], g[3]].some((id) => P.key(id, g[7]) !== id), r = K.rate(x); return [g[0], g[1], g[2], g[3], file.lk, r.t, r.d, g[6], small ? 0 : K.games(x), last(g[2]), last(g[3]), met(g[2], g[3])]; });
}
/* the games of a league since a day, each with what was known on its own morning */
export function rateSince(file, since = SINCE) { const P = prepare(file), K = follow(P), out = {}; for (const g of P.rows) if (g.t >= since && K.until(ready(g.t))) { const r = K.rate(g); out[g.id] = [r.t, r.d, r.h, g.small ? 0 : K.games(g), file.lk]; } return out; }

export async function runRatings(store = openStore(), now = Date.now(), WRITE = process.argv.includes("--write")) {
  const past = await store.json(SEASONS + "backtest.json.gz"), own = past && past.formula === F.ID && past.ratings === RATING_ID ? past : null, games = [], rated = {}, trust = { part: F.TRUST.part }, open = {}, numbers = {}, told = {};
  for (const L of AF_LEAGUES) {
    const file = await store.json(SEASONS + L.key + ".json.gz"); if (!file || !file.games.length) throw new Error(L.name + ": no past seasons are stored"); games.push(...rateNext(file, now)); Object.assign(rated, rateSince(file)); numbers[L.key] = numbersOf(file, now); const b = own && own.leagues[L.key]; trust[L.key] = b ? { t: b.trust.t, d: b.trust.d } : F.TRUST[L.key]; if (!b) continue; open[L.key] = openOf(b);
    /* the ratings have to be nearer to the results than the last ten games were, in the full game and in the handicap */
    for (const m of ["ft", "hcp"]) if (!(b.since[m].loss[0] < b.since[m].loss[1])) throw new Error(L.name + ": the ratings are no longer nearer than the last ten games; nothing is stored"); told[L.key] = { games: b.judged, from: b.from, to: b.to, miss: Object.fromEntries(Object.entries(b.since).map(([m, x]) => [m, [x.miss[0], x.miss[1], x.miss[3]]])) };
  }
  games.sort((x, y) => x[1] - y[1] || x[0] - y[0]); const days = {}; for (const g of games) { const x = days[day(g[1])] || (days[day(g[1])] = [0, 0]); x[0]++; if (g[8] >= MIN_GAMES) x[1]++; }
  console.log("Ratings " + ID + ". Games to come: " + games.length + "; by day, all and with a rating of both teams: " + (Object.keys(days).sort().map((d) => d + " " + days[d].join("/")).join(", ") || "none") + ". Games since " + day(SINCE) + " with the numbers of their own morning: " + Object.keys(rated).length + ".");
  console.log(own ? "Markets that play [open, picks on past games, share won, picks since July 2024, share won]: " + JSON.stringify(open) + ". Trust " + JSON.stringify(trust) + "." : "The past seasons have not been played again with this version yet: the app keeps the formula's own settings.");
  /* the table of the engine's own games (tools/own-job.mjs) goes with it, so the app asks for nothing more */
  const O = await store.json(SEASONS + "own.json.gz"), mine = O ? { at: O.at, games: O.games, play: O.play, all: O.all, money: O.money || null, now: O.now ? { n: O.now.n, games: O.now.games, called: O.now.called, won: O.now.won } : null } : null;
  if (WRITE) { await store.save(SEASONS + "rated.json.gz", { v: 1, id: ID, at: now, games: rated }); await store.save(SEASONS + "next.json.gz", { v: 1, id: ID, at: now, trust, open: own ? open : null, numbers, games, past: own ? told : null, own: mine }); } console.log(WRITE ? "Stored for the learner and the app." : "Nothing was stored."); return { games, rated, trust, open, numbers };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runRatings().catch((e) => { console.log("::error::Ratings: " + ((e && e.stack) || e)); process.exit(1); });
