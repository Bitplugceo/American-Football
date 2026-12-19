/* Tracked picks on the worker (worker/picks.js): stored from the page, settled by the cron from stored Setka finals and
   Sportradar match_info. Finals below are shaped exactly like real answers (Sportradar match 77866616 on 17 Dec 2026,
   a stored Ukraine Setka Cup row). Run: node tests/picks.test.mjs */
const W = (await import("../worker/tt-worker.js")).default;
const P = await import("../worker/picks.js");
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
const call = async (path, init) => { const r = await W.fetch(new Request("https://tt.local" + path, init), env, { waitUntil() {} }); return { status: r.status, body: await r.json() }; };
const now = Date.now(), t0 = now - 3 * 3600e3, day = new Date(t0).toISOString().slice(0, 10);
const gismoMatch = { _id: 77866616, status: { _id: 100, name: "Ended" }, result: { home: 3, away: 1 }, periods: { p1: { home: 10, away: 12 }, p2: { home: 11, away: 8 }, p3: { home: 11, away: 7 }, p4: { home: 11, away: 5 }, ft: { home: 3, away: 1 } }, walkover: false, retired: null, canceled: null, removed: false };
const setkaId = "sr:match:By2h5hggAQAGSoDveUGf7XA";
const setkaRow = { eventId: setkaId, gameId: "27304", estimateStartTime: t0, status: 4, matchStatus: "Ended", homeTeamName: "Stukalov, Vladyslav", awayTeamName: "Osipov, Sergey", setScore: "0:3", gameScore: ["2:11", "6:11", "7:11"] };
env.TT_BUCKET.m.set("tt/v3/sb/res/ukraine_setka_cup/" + day + ".json", { body: JSON.stringify([setkaRow]), etag: "x" });

/* pure verdicts */
const fG = P.finalFromGismo(gismoMatch), fS = P.finalFromSporty(setkaRow);
ok(fG && fG.sa === 3 && fG.sb === 1 && fS && fS.sb === 3, "finals read from both sources");
ok(P.verdict({ marketKey: "ft", side: "OVER", line: 74.5, bo: 5 }, fG).status === "win" && P.verdict({ marketKey: "ft", side: "OVER", line: 74.5, bo: 5 }, fG).actual === 75, "Liga Pro total 75 over 74.5 wins");
ok(P.verdict({ marketKey: "h1", side: "UNDER", line: 20.5, bo: 5 }, fG).status === "loss", "1st set 22 under 20.5 loses");
ok(P.verdict({ marketKey: "ft", side: "UNDER", line: 39.5, bo: 5 }, fS).status === "loss" && P.verdict({ marketKey: "ft", side: "UNDER", line: 39.5, bo: 5 }, fS).actual === 48, "Setka 0-3 (2:11 6:11 7:11 = 48) settles under 39.5 as a loss");
ok(P.verdict({ marketKey: "ft", side: "UNDER", line: 49.5, bo: 5 }, P.finalFromSporty(Object.assign({}, setkaRow, { gameScore: ["2:11", "11:6"] }))) === null, "1-1 is not a best-of-5 final: no verdict");
ok(P.verdict({ marketKey: "ft", side: "UNDER", line: 49.5, bo: 7 }, fS) === null, "a 0-3 is not a best-of-7 final: no verdict");
ok(P.finalFromSporty(Object.assign({}, setkaRow, { matchStatus: "Walkover" })).void === true && P.finalFromGismo(Object.assign({}, gismoMatch, { retired: true })).void === true, "walkover / retired settle void");
ok(P.finalFromSporty(Object.assign({}, setkaRow, { status: 1, matchStatus: "3rd set" })) === null && P.finalFromGismo(Object.assign({}, gismoMatch, { status: { _id: 3, name: "3rd set" } })) === null, "in play: no final");
ok(P.finalFromSporty(Object.assign({}, setkaRow, { gameScore: ["11:10", "6:11", "7:11"] })) === null, "an impossible set (11:10) is never settled");

/* page sync */
const pk = (o) => Object.assign({ signature: o.eventId + "|" + o.marketKey, eventDate: t0, bo: 5, league: "x", homeTeam: "A", awayTeam: "B", resultStatus: "pending" }, o);
let r = await call("/tt/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [
  pk({ eventId: "sr:match:77866616", marketKey: "ft", side: "OVER", line: 74.5 }),
  pk({ eventId: "sr:match:77866616", marketKey: "h1", side: "UNDER", line: 20.5 }),
  pk({ eventId: setkaId, marketKey: "ft", side: "UNDER", line: 39.5, bo: 5 }),
  pk({ eventId: "sr:match:999", marketKey: "win", side: "HOME", line: NaN }),
  pk({ eventId: "sr:match:555", marketKey: "ft", side: "OVER", line: 70.5, eventDate: now + 3600e3 }) ] }) });
