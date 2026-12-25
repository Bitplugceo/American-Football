/* Browser regression: nothing on the page waits for anything it does not need. Lines show while the stats are still
   loading, Run pressed early starts by itself once, a saved prediction (NO PLAY included) fills Auto Parlay without a
   request or a new prediction, it is dropped as soon as something it was made from changes, and an automatic pick from the
   worker reaches Auto Parlay with its win chance. Synthetic data only, nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import zlib from "node:zlib"; import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 900))); } };
const DAY = 864e5, DAY_END = Math.ceil((Date.now() + 36e5) / DAY) * DAY - 36e5, KO = Math.min(Date.now() + 2 * 36e5, DAY_END - 5000); /* always today in the page's day (UTC+1), so the league is listed late in the evening too */
const tot = (id, l, fav) => ({ id: String(id), specifier: "total=" + l, status: 0, favourite: fav, outcomes: [{ id: "12", isActive: 1, desc: "Over " + l }, { id: "13", isActive: 1, desc: "Under " + l }] });
const hcp = (x, fav) => ({ id: "223", specifier: "hcp=" + x, status: 0, favourite: fav, outcomes: [{ id: "1714", isActive: 1, desc: "Home (" + x + ")" }, { id: "1715", isActive: 1, desc: "Away (" + -x + ")" }] });
const markets = [tot(225, 43.5, 0), tot(225, 44.5, 1), tot(225, 45.5, 0), tot(68, 21.5, 1), tot(227, 23.5, 1), tot(228, 20.5, 1), hcp(-3.5, 1)];
const event = { eventId: "sr:match:900", homeTeamName: "Kansas City Chiefs", awayTeamName: "New England Patriots", homeTeamId: "sr:competitor:1", awayTeamId: "sr:competitor:2", estimateStartTime: KO, status: 0, matchStatus: "Not start", markets, lk: "nfl", src: "cloudbet", cbId: "1", checkedAt: Date.now(), espn: { id: "401", home: "12", away: "17" } };
const games = (pf, pa) => Array.from({ length: 10 }, (_, i) => ({ id: "g" + pf + i, t: Date.now() - (i + 1) * 7 * DAY, home: i % 2 === 0, opp: "9", oppName: "X", pf: pf + (i % 3) - 1, pa: pa + (i % 2), pf1: Math.round(pf / 2), pa1: Math.round(pa / 2) }));
const F = require("../shared/af-formula.js"), last = (pf, pa) => Array.from({ length: 10 }, (_, i) => [500 + pf * 20 + i, Math.floor(Date.now() / 1000) - (i + 1) * 7 * 86400, 9, i % 2 === 0 ? 1 : 0, pf + (i % 3) - 1, pa + (i % 2), Math.round(pf / 2), Math.round(pa / 2)]), all = { ft: 1, h1: 1, tth: 1, tta: 1, hcp: 1 };
const ratings = zlib.gzipSync(JSON.stringify({ v: 1, id: F.ID + "/132s4l9", at: Date.now(), trust: { nfl: { t: [0.3, 0.3], d: [0.6, 0.6] }, part: 0 }, open: { nfl: all }, numbers: { nfl: { n: 200, first: Date.now() - 100 * DAY, last: Date.now() - DAY, avgTotal: 44, sdTotal: 13.5, avgH1: 21.5, sdH1: 9.5, avgTeam: 22, sdTeam: 9.5, sdMargin: 13.5, homeEdge: 2 } }, games: [[401, Math.floor(KO / 1000), 12, 17, "nfl", 44.5, 17, 0, 9, last(27, 19), last(18, 24), []]], past: null }));
let calls = [], slow = 0;
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.addInitScript(() => { try { if (!localStorage.getItem("AF_LEAGUE_TRUST_V1")) localStorage.setItem("AF_LEAGUE_TRUST_V1", JSON.stringify({ ok: true, leagues: {}, fetchedAt: Date.now() })); } catch (_e) {} }); /* the league records are there, as on a phone that has asked the learner; without them every pick is held (tests/league-hold-page.test.mjs) */
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.addInitScript(() => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 36e5 })); } catch (_e) {} });
const json = (r, b, status = 200) => r.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(b) });
await page.route("**/*", async (r) => {
  const u = r.request().url(); if (u.startsWith("file:")) return r.continue();
  const p = new URL(u).pathname; calls.push(p);
  if (p.includes("/lock/v1/")) return json(r, { ok: true, locked: false });
  if (/\/list$/.test(p)) return json(r, { bizCode: 10000, data: [{ id: "", key: "nfl", name: "NFL", categoryName: "USA", at: Date.now(), events: [event] }] });
  if (p === "/af/ratings") { if (slow) await new Promise((s) => setTimeout(s, slow)); return r.fulfill({ status: 200, contentType: "application/gzip", headers: { "access-control-allow-origin": "*" }, body: ratings }); }
  if (p === "/af/history") { if (slow) await new Promise((s) => setTimeout(s, slow)); return json(r, { ok: true, home: games(27, 19), away: games(18, 24), opponents: {}, numbers: { n: 200, first: Date.now() - 100 * DAY, last: Date.now() - DAY, avgTotal: 44, sdTotal: 13.5, avgH1: 21.5, sdH1: 9.5, avgTeam: 22, sdTeam: 9.5, avgTeamH1: 10.75, sdTeamH1: 6.5, sdMargin: 13.5, sdMarginH1: 9, homeEdge: 2, homeEdgeH1: 1 } }); }
  if (p === "/af/h2h") { if (slow) await new Promise((s) => setTimeout(s, slow)); return json(r, { ok: true, meetings: [] }); }
  return r.abort();
});
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForFunction(() => window.TTAutoParlay && typeof afRequestRun === "function", { timeout: 40000 }); await page.waitForTimeout(1500);

