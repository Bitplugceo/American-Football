/* The PIN screen: two tabs, a double tap, an empty field, a slow first check and a server that cannot check a PIN. Runs the real lock code alone. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import fs from "node:fs";
const src = fs.readFileSync(new URL("../tools/engine-lock.client.js", import.meta.url), "utf8");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x !== undefined ? " — " + JSON.stringify(x) : "")); } };
{ const own = (t) => t.replace(/^.*LOCKED NOTE #.*\n/gm, "").trim(); ok("the page runs this same script", fs.readFileSync(new URL("../index.html", import.meta.url), "utf8").replace(/^.*LOCKED NOTE #.*\n/gm, "").includes(own(src))); }
const browser = await chromium.launch(), ctx = await browser.newContext(), H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
let good = "t2", unlocks = [], answer = null, slow = 0, dataCalls = [];
await ctx.route("**/*", async (r) => {
  const u = new URL(r.request().url()), J = (o, s) => r.fulfill({ status: s || 200, headers: H, contentType: "application/json", body: JSON.stringify(o) });
  if (u.host === "page.test") return r.fulfill({ status: 200, contentType: "text/html", body: "<body><p id=app>app</p><script>window.ENGINE_LOCK_CFG={base:'https://w.test',key:'K',title:'T'}</script><script>" + src + "</script></body>" });
  if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: H });
  if (u.pathname === "/lock/v1/check") { const t = u.searchParams.get("token"); if (slow) await new Promise((x) => setTimeout(x, slow)); return J({ ok: true, configured: true, valid: t === good }); }
  if (u.pathname === "/lock/v1/unlock") { unlocks.push(JSON.parse(r.request().postData()).pin); await new Promise((x) => setTimeout(x, 200)); return answer ? J(answer[0], answer[1]) : J({ ok: true, configured: true, token: good, exp: Date.now() + 36e5 }); }
  dataCalls.push(u.searchParams.get("lk")); return u.searchParams.get("lk") === good ? J({ ok: true, data: 1 }) : J({ ok: false, error: "pin_required" }, 401);
});
const shown = (p) => p.evaluate(() => { const o = document.getElementById("engineLockOverlay"); return !!o && !o.classList.contains("hidden"); });
const err = (p) => p.evaluate(() => document.getElementById("engineLockError").textContent);
const open = async (tok) => { const p = await ctx.newPage(); await p.addInitScript((t) => { if (t && !sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem("K", JSON.stringify({ token: t, exp: Date.now() + 36e5 })); } }, tok); await p.goto("https://page.test/"); await p.waitForTimeout(250); return p; };
/* two tabs: this tab holds an old unlock, the other tab got a new one */
let p = await open("t2"); ok("a valid unlock opens the engine", !(await shown(p)));
await p.evaluate(() => fetch("https://w.test/x").then((r) => r.json())); good = "t3";
await p.evaluate(() => localStorage.setItem("K", JSON.stringify({ token: "t3", exp: Date.now() + 36e5 })));
const d = await p.evaluate(() => fetch("https://w.test/x").then((r) => r.json()));
ok("the other tab's new unlock is taken, no PIN screen", d.data === 1 && !(await shown(p)) && (await p.evaluate(() => JSON.parse(localStorage.getItem("K")).token)) === "t3", d);
await p.close();
/* empty field, double tap */
p = await open("old"); await p.evaluate(() => localStorage.removeItem("K")); await p.reload(); await p.waitForTimeout(250); ok("without an unlock the PIN screen is up", await shown(p));
unlocks = []; await p.click("#engineLockBtn"); ok("an empty field sends nothing and says why", unlocks.length === 0 && /4 to 8 digits/.test(await err(p)));
answer = [{ ok: false, configured: true, wrong: true, triesLeft: 3 }, 403]; await p.fill("#engineLockInput", "9999"); await p.evaluate(() => { const b = document.getElementById("engineLockBtn"); b.click(); b.click(); }); await p.waitForTimeout(400);
ok("a double tap costs one try", unlocks.length === 1 && /Wrong PIN/.test(await err(p)), unlocks);
answer = [{ ok: false, configured: true, error: "lock_guard_unavailable" }, 503]; await p.fill("#engineLockInput", "1234"); await p.click("#engineLockBtn"); await p.waitForTimeout(400);
ok("a server that cannot check is not called a wrong PIN", /can't check your PIN right now/.test(await err(p)), await err(p));
answer = null; await p.fill("#engineLockInput", "1234"); await p.click("#engineLockBtn"); await p.waitForTimeout(400); ok("the right PIN opens the engine", !(await shown(p))); await p.close();
/* the first check answers late, after the PIN was already given */
good = "t9"; slow = 1200; p = await open("t-old"); await p.evaluate(() => window.engineRelock()); await p.fill("#engineLockInput", "1234"); await p.click("#engineLockBtn"); await p.waitForTimeout(1500);
ok("a late answer about the old unlock does not undo the new one", !(await shown(p)) && (await p.evaluate(() => window.__engineLock.token())) === "t9");
await browser.close(); console.log("lock screen: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
