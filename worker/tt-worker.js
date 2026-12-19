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
     GET  /tt/match?home=&away=&start=[&league=&tol=]
                                       a match from another site (or typed in): matched to one fixture by start time
                                       and both players, then predicted; otherwise unmatched / ambiguous /
                                       needs_confirmation, with candidates, and recorded for review
     GET  /tt/identity                 names shared by two players, the review list, confirmed aliases
     POST /tt/admin/alias              {name, id} confirm an outside name as a player id; {name, remove: true}  (header X-TT-Admin)
     POST /tt/admin/params             fitted parameters from tools/backtest.mjs     (header X-TT-Admin)
     POST /tt/admin/evidence           out-of-sample evidence from tools/backtest.mjs (header X-TT-Admin)
     POST /tt/admin/cron?step=         run one cron step now (snapshot, recent, backfill, model, ratings, rebuild, profiles)
   Secrets: TT_ADMIN_KEY (admin routes; without it they are closed). */
import { createEngineLock } from "./engine-lock.js";
/* ENGINE-LOCK-V3 (owner order 18 Dec 2026: every engine locked by Cloudflare, like basketball): PIN secret TT_ENGINE_PIN */
const TT_LOCK = createEngineLock({ pinVars: ["TT_ENGINE_PIN"], salt: "tt" });
import { getJson, putJson, hasStore, update } from "./store.js";
import { gateStatus, gateMode } from "./gate.js";
import { usageRoute, backgroundAllowed } from "./usage.js";
import { picksGet, picksPost, settlePicks, SETTLE_EVERY_MIN } from "./picks.js";
import { legacyRoute, legacyCron } from "./legacy.js";
import { sportyResults, sportyUpcoming, gismoDay } from "./sources.js";
import { fixtureOf, isDoublesFixture } from "./lines.js";
import { ingest, loadDay, listDays, dayCoverage, dayOf } from "./archive.js";
import { ratingPass, ratingState, queueDays, rebuildProfiles, predictFixture, recordPrediction, loadUniverse, loadBook, learnFixtures, enrichAndLearn } from "./engine-run.js";
import { matchFixture, canonName, IdentityBook } from "../engine/tt-identity.js";
import { MODEL_VERSION } from "../engine/tt-model.js";
import { DATA_VERSION } from "../engine/tt-data.js";
import { pushRoute, pushSettled } from "./push.js";
import { learnPost, settleLearn, tuneThresholds, thresholdsGet, leagueTrustPass, leagueTrustGet } from "./learn.js"; /* TT-LEARN-V1 + LEAGUE-TRUST-V1 */
const TT_PUSH_CFG = { engine: "tt", name: "Table Tennis", subject: "https://bitplugceo.github.io/Table-tennis/", watch: false }; /* PUSH-V1 */
export { SbGate as TtGate } from "./gate.js";

