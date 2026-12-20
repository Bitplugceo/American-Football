/* The routes index.html reads (the old tt-engine worker's contract; that worker is gone, every route answered
   Cloudflare error 1042). Nothing a user does on the page reaches SportyBet: every answer comes from copies this
   worker keeps in R2, refreshed by the cron through the gate (gate.js), which lets one SportyBet request out at most
   every 10 minutes (the limit the tennis worker measured on 17 Dec 2026).

     GET /sporty/tt/list?tids=a,b       {ok, bizCode:10000, data:{tournaments:[{id,name,categoryName,events:[SportyBet events + markets]}]}}
                                        not-started events of those tournaments from the upcoming snapshot (tids empty: all five)
     GET /sporty/tt/event?id=           {ok, data: one snapshot event (SportyBet shape, markets 186/238/247/248), checkedAt}
     GET /sporty/tt/results?start=&end=&page=&tids=
                                        stored Setka Cup finals in eventResultList shape. Page 1 carries every row of the window
                                        (pageSize says how many); later pages are empty
     POST /sporty/book, GET /sporty/booking?code=   Book on SportyBet / booking-code lookup (book.js, gate booking lane)
     GET /sr/gismo/<path>               Sportradar gismo pass-through (edge cached)
     GET /tt/health                     build, gate, what SportyBet accepted, snapshot and results coverage, last cron jobs
     GET /tt/results                    {ok, rows: []}  (the page's archive call; the page rebuilds from /sporty/tt/results)
     /tt/history /tt/offsets            {ok:false} so the page uses its own fallbacks at once
     GET /tt/thresholds, POST /tt/learn the automatic learner (learn.js, TT-LEARN-V1), routed before this module
     GET/POST /tt/picks                 tracked picks, stored and settled by the worker (picks.js)

   Cron (every 5 minutes; at most ONE SportyBet request per run, and only when the gate is free):
     1. probe, once: does SportyBet honour several tournamentId values in one request (results and upcoming)?
        If yes, one request covers all leagues; if not, one league per request.
     2. otherwise the most overdue job: the upcoming snapshot (every 20 min), recent Setka finals (every 30 min),
        else backfill of older Setka finals, newest day first, back to BACK_DAYS. */
import { sbJson, gateStatus, gateMode, GAP_MS } from "./gate.js";
import { getJson, putJson, hasStore, update, PREFIX } from "./store.js";
import { cleanSelections, bookSelections, bookingLookup } from "./book.js";
import { cbFixtures, buildCloudbetEvents, FALLBACK_AGE_MS } from "./cb-fallback.js"; /* TT-CB-FALLBACK-V1 */
import { gismoDay } from "./sources.js";

export const LEGACY_BUILD = "tt-legacy-routes-1.0.0";
export const SPORT = "sr:sport:20";
export const LIST_MARKETS = "186,238,247,248"; /* winner, total points, game totals (gamenr=1 = first game), first-game odd/even */
export const LEAGUES = [
  { key: "czech_liga_pro", name: "Czechia - Czech Liga Pro", tid: "sr:tournament:36349", results: false },
  { key: "tt_elite_series", name: "International - TT Elite Series", tid: "sr:tournament:36377", results: false },
  { key: "czechia_setka_cup", name: "Czechia - Setka Cup", tid: "sr:tournament:BOjA9suwrRkalOvNR2CJm-g-1017", results: true },
  { key: "moldova_setka_cup", name: "Moldova - Setka Cup", tid: "sr:tournament:BOjA9suwrRkalOvNR2CJm-g-BcTtBBBFDQUWdehQXOA7aZw", results: true },
  { key: "ukraine_setka_cup", name: "Ukraine - Setka Cup", tid: "sr:tournament:BOjA9suwrRkalOvNR2CJm-g-B||-im7UeSR6||PVvnM9H1g", results: true }
];
export const SETKA = LEAGUES.filter((l) => l.results);
export const SNAP_EVERY = 20 * 60e3, RECENT_EVERY = 30 * 60e3, BACK_DAYS = 90, DAY = 864e5;
/* each recent window starts this long before the last one ended: a final that was still being played when the last
   window was read (a Setka match takes 20-40 min, and some start late) is read again once it has ended */
export const RECENT_OVERLAP = 90 * 60e3;
/* until the backfill reaches FIRST_BACK_DAYS (enough for a last 10 in Setka, where players play in blocks a few days
   apart), the match list gets at most SNAP_SHARE_EARLY of the requests, so the history builds faster */
export const FIRST_BACK_DAYS = 14, SNAP_SHARE_EARLY = 0.34;
/* TT-BACKFILL-TURN-V1 (19 Dec 2026, owner: "table tennis has never predicted a single game ... not even shadow").
   With the gate's 10-min floor shared with ice hockey, table tennis gets about one SportyBet request every 20 min, and the
   recent finals (due every 30 min, 2 pages each) took nearly all of them: the backfill never ran, the archive stayed at
   9 days, and every player with fewer than 10 stored games was predicted NO-HIST (never a play). Until the archive
   reaches BACK_TURN_DAYS, one request in every BACK_TURN_EVERY goes to the backfill. Same number of SportyBet requests. */
