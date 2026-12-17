/* Player identity: names, the identity book, rating keys and matching a match from another site.
   Run: node tests/identity.test.mjs */
import { canonName, compareNames, skeleton, IdentityBook, learnKey, predictKey, matchFixture, nameKeyOf, KEEP_MS } from "../engine/tt-identity.js";

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL: " + msg); } };
const D = 864e5, T0 = Date.UTC(2026, 11, 1);

/* ---- names ---- */
ok(canonName("Grohsgott, Jiri") === canonName("Jiří GROHSGOTT") && canonName("Jiri Grohsgott") === "grohsgott jiri", "word order, accents, case and punctuation do not matter");
ok(compareNames("Grohsgott, Jiri", "Jiri Grohsgott") === "exact", "exact in any order");
ok(compareNames("Hovorunets, Serhii", "Sergiy Govorunets") === "variant", "transliteration is a variant: " + compareNames("Hovorunets, Serhii", "Sergiy Govorunets"));
ok(skeleton("serhii") === skeleton("sergiy") && skeleton("sergei") === skeleton("serhii"), "skeletons of Serhii / Sergiy / Sergei agree");
ok(compareNames("J. Grohsgott", "Grohsgott, Jiri") === "initial" && compareNames("Grohsgott J", "Jiri Grohsgott") === "initial", "initial form");
ok(compareNames("K. Grohsgott", "Grohsgott, Jiri") === "none", "wrong initial is no match");
ok(compareNames("Hruska Sr, Vaclav", "Hruska, Vaclav") === "none", "Sr / Jr is part of the name (father and son both play)");
ok(compareNames("Novak, Jan", "Novak, Jiri") === "none", "different first names never match");
ok(compareNames("J. N.", "Jan Novak") === "none", "initials alone never match");
ok(compareNames("", "Jan Novak") === "none", "empty name");

/* ---- book ---- */
const L = "Czechia - Czech Liga Pro", S = "Ukraine - Setka Cup";
const b = new IdentityBook();
ok(b.learn(L, "Grohsgott, Jiri", "sr:competitor:1142077", T0) && !b.learn(L, "Jiri Grohsgott", "sr:competitor:1142077", T0 + D), "a link is new once, in any name order");
ok(b.idFor(L, "Jiří Grohsgott") === "sr:competitor:1142077" && b.idFor(S, "Grohsgott, Jiri") === undefined, "links are per league");
b.learn(L, "Novak, Jan", "sr:competitor:1", T0); b.learn(L, "Jan Novak", "sr:competitor:2", T0 + 5 * D);
ok(b.idFor(L, "Novak, Jan") === null && b.ambiguous(L, "Jan Novak"), "one name with two ids is ambiguous");
ok(b.ambiguousNames().length === 1 && b.ambiguousNames()[0].ids.length === 2, "ambiguous names are listed for review");
b.learn(L, "Old, Player", "sr:competitor:10", T0); b.learn(L, "Old, Player", "sr:competitor:11", T0 + KEEP_MS + 2 * D);
ok(b.idFor(L, "Old, Player") === "sr:competitor:11", "an id unseen for 180 days before the name's latest sighting no longer makes it ambiguous");
const b2 = IdentityBook.fromJSON(JSON.parse(JSON.stringify(b.toJSON())));
ok(b2.idFor(L, "Novak, Jan") === null && b2.idFor(L, "Grohsgott, Jiri") === "sr:competitor:1142077" && b2.changes === b.changes, "book survives serialisation");
ok(IdentityBook.fromJSON({ v: "other" }).changes === 0, "a book from another version starts empty");

