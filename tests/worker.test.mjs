/* Worker end-to-end test with an in-memory R2 bucket and mocked SportyBet / gismo replies.
   Run: node tests/worker.test.mjs */
globalThis.__TN_GATE_GAP_MS = 0;
const W = await import("../worker/tt-worker.js");
const { mapMarket, fixtureOf, bestOfEvidence } = await import("../worker/lines.js");
const { mergeRows, leagueFormatProfile } = await import("../worker/archive.js");
const { fromSporty } = await import("../engine/tt-data.js");

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };

/* ---- in-memory R2 ---- */
function memBucket() {
  const m = new Map(); let n = 0;
  return {
    m,
    async get(k) { const o = m.get(k); return o ? { etag: o.etag, text: async () => o.body } : null; },
    async put(k, body, opts) { const cur = m.get(k); if (opts && opts.onlyIf && opts.onlyIf.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null; const etag = "e" + (++n); m.set(k, { body: String(body), etag }); return { etag }; },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; },
  };
}
const env = { TT_BUCKET: memBucket(), TT_ADMIN_KEY: "secret-admin-key", TT_BACKFILL_DAYS: "1" };

/* ---- fake upstream ---- */
const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
/* every final must fall on today's UTC day: 3 min apart, closer together in the first 2 h after midnight UTC */
const STEP = Math.max(1, Math.min(3 * 60e3, Math.floor((now - Date.parse(day + "T00:00:00Z")) / 45)));
const tour = { id: "sr:tournament:36349", name: "Czech Liga Pro", categoryName: "Czech Republic" };
const players = Array.from({ length: 8 }, (_, i) => ({ id: "sr:competitor:" + (100 + i), name: "Player " + String.fromCharCode(65 + i) }));
const finals = [];
for (let k = 0; k < 40; k++) {
  const h = players[k % 8], a = players[(k * 3 + 1) % 8]; if (h === a) continue;
  const strong = (k % 8) < 4, games = strong ? ["11:7", "11:9", "8:11", "11:6"] : ["9:11", "11:13", "11:5", "7:11"];
  const sa = games.filter((g) => { const [x, y] = g.split(":").map(Number); return x > y; }).length;
  finals.push({ eventId: "sr:match:" + (5000 + k), estimateStartTime: now - (k + 1) * STEP, homeTeamName: h.name, awayTeamName: a.name, homeTeamId: h.id, awayTeamId: a.id, matchStatus: "Ended", setScore: sa + ":" + (4 - sa), gameScore: games, sport: { category: { name: "Czech Republic", tournament: { id: tour.id, name: tour.name } } } });
}
finals.push({ eventId: "sr:match:9999", estimateStartTime: now - Math.min(60e3, STEP / 2), homeTeamName: "X/Y", awayTeamName: "Z/W", matchStatus: "Ended", setScore: "3:0", gameScore: ["11:1", "11:2", "11:3"] });
const market = (id, spec, a, b, ids) => ({ id, specifier: spec, status: 0, favourite: 1, outcomes: [{ id: ids[0], desc: a, odds: "1.85", isActive: 1 }, { id: ids[1], desc: b, odds: "1.90", isActive: 1 }] });
const setkaTour = { id: "sr:tournament:BOjA9suwrRkalOvNR2CJm-g-BcTtBBBFDQUWdehQXOA7aZw", name: "Setka Cup", categoryName: "Moldova" };
const setkaCat = { name: "Moldova", tournament: { id: setkaTour.id, name: "Setka Cup" } };
const setkaFixture = { eventId: "sr:match:BL6v5QfBBRQyg2OAp2ScNUQ", estimateStartTime: now + 1800e3, homeTeamName: "Stanciu, Dinu", awayTeamName: "Rusu, Ion", homeTeamId: "sr:competitor:Bt8xO|rXBTAa9nB-vIyjSaQ", awayTeamId: "sr:competitor:BqQ1", matchStatus: "Not start", sport: { category: setkaCat },
  markets: [{ id: "186", status: 0, outcomes: [{ id: "4", desc: "Home", odds: "1.75", isActive: 1 }, { id: "5", desc: "Away", odds: "1.99", isActive: 1 }] }] };
