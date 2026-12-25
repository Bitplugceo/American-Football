/* Phase 5 cross-engine fixes (basketball issues 51-100) that also lived in the American football engine.
   Made-up data only, no network. Run: node tests/phase5-af-b.test.mjs */
/* Phase 5 locked notes guarded by this file (audit issue 193): LOCKED NOTE #169, LOCKED NOTE #170, LOCKED NOTE #171, LOCKED NOTE #172, LOCKED NOTE #173, LOCKED NOTE #174, LOCKED NOTE #175, LOCKED NOTE #176, LOCKED NOTE #177, LOCKED NOTE #178, LOCKED NOTE #179, LOCKED NOTE #180, LOCKED NOTE #181, LOCKED NOTE #182, LOCKED NOTE #183, LOCKED NOTE #184, LOCKED NOTE #186, LOCKED NOTE #187 — the checks below named by audit issue are their behaviour tests. */
import fs from "fs"; import vm from "vm"; import path from "path"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const E = await import("../worker/espn.js"), L = await import("../worker/legacy.js");
const PR = await import("../tools/players-read.mjs"), PS = await import("../tools/players-sport.mjs");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 400))); } };
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const grab = (name, isAsync) => { const i = html.indexOf((isAsync ? "async function " : "function ") + name + "("); let d = 0; const j = html.indexOf("{", i); for (let k = j; k < html.length; k++) { if (html[k] === "{") d++; if (html[k] === "}" && --d === 0) return html.slice(i, k + 1); } throw new Error(name); };
const env = { TT_BUCKET: { get: async () => null, put: async () => {}, list: async () => ({ objects: [] }), delete: async () => {} } };
const now = Date.UTC(2026, 9, 1);
const team = (id, ha, q, score) => ({ homeAway: ha, team: { id, displayName: "T" + id }, score: String(score ?? q.reduce((a, b) => a + b, 0)), linescores: q.map((value) => ({ value })) });

/* 53: an empty later page reporting no total keeps the pages already held */
{ const snap = { v: 2, pages: { 1: { at: 1, events: [{ eventId: "a" }] }, 2: { at: 1, events: [{ eventId: "b" }] }, 3: { at: 1, events: [{ eventId: "c" }] } }, totalNum: 250, nPages: 3, other: {}, tids: {} };
  const s = L.mergeUpcoming(JSON.parse(JSON.stringify(snap)), { data: { tournaments: [], totalNum: 0 } }, 2, 2, 100);
  ok("53 empty page keeps later pages", Object.keys(s.pages).join() === "1,2,3" && s.nPages === 3, Object.keys(s.pages)); }

/* 55: duplicate injury entries count once; 58: a non-list payload is no list */
ok("55 duplicate out entry counts once", JSON.stringify(PR.readOut({ injuries: [{ id: "1", injuries: [{ status: "Out", athlete: { id: "11" } }, { status: "Out", athlete: { id: "11" } }, { status: "Day-To-Day", athlete: { id: "11" } }] }] })) === '{"out":{"1":[11]},"n":1}');
ok("58 non-array injury payload reads as none", PR.readOut({ injuries: "x" }).n === 0 && PR.readOut(null).n === 0 && PR.readOut({ injuries: [null, 7] }).n === 0);

/* 59: a repeated category does not double a player; an invalid stat does not erase a valid one */
{ const grp = (name, labels, athletes) => ({ name, labels, athletes }), ath = (id, stats) => ({ athlete: { id: String(id) }, stats });
  const r = PS.readTeam([grp("rushing", ["CAR", "YDS"], [ath(11, ["10", "50"])]), grp("rushing", ["CAR", "YDS"], [ath(11, ["10", "50"])]), grp("receiving", ["TGTS", "YDS"], [ath(11, ["--", "--"])])]);
  ok("59 duplicate category counted once", JSON.stringify(r) === "[[11,0,10,50]]", r); }

