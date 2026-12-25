/* LOCKED INPUT FILE. Owner order (21 Dec 2026): this code fetches or reads stats, fixtures or market lines. No AI model or developer may
   change, rename, refactor or "fix" it unless the owner asks for that change in their own words.
   tests/locked-inputs.test.mjs fails, and the worker is not deployed, when it is changed. */
/* Design: Cloudbet is the first source of fixtures and lines. The cron keeps a copy of Cloudbet's American football
   lines at all times, written as SportyBet events, and never waits for SportyBet. The SportyBet snapshot is a passive
   extra (owner's order of 24 Dec 2026): it gives the games Cloudbet does not list, and while it is fresh (SB_FRESH_MS)
   a market Cloudbet does not list. Cloudbet's line always stands before it.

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
        favourite 1. Prices are read here only to find the most balanced (main) line when Cloudbet shows them; they are
        never written to the lists. A line Cloudbet lists but has not opened (SELECTION_DISABLED) is kept (status 2,
        isActive 0): a line without a price still counts and is still booked.

   The lists the page reads hold Cloudbet's games plus the SportyBet snapshot's games. For a game both list, Cloudbet's
   lines are used. Every Cloudbet game carries src "cloudbet" and cbId. Booking needs no
   translation: the ids are already SportyBet's. */
import { normTeam } from "./espn.js";
import { getJson, putJson } from "./store.js";

export const CB_BASE = "https://sports-api.cloudbet.com/pub/v2/odds";
export const CB_COMPS = { nfl: "american-football-usa-nfl", ncaaf: "american-football-usa-ncaa" };
export const SB_FRESH_MS = 90 * 60e3, REBUILD_MS = 10 * 60e3, EVENT_FRESH_MS = 20 * 60e3, HORIZON_MS = 4 * 864e5;
export const MAX_EVENT_READS = 16, MAX_EVENTS = 120, PAIR_TOL_MS = 3 * 3600e3;
export const SUP_KEY = "sb/cb-supplement.json";
export const SR_GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
export const CB_MAP = {
  "american_football.totals": { sb: "225", periods: "ft|ot", kind: "total", desc: () => "Over/Under (incl. overtime)" },
  "american_football.totals_period_first_half": { sb: "68", periods: "1h", kind: "total", desc: () => "1st Half - Over/Under" },
  "american_football.team_totals": { sb: { home: "227", away: "228" }, periods: "ft|ot", kind: "team", desc: (t) => t + " Over/Under (incl. overtime)" },
  "american_football.handicap": { sb: "223", periods: "ft|ot", kind: "hcp", desc: () => "Handicap (incl. overtime)" },
};

