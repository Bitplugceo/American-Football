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
    async put(k, body, opts) { const cur = m.get(k); if (opts && opts.onlyIf && opts.onlyIf.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null; const etag = "e" + (++n); m.set(k, { body: typeof body === "string" ? body : String(body), etag }); return { etag }; },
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
{ const t2 = now + 5 * 3600e3, at = async (o) => { await post([pk(Object.assign({ eventId: "sr:match:61777", marketKey: "ft", eventDate: t2 }, o))]); return (await call("/af/picks?since=" + (now - 86400e3))).body.rows.find((x) => x.id === "sr:match:61777"); };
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
console.log("tracked picks tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
