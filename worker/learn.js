/* TT-LEARN-V1 (owner orders 19 Dec 2026: "settled no-play games with lines count toward learner requirements" and
   "learners fully automatic ... with a change log"). The American football learner (AF-ENGINE-V1), run by this worker:

     POST /af/learn {rows:[...]}   the page (your runs, Auto Parlay and the hourly whole-slate run) sends one row per
                                   match and market it predicted on a real SportyBet line, NO PLAY rows included.
     cron, every 10 min (:05 :15 ...)  settles those rows from the same ESPN finals the tracked picks use (never SportyBet).
     cron, 02:25 UTC daily         re-checks each league + market minimum edge (the "threshold"):
                                     - needs 120+ settled rows with a line in THAT league + market (NO PLAY rows included)
                                     - candidates: every value on a 0.25 grid across the sane range (LEARN-LM-V2)
                                     - fitted on the older 70 %, kept only if it also beats the current value on the
                                       newest 30 % (out of sample); otherwise nothing changes
                                     - after a change, the next 20+ qualifying rows are checked: if the new value won
                                       under 55 % and did worse than the old one would have, it is rolled back
                                     - every change and rollback is written to the change log the learner page shows.
     GET  /af/thresholds           {ok, modelVersion, dataVersion:"any", thresholds:{leagues:{"<league>":{"225":{v},...}}},
                                    changelog, rules, counts}  (the page keeps its own value when there is none)
   Rows are kept 120 days, then deleted. Rows only count for the model version that made them. */
import { getJson, putJson, update, list, del } from "./store.js";
import { verdict, finalsLookup, AF_MARKETS, MARKET_IDS } from "./settle.js";
import { evaluateLeagues, LEAGUE_TRUST_RULES } from "./league-trust.js"; /* LEAGUE-TRUST-V1 */

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
/* LEARN-LM-V2 (owner order 21 Dec 2026: "the learner must require each market for each league separately, e.g. 120 for one
   league's 1H alone ... test many configurations ... what would have made this lost game won? if that setting works better
   than the current one, that's it"): 120 settled rows per league + market (never pooled across leagues); every minimum edge
   on a 0.25 grid across the page's sane range is replayed on every settled row (a lost play is "won" by a value that would
   have skipped it, a winning NO PLAY by one that would have played it); the best on the older 70% must then beat the
   current value on the newest 30% by a significant, practical margin (paired per-row gain, one-sided 5%, >= 0.02 points
   a row). */
export const LEARN_RULES = Object.freeze({ minRows: 120, grid: 0.25, trainShare: 0.7, minTrainPlays: 15, minTestPlays: 8, minGain: 0.02, alpha: 0.05, rollbackAfter: 20, windowDays: 60, keepDays: 120, minWinRate: 0.55 }); /* Design: no prices. A lost play costs 1 point, a won play earns (1 - m) / m with m = minWinRate */
export const LEARN_SETTLE_AFTER_MS = 3 * 3600e3, LEARN_SETTLE_DAYS = 9, LEARN_VOID_AFTER_MS = 7 * DAY;
const key = (d) => "learn/" + d + ".json";
const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/* the final decision of the page for this market (after the pause, H2H gate and buffer line), so any device can show the
   saved prediction again without predicting; null when the row carries none */
