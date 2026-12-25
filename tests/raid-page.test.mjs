/* The Military Raid (the siren in Tracked Picks) in the real page, the same test in all five engines: one tap settles the games that are over, shows the ones that are on, does it in a few
   seconds with many games, and its message stands inside the header as it always did. Made-up games and a made-up network that answers after a quarter of a second.
   Run: node tests/raid-page.test.mjs */
import { createRequire } from "module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), file = process.env.RAID_PAGE || "file://" + path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html"), html = fs.readFileSync(fileURLToPath(file), "utf8");
const key = /"((?:BB|IH|AF|TN)_LOCK_TOKEN_V\d+)"/.exec(html)[1], E = key.slice(0, 2), H = 36e5, T0 = Date.now(), LAG = 250;
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + E + " " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 700))); } };
/* a slow answer is slower than the raid waits, but inside the time one request may take */
const sum = (l) => l.reduce((a, b) => a + b, 0), iso = (t) => new Date(t).toISOString();
/* ---- the made-up games: h = hours since the start */
const G = {}, add = (id, o) => { G[id] = Object.assign({ id: String(id) }, o); };
if (E === "BB") { for (let i = 0; i < 12; i++) add(401700100 + i, { h: 5, lg: "nba", over: 1 }); add(401700005, { h: 1, lg: "nba" }); add(401700006, { h: 1, lg: "nba", as: "sr:match:50000011" }); for (let i = 0; i < 6; i++) add(60000100 + i, { h: 1, lg: "argentina_liga_argentina", sr: 1 }); add(60000200, { h: 1, lg: "argentina_liga_argentina", sr: 1, as: "sr:match:50000012" }); add(60000300, { h: 4, lg: "argentina_liga_argentina", sr: 1, over: 1 }); }
if (E === "IH") { for (let i = 0; i < 12; i++) add(60000100 + i, { h: 5, sr: 1, over: 1 }); for (let i = 0; i < 12; i++) add(60000200 + i, { h: 1, sr: 1 }); }
if (E === "AF") { for (let i = 0; i < 4; i++) add(401800100 + i, { h: 4, lg: "nfl", over: 1, as: "sr:match:7000010" + i }); add(401800005, { h: 1, lg: "nfl", as: "sr:match:70000200" }); add(401800006, { h: 1, lg: "ncaaf", as: "sr:match:70000201" }); }
if (E === "TN") { for (let i = 0; i < 12; i++) add("sr:match:" + (60000100 + i), { h: 5, over: 1 }); add("sr:match:60000200", { h: 1 }); }
const all = Object.values(G), idOf = (g) => g.as || g.id, overs = all.filter((g) => g.over).map(idOf), lives = all.filter((g) => !g.over).map(idOf);
/* ---- the made-up network */
const Q = E === "AF" ? [[7, 3], [10, 7], [3, 0], [7, 14]] : [[30, 25], [28, 29], [31, 26], [27, 30]];
const espn = (g) => { const q = g.over ? Q : Q.slice(0, 2), side = (id, n, i, ho) => ({ id, homeAway: ho, team: { id, displayName: n }, score: String(sum(q.map((x) => x[i]))), linescores: q.map((x) => ({ value: x[i], displayValue: String(x[i]) })) }), t = iso(T0 - g.h * H);
  return { id: g.id, date: t, status: { period: g.over ? 4 : 2, displayClock: "5:00", type: { completed: !!g.over, state: g.over ? "post" : "in", name: g.over ? "STATUS_FINAL" : "STATUS_IN_PROGRESS", description: g.over ? "Final" : "In Progress", detail: "x" } }, competitors: [side("2", "Test Bears", 0, "home"), side("14", "Mock Wolves", 1, "away")] }; };
const team = (id, name) => ({ _id: id, uid: id, name, mediumname: name, abbr: name.slice(0, 3) });
const sr = (g) => { const ih = E === "IH", tn = E === "TN", per = ih ? [[2, 0], [1, 1], [1, 1]] : tn ? [[6, 4], [7, 5]] : Q, on = g.over ? per : per.slice(0, 2), res = tn ? { home: 2, away: 0, winner: "home" } : { home: sum(on.map((x) => x[0])), away: sum(on.map((x) => x[1])), winner: "home" };
  return { _id: Number(String(g.id).replace("sr:match:", "")), _utid: ih ? 234 : 34496, _seasonid: 9, time: { uts: Math.floor((T0 - g.h * H) / 1000) }, teams: { home: team(2, "Test Bears"), away: team(14, "Mock Wolves") }, matchstatus: g.over ? "result" : "live", p: g.over ? 0 : 2, periodlength: ih ? 20 : 10, numberofperiods: ih ? 3 : 4, status: g.over ? { _id: 100, name: "Ended" } : ih ? { _id: 2, name: "2nd period" } : { _id: 14, name: "2nd quarter" }, result: res, periods: Object.fromEntries(on.map((x, i) => ["p" + (i + 1), { home: x[0], away: x[1] }])), timeinfo: { played: "900", running: true } }; };
