/* Table tennis prediction engine v3: the shared probability model.
   One generative point-level model gives all three markets (Match Winner, First Game Total Points,
   Full Match Total Points), so they can never contradict each other. Pure functions and one class,
   no I/O: the same file runs in the Cloudflare worker, in Node (tests, backtest) and in the browser.

   Model (core C0 of the approved architecture, with the E1 game-level shock available):
     eta_m  = theta_A - theta_B + delta_m          delta_m ~ N(0, tauM^2)   match-level form shock
     eta_g  = eta_m + eps_g                        eps_g   ~ N(0, tauG^2)   game-level shock
     s_g    = sigmoid(eta_g + kappa)               P(A wins a point on A's serve)
     r_g    = sigmoid(eta_g - kappa)               P(A wins a point on B's serve)
   kappa = 0 in the core (serve advantage is weakly identified from game scores alone).

   Ratings: one joint Gaussian posterior per rating universe (keeps the covariance between players),
   updated after every match by moment matching of the exact game-score likelihood (adaptive
   Gauss-Hermite), with random-walk drift between matches. */

export const MODEL_VERSION = "tt-v3.0.0";

/* Starting values only. They are NOT estimates: tools/backtest.mjs fits them on past data
   (prequential likelihood) and the worker serves fitted values once they exist. */
export const DEFAULT_PARAMS = Object.freeze({
  kappa: 0,          // serve advantage on the logit scale (core: 0)
  tauM: 0.08,        // sd of the match-level shock
  tauG: 0.08,        // sd of the game-level shock
  omega2: 1e-4,      // rating drift variance per day
  v0: 0.04,          // prior variance of a new player's rating
  vMax: 0.09,        // drift never makes a player less certain than this
  maxIdleDays: 180,  // players idle longer are dropped from the joint state (exact marginalisation)
  fitted: false,
});

/* ------------------------------------------------------------------ numerics */
export const sigmoid = (x) => (x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)));
export const log1pexp = (x) => (x > 0 ? x + Math.log1p(Math.exp(-x)) : Math.log1p(Math.exp(x)));
const logSig = (x) => -log1pexp(-x);          // log sigmoid(x)
const log1mSig = (x) => -log1pexp(x);         // log (1 - sigmoid(x))
const LOGFACT = (() => { const a = new Float64Array(2001); for (let i = 1; i <= 2000; i++) a[i] = a[i - 1] + Math.log(i); return a; })();
export function logComb(n, k) { if (k < 0 || k > n || n > 2000) return -Infinity; return LOGFACT[n] - LOGFACT[k] - LOGFACT[n - k]; }
function logSumExp(arr) { let m = -Infinity; for (const v of arr) if (v > m) m = v; if (m === -Infinity) return -Infinity; let s = 0; for (const v of arr) s += Math.exp(v - m); return m + Math.log(s); }
const clampP = (p) => Math.min(1 - 1e-12, Math.max(1e-12, p));

/* Gauss-Hermite rule (physicists'), Golub-Welsch-free Newton iteration (Numerical Recipes gauher).
   Returns nodes x and weights w with  sum_k w_k f(x_k) ~ integral exp(-x^2) f(x) dx. */
const GH_CACHE = new Map();
export function gaussHermite(n) {
  if (GH_CACHE.has(n)) return GH_CACHE.get(n);
  const x = new Float64Array(n), w = new Float64Array(n), PIM4 = Math.pow(Math.PI, -0.25), m = Math.floor((n + 1) / 2);
  let z = 0;
  for (let i = 0; i < m; i++) {
    if (i === 0) z = Math.sqrt(2 * n + 1) - 1.85575 * Math.pow(2 * n + 1, -0.16667);
    else if (i === 1) z -= (1.14 * Math.pow(n, 0.426)) / z;
    else if (i === 2) z = 1.86 * z - 0.86 * x[0];
    else if (i === 3) z = 1.91 * z - 0.91 * x[1];
    else z = 2 * z - x[i - 2];
    let pp = 0;
    for (let it = 0; it < 100; it++) {
      let p1 = PIM4, p2 = 0;
      for (let j = 1; j <= n; j++) { const p3 = p2; p2 = p1; p1 = z * Math.sqrt(2 / j) * p2 - Math.sqrt((j - 1) / j) * p3; }
      pp = Math.sqrt(2 * n) * p2;
      const z1 = z; z = z1 - p1 / pp;
      if (Math.abs(z - z1) <= 1e-14) break;
    }
    x[i] = z; x[n - 1 - i] = -z; w[i] = 2 / (pp * pp); w[n - 1 - i] = w[i];
  }
  const out = { x, w }; GH_CACHE.set(n, out); return out;
}
/* Nodes and probability weights for E[f(Z)], Z ~ N(mu, sd^2). */
export function normalNodes(n, mu, sd) {
  const { x, w } = gaussHermite(n), z = new Float64Array(n), p = new Float64Array(n);
  for (let k = 0; k < n; k++) { z[k] = mu + Math.SQRT2 * sd * x[k]; p[k] = w[k] / Math.sqrt(Math.PI); }
  return { z, p };
}
const NQ_OUTER = 24, NQ_SHOCK = 9;