export const BACK_TURN_DAYS = 30, BACK_TURN_EVERY = 3;
const MAX_WINDOW_PAGES = 30;
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const LEAGUE_BY_NAME = new Map(LEAGUES.map((l) => [norm(l.name), l]));
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const tournamentsOf = (body) => { const d = body && body.data; return Array.isArray(d) ? d : (d && Array.isArray(d.tournaments) ? d.tournaments : []); };

/* Which of our leagues a SportyBet tournament (or an event's sport.category) is: by id, else by "Category - Name". */
export function leagueOf(t, ev) {
  const id = String(t && t.id || ev && ev.sport && ev.sport.category && ev.sport.category.tournament && ev.sport.category.tournament.id || "");
  const byId = LEAGUES.find((l) => l.tid === id); if (byId) return byId;
  const c = ev && ev.sport && ev.sport.category;
  const name = (t && t.categoryName ? t.categoryName + " - " + t.name : "") || (c ? (c.name || "") + " - " + (c.tournament && c.tournament.name || "") : "");
  return LEAGUE_BY_NAME.get(norm(name)) || null;
}
const sportOf = (L) => { const [cat, ...rest] = L.name.split(" - "); return { id: SPORT, name: "Table Tennis", category: { name: cat, tournament: { id: L.tid, name: rest.join(" - ") } } }; };

/* ---------- compact copies (only the fields the page reads) ---------- */
const UPCOMING_KEEP = ["eventId", "gameId", "productStatus", "estimateStartTime", "status", "matchStatus", "homeTeamId", "homeTeamName", "awayTeamId", "awayTeamName", "bookingStatus", "markets", "eventSource"];
export function compactUpcoming(ev, L) { const o = {}; UPCOMING_KEEP.forEach((k) => { if (ev[k] !== undefined) o[k] = ev[k]; }); o.sport = sportOf(L); return o; }
const RESULT_KEEP = ["eventId", "gameId", "estimateStartTime", "status", "matchStatus", "homeTeamId", "homeTeamName", "awayTeamId", "awayTeamName", "setScore", "gameScore", "regularTimeScore"];
export function compactResult(ev, L) {
  const o = {}; RESULT_KEEP.forEach((k) => { if (ev[k] !== undefined && ev[k] !== null) o[k] = ev[k]; });
  if (Array.isArray(o.regularTimeScore) && Array.isArray(o.gameScore) && o.regularTimeScore.join() === o.gameScore.join()) delete o.regularTimeScore;
  o.sport = sportOf(L); return o;
}
/* in-play rows also appear in eventResultList; they are not finals and are not stored */
export const IN_PLAY = /^(set \d|game \d|\d(st|nd|rd|th) (set|game)|break|pause|started|in progress|not start)/i;
export const storable = (ev) => ev && ev.eventId && Number(ev.estimateStartTime) > 0 && !IN_PLAY.test(String(ev.matchStatus || "")) && String(ev.matchStatus || "") !== "";

/* A stored Setka final by event id, searched in the three Setka day files around its start (for the pick settler). */
export async function findStoredFinal(env, eventId, startMs) {
  const id = String(eventId || ""), t = Number(startMs) || Date.now();
  const days = [...new Set([dayOf(t - DAY), dayOf(t), dayOf(t + DAY)])];
  for (const L of SETKA) for (const d of days) {
    const txt = await getText(env, K.day(L.key, d)); if (!txt || txt.indexOf(id) < 0) continue;
    let rows = []; try { rows = JSON.parse(txt); } catch (_e) { rows = []; }
    const hit = (rows || []).find((r) => r && r.eventId === id); if (hit) return hit;
  }
  return null;
}
/* ---------- R2 keys ---------- */
const K = { state: "sb/state.json", snap: "sb/snapshot.json", list: (k) => "sb/list/" + k + ".json", day: (k, d) => "sb/res/" + k + "/" + d + ".json", index: (k) => "sb/res/" + k + "/index.json" };
async function getText(env, key) { if (!hasStore(env)) return null; const o = await env.TT_BUCKET.get(PREFIX + key); return o ? o.text() : null; }
async function putText(env, key, text) { return env.TT_BUCKET.put(PREFIX + key, text, { httpMetadata: { contentType: "application/json" } }); }

/* ---------- SportyBet request builders ---------- */
const tidParam = (tids) => "&tournamentId=" + encodeURIComponent(tids.join(","));
/* Bigger pages, fewer requests (owner order 18 Dec 2026: "accumulate past results faster" under the same limit): the
   first page of a read asks for BIG_PAGE rows. If SportyBet sends more than 100, every later read uses BIG_PAGE (half
   the requests for the same history and match list); if it sends 100 of more than 100, or refuses the size, the reads
   stay at 100. No extra request is spent finding out: the answer is a normal page 1 either way. */