const answer = (u) => { let m;
  if ((m = /scoreboard\?[^ ]*dates=(\d{8})/.exec(u))) { const lg = /mens-college|college-football/.test(u) ? "ncaaf" : "n"; return { events: all.filter((g) => !g.sr && (g.lg || "").startsWith(lg)).map((g) => ({ id: g.id, date: espn(g).date, status: espn(g).status, competitions: [espn(g)] })) }; }
  if ((m = /summary\?event=(\d+)/.exec(u))) return G[m[1]] && !G[m[1]].sr ? { header: { id: m[1], competitions: [espn(G[m[1]])] }, boxscore: {} } : null;
  if ((m = /match_info\/(\d+)/.exec(u))) { const g = G[m[1]] || G["sr:match:" + m[1]]; return g ? { doc: [{ event: "match_info", data: E === "BB" ? sr(g) : { match: sr(g) } }] } : null; }
  if ((m = /realid\?ids=([\d,]+)/.exec(u))) return { ids: Object.fromEntries(m[1].split(",").map((n) => [n, all.find((g) => g.as === "sr:match:" + n)]).filter((x) => x[1]).map(([n, g]) => [n, g.sr ? { sr: g.id, espn: "" } : { sr: "", espn: g.id }])) };
  if (/\/sporty\/live/.test(u)) return { bizCode: 10000, data: { tournaments: [{ events: all.filter((g) => !g.over).map((g) => ({ eventId: g.id, status: 1, startTime: T0 - g.h * H, matchStatus: "2nd set", setScore: "1:0", gameScore: ["6:4", "3:2"], pointScore: "30:15" })) }] } };
  if (/\/(af|tn)\/picks/.test(u)) return { ok: true, rows: [] };
  if (/\/cloud-sync/.test(u)) return { ok: true, state: null };
  return null; };
