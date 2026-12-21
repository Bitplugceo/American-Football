/* The routes index.html reads (American football, AF-ENGINE-V1, 21 Dec 2026). Nothing a user does on the page reaches
   SportyBet: every answer comes from copies this worker keeps in R2, refreshed by the cron through the gate (gate.js,
   shared with the ice hockey engine: one SportyBet request at a time, at least 10 minutes apart).

     GET /sporty/af/list?league=nfl,ncaaf   {ok, bizCode:10000, data:{tournaments:[{id,name,categoryName,key,events:[SportyBet events + markets]}]}}
                                        not-started events from the upcoming snapshot; each event carries `espn` (the ESPN game it
                                        was matched to: id, home/away team ids, swapped) when exactly one ESPN game fits
     GET /sporty/af/event?id=           {ok, data: one snapshot event, checkedAt}
     GET /af/history?league=&home=&away=&before=   both teams' last 10 finals, the finals behind their opponents' strengths, league numbers
     GET /af/h2h?league=&home=&away=&before=       latest 5 meetings (stored finals, then older seasons from ESPN, edge cached)
     GET /af/finals?league=&from=&to=       stored finals (compact rows; days YYYY-MM-DD, at most 31)
     POST /sporty/book, GET /sporty/booking?code=   Book on SportyBet / booking-code lookup (book.js, gate booking lane)
     GET /af/health                     build, gate, what SportyBet accepted, snapshot, ESPN store, last cron jobs
     GET /af/thresholds, POST /af/learn the automatic learner (learn.js), routed before this module
     GET/POST /af/picks                 tracked picks, stored and settled by the worker (picks.js)

   Cron (every 5 minutes): ESPN reads (espn.js, never SportyBet), then at most ONE SportyBet request, only when the gate
   is free: the upcoming list of American football (sr:sport:16) with the five markets the engine predicts.
   SportyBet's results list is not read at all: finals come from ESPN, so every SportyBet turn goes to the lines. */
import { sbJson, gateStatus, gateMode, GAP_MS } from "./gate.js";
import { getJson, putJson, hasStore, PREFIX } from "./store.js";
import { cleanSelections, bookSelections, bookingLookup } from "./book.js";
import { cbStep, cbKeyed, snapshotAgeMs, withSupplement, SB_FRESH_MS, SUP_KEY } from "./cb-fallback.js"; /* AF-CB-FALLBACK-V1 */
import { AF_LEAGUES, LEAGUE_BY_KEY, loadFinals, loadSched, matchGame, lastGames, gamesOf, leagueNumbers, headToHead, espnState, validFinal } from "./espn.js";

export const LEGACY_BUILD = "af-routes-1.0.0";
export const SPORT = "sr:sport:16";
/* 225 total (incl. overtime), 68 1st half total, 227 / 228 home / away team total (incl. overtime), 223 handicap (incl. overtime):
   the basketball engine's market ids, which Betradar uses for American football too */
export const LIST_MARKETS = "225,68,227,228,223";
export const SNAP_EVERY = 20 * 60e3, DAY = 864e5, MAX_WINDOW_PAGES = 10;
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const tournamentsOf = (body) => { const d = body && body.data; return Array.isArray(d) ? d : (d && Array.isArray(d.tournaments) ? d.tournaments : []); };

/* Which league a SportyBet tournament is, by its name (ids are learnt and shown on /af/health). Preseason, other
   countries' leagues (CFL, UFL, Europe) and anything unrecognised are counted as "other" and never predicted. */
export function leagueOfName(cat, name) {
  const c = String(cat || "").toLowerCase(), n = String(name || "").toLowerCase();
  if (/pre-?season|exhibition|all[- ]?star|pro bowl/.test(n)) return null;
  if (c && !/usa|united states|america|international/.test(c)) return null;
  if (/^nfl\b|\bnfl$|national football league/.test(n)) return LEAGUE_BY_KEY.nfl;
  if (/ncaa|college|fbs|bowl/.test(n) && !/fcs|division ii|div\.? ii|women/.test(n)) return LEAGUE_BY_KEY.ncaaf;
  return null;
}
export function leagueOf(t, ev) {
  const c = ev && ev.sport && ev.sport.category;
  if (t) return leagueOfName(t.categoryName, t.name);
  return c ? leagueOfName(c.name, c.tournament && c.tournament.name) : null;
}

