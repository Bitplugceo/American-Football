/* The page's routes (worker/legacy.js) with an in-memory R2 bucket and a fake SportyBet that either honours a
   comma-separated tournamentId list or ignores it. Run: node tests/legacy.test.mjs */
globalThis.__TN_GATE_GAP_MS = 0;
const L = await import("../worker/legacy.js");
const W = await import("../worker/tt-worker.js");
const { _resetLocalGate } = await import("../worker/gate.js");

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
function memBucket() {
  const m = new Map(); let n = 0;
  return { m,
    async get(k) { const o = m.get(k); return o ? { etag: o.etag, text: async () => o.body } : null; },
    async put(k, body, opts) { const cur = m.get(k); if (opts && opts.onlyIf && opts.onlyIf.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null; const etag = "e" + (++n); m.set(k, { body: String(body), etag }); return { etag }; },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; } };
}
const DAY = 864e5, now = Date.now(), today0 = Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
const T = Object.fromEntries(L.LEAGUES.map((l) => [l.key, l]));
const tourOf = (l) => ({ id: l.tid, name: l.name.split(" - ")[1], categoryName: l.name.split(" - ")[0], categoryId: "sr:category:x" });
const sport = (l) => ({ id: "sr:sport:20", name: "Table Tennis", category: { id: "sr:category:x", name: l.name.split(" - ")[0], tournament: { id: l.tid, name: l.name.split(" - ")[1] } } });
/* finals: every 40 min for 3 days in each Setka league, plus an in-play row and another league's rows */
const finals = [];
L.SETKA.forEach((l, li) => { for (let t = today0 - 3 * DAY + li * 60e3; t < now - 3600e3; t += 40 * 60e3) finals.push({ l, ev: { eventId: "sr:match:" + l.key + "-" + t, gameId: "1", estimateStartTime: t, status: 3, setScore: "3:1", gameScore: ["11:7", "9:11", "11:8", "11:6"], regularTimeScore: ["11:7", "9:11", "11:8", "11:6"], matchStatus: "Ended", homeTeamName: "Home, " + (t % 7), awayTeamName: "Away, " + (t % 5), sport: sport(l), giftGrabActivityResultVO: { big: "x".repeat(50) } } }); });
const live = { l: T.ukraine_setka_cup, ev: { eventId: "sr:match:live1", estimateStartTime: now - 600e3, status: 1, setScore: "1:0", gameScore: ["11:5"], matchStatus: "2nd set", homeTeamName: "A, B", awayTeamName: "C, D", sport: sport(T.ukraine_setka_cup) } };
const otherL = { key: "other", tid: "sr:tournament:14107", name: "International - Challenger Series" };
const others = [0, 1, 2].map((i) => ({ l: otherL, ev: { eventId: "sr:match:o" + i, estimateStartTime: now - (i + 2) * 3600e3, status: 3, setScore: "3:0", gameScore: ["11:1", "11:2", "11:3"], matchStatus: "Ended", homeTeamName: "O, " + i, awayTeamName: "P, " + i, sport: sport(otherL) } }));
const mk = (id, spec, a, b) => ({ id, specifier: spec, status: 0, outcomes: [{ id: "12", desc: a, odds: "1.85", isActive: 1 }, { id: "13", desc: b, odds: "1.90", isActive: 1 }] });
const upcoming = L.LEAGUES.map((l, i) => ({ l, ev: { eventId: "sr:match:" + (8000 + i), gameId: String(9000 + i), estimateStartTime: now + (i + 1) * 1800e3, status: 0, matchStatus: "Not start", homeTeamId: "sr:competitor:1", homeTeamName: "Up, Home" + i, awayTeamId: "sr:competitor:2", awayTeamName: "Up, Away" + i, sport: sport(l), markets: [mk("186", "", "Home", "Away"), mk("238", "total=75.5", "Over 75.5", "Under 75.5"), mk("247", "gamenr=1|total=18.5", "Over 18.5", "Under 18.5")], fixtureVenue: { name: "x" } } }))
  .concat([{ l: T.ukraine_setka_cup, ev: { eventId: "sr:match:started", estimateStartTime: now - 60e3, status: 0, matchStatus: "Not start", homeTeamName: "Gone, A", awayTeamName: "Gone, B", sport: sport(T.ukraine_setka_cup), markets: [] } }, { l: otherL, ev: { eventId: "sr:match:o9", estimateStartTime: now + 3600e3, status: 0, homeTeamName: "O, 9", awayTeamName: "P, 9", sport: sport(otherL), markets: [] } }]);

