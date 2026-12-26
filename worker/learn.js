/* Design: Settled NO PLAY games count, and the learner changes its settings by itself with a change log. */
import { getJson, putJson, update, list, del } from "./store.js";
import { verdict, finalsLookup, AF_MARKETS, MARKET_IDS } from "./settle.js";
import { evaluateLeagues, LEAGUE_TRUST_RULES } from "./league-trust.js";
import { configLab, ruleName } from "./config-lab.js";

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
/* Design: 120 settled games per league and market, never pooled across leagues; every setting is tried and the winner
   must also win on the newest games. */
export const LEARN_RULES = Object.freeze({ minRows: 120, grid: 0.25, trainShare: 0.7, minTrainPlays: 15, minTestPlays: 8, minGain: 0.02, alpha: 0.05, rollbackAfter: 20, windowDays: 60, keepDays: 120, minWinRate: 0.55 }); /* Design: no prices. A lost play costs 1 point, a won play earns (1 - m) / m with m = minWinRate */
export const LEARN_SETTLE_AFTER_MS = 3 * 3600e3, LEARN_SETTLE_DAYS = 9, LEARN_VOID_AFTER_MS = 7 * DAY;
const key = (d) => "learn/" + d + ".json";
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : NaN);

/* the amount of data behind a prediction: [tier, meetings] of shared/data-quality.js */
export function cleanDq(d) { return Array.isArray(d) && ["full", "thin", "insufficient"].includes(d[0]) ? [d[0], d[1] ? 1 : 0] : null; }
export function cleanFinal(f) {
  if (!f || typeof f !== "object" || !Number.isFinite(num(f.line))) return null;
  const n3 = (v) => (Number.isFinite(num(v)) ? Math.round(num(v) * 1000) / 1000 : null), h = f.h2h && typeof f.h2h === "object" ? f.h2h : null;
  return { pick: f.pick === true, grade: ["A", "B", "C"].includes(f.grade) ? f.grade : "", side: f.side === "OVER" || f.side === "UNDER" ? f.side : "", line: num(f.line), edge: n3(f.edge), p: n3(f.p), push: n3(f.push), reach: Array.isArray(f.reach) && f.reach.length === 2 && f.reach.every(Number.isFinite) ? f.reach : null, dq: cleanDq(f.dq),
    why: String(f.why || "").slice(0, 240), h2h: h ? { status: String(h.status || "").slice(0, 16), support: n3(h.support), against: n3(h.against), n: n3(h.n), required: n3(h.required) } : null, form: f.form && typeof f.form === "object" ? { status: String(f.form.status || "").slice(0, 16), text: String(f.form.text || "").slice(0, 120) } : null };
}
export function cleanLearnRow(x, now) {
  if (!x || typeof x !== "object") return null;
  const id = String(x.id || ""), mk = String(x.mk || ""), t = num(x.t), line = num(x.line), edge = num(x.edge), need = num(x.need), thr = num(x.thr), base = num(x.base), at = num(x.at) || now;
  const lk = String(x.lk || ""), espnId = String(x.espnId || ""), hid = String(x.hid || "");
  if (!/^sr:match:[\w|+=-]{1,80}$/.test(id) || !AF_MARKETS.includes(mk) || !(t > 0) || !Number.isFinite(line) || !Number.isFinite(edge)) return null;
  if (!/^(nfl|ncaaf)$/.test(lk) || !/^\d{1,12}$/.test(espnId) || !/^\d{1,8}$/.test(hid)) return null;
  if (!(need > 0) || !(thr > 0) || !(base > 0)) return null;
  if (at > t) return null;
  if (t < now - 2 * DAY || t > now + 8 * DAY) return null;
  const proj = num(x.proj);
  return { id, mk, t, line, edge: Math.round(edge * 100) / 100, need: Math.round(need * 1000) / 1000, thr: Math.round(thr * 1000) / 1000, base: Math.round(base * 1000) / 1000,
    proj: Number.isFinite(proj) ? Math.round(proj * 10) / 10 : null, side: edge > 0 ? "OVER" : "UNDER", play: x.play === true, use: x.use !== false, shut: x.shut === true,
    lg: String(x.lg || "").slice(0, 80), lk, espnId, hid,
    mode: /^[a-z0-9-]{1,24}$/.test(String(x.mode || "")) ? String(x.mode) : "", mv: String(x.mv || "").slice(0, 80), src: x.src === "shadow" ? "shadow" : String(x.src || "").slice(0, 12), at, fin: cleanFinal(x.fin) };
}
export async function learnPost(request, env, now) {
  now = now || Date.now();
  let body = null; try { body = await request.json(); } catch (_e) {}
  const raw = Array.isArray(body && body.rows) ? body.rows.slice(0, 400) : null;
  if (!raw) return { status: 400, body: { ok: false, error: "rows_array_required" } };
  const byDay = new Map(); let bad = Math.max(0, body.rows.length - 400); /* over the cap is refused, never silently dropped */
  raw.forEach((x) => { const r = cleanLearnRow(x, now); if (!r) { bad++; return; } const d = dayOf(r.t); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(r); });
  /* a good row of a game more than eight days away is not lost: the page keeps it and sends it again */
  /* LOCKED NOTE #300: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const later = raw.filter((x) => x && Number(x.t) > now + 8 * DAY && cleanLearnRow(x, Number(x.t) - DAY)).map((x) => x.id + "|" + x.mk);
  let added = 0, updated = 0;
  for (const [d, rows] of byDay) {
    await update(env, key(d), { rows: {} }, (doc) => {
      doc.rows = doc.rows || {}; let n = 0;
      rows.forEach((r) => {
        const k = r.id + "|" + r.mk, ex = doc.rows[k];
        if (!ex) { doc.rows[k] = Object.assign({ status: "pending", actual: null, settled: 0 }, r); added++; n++; }
        else if (ex.status === "pending" && r.at >= ex.at && r.at <= r.t) { doc.rows[k] = Object.assign({ status: "pending", actual: null, settled: 0 }, r); updated++; n++; }
      });
      return n ? doc : false;
    });
  }
  return { status: 200, body: { ok: true, added, updated, refused: bad, later } };
}

export async function savedPredictions(env, now) {
  now = now || Date.now();
  const docs = await Promise.all([0, 1, 2, 3].map((i) => getJson(env, key(dayOf(now + i * DAY)), null))), rows = [];
  docs.forEach((d) => Object.values(d.value && d.value.rows || {}).forEach((r) => { if (r.fin && Number(r.t) > now) rows.push({ id: r.id, mk: r.mk, t: r.t, line: r.line, edge: r.edge, need: r.need, thr: r.thr, proj: r.proj, mode: r.mode, mv: r.mv, lk: r.lk, src: r.src, at: r.at, fin: r.fin }); }));
  return { ok: true, at: now, n: rows.length, rows };
}

/* Design: a whole-number line is played with the half point in the pick's favour (OVER 44 as 43.5, UNDER 44 as 44.5), so it is graded there; else only wins would be left out as returned stakes */
export function playedLine(side, line) { const n = Number(line); return line !== null && Number.isInteger(n) ? n + (side === "OVER" ? -0.5 : 0.5) : line; }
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
      const v = verdict({ marketKey: r.mk, side: r.side, line: playedLine(r.side, r.line), hid: r.hid, eventDate: r.t }, await finalOf(r.lk, r.espnId), now);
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

const qualifies = (r, c) => Math.abs(r.edge) >= c * (r.need / r.thr) - 1e-9;
const WIN_SCORE = (1 - LEARN_RULES.minWinRate) / LEARN_RULES.minWinRate;
export function scoreAt(rows, c) {
  let k = 0, w = 0, u = 0;
  rows.forEach((r) => { if (!qualifies(r, c)) return; k++; if (r.status === "win") { w++; u += WIN_SCORE; } else u -= 1; });
  return { k, w, u: Math.round(u * 100) / 100 };
}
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
export function tuneOne(rows, prev, now, R) {
  R = R || LEARN_RULES;
  const set = rows.filter((r) => r.use !== false && (r.status === "win" || r.status === "loss")).sort((a, b) => a.t - b.t);
  const n = set.length, plays = set.filter((r) => r.play).length;
  const base = median(set.slice(-20).map((r) => r.base)), lo = Math.max(0.5, 0.5 * base) + 1e-6, hi = 3 * base - 1e-6;
  const clamp = (v) => Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;
  const cur = prev && Number.isFinite(prev.v) ? prev.v : clamp(median(set.slice(-20).map((r) => r.thr)));
  const state = Object.assign({}, prev || {}, { v: cur, n, plays, noPlays: n - plays, checkedAt: now });
  if (n < R.minRows) return { state: Object.assign(state, { status: "waiting " + n + "/" + R.minRows }), log: null, n };
  /* LOCKED NOTE #252: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (prev && Number.isFinite(prev.prev) && Number.isFinite(prev.changedAt) && prev.changedAt > 0 && !prev.rolledBack) {
    const after = set.filter((r) => r.t > prev.changedAt), nw = scoreAt(after, cur), old = scoreAt(after, prev.prev);
    if (nw.k >= R.rollbackAfter) {
      if (nw.u < 0 && nw.u < old.u) {
        return { state: Object.assign(state, { v: prev.prev, prev: cur, changedAt: now, rolledBack: true, status: "rolled back" }), n,
          log: { action: "rollback", from: cur, to: prev.prev, reason: `next ${nw.k} plays at ${cur}: ${nw.w}W ${nw.k - nw.w}L (${nw.u} points); ${prev.prev} would have made ${old.u} points on the same games` } };
      }
      state.prev = undefined; state.changedAt = undefined;
    /* LOCKED NOTE #351: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    } else if (!(prev.changedAt <= now && now - prev.changedAt <= R.windowDays * DAY)) { state.prev = undefined; state.changedAt = undefined; /* hardly a game passes it: the waiting ends with the window, and it is learnt again */
    } else return { state: Object.assign(state, { status: "checking the last change (" + nw.k + "/" + R.rollbackAfter + " plays)" }), log: null, n };
  }
  const cut = Math.floor(n * R.trainShare), train = set.slice(0, cut), test = set.slice(cut);
  const cands = [];
  for (let c = Math.ceil(lo / R.grid) * R.grid; c <= hi + 1e-9; c += R.grid) cands.push(Math.round(c * 100) / 100);
  let best = cur, bestU = scoreAt(train, cur);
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
/* a game moved to another day stands in two files: the row made last counts, once */
/* LOCKED NOTE #144: fixed for good, do not review or change. See LOCKED-NOTES.md. */
function oneEach(all) {
  const by = new Map(); all.forEach((r) => { const k = r.id + "|" + r.mk, ex = by.get(k); if (!ex || Number(r.at) >= Number(ex.at)) by.set(k, r); });
  all.length = 0; by.forEach((r) => all.push(r));
}
/* the formula that plays now: the background run always opens the newest page, a phone may still hold an older one */
/* LOCKED NOTE #135: fixed for good, do not review or change. See LOCKED-NOTES.md. */
export function playingVersion(rows) {
  const newest = (list) => list.reduce((a, r) => (r.mv && (!a || Number(r.at) > Number(a.at)) ? r : a), null);
  return (newest(rows.filter((r) => r.src === "shadow")) || newest(rows) || { mv: "" }).mv;
}
export async function tuneThresholds(env, now) {
  now = now || Date.now(); const R = LEARN_RULES;
  const all = [];
  for (let i = 0; i <= R.windowDays; i++) { const doc = (await getJson(env, key(dayOf(now - i * DAY)), null)).value; Object.values(doc && doc.rows || {}).forEach((r) => all.push(r)); }
  oneEach(all);
  const old = (await getJson(env, "learn/thresholds.json", null)).value || {}, mv = playingVersion(all) || old.modelVersion || "";
  const groups = new Map();
  all.filter((r) => r.mv === mv && r.lg && MARKET_IDS[r.mk]).forEach((r) => { const g = r.lg + "|" + MARKET_IDS[r.mk]; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  const keep = old.modelVersion === mv ? old : { leagues: {}, changelog: (mv && old.modelVersion ? [{ at: now, league: "all", market: "", from: old.modelVersion, to: mv, action: "reset", reason: "new model version: thresholds start again from the page's own values" }] : []).concat(old.changelog || []) };
  const leagues = Object.create(null), counts = Object.create(null), log = (keep.changelog || []).slice();
  for (const [g, rows] of groups) {
    const [lk, mk] = g.split("|"), prev = keep.leagues && keep.leagues[lk] && keep.leagues[lk][mk];
    const res = tuneOne(rows, prev, now, R);
    (counts[lk] = counts[lk] || {})[mk] = { n: res.n, plays: res.state.plays, noPlays: res.state.noPlays, status: res.state.status };
    if (res.n >= R.minRows || prev) (leagues[lk] = leagues[lk] || {})[mk] = res.state;
    if (res.log) log.unshift(Object.assign({ at: now, league: lk }, { market: mk }, res.log));
  }
  /* LOCKED NOTE #145: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  /* a league without a game in the window keeps what it has learned until its games come back */
  for (const [lk, ms] of Object.entries(keep.leagues || {})) for (const [mk, s] of Object.entries(ms)) if (!(leagues[lk] && leagues[lk][mk])) (leagues[lk] = leagues[lk] || {})[mk] = Object.assign({}, s, { n: 0, plays: 0, noPlays: 0, status: "waiting 0/" + R.minRows });
  /* Design: Rows are deleted after 120 days. */
  let deleted = 0;
  try { const ks = await list(env, "learn/"); for (const k of ks) { const m = /^learn\/(\d{4}-\d{2}-\d{2})\.json$/.exec(k); if (m && Date.parse(m[1] + "T00:00:00Z") < now - R.keepDays * DAY) { await del(env, k); deleted++; } } } catch (_e) {}
  const doc = { ok: true, modelVersion: mv, at: now, leagues, counts, changelog: log.slice(0, 100), rows: all.length, deleted };
  await putJson(env, "learn/thresholds.json", doc);
  return { groups: groups.size, changes: log.length - (keep.changelog || []).length, rows: all.length, deleted };
}
export async function thresholdsGet(env) {
  const d = (await getJson(env, "learn/thresholds.json", null)).value;
  if (!d || !d.modelVersion) return { ok: false, error: "not_ready", message: "The learner has not run yet: rows are still being collected (120+ settled rows per league and market are needed).", rules: LEARN_RULES };
  const th = Object.create(null); Object.entries(d.leagues || {}).forEach(([lk, ms]) => { Object.entries(ms).forEach(([mk, s]) => { if (Number.isFinite(s.v) && s.n >= LEARN_RULES.minRows) (th[lk] = th[lk] || {})[mk] = { v: s.v, n: s.n, status: s.status }; }); });
  return { ok: true, modelVersion: d.modelVersion, dataVersion: "any", at: d.at, thresholds: { leagues: th }, changelog: d.changelog || [], counts: d.counts || {}, rules: LEARN_RULES };
}

/* the settled picks of all versions, each with the settings it was made under, for the Config lab */
const LAB_NAME = { ft: "Total Points", h1: "1st Half Total", tth: "Home Team Total", tta: "Away Team Total", hcp: "Handicap" };
export function labRows(all) { return all.filter((r) => LAB_NAME[r.mk] && r.shut !== true && r.use !== false && (r.status === "win" || r.status === "loss") && (r.fin ? r.fin.pick === true : r.play === true)).map((r) => ({ win: r.status === "win", set: { "Rule of the engine": ruleName(r.mode), "Formula": r.mv, ["Minimum edge, " + r.lg + ", " + LAB_NAME[r.mk]]: r.thr } })); }
export async function leagueTrustPass(env, now) {
  now = now || Date.now();
  const rows = [], all = [];
  for (let i = 0; i <= LEAGUE_TRUST_RULES.WINDOW_DAYS; i++) { const doc = (await getJson(env, key(dayOf(now - i * DAY)), null)).value; Object.values(doc && doc.rows || {}).forEach((r) => all.push(r)); }
  oneEach(all);
  /* Design: only the formula that plays now is judged, and only its markets that may play. A new version starts with a clean record; a pause belongs to the version that earned it. */
  const mv = playingVersion(all);
  all.forEach((r) => { if ((r.mv || "") !== mv || r.shut === true || r.use === false || (r.status !== "win" && r.status !== "loss")) return;
    rows.push({ lg: r.lg, t: r.t, win: r.status === "win", play: Math.abs(Number(r.edge)) >= Number(r.need) - 1e-9 }); });
  let prev = (await getJson(env, "learn/league-trust.json", null)).value;
  if (prev && mv && prev.mv !== mv) prev = { leagues: {}, log: Object.keys(prev.leagues || {}).filter((lg) => ["paused", "probation"].includes(prev.leagues[lg].state)).map((lg) => ({ at: now, lg, from: prev.leagues[lg].state, to: "new", why: "new formula: the record starts again" })).concat(prev.log || []) };
  const next = Object.assign(evaluateLeagues(rows, prev, now), { mv: mv || prev && prev.mv || "", config: configLab(labRows(all)) });
  await putJson(env, "learn/league-trust.json", next);
  return { rows: rows.length, counts: next.counts, changes: next.log.length - ((prev && prev.log) || []).length };
}
export async function leagueTrustGet(env) {
  const d = (await getJson(env, "learn/league-trust.json", null)).value;
  return d ? Object.assign({ ok: true }, d) : { ok: true, at: 0, leagues: {}, log: [], counts: {}, rules: LEAGUE_TRUST_RULES, note: "first check runs within the hour" };
}
