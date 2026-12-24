/* AF-CB-FALLBACK-V1: Cloudbet American football lines written as SportyBet events at all times, SportyBet never waited for
   (worker/cb-fallback.js + worker/legacy.js), without any network.
   Cloudbet answers: real, read 21 Dec 2026 (tests/fixtures/cloudbet-nfl-20261221.json, trimmed). Every real line was listed
   unopened that day, so the opened cases below copy it and open lines (marked "test-made").
   Sportradar day list: the sport_matches shape the tennis worker reads every day; the American football games in it are
   test-made from SportyBet's real KC v NE event (sr:match:71516172, 22 Dec 01:15 UTC).
   Run: node tests/cb-fallback.test.mjs */
import fs from "fs";
const C = await import("../worker/cb-fallback.js");
const L = await import("../worker/legacy.js");
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
const fx = JSON.parse(fs.readFileSync(new URL("./fixtures/cloudbet-nfl-20261221.json", import.meta.url)));
const ev = fx.event, KICK = Date.parse("2026-12-22T01:15:00Z");
const clone = (x) => JSON.parse(JSON.stringify(x));
const byId = (ms, id) => ms.filter((m) => m.id === id);

/* 1. Cloudbet -> SportyBet markets, real answer (lines not opened) */
let ms = C.sbMarketsFromCloudbet(ev, false, { home: "Kansas City Chiefs", away: "New England Patriots" });
ok(byId(ms, "225").length > 0 && byId(ms, "68").length > 0 && byId(ms, "227").length === 1 && byId(ms, "228").length === 1 && byId(ms, "223").length > 0, "all five SportyBet markets come out: 225, 68, 227, 228, 223");
ok(ms.every((m) => ["225", "68", "227", "228", "223"].includes(m.id)), "quarter totals and the 2nd-half total are never taken");
const t0 = byId(ms, "225")[0];
ok(t0.specifier === "total=37" && t0.favourite === 1 && byId(ms, "225").slice(1).every((m) => m.favourite === 0), "Cloudbet's first-listed (main) total 37 is marked favourite");
ok(t0.outcomes[0].id === "12" && t0.outcomes[1].id === "13" && t0.outcomes.every((o) => o.isActive === 0) && t0.status === 2, "a line Cloudbet has not opened keeps its line and outcome ids");
ok(byId(ms, "227")[0].specifier === "total=24.5" && byId(ms, "228")[0].specifier === "total=13.5" && /^Kansas City Chiefs/.test(byId(ms, "227")[0].desc), "team totals: home 24.5 -> 227, away 13.5 -> 228");
const h0 = byId(ms, "223")[0];
ok(h0.specifier === "hcp=-10.5" && h0.outcomes[0].id === "1714" && h0.outcomes[1].id === "1715" && h0.outcomes[0].desc === "Home (-10.5)" && h0.outcomes[1].desc === "Away (+10.5)", "handicap: Cloudbet home -10.5 -> SportyBet hcp=-10.5, 1714 / 1715");
ok(byId(ms, "68")[0].specifier === "total=18.5", "1st half total 18.5 -> 68");

/* 2. teams listed the other way round by Sportradar */
const sw = C.sbMarketsFromCloudbet(ev, true, { home: "New England Patriots", away: "Kansas City Chiefs" });
ok(byId(sw, "227")[0].specifier === "total=13.5" && byId(sw, "228")[0].specifier === "total=24.5", "swapped: Cloudbet's home team total goes to SportyBet's away market");
ok(byId(sw, "223")[0].specifier === "hcp=10.5" && byId(sw, "223")[0].outcomes[0].desc === "Home (+10.5)", "swapped: the handicap changes sign (SportyBet's home is Cloudbet's away)");