const upcoming = [{ eventId: "sr:match:7001", estimateStartTime: now + 3600e3, homeTeamName: players[0].name, awayTeamName: players[5].name, homeTeamId: players[0].id, awayTeamId: players[5].id, matchStatus: "Not start",
  sport: { category: { name: "Czech Republic", tournament: { id: tour.id, name: tour.name } } },
  markets: [market("186", "", "Home", "Away", ["4", "5"]), market("238", "total=74.5", "Over 74.5", "Under 74.5", ["12", "13"]), market("247", "gamenr=1|total=18.5", "Over 18.5", "Under 18.5", ["12", "13"]), market("247", "gamenr=2|total=18.5", "Over 18.5", "Under 18.5", ["12", "13"])] }];
const gismoMatches = finals.slice(0, 10).map((f) => ({ _id: Number(f.eventId.split(":")[2]), _dt: { uts: Math.floor(f.estimateStartTime / 1000) }, status: { name: "Ended" }, bestofsets: 5,
  teams: { home: { _id: 7e7 + Number(f.homeTeamId.split(":")[2]), uid: Number(f.homeTeamId.split(":")[2]), name: f.homeTeamName }, away: { _id: 7e7 + Number(f.awayTeamId.split(":")[2]), uid: Number(f.awayTeamId.split(":")[2]), name: f.awayTeamName } },
  result: { home: Number(f.setScore[0]), away: Number(f.setScore[2]) }, periods: Object.fromEntries(f.gameScore.map((g, i) => [ "p" + (i + 1), { home: Number(g.split(":")[0]), away: Number(g.split(":")[1]) }])) }));
gismoMatches[1].periods.p2 = { home: 13, away: 11 }; /* one deliberate disagreement */
const calls = [];
globalThis.fetch = async (url) => {
  const u = String(url); calls.push(u);
  const reply = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj), json: async () => obj });
  if (u.includes("eventResultList")) { const pg = Number(new URL(u).searchParams.get("pageNum")); const rows = pg === 1 ? finals : []; return reply({ bizCode: 10000, data: { totalNum: finals.length, tournaments: [{ id: tour.id, name: tour.name, events: rows }] } }); }
  if (u.includes("pcUpcomingEvents")) return reply({ bizCode: 10000, data: { totalNum: upcoming.length + 1, tournaments: [{ id: tour.id, name: tour.name, events: upcoming }, { id: setkaTour.id, name: setkaTour.name, categoryName: "Moldova", events: [setkaFixture] }] } });
  if (u.includes("gismo/sport_matches/20/")) return reply({ doc: [{ event: "sport_matches", data: { sport: { realcategories: [{ name: "Czech Republic", tournaments: [{ name: "Czech Liga Pro", _utid: 36349, matches: u.includes(day) ? gismoMatches : [] }] }] } } }] });
  return { ok: false, status: 404, text: async () => "nf", json: async () => ({}) };
};
const call = async (path, init) => { const r = await W.default.fetch(new Request("https://w.local" + path, init), env); return { status: r.status, body: await r.json() }; };

/* ---- line mapping ---- */
const fx = fixtureOf(upcoming[0], tour, now);
ok(fx.lines.winner && fx.lines.total.length === 1 && fx.lines.first.length === 1 && fx.lines.first[0].line === 18.5, "markets mapped; game 2 ignored");
ok(fx.league === "Czechia - Czech Liga Pro" && fx.bo.present === false, "league name and no invented best-of");
ok(mapMarket(market("238", "total=74.5", "Over 75.5", "Under 74.5", ["12", "13"])).issue, "label/line mismatch reported");
ok(mapMarket(market("238", "total=74.25", "Over 74.25", "Under 74.25", ["12", "13"])).issue, "quarter line refused");
ok(bestOfEvidence({ bestofsets: 7 }).bestOf === 7 && bestOfEvidence({ x: { format: "Best of 5" } }).bestOf === 5 && bestOfEvidence({ a: { bestofsets: 5 }, b: { format: "bo7" } }).conflict, "best-of evidence");