/* ------------------------------------------------------------------ formats */
/* A match format: best of (2N-1) games, each game to `target` points, win by 2, serve passes every
   `serveBlock` points and every point from deuce, the first server alternates by game. */
export function makeFormat(o) {
  const f = Object.assign({ gamesToWin: 3, target: 11, serveBlock: 2 }, o || {});
  f.margin = 2; f.bestOf = 2 * f.gamesToWin - 1; f.id = "bo" + f.bestOf + "-to" + f.target + "-sb" + f.serveBlock;
  if (!validFormat(f)) throw new Error("invalid_format:" + JSON.stringify(o));
  return Object.freeze(f);
}
export function validFormat(f) {
  return !!f && Number.isInteger(f.gamesToWin) && f.gamesToWin >= 1 && f.gamesToWin <= 6 &&
    Number.isInteger(f.target) && f.target >= 3 && f.target <= 30 && Number.isInteger(f.serveBlock) && f.serveBlock >= 1 && f.serveBlock <= 5 && f.margin === 2;
}
export function formatFromBestOf(bo, target) {
  const n = Number(bo); if (!Number.isInteger(n) || n < 1 || n % 2 === 0) return null;
  return makeFormat({ gamesToWin: (n + 1) / 2, target: target || 11 });
}
/* Is (x, y) a legal finished game score in this format? */
export function legalGame(x, y, fmt) {
  const P = (fmt && fmt.target) || 11;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return false;
  const w = Math.max(x, y), l = Math.min(x, y);
  return (w === P && l <= P - 2) || (w > P && w - l === 2);
}

/* ------------------------------------------------------------------ one game */
/* Exact distribution of one game. s, r = P(A wins a point) on A's / B's serve; aFirst = A serves first.
   Returns { a, b, pA, pDeuce }: a[t] = P(A wins the game and the game has t points), b[t] likewise.
   Before deuce: forward recursion over (a, b). From deuce: every pair of points has one serve each, so
   P(A wins the pair) = s r, P(B wins it) = (1-s)(1-r), otherwise back to deuce (closed form). */
