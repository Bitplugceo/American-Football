/* The line recorder: one Cloudbet read per run, answers put away unread, then taken apart, folded into day files and joined to the game's own number.
   The same file stands in the ice hockey, football and tennis engines; what differs is in the block SPORT. Run: node tests/lines.test.mjs */
import { linesTick, linesPage, linesNext, linesPath } from "../worker/lines.js"; import * as S from "../worker/lines-sport.js"; import * as L from "../tools/lines-core.mjs"; import { findGame } from "../tools/lines-names.mjs"; import { scoreDays, trouble } from "../tools/lines-job.mjs"; import { late } from "../tools/clock.mjs"; import { JOBS } from "../tools/clock-jobs.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } }, eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ": " + JSON.stringify(a));
const T0 = Date.UTC(2026, 11, 22, 12, 0), MIN = 60e3, HOUR = 60 * MIN, START = T0 + 5 * HOUR;
/* SPORT: American football, in the shape both bookmakers and Sportradar really answer (read 22 Dec 2026) */
const SR_ID = 71516156, sel = (outcome, params, price, probability, on = true) => ({ outcome, params, price, probability, status: on ? "SELECTION_ENABLED" : "SELECTION_DISABLED" });
const two = (a, b, params, p, q, c) => [sel(a, params, p, c), sel(b, params, q, c ? 1 - c : 0)];
function cloud(start, step) {
  const M = (sub, selections) => ({ submarkets: { [sub]: { selections } } }), time = new Date(start).toISOString(), full = step ? "total=43.5" : "total=44.5";
  const markets = { "american_football.totals": M("period=ot&period=ft", [...two("over", "under", full, 1.95, 1.87, 0.49), ...two("over", "under", "total=41.5", 1.6, 2.35, 0.59)]), "american_football.handicap": M("period=ot&period=ft", two("home", "away", "handicap=-2.5", 1.9, 1.92, 0.5)), "american_football.moneyline": M("period=ot&period=ft", two("home", "away", "", 0, 0, 0)),
    "american_football.totals_period_first_half": M("period=1h", two("over", "under", "total=21.5", 1.85, 1.95, 0.51)), "american_football.team_totals": { submarkets: { "period=ot&period=ft&team=home": { selections: two("over", "under", "team=home&total=23.5", 1.8, 2, 0.52) }, "period=ot&period=ft&team=away": { selections: two("over", "under", "team=away&total=20.5", 1.9, 1.9, 0.49) } } },
    "american_football.team_total_period_first_half": { submarkets: { "period=1h&team=home": { selections: two("over", "under", "team=home&total=11.5", 1.9, 1.9, 0.5) } } }, "american_football.handicap_period_first_half": M("period=1h&period=q1&period=q2", two("home", "away", "handicap=-1.5", 1.9, 1.9, 0.5)), "american_football.totals_period_second_half": M("period=2h&period=1h&period=ot&period=q1&period=q2", two("over", "under", "total=22.5", 1.9, 1.9, 0.5)),
    "american_football.quarter_total": { submarkets: { "period=q1": { selections: two("over", "under", "quarter=1&total=8.5", 1.9, 1.8, 0.49) }, "period=q2": { selections: two("over", "under", "quarter=2&total=13.5", 1.65, 2.07, 0.55) } } }, "american_football.quarter_handicap": M("period=q1", two("home", "away", "handicap=0.5&quarter=1", 1.54, 2.25, 0.59)), "american_football.odd_even": M("period=ot&period=ft", [sel("odd", "", 1.7, 0.57), sel("even", "", 2.27, 0.43)]) };
  const e = (id, h, hk, a, ak) => ({ id, cutoffTime: time, home: { name: h, key: hk }, away: { name: a, key: ak }, markets });
  return { competitions: [{ name: "NFL", key: "american-football-usa-nfl", events: [e(9001, "PIT Steelers", "cd94-pittsburgh-steelers", "BAL Ravens", "cd95-baltimore-ravens")] }, { name: "Simulated Reality League", key: "american-football-srl", events: [e(9002, "Bears SRL", "x", "Lions SRL", "y")] }] };
}
function sporty(start) {
  const o = (id, odds, probability) => ({ id, odds, probability, isActive: 1 }), m = (id, specifier, ids, a, b, fav) => ({ id, specifier, status: 0, favourite: fav ? 1 : 0, outcomes: [o(ids[0], a), o(ids[1], b)] }), ev = (id, h, a, c, t) => ({ eventId: "sr:match:" + id, homeTeamName: h, awayTeamName: a, homeTeamId: "sr:competitor:4345", awayTeamId: "sr:competitor:4413", estimateStartTime: start, status: 0, sport: { category: { name: c, tournament: { id: "sr:tournament:31", name: t } } },
    markets: [m("225", "total=44.5", ["12", "13"], "1.90", "1.90", true), m("225", "total=41.5", ["12", "13"], "1.50", "2.50"), m("227", "total=23.5", ["12", "13"], "1.70", "2.10", true), m("68", "total=21.5", ["12", "13"], "1.80", "1.90", true), m("223", "hcp=-2.5", ["1714", "1715"], "2.60", "1.50"), { id: "1", specifier: "", status: 0, outcomes: [o("1", "2.2"), o("2", "4"), o("3", "2.8")] }] });
  return { bizCode: 10000, data: { tournaments: [{ name: "NFL", categoryName: "USA", events: [ev(SR_ID, "Pittsburgh Steelers", "Baltimore Ravens", "USA", "NFL"), ev(5, "A SRL", "B SRL", "Simulated Reality League", "SRL")] }] } };
}
function scores(start, how) {
  const end = how === "end", m = { _id: SR_ID, _seasonid: 139396, _dt: { uts: start / 1000 }, teams: { home: { uid: 4345, name: "Pittsburgh", mediumname: "Pittsburgh Steelers", abbr: "PIT", nickname: "Steelers" }, away: { uid: 4413, name: "Baltimore", mediumname: "Baltimore Ravens", abbr: "BAL", nickname: "Ravens" } }, matchstatus: how === "open" ? "upcoming" : "result", neutralground: false,
    status: { _id: end ? 110 : how === "void" ? 70 : 0 }, result: end ? { home: 19, away: 13, winner: "home" } : {}, periods: end ? { p1: { home: 0, away: 0 }, p2: { home: 10, away: 7 }, p3: { home: 0, away: 0 }, p4: { home: 3, away: 6 }, ft: { home: 13, away: 13 }, ot: { home: 19, away: 13 } } : null };
  return { doc: [{ data: { sport: { realcategories: [{ name: "USA", tournaments: [{ name: "NFL", _utid: 31, seasonid: 139396, matches: [m] }] }, { name: "Simulated Reality League", tournaments: [{ name: "SRL", _utid: 9, matches: [Object.assign({}, m, { _id: 6 })] }] }] } } }] };
}
const WANT = {
  cloud: ["219", "223", "225", "227", "228", "236.1", "236.2", "303.1", "66", "68", "69", "90ot"], sporty: ["223", "225", "227", "68"], result: [[19, 13], [13, 13], [[0, 0], [10, 7], [0, 0], [3, 6]]],
  rows: { 225: [[44.5, 4900, 1, 195, 187], [41.5, 5900, 0, 160, 235]], 223: [[-2.5, 5000, 1, 190, 192]], 219: [[0, null, 5]], 228: [[20.5, 4900, 1, 190, 190]], "236.2": [[13.5, 5500, 1, 165, 207]], "303.1": [[0.5, 5900, 1, 154, 225]] },
  sportyRows: { 225: [[44.5, 5000, 1, 190, 190], [41.5, 6250, 0, 150, 250]], 223: [[-2.5, 3659, 0, 260, 150]], 68: [[21.5, 5135, 1, 180, 190]] },
  turned: { 223: [[2.5, 5000, 1, 192, 190]], 227: [[20.5, 4900, 1, 190, 190]], 228: [[23.5, 5200, 1, 180, 200]], 70: [[11.5, 5000, 1, 190, 190]] },
};
function bucket() { const m = new Map(); return { m, puts: 0, get: async (k) => (m.has(k) ? { text: async () => m.get(k) } : null), async put(k, v) { this.puts++; m.set(k, String(v)); } }; }
const raw = (B, src) => [...B.m.keys()].filter((k) => k.startsWith(S.PREFIX + "raw/" + src + "-")).sort();

