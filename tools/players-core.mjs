/* Design: Who plays tonight. From the box scores of past games every team's usual line-up is known: how much each player played in the last ten games. Only a NEW absence
   counts: a player who has been out for weeks was missing in the counted games already, so the ratings know it. So a missing player weighs his usual share of the playing
   time, times the share of the last ten games he was there for. What such an absence is worth, in points or goals, is learnt from the seasons before July 2025 and
   checked on the games since, beside the same thing with the absences of other games (then nothing may be found).
   The same file stands in the basketball, ice hockey and football engines; what differs is in tools/players-sport.mjs.
     a box: { "<team>": [[player, group, usual measure (minutes, attempts), value (points)], ...], ... }     groups: 0 everyone, 1 the goalkeeper or the quarterback */
export const LAST = 10, FEATURES = ["share of the playing time", "share of the points", "goalkeeper or quarterback"], HAVE = 5;
/* what is known of one team before a game: usual(): Map player -> [group, share of the time, share of the points, share of the last ten games he was there for] */
export function squad() {
  const games = []; return {
    get n() { return games.length; }, add(list) { games.push(list); if (games.length > LAST) games.shift(); },
    usual() { const by = new Map(), all = [0, 0, 0, 0]; for (const g of games) for (const [p, c, w, v] of g) { if (!(w > 0)) continue; const x = by.get(p) || [c, 0, 0, 0]; x[1] += w; x[2] += v || 0; x[3]++; by.set(p, x); all[c] += w; all[2 + c] += v || 0; } return new Map([...by].map(([p, x]) => [p, [x[0], all[x[0]] ? x[1] / all[x[0]] : 0, all[2 + x[0]] ? x[2] / all[2 + x[0]] : 0, x[3] / games.length]])); },
  };
}
/* how much is missing: out(player) says who is not there. A player's share over the ten games already holds how often he was there */
export function missing(usual, out) { const f = [0, 0, 0]; for (const [p, [c, w, v]] of usual) if (out(p)) { if (c === 1) f[2] += w; else { f[0] += w; f[1] += v; } } return f; }
/* games: [{ id, t, h, a (teams of the box source), box }] in order of time -> Map id -> [missing of the home side, of the away side]; teams: the squads at the end */
export function absences(games) {
  const teams = new Map(), get = (t) => teams.get(t) || (teams.set(t, squad()), teams.get(t)), out = new Map();
  for (const g of games) { const H = get(g.h), A = get(g.a), b = g.box || {}, list = [b[g.h], b[g.a]]; if (list.every((l) => l && l.length)) { if (H.n >= HAVE && A.n >= HAVE) out.set(g.id, [H, A].map((S, i) => { const there = new Set(list[i].filter((x) => x[2] > 0).map((x) => x[0])); return missing(S.usual(), (p) => !there.has(p)); })); H.add(list[0]); A.add(list[1]); } }
  return { out, teams };
}
/* least squares with a hold toward zero; X already without its average */
export function fit(X, y, hold = 40) { const n = FEATURES.length, M = Array.from({ length: n }, (_x, i) => Array.from({ length: n + 1 }, (_y, j) => (j < n ? X.reduce((s, r) => s + r[i] * r[j], 0) : X.reduce((s, r, k) => s + r[i] * y[k], 0)))), v = y.reduce((s, x) => s + x * x, 0) / Math.max(1, y.length); for (let i = 0; i < n; i++) M[i][i] += hold * M[i][i] / Math.max(1, X.length) + 1e-6 * v + 1e-9;
  for (let i = 0; i < n; i++) { for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; } } const w = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) w[i] = (M[i][n] - w.reduce((s, x, j) => s + (j > i ? M[i][j] * x : 0), 0)) / M[i][i]; return w; }
