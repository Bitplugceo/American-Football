/* AF-ENGINE-V1: the American football worker core (worker/espn.js + worker/legacy.js) without any network.
   ESPN answers: the real NFL scoreboard of 14 Dec 2026 (tests/fixtures/espn-nfl-20261214.json) plus rows built from it.
   SportyBet answer: the factsCenter pcUpcomingEvents shape the basketball and table tennis workers read every day
   (tournaments -> events -> markets -> outcomes); team names and ids here are made up for the test.
   Run: node tests/af-worker.test.mjs */
import fs from "fs";
const E = await import("../worker/espn.js");
const L = await import("../worker/legacy.js");
const W = (await import("../worker/af-worker.js")).default;
const { _resetLocalGate } = await import("../worker/gate.js");
const { linesPage } = await import("../worker/lines.js");
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
function memBucket() {
  const m = new Map(); let n = 0;
  return { m,
    async get(k) { const o = m.get(k); return o ? { etag: o.etag, text: async () => o.body } : null; },
    async put(k, body, opts) { const cur = m.get(k); if (opts && opts.onlyIf && opts.onlyIf.etagDoesNotMatch === "*" && cur) return null; if (opts && opts.onlyIf && opts.onlyIf.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null; const etag = "e" + (++n); m.set(k, { body: typeof body === "string" ? body : String(body), etag }); return { etag }; },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; } };
}
const nfl = JSON.parse(fs.readFileSync(new URL("./fixtures/espn-nfl-20261214.json", import.meta.url)));

/* 1. ESPN rows (real answer) */
const rows = E.rowsOf(nfl, "20261214"), g = rows[0];
ok(rows.length === 1 && g.id === "401873123" && g.h.n === "Jacksonville Jaguars" && g.a.n === "Pittsburgh Steelers" && g.hs === 27 && g.as === 9, "real NFL final parsed: Steelers 9 at Jaguars 27");
ok(E.validFinal(g) && JSON.stringify(E.h1Of(g)) === "[17,6]" && g.ot === 0, "four quarters add up; 1st half 17-6");
ok(!E.validFinal(Object.assign({}, g, { done: false })) && !E.validFinal(Object.assign({}, g, { q: [g.q[0], g.q[1], g.q[2], null] })) && !E.validFinal(Object.assign({}, g, { qt: [27, 10] })), "not final / missing quarter / periods not adding up: not used");
const otRow = Object.assign({}, g, { id: "x-ot", hs: 30, qt: [30, 9], ot: 1 });
ok(E.validFinal(otRow), "an overtime final (periods add up with the overtime) is used; full time includes overtime");

