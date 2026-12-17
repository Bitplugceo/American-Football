/* Data sources for the table tennis worker.
   SportyBet (factsCenter, through the gate: one request every 10 s at most, pauses on rate limits):
     eventResultList?sportId=sr:sport:20&startTime=&endTime=&pageNum=&pageSize=100   finals + in-play rows
     pcUpcomingEvents?sportId=sr:sport:20&marketId=186,238,247&pageSize=100&pageNum=  fixtures with prices
   Sportradar gismo (public stats widget feed; one request per day covers every table tennis match that day):
     sport_matches/20/<YYYY-MM-DD>/0   -> doc[0].data.sport.realcategories[].tournaments[].matches[]
   Both report Sportradar match ids (sr:match:<n>), so the archive joins them exactly. */
import { sbJson } from "./gate.js";
import { SPORT_ID, fromSporty, fromGismo } from "../engine/tt-data.js";

export const MARKET_IDS = ["186", "238", "247"]; /* winner, total points, game total (gamenr=1 is the first game) */
export const GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
export const tournamentsOf = (body) => { const d = body && body.data; return Array.isArray(d) ? d : (d && Array.isArray(d.tournaments) ? d.tournaments : []); };

/* Every page of one results window. complete = every page was read without an error. */
export async function sportyResults(env, start, end, opt) {
  const o = Object.assign({ maxPages: 40, fromPage: 1 }, opt || {}), rows = [];
  let total = 0, pages = 0, err = null, done = false;
  for (let page = o.fromPage; page < o.fromPage + o.maxPages; page++) {
    const r = await sbJson(env, "factsCenter/eventResultList?sportId=" + encodeURIComponent(SPORT_ID) + "&startTime=" + Math.floor(start) + "&endTime=" + Math.floor(end) + "&pageNum=" + page + "&pageSize=100", { kind: "results", reuseMs: 60e3, maxWaitMs: 120e3 });
    if (!r.body) { err = r; break; }
    pages++; total = Number(r.body.data && r.body.data.totalNum) || 0;
    tournamentsOf(r.body).forEach((t) => (t.events || []).forEach((e) => rows.push(fromSporty(e, t))));
    if (page * 100 >= total) { done = true; break; }
  }
  return { rows, totalNum: total, pages, nextPage: done ? null : o.fromPage + pages, complete: done && !err, error: err ? err.error : null, reason: err ? err.reason : null };
}

/* Every page of the upcoming list with the three markets. Raw events are returned for the line mapper. */
export async function sportyUpcoming(env, opt) {
  const o = Object.assign({ maxPages: 8 }, opt || {}), events = [];
  let total = 0, pages = 0, err = null, done = false, at = 0;
  for (let page = 1; page <= o.maxPages; page++) {
    const r = await sbJson(env, "factsCenter/pcUpcomingEvents?sportId=" + encodeURIComponent(SPORT_ID) + "&marketId=" + MARKET_IDS.join(",") + "&pageSize=100&pageNum=" + page, { kind: "snapshot", reuseMs: 0, maxWaitMs: 120e3 });
    if (!r.body) { err = r; break; }
    at = at || r.at || Date.now(); pages++; total = Number(r.body.data && r.body.data.totalNum) || 0;
    tournamentsOf(r.body).forEach((t) => (t.events || []).forEach((e) => events.push({ e, t })));
    if (page * 100 >= total) { done = true; break; }
  }
  return { events, totalNum: total, pages, at, complete: done && !err, error: err ? err.error : null, reason: err ? err.reason : null };
}

/* One gismo day. Never throws: { rows, complete, error }. Cached at the edge (today 2 min, older days 6 h). */
export async function gismoDay(date, opt) {
  const path = "sport_matches/20/" + date + "/0", today = new Date().toISOString().slice(0, 10), ttl = date === today ? 120 : 6 * 3600;
  const fetcher = (opt && opt.fetch) || fetch;
  let body = null, error = null;
  try {
    const cache = typeof caches !== "undefined" ? caches.default : null, ck = new Request("https://tt-gismo.local/" + path);
    const hit = cache ? await cache.match(ck) : null;
    if (hit) body = await hit.json();
    else {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 20000);
      const res = await fetcher(GISMO + path, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0", Referer: "https://www.sportybet.com/" }, signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) error = "gismo_http_" + res.status; else body = await res.json();
      if (body && cache) await cache.put(ck, new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=" + ttl } }));
    }
  } catch (e) { error = "gismo_fetch_failed: " + String(e && e.message || e); }
  const d = body && body.doc && body.doc[0];
  if (!error && (!d || d.event === "exception")) error = "gismo_exception: " + String(d && d.data && d.data.message || "no doc");
  if (error) return { rows: [], complete: false, error };
  const rows = [];
  ((d.data && d.data.sport && d.data.sport.realcategories) || []).forEach((c) => (c.tournaments || []).forEach((t) => (t.matches || []).forEach((m) => rows.push(fromGismo(m, c, t)))));
  return { rows, complete: true, error: null };
}