/* ---------- compact copies (only the fields the page reads) ---------- */
/* Design: lines only. SportyBet's side prices are read once, here, to mark the most balanced line of each market as the
   main one (favourite 1), and are then dropped: nothing after this point holds a price */
export function linesOnly(markets) {
  const best = {}, P = (o) => Number(o && o.odds);
  markets.forEach((m, i) => {
    const [a, b] = (m && m.outcomes) || []; if (!(P(a) > 1 && P(b) > 1)) return;
    const d = Math.abs(1 / P(a) - 1 / P(b)), k = String(m.id); if (!best[k] || d < best[k].d - 1e-9) best[k] = { d, i };
  });
  return markets.map((m, i) => {
    const k = String(m.id), o = Object.assign({}, m); if (best[k]) o.favourite = best[k].i === i ? 1 : 0;
    if (Array.isArray(m.outcomes)) o.outcomes = m.outcomes.map((x) => { const y = Object.assign({}, x); delete y.odds; delete y.probability; return y; });
    return o;
  });
}
const UPCOMING_KEEP = ["eventId", "gameId", "productStatus", "estimateStartTime", "status", "matchStatus", "homeTeamId", "homeTeamName", "awayTeamId", "awayTeamName", "bookingStatus", "markets", "eventSource"];
export function compactUpcoming(ev, t) {
  const o = {}; UPCOMING_KEEP.forEach((k) => { if (ev[k] !== undefined) o[k] = ev[k]; });
  if (Array.isArray(o.markets)) o.markets = linesOnly(o.markets);
  const c = ev.sport && ev.sport.category;
  o.sport = { id: SPORT, name: "American Football", category: { name: (t && t.categoryName) || (c && c.name) || "", tournament: { id: String((t && t.id) || (c && c.tournament && c.tournament.id) || ""), name: (t && t.name) || (c && c.tournament && c.tournament.name) || "" } } };
  return o;
}

/* ---------- R2 keys ---------- */
const K = { state: "sb/state.json", snap: "sb/snapshot.json", list: (k) => "sb/list/" + k + ".json" };
async function getText(env, key) { if (!hasStore(env)) return null; const o = await env.TT_BUCKET.get(PREFIX + key); return o ? o.text() : null; }
async function putText(env, key, text) { return env.TT_BUCKET.put(PREFIX + key, text, { httpMetadata: { contentType: "application/json" } }); }

/* ---------- SportyBet request ---------- */
/* Bigger pages, fewer requests: page 1 asks for BIG_PAGE rows; if SportyBet sends more than 100, every later read uses
   BIG_PAGE; if it sends 100 of more than 100, or refuses the size, reads stay at 100. No extra request is spent. */
export const BIG_PAGE = 200;
export function pageSizeFor(caps, page) { const c = caps && caps.upcomingPageSize; return c || (page === 1 ? BIG_PAGE : 100); }
export function learnPageSize(caps, asked, rows, total) {
  if (!caps || caps.upcomingPageSize || asked !== BIG_PAGE) return;
  if (rows > 100) caps.upcomingPageSize = BIG_PAGE; else if (total > 100) caps.upcomingPageSize = 100;
}
const rowsOf = (body) => tournamentsOf(body).reduce((n, t) => n + ((t && t.events) || []).length, 0);
export const upcomingPath = (page, size) => "factsCenter/pcUpcomingEvents?sportId=" + encodeURIComponent(SPORT) + "&marketId=" + LIST_MARKETS + "&pageSize=" + (size || 100) + "&pageNum=" + page;

/* ---------- the upcoming snapshot ---------- */
/* Merge one page into the snapshot (pure). Our two leagues only; every other tournament is counted for /af/health, and
   the ids SportyBet gave our leagues are remembered there too. */
