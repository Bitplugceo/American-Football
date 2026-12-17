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
    async list({ prefix }) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; },
  };
}
const env = { TT_BUCKET: memBucket(), TT_ADMIN_KEY: "secret-admin-key" };

/* ---- fake upstream ---- */
const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
const tour = { id: "sr:tournament:36349", name: "Czech Liga Pro", categoryName: "Czech Republic" };
const players = Array.from({ length: 8 }, (_, i) => ({ id: "sr:competitor:" + (100 + i), name: "Player " + String.fromCharCode(65 + i) }));
const finals = [];
for (let k = 0; k < 40; k++) {
  const h = players[k % 8], a = players[(k * 3 + 1) % 8]; if (h === a) continue;
  const strong = (k % 8) < 4, games = strong ? ["11:7", "11:9", "8:11", "11:6"] : ["9:11", "11:13", "11:5", "7:11"];
  const sa = games.filter((g) => { const [x, y] = g.split(":").map(Number); return x > y; }).length;
  finals.push({ eventId: "sr:match:" + (5000 + k), estimateStartTime: now - (k + 1) * 3 * 60e3, homeTeamName: h.name, awayTeamName: a.name, homeTeamId: h.id, awayTeamId: a.id, matchStatus: "Ended", setScore: sa + ":" + (4 - sa), gameScore: games, sport: { category: { name: "Czech Republic", tournament: { id: tour.id, name: tour.name } } } });
}
finals.push({ eventId: "sr:match:9999", estimateStartTime: now - 60e3, homeTeamName: "X/Y", awayTeamName: "Z/W", matchStatus: "Ended", setScore: "3:0", gameScore: ["11:1", "11:2", "11:3"] });
const market = (id, spec, a, b, ids) => ({ id, specifier: spec, status: 0, favourite: 1, outcomes: [{ id: ids[0], desc: a, odds: "1.85", isActive: 1 }, { id: ids[1], desc: b, odds: "1.90", isActive: 1 }] });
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
  if (u.includes("pcUpcomingEvents")) return reply({ bizCode: 10000, data: { totalNum: 1, tournaments: [{ id: tour.id, name: tour.name, events: upcoming }] } });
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
r = await call("/tt/admin/cron?step=model", admin); ok(r.body.ok && r.body.result.ratings.processed > 0, "ratings learned: " + JSON.stringify(r.body.result && r.body.result.ratings));
r = await call("/tt/ratings?league=" + encodeURIComponent("Czechia - Czech Liga Pro")); ok(r.body.players === 8, "8 players rated");
r = await call("/tt/admin/cron?step=snapshot", admin); ok(r.body.ok && r.body.result.fixtures === 1, "snapshot built");
r = await call("/tt/predict?eventId=sr:match:7001"); const P = r.body;
ok(P.ok && P.markets.winner.pHome > 0 && P.markets.winner.pHome < 1, "winner probability");
ok(P.format.bestOf === null && P.markets.total.status === "ineligible" && P.markets.winner.status === "ineligible", "no best-of evidence -> winner/total ineligible (profile needs 200 finals)");
ok(P.markets.firstGame.status === "unvalidated" && P.markets.firstGame.lines.length === 1, "first game priced but unvalidated without evidence");
const fl = P.markets.firstGame.lines[0]; ok(Math.abs(fl.model.over + fl.model.under + fl.model.push - 1) < 1e-9, "first-game line probabilities sum to 1");
r = await call("/tt/archive?from=" + day + "&to=" + day); ok(r.body.n === finals.length && r.body.rows.filter((x) => x.ok).every((x) => x.finalAt) && r.body.rows.filter((x) => !x.ok).every((x) => !x.finalAt && x.reason === "doubles"), "archive export: valid rows carry finalAt, the doubles row is kept but rejected");
r = await call("/tt/admin/params", Object.assign({ body: JSON.stringify({ model: "old" }) }, admin)); ok(r.status === 409, "params from another model version refused");
ok(calls.filter((u) => u.includes("sportybet")).every((u) => u.includes("sr%3Asport%3A20") || u.includes("sr:sport:20")), "SportyBet calls ask for table tennis only");
r = await call("/tt/predict?eventId=nope"); ok(r.status === 404, "unknown fixture");

console.log(`worker tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
