/* RESULTS-VIEW-V1: the 📊 icon in the Tracked Picks header opens a hidden Results table (Won/Lost/Pending, one main
   pick per game plus its backups, actual result, grade) that can be filtered to chosen leagues. Test data only. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); } };
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 400, height: 860 } });
await page.addInitScript(() => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 3600e3 })); } catch (_e) {} });
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", (r) => r.request().url().startsWith("file:") ? r.continue() : r.request().url().includes("/lock/v1/") ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"locked":false}' }) : r.abort());
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForTimeout(5000);
const real = await page.evaluate(() => { try { return { n: window.ResultsView._build().length, ok: true }; } catch (e) { return { ok: false, e: String(e) }; } });
ok("reads the real tracked-picks pool without error", real.ok, JSON.stringify(real));
ok("the 📊 icon is in the Tracked Picks header", await page.evaluate(() => !!document.querySelector("#trackerModal .tracker-head-actions #trackerResultsBtn")));
ok("the Results table is hidden until the icon is tapped", await page.evaluate(() => getComputedStyle(document.getElementById("rvOverlay")).display === "none"));
await page.evaluate(() => {
  const d = new Date(); d.setHours(19, 0, 0, 0); const t = d.getTime(), y = t - 864e5;
  const P = (o) => Object.assign({ resultStatus: "pending", grade: "B", edge: 1 }, o);
  g_tracker.picks.length = 0;
  g_tracker.picks.push(
    P({ prob: 0.82, signature: "s1", eventId: "e1", leagueKey: "nfl", league: "USA - NFL", homeTeam: "Chiefs", awayTeam: "Bills", eventDate: t, marketKey: "ft", market: "Total Points", pick: "OVER 45.5", line: 45.5, side: "OVER", resultStatus: "win", actual: 47, grade: "A", edge: 3 }),
    P({ prob: 0.81, signature: "s2", eventId: "e1", leagueKey: "nfl", league: "USA - NFL", homeTeam: "Chiefs", awayTeam: "Bills", eventDate: t, marketKey: "h1", market: "1st Half Total", pick: "OVER 21.5", line: 21.5, side: "OVER", resultStatus: "win", actual: 24 }),
    P({ prob: 0.75, signature: "s3", eventId: "e1", leagueKey: "nfl", league: "USA - NFL", homeTeam: "Chiefs", awayTeam: "Bills", eventDate: t, marketKey: "hcp", market: "Handicap", pick: "HOME -3.5", line: 3.5, side: "OVER", resultStatus: "win", actual: 7, score: "27 - 20" }),
    P({ prob: 0.6, signature: "s4", eventId: "e2", leagueKey: "ncaaf", league: "USA - NCAA", homeTeam: "Novak", awayTeam: "Svoboda", eventDate: t, marketKey: "ft", market: "Total Points", pick: "UNDER 74.5", line: 74.5, side: "UNDER", resultStatus: "loss", actual: 79 }),
    P({ signature: "s9", eventId: "e9", leagueKey: "ncaaf", league: "USA - NCAA", homeTeam: "Oldgame", awayTeam: "Svoboda", eventDate: y, marketKey: "ft", market: "Total Points", pick: "UNDER 74.5", line: 74.5, side: "UNDER", resultStatus: "loss", actual: 79 }),
    P({ prob: 0.9, signature: "s5", eventId: "e3", leagueKey: "ncaaf", league: "USA - NCAA", homeTeam: "Dvorak", awayTeam: "Cerny", eventDate: t, marketKey: "ft", market: "Total Points", pick: "OVER 74.5", line: 74.5, side: "OVER" }),
    P({ signature: "s6", eventId: "e4", leagueKey: "ncaaf", league: "USA - NCAA", homeTeam: "X", awayTeam: "Y", eventDate: t, marketKey: "ft", market: "Total Points", pick: "LEAN OVER 74.5", lean: true }),
    P({ signature: "s7", eventId: "e5", leagueKey: "ncaaf", league: "USA - NCAA", homeTeam: "Z", awayTeam: "W", eventDate: t, marketKey: "ft", market: "Total Points", pick: "OVER 74.5", resultStatus: "superseded" })
  );
});
await page.evaluate(() => document.getElementById("trackerResultsBtn").click());
const v = await page.evaluate(() => {
  const ov = document.getElementById("rvOverlay"); const rows = Array.from(ov.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.cells).map((c) => c.textContent.trim()));
  return { shown: getComputedStyle(ov).display !== "none", cards: Array.from(ov.querySelectorAll(".rv-card b")).map((b) => b.textContent), rows };
});
ok("tapping the icon opens the table", v.shown);
ok("Won / Lost / Pending count one main pick per game (lean and retracted picks left out)", JSON.stringify(v.cards) === '["1","1","1"]', JSON.stringify(v.cards));
const main = v.rows.find((r) => /Chiefs vs Bills/.test(r[0])) || [];
ok("main pick: Total Points OVER 45.5, actual 47 points, WON", /OVER 45\.5/.test(main[1]) && /^Total points : 47$/.test(main[2]) && main[3] === "WON", JSON.stringify(main));
ok("main picks only by default (no backups); yesterday's game left out", !v.rows.some((r) => r[0] === "Backup") && !v.rows.some((r) => /Oldgame/.test(r[0])) && v.rows.length === 3, JSON.stringify(v.rows.map((r) => r[0])));
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="mode"][data-m="all"]').click());
const va = await page.evaluate(() => { const ov = document.getElementById("rvOverlay"); return { cards: Array.from(ov.querySelectorAll(".rv-card b")).map((b) => b.textContent), rows: Array.from(ov.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.cells).map((c) => c.textContent.trim())) }; });
ok("All picks: backups listed and every pick counted (3 won, 1 lost, 1 pending)", JSON.stringify(va.cards) === '["3","1","1"]', JSON.stringify(va.cards));
const order = v.rows.map((r) => r[0]);
ok("games run by start time, then by the main pick's Win% (Auto Parlay order)", /Dvorak/.test(order[0]) && /Chiefs/.test(order[1]) && /Novak/.test(order[2]), JSON.stringify(order));
const iMain = va.rows.findIndex((r) => /Chiefs vs/.test(r[0]));
ok("backups follow in Win% order (highest first)", va.rows[iMain + 1] && va.rows[iMain + 1][0] === "Backup" && va.rows[iMain + 1][1].indexOf("1st Half Total") === 0, JSON.stringify(va.rows[iMain + 1]));
const bks = va.rows.filter((r) => r[0] === "Backup");
ok("two backups under it: 1st half OVER 21.5 = 24 points, HOME -3.5 = Chiefs won by 7 : 27 - 20", bks.length === 2 && bks.some((r) => /21\.5/.test(r[1]) && /^1st half points : 24$/.test(r[2])) && bks.some((r) => /Chiefs -3\.5/.test(r[1]) && /^Chiefs won by 7 : 27 - 20$/.test(r[2])), JSON.stringify(bks));
ok("lost and pending games show LOST / PENDING", v.rows.some((r) => /Novak/.test(r[0]) && r[3] === "LOST") && v.rows.some((r) => /Dvorak/.test(r[0]) && r[3] === "PENDING"));
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="mode"][data-m="main"]').click());
ok("the 🏷️ sits alone in the middle of the Results header", await page.evaluate(() => { const h = document.querySelector("#rvOverlay .rv-head"), t = h.querySelector('[data-rv="ftoggle"]'); const hr = h.getBoundingClientRect(), tr = t.getBoundingClientRect(); return t.textContent.trim() === "🏷️" && Math.abs((tr.left + tr.right) / 2 - (hr.left + hr.right) / 2) < 30; }));
/* league filter */
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="ftoggle"]').click());
const chips = await page.evaluate(() => Array.from(document.querySelectorAll("#rvOverlay .rv-chip")).map((c) => c.textContent));
ok("league chips list every league with its game count", chips.length === 3 && chips[0] === "All leagues (3)" && chips.some((c) => /\(2\)$/.test(c)) && chips.some((c) => /\(1\)$/.test(c)), JSON.stringify(chips));
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="lg"][data-lg="nfl"]').click());
const f = await page.evaluate(() => ({ cards: Array.from(document.querySelectorAll("#rvOverlay .rv-card b")).map((b) => b.textContent), games: document.querySelectorAll("#rvOverlay tr.rv-main").length, saved: localStorage.getItem("af_results_leagues_v1") }));
ok("choosing one league shows only its games and counts", JSON.stringify(f.cards) === '["1","0","0"]' && f.games === 1 && f.saved === '["nfl"]', JSON.stringify(f));
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="lg"][data-lg="ncaaf"]').click());
const f2 = await page.evaluate(() => ({ cards: Array.from(document.querySelectorAll("#rvOverlay .rv-card b")).map((b) => b.textContent), games: document.querySelectorAll("#rvOverlay tr.rv-main").length }));
ok("adding a second league shows both", JSON.stringify(f2.cards) === '["1","1","1"]' && f2.games === 3, JSON.stringify(f2));
ok("the league list fills the page below the header", await page.evaluate(() => { const r = document.getElementById("rvLgPanel").getBoundingClientRect(); return r.bottom >= window.innerHeight - 2 && getComputedStyle(document.getElementById("rvLgPanel")).overflowY === "auto"; }));
ok("header: plain Results title, 🏷️ with no box", await page.evaluate(() => { const h = document.querySelector("#rvOverlay .rv-head"), t = h.querySelector(".rv-tag"), cs = getComputedStyle(t); return h.firstElementChild.textContent === "Results" && cs.borderTopWidth === "0px" && cs.backgroundColor === "rgba(0, 0, 0, 0)"; }));
const grid = await page.evaluate(() => { const c = Array.from(document.querySelectorAll("#rvOverlay .rv-grid .rv-chip")).map((b) => Math.round(b.getBoundingClientRect().top)); return { n: c.length, firstRow: c.filter((y) => y === c[0]).length }; });
ok("league chips sit 3 to a row", grid.n === 3 && grid.firstRow === 3, JSON.stringify(grid));
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="fclose"]').click());
ok("✕ on the league list hides all the leagues", await page.evaluate(() => !document.querySelector("#rvLgPanel").classList.contains("open") && document.querySelectorAll("#rvOverlay .rv-chip").length === 0));
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="ftoggle"]').click());
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="all"]').click());
await page.evaluate(() => document.querySelector('#rvOverlay [data-rv="close"]').click());
ok("✕ closes it", await page.evaluate(() => getComputedStyle(document.getElementById("rvOverlay")).display === "none"));
ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log((fail ? "FAIL" : "PASS") + " af-results-view: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