export const BIG_PAGE = 200;
export function pageSizeFor(caps, kind, page) { const c = caps && caps[kind + "PageSize"]; return c || (page === 1 ? BIG_PAGE : 100); }
export function learnPageSize(caps, kind, asked, rows, total) {
  if (!caps || caps[kind + "PageSize"] || asked !== BIG_PAGE) return;
  if (rows > 100) caps[kind + "PageSize"] = BIG_PAGE; else if (total > 100) caps[kind + "PageSize"] = 100;
}
const rowsOf = (body) => tournamentsOf(body).reduce((n, t) => n + ((t && t.events) || []).length, 0);
export const upcomingPath = (tids, page, size) => "factsCenter/pcUpcomingEvents?sportId=" + encodeURIComponent(SPORT) + "&marketId=" + LIST_MARKETS + "&pageSize=" + (size || 100) + "&pageNum=" + page + (tids && tids.length ? tidParam(tids) : "");
export const resultsPath = (tids, start, end, page, size) => "factsCenter/eventResultList?sportId=" + encodeURIComponent(SPORT) + (tids && tids.length ? tidParam(tids) : "") + "&startTime=" + Math.floor(start) + "&endTime=" + Math.floor(end) + "&pageNum=" + page + "&pageSize=" + (size || 100);