/* 2. names: SportyBet's team name -> ESPN team, never a guess */
ok(E.sameTeam("Jacksonville Jaguars", g.h) && E.sameTeam("jacksonville", g.h) && E.sameTeam("JAX", g.h) && !E.sameTeam("Pittsburgh Steelers", g.h), "any ESPN name of the team matches; the other team does not");
ok(E.normTeam("San Jose St.") === "san jose state" && E.normTeam("San José State") === "san jose state" && E.normTeam("Texas A&M") === "texas a and m", "accents, 'St.' and '&' are folded");
/* LOCKED NOTE #267: the short names of the bookmaker for the four teams that share a city */
const four = [["LA Rams", "14", "Los Angeles", "Rams", "LAR"], ["LA Chargers", "24", "Los Angeles", "Chargers", "LAC"], ["NY Giants", "19", "New York", "Giants", "NYG"], ["NY Jets", "20", "New York", "Jets", "NYJ"]].map(([sb, id, loc, nm, ab]) => ({ sb, t: { id, n: loc + " " + nm, sh: nm, loc, nm, ab } })), sea = { id: "26", n: "Seattle Seahawks", sh: "Seahawks", loc: "Seattle", nm: "Seahawks", ab: "SEA" };
ok(four.every((x) => four.every((y) => E.sameTeam(x.sb, y.t) === (x === y))), "LA Rams, LA Chargers, NY Giants and NY Jets: each finds its own team and no other");
ok((E.matchGame([{ id: "401873143", h: sea, a: four[0].t, t: g.t }], "Seattle", "LA Rams", g.t) || { g: {} }).g.id === "401873143" && !E.sameTeam("LA Tech", four[0].t) && E.normTeam("LA Tech") === "la tech" && E.normTeam("LA Monroe") === "la monroe", "Seattle v LA Rams is found; the college names that begin with LA stay as they are");
const t = g.t;
ok(E.matchGame(rows, "Jacksonville Jaguars", "Pittsburgh Steelers", t + 3600e3).swapped === false, "same teams within 6 h: matched");
ok(E.matchGame(rows, "Pittsburgh Steelers", "Jacksonville Jaguars", t).swapped === true, "listed the other way round: matched, swapped");
ok(E.matchGame(rows, "Jacksonville Jaguars", "Pittsburgh Steelers", t + 7 * 3600e3) === null, "more than 6 h apart: no match");
ok(E.matchGame(rows.concat([Object.assign({}, g, { id: "dup" })]), "Jacksonville Jaguars", "Pittsburgh Steelers", t) === null, "two ESPN games fit: no match (never a guess)");
const ny = { h: { id: "19", n: "New York Giants", loc: "New York", nm: "Giants" }, a: { id: "20", n: "New York Jets", loc: "New York", nm: "Jets" }, t, id: "nyny" };
ok(E.matchGame([ny], "New York", "New York", t) === null && E.matchGame([ny], "New York Giants", "New York Jets", t).g.id === "nyny", "Giants v Jets: 'New York' alone is ambiguous, full names match");

/* 3. merge: finals kept 120 days, the schedule keeps unfinished games */
const now = t + 3 * 86400e3;
Date.now = () => now; /* the gate and the routes read the clock: the test runs 3 days after the real final */
const sched = Object.assign({}, g, { id: "401873200", t: now + 86400e3, done: false, st: "pre", hs: 0, as: 0, q: [null, null, null, null], qt: null });
const old = Object.assign({}, g, { id: "old", t: now - 130 * 86400e3 });
const m = E.mergeRows([old], [], rows.concat([sched]), now);
ok(m.finals.length === 1 && m.finals[0].id === g.id && m.sched.length === 1 && m.sched[0].id === "401873200", "finals older than 120 days dropped; an unfinished game goes to the schedule");
const m2 = E.mergeRows(m.finals, m.sched, [Object.assign({}, sched, { done: true, hs: 20, as: 17, q: [[7, 0], [3, 10], [7, 0], [3, 7]], qt: [20, 17], t: now - 3600e3 })], now);
ok(m2.finals.length === 2 && m2.sched.length === 0, "when the game ends it moves from the schedule to the finals");

/* 4. the ESPN cron (no SportyBet): due jobs, fake ESPN */
const env = { TT_BUCKET: memBucket() };
const jobs = E.espnJobs({ leagues: {} }, now);
ok(jobs.filter((j) => j.kind === "recent").length === 2 && jobs.filter((j) => j.kind === "week").length === 2 && jobs.filter((j) => j.kind === "backfill").every((j) => j.days.length === E.BACKFILL_PER_RUN), "first run: recent days, this week and a backfill batch for both leagues");
const asked = [];
const fakeEspn = async (u) => { asked.push(String(u)); const body = /nfl\/scoreboard\?dates=20261214$/.test(String(u)) ? nfl : { events: [] }; return new Response(JSON.stringify(body), { status: 200 }); };
const c1 = await E.espnCron(env, now, fakeEspn);
ok(asked.every((u) => u.startsWith(E.ESPN_BASE)) && !asked.some((u) => /sportybet/.test(u)), "the ESPN cron only calls ESPN");
ok(asked.some((u) => /college-football\/scoreboard\?dates=\d{8}&groups=80&limit=300$/.test(u)), "college reads are FBS only (groups=80)");
const fin = await E.loadFinals(env, "nfl");
ok(fin.length === 1 && fin[0].id === g.id, "the real final was stored: " + JSON.stringify(c1).slice(0, 200));
const st1 = await E.espnState(env);
ok(st1.leagues.nfl.recentAt === now && st1.leagues.nfl.weekAt === now && st1.leagues.nfl.backTo, "the cron remembers what it read");
asked.length = 0; await E.espnCron(env, now + 60e3, fakeEspn);
ok(!asked.some((u) => /scoreboard$|groups=80&limit=300$/.test(u) && !/dates=/.test(u)) && asked.every((u) => /dates=/.test(u)), "5 minutes later only the backfill continues (recent and week are not due)");

