/* Checks for the fixes made from the owner's list of 2,475 issues ("Audit issue N" in LOCKED-NOTES.md). Made-up data only, nothing is sent anywhere. */
/* LOCKED NOTE #348 (LOCKED #348): issue 548, jobs on GitHub that hang. */
/* LOCKED NOTE #347 (LOCKED #347): issue 543, a key that you delete on GitHub. */
/* LOCKED NOTE #346 (LOCKED #346): issue 542, the tests before a deploy. */
/* LOCKED NOTE #345 (LOCKED #345): issue 541, two pushes shortly after each other. */
/* LOCKED NOTE #344 (LOCKED #344): issue 529, a background run that could choose no match. */
/* LOCKED NOTE #343 (LOCKED #343): issue 528, the picks of the background run. */
/* LOCKED NOTE #342 (LOCKED #342): issue 522, the good last looks in the recorder's report. */
/* LOCKED NOTE #341 (LOCKED #341): issue 517, the two halves of a Cloudbet record. */
/* LOCKED NOTE #340 (LOCKED #340): issue 516, the price in the money check. */
/* LOCKED NOTE #339 (LOCKED #339): issue 478, a league with exactly 55%. */
/* LOCKED NOTE #338 (LOCKED #338): issue 437, an older copy of a pick from a phone that was offline. */
/* LOCKED NOTE #337 (LOCKED #337): issue 436, a deleted pick of a match that was moved over midnight. */
/* LOCKED NOTE #336 (LOCKED #336): issue 429, Military Raid and a phone that thinks it is offline. */
/* LOCKED NOTE #335 (LOCKED #335): issue 428, a second Military Raid while a slow part of the first still runs. */
/* LOCKED NOTE #334 (LOCKED #334): issue 421, the leagues you chose in Results. */
/* LOCKED NOTE #333 (LOCKED #333): issue 418, a result that was called too early. */
/* LOCKED NOTE #332 (LOCKED #332): issue 410, forgetting the predictions, and clearing the slip. */
/* LOCKED NOTE #331 (LOCKED #331): issue 400, the games left out of a split code that failed. */
/* LOCKED NOTE #330 (LOCKED #330): issue 397, booking codes that the phone can not save. */
/* LOCKED NOTE #329 (LOCKED #329): issue 389, another day or other leagues while the ready games are filled in. */
/* LOCKED NOTE #328 (LOCKED #328): issue 383, the league list: search and letters. */
/* LOCKED NOTE #327 (LOCKED #327): issue 370, league records and minimum edges in a page that stays open. */
/* LOCKED NOTE #326 (LOCKED #326): issue 352, a tap on a match while the engine works on another one. */
/* LOCKED NOTE #325 (LOCKED #325): issue 349, the menus of the jobs. */
/* LOCKED NOTE #324 (LOCKED #324): issue 347, a late job that could not be started. */
/* LOCKED NOTE #323 (LOCKED #323): issue 342, the last column in Results. */
/* LOCKED NOTE #322 (LOCKED #322): issue 339, a pick that your grade setting hides. */
/* LOCKED NOTE #321 (LOCKED #321): issue 337, a new prediction that failed. */
/* LOCKED NOTE #320 (LOCKED #320): issue 334, the data quality of a tracked pick. */
/* LOCKED NOTE #319 (LOCKED #319): issue 332, a game saved under two forms of its number. */
/* LOCKED NOTE #318 (LOCKED #318): issue 331, Run pressed while a game loads, and then another game and back. */
/* LOCKED NOTE #317 (LOCKED #317): issue 328, the ratings after the PIN. */
/* LOCKED NOTE #316 (LOCKED #316): issue 315, a pick that goes to a whole line. */
/* LOCKED NOTE #315 (LOCKED #315): issue 314, a slip of games that were all refused before. */
/* LOCKED NOTE #314 (LOCKED #314): issue 311, an empty box "games per code". */
/* LOCKED NOTE #313 (LOCKED #313): issue 310, a tap on Split or Shuffle while a booking runs. */
/* LOCKED NOTE #312 (LOCKED #312): issue 309, the time range of a split code. */
/* LOCKED NOTE #311 (LOCKED #311): issue 308, Split and Shuffle during a booking. */
/* LOCKED NOTE #310 (LOCKED #310): issue 307, a new key for notifications. */
/* LOCKED NOTE #309 (LOCKED #309): issue 306, the second storage after six failed saves. */
/* LOCKED NOTE #308 (LOCKED #308): issue 302, a game that starts while its line is looked at. */
/* LOCKED NOTE #307 (LOCKED #307): issue 301, pause and start again quickly. */
/* LOCKED NOTE #306 (LOCKED #306): issue 300, a handicap with a minus line. */
/* LOCKED NOTE #305 (LOCKED #305): issue 297, the live score when the home side is not known. */
/* LOCKED NOTE #304 (LOCKED #304): issue 296, Military Raid and picks the server did not take. */
/* LOCKED NOTE #303 (LOCKED #303): issue 295, a pick deleted on two devices. */
/* LOCKED NOTE #302 (LOCKED #302): issue 294, the mark that all days were read. */
/* LOCKED NOTE #301 (LOCKED #301): issue 291, a game refused as broken data. */
/* LOCKED NOTE #300 (LOCKED #300): issue 290, rows for the learner that the server refuses. */
/* LOCKED NOTE #299 (LOCKED #299): issue 289, a result typed without a score. */
/* LOCKED NOTE #298 (LOCKED #298): issue 288, a result you correct by hand. */
/* LOCKED NOTE #297 (LOCKED #297): issue 284, line 0 on the crash page. */
/* LOCKED NOTE #296 (LOCKED #296): issue 283, the sync code and an open pick. */
/* LOCKED NOTE #295 (LOCKED #295): issue 280, a second press of a backup or export button. */
/* LOCKED NOTE #294 (LOCKED #294): issue 278, the line under the title of the PIN screen. */
/* LOCKED NOTE #293 (LOCKED #293): issue 277, the number of the formula. */
/* LOCKED NOTE #292 (LOCKED #292): issue 275, the look at the server after a deploy. */
/* LOCKED NOTE #291 (LOCKED #291): issue 274, a raid whose first repair still runs. */
/* LOCKED NOTE #290 (LOCKED #290): issue 268, the recorder that cannot read its own notes. */
/* LOCKED NOTE #289 (LOCKED #289): issue 225, a day without games. */
/* LOCKED NOTE #288 (LOCKED #288): issue 217, the notification part of the page. */
/* LOCKED NOTE #287 (LOCKED #287): issue 208, requests of the server that hang. */
/* LOCKED NOTE #286 (LOCKED #286): issue 207, a damaged push file. */
/* LOCKED NOTE #285 (LOCKED #285): issue 193, an empty entry in a list of games or lines. */
/* LOCKED NOTE #284 (LOCKED #284): issue 192, an older piece of lines read later. */
/* LOCKED NOTE #283 (LOCKED #283): issue 180, a broken entry in the absences file. */
/* LOCKED NOTE #282 (LOCKED #282): issue 168, two records of one Cloudbet game. */
/* LOCKED NOTE #281 (LOCKED #281): issue 1, no zoom on a tap. */
/* LOCKED NOTE #280 (LOCKED #280): issue 13, the battery of Engine Health. */
/* LOCKED NOTE #279 (LOCKED #279): issue 12, the big table on a phone. */
import fs from "node:fs";
const file = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const html = file("index.html");
let good = 0, bad = 0;
const ok = (what, cond) => { cond ? good++ : bad++; if (!cond) console.log("FAIL " + what); };
const same = (what, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); ok(what + (a === b ? "" : " (got " + a + ", wanted " + b + ")"), a === b); };
/* the text of a function as it stands in the page (n: the how-manieth of that name) */
function text(name, n = 0) {
  const re = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(", "g"); let m; for (let i = 0; i <= n; i++) m = re.exec(html);
  if (!m) throw new Error("no function " + name);
  for (let i = html.indexOf("}", m.index); i > 0; i = html.indexOf("}", i + 1)) { const t = html.slice(m.index, i + 1); try { new Function("return (" + t + "\n)"); return t; } catch (_e) { if (i - m.index > 90000) break; } }
  throw new Error("no end of function " + name);
}
/* the functions, with stand-ins for what they use */
function use(names, stand = {}) { return new Function(...Object.keys(stand), names.map((n) => text(n)).join("\n") + "\nreturn {" + names.join(",") + "};")(...Object.values(stand)); }
/* a page with boxes that are made when they are asked for */
function boxes(start = {}) { const m = new Map(); const el = (id) => { if (!m.has(id)) m.set(id, { id, value: start[id] ?? "", textContent: "", innerHTML: "", style: {}, dataset: {}, isConnected: true, classList: { add() {}, remove() {}, toggle() {} }, parentElement: { style: {} }, children: [], appendChild(c) { this.children.push(c); }, addEventListener() {}, remove() { m.delete(id); } }); return m.get(id); }; return { getElementById: el, createElement: () => ({ dataset: {}, style: {}, addEventListener() {} }), querySelectorAll: () => [], body: { classList: { add() {}, remove() {} } }, all: m }; }
const has = (t, f = html) => f.includes(t);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const there = (f) => fs.existsSync(new URL("../" + f, import.meta.url));
/* functions of another file, with stand-ins for what they use */
function part(f, names, stand = {}) { const w = file(f), cut = (n) => { const m = new RegExp("(?:async )?function " + n.replace(/\$/g, "\\$") + "\\(").exec(w); if (!m) throw new Error("no function " + n + " in " + f); for (let i = w.indexOf("}", m.index); i > 0 && i < m.index + 60000; i = w.indexOf("}", i + 1)) { const t = w.slice(m.index, i + 1); try { new Function("return (" + t + "\n)"); return t; } catch (_e) { /* go on */ } } throw new Error("no end of " + n); }; return new Function(...Object.keys(stand), names.map(cut).join("\n") + "\nreturn {" + names.join(",") + "};")(...Object.values(stand)); }

/* the battery is an inline element: without "block" its width is ignored; the big table is small on a phone */
{ const css = html;
  ok("the battery fill is a block", /\.engine-battery-fill \{\s*display: block;/.test(css));
  const at = css.indexOf(".tracker-analytics-table.tracker-gods-eye-table {"); ok("the phone size of the big table wins over the common one", at > 0 && /max-width: 560px/.test(css.slice(css.lastIndexOf("@media", at), at)) && /font-size: 8\.5px/.test(css.slice(at, at + 200))); }
ok("no zoom on a tap", /<meta[^>]*maximum-scale=1/.test(html));

/* two records of one Cloudbet game */
{ const { joinCloudbet } = await import("../tools/lines-core.mjs"), T0 = Date.UTC(2026, 11, 20, 18), day = "2026-12-20", base = { t: T0, h: "Dallas Cowboys", a: "Buffalo Bills", l: "X" };
  const go = (n1, n2) => { const days = new Map([[day, { 77: { ...base, cb: { n: n1, seen: 9e15, last: 9e15, first: 1, m: { 1: { o: [1, 5] } } } }, cb5: { ...base, cb: { n: n2, seen: 1, last: 1, first: 1, m: { 18: { o: [1, 6] } } } } }]]), st = { days, at: new Map([["77", day], ["cb5", day]]), alias: new Map(), changed: new Set() }; const r = joinCloudbet(st, { 5: "77" }); return [r.joined, Object.keys((days.get(day)[77].cb || {}).m).sort()]; };
  same("lines that only the smaller record has are kept", [go(5, 2), go(2, 5)], [[1, ["1", "18"]], [1, ["1", "18"]]]); }

/* ---- the push file: what is damaged is kept aside, and only what can be used is read */
{ const f = there("worker/push.js") ? "worker/push.js" : "new-worker.js", load = async (t) => { const d = await part(f, ["pushLoad"], { pushBucket: () => ({ get: async () => ({ etag: "1", text: async () => t }) }), PUSH_STATE_KEY: "k" }).pushLoad({}); return [d.subs.length, !!d.raw]; }, S = '{"endpoint":"https://x"}';
  same("a damaged list of phones", [await load('{"subs":"text"}'), await load('{"subs":[null,5,' + S + ']}'), await load("[1]"), await load("{"), await load('{"subs":[' + S + ']}')], [[0, true], [1, false], [0, true], [0, true], [1, false]]);
  ok("a phone's service that hangs is given up after 10 seconds", /fetch\(sub\.endpoint, \{ method: "POST", signal: AbortSignal\.timeout\(10000\)/.test(file(f)));
  const w = ["new-worker.js", "worker/af-worker.js", "worker/tennis-worker.js", "worker/bz-worker.js", "worker/fb-worker.js"].find(there); ok("and so is the page's own source", /signal: AbortSignal\.timeout\(15000\), cf: \{ cacheTtl: 20/.test(file(w))); }
/* the notification part of the page has a time limit */
{ const at = html.indexOf('"/push-v1/" + path'), a = html.lastIndexOf("async function api(path, body) {", at), t = html.slice(a, html.indexOf("\n  }\n", a) + 4); let stopped = false;
  const api = new Function("W", "setTimeout", "clearTimeout", "fetch", t + "\nreturn api;")("https://x", (fn, ms) => setTimeout(fn, ms / 1000), clearTimeout, (_u, o) => new Promise((_r, no) => o.signal.addEventListener("abort", () => { stopped = true; no(new Error("stopped")); })));
  same("a connection that hangs is given up", [await Promise.race([api("status"), wait(600).then(() => "still waiting")]), stopped], [{ ok: false, error: "network" }, true]); }
/* the raid: a first repair that still runs is named, and no second raid starts on top of it */
{ const src = file("shared/raid.js"), el = { style: {}, parentNode: null, getBoundingClientRect: () => ({}) }; const win = {}; let done; const free = new Promise((r) => { done = r; });
  new Function("window", "document", "navigator", "setTimeout", "requestAnimationFrame", src)(win, { getElementById: () => null, querySelector: () => null, createElement: () => el }, { onLine: true }, (f, ms) => setTimeout(f, ms / 100), (f) => f());
  const cfg = { log() {}, open: () => [], jobs: [["job", async () => 1]], last: [], first: [["repair", () => free]], after: [] }; let one = null; try { one = await win.engineRaid.run(cfg); } catch (e) { one = { late: String(e.message) }; }
  const two = await win.engineRaid.run(cfg); done(); await wait(30); const three = await win.engineRaid.run(Object.assign({}, cfg, { first: [] })); same("a raid whose first repair still runs", [one && one.late, two, !!three], [["repair"], null, true]); }
/* the line recorder's own notes */
{ const f = there("worker/lines.js") ? "../worker/lines.js" : "../worker/bb-line-history.js", M = await import(f); const go = async (get) => { const wrote = []; const b = { get, put: async (k, v) => { wrote.push([k, v]); } }; let r; try { r = M.linesTick ? await M.linesTick({}, b, Date.UTC(2026, 11, 20, 12), async () => ({ text: "{}" })) : await M.lhTick({ BRAIN_BUCKET: b }, { cloudbet: async () => ({ text: "{}" }), scores: async () => null, sportradar: async () => null }, Date.UTC(2026, 11, 20, 12)); } catch (e) { r = { why: "threw " + e.message }; } const s = wrote.find((x) => /state/.test(x[0])), st = s && JSON.parse(s[1]), box = st && Object.values(st).find((x) => x && x.tries !== undefined); return [r.why === "notes_not_read", wrote.length > 0, box ? box.tries : null]; };
  same("notes that could not be read once are not started again from zero", await go(async () => { throw new Error("down"); }), [true, false, null]);
  same("notes that are no notes are started again", [await go(async () => ({ text: async () => "5" })), await go(async () => ({ text: async () => '{"cb":{"day":"2026-12-20"},"sr":{"day":"2026-12-20"},"last":7}' }))], [[false, true, 1], [false, true, 1]]); }

/* the store of the line recorder */
{ const C = await import("../tools/lines-core.mjs"), T = Date.UTC(2026, 11, 20, 18), D = 864e5, st = C.newStore(), row = { 225: [[5.5, 5000, 1, 190, 190]] };
  const p = (src, at, h, t) => ({ v: 1, src, at, g: [null, { i: 77, t, h, a: "Away", m: row, li: 1, l: "L" }] }), names = () => [...st.days].filter((d) => d[1]["77"] || d[1].cb77).map(([d, g]) => [d, (g["77"] || g.cb77).h]);
  for (const src of ["sb", "cb"]) { st.days.clear(); st.at.clear(); C.foldPiece(st, p(src, T - 5 * 36e5, "New name", T)); C.foldPiece(st, p(src, T - 9 * 36e5, "Old name", T - D)); same("an older piece read later changes nothing (" + src + ")", names(), [["2026-12-20", "New name"]]); }
  const P = await import("../tools/lines-core.mjs"), one = P.packScores || P.lhPackScores; const day = { doc: [{ data: { sport: { realcategories: [null, { name: "X", tournaments: [null, { name: "Y", _utid: 1, matches: [null, { _id: 5, _dt: { uts: 1 }, teams: { home: { name: "a" }, away: { name: "b" } } }] }] }] } } }] };
  let n; try { n = one(day, "2026-12-20", 1).g.length; } catch (e) { n = String(e.message); } same("one empty entry in a list of games costs only itself", n, 1);
  const cb = P.packCloudbet || P.lhPackCloudbet; let k; try { k = cb({ competitions: [null, { name: "X", events: [null] }] }, 1).g.length; } catch (e) { k = String(e.message); } same("and in Cloudbet's list", k, 0); }
/* one broken entry in the absences file costs only itself */
{ const win = {}; new Function("window", "fetch", "setTimeout", "setInterval", "document", file("shared/absences.js"))(win, () => {}, () => 0, () => 0, undefined); const A = win.engineAbsences, now = Date.now(); A.state.file = { v: 1, games: [null, 5, { at: now, h: "text", a: 7 }, { id: "1", at: now, start: now / 1000 + 60, h: ["11"], a: ["22"], t: 1.5, d: 2 }] }; let r; try { r = A.find({ event: "1", a: 11, b: 22 }); } catch (e) { r = String(e.message); } same("a broken entry in the absences file costs only itself", r && r.t, 1.5); }
ok("a server that answers with an error after it was put online is seen", /curl -fsS --retry \d/.test(file(".github/workflows/deploy-af-worker.yml")));

/* issues 277 to 315 */
const bare = html.replace(/\/\* LOCKED NOTE #\d+[^*]*\*\/\s*/g, "");
/* a change of any number or function of the formula makes a new version, also of those that were left out */
{ const F = { af: ["shared/af-formula.js", "ID", [["t: [0.295, 0.199]", "t: [0.3, 0.199]"], ["ncaaf: { ft: 1 }", "ncaaf: { ft: 1, h1: 1 }"]]], bz: ["shared/bz-formula.js", "ID", [["d: [0.2, 0.1]", "d: [0.2, 0.15]"], ["mlb: { ft: 1, h1: 1", "mlb: { ft: 0, h1: 1"]]],
    ih: ["shared/ih-formula.js", "ID", [["HONEST_FROM = 0.525", "HONEST_FROM = 0.53"], ["MAX_GOALS = 16", "MAX_GOALS = 12"]]], bb: ["shared/bb-evidence-engine.js", "FORMULA_ID", [["MAX_SHIFT = 12", "MAX_SHIFT = 9"]]], fb: ["shared/fb-formula.js", "VERSION", [["value: 1.02", "value: 1.03"], ["draw: 0 }", "draw: 0.01 }"]]] };
  for (const [f, key, changes] of Object.values(F)) { if (!there(f)) continue; const t = file(f), id = (s) => { const m = { exports: {} }; new Function("module", "window", "self", "globalThis", s)(m, undefined, undefined, {}); return m.exports[key]; };
    const now = id(t); ok("the formula of today keeps the number under which it learnt: " + now, /^(2\.1pua62d|1\.1mzr45t|2\.1b5fta7|4\.xht58b|fb-1\.0)$/.test(now));
    for (const [a, b] of changes) { ok("the text to change is there: " + a, t.split(a).length === 2); ok("another " + a + " is another formula", id(t.replace(a, b)) !== now); } } }
/* the PIN screen says that the server is not there only while it is not there */
if (there("tools/engine-lock.client.js")) for (const t of [file("tools/engine-lock.client.js"), html.slice(html.indexOf("function pinLen()"))]) { const cut = (n) => { const m = new RegExp("function " + n + "\\(").exec(t); if (!m) return ""; for (let i = t.indexOf("}", m.index); i > 0 && i < m.index + 4000; i = t.indexOf("}", i + 1)) { const s = t.slice(m.index, i + 1); try { new Function("return (" + s + ")"); return s; } catch (_e) {} } return ""; };
  const cls = new Set(["hidden"]), s = { textContent: "" }, o = { classList: { contains: (c) => cls.has(c), add: (c) => cls.add(c), remove: (c) => cls.delete(c) }, querySelector: () => s }, d = { getElementById: (id) => (id === "engineLockOverlay" ? o : null) };
  const L = new Function("document", "overlay", "clearTok", "var pendingShow = null;" + ["show", "hide", "plain", "sub"].map(cut).join("\n") + "return { show: show, hide: hide, sub: sub };")(d, () => o, () => {});
  L.show(""); L.sub("Enter PIN to unlock (lock server not reachable)"); L.hide(); L.show(""); same("the next PIN screen is a plain one", s.textContent, "Enter PIN to unlock"); }
/* a phone that lost its note of the notification key signs up anew */
{ const src = there("app/phone.html") ? file("app/phone.html") : html, at = src.indexOf("  async function ensurePush("), end = src.indexOf("  function picks()", at) > 0 ? src.indexOf("  function picks()", at) : src.indexOf("\n  }\n", at) + 4; let code = src.slice(at, end); for (let e = code.lastIndexOf("}"); e > 0; e = code.lastIndexOf("}", e - 1)) { const s = code.slice(0, e + 1); try { new Function("return (" + s.trim() + ")"); code = s; break; } catch (_e) {} }
  const run = async (had, note) => { const did = []; let sub = { endpoint: "https://p/1", options: had === undefined ? undefined : { applicationServerKey: Uint8Array.from(had).buffer }, unsubscribe: async () => { did.push("off"); sub = null; }, toJSON: () => ({}) };
    const reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => { if (sub) throw new Error("another key"); did.push("on"); return sub = { endpoint: "https://p/2", toJSON: () => ({}) }; } } }, push = { on: false, err: "" };
    const f = new Function("swReg", "saved", "push", "api", "keyBytes", "cfg", "SUBKEY", "localStorage", "window", "redraw", "return (" + code.trim() + ")")(async () => reg, () => note, push, async (p) => (p === "key" ? { key: "AQID" } : { ok: true }), () => Uint8Array.from([1, 2, 3]), () => ({}), "K", { setItem() {} }, {}, null);
    await f(true); return [did.join(" "), push.on]; };
  same("the key changed and the note is gone: signed up anew", await run([9, 9], null), ["off on", true]); same("the same key: nothing is touched", await run([1, 2, 3], null), ["", true]); same("a browser that does not tell, and no note: signed up anew", await run(undefined, null), ["off on", true]); same("a browser that does not tell, our note is right", await run(undefined, { key: "AQID" }), ["", true]); }
/* a slip of games that were all refused before names them */
{ const m = { exports: {} }; new Function("module", "window", "self", "globalThis", file("shared/slip-book.js"))(m, undefined, undefined, {}); const S = m.exports && m.exports.run ? m.exports : (() => { const w = {}; new Function("window", "self", "globalThis", file("shared/slip-book.js")).call(w, w, w, w); return w.SlipBook; })();
  const leg = { n: "Home v Away", book: { eventId: "sr:match:1", marketId: "225", specifier: "total=44.5", outcomeId: "12" } }, no = async () => { const e = new Error("refused"); e.refused = true; throw e; }, o = { send: no, name: (v) => v.n };
  await S.run([leg], o).catch(() => {}); let out = null; await S.run([leg], o).catch((e) => { out = e.out; }); ok("the games that were refused before are named", Array.isArray(out) && out.length === 1 && out[0].startsWith("Home v Away"));
  const g = { best: { marketKey: "ft", pick: "OVER 44.5", line: 44.5, side: "OVER", projection: 50, push: 0, pushProbability: 0, pPush: 0, book: leg.book } }, h = S.shift(g, { line: 44, from: 44.5, book: {} }), k = S.shift(g, { line: 43.5, from: 44.5, book: {} });
  same("a pick that went to a whole line can give the money back, and it is said", [h.best.pPush, S.moved([{ game: h }], () => "G")], [null, ["G: OVER 44.5 → OVER 44 (money back when it lands exactly on it)"]]); same("on another half line it can not", [k.best.pPush, S.moved([{ game: k }], () => "G")], [0, ["G: OVER 44.5 → OVER 43.5"]]); }
/* split and shuffle */
if (html.includes("function multiBegin()")) { const mk = (mode, val) => { const B = {}, el = (id) => B[id] || (B[id] = { value: "", textContent: "", innerHTML: "", disabled: false, style: {}, classList: { toggle() {} }, setAttribute() {} }), ctx = { tableSel: [1] }; el("apMultiN").value = val;
    const f = new Function("$", "ctx", "RND", "makeSlipSnapshot", "slipSnapshotKey", "bindCopyBox", "updateMultiHint", "rndSave", "var multiMode = " + JSON.stringify(mode) + ";" + ["multiKey", "multiN", "setMultiN", "setMultiMode", "multiBegin", "multiGoText", "multiEnd"].map((n) => (html.includes("function " + n + "(") ? text(n) : "")).join("\n") + "return { begin: multiBegin, end: multiEnd, mode: setMultiMode, n: multiN };")(el, ctx, { splitN: 8, randN: 3 }, () => [1], () => "k", () => {}, () => {}, () => {}); return Object.assign(f, { B, ctx }); };
  { const M = mk("split", "8"); M.B.apMultiGo = Object.assign(M.B.apMultiGo || {}, { textContent: "✂️ Split & book", classList: { toggle() {} } }); const m = M.begin(); M.mode("rand"); M.end(m); same("after a booking the button names what it will do", M.B.apMultiGo.textContent, "🔀 Shuffle & book"); }
  { const M = mk("split", "8"); M.ctx.bookBusy = true; const r = M.begin(); ok("a tap while another booking runs is answered", r === null && /still running/.test((M.B.apSplitOut || {}).innerHTML || "")); }
  same("an empty box keeps the number it had", [mk("split", "").n(), mk("rand", "").n(), mk("split", "5").n()], [8, 3, 5]);
  const sp = text("runSplit"); ok("the time range is that of the games on the code", /ch = booked\.legs; range = times\(ch\);/.test(sp)); }
/* the screen stays on after a quick pause and start */
if (html.includes("function acquireWake()")) { const give = [], nav = { wakeLock: { request: () => new Promise((r) => give.push(r)) } }, ctx = {}, f = new Function("navigator", "ctx", "var _wakeP = null, _wakeTurn = 0, _wakeGen = 0;" + text("acquireWake") + "\n" + text("releaseWake") + "return { on: acquireWake, off: releaseWake };")(nav, ctx), lock = () => ({ release() { this.gone = 1; }, addEventListener() {} });
  f.on(); f.off(); f.on(); give.forEach((r) => r(lock())); await wait(5); ok("the second start has its own lock", give.length === 2 && !!ctx.wake && !ctx.wake.gone); }
/* the second storage gets new tries with every save */
if (/_idbTries/.test(html)) ok("a new save gives the second storage new tries", /_idbLatest = json;\s*_idbDirty = true;\s*_idbTries = 0;/.test(bare));

/* the sync code, the buttons, the crash page */
{ const start = (g, win) => { const t = file("shared/edge-lab.js"); return t; }, t = start(), at = t.indexOf("  function print() {"), end = t.indexOf("\n  }\n", at) + 4, f = new Function("C", "low", "return (" + t.slice(at, end).trim() + ")()"), one = (a) => f({ picks: () => [{ signature: "s", resultStatus: "pending", actual: a }] }, (x) => String(x).toLowerCase()).code; same("an open pick counts the same before and after it was saved", one(NaN), one(null));
  ok("a pick with a score is another one", one(41) !== one(null)); const i = t.indexOf("  async function press(b) {"), j = t.indexOf("\n  }\n", i) + 4, real = globalThis.setTimeout, waits = new Map(); let id = 0;
  const P = new Function("DO", "msg", "render", "setTimeout", "clearTimeout", "return (" + t.slice(i, j).trim() + ")")({ csv: async () => "Saved" }, "", () => {}, (fn) => { waits.set(++id, fn); return id; }, (n) => waits.delete(n)), b = { textContent: "Picks (CSV)", a: { "data-el": "csv" }, getAttribute(k) { return this.a[k] || null; }, setAttribute(k, v) { this.a[k] = v; }, closest: () => null };
  await P(b); await P(b); same("the second answer of a button stays its full time", waits.size, 1); [...waits.values()].forEach((fn) => fn()); same("then the button has its name back", b.textContent, "Picks (CSV)"); }
ok("the crash page shows a zero", /const esc = \(?s\)? =>\s*String\(s == null \? "" : s\)\.replace/.test(bare));

/* results, deletions, the learner */
{ const X = "AF", x = "af", p = (o) => Object.assign({ signature: "s1", eventId: "e", marketKey: "ft", line: 40.5, side: "OVER", resultStatus: "pending", eventDate: Date.now() - 8 * 36e5, espnId: "", hid: "" }, o);
  const settle = async (row, pick) => { const tr = { picks: [pick] }; const f = new Function("g_tracker", "localStorage", "fetch", X + "_WORKER_URL", X + "_MARKETS", X + "_KNOWN_MARKETS", "engineDebug", "addIssue", "g_" + x + "SettleConflictSeen", x + "ResultStatusForActual", x + "ScoreOk", x + "FinalizeEarly", x + "Void", "NaNv", x + "Sided", "reportSoftFailure", "trackerSave", "renderTracker", "return (" + text("autoSettle") + ")")(tr, { getItem: () => "" }, async () => ({ json: async () => ({ rows: Array.isArray(row) ? row : [row] }) }), "", { ft: {} }, ["ft"], () => {}, () => {}, new Set(), (q, a) => (Number.isFinite(a) ? (a === q.line ? "push" : (a > q.line) === (q.side === "OVER") ? "win" : "loss") : ""), () => true, () => false, (q) => { q.resultStatus = "void"; }, NaN, () => false, (w, e) => { throw e; }, () => {}, () => {}); await f(true); return pick; };
  let r = await settle({ sig: "s1", status: "win", actual: null }, p({ side: "UNDER" })); same("a result typed without a score comes over without a score", [r.resultStatus, Number.isNaN(r.actual)], ["win", true]);
  r = await settle({ sig: "s1", status: "win", actual: null }, p({})); same("also for an OVER", [r.resultStatus, Number.isNaN(r.actual)], ["win", true]); r = await settle({ sig: "s1", status: "win", actual: 44 }, p({})); same("a result with a score is taken as before", [r.resultStatus, r.actual], ["win", 44]); r = await settle({ sig: "s1", status: "loss", actual: 44 }, p({})); same("a result that does not fit its score is not taken", r.resultStatus, "pending");
  const L = await import("../worker/learn.js"), now = Date.now(), D = 864e5, row = (o) => Object.assign({ id: "sr:match:1", mk: "ft", t: now + D, line: 40.5, edge: 3, need: 2, thr: 2, base: 2, lk: "nfl", espnId: "1", hid: "2", at: now }, o), puts = {}, env = { AF_STORE: { get: async () => null, put: async (k, v) => { puts[k] = v; return {}; } } };
  const ans = await L.learnPost({ json: async () => ({ rows: [row({ t: now + 9 * D }), row({ t: now + 9 * D, id: "bad" }), row({ line: "x" })] }) }, env, now); same("the server says which refused rows may come again", [ans.body.refused, ans.body.later], [3, ["sr:match:1|ft"]]);
  let store = JSON.stringify({ a: row({ t: now + 9 * D, id: "sr:match:9" }), "sr:match:9|ft": row({ t: now + 9 * D, id: "sr:match:9" }), "sr:match:1|ft": row({}) }); const q = { getItem: () => store, setItem: (_k, v) => { store = v; } };
  const flush = new Function("localStorage", "fetch", X + "_WORKER_URL", X + "_LEARN_Q", "g_" + x + "LearnBusy", "g_" + x + "LearnFlushAt", text(x + "LearnLoad") + "return (" + text(x + "LearnFlush") + ")"); store = JSON.stringify({ "sr:match:9|ft": row({ t: now + 9 * D, id: "sr:match:9" }), "sr:match:1|ft": row({}), "x|ft": row({ id: "x" }) });
  await flush(q, async () => ({ ok: true, json: async () => ({ ok: true, added: 1, updated: 0, refused: 2, later: ["sr:match:9|ft"] }) }), "", "Q", false, 0)(true); same("the phone keeps only the row that is too early", Object.keys(JSON.parse(store)), ["sr:match:9|ft"]);
  const S = await import("../worker/settle.js"), fin = { h: { id: 1 }, a: { id: 2 }, hs: 24, as: 17, q: [] }; same("no score when the home side is not known", [S.scoreOf("ft", fin, 1), S.scoreOf("ft", fin, 2), S.scoreOf("ft", fin, 3)], ["24 - 17", "17 - 24", undefined]);
  const E = use(["edgePct"]); same("a minus line has an edge too", [E.edgePct({ line: -4, edge: 2 }), E.edgePct({ line: 4, edge: 2 }), E.edgePct({ line: 0, edge: 2 })], [50, 50, 0]);
  { const tr = { picks: [] }, went = []; const f = new Function("g_tracker", "S", "gradeRank", "isFiniteVal", "NaNv", "trackerSave", "return (" + text("trackIt") + ")")(tr, { cfg: {} }, () => 1, () => true, NaN, () => went.push(1)); f({}, { eventId: "e", start: now - 1000 }, { key: "k" }, [{ mk: "ft", grade: "A" }]); same("no pick after the start", [tr.picks.length, went.length], [0, 0]); }
  { const g = { id: "sr:match:5" }, over = text("evaluate"); ok("a line that can not be right is marked, whatever else stops the pick", over.indexOf("base.broken = true") > 0 && over.indexOf("base.broken = true") < over.indexOf("if (V.far > cap)") && over.indexOf("base.broken = true") < over.indexOf("if (base.shut)")); ok("and nothing is learnt from it", /p\.far === true \|\| p\.broken === true/.test(text(x + "LearnRecord"))); }
  { const pull = text("pullWorkerPicks"), run = async (o) => { const keep = {}, tr = { picks: [{ signature: "s", createdAt: 100, src: "" }] }, w = { ["__" + x + "SaveFailures"]: o.fail || 0 }; const f = new Function("g_tracker", "localStorage", "fetch", "window", X + "_WORKER_URL", x + "DelOut", x + "MainLineOnly", "trackerSave", "renderTracker", "reportSoftFailure", "return (" + pull + ")")(tr, { getItem: (k) => keep[k] || null, setItem: (k, v) => { keep[k] = v; } }, async () => ({ json: async () => ({ ok: true, rows: o.rows || [], deleted: [{ sig: "s", at: 200 }] }) }), w, "", () => [{ sig: "s", at: 50 }], () => false, () => {}, () => {}, () => {}); await f(false); return [tr.picks.length, !!keep[X + "_PICKS_FULL_AT"]]; };
    same("the newest deletion counts, and the month is marked as read", await run({}), [0, true]); same("not when it could not be saved", (await run({ fail: 1 }))[1], false); same("not when a row broke it", (await run({ rows: [null] }))[1], false); }
  { const win = {}, live = text(x + "LivePull"); ok("no live score when the home side is not known", live.indexOf("if (String(r.h.id) !== String(p.hid) && String(r.a.id) !== String(p.hid)) return;") > 0 && live.indexOf("String(r.a.id) !== String(p.hid)) return;") < live.indexOf("const same =")); }
  const raid = text("triggerTrackerMilitaryRaid"), save = async (fails) => { let cfg; const w = { engineRaid: { run: (c) => { cfg = c; } }, ["__" + x + "SyncFailures"]: 2 }; new Function("window", "raidLog", "g_tracker", "trackerSave", "syncPicksToWorker", "return (" + raid + ")()")(w, 0, { picks: [] }, () => {}, async () => { if (fails) w["__" + x + "SyncFailures"]++; }); try { await cfg.last.find((s) => s[0] === "save")[1](); return "fine"; } catch (e) { return "told"; } };
  same("the raid tells when the server did not take the picks", [await save(true), await save(false)], ["told", "fine"]);
  ok("a result corrected by hand is yours", /delete p\.settledBy; \/\* the result is yours now \*\//.test(text("openManualSettle")) && /manualSettle && p\) \{ delete p\.awaitFinal; delete p\.soFar; delete p\.settledBy;/.test(html)); }

/* issues 325 to 422 */
{ const src = there("app/screens.js") ? file("app/screens.js") : html; ok("Results names its last column Result", src.includes("<th>Actual result</th><th>Result</th>") && !src.includes("<th>Actual result</th><th>Grade</th>"));
  ok("a league that was chosen stays chosen on a day without its games", /var sel = Array\.isArray\(S\.leagues\) \? S\.leagues\.slice\(\) : \[\];/.test(src)); 
  ok("a finger that is taken off by the phone lets the letters go", (src.match(/az\.addEventListener\("touchcancel"/g) || []).length === (src.match(/az\.addEventListener\("touchend"/g) || []).length && (src.match(/az\.addEventListener\("pointercancel"/g) || []).length === (src.match(/az\.addEventListener\("pointerup"/g) || []).length && src.includes('"pointercancel"'));
  ok("a search in the league list begins at the top", /render\(search\.value\);\s*list\.scrollTop = 0;\s*measure\(\);/.test(src)); }
{ const y = file(".github/workflows/clock.yml").replace(/^ *# LOCKED NOTE.*\n/gm, ""); ok("a late job that could not be started makes the clock red", /- name: Start every job that is late\n\s+id: late\n/.test(y) && /- name: Show a part that failed\n\s+if: steps\.late\.outcome == 'failure' \|\| /.test(y)); }
if (there(".github/workflows/backtest.yml")) { const y = file(".github/workflows/backtest.yml"), part = (k) => y.slice(y.indexOf("\n      " + k + ":\n")).split(/\n      \w+:\n|\n\w/)[1] || "", list = (k) => JSON.parse((/options: (\[.*\])/.exec(y.slice(y.indexOf("\n      " + k + ":\n"))) || [0, "[]"])[1]);
  const used = new Set([...y.matchAll(/WHAT == '(\w+)'/g)].map((m) => m[1]).concat([...y.matchAll(/fromJSON\('(\[[^']*\])'\), env\.WHAT/g)].flatMap((m) => JSON.parse(m[1])), [...y.matchAll(/"\$WHAT" = "(\w+)"/g)].map((m) => m[1])));
  ok("the parts of the backtest are a list to choose from, and none is forgotten", used.size > 4 && [...used].every((x) => list("what").includes(x)) && list("what").includes("daily")); same("so is dry or write", list("mode").sort(), ["dry", "write"]);
  const J = there("tools/clock-jobs.mjs") ? file("tools/clock-jobs.mjs") : file("tools/clock.mjs"), i = /"backtest\.yml": \{[^}]*inputs: \{ what: "(\w+)", mode: "(\w+)" \}/.exec(J); ok("the clock asks for names of the list", !!i && list("what").includes(i[1]) && list("mode").includes(i[2])); }
/* a tap on a match while the engine works on another one */
if (there("shared/match-open.js")) { const said = [], loads = [], el = { style: {}, setAttribute() {}, set textContent(v) { said.push(v); } }, root = { document: { getElementById: () => el, addEventListener() {} } }, m = { exports: {} }; new Function("module", "window", "setTimeout", "clearTimeout", file("shared/match-open.js"))(m, root, (f, ms) => { if (ms < 1000) queueMicrotask(f); return 1; }, () => {});
  m.exports.start({ leave: () => false, busy: () => true, load: async () => { loads.push(1); }, run: async () => { loads.push("run"); } }); const r = await m.exports.open({ league: "x", id: "1", home: "A", away: "B", start: Date.now() + 9e6 }); same("no second run beside the one that is working", [r, loads.length, /still working on another match/.test(said[said.length - 1])], [false, 0, true]); }
/* the booking codes */
if (html.includes("function bkSave()")) { const L = {}, mk = (full) => new Function("root", "BK", "RND", "BK_KEY", "RND_KEY", "codesLost", text("bkSave") + text("rndSave") + text("codesLostHtml") + "return { bk: bkSave, rnd: rndSave, html: codesLostHtml };")({ localStorage: { setItem() { if (full) throw new Error("full"); } } }, {}, {}, "a", "b", {});
  const f = mk(true); same("nothing to say before", f.html(), ""); f.bk(); ok("codes that could not be saved are told", /could not save the codes/.test(f.html())); const g = mk(true); g.rnd(); ok("random codes too", /could not save the codes/.test(g.html())); const h = mk(false); h.bk(); h.rnd(); same("saved codes: nothing", h.html(), "");
  ok("it stands above both lists", (html.match(/el\.innerHTML = codesLostHtml\(\) \+ html;/g) || []).length === 2); ok("the left-out games of a code that failed do not go under the next code", /\} catch \(e\) \{\s*(?:failed\+\+;\s*)?told = skipped\.length;/.test(text("runSplit").replace(/\/\* LOCKED NOTE[^*]*\*\/\s*/g, "")));
  const fo = text("forgetAll"); ok("forgetting the predictions keeps the booking codes, and says so", !/(rnd|bk)Reset\(\)/.test(fo) && /settings and booking codes stay/.test(fo)); ok("clearing the slip keeps them too", !/(rnd|bk)Reset\(\)/.test(text("clearAll", [...html.matchAll(/function\s+clearAll\s*\(/g)].length - 1))); }
/* a result that was called too early */
{ const src = there("app/phone.html") ? file("app/phone.html") : html, cut = (at) => { for (let e = src.indexOf("}", at); e > 0 && e < at + 6000; e = src.indexOf("}", e + 1)) { const s = src.slice(at, e + 1); try { new Function("return (" + s + ")"); return s; } catch (_e) {} } return ""; }, all = [...src.matchAll(/function\s+settledWatch\s*\(/g)].map((m) => cut(m.index)); let on = 0;
  for (const code of all) for (const pushOn of [false, true]) { const told = [], P = [{ s: "pending", settledBy: "worker", resultStatus: "pending" }], set = (v) => { P[0].s = P[0].resultStatus = v; w(); }, w = new Function("push", "picks", "active", "sigOf", "keyOf", "statusOf", "show", "notify", "pickLabel", "matchLabel", "P", "watchItem", "var seen = null, statusSeen = null; return (" + code + ")")({ on: pushOn }, () => P, () => P, () => "k", () => "k", (p) => p.s, (_k, t) => told.push(t), (_k, t) => told.push(t), () => "OVER 40", () => "A v B", "x", () => false);
    w(); set("win"); set("loss"); w(); if (!told.length) continue; on++; same("the win and its correction are told once each", told.map((t) => t.replace(/ .*/, "") + (/LOSS/.test(t) ? "L" : "W")), ["✅W", "Corrected:L"]); if (!there("app/phone.html")) { P[0].settledBy = "manual"; set("win"); same("your own correction is not told to you", told.length, 2); } }
  ok("there is a watch that knows a correction", on >= all.length); }
/* another day while the ready games are filled in */
if (html.includes("var fillTurn = 0;")) { const src = text("fillReady"), S = { run: {}, cfg: { day: 0, leagues: ["a"] }, games: {} }, ctx = {}; let turns = 0, soon = 0;
  const env = { S, ctx, root: {}, $: () => ({ classList: { contains: () => true } }), dayKeyOf: (d) => "d" + d, engineRule: { tag: () => "H" }, fillTurn: 0, discover: async () => { if (!turns++) S.cfg.day = 1; }, scopeGames: () => [], sleep: () => Promise.resolve(), fillSoon: () => { soon++; }, save() {}, render() {}, Object, Date, Number, Promise };
  const f = new Function("env", "with (new Proxy(env, { has: (t, k) => typeof k === 'string', get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : (() => Promise.resolve())) })) { return (" + src + "); }")(env); await f(); same("the new day is filled too", soon, 1); await f(); same("and without a change nothing runs again", soon, 1); }

/* two forms of a number, a prediction that failed, a grade that hides, old records */
{ const X = "AF", x = "af", now = Date.now(), M = { "sr:match:5|ft": { fin: { dq: "old" }, at: 1 }, "5|ft": { fin: { dq: "new" }, at: 2 } }, f = new Function(x + "SavedMap", text(x + "NewestSaved") + text(x + "DqOf") + "return { dq: " + x + "DqOf, n: " + x + "NewestSaved };")(() => M);
  same("the newest of two saved predictions counts", f.n(["sr:match:5", "5"], "ft").fin.dq, "new"); same("the data quality is found by every form of the number", [f.dq({ eventId: "sr:match:5", marketKey: "ft" }), f.dq({ eventId: "9", sourceEventId: "5", marketKey: "ft" }), f.dq({ eventId: "7", marketKey: "ft" }), f.dq({ dq: "own", eventId: "5", marketKey: "ft" })], ["new", "new", null, "own"]);
  ok("the saved rows use it", text(x + "SavedRowsFor").includes(x + "NewestSaved(ids, mk)"));
  const g = { marketResults: [{ mk: "ft", no: "old" }], best: {}, alts: [1] }; new Function(x + "Diagnostic", "return (" + text("setErr") + ")")(() => ({}))(g, "down"); same("a prediction that failed leaves no old reasons", [g.marketResults, g.best, g.alts], [[], null, []]); ok("nor on the other ways out", (html.match(/g\.marketResults = \[\]; g\.best = null; g\.alts = \[\];/g) || []).length >= 4);
  const rows = new Function("all", "startMs", "candidates", X + "_ACTIVE_MARKETS", "ctx", x + "IsWin", x + "LineBoxValue", "fmtPct", "esc", "fmtTime", "autoAvailableMarketLabel", "MatchOpen", "return (" + text("availableMarketRows") + ")()")([{ status: "play", availableMarkets: { ft: 1, h1: 1 }, alts: [{ marketKey: "ft", pick: "OVER 44.5", grade: "C" }], marketResults: [{ mk: "ft", line: 44.5, pSide: 0.6 }, { mk: "h1", line: 20.5, no: "edge too small" }] }], () => 1, () => [], ["ft", "h1"], { fullView: true }, () => false, (_m, l) => String(l), (v) => String(v), (v) => String(v), () => "", (m) => m, { link: () => "" });
  ok("a pick that your grade hides is not called NO PLAY", rows.length === 2 && rows[0].includes("HIDDEN BY YOUR GRADE · OVER 44.5, grade C") && rows[1].includes("NO PLAY · edge too small"));
  const known = (t) => new Function("g_" + x + "Trust", "return " + /const \w+TrustKnown = ([^\n]*?\)\);)/.exec(html)[1].replace(/;$/, ""))(t)(); same("league records older than six hours are not known, also in a page that stays open", [known({ leagues: {}, fetchedAt: now - 7 * 36e5 }), known({ leagues: {}, fetchedAt: now - 5 * 36e5 }), known(null)], [false, true, false]);
  { const AS = { fixture: { id: 1 }, lastFetch: { ok: 1 } }, w = {}, ran = []; let done; const L = { f: AS.fixture, load: new Promise((r) => { done = r; }) }; const q = new Function("AppState", "window", "document", "g_" + x + "Load", "g_" + x + "RunQueued", "runEngine", x + "HomeEligible", x + "SavedRowsFor", "curLeague", X + "_RUN_WAIT_MS", "withErrorBoundary", "fetchStats", "renderRows", "leagueStats", "return (" + text(x + "RequestRun") + ")")(AS, w, { getElementById: () => null }, L, 0, () => ran.push(1), () => null, () => null, () => ({}), 1000, () => 0, 0, 0, 0);
    let p = q(); w["__" + x + "MatchGen"] = 5; done(); same("a run waiting for a game you left does not start when you come back to it", [await p, ran.length], [false, 0]); p = q(); same("without leaving it starts", [await p, ran.length], [true, 1]); }
  { const at = html.indexOf("  function pull(force) {", html.indexOf(x + "RatingsInstall")), seg = html.slice(at, html.indexOf("  function take(f)", at)), t = []; let hidden = false, asks = 0, tick = 1e9; new Function("setTimeout", "clearTimeout", "fetch", "document", X + "_WORKER_URL", "EVERY_MS", "AGAIN_MS", "take", "AbortController", "Date", "var st = { file: null, at: 0, triedAt: 0, error: null }, busy = null, timer = 0;" + seg + "return pull;")((f, ms) => { t.push([f, ms]); return t.length; }, () => {}, async () => { asks++; return { ok: false, status: 401 }; }, { getElementById: () => ({ classList: { contains: () => hidden } }) }, "", 1e7, 6e4, () => {}, class { abort() {} }, { now: () => (tick += 1e4) })(true); await wait(5);
    const last = () => t[t.length - 1]; same("refused while locked: again after five seconds", last()[1], 5000); last()[0](); await wait(5); same("while the PIN screen stands nothing is asked", [asks, last()[1]], [1, 5000]); hidden = true; last()[0](); await wait(5); same("after the PIN it is", asks, 2); } }

/* issues 428 to 548 */
/* a copy of the storage, in memory */
const bucket = () => { const m = new Map(); let n = 0; return { m, get: async (k) => (m.has(k) ? { etag: m.get(k)[1], httpEtag: m.get(k)[1], text: async () => m.get(k)[0], json: async () => JSON.parse(m.get(k)[0]) } : null), put: async (k, v, o) => { const c = o && o.onlyIf; if (c && (c.etagMatches ? !m.has(k) || m.get(k)[1] !== c.etagMatches : m.has(k))) return null; m.set(k, [String(v), "e" + ++n]); return { etag: "e" + n }; }, list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }), delete: async (k) => { [].concat(k).forEach((x) => m.delete(x)); } }; };
if (there("shared/raid.js")) { const src = file("shared/raid.js").replace("LIMIT = 6000", "LIMIT = 40").replace("SAVE_LIMIT = 4000", "SAVE_LIMIT = 40").replace("SHOW = 2400", "SHOW = 5"), make = (onLine) => { const w = { fetch: async () => ({ status: 200 }) }; new Function("window", "document", "navigator", src)(w, { getElementById: () => null }, { onLine }); return w; };
  { const w = make(true), log = [], cfg = (jobs) => ({ log: (e) => log.push(e), open: () => [], first: [], jobs, last: [] }); let done; const slow = new Promise((r) => { done = r; }); await w.engineRaid.run(cfg([["slow", () => slow]])); same("a raid cannot start beside a slow part of the one before", [await w.engineRaid.run(cfg([])), log.includes("duplicate_tap_ignored")], [null, true]); done(); await wait(20); ok("when that part is done it can", !!(await w.engineRaid.run(cfg([])))); }
  { const w = make(false), log = []; await w.engineRaid.run({ log: (e) => log.push(e), open: () => [], first: [], jobs: [["ask", () => w.fetch("x").then(() => 1)]], last: [] }); ok("a raid that got its answers is no failure, whatever the phone thinks of its connection", log.includes("raid_complete") && !log.includes("raid_failed")); const w2 = make(false), log2 = []; await w2.engineRaid.run({ log: (e) => log2.push(e), open: () => [], first: [], jobs: [], last: [] }); ok("offline and no answer: failed", log2.includes("raid_failed")); } }
if (there("tools/money-core.mjs")) { const { priceAt } = await import("../tools/money-core.mjs"), g = { sb: { m: { 1: { o: [100, [[22.5, 5000, 3, 999, 101]]] } } }, cb: { m: { 1: { o: [100, [[22.5, 5000, 1, 190, 190]]] } } } }; same("a price of a closed line is no price: the other bookmaker's counts", priceAt(g, "1", 1, 22.5, 100), 1.9); same("an open one is", priceAt({ sb: { m: { 1: { o: [100, [[22.5, 5000, 1, 185, 195]]] } } } }, "1", -1, 22.5, 100), 1.95); }
if (there("worker/league-trust.js")) { const { evaluateLeagues } = await import("../worker/league-trust.js"), now = Date.now(), rows = Array.from({ length: 20 }, (_, i) => ({ play: true, win: i < 11, lg: "L", t: now - (30 - i) * 36e5, need: 0.55 })), st = evaluateLeagues(rows, { leagues: { L: { state: "probation", since: now - 9e8 } } }, now).leagues.L; same("exactly 55% passes the probation", [st.state, st.score], ["ok", 0]); same("10 of 20 does not", evaluateLeagues(rows.map((r, i) => Object.assign({}, r, { win: i < 10 })), { leagues: { L: { state: "probation", since: now - 9e8 } } }, now).leagues.L.state, "probation"); }
if (there("tools/lines-core.mjs") && !there("app/phone.html")) { const L = await import("../tools/lines-core.mjs"), H = 36e5, T = 1e9 * H / H * 1000, now = T + 9 * H, book = (ats) => { const b = { id: 1, s: [], m: { 9: { p: 1, o: [ats[0], []], c: [ats[ats.length - 1], []], mv: ats.map((a) => [a]) } }, n: ats.length, seen: ats[ats.length - 1], first: ats[0], last: ats[ats.length - 1] }; let sum = 0; ats.forEach((a) => { const x = Math.round(a / 6e4); b.s.push(x - sum); sum = x; }); return b; };
  const st = L.newStore(), day = L.dayOf(T); L.loadDay(st, day, { games: { 77: { t: T, h: "A", a: "B", cb: Object.assign(book([T - 2 * H, T - H]), { id: 902 }) }, cb901: { t: T, h: "A", a: "B", cb: Object.assign(book([T - 10 * H, T - 9 * H]), { id: 901 }) } } }); if (st.days.get(day)) { const N = st.days.get(day); ok("both halves are there", !!N[77] && !!N.cb901); L.joinCloudbet(st, { 901: "77" }); const cb = st.days.get(day)[77].cb; same("the older half of a Cloudbet record comes before the newer one", N.cb901 ? "not joined" : [cb.n, cb.first === T - 10 * H, cb.last === T - H, cb.m[9].mv.length], [4, true, true, 4]); }
  same("a look after the start is no good last look", L.coverage({ a: { t: T, sb: { first: T - 5 * H, last: T + H } }, b: { t: T, sb: { first: T - 5 * H, last: T - H / 2 } } }, now).sb.last, 50); }
if (there("worker/picks.js")) { const m = await import("../worker/picks.js"); if (m.newerPick && !there("worker/backend.js")) { const live = { settled: 5, status: "win", p: { created: 10 } }, gone = { status: "deleted", del: 20, settled: 0, p: {} }; same("a deletion wins from a settled copy in another day's file", [m.newerPick(live, gone), m.newerPick(gone, live)], [false, true]); const back = { settled: 0, back: 30, p: { created: 10 } }; same("a pick brought back after it stays", [m.newerPick(back, gone), m.newerPick(gone, back)], [true, false]); } }
{ const all = fs.readdirSync(new URL("../.github/workflows/", import.meta.url)).filter((f) => /\.yml$/.test(f)), dep = all.find((f) => /^deploy-.*worker\.yml$/.test(f)), y = file(".github/workflows/" + dep), jobs = all.flatMap((f) => { const t = file(".github/workflows/" + f), j = t.slice(t.indexOf("\njobs:")).split(/\n(?=  [\w-]+:\s*\n)/).slice(1); return j.filter((x) => /\n    runs-on:/.test(x) && !/\n    timeout-minutes:/.test(x)).map((x) => f + " " + x.trim().split(":")[0]); });
  same("every job has a time limit", jobs, []); same("every question of a job has one", all.filter((f) => file(".github/workflows/" + f).split("\n").some((l) => /\bcurl -/.test(l) && !/--max-time| -m \d/.test(l))), []); ok("one deploy at a time", /\nconcurrency: \{ group: [\w-]+, cancel-in-progress: false \}/.test(y)); ok("every quick test runs before a deploy", /for f in (\$\(grep -LE "playwright\|chromium" tests\/\*\.test\.\*js\)|tests\/\*\.test\.mjs); do/.test(y) && y.search(/for f in/) < y.search(/wrangler[^\n]* deploy /i)); ok("the text about the lock is true", !/has NO lock/.test(y));
  ok("a key that was deleted on GitHub leaves the server too", !/else echo "(::warning::)?CLOUDBET_API_KEY/.test(y)); }
if (there("tools/shadow-run.js")) { const s = file("tools/shadow-run.js"), src = /endRun\((\{[\s\S]*?\})\)\) (?:\{ )?(?:pro|summary|console)/.exec(s); ok("the background run counts a game it could not choose as broken", !!src && /errors: out\.filter\(\(x\) => x\.error \|\| \/[^/]+\/\.test\(x\.skipped/.test(src[1])); if (/newPicks|summary\.picks/.test(s) && !there("shared/ih-formula.js") && /nsynced:/.test(s)) ok("only the picks of this run count as not saved", /createdAt\) >= performance\.timeOrigin/.test(s)); }
console.log(good + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0);
