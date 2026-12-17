/* Table tennis engine v3: player identity across sources. Pure (no I/O); shared by the worker and the backtest.

   Rules (in this order, nothing is ever guessed):
   1. IDs first. Sportradar competitor ids (gismo teams.*.uid = SportyBet homeTeamId) and SportyBet's own ids
      (Setka Cup) decide who is who. Names are never compared when both sides carry an id.
   2. The IdentityBook records which ids each name was seen with, per league. A name seen with two or more
      ids (inside 180 days of its latest sighting) is AMBIGUOUS: a result row carrying only that name is not
      learned from, and a fixture with that name is not predicted.
   3. A name with no id resolves to the single id its name is linked to, else to a name key.
   4. Matching a match from another site (or typed in by hand) never relies on one name: league (optional),
      start time within a tolerance AND both players must point to exactly one fixture. Exact names (any
      word order, accents, punctuation, case) or a confirmed alias match; spelling variants and initials
      only produce a suggestion that a person confirms once (the alias is then permanent). */
import { normName } from "./tt-data.js";

export const IDENTITY_VERSION = "tt-id-1";
export const KEEP_MS = 180 * 864e5;
export const EVENT_KEEP_MS = 4 * 864e5;

/* ---------------- names ---------------- */
export const nameTokens = (name) => normName(name).split(" ").filter(Boolean);
/* Word order does not matter: "Grohsgott, Jiri" = "Jiri Grohsgott" = "GROHSGOTT Jiří". */
export const canonName = (name) => nameTokens(name).sort().join(" ");
export const nameKeyOf = (league, name) => "name:" + normName(league) + ":" + canonName(name);

/* Transliteration skeleton of one word: Serhii / Sergii / Sergiy / Serhiy -> the same skeleton.
   Used only to SUGGEST a match; a suggestion is never used without confirmation. */
export function skeleton(tok) {
  let s = String(tok || "");
  s = s.replace(/shch/g, "s").replace(/sch/g, "s").replace(/tch/g, "c").replace(/sh/g, "s").replace(/ch/g, "c").replace(/kh/g, "h").replace(/zh/g, "z")
    .replace(/ts|tz|cz/g, "c").replace(/sz/g, "s").replace(/ph/g, "f").replace(/ck|q/g, "k").replace(/x/g, "ks").replace(/w/g, "v").replace(/g/g, "h").replace(/[yj]/g, "i")
    .replace(/(ei|ii|ie)$/g, "i");
  return s.replace(/(.)\1+/g, "$1");
}
export const LEVEL = { none: 0, initial: 1, variant: 2, exact: 3, confirmed: 4 };
function initialsFit(S, L) {
  if (S.length !== L.length || !S.some((t) => t.length === 1)) return false;
  const full = S.filter((t) => t.length > 1), inits = S.filter((t) => t.length === 1), left = L.slice();
  if (!full.some((t) => t.length >= 3)) return false;
  for (const t of full) { const k = left.findIndex((x) => x === t || skeleton(x) === skeleton(t)); if (k < 0) return false; left.splice(k, 1); }
  for (const c of inits) { const k = left.findIndex((x) => x[0] === c); if (k < 0) return false; left.splice(k, 1); }
  return true;
}
/* "exact" | "variant" | "initial" | "none" */
export function compareNames(a, b) {
  const A = nameTokens(a), B = nameTokens(b);
  if (!A.length || !B.length) return "none";
  if (A.slice().sort().join(" ") === B.slice().sort().join(" ")) return "exact";
  if (A.length === B.length && A.map(skeleton).sort().join(" ") === B.map(skeleton).sort().join(" ")) return "variant";
  if (initialsFit(A, B) || initialsFit(B, A)) return "initial";
  return "none";
}

/* ---------------- the identity book ---------------- */
export class IdentityBook {
  constructor(o) {
    o = o || {};
    this.v = IDENTITY_VERSION;
    this.leagues = o.leagues || {};     /* league -> { names: { canon: { id: lastSeen } }, shown: { id: display name } } */
    this.events = o.events || {};       /* SportyBet eventId -> { t, league, h: {id, name}, a: {id, name} } (fixtures seen before the start) */
    this.confirmed = o.confirmed || {}; /* canon of an outside name -> { id, name, by, at } (a person confirmed it) */
    this.review = o.review || [];       /* outside matches that could not be matched safely, newest first */
    this.changes = o.changes || 0;      /* number of new name-id links ever recorded */
  }
  static fromJSON(o) { return new IdentityBook(o && o.v === IDENTITY_VERSION ? o : null); }
  toJSON() { return { v: this.v, leagues: this.leagues, events: this.events, confirmed: this.confirmed, review: this.review, changes: this.changes }; }
  L(league) { return this.leagues[league] || (this.leagues[league] = { names: {}, shown: {} }); }