/* 3. opened lines (test-made on the real ladder): prices only pick the main line and are never written */
const priced = clone(ev);
const sub = priced.markets["american_football.handicap"].submarkets["period=ot&period=ft"].selections;
sub[0].status = sub[1].status = "SELECTION_ENABLED"; sub[0].price = 1.95; sub[1].price = 1.87;
const tt = priced.markets["american_football.totals"].submarkets["period=ot&period=ft"].selections; tt[0].status = "SELECTION_ENABLED"; tt[0].price = 1.9;
const pm = C.sbMarketsFromCloudbet(priced, false, { home: "Kansas City Chiefs", away: "New England Patriots" });
const ph = byId(pm, "223")[0];
ok(ph.status === 0 && ph.outcomes[0].isActive === 1 && ph.outcomes[1].isActive === 1, "both sides open: status 0");
const pswap = byId(C.sbMarketsFromCloudbet(priced, true, { home: "NE", away: "KC" }), "223")[0];
ok(pswap.status === 0 && pswap.specifier === "hcp=10.5", "swapped: the open handicap changes sign");
ok(!/odds|price|probability/i.test(JSON.stringify([pm, ms, sw])), "no price is written anywhere");
ok(byId(pm, "225")[0].status === 2 && byId(pm, "225")[0].outcomes[0].isActive === 1 && byId(pm, "225")[0].outcomes[1].isActive === 0, "one side open: the line stays listed");
{ const b = clone(ev), s = b.markets["american_football.totals"].submarkets["period=ot&period=ft"].selections, at = {};
  s.forEach((x) => { const k = /total=([\d.]+)/.exec(x.params)[1]; (at[k] = at[k] || []).push(x); });
  const ks = Object.keys(at).filter((k) => at[k].length === 2); at[ks[0]].forEach((x, i) => { x.status = "SELECTION_ENABLED"; x.price = i ? 2.4 : 1.5; }); at[ks[1]].forEach((x) => { x.status = "SELECTION_ENABLED"; x.price = 1.91; });
  const m = byId(C.sbMarketsFromCloudbet(b, false, { home: "KC", away: "NE" }), "225").filter((x) => x.favourite === 1);
  ok(m.length === 1 && m[0].specifier === "total=" + ks[1], "the most balanced line is the main one (" + JSON.stringify(ks.slice(0, 2)) + ")"); }

/* 4. names and pairing */
ok(C.cbNames(ev.home).has("kansas city chiefs") && C.cbNames(ev.home).has("kc chiefs"), "Cloudbet team: short name and the full name in its key");
ok(C.cbNames({ name: "Arizona State", key: "cd6c-arizona-state-sun-devilsevils" }).has("arizona state"), "a damaged key still leaves the short name");
const KC = { n: "Kansas City Chiefs", m: "Chiefs", id: "sr:competitor:4422" }, NE = { n: "New England Patriots", m: "Patriots", id: "sr:competitor:4424" };
const NYG = { n: "New York Giants", m: "Giants", id: "g" }, NYJ = { n: "New York Jets", m: "Jets", id: "j" };
const srGames = [{ id: 71516172, uts: KICK / 1000, cat: "USA", tn: "NFL", tid: "sr:tournament:31", h: KC, a: NE }, { id: 1, uts: KICK / 1000, cat: "USA", tn: "NFL", tid: "sr:tournament:31", h: NYG, a: NYJ }];
const p1 = C.srPair(srGames, ev, KICK);
ok(p1 && p1.g.id === 71516172 && p1.swapped === false, "KC Chiefs v NE Patriots -> sr:match:71516172 (SportyBet's id)");
const p2 = C.srPair(srGames, { home: ev.away, away: ev.home }, KICK);
ok(p2 && p2.g.id === 71516172 && p2.swapped === true, "listed the other way round: paired, swapped");
ok(C.srPair(srGames, ev, KICK + 4 * 3600e3) === null, "more than 3 h apart: no pair");
ok(C.srPair(srGames.concat([Object.assign({}, srGames[0], { id: 9 })]), ev, KICK) === null, "two equal candidates: no pair (never a guess)");
const jets = { home: { name: "NY Jets", key: "cd8e-new-york-jets" }, away: { name: "NY Giants", key: "cd8d-new-york-giants" } };
const pj = C.srPair(srGames, jets, KICK);
ok(pj && pj.g.id === 1 && pj.swapped === true, "NY Jets v NY Giants: Jets are Sportradar's away team -> swapped, not straight");
ok(C.nameSim("new york jets", "new york giants") < 0.75 && C.nameSim("texas state", "texas state bobcats") >= 0.75, "name similarity: city alone is weak, full short name is strong");

