/* TEMPORARY TEST (18 Dec 2026): can the worker read SofaScore? SofaScore answers the coding sandbox with 403; this route
   asks it once from Cloudflare, for one day's table tennis schedule, and reports what came back (status, how many
   matches, the Setka Cup tournaments, one sample with set scores). It makes at most one round of requests per 5 minutes
   whoever calls it (the last answer is kept in R2). Remove this file and its import in tt-worker.js if SofaScore refuses. */
import { getJson, putJson, hasStore } from "./store.js";

const KEY = "sofa/test.json", REUSE_MS = 5 * 60e3;
const HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", Accept: "application/json", Referer: "https://www.sofascore.com/" };
const json = (o, status) => new Response(JSON.stringify(o, null, 1), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });

async function tryOne(url) {
  const out = { url, at: Date.now() };
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(url, { headers: HEADERS, signal: ctl.signal }); clearTimeout(t);
    const text = await r.text(); out.status = r.status; out.type = r.headers.get("content-type"); out.bytes = text.length;
    let d = null; try { d = JSON.parse(text); } catch (_e) { out.sample = text.replace(/\s+/g, " ").slice(0, 300); return out; }
    const ev = Array.isArray(d.events) ? d.events : [];
    out.events = ev.length;
    const tours = {}; ev.forEach((e) => { const n = ((e.tournament && e.tournament.category && e.tournament.category.name) || "?") + " - " + ((e.tournament && e.tournament.name) || "?"); tours[n] = (tours[n] || 0) + 1; });
    out.tournaments = tours;
    const setka = ev.filter((e) => /setka/i.test(JSON.stringify(e.tournament || {})) && e.status && e.status.type === "finished");
    out.setkaFinished = setka.length;
    const s = setka[0];
    if (s) out.sample = { id: s.id, start: s.startTimestamp, tournament: s.tournament && s.tournament.name, category: s.tournament && s.tournament.category && s.tournament.category.name, home: s.homeTeam && s.homeTeam.name, away: s.awayTeam && s.awayTeam.name, homeScore: s.homeScore, awayScore: s.awayScore, status: s.status };
    if (!ev.length) out.sample = text.slice(0, 300);
  } catch (e) { out.error = String(e && e.message || e); }
  return out;
}

export async function sofaTestRoute(request, env) {
  const url = new URL(request.url); if (url.pathname !== "/sofa/test") return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") || "") ? url.searchParams.get("day") : new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  if (hasStore(env)) { const prev = (await getJson(env, KEY, null)).value; if (prev && prev.day === day && Date.now() - prev.at < REUSE_MS) return json(Object.assign({ reused: true }, prev)); }
  const res = { at: Date.now(), day, answers: [] };
  for (const host of ["https://api.sofascore.com", "https://www.sofascore.com"]) {
    const a = await tryOne(host + "/api/v1/sport/table-tennis/scheduled-events/" + day); res.answers.push(a);
    if (a.status === 200 && a.events > 0) break;
  }
  if (hasStore(env)) await putJson(env, KEY, res);
  return json(res);
}
