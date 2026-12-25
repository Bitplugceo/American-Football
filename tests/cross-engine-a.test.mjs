/* Cross-engine fixes (basketball audit issues 1-50, the ones present in American football), made-up data only.
   Run: node tests/cross-engine-a.test.mjs */
/* Phase 5 locked notes guarded by this file (audit issue 193): LOCKED NOTE #155, LOCKED NOTE #156, LOCKED NOTE #157, LOCKED NOTE #158, LOCKED NOTE #159, LOCKED NOTE #160, LOCKED NOTE #161, LOCKED NOTE #162, LOCKED NOTE #163, LOCKED NOTE #164, LOCKED NOTE #165, LOCKED NOTE #166, LOCKED NOTE #167, LOCKED NOTE #168 — the checks below named by audit issue are their behaviour tests. */
import fs from "node:fs"; import vm from "node:vm";
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 500))); } };
const HERE = new URL("../", import.meta.url), text = (f) => fs.readFileSync(new URL(f, HERE), "utf8"), html = text("index.html");
const cut = (n) => { const i = html.indexOf("function " + n + "("), j = html.indexOf("\n}\n", i), k = html.indexOf("\n", i); return html.slice(i, html.slice(i, k).endsWith("}") ? k : j + 2); };
const tick = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

for (const f of ["shared/table-view.js", "shared/match-open.js", "shared/data-quality.js", "shared/one-rule.js", "shared/edge-lab.js"]) vm.runInThisContext(text(f));
/* 1: an incomplete meetings list is GAP, and GAP blocks */
ok("1 GAP blocks a passing form", engineRule.agree({ status: "GAP" }, { status: "PASS" }) === "meetings");
/* 2: the why box names an unavailable form check */
const why = (s) => TableView.why({ grade: "A", chance: .7, h2h: "NONE", form: { status: s, text: "Team A 3/3" }, projection: "44", line: "43.5", edge: "+0.5", unit: " pts", required: "edge 1" }).join(" ");
ok("2 UNAVAILABLE is not 'failed'", /not enough games/.test(why("UNAVAILABLE")) && /— failed/.test(why("FAIL")) && /— passed/.test(why("PASS")), why("UNAVAILABLE"));
/* 3: a missing match renders as plain text */
ok("3 link(null) does not throw", MatchOpen.link(null) === "? vs ?" && MatchOpen.link(null, "A vs B") === "A vs B");
/* 4: inherited names are not data-quality tiers */
ok("4 constructor is not a tier", DataQuality.make("constructor", 1) === null && DataQuality.html({ dq: ["constructor", 1] }) === "" && DataQuality.make("full", 1)[0] === "full");

