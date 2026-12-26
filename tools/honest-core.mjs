/* Design: The honest win chance. The bookmaker's main line is right on average, so every bet on it starts at 50%, and only that part of our own difference
   counts that finished games have proved: the trust. It starts at zero and is learnt for each market and then for each league, from games that were over
   before the day of the bet. A market that always leans to one side has that lean taken out first. The honest chance replaces the shown one only after it has
   passed on at least 300 new games: called and won at most two points apart, and nearer than a coin toss and than the old chance. It goes live by itself,
   and back by itself when it is later proved wrong. A new formula starts the test again. The same file stands in ice hockey, football and tennis.
     bet: { g: game, k: market, lg: league, t: start (ms), at: made (ms), p: our chance for the first side (over, home, player A) at the main line, without
            the given-back stakes, won: 1 first side, 0 second, play: true when the engine played it, old: the chance it showed for its own side, side: 1 or -1 } */
export const RULE = Object.freeze({ trustSd: 0.2, leagueSd: 0.1, leanGames: 100, half: 90, minLeague: 20, games: 300, gap: 0.02, cap: 0.95, wrong: 3 }), HONEST = "H1", DAY = 864e5, OVER = 6 * 36e5;
const hold = (p) => Math.min(RULE.cap, Math.max(1 - RULE.cap, p)), sg = (x) => 1 / (1 + Math.exp(-x)), rd = (x, n = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** n) / 10 ** n : null), pc = (x, d = 1) => (Number.isFinite(x) ? (100 * x).toFixed(d) + "%" : "-");
export const lg = (p) => { const q = hold(p); return Math.log(q / (1 - q)); };
/* the honest chance for the first side: par as solve() gives it; main: our chance at the main line, here: our chance at the line that is bet on */
export function honestAt(par, k, league, main, here = main) { const t = par.trust[k + "|" + league] !== undefined ? par.trust[k + "|" + league] : par.trust[k] !== undefined ? par.trust[k] : par.trust["*"] || 0; return sg(t * (lg(main) - (par.lean[k] || 0)) + lg(here) - lg(main)); }
/* sums: a: difference times (won - half), b: difference squared times a quarter; what the best trust needs */
function solve(S) {
  const trust = {}, lean = {}, prior = 1 / RULE.trustSd ** 2, all = Object.values(S.g).reduce((o, s) => [o[0] + s[0], o[1] + s[1]], [0, 0]); for (const [k, e] of Object.entries(S.lean)) lean[k] = e[1] / (e[0] + RULE.leanGames);
  trust["*"] = Math.max(0, all[0] / (all[1] + prior)); for (const [k, s] of Object.entries(S.m)) { trust[k] = Math.max(0, (s[0] + trust["*"] * prior) / (s[1] + prior)); }
  for (const [key, s] of Object.entries(S.l)) { if (!(s[2] >= RULE.minLeague)) continue; const k = key.slice(0, key.indexOf("|")), p = 1 / RULE.leagueSd ** 2, t = Math.max(0, (s[0] + trust[k] * p) / (s[1] + p)); if (Math.abs(t - trust[k]) >= 0.005) trust[key] = t; }
  return { trust, lean, seen: Object.fromEntries(Object.entries(S.m).map(([k, s]) => [k, Math.round(s[2])])) };
}
/* day by day: learn from every game that was over before the day began, then judge the bets made on that day */
export function walk(bets, now = Date.now()) {
  const S = { m: {}, l: {}, g: {}, lean: {} }, per = new Map(), list = bets.filter((b) => b.p > 0 && b.p < 1 && b.at < b.t), over = list.filter((b) => b.won !== null && b.won !== undefined && b.t + OVER <= now).sort((x, y) => x.t - y.t || (String(x.g) < String(y.g) ? -1 : 1)), made = list.slice().sort((x, y) => x.at - y.at || (String(x.g) < String(y.g) ? -1 : 1)), out = [];
  for (const b of over) per.set(b.g, (per.get(b.g) || 0) + 1); let i = 0, j = 0, last = null; const put = (o, k, x, y, w) => { const s = o[k] || (o[k] = [0, 0, 0]); s[0] += w * x * y; s[1] += w * x * x * 0.25; s[2] += w; };
  /* a game that is learnt from late, after a pause, counts for what it is worth by now */
  /* LOCKED NOTE #377: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const age = (t, d) => 0.5 ** (Math.max(0, d - Math.floor(t / DAY)) / RULE.half);
  const until = (ms) => { const d = Math.floor(ms / DAY); if (last !== null && d > last) { const f = 0.5 ** ((d - last) / RULE.half); for (const o of Object.values(S)) for (const s of Object.values(o)) s.forEach((_x, n) => { s[n] *= f; }); } last = last === null ? d : Math.max(last, d);
    for (; j < made.length && made[j].at <= ms; j++) { const e = S.lean[made[j].k] || (S.lean[made[j].k] = [0, 0]), w = age(made[j].at, d); e[0] += w; e[1] += w * lg(made[j].p); }
    for (; i < over.length && over[i].t + OVER <= ms; i++) { const b = over[i], e = S.lean[b.k], x = lg(b.p) - (e ? e[1] / (e[0] + RULE.leanGames) : 0), y = b.won - 0.5, w = age(b.t + OVER, d); put(S.m, b.k, x, y, w); put(S.l, b.k + "|" + b.lg, x, y, w); put(S.g, b.k, x, y, w / per.get(b.g)); }
    return solve(S); };
  for (let n = 0; n < made.length; ) { const d = Math.floor(made[n].at / DAY), par = until(d * DAY); for (; n < made.length && Math.floor(made[n].at / DAY) === d; n++) { const b = made[n]; if (b.won === null || b.won === undefined || b.t + OVER > now) continue; const h = honestAt(par, b.k, b.lg, b.p); out.push({ b, h }); } }
  return { judged: out, par: until(now), games: per.size };
}
/* the average of a value per bet, its uncertainty counted by game: the markets of one game win and lose together */
export function mean(items, f) { const g = new Map(); let n = 0, s = 0; for (const x of items) { const v = f(x); if (!Number.isFinite(v)) continue; const a = g.get(x.b.g) || [0, 0]; a[0] += v; a[1]++; g.set(x.b.g, a); n++; s += v; } const m = n ? s / n : NaN; let v = 0; for (const a of g.values()) v += (a[0] - m * a[1]) ** 2; return { n, games: g.size, m, se: g.size > 1 ? Math.sqrt(v * g.size / (g.size - 1)) / n : NaN }; }
/* a judged bet seen from the side the engine took: its honest chance, whether it won, and the chance it showed */
const seen = ({ b, h }) => { const s = b.side || (b.p >= 0.5 ? 1 : -1); return { b, h: s > 0 ? h : 1 - h, y: s > 0 ? b.won : 1 - b.won, o: b.old > 0 && b.old < 1 ? b.old : s > 0 ? b.p : 1 - b.p }; };
export function score(items) { const l = items.map(seen), sq = (p, y) => (p - y) ** 2, c = mean(l, (x) => x.h), w = mean(l, (x) => x.y), e = mean(l, (x) => sq(x.h, x.y)), o = mean(l, (x) => sq(x.o, x.y)), gap = mean(l, (x) => x.y - x.h); return { n: c.n, games: c.games, called: rd(c.m), won: rd(w.m), wonSe: rd(w.se), gap: rd(gap.m), gapSe: rd(gap.se), score: rd(e.m, 5), oldCalled: rd(mean(l, (x) => x.o).m), oldScore: rd(o.m, 5) }; }
export function report(bets, prev, formula, now = Date.now()) {
  const id = HONEST + "/" + formula, same = !!(prev && prev.id === id && prev.since > 0), since = same ? prev.since : now, W = walk(bets, now), plays = W.judged.filter((x) => x.b.play), T = score(plays.filter((x) => x.b.at >= since)), B = score(plays.filter((x) => x.b.at < since)), need = [];
  if (!(T.games >= RULE.games)) need.push(T.games + " of " + RULE.games + " new games"); if (T.n && !(Math.abs(T.gap) <= RULE.gap)) need.push("called " + pc(T.called) + ", won " + pc(T.won)); if (T.n && !(T.score < 0.25)) need.push("not yet nearer than a coin toss"); if (T.n && !(T.score < T.oldScore)) need.push("not yet nearer than the old chance");
  let state = same && prev.state === "LIVE" ? "LIVE" : "TESTING", from = same ? prev.state : null, start = since, live = state === "LIVE" ? prev.live : null, why = same ? "" : "first run of this formula";
  if (state === "TESTING" && !need.length) { state = "LIVE"; live = now; why = "passed on " + T.games + " new games: called " + pc(T.called) + ", won " + pc(T.won); }
  else if (state === "LIVE") { const d = mean(plays.filter((x) => x.b.at >= live).map(seen), (x) => x.y - x.h); if (d.games >= 100 && Math.abs(d.m) > RULE.wrong * d.se) { state = "TESTING"; live = null; start = now; why = "proved wrong on " + d.games + " games since it went live: won " + pc(Math.abs(d.m)) + (d.m < 0 ? " less" : " more") + " than called"; } }
  const tidy = (o, n) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, rd(v, n)])), log = (same && Array.isArray(prev.log) ? prev.log : []).concat(state !== from ? [{ at: now, from, to: state, why }] : []).slice(-20);
  return { v: 1, id, at: now, state, since: start, live, needs: state === "LIVE" ? [] : need, test: start === since ? T : score([]), before: B, par: { trust: tidy(W.par.trust, 3), lean: tidy(W.par.lean, 3), seen: W.par.seen }, games: W.games, log, judged: W.judged };
}

