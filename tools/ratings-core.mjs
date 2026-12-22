/* Design: Team ratings. Every team carries three numbers in its league: how many points its games have more or fewer than an average game (total), how many
   points it is better or worse than an average team (margin), and the same for the points before half time (half). After every game both teams move toward
   what the game showed: far when little is known about them, little when much is known, and measured against the opponent they had. A number fades slowly
   toward the average with time and by a larger step between two seasons, when teams change most. The league's level, its home side and how far its teams
   lie apart are learnt from its own games. Nothing is taken from a game before it has ended. The same file stands in the ice hockey engine; what differs
   is the sport's own part at the top. */
import { createRequire } from "module"; const require = createRequire(import.meta.url), F = require("../shared/af-formula.js");
export const TOTAL = 0, MARGIN = 1, HALF = 2, DAY = 86400;
/* a league's own start: home side, how unsure it is (against the luck of one game), the luck of one game (variance) for total, margin and half; length of a game (s) */
export const SPORT = { game: 4.5 * 3600, nfl: { home: 2.2, homeV: 0.004, levelV: 0.05, luck: [175, 170, 85] }, ncaaf: { home: 2.8, homeV: 0.004, levelV: 0.05, luck: [270, 260, 140] } };
/* spread: how far teams lie apart against the luck of one game (variance ratio, only the first guess); fade: days until a number has lost two thirds;
   keep: share kept over a new season; level/levelNew: how fast the league's level (or home side) moves per day and over a new season;
   known: games both teams must have played before the home side learns from them */
const LEVEL = { level: 2e-5, levelNew: 0.002, known: 0 }, COURT = { level: 0, levelNew: 0.0005, known: 5 }, memories = (list, x) => list.map(([spread, fade, keep]) => Object.assign({ spread, fade, keep }, x));
export const RATING = {
  nfl: [memories([[0.08, 400, 0.85], [0.08, 800, 0.7], [0.08, 2000, 0.6]], LEVEL), memories([[0.2, 800, 0.85], [0.2, 1500, 0.75], [0.3, 3000, 0.6]], COURT), memories([[0.04, 600, 0.85], [0.04, 1200, 0.7]], LEVEL)],
  ncaaf: [memories([[0.15, 800, 0.85], [0.15, 3000, 0.65], [0.15, 400, 0.9]], LEVEL), memories([[1, 3000, 1], [0.7, 6000, 0.9], [1, 12000, 0.9]], COURT), memories([[0.1, 1200, 0.75], [0.1, 600, 0.9], [0.1, 3000, 0.6]], LEVEL)],
};
const add = (v) => v.reduce((x, y) => x + y, 0);

/* the games of one league as plain numbers, in order of time. The lower college teams that a big college meets once a year stand together as one team
   (SMALL): alone, each would have one or two games a season. A team is one of the big ones when it had six games in the season before, or has had four in
   this one */
export const SMALL = "small";
export function prepare(file) {
  const team = new Map(), season = new Map(), no = (m, k) => (m.has(k) ? m.get(k) : (m.set(k, m.size), m.size - 1)), pool = file.lk === "ncaaf", past = new Map(), first = file.games.length ? file.games[0][9] : 0, whole = new Map();
  for (const g of file.games) if (g[9] === first) for (const x of [g[2], g[3]]) whole.set(x, (whole.get(x) || 0) + 1);
  const count = (id, s) => past.get(id + "|" + s) || 0, big = (id, s) => !pool || (s === first ? (whole.get(id) || 0) >= 6 : Math.max(count(id, s - 1), count(id, s - 2)) >= 6 || count(id, s) >= 4), key = (id, s) => (big(id, s) ? id : SMALL);
  const rows = file.games.map((g) => {
    const a = key(g[2], g[9]), b = key(g[3], g[9]), r = { id: g[0], t: g[1], a: no(team, a), b: no(team, b), small: a === SMALL || b === SMALL, neutral: g[8] & 1, season: no(season, g[9]), y: [g[6] + g[7], g[6] - g[7], g[10][0] + g[10][1] + g[11][0] + g[11][1]] };
    for (const x of [g[2], g[3]]) past.set(x + "|" + g[9], count(x, g[9]) + 1); return r;
  }).filter((r) => r.a !== r.b);
  return { lk: file.lk, rows, team, season, wait: SPORT.game, key };
}
/* one of the numbers for all teams of a league, with one memory */
export function track(teams, stat, cfg, sport) {
  const m = new Float64Array(teams), v = new Float64Array(teams), at = new Float64Array(teams), sid = new Int32Array(teams).fill(-1), played = new Int32Array(teams), sign = stat === MARGIN ? -1 : 1;
  const S = { base: 0, baseV: 0, baseAt: 0, baseSeason: -1, spread: cfg.spread, spreadN: 60, luck: 0, luckN: 0, games: 0 };
  const look = (i, t, s) => { const k = sid[i] < 0 ? 0 : Math.exp(-Math.max(0, t - at[i]) / DAY / cfg.fade) * (sid[i] === s ? 1 : cfg.keep); return { m: k * m[i], v: k * k * v[i] + S.spread * (1 - k * k) }; }, fresh = { m: 0, v: 0 };
  /* the number before a game; a team without a number of its own (-1) counts as average */
  S.before = (g) => { const A = g.a < 0 ? fresh : look(g.a, g.t, g.season), B = g.b < 0 ? fresh : look(g.b, g.t, g.season), base = stat === MARGIN && g.neutral ? 0 : S.base; return { y: base + A.m + sign * B.m, A, B, base }; };
  S.learn = (g) => {
    const y = g.y[stat];
    if (!S.games) { S.base = stat === MARGIN ? sport.home : y; S.baseV = stat === MARGIN ? sport.homeV : sport.levelV; S.luck = sport.luck[stat]; S.luckN = 30; S.baseAt = g.t; S.baseSeason = g.season; }
    S.baseV += Math.max(0, g.t - S.baseAt) / DAY * cfg.level + (g.season !== S.baseSeason ? cfg.levelNew : 0); S.baseAt = g.t; S.baseSeason = g.season;
    const x = S.before(g), known = stat === MARGIN && g.neutral || Math.min(played[g.a], played[g.b]) < cfg.known ? 0 : S.baseV, all = 1 + x.A.v + x.B.v + known, sd = Math.sqrt(S.luck * all), e = Math.max(-3 * sd, Math.min(3 * sd, y - x.y)), kA = x.A.v / all, kB = x.B.v / all;
    S.base += known / all * e; if (known) S.baseV -= known * known / all;
    m[g.a] = x.A.m + kA * e; v[g.a] = x.A.v * (1 - kA); m[g.b] = x.B.m + sign * kB * e; v[g.b] = x.B.v * (1 - kB);
    for (const i of [g.a, g.b]) { at[i] = Math.max(at[i], g.t); sid[i] = g.season; played[i]++; }
    S.luckN++; S.luck = Math.max(sport.luck[stat] / 10, S.luck + (e * e / all - S.luck) / Math.min(S.luckN, 1500)); S.games++;
    /* how far the teams of this league really lie apart */
    S.spreadN += 1; S.spread += ((m[g.a] ** 2 + m[g.b] ** 2) / 2 / S.luck + (v[g.a] + v[g.b]) / 2 - S.spread) / Math.min(S.spreadN, 1500);
  };
  return S;
}
/* Design: How long a team's strength lasts differs from league to league. So every league runs several memories side by side, and each counts by how
   near it was in this league so far. */