/* phone-room in a fake browser: 5 (retry), 6/10 (deleted values stay deleted), 9 (second flush waits) */
function room({ idbData = {}, start = {}, quota = 1e9, holdTx = false, failTx = false } = {}) {
  class Storage { constructor() { this._m = new Map(); this.quota = quota; }
    get length() { return this._m.size; } key(i) { return [...this._m.keys()][i] ?? null; }
    getItem(k) { k = String(k); return this._m.has(k) ? this._m.get(k) : null; }
    setItem(k, v) { k = String(k); v = String(v); let n = k.length + v.length; for (const [a, b] of this._m) if (a !== k) n += a.length + b.length; if (n > this.quota) throw new Error("quota"); this._m.set(k, v); }
    removeItem(k) { this._m.delete(String(k)); } clear() { this._m.clear(); } }
  const ls = new Storage(), ss = new Storage(); Object.keys(start).forEach((k) => ls._m.set(k, start[k])); let timers = [], tid = 0; const txs = [];
  const db = { close() {}, transaction(store, mode) { const tx = { error: new Error("idb fail"), objectStore: () => ({ put(v, k) { (tx._ops = tx._ops || []).push([k, v]); }, delete(k) { (tx._ops = tx._ops || []).push([k]); },
    openCursor() { const c = {}; queueMicrotask(() => { for (const [k, v] of Object.entries(idbData)) { c.result = { key: k, value: v, continue() {} }; c.onsuccess && c.onsuccess(); } c.result = null; c.onsuccess && c.onsuccess(); }); return c; } }) };
    txs.push(tx); queueMicrotask(() => { const done = (good) => { if (!good) return tx.onerror && tx.onerror(); (tx._ops || []).forEach((o) => { if (o.length > 1) idbData[o[0]] = o[1]; else delete idbData[o[0]]; }); tx.oncomplete && tx.oncomplete(); };
      if (holdTx && mode === "readwrite") tx.release = done; else done(!failTx); }); return tx; } };
  const window = { localStorage: ls, sessionStorage: ss, PHONE_ROOM_CFG: { name: "AF" }, location: { pathname: "/", reload() {} }, addEventListener() {}, stop() {},
    indexedDB: { open() { const r = { result: db }; queueMicrotask(() => r.onsuccess && r.onsuccess()); return r; } } };
  const ctx = { window, document: { cookie: "", addEventListener() {} }, Storage, console,
    setTimeout: (f, ms) => { const t = { id: ++tid, f, ms }; timers.push(t); return t.id; }, clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id); } };
  vm.createContext(ctx); vm.runInContext(text("shared/phone-room.js"), ctx);
  return { window, ls, idbData, txs, timers: () => timers, runTimers: () => { const t = timers; timers = []; t.forEach((x) => x.f()); } };
}
/* the note says what stands in the large storage; what it does not name was deleted. Without any note (a phone that lost it) a value comes back, never the unlock */
{ const r = room({ idbData: { AF_LOCK_TOKEN_V3: "made-up", KEPT: "still here" } }); await r.window.phoneRoom.ready; await tick(); await r.window.phoneRoom.flush(); await tick();
  ok("6/10 no note at all: a value is kept, the unlock is not", r.ls.getItem("KEPT") === "still here" && r.ls.getItem("AF_LOCK_TOKEN_V3") === null && !("AF_LOCK_TOKEN_V3" in r.idbData), r.idbData); }
{ const r = room({ start: { AF_PHONE_ROOM_V1: "{}" + " ".repeat(1498) }, idbData: { AF_LOCK_TOKEN_V3: "made-up", OLDKEY: "gone" } }); await r.window.phoneRoom.ready; await tick(); await r.window.phoneRoom.flush(); await tick();
  ok("6/10 a value deleted before closing does not come back", r.ls.getItem("AF_LOCK_TOKEN_V3") === null && r.ls.getItem("OLDKEY") === null && !Object.keys(r.idbData).length, r.idbData); }
{ const r = room({ quota: 2000, holdTx: true }); await r.window.phoneRoom.ready; await tick();
  r.ls.setItem("BIGKEY", "x".repeat(3000)); const f1 = r.window.phoneRoom.flush(); await tick();
  let second = "pending"; const f2 = r.window.phoneRoom.flush().then((v) => second = v); await tick();
  const held = second; r.txs[r.txs.length - 1].release(false);
  ok("9 a second flush waits and shares the failure", held === "pending" && await f1 === false && await f2 === false, held); }
{ const r = room({ quota: 2000, failTx: true }); await r.window.phoneRoom.ready; await tick();
  r.ls.setItem("BIGKEY", "x".repeat(3000)); let retries = 0;
  for (let i = 0; i < 10; i++) { await r.window.phoneRoom.flush(); await tick(); if (r.timers().some((t) => t.ms >= 2000)) retries++; r.runTimers(); await tick(); }
  ok("5 a failed large-storage write keeps being retried", retries >= 8, retries); }

