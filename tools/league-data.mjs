#!/usr/bin/env node
/* Rebuild the page's embedded league figures (TT_LEAGUE_DATA in index.html) from the last 30 days of finished
   matches on SportyBet (factsCenter/eventResultList, filtered by tournament, so ~10 light requests a day of data).

   Recomputed from results:  n, days, players, avgTotal, sdTotal, medTotal, avgSet1, sdSet1, medSet1, ptsPerSet,
                              deuceRate, sets{3,4,5...: p, mean, sd, n}
   Kept as they are (settings, not statistics): tier, minEdgeTotal, minEdgeSet1, tids, gismo, underFactor.

   Usage:  node tools/league-data.mjs            print the new data and a summary
           node tools/league-data.mjs --write    also write it into index.html
   Options: --days=30  --pause=1500 (ms between requests; SportyBet answers bizCode 19411 "rate limit exceeded" when hit
            too fast, and the run then waits a minute or more before trying that request again)
   A league whose fetch fails or returns fewer than 100 valid matches keeps its old entry, and the run says so;
   if every league failed nothing is written. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { fromSporty, SPORT_ID } from "../engine/tt-data.js";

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

/* every finished match of one tournament between start and end (ms) */
async function tournamentResults(tid, start, end) {
  const rows = [];
  for (let page = 1; page <= 50; page++) {
    const url = "https://www.sportybet.com/api/ng/factsCenter/eventResultList?sportId=" + encodeURIComponent(SPORT_ID) + "&tournamentId=" + encodeURIComponent(tid) +
      "&startTime=" + start + "&endTime=" + end + "&pageNum=" + page + "&pageSize=100";
    const j = await getJson(url); await sleep(PAUSE);
    const d = j.data || {}, tours = Array.isArray(d.tournaments) ? d.tournaments : [];
    tours.forEach((t) => (t.events || []).forEach((e) => rows.push(fromSporty(e, t))));
    if (page * 100 >= (Number(d.totalNum) || 0)) break;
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
  Object.values(old.leagues).forEach((d) => { byLeague[d.league] = byLeague[d.league] || { tids: new Set(), entries: [] }; (d.tids || []).forEach((t) => byLeague[d.league].tids.add(t)); byLeague[d.league].entries.push(d); });
  const out = {}, report = [], kept = [];
  let first = Infinity, last = 0, fresh = 0;
  for (const [league, info] of Object.entries(byLeague)) {
    let rows = [], error = null;
    try {
      for (const tid of info.tids) for (let t = start; t < end; t += 864e5) rows.push(...await tournamentResults(tid, t, Math.min(end, t + 864e5)));
    } catch (e) { error = String(e && e.message || e); }
    const seen = new Set();
    rows = rows.filter((r) => r.ok && r.league === league && r.games.length && !seen.has(r.id) && seen.add(r.id));
    const byBo = {}; rows.forEach((r) => { (byBo[r.bestOf] = byBo[r.bestOf] || []).push(r); });
    const formats = Object.keys(byBo).filter((bo) => byBo[bo].length >= 100 && byBo[bo].length >= 0.05 * rows.length);
    if (error || !formats.length) {
      info.entries.forEach((d) => { out[d.league + "|bo" + d.bestOf] = d; });
      kept.push(league + (error ? " (fetch failed: " + error + ")" : " (only " + rows.length + " valid matches)"));
      continue;
    }
    fresh++;
    const dropped = rows.length - formats.reduce((s, bo) => s + byBo[bo].length, 0);
    formats.forEach((bo) => {
      const base = info.entries.find((d) => String(d.bestOf) === String(bo)) || info.entries[0];
      const rs = byBo[bo]; rs.forEach((r) => { first = Math.min(first, r.t); last = Math.max(last, r.t); });
      out[league + "|bo" + bo] = Object.assign({ league, bestOf: Number(bo) }, stats(rs), {
        tier: base.tier, minEdgeTotal: base.minEdgeTotal, minEdgeSet1: base.minEdgeSet1, tids: base.tids, gismo: base.gismo, underFactor: base.underFactor });
      report.push(league + " bo" + bo + ": " + rs.length + " matches, avg total " + out[league + "|bo" + bo].avgTotal + ", 1st game " + out[league + "|bo" + bo].avgSet1);
    });
    if (dropped) report.push("  " + league + ": " + dropped + " matches in rare formats left out");
  }
  if (!fresh) { console.error("No league could be refreshed; nothing written.\n" + kept.join("\n")); process.exit(1); }
  const data = { window: watStamp(first) + " to " + watStamp(last), validMatches: Object.values(out).reduce((s, d) => s + d.n, 0), noData: old.noData || [], leagues: out };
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