/* 5. the supplement */
const comp = fx.competition;
const evFor = (id) => (String(id) === "37629614" ? priced : null);
let calls = [];
const deps = (over) => Object.assign({
  cbGet: async (p) => { calls.push(p); if (p === "/competitions/" + C.CB_COMPS.nfl) return { body: comp }; if (p === "/competitions/" + C.CB_COMPS.ncaaf) return { body: { events: [] } }; const m = /^\/events\/(\d+)$/.exec(p); const b = m && evFor(m[1]); return b ? { body: b } : { error: "cloudbet_http_404" }; },
  srDay: async () => srGames, leagueOf: L.leagueOfName,
}, over || {});
const NOW = Date.parse("2026-12-21T08:30:00Z");
let sup = await C.buildSupplement(null, deps(), NOW);
const g1 = sup.events.find((e) => e.cbId === "37629614");
ok(g1 && g1.eventId === "sr:match:71516172" && g1.homeTeamName === "Kansas City Chiefs" && g1.homeTeamId === "sr:competitor:4422" && g1.lk === "nfl" && g1.src === "cloudbet", "KC v NE comes out as SportyBet's sr:match:71516172 with Sportradar's team ids");
ok(g1.estimateStartTime === KICK && g1.markets.some((m) => m.id === "223" && m.status === 0), "start time and the open handicap are carried");
ok(sup.skipped.outright === 1 && sup.skipped.noSportradar === 1, "the outright is left out; PHI v HOU has no Sportradar game here -> left out (could not be booked)");
ok(calls.filter((p) => p.startsWith("/events/")).length === 1, "only paired games are read for markets");
calls = [];
const sup2 = await C.buildSupplement(sup, deps(), NOW + 5 * 60e3);
ok(calls.filter((p) => p.startsWith("/events/")).length === 0 && sup2.events.length === 1, "re-read only after 20 minutes; the pair is remembered");
calls = [];
const sup3 = await C.buildSupplement(sup, deps(), NOW + 25 * 60e3);
ok(sup3.events.length === 1 && calls.filter((p) => p.startsWith("/events/")).length === 1, "after 20 minutes the game's lines are read again");
const sup4 = await C.buildSupplement(null, deps(), KICK + 60e3);
ok(sup4.events.length === 0 && sup4.skipped.started >= 1, "started games are left out");
const fcs = await C.buildSupplement(null, deps({ srDay: async () => [Object.assign({}, srGames[0], { tn: "NCAA Division I, FCS National Championship" })] }), NOW);
ok(fcs.events.length === 0 && fcs.skipped.league === 1, "a game Sportradar files under another league (FCS) is left out");
const down = await C.buildSupplement(sup, deps({ cbGet: async () => ({ error: "cloudbet_http_503" }) }), NOW + 30 * 60e3);
ok(down.events.length === 1 && down.errors.length >= 1, "Cloudbet down: the last supplement's games are kept, the error is reported");

/* 6. lists: Cloudbet's games always; SportyBet's copy only for what Cloudbet does not list */
const mk = [{ id: "225", specifier: "total=38", status: 0, favourite: 1, outcomes: [{ id: "12" }, { id: "13" }] }];
const snapEv = { eventId: "sr:match:1", estimateStartTime: KICK + 3600e3, homeTeamName: "A", awayTeamName: "B", lk: "nfl", markets: mk, checkedAt: NOW };
const merged = C.withSupplement([snapEv], sup, "nfl", NOW);
ok(merged.length === 2 && merged[0].eventId === "sr:match:71516172" && merged[0].srPair === undefined && merged[0].readAt === undefined, "list = snapshot games + Cloudbet games, by start time, internal fields dropped");
const same = (o) => C.withSupplement([Object.assign({}, snapEv, { eventId: "sr:match:71516172" }, o)], sup, "nfl", NOW);
ok(same({}).length === 1 && same({})[0].src === "cloudbet", "a game both list: Cloudbet's lines, also beside a SportyBet copy of just now");
{ const own = sup.events[0].markets.map((m) => m.id), odd = { id: "999", specifier: "total=1", status: 0, outcomes: [{ id: "12" }, { id: "13" }] }, two = [Object.assign({}, sup.events[0].markets[0], { specifier: "total=1" }), odd];
  const a = same({ markets: two })[0].markets, b = same({ markets: two, checkedAt: NOW - C.SB_FRESH_MS - 1 })[0].markets;
  ok(a.length === own.length + 1 && a[a.length - 1].id === "999" && !a.slice(0, -1).some((m) => m.specifier === "total=1"), "a market only SportyBet lists is added while its copy is fresh; Cloudbet's own markets stay as they are");
  ok(b.length === own.length && sup.events[0].markets.length === own.length, "an old copy adds nothing, and the stored list is not changed"); }