/* 1. lines at once, stats still loading, Run queued */
slow = 2500; calls = [];
const A = await page.evaluate(async () => {
  engineRule.setMode("normal");
  window.__runs = 0; const real = runEngine; runEngine = function () { window.__runs++; window.__hist = !!(AppState.hist && AppState.hist.gH.length); return real.apply(this, arguments); };
  const ls = document.getElementById("leagueSelect"); ls.value = "nfl"; clearInputs();
  AppState.fixtures = afSportyListRows(await sportyTT("list?league=nfl", 1, 9000), curLeague()).filter((f) => f.start > Date.now());
  const s = document.getElementById("fixtureSelect"); s.innerHTML = '<option value="">-</option><option value="0">KC</option>'; s.value = "0";
  const t0 = performance.now(); onFixtureSelect();
  while (!document.getElementById(AF_LINE_IDS.ft[0]).value && performance.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 20));
  const line = document.getElementById(AF_LINE_IDS.ft[0]).value, lineMs = performance.now() - t0;
  const p = [afRequestRun(), afRequestRun(), afRequestRun()], early = window.__runs;
  const done = await Promise.all(p);
  return { n: AppState.fixtures.length, line, lineMs, early, runs: window.__runs, done, hist: window.__hist, text: document.getElementById("results").textContent };
});
ok("the line is on screen while the stats still load", A.line === "44.5" && A.lineMs < 1500, A);
ok("Run pressed early is remembered, not refused", A.early === 0 && A.runs === 1 && A.hist === true, A);
ok("only the last press runs", JSON.stringify(A.done) === "[false,false,true]", A.done);
ok("the result is on screen", /Home Team Total/.test(A.text) && !/Predicting as soon/.test(A.text), A.text);

