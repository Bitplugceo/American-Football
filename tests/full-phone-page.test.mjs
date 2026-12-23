/* Browser regression: a phone storage that is full never costs a prediction, a setting or a result. First what shared/phone-room.js does itself, then the page
   tests of this engine once more on a full phone. Synthetic data only. */
import { createRequire } from "module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { spawn } from "node:child_process";
const { chromium } = createRequire(import.meta.url)("playwright"), dir = path.dirname(fileURLToPath(import.meta.url)), html = fs.readFileSync(path.join(dir, "..", "index.html"), "utf8");
const cfg = /PHONE_ROOM_CFG = \{ name: "([A-Z]+)"/.exec(html), N = cfg && cfg[1], KEY = N + "_FULL_TEST_V1", BIG = N + "_FULL_TEST_BIG_V1";
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 900))); } };
const others = fs.readdirSync(dir).filter((f) => /page|view|buffer/.test(f) && /\.(mjs|js)$/.test(f) && f !== path.basename(fileURLToPath(import.meta.url)) && /playwright/.test(fs.readFileSync(path.join(dir, f), "utf8")));
const again = (f) => new Promise((res) => { const p = spawn(process.execPath, ["--require", path.join(dir, "full-phone.cjs"), path.join(dir, f)], { cwd: path.join(dir, "..") }); let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); const t = setTimeout(() => p.kill(), 110000); p.on("close", (code) => { clearTimeout(t); res({ f, code, out }); }); });