export function mergeUpcoming(snap, body, page, at, pageSize) {
  const s = snap && snap.v === 2 ? snap : { v: 2, pages: {}, totalNum: 0, nPages: 1, other: {}, tids: {} };
  const events = [], other = {};
  tournamentsOf(body).forEach((t) => (t.events || []).forEach((ev) => {
    const L = leagueOf(t, ev);
    if (!L) { const n = (t.categoryName || "?") + " - " + (t.name || "?"); other[n] = (other[n] || 0) + 1; return; }
    s.tids[L.key + "|" + (t.categoryName || "") + " - " + (t.name || "")] = String(t.id || "");
    if (ev && ev.eventId) events.push(Object.assign(compactUpcoming(ev, t), { lk: L.key }));
  }));
  s.totalNum = Number(body && body.data && body.data.totalNum) || 0;
  s.nPages = Math.max(1, Math.min(MAX_WINDOW_PAGES, Math.ceil(s.totalNum / (pageSize || 100))));
  s.pages[page] = { at, events };
  Object.keys(s.pages).forEach((p) => { if (Number(p) > s.nPages) delete s.pages[p]; });
  if (page === 1) s.other = other; else Object.entries(other).forEach(([k, v]) => { s.other[k] = (s.other[k] || 0) + v; });
  s.at = at; s.next = page >= s.nPages ? 1 : page + 1;
  if (page === 1) s.cycleAt = at;
  return s;
}
/* All snapshot events, newest copy of each, not started yet, by league key. */
export function snapshotByLeague(snap, now) {
  const best = new Map();
  Object.values(snap && snap.pages || {}).forEach((pg) => (pg.events || []).forEach((ev) => { const cur = best.get(ev.eventId); if (!cur || cur.at < pg.at) best.set(ev.eventId, { at: pg.at, ev }); }));
  const out = {}; AF_LEAGUES.forEach((l) => { out[l.key] = []; });
  for (const { at, ev } of best.values()) {
    if (!(Number(ev.estimateStartTime) > (now || Date.now()))) continue;
    if (out[ev.lk]) out[ev.lk].push(Object.assign({}, ev, { checkedAt: at }, Array.isArray(ev.markets) ? { markets: linesOnly(ev.markets) } : null));
  }
  Object.values(out).forEach((a) => a.sort((x, y) => x.estimateStartTime - y.estimateStartTime));
  return out;
}
/* tag each event with its ESPN game (pure): exactly one ESPN game with both teams, within 6 h; otherwise espn: null */
export function tagEspn(events, games) {
  let matched = 0; const unmatched = [];
  const out = events.map((ev) => {
    const m = matchGame(games, ev.homeTeamName, ev.awayTeamName, Number(ev.estimateStartTime));
    if (!m) { unmatched.push(ev.homeTeamName + " v " + ev.awayTeamName); return Object.assign({}, ev, { espn: null }); }
    matched++;
    const g = m.g;
    return Object.assign({}, ev, { espn: { id: g.id, home: m.swapped ? g.a.id : g.h.id, away: m.swapped ? g.h.id : g.a.id, homeName: m.swapped ? g.a.n : g.h.n, awayName: m.swapped ? g.h.n : g.a.n, swapped: m.swapped, ns: !!g.ns } });
  });
  return { events: out, matched, unmatched: unmatched.slice(0, 40) };
}
const listText = (L, events, at, tid) => JSON.stringify({ id: tid || "", key: L.key, name: L.name.split(" - ").slice(1).join(" - "), categoryName: L.name.split(" - ")[0], at, events });
export async function writeLists(env, snap) {
  const now = Date.now(), by = snapshotByLeague(snap, now), res = {};
  /* Cloudbet's games are always in the lists; the snapshot's line is used only while fresh (cb-fallback.js) */
  const sup = cbKeyed(env) ? (await getJson(env, SUP_KEY, null)).value : null;
  for (const L of AF_LEAGUES) {
    const games = (await loadSched(env, L.key)).concat(await loadFinals(env, L.key));
    const evs = withSupplement(by[L.key], sup, L.key, now);
    const tagged = tagEspn(evs, games);
    const tid = Object.entries((snap && snap.tids) || {}).filter(([k]) => k.startsWith(L.key + "|")).map(([, v]) => v)[0] || "";
    await putText(env, K.list(L.key), listText(L, tagged.events, Math.max(Number(snap && snap.at) || 0, Number(sup && sup.at) || 0) || null, tid));
    res[L.key] = { events: tagged.events.length, cloudbet: tagged.events.filter((e) => e.src === "cloudbet").length, espnMatched: tagged.matched, unmatched: tagged.unmatched };
  }
  return res;
}

/* ---------- the cron: one SportyBet request at most ---------- */
const freshState = () => ({ v: 2, caps: {}, snap: { cycleAt: 0, page: 1 }, jobs: [] });
/* the next page of the upcoming list once the list is due (every SNAP_EVERY, stretched with the gate's gap), or the
   rest of a list being paged; null when nothing is due */
