/* thebetceo-tabletennis: the table tennis engine v3 backend (Cloudflare worker).

   Data:  SportyBet (results, fixtures, prices) through one rate-limit gate (gate.js, Durable Object TtGate);
          Sportradar gismo day files (Czech Liga Pro, TT Elite Series and every other gismo-covered league).
   Store: R2 bucket TT_BUCKET, every key under tt/v3/ (finals per day, ratings per league, snapshot, ledger).
   Model: engine/tt-model.js (bundled), the same file the page and the backtest use.

   Routes (JSON, CORS *):
     GET  /health                      build, bindings, last cron results
     GET  /tt/status                   gate, archive size, params and evidence summary
     GET  /tt/coverage?from=&to=       per-day, per-league counts: finals, valid, source agreement, formats
     GET  /tt/finals?date=YYYY-MM-DD   that day's archive (reconciled rows + both sources)
     GET  /tt/archive?from=&to=        compact valid rows for the backtest (from/to are days, max 31)
     GET  /tt/fixtures                 the current upcoming snapshot (fixtures + verified lines)
     GET  /tt/predict?eventId=         the three markets for one fixture in the snapshot
     GET  /tt/ratings?league=          one league's ratings
     POST /tt/admin/params             fitted parameters from tools/backtest.mjs     (header X-TT-Admin)
     POST /tt/admin/evidence           out-of-sample evidence from tools/backtest.mjs (header X-TT-Admin)
     POST /tt/admin/cron?step=         run one cron step now                          (header X-TT-Admin)
   Secrets: TT_ADMIN_KEY (admin routes; without it they are closed). */
import { getJson, putJson, hasStore, update } from "./store.js";
import { gateStatus, gateMode } from "./gate.js";
import { sportyResults, sportyUpcoming, gismoDay } from "./sources.js";
import { fixtureOf, isDoublesFixture } from "./lines.js";
import { ingest, loadDay, listDays, dayCoverage, dayOf } from "./archive.js";
import { ratingPass, queueDays, rebuildProfiles, predictFixture, recordPrediction, loadUniverse } from "./engine-run.js";
import { MODEL_VERSION } from "../engine/tt-model.js";
import { DATA_VERSION } from "../engine/tt-data.js";
export { SbGate as TtGate } from "./gate.js";

export const BUILD = "tt-worker-v3.0.0";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-TT-Admin" };
const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS) });
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
const daysBetween = (a, b) => { const out = []; for (let t = Date.parse(a + "T00:00:00Z"); t <= Date.parse(b + "T00:00:00Z"); t += 864e5) out.push(dayOf(t)); return out; };
async function adminOk(request, env) {
  const key = String(env && env.TT_ADMIN_KEY || "").trim(), got = request.headers.get("X-TT-Admin") || "";
  if (!key || got.length !== key.length) return false;
  let diff = 0; for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ got.charCodeAt(i); return diff === 0;
}
async function note(env, step, result) { try { await update(env, "meta.json", { steps: {} }, (m) => { m.steps[step] = { at: Date.now(), result }; return m; }); } catch (_e) {} }