/* 5. the SportyBet snapshot: our leagues kept and tagged with the ESPN game, everything else counted */
const outcome = (id, desc, odds) => ({ id, desc, odds: String(odds), isActive: 1 });
const ev = (eventId, home, away, start) => ({ eventId, gameId: "1", estimateStartTime: start, status: 0, matchStatus: "", homeTeamName: home, awayTeamName: away, markets: [
  { id: "225", desc: "Total (incl. overtime)", specifier: "total=44.5", status: 0, outcomes: [outcome("12", "Over 44.5", 1.87), outcome("13", "Under 44.5", 1.91)] },
  { id: "223", desc: "Handicap (incl. overtime)", specifier: "hcp=-3.5", status: 0, outcomes: [outcome("1714", home + " (-3.5)", 1.9), outcome("1715", away + " (+3.5)", 1.9)] }] });
const upcoming = { bizCode: 10000, data: { totalNum: 3, tournaments: [
  { id: "sr:tournament:31", name: "NFL", categoryName: "USA", events: [ev("sr:match:61301", "Jacksonville Jaguars", "Pittsburgh Steelers", now + 86400e3), ev("sr:match:61302", "Unknown Team", "Other Team", now + 86400e3)] },
  { id: "sr:tournament:9", name: "CFL", categoryName: "Canada", events: [ev("sr:match:7", "A", "B", now + 86400e3)] },
  { id: "sr:tournament:31a", name: "NFL Preseason", categoryName: "USA", events: [ev("sr:match:8", "C", "D", now + 86400e3)] }] } };
ok(L.leagueOfName("USA", "NFL").key === "nfl" && L.leagueOfName("USA", "NCAA Regular Season").key === "ncaaf" && L.leagueOfName("USA", "NCAA, Bowl Games").key === "ncaaf", "NFL and college tournaments recognised");
ok(L.leagueOfName("Canada", "CFL") === null && L.leagueOfName("USA", "NFL Preseason") === null && L.leagueOfName("USA", "UFL") === null && L.leagueOfName("USA", "NCAA FCS") === null, "CFL, preseason, UFL and FCS are never predicted");
const snap = L.mergeUpcoming(null, upcoming, 1, now, 100);
ok(snap.pages[1].events.length === 2 && snap.other["Canada - CFL"] === 1 && snap.other["USA - NFL Preseason"] === 1 && snap.tids["nfl|USA - NFL"] === "sr:tournament:31", "snapshot keeps our leagues, counts the others, remembers SportyBet's tournament id");
const by = L.snapshotByLeague(snap, now);
const schedRow = Object.assign({}, g, { id: "401873300", t: now + 86400e3, done: false, st: "pre", q: [null, null, null, null], qt: null });
const tg = L.tagEspn(by.nfl, [schedRow]);
const t1 = tg.events.find((e) => e.eventId === "sr:match:61301"), t2 = tg.events.find((e) => e.eventId === "sr:match:61302");
ok(t1.espn && t1.espn.id === "401873300" && t1.espn.home === "30" && t1.espn.away === "23" && t2.espn === null && tg.unmatched.length === 1, "SportyBet fixture tagged with its ESPN game and both ESPN team ids; an unknown fixture is left untagged");
const smp = L.sampleOf(upcoming);
ok(smp.nfl && smp.nfl.markets.length === 2 && /1714/.test(smp.nfl.markets[1].outcomes[0]), "health keeps a sample of SportyBet's market ids and outcome ids");