export function cleanFinal(f) {
  if (!f || typeof f !== "object" || !Number.isFinite(num(f.line))) return null;
  const n3 = (v) => (Number.isFinite(num(v)) ? Math.round(num(v) * 1000) / 1000 : null), h = f.h2h && typeof f.h2h === "object" ? f.h2h : null;
  return { pick: f.pick === true, grade: ["A", "B", "C"].includes(f.grade) ? f.grade : "", side: f.side === "OVER" || f.side === "UNDER" ? f.side : "", line: num(f.line), edge: n3(f.edge), p: n3(f.p), push: n3(f.push),
    why: String(f.why || "").slice(0, 240), h2h: h ? { status: String(h.status || "").slice(0, 16), support: n3(h.support), n: n3(h.n), required: n3(h.required) } : null };
}
/* the parts of a page row the learner needs; null if it is not a usable row */
export function cleanLearnRow(x, now) {
  if (!x || typeof x !== "object") return null;
  const id = String(x.id || ""), mk = String(x.mk || ""), t = num(x.t), line = num(x.line), edge = num(x.edge), need = num(x.need), thr = num(x.thr), base = num(x.base), at = num(x.at) || now;
  const lk = String(x.lk || ""), espnId = String(x.espnId || ""), hid = String(x.hid || "");
  if (!/^sr:match:[\w|+=-]{1,80}$/.test(id) || !AF_MARKETS.includes(mk) || !(t > 0) || !Number.isFinite(line) || !Number.isFinite(edge)) return null;
  if (!/^(nfl|ncaaf)$/.test(lk) || !/^\d{1,12}$/.test(espnId) || !/^\d{1,8}$/.test(hid)) return null;
  if (!(need > 0) || !(thr > 0) || !(base > 0)) return null;
  if (at > t) return null; /* made after the start: not a prematch prediction */
  if (t < now - 2 * DAY || t > now + 8 * DAY) return null;
  const proj = num(x.proj);
  return { id, mk, t, line, edge: Math.round(edge * 100) / 100, need: Math.round(need * 1000) / 1000, thr: Math.round(thr * 1000) / 1000, base: Math.round(base * 1000) / 1000,
    proj: Number.isFinite(proj) ? Math.round(proj * 10) / 10 : null, side: edge > 0 ? "OVER" : "UNDER", play: x.play === true, use: x.use !== false,
    lg: String(x.lg || "").slice(0, 80), lk, espnId, hid,
    mode: ["normal", "hard", "strong"].includes(x.mode) ? x.mode : "", mv: String(x.mv || "").slice(0, 80), src: x.src === "shadow" ? "shadow" : String(x.src || "").slice(0, 12), at, fin: cleanFinal(x.fin) };
}
export async function learnPost(request, env, now) {
  now = now || Date.now();
  let body = null; try { body = await request.json(); } catch (_e) {}
  const raw = Array.isArray(body && body.rows) ? body.rows.slice(0, 400) : null;
  if (!raw) return { status: 400, body: { ok: false, error: "rows_array_required" } };
  const byDay = new Map(); let bad = 0;
  raw.forEach((x) => { const r = cleanLearnRow(x, now); if (!r) { bad++; return; } const d = dayOf(r.t); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(r); });
  let added = 0, updated = 0;
  for (const [d, rows] of byDay) {
    await update(env, key(d), { rows: {} }, (doc) => {
      doc.rows = doc.rows || {}; let n = 0;
      rows.forEach((r) => {
        const k = r.id + "|" + r.mk, ex = doc.rows[k];
        if (!ex) { doc.rows[k] = Object.assign({ status: "pending", actual: null, settled: 0 }, r); added++; n++; }
        else if (ex.status === "pending" && r.at >= ex.at && r.at <= r.t) { doc.rows[k] = Object.assign({ status: "pending", actual: null, settled: 0 }, r); updated++; n++; } /* the latest prematch prediction counts */
      });
      return n ? doc : false;
    });
  }
  return { status: 200, body: { ok: true, added, updated, refused: bad } };
}

/* GET /af/predictions: every saved prediction of a match that has not started (NO PLAY included), today to 3 days ahead */
export async function savedPredictions(env, now) {
  now = now || Date.now();
  const docs = await Promise.all([0, 1, 2, 3].map((i) => getJson(env, key(dayOf(now + i * DAY)), null))), rows = [];
  docs.forEach((d) => Object.values(d.value && d.value.rows || {}).forEach((r) => { if (r.fin && Number(r.t) > now) rows.push({ id: r.id, mk: r.mk, t: r.t, line: r.line, edge: r.edge, need: r.need, thr: r.thr, proj: r.proj, mode: r.mode, mv: r.mv, lk: r.lk, src: r.src, at: r.at, fin: r.fin }); }));
  return { ok: true, at: now, n: rows.length, rows };
}

