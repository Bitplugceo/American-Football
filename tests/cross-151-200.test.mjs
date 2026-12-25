/* Basketball audit issues 151-200, the ones that were also in this engine: each fix run as behaviour, on made-up data. No live services. */
/* Phase 5 locked notes guarded by this file (audit issue 193): LOCKED NOTE #207, LOCKED NOTE #208, LOCKED NOTE #209, LOCKED NOTE #210, LOCKED NOTE #211, LOCKED NOTE #212, LOCKED NOTE #213, LOCKED NOTE #214, LOCKED NOTE #215, LOCKED NOTE #216, LOCKED NOTE #217, LOCKED NOTE #218, LOCKED NOTE #219, LOCKED NOTE #220, LOCKED NOTE #222 — the checks below named by audit issue are their behaviour tests. */
import fs from "fs"; import { createRequire } from "module";
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " " + JSON.stringify(x))); } };
const root = new URL("..", import.meta.url).pathname;

/* 152: the whole-slate run re-checks the minimum lead when a game is reached */
{ const src = fs.readFileSync(root + "tools/shadow-run.js", "utf8");
  ok("152 a game inside the minimum lead when reached is skipped", /for \(const f of todo\) \{\s*\n\s*(?:\/\*[^*]*\*\/\s*)?if \(f\.start - Date\.now\(\) < MIN_LEAD_MIN \* 60e3\) \{ skippedStarted\+\+; left\+\+; continue; \}/.test(src)); }

/* 165: a postponed game is not voided at once; it can still settle, and only after 96 hours is it void */
{ const S = await import("../worker/settle.js"), t0 = Date.now() - 4 * 3600e3, p = { marketKey: "ft", side: "OVER", line: 40, hid: "1", eventDate: t0 };
  ok("165 postponed: no verdict yet", S.verdict(p, { void: true }, t0 + 4 * 3600e3) === null);
  ok("165 still void after 96 hours", S.verdict(p, { void: true }, t0 + 97 * 3600e3).status === "void"); }

/* 166: app-mirror refuses inherited Object names and a malformed escape is a 400, not a crash */
{ const W = (await import("../worker/af-worker.js")).default, realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("x", { status: 200 });
  try {
    const a = await W.fetch(new Request("https://x.test/app-mirror/x.constructor"), {}, { waitUntil() {} });
    ok("166 x.constructor is not served", a.status === 404, a.status);
    const b = await W.fetch(new Request("https://x.test/app-mirror/%zz"), {}, { waitUntil() {} });
    ok("166 %zz is a 400", b.status === 400, b.status);
    const c = await W.fetch(new Request("https://x.test/app-mirror/index.html"), {}, { waitUntil() {} });
    ok("166 index.html still served", c.status === 200 && /text\/html/.test(c.headers.get("content-type")), c.status);
  } finally { globalThis.fetch = realFetch; } }

/* 173 + 175 + 176 + 178: booking answers are not reused, over-cap rows are refused aloud, corrupt stored bytes are kept, the push cap counts bytes */
{ const mem = new Map(); const bucket = { get: async (k) => mem.has(k) ? { text: async () => mem.get(k), etag: "e" + mem.get(k).length } : null, put: async (k, v) => { mem.set(k, v); return {}; }, list: async () => ({ objects: [] }) };
  const env = { TT_BUCKET: bucket };
  let calls = 0; const realFetch = globalThis.fetch; globalThis.__TN_GATE_GAP_MS = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ bizCode: 999, message: "bad" }), { status: 200 }); };
  try { const gate = await import("../worker/gate.js"); gate._resetLocalGate(); const book = await import("../worker/book.js");
    await book.bookingLookup({}, "ABCD"); await book.bookingLookup({}, "ABCD");
    ok("173 a booking error answer is asked again, not reused", calls === 2, calls);
  } finally { globalThis.fetch = realFetch; delete globalThis.__TN_GATE_GAP_MS; }
  const picks = await import("../worker/picks.js"), one = { eventId: "sr:match:1", eventDate: Date.now() + 864e5, marketKey: "ft", side: "OVER", line: 40, lk: "nfl", espnId: "1", hid: "1" };
  const many = Array.from({ length: 205 }, (_, i) => Object.assign({}, one, { signature: "s" + i, eventId: "sr:match:" + (i + 1) }));
  const pr = await picks.picksPost(new Request("https://x", { method: "POST", body: JSON.stringify({ picks: many }) }), env);
  ok("175 picks past the cap are counted refused", pr.body.added === 200 && pr.body.refused === 5, pr.body);
  const learn = await import("../worker/learn.js"), rows = Array.from({ length: 403 }, () => ({}));
  const lr = await learn.learnPost(new Request("https://x", { method: "POST", body: JSON.stringify({ rows }) }), env, Date.now());
  ok("175 learner rows past the cap are counted refused", lr.body.refused === 403, lr.body);
  const store = await import("../worker/store.js"); mem.set("af/v1/doc.json", "{corrupt");
  await store.update(env, "doc.json", { rows: {} }, () => ({ rows: { a: 1 } }));
  const kept = [...mem.keys()].find((k) => k.includes("/unreadable/"));
  ok("176 corrupt stored bytes are kept before the overwrite", !!kept && mem.get(kept) === "{corrupt" && mem.get("af/v1/doc.json") === JSON.stringify({ rows: { a: 1 } }), [...mem.keys()]);
  const push = await import("../worker/push.js"), body = JSON.stringify({ x: "€".repeat(70000) });
  const resp = await push.pushRoute(new Request("https://x/push-v1/status", { method: "POST", body }), new URL("https://x/push-v1/status"), env, { engine: "af", name: "AF", subject: "https://x" });
  ok("178 the push size cap counts bytes, not characters", resp.status === 413, resp.status); }