/* 6. legacyCron end to end with a fake SportyBet behind the gate: one request, lists written and tagged */
_resetLocalGate();
globalThis.__TN_GATE_GAP_MS = 0;
const env2 = { TT_BUCKET: memBucket() };
env2.TT_BUCKET.m.set("af/v1/espn/nfl/sched.json", { body: JSON.stringify([schedRow]), etag: "s" });
const realFetch = globalThis.fetch; let sb = 0;
globalThis.fetch = async (u) => { const s = String(u); if (/sportybet\.com/.test(s)) { sb++; ok(/sportId=sr%3Asport%3A16&marketId=225,68,227,228,223&/.test(s), "SportyBet asked for American football and exactly the five markets: " + s); return new Response(JSON.stringify(upcoming), { status: 200 }); } return new Response(JSON.stringify({ events: [] }), { status: 200 }); };
const res = await L.legacyCron(env2, now, null, (page) => linesPage(env2.TT_BUCKET, page));
ok(sb === 1 && res.job === "snapshot" && res.res && res.res.ok, "one SportyBet request per cron run: " + JSON.stringify(res).slice(0, 300));
Date.now = () => now + 60e3;
const res2 = await L.legacyCron(env2, now + 60e3);
Date.now = () => now;
ok(sb === 1 && res2.job === null, "nothing due a minute later: no SportyBet request, lists re-tagged");
{ const raw = [...env2.TT_BUCKET.m].filter((x) => x[0].startsWith("af/v1/lines/raw/sb-")); ok(raw.length === 1 && JSON.stringify(JSON.parse(raw[0][1].body).raw) === JSON.stringify(upcoming) && !JSON.stringify(res).includes("bizCode"), "the page SportyBet answered with is put away once for the line history, and stays out of the run's log"); }
globalThis.fetch = realFetch; delete globalThis.__TN_GATE_GAP_MS;
/* the page read next is the one whose last try is the longest ago: a refused page never keeps the others waiting */
{ const st = { snap: { nPages: 3 }, tried: {} }, seq = [], M = 60e3; let tt = now; for (let i = 0; i < 6; i++) { const j = L.nextJob(st, tt, 0); seq.push(j ? j.page : 0); if (j) st.tried[j.page] = tt; tt += 10 * M; }
  ok(seq.join() === "1,2,3,1,2,3", "three pages in turn, whether SportyBet answers or refuses: " + seq.join());
  ok(L.nextJob({ snap: { nPages: 1 }, tried: { 1: now } }, now + 29 * M, 0) === null && L.nextJob({ snap: { nPages: 1 }, tried: { 1: now } }, now + 30 * M, 0).page === 1, "one page: read again after 30 minutes, not before");
  ok(L.nextJob({ v: 2, snap: { cycleAt: now, page: 2 } }, now, 0).page === 1, "a state saved before this rule starts with page 1"); }

