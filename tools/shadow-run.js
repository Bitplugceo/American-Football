/* American football whole-slate run (owner order 18 Dec 2026: "a feature for an engine is a feature for all"; LOCK-46
   lifted for picks the page itself makes). Opens the real page headless and, for every league with games, does exactly
   what a user does: choose the league -> choose the game (SportyBet lines from the worker's stored snapshot, both teams'
   last 10 and head to head from the worker's stored ESPN finals) -> Run. The page's own rules decide everything: a match with no line,
   too little history or no edge is NO PLAY and nothing is tracked. Any pick it makes is tracked as AUTO (src "shadow")
   and synced to the worker, which settles it 24/7; every device then lists it under Auto.
   It sends no request to SportyBet: the worker's gate is the only door to SportyBet and the page reads stored copies.

     node tools/shadow-run.js                    run against the live worker
     SHADOW_MAX=10 node tools/shadow-run.js      at most 10 matches
     SHADOW_HORIZON_H=2 node tools/shadow-run.js games starting within 2 h (default 48: today and tomorrow)
     SHADOW_DRY=1 node tools/shadow-run.js       run, but sync nothing to the worker
   Used by .github/workflows/shadow-run.yml (hourly). */
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, ".."), MAX = Number(process.env.SHADOW_MAX) || 120, DRY = !!process.env.SHADOW_DRY;
const HORIZON_H = Number(process.env.SHADOW_HORIZON_H) || 48, MIN_LEAD_MIN = 10;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };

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
  const errors = []; page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
  /* every request to a worker (the run's own cost against Cloudflare's 100k/day) and any request that would reach SportyBet itself */
  const wk = { n: 0, by: {} }; let sportyDirect = 0;
  page.on("request", (q) => {
    const u = q.url(); if (/sportybet\.com/i.test(u)) sportyDirect++;
    if (!/workers\.dev/.test(u)) return; wk.n++; const k = new URL(u).pathname.replace(/sr:match:\d+/g, ":id"); wk.by[k] = (wk.by[k] || 0) + 1;
  });
  await page.addInitScript((dry) => { window.AF_SHADOW = true; if (dry) window.__AF_SHADOW_DRY = true; }, DRY);
  /* ENGINE-LOCK-V3: the workflow unlocks the worker once (ENGINE_LOCK_TOKEN, masked); the page uses it like a phone does */
  const LOCK = String(process.env.ENGINE_LOCK_TOKEN || "").trim();
  if (LOCK) await page.addInitScript((t) => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: t, exp: Date.now() + 11 * 3600e3 })); } catch (_e) { /* storage off */ } }, LOCK);
  if (DRY) await page.route(/\/af\/learn(\?|$)/, (r) => r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"dry":true,"added":0}' }) : r.continue()); /* AF-LEARN-V1 */
  if (DRY) await page.route(/\/af\/picks(\?|$)/, (r) => r.request().method() === "POST" ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"dry":true}' }) : r.continue());
  let cacheHits = 0; /* AF: every match reads its own two teams' history, so there is no shared file to cache */
  await page.goto(`http://127.0.0.1:${port}/index.html`); await page.waitForTimeout(5000);
  /* APP-SETTINGS-V1: predict in the mode the app saved on the worker (normal / hard / strong; Hard when none is saved) */
  { const ms = await page.evaluate(() => (window.appSettings ? window.appSettings.loadForShadow() : { ok: false, mode: "hard", error: "no appSettings" })).catch((e) => ({ ok: false, mode: "hard", error: String(e && e.message || e) }));
    console.log("Prediction mode saved by the app: " + ms.mode + (ms.ok ? "" : " (default; " + ms.error + ")")); }

  /* a match already predicted on the same lines within the last hours is not predicted again */
  const savedN = await page.evaluate(async () => { await pullWorkerPicks(); await pullSavedPredictions(true); return Object.keys(afSavedMap()).length; }).catch((e) => String(e && e.message || e));
  console.log("Saved predictions read: " + savedN);
  const out = []; let left = MAX, already = 0; const leaguesSeen = [];
  const leagueKeys = await page.evaluate(() => Object.keys(AF_LEAGUES));
  for (const day of [0, 1]) {
    for (const key of leagueKeys) {
      if (left <= 0) break;
      const slate = await page.evaluate(async ({ key, day, horizonH, minLeadMin }) => {
        const sel = document.getElementById("leagueSelect");
        if (![...sel.options].some((o) => o.value === key)) { const o = document.createElement("option"); o.value = key; o.textContent = AF_LEAGUES[key].name; sel.appendChild(o); }
        sel.value = key;
        await loadFixtures(day);
        const now = Date.now();
        const list = (AppState.fixtures || []).map((f, i) => ({ i, eventId: f.eventId, home: f.home, away: f.away, start: f.start }))
          .filter((f) => f.start > now + minLeadMin * 60e3 && f.start < now + horizonH * 3600e3);
        return { league: AF_LEAGUES[key].name, n: (AppState.fixtures || []).length, list };
      }, { key, day, horizonH: HORIZON_H, minLeadMin: MIN_LEAD_MIN }).catch((e) => ({ league: key, n: 0, list: [], error: String(e && e.message || e) }));
      if (!slate.n && !slate.error) continue;
      const todo = slate.list.slice(0, left); left -= todo.length;
      leaguesSeen.push({ day, league: slate.league, fixtures: slate.n, due: slate.list.length, ran: todo.length, error: slate.error || null });
      for (const f of todo) {
        const r = await page.evaluate(async ({ i, id }) => {
          const fs = document.getElementById("fixtureSelect");
          if (!AppState.fixtures[i] || String(AppState.fixtures[i].eventId) !== String(id)) return { skipped: "fixture list changed" };
          { const f = AppState.fixtures[i], v = f.verifiedEvent; if (v && v.ev && afSavedRowsFor(f, afLinesFromMarkets(v.ev.markets, v.bookEventId, v.ev), curLeague())) return { already: true }; }
          fs.value = String(i); await onFixtureSelect();
          if (!AppState.fixture || String(AppState.fixture.eventId) !== String(id)) return { skipped: "fixture not selected" };
          const odds = AppState.odds || {};
          if (odds.verified !== true) return { skipped: "no line for any of the five markets" };
          const before = g_tracker.picks.length;
          try { runEngine(); } catch (e) { return { error: String(e && e.message || e) }; }
          const rows = [...document.querySelectorAll("#results tr")].slice(1).map((tr) => [...tr.cells].map((c) => c.textContent.trim().replace(/\s+/g, " ")).slice(0, 5).join(" | "));
          return { lines: AF_ACTIVE_MARKETS.filter((k) => odds[k]).length, rows, tracked: g_tracker.picks.length - before };
        }, { i: f.i, id: f.eventId }).catch((e) => ({ error: String(e && e.message || e) }));
        if (r.already) { already++; left++; continue; }
        out.push(Object.assign({ match: f.home + " v " + f.away, league: slate.league, id: f.eventId }, r));
        console.log(JSON.stringify(out[out.length - 1]).slice(0, 400));
      }
    }
  }
  let sync = { skipped: true };
  if (!DRY) sync = await page.evaluate(async () => {
    for (let k = 0; k < 10 && g_tracker.picks.some((p) => !p.synced && p.eventId && AF_ACTIVE_MARKETS.includes(p.marketKey)); k++) { syncPicksToWorker(); await new Promise((r) => setTimeout(r, 3000)); }
    return { unsynced: g_tracker.picks.filter((p) => !p.synced && AF_ACTIVE_MARKETS.includes(p.marketKey)).length, picks: g_tracker.picks.length };
  });
  /* AF-LEARN-V1: every prediction made on a SportyBet line (NO PLAY included) goes to the learner in one request */
  const learn = await page.evaluate(async () => (window.afLearnFlush ? await window.afLearnFlush(true) : { error: "no afLearnFlush" })).catch((e) => ({ error: String(e && e.message || e) }));
  console.log("Learning rows: " + JSON.stringify(learn));
  const summary = { at: new Date().toISOString(), dry: DRY, learn, workerRequests: wk.n - cacheHits, servedFromRunCache: cacheHits, workerByRoute: wk.by, sportyBetDirect: sportyDirect, leagues: leaguesSeen,
    ran: out.length, alreadySaved: already, withLine: out.filter((x) => x.lines).length, newPicks: out.reduce((s, x) => s + (x.tracked || 0), 0), errors: out.filter((x) => x.error).length, pageErrors: errors.slice(0, 5), sync };
  console.log("SUMMARY " + JSON.stringify(summary));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "## American football whole-slate run\n\n```json\n" + JSON.stringify(summary, null, 1) + "\n```\n");
  await browser.close(); srv.close();
  if (sportyDirect) { console.error("the page sent " + sportyDirect + " request(s) straight to SportyBet"); process.exitCode = 1; }
})().catch((e) => { console.error(e); process.exit(1); });
