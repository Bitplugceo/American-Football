/* Browser test: a running game settles nothing, neither on the phone nor on the server; and the tracked table shows a handicap like the other engines: the home side's line
   in the column "Line", the picked team with its own line in the column "Pick". Synthetic scores only; every request is aborted. */
import { createRequire } from "module"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { validFinal } from "../worker/espn.js";
const { chromium } = createRequire(import.meta.url)("playwright"), file = "file://" + path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 500))); } };
const row = (o) => Object.assign({ id: "1", t: Date.now() - 36e5, st: "in", done: false, void: false, hs: 7, as: 3, q: [[7, 3], [0, 0], [0, 0], [0, 0]], qt: [7, 3], h: { id: "10" }, a: { id: "20" } }, o);
ok("server: a running game with zeros for later quarters is no final", validFinal(row()) === false); ok("server: the finished game is", !!validFinal(row({ done: true, st: "post", hs: 24, as: 17, q: [[7, 3], [7, 7], [3, 0], [7, 7]], qt: [24, 17] })));
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.addInitScript(() => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 36e5 })); } catch (_e) {} });
await page.route("**/*", (r) => (r.request().url().startsWith("file:") ? r.continue() : r.request().url().includes("/lock/v1/") ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"locked":false}' }) : r.abort()));
await page.goto(file); await page.waitForFunction(() => typeof settlePick === "function" && typeof renderTracker === "function", null, { timeout: 60000 }); await page.waitForTimeout(1500);
const R = await page.evaluate((run) => {
  const P = (mk, side, line, o) => Object.assign({ signature: mk + side + line, eventId: "e" + side + line, leagueKey: "nfl", league: "USA - NFL", homeTeam: "Chiefs", awayTeam: "Bills", hid: "10", eventDate: Date.now() + 36e5, createdAt: Date.now(), marketKey: mk, market: mk === "hcp" ? "Handicap" : "1st Half Total", side, line, pick: afPickText(mk, side, line), grade: "B", edge: 1, prob: 0.6, resultStatus: "pending" }, o);
  const h1 = P("h1", "UNDER", 21.5), out = { running: [settlePick(h1, run), h1.resultStatus] };
  g_tracker.picks.length = 0; g_tracker.picks.push(P("hcp", "OVER", 3.5), P("hcp", "UNDER", 3.5), P("hcp", "OVER", -1.5), P("hcp", "UNDER", -1.5), P("h1", "UNDER", 21.5)); const before = JSON.stringify(g_tracker.picks.map((p) => [p.line, p.pick]));
  const btn = document.getElementById("openTrackerBtn"); document.getElementById("trackerModal").style.display = "block"; renderTracker();
  out.rows = [...document.querySelectorAll("#trackerModal .tracker-delete-pick-btn")].map((x) => { const td = x.closest("td"); return td.previousElementSibling.textContent.trim() + " | " + x.textContent.trim(); }).sort(); out.same = JSON.stringify(g_tracker.picks.map((p) => [p.line, p.pick])) === before;
  const s = P("hcp", "UNDER", 3.5); settlePick(s, Object.assign({}, run, { done: true, st: "post", hs: 20, as: 17, q: [[7, 3], [7, 7], [3, 0], [3, 7]], qt: [20, 17] })); out.settled = [s.resultStatus, s.actual]; return out;
}, row());
ok("phone: a running game settles nothing", R.running[0] === false && R.running[1] === "pending", R.running);
ok("handicaps: home side's line in the column, the picked team with its own line in the pick", JSON.stringify(R.rows) === JSON.stringify(["-3.5 | Bills +3.5", "-3.5 | Chiefs -3.5", "1.5 | Bills -1.5", "1.5 | Chiefs +1.5", "21.5 | UNDER 21.5"]), R.rows);
ok("only the picture changed, not what is saved", R.same); ok("and a handicap still settles on the saved line (Chiefs by 3: Bills +3.5 wins)", R.settled.join() === "win,3", R.settled); ok("no error on the page", errors.length === 0, errors.slice(0, 3));
await browser.close(); console.log("Early settlement and handicap table tests: " + pass + " passed, " + fail + " failed"); if (fail) process.exit(1);
