/* Table tennis engine v3: data layer. Turns raw SportyBet and Sportradar (gismo) rows into one
   canonical, validated match record, and reconciles the two sources. Pure functions, no I/O.

   Canonical row (what the archive stores, one per match id):
     { id, t, cat, tn, league, tid, h: {id, name}, a: {id, name}, st, rawSt,
       games: [[home, away], ...]   completed legal games in played order, home orientation
       sa, sb, gamesToWin, bestOf, target, src, flags: [], ok, reason }
   st is one of: ended | retired | walkover | cancelled | abandoned | postponed | live | scheduled | unknown.
   ok = true only for an ended match whose every game is legal and whose score replays correctly. */
import { legalGame, makeFormat } from "./tt-model.js";

export const DATA_VERSION = "tt-data-v3.0.0";
export const SPORT_ID = "sr:sport:20";
/* The five competitions the current page supports. The archive stores every table tennis competition;
   which of them may be predicted is decided per market by the eligibility rules, not by this list. */
export const KNOWN_LEAGUES = Object.freeze({
  "Czechia - Czech Liga Pro": { gismo: true, utid: "36349" },
  "International - TT Elite Series": { gismo: true, utid: "36377" },
  "International - TT Cup": { gismo: true, utid: "32129" },
  "Czechia - Setka Cup": { gismo: false },
  "Moldova - Setka Cup": { gismo: false },
  "Ukraine - Setka Cup": { gismo: false },
});

