/* AF-CB-FALLBACK-V1 (21 Dec 2026, owner: "all the engine should be using cloudbet as backup just like basketball and
   tennis"). Cloudbet American football lines, written as SportyBet events, while SportyBet's upcoming list is old.

   Nothing here works around SportyBet: no other headers, accounts or addresses, and no extra SportyBet request. While the
   SportyBet snapshot is older than FALLBACK_AGE_MS the cron builds a Cloudbet supplement (Cloudbet's official API, the
   worker's CLOUDBET_API_KEY):

     1. Cloudbet's two competitions (keys checked live 21 Dec 2026 through the ice hockey worker's /sporty/catalog):
          american-football-usa-nfl (NFL), american-football-usa-ncaa (NCAAF)
        Outrights are left out; each game's markets come from /events/<id>, at most MAX_EVENT_READS reads per pass,
        each game re-read after EVENT_FRESH_MS.
     2. Each Cloudbet game is paired with its Sportradar game (Sportradar's American football fixture list, sport 16):
        both teams (Cloudbet's short name "KC Chiefs" and the full name in its team key "cd94-kansas-city-chiefs"),
        either order, start within 3 hours, one clear winner or nothing. Sportradar's match id IS SportyBet's event id
        (SportyBet's own events say so: eventSource.preMatchSource BET_RADAR sourceId 71516172 = sr:match:71516172).
        A game with no Sportradar pair is left out: it could not be booked.
     3. Cloudbet's lines are written under SportyBet's market ids, specifiers and outcome ids (the same ones SportyBet's
        snapshot carries, checked on /af/health's sample 21 Dec 2026), from the Sportradar home team's side:
          american_football.totals                    period=ot&period=ft           -> 225 total=X   12 Over / 13 Under
          american_football.totals_period_first_half  period=1h                     -> 68  total=X   12 / 13
          american_football.team_totals               period=ot&period=ft&team=home -> 227 total=X   12 / 13
          american_football.team_totals               period=ot&period=ft&team=away -> 228 total=X   12 / 13
          american_football.handicap                  period=ot&period=ft           -> 223 hcp=X (home) 1714 / 1715
        Cloudbet's handicap=X is its home team's; when Sportradar lists the teams the other way round the home and away
        markets swap and the handicap changes sign. Cloudbet lists each submarket's main line first: that line is marked
        favourite 1. A line Cloudbet lists without a price (SELECTION_DISABLED, price 0, as every line was on 21 Dec) is
        kept with no odds (status 2, isActive 0): owner order, a line without a price still counts and is still booked;
        no price is ever invented.

   The lists the page reads hold the SportyBet snapshot's games plus the supplement's games the snapshot does not hold
   (SportyBet always wins for a game it lists). Every supplement game carries src "cloudbet" and cbId. Booking needs no
   translation: the ids are already SportyBet's. */
import { normTeam } from "./espn.js";
import { getJson, putJson } from "./store.js";

export const CB_BASE = "https://sports-api.cloudbet.com/pub/v2/odds";
export const CB_COMPS = { nfl: "american-football-usa-nfl", ncaaf: "american-football-usa-ncaa" };
export const FALLBACK_AGE_MS = 90 * 60e3, REBUILD_MS = 10 * 60e3, EVENT_FRESH_MS = 20 * 60e3, HORIZON_MS = 4 * 864e5;
export const MAX_EVENT_READS = 16, MAX_EVENTS = 120, PAIR_TOL_MS = 3 * 3600e3;
export const SUP_KEY = "sb/cb-supplement.json";
export const SR_GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
/* Cloudbet market key -> SportyBet market, with the exact Cloudbet period set it must carry */
export const CB_MAP = {
  "american_football.totals": { sb: "225", periods: "ft|ot", kind: "total", desc: () => "Over/Under (incl. overtime)" },
  "american_football.totals_period_first_half": { sb: "68", periods: "1h", kind: "total", desc: () => "1st Half - Over/Under" },
  "american_football.team_totals": { sb: { home: "227", away: "228" }, periods: "ft|ot", kind: "team", desc: (t) => t + " Over/Under (incl. overtime)" },
  "american_football.handicap": { sb: "223", periods: "ft|ot", kind: "hcp", desc: () => "Handicap (incl. overtime)" },
};