/* ---- archive merge ---- */
{
  const d = { rows: {}, fetch: {} }, r = fromSporty(finals[0]);
  let c = mergeRows(d, "sporty", [r], 1); ok(c.added === 1 && d.rows[r.id].finalAt === 1, "first sight sets finalAt");
  c = mergeRows(d, "sporty", [r], 2); ok(c.same === 1 && d.rows[r.id].finalAt === 1, "re-ingest keeps knowledge time");
  const fixed = fromSporty(Object.assign({}, finals[0], { gameScore: ["11:7", "11:9", "8:11", "12:10"] }));
  c = mergeRows(d, "sporty", [fixed], 3); ok(c.changed === 1 && d.rows[r.id].history.length === 1, "correction recorded, not overwritten silently");
  ok(leagueFormatProfile([{ leagues: { L: { bestOf: { 5: 300 } } } }], "L").bestOf === 5 && leagueFormatProfile([{ leagues: { L: { bestOf: { 5: 300, 7: 5 } } } }], "L").bestOf === null, "league format profile needs one format");
}

/* ---- routes and cron ---- */
let r = await call("/health"); ok(r.body.ok && r.body.store, "health");
r = await call("/tt/admin/cron?step=recent", { method: "POST" }); ok(r.status === 401, "admin route closed without key");
const admin = { method: "POST", headers: { "X-TT-Admin": env.TT_ADMIN_KEY } };
r = await call("/tt/admin/cron?step=recent", admin); ok(r.body.ok && r.body.result.sporty.rows === finals.length && r.body.result.sporty.complete, "recent finals ingested: " + JSON.stringify(r.body.result && r.body.result.sporty));
r = await call("/tt/coverage?from=" + day + "&to=" + day);
const L = r.body.days[0].leagues["Czechia - Czech Liga Pro"]; ok(L && L.valid > 0 && L.both === 9 && L.conflict === 1, "coverage counts and source agreement: " + JSON.stringify(L));
r = await call("/tt/admin/cron?step=model", admin); ok(r.body.ok && r.body.result.ratings.waiting === "backfill", "no ratings before the history backfill is done: " + JSON.stringify(r.body.result && r.body.result.ratings));
r = await call("/tt/predict?eventId=sr:match:7001"); ok(r.status === 404, "fixture not in snapshot yet");
r = await call("/tt/admin/cron?step=backfill", admin); ok(r.body.ok && r.body.result.sporty.complete, "backfill day done");
r = await call("/tt/admin/cron?step=model", admin); const R1 = r.body.result.ratings;
ok(R1.rebuild && R1.rebuild.finished && R1.rebuild.reason === "first build" && R1.processed > 0, "first build replays the archive in knowledge order: " + JSON.stringify(R1));
r = await call("/tt/ratings?league=" + encodeURIComponent("Czechia - Czech Liga Pro")); ok(r.body.players === 8, "8 players rated");
r = await call("/tt/admin/cron?step=snapshot", admin); ok(r.body.ok && r.body.result.fixtures === 2 && r.body.result.newIdentityLinks === 2, "snapshot built; only the Setka players are new links (Liga Pro ids already known from gismo): " + JSON.stringify(r.body.result));
r = await call("/tt/predict?eventId=sr:match:7001"); const P = r.body;
ok(P.ok && P.markets.winner.pHome > 0 && P.markets.winner.pHome < 1, "winner probability");
ok(P.format.bestOf === null && P.markets.total.status === "ineligible" && P.markets.winner.status === "ineligible", "no best-of evidence -> winner/total ineligible (profile needs 200 finals)");
ok(P.markets.firstGame.status === "unvalidated" && P.markets.firstGame.lines.length === 1, "first game priced but unvalidated without evidence");
const fl = P.markets.firstGame.lines[0]; ok(Math.abs(fl.model.over + fl.model.under + fl.model.push - 1) < 1e-9, "first-game line probabilities sum to 1");
r = await call("/tt/archive?from=" + day + "&to=" + day); ok(r.body.n === finals.length && r.body.rows.filter((x) => x.ok).every((x) => x.finalAt) && r.body.rows.filter((x) => !x.ok).every((x) => !x.finalAt && x.reason === "doubles"), "archive export: valid rows carry finalAt, the doubles row is kept but rejected");
r = await call("/tt/admin/params", Object.assign({ body: JSON.stringify({ model: "old" }) }, admin)); ok(r.status === 409, "params from another model version refused");
ok(calls.filter((u) => u.includes("sportybet")).every((u) => u.includes("sr%3Asport%3A20") || u.includes("sr:sport:20")), "SportyBet calls ask for table tennis only");
r = await call("/tt/predict?eventId=nope"); ok(r.status === 404, "unknown fixture");
ok(["winner", "firstGame", "total"].every((k) => P.markets[k].verdict && ["PLAY", "NO PLAY"].includes(P.markets[k].verdict.call)) && P.markets.firstGame.verdict.call !== "PLAY", "every market has one verdict; nothing is PLAY without evidence: " + JSON.stringify(P.markets.firstGame.verdict));
{
  const { verdict } = await import("../worker/engine-run.js");
  const M = (status, grade) => ({ status, reliability: { grade, weakest: ["history"] } });
  const opts = [{ label: "Over 18.5", side: "over", line: 18.5, p: 0.6, odds: 1.9, ev: 0.14 }, { label: "Under 18.5", side: "under", line: 18.5, p: 0.4, odds: 1.9, ev: -0.24 }];
  ok(verdict(M("validated", "B"), opts, 0.02).call === "PLAY" && verdict(M("validated", "B"), opts, 0.02).pick === "Over 18.5", "validated + grade B + edge -> PLAY on the best side");
  ok(verdict(M("unvalidated", "A"), opts, 0.02).call === "NO PLAY" && /not yet validated/.test(verdict(M("unvalidated", "A"), opts, 0.02).reason) && verdict(M("unvalidated", "A"), opts, 0.02).pick === undefined, "unvalidated -> NO PLAY with the reason and no side");
  ok(verdict(M("validated", "C"), opts, 0.02).call === "NO PLAY" && verdict(M("validated", "C"), opts, 0.02).pick === undefined, "grade C -> NO PLAY, no side");
  ok(verdict(M("validated", "A"), opts, 0.2).pick === undefined, "edge below the minimum -> no side shown");
  ok(verdict(M("validated", "A"), opts, 0.2).call === "NO PLAY", "edge below the minimum -> NO PLAY");
  ok(verdict(M("validated", "A"), [Object.assign({}, opts[0], { odds: null })], 0.02).call === "NO PLAY", "no live price -> NO PLAY");
  ok(verdict({ status: "ineligible", reason: "x" }, opts, 0.02).call === "NO PLAY", "ineligible -> NO PLAY");
}
ok(P.identity.home.via === "id" && P.identity.away.via === "id" && P.ratingsGen === 1, "prediction says how each player was identified");