export function gameDist(s, r, aFirst, fmt) {
  const P = fmt.target, B = fmt.serveBlock; s = clampP(s); r = clampP(r);
  const aServesAt = (n) => ((Math.floor(n / B) % 2 === 0) === !!aFirst);
  const D = 2 * P + 400, A = new Float64Array(D), Bv = new Float64Array(D);
  const grid = []; for (let a = 0; a < P; a++) grid.push(new Float64Array(P));
  grid[0][0] = 1;
  for (let a = 0; a < P; a++) for (let b = 0; b < P; b++) {
    const v = grid[a][b]; if (!v || (a === P - 1 && b === P - 1)) continue;
    const w = aServesAt(a + b) ? s : r;
    if (a + 1 === P) A[P + b] += v * w; else grid[a + 1][b] += v * w;
    if (b + 1 === P) Bv[P + a] += v * (1 - w); else grid[a][b + 1] += v * (1 - w);
  }
  const pD = grid[P - 1][P - 1], pa = s * r, pb = (1 - s) * (1 - r), c = 1 - pa - pb, n0 = 2 * (P - 1);
  let cn = pD, last = n0;
  for (let k = 0; n0 + 2 * k + 2 < D; k++) {
    A[n0 + 2 * k + 2] += cn * pa; Bv[n0 + 2 * k + 2] += cn * pb; last = n0 + 2 * k + 2;
    cn *= c; if (cn < 1e-15 * pD || cn < 1e-300) break;
  }
  let tot = 0; for (let i = 0; i <= last; i++) tot += A[i] + Bv[i];
  const a = new Float64Array(last + 1), b = new Float64Array(last + 1); let pA = 0;
  for (let i = 0; i <= last; i++) { a[i] = A[i] / tot; b[i] = Bv[i] / tot; pA += a[i]; }
  return { a, b, pA, pDeuce: pD };
}
/* Mixture of gameDist over a game-level shock eps ~ N(0, tauG^2). */
export function gameDistMixed(eta, kappa, tauG, aFirst, fmt) {
  if (!(tauG > 0)) return gameDist(sigmoid(eta + kappa), sigmoid(eta - kappa), aFirst, fmt);
  const { z, p } = normalNodes(NQ_SHOCK, 0, tauG); let out = null;
  for (let k = 0; k < z.length; k++) {
    const g = gameDist(sigmoid(eta + z[k] + kappa), sigmoid(eta + z[k] - kappa), aFirst, fmt);
    if (!out) out = { a: new Float64Array(g.a.length), b: new Float64Array(g.b.length), pA: 0, pDeuce: 0 };
    if (g.a.length > out.a.length) { const na = new Float64Array(g.a.length), nb = new Float64Array(g.a.length); na.set(out.a); nb.set(out.b); out.a = na; out.b = nb; }
    for (let i = 0; i < g.a.length; i++) { out.a[i] += p[k] * g.a[i]; out.b[i] += p[k] * g.b[i]; }
    out.pA += p[k] * g.pA; out.pDeuce += p[k] * g.pDeuce;
  }
  return out;
}

/* Exact log-probability of an observed game score (x for A, y for B) when s = r = pi (kappa = 0):
   regular ending P-k:  log C(P-1+k, k) + P log pw + k log pl
   deuce ending:        log C(2P-2, P-1) + n log 2 + (P+1+n) log pw + (P-1+n) log pl,  n = loser - (P-1) */
export function gameLogProbIid(x, y, eta, fmt) {
  const P = fmt.target; if (!legalGame(x, y, fmt)) return -Infinity;
  const aWon = x > y, w = Math.max(x, y), l = Math.min(x, y);
  const lw = aWon ? logSig(eta) : log1mSig(eta), ll = aWon ? log1mSig(eta) : logSig(eta);
  if (w === P) return logComb(P - 1 + l, l) + w * lw + l * ll;
  const n = l - (P - 1);
  return logComb(2 * P - 2, P - 1) + n * Math.LN2 + w * lw + l * ll;
}
/* General version (any kappa): read the probability from the exact game distribution. */
export function gameLogProb(x, y, eta, kappa, aFirst, fmt) {
  if (!kappa) return gameLogProbIid(x, y, eta, fmt);
  if (!legalGame(x, y, fmt)) return -Infinity;
  const g = gameDist(sigmoid(eta + kappa), sigmoid(eta - kappa), aFirst, fmt), t = x + y;
  const v = x > y ? g.a[t] : g.b[t]; return v > 0 ? Math.log(v) : -Infinity;
}

/* ------------------------------------------------------------------ match likelihood */
/* Distinct orderings of a multiset of game scores in which the match winner wins the last game and
   nobody reached gamesToWin earlier (used only when the order is unknown and the model depends on it). */