/* 65/66/67: refused seasons and unusable summaries are gaps; a bad summary is not cached */
{ const f401 = async (u) => new Response("{}", { status: String(u).includes("schedule") ? 401 : 200 });
  const h = await E.headToHead(env, E.LEAGUE_BY_KEY.nfl, "30", "23", now, f401);
  ok("65 a 401 season is an error, not an empty list", h.errors.some((x) => /espn_http_401/.test(x)), h.errors);
  const sched = (u) => /season=2025&seasontype=2/.test(u) ? [{ id: "9002", date: "2026-01-01T00:00Z", competitions: [{ competitors: [{ team: { id: "30" } }, { team: { id: "23" } }] }] }] : [];
  let bad = true, summaryCalls = 0;
  const f = async (u) => { u = String(u); if (u.includes("schedule")) return new Response(JSON.stringify({ events: sched(u) }));
    summaryCalls++; const hs = bad ? 99 : 24;
    return new Response(JSON.stringify({ header: { season: { type: 2 }, competitions: [{ date: "2026-01-01T00:00Z", status: { type: { name: "STATUS_FINAL", completed: true, state: "post" } }, competitors: [team("30", "home", [7, 3, 7, 7], hs), team("23", "away", [3, 7, 0, 7])] }] } })); };
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => { const v = store.get(r.url); return v ? new Response(v) : null; }, put: async (r, res) => { store.set(r.url, await res.text()); } } };
  try {
    const h1 = await E.headToHead(env, E.LEAGUE_BY_KEY.nfl, "30", "23", now, f);
    ok("66 unusable summary is flagged, not dropped silently", h1.meetings.length === 0 && h1.errors.some((x) => /espn_summary_unusable/.test(x)), h1);
    bad = false;
    const h2 = await E.headToHead(env, E.LEAGUE_BY_KEY.nfl, "30", "23", now, f);
    ok("67 the bad summary was not cached; the retry reads the good one", h2.meetings.length === 1 && summaryCalls === 2, [h2.meetings.length, summaryCalls]);
  } finally { delete globalThis.caches; } }

/* 74/78/100: blank and fractional scores are not finals */
{ const body = { events: [{ id: "1", date: "2026-01-01T00:00Z", season: { type: 2 }, competitions: [{ status: { type: { name: "STATUS_FINAL", completed: true, state: "post" } }, competitors: [
    { homeAway: "home", team: { id: "1", displayName: "H" }, score: "17", linescores: [{ value: "" }, { value: 7 }, { value: 3 }, { value: 7 }] },
    team("2", "away", [0, 10, 0, 0])] }] }] };
  const r = E.rowsOf(body, null)[0];
  ok("74/78 a blank quarter is missing, not zero", r.q[0] === null && !E.validFinal(r), r.q);
  const frac = Object.assign({}, r, { q: [[7.5, 0], [3, 10], [3, 0], [3.5, 0]], qt: [17, 10], hs: 17, as: 10 });
  ok("100 fractional quarters are not a final", !E.validFinal(frac)); }

/* 87: a game corrected to postponed leaves the finals */
{ const fin = { id: "g1", t: now - 864e5, done: true, void: false, ty: 2, ns: false, h: { id: "30" }, a: { id: "23" }, hs: 17, as: 10, q: [[7, 0], [3, 10], [3, 0], [4, 0]], qt: [17, 10], ot: 0 };
  const m = E.mergeRows([fin], [], [Object.assign({}, fin, { done: false, void: true })], now);
  ok("87 postponed correction removes the final", m.finals.length === 0 && m.sched.length === 1, [m.finals.length, m.sched.length]); }

/* page functions, taken from index.html as they stand */
const baseCtx = () => ({ console, Date, Math, JSON, Number, String, Array, Object, Set, Map, NaNv: NaN,
  isFiniteVal: (v) => typeof v === "number" ? Number.isFinite(v) : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) });

/* 57: a slower older answer never overwrites the cache of a newer one */
{ let calls = 0; const ctx = Object.assign(baseCtx(), { _cache: new Map(), _cacheSeq: new Map(), AbortController, setTimeout, clearTimeout, engineDebug() {}, g_fetchLog: [], AFDB: { log() {} },
    fetch: async () => { const n = ++calls; await new Promise((r) => setTimeout(r, n === 1 ? 40 : 5)); return { ok: true, status: 200, text: async () => JSON.stringify({ v: n === 1 ? "OLD" : "NEW" }) }; } });
  vm.createContext(ctx); vm.runInContext(grab("fetchJson", true), ctx);
  const p1 = ctx.fetchJson("https://x/e", "t", 60000, 1000); await new Promise((r) => setTimeout(r, 10));
  const p2 = ctx.fetchJson("https://x/e", "t", 60000, 1000); await Promise.all([p1, p2]);
  ok("57 cache keeps the newer answer", (await ctx.fetchJson("https://x/e", "t", 60000, 1000)).v === "NEW" && calls === 2, calls); }