ok(same({ checkedAt: NOW - C.SB_FRESH_MS - 1 }).length === 1 && same({ checkedAt: NOW - C.SB_FRESH_MS - 1 })[0].src === "cloudbet", "an old SportyBet copy: Cloudbet's lines at once");
ok(same({ markets: [] })[0].src === "cloudbet" && same({ checkedAt: undefined })[0].src === "cloudbet", "a SportyBet copy without markets or read time: Cloudbet's lines");
ok(C.withSupplement([], sup, "nfl", NOW).length === 1, "no SportyBet list at all: Cloudbet's games are still there");
ok(C.withSupplement([], sup, "ncaaf", NOW).length === 0 && C.withSupplement([], sup, "nfl", KICK + 1).length === 0, "other league / started: not added");
{ const raw = [["37", 1.5, 2.5], ["38", 1.9, 1.92]].map(([l, a, b]) => ({ id: "225", specifier: "total=" + l, outcomes: [{ id: "12", odds: String(a), probability: "0.5" }, { id: "13", odds: String(b) }] }));
  const x = L.linesOnly(raw);
  ok(x[1].favourite === 1 && x[0].favourite === 0 && !/odds|probability/.test(JSON.stringify(x)) && L.linesOnly(x)[1].favourite === 1, "SportyBet's prices only mark the main line and are dropped");
  const by = L.snapshotByLeague({ v: 2, pages: { 1: { at: NOW, events: [Object.assign({}, snapEv, { markets: raw })] } } }, NOW).nfl[0];
  ok(by.markets[1].favourite === 1 && !/odds/.test(JSON.stringify(by)), "an older stored snapshot loses its prices when it is read"); }

/* 7. snapshot age and the cron step */
ok(C.snapshotAgeMs(null, NOW) === Infinity && C.snapshotAgeMs({ at: NOW - 60e3, pages: { 1: { at: NOW - 120e3 } } }, NOW) === 120e3, "snapshot age = its oldest page");
function memBucket() { const m = new Map(); return { m, async get(k) { const o = m.get(k); return o ? { text: async () => o } : null; }, async put(k, b) { m.set(k, b); return {}; }, async delete(k) { m.delete(k); }, async list() { return { objects: [] }; } }; }
const env = { TT_BUCKET: memBucket() };
const nokey = await C.cbStep(env, NOW, null, L.leagueOfName);
ok(nokey.keyed === false && !nokey.changed && !("stale" in nokey), "no CLOUDBET_API_KEY: nothing is built (and /af/health says keyed:false)");
{ const keyed = { TT_BUCKET: memBucket(), CLOUDBET_API_KEY: "test" }, real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (u) => { n++; const p = new URL(String(u)); const b = p.pathname.endsWith(C.CB_COMPS.nfl) ? comp : /\/events\//.test(p.pathname) ? evFor(p.pathname.split("/").pop()) : p.hostname.includes("sportradar") ? { doc: [{ data: { sport: { realcategories: [] } } }] } : { events: [] }; return new Response(JSON.stringify(b || {}), { status: b ? 200 : 404 }); };
  try {
    const fresh = await C.cbStep(keyed, NOW, { at: NOW - 60e3, pages: { 1: { at: NOW - 60e3, events: [] } } }, L.leagueOfName);
    ok(fresh.changed === true && n > 0, "a fresh SportyBet list does not hold Cloudbet back: it is read at once");
    const before = n, again = await C.cbStep(keyed, NOW + 60e3, null, L.leagueOfName);
    ok(!again.changed && n === before, "not read again within 10 minutes");
  } finally { globalThis.fetch = real; } }
{ const G = await import("../worker/gate.js"); ok(G.GAP_MS === 30 * 60e3 && G.BOOK_GAP_MS === 10e3, "SportyBet is asked for one line page every 30 minutes, a booking waits 10 seconds at most"); }
ok(C.SB_FRESH_MS === 90 * 60e3 && C.REBUILD_MS === 10 * 60e3 && C.MAX_EVENT_READS <= 16, "SportyBet's copy counts for 90 min, Cloudbet rebuilt every 10 min, at most 16 Cloudbet game reads a pass");

/* 8. no SportyBet request anywhere in the module */
const src = fs.readFileSync(new URL("../worker/cb-fallback.js", import.meta.url), "utf8");
ok(!/sportybet\.com/i.test(src) && !/sbJson|sbGate/.test(src), "the backup never sends a request to SportyBet");

console.log("american football cloudbet backup tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