/* ---------------- cron steps ---------------- */
/* Upcoming fixtures with prices (every 10 minutes). */
export async function stepSnapshot(env) {
  const up = await sportyUpcoming(env);
  if (!up.events.length && up.error) return { ok: false, error: up.error, reason: up.reason };
  const fixtures = up.events.map(({ e, t }) => fixtureOf(e, t, up.at)).filter((f) => f.eventId && f.t > 0 && !isDoublesFixture(f));
  await putJson(env, "snapshot.json", { at: up.at, complete: up.complete, error: up.error, totalNum: up.totalNum, fixtures });
  return { ok: true, fixtures: fixtures.length, complete: up.complete, pages: up.pages, issues: fixtures.reduce((s, f) => s + f.issues.length, 0) };
}
/* Recent finals from both sources (every 15 minutes). */
export async function stepRecent(env) {
  const now = Date.now(), out = {};
  const sb = await sportyResults(env, now - 3 * 3600e3, now, { maxPages: 10 });
  out.sporty = { rows: sb.rows.length, complete: sb.complete, error: sb.error };
  const touched = new Set();
  if (sb.rows.length) Object.keys(await ingest(env, "sporty", sb.rows)).forEach((d) => touched.add(d));
  for (const d of [dayOf(now), dayOf(now - 864e5)]) {
    const g = await gismoDay(d); out["gismo_" + d] = { rows: g.rows.length, complete: g.complete, error: g.error };
    if (g.rows.length) Object.keys(await ingest(env, "gismo", g.rows, { [d]: { complete: g.complete, at: now, rows: g.rows.length } })).forEach((x) => touched.add(x));
  }
  await queueDays(env, [...touched]);
  return out;
}
/* Backfill one older day per run (hourly): the whole gismo day, then SportyBet pages for that day. */
export async function stepBackfill(env, opt) {
  const maxDays = (opt && opt.maxDays) || 90, st = (await getJson(env, "backfill.json", { back: 1, page: 1 })).value;
  if (st.back > maxDays) return { done: true };
  const d = dayOf(Date.now() - st.back * 864e5), start = Date.parse(d + "T00:00:00Z"), out = { day: d };
  if (st.page === 1) { const g = await gismoDay(d); out.gismo = { rows: g.rows.length, complete: g.complete, error: g.error }; if (g.rows.length || g.complete) await ingest(env, "gismo", g.rows, { [d]: { complete: g.complete, at: Date.now(), rows: g.rows.length } }); }
  const sb = await sportyResults(env, start, start + 864e5 - 1, { maxPages: 12, fromPage: st.page });
  out.sporty = { rows: sb.rows.length, pages: sb.pages, complete: sb.complete, error: sb.error, totalNum: sb.totalNum };
  if (sb.rows.length) await ingest(env, "sporty", sb.rows);
  const finished = sb.complete;
  if (finished) await ingest(env, "sporty", [], { [d]: { complete: true, at: Date.now(), rows: null, totalNum: sb.totalNum } });
  await putJson(env, "backfill.json", finished ? { back: st.back + 1, page: 1 } : { back: st.back, page: sb.nextPage || st.page });
  await queueDays(env, [d]);
  return out;
}
/* Ratings, profiles and predictions for fixtures starting in the next 3 hours (every 15 minutes). */
export async function stepModel(env) {
  const out = { ratings: await ratingPass(env) };
  const meta = (await getJson(env, "meta.json", { steps: {} })).value;
  if (!meta.steps.profiles || Date.now() - meta.steps.profiles.at > 3600e3) { out.profiles = await rebuildProfiles(env); await note(env, "profiles", out.profiles); }
  const snap = (await getJson(env, "snapshot.json", null)).value; let n = 0;
  if (snap) for (const fx of snap.fixtures) { if (fx.t > Date.now() && fx.t < Date.now() + 3 * 3600e3) { try { await recordPrediction(env, await predictFixture(env, fx)); n++; } catch (e) { console.log("predict failed", fx.eventId, String(e && e.message || e)); } } }
  out.predicted = n; return out;
}
export async function cronPass(env, when) {
  const m = new Date(when || Date.now()).getUTCMinutes(), res = {};
  const run = async (name, fn) => { try { res[name] = await fn(env); } catch (e) { res[name] = { ok: false, error: String(e && e.message || e) }; } await note(env, name, res[name]); };
  if (m % 10 === 0) await run("snapshot", stepSnapshot);
  if (m % 15 === 0) { await run("recent", stepRecent); await run("model", stepModel); }
  if (m === 5 || m === 35) await run("backfill", stepBackfill);
  return res;
}