export const BUILD = "tt-worker-v3.2.0";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-TT-Admin, X-TT-Key, X-Engine-Proxy-Token" };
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
  const links = await learnFixtures(env, fixtures, Date.now());
  return { ok: true, fixtures: fixtures.length, newIdentityLinks: links, complete: up.complete, pages: up.pages, issues: fixtures.reduce((s, f) => s + f.issues.length, 0) };
}
/* Recent finals from both sources (every 15 minutes). */
export async function stepRecent(env) {
  const now = Date.now(), out = {};
  const sb = await sportyResults(env, now - 3 * 3600e3, now, { maxPages: 10 });
  out.sporty = { rows: sb.rows.length, complete: sb.complete, error: sb.error };
  const touched = new Set();
  if (sb.rows.length) { const en = await enrichAndLearn(env, "sporty", sb.rows); out.sporty.idsFromFixtures = en.enriched; Object.keys(await ingest(env, "sporty", en.rows)).forEach((d) => touched.add(d)); }
  for (const d of [dayOf(now), dayOf(now - 864e5)]) {
    const g = await gismoDay(d); out["gismo_" + d] = { rows: g.rows.length, complete: g.complete, error: g.error };
    if (g.rows.length) await enrichAndLearn(env, "gismo", g.rows);
    if (g.rows.length) Object.keys(await ingest(env, "gismo", g.rows, { [d]: { complete: g.complete, at: now, rows: g.rows.length } })).forEach((x) => touched.add(x));
  }
  await queueDays(env, [...touched]);
  return out;
}
/* Backfill one older day per run (hourly): the whole gismo day, then SportyBet pages for that day. */
export async function stepBackfill(env, opt) {
  const maxDays = (opt && opt.maxDays) || Number(env && env.TT_BACKFILL_DAYS) || 90, st = (await getJson(env, "backfill.json", { back: 1, page: 1 })).value;
  if (st.back > maxDays) return { done: true };
  const d = dayOf(Date.now() - st.back * 864e5), start = Date.parse(d + "T00:00:00Z"), out = { day: d };
  if (st.page === 1) { const g = await gismoDay(d); out.gismo = { rows: g.rows.length, complete: g.complete, error: g.error }; if (g.rows.length) await enrichAndLearn(env, "gismo", g.rows); if (g.rows.length || g.complete) await ingest(env, "gismo", g.rows, { [d]: { complete: g.complete, at: Date.now(), rows: g.rows.length } }); }
  const sb = await sportyResults(env, start, start + 864e5 - 1, { maxPages: 12, fromPage: st.page });
  out.sporty = { rows: sb.rows.length, pages: sb.pages, complete: sb.complete, error: sb.error, totalNum: sb.totalNum };
  if (sb.rows.length) await ingest(env, "sporty", (await enrichAndLearn(env, "sporty", sb.rows)).rows);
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
  else if (m % 10 !== 0) {
    /* the free ticks (:05 :25 :35 :55): history backfill until done, and rating rebuild passes while one runs */
    const bf = (await getJson(env, "backfill.json", { back: 1 })).value, maxDays = Number(env && env.TT_BACKFILL_DAYS) || 90;
    if (bf.back <= maxDays) await run("backfill", stepBackfill);
    await run("ratings", (e) => ratingPass(e)); /* continues a rebuild; otherwise a cheap incremental pass */
  }
  return res;
}