/* ---- event ids for names-only result rows (SportyBet Setka results) ---- */
const fx = { eventId: "sr:match:Bx", t: T0, league: S, h: { id: "sr:competitor:Bh", name: "Dunas, Mykhailo" }, a: { id: "sr:competitor:Ba", name: "Senyk, Mykhailo" } };
b.rememberEvent(fx);
const res = { id: "sr:match:Bx", t: T0, league: S, h: { id: null, name: "Dunas, Mykhailo" }, a: { id: null, name: "Senyk, Mykhailo" }, flags: [] };
const en = b.enrichRow(res);
ok(en.h.id === "sr:competitor:Bh" && en.a.id === "sr:competitor:Ba" && en.flags.includes("ids_from_fixture"), "result row gets the fixture's ids");
const sw = b.enrichRow(Object.assign({}, res, { h: res.a, a: res.h }));
ok(!sw.h.id && !sw.a.id && sw.flags.includes("fixture_names_differ"), "names that do not line up are never given ids");
ok(b.enrichRow(Object.assign({}, res, { id: "sr:match:other" })).h.id === null, "unknown event stays names-only");
b.prune(T0 + 10 * D); ok(!b.events["sr:match:Bx"], "old events pruned");

/* ---- rating keys ---- */
ok(learnKey({ id: "sr:competitor:5", name: "X" }, L, b) === "sr:competitor:5", "an id is used as is");
ok(learnKey({ id: null, name: "Grohsgott, Jiri" }, L, b) === "sr:competitor:1142077", "a names-only row uses the linked id");
ok(learnKey({ id: null, name: "Novak, Jan" }, L, b) === null, "a names-only row with an ambiguous name is not learned from");
ok(learnKey({ id: null, name: "Unknown, Guy" }, L, b) === nameKeyOf(L, "Guy Unknown"), "never-linked name -> name key (order-free)");
const has = (set) => (k) => set.has(k);
ok(predictKey({ id: "sr:competitor:1", name: "Novak, Jan" }, L, b, has(new Set())).blocked, "fixture with an ambiguous name is blocked");
ok(predictKey({ id: "sr:competitor:999", name: "Grohsgott, Jiri" }, L, b, has(new Set())).blocked, "fixture id that contradicts the name's single link is blocked");
const nk = nameKeyOf(S, "Stanciu, Dinu");
let k = predictKey({ id: "sr:competitor:Bt8", name: "Stanciu, Dinu" }, S, b, has(new Set([nk])));
ok(k.key === nk && k.via === "name", "fixture id unknown to the ratings, name rated -> the name-rated player");
k = predictKey({ id: "sr:competitor:Bt8", name: "Stanciu, Dinu" }, S, b, has(new Set([nk, "sr:competitor:Bt8"])));
ok(k.key === "sr:competitor:Bt8" && k.via === "id", "rated id wins");

