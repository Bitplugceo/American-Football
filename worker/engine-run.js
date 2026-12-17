/* Runs the v3 model inside the worker: incremental rating updates from the archive, predictions for
   fixtures, and the prediction ledger (every prediction is stored with its as-of time and versions). */
import { getJson, putJson, update } from "./store.js";
import { loadDay, dayCoverage, leagueFormatProfile, dayOf } from "./archive.js";
import { RatingUniverse, DEFAULT_PARAMS, MODEL_VERSION, predictMatch, formatFromBestOf, overUnder, fairLine } from "../engine/tt-model.js";
import { engineMatch, resolvePlayer, normName, DATA_VERSION } from "../engine/tt-data.js";

export const slug = (league) => normName(league).replace(/ /g, "-") || "unknown";
const ratingKey = (league) => "ratings/" + slug(league) + ".json";

export async function paramsFor(env, league) {
  const p = (await getJson(env, "params.json", null)).value;
  const fitted = p && p.byLeague && p.byLeague[league];
  return fitted ? Object.assign({}, DEFAULT_PARAMS, fitted, { fitted: true, fittedAt: p.fittedAt || null }) : Object.assign({}, DEFAULT_PARAMS);
}
export async function loadUniverse(env, league) {
  const s = (await getJson(env, ratingKey(league), null)).value;
  if (s && s.model === MODEL_VERSION) return RatingUniverse.fromJSON(s);
  return new RatingUniverse(await paramsFor(env, league), league);
}

/* Queue of days whose rows changed since the last rating pass. */
export async function queueDays(env, days) { if (!days.length) return; await update(env, "ratings/queue.json", { days: {} }, (q) => { days.forEach((d) => (q.days[d] = true)); return q; }); }

/* Learn from every newly finalised match, in order of match time within each batch. Bounded per pass. */
export async function ratingPass(env, opt) {
  const o = Object.assign({ maxMatches: 400 }, opt || {});
  const q = (await getJson(env, "ratings/queue.json", { days: {} })).value, days = Object.keys(q.days || {}).sort();
  if (!days.length) return { processed: 0, days: 0 };
  const done = (await getJson(env, "ratings/done.json", { days: {} })).value; done.days = done.days || {};
  const profiles = (await getJson(env, "profiles.json", { leagues: {} })).value.leagues || {};
  const todo = [], finishedDays = [];
  for (const d of days) {
    const day = await loadDay(env, d); if (!day) { finishedDays.push(d); continue; }
    const seen = new Set(done.days[d] || []);
    Object.values(day.rows).forEach((e) => { if (e.best && !seen.has(e.best.id)) { const m = engineMatch(e.best, profiles[e.best.league] && profiles[e.best.league].bestOf ? (profiles[e.best.league].bestOf + 1) / 2 : null); if (m && (e.best.ok || e.best.partial)) todo.push({ d, m, finalAt: e.finalAt || e.seenAt }); } });
    finishedDays.push(d);
  }
  todo.sort((x, y) => x.m.t - y.m.t || String(x.m.id).localeCompare(String(y.m.id)));
  const batch = todo.slice(0, o.maxMatches), uni = new Map(); let processed = 0, logPred = 0;
  for (const it of batch) {
    if (!uni.has(it.m.league)) uni.set(it.m.league, await loadUniverse(env, it.m.league));
    const u = uni.get(it.m.league);
    try { const r = u.observe(resolvePlayer(it.m.ph, it.m.league, u, true), resolvePlayer(it.m.pa, it.m.league, u, true), it.m.t, it.m.games, it.m.fmt); logPred += r.logPred; processed++; } catch (e) { console.log("rating update failed", it.m.id, String(e && e.message || e)); }
    (done.days[it.d] = done.days[it.d] || []).push(it.m.id);
  }
  for (const [league, u] of uni) { u.prune(Date.now()); await putJson(env, ratingKey(league), u.toJSON()); }
  const cutoff = dayOf(Date.now() - 120 * 864e5); Object.keys(done.days).forEach((d) => { if (d < cutoff) delete done.days[d]; });
  await putJson(env, "ratings/done.json", done);
  if (todo.length <= o.maxMatches) await update(env, "ratings/queue.json", { days: {} }, (qq) => { finishedDays.forEach((d) => delete qq.days[d]); return qq; });
  return { processed, remaining: Math.max(0, todo.length - batch.length), days: days.length, leagues: [...uni.keys()], meanLogPred: processed ? logPred / processed : null };
}

