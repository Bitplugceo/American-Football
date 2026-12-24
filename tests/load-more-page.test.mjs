/* Tracked Picks draws 50 picks at a time, and always every open one. Nothing leaves the page. */
import { createRequire } from "module"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), file = "file://" + path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 900))); } };
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.addInitScript(() => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 36e5 })); } catch (_e) {} });
await page.route("**/*", (r) => (r.request().url().startsWith("file:") ? r.continue() : r.request().url().includes("/lock/v1/") ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"locked":false}' }) : r.abort()));
await page.goto(file); await page.waitForFunction(() => typeof settlePick === "function" && !!window.engineRule, null, { timeout: 60000 });
const rows = () => page.evaluate(() => [document.querySelectorAll("#trackerModal tbody [data-match-open]").length, [...document.querySelectorAll("#trackerModal tbody button")].some((b) => b.textContent === "Load More")]);
const fill = (open, done) => page.evaluate(([open, done]) => { const now = Date.now(); window.__trackerRenderLimit = 50; g_tracker.picks = Array.from({ length: open + done }, (_, k) => { const id = "sr:match:" + (5000 + k), wait = k < open; return { signature: id + "|ft", eventId: id, homeTeam: "Home " + k, awayTeam: "Away " + k, league: "USA - NFL", leagueKey: "nfl", marketKey: "ft", market: "Total Points", side: "OVER", pick: "OVER 44.5", line: 44.5, grade: "B", prob: 0.56, resultStatus: wait ? "pending" : "win", actual: wait ? undefined : 10, eventDate: wait ? now + (k + 1) * 6e4 : now - 36e5 - k * 1000, createdAt: now - 864e5, settledAt: wait ? undefined : now }; }); renderTracker(); }, [open, done]);
await page.evaluate(() => { document.getElementById("trackerModal").classList.add("open"); g_trackerView = "picks"; }).catch(() => {});
await fill(0, 120); let r = await rows(); ok("50 of 120 are drawn, with the button", r[0] === 50 && r[1], r);
const more = () => page.evaluate(() => [...document.querySelectorAll("#trackerModal tbody button")].find((b) => b.textContent === "Load More").click());
await more(); r = await rows(); ok("50 more", r[0] === 100 && r[1], r); await more(); r = await rows(); ok("then all, without the button", r[0] === 120 && !r[1], r);
await fill(80, 40); r = await rows(); ok("every open pick is drawn at once", r[0] === 90 && r[1], r);
await fill(0, 12); r = await rows(); ok("few picks: no button", r[0] === 12 && !r[1], r);
ok("no page errors", errors.length === 0, errors.slice(0, 3)); await browser.close(); console.log((fail ? "FAIL" : "PASS") + " load more: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