/* ---- the page */
const browser = await chromium.launch();
const open = async (net) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = [], seen = { most: 0, now: 0 }; page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.addInitScript((k) => { try { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 36e6 })); } catch (_e) {} }, key);
  await page.route("**/*", async (r) => {
    const u = decodeURIComponent(r.request().url()), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, json = (o) => r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(o) });
    if (/^(file:|http:\/\/localhost)/.test(u)) return r.continue(); if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors }); if (u.includes("/lock/v1/")) return json({ ok: true, locked: false });
    const mode = net.mode; if (mode === "off") return r.abort(); const o = answer(u); if (!o) return r.fulfill({ status: 404, headers: cors, contentType: "application/json", body: "{}" });
    seen.now++; seen.most = Math.max(seen.most, seen.now); await new Promise((f) => setTimeout(f, mode === "slow" && !/picks/.test(u) ? (E === "BB" ? 4500 : 7500) : LAG)); seen.now--; return json(o).catch(() => {}); });
  await page.goto(file); await page.waitForFunction(() => typeof triggerTrackerMilitaryRaid === "function" && window.engineRaid); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = document.getElementById("engineLockOverlay"); if (o) o.remove(); });
  await page.evaluate(([E, games]) => {
    const base = (g) => ({ homeTeam: "Test Bears", awayTeam: "Mock Wolves", marketKey: E === "TN" ? "tg" : "ft", side: "OVER", resultStatus: "pending" }), t = (g) => Date.now() - g.h * 36e5;
    if (E === "BB" || E === "IH") { const lg = E === "IH" ? Array.from(document.getElementById("leagueSelect").options).map((x) => x.value).find((v) => v && isTrackerSupportedLeague(v) && getLeagueRegulationPeriods(v) === 3) || "ih_234" : "";
      g_trackerState.activePicks = games.map((g) => Object.assign(base(g), { pickId: "p" + g.id, id: "p" + g.id, eventId: g.as || g.id, league: lg || g.lg, line: E === "IH" ? 4.5 : 220.5, pick: "OVER", predictionText: "OVER " + (E === "IH" ? 4.5 : 220.5), teamAName: "Test Bears", teamBName: "Mock Wolves", homeTeamId: "2", awayTeamId: "14", homeId: "2", awayId: "14", eventDate: new Date(t(g)).toISOString(), createdAt: new Date(t(g) - 36e5).toISOString() })); g_trackerState.archivedPicks = []; }
    else g_tracker.picks = games.map((g) => Object.assign(base(g), { signature: "s" + g.id, eventId: g.as || g.id, espnId: g.id, hid: "2", lk: g.lg, leagueKey: g.lg || "atp", league: E === "AF" ? "USA - NFL" : "ATP Doha", cat: "ATP", bo: 3, line: E === "TN" ? 20.5 : 44.5, pick: "OVER " + (E === "TN" ? 20.5 : 44.5), market: "Total", modelVersion: "x", eventDate: t(g), createdAt: t(g) - 36e5, synced: true }));
    document.getElementById("trackerToggleBtn").click();
  }, [E, all]); await page.waitForTimeout(900);
  /* what the message says, and whether it stands inside the header, over no word and no button */
  await page.evaluate(() => { const l = document.getElementById("trackerStatusLabel"); window.__said = []; const look = () => setTimeout(() => { const t = l.textContent; if (!t) return; const r = l.getBoundingClientRect(), h = l.parentNode.getBoundingClientRect(), hit = (b) => { const q = b.getBoundingClientRect(); return q.width > 0 && getComputedStyle(b).visibility !== "hidden" && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; };
    l.style.pointerEvents = "auto"; const seen = [0.1, 0.5, 0.9].every((x) => document.elementFromPoint(r.x + r.width * x, r.y + r.height / 2) === l); l.style.pointerEvents = "none";
    window.__said.push({ t, seen, inside: r.top >= h.top && r.bottom <= h.bottom && r.left >= 0 && r.right <= innerWidth, clash: [...document.querySelectorAll("#trackerModal button,#trackerHeadTitle")].filter(hit).map((b) => b.id || b.textContent), mid: Math.abs((r.left + r.right) / 2 - innerWidth / 2) < 2 }); }, 0); new MutationObserver(look).observe(l, { childList: true, characterData: true, subtree: true }); });
  const state = () => page.evaluate((E) => { const l = E === "BB" || E === "IH" ? [...g_trackerState.activePicks, ...g_trackerState.archivedPicks] : g_tracker.picks; return { won: l.filter((p) => p.resultStatus === "win").map((p) => String(p.eventId)).sort(), open: l.filter((p) => p.resultStatus === "pending").length, live: [...g_liveGameStatus.keys()].map(String).sort(), rows: (document.getElementById("trackerModal").textContent.match(/LIVE/g) || []).length }; }, E);
  const tap = async () => { await page.evaluate(() => { window.__said.length = 0; }); const t = Date.now(); await page.click("#trackerMilitaryRaidBtn"); await page.waitForFunction(() => window.__said.some((x) => !/PROGRESS/.test(x.t)), null, { timeout: 30000 }); const ms = Date.now() - t; return { ms, said: await page.evaluate(() => window.__said.slice()) }; };
  return { page, errors, seen, state, tap };
};
const nice = (l) => l.length >= 2 && l[0].t === "RAID IN PROGRESS ⚡️" && l.every((x) => x.seen && x.inside && !x.clash.length), end = (l) => l[l.length - 1].t, same = (a, b) => a.slice().sort().join() === b.slice().sort().join();
await Promise.all([
  /* the scores come up after the tracker was opened, so only the raid can have found them */
  (async () => { const net = { mode: "off" }, P = await open(net), was = await P.state(); net.mode = "on"; P.seen.most = 0; const r = await P.tap(), now = await P.state();
    ok("before the raid all is open", was.won.length === 0 && was.live.length === 0 && was.open === all.length, was);
    ok("the message stands in the header from start to end, in the middle", nice(r.said) && r.said.every((x) => x.mid), r.said); ok("and says what it always said", end(r.said) === "RAID COMPLETE ⚡️", r.said);
    ok("every game that is over is settled", same(now.won, overs), [now.won, overs]); ok("every game that is on is shown live", same(now.live, lives) && now.rows >= lives.length, now);
    ok("many games are read at the same time, all in a few seconds", r.ms < 6000 && P.seen.most >= (E === "AF" ? 4 : 5), [r.ms, P.seen.most]);
    const again = await P.tap(), after = await P.state(); ok("a second raid changes nothing", nice(again.said) && same(after.won, now.won) && same(after.live, now.live), [again, after]);
    await P.page.waitForTimeout(3200); ok("then the message goes away and the title is there", await P.page.evaluate(() => !document.getElementById("trackerStatusLabel").textContent && getComputedStyle(document.getElementById("trackerHeadTitle")).visibility === "visible"));
    await P.page.evaluate(() => setTrackerModalView("report")); await P.page.waitForTimeout(400); if (await P.page.isVisible("#trackerMilitaryRaidBtn")) { const v = await P.tap(); ok("in the report it covers no button either", nice(v.said), v.said); }
    ok("no error on the page", !P.errors.length, P.errors); if (process.env.RAID_MS) console.log(E, "raid with", all.length, "games:", r.ms, "ms, at the same time:", P.seen.most); })(),
  (async () => { const P = await open({ mode: "off" }), r = await P.tap(); ok("without a network it never says complete", nice(r.said) && end(r.said) === "RAID FAILED ⚠️" && r.ms < 11000, r); ok("no error on the page without a network", !P.errors.length, P.errors); })(),
  (async () => { const net = { mode: "off" }, P = await open(net); net.mode = "slow"; const r = await P.tap(); ok("a slow source holds nobody up", nice(r.said) && !/COMPLETE/.test(end(r.said)) && r.ms < 11000, r);
    const t = Date.now(); let s = await P.state(); while (!(same(s.won, overs) && s.rows >= lives.length) && Date.now() - t < 32000) { await P.page.waitForTimeout(500); s = await P.state(); } ok("what comes later is settled and shown by itself", same(s.won, overs) && s.rows >= lives.length, s); })()
]);
await browser.close(); console.log((fail ? "FAIL" : "PASS") + " raid: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
