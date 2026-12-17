/* Runs the v3 model inside the worker: rating updates from the archive in knowledge-time order, predictions
   for fixtures, and the prediction ledger (every prediction is stored with its as-of time and versions).

   Ratings are a Kalman-style filter, so the order of updates matters. Results are learned in the order they
   became known (knownAt, the same rule as the backtest). Incremental passes learn what arrived since the last
   pass; a result that arrives more than 6 h out of order, or a corrected score, or new identity links, marks
   the ratings for a REBUILD: every archived day is replayed in order into a new generation (several cron
   passes), and the new generation replaces the old one only when it is complete. Predictions always read the
   active, complete generation. Before the first backfill is complete no ratings are built at all. */
import { getJson, putJson, update, list, del } from "./store.js";
import { loadDay, listDays, dayCoverage, leagueFormatProfile, dayOf } from "./archive.js";
import { RatingUniverse, DEFAULT_PARAMS, MODEL_VERSION, predictMatch, formatFromBestOf, overUnder, fairLine } from "../engine/tt-model.js";
import { engineMatch, normName, knownAt, DATA_VERSION } from "../engine/tt-data.js";
import { IdentityBook, learnKey, predictKey } from "../engine/tt-identity.js";

export const slug = (league) => normName(league).replace(/ /g, "-") || "unknown";
const ratingKey = (gen, league) => "ratings/g" + gen + "/" + slug(league) + ".json";
const doneKey = (gen, d) => "ratings/g" + gen + "/done/" + d + ".json"; /* match id -> signature of the row as learned */
async function mergeDone(env, gen, buf) { for (const [d, m] of Object.entries(buf)) await update(env, doneKey(gen, d), {}, (cur) => Object.assign(cur, m)); }
const LATE_TOL = 6 * 3600e3, REBUILD_MIN_GAP = 20 * 3600e3;
const sig = (r) => { const s = [r.st, r.ok ? 1 : 0, (r.games || []).map((g) => g.join("-")).join(","), r.h.id || r.h.name, r.a.id || r.a.name].join("|"); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const blankState = () => ({ v: 2, active: null, through: null, builtAt: null, late: 0, lateReasons: {}, build: null, gens: 0, nameKeys: {} });

export async function loadBook(env) { return IdentityBook.fromJSON((await getJson(env, "identity.json", null)).value); }
export async function ratingState(env) { const s = (await getJson(env, "ratings/state.json", null)).value; return s && s.v === 2 ? s : blankState(); }

export async function paramsFor(env, league) {
  const p = (await getJson(env, "params.json", null)).value;
  const fitted = p && p.byLeague && p.byLeague[league];
  return fitted ? Object.assign({}, DEFAULT_PARAMS, fitted, { fitted: true, fittedAt: p.fittedAt || null }) : Object.assign({}, DEFAULT_PARAMS);
}
async function loadGen(env, gen, league) {
  const s = gen == null ? null : (await getJson(env, ratingKey(gen, league), null)).value;
  if (s && s.model === MODEL_VERSION) return RatingUniverse.fromJSON(s);
  return new RatingUniverse(await paramsFor(env, league), league);
}
/* The active (complete) ratings of a league. */
export async function loadUniverse(env, league) { return loadGen(env, (await ratingState(env)).active, league); }

/* Queue of days whose rows changed since the last rating pass. */
export async function queueDays(env, days) { if (!days.length) return; await update(env, "ratings/queue.json", { days: {} }, (q) => { days.forEach((d) => (q.days[d] = true)); return q; }); }

/* Usable rows of one archived day as rating items. */
function dayItems(day, d, profiles) {
  const out = [];
  Object.values(day.rows || {}).forEach((e) => {
    const r = e.best; if (!r || !r.h || !r.a) return;
    const prof = profiles[r.league], m = engineMatch(r, prof && prof.bestOf ? (prof.bestOf + 1) / 2 : null);
    if (!m || !(r.ok || r.partial)) return;
    out.push({ d, id: r.id, k: knownAt({ t: r.t, finalAt: e.finalAt || null }), sig: sig(r), m });
  });
  return out;
}
/* Learn a list of items (already in order) into in-memory universes. */
async function learnItems(env, gen, items, book, uni, tally) {
  for (const it of items) {
    const lg = it.m.league;
    if (!uni.has(lg)) uni.set(lg, await loadGen(env, gen, lg));
    const u = uni.get(lg), a = learnKey(it.m.ph, lg, book), b = learnKey(it.m.pa, lg, book);
    if (a === null || b === null) { tally.ambiguous++; continue; }
    try { const r = u.observe(a, b, it.m.t, it.m.games, it.m.fmt); tally.logPred += r.logPred; tally.processed++; } catch (e) { tally.failed++; console.log("rating update failed", it.id, String(e && e.message || e)); }
  }
}
async function saveGen(env, gen, uni, pruneAt) { for (const [league, u] of uni) { u.prune(pruneAt); await putJson(env, ratingKey(gen, league), u.toJSON()); } }

/* Players rated under a name key whose name now links to exactly one id: rename in place (exact, same person).
   If that id is already rated separately, or the name became ambiguous, the two histories cannot be split
   or joined exactly: that league needs a rebuild. */
async function rekey(env, st, book, uni) {
  let renamed = 0, conflicts = 0;
  for (const [league, keys] of Object.entries(st.nameKeys || {})) {
    if (!keys.length) continue;
    const pre = "name:" + normName(league) + ":";
    for (const nk of keys) {
      const linked = book.idFor(league, nk.slice(pre.length)); if (linked === undefined) continue;
      if (!uni.has(league)) uni.set(league, await loadGen(env, st.active, league));
      const u = uni.get(league); if (!u.has(nk)) continue;
      if (linked && u.rename(nk, linked)) renamed++; else conflicts++;
    }
  }
  if (conflicts) { st.late += conflicts; st.lateReasons.identity = (st.lateReasons.identity || 0) + conflicts; }
  return { renamed, conflicts };
}
const noteNameKeys = (st, uni) => { st.nameKeys = st.nameKeys || {}; for (const [league, u] of uni) st.nameKeys[league] = u.ids.filter((k) => k.startsWith("name:")); };

/* One rating pass: continue a rebuild if one is running, and always keep the active ratings current.
   opt: { maxMatches, backfillDays, now, forceRebuild } */
export async function ratingPass(env, opt) {
  const o = Object.assign({ maxMatches: Number(env && env.TT_RATE_BATCH) || 4000, backfillDays: Number(env && env.TT_BACKFILL_DAYS) || 90, now: Date.now() }, opt || {});
  const bf = (await getJson(env, "backfill.json", { back: 1 })).value;
  if (bf.back <= o.backfillDays) return { waiting: "backfill", detail: "ratings start once " + o.backfillDays + " days of history are archived; now at day " + (bf.back - 1) };
  const st = await ratingState(env), book = await loadBook(env);
  const profiles = (await getJson(env, "profiles.json", { leagues: {} })).value.leagues || {};
  const out = {};

  if (!st.build && (o.forceRebuild || st.active == null || (st.late > 0 && (!st.builtAt || o.now - st.builtAt >= REBUILD_MIN_GAP)))) {
    st.gens = (st.gens || 0) + 1;
    st.build = { gen: st.gens, days: await listDays(env), i: 0, through: null, carry: [], startedAt: o.now,
      reason: o.forceRebuild ? "forced" : st.active == null ? "first build" : Object.entries(st.lateReasons).map(([k, v]) => v + " " + k).join(", ") };
    st.late = 0; st.lateReasons = {};
  }

  if (st.build) {
    /* Replay archived days in order. Window of day d = items KNOWN during day d (day d-1's carry + day d). */
    const B = st.build, uni = new Map(), tally = { processed: 0, ambiguous: 0, failed: 0, logPred: 0 }, buf = {};
    const mark = (x) => { (buf[x.d] = buf[x.d] || {})[x.id] = x.sig; if (B.through == null || x.k > B.through) B.through = x.k; };
    while (B.i < B.days.length && tally.processed + tally.ambiguous < o.maxMatches) {
      const d = B.days[B.i], next = Date.parse(d + "T00:00:00Z") + 864e5, day = await loadDay(env, d);
      const items = (day ? dayItems(day, d, profiles) : []).concat(B.carry.splice(0));
      const win = items.filter((x) => x.k < next).sort((x, y) => x.k - y.k || String(x.id).localeCompare(String(y.id)));
      B.carry = items.filter((x) => x.k >= next);
      await learnItems(env, B.gen, win, book, uni, tally); win.forEach(mark); B.i++;
    }
    if (B.i >= B.days.length && B.carry.length) { const rest = B.carry.splice(0).sort((x, y) => x.k - y.k); await learnItems(env, B.gen, rest, book, uni, tally); rest.forEach(mark); }
    await saveGen(env, B.gen, uni, B.through || o.now); await mergeDone(env, B.gen, buf);
    out.rebuild = { gen: B.gen, reason: B.reason, daysDone: B.i, days: B.days.length, processed: tally.processed, skippedAmbiguousIdentity: tally.ambiguous, finished: false };
    if (B.i >= B.days.length) {
      const old = st.active; st.active = B.gen; st.through = B.through; st.builtAt = o.now; st.build = null; out.rebuild.finished = true;
      st.nameKeys = {};
      for (const k of await list(env, "ratings/g" + st.active + "/")) { if (k.includes("/done/")) continue; const s = (await getJson(env, k, null)).value; if (s && s.key) st.nameKeys[s.key] = (s.ids || []).filter((x) => x.startsWith("name:")); }
      /* days that changed while the rebuild ran stay queued; the last day of the replay is re-scanned */
      const recent = (await listDays(env)).filter((d) => d >= dayOf((st.through || o.now) - 864e5));
      await update(env, "ratings/queue.json", { days: {} }, (qq) => { recent.forEach((d) => (qq.days[d] = true)); return qq; });
      if (old != null) for (const k of await list(env, "ratings/g" + old + "/")) await del(env, k);
    }
  }

  if (st.active != null) {
    /* Incremental on the active generation: identity renames, then what became known since the last pass. */
    const uni = new Map(), tally = { processed: 0, ambiguous: 0, failed: 0, logPred: 0 };
    const rk = await rekey(env, st, book, uni);
    const q = (await getJson(env, "ratings/queue.json", { days: {} })).value, days = Object.keys(q.days || {}).sort(), todo = [], scanned = [], done = {};
    for (const d of days) {
      const day = await loadDay(env, d); scanned.push(d); if (!day) continue;
      const seen = done[d] = (await getJson(env, doneKey(st.active, d), {})).value;
      for (const it of dayItems(day, d, profiles)) {
        if (seen[it.id] === it.sig) continue;
        if (seen[it.id]) { st.late++; st.lateReasons.corrected = (st.lateReasons.corrected || 0) + 1; seen[it.id] = it.sig; continue; }
        if (st.through != null && it.k < st.through - LATE_TOL) { st.late++; st.lateReasons.late = (st.lateReasons.late || 0) + 1; seen[it.id] = it.sig; continue; }
        todo.push(it);
      }
    }
    todo.sort((x, y) => x.k - y.k || String(x.id).localeCompare(String(y.id)));
    const batch = todo.slice(0, o.maxMatches), pendingDays = new Set(todo.slice(o.maxMatches).map((x) => x.d));
    await learnItems(env, st.active, batch, book, uni, tally);
    batch.forEach((x) => { done[x.d][x.id] = x.sig; if (st.through == null || x.k > st.through) st.through = x.k; });
    await saveGen(env, st.active, uni, o.now); noteNameKeys(st, uni);
    for (const d of scanned) if (done[d]) await putJson(env, doneKey(st.active, d), done[d]);
    await update(env, "ratings/queue.json", { days: {} }, (qq) => { scanned.forEach((d) => { if (!pendingDays.has(d)) delete qq.days[d]; }); return qq; });
    out.incremental = { gen: st.active, processed: tally.processed, remaining: todo.length - batch.length, renamed: rk.renamed, skippedAmbiguousIdentity: tally.ambiguous, lateOrCorrectedPending: st.late, lateReasons: st.lateReasons, meanLogPred: tally.processed ? tally.logPred / tally.processed : null };
  }
  await putJson(env, "ratings/state.json", st);
  out.processed = ((out.rebuild && out.rebuild.processed) || 0) + ((out.incremental && out.incremental.processed) || 0);
  return out;
}

/* ---------------- identity upkeep (called by the fetch steps) ---------------- */
/* Fixtures: learn their name-id links and remember their ids for the result rows that follow. */
export async function learnFixtures(env, fixtures, now) {
  let links = 0;
  await update(env, "identity.json", null, (o) => { const b = IdentityBook.fromJSON(o); fixtures.forEach((fx) => { if (/\//.test(fx.h.name + fx.a.name)) return; links += b.learnRow({ league: fx.league, t: fx.t, h: fx.h, a: fx.a }); b.rememberEvent(fx); }); b.prune(now || Date.now()); return b.toJSON(); });
  return links;
}
/* Result rows: give names-only SportyBet rows the ids of the fixture seen earlier, then learn rows with ids. */
export async function enrichAndLearn(env, src, rows) {
  let out = rows, links = 0, enriched = 0;
  await update(env, "identity.json", null, (o) => {
    const b = IdentityBook.fromJSON(o); links = 0; enriched = 0;
    out = rows.map((r) => { const x = src === "sporty" ? b.enrichRow(r) : r; if (x !== r && x.h.id && !r.h.id) enriched++; return x; });
    out.forEach((r) => { if (r && r.st !== "cancelled") links += b.learnRow(r); });
    return b.toJSON();
  });
  return { rows: out, links, enriched };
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
/* One verdict per market, never more than one pick. PLAY needs ALL of: the market passed out-of-sample evidence
   (status validated), reliability grade A or B, a live price, and expected value >= minEdge. minEdge is a
   setting (evidence.json per league and market, default 2 %), not an estimate. There are only two answers:
   PLAY (qualified) or NO PLAY. A market that misses any condition is NO PLAY with the reason, and no side is given. */
export const DEFAULT_MIN_EDGE = 0.02;
const pct = (x) => (100 * x).toFixed(1) + "%";
export function verdict(M, options, minEdge) {
  if (!M || M.status === "ineligible") return { call: "NO PLAY", reason: (M && M.reason) || "ineligible" };
  const live = (options || []).filter((o) => o.odds > 1 && Number.isFinite(o.ev) && Number.isFinite(o.p));
  if (!live.length) return { call: "NO PLAY", reason: "no live price" };
  const best = live.slice().sort((a, b) => b.ev - a.ev)[0], base = { pick: best.label, side: best.side, line: best.line == null ? null : best.line, odds: best.odds, p: best.p, ev: best.ev, minEdge };
  if (!(best.ev >= minEdge)) return { call: "NO PLAY", reason: "best edge " + pct(best.ev) + " is below " + pct(minEdge), minEdge };
  const g = M.reliability && M.reliability.grade, missing = [];
  if (M.status !== "validated") missing.push("not yet validated on out-of-sample results");
  if (g !== "A" && g !== "B") missing.push("reliability " + (g || "?") + (M.reliability && M.reliability.weakest ? " (weakest: " + M.reliability.weakest.join(", ") + ")" : ""));
  if (missing.length) return { call: "NO PLAY", reason: missing.join("; "), minEdge };
  return Object.assign(base, { call: "PLAY", reason: "validated, reliability " + g + ", edge " + pct(best.ev) + " >= " + pct(minEdge) });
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
  const [st, profiles, evidence, book] = await Promise.all([ratingState(env), getJson(env, "profiles.json", { leagues: {} }), getJson(env, "evidence.json", null), loadBook(env)]);
  const u = await loadGen(env, st.active, league), has = (k) => u.has(k);
  const head = { eventId: fx.eventId, league, start: fx.t, home: fx.h, away: fx.a, asOf: now, model: MODEL_VERSION, data: DATA_VERSION };
  const refuse = (reason, extra) => Object.assign(head, extra || {}, { markets: Object.fromEntries(["winner", "firstGame", "total"].map((k) => [k, { status: "ineligible", reason, verdict: { call: "NO PLAY", reason } }])) });
  /* Identity first: a player whose name is shared by two ids, or whose id contradicts the name's link, gets no numbers. */
  const kA = predictKey(fx.h, league, book, has), kB = predictKey(fx.a, league, book, has);
  if (kA.blocked || kB.blocked) return refuse("identity: " + [kA.blocked, kB.blocked].filter(Boolean).join("; "), { identity: { home: kA, away: kB } });
  if (st.active == null) return refuse(st.build ? "ratings are being built for the first time" : "ratings not built yet (waiting for the history backfill)", { ratingsState: st.build ? "building" : "waiting" });
  const prof = profiles.value.leagues && profiles.value.leagues[league];
  let bo = fx.bo && fx.bo.bestOf, boSource = bo ? "sportybet" : null;
  if (!bo && !(fx.bo && fx.bo.conflict) && prof && prof.bestOf) { bo = prof.bestOf; boSource = "league-profile (" + prof.n + " finals, " + (100 * prof.share).toFixed(1) + "% one format)"; }
  const fmt = bo ? formatFromBestOf(bo) : null;
  const idA = kA.key, idB = kB.key, prior = u.matchup(idA, idB, now);
  const ev = evidence.value && evidence.value.leagues && evidence.value.leagues[league] || {};
  const passes = (mk) => !!(ev[mk] && ev[mk].pass === true && ev[mk].model === MODEL_VERSION);
  const p = predictMatch(prior, fmt || formatFromBestOf(5), u.params);
  const out = Object.assign(head, {
    identity: { home: { key: idA, via: kA.via }, away: { key: idB, via: kB.via } }, ratingsGen: st.active, ratingsRebuilding: !!st.build,
    params: { fitted: !!u.params.fitted, fittedAt: u.params.fittedAt || null }, format: { bestOf: bo || null, source: boSource || (fx.bo && fx.bo.conflict ? "conflicting provider values" : "unresolved") },
    ratings: { home: u.rating(idA), away: u.rating(idB), diff: { mean: prior.m, sd: Math.sqrt(prior.V) } },
    markets: {},
  });
  const status = (mk, needsFormat) => needsFormat && !fmt ? { status: "ineligible", reason: "best-of unresolved" } : passes(mk) ? { status: "validated" } : { status: "unvalidated", reason: "no out-of-sample evidence for " + league + " / " + mk };
  out.markets.winner = Object.assign(status("winner", true), { pHome: p.winner.pA, pAway: p.winner.pB, intervalHome: p.winner.intervalA, reliability: reliability(prior, fx, passes("winner"), [idA, idB]) });
  if (fx.lines && fx.lines.winner && fx.lines.winner.home && fx.lines.winner.away) { const w = fx.lines.winner, nv = w.home.odds && w.away.odds ? noVig(w.home.odds, w.away.odds) : null; out.markets.winner.book = { home: w.home.odds, away: w.away.odds, homeId: w.home.outcomeId, awayId: w.away.outcomeId, noVigHome: nv ? nv.a : null, margin: nv ? nv.margin : null }; out.markets.winner.ev = { home: w.home.odds ? p.winner.pA * w.home.odds - 1 : null, away: w.away.odds ? p.winner.pB * w.away.odds - 1 : null }; }
  out.markets.firstGame = Object.assign(status("firstGame", false), { mean: p.firstGame.mean, median: p.firstGame.median, sd: p.firstGame.sd, fair: fairLine(p.firstGame.dist), pmf: p.firstGame.pmf, lines: (fx.lines && fx.lines.first || []).map((l) => priceTotal(p.firstGame.dist, l)), reliability: reliability(prior, fx, passes("firstGame"), [idA, idB]) });
  out.markets.total = Object.assign(status("total", true), fmt ? { mean: p.total.mean, median: p.total.median, sd: p.total.sd, fair: fairLine(p.total.dist), games: p.total.games, pmf: p.total.pmf, lines: (fx.lines && fx.lines.total || []).map((l) => priceTotal(p.total.dist, l)) } : {}, { reliability: reliability(prior, fx, passes("total"), [idA, idB]) });
  const minEdge = (mk) => (ev[mk] && Number.isFinite(Number(ev[mk].minEdge)) ? Number(ev[mk].minEdge) : DEFAULT_MIN_EDGE);
  const W = out.markets.winner;
  W.verdict = verdict(W, W.book ? [{ label: "Home: " + fx.h.name, side: "home", p: W.pHome, odds: W.book.home, ev: W.ev.home }, { label: "Away: " + fx.a.name, side: "away", p: W.pAway, odds: W.book.away, ev: W.ev.away }] : [], minEdge("winner"));
  for (const mk of ["firstGame", "total"]) { const M = out.markets[mk]; M.verdict = verdict(M, (M.lines || []).flatMap((l) => [{ label: "Over " + l.line, side: "over", line: l.line, p: l.model.over, odds: l.book.over, ev: l.ev.over }, { label: "Under " + l.line, side: "under", line: l.line, p: l.model.under, odds: l.book.under, ev: l.ev.under }]), minEdge(mk)); }
  return out;
}

/* Ledger: the first and the latest prediction per fixture, per UTC day of the start time. */
export async function recordPrediction(env, pred) {
  const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === "pmf" ? undefined : v)));
  await update(env, "preds/" + dayOf(pred.start) + ".json", { rows: {} }, (d) => { const e = d.rows[pred.eventId] || {}; if (!e.first) e.first = strip(pred); e.last = strip(pred); d.rows[pred.eventId] = e; return d; });
}
