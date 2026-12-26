/* Tracked picks on the worker (worker/picks.js), American football: stored from the page, settled by the cron from the
   stored ESPN finals (worker/espn.js). The final is a real ESPN answer: NFL 14 Dec 2026, Steelers 9 at Jaguars 27.
   Run: node tests/picks.test.mjs */
const W = (await import("../worker/af-worker.js")).default;
const P = await import("../worker/picks.js");
const E = await import("../worker/espn.js");
const S = await import("../worker/settle.js");
const fs = await import("fs");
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
const env = { TT_BUCKET: memBucket() };
const call = async (path, init) => { const r = await W.fetch(new Request("https://af.local" + path, init), env, { waitUntil() {} }); return { status: r.status, body: await r.json() }; };
const fin = E.rowsOf(JSON.parse(fs.readFileSync(new URL("./fixtures/espn-nfl-20261214.json", import.meta.url))), "20261214");
const t0 = fin[0].t, now = t0 + 5 * 3600e3;
env.TT_BUCKET.m.set("af/v1/espn/nfl/finals.json", { body: JSON.stringify(fin), etag: "f" });
/* SportyBet may list the game the other way round from ESPN: hid says which ESPN team is SportyBet's home team */
ok(S.actualOf("tth", fin[0], "30") === 27 && S.actualOf("tth", fin[0], "23") === 9 && S.actualOf("hcp", fin[0], "23") === -18 && S.actualOf("ft", fin[0], "23") === 36, "actuals follow SportyBet's home team");
ok(S.verdict({ marketKey: "ft", side: "OVER", line: 30.5, hid: "30" }, fin[0]).score === "27 - 9" && S.verdict({ marketKey: "hcp", side: "UNDER", line: 3.5, hid: "23" }, fin[0]).score === "9 - 27" && /^\d+ - \d+$/.test(S.verdict({ marketKey: "h1", side: "OVER", line: 0.5, hid: "30" }, fin[0]).score), "the score is saved with the result, SportyBet's home team first; a first-half pick gets the score of the half");
ok(S.actualOf("tth", fin[0], "999") === null, "a home team that is not in the game: no actual (never guessed)");
ok(S.verdict({ marketKey: "hcp", side: "UNDER", line: 3.5, hid: "23" }, fin[0]).status === "win", "Steelers listed home: away (Jaguars) covers -> UNDER the home margin wins");
ok(S.verdict({ marketKey: "ft", side: "OVER", line: 36, hid: "30" }, Object.assign({}, fin[0], { void: true })).status === "void", "postponed / cancelled: void");
ok(S.verdict({ marketKey: "ft", side: "OVER", line: 36, hid: "30" }, Object.assign({}, fin[0], { done: false })) === null, "not final: no verdict");
ok(S.verdict({ marketKey: "ft", side: "OVER", line: 36, hid: "30" }, Object.assign({}, fin[0], { qt: [26, 9] })) === null, "quarters that do not add up to the final: never settled");

