/* Parsers against real responses captured from the live feeds (tests/fixtures/live-shapes.json, 16-17 Dec 2026).
   These pin the field names and value formats the worker depends on, so a provider change shows up here. */
import fs from "fs";
import { fromGismo, fromSporty, reconcile, resolvePlayer, classifyStatus, leagueName } from "../engine/tt-data.js";
import { RatingUniverse } from "../engine/tt-model.js";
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

/* identity: gismo learns name -> id, a names-only SportyBet row then resolves to the same player */
const u = new RatingUniverse(), lg = "Czechia - Czech Liga Pro", g1 = G.get("sr:match:77832174").r;
const idH = resolvePlayer(g1.h, lg, u, true); u.observe(idH, resolvePlayer(g1.a, lg, u, true), g1.t, g1.games, { gamesToWin: 3, target: 11, serveBlock: 2 });
ok(idH === g1.h.id && resolvePlayer({ id: null, name: g1.h.name }, lg, u, false) === g1.h.id, "names-only row resolves to the gismo id");
const us = new RatingUniverse(), ls = "Moldova - Setka Cup";
us.observe(resolvePlayer({ id: null, name: "Stanciu, Dinu" }, ls, us, true), resolvePlayer({ id: null, name: "Someone, Else" }, ls, us, true), 1, [[11, 5], [11, 5], [11, 5]], { gamesToWin: 3, target: 11, serveBlock: 2 });
ok(resolvePlayer({ id: "sr:competitor:Bt8xO|rXBTAa9nB-vIyjSaQ", name: "Stanciu, Dinu" }, ls, us, false) === "name:moldova setka cup:stanciu dinu", "Setka fixture's internal id resolves to the name-rated player");
const amb = { has: () => false, alias: {} };
resolvePlayer({ id: "sr:competitor:1", name: "Novak, Jan" }, lg, amb, true); resolvePlayer({ id: "sr:competitor:2", name: "Novak, Jan" }, lg, amb, true);
ok(resolvePlayer({ id: null, name: "Novak, Jan" }, lg, amb, false).startsWith("name:"), "a name used by two ids is never merged");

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