/* settle pending rows of the last LEARN_SETTLE_DAYS days (same finals and the same verdict as the tracked picks) */
export async function settleLearn(env, now) {
  now = now || Date.now();
  const out = { checked: 0, settled: 0, void: 0, waiting: 0 }, finalOf = finalsLookup(env);
  for (let i = 0; i < LEARN_SETTLE_DAYS; i++) {
    const d = dayOf(now - i * DAY), doc = (await getJson(env, key(d), null)).value;
    const pend = Object.entries(doc && doc.rows || {}).filter(([, r]) => r.status === "pending" && Number(r.t) < now - LEARN_SETTLE_AFTER_MS);
    if (!pend.length) continue;
    const got = new Map();
    for (const [k, r] of pend) {
      out.checked++;
      const v = verdict({ marketKey: r.mk, side: r.side, line: r.line, hid: r.hid }, await finalOf(r.lk, r.espnId));
      if (v) got.set(k, v); else { out.waiting++; if (now - Number(r.t) > LEARN_VOID_AFTER_MS) got.set(k, { status: "void", actual: null, why: "no ESPN final within 7 days" }); }
    }
    if (!got.size) continue;
    await update(env, key(d), { rows: {} }, (cur) => {
      let n = 0;
      got.forEach((v, k) => { const r = cur.rows && cur.rows[k]; if (!r || r.status !== "pending") return; r.status = v.status; r.actual = v.actual; r.settled = now; if (v.why) r.why = v.why; n++; if (v.status === "void") out.void++; else out.settled++; });
      return n ? cur : false;
    });
  }
  return out;
}