const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 390, height: 844 } }), errors = [];
await context.route("**/*", (r) => { const u = r.request().url().split("?")[0]; if (u === "http://phone.test/") return r.fulfill({ status: 200, contentType: "text/html", body: html }); if (u === "http://phone.test/empty") return r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>empty</title>" }); return r.fulfill({ status: 503, contentType: "application/json", body: "{}" }); });
const page = await context.newPage(); page.on("pageerror", (e) => errors.push(String(e)));
const empty = () => page.goto("http://phone.test/empty"), born = () => page.evaluate(() => window.phoneRoom && window.phoneRoom.status().ready && document.readyState === "complete" && document.scripts.length > 5 ? performance.timeOrigin : 0).catch(() => 0);
/* open until the page stands still: it may begin again by itself, for a new version or to wait for the large storage */
const open = async () => { await page.goto("http://phone.test/", { waitUntil: "commit" }); let last = 0, same = 0; for (let i = 0; i < 100 && same < 3; i++) { await new Promise((r) => setTimeout(r, 200)); const t = await born(); same = t && t === last ? same + 1 : 0; last = t; } if (same < 3) throw new Error("the page did not come to rest"); };
const brim = (p) => page.evaluate((p) => { let n = 1 << 20, i = 0; while (n >= 8) { try { localStorage.setItem(p + i++, "f".repeat(n)); } catch (_e) { n >>= 1; } } return i; }, p);
/* what the small storage itself holds, past the protection */
const raw = (k) => page.evaluate((k) => { const f = document.createElement("iframe"); f.src = "about:blank"; document.body.appendChild(f); const v = f.contentWindow.Storage.prototype.getItem.call(localStorage, k); f.remove(); return v; }, k);

await empty(); await page.evaluate(([KEY]) => { localStorage.setItem("BB_PWA_WORKSPACE_V2", "w".repeat(3e6)); localStorage.setItem(KEY, "old"); }, [KEY]); await brim("OTHER_");
await open();
const first = await page.evaluate(async ([KEY]) => { localStorage.setItem(KEY, "new " + "n".repeat(5e4)); return { now: localStorage.getItem(KEY).slice(0, 5), st: window.phoneRoom.status() }; }, [KEY]);
ok("a save that does not fit takes the room of a copy that is loaded again, whichever engine made it", first.now === "new n" && !first.st.large.includes(KEY) && (await raw(KEY) || "").startsWith("new "), first); ok("the copy is gone, nothing else", await raw("BB_PWA_WORKSPACE_V2") === null && (await raw("OTHER_0") || "").length > 0);

await empty(); await brim("MORE_"); await open();
const second = await page.evaluate(async ([KEY, BIG]) => { let threw = 0; try { localStorage.setItem(KEY, "newest " + "n".repeat(6e5)); localStorage.setItem(BIG, "b".repeat(9e5)); localStorage.setItem(KEY + "_GONE", "g".repeat(3e5)); localStorage.removeItem(KEY + "_GONE"); } catch (_e) { threw++; } const now = localStorage.getItem(KEY).slice(0, 6), big = localStorage.getItem(BIG).length; await window.phoneRoom.flush(); return { threw, now, big, st: window.phoneRoom.status() }; }, [KEY, BIG]);
ok("with nothing left to take, a save still works and is read back", !second.threw && second.now === "newest" && second.big === 9e5 && second.st.large.includes(KEY) && second.st.large.includes(BIG), second);
/* the next start: the app's very first line already sees the newest values */
await context.addInitScript(([KEY, BIG]) => { const see = new MutationObserver(() => { if (window.__seen === undefined && window.phoneRoom && document.scripts.length > 3) { window.__seen = [String(localStorage.getItem(KEY)).slice(0, 6), String(localStorage.getItem(BIG)).length, String(localStorage.getItem(KEY + "_GONE"))]; } }); see.observe(document, { childList: true, subtree: true }); }, [KEY, BIG]);
/* the app was closed: the tab's own storage is gone */
const closed = async () => { await empty(); await page.evaluate(() => sessionStorage.clear()); };
await closed(); await open(); const third = await page.evaluate(() => ({ seen: window.__seen, st: window.phoneRoom.status() }));
ok("the next start has them before the app reads anything", third.seen && third.seen[0] === "newest" && third.seen[1] === 9e5 && third.st.waited === true, third); ok("a value taken away does not come back", third.seen && third.seen[2] === "null", third);
await open(); ok("and has them too", (await page.evaluate(() => window.__seen)).join() === "newest,900000,null");
/* room again: everything moves back to the small storage */
await page.evaluate(() => { for (let i = localStorage.length - 1; i >= 0; i--) if (/^(OTHER|MORE)_/.test(localStorage.key(i))) localStorage.removeItem(localStorage.key(i)); });
await open(); await page.evaluate(() => window.phoneRoom.flush()); const fourth = { key: (await raw(KEY) || "").slice(0, 6), big: (await raw(BIG) || "").length, st: await page.evaluate(() => window.phoneRoom.status()) };
ok("once there is room the values move back", fourth.key === "newest" && fourth.big === 9e5 && fourth.st.large.length === 0, fourth);
await closed(); await open(); ok("a start with room does not wait", (await page.evaluate(() => window.phoneRoom.status().waited)) === false);
/* the app was closed before a value reached the large storage, and the note about it cannot be changed because not one character is free */
await closed(); await page.evaluate(([NAME]) => { localStorage.clear(); localStorage.setItem(NAME, JSON.stringify({ k: { LOST_VALUE: 5 }, r: 0 })); }, [N + "_PHONE_ROOM_V1"]); await brim("OTHER_");
let starts = 0; page.on("framenavigated", (f) => { if (f === page.mainFrame()) starts++; }); const rest = await open().then(() => true, () => false);
ok("a start never waits twice, so the app always opens", rest && starts <= 3, { rest, starts });
/* found on 23 Dec 2026: the phone was full before this engine was ever opened, so not even the note about the large storage fits. A learned value was then lost at the next start */
await closed(); await page.evaluate(() => { localStorage.clear(); document.cookie = "x=1"; }); await context.clearCookies(); await brim("OTHER_"); await open();
await page.evaluate(async ([KEY, BIG]) => { localStorage.setItem(KEY, "learnt"); localStorage.setItem(BIG, "b".repeat(9e5)); await window.phoneRoom.flush(); }, [KEY, BIG]);
const noNote = await raw(N + "_PHONE_ROOM_V1"); await open(); const same = await page.evaluate(() => window.__seen); await closed(); await open(); const later = await page.evaluate(() => window.__seen);
await closed(); await page.evaluate(() => { for (let i = localStorage.length - 1; i >= 0; i--) if (/^OTHER_/.test(localStorage.key(i))) localStorage.removeItem(localStorage.key(i)); }); await open(); const roomy = await page.evaluate(() => window.__seen); await closed(); await context.clearCookies();
ok("a phone that was full from the first day keeps what was learned: same tab, app closed, and after room was made", noNote === null && [same, later, roomy].every((x) => x && x[0] === "learnt" && x[1] === 9e5), { noNote, same, later, roomy });
/* found on 23 Dec 2026: the old copy went before the large storage had the new one, so an app closed in that split second lost the setting */
await page.evaluate(([KEY]) => { localStorage.clear(); localStorage.setItem(KEY, "before " + "n".repeat(5e3)); }, [KEY]); await brim("OTHER_"); await open();
const quick = await page.evaluate(async ([KEY]) => { const f = document.createElement("iframe"); f.src = "about:blank"; document.body.appendChild(f); const S = f.contentWindow.Storage.prototype, there = () => String(S.getItem.call(localStorage, KEY)).slice(0, 6); localStorage.setItem(KEY, "after " + "n".repeat(9e3)); const at = there(), now = localStorage.getItem(KEY).slice(0, 5); await window.phoneRoom.flush(); return { at, now, later: there() }; }, [KEY]);
await closed(); await open(); quick.next = (await page.evaluate(() => window.__seen))[0]; await closed(); await page.evaluate(() => localStorage.clear()); await context.clearCookies();
ok("the old copy of a setting stays until the new one is safe", quick.at === "before" && quick.now === "after" && quick.later === "null" && quick.next === "after ", quick);
await open(); ok("then the note is back and a start does not wait", (await raw(N + "_PHONE_ROOM_V1")) !== null && (await page.evaluate(() => window.phoneRoom.status().waited)) === false);
ok("no error on the page", errors.length === 0, errors.slice(0, 3)); await browser.close();

for (let i = 0; i < others.length; i += 4) for (const r of await Promise.all(others.slice(i, i + 4).map(again))) ok(r.f + " on a full phone", r.code === 0, r.out.split("\n").filter((l) => /FAIL|Error/.test(l)).slice(0, 3));
console.log("Full phone tests: " + pass + " passed, " + fail + " failed (" + others.length + " page tests run again)"); if (fail) process.exit(1);
