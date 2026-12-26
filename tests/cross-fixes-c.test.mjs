/* Cross-engine fixes, basketball audit issues 101-150 (American football). Made-up data only. */
/* Phase 5 locked notes guarded by this file (audit issue 193): LOCKED NOTE #188, LOCKED NOTE #189, LOCKED NOTE #190, LOCKED NOTE #191, LOCKED NOTE #192, LOCKED NOTE #193, LOCKED NOTE #194, LOCKED NOTE #195, LOCKED NOTE #196, LOCKED NOTE #197, LOCKED NOTE #198, LOCKED NOTE #199, LOCKED NOTE #200, LOCKED NOTE #201, LOCKED NOTE #202, LOCKED NOTE #203, LOCKED NOTE #204, LOCKED NOTE #205, LOCKED NOTE #206 — the checks below named by audit issue are their behaviour tests. */
import fs from "node:fs"; import vm from "node:vm";
import { cleanLearnRow } from "../worker/learn.js";
import { evaluateLeagues } from "../worker/league-trust.js";
import { MARKET_IDS } from "../worker/settle.js";
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 400))); } };
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const cut = (name) => { const i = html.indexOf("function " + name); let d = 0; const j = html.indexOf("{", i); for (let k = j; k < html.length; k++) { if (html[k] === "{") d++; if (html[k] === "}" && --d === 0) return html.slice(i, k + 1); } throw name; };
const load = (f) => { const s = { console, setTimeout, clearTimeout }; s.window = s; s.globalThis = s; vm.createContext(s); vm.runInContext(fs.readFileSync(new URL("../" + f, import.meta.url), "utf8"), s); return s; };

/* 103: non-numeric candidates are not coerced into lines */
let s = load("shared/line-watch.js");
ok("103 line-watch rejects boolean/array/blank", s.LineWatch.judge({ side: "over", first: true, now: 44.5, step: 1 }) === null && s.LineWatch.judge({ side: "over", first: [44.5], now: 44.5, step: 1 }) === null && s.LineWatch.judge({ side: "over", first: " ", now: 44.5, step: 1 }) === null);
ok("103 line-watch keeps numbers and numeric strings", s.LineWatch.judge({ side: "over", first: "44.5", now: 44.5, step: 1 }).first === 44.5);
s = load("shared/edge-lab.js");
s.EdgeLab.pure.use({ engine: "american-football", picks: () => [], market: (p) => p.marketKey, score: () => "", dq: () => null });
ok("103 edge-lab clv rejects boolean line", s.EdgeLab.pure.clv({ line: true, openLine: 44.5, side: "over" }) === null && s.EdgeLab.pure.clv({ line: 44.5, openLine: 45.5, side: "over" }) === -1);
const now = Date.now();
ok("103/130/131 learner rejects boolean line, missing home id, uppercase market", cleanLearnRow({ id: "sr:match:1", mk: "ft", t: now + 36e5, line: true, edge: 1, need: 1, thr: 1, base: 1, lk: "nfl", espnId: "1", hid: "2", at: now }, now) === null && cleanLearnRow({ id: "sr:match:1", mk: "ft", t: now + 36e5, line: 44.5, edge: 1, need: 1, thr: 1, base: 1, lk: "nfl", espnId: "1", hid: "", at: now }, now) === null && cleanLearnRow({ id: "sr:match:1", mk: "FT", t: now + 36e5, line: 44.5, edge: 1, need: 1, thr: 1, base: 1, lk: "nfl", espnId: "1", hid: "2", at: now }, now) === null);

/* 105: H2H edits change the stats signature; history edits hide shown picks */
const els = {}; ["aFTScored", "aFTAllowed", "a1HScored", "a1HAllowed", "bFTScored", "bFTAllowed", "b1HScored", "b1HAllowed", "aFTH2H", "bFTH2H", "a1HH2H", "b1HH2H"].forEach((id) => els[id] = { value: "1" });
let ctx = { document: { getElementById: (id) => els[id] }, console }; vm.createContext(ctx);
vm.runInContext("const PLAYER_FIELDS=['FTScored','FTAllowed','1HScored','1HAllowed']; const AF_H2H_IDS=['aFTH2H','bFTH2H','a1HH2H','b1HH2H'];" + cut("statsSig") + ";this.f=statsSig;", ctx);
const sig0 = ctx.f(); els.aFTH2H.value = "99";
ok("105 H2H edit changes statsSig", ctx.f() !== sig0);
ok("105 history inputs invalidate shown picks", /addEventListener\("input", afHistoryEdited\)/.test(html) && /function afHistoryEdited/.test(html));

