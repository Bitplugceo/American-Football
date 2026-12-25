/* AF-NOPRICE-LINE-V1 page side: a line listed without a price (SportyBet suspended it, or Cloudbet lists it without one,
   as it did for every American football line on 21 Dec 2026) is still the market's line: picked, predicted and booked by
   its ids, never given a price. The markets are the real Cloudbet answer (tests/fixtures/cloudbet-nfl-20261221.json)
   turned into SportyBet markets by worker/cb-fallback.js; the team history numbers are synthetic. Nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const C = await import("../worker/cb-fallback.js");
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "cloudbet-nfl-20261221.json"), "utf8"));
const markets = C.sbMarketsFromCloudbet(fx.event, false, { home: "Kansas City Chiefs", away: "New England Patriots" });
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); } };
const browser = await chromium.launch(); const page = await browser.newPage();
await page.addInitScript(() => { try { if (!localStorage.getItem("AF_LEAGUE_TRUST_V1")) localStorage.setItem("AF_LEAGUE_TRUST_V1", JSON.stringify({ ok: true, leagues: {}, fetchedAt: Date.now() })); } catch (_e) {} }); /* the league records are there, as on a phone that has asked the learner; without them every pick is held (tests/league-hold-page.test.mjs) */
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", (r) => r.request().url().startsWith("file:") ? r.continue() : r.abort());
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForTimeout(2500);
const R = await page.evaluate((markets) => {
  const now = Date.now(), day = 86400e3;
  g_afNumbers.nfl = { n: 200, first: now - 100 * day, last: now - 2 * day, avgTotal: 44, sdTotal: 13.5, avgH1: 21.5, sdH1: 9.5, avgTeam: 22, sdTeam: 9.5, avgTeamH1: 10.75, sdTeamH1: 6.5, sdMargin: 13.5, sdMarginH1: 9, homeEdge: 1.5 };
  const games = (pf, pa) => Array.from({ length: 10 }, (_, i) => ({ id: "g" + i, t: now - (i + 1) * 7 * day, home: i % 2 === 0, ns: false, pf: pf + (i % 3) - 1, pa: pa + (i % 2), pf1: Math.round(pf / 2), pa1: Math.round(pa / 2), opp: "o" + i }));
  const ev = { homeTeamName: "Kansas City Chiefs", awayTeamName: "New England Patriots" };
  const L5 = afLinesFromMarkets(markets, "sr:match:71516172", ev);
  const lines = Object.fromEntries(Object.entries(L5).map(([k, v]) => [k, v && { line: v.line, keys: Object.keys(v), ob: v.overBook, ub: v.underBook }]));
  /* one open 225 line among the unopened ones becomes the main line */
  const mixed = markets.concat([{ id: "225", specifier: "total=44.5", status: 0, outcomes: [{ id: "12", isActive: 1, desc: "Over 44.5" }, { id: "13", isActive: 1, desc: "Under 44.5" }] }]);
  const mx = pickMainLine(mixed, "ft", "sr:match:71516172", ev);
  /* no favourite: the middle listed line */
  const bare = [37.5, 38.5, 39.5].map((x) => ({ id: "225", specifier: "total=" + x, status: 2, outcomes: [{ id: "12", isActive: 0, desc: "Over " + x }, { id: "13", isActive: 0, desc: "Under " + x }] }));
  const mid = pickMainLine(bare, "ft", "sr:match:1", ev);
  const noIds = pickMainLine([{ id: "225", specifier: "total=40.5", status: 2, outcomes: [{ desc: "Over 40.5" }, { desc: "Under 40.5" }] }], "ft", "sr:match:1", ev);
  engineRule.setMode("normal");
  const res = afPredictLegs({ lg: AF_LEAGUES.nfl, gH: games(27, 19), gA: games(18, 24), ns: false, odds: Object.assign({ verified: true, fetchedAt: now }, L5), h2h: [0, 1, 2].map((i) => ({ eventId: "m" + i, t: now - (i + 1) * 200 * day, home: 30, away: 17, h1Home: 17, h1Away: 7, ft: 47 + i * 3, h1: 24, tth: 30, tta: 17, hcp: 13 })), rating: { t: 47, d: 11, n: 9, lk: "nfl", trust: { nfl: { t: [0.3, 0.3], d: [0.6, 0.6] }, part: 0 }, open: { nfl: { ft: 1, h1: 1, tth: 1, tta: 1, hcp: 1 } } }, fixture: null, manual: false, learn: false, src: "test" });
  const rows = res.rows.map((p) => ({ mk: p.marketKey, pick: p.pick, line: p.line, mid: p.midLine, priced: Object.keys(p).some((k) => /odds|price|^ev$/i.test(k)), book: p.book && [p.book.marketId, p.book.specifier, p.book.outcomeId].join("|") }));
  return { lines, mx: mx && { line: mx.line }, mid: mid && mid.line, noIds, bookable: afLineBookable(L5.ft), rows };
}, markets);
ok("all five markets get a line from the unpriced Cloudbet answer", ["ft", "h1", "tth", "tta", "hcp"].every((k) => R.lines[k]), JSON.stringify(R.lines));
ok("Cloudbet's main lines are taken: total 37, 1st half 18.5, team totals 24.5 / 13.5", R.lines.ft.line === 37 && R.lines.h1.line === 18.5 && R.lines.tth.line === 24.5 && R.lines.tta.line === 13.5, JSON.stringify(R.lines));
ok("handicap main line: home -10.5 kept as margin 10.5 (page convention)", R.lines.hcp.line === 10.5);
ok("a line holds no price field", Object.values(R.lines).every((l) => !l.keys.some((k) => /odds|price|over$|under$/i.test(k))), JSON.stringify(R.lines.ft));
ok("booking ids are the SportyBet ones", R.lines.ft.ob.marketId === "225" && R.lines.ft.ob.specifier === "total=37" && R.lines.ft.ob.outcomeId === "12" && R.lines.ft.ub.outcomeId === "13" && R.lines.hcp.ob.outcomeId === "1714" && R.lines.hcp.ob.specifier === "hcp=-10.5");
ok("a line without a price counts as bookable", R.bookable === true);
ok("an open line wins over lines not opened yet", R.mx && R.mx.line === 44.5, JSON.stringify(R.mx));
ok("no favourite: the middle listed line", R.mid === 38.5, String(R.mid));
ok("outcomes without ids: no line (no line = NO PLAY)", R.noIds === null);
ok("the prediction runs on all five unpriced lines", R.rows.length === 5 && R.rows.every((r) => Number.isFinite(r.line)), JSON.stringify(R.rows));
const played = R.rows.filter((r) => r.pick !== "NO PLAY");
ok("a line without a price is played (no price gate): total OVER from the main line 37 when our total is 47", played.some((r) => r.mk === "ft" && r.mid === 37 && r.line < 37 && r.book === "225|total=" + r.line + "|12"), JSON.stringify(R.rows));
ok("played picks carry the line's booking ids and no price", played.length > 0 && played.every((r) => r.book) && R.rows.every((r) => !r.priced), JSON.stringify(R.rows));
ok("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log("american football no-price line page tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
