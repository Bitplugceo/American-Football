#!/usr/bin/env node
/* Rebuild the page's embedded league figures (TT_LEAGUE_DATA in index.html) from the last 30 days of finished matches.
   Sources: Sportradar's day files for the Sportradar leagues (Czech Liga Pro, TT Elite Series: entries with gismo:true;
   one request per day, no rate limit), the table tennis worker's stored SportyBet finals for the others (the three Setka Cups;
   the worker's gate is the only door to SportyBet, so this tool sends SportyBet nothing).

   Recomputed from results:  n, days, players, avgTotal, sdTotal, medTotal, avgSet1, sdSet1, medSet1, ptsPerSet,
                              deuceRate, sets{3,4,5...: p, mean, sd, n}
   Kept as they are (settings, not statistics): tier, minEdgeTotal, minEdgeSet1, tids, gismo, underFactor.

   Usage:  node tools/league-data.mjs            print the new data and a summary
           node tools/league-data.mjs --write    also write it into index.html
   Options: --days=30  --only=<part of a league name> (refresh just the matching leagues)  --pause=1500 (ms between requests; SportyBet answers bizCode 19411 "rate limit exceeded" when hit
            too fast, and the run then waits a minute or more before trying that request again)
   A league whose fetch fails or returns fewer than 100 valid matches keeps its old entry, and the run says so;
   if every league failed nothing is written. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { fromSporty, fromGismo, SPORT_ID } from "../engine/tt-data.js";

/* ENGINE-LOCK-V3: the worker refuses requests without the PIN token; the Actions step "Unlock the worker" puts it in
   ENGINE_LOCK_TOKEN and every request to a workers.dev host carries it as lk= (never sent anywhere else). */
const LOCK_TOKEN = String(process.env.ENGINE_LOCK_TOKEN || "").trim();
const fetch = (input, init) => {
  let u = String(input && input.url ? input.url : input);
  if (LOCK_TOKEN && /^https:\/\/[^/]+\.workers\.dev\//.test(u) && !u.includes("/lock/v1/")) u += (u.includes("?") ? "&" : "?") + "lk=" + encodeURIComponent(LOCK_TOKEN);
  return globalThis.fetch(u, init);
};

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGE = join(ROOT, "index.html");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] == null ? true : m[2]] : [a, true]; }));
const DAYS = Number(args.days) || 30, PAUSE = Number(args.pause) || 1500, WRITE = !!args.write;
const HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", Accept: "application/json", Referer: "https://www.sportybet.com/ng/", clientid: "web", operid: "2", platform: "web" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readCurrent() {
  const html = readFileSync(PAGE, "utf8");
  const m = /const TT_LEAGUE_DATA = (\{.*\});\n/.exec(html);
  if (!m) throw new Error("TT_LEAGUE_DATA line not found in index.html");
  return { html, line: m[0], data: JSON.parse(m[1]) };
}

async function getJson(url) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    let limited = false;
    try {
      const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
      limited = r.status === 429;
      if (r.status === 429 || r.status >= 500) throw new Error("http " + r.status);
      const j = await r.json();
      limited = Number(j && j.bizCode) === 19411;
      if (Number(j && j.bizCode) !== 10000) throw new Error("bizCode " + (j && j.bizCode) + (limited ? " (rate limited)" : ""));
      return j;
    } catch (e) {
      if (attempt === 5) throw e;
      await sleep(limited ? 60000 * attempt : PAUSE * 4 * attempt);
    }
  }
}

/* every finished match of one Setka tournament between start and end (ms), from the finals the table tennis worker
   already stores (/sporty/tt/results: one request, every row of the window on page 1). This tool never calls SportyBet
   itself: the worker's gate is the only door to SportyBet (shared with the ice hockey engine, owner order 18 Dec 2026). */