export function nextJob(state, now, gapMs) {
  const stretch = Math.max(1, (Number(gapMs) || GAP_MS) / GAP_MS), sn = state.snap || {};
  if (sn.page > 1) return { kind: "snapshot", page: sn.page };
  if (now - (sn.cycleAt || 0) >= SNAP_EVERY * stretch) return { kind: "snapshot", page: 1 };
  return null;
}
async function runJob(env, state, job, now) {
  const opt = { kind: job.kind, reuseMs: 0, maxWaitMs: 60e3 };
  const size = pageSizeFor(state.caps, job.page);
  const r = await sbJson(env, upcomingPath(job.page, size), opt);
  if (!r.body) { if (size === BIG_PAGE && /^sportybet_bizcode_/.test(String(r.error))) state.caps.upcomingPageSize = 100; return { ok: false, page: job.page, error: r.error, reason: r.reason }; }
  learnPageSize(state.caps, size, rowsOf(r.body), Number(r.body.data && r.body.data.totalNum) || 0);
  const snap = mergeUpcoming((await getJson(env, K.snap, null)).value, r.body, job.page, r.at || now, state.caps.upcomingPageSize || 100);
  if (job.page === 1) snap.sample = sampleOf(r.body);
  await putJson(env, K.snap, snap);
  state.snap = { cycleAt: job.page === 1 ? now : (state.snap.cycleAt || now), page: snap.next, nPages: snap.nPages, totalNum: snap.totalNum };
  return { ok: true, page: job.page, nPages: snap.nPages, totalNum: snap.totalNum, lists: await writeLists(env, snap) };
}
/* for /af/health: the market ids, specifiers and outcome ids SportyBet sent for the first event of each of our leagues
   (so the page's market parsing can be checked against a real answer) */
export function sampleOf(body) {
  const out = {};
  tournamentsOf(body).forEach((t) => (t.events || []).forEach((ev) => {
    const L = leagueOf(t, ev); if (!L || out[L.key]) return;
    out[L.key] = { tournament: (t.categoryName || "") + " - " + (t.name || ""), event: ev.homeTeamName + " v " + ev.awayTeamName, markets: (ev.markets || []).slice(0, 40).map((m) => ({ id: m.id, desc: m.desc || m.name || "", specifier: m.specifier || "", status: m.status, outcomes: (m.outcomes || []).map((o) => (o.id || "") + ":" + (o.desc || "")).slice(0, 4) })) };
  }));
  return out;
}
export async function legacyCron(env, when, espnStep) {
  if (!hasStore(env)) return { skipped: "no_r2_binding" };
  const now = when || Date.now(), out = {};
  if (espnStep) { try { out.espn = await espnStep(env, now); } catch (e) { out.espn = { error: String(e && e.message || e) }; } }
  /* Cloudbet first, before the SportyBet gate is asked: the lists never wait for SportyBet */
  try {
    const s0 = (await getJson(env, K.snap, null)).value, snap0 = s0 && s0.v === 2 ? s0 : null;
    out.cloudbet = await cbStep(env, now, snap0, leagueOfName);
    if (out.cloudbet.changed) { delete out.cloudbet.changed; out.lists = await writeLists(env, snap0); }
  } catch (e) { out.cloudbet = { error: String(e && e.message || e) }; }
  const g = await gateStatus(env);
  if (now < (g.pausedUntil || 0)) return Object.assign(out, { skipped: "gate_paused", until: g.pausedUntil });
  if ((g.nextAt || 0) - now > 55e3) return Object.assign(out, { skipped: "gate_busy", nextAt: g.nextAt });
  const state = Object.assign(freshState(), (await getJson(env, K.state, null)).value || {});
  if (state.v !== 2) Object.assign(state, freshState());
  const job = nextJob(state, now, g.gapMs);
  if (!job) {
    /* nothing due from SportyBet: re-tag the lists, so ESPN games read since the last list are matched */
    const snap = (await getJson(env, K.snap, null)).value;
    if (snap && snap.v === 2) out.lists = await writeLists(env, snap);
    return Object.assign(out, { job: null });
  }
  let res; try { res = await runJob(env, state, job, now); } catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
  state.jobs = [{ at: now, kind: job.kind, page: job.page || null, res }].concat(state.jobs || []).slice(0, 30);
  await putJson(env, K.state, state);
  return Object.assign(out, { job: job.kind, res });
}

