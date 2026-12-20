/* TT-CB-FALLBACK-V1: while SportyBet's list is old, Cloudbet's Czech Liga Pro / TT Elite matches are added under their
   SportyBet ids (Sportradar match id) in SportyBet's market shape (238 total=X, 247 gamenr=1|total=X, outcomes 12/13);
   Setka and unknown leagues are left out; only verified Cloudbet keys give lines; the page is dropped when SportyBet
   answers again. Run: node tests/cb-fallback.test.mjs */
import { cloudbetStep } from "../worker/legacy.js";
import { VERIFIED_KEYS, sbLines, srPair } from "../worker/cb-fallback.js";
import { mapMarket } from "../worker/lines.js";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
const store = new Map(); const env = { CLOUDBET_API_KEY: "test", TT_BUCKET: { get: async (k) => store.has(k) ? { text: async () => store.get(k), etag: "e" } : null, put: async (k, v) => { store.set(k, String(v)); return {}; } } };
const now = Math.floor(Date.now() / 3600e3) * 3600e3, t1 = now + 2 * 3600e3; /* relative to the real clock: the list writer drops matches that have started */
const sel = (o, params, price) => ({ outcome: o, params, price, status: "SELECTION_ENABLED" });
const mk = { "table_tennis.totals": { submarkets: { "period=ft": { selections: [sel("over", "total=74.5", 1.85), sel("under", "total=74.5", 1.95)] } } } };
const cb = (id, h, a) => ({ id, home: { name: h }, away: { name: a }, status: "TRADING", cutoffTime: new Date(t1).toISOString(), markets: mk });
const rows = [
  { id: "sr:match:60000001", t: t1, tid: "36349", cat: "Czechia", tn: "Czech Liga Pro", league: "Czechia - Czech Liga Pro", h: { id: "sr:competitor:11", name: "Novak, Jan" }, a: { id: "sr:competitor:12", name: "Svoboda, Petr" }, st: "not_started" },
  { id: "sr:match:60000002", t: t1, tid: "99999", cat: "World", tn: "Other Cup", league: "World - Other Cup", h: { id: "sr:competitor:13", name: "Other, One" }, a: { id: "sr:competitor:14", name: "Other, Two" }, st: "not_started" }];
const deps = { cbFixtures: async () => ({ events: [cb(501, "Jan Novak", "Petr Svoboda"), cb(502, "One Other", "Two Other"), cb(503, "Setka Player", "No Sportradar")], errors: [] }), srDay: async () => rows };
store.set("tt/v3/sb/snapshot.json", JSON.stringify({ mode: "multi", pages: { 1: { at: now - 3 * 3600e3, events: [] } }, nPages: 1, totalNum: 0 }));
const r0 = await cloudbetStep(env, {}, now, deps);
ok(r0 && r0.events === 0 && r0.skipped.noLines === 1, "no verified Cloudbet key yet: no lines served (" + JSON.stringify(r0 && r0.skipped) + ")");
VERIFIED_KEYS.add("table_tennis.totals|total");
const lines = sbLines(cb(501, "a", "b"), "sr:match:1");
ok(lines.total.length === 1 && lines.total[0].marketId === "238" && lines.total[0].specifier === "total=74.5", "total points -> SportyBet 238 total=74.5");
const snapA = JSON.parse(store.get("tt/v3/sb/snapshot.json")); snapA.pages.cb.builtAt = 0; store.set("tt/v3/sb/snapshot.json", JSON.stringify(snapA));
const r1 = await cloudbetStep(env, {}, now, deps);
ok(r1 && r1.events === 1 && r1.skipped.otherLeague === 1 && r1.skipped.noSportradar === 1, "Liga Pro match added; other league and unpaired (Setka) left out: " + JSON.stringify(r1 && r1.skipped));
const snap = JSON.parse(store.get("tt/v3/sb/snapshot.json")), ev = snap.pages.cb.events[0];
ok(ev && ev.eventId === "sr:match:60000001" && ev.cbId === "501" && ev.sport.category.tournament.id === "sr:tournament:36349", "served under the SportyBet id in the Liga Pro list");
const m = mapMarket(ev.markets[0], ev.eventId);
ok(m && m.key === "total" && m.line === 74.5 && m.over.outcomeId === "12" && m.over.odds === 1.85 && m.under.odds === 1.95, "the SportyBet line reader reads it like a SportyBet market: " + JSON.stringify(m));
const list = JSON.parse(store.get("tt/v3/sb/list/czech_liga_pro.json"));
ok(list.events.length === 1 && list.events[0].eventId === "sr:match:60000001", "Liga Pro list file holds the match");
const r2 = await cloudbetStep(env, {}, now + 60e3, deps);
ok(r2 === null, "not rebuilt within 10 minutes");
const s2 = JSON.parse(store.get("tt/v3/sb/snapshot.json")); s2.pages[1].at = now + 5 * 60e3; store.set("tt/v3/sb/snapshot.json", JSON.stringify(s2));
const r3 = await cloudbetStep(env, {}, now + 6 * 60e3, deps);
ok(r3 && r3.cleared && !JSON.parse(store.get("tt/v3/sb/snapshot.json")).pages.cb, "Cloudbet page dropped once SportyBet answers again");
ok(srPair(rows, "Jan Novak", "Petr Svoboda", t1 + 3 * 3600e3) === null, "start 3 hours apart is not paired");
console.log("table tennis cloudbet-fallback tests: " + pass + " passed, " + fail + " failed"); if (fail) process.exit(1);
