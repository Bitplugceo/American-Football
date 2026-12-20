/* TT-LEARN-V1 (owner orders 19 Dec 2026: "settled no-play games with lines count toward learner requirements" and
   "learners fully automatic ... with a change log"). The table tennis learner, run by this worker on its own:

     POST /tt/learn {rows:[...]}   the page (your runs, Auto Parlay and the hourly whole-slate run) sends one row per
                                   match and market it predicted on a real SportyBet line, NO PLAY rows included.
     cron, every 10 min (:05 :15 ...)  settles those rows from the same finals the tracked picks use (stored Setka
                                   finals, Sportradar for Liga Pro / Elite; never SportyBet).
     cron, 02:25 UTC daily         re-checks each league + best-of + market minimum edge (the "threshold"):
                                     - needs 50+ settled rows with a line (wins and losses, NO PLAY rows included)
                                     - candidates are the current value and ±0.25 / ±0.5 (never more per change)
                                     - fitted on the older 70 %, kept only if it also beats the current value on the
                                       newest 30 % (out of sample); otherwise nothing changes
                                     - after a change, the next 20+ qualifying rows are checked: if the new value lost
                                       money and did worse than the old one would have, it is rolled back
                                     - every change and rollback is written to the change log the learner page shows.
     GET  /tt/thresholds           {ok, modelVersion, dataVersion:"any", thresholds:{leagues:{"<league>|bo<n>":{"238":{v},...}}},
                                    changelog, rules, counts}  (the page keeps its own value when there is none)
   Rows are kept 120 days, then deleted. Rows only count for the model version that made them. */