/* 106/110/115/118: exit flush, wipe relabel, IDB retry, wake generation are wired */
ok("106 deletion queue flushes on exit with keepalive", /pagehide", \(\) => \{ if \(afDelOut\(\)\.length\) afSendDeleted/.test(html) && /keepalive: true/.test(html));
ok("110 wipe relabels H2H placeholders", /function clearInputs\(\) \{[\s\S]{0,1400}relabel\(\);/.test(html));
ok("115 failed IDB save is dirty and retried; hide flushes dirty", /_idbDirty = true; if \(_lsFailed\)/.test(html) && /_idbT \|\| _idbDirty/.test(html));
ok("118 wake lock has generation + in-flight promise", /_wakeGen\+\+/.test(html) && /if \(_wakeP && _wakeP\.gen === _wakeGen\) return _wakeP;/.test(html));

/* 113/114: mode switch clears identity and in-flight games retry under the new tag */
ok("113 predictOne retries when the mode tag changes mid-run", /async function predictOne\(g, ready\) \{[\s\S]{0,300}engineRule\.tag\(\) === tag/.test(html));
ctx = { console, hasStarted: () => false }; vm.createContext(ctx);
vm.runInContext(cut("apWaitAgain") + ";this.f=apWaitAgain;", ctx);
const g = { status: "play", best: {}, alts: [1], src: "tracked", pub: 5, svAt: 6, sig: {}, nPlays: 2, marketResults: [1] };
ctx.f(g);
ok("114 apWaitAgain clears shadow identity", g.status === "pending" && g.src === "" && g.pub === undefined && g.svAt === undefined && g.sig === undefined && g.nPlays === undefined && g.best === null);

/* 117: a booking with every leg dropped is an error, not a code */
ok("117 bookSafe refuses zero legs", /if \(!r\.legs\.length\) throw new Error\("SportyBet left out every game/.test(html));

/* 119: saved prediction found under any id form */
ok("119 saved rows try sr and bare id forms", /ids\.push\("sr:match:" \+ s\)/.test(html) && /ids\.map\(\(id\) => m\[id \+ "\|" \+ mk\]\)/.test(html));

/* 120/121: booking/random loaders sanitise and cap */
ctx = { console, BK_MAX: 60, root: { localStorage: { getItem: (k) => k === "BK" ? JSON.stringify({ codes: [{ code: "A", batch: "__proto__", legs: "abc", out: [1, "x"], moved: null }, null, { code: 5 }] }) : JSON.stringify({ used: { a: "yes", b: Date.now(), c: Date.now() - 9 * 864e5 }, codes: [null, { code: "R", legs: "xy" }] }) } }, BK_KEY: "BK", RND_KEY: "RND" };
vm.createContext(ctx);
vm.runInContext("var BK={codes:[]}, RND={used:{},codes:[],splitN:8,randN:8};" + cut("bkClean") + cut("bkLoad") + cut("rndLoad") + ";bkLoad();rndLoad();this.BK=BK;this.RND=RND;", ctx);
ok("120 bkLoad sanitises legs/out/batch", ctx.BK.codes.length === 1 && ctx.BK.codes[0].legs.length === 0 && ctx.BK.codes[0].out.join() === "x" && ctx.BK.codes[0].batch === "__proto__", ctx.BK);
ok("120 rndLoad drops non-timestamp/old used and bad codes", Object.keys(ctx.RND.used).join() === "b" && ctx.RND.codes.length === 1 && ctx.RND.codes[0].legs.length === 0, ctx.RND);
ok("121 random history capped after push", /RND\.codes\.push\([\s\S]{0,200}RND\.codes\.length > BK_MAX/.test(html));
ok("120 booking batches use a null-prototype index", /idx = Object\.create\(null\)/.test(html));

/* 133/139/141: backup damage, prototype groups, fingerprint fields */
s = load("shared/edge-lab.js");
s.EdgeLab.pure.use({ engine: "american-football", picks: () => [{ signature: "a|ft", resultStatus: "win", line: 44.5, side: "OVER" }], market: (p) => p.marketKey, score: () => "", dq: () => null });
let threw = false; try { s.EdgeLab.pure.read(JSON.stringify({ kind: "thebetceo-tracker-backup", engine: "american-football", picks: [{ signature: "a|ft", marketKey: "ft", eventDate: 1e13, resultStatus: "win" }, null] })); } catch (e) { threw = /damaged/.test(e.message); }
ok("133 backup with a non-object entry is refused whole", threw);
const code1 = s.EdgeLab.pure.print().code;
s.EdgeLab.pure.use({ engine: "american-football", picks: () => [{ signature: "a|ft", resultStatus: "win", line: 99, side: "UNDER" }], market: (p) => p.marketKey, score: () => "", dq: () => null });
ok("141 fingerprint sees line/side changes", s.EdgeLab.pure.print().code !== code1);
ok("139 edge-lab groups use a null-prototype map", /function groups\(list, key\) \{ var m = Object\.create\(null\);/.test(fs.readFileSync(new URL("../shared/edge-lab.js", import.meta.url), "utf8")));

/* 134: deleted large-storage values carry a tombstone in the note */
const pr = fs.readFileSync(new URL("../shared/phone-room.js", import.meta.url), "utf8");
ok("134 phone-room tombstones deleted keys and never restores them", /note\.d\[k\] = Math\.max\(Date\.now\(\)/.test(pr) && /if \(\(note\.d\[k\] \|\| NO_COPY\.test\(k\) && !has\.call\(note\.k, k\)\) && !has\.call\(over, k\)\) \{ todo\[k\] = 1; return; \}/.test(pr));

/* 142: handicap line sanity bound already present */
ctx = { console, NaNv: NaN, AF_MARKETS: { hcp: { label: "Handicap" } }, AF_CONFIG: { lineRange: { hcp: [-45, 45] } }, isFiniteVal: (v) => typeof v === "number" && isFinite(v), afIsQuarterLine: () => false, noPlay: (m, l, p, r) => ({ pick: "NO PLAY", reason: r }) };
vm.createContext(ctx); vm.runInContext(cut("evaluate") + ";this.f=evaluate;", ctx);
ok("142 impossible handicap lines are NO PLAY", ctx.f("hcp", {}, null, 55.5, {}).pick === "NO PLAY" && ctx.f("hcp", {}, null, 999.5, {}).pick === "NO PLAY");

/* 144/147: prototype keys are not markets/leagues and cannot pollute */
ok("144/147 worker MARKET_IDS has no prototype members", MARKET_IDS.constructor === undefined && MARKET_IDS.__proto__ === undefined && MARKET_IDS.ft === "225");
ok("144/147 page market/league maps are null-prototype", /const AF_MARKETS = Object\.assign\(Object\.create\(null\)/.test(html) && /const AF_LEAGUES = Object\.create\(null\)/.test(html) && /AUTO_MARKET_ID = Object\.freeze\(Object\.assign\(Object\.create\(null\)/.test(html));
const rows = []; for (let i = 0; i < 25; i++) rows.push({ lg: "__proto__", play: true, win: i % 2 === 0, t: now - i * 36e5, be: 0.55 });
const trust = evaluateLeagues(rows, null, now);
ok("147 league named __proto__ is judged, not lost", !!(trust.leagues && trust.leagues["__proto__"]) && Object.prototype.polluted === undefined, trust.counts);

/* 108: a SportyBet event with no readable start time, or a start far from the fixture, is not verified on team names alone */
ctx = { console, NaNv: NaN }; vm.createContext(ctx);
vm.runInContext(cut("afTimestampMs") + cut("afSportyPrematchStatus") + ";this.f=afSportyPrematchStatus;", ctx);
const fix108 = Date.now() + 864e5;
ok("108 missing/invalid event start is refused", ctx.f({ status: 0 }, fix108).ok === false && ctx.f({ status: 0, estimateStartTime: "soon" }, fix108).ok === false && ctx.f({ status: 0, estimateStartTime: 0 }, fix108).ok === false);
ok("108 event start far from the fixture is refused", ctx.f({ status: 0, estimateStartTime: fix108 + 30 * 864e5 }, fix108).ok === false && ctx.f({ status: 0, estimateStartTime: fix108 - 3 * 36e5 }, fix108).ok === false);
ok("108 matching future start is accepted, past start is started", ctx.f({ status: 0, estimateStartTime: fix108 }, fix108).ok === true && ctx.f({ status: 0, estimateStartTime: Date.now() - 36e5 }, Date.now() - 36e5).started === true);

console.log((fail ? "FAIL" : "PASS") + " cross-fixes-c: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