const TT_WORKER = String(process.env.TT_WORKER_URL || "https://thebetceo-tabletennis.dianatiaseca06.workers.dev").replace(/\/+$/, "");
async function tournamentResults(tid, start, end) {
  const url = TT_WORKER + "/sporty/tt/results?start=" + Math.floor(start) + "&end=" + Math.floor(end) + "&page=1&tids=" + encodeURIComponent(tid);
  const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(90000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.ok !== true) throw new Error("worker results HTTP " + r.status + " " + String(j && (j.error || j.message) || ""));
  const d = j.data || {}, tours = Array.isArray(d.tournaments) ? d.tournaments : [], rows = [];
  tours.forEach((t) => (t.events || []).forEach((e) => rows.push(fromSporty(e, t))));
  if (j.coverage) console.log("  worker store " + tid.slice(-12) + ": " + rows.length + " finals, " + new Date(Number(j.coverage.from) || start).toISOString().slice(0, 10) + " to " + new Date(Number(j.coverage.to) || end).toISOString().slice(0, 16));
  return rows;
}

/* every match of the given Sportradar tournaments (numeric unique-tournament ids) between start and end (ms),
   from the day files sport_matches/20/<UTC date>/0 */
const SR_GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
async function sportradarResults(utids, start, end) {
  const rows = [];
  for (let day = Math.floor(start / 864e5) * 864e5; day < end; day += 864e5) {
    const ds = new Date(day).toISOString().slice(0, 10);
    let data = null;
    for (let attempt = 1; attempt <= 4 && !data; attempt++) {
      try {
        const r = await fetch(SR_GISMO + "sport_matches/20/" + ds + "/0", { headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/json" }, signal: AbortSignal.timeout(60000) });
        const j = await r.json(); const d = j && j.doc && j.doc[0];
        if (!r.ok || !d || d.event === "exception" || !d.data) throw new Error("Sportradar " + ds + " http " + r.status);
        data = d.data;
      } catch (e) { if (attempt === 4) throw e; await sleep(3000 * attempt); }
    }
    (data.sport && data.sport.realcategories || []).forEach((c) => (c.tournaments || []).forEach((t) => {
      if (!utids.includes(String(t._utid))) return;
      (t.matches || []).forEach((m) => { const r = fromGismo(m, c, t); if (r && r.t >= start && r.t < end) rows.push(r); });
    }));
    await sleep(300);
  }
  return rows;
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / Math.max(1, a.length - 1)); };
const median = (a) => { const b = a.slice().sort((x, y) => x - y), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };
const r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000, r4 = (x) => Math.round(x * 10000) / 10000;
const watStamp = (ms) => new Date(ms + 3600e3).toISOString().slice(0, 16).replace("T", " ") + " WAT";

function stats(rows) {
  const totals = rows.map((r) => r.games.reduce((s, g) => s + g[0] + g[1], 0));
  const set1 = rows.map((r) => r.games[0][0] + r.games[0][1]);
  const allGames = rows.flatMap((r) => r.games), deuce = allGames.filter((g) => g[0] >= 10 && g[1] >= 10).length;
  const players = new Set(); rows.forEach((r) => { players.add(r.h.id || "n:" + r.h.name); players.add(r.a.id || "n:" + r.a.name); });
  const days = new Set(rows.map((r) => new Date(r.t + 3600e3).toISOString().slice(0, 10)));
  const byLen = {}; rows.forEach((r, i) => { (byLen[r.games.length] = byLen[r.games.length] || []).push(totals[i]); });
  const sets = {}; Object.keys(byLen).sort((a, b) => a - b).forEach((k) => { const v = byLen[k]; sets[k] = { p: r4(v.length / rows.length), mean: r2(mean(v)), sd: r2(sd(v)), n: v.length }; });
  return { n: rows.length, days: days.size, players: players.size, avgTotal: r2(mean(totals)), sdTotal: r2(sd(totals)), medTotal: median(totals),
    avgSet1: r2(mean(set1)), sdSet1: r2(sd(set1)), medSet1: median(set1), ptsPerSet: r3(totals.reduce((s, x) => s + x, 0) / allGames.length),
    deuceRate: r4(deuce / allGames.length), sets };
}

async function main() {
  const cur = readCurrent(), old = cur.data;
  const end = Date.now(), start = end - DAYS * 864e5;
  const byLeague = {};
  Object.values(old.leagues).forEach((d) => { byLeague[d.league] = byLeague[d.league] || { tids: new Set(), entries: [], gismo: false }; (d.tids || []).forEach((t) => byLeague[d.league].tids.add(t)); byLeague[d.league].entries.push(d); if (d.gismo) byLeague[d.league].gismo = true; });
  const out = {}, report = [], kept = [];
  let fresh = 0;
  /* Entries written before per-league dates existed take the old dataset window as their own. */
  const [oldFrom, oldTo] = String(old.window || "").split(/\s+to\s+/);
  const keep = (d) => Object.assign({}, d, { from: d.from || oldFrom || null, asOf: d.asOf || oldTo || null });
  for (const [league, info] of Object.entries(byLeague)) {
    if (args.only && !league.toLowerCase().includes(String(args.only).toLowerCase())) { info.entries.forEach((d) => { out[d.league + "|bo" + d.bestOf] = keep(d); }); kept.push(league + " (not selected)"); continue; }
    let rows = [], error = null;
    const utids = [...info.tids].map((t) => String(t).replace("sr:tournament:", "")).filter((x) => /^\d{1,7}$/.test(x));
    const source = info.gismo && utids.length ? "Sportradar" : "SportyBet";
    try {
      if (source === "Sportradar") rows = await sportradarResults(utids, start, end);
      else for (const tid of info.tids) rows.push(...await tournamentResults(tid, start, end));
    } catch (e) { error = String(e && e.message || e); }
    const seen = new Set();
    rows = rows.filter((r) => r.ok && r.league === league && r.games.length && !seen.has(r.id) && seen.add(r.id));
    const byBo = {}; rows.forEach((r) => { (byBo[r.bestOf] = byBo[r.bestOf] || []).push(r); });
    const formats = Object.keys(byBo).filter((bo) => byBo[bo].length >= 100 && byBo[bo].length >= 0.05 * rows.length);
    if (error || !formats.length) {
      info.entries.forEach((d) => { out[d.league + "|bo" + d.bestOf] = keep(d); });
      kept.push(league + (error ? " (fetch failed: " + error + ")" : " (only " + rows.length + " valid matches)"));
      continue;
    }
    fresh++;
    const dropped = rows.length - formats.reduce((s, bo) => s + byBo[bo].length, 0);
    formats.forEach((bo) => {
      const base = info.entries.find((d) => String(d.bestOf) === String(bo)) || info.entries[0];
      const rs = byBo[bo]; let first = Infinity, last = 0; rs.forEach((r) => { first = Math.min(first, r.t); last = Math.max(last, r.t); });
      out[league + "|bo" + bo] = Object.assign({ league, bestOf: Number(bo) }, stats(rs), {
        tier: base.tier, minEdgeTotal: base.minEdgeTotal, minEdgeSet1: base.minEdgeSet1, tids: base.tids, gismo: base.gismo, underFactor: base.underFactor,
        source, from: watStamp(first), asOf: watStamp(last) });
      report.push(league + " bo" + bo + " (" + source + "): " + rs.length + " matches, avg total " + out[league + "|bo" + bo].avgTotal + ", 1st game " + out[league + "|bo" + bo].avgSet1);
    });
    if (dropped) report.push("  " + league + ": " + dropped + " matches in rare formats left out");
  }
  if (!fresh) { console.error("No league could be refreshed; nothing written.\n" + kept.join("\n")); process.exit(1); }
  /* The page judges each league by its own asOf. The overall window runs from the earliest league start to the OLDEST
     league end, so anything that still reads only the window is never told stale figures are fresh. */
  const stampMs = (x) => { const m = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) WAT/.exec(String(x || "")); return m ? Date.parse(m[1] + "T" + m[2] + ":00+01:00") : NaN; };
  const byMs = (key, pick) => Object.values(out).map((d) => d[key]).filter((x) => Number.isFinite(stampMs(x))).sort((a, b) => pick * (stampMs(a) - stampMs(b)))[0] || "";
  const data = { window: byMs("from", 1) + " to " + byMs("asOf", 1), validMatches: Object.values(out).reduce((s, d) => s + d.n, 0), noData: old.noData || [], leagues: out };
  console.log(report.join("\n"));
  if (kept.length) console.log("Kept old figures for: " + kept.join("; "));
  console.log("window " + data.window + " · " + data.validMatches + " valid matches");
  if (WRITE) {
    const now = readCurrent(); /* re-read: the page may have changed while the results were downloading */
    const html = now.html.replace(now.line, "const TT_LEAGUE_DATA = " + JSON.stringify(data) + ";\n");
    writeFileSync(PAGE, html);
    console.log("index.html updated");
  } else console.log(JSON.stringify(data));
}
main().catch((e) => { console.error(e); process.exit(1); });
