/* TT-LEARN-V1: the automatic learner (worker/learn.js), American football. Learning rows in (NO PLAY included), settled from the same
   finals as tracked picks, nightly minimum-edge re-check with out-of-sample confirmation, rollback and change log.
   Run: node tests/learn.test.mjs */
const W = (await import("../worker/af-worker.js")).default;
const Lm = await import("../worker/learn.js");
const E = await import("../worker/espn.js");
const fs = await import("fs");
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
function memBucket() {
  const m = new Map(); let n = 0;
  return { m,
    async get(k) { const o = m.get(k); return o ? { etag: o.etag, text: async () => o.body } : null; },
    async put(k, body, opts) { const cur = m.get(k); if (opts && opts.onlyIf && opts.onlyIf.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null; const etag = "e" + (++n); m.set(k, { body: typeof body === "string" ? body : JSON.stringify(body), etag }); return { etag }; },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; } };
}
const env = { TT_BUCKET: memBucket() };
const call = async (path, init) => { const r = await W.fetch(new Request("https://tt.local" + path, init), env, { waitUntil() {} }); return { status: r.status, body: await r.json() }; };
const now = Date.now();

/* 1. nothing yet: the page keeps its own thresholds */
{ const r = await call("/af/thresholds"); ok(r.status === 200 && r.body.ok === false && r.body.rules && r.body.rules.minRows === 50, "empty learner answers ok:false with the rules"); }