function fakeSportyBet(honourMulti, refuse) {
  const calls = [];
  const reply = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj), json: async () => obj });
  const group = (rows) => { const by = new Map(); rows.forEach(({ l, ev }) => { if (!by.has(l.tid)) by.set(l.tid, Object.assign(tourOf(l), { events: [] })); by.get(l.tid).events.push(ev); }); return [...by.values()]; };
  const fetch = async (url) => {
    const u = new URL(String(url)), q = (k) => u.searchParams.get(k); calls.push(String(url));
    if (u.hostname !== "www.sportybet.com") return { ok: false, status: 404, text: async () => "nf" };
    const tids = String(q("tournamentId") || "").split(",").filter(Boolean);
    if (refuse && tids.length && (refuse === "all" || tids.length > 1)) return { ok: false, status: 422, text: async () => JSON.stringify({ bizCode: 19000, message: "Invalid" }) };
    const want = (l) => !tids.length || !honourMulti && tids.length > 1 || tids.includes(l.tid);
    if (u.pathname.endsWith("eventResultList")) {
      const s = Number(q("startTime")), e = Number(q("endTime")), pg = Number(q("pageNum"));
      const rows = finals.concat([live], others).filter((x) => want(x.l) && x.ev.estimateStartTime >= s && x.ev.estimateStartTime <= e).sort((a, b) => b.ev.estimateStartTime - a.ev.estimateStartTime);
      return reply({ bizCode: 10000, data: { totalNum: rows.length, tournaments: group(rows.slice((pg - 1) * 100, pg * 100)) } });
    }
    if (u.pathname.endsWith("pcUpcomingEvents")) {
      const rows = upcoming.filter((x) => want(x.l));
      return reply({ bizCode: 10000, data: { totalNum: rows.length, tournaments: group(rows) } });
    }
    return { ok: false, status: 404, text: async () => "nf" };
  };
  return { fetch, calls };
}
const callOf = (env) => async (path) => { const r = await W.default.fetch(new Request("https://w.local" + path), env, { waitUntil() {} }); const t = await r.text(); let body = null; try { body = JSON.parse(t); } catch (_e) {} return { status: r.status, body, text: t }; };

/* ---------- pure helpers ---------- */
ok(L.leagueOf({ id: T.ukraine_setka_cup.tid }) === T.ukraine_setka_cup, "league by tournament id");
ok(L.leagueOf({ id: "x", name: "Czech Liga Pro", categoryName: "Czechia" }) === T.czech_liga_pro, "league by category - name");
ok(L.leagueOf({ id: "sr:tournament:14107", name: "Challenger Series", categoryName: "International" }) === null, "other league ignored");
ok(!L.storable(live.ev) && L.storable(finals[0].ev), "in-play rows are not stored, finals are");
const c = L.compactResult(finals[0].ev, T.czechia_setka_cup);
ok(!c.giftGrabActivityResultVO && !c.regularTimeScore && c.gameScore.length === 4 && c.sport.category.tournament.id === T.czechia_setka_cup.tid, "compact result keeps what the page reads");
ok(L.resultsPath([T.ukraine_setka_cup.tid], 1, 2, 3).includes("tournamentId=sr%3Atournament%3ABOjA9suwrRkalOvNR2CJm-g-B%7C%7C-im7UeSR6%7C%7CPVvnM9H1g"), "tournament id encoded");
ok(L.nextJob({ caps: {}, snap: {}, streams: {} }, now).kind === "probe-results", "probes first");
/* TT-BACKFILL-TURN-V1: recent finals that are always due no longer starve the backfill while the archive is short */
{ const caps = { resultsMulti: false, upcomingMulti: false }, day0 = Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
  const streams = { recent: { recentAt: 0, recentTo: now - 3600e3 } }; L.SETKA.forEach((l) => { streams[l.key] = { backTo: day0 - 9 * DAY }; });
  const base = { caps, snap: { cycleAt: now - 60e3, page: 1, done: true }, streams };
  const j1 = L.nextJob(Object.assign({}, base, { jobs: [{ kind: "recent", res: { ok: true } }, { kind: "snapshot", res: { ok: true } }] }), now, 10 * 60e3);
  ok(j1.kind === "backfill", "short archive, no backfill in the last 2 jobs: backfill (" + j1.kind + ")");
  const j2 = L.nextJob(Object.assign({}, base, { jobs: [{ kind: "backfill", res: { ok: true } }, { kind: "recent", res: { ok: true } }] }), now, 10 * 60e3);
  ok(j2.kind === "recent", "a backfill just ran: the overdue recent finals go next (" + j2.kind + ")");
  const deep = JSON.parse(JSON.stringify(streams)); L.SETKA.forEach((l) => { deep[l.key].backTo = day0 - 40 * DAY; });
  const j3 = L.nextJob(Object.assign({}, base, { streams: deep, jobs: [{ kind: "recent", res: { ok: true } }, { kind: "snapshot", res: { ok: true } }] }), now, 10 * 60e3);
  ok(j3.kind === "recent", "archive deeper than " + L.BACK_TURN_DAYS + " days: no guaranteed turn (" + j3.kind + ")");
  const paging = JSON.parse(JSON.stringify(streams)); paging.recent.rWin = [now - 7200e3, now]; paging.recent.rPage = 4;
  const j4 = L.nextJob(Object.assign({}, base, { streams: paging, jobs: [{ kind: "recent", res: { ok: true } }, { kind: "snapshot", res: { ok: true } }] }), now, 10 * 60e3);
  ok(j4.kind === "backfill", "a half-read recent window does not take the backfill's turn (" + j4.kind + ")");
  const j5 = L.nextJob(Object.assign({}, base, { streams: paging, jobs: [{ kind: "backfill", res: { ok: true } }, { kind: "recent", res: { ok: true } }] }), now, 10 * 60e3);
  ok(j5.kind === "recent" && j5.page === 4, "after the backfill turn the recent window carries on at its page (" + j5.kind + " p" + j5.page + ")");
  /* TT-SNAP-FRESH-V1: a stale upcoming list goes before the finals and the backfill turn */
  const stale = Object.assign({}, base, { snap: { cycleAt: now - L.SNAP_STALE - 60e3, page: 1, done: true }, streams: paging, jobs: [{ kind: "recent", res: { ok: true } }, { kind: "recent", res: { ok: true } }] });
  const j6 = L.nextJob(stale, now, 10 * 60e3);
  ok(j6.kind === "snapshot", "an upcoming list older than " + L.SNAP_STALE / 60e3 + " min is read first (" + j6.kind + ")");
  const j7 = L.nextJob(Object.assign({}, stale, { snap: { cycleAt: now - 30 * 60e3, page: 1, done: true } }), now, 10 * 60e3);
  ok(j7.kind !== "snapshot", "a list read 30 min ago leaves the turn to the finals/backfill (" + j7.kind + ")"); }