/* ---------------- routes ---------------- */
async function route(request, env) {
  const url = new URL(request.url), p = url.pathname, q = (k) => url.searchParams.get(k);
  if (p === "/usage/v1") return usageRoute(env, json); /* the debug page's N/100k badge (whole account: table tennis + ice hockey) */
  if (p === "/health") return json({ ok: true, build: BUILD, model: MODEL_VERSION, data: DATA_VERSION, store: hasStore(env), gate: gateMode(env), admin: !!String(env && env.TT_ADMIN_KEY || "").trim(), meta: (await getJson(env, "meta.json", null)).value });
  if (!hasStore(env)) return json({ ok: false, error: "no_r2_binding" }, 503);
  if (p === "/tt/status") {
    const [days, params, evidence, bf, rs] = await Promise.all([listDays(env), getJson(env, "params.json", null), getJson(env, "evidence.json", null), getJson(env, "backfill.json", null), ratingState(env)]);
    const ratings = { activeGeneration: rs.active, through: rs.through, builtAt: rs.builtAt, lateOrCorrectedPending: rs.late, lateReasons: rs.lateReasons, rebuilding: rs.build ? { gen: rs.build.gen, reason: rs.build.reason, daysDone: rs.build.i, days: rs.build.days.length } : null };
    return json({ ok: true, build: BUILD, ratings, gate: await gateStatus(env), backfillTarget: Number(env && env.TT_BACKFILL_DAYS) || 90, archive: { days: days.length, first: days[0] || null, last: days[days.length - 1] || null, backfill: bf.value }, params: params.value ? { fittedAt: params.value.fittedAt, leagues: Object.keys(params.value.byLeague || {}) } : null, evidence: evidence.value ? { at: evidence.value.at, leagues: evidence.value.leagues } : null });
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
  if (p === "/tt/match") {
    const sr = String(q("start") || ""), start = /^\d{10,}$/.test(sr) ? Number(sr) : Date.parse(sr);
    const query = { home: String(q("home") || "").trim(), away: String(q("away") || "").trim(), start, league: q("league") || null };
    if (!query.home || !query.away || !Number.isFinite(start)) return json({ ok: false, error: "home_away_start_required", hint: "start = epoch ms or ISO time, e.g. 2026-12-17T18:30:00Z" }, 400);
    const snap = (await getJson(env, "snapshot.json", null)).value, book = await loadBook(env);
    const m = matchFixture(query, snap ? snap.fixtures : [], book, { toleranceMin: Math.max(1, Math.min(60, Number(q("tol")) || 15)) });
    const match = { status: m.status, reason: m.reason || null, level: m.level || null, swapped: !!m.swapped, eventId: m.fixture ? m.fixture.eventId : null, candidates: m.candidates, suggest: m.suggest || null };
    if (m.status !== "matched") {
      await update(env, "identity.json", null, (o) => { const b = IdentityBook.fromJSON(o); b.addReview({ key: [canonName(query.home), canonName(query.away), Math.round(start / 60e3)].join("|"), at: Date.now(), query, status: m.status, reason: m.reason || null, candidates: m.candidates, suggest: m.suggest || null }); return b.toJSON(); });
      return json({ ok: true, query, match, prediction: null, note: "no prediction: the match could not be identified with certainty" });
    }
    const pred = await predictFixture(env, m.fixture), w = pred.markets && pred.markets.winner;
    const forQuery = { home: m.swapped ? "away" : "home", away: m.swapped ? "home" : "away", pHome: w && w.pHome != null ? (m.swapped ? w.pAway : w.pHome) : null, pAway: w && w.pAway != null ? (m.swapped ? w.pHome : w.pAway) : null };
    return json({ ok: true, query, match, forQuery, snapshotAt: snap.at, prediction: pred });
  }
  if (p === "/tt/identity") {
    const book = await loadBook(env), leagues = {};
    Object.entries(book.leagues).forEach(([lg, L]) => { leagues[lg] = { names: Object.keys(L.names).length, ids: Object.keys(L.shown).length }; });
    return json({ ok: true, ambiguous: book.ambiguousNames(), review: book.review.slice(0, 100), confirmed: book.confirmed, leagues, eventsRemembered: Object.keys(book.events).length, links: book.changes });
  }
  if (p === "/tt/ratings") { const lg = String(q("league") || ""); if (!lg) return json({ ok: false, error: "league_required" }, 400); const u = await loadUniverse(env, lg); return json({ ok: true, league: lg, players: u.size(), matches: u.matches, updated: u.updated, params: u.params, ratings: u.ids.map((id) => Object.assign({ id }, u.rating(id))).sort((a, b) => b.mean - a.mean) }); }
  if (p.startsWith("/tt/admin/")) {
    if (request.method !== "POST") return json({ ok: false, error: "post_required" }, 405);
    if (!(await adminOk(request, env))) return json({ ok: false, error: "admin_key_required" }, 401);
    if (p === "/tt/admin/params" || p === "/tt/admin/evidence") { let body; try { body = await request.json(); } catch (_e) { return json({ ok: false, error: "bad_json" }, 400); } if (!body || body.model !== MODEL_VERSION) return json({ ok: false, error: "model_version_mismatch", expected: MODEL_VERSION }, 409); await putJson(env, p.endsWith("params") ? "params.json" : "evidence.json", Object.assign({}, body, { at: Date.now() })); return json({ ok: true }); }
    if (p === "/tt/admin/alias") {
      let body; try { body = await request.json(); } catch (_e) { return json({ ok: false, error: "bad_json" }, 400); }
      const name = String(body && body.name || "").trim(), c = canonName(name), id = String(body && body.id || "").trim();
      if (!c) return json({ ok: false, error: "name_required" }, 400);
      let res = null;
      await update(env, "identity.json", null, (o) => {
        const b = IdentityBook.fromJSON(o);
        if (body.remove) { res = { ok: true, removed: !!b.confirmed[c] }; delete b.confirmed[c]; return b.toJSON(); }
        if (!id || !b.knowsId(id)) { res = { ok: false, error: "unknown_player_id", id }; return false; }
        b.confirmed[c] = { id, name, as: b.displayName(id), at: Date.now() };
        b.review = b.review.filter((x) => !String(x.key).split("|").slice(0, 2).includes(c));
        res = { ok: true, confirmed: b.confirmed[c] }; return b.toJSON();
      });
      return json(res, res.ok ? 200 : 404);
    }
    if (p === "/tt/admin/cron") { const steps = { learnSettle: (e) => settleLearn(e), learnTune: (e) => tuneThresholds(e), leagueTrust: (e) => leagueTrustPass(e), snapshot: stepSnapshot, recent: stepRecent, backfill: stepBackfill, model: stepModel, profiles: rebuildProfiles, ratings: (e) => ratingPass(e), rebuild: (e) => ratingPass(e, { forceRebuild: true }) }; const s = steps[q("step")]; if (!s) return json({ ok: false, error: "unknown_step", steps: Object.keys(steps) }, 400); const r = await s(env); await note(env, q("step"), r); return json({ ok: true, step: q("step"), result: r }); }
  }
  return json({ ok: false, error: "not_found" }, 404);
}

export default {
  async fetch(request, env, ctx) {
    { const _mu = new URL(request.url); if (_mu.pathname.startsWith("/app-mirror/")) return await appMirrorRoute(request, _mu, "/Table-tennis/"); } /* APP-MIRROR-V1 */
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      { const u0 = new URL(request.url); const lr = await TT_LOCK.route(request, env, u0); if (lr) return lr;
        const g = await TT_LOCK.gate(request, env, u0); if (g.response) return g.response; request = g.request; }
      { const _pu = new URL(request.url); const pr = await pushRoute(request, _pu, env, TT_PUSH_CFG); if (pr) return pr; } /* PUSH-V1: phone notifications with the app closed */
      { const _lp = new URL(request.url).pathname; /* TT-LEARN-V1: learning rows in, tuned thresholds and change log out */
        if (_lp === "/tt/learn" || _lp === "/tt/thresholds" || _lp === "/tt/league-trust") {
          if (!hasStore(env)) return json({ ok: false, error: "no_r2_binding" }, 503);
          if (_lp === "/tt/thresholds") return json(await thresholdsGet(env));
          if (_lp === "/tt/league-trust") return json(await leagueTrustGet(env)); /* LEAGUE-TRUST-V1 */
          if (request.method !== "POST") return json({ ok: false, error: "post_required" }, 405);
          const r = await learnPost(request, env); return json(r.body, r.status);
        } }
      if (new URL(request.url).pathname === "/tt/picks") {
        if (!hasStore(env)) return json({ ok: false, error: "no_r2_binding" }, 503);
        const r = request.method === "POST" ? await picksPost(request, env) : request.method === "GET" ? await picksGet(request, new URL(request.url), env) : { status: 405, body: { ok: false, error: "method_not_allowed" } };
        return json(r.body, r.status);
      }
      const lr = await legacyRoute(request, env, ctx, BUILD); if (lr) return lr; return await route(request, env);
    } catch (e) { return json({ ok: false, error: "worker_exception", detail: String(e && e.message || e) }, 500); }
  },
  /* The cron serves the page (legacy.js): at most one SportyBet request per run, 10 min apart. The v3 steps (cronPass:
     full-slate snapshots, every results page, backfill pages, ratings) would spend that budget many times over, so they
     are not scheduled; they stay callable through /tt/admin/cron. */
  async scheduled(event, env, ctx) {
    const at = (event && event.scheduledTime) || Date.now();
    /* 90k background / 10k app: past 90,000 requests today the cron rests until 00:00 UTC */
    const bg = await backgroundAllowed(env);
    if (!bg.ok) { console.log("background paused: account used " + bg.used + " of the " + bg.cap + " background share today"); return; }
    /* tracked picks: settled every 10 minutes from stored finals and Sportradar (never SportyBet) */
    /* PUSH-V1: one grouped phone notification for what the pass settled (works with the app closed) */
    if (hasStore(env) && new Date(at).getUTCMinutes() % SETTLE_EVERY_MIN === 0) ctx.waitUntil(settlePicks(env, at).then(async (r) => { const items = r.notify || []; delete r.notify; if (items.length) r.push = await pushSettled(env, TT_PUSH_CFG, items); console.log("settle", JSON.stringify(r)); }).catch((e) => console.log("settle failed", String(e && e.message || e))));
    /* TT-LEARN-V1: learning rows settled at :05 :15 :25 ... (the picks settle at :00 :10 ...); thresholds re-checked once a day at 02:25 UTC */
    { const _d = new Date(at), _m = _d.getUTCMinutes();
      if (hasStore(env) && _m % 10 === 5) ctx.waitUntil(settleLearn(env, at).then((r) => console.log("learn settle", JSON.stringify(r))).catch((e) => console.log("learn settle failed", String(e && e.message || e))));
      if (hasStore(env) && _m === 45) ctx.waitUntil(leagueTrustPass(env, at).then((r) => console.log("league trust", JSON.stringify(r))).catch((e) => console.log("league trust failed", String(e && e.message || e)))); /* LEAGUE-TRUST-V1 */
      if (hasStore(env) && _d.getUTCHours() === 2 && _m === 25) ctx.waitUntil(tuneThresholds(env, at).then((r) => console.log("learn tune", JSON.stringify(r))).catch((e) => console.log("learn tune failed", String(e && e.message || e)))); }
    ctx.waitUntil(legacyCron(env, event && event.scheduledTime).then((r) => console.log("cron", JSON.stringify(r).slice(0, 400))).catch((e) => console.log("cron failed", String(e && e.message || e)))); },
};