/* 52: a rate limit is not retried at once */
{ let calls = 0; const ctx = Object.assign(baseCtx(), { window: {}, sportyTT: async () => { calls++; throw new Error("SportyBet HTTP 429"); },
    afAddSportyId: (out, v) => { const s = String(v || ""); if (s && !out.includes(s)) out.push(s); }, afSportyIdCandidates: () => ["12345"],
    afSportyParticipants: () => ({ home: "H", away: "A" }), afSportyParticipantIds: () => ({ home: "", away: "" }), afSportyPrematchStatus: () => ({ ok: true }), afSportyBookEventRef: (e, f) => f });
  vm.createContext(ctx); vm.runInContext(grab("afFetchVerifiedPrematchEvent", true), ctx);
  const r = await ctx.afFetchVerifiedPrematchEvent({ home: "H", away: "A", eventId: "12345" }, false);
  ok("52 no immediate retry on 429", calls === 1 && r.transient === true, calls); }

/* 61: the prefetch map is capped */
{ const ctx = Object.assign(baseCtx(), { AP_PREFETCH_MAP: Object.create(null), AP_PREFETCH_MAX_AGE: 600000,
    autoFixtureFromGame: (g) => ({ eventId: g.value }), autoMarketCacheKey: (f) => String(f.eventId), autoTotalMarketStatus: async () => ({ eligible: false }), afAvail: () => ({}) });
  vm.createContext(ctx); vm.runInContext(grab("startAutoMarketPreflight"), ctx);
  for (let i = 0; i < 600; i++) ctx.startAutoMarketPreflight({ value: "e" + i });
  ok("61 prefetch map capped at 300", Object.keys(ctx.AP_PREFETCH_MAP).length === 300, Object.keys(ctx.AP_PREFETCH_MAP).length); }

/* 65 (page side): 401 and unusable summaries mark the meetings failed; 404 does not */
{ const mk = (errors) => { const ctx = Object.assign(baseCtx(), { AF_WORKER_URL: "https://x", AF_H2H_TTL_MS: 1000, AF_CONFIG: { h2hMax: 10 },
      afBucket: (ms, s) => Math.floor(ms / s) * s, fetchJson: async () => ({ ok: true, meetings: [], errors }), afMeetingRow: () => null });
    vm.createContext(ctx); vm.runInContext(grab("afFetchH2H", true), ctx); return ctx.afFetchH2H({ key: "nfl" }, "30", "23", Date.now()); };
  ok("65 page: 401 is a gap", !!(await mk(["2026: espn_http_401"])).failed);
  ok("66 page: unusable summary is a gap", !!(await mk(["9002: espn_summary_unusable"])).failed);
  ok("65 page: 404 season stays clean", !(await mk(["2019: espn_http_404"])).failed); }

/* 86: a stale stats failure does not clear the newer match */
{ const els = { teamAName: { value: "H" }, teamBName: { value: "A" }, fetchBtn: { disabled: false } };
  const ctx = Object.assign(baseCtx(), { window: { __afMatchGen: 1 }, document: { getElementById: (id) => els[id] || { value: "", style: {} } },
    curLeague: () => ({ key: "nfl", name: "USA - NFL" }), normName: (s) => String(s).toLowerCase(),
    AppState: { fixture: { homeEspn: "1", awayEspn: "2" }, hist: { keep: 1 }, h2hSets: [1], lastFetch: { keep: 1 } },
    afLoadMatchData: async () => { await new Promise((r) => setTimeout(r, 20)); throw new Error("boom"); },
    fetchDone() {}, fetchSpin() {}, setVal() {}, setTag() {}, escapeHtml: String, setStatusHTML() {}, engineDebug() {}, statsSig: () => "",
    leagueStats: () => null, AF_CONFIG: { minGames: 10, lastN: 10, minLeagueGames: 60 }, AF_H2H_IDS: [], PLAYER_FIELDS: [], AFDB: { log() {} }, g_afFetchBound: null });
  vm.createContext(ctx); vm.runInContext(grab("fetchStats", true), ctx);
  const p = ctx.fetchStats(); ctx.window.__afMatchGen = 2; ctx.AppState.hist = { newer: 1 }; ctx.AppState.lastFetch = { newer: 1 }; await p;
  ok("86 stale failure leaves the newer match alone", ctx.AppState.hist.newer === 1 && ctx.AppState.lastFetch.newer === 1, ctx.AppState.hist); }