export function validOrderings(games, gamesToWin) {
  const out = [], seen = new Set(), n = games.length, used = new Array(n).fill(false), cur = [];
  const rec = (wa, wb) => {
    if (cur.length === n) { const k = cur.map((g) => g.join("-")).join(","); if (!seen.has(k) && (wa === gamesToWin || wb === gamesToWin)) { seen.add(k); out.push(cur.slice()); } return; }
    if (wa === gamesToWin || wb === gamesToWin) return;
    for (let i = 0; i < n; i++) { if (used[i]) continue; used[i] = true; cur.push(games[i]); const aw = games[i][0] > games[i][1]; rec(wa + (aw ? 1 : 0), wb + (aw ? 0 : 1)); cur.pop(); used[i] = false; }
  };
  rec(0, 0); return out;
}
/* log P(observed ordered games | eta) where eta = theta_A - theta_B (before the match shock),
   integrating the match shock (tauM), each game's shock (tauG) and, when kappa != 0, the unknown
   first server (one 50/50 mixture per match: it fixes every later game's first server). */
export function matchLogLik(eta, games, fmt, params, opts) {
  const kappa = params.kappa || 0, tauM = params.tauM || 0, tauG = params.tauG || 0;
  const o = opts || {};
  let orders = [games];
  if (o.orderKnown === false && kappa) orders = validOrderings(games, fmt.gamesToWin);
  const firsts = kappa ? (o.firstServerA === true ? [true] : o.firstServerA === false ? [false] : [true, false]) : [true];
  const dN = tauM > 0 ? normalNodes(NQ_SHOCK, 0, tauM) : { z: [0], p: [1] };
  const eN = tauG > 0 ? normalNodes(7, 0, tauG) : { z: [0], p: [1] };
  const terms = [];
  for (const ord of orders) for (const f1 of firsts) for (let d = 0; d < dN.z.length; d++) {
    let lp = Math.log(dN.p[d]) - Math.log(firsts.length) - Math.log(orders.length);
    for (let g = 0; g < ord.length; g++) {
      const aFirst = (g % 2 === 0) === f1, inner = [];
      for (let e = 0; e < eN.z.length; e++) inner.push(Math.log(eN.p[e]) + gameLogProb(ord[g][0], ord[g][1], eta + dN.z[d] + eN.z[e], kappa, aFirst, fmt));
      lp += logSumExp(inner);
    }
    terms.push(lp);
  }
  return logSumExp(terms);
}

/* ------------------------------------------------------------------ 1-D posterior */
/* Posterior of x with prior N(m, V) and log-likelihood ll(x), by adaptive Gauss-Hermite around the mode.
   Returns { mean, var, logZ } where logZ = log integral N(x; m, V) exp(ll(x)) dx (the predictive
   log-probability of the data: used for parameter fitting and as the model's own score). */
export function posterior1D(m, V, ll) {
  const f = (x) => -((x - m) * (x - m)) / (2 * V) + ll(x);
  let x = m, fx = f(x); const sdp = Math.sqrt(V);
  for (let it = 0; it < 60; it++) {
    const h = 1e-4 * Math.max(1, Math.abs(x)), f1 = f(x + h), f0 = f(x - h);
    const g = (f1 - f0) / (2 * h), c = (f1 - 2 * fx + f0) / (h * h);
    let step = c < 0 ? -g / c : g * V; step = Math.max(-5 * sdp, Math.min(5 * sdp, step));
    let nx = x + step, nf = f(nx), tries = 0;
    while (!(nf >= fx) && tries < 30) { step /= 2; nx = x + step; nf = f(nx); tries++; }
    if (!(nf >= fx)) break;
    const done = Math.abs(nx - x) < 1e-10; x = nx; fx = nf; if (done) break;
  }
  const h = 1e-3 * Math.max(sdp, 1e-3); const curv = -(f(x + h) - 2 * fx + f(x - h)) / (h * h);
  const sL = curv > 0 ? 1 / Math.sqrt(curv) : sdp;
  const { x: t, w } = gaussHermite(32), lw = [], xs = [];
  for (let k = 0; k < t.length; k++) { const xk = x + Math.SQRT2 * sL * t[k]; xs.push(xk); lw.push(Math.log(w[k]) + t[k] * t[k] + f(xk)); }
  const lz = logSumExp(lw); let mean = 0, m2 = 0;
  for (let k = 0; k < xs.length; k++) { const p = Math.exp(lw[k] - lz); mean += p * xs[k]; m2 += p * xs[k] * xs[k]; }
  const logZ = lz + Math.log(Math.SQRT2 * sL) - 0.5 * Math.log(2 * Math.PI * V);
  return { mean, var: Math.max(1e-12, m2 - mean * mean), logZ, mode: x };
}