const kv = (s) => { const o = {}, per = []; String(s || "").split("&").forEach((p) => { const i = p.indexOf("="); if (i <= 0) return; const k = p.slice(0, i), v = p.slice(i + 1); if (k === "period") per.push(v); else o[k] = v; }); o._periods = per.sort().join("|"); return o; };
const num = (v) => { if (v == null || (typeof v === "string" && !v.trim())) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const fmt = (x) => String(Number(x) + 0);
const open = (s) => !!s && s.status === "SELECTION_ENABLED";
const imbalance = (a, b) => (open(a) && open(b) && Number(a.price) > 1 && Number(b.price) > 1 ? Math.abs(1 / Number(a.price) - 1 / Number(b.price)) : null);

export function snapshotAgeMs(snap, now) {
  if (!snap || !snap.at) return Infinity;
  const ats = Object.values(snap.pages || {}).map((p) => Number(p && p.at)).filter((x) => x > 0);
  return Math.max(0, now - (ats.length ? Math.min(...ats) : Number(snap.at)));
}

export function cbNames(t) {
  const out = new Set(); if (!t) return out;
  const a = normTeam(t.name); if (a) out.add(a);
  const k = String(t.key || "").replace(/^[0-9a-f]{3,8}-/, "").replace(/-/g, " "); const b = normTeam(k); if (b) out.add(b);
  return out;
}
export function srNames(t) { const out = new Set(); [t && t.n, t && t.m].forEach((x) => { const k = normTeam(x); if (k) out.add(k); }); return out; }
export function nameSim(a, b) {
  if (!a || !b) return 0; if (a === b) return 1;
  const A = a.split(" "), B = b.split(" "), sb = new Set(B); let common = 0; A.forEach((w) => { if (sb.has(w)) common++; });
  if (!common) return 0;
  const dice = (2 * common) / (A.length + B.length), cover = common / Math.min(A.length, B.length);
  const score = Math.min(0.95, 0.5 * dice + 0.5 * cover - (cover === 1 ? 0 : 0.15));
  /* one shared word alone (a city) never passes: "Miami" is not "Miami Hurricanes" */
  /* LOCKED NOTE #214: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  return Math.min(A.length, B.length) === 1 ? Math.min(score, 0.59) : score;
}
export function teamSim(cbTeam, srTeam) { let best = 0;
  /* a city alone ("new york") must not outvote the full name beside it ("new york giants"): a name that is only the start of a fuller name on the same side is dropped */
  /* LOCKED NOTE #250: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const full = (set) => [...set].filter((x) => ![...set].some((y) => y !== x && y.startsWith(x + " ")));
  full(cbNames(cbTeam)).forEach((x) => full(srNames(srTeam)).forEach((y) => { best = Math.max(best, nameSim(x, y)); })); return best; }

export function srCompactDay(js) {
  const out = [];
  try {
    const cats = js && js.doc && js.doc[0] && js.doc[0].data && js.doc[0].data.sport && js.doc[0].data.sport.realcategories;
    (Array.isArray(cats) ? cats : []).forEach((c) => { if (!c || !Array.isArray(c.tournaments)) return; c.tournaments.forEach((t) => { if (!t || !Array.isArray(t.matches)) return; t.matches.forEach((m) => {
      if (!m || !m._id || !m.teams || !m.teams.home || !m.teams.away) return;
      const tm = (x) => ({ n: String(x.name || ""), m: String(x.mediumname || ""), id: x.uid != null ? "sr:competitor:" + x.uid : x._id != null ? "sr:competitor:" + x._id : null });
      out.push({ id: Number(m._id), uts: Number(m._dt && m._dt.uts) || 0, cat: String(c.name || ""), tn: String(t.name || ""), tid: t._utid != null ? "sr:tournament:" + t._utid : t._tid != null ? "sr:tournament:" + t._tid : "", h: tm(m.teams.home), a: tm(m.teams.away) });
    }); }); });
  } catch (_e) {}
  return out;
}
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

export function sbMarketsFromCloudbet(ev, swapped, names) {
  const out = [], markets = ev && ev.markets && typeof ev.markets === "object" ? ev.markets : {};
  Object.keys(CB_MAP).forEach((mk) => {
    const cfg = CB_MAP[mk], subs = markets[mk] && markets[mk].submarkets || {};
    Object.keys(subs).forEach((sub) => {
      const sp = kv(sub); if (sp._periods !== cfg.periods) return;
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
      const whole = (k) => { const g = byLine.get(k); return cfg.kind === "hcp" ? !!(g.h && g.a) : !!(g.o && g.u && Number(k) > 0); };
      let main = order.find(whole), bestGap = Infinity;
      order.forEach((key) => { const g = byLine.get(key), d = cfg.kind === "hcp" ? imbalance(g.h, g.a) : imbalance(g.o, g.u); if (d !== null && d < bestGap - 1e-9) { bestGap = d; main = key; } });
      order.forEach((key) => {
        const g = byLine.get(key), x = Number(key), fav = key === main ? 1 : 0;
        if (cfg.kind === "hcp") {
          if (!g.h || !g.a) return;
          const hcp = swapped ? -x + 0 : x, sbHome = swapped ? g.a : g.h, sbAway = swapped ? g.h : g.a, ph = open(sbHome), pa = open(sbAway);
          out.push({ id: sbId, specifier: "hcp=" + fmt(hcp), desc: cfg.desc() + " " + fmt(hcp), name: cfg.desc(), status: ph && pa ? 0 : 2, favourite: fav, src: "cloudbet",
            outcomes: [{ id: "1714", isActive: ph ? 1 : 0, desc: "Home (" + (hcp > 0 ? "+" : "") + fmt(hcp) + ")" }, { id: "1715", isActive: pa ? 1 : 0, desc: "Away (" + (-hcp > 0 ? "+" : "") + fmt(-hcp) + ")" }] });
          return;
        }
        if (!g.o || !g.u || !(x > 0)) return;
        const po = open(g.o), pu = open(g.u), d = cfg.desc(teamName);
        out.push({ id: sbId, specifier: "total=" + key, desc: d + " " + key, name: d, status: po && pu ? 0 : 2, favourite: fav, src: "cloudbet",
          outcomes: [{ id: "12", isActive: po ? 1 : 0, desc: "Over " + key }, { id: "13", isActive: pu ? 1 : 0, desc: "Under " + key }] });
      });
    });
  });
  return out;
}

export async function buildSupplement(prev, deps, now) {
  now = now || Date.now();
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const skipped = { outright: 0, started: 0, beyondHorizon: 0, noSportradar: 0, league: 0, noLines: 0, cap: 0, readLater: 0 }, errors = [];
  const prevEvents = prev && Array.isArray(prev.events) ? prev.events : [], prevBy = new Map(prevEvents.map((e) => [String(e && e.cbId), e]));
  const list = [];
  for (const lk of Object.keys(CB_COMPS)) {
    const r = await deps.cbGet("/competitions/" + CB_COMPS[lk]);
    if (!r || !r.body) { errors.push(lk + ": " + String(r && r.error || "no answer")); prevEvents.filter((e) => e && e.lk === lk && e.estimateStartTime > now).forEach((e) => list.push({ keep: e })); continue; }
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
    if (it.keep) { events.push(it.keep); continue; }
    if (events.length >= MAX_EVENTS) { skipped.cap++; continue; }
    const { e, lk, t } = it, old = prevBy.get(String(e.id));
    let pair = null;
    /* LOCKED NOTE #131: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (old && old.srPair && (old.cbT === undefined || old.cbT === t)) pair = old.srPair;
    else {
      const p = srPair(await srFor(t), e, t);
      if (!p) { skipped.noSportradar++; continue; }
      const L = deps.leagueOf(p.g.cat, p.g.tn); const fcs = /fcs|division ii|div\.? ii|women/i.test(p.g.tn);
      if ((L && L.key !== lk) || (!L && fcs)) { skipped.league++; continue; }
      pair = { id: p.g.id, swapped: p.swapped, uts: p.g.uts, cat: p.g.cat, tn: p.g.tn, tid: p.g.tid, h: p.g.h, a: p.g.a };
    }
    const id = "sr:match:" + pair.id;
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
      lk, src: "cloudbet", cbId: String(e.id), readAt, checkedAt: readAt, srPair: pair, cbT: t });
  }
  events.sort((x, y) => x.estimateStartTime - y.estimateStartTime);
  return { ok: true, v: 1, at: now, n: events.length, reads, events, skipped, errors: errors.slice(0, 6) };
}

export function withSupplement(snapEvents, sup, lk, now) {
  const cb = new Map((sup && Array.isArray(sup.events) ? sup.events : []).filter((e) => e && e.lk === lk && e.estimateStartTime > now && (e.markets || []).length).map((e) => [e.eventId, e]));
  const out = [];
  /* LOCKED NOTE #53: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  (snapEvents || []).forEach((e) => {
    const c = cb.get(e.eventId); if (!c) { out.push(e); return; }
    if (!(now - Number(e.checkedAt || 0) <= SB_FRESH_MS)) return;
    const have = new Set(c.markets.map((m) => String(m.id))), more = (e.markets || []).filter((m) => m && !have.has(String(m.id)));
    if (more.length) cb.set(e.eventId, Object.assign({}, c, { markets: c.markets.concat(more) }));
  });
  cb.forEach((e) => { const o = Object.assign({}, e); delete o.srPair; delete o.cbT; delete o.readAt; out.push(o); });
  return out.sort((x, y) => x.estimateStartTime - y.estimateStartTime);
}

export function cbKeyed(env) { return !!String(env && env.CLOUDBET_API_KEY || "").trim(); }
export async function cbGet(env, path) {
  const key = String(env && env.CLOUDBET_API_KEY || "").trim(); if (!key) return { error: "missing_cloudbet_key" };
  try {
    const r = await fetch(CB_BASE + path, { headers: { "X-API-Key": key, accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { error: "cloudbet_http_" + r.status };
    return { body: await r.json() };
  } catch (e) { return { error: "cloudbet_fetch_failed", detail: String(e && e.message || e) }; }
}

export async function srDay(env, date) {
  const k = "sr/day-" + date + ".json", now = Date.now(), got = (await getJson(env, k, null)).value;
  if (got && Array.isArray(got.games) && now - Number(got.at || 0) < 3 * 3600e3) return got.games;
  try {
    const r = await fetch(SR_GISMO + "sport_matches/16/" + date + "/1", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (r.ok) { const js = await r.json(), doc = js && Array.isArray(js.doc) && js.doc[0], cats = doc && doc.data && doc.data.sport && doc.data.sport.realcategories;
      /* only a real gismo answer is cached: an empty, HTML-shaped or truncated 200 must not block retries for the cache life */
      /* LOCKED NOTE #212: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (Array.isArray(cats)) { const games = srCompactDay(js); await putJson(env, k, { at: now, games }); return games; } }
  } catch (_e) {}
  return got && Array.isArray(got.games) ? got.games : [];
}
export async function cbStep(env, now, snap, leagueOf) {
  const age = snapshotAgeMs(snap, now), keyed = cbKeyed(env);
  const out = { keyed, snapshotAgeMin: Number.isFinite(age) ? Math.round(age / 60e3) : null };
  if (!keyed) return out;
  const prevRaw = (await getJson(env, SUP_KEY, null)).value, prev = prevRaw && typeof prevRaw === "object" && !Array.isArray(prevRaw) && Array.isArray(prevRaw.events) ? prevRaw : null;
  const waiting = !!(prev && prev.skipped && prev.skipped.readLater > 0);
  if (prev && !waiting && now - Number(prev.at || 0) < REBUILD_MS) return Object.assign(out, { supplement: { at: prev.at, n: prev.n } });
  const sup = await buildSupplement(prev, { cbGet: (p) => cbGet(env, p), srDay: (d) => srDay(env, d), leagueOf }, now);
  await putJson(env, SUP_KEY, sup);
  return Object.assign(out, { changed: true, supplement: { at: sup.at, n: sup.n, reads: sup.reads, skipped: sup.skipped, errors: sup.errors } });
}