const dot = (w, x) => w.reduce((s, v, i) => s + v * x[i], 0), avg = (l) => l.reduce((s, x) => s + x, 0) / Math.max(1, l.length);
export const MANY = 0.12; /* from this share of the playing time (or half of the goalkeeper's or quarterback's) on an absence is worth speaking of */
/* rows: [{ t, miss: [[..], [..]], e: [real total - ours, real margin - ours] }]; what an absence is worth and whether it made the numbers of later games better */
export function judge(rows, cut) {
  const old = rows.filter((r) => r.t < cut), late = rows.filter((r) => r.t >= cut), usual = FEATURES.map((_f, i) => avg(old.flatMap((r) => [r.miss[0][i], r.miss[1][i]]))), big = (r) => r.miss.some((m) => m[0] >= usual[0] + MANY || m[2] >= usual[2] + 0.5), X = { total: (r) => r.miss[0].map((x, i) => x + r.miss[1][i] - 2 * usual[i]), margin: (r) => r.miss[1].map((x, i) => x - r.miss[0][i]) }, out = { usual, w: {}, test: {}, games: [old.length, late.length], big: late.filter(big).length };
  for (const [k, at] of [["total", 0], ["margin", 1]]) { const off = avg(old.map((r) => r.e[at])), w = fit(old.map(X[k]), old.map((r) => r.e[at] - off)); out.w[k] = w;
    const see = (list, f) => { const d = list.map((r) => { const e = r.e[at] - off; return Math.abs(e - dot(w, f(r))) - Math.abs(e); }), m = avg(d); return { n: d.length, m, se: Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0)) / Math.max(1, d.length), miss: avg(list.map((r) => Math.abs(r.e[at] - off))) }; };
    const L = late.filter(big), other = new Map(L.map((r, i) => [r, late[(i * 7919 + 11) % late.length]])); out.test[k] = { all: see(late, X[k]), big: see(L, X[k]), wrong: see(L, (r) => X[k](other.get(r))) }; }
  /* it counts when the numbers of the games with a new absence came nearer, surely, and it was not so with the absences of other games */
  for (const k of ["total", "margin"]) { const { big: b, wrong } = out.test[k]; out.test[k].ok = b.n >= 150 && b.m < -2 * b.se && !(wrong.m < -2 * wrong.se); } return out;
}
/* how much of a team's usual playing time will be missing tonight, with the players in ids out. Which goalkeeper plays is not known, so he is drawn as often as usual among the
   ones who can play; that way a hurt first goalkeeper counts only for the games he would really have played */
export function tonight(usual, ids) { const f = missing(usual, (p) => ids.has(p)), can = [...usual].filter(([p, x]) => x[0] === 1 && !ids.has(p)).map(([, x]) => x[1]), s = can.reduce((a, b) => a + b, 0); f[2] = s ? 1 - can.reduce((a, b) => a + b * b, 0) / s : [...usual].some(([, x]) => x[0] === 1) ? 1 : 0; return f; }
/* what tonight's absences are worth: [on the total, on the margin], only what is proven. base: what the lists of all teams hold on average tonight */
export const worth = (J, home, away, base) => ["total", "margin"].map((k) => (J.test[k].ok ? dot(J.w[k], k === "total" ? home.map((x, i) => x + away[i] - 2 * base[i]) : away.map((x, i) => x - home[i])) : 0));
/* what the app gets for the coming games: only games that start within a day and a half, because the list says who is missing now, and only what is proven.
   next: the coming games [game, start (s), home, away, ...]; teams: our team -> what of it is missing; other: our team -> its numbers in the source of the boxes */
export const NEAR_S = 36 * 3600;
export function plays(next, teams, other, base, J, now) {
  if (!J) return []; const s = now / 1000, r3 = (x) => Math.round(x * 1000) / 1000, names = (t) => [Number(t), ...(other.get(String(t)) || [])].filter((x, i, l) => l.indexOf(x) === i);
  return (next || []).filter((g) => g[1] > s && g[1] < s + NEAR_S && teams[g[2]] && teams[g[3]]).map((g) => { const [t, d] = worth(J, teams[g[2]], teams[g[3]], base).map(r3); return { id: g[0], start: g[1], at: now, h: names(g[2]), a: names(g[3]), t, d }; });
}
/* Design: since when the numbers of a game stand. ref: what the absences were worth then, since: the moment they moved by a step or more from there, so many small moves count together. A saved
   prediction made before that moment is made once more; one made after it stands, so a game is never repeated for nothing. */
export function marked(games, before, step, now) {
  const old = new Map((before || []).map((x) => [x.lg + "|" + x.id, x])), r3 = (x) => Math.round(x * 1000) / 1000;
  return games.map((g) => { const o = old.get(g.lg + "|" + g.id) || {}, ref = Array.isArray(o.ref) ? o.ref : [0, 0], far = Math.max(Math.abs(r3(g.t - ref[0])), Math.abs(r3(g.d - ref[1]))) >= step; return Object.assign({}, g, far ? { ref: [g.t, g.d], since: now } : { ref, since: Number(o.since) || 0 }); });
}
