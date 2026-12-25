/* LOCKED NOTE #246 (LOCKED #246) */
/* The unlock and the length of the PIN on a phone whose storage is full (shared/phone-room.js). The check of the audit fixes of 25 Dec 2026 found that the fix of issue 10
   ("a deleted unlock comes back") kept both out of the large storage altogether, so a full phone asked for the PIN at every start. Both must hold: what is kept is there at
   the next start, and what was deleted stays deleted, also when the app is closed before the large storage has carried it out. Made-up data only. The same file in ice hockey,
   American football, tennis and baseball; basketball keeps its storage in the page itself and passes tests/pin-own-page.test.mjs on a full phone. */
import fs from "node:fs"; import vm from "node:vm";
const root = new URL("../", import.meta.url), page = fs.readFileSync(new URL("index.html", root), "utf8"), src = fs.readFileSync(new URL("shared/phone-room.js", root), "utf8");
const cfg = new Function("return " + /PHONE_ROOM_CFG = (\{[^;]*\});/.exec(page)[1])(), KEY = cfg.name + "_LOCK_TOKEN_V3", NOTE = cfg.name + "_PHONE_ROOM_V1"; let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 300))); } };
class Storage { constructor() { this.m = new Map(); this.quota = Infinity; } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(String(k)) ? this.m.get(String(k)) : null; } removeItem(k) { this.m.delete(String(k)); } clear() { this.m.clear(); }
  setItem(k, v) { k = String(k); v = String(v); let n = k.length + v.length; for (const [a, b] of this.m) if (a !== k) n += a.length + b.length; if (n > this.quota) throw new Error("the storage is full"); this.m.set(k, v); } }
const plain = { set: Storage.prototype.setItem, get: Storage.prototype.getItem, rem: Storage.prototype.removeItem, clr: Storage.prototype.clear };
const large = () => { const data = new Map(), db = { data, open() { const rq = {}; queueMicrotask(() => { rq.result = { createObjectStore() {}, transaction() { const t = {}, work = [];
  t.objectStore = () => ({ put(v, k) { work.push(() => data.set(k, v)); }, delete(k) { work.push(() => data.delete(k)); }, openCursor() { const c = {}, all = [...data]; const next = () => queueMicrotask(() => { const x = all.shift(); c.result = x ? { key: x[0], value: x[1], continue: next } : null; c.onsuccess(); }); next(); return c; } });
  setTimeout(() => { work.forEach((f) => f()); t.oncomplete && t.oncomplete(); }, 1); return t; } }; rq.onsuccess(); }); return rq; } }; return db; };
/* one start of the app: the tab's own storage is new each time, as after closing the app; a start that waits for the large storage begins again by itself */
const start = async (phone) => { Object.assign(Storage.prototype, { setItem: plain.set, getItem: plain.get, removeItem: plain.rem, clear: plain.clr }); const ss = new Storage();
  for (let i = 0; i < 3; i++) { let again = false; const w = { localStorage: phone.ls, sessionStorage: ss, PHONE_ROOM_CFG: cfg, addEventListener() {}, stop() {}, indexedDB: phone.db, location: { pathname: "/", reload() { again = true; } } };
    const c = { window: w, Storage, console, clearTimeout: () => {}, setTimeout: (f, ms) => (ms < 1000 ? setTimeout(f, ms) : 0), document: { addEventListener() {}, get cookie() { return phone.cookie; }, set cookie(v) { phone.cookie = /=1/.test(v) ? v.split(";")[0] : ""; } } };
    vm.createContext(c); vm.runInContext(src, c); await Promise.race([w.phoneRoom.ready, new Promise((r) => setTimeout(r, 60))]); if (!again) return w.phoneRoom; Object.assign(Storage.prototype, { setItem: plain.set, getItem: plain.get, removeItem: plain.rem, clear: plain.clr }); } throw new Error("the start did not come to rest"); };
const phone = { ls: new Storage(), db: large(), cookie: "" }; let room = await start(phone); const token = JSON.stringify({ token: "t".repeat(90), exp: 9e12 });
phone.ls.quota = [...phone.ls.m].reduce((n, [a, b]) => n + a.length + b.length, 0) + 5; /* full but for five characters */
let threw = 0; try { phone.ls.setItem(KEY, token); phone.ls.setItem(KEY + "_LEN", "6"); } catch (_e) { threw = 1; }
ok("a full phone takes the unlock and the length of the PIN", !threw && phone.ls.getItem(KEY) === token && phone.ls.getItem(KEY + "_LEN") === "6"); await room.flush();
room = await start(phone); ok("both are there at the next start, so the PIN is not asked for again", phone.ls.getItem(KEY) === token && phone.ls.getItem(KEY + "_LEN") === "6", [phone.ls.getItem(KEY), phone.ls.getItem(KEY + "_LEN")]);
phone.ls.removeItem(KEY); const left = phone.db.data.has(KEY); room = await start(phone); /* closed before the large storage has deleted it */
ok("a deleted unlock stays deleted, also when the app is closed at once", left && phone.ls.getItem(KEY) === null && phone.ls.getItem(KEY + "_LEN") === "6", [left, phone.ls.getItem(KEY)]); await room.flush(); ok("the large storage has let it go", !phone.db.data.has(KEY));
/* an old copy that no note names: from before the note, or the note is gone */
for (const [what, note] of [["with a note that does not name it", "{}" + " ".repeat(1498)], ["without any note", null]]) { const p = { ls: new Storage(), db: large(), cookie: "" }; if (note) p.ls.setItem(NOTE, note); p.db.data.set(KEY, token); const r = await start(p); await new Promise((x) => setTimeout(x, 90)); await r.flush();
  ok("an old copy of the unlock is thrown away, " + what, p.ls.getItem(KEY) === null && !p.db.data.has(KEY), [...p.db.data.keys()]); }
{ const p = { ls: new Storage(), db: large(), cookie: NOTE + "=1" }; p.db.data.set(KEY, token); p.db.data.set("A_SETTING", "kept"); await start(p); ok("when the note is lost a setting comes back, the unlock does not", p.ls.getItem("A_SETTING") === "kept" && p.ls.getItem(KEY) === null, [p.ls.getItem("A_SETTING"), p.ls.getItem(KEY)]); }
console.log("PIN on a full phone: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