/* ---------- the tuner (pure: rows in, decision out) ---------- */
const qualifies = (r, c) => Math.abs(r.edge) >= c * (r.need / r.thr) - 1e-9;
const WIN_SCORE = (1 - LEARN_RULES.minWinRate) / LEARN_RULES.minWinRate;
/* the score of the rows that a minimum edge c would have played (0 = exactly minWinRate) */
export function scoreAt(rows, c) {
  let k = 0, w = 0, u = 0;
  rows.forEach((r) => { if (!qualifies(r, c)) return; k++; if (r.status === "win") { w++; u += WIN_SCORE; } else u -= 1; });
  return { k, w, u: Math.round(u * 100) / 100 };
}
/* paired per-row gain of value b over value a on the same rows (points), and its one-sided p (normal approximation) */
const rowRet = (r, c) => (!qualifies(r, c) ? 0 : r.status === "win" ? WIN_SCORE : -1);
export function pairedGain(rows, b, a) {
  const d = rows.map((r) => rowRet(r, b) - rowRet(r, a)), n = d.length;
  if (!n) return { n: 0, mean: 0, p: 1 };
  const m = d.reduce((x, y) => x + y, 0) / n, v = n > 1 ? d.reduce((x, y) => x + (y - m) * (y - m), 0) / (n - 1) : 0, se = Math.sqrt(v / n);
  const z = se > 0 ? m / se : (m > 0 ? Infinity : 0), p = 0.5 * erfc(z / Math.SQRT2);
  return { n, mean: Math.round(m * 10000) / 10000, p: Math.round(p * 10000) / 10000 };
}
function erfc(x) { const t = 1 / (1 + 0.5 * Math.abs(x)), y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? y : 2 - y; }
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
/* one league + market: returns {state, log|null, n} */
export function tuneOne(rows, prev, now, R) {
  R = R || LEARN_RULES;
  const set = rows.filter((r) => r.use !== false && (r.status === "win" || r.status === "loss")).sort((a, b) => a.t - b.t);
  const n = set.length, plays = set.filter((r) => r.play).length;
  const base = median(set.slice(-20).map((r) => r.base)), lo = Math.max(0.5, 0.5 * base) + 1e-6, hi = 3 * base - 1e-6;
  const clamp = (v) => Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;
  const cur = prev && Number.isFinite(prev.v) ? prev.v : clamp(median(set.slice(-20).map((r) => r.thr)));
  const state = Object.assign({}, prev || {}, { v: cur, n, plays, noPlays: n - plays, checkedAt: now });
  if (n < R.minRows) return { state: Object.assign(state, { status: "waiting " + n + "/" + R.minRows }), log: null, n };
  /* auto-rollback: the batch after the last change */
  if (prev && Number.isFinite(prev.prev) && prev.changedAt && !prev.rolledBack) {
    const after = set.filter((r) => r.t > prev.changedAt), nw = scoreAt(after, cur), old = scoreAt(after, prev.prev);
    if (nw.k >= R.rollbackAfter) {
      if (nw.u < 0 && nw.u < old.u) {
        return { state: Object.assign(state, { v: prev.prev, prev: cur, changedAt: now, rolledBack: true, status: "rolled back" }), n,
          log: { action: "rollback", from: cur, to: prev.prev, reason: `next ${nw.k} plays at ${cur}: ${nw.w}W ${nw.k - nw.w}L (${nw.u} points); ${prev.prev} would have made ${old.u} points on the same games` } };
      }
      state.prev = undefined; state.changedAt = undefined; /* the change held: it becomes the new baseline */
    } else return { state: Object.assign(state, { status: "checking the last change (" + nw.k + "/" + R.rollbackAfter + " plays)" }), log: null, n };
  }
  const cut = Math.floor(n * R.trainShare), train = set.slice(0, cut), test = set.slice(cut);
  /* every value on the grid across the sane range (the current value is the incumbent, never a candidate) */
  const cands = [];
  for (let c = Math.ceil(lo / R.grid) * R.grid; c <= hi + 1e-9; c += R.grid) cands.push(Math.round(c * 100) / 100);
  let best = cur, bestU = scoreAt(train, cur);
  /* ties go to the value nearest the current one (the smallest change that explains the games) */
  cands.forEach((c) => { if (Math.abs(c - cur) < 1e-9) return; const u = scoreAt(train, c); if (u.k < R.minTrainPlays) return;
    if (u.u > bestU.u + 1e-9 || (best !== cur && Math.abs(u.u - bestU.u) <= 1e-9 && Math.abs(c - cur) < Math.abs(best - cur))) { best = c; bestU = u; } });
  state.searched = cands.length;
  if (best === cur) return { state: Object.assign(state, { status: "kept (none of " + cands.length + " values beat " + cur + " on the older 70%)" }), log: null, n };
  const tb = scoreAt(test, best), tc = scoreAt(test, cur), g = pairedGain(test, best, cur);
  if (tb.k < R.minTestPlays || !(tb.u > tc.u)) return { state: Object.assign(state, { status: "kept (" + best + " did not beat " + cur + " on the newest 30%)" }), log: null, n };
  if (!(g.mean >= R.minGain) || !(g.p <= R.alpha)) return { state: Object.assign(state, { status: "kept (" + best + " beat " + cur + " on the newest 30% by " + g.mean + " points a row, p=" + g.p + ": not proven; needs >= " + R.minGain + " and p <= " + R.alpha + ")" }), log: null, n };
  return { state: Object.assign(state, { v: best, prev: cur, changedAt: now, rolledBack: false, status: best > cur ? "raised" : "lowered" }), n,
    log: { action: best > cur ? "raised" : "lowered", from: cur, to: best, reason: `${n} settled rows (${n - plays} NO PLAY), ${cands.length} values tried. Older 70%: ${bestU.u} points at ${best} vs ${scoreAt(train, cur).u} at ${cur}. Newest 30%: ${tb.u} vs ${tc.u} (gain ${g.mean} a row, p=${g.p})` } };
}
/* the nightly pass over the last windowDays of rows; also deletes rows older than keepDays */
export async function tuneThresholds(env, now) {
  now = now || Date.now(); const R = LEARN_RULES;
  const all = [];
  for (let i = 0; i <= R.windowDays; i++) { const doc = (await getJson(env, key(dayOf(now - i * DAY)), null)).value; Object.values(doc && doc.rows || {}).forEach((r) => all.push(r)); }
  const latest = all.slice().sort((a, b) => b.at - a.at)[0], mv = latest ? latest.mv : "";
  const groups = new Map();
  all.filter((r) => r.mv === mv && r.lg && MARKET_IDS[r.mk]).forEach((r) => { const g = r.lg + "|" + MARKET_IDS[r.mk]; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  const old = (await getJson(env, "learn/thresholds.json", null)).value || {};
  const keep = old.modelVersion === mv ? old : { leagues: {}, changelog: (old.changelog || []).concat(mv && old.modelVersion ? [{ at: now, league: "all", market: "", from: old.modelVersion, to: mv, action: "reset", reason: "new model version: thresholds start again from the page's own values" }] : []) };
  const leagues = {}, counts = {}, log = (keep.changelog || []).slice();
  for (const [g, rows] of groups) {
    const [lk, mk] = g.split("|"), prev = keep.leagues && keep.leagues[lk] && keep.leagues[lk][mk];
    const res = tuneOne(rows, prev, now, R);
    (counts[lk] = counts[lk] || {})[mk] = { n: res.n, plays: res.state.plays, noPlays: res.state.noPlays, status: res.state.status };
    if (res.n >= R.minRows || prev) (leagues[lk] = leagues[lk] || {})[mk] = res.state;
    if (res.log) log.unshift(Object.assign({ at: now, league: lk }, { market: mk }, res.log));
  }
  /* rows older than keepDays: deleted (owner: "At most 120 days is ok and it should be deleted") */
  let deleted = 0;
  try { const ks = await list(env, "learn/"); for (const k of ks) { const m = /^learn\/(\d{4}-\d{2}-\d{2})\.json$/.exec(k); if (m && Date.parse(m[1] + "T00:00:00Z") < now - R.keepDays * DAY) { await del(env, k); deleted++; } } } catch (_e) {}
  const doc = { ok: true, modelVersion: mv, at: now, leagues, counts, changelog: log.slice(0, 100), rows: all.length, deleted };
  await putJson(env, "learn/thresholds.json", doc);
  return { groups: groups.size, changes: log.length - (keep.changelog || []).length, rows: all.length, deleted };
}
export async function thresholdsGet(env) {
  const d = (await getJson(env, "learn/thresholds.json", null)).value;
  if (!d || !d.modelVersion) return { ok: false, error: "not_ready", message: "The learner has not run yet: rows are still being collected (120+ settled rows per league and market are needed).", rules: LEARN_RULES };
  const th = {}; Object.entries(d.leagues || {}).forEach(([lk, ms]) => { Object.entries(ms).forEach(([mk, s]) => { if (Number.isFinite(s.v) && s.n >= LEARN_RULES.minRows) (th[lk] = th[lk] || {})[mk] = { v: s.v, n: s.n, status: s.status }; }); });
  return { ok: true, modelVersion: d.modelVersion, dataVersion: "any", at: d.at, thresholds: { leagues: th }, changelog: d.changelog || [], counts: d.counts || {}, rules: LEARN_RULES };
}

/* LEAGUE-TRUST-V1: every hour, each league's record over the last 60 days of settled learner rows (worker/league-trust.js).
   A row counts as a play when its edge reached the edge it needed when it was made: the engine's own verdict, not the
   page's, so a paused league's predictions (sent while its picks are held back) keep counting toward its comeback. */
export async function leagueTrustPass(env, now) {
  now = now || Date.now();
  const rows = [];
  for (let i = 0; i <= LEAGUE_TRUST_RULES.WINDOW_DAYS; i++) {
    const doc = (await getJson(env, key(dayOf(now - i * DAY)), null)).value;
    Object.values(doc && doc.rows || {}).forEach((r) => { if (r.use === false || (r.status !== "win" && r.status !== "loss")) return;
      rows.push({ lg: r.lg, t: r.t, win: r.status === "win", play: Math.abs(Number(r.edge)) >= Number(r.need) - 1e-9 }); });
  }
  const prev = (await getJson(env, "learn/league-trust.json", null)).value;
  const next = evaluateLeagues(rows, prev, now);
  await putJson(env, "learn/league-trust.json", next);
  return { rows: rows.length, counts: next.counts, changes: next.log.length - ((prev && prev.log) || []).length };
}
export async function leagueTrustGet(env) {
  const d = (await getJson(env, "learn/league-trust.json", null)).value;
  return d ? Object.assign({ ok: true }, d) : { ok: true, at: 0, leagues: {}, log: [], counts: {}, rules: LEAGUE_TRUST_RULES, note: "first check runs within the hour" };
}
