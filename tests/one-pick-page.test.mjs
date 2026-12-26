/* The bookmaker's line moves during the day, on the real page: the pick made first stays the one that counts on every screen, a later run writes no second row and changes nothing in
   the first, each screen says what a new bet may still do, and a chosen league fills Auto Parlay by itself. Synthetic data only, nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 900))); } };
const DAY = 864e5, DAY_END = Math.ceil((Date.now() + 36e5) / DAY) * DAY - 36e5, KO = Math.min(Date.now() + 2 * 36e5, DAY_END - 5000); /* always today in the page's day (UTC+1), so the league is listed late in the evening too */
const tot = (id, l, fav) => ({ id: String(id), specifier: "total=" + l, status: 0, favourite: fav, outcomes: [{ id: "12", isActive: 1, desc: "Over " + l }, { id: "13", isActive: 1, desc: "Under " + l }] });
const hcp = (x, fav) => ({ id: "223", specifier: "hcp=" + x, status: 0, favourite: fav, outcomes: [{ id: "1714", isActive: 1, desc: "Home (" + x + ")" }, { id: "1715", isActive: 1, desc: "Away (" + -x + ")" }] });
let FT = 44.5; const rest = [tot(68, 21.5, 1), tot(227, 23.5, 1), tot(228, 20.5, 1), hcp(-3.5, 1)], FTS = [38.5, 44.5, 45.5, 46, 51.5], marketsNow = () => FTS.map((l) => tot(225, l, l === FT ? 1 : 0)).concat(rest);
const event = { eventId: "sr:match:900", homeTeamName: "Kansas City Chiefs", awayTeamName: "New England Patriots", homeTeamId: "sr:competitor:1", awayTeamId: "sr:competitor:2", estimateStartTime: KO, status: 0, matchStatus: "Not start", lk: "nfl", src: "cloudbet", cbId: "1", checkedAt: Date.now(), espn: { id: "401", home: "12", away: "17" } };
const games = (pf, pa) => Array.from({ length: 10 }, (_, i) => ({ id: "g" + pf + i, t: Date.now() - (i + 1) * 7 * DAY, home: i % 2 === 0, opp: "9", oppName: "X", pf: pf + (i % 3) - 1, pa: pa + (i % 2), pf1: Math.round(pf / 2), pa1: Math.round(pa / 2) }));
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
  if (/\/list$/.test(p)) return json(r, { bizCode: 10000, data: [{ id: "", key: "nfl", name: "NFL", categoryName: "USA", at: Date.now(), events: [Object.assign({}, event, { markets: marketsNow(), checkedAt: Date.now() })] }] });
  if (p === "/af/history") { if (slow) await new Promise((s) => setTimeout(s, slow)); return json(r, { ok: true, home: games(27, 19), away: games(18, 24), opponents: {}, numbers: { n: 200, first: Date.now() - 100 * DAY, last: Date.now() - DAY, avgTotal: 44, sdTotal: 13.5, avgH1: 21.5, sdH1: 9.5, avgTeam: 22, sdTeam: 9.5, avgTeamH1: 10.75, sdTeamH1: 6.5, sdMargin: 13.5, sdMarginH1: 9, homeEdge: 2, homeEdgeH1: 1 } }); }
  if (p === "/af/h2h") { if (slow) await new Promise((s) => setTimeout(s, slow)); return json(r, { ok: true, meetings: [] }); }
  return r.abort();
});
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForFunction(() => window.TTAutoParlay && typeof afRequestRun === "function", { timeout: 40000 }); await page.waitForTimeout(1500);

