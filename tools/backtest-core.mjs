/* Design: The replay. Every past football game is worked out again as the app would have done it before it began: from the games that had ended by then.
   Beside it stand the ratings, the league's average and the bookmakers' own first and last lines (tools/past-lines.mjs). Two things are asked. Whose number
   was nearer to the results, for all five markets? And what would the picks have won at the real lines, with the app's own rules and with other ones? A
   setting is chosen on the games before July 2024 and has to hold on the games since. */
import { createRequire } from "module"; const require = createRequire(import.meta.url), F = require("../shared/af-formula.js");
import { scoreboard, newCalls, call } from "./scoreboard.mjs"; import { prepare, follow, DAY } from "./ratings-core.mjs";
export const MARKETS = ["ft", "hcp", "h1", "tth", "tta"], BOOKED = ["ft", "hcp"], LATER_FROM = Date.UTC(2024, 6, 1) / 1000, KEEP = 120 * DAY /* the server keeps the finals of 120 days */, MIN_GAMES = 5; /* earlier games of both teams before the ratings are used */
/* Design: what the app did until 22 December 2026, kept here so that the new way can always be measured against it: a team's points for and against came
   from its last ten games of the last 120 days, each measured against that opponent's own last ten and the home side, and pulled toward the league's
   average, which counted for four games; a pick needed a number of points between that and the line, and a chance of 55% on a smooth curve */
export const OLD = { lastN: 10, shrink: 4, minLeagueGames: 60, cap: { ft: 14, h1: 10, tth: 10, tta: 10, hcp: 14 }, from: 0.55, to: 0.85, edge: { nfl: { ft: 3.5, h1: 2.5, tth: 2.5, tta: 2.5, hcp: 3 }, ncaaf: { ft: 4.5, h1: 3, tth: 3, tta: 3, hcp: 3.5 } } };
/* the owner's rule on the last ten games, cut out of the page: so many of them on the pick's side of the line, for both teams */
export function formRule(html) { const name = "const AF_RECENT_FORM_POLICY = Object.freeze({", i = html.indexOf(name), a = html.indexOf("{", i), b = html.indexOf("});", a); if (i < 0) throw new Error("the rule on the last ten games is not in the page"); return new Function("return " + html.slice(a, b + 1))(); }
const mean = F.mean, sd = F.sd, r2 = (x) => Math.round(x * 100) / 100;
/* the league's numbers as the server makes them from the finals it holds */
export function leagueNumbers(rows) {
  const tot = [], h1 = [], team = [], team1 = [], mar = [], home = [], home1 = []; for (const g of rows) { const a = g[10][0] + g[10][1], b = g[11][0] + g[11][1]; tot.push(g[6] + g[7]); h1.push(a + b); team.push(g[6], g[7]); team1.push(a, b); mar.push(g[6] - g[7]); if (!(g[8] & 1)) { home.push(g[6] - g[7]); home1.push(a - b); } }
  return { n: rows.length, sdTotal: r2(sd(tot)), sdH1: r2(sd(h1)), avgTeam: r2(mean(team)), sdTeam: r2(sd(team)), avgTeamH1: r2(mean(team1)), sdMargin: r2(sd(mar)), homeEdge: r2(mean(home)), homeEdgeH1: r2(mean(home1)) };
}
const fin = F.fin;
function rate(games, n) {
  const avg = Number(n.avgTeam), he = Number(n.homeEdge) || 0, off = [], def = [];
  for (const g of games || []) { if (!fin(g.pf) || !fin(g.pa)) continue; const v = g.home === true && !g.ns ? 1 : g.home === false && !g.ns ? -1 : 0; off.push(g.pf - (fin(g.oppPA) ? g.oppPA - avg : 0) - v * he / 2); def.push(g.pa - (fin(g.oppPF) ? g.oppPF - avg : 0) + v * he / 2); }
  const k = off.length, w = k / (k + OLD.shrink); return { n: k, off: k ? avg + w * (mean(off) - avg) : avg, def: k ? avg + w * (mean(def) - avg) : avg };
}
export function lastTen(n, gH, gA, neutral) {
  const hv = neutral ? 0 : 1, avg = Number(n.avgTeam), H = rate(gH, n), A = rate(gA, n), he = Number(n.homeEdge) || 0, h = Math.max(3, avg + (H.off - avg) + (A.def - avg) + hv * he / 2), a = Math.max(3, avg + (A.off - avg) + (H.def - avg) - hv * he / 2);
  return fin(h) && fin(a) ? { t: h + a, d: h - a, h, a, n: Math.min(H.n, A.n) } : null;
}
/* the app's lists of last games, moved on through time */
export function lists(file, wait) {
  const rows = file.games, of = new Map(), pairs = new Map(); let known = 0, from = 0, day = -1, numbers = null; const get = (m, k) => m.get(k) || (m.set(k, []), m.get(k)), pair = (a, b) => Math.min(a, b) + "/" + Math.max(a, b);
  const view = (g, t) => { const h = g[2] === t, x = [g[10][0] + g[10][1], g[11][0] + g[11][1]]; return { id: g[0], t: g[1], home: h, ns: !!(g[8] & 1), opp: h ? g[3] : g[2], pf: h ? g[6] : g[7], pa: h ? g[7] : g[6], pf1: h ? x[0] : x[1], pa1: h ? x[1] : x[0] }; };
  const last = (t, since) => { const l = of.get(t) || [], out = []; for (let i = l.length - 1; i >= 0 && out.length < 10; i--) { if (l[i].t < since) break; out.push(l[i]); } return out; }, avg = (l, k) => l.reduce((s, x) => s + x[k], 0) / l.length;
  const full = (t, since) => last(t, since).map((g) => { const o = last(g.opp, since).filter((x) => x.id !== g.id), ok = o.length >= 3; return Object.assign({}, g, { oppPF: ok ? avg(o, "pf") : NaN, oppPA: ok ? avg(o, "pa") : NaN, oppPF1: ok ? avg(o, "pf1") : NaN, oppPA1: ok ? avg(o, "pa1") : NaN }); });
  return {
    until(t) { for (; known < rows.length && rows[known][1] + wait <= t; known++) { const g = rows[known]; get(of, g[2]).push(view(g, g[2])); get(of, g[3]).push(view(g, g[3])); get(pairs, pair(g[2], g[3])).push(g); } },
    /* keep: how far back the store reaches (s) */
    at(g, keep) { const since = g[1] - keep; return { gH: full(g[2], since), gA: full(g[3], since) }; },
    numbers(t) { const d = Math.floor(t / DAY); if (d !== day) { day = d; while (from < known && rows[from][1] < t - KEEP) from++; numbers = leagueNumbers(rows.slice(from, known)); } return numbers; },
    met(g) { return (pairs.get(pair(g[2], g[3])) || []).filter((x) => x[1] > g[1] - 6 * 365 * DAY).slice(-5).map((x) => (x[2] === g[2] ? { t: x[6] + x[7], d: x[6] - x[7] } : { t: x[6] + x[7], d: x[7] - x[6] })); },
  };
}
/* the rules on past games: enough of the last ten games of both teams, and of the last meetings, on the pick's side of the line */
const hits = (l, line, side) => l.filter((v) => (v - line) * side > 0).length;
export const formOk = (rule, form, line, side) => form.every((l) => l.length >= rule.minValid && hits(l, line, side) >= rule.minHits);
export const metOk = (met, line, side) => met.length < 2 || hits(met, line, side) >= Math.ceil(0.6 * met.length);
/* one market of one game at one line, decided as the app did. x: { mu, over(line) }; what: which of the rules count. Returns the side (1 over or home,
   -1 under or away, 0 no play) */
