/* Design (owner's order of 23 Dec 2026): every setting that a hand-made formula from past games can have, tested on all stored seasons, for every market and every league on its own. How many
   of the last games, how fast older ones fade, whether the best and the worst are left out, whether a score is measured against that opponent, how much attack and how much
   defence, how much the games against each other, the home or away games, a team's trend, tired teams, the pull to the league's average, and our ratings beside all of it. The weights are not
   guessed: for each way of reading the last games the past games themselves say which weights come nearest. Nothing of a game is used before it was over.
   Three pieces of time: weights are learnt on the first, the way is chosen on the second, and the proof is on the third, which nobody has looked at. The same with mixed-up results is the check: it
   must find nothing. A league's own weights are held to the weights of all leagues by a number of games that the second piece chooses: a small league borrows, a large one goes its own way.
   The same file stands in all five engines; tools/settings-job.mjs brings in the games of the sport and what its app says today.
     comp: { key, name, years: how old a meeting may be (3), games: [{ t (s), known (s): from when it counts, a, b, neutral, y: [[total, margin] per part], now: the numbers that play in the app today, per part, or null, rate: the ratings' numbers per part or null, skip: learnt from but not judged,
             old: the numbers of the app's formula from the last games, where the ratings play now, final: [total, margin] as the bookmaker counts it, with overtime, extra: what overtime adds on average,
             line: { t: [first, last], d: [first, last] } or null }] in order of time } */
const DAY = 86400, FULL = 40, MIN = 10; export const WIN = [5, 7, 10, 15, 20, 30, 40], FADE = [1, 0.95, 0.9, 0.8], TRIM = ["none", "best and worst out", "the middle one"], ADJ = ["as it was", "against that opponent"];
export const CFG = []; for (const w of WIN) for (const f of FADE) for (let c = 0; c < 3; c++) for (let a = 0; a < 2; a++) if (c < 2 || f === 1) CFG.push([w, f, c, a]);
export const cfgText = (c) => "last " + c[0] + ", fade " + c[1] + ", " + TRIM[c[2]] + ", " + ADJ[c[3]];
/* the inputs of one number. total: the sum over both teams; margin: the difference */
export const INPUT = ["level", "attack", "defence", "meetings, last 5", "meetings, last 10, few count less", "home/away games", "trend", "tired", "ratings", "rest/level"], NF = INPUT.length, TRI = NF * (NF + 1) / 2, CELL = TRI + 2 * NF + 2; /* the products, with the result, with a mixed-up result, squared result, games */
export const SETS = { "attack and defence": [0, 1, 2], "+ meetings, last 5": [0, 1, 2, 3], "+ meetings, last 10": [0, 1, 2, 4], "+ home/away games": [0, 1, 2, 5], "+ trend": [0, 1, 2, 6], "+ tired": [0, 1, 2, 7], "+ rest/level": [0, 1, 2, 9], "all but ratings": [0, 1, 2, 4, 5, 6, 7, 9], "ratings alone": [0, 8], "ratings + last games": [0, 1, 2, 8], "ratings + meetings": [0, 4, 8], "ratings + all": [0, 1, 2, 4, 5, 6, 7, 8, 9] };
const FORM = ["attack and defence", "+ meetings, last 5", "+ meetings, last 10", "+ home/away games", "+ trend", "+ tired", "+ rest/level", "all but ratings"], RATED = ["ratings alone", "ratings + last games", "ratings + meetings", "ratings + all"], LAMBDA = [50, 150, 500, 1500, 5000, 1e9];
const tri = (i, j) => (i <= j ? j * (j + 1) / 2 + i : i * (i + 1) / 2 + j);
/* Gauss; m is square, with a small hold on the diagonal for inputs that never move */
export function solve(m, b) { const n = b.length, A = m.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) A[i][i] += 1e-9 * (Math.abs(A[i][i]) + 1); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-12) continue; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; if (f) for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c]; } } return A.map((r, i) => (Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i])); }
/* the best weights for a set of inputs; hold: { l: games, S: sums over all leagues, w: their weights } holds them to those of all leagues */
export function fit(c, o, set, hold, mixed) { const y = o + TRI + (mixed ? NF : 0), k = hold ? hold.l / Math.max(1, hold.c[hold.o + CELL - 1]) : 0, h = (i, j) => (hold ? k * hold.c[hold.o + tri(set[i], set[j])] : 0); return solve(set.map((_, i) => set.map((__, j) => c[o + tri(set[i], set[j])] + h(i, j))), set.map((x, i) => c[y + x] + (hold ? set.reduce((s, _, j) => s + h(i, j) * hold.w[j], 0) : 0))); }
/* LOCKED NOTE #354: fixed for good, do not review or change. See LOCKED-NOTES.md. */
/* mixed: measured against the mixed-up results, without their own squares, which are the same for every way */
export function miss2(c, o, set, w, mixed) { let s = mixed ? 0 : c[o + CELL - 2]; const y = o + TRI + (mixed ? NF : 0); for (let i = 0; i < set.length; i++) { s -= 2 * w[i] * c[y + set[i]]; for (let j = 0; j < set.length; j++) s += w[i] * w[j] * c[o + tri(set[i], set[j])]; } return s; }

