/* AF-NAMES-V1: the page's saved settings moved from the old engine's names to AF_ / af names. A phone that still holds
   the old keys keeps its mode, PIN lock token and settings: they are copied once to the new names before anything reads
   them, and nothing old is deleted. No visible text names the old engine. Nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); } };
const OLD = ["T", "T_"].join(""), old = ["t", "t"].join("");
const browser = await chromium.launch(); const ctx = await browser.newContext(); const page = await ctx.newPage();
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", (r) => r.request().url().startsWith("file:") ? r.continue() : r.abort());
await page.addInitScript(([OLD, old]) => { if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1");
  localStorage.setItem(OLD + "PRED_MODE_V1", "strong"); localStorage.setItem(OLD + "LOCK_TOKEN_V3", JSON.stringify({ token: "synthetic", exp: Date.now() + 3600e3 }));
  localStorage.setItem(OLD + "NOTIFY_V1", JSON.stringify({ settled: false, ap: true })); localStorage.setItem(old + "LL_nfl", "x");
  localStorage.setItem("AF_AP_RANDOM_V1", "kept"); localStorage.setItem(OLD + "AP_RANDOM_V1", "old"); sessionStorage.setItem(old + "V3AdminKey", "k"); }, [OLD, old]);
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForTimeout(2500);
const R = await page.evaluate(([OLD, old]) => ({ mode: localStorage.getItem("AF_PRED_MODE_V1"), fn: typeof afPredMode === "function" ? afPredMode() : null,
  lock: localStorage.getItem("AF_LOCK_TOKEN_V3"), notify: localStorage.getItem("AF_NOTIFY_V1"), ll: localStorage.getItem("afLL_nfl"), rnd: localStorage.getItem("AF_AP_RANDOM_V1"),
  oldKept: localStorage.getItem(OLD + "PRED_MODE_V1"), admin: sessionStorage.getItem("afV3AdminKey"), lockKey: window.ENGINE_LOCK_CFG && window.ENGINE_LOCK_CFG.key }), [OLD, old]);
ok("mode copied to the new name and used", R.mode === "strong" && R.fn === "strong", JSON.stringify(R));
ok("PIN lock token copied (stays unlocked), the lock reads the new name", !!R.lock && /synthetic/.test(R.lock) && R.lockKey === "AF_LOCK_TOKEN_V3", JSON.stringify(R));
ok("notification settings and per-league keys copied", /"settled":false/.test(R.notify || "") && R.ll === "x");
ok("a value already under the new name is never overwritten", R.rnd === "kept");
ok("old keys are not deleted", R.oldKept === "strong");
ok("session settings copied too", R.admin === "k");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8"), sw = fs.readFileSync(path.join(__dirname, "..", "sw-app.js"), "utf8");
const visible = await page.evaluate(() => document.body.innerText);
ok("no visible text names the old engine", !/table\s*tennis|ping\s*pong/i.test(visible));
ok("no old names left in the page code", !new RegExp("\\b" + OLD + "|\\b" + old + "[A-Z]|\\bg_" + old).test(html.replace(/thebetceo-tabletennis\.dianatiaseca06/g, "")));
ok("notifications say American Football", /"American Football"/.test(sw) && !/table tennis/i.test(sw));
ok("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log("american football names page tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
