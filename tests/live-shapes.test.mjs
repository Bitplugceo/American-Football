/* Parsers against real responses captured from the live feeds (tests/fixtures/live-shapes.json, 16-17 Dec 2026).
   These pin the field names and value formats the worker depends on, so a provider change shows up here. */
import fs from "fs";
import { fromGismo, fromSporty, reconcile, classifyStatus, leagueName } from "../engine/tt-data.js";
import { IdentityBook, learnKey, predictKey, nameKeyOf } from "../engine/tt-identity.js";
import { fixtureOf } from "../worker/lines.js";

const F = JSON.parse(fs.readFileSync(new URL("./fixtures/live-shapes.json", import.meta.url)));
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL: " + msg); } };

/* gismo */
const G = new Map();
F.gismo.forEach((b) => b.matches.forEach((m) => { const r = fromGismo(m, b.category, b.tournament); G.set(r.id, { r, m }); }));
for (const { r, m } of G.values()) {
  ok(r.id === "sr:match:" + m._id, "gismo id " + r.id);
  ok(r.h.id === "sr:competitor:" + m.teams.home.uid && r.a.id === "sr:competitor:" + m.teams.away.uid, "gismo competitor id comes from uid, not _id: " + r.id);
  ok(r.t === m._dt.uts * 1000, "gismo start time " + r.id);
  if (m.status.name === "Cancelled") ok(r.st === "cancelled" && !r.ok, "gismo cancelled " + r.id);
  if (m.status.name === "Ended") {
    const won = Math.max(m.result.home, m.result.away), need = (m.bestofsets + 1) / 2;
    if (won === need) ok(r.ok && r.bestOf === m.bestofsets && r.games.length === Object.keys(m.periods).filter((k) => /^p\d+$/.test(k)).length, "gismo valid final " + r.id);
    else ok(!r.ok && /best_of_/.test(r.reason), "gismo final whose game count contradicts bestofsets is rejected, not guessed: " + r.id + " " + r.reason);
  }
}
ok(G.get("sr:match:77909170").r.ok === false, "ETTU match labelled best-of-5 but won 2-1 is rejected");

/* SportyBet results */
const S = new Map();
F.sportyResults.forEach(({ tournament, event }) => { const r = fromSporty(event, tournament); S.set(r.id, { r, e: event }); });
for (const { r, e } of S.values()) {
  ok(r.league === leagueName(e.sport.category.name, e.sport.category.tournament.name), "sporty league from the event's own category " + r.id);
  if (e.matchStatus === "Ended") ok(r.ok && r.games.length === e.gameScore.length && r.sa + r.sb === e.gameScore.length && r.sa + ":" + r.sb === e.setScore, "sporty valid final " + r.id);
  if (e.matchStatus === "Cancelled") ok(r.st === "cancelled" && !r.ok, "sporty cancelled " + r.id);
  if (/^set \d/.test(e.matchStatus)) ok(r.st === "live" && !r.ok, "sporty in-play row is never a final " + r.id);
  ok(r.h.id === null, "results rows carry no competitor ids (identity comes from names / gismo) " + r.id);
}
ok([...S.values()].some(({ r }) => /^sr:match:[A-Za-z]/.test(r.id) && r.league.endsWith("Setka Cup") && r.ok), "Setka Cup finals with SportyBet-internal ids parse");
ok(S.get("sr:match:BoBWS1CnIQ|2PNZB-kcatWA").r.league === "Czechia - Setka Cup", "'Czech Republic' category is the same league as 'Czechia'");

/* both sources */
let both = 0;
for (const [id, { r: g }] of G) if (S.has(id)) { const x = reconcile(g, S.get(id).r); ok(x.agreement === "both", "gismo and SportyBet agree on " + id + " (" + x.detail + ")"); both++;
  if (g.ok) ok(x.row.h.id && x.row.h.id === g.h.id, "reconciled row keeps the gismo competitor id " + id); }
ok(both >= 5, "captured overlap " + both);

/* identity on real rows: gismo links name -> id; a names-only SportyBet row resolves to that id */
const book = new IdentityBook(); for (const { r } of G.values()) book.learnRow(r);
const g1 = G.get("sr:match:77832174").r, s1 = S.get("sr:match:77832174").r;
ok(s1.h.id === null && learnKey(s1.h, s1.league, book) === g1.h.id && learnKey(s1.a, s1.league, book) === g1.a.id, "names-only SportyBet row resolves to the gismo ids");
/* Setka: the fixture's SportyBet-internal ids are linked by the snapshot; a later names-only row resolves to them */
const setkaUp = F.sportyUpcoming.map(({ tournament, event }) => fixtureOf(event, tournament, 1)).find((f) => f.league === "Moldova - Setka Cup");
book.learnRow(setkaUp); book.rememberEvent(setkaUp);
ok(learnKey({ id: null, name: setkaUp.h.name }, setkaUp.league, book) === setkaUp.h.id, "Setka names-only row resolves to the fixture's id");
const enr = book.enrichRow({ id: setkaUp.eventId, t: setkaUp.t, league: setkaUp.league, h: { id: null, name: setkaUp.h.name }, a: { id: null, name: setkaUp.a.name }, flags: [] });
ok(enr.h.id === setkaUp.h.id && enr.a.id === setkaUp.a.id, "Setka result of a remembered fixture gets both ids");
const nk = nameKeyOf(setkaUp.league, setkaUp.h.name);
ok(predictKey(setkaUp.h, setkaUp.league, new IdentityBook(), (k) => k === nk).key === nk, "fixture id unknown to the ratings but the name is rated -> name-rated player");

/* SportyBet fixtures and markets */
ok(classifyStatus("Not start") === "scheduled", "'Not start' is scheduled");
for (const { tournament, event } of F.sportyUpcoming) {
  const fx = fixtureOf(event, tournament, 1);
  ok(fx.st === "scheduled" && fx.h.id && fx.a.id && fx.t === event.estimateStartTime, "fixture basics " + fx.eventId);
  ok(fx.issues.length === 0, "no market issues " + fx.eventId + " " + fx.issues.join("; "));
  ok(fx.lines.winner && fx.lines.winner.home.odds > 1 && fx.lines.winner.away.odds > 1, "winner prices " + fx.eventId);
  const m238 = (event.markets || []).filter((m) => m.id === "238").length, m247 = (event.markets || []).filter((m) => m.id === "247" && /gamenr=1(\||$)/.test(m.specifier)).length;
  ok(fx.lines.total.length === m238 && fx.lines.first.length === m247, "every total / game-1 line mapped " + fx.eventId);
  fx.lines.first.forEach((l) => ok(/^total=\d+\.5\|gamenr=1$/.test(l.specifier) && l.line % 1 === 0.5 && l.over.desc === "Over " + l.line, "game-1 line " + l.specifier));
  ok(!fx.bo.present, "SportyBet gives no best-of on fixtures (format comes from the league profile) " + fx.eventId);
}

console.log(`live-shape tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