/* ------------------------------------------------------------------ ratings */
/* One rating universe: a joint Gaussian over the active players' theta. Dense covariance (P x P),
   lazily drifted on the diagonal (independent random-walk increments touch only the diagonal). */
export class RatingUniverse {
  constructor(params, key) {
    this.params = Object.assign({}, DEFAULT_PARAMS, params || {}); this.key = key || "";
    this.ids = []; this.idx = new Map(); this.mu = []; this.lastT = []; this.n = []; this.cap = 0; this.S = new Float64Array(0);
    this.updated = 0; this.matches = 0;
  }
  size() { return this.ids.length; }
  has(id) { return this.idx.has(id); }
  /* Re-key a player (same person, history kept), e.g. a name-rated player whose competitor id became known. */
  rename(from, to) { const i = this.idx.get(from); if (i == null || this.idx.has(to)) return false; this.ids[i] = to; this.idx.delete(from); this.idx.set(to, i); return true; }
  _grow() { const nc = Math.max(16, this.cap * 2), S = new Float64Array(nc * nc); for (let i = 0; i < this.ids.length; i++) S.set(this.S.subarray(i * this.cap, i * this.cap + this.ids.length), i * nc); this.S = S; this.cap = nc; }
  cov(i, j) { return this.S[i * this.cap + j]; }
  add(id, t, m0, v0) {
    if (this.idx.has(id)) return this.idx.get(id);
    if (this.ids.length >= this.cap) this._grow();
    const i = this.ids.length; this.ids.push(id); this.idx.set(id, i); this.mu.push(Number.isFinite(m0) ? m0 : 0); this.lastT.push(t); this.n.push(0);
    for (let k = 0; k <= i; k++) { this.S[i * this.cap + k] = 0; this.S[k * this.cap + i] = 0; }
    this.S[i * this.cap + i] = v0 > 0 ? v0 : this.params.v0; return i;
  }
  drift(i, t) {
    const dt = (t - this.lastT[i]) / 864e5; if (!(dt > 0)) return;
    const k = i * this.cap + i, v = this.S[k]; this.S[k] = v + Math.max(0, Math.min(this.params.omega2 * dt, this.params.vMax - v)); this.lastT[i] = t;
  }
  /* Prior of eta = theta_i - theta_j at time t (drift applied). */
  prior(i, j, t) { this.drift(i, t); this.drift(j, t); const V = this.cov(i, i) + this.cov(j, j) - 2 * this.cov(i, j); return { m: this.mu[i] - this.mu[j], V: Math.max(V, 1e-10) }; }
  /* Joint update from the 1-D posterior (m', V') of eta = theta_i - theta_j:
       mu' = mu + S a (m'-m)/V,   S' = S - (S a)(S a)^T (V-V')/V^2,   a = e_i - e_j. */
  project(i, j, pr, post) {
    const P = this.ids.length, c = this.cap, u = new Float64Array(P);
    for (let k = 0; k < P; k++) u[k] = this.S[k * c + i] - this.S[k * c + j];
    const dm = (post.mean - pr.m) / pr.V, dv = Math.max(0, pr.V - post.var) / (pr.V * pr.V);
    for (let k = 0; k < P; k++) { this.mu[k] += u[k] * dm; const uk = u[k] * dv; if (uk) for (let l = 0; l < P; l++) this.S[k * c + l] -= uk * u[l]; }
    this.n[i]++; this.n[j]++; this.matches++;
  }
  /* Process one validated match (games in A orientation). Returns the prior, posterior and the
     predictive log-probability of the observed games. */
  observe(idA, idB, t, games, fmt, opts) {
    const i = this.add(idA, t), j = this.add(idB, t), pr = this.prior(i, j, t);
    const post = posterior1D(pr.m, pr.V, (x) => matchLogLik(x, games, fmt, this.params, opts));
    this.project(i, j, pr, post); this.updated = Math.max(this.updated, t);
    return { prior: pr, post, logPred: post.logZ };
  }
  /* Prior for a future match between two players (unknown players get the new-player prior). */
  matchup(idA, idB, t) {
    const i = this.idx.get(idA), j = this.idx.get(idB), v0 = this.params.v0;
    const var_ = (k) => { const v = this.cov(k, k), dt = Math.max(0, (t - this.lastT[k]) / 864e5); return v + Math.max(0, Math.min(this.params.omega2 * dt, this.params.vMax - v)); };
    const mA = i == null ? 0 : this.mu[i], mB = j == null ? 0 : this.mu[j];
    const vA = i == null ? v0 : var_(i), vB = j == null ? v0 : var_(j), cAB = i != null && j != null ? this.cov(i, j) : 0;
    return { m: mA - mB, V: Math.max(vA + vB - 2 * cAB, 1e-10), known: { A: i != null, B: j != null }, n: { A: i == null ? 0 : this.n[i], B: j == null ? 0 : this.n[j] } };
  }
  /* Drop players idle longer than maxIdleDays (exact marginalisation of a Gaussian). */
  prune(t) {
    const keep = []; for (let k = 0; k < this.ids.length; k++) if ((t - this.lastT[k]) / 864e5 <= this.params.maxIdleDays) keep.push(k);
    if (keep.length === this.ids.length) return 0;
    const nc = Math.max(16, keep.length), S = new Float64Array(nc * nc);
    keep.forEach((k, a) => keep.forEach((l, b) => { S[a * nc + b] = this.S[k * this.cap + l]; }));
    const dropped = this.ids.length - keep.length;
    this.ids = keep.map((k) => this.ids[k]); this.mu = keep.map((k) => this.mu[k]); this.lastT = keep.map((k) => this.lastT[k]); this.n = keep.map((k) => this.n[k]);
    this.idx = new Map(this.ids.map((id, k) => [id, k])); this.S = S; this.cap = nc; return dropped;
  }
  rating(id) { const i = this.idx.get(id); return i == null ? null : { mean: this.mu[i], sd: Math.sqrt(this.cov(i, i)), n: this.n[i], lastT: this.lastT[i] }; }
  toJSON() {
    const P = this.ids.length, S = new Float64Array(P * P);
    for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) S[i * P + j] = this.S[i * this.cap + j];
    return { v: 1, model: MODEL_VERSION, key: this.key, params: this.params, ids: this.ids, mu: this.mu, lastT: this.lastT, n: this.n, updated: this.updated, matches: this.matches, S: f64ToB64(S) };
  }
  static fromJSON(o) {
    const u = new RatingUniverse(o.params, o.key), P = o.ids.length, S = b64ToF64(o.S);
    u.ids = o.ids.slice(); u.idx = new Map(u.ids.map((id, k) => [id, k])); u.mu = o.mu.slice(); u.lastT = o.lastT.slice(); u.n = o.n.slice();
    u.cap = Math.max(16, P); u.S = new Float64Array(u.cap * u.cap); for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) u.S[i * u.cap + j] = S[i * P + j];
    u.updated = o.updated || 0; u.matches = o.matches || 0; return u;
  }
}
function f64ToB64(f) {
  const b = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64");
}
function b64ToF64(s) {
  const bin = typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("binary"), b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return new Float64Array(b.buffer);
}