/* ---------- the upcoming snapshot ---------- */
/* Merge one page into the snapshot (pure). Events of our five leagues only; every other tournament is counted for /tt/health. */
export function mergeUpcoming(snap, body, page, at, mode, pageSize) {
  const s = snap && snap.mode === mode ? snap : { mode, pages: {}, totalNum: 0, nPages: 1, other: {} };
  const events = [], other = {};
  tournamentsOf(body).forEach((t) => (t.events || []).forEach((ev) => {
    const L = leagueOf(t, ev);
    if (!L) { const n = (t.categoryName || "?") + " - " + (t.name || "?"); other[n] = (other[n] || 0) + 1; return; }
    if (ev && ev.eventId) events.push(compactUpcoming(ev, L));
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
  const out = {}; LEAGUES.forEach((l) => { out[l.key] = []; });
  for (const { at, ev } of best.values()) {
    if (!(Number(ev.estimateStartTime) > (now || Date.now()))) continue;
    const L = leagueOf(null, ev); if (L) out[L.key].push(Object.assign({}, ev, { checkedAt: at }));
  }
  Object.values(out).forEach((a) => a.sort((x, y) => x.estimateStartTime - y.estimateStartTime));
  return out;
}
const listText = (L, events, at) => JSON.stringify({ id: L.tid, name: L.name.split(" - ").slice(1).join(" - "), categoryName: L.name.split(" - ")[0], at, events });
async function writeLists(env, snap) {
  const by = snapshotByLeague(snap, Date.now());
  await Promise.all(LEAGUES.map((L) => putText(env, K.list(L.key), listText(L, by[L.key], snap.at))));
  return Object.fromEntries(LEAGUES.map((L) => [L.key, by[L.key].length]));
}

/* ---------- stored finals ---------- */
/* Merge rows into one day file (pure): by eventId, a later copy replaces an earlier one. */
export function mergeDay(rows, add) {
  const by = new Map((rows || []).map((r) => [r.eventId, r]));
  add.forEach((r) => by.set(r.eventId, r));
  return [...by.values()].sort((a, b) => a.estimateStartTime - b.estimateStartTime);
}
export async function ingestResults(env, body) {
  const byKeyDay = new Map(), seenOther = {}; let kept = 0;
  tournamentsOf(body).forEach((t) => (t.events || []).forEach((ev) => {
    const L = leagueOf(t, ev);
    if (!L || !L.results) { const n = (t.categoryName || "?") + " - " + (t.name || "?"); seenOther[n] = (seenOther[n] || 0) + 1; return; }
    if (!storable(ev)) return;
    const k = L.key + "|" + dayOf(Number(ev.estimateStartTime));
    if (!byKeyDay.has(k)) byKeyDay.set(k, []); byKeyDay.get(k).push(compactResult(ev, L)); kept++;
  }));
  const touched = {};
  for (const [k, rows] of byKeyDay) {
    const [key, d] = k.split("|");
    const cur = await getText(env, K.day(key, d));
    let prev = []; try { prev = cur ? JSON.parse(cur) : []; } catch (_e) { prev = []; }
    const next = mergeDay(prev, rows);
    await putText(env, K.day(key, d), JSON.stringify(next));
    (touched[key] = touched[key] || {})[d] = next.length;
  }
  for (const [key, days] of Object.entries(touched)) await update(env, K.index(key), { days: {} }, (ix) => { Object.assign(ix.days, days); ix.at = Date.now(); return ix; });
  return { kept, other: seenOther, days: touched };
}

/* ---------- the cron: one SportyBet request at most ---------- */
const freshState = () => ({ v: 1, caps: {}, snap: { cycleAt: 0, page: 1 }, streams: {}, jobs: [] });
export function streamsFor(state) {
  /* one stream for all Setka leagues when SportyBet honours several tournament ids in one request; else one per league;
     if SportyBet refuses a tournamentId on the results list altogether, one unfiltered stream (Setka rows kept on ingest) */
  if (state.caps.resultsMulti === true) return [{ id: "setka", tids: SETKA.map((l) => l.tid) }];
  if (state.caps.resultsSingle === false) return [{ id: "all", tids: [] }];
  return SETKA.map((l) => ({ id: l.key, tids: [l.tid] }));
}
/* recent finals: ONE request covers all three Setka leagues. With several ids honoured that is the backfill's own
   stream; otherwise an unfiltered read (every table tennis final in the window, Setka rows kept on ingest), which
   is one page where one request per league cost three. Measured on 18 Dec 2026: SportyBet answers about 6 requests
   an hour, so per-league recent reads kept Czechia and Moldova 90 min behind. */
export function recentStreams(state) {
  if (state.caps.resultsMulti === true || state.caps.resultsSingle === false) return streamsFor(state);
  return [{ id: "recent", tids: [] }];
}
export function upcomingTids(state) { return state.caps.upcomingMulti === true ? LEAGUES.map((l) => l.tid) : state.caps.upcomingMulti === false ? [] : LEAGUES.map((l) => l.tid); }
const todayStart = (now) => Date.parse(dayOf(now) + "T00:00:00Z");
/* Pick the next job (pure). Order: the two probes; a results window already being paged; recent finals that are due;
   then the snapshot, which may take at most SNAP_SHARE of the last 12 requests while older finals are still missing
   (on a big slate it would otherwise use every request and the backfill would never run); then the backfill, newest
   day first; with nothing else to do, the snapshot again. */
export const SNAP_SHARE = 0.5; export const SNAP_STALE = 75 * 60e3;
export function nextJob(state, now, gapMs) {
  /* SportyBet's limit is not fixed (17 Dec: refused at 10 min; the gate widened to 30). Every interval stretches with
     the gate's current gap, so recent finals and the snapshot keep their share and the backfill keeps moving. */
  const stretch = Math.max(1, (Number(gapMs) || GAP_MS) / GAP_MS);
  if (state.caps.resultsMulti === undefined) return { kind: "probe-results" };
  if (state.caps.upcomingMulti === undefined) return { kind: "probe-upcoming" };
  const sn = state.snap || {}, streams = streamsFor(state);
  const snapJob = { kind: "snapshot", page: sn.page > 1 ? sn.page : 1 };
  const snapDue = sn.page > 1 || now - (sn.cycleAt || 0) >= SNAP_EVERY * stretch;
  if (!sn.cycleAt || (sn.page > 1 && !sn.done)) return snapJob; /* the match list first (users see it at once), and finish its first pass */
  /* TT-SNAP-FRESH-V1 (20 Dec 2026): with the gate shared with ice hockey this engine gets one read every 20 min, and the
     finals (2 pages every 30 min) plus the backfill turn took all of them: the upcoming list went 6 h without a refresh,
     so no match had a line, nothing was predicted and the learner got no rows. A list older than SNAP_STALE goes first.
     Same number of requests; only the order changes. */
  if (now - (sn.cycleAt || 0) >= SNAP_STALE * stretch) return snapJob;
  /* TT-BACKFILL-TURN-V1: the backfill's guaranteed turn while the archive is short. Checked before a half-read recent
     window too: Setka's recent windows run to many pages and took every turn (19 Dec: no backfill job in 8 hours). */
  const back = streams.map((s) => { const st = state.streams[s.id] || {}, backTo = st.backTo || todayStart(now); return { kind: "backfill", stream: s, win: [backTo - DAY, backTo - 1], page: st.bPage || 1, backTo }; })
    .filter((j) => j.backTo > todayStart(now) - BACK_DAYS * DAY).sort((a, b) => b.backTo - a.backTo || (b.page - a.page));
  const okJobs = (state.jobs || []).filter((j) => j && j.res && j.res.ok);
  const shortArchive = back.some((j) => j.backTo > todayStart(now) - BACK_TURN_DAYS * DAY);
  if (back.length && shortArchive && !okJobs.slice(0, BACK_TURN_EVERY - 1).some((j) => j.kind === "backfill")) { const b = back[0]; delete b.backTo; return b; }
  const rs = recentStreams(state);
  for (const s of rs) { const st = state.streams[s.id] || {}; if (st.rWin) return { kind: "recent", stream: s, win: st.rWin, page: st.rPage || 1 }; }
  const due = rs.map((s) => {
    const st = state.streams[s.id] || {};
    /* from RECENT_OVERLAP before the last window's end (finals still in play then are caught now); the first window starts
       at today 00:00 UTC, where the backfill (yesterday and older) takes over, so no day is left out */
    return { kind: "recent", stream: s, win: [st.recentTo ? st.recentTo - RECENT_OVERLAP : todayStart(now), now], page: 1, over: (now - (st.recentAt || 0)) / (RECENT_EVERY * stretch) };
  }).filter((j) => j.over >= 1).sort((a, b) => b.over - a.over);
  if (due.length) return due[0];
  const recent = (state.jobs || []).slice(0, 12), share = recent.length ? recent.filter((j) => j.kind === "snapshot").length / recent.length : 0;
  const early = back.some((j) => j.backTo > todayStart(now) - FIRST_BACK_DAYS * DAY);
  if (snapDue && (!back.length || share < (early ? SNAP_SHARE_EARLY : SNAP_SHARE))) return snapJob;
  if (back.length) { const b = back[0]; delete b.backTo; return b; }
  return snapJob;
}
async function runJob(env, state, job, now) {
  const opt = { kind: job.kind, reuseMs: 0, maxWaitMs: 60e3 };
  if (job.kind === "probe-results") {
    const tids = SETKA.map((l) => l.tid);
    const r = await sbJson(env, resultsPath(tids, now - 2 * DAY, now, 1), opt);
    if (!r.body) { if (/^sportybet_bizcode_/.test(String(r.error))) state.caps.resultsMulti = false; return { ok: false, error: r.error, reason: r.reason }; }
    const got = new Set(); tournamentsOf(r.body).forEach((t) => { const L = leagueOf(t, (t.events || [])[0]); got.add(L && L.results ? L.key : "other"); });
    state.caps.resultsMulti = !got.has("other") && got.size >= 2; state.caps.resultsProbe = { at: now, got: [...got], totalNum: Number(r.body.data && r.body.data.totalNum) || 0 };
    const ing = await ingestResults(env, r.body);
    return { ok: true, resultsMulti: state.caps.resultsMulti, got: [...got], kept: ing.kept };
  }
  if (job.kind === "probe-upcoming") {
    const r = await sbJson(env, upcomingPath(LEAGUES.map((l) => l.tid), 1), opt);
    if (!r.body) { if (/^sportybet_bizcode_/.test(String(r.error))) state.caps.upcomingMulti = false; return { ok: false, error: r.error, reason: r.reason }; }
    const got = new Set(); tournamentsOf(r.body).forEach((t) => { const L = leagueOf(t, (t.events || [])[0]); got.add(L ? L.key : "other"); });
    state.caps.upcomingMulti = !got.has("other") && got.size >= 2; state.caps.upcomingProbe = { at: now, got: [...got], totalNum: Number(r.body.data && r.body.data.totalNum) || 0 };
    const snap = mergeUpcoming((await getJson(env, K.snap, null)).value, r.body, 1, r.at || now, state.caps.upcomingMulti ? "multi" : "slate");
    await putJson(env, K.snap, snap); state.snap = { cycleAt: now, page: snap.next };
    return { ok: true, upcomingMulti: state.caps.upcomingMulti, got: [...got], lists: await writeLists(env, snap) };
  }
  if (job.kind === "snapshot") {
    const mode = state.caps.upcomingMulti ? "multi" : "slate";
    const size = pageSizeFor(state.caps, "upcoming", job.page);
    const r = await sbJson(env, upcomingPath(upcomingTids(state), job.page, size), opt);
    if (!r.body) { if (size === BIG_PAGE && /^sportybet_bizcode_/.test(String(r.error))) state.caps.upcomingPageSize = 100; return { ok: false, page: job.page, error: r.error, reason: r.reason }; }
    learnPageSize(state.caps, "upcoming", size, rowsOf(r.body), Number(r.body.data && r.body.data.totalNum) || 0);
    const snap = mergeUpcoming((await getJson(env, K.snap, null)).value, r.body, job.page, r.at || now, mode, state.caps.upcomingPageSize || 100);
    await putJson(env, K.snap, snap);
    state.snap = { cycleAt: job.page === 1 ? now : (state.snap.cycleAt || now), page: snap.next, nPages: snap.nPages, totalNum: snap.totalNum, done: !!(state.snap.done || snap.next === 1) };
    return { ok: true, page: job.page, nPages: snap.nPages, totalNum: snap.totalNum, lists: await writeLists(env, snap) };
  }
  /* recent / backfill: one page of a results window */
  const st = state.streams[job.stream.id] = state.streams[job.stream.id] || {};
  const size = pageSizeFor(state.caps, "results", job.page);
  const r = await sbJson(env, resultsPath(job.stream.tids, job.win[0], job.win[1], job.page, size), opt);
  if (!r.body) {
    if (size === BIG_PAGE && /^sportybet_bizcode_/.test(String(r.error))) { state.caps.resultsPageSize = 100; return { ok: false, stream: job.stream.id, page: job.page, error: r.error, reason: r.reason, pageSize: "200 refused; 100 from now on" }; }
    /* "Invalid" (bizCode 19000) for a single tournament id: SportyBet does not take the filter here; read unfiltered */
    if (job.stream.tids.length === 1 && /^sportybet_bizcode_19000/.test(String(r.error))) { state.caps.resultsSingle = false; state.caps.resultsSingleAt = now; }
    return { ok: false, stream: job.stream.id, page: job.page, error: r.error, reason: r.reason };
  }
  if (job.stream.tids.length === 1) state.caps.resultsSingle = true;
  const total = Number(r.body.data && r.body.data.totalNum) || 0;
  learnPageSize(state.caps, "results", size, rowsOf(r.body), total);
  const nPages = Math.min(MAX_WINDOW_PAGES, Math.ceil(total / (state.caps.resultsPageSize || 100)));
  const ing = await ingestResults(env, r.body), more = job.page < nPages;
  if (Object.keys(ing.other).length) st.filterIgnored = { at: now, other: ing.other };
  if (job.kind === "recent") {
    if (more) { st.rWin = job.win; st.rPage = job.page + 1; }
    else { st.rWin = null; st.rPage = 1; st.recentAt = now; st.recentTo = job.win[1]; }
  } else {
    if (more) st.bPage = job.page + 1;
    else { st.backTo = job.win[0]; st.bPage = 1; st.backDone = dayOf(job.win[0]); }
  }
  return { ok: true, stream: job.stream.id, kind: job.kind, page: job.page, pageSize: size, nPages, totalNum: total, kept: ing.kept, days: ing.days };
}
/* TT-CB-FALLBACK-V1 (worker/cb-fallback.js). While the newest SportyBet list page is older than FALLBACK_AGE_MS the
   snapshot holds one extra page "cb": Cloudbet's matches of the Sportradar-fed leagues that SportyBet's pages do not
   hold, in SportyBet's shape and ids. It is rebuilt every CB_REBUILD_MS and dropped as soon as SportyBet answers. */
export const CB_REBUILD_MS = 10 * 60e3;
export async function cloudbetStep(env, state, now, deps) {
  const snap = (await getJson(env, K.snap, null)).value;
  const sbAt = snap ? Math.max(0, ...Object.entries(snap.pages || {}).filter(([k]) => k !== "cb").map(([, p]) => Number(p.at) || 0)) : 0;
  const stale = now - sbAt > FALLBACK_AGE_MS, keyed = !!String(env && env.CLOUDBET_API_KEY || "").trim();
  if (!snap || !stale || !keyed) {
    if (snap && snap.pages && snap.pages.cb) { delete snap.pages.cb; await putJson(env, K.snap, snap); await writeLists(env, snap); return { cleared: true }; }
    return null;
  }
  if (snap.pages && snap.pages.cb && now - Number(snap.pages.cb.builtAt || 0) < CB_REBUILD_MS) return null;
  const have = new Set(); Object.entries(snap.pages || {}).forEach(([k, p]) => { if (k !== "cb") (p.events || []).forEach((e) => have.add(e.eventId)); });
  const byTid = new Map(LEAGUES.map((l) => [l.tid, l]));
  const d = Object.assign({ cbFixtures: (dates) => cbFixtures(env, dates), srDay: async (day) => (await gismoDay(day)).rows }, deps || {});
  const out = await buildCloudbetEvents({ cbFixtures: d.cbFixtures, srDay: d.srDay, leagueOf: (r) => byTid.get("sr:tournament:" + r.tid) || null }, have, now);
  snap.pages = snap.pages || {};
  snap.pages.cb = { at: now, builtAt: now, events: out.events.map((x) => Object.assign(compactUpcoming(x.ev, x.L), { provider: "cloudbet", cbId: x.ev.cbId })) };
  await putJson(env, K.snap, snap);
  return { sportyAgeMin: Math.round((now - sbAt) / 60e3), events: out.events.length, skipped: out.skipped, errors: out.errors, lists: await writeLists(env, snap) };
}
export async function legacyCron(env, when) {
  if (!hasStore(env)) return { skipped: "no_r2_binding" };
  const now = when || Date.now();
  const g = await gateStatus(env);
  if (now < (g.pausedUntil || 0)) return { skipped: "gate_paused", until: g.pausedUntil };
  if ((g.nextAt || 0) - now > 55e3) return { skipped: "gate_busy", nextAt: g.nextAt };
  const state = Object.assign(freshState(), (await getJson(env, K.state, null)).value || {});
  const job = nextJob(state, now, g.gapMs);
  let res; try { res = await runJob(env, state, job, now); } catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
  /* TT-CB-FALLBACK-V1: SportyBet's list is old -> Cloudbet's Liga Pro / Elite matches under their SportyBet ids */
  try { const cbr = await cloudbetStep(env, state, now); if (cbr) res = Object.assign({}, res, { cloudbet: cbr }); } catch (e) { res = Object.assign({}, res, { cloudbet: { error: String(e && e.message || e) } }); }
  state.jobs = [{ at: now, kind: job.kind, stream: job.stream && job.stream.id || null, page: job.page || null, res }].concat(state.jobs || []).slice(0, 30);
  await putJson(env, K.state, state);
  return { job: job.kind, res };
}

/* ---------- routes ---------- */
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-TT-Admin, X-TT-Key" };
const textRes = (text, status, extra) => new Response(text, { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS, extra || {}) });
const jres = (o, status) => textRes(JSON.stringify(o), status);
const tidsOf = (url) => String(url.searchParams.get("tids") || "").split(",").map((s) => s.trim()).filter(Boolean);
const leaguesFor = (tids, onlyResults) => { const pool = onlyResults ? SETKA : LEAGUES; if (!tids.length) return pool; const hit = pool.filter((l) => tids.includes(l.tid)); return hit; };

async function listRoute(url, env) {
  const ls = leaguesFor(tidsOf(url), false);
  const texts = await Promise.all(ls.map((L) => getText(env, K.list(L.key))));
  const have = texts.filter(Boolean);
  if (!have.length) return jres({ ok: false, error: "snapshot_not_built_yet", message: "The worker has not read SportyBet's upcoming list yet; it refreshes about every 20 minutes." }, 503);
  return textRes('{"ok":true,"bizCode":10000,"data":{"tournaments":[' + have.join(",") + "]}}");
}
async function eventRoute(url, env) {
  const id = String(url.searchParams.get("id") || url.searchParams.get("eventId") || "").trim();
  if (!id) return jres({ ok: false, error: "id_required" }, 400);
  const want = new Set([id, /^\d+$/.test(id) ? "sr:match:" + id : id]);
  const texts = await Promise.all(LEAGUES.map((L) => getText(env, K.list(L.key))));
  for (const t of texts) {
    if (!t || !t.includes(id)) continue;
    let o = null; try { o = JSON.parse(t); } catch (_e) { continue; }
    const ev = (o.events || []).find((e) => want.has(String(e.eventId)) || String(e.gameId) === id);
    if (ev) return jres({ ok: true, data: ev, checkedAt: ev.checkedAt || o.at, source: "worker-snapshot" });
  }
  return jres({ ok: false, error: "event_not_in_snapshot", message: "This match is not in the worker's copy of SportyBet's upcoming list (it may have started, or the list has not been refreshed since it appeared)." }, 404);
}
/* Stored-finals coverage for some leagues (pure): `to` = the end of the newest finished results window (oldest among
   the leagues asked for), `from` = how far back the backfill has reached. 0 when nothing has been read yet. */
export function coverageOf(state, leagues, now) {
  const keys = new Set(leagues.map((l) => l.key)), mineOf = (ss) => ss.filter((s) => s.tids.length !== 1 || SETKA.some((l) => keys.has(l.key) && l.tid === s.tids[0]));
  const to = mineOf(recentStreams(state)).map((s) => (state.streams[s.id] || {}).recentTo || 0), from = mineOf(streamsFor(state)).map((s) => (state.streams[s.id] || {}).backTo || 0);
  return { to: to.length ? Math.min(...to) : 0, from: from.length && from.every((x) => x > 0) ? Math.max(...from) : 0, ageMin: to.length && Math.min(...to) ? Math.round((now - Math.min(...to)) / 60e3) : null };
}
/* Days touched by [start, end] (UTC), at most 100. */
const daysIn = (start, end) => { const out = []; for (let t = Date.parse(dayOf(start) + "T00:00:00Z"); t <= end && out.length < 100; t += DAY) out.push(dayOf(t)); return out; };
async function resultsRoute(url, env) {
  const now = Date.now(), start = Number(url.searchParams.get("start")), end = Math.min(Number(url.searchParams.get("end")) || now, now + DAY), page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  if (!Number.isFinite(start) || !(end > start)) return jres({ ok: false, error: "start_end_required" }, 400);
  const ls = leaguesFor(tidsOf(url), true), days = daysIn(start, end);
  /* how far the stored finals reach: the page must never take an old last 10 for a current one */
  const stv = (await getJson(env, K.state, null)).value || freshState(), cov = coverageOf(stv, ls, now);
  if (!ls.length) return jres({ ok: true, data: { totalNum: 0, pageSize: 100, page, tournaments: [] } });
  const parts = [], counts = [];
  await Promise.all(ls.map(async (L, li) => {
    const texts = await Promise.all(days.map((d) => getText(env, K.day(L.key, d))));
    const chunks = []; let n = 0;
    texts.forEach((t, i) => {
      if (!t) return;
      const d = days[i], d0 = Date.parse(d + "T00:00:00Z"), whole = d0 >= start && d0 + DAY - 1 <= end;
      if (whole) { const inner = t.trim().slice(1, -1).trim(); if (inner) { chunks.push(inner); n += (inner.match(/"eventId":/g) || []).length; } return; }
      let rows = []; try { rows = JSON.parse(t); } catch (_e) { rows = []; }
      const keep = rows.filter((r) => r.estimateStartTime >= start && r.estimateStartTime <= end);
      if (keep.length) { chunks.push(keep.map((r) => JSON.stringify(r)).join(",")); n += keep.length; }
    });
    counts[li] = n;
    parts[li] = page === 1 ? JSON.stringify({ id: L.tid, name: L.name.split(" - ").slice(1).join(" - "), categoryName: L.name.split(" - ")[0] }).slice(0, -1) + ',"events":[' + chunks.join(",") + "]}" : null;
  }));
  const total = counts.reduce((s, x) => s + (x || 0), 0);
  const tours = page === 1 ? parts.filter(Boolean).join(",") : "";
  return textRes('{"ok":true,"source":"worker-store","coverage":' + JSON.stringify(cov) + ',"data":{"totalNum":' + total + ',"pageSize":' + Math.max(100, total) + ',"page":' + page + ',"coveredTo":' + (cov.to || 0) + ',"coveredFrom":' + (cov.from || 0) + ',"tournaments":[' + tours + "]}}");
}
const GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
async function gismoRoute(path, ctx) {
  if (!/^[a-z_]+(\/[A-Za-z0-9:_.-]+)*$/.test(path)) return textRes(JSON.stringify({ doc: [{ event: "exception", data: { message: "bad path" } }] }), 400);
  const today = /\/(\d{4}-\d{2}-\d{2})\//.exec("/" + path + "/"), isPast = today && today[1] < dayOf(Date.now() - DAY);
  const ttl = /^(match_info|match_timeline|match_detailsextended|live)/.test(path) ? 30 : isPast ? 6 * 3600 : 60;
  const cache = typeof caches !== "undefined" ? caches.default : null, ck = new Request("https://tt-gismo-cache.local/" + path);
  if (cache) { const hit = await cache.match(ck); if (hit) { const h = new Headers(hit.headers); h.set("Access-Control-Allow-Origin", "*"); return new Response(hit.body, { status: 200, headers: h }); } }
  let res; try { res = await fetch(GISMO + path, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0", Referer: "https://www.sportybet.com/" } }); }
  catch (e) { return textRes(JSON.stringify({ doc: [{ event: "exception", data: { message: "gismo_fetch_failed: " + String(e && e.message || e) } }] }), 502); }
  const text = await res.text();
  const out = new Response(text, { status: res.status, headers: { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "max-age=" + ttl } });
  if (cache && res.ok && /"doc"/.test(text.slice(0, 200)) && !/"event"\s*:\s*"exception"/.test(text.slice(0, 400))) { const p = cache.put(ck, out.clone()); if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p; }
  return out;
}
async function healthRoute(env, build) {
  const [st, snapRaw, ...ix] = await Promise.all([getJson(env, K.state, null), getJson(env, K.snap, null)].concat(SETKA.map((L) => getJson(env, K.index(L.key), null))));
  const s = st.value || freshState(), snap = snapRaw.value;
  const byLg = snap ? snapshotByLeague(snap, Date.now()) : null;
  const results = {}; SETKA.forEach((L, i) => { const d = (ix[i].value || {}).days || {}, ks = Object.keys(d).sort(); results[L.name] = { days: ks.length, first: ks[0] || null, last: ks[ks.length - 1] || null, rows: ks.reduce((a, k) => a + d[k], 0) }; });
  return jres({ ok: true, build, legacy: LEGACY_BUILD, store: hasStore(env), gate: Object.assign({ mode: gateMode(env), baseGapMin: GAP_MS / 60e3 }, await gateStatus(env)), caps: s.caps,
    snapshot: snap ? { at: snap.at, mode: snap.mode, totalNum: snap.totalNum, nPages: snap.nPages, pagesHeld: Object.keys(snap.pages || {}).length, upcoming: byLg ? Object.fromEntries(LEAGUES.map((L) => [L.name, byLg[L.key].length])) : null, otherTournaments: snap.other } : null,
    results, backfillDays: BACK_DAYS, streams: s.streams, jobs: (s.jobs || []).slice(0, 12) });
}
/* Returns a Response for the page's routes, or null when the path is not one of them. */
export async function legacyRoute(request, env, ctx, build) {
  const url = new URL(request.url), p = url.pathname;
  if (p.startsWith("/sr/gismo/")) return gismoRoute(p.slice(10), ctx);
  if (p === "/tt/health") return healthRoute(env, build);
  if (p === "/sporty/book" || p === "/sporty/booking") {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Max-Age": "86400" }, CORS) });
    if (p === "/sporty/booking") { if (request.method !== "GET") return jres({ ok: false, error: "method_not_allowed" }, 405); const r = await bookingLookup(env, url.searchParams.get("code")); const st = r.status; delete r.status; return jres(r, st); }
    if (request.method !== "POST") return jres({ ok: false, error: "method_not_allowed" }, 405);
    let body = null; try { body = await request.json(); } catch (_e) {}
    const c = cleanSelections(body && body.selections); if (c.error) return jres({ ok: false, error: c.error }, 400);
    const r = await bookSelections(env, c.selections); const st = r.status; delete r.status; return jres(r, st);
  }
  const isSporty = p.startsWith("/sporty/tt/");
  if (!isSporty && !["/tt/results", "/tt/history", "/tt/offsets", "/tt/thresholds"].includes(p)) return null;
  if (!hasStore(env)) return jres({ ok: false, error: "no_r2_binding" }, 503);
  if (p === "/sporty/tt/list") return listRoute(url, env);
  if (p === "/sporty/tt/event") return eventRoute(url, env);
  if (p === "/sporty/tt/results") return resultsRoute(url, env);
  if (isSporty) return jres({ ok: false, error: "not_found" }, 404);
  if (p === "/tt/results") return jres({ ok: true, rows: [], note: "the page rebuilds Setka history from /sporty/tt/results and Sportradar leagues from gismo" });
  /* 200, not 404: the page reads ok:false and uses its own fallback at once, without a red network error in the debug log */
  return jres({ ok: false, error: "not_served", message: "The page uses its own fallback for " + p });
}
