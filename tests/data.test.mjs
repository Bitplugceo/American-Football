/* Data-layer tests. Run: node tests/data.test.mjs */
import * as D from "../engine/tt-data.js";

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };

/* status classes */
for (const [s, want] of [["Ended", "ended"], ["Walkover", "walkover"], ["Retired", "retired"], ["Cancelled", "cancelled"], ["Abandoned", "abandoned"], ["Postponed", "postponed"], ["Game 3", "live"], ["Not started", "scheduled"], ["", "scheduled"], ["weird", "unknown"]])
  ok(D.classifyStatus(s) === want, `status ${s} -> ${want} (got ${D.classifyStatus(s)})`);

/* game parsing never guesses */
ok(JSON.stringify(D.parseGame("11:8")) === "[11,8]" && D.parseGame("11:") === null && D.parseGame("x") === null && D.parseGame({ home: "", away: 3 }) === null, "parseGame");

/* SportyBet row */
const sbEnded = { eventId: "sr:match:123", estimateStartTime: 1765000000000, homeTeamName: "Novak J.", awayTeamName: "Pilat T.", homeTeamId: "sr:competitor:1", awayTeamId: "sr:competitor:2", matchStatus: "Ended", setScore: "3:1", gameScore: ["11:8", "9:11", "11:6", "13:11"], sport: { category: { name: "Czech Republic", tournament: { id: "sr:tournament:36349", name: "Czech Liga Pro" } } } };
const r1 = D.fromSporty(sbEnded);
ok(r1.ok && r1.gamesToWin === 3 && r1.bestOf === 5 && r1.league === "Czechia - Czech Liga Pro" && r1.games.length === 4, "valid SportyBet final");
ok(!D.fromSporty(Object.assign({}, sbEnded, { setScore: "3:0" })).ok, "set score mismatch rejected");
ok(!D.fromSporty(Object.assign({}, sbEnded, { gameScore: ["11:8", "9:11", "11:6", "11:10"] })).ok, "illegal game rejected");
ok(!D.fromSporty(Object.assign({}, sbEnded, { setScore: "3:2", gameScore: ["11:8", "11:9", "11:6", "5:11", "8:11"] })).ok, "game after clincher rejected");
ok(D.fromSporty(Object.assign({}, sbEnded, { homeTeamName: "A/B", awayTeamName: "C/D" })).reason === "doubles", "doubles excluded");
const ret = D.fromSporty(Object.assign({}, sbEnded, { matchStatus: "Retired", setScore: "1:1", gameScore: ["11:8", "9:11", "4:2"] }));
ok(!ret.ok && ret.st === "retired" && ret.games.length === 2, "retirement keeps completed games only");
ok(D.fromSporty(Object.assign({}, sbEnded, { matchStatus: "Walkover", gameScore: [] })).st === "walkover", "walkover");

/* gismo row */
const gm = { _id: 123, _dt: { uts: 1765000000 }, status: { name: "Ended" }, bestofsets: 5, result: { home: 3, away: 1 },
  teams: { home: { _id: 90001, uid: 1, name: "Novak Jiri" }, away: { _id: 90002, uid: 2, name: "Pilat Tomas" } },
  periods: { p1: { home: 11, away: 8 }, p2: { home: 9, away: 11 }, p3: { home: 11, away: 6 }, p4: { home: 13, away: 11 } } };
const g1 = D.fromGismo(gm, { name: "Czech Republic" }, { name: "Czech Liga Pro", _utid: 36349 });
ok(g1.ok && g1.id === "sr:match:123" && g1.h.id === "sr:competitor:1" && g1.boSource === "source", "valid gismo final");
ok(!D.fromGismo(Object.assign({}, gm, { bestofsets: 7 })).ok, "best-of hint contradicting the score rejected");
ok(!D.fromGismo(Object.assign({}, gm, { periods: { p1: { home: 11, away: 8 }, p3: { home: 11, away: 6 } } })).ok, "gap in period list rejected");
ok(D.fromGismo(Object.assign({}, gm, { walkover: true })).st === "walkover", "gismo walkover flag");

/* reconciliation */
const rec = D.reconcile(r1, g1);
ok(rec.agreement === "both", "same match from both sources agrees");
const swapped = D.fromGismo(Object.assign({}, gm, { teams: { home: gm.teams.away, away: gm.teams.home }, result: { home: 1, away: 3 }, periods: { p1: { home: 8, away: 11 }, p2: { home: 11, away: 9 }, p3: { home: 6, away: 11 }, p4: { home: 11, away: 13 } } }));
ok(D.reconcile(r1, swapped).agreement === "both", "swapped orientation recognised");
const bad = D.fromGismo(Object.assign({}, gm, { periods: Object.assign({}, gm.periods, { p4: { home: 12, away: 10 } }) }));
ok(D.reconcile(r1, bad).agreement === "conflict", "different game scores flagged as conflict");

/* engine view */
const em = D.engineMatch(r1); ok(em && em.a === "sr:competitor:1" && em.fmt.gamesToWin === 3 && em.complete, "engine match");
ok(D.engineMatch(ret) === null, "retirement without a known format is not guessed");
ok(D.engineMatch(ret, 3).complete === false, "retirement usable for ratings with the league format, not complete");
ok(D.engineMatch(D.fromSporty(Object.assign({}, sbEnded, { matchStatus: "Walkover", gameScore: [] }))) === null, "walkover never reaches the engine");

console.log(`data tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
