/* Design: The bookmakers' lines of past games. ESPN keeps for most games of the American leagues what its bookmakers showed at the start of the game, for
   the later ones also their first line. With them the past seasons can be played against real lines: how much is a number of our own worth beside the
   line, and does it see where a line moves. Every game is asked once. Nothing here goes through the Worker, and nothing of it is shown.
     <seasons>/<league>-lines.json.gz  { v, at, games: { "<ESPN game>": row } }   row: [bookmakers, last, first] or 0 when there is none
     last, first: [handicap of the home side, total, price home wins, price away wins, price home handicap, away handicap, over, under] or 0; prices are
     decimal, null where unknown; several bookmakers count as their middle one */
export const CORE = "https://sports.core.api.espn.com/v2/sports/";
const num = (x) => { const n = Number(x); return x === null || x === undefined || x === "" || !Number.isFinite(n) ? null : n; }, r3 = (x) => (x === null ? null : Math.round(x * 1000) / 1000);
/* American prices (-110, +150) as decimal ones */
export const decimal = (x) => { const n = num(x); return n === null || Math.abs(n) < 100 ? null : r3(n > 0 ? 1 + n / 100 : 1 + 100 / -n); };
const middle = (v) => { const l = v.filter((x) => x !== null).sort((a, b) => a - b); return l.length ? l[Math.floor((l.length - 1) / 2)] : null; };
/* sites that guess instead of taking bets, and lines that move while the game runs */
const NO_BOOK = /live|teamrankings|numberfire|accuscore|fantasy|consensus/i, FIRST = /^opening$/i;
const priceOf = (o) => (o ? decimal(o.american !== undefined ? o.american : o.alternateDisplayValue) : null), lineOf = (o) => (o ? num(String(o.american !== undefined ? o.american : o.alternateDisplayValue).replace(/^[ou+]/i, "")) : null);
function side(x, when) {
  const h = x.homeTeamOdds && x.homeTeamOdds[when], a = x.awayTeamOdds && x.awayTeamOdds[when], t = x[when]; if (!h && !a && !t) return null;
  return [lineOf(h && h.pointSpread), t ? lineOf(t.total) : null, priceOf(h && h.moneyLine), priceOf(a && a.moneyLine), priceOf(h && h.spread), priceOf(a && a.spread), priceOf(t && t.over), priceOf(t && t.under)];
}
const top = (x) => { const h = x.homeTeamOdds || {}, a = x.awayTeamOdds || {}; return [num(x.spread), num(x.overUnder) > 0 ? num(x.overUnder) : null, decimal(h.moneyLine), decimal(a.moneyLine), decimal(h.spreadOdds), decimal(a.spreadOdds), decimal(x.overOdds), decimal(x.underOdds)]; };
const join = (l) => (l.length ? l[0].map((_v, i) => middle(l.map((r) => r[i]))) : 0), some = (r) => r && (r[0] !== null || r[1] !== null || r[2] !== null);
export function rowOf(body) {
  const items = ((body && body.items) || []).filter((x) => x && x.provider), last = [], first = [];
  for (const x of items) {
    const name = String(x.provider.name || ""); if (NO_BOOK.test(name)) continue; const t = top(x); if (FIRST.test(name)) { if (some(t)) first.push(t); continue; }
    const c = side(x, "close"), l = c && some(c) ? t.map((v, i) => (c[i] !== null ? c[i] : v)) : t, o = side(x, "open"); if (some(l)) last.push(l); if (o && some(o)) first.push(o);
  }
  return last.length || first.length ? [last.length, join(last), join(first)] : 0;
}
/* reads the games of a list that are not stored yet, newest first, at most `max` of them. games: [[ESPN id, start (s)], ...] */
export async function readLines(ask, path, games, stored, now, max = 6000, threads = 8) {
  const todo = games.filter((g) => stored[g[0]] === undefined && g[1] * 1000 < now - 6 * 36e5).sort((x, y) => y[1] - x[1]).slice(0, max), out = { asked: 0, got: 0, none: 0, failed: 0, left: 0 }; let i = 0, stop = null;
  const work = async () => { while (i < todo.length && !stop) { const g = todo[i++]; let j = null; try { j = await ask(CORE + path + "/events/" + g[0] + "/competitions/" + g[0] + "/odds?limit=50"); } catch (e) { stop = e; break; } out.asked++; if (!j || !Array.isArray(j.items)) { out.failed++; continue; } const r = rowOf(j); stored[g[0]] = r; if (r) out.got++; else out.none++; } };
  await Promise.all(Array.from({ length: threads }, work)); out.left = games.filter((g) => stored[g[0]] === undefined && g[1] * 1000 < now - 6 * 36e5).length; if (stop) out.stop = String(stop.message || stop); return out;
}