/* ---------- run the cron to completion with SportyBet honouring several ids ---------- */
async function runAll(honour, maxRuns, refuse) {
  _resetLocalGate();
  const env = { TT_BUCKET: memBucket() }, sb = fakeSportyBet(honour, refuse); globalThis.fetch = sb.fetch;
  const kinds = [];
  for (let i = 0; i < maxRuns; i++) { const r = await L.legacyCron(env, now + i * 1000); kinds.push(r.job); if (r.res && r.res.ok === false) console.log("job failed", r); }
  return { env, sb, kinds };
}
{
  const { env, sb, kinds } = await runAll(true, 12);
  const st = JSON.parse(env.TT_BUCKET.m.get("tt/v3/sb/state.json").body);
  ok(st.caps.resultsMulti === true && st.caps.upcomingMulti === true, "probes found several ids honoured: " + JSON.stringify(st.caps));
  ok(kinds[0] === "probe-results" && kinds[1] === "probe-upcoming", "probe order " + kinds.slice(0, 3));
  ok(sb.calls.every((u) => u.includes("tournamentId=")), "every SportyBet call is filtered by tournament");
  ok(sb.calls.length === 12, "one SportyBet request per cron run (" + sb.calls.length + ")");
  ok(kinds.includes("recent") && kinds.includes("backfill"), "recent and backfill ran: " + kinds.join(","));
  const call = callOf(env);
  /* list */
  const li = await call("/sporty/tt/list?tids=" + encodeURIComponent(T.ukraine_setka_cup.tid));
  const evs = li.body.data.tournaments.flatMap((t) => t.events);
  ok(li.status === 200 && li.body.ok && li.body.bizCode === 10000, "list answers in both envelopes");
  ok(evs.length === 1 && evs[0].homeTeamName === "Up, Home4" && evs[0].markets.length === 3 && !evs[0].fixtureVenue, "list: the league's not-started event with markets, slimmed (" + evs.length + ")");
  ok(evs[0].sport.category.name === "Ukraine" && evs[0].sport.category.tournament.name === "Setka Cup", "list event carries the category the page matches on");
  const all = await call("/sporty/tt/list?tids=");
  ok(all.body.data.tournaments.length === 5 && !all.text.includes("sr:match:o9"), "list without tids: our five leagues only");
  /* event */
  const ev = await call("/sporty/tt/event?id=sr%3Amatch%3A8000&live=0");
  ok(ev.status === 200 && ev.body.data.eventId === "sr:match:8000" && ev.body.data.markets.length === 3 && ev.body.checkedAt > 0, "event from the snapshot with markets");
  ok((await call("/sporty/tt/event?id=9002&live=0")).body.data.eventId === "sr:match:8002", "event by numeric game id");
  ok((await call("/sporty/tt/event?id=sr%3Amatch%3Astarted")).status === 404, "a started event is not served");
  /* results: the page's 30-day call for Ukraine */
  const tid = encodeURIComponent(T.ukraine_setka_cup.tid);
  const rs = await call("/sporty/tt/results?start=" + (now - 30 * DAY) + "&end=" + now + "&page=1&tids=" + tid);
  const rows = rs.body.data.tournaments.flatMap((t) => t.events);
  const want = finals.filter((x) => x.l === T.ukraine_setka_cup && x.ev.estimateStartTime >= today0 - DAY);
  ok(rs.body.ok && rs.body.data.totalNum === rows.length && rs.body.data.pageSize >= rows.length, "results: totalNum and pageSize match the rows (" + rows.length + ")");
  ok(rows.length >= want.length && rows.every((r) => r.matchStatus === "Ended" && r.sport.category.name === "Ukraine"), "results: today and the backfilled days, finals only (" + rows.length + " of at least " + want.length + ")");
  ok(new Set(rows.map((r) => r.eventId)).size === rows.length, "no duplicates");
  ok(!rs.text.includes("live1") && !rs.text.includes("sr:match:o"), "no in-play rows, no other leagues");
  const p2 = await call("/sporty/tt/results?start=" + (now - 30 * DAY) + "&end=" + now + "&page=2&tids=" + tid);
  ok(p2.body.data.tournaments.length === 0 && p2.body.data.totalNum === rows.length, "page 2 empty, same total");
  /* exact window edges */
  const s0 = today0 - DAY + 5 * 3600e3, e0 = today0 - DAY + 9 * 3600e3;
  const ed = (await call("/sporty/tt/results?start=" + s0 + "&end=" + e0 + "&page=1&tids=" + tid)).body.data.tournaments.flatMap((t) => t.events);
  const exp = finals.filter((x) => x.l === T.ukraine_setka_cup && x.ev.estimateStartTime >= s0 && x.ev.estimateStartTime <= e0).length;
  ok(ed.length === exp && ed.every((r) => r.estimateStartTime >= s0 && r.estimateStartTime <= e0), "a part-day window returns exactly its rows (" + ed.length + "/" + exp + ")");
  const ls = (await call("/sporty/tt/results?start=" + (now - DAY) + "&end=" + now + "&page=1&tids=" + encodeURIComponent(T.czech_liga_pro.tid))).body;
  ok(ls.ok && ls.data.totalNum === 0, "Liga Pro is not served from SportyBet results (Sportradar covers it)");
  const allR = (await call("/sporty/tt/results?start=" + (now - 3 * 3600e3) + "&end=" + now + "&page=1&tids=")).body.data.tournaments;
  ok(allR.length === 3, "results without tids: the three Setka leagues");
  /* health and the other routes */
  const h = (await call("/tt/health")).body;
  ok(h.ok && h.caps.resultsMulti === true && h.results["Ukraine - Setka Cup"].days >= 2 && h.snapshot.upcoming["Czechia - Czech Liga Pro"] === 1, "health reports coverage");
  ok(h.snapshot.otherTournaments && Object.keys(h.snapshot.otherTournaments).length === 0, "multi mode: no other tournaments fetched");
  ok((await call("/tt/results?league=x&days=31")).body.rows.length === 0, "/tt/results answers empty at once");
  { const h = await call("/tt/history?league=x"); ok(h.status === 200 && h.body.ok === false, "/tt/history: ok:false (200), page falls back"); }
  ok((await call("/tt/picks")).body.ok === true, "/tt/picks GET");
  ok((await call("/health")).body.ok === true, "v3 /health still served");
}
/* ---------- SportyBet ignoring a list of ids ---------- */
{
  const { env, sb } = await runAll(false, 14);
  const st = JSON.parse(env.TT_BUCKET.m.get("tt/v3/sb/state.json").body);
  ok(st.caps.resultsMulti === false && st.caps.upcomingMulti === false, "probes found several ids NOT honoured");
  ok(Object.keys(st.streams).every((k) => k === "recent" || L.SETKA.some((l) => l.key === k)) && st.streams.recent, "then one backfill stream per Setka league and one recent stream for all: " + Object.keys(st.streams));
  const later = sb.calls.slice(2).filter((u) => u.includes("eventResultList")), tidOf = (u) => new URL(u).searchParams.get("tournamentId");
  const nToday = later.filter((u) => Number(new URL(u).searchParams.get("startTime")) >= today0).length;
  ok(later.length > 0 && later.every((u) => tidOf(u) === null || tidOf(u).split(",").length === 1), "results requests carry one tournament id each, or none");
  ok(nToday > 0 && later.filter((u) => Number(new URL(u).searchParams.get("startTime")) >= today0).every((u) => tidOf(u) === null), "recent finals: one unfiltered request for all three leagues");
  ok(later.filter((u) => Number(new URL(u).searchParams.get("startTime")) < today0).every((u) => tidOf(u) && tidOf(u).split(",").length === 1), "backfill: one league per request");
  const cov = L.coverageOf(st, [T.moldova_setka_cup], now + 60e3);
  ok(cov.to === st.streams.recent.recentTo && cov.from === st.streams.moldova_setka_cup.backTo, "coverage: up to the recent read, back to the league's own backfill: " + JSON.stringify(cov));
  /* the next recent window re-reads RECENT_OVERLAP before the last one's end */
  const nj = L.nextJob(Object.assign({}, st, { streams: Object.assign({}, st.streams, { recent: Object.assign({}, st.streams.recent, { recentAt: 0 }) }) }), now + 3600e3, 10 * 60e3);
  ok(nj.kind === "recent" && nj.stream.id === "recent" && nj.win[0] === st.streams.recent.recentTo - L.RECENT_OVERLAP, "recent windows overlap by " + L.RECENT_OVERLAP / 60e3 + " min: " + JSON.stringify(nj.win));
  ok(sb.calls.slice(2).filter((u) => u.includes("pcUpcomingEvents")).every((u) => !u.includes("tournamentId")), "upcoming falls back to the whole slate");
  const call = callOf(env);
  const all = await call("/sporty/tt/list?tids=");
  ok(all.body.data.tournaments.flatMap((t) => t.events).length === 5 && !all.text.includes("sr:match:o9"), "slate mode still keeps only our five leagues");
  const h = (await call("/tt/health")).body;
  ok(h.snapshot.otherTournaments["International - Challenger Series"] === 1, "other tournaments counted for diagnosis");
  const rs = (await call("/sporty/tt/results?start=" + (now - DAY) + "&end=" + now + "&page=1&tids=" + encodeURIComponent(T.moldova_setka_cup.tid))).body.data.tournaments.flatMap((t) => t.events);
  ok(rs.length > 0 && rs.every((r) => r.sport.category.name === "Moldova"), "per-league results stored under the right league");
}
/* ---------- SportyBet answering "Invalid" (bizCode 19000) to tournamentId, as it did on 17 Dec for a list of ids ---------- */
{
  const { env, sb } = await runAll(false, 6, "multi");
  const st = JSON.parse(env.TT_BUCKET.m.get("tt/v3/sb/state.json").body);
  ok(st.caps.resultsMulti === false && st.caps.upcomingMulti === false && st.caps.resultsSingle === true, "a refused list of ids: one league per request, which works: " + JSON.stringify(st.caps));
}
{
  const { env, sb } = await runAll(false, 10, "all");
  const st = JSON.parse(env.TT_BUCKET.m.get("tt/v3/sb/state.json").body);
  ok(st.caps.resultsSingle === false && Object.keys(st.streams).includes("all"), "tournamentId refused altogether: one unfiltered stream: " + JSON.stringify(st.caps) + " " + Object.keys(st.streams));
  const rs = (await callOf(env)("/sporty/tt/results?start=" + (now - DAY) + "&end=" + now + "&page=1&tids=" + encodeURIComponent(T.ukraine_setka_cup.tid))).body.data.tournaments.flatMap((t) => t.events);
  ok(rs.length > 0 && !JSON.stringify(rs).includes("Challenger"), "unfiltered reads still store only Setka rows, under the right league (" + rs.length + ")");
}
/* ---------- gate: a busy or paused gate means no request ---------- */
{
  _resetLocalGate(); globalThis.__TN_GATE_GAP_MS = 10 * 60e3;
  const env = { TT_BUCKET: memBucket() }, sb = fakeSportyBet(true); globalThis.fetch = sb.fetch;
  await L.legacyCron(env, Date.now());
  const r2 = await L.legacyCron(env, Date.now());
  ok(sb.calls.length === 1 && r2.skipped === "gate_busy", "second run within 10 min sends nothing (" + JSON.stringify(r2) + ")");
  globalThis.__TN_GATE_GAP_MS = 0;
}
console.log("legacy route tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