/* ------------------------------------------------------------------ match distribution */
function convAdd(out, x, y, wgt) { for (let i = 0; i < x.length; i++) { const v = x[i] * wgt; if (!v) continue; for (let j = 0; j < y.length; j++) out[i + j] += v * y[j]; } }
/* Exact match distribution for one value of the match-level eta (games independent given eta).
   gdFor(g) returns the (shock-mixed) game distribution of game index g. */
function matchGivenEta(gdFor, fmt) {
  const N = fmt.gamesToWin; let states = new Map([["0,0", Float64Array.of(1)]]);
  const total = [], scores = {}; let pA = 0;
  const addTo = (arr, src) => { for (let i = 0; i < src.length; i++) arr[i] = (arr[i] || 0) + src[i]; };
  for (let g = 0; g < 2 * N - 1 && states.size; g++) {
    const gd = gdFor(g), next = new Map();
    states.forEach((d, k) => {
      const [x, y] = k.split(",").map(Number);
      [[x + 1, y, gd.a], [x, y + 1, gd.b]].forEach(([nx, ny, S]) => {
        const c = new Float64Array(d.length + S.length - 1); convAdd(c, d, S, 1);
        if (nx === N || ny === N) { addTo(total, c); let m = 0; for (const v of c) m += v; scores[nx + "-" + ny] = (scores[nx + "-" + ny] || 0) + m; if (nx === N) pA += m; }
        else { const kk = nx + "," + ny, prev = next.get(kk); if (prev) { const L = Math.max(prev.length, c.length), z = new Float64Array(L); z.set(prev); for (let i = 0; i < c.length; i++) z[i] += c[i]; next.set(kk, z); } else next.set(kk, c); }
      });
    });
    states = next;
  }
  return { pA, total, scores };
}
/* P(A wins the match) from per-game win probabilities by game index (no totals: fast). */
function winProbGivenGames(pg, N) {
  let st = new Map([["0,0", 1]]), pA = 0;
  for (let g = 0; g < 2 * N - 1 && st.size; g++) {
    const nx = new Map(); st.forEach((v, k) => { const [x, y] = k.split(",").map(Number);
      if (x + 1 === N) pA += v * pg(g); else nx.set((x + 1) + "," + y, (nx.get((x + 1) + "," + y) || 0) + v * pg(g));
      if (y + 1 !== N) nx.set(x + "," + (y + 1), (nx.get(x + "," + (y + 1)) || 0) + v * (1 - pg(g))); });
    st = nx;
  }
  return pA;
}
/* P(A wins | eta_match) integrating the game shocks and, with kappa, the 50/50 first server. */
export function winProbAtEta(eta, fmt, params) {
  const kappa = params.kappa || 0, tauG = params.tauG || 0, N = fmt.gamesToWin;
  if (!kappa) { const p = gameDistMixed(eta, 0, tauG, true, fmt).pA; return winProbGivenGames(() => p, N); }
  const pf = gameDistMixed(eta, kappa, tauG, true, fmt).pA, ps = gameDistMixed(eta, kappa, tauG, false, fmt).pA;
  return 0.5 * winProbGivenGames((g) => (g % 2 === 0 ? pf : ps), N) + 0.5 * winProbGivenGames((g) => (g % 2 === 0 ? ps : pf), N);
}

