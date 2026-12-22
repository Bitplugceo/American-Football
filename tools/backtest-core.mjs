/* Design: The replay. Every past football game is worked out again as the app would have done it before it began: from the games that had ended by then.
   Beside it stand the ratings, the league's average and the bookmakers' own first and last lines (tools/past-lines.mjs). Two things are asked. Whose number
   was nearer to the results, for all five markets? And what would the picks have won at the real lines, with the app's own rules and with other ones? A
   setting is chosen on the games before July 2024 and has to hold on the games since. */
import { createRequire } from "module"; const require = createRequire(import.meta.url), F = require("../shared/af-formula.js");
import { scoreboard, newCalls, call } from "./scoreboard.mjs"; import { prepare, follow, DAY } from "./ratings-core.mjs";
export const MARKETS = ["ft", "hcp", "h1", "tth", "tta"], BOOKED = ["ft", "hcp"], LATER_FROM = Date.UTC(2024, 6, 1) / 1000, KEEP = 120 * DAY; /* the server keeps the finals of 120 days */
/* the app's own settings, cut out of its page, so the replay always plays with what plays */
export function appRules(html) {
  const cut = (name) => { const i = html.indexOf("const " + name + " = Object.freeze({"); if (i < 0) throw new Error(name + " is not in the page"); const a = html.indexOf("{", i), b = html.indexOf("});", a); return new Function("return " + html.slice(a, b + 1))(); };
  return { cfg: cut("AF_CONFIG"), edge: cut("AF_BASE_EDGE"), form: cut("AF_RECENT_FORM_POLICY") };
}
const mean = F.mean, sd = F.sd, r2 = (x) => Math.round(x * 100) / 100;
/* the league's numbers as the server makes them from the finals it holds */
export function leagueNumbers(rows) {
  const tot = [], h1 = [], team = [], team1 = [], mar = [], home = [], home1 = []; for (const g of rows) { const a = g[10][0] + g[10][1], b = g[11][0] + g[11][1]; tot.push(g[6] + g[7]); h1.push(a + b); team.push(g[6], g[7]); team1.push(a, b); mar.push(g[6] - g[7]); if (!(g[8] & 1)) { home.push(g[6] - g[7]); home1.push(a - b); } }
  return { n: rows.length, sdTotal: r2(sd(tot)), sdH1: r2(sd(h1)), avgTeam: r2(mean(team)), sdTeam: r2(sd(team)), avgTeamH1: r2(mean(team1)), sdMargin: r2(sd(mar)), homeEdge: r2(mean(home)), homeEdgeH1: r2(mean(home1)) };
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
/* one market of one game at one line, decided by the app's rules. x: { mu, sd, over(line) }; form: the values of both teams' last ten games; met: of their
   last meetings; what: which of the rules count. Returns the side (1 over or home, -1 under or away, 0 no play) */
export function decide(R, lk, mk, x, line, form, met, what) {
  const edge = x.mu - line, need = R.edge[lk][mk] * (what.edge === undefined ? 1 : what.edge); if (Math.abs(edge) > R.cfg.sanityCap[mk] || Math.abs(edge) < need) return 0; const side = edge > 0 ? 1 : -1, hit = (l) => l.filter((v) => (v - line) * side > 0).length;
  if (what.form && (form[0].length < R.form.minValid || form[1].length < R.form.minValid || hit(form[0]) < R.form.minHits || hit(form[1]) < R.form.minHits)) return 0; const p = x.over(line), ps = side > 0 ? p : 1 - p; if (ps < R.cfg.minProbSide || ps > R.cfg.maxProbSide) return 0;
  if (what.met && (met.length < 2 || hit(met) < Math.ceil(0.6 * met.length))) return 0; return side;
}
const phi = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = Math.exp(-x * x / 2) / 2.5066282746, p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
/* the win chance the app has given so far: a smooth curve with the league's own spread */
const plain = (mu, s) => (line) => { if (Number.isInteger(line)) { const o = 1 - phi((line + 0.5 - mu) / s), u = phi((line - 0.5 - mu) / s); return o / (o + u); } return 1 - phi((line - mu) / s); };
/* the picks that are compared: [name, whose number, whose spread of scores, which rules] */
const RULES = { form: 1, met: 1 }, NONE = {};
export const PICKS = [
  ["the app until now, Hard mode", "app", "app", RULES], ["the app until now, Normal mode", "app", "app", { form: 1 }], ["last ten games of any age, no gates", "ten", "app", NONE],
  ["ratings, all the app's rules", "own", "real", RULES], ["ratings, last ten games as gate", "own", "real", { form: 1 }], ["ratings, no gates", "own", "real", NONE], ["ratings, no gates, 1.5 x the difference", "own", "real", { edge: 1.5 }], ["ratings, no gates, 2 x the difference", "own", "real", { edge: 2 }], ["ratings, no gates, half the difference", "own", "real", { edge: 0.5 }],
];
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
/* a chance that starts from the line and takes only the part of our difference that is real: from this chance on it plays; then the same from 52.5% on
   with the rules on the last ten games and on the last meetings */
export const HONEST = [[0.5, NONE], [0.51, NONE], [0.52, NONE], [0.525, NONE], [0.53, NONE], [0.54, NONE], [0.55, NONE], [0.56, NONE], [0.525, { form: 1 }], [0.525, { met: 1 }]];
export const WAYS = ["ratings", "last ten games", "league average", "last line", "last line and ratings"];
const K = MARKETS.length, S = WAYS.length, low = (p) => -Math.log(Math.max(1e-9, p)), cell = () => [0, 0, 0]; /* picks, won, pushed */
export const newBook = () => PICKS.concat(HONEST).map(() => BOOKED.map(() => [0, 1].map(() => [0, 1].map(cell)))); /* [rule][market][0 first line, 1 last line][0 before, 1 since] */
function judge(m, real, loss, miss, s) {
  [[real.T, 0], [real.D, F.MAX], [real.half, 0], [real.h, 0], [real.a, 0]].forEach(([v, zero], k) => { const l = [m.total, m.margin, m.half, m.home, m.away][k]; loss[k * S + s] = low(l[Math.max(0, Math.min(l.length - 1, v + zero))]); miss[k * S + s] = Math.abs(v - F.expected(m, MARKETS[k])); });
}
/* one league; part of parts: the share of its games that this thread judges */
export function replay(file, lines, R, part = 0, parts = 1, each = null) {
  const lk = file.lk, P = prepare(file), K0 = follow(P), raw = new Map(file.games.map((g) => [g[0], g])), L = lists(file, P.wait), board = scoreboard(K, S), loss = new Float64Array(K * S), miss = new Float64Array(K * S), book = newBook(), calls = [0, 1].map(() => WAYS.slice(0, 2).map(() => BOOKED.map(newCalls))), out = { games: P.rows.length, judged: 0, app: 0, first: 0, last: 0, cells: board.cells, book, calls };
  /* the trust of the day: learnt from every game that was over by then */
  const T = truster(), open = []; let n = -1, done = 0; const linesOf = (id) => { const l = lines && lines.games[id], a = l && l[1], b = l && l[2]; return [b && b[0] !== null && b[1] !== null ? { ft: b[1], hcp: -b[0] } : null, a && a[0] !== null && a[1] !== null ? { ft: a[1], hcp: -a[0] } : null]; };
  for (const p of P.rows) {
    n++; const rated = K0.until(p.t), g = raw.get(p.id); L.until(p.t);
    for (; done < open.length && open[done].t + P.wait <= p.t; done++) { const o = open[done]; o.at.forEach((l, w) => { if (l) { T.learn("t", w, o.x.t - l.ft, o.y[0] - l.ft); T.learn("d", w, o.x.d - l.hcp, o.y[1] - l.hcp); } }); }
    if (!p.small && rated && K0.games(p) >= 5) { const at = linesOf(p.id); if (at[0] || at[1]) open.push({ t: p.t, x: K0.rate(p), y: p.y, at }); }
    if (n % parts !== part || p.small || !rated || K0.games(p) < 5) continue; const [far, near] = linesOf(p.id); if (!near) continue;
    const N = L.numbers(p.t), any = L.at(g, 1e9), ten = N.n >= R.cfg.minLeagueGames ? F.lastTen(N, any.gH, any.gA, p.neutral) : null; if (!ten || any.gH.length < 10 || any.gA.length < 10) continue;
    const own = K0.rate(p), M = K0.M, real = { h: g[6], a: g[7], T: g[6] + g[7], D: g[6] - g[7], half: g[10][0] + g[10][1] + g[11][0] + g[11][1] }, block = p.t >= LATER_FROM ? 1 : 0, now = { [lk]: T.all(), part: F.TRUST.part };
    const mine = F.scores(lk, own.t, own.d), made = [mine, F.scores(lk, ten.t, ten.d), F.scores(lk, M[0].base, p.neutral ? 0 : M[1].base), F.scores(lk, near.ft, near.hcp), F.honest(lk, own, near, 0, now)]; made.forEach((m, s) => judge(m, real, loss, miss, s)); board.add(Math.floor(p.t / (7 * DAY)), block, loss, miss); out.judged++;
    const own120 = L.at(g, KEEP), app = own120.gH.length >= 10 && own120.gA.length >= 10 ? F.lastTen(N, own120.gH, own120.gA, p.neutral) : null; if (app) out.app++; const met = L.met(g), form = { ft: [any.gH.map((x) => x.pf + x.pa), any.gA.map((x) => x.pf + x.pa)], hcp: [any.gH.map((x) => x.pf - x.pa), any.gA.map((x) => x.pa - x.pf)] };
    const value = { ft: real.T, hcp: real.D }, who = { app, ten, own }, honest = [far && F.honest(lk, own, far, 96, now), made[4]];
    BOOKED.forEach((mk, k) => [far, near].forEach((at, w) => {
      if (!at) return; const line = at[mk], v = value[mk], key = mk === "ft" ? "t" : "d", put = (c, side) => { c[0]++; if (v === line) c[2]++; else if ((v - line) * side > 0) c[1]++; };
      PICKS.forEach((q, i) => { const x = who[q[1]]; if (!x) return; const side = decide(R, lk, mk, { mu: x[key], over: q[2] === "app" ? plain(x[key], mk === "ft" ? N.sdTotal : N.sdMargin) : (y) => F.over(mine, mk, y) }, line, form[mk], met.map((y) => y[key]), q[3]); if (side) put(book[i][k][w][block], side); });
      const h = F.over(honest[w], mk, line), ph = Math.max(h, 1 - h); HONEST.forEach(([lo, what], i) => {
        if (ph < lo) return; const side = h >= 0.5 ? 1 : -1, hit = (list) => list.filter((y) => (y - line) * side > 0).length, old = met.map((y) => y[key]);
        if (what.form && (hit(form[mk][0]) < R.form.minHits || hit(form[mk][1]) < R.form.minHits) || what.met && old.length >= 2 && hit(old) < Math.ceil(0.6 * old.length)) return; put(book[PICKS.length + i][k][w][block], side);
      });
      if (w === 1) [mine, made[1]].forEach((m, i) => { const o = F.over(m, mk, line); if (v !== line) call(calls[block][i][k], Math.max(o, 1 - o), (v > line) === (o >= 0.5)); });
    }));
    out.first = out.first || p.t; out.last = p.t; if (each) each({ g, p, own, ten, app, real, near, far, block });
  }
  out.trust = T.all(); board.done(); return out;
}