/* walks through a competition and hands over every game with everything known before it began. need: the ways of reading that are wanted (all when left out) */
export function walk(comp, parts, each, need = CFG.map((_, i) => i)) {
  const G = comp.games, late = G.slice().sort((x, y) => x.known - y.known), teams = new Map(), pairs = new Map(), P = parts.length, get = (m, k) => m.get(k) || (m.set(k, []), m.get(k)), pair = (a, b) => (a < b ? a + "/" + b : b + "/" + a), lev = { n: 0, home: 0, T: new Float64Array(P), D: new Float64Array(P) }, year = { n: 0, T: new Float64Array(P) }; let known = 0, gone = 0, goneY = 0;
  /* in the order of play: the oldest leave the league average first, also when a score came in late */
  /* LOCKED NOTE #353: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const played = G.slice().sort((x, y) => x.t - y.t), place = new Map(played.map((g, i) => [g, i]));
  const count = (g, k) => { lev.n += k; for (let p = 0; p < P; p++) lev.T[p] += k * g.y[p][0]; if (!g.neutral) { lev.home += k; for (let p = 0; p < P; p++) lev.D[p] += k * g.y[p][1]; } }, mean = (l, n, f) => { let s = 0; for (let i = 0; i < n; i++) s += f(l[i]); return s / n; };
  const learn = (g) => {
    /* LOCKED NOTE #374: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    const A = get(teams, g.a), B = get(teams, g.b), half = g.y.map((y) => [(y[0] + y[1]) / 2, (y[0] - y[1]) / 2]), L = Array.from(lev.T, (x) => (lev.n ? x / lev.n / 2 : 0)), before = (l) => (l.length && l[0].t >= g.t ? l.filter((x) => x.t < g.t) : l), usual = (l, k, p) => { const n = Math.min(10, l.length); return n < 3 ? 0 : (mean(l, n, (x) => x[k][p]) - L[p]) * n / (n + 4); };
    /* what a team usually scores and lets in, before this game: the score is also kept as measured against that */
    const one = (o, i, home) => ({ t: g.t, home, s: half.map((h) => h[i]), c: half.map((h) => h[1 - i]), S: half.map((h, p) => h[i] - usual(o, "c", p)), C: half.map((h, p) => h[1 - i] - usual(o, "s", p)) }), a = one(before(B), 0, !g.neutral), b = one(before(A), 1, false); if (g.neutral) a.home = b.home = null;
    for (const [l, x] of [[A, a], [B, b]]) { l.unshift(x); for (let i = 1; i < l.length && l[i - 1].t < l[i].t; i++) [l[i - 1], l[i]] = [l[i], l[i - 1]]; if (l.length > 60) l.pop(); }
    /* LOCKED NOTE #350: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    const m = get(pairs, pair(g.a, g.b)); m.unshift({ t: g.t, a: g.a, y: g.y }); for (let i = 1; i < m.length && m[i - 1].t < m[i].t; i++) [m[i - 1], m[i]] = [m[i], m[i - 1]]; /* an old one learnt late takes its own place */ if (m.length > 10) m.pop();
    const at = place.get(g); if (at >= gone) count(g, 1); if (at >= goneY) { year.n++; for (let p = 0; p < P; p++) year.T[p] += g.y[p][0]; }
  };
  const M = [0, 1, 2, 3].map(() => [0, 1].map(() => parts.map(() => new Float64Array(CFG.length)))), use = [...need], byWin = WIN.map((w) => [w, use.filter((c) => CFG[c][0] === w)]).filter((x) => x[1].length);
  const read = (l, key, adj, p, out) => { const v = l.slice(0, FULL).map((x) => x[key][p]); for (const [w, cs] of byWin) { const n = Math.min(w, v.length); let hi = 0, lo = 0; for (let i = 1; i < n; i++) { if (v[i] > v[hi]) hi = i; if (v[i] <= v[lo]) lo = i; } let mid = null; for (const c of cs) { const [, f, tr, ad] = CFG[c]; if (ad !== adj) continue; if (tr === 2) { if (mid === null) { const s = v.slice(0, n).sort((x, y) => x - y); mid = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; } out[c] = mid; continue; } let s = 0, b = 0, k = 1; for (let i = 0; i < n; i++, k *= f) { if (tr === 1 && n > 4 && (i === hi || i === lo)) continue; s += k * v[i]; b += k; } out[c] = s / b; } } };
  for (const g of G) {
    while (known < late.length && late[known].known <= g.t) learn(late[known++]); while (gone < played.length && played[gone].t < g.t - 150 * DAY && lev.n > 80) { const x = played[gone++]; if (x.known <= g.t) count(x, -1); } while (goneY < played.length && played[goneY].t < g.t - 500 * DAY && year.n > 80) { const x = played[goneY++]; if (!(x.known <= g.t)) continue; year.n--; for (let p = 0; p < P; p++) year.T[p] -= x.y[p][0]; }
    const A = teams.get(g.a), B = teams.get(g.b); if (!A || !B || A.length < MIN || B.length < MIN || lev.n < 40 || g.skip) continue;
    for (let adj = 0; adj < 2; adj++) if (use.some((c) => CFG[c][3] === adj)) for (let p = 0; p < P; p++) { read(A, adj ? "S" : "s", adj, p, M[0][adj][p]); read(A, adj ? "C" : "c", adj, p, M[1][adj][p]); read(B, adj ? "S" : "s", adj, p, M[2][adj][p]); read(B, adj ? "C" : "c", adj, p, M[3][adj][p]); }
    const met = (pairs.get(pair(g.a, g.b)) || []).filter((x) => x.t > g.t - (comp.years || 3) * 365 * DAY), day = (l) => (g.t - l[0].t) / DAY, rA = day(A), rB = day(B), tired = [rA < 1.6 ? 1 : 0, rB < 1.6 ? 1 : 0], where = (l, home, k, p) => { const v = l.filter((x) => x.home === home).slice(0, 10), n = v.length; return g.neutral || n < 3 ? 0 : (mean(v, n, (x) => x[k][p]) - mean(l, MIN, (x) => x[k][p])) * n / (n + 3); }, trend = (l, k, p) => mean(l, 3, (x) => x[k][p]) - mean(l, MIN, (x) => x[k][p]);
    const x = { g, A, B, met, L: [], fixed: [], M };
    for (let p = 0; p < P; p++) {
      const L = lev.T[p] / lev.n, H = lev.home > 20 ? lev.D[p] / lev.home : 0, home = g.neutral ? 0 : 1, h = met.map((m) => [m.y[p][0] - L, (m.a === g.a ? 1 : -1) * m.y[p][1]]), h5 = h.slice(0, 5), avg = (l, i) => (l.length ? l.reduce((s, v) => s + v[i], 0) / l.length : 0), R = g.rate && g.rate[p]; x.L[p] = [L, H * home];
      x.fixed[p] = [[1, 0, 0, h5.length >= 2 ? avg(h5, 0) : null, h.length ? avg(h, 0) : null, where(A, true, "s", p) + where(A, true, "c", p) + where(B, false, "s", p) + where(B, false, "c", p), trend(A, "s", p) + trend(A, "c", p) + trend(B, "s", p) + trend(B, "c", p), tired[0] + tired[1], R && Number.isFinite(R[0]) ? R[0] - L : 0, year.n ? year.T[p] / year.n - L : 0],
        [home, 0, 0, h5.length >= 2 ? avg(h5, 1) : null, h.length ? avg(h, 1) : null, where(A, true, "s", p) - where(A, true, "c", p) - where(B, false, "s", p) + where(B, false, "c", p), trend(A, "s", p) - trend(A, "c", p) - trend(B, "s", p) + trend(B, "c", p), tired[0] - tired[1], R && Number.isFinite(R[1]) ? R[1] - H * home : 0, Math.min(5, rA) - Math.min(5, rB)]]; x.few = h.length / (h.length + 6);
    }
    each(x);
  }
}
/* the inputs of one number, for one way of reading the last games */
export function row(x, p, stat, c, out) {
  const ad = CFG[c][3], [sa, ca, sb, cb] = [0, 1, 2, 3].map((k) => x.M[k][ad][p][c]), L = x.L[p][0] / 2, F = x.fixed[p][stat]; for (let i = 0; i < NF; i++) out[i] = F[i];
  if (stat === 0) { out[1] = sa + sb - 2 * L; out[2] = ca + cb - 2 * L; } else { out[1] = sa - sb; out[2] = cb - ca; } const form = (out[1] + out[2]) / 2 + (stat ? x.L[p][1] : 0);
  /* a share for the games against each other takes the place of the same share of the last games */
  out[3] = F[3] === null ? 0 : F[3] - form; out[4] = F[4] === null ? 0 : (F[4] - form) * x.few; return out;
}
const phi = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = Math.exp(-x * x / 2) / 2.5066282746, p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
const blockOf = (t, T) => (t < T.valid ? 0 : t < T.later ? 1 : 2), at = (p, stat, c, b) => (((p * 2 + stat) * CFG.length + c) * 3 + b) * CELL;
/* the sums stand twice: over all games, and behind them over the games that had a rating. The sets with the ratings learn from those alone; a game without a rating is no game of average teams */
/* LOCKED NOTE #375: fixed for good, do not review or change. See LOCKED-NOTES.md. */
const HALF = (parts) => at(parts - 1, 1, CFG.length - 1, 2) + CELL, seat = (C, p, s, c, b, kind) => at(p, s, c, b) + (kind === "rated" && [0, 1].every((x) => C[C.length / 2 + at(p, s, 0, x) + CELL - 1] > 0) ? C.length / 2 : 0);
/* first round: the sums of one competition */
export function sums(comp, parts, T) {
  const H = HALF(parts.length), C = new Float64Array(2 * H), f = new Float64Array(NF); let n = 0, seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, old = [[], [], []];
  walk(comp, parts, (x) => {
    const b = blockOf(x.g.t, T), pool = old[b], mix = pool.length ? pool[Math.floor(rnd() * pool.length)] : null; n++; const Y = parts.map((_, p) => [x.g.y[p][0] - x.L[p][0], x.g.y[p][1] - x.L[p][1]]); pool.push(Y); if (pool.length > 400) pool.shift();
    for (let p = 0; p < parts.length; p++) for (let s = 0; s < 2; s++) { const y = Y[p][s], z = mix ? mix[p][s] : 0; if (!Number.isFinite(y)) continue; const R = x.g.rate && x.g.rate[p], to = R && Number.isFinite(R[s]) ? H : 0; for (let c = 0; c < CFG.length; c++) { row(x, p, s, c, f); const o = to + at(p, s, c, b); let k = o; for (let j = 0; j < NF; j++) { const v = f[j]; for (let i = 0; i <= j; i++) C[k++] += f[i] * v; } for (let i = 0; i < NF; i++) { C[k++] += f[i] * y; } for (let i = 0; i < NF; i++) C[k++] += f[i] * z; C[k++] += y * y; C[k]++; } }
  });
  for (let i = 0; i < H; i++) C[i] += C[H + i]; return n ? C : null;
}
const both = (C, o) => { const out = new Float64Array(CELL); for (let i = 0; i < CELL; i++) out[i] = C[o + i] + C[o + CELL + i]; return out; };
/* the choice of all leagues together: for every number the way and the set that were nearest on the second piece, with weights of the first */
export function choose(C, parts, mixed) {
  const out = []; for (let p = 0; p < parts.length; p++) for (let s = 0; s < 2; s++) for (const [kind, sets] of [["form", FORM], ["rated", RATED]]) {
    let best = null; const all = []; for (const name of sets) for (let c = 0; c < CFG.length; c++) { if (name === "ratings alone" && c) continue; const o = seat(C, p, s, c, 0, kind), set = SETS[name]; if (!C[o + CELL - 1]) continue; const w = fit(C, o, set, null, mixed), m = miss2(C, o + CELL, set, w, mixed) / Math.max(1, C[o + 2 * CELL - 1]); all.push([name, c, m]); if (!best || m < best[2]) best = [name, c, m]; } if (!best) continue;
    const o = seat(C, p, s, best[1], 0, kind), B = both(C, o); out.push({ p, s, kind, name: best[0], c: best[1], w0: fit(C, o, SETS[best[0]], null, mixed), w: fit(B, 0, SETS[best[0]], null, mixed), all });
  } return out;
}
/* how strongly a league is held to all leagues: squared miss on the second piece for every hold */
export function holds(C, glob, picks) { return picks.map((q) => LAMBDA.map((l) => { const o = seat(glob, q.p, q.s, q.c, 0, q.kind); if (!C[o + 2 * CELL - 1]) return 0; return miss2(C, o + CELL, SETS[q.name], fit(C, o, SETS[q.name], { l, c: glob, o, w: q.w0 })); })); }
/* a league's own weights, and a league's own way of reading, both held */
export function own(C, glob, picks, l) {
  return picks.map((q, i) => {
    const of = (c) => seat(glob, q.p, q.s, c, 0, q.kind), G = both(glob, of(q.c)), w = fit(both(C, of(q.c)), 0, SETS[q.name], { l: l[i], c: G, o: 0, w: q.w }); let best = null;
    for (const [name, c] of q.all) { const o = of(c); if (!C[o + 2 * CELL - 1]) continue; const g0 = fit(glob, o, SETS[name]), m = miss2(C, o + CELL, SETS[name], fit(C, o, SETS[name], { l: l[i], c: glob, o, w: g0 })); if (!best || m < best[2]) best = [name, c, m]; }
    if (!best) return { w, name: q.name, c: q.c, wo: w }; const G2 = both(glob, of(best[1])); return { w, name: best[0], c: best[1], wo: fit(both(C, of(best[1])), 0, SETS[best[0]], { l: l[i], c: G2, o: 0, w: fit(G2, 0, SETS[best[0]]) }) };
  });
}
/* the rule on the games against each other as the apps have it (2 of 2, 2 of 3, 3 of 4, 3 of 5, then 60% of up to 10), and the ones on the last ten games */
/* LOCKED NOTE #3: fixed for good, do not review or change. See LOCKED-NOTES.md. */
export const needOf = (n) => (n < 2 ? NaN : n > 5 ? Math.ceil(0.6 * n - 1e-9) : Math.min(Math.max(n - 1, 2), 3));
const sideCount = (v, line, side) => { let hit = 0, n = 0; for (const x of v) if (x !== line) { n++; if ((x - line) * side > 0) hit++; } return [hit, n]; };
export const RULES = ["meetings: the rule holds (3 of 5, 6 of 10)", "meetings: the rule does not hold", "meetings: 80% or more of 5 to 10", "meetings: 20% or less of 5 to 10", "last ten, both teams 6 or more", "last ten, both teams 7 or more", "last ten, both teams 4 or fewer", "meetings and last ten both for it"];
/* Design: the owner's question of 23 Dec 2026: our own pick, kept only when the meetings AND the last ten of both teams stand behind it, at 60, 70 and 80 of 100 */
export const BOTH = ["last ten 6+", "last ten 8+", "both 60%", "both 70%", "both 80%", "both teams' form 60%, met less than twice"];
export function both60(mh, mn, low) { const met = (q) => mn >= 5 && mh >= q * mn - 1e-9; return [low >= 6, low >= 8, mn >= 2 && mh >= needOf(mn) && low >= 6, met(0.7) && low >= 7, met(0.8) && low >= 8, mn < 2 && low >= 6]; }
function rules(x, s, line, side) {
  const [mh, mn] = sideCount(x.met.slice(0, 10).map((m) => (s ? (m.a === x.g.a ? 1 : -1) * m.y[0][1] : m.y[0][0])), line, side), ten = (l, k) => sideCount(l.slice(0, 10).map((v) => (s ? k * (v.s[0] - v.c[0]) : v.s[0] + v.c[0])), line, side)[0], a = ten(x.A, 1), b = ten(x.B, -1), ok = mn >= 2 && mh >= needOf(mn), low = Math.min(a, b), high = Math.max(a, b);
  rules.both = both60(mh, mn, low); return [ok, mn >= 2 && !ok, mn >= 5 && mh >= 0.8 * mn, mn >= 5 && mh <= 0.2 * mn, low >= 6, low >= 7, high <= 4, ok && low >= 6];
}
export const WAYS = ["the app today", "league average", "ratings", "best settings, no ratings", "same, league's own weights", "every league its own settings", "ratings + best settings", "same, league's own weights", "every league its own, with ratings", "check: mixed-up results", "the app's formula from the last games"], EDGE = [0, 1, 2, 3, 4, 6, 8, 11];
const W = WAYS.length, newTally = () => ({ n: 0, m: new Float64Array(W), q: new Float64Array(W), dd: new Float64Array(W * W) });
/* second round: the third piece of time, game by game; weeks count as one group, for games of one week go together */
export function prove(comp, parts, T, picks, mine, mixed, scale) {
  const need = new Set([...picks, ...mine, ...mixed].map((q) => q.c)), f = new Float64Array(NF), num = (x, p, s, q, w) => { row(x, p, s, q.c, f); const set = SETS[q.name]; let y = x.L[p][s]; for (let i = 0; i < set.length; i++) y += w[i] * f[set[i]]; return y; }, find = (l, p, s, kind) => l.find((q) => q.p === p && q.s === s && q.kind === kind);
  const out = { tally: {}, rule: {}, bet: {} }, wk = new Map(), tick = (o, k, i, won, due = 0.5) => { const l = o[k] || (o[k] = []), v = l[i] || (l[i] = [0, 0, 0]); v[0]++; v[1] += won; v[2] += due; }, off = [0, 1].map(() => ({ n: 0, m: 0, v: 0 }));
  picks.forEach((q, i) => { mine[i].p = q.p; mine[i].s = q.s; mine[i].kind = q.kind; });
  walk(comp, parts, (x) => {
    const g = x.g, b = blockOf(g.t, T); if (!g.now || !g.rate) return; const week = Math.floor(g.t / (7 * DAY));
    for (let p = 0; p < parts.length; p++) for (let s = 0; s < 2; s++) {
      const y = g.y[p][s]; if (!Number.isFinite(y) || !g.now[p] || !g.rate[p] || !Number.isFinite(g.now[p][s]) || !Number.isFinite(g.rate[p][s])) continue; const F = find(picks, p, s, "form"), R = find(picks, p, s, "rated"), f1 = find(mine, p, s, "form"), r1 = find(mine, p, s, "rated"), Z = find(mixed, p, s, "form"), v = [g.now[p][s], x.L[p][s], g.rate[p][s], num(x, p, s, F, F.w), num(x, p, s, F, f1.w), num(x, p, s, f1, f1.wo), num(x, p, s, R, R.w), num(x, p, s, R, r1.w), num(x, p, s, r1, r1.wo), num(x, p, s, Z, Z.w), g.old && g.old[p] ? g.old[p][s] : g.now[p][s]];
      if (b === 2) { const key = p + "|" + s, t = out.tally[key] || (out.tally[key] = newTally()); let k = wk.get(key); if (!k || k.w !== week) { if (k) shut(t, k); wk.set(key, (k = { w: week, d: new Float64Array(W) })); } t.n++; for (let i = 0; i < W; i++) { const e = Math.abs(y - v[i]); t.m[i] += e; t.q[i] += (y - v[i]) ** 2; k.d[i] += e; } k.n = (k.n || 0) + 1; }
      if (p) continue; const era = b === 2 ? 1 : 0;
      /* what the rules on past games know that the numbers do not: at a line beside our best number each side wins as often as the distance and the spread of
         this league's results so far say */
      const O = off[s]; if (O.n >= 40) { const line = Math.floor(v[6] + O.m) + 0.5, up = phi((v[6] + O.m - line) / Math.sqrt(O.v / O.n)); if (y !== line) for (const side of [1, -1]) { const won = (y - line) * side > 0 ? 1 : 0; rules(x, s, line, side).forEach((ok, i) => { if (ok) tick(out.rule, s + "|our line|" + era, i, won, side > 0 ? up : 1 - up); }); } }
      { const e = y - v[6]; O.n++; O.m += (e - O.m) / Math.max(40, O.n); O.v += (e - O.m) ** 2; }
      const L = g.line && g.line[s ? "d" : "t"]; if (!L) continue; L.forEach((line, when) => {
        const z = g.final ? g.final[s] : y, more = g.extra ? g.extra[s] : 0; if (line === null || !Number.isFinite(line) || z === line) return; const word = when ? "last line" : "first line"; for (const side of [1, -1]) { const won = (z - line) * side > 0 ? 1 : 0; rules(x, s, line, side).forEach((ok, i) => { if (ok) tick(out.rule, s + "|" + word + "|" + era, i, won); }); }
        /* our side at the real line, by how far we stand from it, for the app today, the ratings and the best settings with ratings; then only where the rules agree */
        /* LOCKED NOTE #239: fixed for good, do not review or change. See LOCKED-NOTES.md. */
        for (const [name, i] of [["the app today", 0], ["ratings", 2], ["ratings + settings, league's own weights", 7]]) { const d = v[i] + more - line, side = d > 0 ? 1 : -1, won = (z - line) * side > 0 ? 1 : 0, r = rules(x, s, line, side), agree = rules.both, lone = x.met.slice(0, 5).length < 2; EDGE.forEach((e, j) => { if (Math.abs(d) >= e * scale) { const k = s + "|" + word + "|" + name + "|" + era; tick(out.bet, k + "|Normal", j, won); if (r[0] || lone) tick(out.bet, k + "|Hard", j, won); BOTH.forEach((m, i) => { if (agree[i]) tick(out.bet, k + "|" + m, j, won); }); } }); }
      });
    }
  }, need);
  for (const [k, v] of wk) shut(out.tally[k], v); return out;
}
/* the weekly differences between every two ways, for how sure a difference is */
function shut(t, k) { for (let i = 0; i < W; i++) for (let j = 0; j < i; j++) t.dd[i * W + j] += (k.d[i] - k.d[j]) ** 2; }
export function addTo(a, b) { for (const k of Object.keys(b.tally)) { const x = a.tally[k] || (a.tally[k] = newTally()), y = b.tally[k]; x.n += y.n; for (const f of ["m", "q", "dd"]) for (let i = 0; i < y[f].length; i++) x[f][i] += y[f][i]; } for (const f of ["rule", "bet"]) for (const k of Object.keys(b[f])) { const l = a[f][k] || (a[f][k] = []); b[f][k].forEach((v, i) => { if (v) { const w = l[i] || (l[i] = [0, 0, 0]); w[0] += v[0]; w[1] += v[1]; w[2] += v[2]; } }); } return a; }
export const newProof = () => ({ tally: {}, rule: {}, bet: {} });