/* ---------- routes ---------- */
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-AF-Admin, X-AF-Key, X-TT-Admin, X-TT-Key, X-Engine-Proxy-Token" };
const textRes = (text, status, extra) => new Response(text, { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS, extra || {}) });
const jres = (o, status) => textRes(JSON.stringify(o), status);
/* the league is ?league= (?lk= is the PIN lock's token, engine-lock.js) */
const lksOf = (url) => { const a = String(url.searchParams.get("league") || "").split(",").map((s) => s.trim()).filter((k) => LEAGUE_BY_KEY[k]); return a.length ? a : AF_LEAGUES.map((l) => l.key); };
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));

async function listRoute(url, env) {
  const texts = (await Promise.all(lksOf(url).map((k) => getText(env, K.list(k))))).filter(Boolean);
  if (!texts.length) return jres({ ok: false, error: "snapshot_not_built_yet", message: "The worker has not built its fixture list yet; it refreshes every few minutes." }, 503);
  return textRes('{"ok":true,"bizCode":10000,"data":{"tournaments":[' + texts.join(",") + "]}}");
}
async function eventRoute(url, env) {
  const id = String(url.searchParams.get("id") || url.searchParams.get("eventId") || "").trim();
  if (!id) return jres({ ok: false, error: "id_required" }, 400);
  const want = new Set([id, /^\d+$/.test(id) ? "sr:match:" + id : id]);
  for (const L of AF_LEAGUES) {
    const t = await getText(env, K.list(L.key)); if (!t || !t.includes(id)) continue;
    let o = null; try { o = JSON.parse(t); } catch (_e) { continue; }
    const ev = (o.events || []).find((e) => want.has(String(e.eventId)) || String(e.gameId) === id);
    if (ev) return jres({ ok: true, data: ev, checkedAt: ev.checkedAt || o.at, source: "worker-snapshot" });
  }
  return jres({ ok: false, error: "event_not_in_snapshot", message: "This match is not in the worker's fixture list (it may have started, or it appeared after the last refresh)." }, 404);
}
async function historyRoute(url, env) {
  const L = LEAGUE_BY_KEY[String(url.searchParams.get("league") || "")], home = String(url.searchParams.get("home") || ""), away = String(url.searchParams.get("away") || "");
  const before = Number(url.searchParams.get("before")) || Date.now(), n = Math.max(1, Math.min(15, Number(url.searchParams.get("n")) || 10));
  if (!L || !home || !away || home === away) return jres({ ok: false, error: "league_home_away_required" }, 400);
  const finals = await loadFinals(env, L.key), st = await espnState(env), ls = (st.leagues || {})[L.key] || {};
  const hA = lastGames(finals, home, before, n), aA = lastGames(finals, away, before, n);
  /* the opponents' own last n games too, so each team's numbers can be adjusted for who it played */
  const opp = new Set(hA.concat(aA).map((g) => g.opp)), oppGames = {};
  opp.forEach((tid) => { oppGames[tid] = lastGames(finals, tid, before, n); });
  return jres({ ok: true, lk: L.key, league: L.name, before, n, home: hA, away: aA, opponents: oppGames, numbers: leagueNumbers(finals.filter((r) => r.t < before)),
    store: { finals: finals.length, first: finals.length ? finals[0].t : null, last: finals.length ? finals[finals.length - 1].t : null, backTo: ls.backTo || null, recentAt: ls.recentAt || null } });
}
async function h2hRoute(url, env) {
  const L = LEAGUE_BY_KEY[String(url.searchParams.get("league") || "")], home = String(url.searchParams.get("home") || ""), away = String(url.searchParams.get("away") || "");
  const before = Number(url.searchParams.get("before")) || Date.now();
  if (!L || !home || !away || home === away) return jres({ ok: false, error: "league_home_away_required" }, 400);
  const r = await headToHead(env, L, home, away, before);
  return jres({ ok: true, lk: L.key, home, away, meetings: r.meetings, errors: r.errors, espnRequests: r.requests });
}
async function finalsRoute(url, env) {
  const L = LEAGUE_BY_KEY[String(url.searchParams.get("league") || "")];
  const to = isDay(url.searchParams.get("to")) ? url.searchParams.get("to") : dayOf(Date.now()), from = isDay(url.searchParams.get("from")) ? url.searchParams.get("from") : dayOf(Date.parse(to) - 6 * DAY);
  if (!L) return jres({ ok: false, error: "league_required" }, 400);
  const a = Date.parse(from + "T00:00:00Z"), b = Date.parse(to + "T00:00:00Z") + DAY;
  if (!(b > a) || b - a > 31 * DAY) return jres({ ok: false, error: "max_31_days" }, 400);
  const rows = (await loadFinals(env, L.key)).filter((r) => r.t >= a && r.t < b);
  return jres({ ok: true, lk: L.key, from, to, n: rows.length, rows });
}
async function healthRoute(env, build) {
  const [st, snapRaw, es] = await Promise.all([getJson(env, K.state, null), getJson(env, K.snap, null), espnState(env)]);
  const s = st.value || freshState(), snap = snapRaw.value && snapRaw.value.v === 2 ? snapRaw.value : null;
  const byLg = snap ? snapshotByLeague(snap, Date.now()) : null, espn = {};
  for (const L of AF_LEAGUES) {
    const f = await loadFinals(env, L.key), sc = await loadSched(env, L.key), ok = f.filter(validFinal);
    espn[L.name] = { finals: ok.length, first: ok.length ? dayOf(ok[0].t) : null, last: ok.length ? dayOf(ok[ok.length - 1].t) : null, scheduled: sc.length, state: (es.leagues || {})[L.key] || null };
  }
  return jres({ ok: true, build, routes: LEGACY_BUILD, sport: SPORT, markets: LIST_MARKETS, store: hasStore(env), gate: Object.assign({ mode: gateMode(env), baseGapMin: GAP_MS / 60e3 }, await gateStatus(env)), caps: s.caps,
    snapshot: snap ? { at: snap.at, totalNum: snap.totalNum, nPages: snap.nPages, pagesHeld: Object.keys(snap.pages || {}).length, upcoming: byLg ? Object.fromEntries(AF_LEAGUES.map((L) => [L.name, byLg[L.key].length])) : null, tournaments: snap.tids, otherTournaments: snap.other, sample: snap.sample || null } : null,
    espn, cloudbet: await cbHealth(env, snap), jobs: (s.jobs || []).slice(0, 12) });
}
/* AF-CB-FALLBACK-V1: what /af/health says about the Cloudbet backup */
async function cbHealth(env, snap) {
  const now = Date.now(), age = snapshotAgeMs(snap, now), sup = (await getJson(env, SUP_KEY, null)).value;
  return { keyed: cbKeyed(env), sportyBetFreshMin: SB_FRESH_MS / 60e3, snapshotAgeMin: Number.isFinite(age) ? Math.round(age / 60e3) : null, inUse: cbKeyed(env),
    supplement: sup ? { at: sup.at, games: sup.n, reads: sup.reads, skipped: sup.skipped, errors: sup.errors, byLeague: AF_LEAGUES.reduce((o, L) => { o[L.key] = (sup.events || []).filter((e) => e.lk === L.key).length; return o; }, {}) } : null };
}
/* Returns a Response for the page's routes, or null when the path is not one of them. */
export async function legacyRoute(request, env, ctx, build) {
  const url = new URL(request.url), p = url.pathname;
  if (p === "/af/health") return healthRoute(env, build);
  if (p === "/sporty/book" || p === "/sporty/booking") {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Max-Age": "86400" }, CORS) });
    if (p === "/sporty/booking") { if (request.method !== "GET") return jres({ ok: false, error: "method_not_allowed" }, 405); const r = await bookingLookup(env, url.searchParams.get("code")); const st = r.status; delete r.status; return jres(r, st); }
    if (request.method !== "POST") return jres({ ok: false, error: "method_not_allowed" }, 405);
    let body = null; try { body = await request.json(); } catch (_e) {}
    const c = cleanSelections(body && body.selections); if (c.error) return jres({ ok: false, error: c.error }, 400);
    const r = await bookSelections(env, c.selections); const st = r.status; delete r.status; return jres(r, st);
  }
  if (!["/sporty/af/list", "/sporty/af/event", "/af/history", "/af/h2h", "/af/finals"].includes(p)) return null;
  if (!hasStore(env)) return jres({ ok: false, error: "no_r2_binding" }, 503);
  if (p === "/sporty/af/list") return listRoute(url, env);
  if (p === "/sporty/af/event") return eventRoute(url, env);
  if (p === "/af/history") return historyRoute(url, env);
  if (p === "/af/h2h") return h2hRoute(url, env);
  return finalsRoute(url, env);
}