/* 1. the reads */
{ const last = {}, count = {}, order = []; let reads = 0;
  for (let t = T0; t < T0 + 24 * HOUR; t += 5 * MIN) { const k = linesNext(last, t); if (!k) continue; last[k] = t; reads++; count[k] = (count[k] || 0) + 1; order.push([k, t]); }
  ok(reads <= 24 * 12, "never more than one read a run: " + reads); ok(Object.keys(S.READS).every((k) => count[k] >= Math.floor(1440 / S.READS[k][2]) - 2), "no slot is starved: " + JSON.stringify(count));
  ok(order.filter((x) => x[0] === "next").slice(2).every(([, t]) => (t / MIN) % 15 === 10), "the next games are read 5 minutes before the quarter hour");
  const spans = Object.values(S.READS).filter((r) => r[4] === S.READS.next[4]).map((r) => [r[0], r[1]]).sort((a, b) => a[0] - b[0]); ok(spans.every((s, i) => !i || s[0] <= spans[i - 1][1]) && spans[0][0] === 0 && spans[spans.length - 1][1] >= 72, "the reads together cover three days without a gap: " + JSON.stringify(spans));
  ok(Object.values(S.READS).every((r) => r[4].length <= 7 && r[4].every((m) => S.CLOUD[m])), "at most 7 markets in one read, and each is known to the table");
  const p = linesPath("next", T0); ok(p.startsWith("/events?sport=" + S.CLOUDBET + "&from=" + T0 / 1000 + "&to=" + (T0 / 1000 + 3 * 3600) + "&markets=" + S.CLOUDBET + "."), "the address: " + p); }