/* what is printed; totals only */
const f3 = (x, d = 3) => (x >= 0 ? "+" : "") + x.toFixed(d), pc = (v) => (v && v[0] ? v[0] + " won " + (100 * v[1] / v[0]).toFixed(1) + "%" + (Math.abs(v[2] / v[0] - 0.5) > 1e-6 ? " of " + (100 * v[2] / v[0]).toFixed(1) + "% due" : "") + " (" + ((v[1] - v[2]) / Math.sqrt(0.25 * v[0])).toFixed(1) + ")" : "-");
export function tellSettings(C, parts, say = console.log) {
  const root = (x, n) => Math.sqrt(Math.max(0, x) / Math.max(1, n));
  for (let p = 0; p < parts.length; p++) for (let s = 0; s < 2; s++) {
    const name = parts[p] + (s ? ", margin" : ", total"), n2 = C[at(p, s, 0, 2) + CELL - 1]; if (!n2) continue; const late = (c, set, w) => root(miss2(C, at(p, s, c, 2), set, w), n2), best = (c, set) => late(c, set, fit(both(C, p, s, c), 0, set)); say("\n== " + name + ": every setting alone, squared-root miss on the " + n2 + " newest games, weights learnt before them. League average alone " + root(C[at(p, s, 0, 2) + CELL - 2], n2).toFixed(3));
    const base = [10, 1, 0, 0], ix = (c) => CFG.findIndex((x) => x.every((v, i) => v === c[i])), AD = SETS["attack and defence"], line = (t, l) => say("  " + t + ": " + l.map(([k, v]) => k + " " + v.toFixed(3)).join(" | "));
    line("last games (plain)", WIN.map((w) => [w, best(ix([w, 1, 0, 0]), AD)])); line("last games (each measured against that opponent)", WIN.map((w) => [w, best(ix([w, 1, 0, 1]), AD)])); line("older games count less, last 20", FADE.map((f) => ["x" + f, best(ix([20, f, 0, 0]), AD)])); line("best and worst game, last 10", TRIM.map((_, i) => [TRIM[i], best(ix([10, 1, i, 0]), AD)]));
    /* attack against defence, and form against meetings, as shares: only the pull to the average is learnt */
    const c0 = ix(base), B = both(C, p, s, c0), curve = (dir, set) => { const vec = set.map((_, i) => dir[i]), rows = [0, 1], q = (M, o, i, j) => { const V = [set.map((x) => (x === 0 ? 1 : 0)), vec]; let r = 0; for (let a = 0; a < set.length; a++) for (let b = 0; b < set.length; b++) r += V[i][a] * V[j][b] * M[o + tri(set[a], set[b])]; return r; }, t = (M, o, i) => set.reduce((r, x, a) => r + (i ? vec[a] : x === 0 ? 1 : 0) * M[o + TRI + x], 0), w = solve(rows.map((i) => rows.map((j) => q(B, 0, i, j))), rows.map((i) => t(B, 0, i))); return [late(c0, set, set.map((x, a) => (x === 0 ? w[0] : 0) + w[1] * vec[a])), w[1]]; };
    line("attack / defence", [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1].map((a) => [Math.round(100 * a) + "/" + Math.round(100 - 100 * a), curve([0, a, 1 - a], AD)[0]])); line("last games / meetings (where they met twice or more)", [0, 0.1, 0.2, 0.35, 0.5, 0.7].map((h) => [Math.round(100 - 100 * h) + "/" + Math.round(100 * h), curve([0, 0.5, 0.5, h], SETS["+ meetings, last 5"])[0]])); say("  how much of a team's own difference is real, last 10 games: " + curve([0, 0.5, 0.5], AD)[1].toFixed(2) + " (today's formulas carry their own number)");
    line("one more input beside attack and defence, last 10", Object.keys(SETS).map((k) => [k, best(c0, SETS[k])]));
  }
}
export function tellChoice(picks, l, parts, say = console.log) { for (const [i, q] of picks.entries()) say("  " + parts[q.p] + (q.s ? ", margin" : ", total") + ", " + (q.kind === "form" ? "without ratings" : "with ratings") + ": " + q.name + (q.name === "ratings alone" ? "" : "; " + cfgText(CFG[q.c])) + "; weights " + SETS[q.name].map((x, j) => INPUT[x] + " " + q.w[j].toFixed(2)).join(", ") + (l ? "; a league is held to all leagues by " + (l[i] > 1e8 ? "everything (own weights do not help)" : l[i] + " games") : "")); }
export function tellProof(title, r, parts, say = console.log, only = null) {
  for (const k of Object.keys(r.tally).sort()) { const [p, s] = k.split("|").map(Number), t = r.tally[k]; if (only && !only.includes(k) || t.n < 60) continue; const se = (i, j) => Math.sqrt(t.dd[Math.max(i, j) * W + Math.min(i, j)]) / t.n, vs = (i, j) => { const d = (t.m[j] - t.m[i]) / t.n, e = se(i, j); return f3(d) + " (" + (e ? (d / e).toFixed(1) : "0") + ")"; };
    say(title + " " + parts[p] + (s ? " margin" : " total") + ", " + t.n + " games: app " + (t.m[0] / t.n).toFixed(3) + "; nearer than the app by: " + WAYS.map((w, i) => (i ? w + " " + vs(i, 0) : "")).filter(Boolean).join(" | ") + " || settings beside ratings " + vs(7, 2) + ", mixed-up against average " + vs(9, 1)); }
}
export function tellRules(r, say = console.log) {
  for (const s of [0, 1]) for (const w of ["our line", "first line", "last line"]) { const a = r.rule[s + "|" + w + "|0"], b = r.rule[s + "|" + w + "|1"]; if (!a && !b) continue; say("  " + (s ? "margin" : "total") + ", " + w + " (before | since): " + RULES.map((n, i) => n + " " + pc(a && a[i]) + " | " + pc(b && b[i])).join("; ")); }
  for (const k of Object.keys(r.bet).filter((x) => x.includes("|0|Normal")).sort()) for (const mode of ["Normal", "Hard", ...BOTH]) { const [s, w, n] = k.split("|"), q = (e) => r.bet[[s, w, n, e, mode].join("|")] || []; say("  " + (s === "1" ? "margin" : "total") + ", " + w + ", " + n + ", " + mode + ", from a difference of " + EDGE.map((e, i) => e + ": " + pc(q(0)[i]) + " | " + pc(q(1)[i])).join("; ")); }
}
export { LAMBDA };
