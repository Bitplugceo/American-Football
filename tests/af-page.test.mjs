/* AF-PREDICT-V1 page side: the five markets (225 Total, 68 1st Half, 227 / 228 team totals, 223 handicap) parsed from
   SportyBet market shapes, predicted through the one shared path (afPredictLegs) and shown in the results table.
   Synthetic numbers only; nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); } };
const browser = await chromium.launch(); const page = await browser.newPage();
await page.addInitScript(() => { try { if (!localStorage.getItem("AF_LEAGUE_TRUST_V1")) localStorage.setItem("AF_LEAGUE_TRUST_V1", JSON.stringify({ ok: true, leagues: {}, fetchedAt: Date.now() })); } catch (_e) {} }); /* the league records are there, as on a phone that has asked the learner; without them every pick is held (tests/league-hold-page.test.mjs) */
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", (r) => r.request().url().startsWith("file:") ? r.continue() : r.abort());
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForTimeout(2500);
const R = await page.evaluate(() => {
  const now = Date.now(), day = 86400e3;
  g_afNumbers.nfl = { n: 200, first: now - 100 * day, last: now - 2 * day, avgTotal: 44, sdTotal: 13.5, avgH1: 21.5, sdH1: 9.5, avgTeam: 22, sdTeam: 9.5, avgTeamH1: 10.75, sdTeamH1: 6.5, sdMargin: 13.5, sdMarginH1: 9, homeEdge: 2, homeEdgeH1: 1, league: "USA - NFL", key: "nfl" };
  const games = (pf, pa) => Array.from({ length: 10 }, (_, i) => ({ id: "g" + i, t: now - (i + 1) * 7 * day, home: i % 2 === 0, ns: false, pf: pf + (i % 3) - 1, pa: pa + (i % 2), pf1: Math.round(pf / 2), pa1: Math.round(pa / 2), oppPF: 22, oppPA: 22, oppPF1: 11, oppPA1: 11 }));
  const gH = games(27, 19), gA = games(18, 24);
  const tot = (id, ln, o, u) => ({ id, specifier: "total=" + ln, status: 0, outcomes: [{ id: "12", desc: "Over " + ln, odds: String(o), isActive: 1 }, { id: "13", desc: "Under " + ln, odds: String(u), isActive: 1 }] });
  const hcp = (x, h, a) => ({ id: 223, specifier: "hcp=" + x, status: 0, outcomes: [{ id: "1714", desc: "Home (" + x + ")", odds: String(h), isActive: 1 }, { id: "1715", desc: "Away (" + (-x) + ")", odds: String(a), isActive: 1 }] });
  const markets = [tot(225, 44.5, 1.9, 1.9), tot(225, 47.5, 2.2, 1.65), tot(68, 21.5, 1.88, 1.92), tot(227, 23.5, 1.9, 1.9), tot(228, 20.5, 1.9, 1.9), hcp(-3.5, 1.9, 1.9), hcp(-6.5, 2.3, 1.6)];
  const ev = { homeTeamName: "Home FC", awayTeamName: "Away FC" };
  const L5 = afLinesFromMarkets(markets, "sr:match:900", ev);
  const odds = Object.assign({ verified: true, fetchedAt: now }, L5);
  const h2h = [0, 1, 2].map((i) => ({ eventId: "m" + i, t: now - (i + 1) * 200 * day, home: 30, away: 14, h1Home: 17, h1Away: 7, ft: 44 + i * 4, h1: 24, tth: 30, tta: 14, hcp: 16 }));
  const res = afPredictLegs({ lg: AF_LEAGUES.nfl, gH, gA, ns: false, odds, h2h, rating: { t: 44.5, d: 17, n: 9, lk: "nfl", trust: { nfl: { t: [0.3, 0.3], d: [0.6, 0.6] }, part: 0 }, open: { nfl: { ft: 1, h1: 1, tth: 1, tta: 1, hcp: 1 } } }, fixture: null, manual: false, learn: false, src: "test" });
  const short = res.rows.map((p) => ({ mk: p.marketKey, pick: p.pick, side: p.side, line: p.line, proj: p.proj, edge: p.edge, grade: p.grade, priced: Object.keys(p).filter((k) => /odds|price|^ev$/i.test(k)), mid: p.midLine, book: p.book && [p.book.marketId, p.book.specifier, p.book.outcomeId].join("|"), reason: p.pick === "NO PLAY" ? p.reason : "" }));
  const lines = Object.fromEntries(Object.entries(L5).map(([k, v]) => [k, v && v.line]));
  const hh = window.__afEngineBridge.h2hEvidence(h2h, "hcp", "OVER", 3.5);
  const hhT = window.__afEngineBridge.h2hEvidence(h2h, "ft", "UNDER", 44.5);
  /* the home Run renders the five rows */
  const table = document.getElementById("results"); table.style.display = "table"; table.innerHTML = "";
  renderRows(table, res.rows.map((p) => Object.assign({}, p)), AF_LEAGUES.nfl, "Home FC", "Away FC", leagueStats(AF_LEAGUES.nfl));
  return { lines, short, why: res.why, hh: hh.status + " " + hh.support + "/" + hh.n, hhT: hhT.status + " " + hhT.support + "/" + hhT.n, tableRows: table.querySelectorAll("tr").length, tableText: table.textContent };
});
console.log(JSON.stringify(R.short));
ok("all five SportyBet lines parsed (hcp as home margin)", R.lines.ft === 44.5 && R.lines.h1 === 21.5 && R.lines.tth === 23.5 && R.lines.tta === 20.5 && R.lines.hcp === 3.5, JSON.stringify(R.lines));
ok("one row per market", R.short.length === 5 && ["ft", "h1", "tth", "tta", "hcp"].every((k) => R.short.some((x) => x.mk === k)));
const by = Object.fromEntries(R.short.map((x) => [x.mk, x]));
ok("strong home attack: home team total is OVER", by.tth.pick.startsWith("OVER"), JSON.stringify(by.tth));
ok("weak away attack: away team total is UNDER", by.tta.pick.startsWith("UNDER"), JSON.stringify(by.tta));
ok("home far better: handicap picks HOME", /^HOME [+-]\d/.test(by.hcp.pick) && by.hcp.side === "OVER" && /^223\|hcp=-?\d+(\.\d+)?\|1714$/.test(by.hcp.book || ""), JSON.stringify(by.hcp));
ok("played picks carry an exact SportyBet selection, and no row holds a price", R.short.filter((x) => x.pick !== "NO PLAY").every((x) => x.book) && R.short.every((x) => !x.priced.length));
ok("same-market H2H on the home margin", R.hh === "PASS 3/3" && R.hhT === "FAIL 1/3", R.hh + " / " + R.hhT);
ok("results table shows the five markets", R.tableRows >= 5 && /Home Team Total/.test(R.tableText) && /Handicap/.test(R.tableText), R.tableText);
ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log((fail ? "FAIL" : "PASS") + " af-page: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