/* APP-MIRROR-V1 19 Dec 2026 (owner: "if I just deployed a new page too it won't update the old one until I turn on vpn").
   The phone's mobile network cannot reach bitplugceo.github.io from the Home Screen app (Safari gets through via iCloud
   Private Relay, Home Screen apps do not), but it reaches this worker. GET /app-mirror/<file> returns that file of this
   engine's own GitHub Pages site, fetched by Cloudflare, so the app's service worker can still load new versions.
   Public on purpose: it only serves the engine's own public page files (same content GitHub Pages serves to anyone);
   only plain file paths under the engine's folder are accepted, and it never forwards anything else. */
const APP_MIRROR_ORIGIN = "https://bitplugceo.github.io";
const APP_MIRROR_TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", css: "text/css; charset=utf-8" };
async function appMirrorRoute(request, url, repoPath) {
  if (!url.pathname.startsWith("/app-mirror/")) return null;
  const H = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-App-Mirror": "1" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "*" }, H) });
  if (request.method !== "GET") return new Response("method not allowed", { status: 405, headers: H });
  const rel = decodeURIComponent(url.pathname.slice("/app-mirror/".length));
  if (!/^[A-Za-z0-9._\/-]{0,200}$/.test(rel) || rel.indexOf("..") >= 0 || rel.indexOf("//") >= 0) return new Response("bad path", { status: 400, headers: H });
  const file = rel === "" || rel.endsWith("/") ? rel + "index.html" : rel;
  const ext = (/\.([a-z0-9]+)$/i.exec(file) || [])[1] || "";
  if (!APP_MIRROR_TYPES[ext.toLowerCase()]) return new Response("not served", { status: 404, headers: H });
  let r;
  try { r = await fetch(APP_MIRROR_ORIGIN + repoPath + file, { cf: { cacheTtl: 20, cacheEverything: true } }); }
  catch (_e) { return new Response("github unreachable", { status: 502, headers: H }); }
  if (!r.ok) return new Response("github " + r.status, { status: r.status === 404 ? 404 : 502, headers: H });
  return new Response(r.body, { status: 200, headers: Object.assign({ "Content-Type": APP_MIRROR_TYPES[ext.toLowerCase()] }, H) });
}