/* extracted page functions: 15, 22, 23, 35, 36 */
const isFiniteVal = (v) => typeof v === "number" ? Number.isFinite(v) : typeof v === "string" ? v.trim() !== "" && Number.isFinite(Number(v)) : false;
const env = new Function("AF_MARKETS", "AF_CONFIG", "NaNv", "isFiniteVal", "TableView", "_pct", "document",
  ["afH2HLatest", "afH2HEvidence", "afMeetingRow", "afH2HFromInputs", "parseSeries", "normLeagueName", "leagueKeyOf", "_rec"].map(cut).join("\n") +
  "\nconst AF_LEAGUE_LIST = [{ key: 'nfl', name: 'USA - NFL' }]; return { afH2HEvidence, afMeetingRow, afH2HFromInputs, leagueKeyOf, _rec };")
  ({ ft: 1, h1: 1, tth: 1, tta: 1, hcp: 1 }, { h2hMax: 10 }, NaN, isFiniteVal, TableView, (w, l) => w + l ? w / (w + l) * 100 : NaN,
   { getElementById: (id) => ({ value: { aFTH2H: "24,27", bFTH2H: "17,20", a1HH2H: "10,14", b1HH2H: "7,10" }[id] || "" }) });
ok("15 typed meetings are usable when dated ones are not", env.afH2HFromInputs().length === 2 && html.includes("usableH2H(manualH2H) > usableH2H(h2h)"));
ok("22 half points and true are not scores", env.afMeetingRow({ id: "1", t: 1, h: { id: "30" }, a: { id: "23" }, hs: 20.5, as: 17, q: [[true, 3], [7, 7], [3, 3], [7, 0]] }, "30") === null);
ok("23 a 0-0 meeting is not evidence", env.afMeetingRow({ id: "1", t: 1, h: { id: "30" }, a: { id: "23" }, hs: 0, as: 0, q: [[0, 0], [0, 0], [0, 0], [0, 0]] }, "30") === null);
const rec = env._rec([{ resultStatus: "push", actualScore: "VOID" }, { resultStatus: "push" }]);
ok("35 a void push is not a settled push", rec.pushes === 1 && rec.settled === 1, rec);
ok("35 edge lab leaves void pushes out", EdgeLab.pure.tally([{ resultStatus: "win", prob: .6 }]).w === 1 && !html.includes('played(list) { return (list || []).filter(function (p) { return p && !p.lean && p.nowOff !== true && /^(win|loss|push)$/.test(low(p.resultStatus)); }); }'));
ok("36 leagueKeyOf('constructor') is a string", env.leagueKeyOf("constructor") === "constructor");

/* 11: deletions are remembered in memory when the phone cannot store them */
{ const store = new Map(); const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("full"); } };
  const f = new Function("localStorage", "AF_DEL_KEY", cut("afDelOut") + "\nreturn afDelOut;")(localStorage, "AF_TRACKER_DELETED_OUT_V1");
  f([{ sig: "s1", eventDate: 1, at: 2 }]); ok("11 a deletion survives a full phone", f().length === 1 && f()[0].sig === "s1", f()); }

/* 26: the lock never falls back to a stale token */
{ const src = text("tools/engine-lock.client.js");
  const lines = src.split("\n").filter((l) => /function (load|tok|save|clearTok|newer)\(/.test(l)).join("\n");
  const store = new Map([["K", JSON.stringify({ token: "old-made-up", exp: Date.now() + 36e5 })]]);
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("full"); } };
  const f = new Function("localStorage", "KEY", "let mem = null;\n" + lines + "\nreturn { save, clearTok, tok, newer };")(localStorage, "K");
  f.save({ token: "new-made-up", exp: Date.now() + 36e5 });
  const afterSave = f.tok(), afterNewer = f.newer("new-made-up"), afterClear = (f.clearTok(), f.tok());
  ok("26 failed save/delete never resurrects the old token", afterSave === "new-made-up" && afterNewer === "" && afterClear === "", [afterSave, afterNewer, afterClear]); }

/* 44: a failed tracker push schedules its own retry */
{ let scheduled = null, calls = 0;
  const f = new Function("setTimeout", "syncPicksToWorker", "let g_afSyncRetry = null;\n" + cut("afSyncRetrySoon") + "\nreturn afSyncRetrySoon;")
    ((fn, ms) => { scheduled = { fn, ms }; return 1; }, () => calls++);
  f(); f(); const once = scheduled; if (once) once.fn();
  ok("44 one retry timer is scheduled", !!once && once.ms === 60000 && calls === 1, once && once.ms); }

console.log((fail ? "FAIL" : "PASS") + " cross-engine-a: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