export function decideOld(rule, lk, mk, x, line, form, met, what) {
  const edge = x.mu - line, need = OLD.edge[lk][mk] * (what.edge === undefined ? 1 : what.edge); if (Math.abs(edge) > OLD.cap[mk] || Math.abs(edge) < need) return 0; const side = edge > 0 ? 1 : -1;
  if (what.form && !formOk(rule, form, line, side)) return 0; const p = x.over(line), ps = side > 0 ? p : 1 - p; if (ps < OLD.from || ps > OLD.to) return 0;
  return what.met && (met.length < 2 || !metOk(met, line, side)) ? 0 : side;
}
const phi = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = Math.exp(-x * x / 2) / 2.5066282746, p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
/* the win chance the app has given so far: a smooth curve with the league's own spread */
const plain = (mu, s) => (line) => { if (Number.isInteger(line)) { const o = 1 - phi((line + 0.5 - mu) / s), u = phi((line - 0.5 - mu) / s); return o / (o + u); } return 1 - phi((line - mu) / s); };
/* the picks that are compared with the honest ones: [name, whose number, whose spread of scores, which rules] */
const RULES = { form: 1, met: 1 }, NONE = {};
export const PICKS = [["the app until now, Hard mode", "app", "app", RULES], ["the app until now, Normal mode", "app", "app", { form: 1 }], ["last ten games of any age, no gates", "ten", "app", NONE], ["ratings, no gates", "own", "real", NONE], ["ratings, no gates, half the difference", "own", "real", { edge: 0.5 }]];
/* Design: How much of our difference to a line is real, learnt from the games that are over: the share k in result = line + k * (ours - line), for the total
   (t) and the margin (d), beside the bookmakers' first line and beside their last one. It starts at nothing and has to earn its place: `sd` is how large a
   share is thought possible before anything is known. The app gets the newest numbers with the ratings of the day (tools/ratings-job.mjs) */