const pk = (o) => Object.assign({ signature: o.eventId + "|" + o.marketKey, eventDate: t0, league: "USA - NFL", lk: "nfl", espnId: "401873123", hid: "30", homeTeam: "Jacksonville Jaguars", awayTeam: "Pittsburgh Steelers", resultStatus: "pending" }, o);
const post = (picks) => call("/af/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks }) });
const id = "sr:match:61301";
let r = await post([
  pk({ eventId: id, marketKey: "ft", side: "UNDER", line: 40.5 }), pk({ eventId: id, marketKey: "h1", side: "OVER", line: 21.5 }),
  pk({ eventId: id, marketKey: "tth", side: "OVER", line: 24.5 }), pk({ eventId: id, marketKey: "tta", side: "OVER", line: 12.5 }),
  pk({ eventId: id, marketKey: "hcp", side: "OVER", line: 3.5 }),
  pk({ eventId: "sr:match:999", marketKey: "win", side: "HOME", line: NaN }), pk({ eventId: "sr:match:998", marketKey: "ft", side: "OVER", line: 40.5, espnId: "" }),
  pk({ eventId: "sr:match:555", marketKey: "ft", side: "OVER", line: 44.5, eventDate: now + 3600e3, espnId: "401873200" }) ]);
ok(r.status === 200 && r.body.ok && r.body.added === 6 && r.body.refused === 2, "six picks stored; a winner pick and a pick without its ESPN game refused (" + JSON.stringify(r.body) + ")");
r = await call("/af/picks?since=" + (now - 86400e3));
ok(r.body.ok && r.body.rows.length === 6 && r.body.rows.every((x) => x.status === "pending") && r.body.rows.find((x) => x.mk === "hcp").mid === "223", "GET returns them pending with SportyBet's market id");
const s = await P.settlePicks(env, now);
ok(s.settled === 5 && s.waiting === 0, "the five started picks settle from the stored final (" + JSON.stringify(s) + ")");
r = await call("/af/picks?since=" + (now - 86400e3));
const by = Object.fromEntries(r.body.rows.map((x) => [x.sig, x]));
ok(by[id + "|ft"].status === "win" && by[id + "|ft"].actual === 36, "total 36 under 40.5 wins");
ok(by[id + "|h1"].status === "win" && by[id + "|h1"].actual === 23, "1st half 23 over 21.5 wins");
ok(by[id + "|tth"].status === "win" && by[id + "|tth"].actual === 27 && by[id + "|tta"].status === "loss" && by[id + "|tta"].actual === 9, "team totals: home 27 over 24.5 wins, away 9 over 12.5 loses");
ok(by[id + "|hcp"].status === "win" && by[id + "|hcp"].actual === 18, "handicap: home -3.5 wins by 18");
ok(by["sr:match:555|ft"].status === "pending", "a pick that has not started is left alone");
ok(s.notify.length === 5 && s.notify.every((n) => /Jaguars vs Pittsburgh/.test(n.mt)), "one phone notification item per settled pick");
const s2 = await P.settlePicks(env, now);
ok(s2.checked === 0, "settled picks are not checked again (" + JSON.stringify(s2) + ")");
/* no final 7 days after the start: void (never guessed) */
{ const t1 = now - 8 * 86400e3;
  await post([pk({ eventId: "sr:match:61400", marketKey: "ft", side: "OVER", line: 40.5, eventDate: t1, espnId: "401870001" })]);
  const s3 = await P.settlePicks(env, now + 1);
  r = await call("/af/picks?since=" + (t1 - 86400e3));
  ok(r.body.rows.find((x) => x.id === "sr:match:61400").status === "void", "no ESPN final 7 days after the start: void (" + JSON.stringify(s3) + ")"); }
/* the pick made first counts: a settled one is never opened again */
await post([pk({ eventId: id, marketKey: "ft", side: "OVER", line: 33.5 })]);
r = await call("/af/picks?since=" + (now - 86400e3));
ok(r.body.rows.find((x) => x.sig === id + "|ft").status !== "pending", "another line later does not open a settled pick again");
{ const t2 = Date.now() + 5 * 3600e3, at = async (o) => { await post([pk(Object.assign({ eventId: "sr:match:61777", marketKey: "ft", eventDate: t2 }, o))]); return (await call("/af/picks?since=" + (now - 86400e3))).body.rows.find((x) => x.id === "sr:match:61777"); };
  await at({ side: "OVER", line: 50.5, mv: "af-1" }); const same = await at({ side: "UNDER", line: 54.5, mv: "af-1" }), other = await at({ side: "UNDER", line: 54.5, mv: "af-2" });
  ok(same.line === 50.5 && same.side === "OVER", "an open pick of the same formula keeps its first line and side"); ok(other.line === 54.5 && other.side === "UNDER", "a new formula may replace an open pick"); }
await P.settlePicks(env, now);
r = await call("/af/picks?since=" + (now - 86400e3));
ok(r.body.rows.find((x) => x.sig === id + "|ft").status === "win", "and settles again (36 over 33.5)");
/* separate device groups */
const r2 = await W.fetch(new Request("https://af.local/af/picks?since=0", { headers: { "X-TT-Key": "other-phone" } }), env, {});
ok((await r2.json()).rows.length === 0, "another sync key sees none of these picks");
const o = await W.fetch(new Request("https://af.local/af/picks", { method: "OPTIONS" }), env, {});
ok(/X-TT-Key/.test(o.headers.get("Access-Control-Allow-Headers") || ""), "preflight allows the sync key header");
/* TT-SHADOW-V1: the whole-slate run's picks come back to every device with what the tracker shows; your same bet stays Auto */
{ const fut = now + 5 * 3600e3, id1 = "sr:match:77990001";
  await post([pk({ eventId: id1, marketKey: "ft", side: "UNDER", line: 46.5, eventDate: fut })]);
  let g = (await call("/af/picks?since=" + (now - 864e5))).body.rows.find((x) => x.id === id1);
  ok(g && g.src === "" && g.h === "Jacksonville Jaguars" && g.start === fut, "a pick you made comes back with no src (yours)");
  await post([pk({ eventId: id1, marketKey: "ft", side: "UNDER", line: 46.5, eventDate: fut, src: "shadow", pick: "Under 46.5", grade: "B" })]);
  g = (await call("/af/picks?since=" + (now - 864e5))).body.rows.filter((x) => x.id === id1);
  ok(g.length === 1 && g[0].src === "shadow", "the auto run making the same bet keeps one row and marks it Auto");
  const id2 = "sr:match:77990002";
  await post([pk({ eventId: id2, marketKey: "hcp", side: "UNDER", line: -2.5, eventDate: fut, src: "shadow", pick: "Pittsburgh Steelers -2.5", grade: "A", proj: -6.1, edge: -3.6 })]);
  g = (await call("/af/picks?since=" + (now - 864e5))).body.rows.find((x) => x.id === id2);
  ok(g && g.src === "shadow" && g.pick === "Pittsburgh Steelers -2.5" && g.grade === "A" && g.proj === -6.1 && g.edge === -3.6 && g.mk === "hcp", "an auto pick carries pick, grade, projection and edge");
  await post([pk({ eventId: "sr:match:77990003", marketKey: "ft", side: "OVER", line: 40.5, eventDate: fut, src: "elsewhere" })]);
  g = (await call("/af/picks?since=" + (now - 864e5))).body.rows.find((x) => x.id === "sr:match:77990003");
  ok(g && g.src === "", "any other src is not stored (only the page's own run is Auto)"); }
/* the pick's SportyBet id may come from its booking selection */
{ const c = P.cleanPick(pk({ eventId: "47539", marketKey: "ft", side: "UNDER", line: 45.5, book: { eventId: "sr:match:61302", marketId: "225" } }));
  ok(c && c.p.eventId === "sr:match:61302", "pick keyed by its SportyBet id: " + JSON.stringify(c && c.p.eventId));
  ok(P.cleanPick(pk({ eventId: "47539", marketKey: "ft", side: "UNDER", line: 45.5 })) === null, "no SportyBet id anywhere: refused"); }
/* found on 22 Dec 2026: a write that met another one told the phone twice; two first writes took each other's place; only thirty people were settled; a pick a week ahead was not handed out */
{ const B = memBucket(), e = { TT_BUCKET: B }, K = (u, t) => "af/v1/picks/" + u + "/" + new Date(t).toISOString().slice(0, 10) + ".json", row = (sig, o) => Object.assign({ sig, status: "pending", actual: null, settled: 0, at: 1, p: P.cleanPick(pk({ eventId: "sr:match:" + sig, marketKey: "ft", side: "UNDER", line: 40.5 })).p }, o);
  B.m.set("af/v1/espn/nfl/finals.json", { body: JSON.stringify(fin), etag: "f" }); const users = {}; for (let i = 0; i < 45; i++) users["u" + String(i).padStart(2, "0")] = 1; B.m.set("af/v1/picks/users.json", { body: JSON.stringify({ users }), etag: "u" }); for (const u of Object.keys(users)) B.m.set(K(u, t0), { body: JSON.stringify({ rows: { 7001: row("7001") } }), etag: "r" + u });
  const put = B.put.bind(B); let hits = 0; B.put = async (k, b, o) => { if (k === K("u00", t0) && !hits++) { const c = B.m.get(k), d = JSON.parse(c.body); d.rows[7002] = row("7002"); B.m.set(k, { body: JSON.stringify(d), etag: "other" }); } return put(k, b, o); };
  const n1 = now - now % 6e5; let told = 0, settled = 0; for (let i = 0; i < 3; i++) { const x = await P.settlePicks(e, n1 + i * 6e5); told += x.notify.length; settled += x.settled; }
  const open = Object.keys(users).filter((u) => JSON.parse(B.m.get(K(u, t0)).body).rows[7001].status !== "win"); ok(open.length === 0 && settled === told && told >= 45 && told <= 46, "everybody is settled and told once: " + JSON.stringify([open.length, settled, told, hits]));
  const { update, getJson } = await import("../worker/store.js"); await Promise.all(["a", "b", "c"].map((x) => update(e, "new.json", { n: [] }, (v) => { v.n.push(x); }))); ok((await getJson(e, "new.json", null)).value.n.sort().join("") === "abc", "three first writes at once: none is lost"); }
{ const t = Date.now() + 6 * 86400e3; await post([pk({ eventId: "sr:match:61900", marketKey: "ft", side: "OVER", line: 44.5, eventDate: t, espnId: "401873999" })]); const r9 = await call("/af/picks?since=" + (Date.now() - 86400e3)); ok(r9.body.rows.some((x) => x.id === "sr:match:61900"), "a pick for a game in six days is handed out"); }
/* a pick moves with the bookmaker's line until the start, or is NO PLAY (owner's order of 23 Dec 2026) */
{
  const T = Date.now() + 2 * 3600e3, g = "sr:match:777", mv = (o) => pk(Object.assign({ eventId: g, marketKey: "ft", side: "OVER", line: 44.5, eventDate: T, mv: "f1", createdAt: T - 9e6, src: "shadow" }, o)), at = async () => (await call("/af/picks?since=" + (Date.now() - 86400e3))).body.rows.find((x) => x.id === g);
  await post([mv({})]); await post([mv({ line: 46.5, openLine: 44.5, movedAt: T - 8e6 })]); let x = await at(); ok(x.line === 46.5 && x.open === 44.5 && x.moved === T - 8e6 && x.src === "shadow" && x.created === T - 9e6, "the pick stands on the new line and keeps its first one (" + JSON.stringify(x) + ")");
  await post([mv({})]); x = await at(); ok(x.line === 46.5, "an older copy from another phone does not take it back");
  await post([mv({ line: 46.5, openLine: 44.5, movedAt: T - 7.5e6, nowOff: true, nowLine: 51.5 })]); x = await at(); ok(x.off === true && x.offLine === 51.5 && x.line === 46.5, "NO PLAY at 51.5");
  await post([mv({ line: 39.5, openLine: 44.5, movedAt: T + 1 })]); await post([mv({ side: "UNDER", line: 39.5, openLine: 44.5, movedAt: T - 3e6 })]); x = await at(); ok(x.off === true && x.line === 46.5 && x.side === "OVER", "no move after the start, and never the other side");
  const past = t0, h = "sr:match:778"; await post([mv({ eventId: h, eventDate: past, side: "UNDER", line: 40.5, openLine: 38.5, movedAt: past - 9e5, nowOff: true, nowLine: 30.5 }), mv({ eventId: "sr:match:779", eventDate: past, side: "UNDER", line: 40.5 })]); const s2 = await P.settlePicks(env, now), rows = (await call("/af/picks?since=" + (now - 86400e3))).body.rows;
  ok(s2.settled === 1 && !rows.some((y) => y.id === h) && rows.some((y) => y.id === "sr:match:779" && y.status === "win"), "NO PLAY at the start: never settled, never shown (" + JSON.stringify(s2) + ")");
}
/* a game moved to another day: its pick stands in two files, the newest move counts and only that one is handed out */
{ const a = { settled: 0, at: 5, p: { moved: 9 } }, b = { settled: 0, at: 9, p: { moved: 3 } }; ok(P.newerPick(a, b) && !P.newerPick(b, a), "the newest move beats the copy stored last"); ok(P.newerPick({ settled: 7, at: 1, p: {} }, a) && P.newerPick({ del: 7, at: 1, p: {} }, a), "a result and a deletion beat a move");
  const m = env.TT_BUCKET.m, k = [...m.keys()].find((x) => /picks\/default\/\d{4}-\d\d-\d\d\.json$/.test(x)), D = 864e5, T = Date.now() + 2 * D, at = (t) => k.replace(/\d{4}-\d\d-\d\d(?=\.json)/, new Date(t).toISOString().slice(0, 10));
  const row = (t, line, moved, stored) => JSON.stringify({ rows: { "sr:match:901|ft": { sig: "sr:match:901|ft", status: "pending", actual: null, settled: 0, at: stored, p: { eventId: "sr:match:901", eventDate: t, marketKey: "ft", side: "OVER", line, lk: "x", espnId: "1", hid: "1", moved, created: 1 } } } });
  m.set(at(T), { body: row(T, 41.5, 100, 900), etag: "x1" }); m.set(at(T + D), { body: row(T + D, 43.5, 200, 500), etag: "x2" }); const g = (await P.picksGet(new Request("https://x/"), new URL("https://x/?since=" + (Date.now() - D)), env)).body.rows.filter((x) => x.sig === "sr:match:901|ft"); ok(g.length === 1 && g[0].line === 43.5, "one row, with the newest line: " + JSON.stringify(g.map((x) => x.line))); m.delete(at(T)); m.delete(at(T + D)); }
console.log("tracked picks tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