/* 2. rows in: NO PLAY rows are accepted; rows made after the start or without a line are refused */
const base = { mk: "ft", line: 44.5, need: 4, thr: 4, base: 4, proj: 47, lg: "USA - NFL", lk: "nfl", espnId: "401873123", hid: "30", mode: "hard", mv: "mv-test" };
{
  const t = now + 3600e3;
  const rows = [Object.assign({}, base, { id: "sr:match:1001", t, edge: 2.5, play: false, at: now }),
    Object.assign({}, base, { id: "sr:match:1002", t, edge: 5, play: true, price: 1.9, at: now }),
    Object.assign({}, base, { id: "sr:match:1003", t: now - 60e3, edge: 5, at: now }), /* after the start */
    Object.assign({}, base, { id: "sr:match:1004", t, line: null, edge: 5, at: now })];
  const r = await call("/af/learn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows }) });
  ok(r.status === 200 && r.body.added === 2 && r.body.refused === 2, "two rows stored (one NO PLAY), two refused: " + JSON.stringify(r.body));
  const again = await call("/af/learn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: [Object.assign({}, rows[0], { edge: -3, at: now + 1000 })] }) });
  ok(again.body.updated === 1 && again.body.added === 0, "a newer prematch prediction for the same match and market replaces the old row");
  const doc = JSON.parse(env.TT_BUCKET.m.get("af/v1/learn/" + new Date(t).toISOString().slice(0, 10) + ".json").body);
  ok(doc.rows["sr:match:1001|ft"].side === "UNDER" && doc.rows["sr:match:1001|ft"].play === false, "row side follows the edge sign; NO PLAY kept as play:false");
  ok((await call("/af/learn")).status === 405, "GET /tt/learn is refused");
}

/* 3. settlement: same ESPN finals and verdict as the tracked picks (real answer: NFL 14 Dec 2026, Steelers 9 at Jaguars 27,
   quarters JAX 3-14-3-7, PIT 3-3-3-0: total 36, 1st half 23, home 27, away 9, home margin +18) */
{
  const fin = E.rowsOf(JSON.parse(fs.readFileSync(new URL("./fixtures/espn-nfl-20261214.json", import.meta.url))), "20261214");
  const t0 = fin[0].t, d = new Date(t0).toISOString().slice(0, 10), now3 = t0 + 5 * 3600e3;
  env.TT_BUCKET.m.set("af/v1/espn/nfl/finals.json", { etag: "f", body: JSON.stringify(fin) });
  const row = (mk, side, line, edge) => Object.assign({}, base, { id: "sr:match:61301", mk, t: t0, edge, side, line, play: false, use: true, status: "pending", at: t0 - 1e5 });
  env.TT_BUCKET.m.set("af/v1/learn/" + d + ".json", { etag: "z", body: JSON.stringify({ rows: {
    "sr:match:61301|ft": row("ft", "UNDER", 40.5, -2), "sr:match:61301|h1": row("h1", "OVER", 21.5, 1), "sr:match:61301|tth": row("tth", "UNDER", 24.5, -1),
    "sr:match:61301|tta": row("tta", "UNDER", 9, -2), "sr:match:61301|hcp": row("hcp", "OVER", 3.5, 2) } }) });
  const r = await Lm.settleLearn(env, now3);
  const doc = JSON.parse(env.TT_BUCKET.m.get("af/v1/learn/" + d + ".json").body).rows;
  ok(r.settled === 5, "all five markets settled from the stored ESPN final: " + JSON.stringify(r));
  ok(doc["sr:match:61301|ft"].status === "win" && doc["sr:match:61301|ft"].actual === 36, "total 36 under 40.5 wins");
  ok(doc["sr:match:61301|h1"].status === "win" && doc["sr:match:61301|h1"].actual === 23, "1st half 23 over 21.5 wins");
  ok(doc["sr:match:61301|tth"].status === "loss" && doc["sr:match:61301|tth"].actual === 27, "home 27 under 24.5 loses");
  ok(doc["sr:match:61301|tta"].status === "push" && doc["sr:match:61301|tta"].actual === 9, "away 9 on a 9 line is a push");
  ok(doc["sr:match:61301|hcp"].status === "win" && doc["sr:match:61301|hcp"].actual === 18, "home -3.5 (margin over 3.5) wins by 18");
}

/* 4. tuner (pure) */
const mk = (i, edge, win, opt) => Object.assign({ id: "sr:match:" + i, mk: "ft", t: now - (200 - i) * 3600e3, line: 74.5, edge, need: 4, thr: 4, base: 4, play: Math.abs(edge) >= 4, use: true, status: win ? "win" : "loss", price: 1.85, lg: "L", lk: "nfl", espnId: "1", hid: "1", mv: "mv-test", at: 0 }, opt || {});
{
  const few = Array.from({ length: 49 }, (_, i) => mk(i, 5, true));
  const r = Lm.tuneOne(few, null, now);
  ok(r.log === null && /waiting 49\/50/.test(r.state.status) && r.state.v === 4, "49 rows: waiting, no change");
}
{ /* edges 3..3.9 (NO PLAY today) win often, edges >= 4 too: lowering to 3.5 should be found and confirmed out of sample */
  const rows = []; for (let i = 0; i < 120; i++) { const e = i % 2 ? 3.6 : 4.6; rows.push(mk(i, e, i % 3 !== 0)); }
  const r = Lm.tuneOne(rows, null, now);
  ok(r.log && r.log.action === "lowered" && r.state.v === 3.5 && r.state.prev === 4, "winning NO PLAY rows just under the threshold lower it by 0.5: " + JSON.stringify(r.log));
  ok(r.state.noPlays === 60 && r.state.n === 120, "NO PLAY rows count toward the 50-row requirement");
  ok(Math.abs(r.state.v - 4) <= 0.5, "never more than ±0.5 per change");
}
{ /* rows under the threshold lose: nothing changes (no lowering), and edges above win: no raise either */
  const rows = []; for (let i = 0; i < 120; i++) { const e = i % 2 ? 3.6 : 4.6; rows.push(mk(i, e, e > 4 ? i % 4 !== 0 : i % 4 === 0)); }
  const r = Lm.tuneOne(rows, null, now);
  ok(r.log === null && r.state.v === 4, "losing NO PLAY rows keep the threshold: " + r.state.status);
}
{ /* train says lower, newest 30 % says no: kept */
  const rows = []; for (let i = 0; i < 120; i++) { const e = i % 2 ? 3.6 : 4.6; rows.push(mk(i, e, e > 4 ? true : i < 84)); }
  const r = Lm.tuneOne(rows, null, now);
  ok(r.log === null && r.state.v === 4 && /newest 30%/.test(r.state.status), "a change that fails out of sample is not made: " + r.state.status);
}
{ /* rollback: after lowering to 3.5 the next batch loses at 3.6 edges */
  const changedAt = now - 100.5 * 3600e3, rows = [];
  for (let i = 0; i < 150; i++) rows.push(mk(i, i % 2 ? 3.6 : 4.6, i < 150 - 50 ? true : (i % 2 ? false : i % 4 === 0)));
  const r = Lm.tuneOne(rows, { v: 3.5, prev: 4, changedAt }, now);
  ok(r.log && r.log.action === "rollback" && r.state.v === 4, "a change whose next batch loses money and does worse is rolled back: " + JSON.stringify(r.log));
}
{ /* sane range: never below max(0.5, half the page's base) */
  const rows = []; for (let i = 0; i < 120; i++) rows.push(mk(i, 2.1, true, { thr: 2.2, need: 2.2, base: 2.2 }));
  const r = Lm.tuneOne(rows, { v: 1.2 }, now);
  ok(r.state.v >= 1.1, "stays within the page's sane range: " + r.state.v);
}

/* 5. nightly pass end to end: change log served, versions, 120-day deletion */
{
  const env2 = { TT_BUCKET: memBucket() };
  const rows = {}; for (let i = 0; i < 120; i++) { const r = mk(i, i % 2 ? 3.6 : 4.6, i % 3 !== 0, { lg: "USA - NFL", mv: "mv-test", at: now - (200 - i) * 3600e3 }); rows[r.id + "|ft"] = r; }
  const d = new Date(now - 86400e3).toISOString().slice(0, 10);
  env2.TT_BUCKET.m.set("af/v1/learn/" + d + ".json", { etag: "a", body: JSON.stringify({ rows }) });
  env2.TT_BUCKET.m.set("af/v1/learn/2026-01-01.json", { etag: "b", body: JSON.stringify({ rows: {} }) });
  const res = await Lm.tuneThresholds(env2, now);
  ok(res.changes === 1 && res.deleted === 1 && !env2.TT_BUCKET.m.has("af/v1/learn/2026-01-01.json"), "nightly pass: one change, rows older than 120 days deleted: " + JSON.stringify(res));
  const g = await Lm.thresholdsGet(env2);
  ok(g.ok && g.modelVersion === "mv-test" && g.dataVersion === "any" && g.thresholds.leagues["USA - NFL"]["225"].v === 3.5, "GET thresholds: page-shaped value " + JSON.stringify(g.thresholds));
  ok(g.changelog.length === 1 && g.changelog[0].action === "lowered" && g.changelog[0].market === "225" && /NO PLAY/.test(g.changelog[0].reason), "change log entry with the reason");
  ok(g.counts["USA - NFL"]["225"].noPlays === 60, "counts show NO PLAY rows");
}

console.log(`learn: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