/* 2. the Worker's part: state before the read, the answer unread, one read a run */
const good = JSON.stringify(cloud(START, 0));
{ const B = bucket(); let asked = 0; const ask = async (_e, p) => { asked++; const st = JSON.parse(B.m.get(S.PREFIX + "state.json")); ok(st.cb.tries === 1 && st.cb.oks === 0 && st.last.next === T0, "the state is written before the read"); return { text: good }; };
  const r = await linesTick({}, B, T0, ask); ok(r.ok && r.task === "next" && asked === 1, "one read: " + JSON.stringify(r)); const k = raw(B, "cb"); ok(k.length === 1 && B.m.get(k[0]).endsWith('"raw":' + good + "}") && JSON.parse(B.m.get(k[0])).at === T0, "the answer is saved as it came");
  const st = JSON.parse(B.m.get(S.PREFIX + "state.json")); ok(st.cb.oks === 1 && st.cb.okAt === T0 && st.cb.n === good.length, "the success is noted");
  eq((await linesTick({}, B, T0 + 5 * MIN, async () => ({ error: "http_429" }))).why, "http_429", "a refusal is noted"); ok(raw(B, "cb").length === 1, "and saves nothing");
  eq((await linesTick({}, B, T0 + 10 * MIN, async () => { throw new Error("cut"); })).why, "cut", "an error stays inside");
  eq((await linesTick({}, B, T0 + 25 * MIN, async () => ({ text: '{"competitions":[]}' }))).n, 0, "a time without games is no failure"); eq((await linesTick({}, B, T0 + 40 * MIN, async () => ({ text: '{"competitions":[{"events":[{"cutoffTime":"x","markets":{}}]}]}' }))).why, "games_without_lines", "games without a line are one");
  eq((await linesTick({}, bucket(), T0)).why, "no_key", "without a key nothing is asked"); eq(await linesTick({}, null, T0), { ok: false, why: "no_store" }, "without a storage nothing happens");
  const text = JSON.stringify(sporty(START, 0)); ok(await linesPage(B, { text, page: 2, at: T0 }), "SportyBet's page is put away"); const s = JSON.parse(B.m.get(raw(B, "sb")[0])); ok(s.page === 2 && s.at === T0 && JSON.stringify(s.raw) === text, "as it came"); ok(!(await linesPage(B, null)) && !(await linesPage(B, {})), "no page, no piece"); }

/* 3. the answers taken apart */
const cb = L.packCloudbet(cloud(START, 0), T0), sb = L.packSporty(sporty(START, 0), 1, T0);
ok(cb.g.length === 1 && sb.g.length === 1, "the simulated game is left out: " + cb.g.length + " and " + sb.g.length); eq(Object.keys(cb.g[0].m).sort(), WANT.cloud, "Cloudbet's markets"); eq(Object.keys(sb.g[0].m).sort(), WANT.sporty, "SportyBet's markets");
for (const [k, rows] of Object.entries(WANT.rows)) eq((cb.g[0].m[k] || sb.g[0].m[k]), rows, "the rows of " + k);
for (const [k, rows] of Object.entries(WANT.sportyRows)) eq(sb.g[0].m[k], rows, "SportyBet's rows of " + k);
ok(L.packCloudbet(cloud(START, 0), START).g.length === 0 && L.packSporty(sporty(START, 0), 1, START).g.length === 0, "a game that has begun gives no line");