const kv = (s) => { const o = {}, per = []; String(s || "").split("&").forEach((p) => { const i = p.indexOf("="); if (i <= 0) return; const k = p.slice(0, i), v = p.slice(i + 1); if (k === "period") per.push(v); else o[k] = v; }); o._periods = per.sort().join("|"); return o; };
const num = (v) => { if (v == null || (typeof v === "string" && !v.trim())) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const fmt = (x) => String(Number(x) + 0);
const price = (s) => (s && s.status === "SELECTION_ENABLED" && Number(s.price) > 1 ? Number(s.price).toFixed(2) : null);

export function snapshotAgeMs(snap, now) {
  if (!snap || !snap.at) return Infinity;
  const ats = Object.values(snap.pages || {}).map((p) => Number(p && p.at)).filter((x) => x > 0);
  return Math.max(0, now - (ats.length ? Math.min(...ats) : Number(snap.at)));
}

/* ---------- names ---------- */
/* every name of a Cloudbet team: its short name and the full name in its key (the hex prefix dropped) */
export function cbNames(t) {
  const out = new Set(); if (!t) return out;
  const a = normTeam(t.name); if (a) out.add(a);
  const k = String(t.key || "").replace(/^[0-9a-f]{3,8}-/, "").replace(/-/g, " "); const b = normTeam(k); if (b) out.add(b);
  return out;
}
export function srNames(t) { const out = new Set(); [t && t.n, t && t.m].forEach((x) => { const k = normTeam(x); if (k) out.add(k); }); return out; }
/* 1 for the same name; otherwise how much of the shorter name's words the other has (Dice-weighted), so "texas state"
   and "texas state bobcats" score high and "new york jets" / "new york giants" do not reach 1 */
export function nameSim(a, b) {
  if (!a || !b) return 0; if (a === b) return 1;
  const A = a.split(" "), B = b.split(" "), sb = new Set(B); let common = 0; A.forEach((w) => { if (sb.has(w)) common++; });
  if (!common) return 0;
  const dice = (2 * common) / (A.length + B.length), cover = common / Math.min(A.length, B.length);
  return Math.min(0.95, 0.5 * dice + 0.5 * cover - (cover === 1 ? 0 : 0.15));
}
export function teamSim(cbTeam, srTeam) { let best = 0; cbNames(cbTeam).forEach((x) => srNames(srTeam).forEach((y) => { best = Math.max(best, nameSim(x, y)); })); return best; }

/* ---------- Sportradar's fixture list (sport 16) -> compact games ---------- */
export function srCompactDay(js) {
  const out = [];
  try {
    (js.doc[0].data.sport.realcategories || []).forEach((c) => (c.tournaments || []).forEach((t) => (t.matches || []).forEach((m) => {
      if (!m || !m._id || !m.teams || !m.teams.home || !m.teams.away) return;
      const tm = (x) => ({ n: String(x.name || ""), m: String(x.mediumname || ""), id: x.uid != null ? "sr:competitor:" + x.uid : x._id != null ? "sr:competitor:" + x._id : null });
      out.push({ id: Number(m._id), uts: Number(m._dt && m._dt.uts) || 0, cat: String(c.name || ""), tn: String(t.name || ""), tid: t._utid != null ? "sr:tournament:" + t._utid : t._tid != null ? "sr:tournament:" + t._tid : "", h: tm(m.teams.home), a: tm(m.teams.away) });
    })));
  } catch (_e) {}
  return out;
}
/* one clear Sportradar game for a Cloudbet game, or null */
export function srPair(srGames, cbEv, startMs) {
  const c = [];
  (srGames || []).forEach((g) => {
    const dt = Math.abs(g.uts * 1000 - startMs); if (!(dt <= PAIR_TOL_MS)) return;
    const straight = Math.min(teamSim(cbEv.home, g.h), teamSim(cbEv.away, g.a)), crossed = Math.min(teamSim(cbEv.home, g.a), teamSim(cbEv.away, g.h));
    const score = Math.max(straight, crossed); if (score < 0.6) return;
    c.push({ g, swapped: crossed > straight, score: score - dt / 36e6 });
  });
  if (!c.length) return null;
  c.sort((x, y) => y.score - x.score);
  if (c.length > 1 && c[0].score - c[1].score < 0.2) return null;
  return c[0];
}

/* ---------- Cloudbet markets -> SportyBet markets (pure) ---------- */
/* ev: Cloudbet event (home = Cloudbet home); swapped: Sportradar lists the teams the other way round;
   names: the Sportradar home / away names (for the team-total descriptions) */
export function sbMarketsFromCloudbet(ev, swapped, names) {
  const out = [], markets = ev && ev.markets && typeof ev.markets === "object" ? ev.markets : {};
  Object.keys(CB_MAP).forEach((mk) => {
    const cfg = CB_MAP[mk], subs = markets[mk] && markets[mk].submarkets || {};
    Object.keys(subs).forEach((sub) => {
      const sp = kv(sub); if (sp._periods !== cfg.periods) return; /* a quarter or other period is never the engine's market */
      let sbId = cfg.sb, teamName = "";
      if (cfg.kind === "team") {
        const cbSide = String(sp.team || "").toLowerCase(); if (cbSide !== "home" && cbSide !== "away") return;
        const sbSide = swapped ? (cbSide === "home" ? "away" : "home") : cbSide; sbId = cfg.sb[sbSide]; teamName = sbSide === "home" ? names.home : names.away;
      }
      const sels = Array.isArray(subs[sub].selections) ? subs[sub].selections : [], byLine = new Map(), order = [];
      sels.forEach((s) => {
        const pp = kv(s && s.params); if (cfg.kind === "team" && String(pp.team || sp.team || "").toLowerCase() !== String(sp.team).toLowerCase()) return;
        const x = num(cfg.kind === "hcp" ? pp.handicap : pp.total); if (x === null) return;
        const o = String(s.outcome || "").toLowerCase(), key = fmt(x);
        if (!byLine.has(key)) { byLine.set(key, {}); order.push(key); }
        const slot = cfg.kind === "hcp" ? (o === "home" ? "h" : o === "away" ? "a" : "") : (o === "over" ? "o" : o === "under" ? "u" : "");
        if (slot && !byLine.get(key)[slot]) byLine.get(key)[slot] = s;
      });
      order.forEach((key, i) => {
        const g = byLine.get(key), x = Number(key);
        if (cfg.kind === "hcp") {
          if (!g.h || !g.a) return;
          /* SportyBet's hcp is its home team's: Cloudbet's home handicap, or minus it when the teams are swapped */
          const hcp = swapped ? -x + 0 : x, sbHome = swapped ? g.a : g.h, sbAway = swapped ? g.h : g.a, ph = price(sbHome), pa = price(sbAway);
          out.push({ id: sbId, specifier: "hcp=" + fmt(hcp), desc: cfg.desc() + " " + fmt(hcp), name: cfg.desc(), status: ph && pa ? 0 : 2, favourite: i === 0 ? 1 : 0, src: "cloudbet",
            outcomes: [{ id: "1714", odds: ph, isActive: ph ? 1 : 0, desc: "Home (" + (hcp > 0 ? "+" : "") + fmt(hcp) + ")" }, { id: "1715", odds: pa, isActive: pa ? 1 : 0, desc: "Away (" + (-hcp > 0 ? "+" : "") + fmt(-hcp) + ")" }] });
          return;
        }
        if (!g.o || !g.u || !(x > 0)) return;
        const po = price(g.o), pu = price(g.u), d = cfg.desc(teamName);
        out.push({ id: sbId, specifier: "total=" + key, desc: d + " " + key, name: d, status: po && pu ? 0 : 2, favourite: i === 0 ? 1 : 0, src: "cloudbet",
          outcomes: [{ id: "12", odds: po, isActive: po ? 1 : 0, desc: "Over " + key }, { id: "13", odds: pu, isActive: pu ? 1 : 0, desc: "Under " + key }] });
      });
    });
  });
  out.forEach((m) => m.outcomes.forEach((o) => { if (o.odds == null) delete o.odds; }));
  return out;
}

/* ---------- the supplement ---------- */
/* deps: { cbGet(path) -> {body}|{error}, srDay(date) -> compact Sportradar games, leagueOf(cat, tn) -> league | null }
   prev: the last supplement (its games are re-used until EVENT_FRESH_MS); inSnap: Set of the snapshot's event ids */
export async function buildSupplement(prev, inSnap, deps, now) {
  now = now || Date.now();
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const skipped = { outright: 0, started: 0, beyondHorizon: 0, noSportradar: 0, league: 0, inSnapshot: 0, noLines: 0, cap: 0, readLater: 0 }, errors = [];
  const prevBy = new Map(((prev && prev.events) || []).map((e) => [String(e.cbId), e]));
  const list = [];
  for (const lk of Object.keys(CB_COMPS)) {
    const r = await deps.cbGet("/competitions/" + CB_COMPS[lk]);
    if (!r || !r.body) { errors.push(lk + ": " + String(r && r.error || "no answer")); (prev && prev.events || []).filter((e) => e.lk === lk && e.estimateStartTime > now).forEach((e) => list.push({ keep: e })); continue; }
    (r.body.events || []).forEach((e) => {
      if (!e || e.type !== "EVENT_TYPE_EVENT" || !e.home || !e.away) { skipped.outright++; return; }
      const t = Date.parse(e.cutoffTime || ""); if (!(t > now) || (e.status && e.status !== "TRADING")) { skipped.started++; return; }
      if (t - now > HORIZON_MS) { skipped.beyondHorizon++; return; }
      list.push({ e, lk, t });
    });
  }
  list.sort((x, y) => (x.t || (x.keep && x.keep.estimateStartTime) || 0) - (y.t || (y.keep && y.keep.estimateStartTime) || 0));
  const srByDate = {};
  const srFor = async (t) => { const out = [], seen = new Set(); for (const d of new Set([day(t - PAIR_TOL_MS), day(t), day(t + PAIR_TOL_MS)])) { if (!srByDate[d]) srByDate[d] = await deps.srDay(d); srByDate[d].forEach((g) => { if (!seen.has(g.id)) { seen.add(g.id); out.push(g); } }); } return out; };
  const events = []; let reads = 0;
  for (const it of list) {
    if (it.keep) { if (!inSnap.has(it.keep.eventId)) events.push(it.keep); continue; }
    if (events.length >= MAX_EVENTS) { skipped.cap++; continue; }
    const { e, lk, t } = it, old = prevBy.get(String(e.id));
    let pair = null;
    if (old && old.srPair) pair = old.srPair;
    else {
      const p = srPair(await srFor(t), e, t);
      if (!p) { skipped.noSportradar++; continue; }
      const L = deps.leagueOf(p.g.cat, p.g.tn); const fcs = /fcs|division ii|div\.? ii|women/i.test(p.g.tn);
      if ((L && L.key !== lk) || (!L && fcs)) { skipped.league++; continue; }
      pair = { id: p.g.id, swapped: p.swapped, uts: p.g.uts, cat: p.g.cat, tn: p.g.tn, tid: p.g.tid, h: p.g.h, a: p.g.a };
    }
    const id = "sr:match:" + pair.id;
    if (inSnap.has(id)) { skipped.inSnapshot++; continue; }
    let markets = old && old.markets, readAt = old && old.readAt;
    if (!old || now - Number(old.readAt || 0) >= EVENT_FRESH_MS) {
      if (reads < MAX_EVENT_READS) {
        reads++;
        const r = await deps.cbGet("/events/" + encodeURIComponent(e.id));
        if (r && r.body) { markets = sbMarketsFromCloudbet(r.body, pair.swapped, { home: pair.h.n, away: pair.a.n }); readAt = now; }
        else errors.push("event " + e.id + ": " + String(r && r.error || "no answer"));
      } else if (!old) { skipped.readLater++; continue; }
    }
    if (!markets || !markets.length) { skipped.noLines++; continue; }
    events.push({ eventId: id, gameId: "", estimateStartTime: (pair.uts * 1000) || t, status: 0, matchStatus: "Not start",
      homeTeamId: pair.h.id, homeTeamName: pair.h.n, awayTeamId: pair.a.id, awayTeamName: pair.a.n, markets,
      sport: { id: "sr:sport:16", name: "American Football", category: { name: pair.cat, tournament: { id: pair.tid, name: pair.tn } } },
      lk, src: "cloudbet", cbId: String(e.id), readAt, checkedAt: readAt, srPair: pair });
  }
  events.sort((x, y) => x.estimateStartTime - y.estimateStartTime);
  return { ok: true, v: 1, at: now, n: events.length, reads, events, skipped, errors: errors.slice(0, 6) };
}

/* the events of one league the page reads: the snapshot's, plus the supplement's games the snapshot does not hold */
export function withSupplement(snapEvents, sup, lk, now) {
  const have = new Set((snapEvents || []).map((e) => e.eventId));
  const add = ((sup && sup.events) || []).filter((e) => e.lk === lk && !have.has(e.eventId) && e.estimateStartTime > now).map((e) => { const o = Object.assign({}, e); delete o.srPair; delete o.readAt; return o; });
  return (snapEvents || []).concat(add).sort((x, y) => x.estimateStartTime - y.estimateStartTime);
}

/* ---------- worker side (network) ---------- */
export function cbKeyed(env) { return !!String(env && env.CLOUDBET_API_KEY || "").trim(); }
export async function cbGet(env, path) {
  const key = String(env && env.CLOUDBET_API_KEY || "").trim(); if (!key) return { error: "missing_cloudbet_key" };
  try {
    const r = await fetch(CB_BASE + path, { headers: { "X-API-Key": key, accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { error: "cloudbet_http_" + r.status };
    return { body: await r.json() };
  } catch (e) { return { error: "cloudbet_fetch_failed", detail: String(e && e.message || e) }; }
}

/* Sportradar's American football fixture list for one UTC day, kept 3 hours in R2 (af/v1/sr/day-<date>.json) */
export async function srDay(env, date) {
  const k = "sr/day-" + date + ".json", now = Date.now(), got = (await getJson(env, k, null)).value;
  if (got && Array.isArray(got.games) && now - Number(got.at || 0) < 3 * 3600e3) return got.games;
  try {
    const r = await fetch(SR_GISMO + "sport_matches/16/" + date + "/1", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (r.ok) { const games = srCompactDay(await r.json()); await putJson(env, k, { at: now, games }); return games; }
  } catch (_e) {}
  return got && Array.isArray(got.games) ? got.games : [];
}
/* the cron's Cloudbet step: rebuilds the supplement every REBUILD_MS while the SportyBet snapshot is old */
export async function cbStep(env, now, snap, leagueOf) {
  const age = snapshotAgeMs(snap, now), stale = age > FALLBACK_AGE_MS, keyed = cbKeyed(env);
  const out = { keyed, stale, snapshotAgeMin: Number.isFinite(age) ? Math.round(age / 60e3) : null };
  if (!stale || !keyed) return out;
  const prev = (await getJson(env, SUP_KEY, null)).value;
  if (prev && now - Number(prev.at || 0) < REBUILD_MS) return Object.assign(out, { supplement: { at: prev.at, n: prev.n } });
  const inSnap = new Set(); Object.values(snap && snap.pages || {}).forEach((p) => (p.events || []).forEach((e) => inSnap.add(e.eventId)));
  const sup = await buildSupplement(prev, inSnap, { cbGet: (p) => cbGet(env, p), srDay: (d) => srDay(env, d), leagueOf }, now);
  await putJson(env, SUP_KEY, sup);
  return Object.assign(out, { changed: true, supplement: { at: sup.at, n: sup.n, reads: sup.reads, skipped: sup.skipped, errors: sup.errors } });
}