await page.evaluate(async () => { engineRule.setMode("normal");
  AppState.fixtures = afSportyListRows(await sportyTT("list?league=nfl", 1, 9000), AF_LEAGUES.nfl).filter((f) => f.start > Date.now());
  window.T = {
    f: () => AppState.fixtures[0], id: () => { const f = T.f(); return [f.bookEventId, f.eventId, f.sourceEventId].map((x) => String(x || "")).find((x) => /^sr:match:/.test(x)) || String(f.eventId); },
    save: (line, side, play, edge, minAgo) => { const L = { league: AF_LEAGUES.nfl.name, key: "nfl" }, at = Date.now() - minAgo * 6e4, main = { ft: line, h1: 21.5, tth: 23.5, tta: 20.5, hcp: 3.5 }; g_afSaved = {};
      AF_ACTIVE_MARKETS.forEach((mk) => { const ft = mk === "ft", ln = main[mk], e = ft ? edge : 0.4; g_afSaved[T.id() + "|" + mk] = { id: T.id(), lk: "nfl", mk, t: T.f().start, at, mv: AF_MODEL_VERSION, mode: engineRule.tag(), line: ln, thr: effectiveEdge(L, mk), need: effectiveEdge(L, mk), proj: ln + e, edge: e, fin: { pick: ft && play, grade: ft && play ? "B" : "", side: ft ? side : "OVER", line: ln, edge: e, p: ft ? 0.6 : 0.51, push: 0, why: "test", h2h: null } }; }); },
    pick: (side, line, hAgo, auto) => { const real = Date.now, f = T.f(); window.AF_SHADOW = auto === true; AppState.fixture = f; Date.now = () => real() - hAgo * 36e5; try { trackPicks([{ marketKey: "ft", mk: "ft", name: "Total", side, line, pick: side + " " + line, grade: "B", pSide: 0.6, proj: line + (side === "OVER" ? 6 : -6), edge: side === "OVER" ? 6 : -6 }], AF_LEAGUES.nfl, f.home, f.away); } finally { Date.now = real; window.AF_SHADOW = undefined; } },
    seen: async () => { AppState.fixture = null; _cache.clear(); await TTAutoParlay.fillReady(); renderTracker(); await new Promise((r) => setTimeout(r, 1000)); return { table: document.getElementById("apAllWrap").textContent.replace(/\s+/g, " "), rows: g_tracker.picks.filter((p) => p.marketKey === "ft").map((p) => (p.nowOff ? "NO PLAY " + p.nowLine : p.pick) + " " + p.resultStatus), row: [...document.querySelectorAll("#trackedPicksBody tr")].map((x) => x.textContent.replace(/\s+/g, " ")).join("//"), notes: [...document.querySelectorAll(".line-note")].filter((x) => !x.closest("#apModal")).map((x) => x.textContent), status: Object.values(TTAutoParlay._state().games).map((g) => [g.status, g.src, g.err, g.marketLines && g.marketLines.ft]) }; }
  }; g_tracker.picks = []; });
const need = await page.evaluate(() => effectiveEdge({ league: AF_LEAGUES.nfl.name, key: "nfl" }, "ft"));

/* 1. a chosen league fills the table by itself */
await page.evaluate(() => { TTAutoParlay._state().cfg.leagues = []; document.getElementById("trackerAutoParlayBtn").click(); }); await page.waitForTimeout(1500);
await page.evaluate(() => { T.save(44.5, "OVER", true, 6, 3); TTAutoParlay._state().cfg.leagues = ["nfl"]; document.getElementById("apLeagueDone").click(); });
let t = ""; for (let i = 0; i < 40; i++) { await page.waitForTimeout(200); t = await page.evaluate(() => document.getElementById("apAllWrap").textContent); if (/OVER 44\.5/.test(t)) break; }
ok("the ready prediction of the chosen league stands there without Predict", /OVER 44\.5/.test(t) && calls.filter((p) => /history|h2h/.test(p)).length === 0, [t, await page.evaluate(() => Object.values(TTAutoParlay._state().games).map((g) => [g.status, g.err]))]);
ok("filling the table writes nothing into the tracker", await page.evaluate(() => g_tracker.picks.length === 0));