/* 4. one look, one move */
eq(L.fairLine([[5.5, 4000, 0], [4.5, 6000, 0]]), 5, "the line where the bookmaker sees 50%"); eq(L.look(7, [[5.5, 4000, 1 | 2], [4.5, 6000, 0]]), [7, 4.5, 6000, null, 0], "an open line goes before a closed main line"); eq(L.look(7, [[5.5, null, 1 | 4]]), [7, 5.5, null, null, 2], "a line without a price is kept as such");

/* 5. folding: first line, moves, last line, score, and both bookmakers under one number */
{ const st = L.newStore(); let used = 0; for (let i = 0; i <= 20; i++) used += L.foldPiece(st, L.packCloudbet(cloud(START, i < 10 ? 0 : 1), T0 + i * 15 * MIN)); used += L.foldPiece(st, sb); const day = L.dayOf(START), own = "cb" + cb.g[0].i;
  ok(used === 21 && st.days.get(day)[own], "20 looks before the start and one of SportyBet's: " + used); const b = st.days.get(day)[own].cb, x = b.m[S.TOTAL];
  ok(b.n === 20 && b.first === T0 && b.last === START - 15 * MIN && b.s.length === 20 && b.s.slice(1).every((v) => v === 15), "every look is timed: " + JSON.stringify([b.n, b.s.slice(0, 3)])); ok(x.mv.length === 2 && x.mv[1][0] === T0 + 150 * MIN && x.o[0] === T0 && x.c[0] === START - 15 * MIN, "one move, a first and a last list: " + JSON.stringify(x.mv));
  ok(L.foldPiece(st, L.packCloudbet(cloud(START, 0), T0 + 15 * MIN)) === 0, "a piece folded before changes nothing");
  const sc = L.packScores(scores(START, "open"), day, T0); ok(sc.g.length === 1, "doubles and simulated games are left out of the list: " + sc.g.length); L.foldPiece(st, sc); const j = L.joinCloudbet(st, {}); ok(j.joined === 1 && j.open === 0, "Cloudbet's game is found by its names: " + JSON.stringify([j.joined, j.open]));
  const g = st.days.get(day)[String(SR_ID)]; ok(g && g.cb && g.sb && !st.days.get(day)[own], "both bookmakers stand under one number"); ok(g.t === START && !g.r && g.st, "the game is still open");
  const file = JSON.parse(JSON.stringify({ games: st.days.get(day) })), s2 = L.newStore(); L.loadDay(s2, day, file); L.foldPiece(s2, L.packCloudbet(cloud(START, 1), START - 10 * MIN)); ok(s2.days.get(day)[String(SR_ID)].cb.n === 21 && !s2.days.get(day)[own], "a later piece goes to the joined game");
  L.foldPiece(s2, L.packScores(scores(START, "end"), day, START + 4 * HOUR)); const r = s2.days.get(day)[String(SR_ID)].r; eq([r.r, r.ft, r.p], WANT.result, "the final score"); const c = L.coverage(s2.days.get(day), START + 6 * HOUR); ok(c.games === 1 && c.both === 1 && c.score === 100 && c.cb.first === 100 && c.cb.last === 100, "coverage: " + JSON.stringify(c));
  const s3 = L.newStore(); L.loadDay(s3, day, file); L.foldPiece(s3, L.packScores(scores(START, "void"), day, START + 4 * HOUR)); ok(s3.days.get(day)[String(SR_ID)].void > 0 && !s3.days.get(day)[String(SR_ID)].r, "a cancelled game is closed without a score"); }