/* 7. the page's routes */
const call = async (e, path) => { const r = await W.fetch(new Request("https://af.local" + path), e, { waitUntil() {} }); return { status: r.status, body: await r.json() }; };
let r = await call(env2, "/sporty/af/list?league=nfl");
ok(r.status === 200 && r.body.ok && r.body.data.tournaments.length === 1 && r.body.data.tournaments[0].key === "nfl" && r.body.data.tournaments[0].events[0].espn.id === "401873300", "list route: NFL fixtures with their ESPN game");
r = await call(env2, "/sporty/af/event?id=sr:match:61301");
ok(r.status === 200 && r.body.data.homeTeamName === "Jacksonville Jaguars" && r.body.data.markets.length === 2, "event route: one fixture with its markets");
r = await call(env2, "/sporty/af/event?id=sr:match:404");
ok(r.status === 404 && r.body.error === "event_not_in_snapshot", "unknown event: 404, nothing made up");
/* history: build a small league of finals */
const fin3 = []; const mk = (id, ht, at, hs, as, day) => ({ id, t: now - day * 86400e3, d: "x", st: "post", done: true, void: false, ty: 2, ns: false, h: { id: ht, n: "T" + ht }, a: { id: at, n: "T" + at }, hs, as, q: [[hs - 14, as - 7], [7, 3], [7, 4], [0, 0]], ot: 0, qt: [hs, as] });
for (let i = 0; i < 12; i++) fin3.push(mk("g" + i, i % 2 ? "30" : "5", i % 2 ? "5" : "30", 24 + i, 17, 3 + i * 7));
fin3.push(mk("x1", "23", "8", 20, 13, 5), mk("x2", "8", "23", 27, 30, 12));
fin3.sort((a, b) => a.t - b.t);
env2.TT_BUCKET.m.set("af/v1/espn/nfl/finals.json", { body: JSON.stringify(fin3), etag: "f3" });
r = await call(env2, "/af/history?league=nfl&home=30&away=23&before=" + now);
ok(r.status === 200 && r.body.home.length === 10 && r.body.away.length === 2 && r.body.home[0].t > r.body.home[1].t, "history: home team's last 10 (newest first), away team's 2 stored finals");
ok(r.body.home.every((x) => x.pf + x.pa > 0 && x.pf1 != null && x.pa1 != null) && r.body.opponents["5"].length === 10 && r.body.numbers.n === fin3.length, "each game has points for/against (full time and 1st half); opponents' games and league numbers included");
r = await call(env2, "/af/history?league=nba&home=1&away=2");
ok(r.status === 400, "unknown league refused");
/* h2h: stored meetings first; older seasons from ESPN (fake) */
const h2hFetch = async (u) => { const s = String(u); if (/teams\/30\/schedule\?season=/.test(s)) return new Response(JSON.stringify({ events: /season=2025/.test(s) ? [{ id: "401700001", date: new Date(now - 400 * 86400e3).toISOString(), competitions: [{ competitors: [{ team: { id: "30" } }, { team: { id: "23" } }] }] }] : [] }), { status: 200 });
  if (/summary\?event=401700001/.test(s)) return new Response(JSON.stringify({ header: { season: { type: 2 }, competitions: [{ date: new Date(now - 400 * 86400e3).toISOString(), status: { type: { name: "STATUS_FINAL", completed: true, state: "post" } }, competitors: [{ homeAway: "home", team: { id: "23", displayName: "Pittsburgh Steelers" }, score: "20", linescores: [{ value: 7 }, { value: 3 }, { value: 7 }, { value: 3 }] }, { homeAway: "away", team: { id: "30", displayName: "Jacksonville Jaguars" }, score: "17", linescores: [{ value: 0 }, { value: 10 }, { value: 0 }, { value: 7 }] }] }] } }), { status: 200 });
  return new Response("{}", { status: 404 }); };
env2.TT_BUCKET.m.set("af/v1/espn/nfl/finals.json", { body: JSON.stringify(fin3.concat([mk("m1", "23", "30", 20, 27, 40)]).sort((a, b) => a.t - b.t)), etag: "f4" });
const h = await E.headToHead(env2, E.LEAGUE_BY_KEY.nfl, "30", "23", now, h2hFetch);

ok(h.meetings.length === 2 && h.meetings[0].id === "m1" && h.meetings[1].id === "401700001" && E.validFinal(h.meetings[1]) && JSON.stringify(E.h1Of(h.meetings[1])) === "[10,10]", "head to head: the stored meeting plus an older season's meeting with its 1st half from the summary");

/* preseason (ESPN season type 1) is left out of the league numbers, a team's last 10 and head to head */
{
  const pre = Object.assign(mk("p1", "30", "23", 60, 55, 2), { ty: 1 }), withPre = fin3.concat([pre]).sort((a, b) => a.t - b.t);
  const lgN = E.leagueNumbers(withPre), last = E.lastGames(withPre, "30", now, 10);
  ok(lgN.n === fin3.length && last.every((x) => x.id !== "p1") && last.length === 10, "preseason game left out of league numbers and last 10");
}

console.log("af worker tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