export function blend(teams, stat, list, sport) {
  const all = list.map((cfg) => ({ S: track(teams, stat, cfg, sport), miss: 0, w: 1 })), played = new Int32Array(teams), mix = (f) => { let a = 0, b = 0; for (const x of all) { a += x.w * f(x.S); b += x.w; } return a / b; };
  return {
    get base() { return mix((S) => S.base); }, get games() { return all[0].S.games; }, get luck() { return mix((S) => S.luck); }, before: (g) => ({ y: mix((S) => S.before(g).y) }),
    learn: (g) => {
      if (Math.min(played[g.a], played[g.b]) >= 5) {
        for (const x of all) { const cut = 3 * Math.sqrt(x.S.luck), e = Math.max(-cut, Math.min(cut, g.y[stat] - x.S.before(g).y)); x.miss += e * e; }
        const low = Math.min(...all.map((x) => x.miss)), luck = all[0].S.luck; for (const x of all) x.w = Math.exp((low - x.miss) / 2 / luck);
      }
      for (const x of all) x.S.learn(g); played[g.a]++; played[g.b]++;
    },
  };
}
/* the ratings of one league moved on through time. until(t): takes in every game that had ended by then, true when there is enough to go by;
   rate(g, flip): the numbers of a game before it began, as the formula wants them (rated() in shared/af-formula.js): t: points of both teams, d: home less
   away, h: points of both before half time, r: days of rest, home less away, at most a week; flip: the first team is the away side */
export function follow(P, lists = RATING[P.lk]) {
  const n = P.team.size, sport = SPORT[P.lk], M = [TOTAL, MARGIN, HALF].map((s) => blend(n, s, lists[s], sport)), r = (x, d) => Math.round(x * d) / d, K = { known: 0, M }, last = new Float64Array(n).fill(-1e12), played = new Int32Array(n);
  K.until = (t) => { for (; K.known < P.rows.length && P.rows[K.known].t + P.wait <= t; K.known++) { const g = P.rows[K.known]; for (const x of M) x.learn(g); for (const i of [g.a, g.b]) { last[i] = Math.max(last[i], g.t); played[i]++; } } return M[0].games >= 30; };
  const rest = (i, t) => (i < 0 ? 7 : Math.max(4, Math.min(14, Math.round((t - last[i]) / DAY)))), count = (i) => (i < 0 ? 0 : played[i]);
  K.rate = (g, flip) => { const side = flip ? -1 : 1; return { t: r(M[TOTAL].before(g).y, 100), d: r(side * M[MARGIN].before(g).y, 100), h: r(M[HALF].before(g).y, 100), r: side * Math.max(-7, Math.min(7, rest(g.a, g.t) - rest(g.b, g.t))) }; };
  K.games = (g) => Math.min(count(g.a), count(g.b)); return K;
}
export const RATING_ID = F.codeId([RATING, SPORT, prepare, track, blend, follow]);