/* Predict all three markets for a matchup with eta = theta_A - theta_B ~ N(m, V).
   The match shock and the rating uncertainty are both shared by every game, so the match-level eta is
   N(m, V + tauM^2): one outer quadrature, an exact match recursion inside. */
export function predictMatch(prior, fmt, params, opts) {
  const P = Object.assign({}, DEFAULT_PARAMS, params || {}), kappa = P.kappa || 0, tauG = P.tauG || 0, o = opts || {};
  const sdOuter = Math.sqrt(prior.V + (P.tauM || 0) * (P.tauM || 0)), { z, p } = normalNodes(o.nodes || NQ_OUTER, prior.m, sdOuter);
  const total = [], first = [], scores = {}; let pA = 0;
  const acc = (arr, src, w) => { for (let i = 0; i < src.length; i++) arr[i] = (arr[i] || 0) + w * src[i]; };
  for (let k = 0; k < z.length; k++) {
    const firsts = kappa ? [true, false] : [true];
    for (const f1 of firsts) {
      const w = p[k] / firsts.length;
      const gF = gameDistMixed(z[k], kappa, tauG, f1, fmt), gS = kappa ? gameDistMixed(z[k], kappa, tauG, !f1, fmt) : gF;
      const r = matchGivenEta((g) => (g % 2 === 0 ? gF : gS), fmt);
      pA += w * r.pA; acc(total, r.total, w);
      const g1 = new Float64Array(gF.a.length); for (let i = 0; i < g1.length; i++) g1[i] = gF.a[i] + gF.b[i]; acc(first, g1, w);
      Object.keys(r.scores).forEach((s) => { scores[s] = (scores[s] || 0) + w * r.scores[s]; });
    }
  }
  const norm = (arr) => { let s = 0; for (let i = 0; i < arr.length; i++) { arr[i] = arr[i] || 0; s += arr[i]; } for (let i = 0; i < arr.length; i++) arr[i] /= s; return arr; };
  norm(total); norm(first);
  /* epistemic interval: P(win | Delta) is increasing in Delta, so its 10th/90th percentiles are the
     values at Delta's 10th/90th percentiles (match shock integrated inside). */
  const pAt = (delta) => { if (!(P.tauM > 0)) return winProbAtEta(delta, fmt, P); const n = normalNodes(NQ_SHOCK, delta, P.tauM); let s = 0; for (let i = 0; i < n.z.length; i++) s += n.p[i] * winProbAtEta(n.z[i], fmt, P); return s; };
  const zq = 1.2815515655446004, sdD = Math.sqrt(prior.V);
  const games = {}; Object.keys(scores).forEach((s) => { const [x, y] = s.split("-").map(Number); games[x + y] = (games[x + y] || 0) + scores[s]; });
  return {
    model: MODEL_VERSION, format: fmt.id, prior: { m: prior.m, V: prior.V },
    winner: { pA, pB: 1 - pA, intervalA: [pAt(prior.m - zq * sdD), pAt(prior.m + zq * sdD)] },
    firstGame: summarize(first),
    total: Object.assign(summarize(total), { games, scores }),
  };
}