/* ---------------- routes ---------------- */
async function route(request, env) {
  const url = new URL(request.url), p = url.pathname, q = (k) => url.searchParams.get(k);
  if (p === "/health") return json({ ok: true, build: BUILD, model: MODEL_VERSION, data: DATA_VERSION, store: hasStore(env), gate: gateMode(env), admin: !!String(env && env.TT_ADMIN_KEY || "").trim(), meta: (await getJson(env, "meta.json", null)).value });
  if (!hasStore(env)) return json({ ok: false, error: "no_r2_binding" }, 503);
  if (p === "/tt/status") {
    const [days, params, evidence, bf] = await Promise.all([listDays(env), getJson(env, "params.json", null), getJson(env, "evidence.json", null), getJson(env, "backfill.json", null)]);
    return json({ ok: true, build: BUILD, gate: await gateStatus(env), archive: { days: days.length, first: days[0] || null, last: days[days.length - 1] || null, backfill: bf.value }, params: params.value ? { fittedAt: params.value.fittedAt, leagues: Object.keys(params.value.byLeague || {}) } : null, evidence: evidence.value ? { at: evidence.value.at, leagues: evidence.value.leagues } : null });
  }
  if (p === "/tt/coverage") {
    const to = isDay(q("to")) ? q("to") : dayOf(Date.now()), from = isDay(q("from")) ? q("from") : dayOf(Date.parse(to) - 6 * 864e5), ds = daysBetween(from, to).slice(-31), out = [];
    for (const d of ds) { const day = await loadDay(env, d); out.push(day ? dayCoverage(day) : { date: d, missing: true }); }
    return json({ ok: true, days: out });
  }
  if (p === "/tt/finals") { if (!isDay(q("date"))) return json({ ok: false, error: "bad_date" }, 400); return json({ ok: true, day: await loadDay(env, q("date")) }); }
  if (p === "/tt/archive") {
    if (!isDay(q("from")) || !isDay(q("to"))) return json({ ok: false, error: "from_and_to_required" }, 400);
    const ds = daysBetween(q("from"), q("to")); if (ds.length > 31) return json({ ok: false, error: "max_31_days" }, 400);
    const rows = [];
    for (const d of ds) { const day = await loadDay(env, d); if (!day) continue; Object.values(day.rows).forEach((e) => { const r = e.best; if (r) rows.push({ id: r.id, t: r.t, league: r.league, h: r.h, a: r.a, st: r.st, ok: !!r.ok, reason: r.reason || "", partial: !!r.partial, games: r.games, gamesToWin: r.gamesToWin || null, bestOf: r.bestOf || null, agreement: e.agreement, seenAt: e.seenAt, finalAt: e.finalAt || null }); }); }
    return json({ ok: true, from: q("from"), to: q("to"), n: rows.length, rows });
  }
  if (p === "/tt/fixtures") return json(Object.assign({ ok: true }, (await getJson(env, "snapshot.json", null)).value || { fixtures: [], note: "snapshot not built yet" }));
  if (p === "/tt/predict") {
    const snap = (await getJson(env, "snapshot.json", null)).value, id = String(q("eventId") || "");
    const fx = snap && snap.fixtures.find((f) => f.eventId === id); if (!fx) return json({ ok: false, error: "fixture_not_in_snapshot", eventId: id }, 404);
    return json(Object.assign({ ok: true, snapshotAt: snap.at }, await predictFixture(env, fx)));
  }
  if (p === "/tt/ratings") { const lg = String(q("league") || ""); if (!lg) return json({ ok: false, error: "league_required" }, 400); const u = await loadUniverse(env, lg); return json({ ok: true, league: lg, players: u.size(), matches: u.matches, updated: u.updated, params: u.params, ratings: u.ids.map((id) => Object.assign({ id }, u.rating(id))).sort((a, b) => b.mean - a.mean) }); }
  if (p.startsWith("/tt/admin/")) {
    if (request.method !== "POST") return json({ ok: false, error: "post_required" }, 405);
    if (!(await adminOk(request, env))) return json({ ok: false, error: "admin_key_required" }, 401);
    if (p === "/tt/admin/params" || p === "/tt/admin/evidence") { let body; try { body = await request.json(); } catch (_e) { return json({ ok: false, error: "bad_json" }, 400); } if (!body || body.model !== MODEL_VERSION) return json({ ok: false, error: "model_version_mismatch", expected: MODEL_VERSION }, 409); await putJson(env, p.endsWith("params") ? "params.json" : "evidence.json", Object.assign({}, body, { at: Date.now() })); return json({ ok: true }); }
    if (p === "/tt/admin/cron") { const steps = { snapshot: stepSnapshot, recent: stepRecent, backfill: stepBackfill, model: stepModel, profiles: rebuildProfiles }; const s = steps[q("step")]; if (!s) return json({ ok: false, error: "unknown_step", steps: Object.keys(steps) }, 400); const r = await s(env); await note(env, q("step"), r); return json({ ok: true, step: q("step"), result: r }); }
  }
  return json({ ok: false, error: "not_found" }, 404);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try { return await route(request, env); } catch (e) { return json({ ok: false, error: "worker_exception", detail: String(e && e.message || e) }, 500); }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(cronPass(env, event && event.scheduledTime).catch((e) => console.log("cron failed", String(e && e.message || e)))); },
};
