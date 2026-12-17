/* The finals archive: one R2 object per UTC day (tt/v3/finals/<YYYY-MM-DD>.json), keyed by match id.
   Each entry keeps both sources' rows, the reconciled row, the agreement verdict and two knowledge times:
   seenAt (first ingested) and finalAt (first ingested as a valid final). Backtests replay by finalAt,
   so nothing learned later can leak into an earlier prediction. Rows are never deleted; a corrected
   score replaces the reconciled row and is recorded in `history`. */
import { getJson, update, list } from "./store.js";
import { reconcile } from "../engine/tt-data.js";

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const dayKey = (d) => "finals/" + d + ".json";
const emptyDay = (d) => ({ v: 1, date: d, rows: {}, fetch: {} });
const sig = (r) => r ? [r.st, r.ok ? 1 : 0, (r.games || []).map((g) => g.join("-")).join(",")].join("|") : "";

/* Merge rows from one source into a day object (pure). Returns counts. */
export function mergeRows(day, src, rows, now) {
  const c = { added: 0, changed: 0, same: 0, conflicts: 0 };
  for (const r of rows) {
    if (!r || !r.id || !(r.t > 0)) continue;
    const e = day.rows[r.id] || { seenAt: now, sources: {} }; const isNew = !day.rows[r.id];
    const before = sig(e.best);
    e.sources[src] = r;
    const rec = reconcile(e.sources.sporty || null, e.sources.gismo || null);
    e.best = rec.row; e.agreement = rec.agreement; e.detail = rec.detail || null;
    if (e.best && e.best.ok && !e.finalAt) e.finalAt = now;
    const after = sig(e.best);
    if (before && before !== after) { (e.history = e.history || []).push({ at: now, from: before, to: after, src }); c.changed++; } else if (!isNew) c.same++;
    if (isNew) c.added++; if (rec.agreement === "conflict") c.conflicts++;
    day.rows[r.id] = e;
  }
  return c;
}
/* Write a batch of rows into their day files. */
export async function ingest(env, src, rows, fetchInfo) {
  const byDay = new Map(); rows.forEach((r) => { if (r && r.t > 0) { const d = dayOf(r.t); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(r); } });
  const out = {}; const now = Date.now();
  for (const [d, rs] of byDay) {
    let counts = null;
    await update(env, dayKey(d), () => emptyDay(d), (day) => { counts = mergeRows(day, src, rs, now); if (fetchInfo && fetchInfo[d]) day.fetch[src] = fetchInfo[d]; return day; });
    out[d] = counts;
  }
  if (fetchInfo) for (const d of Object.keys(fetchInfo)) if (!byDay.has(d)) await update(env, dayKey(d), () => emptyDay(d), (day) => { day.fetch[src] = fetchInfo[d]; return day; });
  return out;
}
export async function loadDay(env, d) { return (await getJson(env, dayKey(d), null)).value; }
export async function listDays(env) { return (await list(env, "finals/")).map((k) => k.slice(7, 17)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort(); }

/* Coverage of one day per league: how many finals, how many valid, which sources, agreement. */
export function dayCoverage(day) {
  const by = {};
  Object.values(day.rows || {}).forEach((e) => {
    const r = e.best; if (!r) return; const L = by[r.league] = by[r.league] || { rows: 0, valid: 0, both: 0, single: 0, conflict: 0, retired: 0, walkover: 0, cancelled: 0, invalid: {}, bestOf: {} };
    L.rows++; if (r.ok) { L.valid++; L.bestOf[r.bestOf] = (L.bestOf[r.bestOf] || 0) + 1; }
    else if (r.st === "ended") L.invalid[r.reason] = (L.invalid[r.reason] || 0) + 1;
    if (r.st === "retired") L.retired++; if (r.st === "walkover") L.walkover++; if (r.st === "cancelled") L.cancelled++;
    L[e.agreement === "both" ? "both" : e.agreement === "conflict" ? "conflict" : "single"]++;
  });
  return { date: day.date, fetch: day.fetch, leagues: by };
}

/* A league's usual format, accepted only when one best-of covers >= 99.5 % of >= 200 valid finals. */
export function leagueFormatProfile(coverages, league) {
  const counts = {}; let n = 0;
  coverages.forEach((c) => { const L = c.leagues[league]; if (!L) return; Object.entries(L.bestOf).forEach(([bo, k]) => { counts[bo] = (counts[bo] || 0) + k; n += k; }); });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!top || n < 200 || top[1] / n < 0.995) return { bestOf: null, n, counts };
  return { bestOf: Number(top[0]), n, share: top[1] / n, counts };
}