ok(r.status === 200 && r.body.ok && r.body.added === 4 && r.body.refused === 1, "4 total-points picks stored, the winner pick refused (" + JSON.stringify(r.body) + ")");
r = await call("/tt/picks?since=" + (now - 86400e3));
ok(r.body.ok && r.body.rows.length === 4 && r.body.rows.every((x) => x.status === "pending"), "GET returns them pending");
/* the settle pass */
let asked = [];
const fakeFetch = async (u) => { asked.push(String(u)); return { ok: true, json: async () => ({ doc: [{ data: { match: gismoMatch } }] }) }; };
const s = await P.settlePicks(env, now, fakeFetch);
ok(s.settled === 3 && s.gismo === 1 && asked.length === 1 && /match_info\/77866616$/.test(asked[0]), "one Sportradar read settles both Liga Pro picks; the Setka pick settles from the stored final (" + JSON.stringify(s) + ")");
r = await call("/tt/picks?since=" + (now - 86400e3));
const by = Object.fromEntries(r.body.rows.map((x) => [x.sig, x]));
ok(by["sr:match:77866616|ft"].status === "win" && by["sr:match:77866616|ft"].actual === 75 && by["sr:match:77866616|h1"].status === "loss" && by["sr:match:77866616|h1"].actual === 22, "Liga Pro picks settled with the right actuals");
ok(by[setkaId + "|ft"].status === "loss" && by[setkaId + "|ft"].actual === 48, "Setka pick settled from the stored final");
ok(by["sr:match:555|ft"].status === "pending", "a pick that has not started is left alone");
ok(!asked.some((u) => /sportybet/.test(u)), "the settler never calls SportyBet");
const s2 = await P.settlePicks(env, now, async () => { throw new Error("no network needed"); });
ok(s2.checked === 0, "settled picks are not checked again (" + JSON.stringify(s2) + ")");
/* a re-run that changes the bet re-opens it */
await call("/tt/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [pk({ eventId: setkaId, marketKey: "ft", side: "OVER", line: 45.5 })] }) });
r = await call("/tt/picks?since=" + (now - 86400e3));
ok(r.body.rows.find((x) => x.sig === setkaId + "|ft").status === "pending", "changed bet: pending again");
await P.settlePicks(env, now, async () => { throw new Error("no network"); });
r = await call("/tt/picks?since=" + (now - 86400e3));
ok(r.body.rows.find((x) => x.sig === setkaId + "|ft").status === "win", "and settles again (48 over 45.5)");
/* separate device groups */
const r2 = await W.fetch(new Request("https://tt.local/tt/picks?since=0", { headers: { "X-TT-Key": "other-phone" } }), env, {});
ok((await r2.json()).rows.length === 0, "another sync key sees none of these picks");
const o = await W.fetch(new Request("https://tt.local/tt/picks", { method: "OPTIONS" }), env, {});
ok(/X-TT-Key/.test(o.headers.get("Access-Control-Allow-Headers") || ""), "preflight allows the sync key header");
/* TT-SHADOW-V1: the whole-slate run's picks come back to every device with what the tracker shows; your same bet stays Auto */
{ const fut = now + 5 * 3600e3, id = "sr:match:77990001";
  await call("/tt/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [pk({ eventId: id, marketKey: "ft", side: "UNDER", line: 76.5, eventDate: fut })] }) });
  let g = (await call("/tt/picks?since=" + (now - 864e5))).body.rows.find((x) => x.id === id);
  ok(g && g.src === "" && g.play === true && g.h === "A" && g.start === fut, "a pick you made comes back with no src (yours)");
  await call("/tt/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [pk({ eventId: id, marketKey: "ft", side: "UNDER", line: 76.5, eventDate: fut, src: "shadow", pick: "UNDER 76.5", grade: "B", proj: 72.1, edge: -4.4, mv: "v3" })] }) });
  g = (await call("/tt/picks?since=" + (now - 864e5))).body.rows.filter((x) => x.id === id);
  ok(g.length === 1 && g[0].src === "shadow", "the auto run making the same bet keeps one row and marks it Auto");
  const id2 = "sr:match:77990002";
  await call("/tt/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [pk({ eventId: id2, marketKey: "h1", side: "OVER", line: 18.5, eventDate: fut, src: "shadow", pick: "OVER 18.5", grade: "A", proj: 20.2, edge: 1.7 })] }) });
  g = (await call("/tt/picks?since=" + (now - 864e5))).body.rows.find((x) => x.id === id2);
  ok(g && g.src === "shadow" && g.pick === "OVER 18.5" && g.grade === "A" && g.proj === 20.2 && g.edge === 1.7 && g.mk === "h1", "an auto pick carries pick, grade, projection and edge");
  await call("/tt/picks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [pk({ eventId: "sr:match:77990003", marketKey: "ft", side: "OVER", line: 70.5, eventDate: fut, src: "worker-diag" })] }) });
  g = (await call("/tt/picks?since=" + (now - 864e5))).body.rows.find((x) => x.id === "sr:match:77990003");
  ok(g && g.src === "", "any other src is not stored (only the page's own run is Auto)"); }
/* TT-SETKA-ID-V1: a Setka Cup pick listed by its Setka number is kept under its SportyBet id (the id of its stored final) */
{ const c = P.cleanPick({ eventId: "47539", eventDate: Date.now() + 3600e3, marketKey: "ft", side: "UNDER", line: 75.5, book: { eventId: "sr:match:BeoGqU8pKSZq-0Kx7DLZ3rQ", marketId: "238" } });
  ok(c && c.p.eventId === "sr:match:BeoGqU8pKSZq-0Kx7DLZ3rQ", "Setka pick keyed by its SportyBet id: " + JSON.stringify(c && c.p.eventId));
  ok(P.cleanPick({ eventId: "47539", eventDate: Date.now() + 3600e3, marketKey: "ft", side: "UNDER", line: 75.5 }) === null, "no SportyBet id anywhere: still refused"); }
console.log("tracked picks tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