export function normName(n) { return String(n == null ? "" : n).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
export function leagueName(cat, tn) {
  let c = String(cat || "").normalize("NFKC").replace(/\s+/g, " ").trim(); const t = String(tn || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  c = c.replace(/^czech republic$/i, "Czechia");
  return c && t ? c + " - " + t : c || t;
}
export const isDoubles = (h, a) => /\//.test(String(h || "") + String(a || ""));

/* Status text -> status class. Order matters: "Ended" with a retirement flag is a retirement. */
export function classifyStatus(text, flags) {
  const s = String(text || "").toLowerCase(), f = flags || {};
  if (f.walkover || /walk ?over|w\.?o\.?\b|forfeit/.test(s)) return "walkover";
  if (f.retired || /retire|defaulted|disqualif/.test(s)) return "retired";
  if (f.cancelled || f.canceled || /cancel/.test(s)) return "cancelled";
  if (f.abandoned || /abandon|interrupt/.test(s)) return "abandoned";
  if (f.postponed || /postpon|delay/.test(s)) return "postponed";
  if (/^ended$|^finished$|^ft$|after|^full ?time$/.test(s)) return "ended";
  if (/not ?start(ed)?\b|scheduled|upcoming|^$/.test(s)) return "scheduled";
  if (/game ?\d|set ?\d|\d(st|nd|rd|th) (game|set)|break|pause|live|in ?progress|started/.test(s)) return "live";
  return "unknown";
}

/* "11:8" | [11, 8] | {home, away} -> [11, 8] or null (never guesses). */
export function parseGame(x) {
  let a, b;
  if (Array.isArray(x)) { a = x[0]; b = x[1]; }
  else if (x && typeof x === "object") { a = x.home; b = x.away; }
  else { const m = /^\s*(\d{1,3})\s*[:\-]\s*(\d{1,3})\s*$/.exec(String(x == null ? "" : x)); if (!m) return null; a = m[1]; b = m[2]; }
  if (a === "" || b === "" || a == null || b == null) return null;
  a = Number(a); b = Number(b);
  return Number.isSafeInteger(a) && Number.isSafeInteger(b) && a >= 0 && b >= 0 ? [a, b] : null;
}

/* Replay an ended match. gamesToWin comes from the source when it states the best-of; otherwise it is
   the winner's game count (exact for a completed match). Returns { ok, reason, ... }. */
export function validateFinal(games, setScore, bestOfHint, target) {
  const fmtT = { target: target || 11 };
  if (!Array.isArray(games) || !games.length) return { ok: false, reason: "no_game_scores" };
  for (let i = 0; i < games.length; i++) if (!games[i] || !legalGame(games[i][0], games[i][1], fmtT)) return { ok: false, reason: "illegal_game_" + (i + 1) + "_" + (games[i] ? games[i].join("-") : "missing") };
  const sa = games.filter((g) => g[0] > g[1]).length, sb = games.length - sa, need = Math.max(sa, sb);
  if (sa === sb) return { ok: false, reason: "no_winner" };
  if (setScore && (setScore[0] !== sa || setScore[1] !== sb)) return { ok: false, reason: "set_score_mismatch_" + setScore.join(":") + "_vs_" + sa + ":" + sb };
  let gamesToWin = need;
  if (bestOfHint != null && bestOfHint !== "") {
    const bo = Number(bestOfHint); if (!Number.isInteger(bo) || bo < 1 || bo % 2 === 0) return { ok: false, reason: "bad_best_of_" + bestOfHint };
    if ((bo + 1) / 2 !== need) return { ok: false, reason: "best_of_" + bo + "_but_winner_has_" + need };
    gamesToWin = (bo + 1) / 2;
  }
  if (gamesToWin < 1 || gamesToWin > 6) return { ok: false, reason: "unsupported_best_of" };
  let x = 0, y = 0;
  for (let i = 0; i < games.length; i++) { if (x === gamesToWin || y === gamesToWin) return { ok: false, reason: "game_after_clincher" }; if (games[i][0] > games[i][1]) x++; else y++; }
  return { ok: true, sa, sb, gamesToWin, bestOf: 2 * gamesToWin - 1, target: fmtT.target };
}
/* Completed games of an unfinished (retired / abandoned) match: every legal game before the first
   illegal or unfinished one, and nobody past the clincher. */
export function completedGames(games, target) {
  const out = []; for (const g of games || []) { if (!g || !legalGame(g[0], g[1], { target: target || 11 })) break; out.push(g); } return out;
}

const competitorId = (raw) => { const s = String(raw == null ? "" : raw).trim(); if (!s) return null; if (/^\d+$/.test(s)) return "sr:competitor:" + s; return s; };
function finish(row, games, setScore, bestOfHint) {
  row.flags = row.flags || [];
  if (isDoubles(row.h.name, row.a.name)) { row.ok = false; row.reason = "doubles"; row.games = games || []; return row; }
  if (!row.h.name || !row.a.name || normName(row.h.name) === normName(row.a.name)) { row.ok = false; row.reason = "bad_participants"; row.games = games || []; return row; }
  if (!(row.t > 0)) { row.ok = false; row.reason = "no_start_time"; row.games = games || []; return row; }
  if (row.st === "ended") {
    const v = validateFinal(games, setScore, bestOfHint, 11);
    row.ok = v.ok; row.reason = v.ok ? "" : v.reason; row.games = games || [];
    if (v.ok) Object.assign(row, { sa: v.sa, sb: v.sb, gamesToWin: v.gamesToWin, bestOf: v.bestOf, target: v.target, boSource: bestOfHint != null && bestOfHint !== "" ? "source" : "inferred" });
  } else if (row.st === "retired" || row.st === "abandoned") {
    row.games = completedGames(games, 11); row.ok = false; row.reason = row.st; row.partial = true;
    if (bestOfHint) { const bo = Number(bestOfHint); if (Number.isInteger(bo) && bo % 2 === 1) { row.gamesToWin = (bo + 1) / 2; row.bestOf = bo; row.boSource = "source"; } }
  } else { row.games = []; row.ok = false; row.reason = row.st; }
  return row;
}

/* SportyBet factsCenter row (eventResultList / pcUpcomingEvents). */
export function fromSporty(e, tour) {
  const c = (e && e.sport && e.sport.category) || {}, tr = c.tournament || {};
  const cat = String(c.name || (tour && (tour.categoryName || (tour.category && tour.category.name))) || ""), tn = String(tr.name || (tour && tour.name) || "");
  const st = classifyStatus(e && e.matchStatus, { walkover: /walkover/i.test(String(e && e.matchStatus)) });
  const raw = Array.isArray(e && e.regularTimeScore) && e.regularTimeScore.length ? e.regularTimeScore : Array.isArray(e && e.gameScore) ? e.gameScore : [];
  const parsed = raw.map(parseGame); const games = parsed.every(Boolean) ? parsed : null;
  const ss = String(e && e.setScore || "").split(":").map((x) => (x === "" ? NaN : Number(x)));
  const row = {
    id: String(e && e.eventId || ""), t: Number(e && e.estimateStartTime) || 0, cat, tn, league: leagueName(cat, tn), tid: String(tr.id || (tour && tour.id) || ""),
    h: { id: competitorId(e && e.homeTeamId), name: String(e && e.homeTeamName || "").trim() }, a: { id: competitorId(e && e.awayTeamId), name: String(e && e.awayTeamName || "").trim() },
    st, rawSt: String(e && e.matchStatus || ""), src: "sporty", flags: [],
  };
  if (!games) { row.flags.push("unparseable_game_scores"); if (row.st === "ended") { row.ok = false; row.reason = "unparseable_game_scores"; row.games = []; return row; } }
  return finish(row, games || [], ss.length === 2 && ss.every(Number.isFinite) ? ss : null, null);
}

/* Sportradar gismo match (sport_matches/20/<date>/0 -> realcategories[].tournaments[].matches[]).
   teams.*.uid is the Sportradar competitor id (equal to SportyBet's homeTeamId, checked on live data);
   teams.*._id is a gismo-internal record id and must not be used for identity. */
export function fromGismo(m, cat, tour) {
  const flags = { walkover: !!(m && m.walkover), retired: !!(m && m.retired), cancelled: !!(m && (m.canceled || m.cancelled)), postponed: !!(m && m.postponed) };
  const statusName = m && m.status && m.status.name;
  const st = m && m.removed ? "cancelled" : classifyStatus(statusName, flags);
  const p = (m && m.periods) || {}, games = []; let gap = false, broken = false;
  for (let i = 1; i <= 15; i++) {
    const s = p["p" + i], empty = !s || (s.home == null && s.away == null);
    if (empty) { gap = true; continue; }
    const g = parseGame(s); if (gap || !g) { broken = true; break; } games.push(g);
  }
  const catName = String((cat && cat.name) || ""), tn = String((tour && tour.name) || "");
  const row = {
    id: "sr:match:" + String(m && m._id || ""), t: (Number(m && m._dt && m._dt.uts) || 0) * 1000, cat: catName, tn, league: leagueName(catName, tn), tid: String(tour && (tour._utid || tour._id) || ""),
    h: { id: competitorId(m && m.teams && m.teams.home && m.teams.home.uid), name: String(m && m.teams && m.teams.home && m.teams.home.name || "").trim() },
    a: { id: competitorId(m && m.teams && m.teams.away && m.teams.away.uid), name: String(m && m.teams && m.teams.away && m.teams.away.name || "").trim() },
    st, rawSt: String(statusName || ""), src: "gismo", flags: [],
  };
  if (broken) { row.flags.push("broken_period_list"); if (st === "ended") { row.ok = false; row.reason = "broken_period_list"; row.games = []; return row; } }
  const r = m && m.result, ss = r && r.home != null && r.away != null ? [Number(r.home), Number(r.away)] : null;
  return finish(row, games, ss && ss.every(Number.isFinite) ? ss : null, m && m.bestofsets != null && m.bestofsets !== "" ? m.bestofsets : null);
}

/* Reconcile two rows for the same match id. Both sources come from Sportradar's feed, so agreement
   checks transcription, not independent truth (recorded as such). */
export function reconcile(x, y) {
  if (!x) return { row: y, agreement: "single" }; if (!y) return { row: x, agreement: "single" };
  const sameOrient = normName(x.h.name) === normName(y.h.name) || (x.h.id && x.h.id === y.h.id);
  const swapOrient = normName(x.h.name) === normName(y.a.name) || (x.h.id && x.h.id === y.a.id);
  const yg = sameOrient ? y.games : swapOrient ? (y.games || []).map((g) => [g[1], g[0]]) : null;
  if (!yg) return { row: x.ok ? x : y, agreement: "conflict", detail: "participants_differ" };
  const eq = x.games.length === yg.length && x.games.every((g, i) => g[0] === yg[i][0] && g[1] === yg[i][1]);
  if (x.ok && y.ok && eq && x.st === y.st) return { row: Object.assign({}, x, { h: { id: x.h.id || (sameOrient ? y.h.id : y.a.id), name: x.h.name }, a: { id: x.a.id || (sameOrient ? y.a.id : y.h.id), name: x.a.name } }), agreement: "both" };
  if (!x.ok && !y.ok && eq && x.st === y.st) return { row: x, agreement: "both" };
  if (x.ok !== y.ok || x.st !== y.st) return { row: x.ok ? x : y.ok ? y : x, agreement: "conflict", detail: "status_or_validity_differs: " + x.src + "=" + x.st + "/" + x.ok + " " + y.src + "=" + y.st + "/" + y.ok };
  return { row: x, agreement: "conflict", detail: "game_scores_differ" };
}

/* Player key inside a rating universe: the competitor id when the source gives one, else the name. */
export const playerKey = (p, league) => (p && p.id ? p.id : "name:" + normName(league) + ":" + normName(p && p.name));
/* Identity across sources, inside one league's rating universe (uni: has(key), alias: { nameKey: id | null }).
   Gismo rows and SportyBet fixtures carry Sportradar competitor ids; SportyBet result rows carry names only,
   and Setka Cup fixtures carry SportyBet-internal ids that no result row ever repeats. So:
   - a row with an id records nameKey -> id (learn = true); a name seen with two different ids becomes
     ambiguous (null) and is never merged;
   - a row without an id uses the id its name is aliased to, else the name key;
   - an id the universe has never rated, whose name key IS rated and was never aliased, is that name-rated
     player (e.g. Setka: ratings learned from names, fixture carries a hashed id). */
export function nameKey(p, league) { return "name:" + normName(league) + ":" + normName(p && p.name); }
export function resolvePlayer(p, league, uni, learn) {
  const nk = nameKey(p, league), al = uni.alias || (uni.alias = {}), id = p && p.id ? String(p.id) : null;
  if (id) {
    if (!uni.has(id) && uni.has(nk) && al[nk] === undefined) return nk;
    if (learn) { if (al[nk] === undefined) al[nk] = id; else if (al[nk] !== id) al[nk] = null; }
    return id;
  }
  return al[nk] || nk;
}
/* A row the rating engine may learn from: ended and valid, or a retirement / abandonment with at least one completed game. */
/* leagueGamesToWin: the league's verified usual format, used only for an unfinished match whose source
   gave no best-of (with kappa = 0 the likelihood of completed games does not depend on it). */
export function engineMatch(row, leagueGamesToWin) {
  if (!row || isDoubles(row.h.name, row.a.name)) return null;
  const partial = (row.st === "retired" || row.st === "abandoned") && row.games && row.games.length > 0;
  const gtw = row.gamesToWin || (partial ? leagueGamesToWin : null);
  if (!(row.ok || (partial && gtw))) return null;
  return { id: row.id, t: row.t, league: row.league, a: playerKey(row.h, row.league), b: playerKey(row.a, row.league), ph: row.h, pa: row.a, games: row.games, fmt: makeFormat({ gamesToWin: gtw, target: row.target || 11 }), complete: !!row.ok };
}
