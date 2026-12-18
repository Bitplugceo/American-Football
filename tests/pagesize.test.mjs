/* Bigger SportyBet pages (worker/legacy.js BIG_PAGE): learnt from a normal page-1 answer, never an extra request.
   Run: node tests/pagesize.test.mjs */
const L = await import("../worker/legacy.js");
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
ok(L.pageSizeFor({}, "results", 1) === 200 && L.pageSizeFor({}, "results", 2) === 100, "unknown: page 1 asks 200, a later page 100 (same rows as before)");
let c = {}; L.learnPageSize(c, "results", 200, 200, 540);
ok(c.resultsPageSize === 200 && L.pageSizeFor(c, "results", 3) === 200, "200 rows came back: every later read uses 200");
c = {}; L.learnPageSize(c, "results", 200, 100, 540);
ok(c.resultsPageSize === 100 && L.pageSizeFor(c, "results", 1) === 100, "capped at 100 of 540: stays 100, page 2 continues where page 1 ended");
c = {}; L.learnPageSize(c, "results", 200, 60, 60);
ok(c.resultsPageSize === undefined, "a short window (60 rows) tells nothing: asked again next time");
c = { resultsPageSize: 100 }; L.learnPageSize(c, "results", 200, 300, 900);
ok(c.resultsPageSize === 100, "once learnt, kept");
ok(/pageSize=200&/.test(L.upcomingPath([], 1, 200)) && /pageSize=200$/.test(L.resultsPath([], 1, 2, 1, 200)) && /pageSize=100$/.test(L.resultsPath([], 1, 2, 1)), "paths carry the size");
const body = { data: { totalNum: 250, tournaments: [{ id: L.SETKA[0].tid, name: "Setka Cup", categoryName: "Czechia", events: [{ eventId: "sr:match:1", estimateStartTime: Date.now() + 1e6 }] }] } };
const snap = L.mergeUpcoming(null, body, 1, Date.now(), "slate", 200);
ok(snap.nPages === 2 && snap.next === 2, "match list of 250 at 200 a page: 2 pages, not 3");
console.log("page size tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