/* 2. the owner's day: 44.5 in the morning, 38.5 five hours later, 51.5 and the other side at night */
await page.evaluate(() => { T.pick("OVER", 44.5, 9, true); T.pick("OVER", 38.5, 4, true); T.pick("UNDER", 51.5, 0.1, true); T.pick("UNDER", 51.5, 0, false); });
FT = 51.5; await page.evaluate(() => T.save(51.5, "UNDER", true, -7, 2)); let a = await page.evaluate(() => T.seen());
ok("one pick for the game and market; the line ran away and it is NO PLAY and leaves the tracker at once, never the other side", JSON.stringify(a.rows) === '["NO PLAY 51.5 pending"]' && !a.notes.length && a.row === "" && await page.evaluate(() => !ResultsView._build().length) && !/too late|max |min \d/.test(a.row + a.table), a);
ok("Auto Parlay offers neither the old one nor the new side", !/UNDER 51\.5/.test(a.table) && !/^OVER 44\.5/.test(a.table) && a.status[0][0] === "noplay", a);
FT = 45.5; await page.evaluate(() => T.save(45.5, "OVER", true, 6, 1)); a = await page.evaluate(() => T.seen()); a = await page.evaluate(() => T.seen()); ok("45.5 and still played: the table stands on 45.5 on both screens, the first line in small letters", /OVER 45\.5 🔒Opening line 44\.5/.test(a.table) && a.rows[0] === "OVER 45.5 pending" && a.notes.join() === "Opening line 44.5", [need, a]); ok("the lock stands in the tracker too, 4px on purpose", /45\.5\s*🔒/i.test(a.row) && await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#trackedPicksBody .lock") || document.body.appendChild(Object.assign(document.createElement("i"), { className: "none", style: "font-size:1px" }))).fontSize)) === 4, a.row);
ok("the numbers of the new line, and the Worker is told", await page.evaluate(() => { const p = g_tracker.picks[0]; return p.line === 45.5 && p.edge === 6 && p.prob === 0.6 && p.grade === "B" && p.openLine === 44.5 && p.synced === false; }));
FT = 46; a = await page.evaluate(() => T.seen()); ok("the bookmaker's list at 46: half a step in the pick's favour, so nothing changes", a.rows[0] === "OVER 45.5 pending", a);
FT = 38.5; await page.evaluate(() => T.save(38.5, "OVER", true, 6, 0.5)); a = await page.evaluate(() => T.seen());
ok("a big move against the pick: it leaves both screens at once", !/NO PLAY|45\.5/.test(a.table) && a.row === "" && !a.notes.length && a.rows[0] === "NO PLAY 38.5 pending" && a.status[0][0] === "noplay", a);

/* 3. a run on the main page is the newest answer */
const box = await page.evaluate(() => [["UNDER", 51.5, -7], ["OVER", 44.5, 6]].map(([side, line, edge]) => { const t = afOnePick.boxLine({ marketKey: "ft", side, line, edge, needEdge: 3, pick: side + " " + line, pSide: 0.6, grade: "B" }, [T.f().eventId]), p = g_tracker.picks[0]; return [t, p.nowOff ? "NO PLAY" : p.pick]; }));
ok("the result box says what became of the pick, and the pick follows", /^The line moved from 44\.5 to 51\.5 and is not playable any more: NO PLAY now$/.test(box[0][0]) && box[0][1] === "NO PLAY" && box[1][0] === "" && box[1][1] === "OVER 44.5", box);
const h = await page.evaluate(() => [["OVER", 3.5, 5.5, 5], ["UNDER", 3.5, 2.5, -5]].map(([side, line, now, edge]) => { const p = { eventId: "x", marketKey: "hcp", side, line, pick: (side === "OVER" ? "HOME -" : "AWAY +") + line, resultStatus: "pending", eventDate: Date.now() + 36e5, createdAt: Date.now() - 36e5, edge, needEdge: 3 }; afOnePick.step(p, { at: Date.now(), line: -now, side: side === "OVER" ? "home" : "away", plays: true, edge: edge * 0.8, need: 3, win: 0.6 }); return [p.pick, p.line, p.openLine, afOnePick.short(p)].join("|"); }));
ok("a handicap is written from the picked side", h[0] === "HOME -5.5|5.5|3.5|Opening line -3.5" && h[1] === "AWAY +2.5|2.5|3.5|Opening line +3.5", h);
/* the copy of the Worker: the newest move counts; NO PLAY at the start goes out once the Worker knows it */
ok("the older copy changes nothing, the newer one does", await page.evaluate(() => { const p = Object.assign({}, g_tracker.picks[0], { movedAt: 100 }), old = afOnePick.take(p, { side: p.side, movedAt: 50, line: 40.5 }), now = afOnePick.take(p, { side: p.side, movedAt: 200, line: 45.5, pick: "OVER 45.5", openLine: 44.5, prob: 0.58, grade: "B" }); return old === false && now === true && p.line === 45.5 && p.movedAt === 200; }));
const gone = await page.evaluate(async () => { const keep = JSON.stringify(g_tracker.picks[0]), p = g_tracker.picks[0], out = []; Object.assign(p, { nowOff: true, nowLine: 51.5, eventDate: Date.now() - 6e4, synced: false, espnId: "401", hid: "17" }); afOnePick.follow(); out.push(g_tracker.picks.length); p.synced = true; afOnePick.follow(); out.push(g_tracker.picks.length); g_tracker.picks = [JSON.parse(keep)]; return out; }); ok("NO PLAY when the game starts: it goes out and never counts", gone.join() === "1,0", gone);

/* 4. forget everything: the table stays empty until leagues are chosen or Predict is tapped */
FT = 44.5; await page.evaluate(() => { T.save(44.5, "OVER", true, 6, 0.1); window.confirm = () => true; _cache.clear(); document.getElementById("apForget").click(); });
const held = async () => page.evaluate(async () => { const out = [], look = (w) => { const W = document.getElementById("apAllWrap"); out.push([w, W.querySelectorAll("tbody tr").length, /All predictions are forgotten/.test(W.textContent)]); }, rest = (ms) => new Promise((r) => setTimeout(r, ms)); look("at once"); await rest(1500); look("later");
  document.getElementById("apClose").click(); document.getElementById("trackerAutoParlayBtn").click(); await rest(900); look("opened again"); const was = engineRule.mode(); engineRule.setMode(was === "hard" ? "normal" : "hard"); await rest(500); engineRule.setMode(was); await rest(900); look("mode changed"); return out; });
const empty = await held(); ok("after forgetting, the table is empty and nothing fills it by itself", empty.every((x) => x[1] === 0 && x[2] === true), empty);
await page.evaluate(() => document.getElementById("apLeagueDone").click());
for (let i = 0; i < 40; i++) { await page.waitForTimeout(200); t = await page.evaluate(() => document.getElementById("apAllWrap").textContent); if (/OVER 44\.5/.test(t)) break; }
ok("leagues chosen again bring the ready games", /OVER 44\.5/.test(t), t); ok("no page errors", errors.length === 0, errors.slice(0, 3));
await browser.close(); console.log((fail ? "FAIL" : "PASS") + " american football one pick, moving lines: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