/* 6. the other way round: the game's own order counts */
{ const st = L.newStore(), day = L.dayOf(START), A = cloud(START, 0); const e = A.competitions[0].events[0]; [e.home, e.away] = [e.away, e.home]; L.foldPiece(st, L.packCloudbet(A, T0)); L.foldPiece(st, L.packScores(scores(START, "open"), day, T0)); const j = L.joinCloudbet(st, {}), b = j.joined ? st.days.get(day)[String(SR_ID)].cb : null;
  ok(b && b.rev === 1, "a game listed the other way round is found"); if (b) for (const [k, rows] of Object.entries(WANT.turned)) eq(b.m[k].c[1], rows, "turned rows of " + k);
  if (b) { L.foldPiece(st, L.packCloudbet(A, T0 + 15 * MIN)); const k = Object.keys(WANT.turned)[0]; ok(b.m[k].mv.length === 1, "and the next piece is turned as well: " + JSON.stringify(b.m[k].mv)); }
  const s2 = L.newStore(); L.foldPiece(s2, L.packCloudbet(A, T0)); L.foldPiece(s2, L.packScores(scores(START, "open"), day, T0)); const j2 = L.joinCloudbet(s2, { [String(cb.g[0].i)]: String(SR_ID) }); ok(j2.joined === 1 && s2.days.get(day)[String(SR_ID)].cb.rev === 1, "the server's number is taken, and the order is still checked");
  ok(findGame([{ id: "1", t: START, h: "Nobody", a: "Nothing", hn: ["Nobody"], an: ["Nothing"] }], cb.g[0], false) === null, "another game is not taken"); }

/* 7. the job and the clock */
{ eq(scoreDays(Date.UTC(2026, 11, 22, 13), false), ["2026-12-21", "2026-12-22"], "every hour two lists"); ok(scoreDays(Date.UTC(2026, 11, 22, 12), false).length === 7 && scoreDays(Date.UTC(2026, 11, 22, 13), true).length === 7, "every six hours and the first time seven");
  const seen = L.pieceCount(); ok(trouble({ last: { next: T0 - MIN }, cb: { okAt: T0, oks: 3 } }, seen, T0) === "no score list was read", "no list of scores at all is an error"); seen.sr.pieces = 2; /* read, and no game in them */ ok(/stands still/.test(trouble(null, seen, T0)) && /stands still/.test(trouble({ last: { next: T0 - 4 * HOUR } }, seen, T0)), "a recorder that stands still is an error"); ok(trouble({ last: { next: T0 - MIN }, cb: { okAt: T0 - HOUR, oks: 3 } }, seen, T0) === null, "a time without games is none"); ok(/refuses the key/.test(trouble({ last: { next: T0 - MIN }, cb: { errAt: T0 - MIN, oks: 0, err: "http_401" } }, seen, T0)), "a refused key is one");
  const run = (min, status, conclusion) => ({ created_at: new Date(T0 - min * MIN).toISOString(), status: status || "completed", conclusion: conclusion || "success" }), J = JOBS["shadow-run.yml"]; ok(!late(J, [run(60)], T0) && late(J, [run(100)], T0) && !late(J, [run(200, "in_progress")], T0) && late(J, [run(10, "completed", "cancelled"), run(100)], T0), "a job that is late is started once"); }
/* 8. a slash in the name of a tournament is no doubles; Cloudbet gives the game a new number */
{ const n = (cup) => { const a = cloud(START, 0); a.competitions[0].name = cup; return L.packCloudbet(a, T0).g.length; }; eq([n("Davis Cup, Europe/Africa Group III"), n("Billie Jean King Cup, Asia/Oceania Group I"), n("Davis Cup, World Group I")], [n("Test"), n("Test"), n("Test")], "a tournament with a slash in its name keeps its games"); ok(n("Test") > 0, "and there are some");
  const st = L.newStore(), day = L.dayOf(START), put = (id, i) => { const a = cloud(START, i > 3 ? 1 : 0); a.competitions[0].events[0].id = id; L.foldPiece(st, L.packCloudbet(a, START - (13 - i) * HOUR)); L.joinCloudbet(st, {}); };
  L.foldPiece(st, L.packScores(scores(START, "open"), day, START - 14 * HOUR)); for (let i = 1; i <= 4; i++) put(9001, i); for (let i = 5; i <= 12; i++) put(9010, i);
  const g = st.days.get(day)[String(SR_ID)], b = g && g.cb; ok(b && b.n === 12 && b.last === START - HOUR && b.id === 9010 && b.first === START - 12 * HOUR, "all looks stay when the number changes, the last one an hour before the start: " + JSON.stringify(b && [b.n, b.id, (START - b.last) / 6e4])); ok(b && b.s.reduce((x, y) => x + y, 0) === Math.round(b.seen / 6e4), "and the times of the looks fit together"); }
console.log("line recorder (" + S.CLOUDBET + "): " + pass + " passed, " + fail + " failed"); if (fail) process.exit(1);
