/* Checks for the fixes made from the owner's list of 2,475 issues ("Audit issue N" in LOCKED-NOTES.md). Made-up data only, nothing is sent anywhere. */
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
console.log(good + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0);