/* 2. Auto Parlay: first a prediction, then the saved one */
slow = 0; calls = [];
const G = `(() => { const f = AppState.fixtures[0]; return { key: "k", value: f.eventId, sportyBetIds: f.sportyBetIds, bookEventId: f.bookEventId, home: f.home, away: f.away, eventDate: f.start, dayKey: TTAutoParlay._t.dayKeyOf(new Date(f.start + 3600000).getUTCDate() === new Date(Date.now() + 3600000).getUTCDate() ? 0 : 1), league: "nfl", espnId: f.espnId, homeEspn: f.homeEspn, awayEspn: f.awayEspn, status: "pending", verifiedEvent: f.verifiedEvent, marketCheckedAt: f.marketCheckedAt, eligible: true }; })()`;
const one = (prep) => page.evaluate(async ({ G, prep }) => {
  const T = TTAutoParlay._t; T.ctx.want = true; if (prep) (0, eval)(prep);
  const g = (0, eval)(G); await T.predictOne(g);
  return { status: g.status, src: g.src || "", err: g.err, legs: (g.marketResults || []).map((x) => ({ mk: x.mk, pick: x.pick, line: x.line, grade: x.grade, p: x.pSide, book: !!x.book, no: x.no, odds: Object.keys(x).some((k) => /odds|price/i.test(k)) })), alts: (g.alts || []).length };
}, { G, prep });
const reads = () => calls.filter((p) => p === "/af/history" || p === "/af/h2h" || /event$/.test(p)).length;
const wipe = "g_tracker.picks.length = 0; ";
const first = await one(wipe + "afSavedMap(); g_afSaved = {}; localStorage.removeItem(AF_SAVED_KEY)");
ok("without a saved prediction the match is predicted", first.status === "play" && first.src === "" && first.legs.length === 5, first);
ok("no price in any leg", first.legs.every((l) => !l.odds), first.legs);
calls = [];
const again = await one(wipe);
ok("the second time it comes from the saved prediction, without a request", again.src === "tracked" && again.status === "play" && reads() === 0, { again, calls });
const cmp = (r) => JSON.stringify(r.legs.map((l) => [l.mk, l.pick, l.line, l.pick === "NO PLAY" ? "" : l.grade]).sort());
ok("same picks, lines and grades as the prediction itself (NO PLAY included)", cmp(first) === cmp(again) && again.legs.some((l) => l.pick === "NO PLAY"), [first.legs, again.legs]);
const saved = await page.evaluate(() => JSON.stringify(afSavedMap()));
const restore = "g_afSaved = " + saved + "; " + wipe;
const np = await one(restore + "Object.values(g_afSaved).forEach((x) => { x.fin = Object.assign({}, x.fin, { pick: false, grade: '', why: 'Below threshold' }); })");
ok("a match that is all NO PLAY is not predicted again either", np.src === "tracked" && np.status === "noplay" && np.alts === 0, np);

/* 3. anything it was made from changed: predicted again */
const used = (prep) => page.evaluate(({ restore, prep }) => { (0, eval)(restore); (0, eval)(prep || "0"); const f = AppState.fixtures[0], r = afSavedRowsFor(f, afLinesFromMarkets(f.markets, f.eventId, f.verifiedEvent.ev), AF_LEAGUES.nfl); return !!r; }, { restore, prep });
ok("unchanged: used", await used() === true);
ok("main line moved: not used", await used("g_afSaved['sr:match:900|ft'].line = 45.5") === false);
ok("other mode: not used", await used("Object.values(g_afSaved).forEach((x) => { x.mode = 'meetings-form-1'; })") === false);
ok("other model version: not used", await used("g_afSaved['sr:match:900|h1'].mv = 'old'") === false);
ok("minimum edge changed: not used", await used("g_afSaved['sr:match:900|ft'].thr += 0.5") === false);
ok("league pause changed: not used", await used("g_afSaved['sr:match:900|ft'].fin.why = 'LEAGUE PAUSED: x'") === false);
ok("too old: not used", await used("Object.values(g_afSaved).forEach((x) => { x.at = Date.now() - AF_SAVED_MAX_AGE_MS - 1; })") === false);
ok("one listed market without a saved prediction: not used", await used("delete g_afSaved['sr:match:900|hcp']") === false);

/* 4. an automatic pick from the worker carries its win chance and fills Auto Parlay */
calls = [];
const W = await one(wipe + "g_afSaved = {}; localStorage.removeItem(AF_SAVED_KEY); g_tracker.picks.push({ signature: 'sr:match:900|tth', eventId: 'sr:match:900', eventDate: AppState.fixtures[0].start, createdAt: Date.now(), marketKey: 'tth', side: 'OVER', pick: 'OVER 23.5', line: 23.5, grade: 'A', prob: 0.66, edge: 4, autoPick: true, src: 'shadow', resultStatus: 'pending' })");
ok("a worker pick fills the table with its win chance, without a request", W.src === "tracked" && W.status === "play" && W.legs[0].p === 0.66 && reads() === 0, W);

/* 5. grade C is tracked only when C is the chosen lowest grade */
const cAt = async (min) => { await one("TTAutoParlay._state().cfg.minGrade = '" + min + "'; " + restore + "Object.values(g_afSaved).forEach((x) => { if (x.fin.pick) x.fin.grade = 'C'; })"); return page.evaluate(() => { const n = g_tracker.picks.length; TTAutoParlay._state().cfg.minGrade = "B"; return n; }); };
const cB = await cAt("B"), cC = await cAt("C");
ok("grade C is tracked only when C is the chosen lowest grade", cB === 0 && cC > 0, { cB, cC });
ok("no page errors", errors.length === 0, errors.slice(0, 3));
await browser.close();
console.log((fail ? "FAIL" : "PASS") + " af instant page: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
