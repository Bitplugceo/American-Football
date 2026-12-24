/* The health page and the red button tell when picks can not be saved: a refusal of the server or a full storage must change the word. Made-up data, nothing leaves the page.
   The same text in American football, baseball and tennis. */
import { createRequire } from "node:module"; const { chromium } = createRequire(import.meta.url)("playwright");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x))); } };
const file = new URL("../index.html", import.meta.url), browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 393, height: 800 } }), errors = []; let answer = 500, asked = 0;
page.on("pageerror", (e) => errors.push(String(e && e.message))); page.on("dialog", (d) => d.dismiss().catch(() => {}));
await page.route("**/*", (r) => { const u = r.request().url(); if (u.startsWith("file:")) return r.continue(); const say = (status, b) => r.fulfill({ status, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }, contentType: "application/json", body: JSON.stringify(b) });
  if (u.includes("/lock/v1/")) return say(200, { ok: true, configured: false, locked: false }); if (/\/(af|bz|tn)\/picks/.test(u) && r.request().method() === "POST") { asked++; return say(answer, { ok: answer === 200 }); } return r.abort(); });
await page.goto(file.href); await page.waitForFunction(() => window.TTAutoParlay || window.BBAutoParlay); await page.waitForTimeout(1200);
await page.evaluate(() => { const o = document.getElementById("engineLockOverlay"); if (o) o.remove(); });
const word = () => page.evaluate(() => { const f = typeof healthHtml === "function" ? healthHtml : tnHealthHtml, d = document.createElement("div"); d.innerHTML = f(); return d.querySelector(".tracker-summary-value").textContent; });
const send = () => page.evaluate(async () => { g_issues.length = 0; g_tracker.picks.splice(0, g_tracker.picks.length, { signature: "s1", eventId: "123", espnId: "123", hid: "9", marketKey: Object.keys(typeof AF_MARKETS !== "undefined" ? AF_MARKETS : typeof BZ_MARKETS !== "undefined" ? BZ_MARKETS : { tg: 1 })[0], resultStatus: "pending", league: "x", eventDate: Date.now() + 36e5, line: 40.5, side: "OVER", pick: "OVER 40.5" }); await syncPicksToWorker(); });
const first = await word(); await send(); const bad = await word(); answer = 200; await send(); const good = await word();
ok("a refusal of the server changes the word", asked >= 2 && first !== "SYNC PROBLEM" && bad === "SYNC PROBLEM" && good !== "SYNC PROBLEM", { asked, first, bad, good });
const r = await page.evaluate(() => { const on = () => document.body.classList.contains("engine-alert"); if (!/SaveFailures > 0/.test(String(setEngineAlert))) return null; const old = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error("full"); }; trackerSave(); const a = on(); setEngineAlert(false); const b = on(); Storage.prototype.setItem = old; trackerSave(); return [a, b, on()]; });
if (r) ok("the alarm of a full storage stays until a save works again", JSON.stringify(r) === "[true,true,false]", r);
ok("no error of the page", !errors.length, errors.slice(0, 3)); await browser.close(); console.log((fail ? "FAIL" : "PASS") + " health page: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
