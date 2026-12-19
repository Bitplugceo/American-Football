/* TT-LEARN-V1 page side: a prediction on a real SportyBet line (NO PLAY included) is queued as one learning row per
   match and market and sent to the worker in one POST /tt/learn. Synthetic inputs only, nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); } };
const browser = await chromium.launch(); const page = await browser.newPage();
await page.addInitScript(() => { try { localStorage.setItem("TT_LOCK_TOKEN_V3", JSON.stringify({ token: "test", exp: Date.now() + 3600e3 })); } catch (_e) {} });
const errors = [], posts = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", (r) => {
  const u = r.request().url();
  if (u.startsWith("file:")) return r.continue();
  if (/\/tt\/learn$/.test(u.split("?")[0]) && r.request().method() === "POST") { posts.push(JSON.parse(r.request().postData() || "{}")); return r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"added":2,"updated":0,"refused":0}' }); }
  return r.abort();
});
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForTimeout(2500);
const R = await page.evaluate(async () => {
  localStorage.removeItem("TT_LEARN_Q_V1");
  const L = Object.values(TT_LEAGUE_DATA.leagues)[0], f = { eventId: "sr:match:555", start: Date.now() + 3600e3 };
  const thr = effectiveEdge(L, "ft");
  const a = ttLearnRecord(f, L, L.bestOf, "ft", { pick: "NO PLAY", line: 74.5, proj: 75.5, edge: 1, needEdge: thr }, { play: false, odds: { over: 1.85, under: 1.9 } });
  const b = ttLearnRecord(f, L, L.bestOf, "h1", { pick: "UNDER 20.5", side: "UNDER", grade: "A", line: 20.5, proj: 18.5, edge: -2, needEdge: 1.5 }, { play: true, odds: { over: 1.9, under: 1.8 } });
  const late = ttLearnRecord({ eventId: "sr:match:556", start: Date.now() - 1000 }, L, L.bestOf, "ft", { pick: "NO PLAY", line: 74.5, proj: 75, edge: 0.5 }, { play: false });
  const noline = ttLearnRecord(f, L, L.bestOf, "ft", { pick: "NO PLAY", line: NaN, proj: 75, edge: NaN }, { play: false });
  const q = JSON.parse(localStorage.getItem("TT_LEARN_Q_V1") || "{}");
  const sent = await ttLearnFlush(true);
  return { a, b, late, noline, keys: Object.keys(q), rowA: q["sr:match:555|ft"], rowB: q["sr:match:555|h1"], sent, left: Object.keys(JSON.parse(localStorage.getItem("TT_LEARN_Q_V1") || "{}")).length, thr, base: ttEdgeBase(L, "ft") };
});
ok("NO PLAY row with a line is queued", R.a === true && R.rowA && R.rowA.play === false && R.rowA.need > 0 && R.rowA.thr === R.thr && R.rowA.base === R.base, JSON.stringify(R.rowA));
ok("play row keeps its side price", R.b === true && R.rowB.play === true && R.rowB.price === 1.8, JSON.stringify(R.rowB));
ok("started match and missing line are not queued", R.late === false && R.noline === false && R.keys.length === 2);
ok("one POST carries both rows and the queue empties", posts.length === 1 && posts[0].rows.length === 2 && R.sent.sent === 2 && R.left === 0, JSON.stringify(R.sent));
ok("row carries model version and mode", posts[0] && posts[0].rows[0].mv && ["normal", "hard", "strong"].includes(posts[0].rows[0].mode), JSON.stringify(posts[0] && posts[0].rows[0]));
const html = await page.evaluate(() => { g_ttThresh = { thresholds: { leagues: {} }, changelog: [{ at: Date.now(), league: "Czechia - Czech Liga Pro · best of 5", market: "238", from: 4, to: 3.5, action: "lowered", reason: "120 settled rows (60 NO PLAY)" }], counts: { "Czechia - Czech Liga Pro|bo5": { "238": { n: 120, plays: 60, noPlays: 60, status: "lowered" } } }, rules: { minRows: 50 }, tunedAt: Date.now() }; return changeLogHtml(); });
ok("learner change log shows counts with NO PLAY rows and the change", /Learner change log/.test(html) && /120\/50/.test(html) && /4 → 3.5/.test(html) && /lowered/.test(html));
ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log(`learn-page: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