/* 89/92/99/100: fixture duplicates, positional quarters, meeting pair and scores */
{ const ctx = Object.assign(baseCtx(), { AF_CONFIG: { h2hMax: 10 }, normName: (s) => String(s || "").toLowerCase().trim(),
    afSportyParticipants: (ev) => ({ home: ev.homeTeamName || "", away: ev.awayTeamName || "" }), afSportyParticipantIds: () => ({ home: "", away: "" }),
    afTimestampMs: (v) => Number(v), afSportyBookEventRef: (ev, f) => String(ev.eventId || f), afSportyIdCandidates: (ev) => [String(ev.eventId)],
    afVerifiedEventFromRawListMarkets: (f) => f.markets && f.markets.length ? { ev: { markets: f.markets } } : null });
  vm.createContext(ctx);
  vm.runInContext([grab("afLiveRow"), grab("afMeetingRow"), grab("afFixtureFromEvent"), grab("afSportyListRows")].join(";"), ctx);
  const start = Date.now() + 864e5, lg = { key: "nfl", name: "USA - NFL" };
  const rows = ctx.afSportyListRows({ tournaments: [{ key: "nfl", events: [
    { eventId: "sr:match:1", homeTeamName: "H", awayTeamName: "A", estimateStartTime: start, status: 0, markets: [] },
    { eventId: "sr:match:1", homeTeamName: "H", awayTeamName: "A", estimateStartTime: start, status: 0, markets: [{ id: 225 }] }] }] }, lg);
  ok("89 duplicate fixture keeps the copy with lines", rows.length === 1 && !!rows[0].verifiedEvent, rows.length);
  const live = ctx.afLiveRow({ id: "9", competitions: [{ status: { type: { name: "STATUS_IN_PROGRESS", state: "in" }, period: 3 }, competitors: [
    { homeAway: "home", team: { id: "1" }, score: "14", linescores: [{ value: 7 }, { value: null }, { value: 7 }] },
    { homeAway: "away", team: { id: "2" }, score: "3", linescores: [{ value: 3 }, { value: null }, { value: 0 }] }] }] });
  ok("92 a missing quarter keeps its place", JSON.stringify(live.live) === "[[7,3],[null,null],[7,0]]", live.live);
  ok("99 another pair's meeting is refused", ctx.afMeetingRow({ id: "m", t: now, h: { id: "99" }, a: { id: "98" }, hs: 35, as: 24, q: [[7, 3], [7, 7], [7, 7], [14, 7]] }, "30") === null);
  ok("100 fractional or half-over-full meeting is refused", ctx.afMeetingRow({ id: "m", t: now, h: { id: "30" }, a: { id: "23" }, hs: 35.5, as: 24, q: [[21, 3], [21, 7], [0, 7], [0, 7]] }, "30") === null
    && ctx.afMeetingRow({ id: "m", t: now, h: { id: "30" }, a: { id: "23" }, hs: 35, as: 24, q: [[21, 3], [21, 7], [0, 7], [0, 7]] }, "30") === null);
  const good = ctx.afMeetingRow({ id: "m", t: now, h: { id: "23" }, a: { id: "30" }, hs: 24, as: 35, q: [[3, 7], [7, 7], [7, 7], [7, 14]] }, "30");
  ok("100 a normal meeting still reads, turned to the home side", good && good.home === 35 && good.h1Home === 14, good); }

console.log("phase5 af-b: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