  /* Record that `name` was seen with `id` in `league` at time t. Returns true for a new link. */
  learn(league, name, id, t) {
    const c = canonName(name); if (!id || !c || !league) return false;
    const L = this.L(league), e = L.names[c] || (L.names[c] = {}), isNew = !(id in e);
    e[id] = Math.max(e[id] || 0, Number(t) || 0); L.shown[id] = String(name).trim();
    if (isNew) this.changes++;
    return isNew;
  }
  learnRow(row) { if (!row || !row.league) return 0; let n = 0; for (const p of [row.h, row.a]) if (p && p.id && !/\//.test(p.name || "")) n += this.learn(row.league, p.name, p.id, row.t) ? 1 : 0; return n; }
  /* Ids linked to a name: those seen within KEEP_MS of the name's latest sighting. */
  idsFor(league, name) {
    const L = this.leagues[league], e = L && L.names[canonName(name)]; if (!e) return [];
    const last = Math.max(...Object.values(e)); return Object.keys(e).filter((id) => e[id] >= last - KEEP_MS).sort();
  }
  /* undefined: no id known; null: ambiguous (two or more ids); otherwise the one id. */
  idFor(league, name) { const ids = this.idsFor(league, name); return ids.length === 0 ? undefined : ids.length === 1 ? ids[0] : null; }
  ambiguous(league, name) { return this.idFor(league, name) === null; }
  ambiguousNames() {
    const out = [];
    for (const [league, L] of Object.entries(this.leagues)) for (const c of Object.keys(L.names)) { const ids = this.idsFor(league, c); if (ids.length > 1) out.push({ league, name: c, ids: ids.map((id) => ({ id, shown: L.shown[id] || null, lastSeen: L.names[c][id] })) }); }
    return out;
  }
  displayName(id) { for (const L of Object.values(this.leagues)) if (L.shown[id]) return L.shown[id]; return null; }
  knowsId(id) { for (const L of Object.values(this.leagues)) if (L.shown[id]) return true; return false; }

  /* Fixtures seen before the start: their player ids are attached to the later result row of the same event
     (SportyBet results carry names only). */
  rememberEvent(fx) {
    if (!fx || !fx.eventId || !fx.h || !fx.a || !fx.h.id || !fx.a.id) return;
    this.events[fx.eventId] = { t: fx.t, league: fx.league, h: { id: fx.h.id, name: fx.h.name }, a: { id: fx.a.id, name: fx.a.name } };
  }
  /* Attach ids to a names-only result row from the fixture seen earlier. Only when both names agree exactly
     (any word order) in the same orientation; otherwise the row is flagged and left with names only. */
  enrichRow(row) {
    if (!row || (row.h.id && row.a.id)) return row;
    const ev = this.events[row.id]; if (!ev) return row;
    if (canonName(ev.h.name) === canonName(row.h.name) && canonName(ev.a.name) === canonName(row.a.name)) {
      return Object.assign({}, row, { h: { id: row.h.id || ev.h.id, name: row.h.name }, a: { id: row.a.id || ev.a.id, name: row.a.name }, flags: (row.flags || []).concat("ids_from_fixture") });
    }
    return Object.assign({}, row, { flags: (row.flags || []).concat("fixture_names_differ") });
  }
  prune(now) {
    for (const L of Object.values(this.leagues)) for (const [c, e] of Object.entries(L.names)) { for (const id of Object.keys(e)) if (e[id] < now - KEEP_MS) delete e[id]; if (!Object.keys(e).length) delete L.names[c]; }
    for (const [k, ev] of Object.entries(this.events)) if (!(ev.t > now - EVENT_KEEP_MS)) delete this.events[k];
    if (this.review.length > 300) this.review.length = 300;
  }
  addReview(item) {
    const key = item.key; this.review = this.review.filter((x) => x.key !== key); this.review.unshift(item);
    if (this.review.length > 300) this.review.length = 300;
  }
}

/* ---------------- keys for the rating engine ---------------- */
/* Key to LEARN from a result row's player. null = cannot be attributed (name shared by two ids): skip the match. */
export function learnKey(p, league, book) {
  if (p && p.id) return String(p.id);
  const id = book ? book.idFor(league, p && p.name) : undefined;
  if (id === null) return null;
  return id || nameKeyOf(league, p && p.name);
}
/* Key to PREDICT a fixture's player. has(key) tells whether the ratings know a key.
   { key, via: "id" | "name", blocked: reason | null } */
export function predictKey(p, league, book, has) {
  const nk = nameKeyOf(league, p && p.name), linked = book ? book.idFor(league, p && p.name) : undefined;
  if (linked === null) return { key: null, via: null, blocked: "the name '" + String(p && p.name) + "' is used by more than one player in " + league };
  if (p && p.id) {
    const id = String(p.id);
    if (linked && linked !== id) return { key: null, via: null, blocked: "the name '" + String(p.name) + "' is linked to another player id (" + linked + ") in " + league };
    if (has(id) || !has(nk)) return { key: id, via: "id", blocked: null };
    return { key: nk, via: "name", blocked: null };
  }
  if (linked) return { key: linked, via: "id", blocked: null };
  return { key: nk, via: "name", blocked: null };
}

/* ---------------- matching a match from another site ---------------- */
/* q: { home, away, start (ms), league? }. fixtures: the worker's snapshot fixtures.
   Returns { status: "matched" | "needs_confirmation" | "ambiguous" | "unmatched", fixture?, swapped?, level?, candidates }. */
export function matchFixture(q, fixtures, book, opt) {
  const tol = ((opt && opt.toleranceMin) || 15) * 60e3, start = Number(q && q.start);
  if (!q || !q.home || !q.away || !Number.isFinite(start)) return { status: "unmatched", reason: "home, away and start are required", candidates: [] };
  const conf = (name) => book && book.confirmed[canonName(name)];
  const lvl = (qName, fp) => {
    const c = conf(qName);
    if (c) return c.id === fp.id ? LEVEL.confirmed : LEVEL.none; /* confirmed as someone else */
    return LEVEL[compareNames(qName, fp.name)];
  };
  const score = (f) => {
    const s = Math.min(lvl(q.home, f.h), lvl(q.away, f.a)), w = Math.min(lvl(q.home, f.a), lvl(q.away, f.h));
    return w > s ? { level: w, swapped: true } : { level: s, swapped: false };
  };
  const pool = (fixtures || []).filter((f) => f && f.h && f.a && (!q.league || f.league === q.league));
  const near = pool.filter((f) => Math.abs(f.t - start) <= tol).map((f) => Object.assign({ f }, score(f))).filter((x) => x.level >= LEVEL.initial).sort((x, y) => y.level - x.level);
  const brief = (x) => ({ eventId: x.f.eventId, league: x.f.league, start: x.f.t, home: x.f.h.name, away: x.f.a.name, swapped: x.swapped, level: Object.keys(LEVEL).find((k) => LEVEL[k] === x.level) });
  if (!near.length) {
    const elsewhere = pool.map((f) => Object.assign({ f }, score(f))).filter((x) => x.level >= LEVEL.initial).slice(0, 3).map(brief);
    return { status: "unmatched", reason: elsewhere.length ? "these players have a fixture, but not within " + tol / 60e3 + " minutes of that start time" : "no fixture with both players", candidates: elsewhere };
  }
  if (near.length > 1) return { status: "ambiguous", reason: near.length + " fixtures fit; refusing to pick one", candidates: near.slice(0, 5).map(brief) };
  const x = near[0];
  if (x.level >= LEVEL.exact) return { status: "matched", fixture: x.f, swapped: x.swapped, level: brief(x).level, candidates: [brief(x)] };
  return { status: "needs_confirmation", reason: "names only resemble each other (" + brief(x).level + "); confirm each player once and the match becomes exact", fixture: x.f, swapped: x.swapped, level: brief(x).level, candidates: [brief(x)],
    suggest: [[q.home, x.swapped ? x.f.a : x.f.h], [q.away, x.swapped ? x.f.h : x.f.a]].filter(([n, p]) => compareNames(n, p.name) !== "exact" && !(conf(n) && conf(n).id === p.id)).map(([n, p]) => ({ name: n, id: p.id, as: p.name })) };
}
