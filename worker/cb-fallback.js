/* TT-CB-FALLBACK-V1 (19 Dec 2026, owner: "They should be doing the cloudflare + sportybet just like basketball so the
   shadow own will keep going. Then converting them so it can book 100% perfectly").

   When SportyBet refuses the slate read (rate limit) and the stored snapshot is older than FALLBACK_AGE_MS, the
   snapshot step adds Cloudbet's table tennis matches (Cloudbet's official API, the worker's CLOUDBET_API_KEY).
   Nothing here works around SportyBet's limit: no other headers, accounts or addresses, no extra SportyBet request.

     Only leagues whose SportyBet event ids ARE Sportradar ids can be converted: Czech Liga Pro (sr:tournament:36349)
     and TT Elite Series (sr:tournament:36377). The Setka Cup leagues come to SportyBet from another feed (their
     tournament ids are not Sportradar's), so a Cloudbet Setka match has no SportyBet id to book under and is left out.
     1. Cloudbet table tennis fixtures (with markets) for today and tomorrow.
     2. Each Cloudbet match is paired with its Sportradar match from Sportradar's day list (the same gismo day this
        worker already reads for finals): same two players in any order, start within PAIR_WINDOW_MS, one clear
        winner or nothing. Sportradar's match id is SportyBet's event id (both are sr:match:<n>; the archive already
        joins SportyBet and Sportradar rows on it). A match with no pair is left out: it could not be booked.
     3. Cloudbet's lines are written under SportyBet's ids, exactly as worker/lines.js reads SportyBet:
          total points        -> market 238, specifier total=X,          outcomes 12 Over / 13 Under
          first game total    -> market 247, specifier gamenr=1|total=X, outcomes 12 Over / 13 Under
        so the page, the shadow run, settlement and Book on SportyBet use them unchanged.
     4. Only Cloudbet market keys checked against a live Cloudbet answer (VERIFIED_KEYS) give lines. Until then the
        supplement holds no lines, so nothing unverified is predicted. */
import { normName } from "../engine/tt-data.js";

export const FALLBACK_AGE_MS = 90 * 60e3;
export const PAIR_WINDOW_MS = 90 * 60e3;
export const MAX_EVENTS = 250;
export const VERIFIED_KEYS = new Set([
  /* "table_tennis.xxx|total" / "table_tennis.xxx|first" pairs, added once checked against a live Cloudbet answer */
]);
const CB_BASE = "https://sports-api.cloudbet.com/pub/v2/odds";

export async function cbFixtures(env, dates, fetcher) {
  const key = String(env && env.CLOUDBET_API_KEY || "").trim();
  if (!key) return { events: [], errors: [{ error: "missing_cloudbet_key" }] };
  const f = fetcher || fetch, events = [], errors = [];
  for (const d of dates) {
    try {
      const r = await f(CB_BASE + "/fixtures?sport=table-tennis&date=" + d, { headers: { "X-API-Key": key, accept: "application/json" } });
      if (!r.ok) { errors.push({ date: d, error: "cloudbet_http_" + r.status }); continue; }
      const js = await r.json();
      (js.competitions || []).forEach((c) => (c.events || []).forEach((e) => { if (e && e.id != null) events.push(Object.assign({}, e, { _comp: { key: c.key, name: c.name, category: c.category || null } })); }));
    } catch (e) { errors.push({ date: d, error: "cloudbet_fetch_failed", detail: String(e && e.message || e).slice(0, 120) }); }
  }
  return { events, errors };
}

const kv = (s) => { const o = {}; String(s || "").split("&").forEach((x) => { const i = x.indexOf("="); if (i > 0) o[x.slice(0, i)] = x.slice(i + 1); }); return o; };
const num = (v) => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
/* "total" (whole match points), "first" (first game points) or null, by structure; used only when verified */
export function classify(mk, sub, sel) {
  const k = String(mk || "").toLowerCase(); if (!k.startsWith("table_tennis.")) return null;
  const sp = kv(sub), pp = kv(sel && sel.params);
  if (num(pp.handicap) !== null || num(sp.handicap) !== null || pp.team || sp.team) return null;
  if (num(pp.total) === null && num(sp.total) === null) return null;
  const per = String(pp.period || sp.period || "").toLowerCase();
  if (!per || per === "ft" || per === "match") return /game|set/.test(k) && /1st|first|_1\b/.test(k) ? "first" : "total";
  if (["g1", "game1", "1", "p1", "s1", "set1", "1st_game", "first_game"].includes(per)) return "first";
  return null;
}

