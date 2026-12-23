/* The siren of Tracked Picks (Military Raid) in the real page: after one tap its message stands in plain sight below the header, in the list and in the report,
   and at the end it tells what came out. Made-up picks; no network. Run: node tests/raid-message-page.test.mjs */
import { createRequire } from "module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), file = process.env.RAID_PAGE || "file://" + path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 500))); } };
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = []; page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
/* the page's own unlock key only, and only once: on a full phone a second write does not fit */
const key = /"((?:BB|IH|AF|TN)_LOCK_TOKEN_V\d+)"/.exec(fs.readFileSync(fileURLToPath(file), "utf8"))[1];
await page.addInitScript((k) => { try { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 36e5 })); } catch (_e) {} }, key);
await page.route("**/*", (r) => (r.request().url().startsWith("file:") ? r.continue() : r.abort()));
await page.goto(file); await page.waitForFunction(() => typeof triggerTrackerMilitaryRaid === "function"); await page.waitForTimeout(2500);
await page.evaluate(() => { const o = document.getElementById("engineLockOverlay"); if (o) o.remove(); document.getElementById("trackerToggleBtn").click(); }); await page.waitForTimeout(700);
/* every text the message shows, and whether a finger on its place would touch it (nothing lies over it, no button lies under it) */
await page.evaluate(() => { const l = document.getElementById("trackerStatusLabel"); window.__said = []; const look = () => { const t = l.textContent; if (!t) return; const r = l.getBoundingClientRect(); l.style.pointerEvents = "auto";
  const seen = [0.1, 0.5, 0.9].every((x) => [0.25, 0.5, 0.75].every((y) => document.elementFromPoint(r.x + r.width * x, r.y + r.height * y) === l)); l.style.pointerEvents = "none";
  const clash = [...document.querySelectorAll("#trackerModal button")].filter((b) => { const q = b.getBoundingClientRect(); return q.width > 0 && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map((b) => b.id || b.textContent.trim());
  window.__said.push({ t, seen, clash, inside: r.left >= 0 && r.right <= innerWidth }); }; new MutationObserver(look).observe(l, { childList: true, characterData: true, subtree: true }); });
const tap = async () => { await page.evaluate(() => { window.__said.length = 0; }); await page.click("#trackerMilitaryRaidBtn"); await page.waitForFunction(() => window.__said.some((x) => !/PROGRESS/.test(x.t)), null, { timeout: 60000 }); return page.evaluate(() => window.__said.slice()); };
const good = (l) => l.length >= 2 && /RAID IN PROGRESS/.test(l[0].t) && l.every((x) => x.seen && !x.clash.length && x.inside);
const list = await tap(); ok("one tap: the message is seen from start to end", good(list), list); ok("nothing is open: it says so", /^RAID COMPLETE ⚡️ all settled$/.test(list[list.length - 1].t), list);
await page.waitForTimeout(3000); ok("the result can be read for some seconds", await page.evaluate(() => /RAID COMPLETE/.test(document.getElementById("trackerStatusLabel").textContent)));
await page.waitForTimeout(3600); ok("then it goes away", await page.evaluate(() => document.getElementById("trackerStatusLabel").textContent === ""));
const report = await page.evaluate(() => { try { setTrackerModalView("report"); return true; } catch (e) { return String(e); } }); await page.waitForTimeout(500);
if (await page.isVisible("#trackerMilitaryRaidBtn")) { const l = await tap(); ok("the same in the report", report === true && good(l), [report, l]); }
/* the words */
const words = await page.evaluate(() => { const at = (h, s) => ({ at: Date.now() - h * 36e5, resultStatus: s }), of = (n, l) => raidResult(n, l, (p) => p.at), out = [of(2, []), of(2, [at(6, "pending"), at(1, "pending"), at(9, "win")]), of(0, [at(6), at(-5, "pending")]), of(0, [at(1, "pending")])]; Object.defineProperty(navigator, "onLine", { value: false, configurable: true }); out.push(of(0, [at(6, "pending")])); return out; });
ok("the result in words", words.join("|") === "RAID COMPLETE ⚡️ 2 settled|RAID COMPLETE ⚡️ 2 settled, 1 waiting for a score|RAID COMPLETE ⚡️ 1 waiting for a score|RAID COMPLETE ⚡️ all settled|NO INTERNET ⚠️ try again", words);
ok("no error on the page", !errors.length, errors);
await browser.close(); console.log((fail ? "FAIL" : "PASS") + " raid message: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