/* ---- matching a match from another site ---- */
const book = new IdentityBook();
const F = [
  { eventId: "e1", t: T0 + 3600e3, league: L, h: { id: "c1", name: "Grohsgott, Jiri" }, a: { id: "c2", name: "Mazanek, Stanislav" } },
  { eventId: "e2", t: T0 + 3600e3, league: S, h: { id: "c3", name: "Hovorunets, Serhii" }, a: { id: "c4", name: "Melnichuk, Pavlo" } },
  { eventId: "e3", t: T0 + 7200e3, league: L, h: { id: "c5", name: "Novak, Jan" }, a: { id: "c6", name: "Bayer, Ales" } },
  { eventId: "e4", t: T0 + 7200e3, league: L, h: { id: "c7", name: "Novak, Jiri" }, a: { id: "c8", name: "Bayer, Ales" } },
  { eventId: "e5", t: T0 + 9 * 3600e3, league: L, h: { id: "c1", name: "Grohsgott, Jiri" }, a: { id: "c2", name: "Mazanek, Stanislav" } },
];
let m = matchFixture({ home: "Stanislav Mazanek", away: "Jiri Grohsgott", start: T0 + 3600e3 + 5 * 60e3 }, F, book);
ok(m.status === "matched" && m.fixture.eventId === "e1" && m.swapped === true && m.level === "exact", "exact names, other order, swapped sides, 5 minutes off -> matched and flagged swapped");
m = matchFixture({ home: "Jiri Grohsgott", away: "Stanislav Mazanek", start: T0 + 5 * 3600e3 }, F, book);
ok(m.status === "unmatched" && m.candidates.length === 2, "right players, wrong time -> unmatched, with the fixtures shown");
m = matchFixture({ home: "Jiri Grohsgott", away: "Stanislav Mazanek", start: T0 + 3600e3 }, F.concat([Object.assign({}, F[0], { eventId: "e1b", t: T0 + 3600e3 + 10 * 60e3 })]), book);
ok(m.status === "ambiguous" && m.candidates.length === 2, "two fixtures fit -> ambiguous, nothing picked");
m = matchFixture({ home: "Sergiy Govorunets", away: "Pavlo Melnichuk", start: T0 + 3600e3 }, F, book);
ok(m.status === "needs_confirmation" && m.fixture.eventId === "e2" && m.suggest.length === 1 && m.suggest[0].id === "c3", "transliteration -> suggestion only, for the one unsure player");
book.confirmed[canonName("Sergiy Govorunets")] = { id: "c3", name: "Sergiy Govorunets" };
m = matchFixture({ home: "Sergiy Govorunets", away: "Pavlo Melnichuk", start: T0 + 3600e3 }, F, book);
ok(m.status === "matched" && m.level === "exact", "after one confirmation the same match is exact (level is the weaker of the two players): " + m.level);
book.confirmed[canonName("Ales Bayer")] = { id: "c99", name: "Ales Bayer" };
m = matchFixture({ home: "Jan Novak", away: "Ales Bayer", start: T0 + 7200e3 }, F, book);
ok(m.status === "unmatched", "a name confirmed as somebody else never matches");
delete book.confirmed[canonName("Ales Bayer")];
m = matchFixture({ home: "J. Novak", away: "Ales Bayer", start: T0 + 7200e3 }, F, book);
ok(m.status === "ambiguous", "'J. Novak' fits Jan and Jiri -> ambiguous");
m = matchFixture({ home: "Jan Novak", away: "Ales Bayer", start: T0 + 7200e3 }, F, book);
ok(m.status === "matched" && m.fixture.eventId === "e3", "full names separate Jan from Jiri");
m = matchFixture({ home: "Jan Novak", away: "Ales Bayer", start: T0 + 7200e3, league: S }, F, book);
ok(m.status === "unmatched", "league filter applies when given");
ok(matchFixture({ home: "A", start: T0 }, F, book).status === "unmatched", "incomplete query refused");

/* ---- backtest: a names-only row with a shared name is not learned from ---- */
{
  const { replay } = await import("../engine/tt-backtest.js");
  const g = [[11, 5], [11, 6], [11, 7]], row = (id, t, h, a) => ({ id, t, league: L, h, a, st: "ended", ok: true, games: g, sa: 3, sb: 0, gamesToWin: 3, bestOf: 5, finalAt: t + 1800e3 });
  const rows = [row("m1", T0, { id: "c1", name: "Novak, Jan" }, { id: "c9", name: "Bayer, Ales" }), row("m2", T0 + D, { id: "c2", name: "Jan Novak" }, { id: "c9", name: "Bayer, Ales" }),
    row("m3", T0 + 2 * D, { id: null, name: "Novak, Jan" }, { id: null, name: "Bayer, Ales" }), row("m4", T0 + 3 * D, { id: null, name: "Bayer, Ales" }, { id: "c1", name: "Novak, Jan" })];
  const r = replay(rows, null, { predict: true, nodes: 8 });
  ok(r.skipped.learn === 1 && r.skipped.predict === 4 && r.universe.has("c9") && !r.universe.has(nameKeyOf(L, "Ales Bayer")), "backtest: the names-only row with the shared name is not learned, every fixture with that name is not predicted, names-only Bayer resolves to c9: " + JSON.stringify(r.skipped));
}

console.log(`identity tests: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