/* Cloudbet event -> SportyBet-shaped lines { total: [...], first: [...] } */
export function sbLines(ev, eventId) {
  const out = { total: [], first: [] }, markets = ev && ev.markets || {};
  Object.keys(markets).sort().forEach((mk) => {
    const subs = markets[mk] && markets[mk].submarkets || {};
    Object.keys(subs).forEach((sub) => {
      const sels = Array.isArray(subs[sub] && subs[sub].selections) ? subs[sub].selections : [];
      const anyEnabled = sels.some((s) => s && (!s.status || s.status === "SELECTION_ENABLED"));
      const groups = new Map(); let first = null;
      sels.forEach((s) => {
        const key = classify(mk, sub, s); if (!key || !VERIFIED_KEYS.has(mk + "|" + key)) return;
        const o = String(s.outcome || "").toLowerCase(); if (o !== "over" && o !== "under") return;
        const line = num(kv(s.params).total !== undefined ? kv(s.params).total : kv(sub).total); if (line === null) return;
        if (Math.abs(line * 2 - Math.round(line * 2)) > 1e-9) return; /* quarter lines are not SportyBet lines */
        const enabled = !s.status || s.status === "SELECTION_ENABLED"; if (anyEnabled && !enabled) return;
        const gk = key + "|" + line; if (!groups.has(gk)) { groups.set(gk, { key, line }); if (!first) first = gk; }
        const price = num(s.price), odds = enabled && price > 1 && price < 1000 ? price : null;
        groups.get(gk)[o] = { odds, outcomeId: o === "over" ? "12" : "13", desc: (o === "over" ? "Over " : "Under ") + line, active: !!odds };
      });
      groups.forEach((g, gk) => {
        if (!g.over || !g.under) return;
        const isFirst = g.key === "first";
        out[g.key].push({ key: g.key, marketId: isFirst ? "247" : "238", specifier: (isFirst ? "gamenr=1|" : "") + "total=" + g.line, eventId, line: g.line, over: g.over, under: g.under,
          suspended: !(g.over.odds && g.under.odds), main: gk === first, source: "Cloudbet" });
      });
    });
  });
  return out;
}

const toks = (n) => normName(n).split(" ").filter((t) => t.length >= 2);
export function nameScore(a, b) { const A = toks(a), B = toks(b); if (!A.length || !B.length) return 0; const inter = A.filter((t) => B.includes(t)).length; return inter / Math.max(A.length, B.length); }
/* rows: Sportradar day rows (fromGismo). One clear pair, or null. */
export function srPair(rows, home, away, startMs) {
  const c = [];
  (rows || []).forEach((r) => {
    const dt = Math.abs(r.t - startMs); if (!(dt <= PAIR_WINDOW_MS)) return;
    const straight = Math.min(nameScore(home, r.h.name), nameScore(away, r.a.name)), crossed = Math.min(nameScore(home, r.a.name), nameScore(away, r.h.name));
    const s = Math.max(straight, crossed); if (s < 0.5) return;
    c.push({ r, swapped: crossed > straight, score: s - dt / 36e6 });
  });
  if (!c.length) return null;
  c.sort((x, y) => y.score - x.score);
  if (c.length > 1 && c[0].score - c[1].score < 0.2) return null;
  return c[0];
}

/* SportyBet-shaped markets (as pcUpcomingEvents sends them, the shape worker/lines.js and the page read) */
export function sbMarkets(lines) {
  const out = [];
  const one = (l, id) => out.push({ id, specifier: l.specifier, status: 0, favourite: l.main ? 1 : 0, provider: "cloudbet",
    outcomes: [{ id: "12", desc: "Over " + l.line, odds: l.over.odds ? String(l.over.odds) : "0", isActive: l.over.odds ? 1 : 0 }, { id: "13", desc: "Under " + l.line, odds: l.under.odds ? String(l.under.odds) : "0", isActive: l.under.odds ? 1 : 0 }] });
  lines.total.forEach((l) => one(l, "238")); lines.first.forEach((l) => one(l, "247"));
  return out;
}
/* deps: { cbFixtures(dates) -> {events, errors}, srDay(date) -> rows (fromGismo), leagueOf(row) -> league or null }
   have: Set of event ids SportyBet's snapshot holds. Returns SportyBet-shaped events with their league. */
export async function buildCloudbetEvents(deps, have, now) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const fx = await deps.cbFixtures([day(now), day(now + 86400e3)]);
  const byDay = {}, rowsFor = async (t) => { const out = [], seen = new Set(); for (const d of new Set([day(t - 2 * 3600e3), day(t), day(t + 2 * 3600e3)])) { if (!byDay[d]) byDay[d] = await deps.srDay(d); byDay[d].forEach((r) => { if (!seen.has(r.id)) { seen.add(r.id); out.push(r); } }); } return out; };
  const events = [], skipped = { started: 0, doubles: 0, noSportradar: 0, otherLeague: 0, inSnapshot: 0, noLines: 0, cap: 0 };
  const list = (fx.events || []).filter((e) => e && e.home && e.away).map((e) => Object.assign(e, { _t: Date.parse(e.cutoffTime || e.startTime || "") })).sort((x, y) => x._t - y._t);
  for (const e of list) {
    if (!(e._t > now) || (e.status && !/TRADING/.test(String(e.status)))) { skipped.started++; continue; }
    if (/\//.test(String(e.home.name) + String(e.away.name))) { skipped.doubles++; continue; }
    if (events.length >= MAX_EVENTS) { skipped.cap++; continue; }
    const p = srPair(await rowsFor(e._t), e.home.name, e.away.name, e._t);
    if (!p) { skipped.noSportradar++; continue; }
    const r = p.r, L = deps.leagueOf(r);
    if (!L) { skipped.otherLeague++; continue; }
    if (have && have.has(r.id)) { skipped.inSnapshot++; continue; }
    const lines = sbLines(e, r.id);
    if (!lines.total.length && !lines.first.length) { skipped.noLines++; continue; }
    events.push({ L, ev: { eventId: r.id, estimateStartTime: r.t, status: 0, matchStatus: "Not start", homeTeamId: r.h.id, homeTeamName: r.h.name, awayTeamId: r.a.id, awayTeamName: r.a.name,
      markets: sbMarkets(lines), provider: "cloudbet", cbId: String(e.id) } });
  }
  return { events, skipped, errors: (fx.errors || []).slice(0, 5) };
}