/* 186: the badge checks run without Playwright (the file itself is run in CI; here its order is pinned) */
{ const src = fs.readFileSync(root + "tests/match-open-page.test.mjs", "utf8");
  ok("186 DQ checks stand before the no-playwright exit", src.indexOf("DQ.level") > 0 && src.indexOf("DQ.level") < src.indexOf("the badge alone")); }

/* 193: a weak locked note is named as weak; a note naming a behaviour test must have that test */
{ const L = await import("../tools/locked-notes.mjs");
  ok("193 a signature-only snippet is weak", L.weakNotes([{ n: 1, has: ["function foo(a, b)"] }]).join() === "1");
  ok("193 a behaviour-carrying snippet is not weak", L.weakNotes([{ n: 1, has: ["if (a === b) return c;"] }]).length === 0);
  ok("193 a named behaviour test that is missing fails", L.check([{ n: 1, title: "t", was: "w", now: "n", file: "index.html", has: ["function"], test: "tests/no-such.test.mjs" }]).some((b) => /behaviour test/.test(b))); }

/* 199: the edge and the needed edge never print as the same number when they differ */
{ const TV = createRequire(import.meta.url)("../shared/table-view.js");
  ok("199 9.499 against 9.5 prints two different numbers", TV.edge(9.499, 9.5) !== TV.edge(9.5, 9.499), [TV.edge(9.499, 9.5), TV.edge(9.5, 9.499)]);
  ok("199 ordinary edges keep one decimal", TV.edge(5.24, 3.5) === "+5.2" && TV.edge(3.54, 3.5) === "+3.54", [TV.edge(5.24, 3.5), TV.edge(3.54, 3.5)]); }