/* ------------------------------------------------------------------ distribution helpers */
export function summarize(dist) {
  let mean = 0, m2 = 0, c = 0, median = null, lo = null, hi = null;
  for (let i = 0; i < dist.length; i++) { mean += i * dist[i]; m2 += i * i * dist[i]; }
  for (let i = 0; i < dist.length; i++) { c += dist[i]; if (lo === null && c >= 0.1) lo = i; if (median === null && c >= 0.5) median = i; if (hi === null && c >= 0.9) { hi = i; break; } }
  const pmf = []; for (let i = 0; i < dist.length; i++) if (dist[i] > 1e-7) pmf.push([i, +dist[i].toPrecision(6)]);
  return { mean, sd: Math.sqrt(Math.max(0, m2 - mean * mean)), median, p10: lo, p90: hi, pmf, dist };
}
/* Exact over / under / push for a line on a whole-number distribution (push only on whole lines). */
export function overUnder(dist, line) {
  let over = 0, under = 0, push = 0;
  for (let i = 0; i < dist.length; i++) { const v = dist[i] || 0; if (i > line + 1e-9) over += v; else if (i < line - 1e-9) under += v; else push += v; }
  return { over, under, push };
}
/* Fair line: the half-point line closest to a 50/50 split (for display; markets are priced from the distribution). */
export function fairLine(dist) { let best = null, bd = Infinity; for (let L = 0.5; L < dist.length; L += 1) { const ou = overUnder(dist, L), d = Math.abs(ou.over - ou.under); if (d < bd) { bd = d; best = L; } } return best; }

/* ------------------------------------------------------------------ simulation (tests, recovery study) */
export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function normalSample(rng) { let u = 0; while (!u) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); }
/* Simulate one match point by point (serve rotation included). Returns ordered games [[x, y], ...]. */
export function simulateMatch(eta, fmt, params, rng) {
  const P = Object.assign({}, DEFAULT_PARAMS, params || {}), delta = (P.tauM || 0) * normalSample(rng), aFirstMatch = rng() < 0.5, games = [];
  let wa = 0, wb = 0;
  for (let g = 0; wa < fmt.gamesToWin && wb < fmt.gamesToWin; g++) {
    const e = eta + delta + (P.tauG || 0) * normalSample(rng), s = sigmoid(e + (P.kappa || 0)), r = sigmoid(e - (P.kappa || 0)), aFirst = (g % 2 === 0) === aFirstMatch;
    let x = 0, y = 0;
    while (!((x >= fmt.target || y >= fmt.target) && Math.abs(x - y) >= 2)) {
      const n = x + y, n0 = 2 * (fmt.target - 1);
      const aServe = n < n0 ? ((Math.floor(n / fmt.serveBlock) % 2 === 0) === aFirst) : (((Math.floor(n0 / fmt.serveBlock) % 2 === 0) === aFirst) === ((n - n0) % 2 === 0));
      if (rng() < (aServe ? s : r)) x++; else y++;
    }
    games.push([x, y]); if (x > y) wa++; else wb++;
  }
  return games;
}
