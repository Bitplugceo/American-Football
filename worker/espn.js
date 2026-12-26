/* LOCKED INPUT FILE. Owner order (21 Dec 2026): this code fetches or reads stats, fixtures or market lines. No AI model or developer may
   change, rename, refactor or "fix" it unless the owner asks for that change in their own words.
   tests/locked-inputs.test.mjs fails, and the worker is not deployed, when it is changed. */
/* Design: History and results come from ESPN's free scoreboard, never from SportyBet. */
import { getJson, putJson, update } from "./store.js";

export const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/football/";
export const AF_LEAGUES = [
  { key: "nfl", name: "USA - NFL", espn: "nfl", q: "" },
  { key: "ncaaf", name: "USA - NCAA", espn: "college-football", q: "&groups=80&limit=300" }
];
export const LEAGUE_BY_KEY = Object.fromEntries(AF_LEAGUES.map((l) => [l.key, l]));
export const KEEP_DAYS = 120, DAY = 864e5;
export const RECENT_EVERY = 20 * 60e3, WEEK_EVERY = 60 * 60e3, BACKFILL_PER_RUN = 6;

/* LOCKED NOTE #180: fixed for good, do not review or change. See LOCKED-NOTES.md. */
/* LOCKED NOTE #209: fixed for good, do not review or change. See LOCKED-NOTES.md. */
const num = (v) => { if (v == null || typeof v === "boolean" || (typeof v === "string" && !v.trim())) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
export const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
export const usDay = (ms) => ymd(ms - 5 * 3600e3);

export function normTeam(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ").replace(/\bst\b(?=\s*$)/, "state").replace(/\s+/g, " ").trim()
    /* LOCKED NOTE #267: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    .replace(/^la (?=rams$|chargers$)/, "los angeles ").replace(/^ny (?=giants$|jets$)/, "new york ");
}
export function teamNames(t) {
  const out = new Set();
  [t && t.n, t && t.loc, t && t.sh, t && t.loc && t.nm ? t.loc + " " + t.nm : "", t && t.ab].forEach((x) => { const k = normTeam(x); if (k) out.add(k); });
  return out;
}
export const sameTeam = (sbName, t) => { const k = normTeam(sbName); return !!k && teamNames(t).has(k); };

const teamOf = (c) => { const t = (c && c.team) || {}; return { id: String(t.id || ""), n: t.displayName || "", loc: t.location || "", sh: t.shortDisplayName || "", ab: t.abbreviation || "", nm: t.name || "" }; };
export function rowsOf(body, day) {
  const out = [];
  ((body && body.events) || []).forEach((e) => {
    const c = e && e.competitions && e.competitions[0]; if (!c || !Array.isArray(c.competitors) || c.competitors.length !== 2) return;
    const H = c.competitors.find((x) => x.homeAway === "home"), A = c.competitors.find((x) => x.homeAway === "away"); if (!H || !A) return;
    const stt = (c.status && c.status.type) || (e.status && e.status.type) || {}, name = String(stt.name || "");
    const t = Date.parse(e.date || c.date || ""); if (!(t > 0)) return;
    const qs = (x) => (Array.isArray(x.linescores) ? x.linescores : []).map((l) => num(l && (l.value != null ? l.value : l.displayValue)));
    const qh = qs(H), qa = qs(A);
    const row = { id: String(e.id || ""), t, d: day || usDay(t), st: String(stt.state || ""), done: stt.completed === true && /FINAL/.test(name), void: /POSTPONED|CANCEL|SUSPENDED|FORFEIT/.test(name),
      ty: num(e.season && e.season.type) || num(c.season && c.season.type) || null, ns: c.neutralSite === true, h: teamOf(H), a: teamOf(A),
      hs: num(H.score && H.score.value != null ? H.score.value : H.score), as: num(A.score && A.score.value != null ? A.score.value : A.score),
      q: [0, 1, 2, 3].map((i) => (qh[i] != null && qa[i] != null ? [qh[i], qa[i]] : null)), ot: Math.max(0, Math.min(qh.length, qa.length) - 4),
      qt: qh.length && qa.length && qh.every((x) => x != null) && qa.every((x) => x != null) ? [qh.reduce((s, x) => s + x, 0), qa.reduce((s, x) => s + x, 0)] : null };
    if (!row.id || !row.h.id || !row.a.id) return;
    out.push(row);
  });
  return out;
}
export function validFinal(r) {
  /* LOCKED NOTE #187: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (!r || !r.done || r.void || !Number.isSafeInteger(r.hs) || !Number.isSafeInteger(r.as) || r.hs < 0 || r.as < 0 || !Array.isArray(r.q) || r.q.length !== 4 || r.q.some((x) => !x)) return false;
  /* LOCKED NOTE #179: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (r.q.some((x) => !Number.isSafeInteger(x[0]) || !Number.isSafeInteger(x[1]) || x[0] < 0 || x[1] < 0)) return false;
  return !!(r.qt && r.qt[0] === r.hs && r.qt[1] === r.as);
}
export const h1Of = (r) => (r && r.q && r.q[0] && r.q[1] ? [r.q[0][0] + r.q[1][0], r.q[0][1] + r.q[1][1]] : null);

async function espnJson(url, fetchImpl, ms) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms || 12000);
  try {
    const r = await (fetchImpl || fetch)(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: ctl.signal });
    if (!r.ok) return { error: "espn_http_" + r.status };
    return { body: await r.json() };
  } catch (e) { return { error: "espn_fetch_failed: " + String(e && e.message || e).slice(0, 120) }; } finally { clearTimeout(timer); }
}
export const dayUrl = (L, day) => ESPN_BASE + L.espn + "/scoreboard?dates=" + day + L.q;
export const weekUrl = (L) => ESPN_BASE + L.espn + "/scoreboard" + (L.q ? "?" + L.q.slice(1) : "");
export async function fetchDay(L, day, fetchImpl) { const r = await espnJson(dayUrl(L, day), fetchImpl); return r.body ? { rows: rowsOf(r.body, day) } : { rows: [], error: r.error }; }
export async function fetchWeek(L, fetchImpl) { const r = await espnJson(weekUrl(L), fetchImpl); return r.body ? { rows: rowsOf(r.body, null) } : { rows: [], error: r.error }; }

const K = { finals: (lk) => "espn/" + lk + "/finals.json", sched: (lk) => "espn/" + lk + "/sched.json", state: "espn/state.json" };
/* LOCKED NOTE #208: fixed for good, do not review or change. See LOCKED-NOTES.md. */
const cleanRows = (v) => (Array.isArray(v) ? v.filter((r) => r && typeof r === "object" && !Array.isArray(r) && typeof r.id === "string" && r.id) : []);
export function mergeRows(finals, sched, rows, now) {
  const F = new Map(cleanRows(finals).map((r) => [r.id, r])), S = new Map(cleanRows(sched).map((r) => [r.id, r]));
  /* LOCKED NOTE #182: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  cleanRows(rows).forEach((r) => { if (validFinal(r)) { F.set(r.id, r); S.delete(r.id); } else if (r.void) { F.delete(r.id); if (!r.done) S.set(r.id, r); else S.delete(r.id); } else if (!r.done) S.set(r.id, r); else S.delete(r.id); });
  const keepFrom = now - KEEP_DAYS * DAY;
  const f = [...F.values()].filter((r) => r.t >= keepFrom).sort((a, b) => a.t - b.t);
  const s = [...S.values()].filter((r) => r.t >= now - 2 * DAY && r.t <= now + 21 * DAY && !F.has(r.id)).sort((a, b) => a.t - b.t);
  return { finals: f, sched: s };
}
export async function loadFinals(env, lk) { return cleanRows((await getJson(env, K.finals(lk), [])).value); }
export async function loadSched(env, lk) { return cleanRows((await getJson(env, K.sched(lk), [])).value); }
async function ingest(env, lk, rows, now) {
  if (!rows.length) return { finals: null };
  let res = null;
  await update(env, K.finals(lk), [], async (finals) => {
    const sched = await loadSched(env, lk), m = mergeRows(finals, sched, rows, now);
    await putJson(env, K.sched(lk), m.sched); res = { finals: m.finals.length, sched: m.sched.length };
    return m.finals;
  });
  return res;
}

export function espnJobs(state, now) {
  const jobs = [];
  AF_LEAGUES.forEach((L) => {
    const s = (state.leagues && state.leagues[L.key]) || {};
    if (now - (s.recentAt || 0) >= RECENT_EVERY) jobs.push({ kind: "recent", lk: L.key, days: [usDay(now - DAY), usDay(now)] });
    if (now - (s.weekAt || 0) >= WEEK_EVERY) jobs.push({ kind: "week", lk: L.key });
    const back = s.backTo ? s.backTo : usDay(now - DAY), floor = usDay(now - KEEP_DAYS * DAY);
    if (back > floor) {
      const days = []; let t = Date.parse(back.slice(0, 4) + "-" + back.slice(4, 6) + "-" + back.slice(6, 8) + "T12:00:00Z");
      for (let i = 0; i < BACKFILL_PER_RUN; i++) { t -= DAY; const d = ymd(t); if (d < floor) break; days.push(d); }
      if (days.length) jobs.push({ kind: "backfill", lk: L.key, days });
    }
  });
  return jobs;
}
export async function espnCron(env, now, fetchImpl) {
  now = now || Date.now();
  const st = (await getJson(env, K.state, null)).value || { leagues: {} }; st.leagues = st.leagues || {};
  const out = {};
  for (const job of espnJobs(st, now)) {
    const L = LEAGUE_BY_KEY[job.lk], s = st.leagues[job.lk] = st.leagues[job.lk] || {};
    let rows = [], errs = [];
    if (job.kind === "week") { const r = await fetchWeek(L, fetchImpl); rows = r.rows; if (r.error) errs.push(r.error); }
    else for (const d of job.days) { const r = await fetchDay(L, d, fetchImpl); rows = rows.concat(r.rows); if (r.error) errs.push(d + ": " + r.error); }
    const ing = await ingest(env, job.lk, rows, now);
    if (!errs.length) {
      if (job.kind === "recent") s.recentAt = now;
      if (job.kind === "week") s.weekAt = now;
      if (job.kind === "backfill") s.backTo = job.days[job.days.length - 1];
    }
    s.last = { kind: job.kind, at: now, rows: rows.length, errors: errs.slice(0, 3), stored: ing };
    out[job.lk + ":" + job.kind] = { rows: rows.length, errors: errs.length, stored: ing };
  }
  st.at = now;
  await putJson(env, K.state, st);
  return out;
}
export async function espnState(env) { return (await getJson(env, K.state, null)).value || { leagues: {} }; }

export const MATCH_TOL_MS = 6 * 3600e3;
export function matchGame(games, home, away, t) {
  const hits = [];
  (games || []).forEach((g) => {
    if (!(Math.abs(Number(g.t) - Number(t)) <= MATCH_TOL_MS)) return;
    if (sameTeam(home, g.h) && sameTeam(away, g.a)) hits.push({ g, swapped: false });
    if (sameTeam(home, g.a) && sameTeam(away, g.h)) hits.push({ g, swapped: true });
  });
  return hits.length === 1 ? hits[0] : null;
}

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sdv = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
export function leagueNumbers(finals) {
  const ok = (finals || []).filter((r) => validFinal(r) && r.ty !== 1), tot = [], tot1 = [], team = [], team1 = [], mar = [], mar1 = [], homeMar = [], homeMar1 = [];
  ok.forEach((r) => {
    const h1 = h1Of(r); tot.push(r.hs + r.as); tot1.push(h1[0] + h1[1]); team.push(r.hs, r.as); team1.push(h1[0], h1[1]); mar.push(r.hs - r.as); mar1.push(h1[0] - h1[1]);
    if (!r.ns) { homeMar.push(r.hs - r.as); homeMar1.push(h1[0] - h1[1]); }
  });
  const first = ok.length ? ok[0].t : null, last = ok.length ? ok[ok.length - 1].t : null;
  return { n: ok.length, first, last, avgTotal: r2(mean(tot)), sdTotal: r2(sdv(tot)), avgH1: r2(mean(tot1)), sdH1: r2(sdv(tot1)), avgTeam: r2(mean(team)), sdTeam: r2(sdv(team)),
    avgTeamH1: r2(mean(team1)), sdTeamH1: r2(sdv(team1)), sdMargin: r2(sdv(mar)), sdMarginH1: r2(sdv(mar1)), homeEdge: r2(mean(homeMar)), homeEdgeH1: r2(mean(homeMar1)), homeGames: homeMar.length };
}
export function teamView(r, tid) {
  const home = r.h.id === tid; if (!home && r.a.id !== tid) return null;
  const h1 = h1Of(r);
  return { id: r.id, t: r.t, home, ns: !!r.ns, opp: home ? r.a.id : r.h.id, oppName: home ? r.a.n : r.h.n, pf: home ? r.hs : r.as, pa: home ? r.as : r.hs, pf1: home ? h1[0] : h1[1], pa1: home ? h1[1] : h1[0], ot: r.ot || 0, ty: r.ty };
}
export function lastGames(finals, tid, before, n) {
  return (finals || []).filter((r) => validFinal(r) && r.ty !== 1 && r.t < before && (r.h.id === tid || r.a.id === tid)).sort((a, b) => b.t - a.t).slice(0, n || 10).map((r) => teamView(r, tid));
}

export const H2H_MAX = 10, H2H_SEASONS = 6;
const seasonOf = (ms) => { const d = new Date(ms); return d.getUTCMonth() >= 2 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
async function cachedJson(url, ttlS, fetchImpl, usable) {
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null, ck = new Request("https://af-espn-cache.local/" + encodeURIComponent(url));
  if (cache) { try { const hit = await cache.match(ck); if (hit) { const body = await hit.json(); if (!usable || usable(body)) return { body, cached: true }; } } catch (_e) {} }
  const r = await espnJson(url, fetchImpl, 15000);
  /* an answer that can not be used is never put away: the next try asks again instead of reading the same bad answer for weeks */
  /* LOCKED NOTE #178: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (r.body && cache && (!usable || usable(r.body))) { try { await cache.put(ck, new Response(JSON.stringify(r.body), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=" + ttlS } })); } catch (_e) {} }
  return r;
}
export function summaryRow(body, id) {
  const c = body && body.header && body.header.competitions && body.header.competitions[0]; if (!c) return null;
  return rowsOf({ events: [{ id, date: c.date, competitions: [c], season: body.header.season }] }, null)[0] || null;
}
/* a report that stays broken counts as missing three times (at least ten minutes apart); then it is passed over, otherwise one broken old report would block this pair for ever */
export async function h2hStillMissing(env, id) {
  let n = 0;
  try {
    await update(env, "espn/h2h-missing.json", {}, (m) => {
      const o = m && typeof m === "object" && !Array.isArray(m) ? m : {}, now = Date.now();
      let [c, at] = Array.isArray(o[id]) ? o[id].map(Number) : [0, 0];
      n = c || 0;
      if (now - at >= 0 && now - at < 6e5) return false; /* asked again within ten minutes is the same try */
      n = (c || 0) + 1; delete o[id]; o[id] = [n, now];
      const keys = Object.keys(o); keys.slice(0, Math.max(0, keys.length - 400)).forEach((k) => { delete o[k]; });
      return o;
    });
  } catch (_e) { return true; }
  return n <= 3;
}
export async function headToHead(env, L, homeId, awayId, before, fetchImpl) {
  const finals = await loadFinals(env, L.key);
  const seen = new Set(), meetings = [];
  const add = (r) => { if (!r || seen.has(r.id) || !(r.t < before) || !validFinal(r) || r.ty === 1) return; const pair = new Set([r.h.id, r.a.id]); if (!pair.has(homeId) || !pair.has(awayId)) return; seen.add(r.id); meetings.push(r); };
  finals.forEach(add);
  const errors = []; let requests = 0;
  for (let s = seasonOf(before), i = 0; i < H2H_SEASONS && meetings.length < H2H_MAX; i++, s--) {
    /* the source hands out the regular season (2) and the games after it (3) apart */
    /* LOCKED NOTE #132: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    const url = ESPN_BASE + L.espn + "/teams/" + encodeURIComponent(homeId) + "/schedule?season=" + s + "&seasontype=", ids = [], events = [];
    for (const r of await Promise.all([2, 3].map((k) => cachedJson(url + k, s < seasonOf(before) ? 7 * 86400 : 6 * 3600, fetchImpl, (b) => !!(b && Array.isArray(b.events)))))) { if (!r.cached) requests++; if (r.body && Array.isArray(r.body.events)) events.push(...r.body.events); else errors.push(s + ": " + (r.error || "espn_schedule_unusable")); }
    events.forEach((e) => { const c = e && e.competitions && e.competitions[0]; if (!c || !(Date.parse(e.date) < before) || seen.has(String(e.id)) || ids.includes(String(e.id))) return; if ((c.competitors || []).some((x) => String(x.team && x.team.id) === String(awayId))) ids.push(String(e.id)); });
    for (const id of ids) {
      if (meetings.length >= H2H_MAX) break;
      const usableSummary = (b) => { const row = summaryRow(b, id), pair = row && new Set([row.h.id, row.a.id]); return !!(row && pair.has(String(homeId)) && pair.has(String(awayId)) && (row.void || !row.done || validFinal(row))); };
      /* LOCKED NOTE #177: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      const sr = await cachedJson(ESPN_BASE + L.espn + "/summary?event=" + encodeURIComponent(id), 30 * 86400, fetchImpl, usableSummary); if (!sr.cached) requests++;
      if (!sr.body) { errors.push(id + ": " + sr.error); continue; }
      const row = summaryRow(sr.body, id);
      /* a meeting whose report came in but can not be used is a gap, not a meeting that never was; a cancelled or unfinished one is neither */
      /* LOCKED NOTE #251: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (!row || (row.done && !row.void && row.ty !== 1 && row.t < before && (!validFinal(row) || !(new Set([row.h.id, row.a.id]).has(String(homeId)) && new Set([row.h.id, row.a.id]).has(String(awayId)))))) { if (await h2hStillMissing(env, id)) errors.push(id + ": espn_summary_unusable"); continue; }
      add(row);
    }
  }
  meetings.sort((a, b) => b.t - a.t);
  return { meetings: meetings.slice(0, H2H_MAX), errors: errors.slice(0, 4), requests };
}
