/* Design: This runs the real page and predicts every upcoming game the way a user would. */
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const { endRun } = require("./run-end.js");
const ROOT = path.join(__dirname, ".."), MAX = Number(process.env.SHADOW_MAX) || 120, DRY = !!process.env.SHADOW_DRY;
const HORIZON_H = Number(process.env.SHADOW_HORIZON_H) || 48, MIN_LEAD_MIN = 10;
/* today and tomorrow, not the day after: the end is midnight in Lagos (one hour ahead of UTC, all year) */
const untilOf = (now) => Math.min(now + HORIZON_H * 3600e3, (Math.floor((now + 36e5) / 864e5) + 2) * 864e5 - 36e5);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };

/* Design: the moment of the last fix that changes predictions. Every game still to start whose prediction is older is predicted once more, by the owner's order. After another such fix this time is set to the moment of that fix. */
const FIXED_AT_MS = Date.UTC(2026, 11, 24, 1, 5);
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html";
      const file = path.join(ROOT, rel); if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }); fs.createReadStream(file).pipe(res);
    }).listen(0, "127.0.0.1", () => resolve(srv));
  });
}

(async () => {
  const srv = await serve(); const port = srv.address().port;
  const browser = await chromium.launch(); const page = await browser.newPage();
  /* a dry run only reads: the page saves by itself, so nothing that is sent leaves this machine */
  if (DRY) await page.route(/workers\.dev/, (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()));
  const errors = []; page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
  const wk = { n: 0, by: {} }; let sportyDirect = 0;
  page.on("request", (q) => {
    const u = q.url(); if (/sportybet\.com/i.test(u)) sportyDirect++;
    if (!/workers\.dev/.test(u)) return; wk.n++; const k = new URL(u).pathname.replace(/sr:match:\d+/g, ":id"); wk.by[k] = (wk.by[k] || 0) + 1;
  });
  await page.addInitScript((dry) => { window.AF_SHADOW = true; if (dry) window.__AF_SHADOW_DRY = true; }, DRY);
  const LOCK = String(process.env.ENGINE_LOCK_TOKEN || "").trim();
  if (LOCK) await page.addInitScript((t) => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: t, exp: Date.now() + 11 * 3600e3 })); } catch (_e) { } }, LOCK);
  if (DRY) await page.route(/\/af\/learn(\?|$)/, (r) => r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"dry":true,"added":0}' }) : r.continue());
  if (DRY) await page.route(/\/af\/picks(\?|$)/, (r) => r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"dry":true}' }) : r.continue());
  await page.goto(`http://127.0.0.1:${port}/index.html`); await page.waitForTimeout(5000);
  /* without the league records every pick is held as NO PLAY, so the run waits for them first */
  const known = () => page.evaluate(async () => { for (let i = 0; i < 4; i++) if (await window.afTrustReady(15000)) return true; return false; }).catch(() => false);
  /* Design: a page that stays locked answers nothing: every request would wait for the PIN and the run would end green without a game. It stops at once with a red sign */
  if (await page.evaluate(() => { const L = window.__engineLock; return !!L && L.mode() !== "legacy" && !L.token(); })) { console.log("::error::The worker is locked for this run, so no game can be predicted."); await browser.close(); srv.close(); process.exit(1); }

  if (!await known()) console.log("::warning::The league records did not arrive, so every pick of this run is held as NO PLAY.");
  const savedN = await page.evaluate(async () => { await pullWorkerPicks(); await pullSavedPredictions(true); return Object.keys(afSavedMap()).length; }).catch((e) => String(e && e.message || e));
  console.log("Saved predictions read: " + savedN);
  const out = [], ready = []; let left = MAX, already = 0, skippedStarted = 0; const leaguesSeen = [];
  const leagueKeys = await page.evaluate(() => Object.keys(AF_LEAGUES));
  for (const day of [0, 1]) {
    for (const key of leagueKeys) {
      if (left <= 0) break;
      const slate = await page.evaluate(async ({ key, day, until, minLeadMin }) => {
        const sel = document.getElementById("leagueSelect");
        if (![...sel.options].some((o) => o.value === key)) { const o = document.createElement("option"); o.value = key; o.textContent = AF_LEAGUES[key].name; sel.appendChild(o); }
        sel.value = key;
        await loadFixtures(day);
        const now = Date.now();
        const list = (AppState.fixtures || []).map((f, i) => ({ i, eventId: f.eventId, home: f.home, away: f.away, start: f.start }))
          .filter((f) => f.start > now + minLeadMin * 60e3 && f.start < until);
        return { league: AF_LEAGUES[key].name, n: (AppState.fixtures || []).length, list };
      }, { key, day, until: untilOf(Date.now()), minLeadMin: MIN_LEAD_MIN }).catch((e) => ({ league: key, n: 0, list: [], error: String(e && e.message || e) }));
      if (!slate.n && !slate.error) continue;
      const todo = slate.list.slice(0, left); left -= todo.length;
      leaguesSeen.push({ day, league: slate.league, fixtures: slate.n, due: slate.list.length, ran: todo.length, error: slate.error || null });
      for (const f of todo) {
        /* LOCKED NOTE #207: fixed for good, do not review or change. See LOCKED-NOTES.md. */
        if (f.start - Date.now() < MIN_LEAD_MIN * 60e3) { skippedStarted++; left++; continue; } /* the list was made a while ago: a game inside the minimum lead when reached is not predicted */
        const r = await page.evaluate(async ({ i, id, fixedAt }) => {
          const fs = document.getElementById("fixtureSelect");
          if (!AppState.fixtures[i] || String(AppState.fixtures[i].eventId) !== String(id)) return { skipped: "fixture list changed" };
          { const f = AppState.fixtures[i], v = f.verifiedEvent, m = afSavedMap(), ids = [f.eventId, f.bookEventId, f.sourceEventId].map((x) => String(x || "")).filter(Boolean);
            /* LOCKED NOTE #52: fixed for good, do not review or change. See LOCKED-NOTES.md. */
            /* a player ruled out or back since: once more; the list may be 20 minutes old when a prediction reads it, so one made just after counts too */
            await window.engineAbsences.ready(8000); const miss = window.engineAbsences.find({ a: f.homeEspn, b: f.awayEspn, start: f.start }), since = (miss && miss.since) || 0, from = Math.max(Date.now() >= fixedAt ? fixedAt : 0, since && since + 20 * 60e3);
            const old = Object.keys(m).some((k) => ids.includes(k.split("|")[0]) && Number(m[k].at) < from); if (!old && v && v.ev && afSavedRowsFor(f, afLinesFromMarkets(v.ev.markets, v.bookEventId, v.ev), curLeague())) return { already: true }; }
          fs.value = String(i); await onFixtureSelect();
          if (!AppState.fixture || String(AppState.fixture.eventId) !== String(id)) return { skipped: "fixture not selected" };
          const odds = AppState.odds || {};
          if (odds.verified !== true) return { skipped: "no line for any of the five markets" };
          const before = g_tracker.picks.length;
          try { runEngine(); } catch (e) { return { error: String(e && e.message || e) }; }
          const rows = [...document.querySelectorAll("#results tr")].slice(1).map((tr) => [...tr.cells].map((c) => c.textContent.trim().replace(/\s+/g, " ")).slice(0, 5).join(" | "));
          return { lines: AF_ACTIVE_MARKETS.filter((k) => odds[k]).length, rows, tracked: g_tracker.picks.length - before };
        }, { i: f.i, id: f.eventId, fixedAt: FIXED_AT_MS }).catch((e) => ({ error: String(e && e.message || e) }));
        /* the saved rows of a game that stands already */
        if (r.already) r.m = await page.evaluate((i) => { const f = AppState.fixtures[i], v = f.verifiedEvent; return (afSavedRowsFor(f, afLinesFromMarkets(v.ev.markets, v.bookEventId, v.ev), curLeague()) || []).map((x) => ({ p: x.pick === "NO PLAY" ? 0 : 1, w: x.reason })); }, f.i).catch(() => []);
        /* a row of the output table: its last cell holds the pick, or NO PLAY and why */
        ready.push({ l: slate.league, t: f.start, at: Date.now(), names: [f.home, f.away], failed: r.error ? "broke: " + r.error : r.skipped || "", m: r.m || (r.rows || []).map((x) => { const c = x.split(" | ").slice(4).join(" | "); return { p: /^NO PLAY/.test(c) ? 0 : 1, w: ((/Grade: NO PLAY — (.*?)(?=H2H check:|Form check:|Projection |$)/.exec(c) || [])[1] || "") }; }) });
        if (r.already) { already++; left++; continue; }
        out.push(Object.assign({ match: f.home + " v " + f.away, league: slate.league, id: f.eventId }, r));
        console.log(JSON.stringify(out[out.length - 1]).slice(0, 400));
      }
    }
  }
  let sync = { skipped: true };
  if (!DRY) sync = await page.evaluate(async () => {
    for (let k = 0; k < 10 && g_tracker.picks.some((p) => !p.synced && p.eventId && AF_ACTIVE_MARKETS.includes(p.marketKey)); k++) { syncPicksToWorker(); await new Promise((r) => setTimeout(r, 3000)); }
    /* LOCKED NOTE #343: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    return { unsynced: g_tracker.picks.filter((p) => !p.synced && Number(p.createdAt) >= performance.timeOrigin && AF_ACTIVE_MARKETS.includes(p.marketKey)).length, picks: g_tracker.picks.length };
  });
  const learn = await page.evaluate(async () => (window.afLearnFlush ? await window.afLearnFlush(true) : { error: "no afLearnFlush" })).catch((e) => ({ error: String(e && e.message || e) }));
  console.log("Learning rows: " + JSON.stringify(learn));
  const summary = { at: new Date().toISOString(), dry: DRY, learn, workerRequests: wk.n, workerByRoute: wk.by, sportyBetDirect: sportyDirect, leagues: leaguesSeen,
    ran: out.length, alreadySaved: already, skippedStarted, withLine: out.filter((x) => x.lines).length, newPicks: out.reduce((s, x) => s + (x.tracked || 0), 0), errors: out.filter((x) => x.error).length, pageErrors: errors.slice(0, 5), sync };
  console.log("SUMMARY " + JSON.stringify(summary));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "## American football whole-slate run\n\n```json\n" + JSON.stringify(summary, null, 1) + "\n```\n");
  /* what lies ready now, for tools/slate-report.mjs: only on this machine, never printed */
  /* LOCKED NOTE #264: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (process.env.SLATE_FILE) fs.writeFileSync(process.env.SLATE_FILE, JSON.stringify(ready));
  await browser.close(); srv.close();
  if (sportyDirect) { console.error("the page sent " + sportyDirect + " request(s) straight to SportyBet"); process.exitCode = 1; }
  /* LOCKED NOTE #344: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (endRun({ dry: DRY, games: summary.ran, errors: out.filter((x) => x.error || /^fixture /.test(x.skipped || "")).length, saves: [{ what: "learning rows", made: learn.error ? 1 : 0, kept: 0, why: learn.error }, { what: "new picks", made: summary.newPicks, kept: summary.newPicks - (sync.unsynced || 0), why: "the worker did not take them" }] })) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