/* League format profiles from the last 14 days of the archive. */
export async function rebuildProfiles(env) {
  const covs = []; for (let i = 0; i < 14; i++) { const day = await loadDay(env, dayOf(Date.now() - i * 864e5)); if (day) covs.push(dayCoverage(day)); }
  const leagues = {}; const names = new Set(); covs.forEach((c) => Object.keys(c.leagues).forEach((l) => names.add(l)));
  names.forEach((l) => { leagues[l] = leagueFormatProfile(covs, l); });
  await putJson(env, "profiles.json", { at: Date.now(), days: covs.length, leagues });
  return { leagues: names.size, days: covs.length };
}

/* ---------------- prediction ---------------- */
const GRADE = ["A", "B", "C", "D"];
function reliability(prior, fx, evidence, keys) {
  const parts = [];
  const sd = Math.sqrt(prior.V); parts.push(["rating_sd", sd < 0.10 ? 0 : sd < 0.15 ? 1 : sd < 0.20 ? 2 : 3, +sd.toFixed(3)]);
  const n = Math.min(prior.n.A, prior.n.B); parts.push(["history", n >= 30 ? 0 : n >= 10 ? 1 : n >= 3 ? 2 : 3, n]);
  const byName = (keys || []).filter((k) => String(k).startsWith("name:")).length;
  parts.push(["identity", byName ? 2 : 0, byName ? "matched by name (" + byName + " of 2 players)" : "competitor ids"]);
  parts.push(["evidence", evidence ? 0 : 3, evidence ? "out-of-sample evidence passed" : "no out-of-sample evidence yet"]);
  const worst = parts.reduce((m, p) => Math.max(m, p[1]), 0);
  return { grade: GRADE[worst], weakest: parts.filter((p) => p[1] === worst).map((p) => p[0]), parts: parts.map(([k, lvl, v]) => ({ k, grade: GRADE[lvl], v })) };
}
const noVig = (a, b) => { const x = 1 / a, y = 1 / b; return a > 1 && b > 1 ? { a: x / (x + y), b: y / (x + y), margin: x + y - 1 } : null; };
function priceTotal(dist, ln) {
  const ou = overUnder(dist, ln.line), nv = ln.over && ln.under && ln.over.odds && ln.under.odds ? noVig(ln.over.odds, ln.under.odds) : null;
  const cond = (p) => (1 - ou.push > 0 ? p / (1 - ou.push) : null);
  return { line: ln.line, specifier: ln.specifier, main: !!ln.main, model: { over: ou.over, under: ou.under, push: ou.push, overIfNotPush: cond(ou.over) },
    book: { over: ln.over && ln.over.odds, under: ln.under && ln.under.odds, overId: ln.over && ln.over.outcomeId, underId: ln.under && ln.under.outcomeId, noVigOver: nv ? nv.a : null, margin: nv ? nv.margin : null, suspended: !!ln.suspended },
    ev: { over: ln.over && ln.over.odds ? ou.over * ln.over.odds + ou.push - 1 : null, under: ln.under && ln.under.odds ? ou.under * ln.under.odds + ou.push - 1 : null } };
}
export async function predictFixture(env, fx, opt) {
  const now = (opt && opt.now) || Date.now(), league = fx.league;
  const [u, profiles, evidence] = await Promise.all([loadUniverse(env, league), getJson(env, "profiles.json", { leagues: {} }), getJson(env, "evidence.json", null)]);
  const prof = profiles.value.leagues && profiles.value.leagues[league];
  let bo = fx.bo && fx.bo.bestOf, boSource = bo ? "sportybet" : null;
  if (!bo && !(fx.bo && fx.bo.conflict) && prof && prof.bestOf) { bo = prof.bestOf; boSource = "league-profile (" + prof.n + " finals, " + (100 * prof.share).toFixed(1) + "% one format)"; }
  const fmt = bo ? formatFromBestOf(bo) : null;
  const idA = resolvePlayer(fx.h, league, u, false), idB = resolvePlayer(fx.a, league, u, false), prior = u.matchup(idA, idB, now);
  const ev = evidence.value && evidence.value.leagues && evidence.value.leagues[league] || {};
  const passes = (mk) => !!(ev[mk] && ev[mk].pass === true && ev[mk].model === MODEL_VERSION);
  const p = predictMatch(prior, fmt || formatFromBestOf(5), u.params);
  const out = {
    eventId: fx.eventId, league, start: fx.t, home: fx.h, away: fx.a, asOf: now, model: MODEL_VERSION, data: DATA_VERSION,
    params: { fitted: !!u.params.fitted, fittedAt: u.params.fittedAt || null }, format: { bestOf: bo || null, source: boSource || (fx.bo && fx.bo.conflict ? "conflicting provider values" : "unresolved") },
    ratings: { home: u.rating(idA), away: u.rating(idB), diff: { mean: prior.m, sd: Math.sqrt(prior.V) } },
    markets: {},
  };
  const status = (mk, needsFormat) => needsFormat && !fmt ? { status: "ineligible", reason: "best-of unresolved" } : passes(mk) ? { status: "validated" } : { status: "unvalidated", reason: "no out-of-sample evidence for " + league + " / " + mk };
  out.markets.winner = Object.assign(status("winner", true), { pHome: p.winner.pA, pAway: p.winner.pB, intervalHome: p.winner.intervalA, reliability: reliability(prior, fx, passes("winner"), [idA, idB]) });
  if (fx.lines && fx.lines.winner && fx.lines.winner.home && fx.lines.winner.away) { const w = fx.lines.winner, nv = w.home.odds && w.away.odds ? noVig(w.home.odds, w.away.odds) : null; out.markets.winner.book = { home: w.home.odds, away: w.away.odds, homeId: w.home.outcomeId, awayId: w.away.outcomeId, noVigHome: nv ? nv.a : null, margin: nv ? nv.margin : null }; out.markets.winner.ev = { home: w.home.odds ? p.winner.pA * w.home.odds - 1 : null, away: w.away.odds ? p.winner.pB * w.away.odds - 1 : null }; }
  out.markets.firstGame = Object.assign(status("firstGame", false), { mean: p.firstGame.mean, median: p.firstGame.median, sd: p.firstGame.sd, fair: fairLine(p.firstGame.dist), pmf: p.firstGame.pmf, lines: (fx.lines && fx.lines.first || []).map((l) => priceTotal(p.firstGame.dist, l)), reliability: reliability(prior, fx, passes("firstGame"), [idA, idB]) });
  out.markets.total = Object.assign(status("total", true), fmt ? { mean: p.total.mean, median: p.total.median, sd: p.total.sd, fair: fairLine(p.total.dist), games: p.total.games, pmf: p.total.pmf, lines: (fx.lines && fx.lines.total || []).map((l) => priceTotal(p.total.dist, l)) } : {}, { reliability: reliability(prior, fx, passes("total"), [idA, idB]) });
  return out;
}

/* Ledger: the first and the latest prediction per fixture, per UTC day of the start time. */
export async function recordPrediction(env, pred) {
  const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === "pmf" ? undefined : v)));
  await update(env, "preds/" + dayOf(pred.start) + ".json", { rows: {} }, (d) => { const e = d.rows[pred.eventId] || {}; if (!e.first) e.first = strip(pred); e.last = strip(pred); d.rows[pred.eventId] = e; return d; });
}