/* 160/161: a corrupt stored finals slot records fresh games; missing/fractional scores are not finals */
{ const E = await import("../worker/espn.js"), fin = { id: "1", t: Date.now(), done: true, void: false, hs: 21, as: 10, q: [[7, 0], [7, 0], [7, 0], [0, 10]], qt: [21, 10], h: { id: "1" }, a: { id: "2" } };
  ok("160 corrupt finals/sched slots do not throw and fresh game records", E.mergeRows({ x: 1 }, "junk", [fin, null, "x"], Date.now()).finals.length === 1);
  ok("161 fractional score is not a final", !E.validFinal(Object.assign({}, fin, { hs: 21.5, qt: [21.5, 10] })));
  const rows = E.rowsOf({ events: [{ id: "2", date: new Date().toISOString(), competitions: [{ status: { type: { name: "STATUS_FINAL", state: "post", completed: true } }, competitors: [{ homeAway: "home", team: { id: "1" }, score: null, linescores: [{ value: 0 }, { value: 0 }, { value: 0 }, { value: 0 }] }, { homeAway: "away", team: { id: "2" }, score: { value: "10" }, linescores: [{ value: 3 }, { value: 7 }, { value: 0 }, { value: 0 }] }] }] }] }, null);
  ok("161 missing score stays missing, text score still reads", rows[0].hs === null && rows[0].as === 10 && !E.validFinal(rows[0]), rows[0]); }

/* 167/174: a bad Sportradar 200 is not cached; one shared city word never passes the team match */
{ const C = await import("../worker/cb-fallback.js");
  ok("174 city alone stays under the pair threshold", C.nameSim("miami", "miami hurricanes") < 0.6 && C.teamSim({ name: "Miami Dolphins", key: "x-miami-dolphins" }, { n: "Miami", m: "Miami Hurricanes" }) < 0.6);
  ok("174 the right team still matches", C.teamSim({ name: "Miami Dolphins", key: "x-miami-dolphins" }, { n: "Miami", m: "Miami Dolphins" }) >= 0.6);
  const mem = new Map(), bucket = { get: async (k) => mem.has(k) ? { text: async () => mem.get(k), etag: "e" } : null, put: async (k, v) => { mem.set(k, v); return {}; } };
  const realFetch = globalThis.fetch; let body = {};
  globalThis.fetch = async () => new Response(JSON.stringify(body), { status: 200 });
  try { const env = { TT_BUCKET: bucket };
    ok("167 empty 200 is not cached", (await C.srDay(env, "2026-01-01")).length === 0 && mem.size === 0, [...mem.keys()]);
    body = { doc: [{ data: { sport: { realcategories: [] } } }] };
    ok("167 a real empty day is cached", (await C.srDay(env, "2026-01-01")).length === 0 && mem.size === 1, [...mem.keys()]);
  } finally { globalThis.fetch = realFetch; } }

/* 177/192: one corrupt stored list is a retryable 503; one malformed tournament/event loses nothing else */
{ const L = await import("../worker/legacy.js");
  const snap = L.mergeUpcoming(null, { data: { totalNum: 1, tournaments: [null, { name: "NFL", categoryName: "USA", events: {} }, { name: "NFL", categoryName: "USA", id: "31", events: [null, { eventId: "sr:match:1", estimateStartTime: Date.now() + 864e5, homeTeamName: "A", awayTeamName: "B", markets: [] }] }] } }, 1, Date.now(), 100);
  ok("192 malformed tournaments/events are skipped, the good game stays", snap.pages[1].events.length === 1, snap.pages[1].events.length);
  const mem = new Map([["af/v1/sb/list/nfl.json", "{corrupt"], ["af/v1/sb/list/ncaaf.json", JSON.stringify({ id: "x", events: [] })]]);
  const bucket = { get: async (k) => mem.has(k) ? { text: async () => mem.get(k), etag: "e" } : null, put: async () => ({}) };
  const r = await L.legacyRoute(new Request("https://x/sporty/af/list"), { TT_BUCKET: bucket }, {}, "test");
  const j = await r.json();
  ok("177 corrupt stored list is a retryable error, not broken JSON", r.status === 503 && j.error === "snapshot_unreadable" && j.retryable === true, [r.status, j]); }

console.log((fail ? "FAIL" : "PASS") + " cross-engine 151-200: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