export function truster(sd = 0.15, luck = 180) {
  const c = { t: [0, 1].map(() => [0, 0, 0, 0]), d: [0, 1].map(() => [0, 0, 0, 0]) }; /* [sum of ours x real, sum of ours squared, sum of real squared, games] */
  return {
    learn(key, when, ours, real) { const x = c[key][when]; x[0] += ours * real; x[1] += ours * ours; x[2] += real * real; x[3]++; },
    of(key, when) { const x = c[key][when], v = (x[2] + 100 * luck) / (x[3] + 100); return Math.max(0, x[0] / (x[1] + v / (sd * sd))); },
    all() { const f = (k) => [0, 1].map((w) => Math.round(this.of(k, w) * 1e3) / 1e3); return { t: f("t"), d: f("d"), n: c.t[1][3], early: c.t[0][3] }; },
  };
}
/* the honest chance (honest() in the formula): it starts from the line and takes only the part of our difference that is real. [from this chance on it
   plays, which rules]; cap: no pick where our number stands further from the bookmaker's than so many points; form, met: the rules on past games. The app
   plays the last three: Normal, Hard and Strong mode */
const P0 = F.PLAY, CAP = { cap: P0.cap };
export const HONEST = [[0.5, NONE], [0.51, NONE], [0.52, NONE], [0.525, NONE], [0.53, NONE], [0.54, NONE], [0.55, NONE], [0.56, NONE], [0.525, { cap: 7 }], [0.525, { cap: 10 }], [0.525, CAP], [0.525, { cap: 20 }], [P0.from, Object.assign({ form: 1 }, CAP)], [P0.from, Object.assign({ form: 1, met: 1 }, CAP)], [P0.strong, Object.assign({ form: 1, met: 1 }, CAP)]];
/* how far a played line is moved to the safe side, for the chance called against what came true */
export const MOVED = [0, 1, 3], SIDES = ["tth", "tta"];
export const WAYS = ["ratings", "last ten games", "league average", "last line", "last line and ratings"];
const K = MARKETS.length, S = WAYS.length, low = (p) => -Math.log(Math.max(1e-9, p)), cell = () => [0, 0, 0]; /* picks, won, pushed */
export const newBook = () => PICKS.concat(HONEST).map(() => BOOKED.concat(SIDES).map(() => [0, 1].map(() => [0, 1].map(cell)))); /* [rule][market][0 first line, 1 last line][0 before, 1 since] */
export const newSaid = () => MOVED.map(() => [0, 1].map(() => [0, 1].map(newCalls))); /* [moved][0 first line, 1 last line][0 before, 1 since] */
function judge(m, real, loss, miss, s) {
  [[real.T, 0], [real.D, F.MAX], [real.half, 0], [real.h, 0], [real.a, 0]].forEach(([v, zero], k) => { const l = [m.total, m.margin, m.half, m.home, m.away][k]; loss[k * S + s] = low(l[Math.max(0, Math.min(l.length - 1, v + zero))]); miss[k * S + s] = Math.abs(v - F.expected(m, MARKETS[k])); });
}
/* one league; rule: the owner's rule on the last ten games; part of parts: the share of its games that this thread judges */
export function replay(file, lines, rule, part = 0, parts = 1, each = null) {
  const lk = file.lk, P = prepare(file), K0 = follow(P), raw = new Map(file.games.map((g) => [g[0], g])), L = lists(file, P.wait), board = scoreboard(K, S), loss = new Float64Array(K * S), miss = new Float64Array(K * S), book = newBook(), said = newSaid(), calls = [0, 1].map(() => WAYS.slice(0, 2).map(() => BOOKED.map(newCalls))), out = { games: P.rows.length, judged: 0, app: 0, first: 0, last: 0, cells: board.cells, book, said, calls };
  /* the trust of the day: learnt from every game that was over by then */
  const T = truster(), open = []; let n = -1, done = 0; const linesOf = (id) => { const l = lines && lines.games[id], a = l && l[1], b = l && l[2]; return [b && b[0] !== null && b[1] !== null ? { ft: b[1], hcp: -b[0] } : null, a && a[0] !== null && a[1] !== null ? { ft: a[1], hcp: -a[0] } : null]; };
  for (const p of P.rows) {
    n++; const rated = K0.until(p.t), g = raw.get(p.id); L.until(p.t);
    for (; done < open.length && open[done].t + P.wait <= p.t; done++) { const o = open[done]; o.at.forEach((l, w) => { if (l) { T.learn("t", w, o.x.t - l.ft, o.y[0] - l.ft); T.learn("d", w, o.x.d - l.hcp, o.y[1] - l.hcp); } }); }
    if (!p.small && rated && K0.games(p) >= MIN_GAMES) { const at = linesOf(p.id); if (at[0] || at[1]) open.push({ t: p.t, x: K0.rate(p), y: p.y, at }); }
    if (n % parts !== part || p.small || !rated || K0.games(p) < MIN_GAMES) continue; const [far, near] = linesOf(p.id); if (!near) continue;
    const N = L.numbers(p.t), any = L.at(g, 1e9), ten = N.n >= OLD.minLeagueGames ? lastTen(N, any.gH, any.gA, p.neutral) : null; if (!ten || any.gH.length < 10 || any.gA.length < 10) continue;
    const own = K0.rate(p), M = K0.M, real = { h: g[6], a: g[7], T: g[6] + g[7], D: g[6] - g[7], half: g[10][0] + g[10][1] + g[11][0] + g[11][1] }, block = p.t >= LATER_FROM ? 1 : 0, now = { [lk]: T.all(), part: F.TRUST.part };
    const mine = F.scores(lk, own.t, own.d), made = [mine, F.scores(lk, ten.t, ten.d), F.scores(lk, M[0].base, p.neutral ? 0 : M[1].base), F.scores(lk, near.ft, near.hcp), F.honest(lk, own, near, 0, now)]; made.forEach((m, s) => judge(m, real, loss, miss, s)); board.add(Math.floor(p.t / (7 * DAY)), block, loss, miss); out.judged++;
    const own120 = L.at(g, KEEP), app = own120.gH.length >= 10 && own120.gA.length >= 10 ? lastTen(N, own120.gH, own120.gA, p.neutral) : null; if (app) out.app++; const met = L.met(g), two = (a, b) => [any.gH.map(a), any.gA.map(b)];
    const form = { ft: two((x) => x.pf + x.pa, (x) => x.pf + x.pa), hcp: two((x) => x.pf - x.pa, (x) => x.pa - x.pf), tth: two((x) => x.pf, (x) => x.pa), tta: two((x) => x.pa, (x) => x.pf) }, old = { ft: met.map((y) => y.t), hcp: met.map((y) => y.d), tth: met.map((y) => (y.t + y.d) / 2), tta: met.map((y) => (y.t - y.d) / 2) };
    const value = { ft: real.T, hcp: real.D, tth: real.h, tta: real.a }, who = { app, ten, own }, put = (c, v, line, side) => { c[0]++; if (v === line) c[2]++; else if ((v - line) * side > 0) c[1]++; };
    [far, near].forEach((at, w) => {
      if (!at) return; const his = F.honest(lk, null, at, 0, now), all = Object.assign({}, at);
      /* the old lines hold no line for one side's points: there it is the .5 line that his total and handicap call the most even one */
      for (const mk of SIDES) all[mk] = Math.floor(F.lineAt(his, mk, 0.5, mk === "tth" ? (at.ft + at.hcp) / 2 : (at.ft - at.hcp) / 2)) + 0.5; const m = F.honest(lk, own, all, w ? 0 : 96, now);
      BOOKED.concat(SIDES).forEach((mk, k) => {
        const side0 = k >= BOOKED.length, line = all[mk], v = value[mk];
        if (!side0) PICKS.forEach((q, i) => { const x = who[q[1]]; if (!x) return; const side = decideOld(rule, lk, mk, { mu: x[mk === "ft" ? "t" : "d"], over: q[2] === "app" ? plain(x[mk === "ft" ? "t" : "d"], mk === "ft" ? N.sdTotal : N.sdMargin) : (y) => F.over(mine, mk, y) }, line, form[mk], old[mk], q[3]); if (side) put(book[i][k][w][block], v, line, side); });
        const V = F.view(m, mk, line, P0.from); HONEST.forEach(([lo, what], i) => { if (V.p >= lo && !(what.cap && V.far > what.cap) && !(what.form && !formOk(rule, form[mk], line, V.side)) && !(what.met && !metOk(old[mk], line, V.side))) put(book[PICKS.length + i][k][w][block], v, line, V.side); });
        if (V.p >= P0.from && !(V.far > P0.cap)) MOVED.forEach((by, i) => { const l = line - V.side * by, o = F.honestOver(m, mk, l); if (v !== l) call(said[i][w][block], V.side > 0 ? o : 1 - o, (v - l) * V.side > 0); });
        if (w === 1 && !side0) [mine, made[1]].forEach((x, i) => { const o = F.over(x, mk, line); if (v !== line) call(calls[block][i][k], Math.max(o, 1 - o), (v > line) === (o >= 0.5)); });
      });
    });
    out.first = out.first || p.t; out.last = p.t; if (each) each({ g, p, own, ten, app, real, near, far, block });
  }
  out.trust = T.all(); board.done(); return out;
}