import { getJson, putJson, update, list, del } from "./store.js";
import { findStoredFinal } from "./legacy.js";
import { verdict, finalFromSporty, finalFromGismo } from "./picks.js";
import { evaluateLeagues, LEAGUE_TRUST_RULES } from "./league-trust.js"; /* LEAGUE-TRUST-V1 */

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
export const LEARN_RULES = Object.freeze({ minRows: 50, maxStep: 0.5, steps: [-0.5, -0.25, 0, 0.25, 0.5], trainShare: 0.7, minTrainPlays: 15, minTestPlays: 8, rollbackAfter: 20, windowDays: 60, keepDays: 120, defaultOdds: 1.80 }); /* LEARN-NOPRICE-V1: a row with a line but no price counts at 1.80, as in every engine */
export const LEARN_SETTLE_AFTER_MS = 20 * 60e3, LEARN_SETTLE_DAYS = 3, LEARN_MAX_GISMO = 15;
const key = (d) => "learn/" + d + ".json";
const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/* the parts of a page row the learner needs; null if it is not a usable row */
export function cleanLearnRow(x, now) {
  if (!x || typeof x !== "object") return null;
  const id = String(x.id || ""), mk = String(x.mk || ""), t = num(x.t), line = num(x.line), edge = num(x.edge), need = num(x.need), thr = num(x.thr), base = num(x.base), at = num(x.at) || now;
  if (!/^sr:match:[\w|+=-]{1,80}$/.test(id) || !["ft", "h1"].includes(mk) || !(t > 0) || !Number.isFinite(line) || !Number.isFinite(edge)) return null;
  if (!(need > 0) || !(thr > 0) || !(base > 0)) return null;
  if (at > t) return null; /* made after the start: not a prematch prediction */
  if (t < now - 2 * DAY || t > now + 3 * DAY) return null;
  const bo = num(x.bo), price = num(x.price), proj = num(x.proj);
  return { id, mk, t, line, edge: Math.round(edge * 100) / 100, need: Math.round(need * 1000) / 1000, thr: Math.round(thr * 1000) / 1000, base: Math.round(base * 1000) / 1000,
    proj: Number.isFinite(proj) ? Math.round(proj * 10) / 10 : null, side: edge > 0 ? "OVER" : "UNDER", play: x.play === true, use: x.use !== false,
    price: price > 1 && price < 20 ? price : null, lg: String(x.lg || "").slice(0, 80), bo: [3, 5, 7].includes(bo) ? bo : null,
    mode: ["normal", "hard", "strong"].includes(x.mode) ? x.mode : "", mv: String(x.mv || "").slice(0, 80), src: x.src === "shadow" ? "shadow" : String(x.src || "").slice(0, 12), at };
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

async function gismoMatch(id, fetchImpl) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await (fetchImpl || fetch)(GISMO + "match_info/" + id, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: ctl.signal });
    if (!r.ok) return null; const j = await r.json(); return j && j.doc && j.doc[0] && j.doc[0].data && j.doc[0].data.match || null;
  } catch (_e) { return null; } finally { clearTimeout(t); }
}
/* settle pending rows of the last LEARN_SETTLE_DAYS days (same finals and the same verdict as the tracked picks) */
export async function settleLearn(env, now, fetchImpl) {
  now = now || Date.now();
  const out = { checked: 0, settled: 0, void: 0, gismo: 0, waiting: 0 };
  for (let i = 0; i < LEARN_SETTLE_DAYS; i++) {
    const d = dayOf(now - i * DAY), doc = (await getJson(env, key(d), null)).value;
    const pend = Object.entries(doc && doc.rows || {}).filter(([, r]) => r.status === "pending" && Number(r.t) < now - LEARN_SETTLE_AFTER_MS);
    if (!pend.length) continue;
    const got = new Map(), memo = new Map();
    for (const [k, r] of pend) {
      out.checked++;
      let f = memo.get(r.id);
      if (f === undefined) {
        const m = /^sr:match:(\d+)$/.exec(r.id);
        if (m) { if (out.gismo >= LEARN_MAX_GISMO) { out.waiting++; continue; } out.gismo++; f = finalFromGismo(await gismoMatch(m[1], fetchImpl)); }
        else f = finalFromSporty(await findStoredFinal(env, r.id, r.t));
        memo.set(r.id, f);
      }
      const v = verdict({ marketKey: r.mk, side: r.side, line: r.line, bo: r.bo }, f);
      if (v) got.set(k, v); else { out.waiting++; if (now - Number(r.t) > 2 * DAY) got.set(k, { status: "void", actual: null, why: "no valid final within 2 days" }); }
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
/* profit in stakes of the rows that a minimum edge c would have played */
export function unitsAt(rows, c, dflt) {
  let k = 0, w = 0, u = 0;
  rows.forEach((r) => { if (!qualifies(r, c)) return; k++; if (r.status === "win") { w++; u += (r.price || dflt || LEARN_RULES.defaultOdds) - 1; } else u -= 1; });
  return { k, w, u: Math.round(u * 100) / 100 };
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
/* one league + best-of + market: returns {state, log|null, n} */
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
    const after = set.filter((r) => r.t > prev.changedAt), nw = unitsAt(after, cur), old = unitsAt(after, prev.prev);
    if (nw.k >= R.rollbackAfter) {
      if (nw.u < 0 && nw.u < old.u) {
        return { state: Object.assign(state, { v: prev.prev, prev: cur, changedAt: now, rolledBack: true, status: "rolled back" }), n,
          log: { action: "rollback", from: cur, to: prev.prev, reason: `next ${nw.k} plays at ${cur}: ${nw.w}W ${nw.k - nw.w}L (${nw.u} units); ${prev.prev} would have made ${old.u} units on the same games` } };
      }
      state.prev = undefined; state.changedAt = undefined; /* the change held: it becomes the new baseline */
    } else return { state: Object.assign(state, { status: "checking the last change (" + nw.k + "/" + R.rollbackAfter + " plays)" }), log: null, n };
  }
  const cut = Math.floor(n * R.trainShare), train = set.slice(0, cut), test = set.slice(cut);
  const cands = [...new Set(R.steps.map((s) => clamp(cur + s)))];
  let best = cur, bestU = unitsAt(train, cur);
  cands.forEach((c) => { const u = unitsAt(train, c); if (u.k >= R.minTrainPlays && u.u > bestU.u + 1e-9) { best = c; bestU = u; } });
  if (best === cur) return { state: Object.assign(state, { status: "kept (nothing beat " + cur + " on the older 70%)" }), log: null, n };
  const tb = unitsAt(test, best), tc = unitsAt(test, cur);
  if (tb.k < R.minTestPlays || !(tb.u > tc.u)) return { state: Object.assign(state, { status: "kept (" + best + " did not beat " + cur + " on the newest 30%)" }), log: null, n };
  return { state: Object.assign(state, { v: best, prev: cur, changedAt: now, rolledBack: false, status: best > cur ? "raised" : "lowered" }), n,
    log: { action: best > cur ? "raised" : "lowered", from: cur, to: best, reason: `${n} settled rows (${n - plays} NO PLAY). Older 70%: ${bestU.u} units at ${best} vs ${unitsAt(train, cur).u} at ${cur}. Newest 30%: ${tb.u} vs ${tc.u}` } };
}
/* the nightly pass over the last windowDays of rows; also deletes rows older than keepDays */
export async function tuneThresholds(env, now) {
  now = now || Date.now(); const R = LEARN_RULES;
  const all = [];
  for (let i = 0; i <= R.windowDays; i++) { const doc = (await getJson(env, key(dayOf(now - i * DAY)), null)).value; Object.values(doc && doc.rows || {}).forEach((r) => all.push(r)); }
  const latest = all.slice().sort((a, b) => b.at - a.at)[0], mv = latest ? latest.mv : "";
  const groups = new Map();
  all.filter((r) => r.mv === mv && r.bo).forEach((r) => { const g = r.lg + "|bo" + r.bo + "|" + (r.mk === "ft" ? "238" : "247"); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  const old = (await getJson(env, "learn/thresholds.json", null)).value || {};
  const keep = old.modelVersion === mv ? old : { leagues: {}, changelog: (old.changelog || []).concat(mv && old.modelVersion ? [{ at: now, league: "all", market: "", from: old.modelVersion, to: mv, action: "reset", reason: "new model version: thresholds start again from the page's own values" }] : []) };
  const leagues = {}, counts = {}, log = (keep.changelog || []).slice();
  for (const [g, rows] of groups) {
    const [lg, bo, mk] = g.split("|"), lk = lg + "|" + bo, prev = keep.leagues && keep.leagues[lk] && keep.leagues[lk][mk];
    const res = tuneOne(rows, prev, now, R);
    (counts[lk] = counts[lk] || {})[mk] = { n: res.n, plays: res.state.plays, noPlays: res.state.noPlays, status: res.state.status };
    if (res.n >= R.minRows || prev) (leagues[lk] = leagues[lk] || {})[mk] = res.state;
    if (res.log) log.unshift(Object.assign({ at: now, league: lk.replace("|bo", " · best of ") }, { market: mk }, res.log));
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
  if (!d || !d.modelVersion) return { ok: false, error: "not_ready", message: "The learner has not run yet: rows are still being collected (50+ settled rows per league and market are needed).", rules: LEARN_RULES };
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
      rows.push({ lg: r.lg, t: r.t, win: r.status === "win", odds: r.price || LEARN_RULES.defaultOdds, play: Math.abs(Number(r.edge)) >= Number(r.need) - 1e-9 }); });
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