/* ---- matching a match from another site ---- */
const qs = (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
r = await call("/tt/match?" + qs({ home: "F Player", away: "Player A", start: new Date(now + 3600e3 + 4 * 60e3).toISOString() }));
ok(r.body.match.status === "matched" && r.body.match.swapped && r.body.match.eventId === "sr:match:7001", "other order + swapped sides + 4 min off -> matched: " + JSON.stringify(r.body.match));
ok(r.body.forQuery.pHome === r.body.prediction.markets.winner.pAway, "probabilities turned round to the outside site's home player");
r = await call("/tt/match?" + qs({ home: "Player A", away: "Player F", start: now + 6 * 3600e3 }));
ok(r.body.match.status === "unmatched" && r.body.prediction === null && r.body.match.candidates.length === 1, "right players, wrong time -> no prediction");
r = await call("/tt/match?" + qs({ home: "Dynu Stanciu", away: "Ion Rusu", start: now + 1800e3 }));
ok(r.body.match.status === "needs_confirmation" && r.body.prediction === null && r.body.match.suggest.length === 1, "spelling variant -> suggestion only: " + JSON.stringify(r.body.match));
r = await call("/tt/identity"); ok(r.body.review.length === 2 && r.body.ambiguous.length === 0, "unsure matches are listed for review");
r = await call("/tt/admin/alias", Object.assign({ body: JSON.stringify({ name: "Dynu Stanciu", id: "sr:competitor:nope" }) }, admin)); ok(r.status === 404, "alias to an unknown id refused");
r = await call("/tt/admin/alias", Object.assign({ body: JSON.stringify({ name: "Dynu Stanciu", id: setkaFixture.homeTeamId }) }, admin)); ok(r.body.ok, "alias confirmed");
r = await call("/tt/match?" + qs({ home: "Dynu Stanciu", away: "Ion Rusu", start: now + 1800e3 }));
ok(r.body.match.status === "matched" && r.body.prediction && r.body.prediction.eventId === setkaFixture.eventId, "after confirmation the same query matches");
r = await call("/tt/identity"); ok(r.body.review.length === 1, "confirmed name leaves the review list");

/* ---- Setka: the result row carries names only; it gets the ids of the fixture seen before the start ---- */
finals.push({ eventId: setkaFixture.eventId, estimateStartTime: now - 30e3, homeTeamName: "Stanciu, Dinu", awayTeamName: "Rusu, Ion", matchStatus: "Ended", setScore: "3:1", gameScore: ["11:5", "9:11", "11:7", "11:8"], sport: { category: setkaCat } });
r = await call("/tt/admin/cron?step=recent", admin); ok(r.body.result.sporty.idsFromFixtures === 1, "ids attached from the fixture: " + JSON.stringify(r.body.result.sporty));
r = await call("/tt/finals?date=" + day); const sk = r.body.day.rows[setkaFixture.eventId].best;
ok(sk.h.id === setkaFixture.homeTeamId && sk.a.id === setkaFixture.awayTeamId && sk.flags.includes("ids_from_fixture"), "archived Setka final has player ids");
r = await call("/tt/admin/cron?step=ratings", admin); ok(r.body.result.incremental && r.body.result.incremental.processed === 1, "new final learned incrementally: " + JSON.stringify(r.body.result));
r = await call("/tt/ratings?league=" + encodeURIComponent("Moldova - Setka Cup")); ok(r.body.ratings.some((x) => x.id === setkaFixture.homeTeamId), "Setka player rated under the id");

/* ---- out-of-order result: not learned out of order; a rebuild learns it in order ---- */
finals.push({ eventId: "sr:match:6001", estimateStartTime: now - 40 * 3600e3, homeTeamName: players[1].name, awayTeamName: players[2].name, matchStatus: "Ended", setScore: "3:0", gameScore: ["11:3", "11:4", "11:5"], sport: { category: { name: "Czech Republic", tournament: { id: tour.id, name: tour.name } } } });
const lateDay = new Date(now - 40 * 3600e3).toISOString().slice(0, 10);
const { ingest } = await import("../worker/archive.js"); await ingest(env, "sporty", [fromSporty(finals[finals.length - 1])]); await W.stepRecent(env);
const { queueDays } = await import("../worker/engine-run.js"); await queueDays(env, [lateDay]);
r = await call("/tt/admin/cron?step=ratings", admin); ok(r.body.result.incremental.processed === 0 && r.body.result.incremental.lateOrCorrectedPending === 1, "late result held back, rebuild pending: " + JSON.stringify(r.body.result.incremental));
r = await call("/tt/status"); ok(r.body.ratings.lateOrCorrectedPending === 1 && r.body.ratings.activeGeneration === 1, "status shows the pending rebuild");
const before = (await call("/tt/ratings?league=" + encodeURIComponent("Czechia - Czech Liga Pro"))).body.matches;
r = await call("/tt/admin/cron?step=rebuild", admin); ok(r.body.result.rebuild.finished && r.body.result.rebuild.gen === 2, "rebuild into generation 2: " + JSON.stringify(r.body.result.rebuild));
const after = (await call("/tt/ratings?league=" + encodeURIComponent("Czechia - Czech Liga Pro"))).body.matches;
ok(after === before + 1, "rebuilt ratings include the late result exactly once: " + before + " -> " + after);
ok(![...env.TT_BUCKET.m.keys()].some((k) => k.includes("ratings/g1/")), "old generation removed");
r = await call("/tt/admin/cron?step=ratings", admin); ok(r.body.result.incremental.processed === 0 && r.body.result.incremental.lateOrCorrectedPending === 0, "nothing learned twice after the swap: " + JSON.stringify(r.body.result.incremental));

/* ---- a name used by two players blocks prediction ---- */
upcoming.push({ eventId: "sr:match:7002", estimateStartTime: now + 7200e3, homeTeamName: players[0].name, awayTeamName: players[3].name, homeTeamId: "sr:competitor:555", awayTeamId: players[3].id, matchStatus: "Not start", sport: { category: { name: "Czech Republic", tournament: { id: tour.id, name: tour.name } } }, markets: [] });
await call("/tt/admin/cron?step=snapshot", admin);
r = await call("/tt/identity"); ok(r.body.ambiguous.length === 1 && r.body.ambiguous[0].ids.length === 2, "shared name detected: " + JSON.stringify(r.body.ambiguous));
r = await call("/tt/predict?eventId=sr:match:7002"); ok(r.body.markets.winner.verdict.call === "NO PLAY" && r.body.markets.winner.status === "ineligible" && /identity/.test(r.body.markets.winner.reason) && r.body.markets.winner.pHome === undefined, "no numbers for an ambiguous player");
r = await call("/tt/predict?eventId=sr:match:7001"); ok(r.body.markets.winner.status === "ineligible" && /identity/.test(r.body.markets.winner.reason), "the same name in another fixture is blocked too");

/* ENGINE-LOCK-V3: with TT_ENGINE_PIN set every route needs the token (the basketball lock) */
{ const LE = Object.assign({}, env, { TT_ENGINE_PIN: "2468" }), lc = async (p, init) => { const x = await W.default.fetch(new Request("https://w.local" + p, init), LE); return { status: x.status, body: await x.json() }; };
  let q = await call("/lock/v1/check"); ok(q.body.configured === false, "no PIN -> no lock");
  q = await lc("/tt/picks"); ok(q.status === 401 && q.body.error === "pin_required", "PIN set -> data refused without the token");
  q = await lc("/lock/v1/unlock", { method: "POST", headers: { "Content-Type": "text/plain", "CF-Connecting-IP": "1.2.3.4" }, body: JSON.stringify({ pin: "1111" }) }); ok(q.status === 403 && q.body.triesLeft === 3, "wrong PIN refused");
  q = await lc("/lock/v1/unlock", { method: "POST", headers: { "Content-Type": "text/plain", "CF-Connecting-IP": "1.2.3.5" }, body: JSON.stringify({ pin: "2468" }) }); const t = q.body.token; ok(q.body.ok && /^v3\./.test(t), "right PIN -> token");
  q = await lc("/tt/picks?lk=" + encodeURIComponent(t)); ok(q.status !== 401, "the token opens the data: " + q.status);
  q = await lc("/lock/v1/check?token=" + encodeURIComponent(t)); ok(q.body.valid === true, "token check"); }

console.log(`worker tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
