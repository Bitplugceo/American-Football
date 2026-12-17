/* SportyBet table tennis fixtures and prices -> the engine's three markets.
     186 Winner                         -> winner   outcomes 4 Home / 5 Away
     238 Total points  total=X          -> total    outcomes 12 Over / 13 Under
     247 Game total    gamenr=1|total=X -> first    (gamenr other than 1 is ignored)
   A side is usable only when the market status is 0, the outcome isActive is 1 and the price is above 1.
   The outcome labels must repeat the line ("Over 74.5"), otherwise the market is reported as an issue
   and not used. Best-of comes only from explicit provider evidence; the caller may add a verified league
   profile, labelled as such. Nothing is guessed. */
import { leagueName, normName, classifyStatus } from "../engine/tt-data.js";

export function parseSpec(s) { const o = {}; String(s || "").split(/[|;,]/).forEach((kv) => { const i = kv.indexOf("="); if (i > 0) o[kv.slice(0, i).trim().toLowerCase()] = kv.slice(i + 1).trim(); }); return o; }
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : NaN; };
const outcome = (m, ids, re) => { const l = Array.isArray(m.outcomes) ? m.outcomes : []; return l.find((o) => ids.includes(String(o.id))) || l.find((o) => re.test(String(o.desc || ""))) || null; };
function side(o, open) { if (!o) return null; const odds = num(o.odds), active = open && Number(o.isActive) === 1 && odds > 1 && odds < 1000; return { odds: active ? odds : null, outcomeId: String(o.id), desc: String(o.desc || ""), active }; }
const labelLine = (d) => { const m = String(d || "").match(/(\d+(?:\.\d+)?)\s*$/); return m ? Number(m[1]) : NaN; };

export function mapMarket(m, eventId) {
  const id = String(m && m.id || ""); if (!["186", "238", "247"].includes(id)) return null;
  const spec = parseSpec(m.specifier), open = Number(m.status) === 0;
  if (id === "186") {
    const a = outcome(m, ["4"], /^home\b|^1$/i), b = outcome(m, ["5"], /^away\b|^2$/i);
    if (!a || !b) return { issue: "winner market: outcomes not recognised" };
    const s1 = side(a, open), s2 = side(b, open);
    return { key: "winner", marketId: id, specifier: String(m.specifier || ""), eventId, home: s1, away: s2, suspended: !(s1.odds && s2.odds) };
  }
  if (id === "247") { const g = spec.gamenr || spec.gamenumber || spec.game; if (String(g) !== "1") return null; }
  const line = num(spec.total); if (!Number.isFinite(line)) return { issue: `market ${id} ${m.specifier || ""}: no total in the specifier` };
  if (Math.abs(line * 4 - Math.round(line * 4)) < 1e-9 && Math.abs(line * 2 - Math.round(line * 2)) > 1e-9) return { issue: `market ${id} ${m.specifier}: quarter line not supported` };
  const o = outcome(m, ["12"], /^over\b/i), u = outcome(m, ["13"], /^under\b/i);
  if (!o || !u) return { issue: `market ${id} ${m.specifier}: over/under outcomes not recognised` };
  if (!(Math.abs(labelLine(o.desc) - line) < 1e-9 && Math.abs(labelLine(u.desc) - line) < 1e-9)) return { issue: `market ${id} ${m.specifier}: labels "${o.desc}" / "${u.desc}" do not repeat the line` };
  const so = side(o, open), su = side(u, open);
  return { key: id === "238" ? "total" : "first", marketId: id, specifier: String(m.specifier || ""), eventId, line, over: so, under: su, suspended: !(so.odds && su.odds), main: Number(m.favourite) === 1 };
}

/* Explicit best-of evidence anywhere in the event or its markets ("bestofsets": 5, "best of 7", "bo5"). */
export function bestOfEvidence(event) {
  const found = [];
  const scan = (v) => { if (v == null) return; const s = String(v); for (const re of [/(?:^|[^a-z0-9])best[\s_-]*of(?:[\s_-]*(?:sets|games))?\s*[:=_-]?\s*(\d{1,2})(?!\d)/ig, /(?:^|[^a-z0-9])bo\s*[:=_-]?\s*(\d{1,2})(?!\d)/ig]) { let m; while ((m = re.exec(s))) found.push(Number(m[1])); } };
  const visit = (o, d) => { if (!o || typeof o !== "object" || d > 7) return; for (const k of Object.keys(o)) { const v = o[k];
    if (/^best[\s_-]?of(?:[\s_-]?(?:sets|games))?$/i.test(k) || /^bestofsets$/i.test(k)) { if (/^\d+$/.test(String(v))) found.push(Number(v)); else scan(v); }
    else if (/^(?:format|matchformat|eventformat|variant|specifier)$/i.test(k)) scan(v);
    else if (v && typeof v === "object") visit(v, d + 1); } };
  visit(event, 0);
  const valid = found.filter((n) => Number.isInteger(n) && n >= 1 && n <= 11 && n % 2 === 1), uniq = [...new Set(valid)];
  if (!found.length) return { present: false, bestOf: null };
  if (valid.length !== found.length || uniq.length !== 1) return { present: true, bestOf: null, conflict: true, values: found };
  return { present: true, bestOf: uniq[0] };
}

/* One upcoming SportyBet event -> fixture with every usable line. */
export function fixtureOf(e, t, at) {
  const c = (e && e.sport && e.sport.category) || {}, tr = c.tournament || {};
  const cat = String(c.name || (t && (t.categoryName || (t.category && t.category.name))) || ""), tn = String(tr.name || (t && t.name) || "");
  const fx = {
    eventId: String(e.eventId || ""), t: Number(e.estimateStartTime) || 0, league: leagueName(cat, tn), cat, tn,
    h: { id: e.homeTeamId ? String(e.homeTeamId) : null, name: String(e.homeTeamName || "").trim() }, a: { id: e.awayTeamId ? String(e.awayTeamId) : null, name: String(e.awayTeamName || "").trim() },
    st: classifyStatus(e.matchStatus), bo: bestOfEvidence(e), lines: { winner: null, total: [], first: [] }, issues: [], at: at || Date.now(),
  };
  if (fx.h.id && /^\d+$/.test(fx.h.id)) fx.h.id = "sr:competitor:" + fx.h.id; if (fx.a.id && /^\d+$/.test(fx.a.id)) fx.a.id = "sr:competitor:" + fx.a.id;
  (Array.isArray(e.markets) ? e.markets : []).forEach((m) => { const r = mapMarket(m, fx.eventId); if (!r) return; if (r.issue) fx.issues.push(r.issue); else if (r.key === "winner") fx.lines.winner = r; else fx.lines[r.key].push(r); });
  return fx;
}
export const isDoublesFixture = (fx) => /\//.test(fx.h.name + fx.a.name);
export const sameMatchup = (fx, h, a) => normName(fx.h.name) === normName(h) && normName(fx.a.name) === normName(a);