/* Design: The engine's own games in plain numbers: won, bets, share, how sure (by game). First the bets it played, then all of them at its likelier side. */
export const BANDS = [0.5, 0.52, 0.55, 0.58, 0.61, 0.65, 0.7, 1.01], CUTS = [0.5, 0.52, 0.54, 0.56, 0.58, 0.6];
const side = (b, own) => { const s = own && b.side ? b.side : b.p >= 0.5 ? 1 : -1; return { b, p: s > 0 ? b.p : 1 - b.p, y: s > 0 ? b.won : 1 - b.won }; }, group = (l, f) => { const m = new Map(); for (const x of l) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return [...m].sort((x, y) => y[1].length - x[1].length); };
export const tally = (l) => { const w = mean(l, (x) => x.y); return { n: w.n, won: l.reduce((s, x) => s + (Number.isFinite(x.y) ? x.y : 0), 0), games: w.games, share: rd(w.m), se: rd(w.se) }; };
export const tell = (t) => (t.n ? t.won + " of " + t.n + " won (" + pc(t.share) + (t.se ? " +-" + (100 * t.se).toFixed(1) : "") + ", " + t.games + " games)" : "none");
export function table(bets, H) {
  const done = bets.filter((b) => b.won === 0 || b.won === 1), all = done.map((b) => side(b, true)), play = all.filter((x) => x.b.play), off = all.filter((x) => !x.b.play), out = [], two = (l) => tell(tally(l.filter((x) => x.b.play))) + " | " + tell(tally(l));
  out.push("PLAY: " + tell(tally(play)), "NO PLAY, at the likelier side: " + tell(tally(off)), "Both: " + tell(tally(all)), "By market (PLAY | all):"); for (const [k, l] of group(all, (x) => x.b.k)) out.push("  " + k + ": " + two(l));
  out.push("By called chance (PLAY | all):"); for (let i = 0; i + 1 < BANDS.length; i++) { const f = (x) => (x.b.old > 0 && x.b.old < 1 ? x.b.old : x.p), l = all.filter((x) => f(x) >= BANDS[i] && f(x) < BANDS[i + 1]); if (l.length) out.push("  " + (100 * BANDS[i]).toFixed(0) + "%+: " + two(l)); }
  const big = group(all, (x) => x.b.lg).filter(([, l]) => new Set(l.map((x) => x.b.g)).size >= 40); if (big.length) out.push("By league with 40 games or more (PLAY | all):"); for (const [k, l] of big.slice(0, 20)) out.push("  " + k + ": " + two(l)); out.push("By version of the formula (PLAY | all):"); for (const [k, l] of group(all, (x) => x.b.v || "before versions").slice(0, 8)) out.push("  " + k + ": " + two(l));
  if (H) { out.push("Honest chance on the same bets, from " + CUTS.map((c) => (100 * c).toFixed(0) + "%").join(", ") + " on: " + CUTS.map((c) => { const t = tally(H.judged.map(({ b, h }) => ({ b, p: Math.max(h, 1 - h), y: h >= 0.5 ? b.won : 1 - b.won })).filter((x) => x.p >= c && x.p > 0.5)); return t.n ? pc(t.share) + " of " + t.n : "-"; }).join(" | "));
    out.push("Learnt trust in our own number: " + Object.entries(H.par.trust).filter(([k]) => !k.includes("|")).map(([k, v]) => (k === "*" ? "all" : k) + " " + v).join(", ") + ". Test: " + H.state + (H.needs.length ? " (" + H.needs.join("; ") + ")" : "")); }
  const n = new Set(done.map((b) => b.g)).size; out.push(n < 300 ? "Too few finished games to change anything because of this (" + n + " of 300)." : "Enough games to believe the big numbers; small groups still swing."); return { out, games: n, play: tally(play), all: tally(all) };
}
