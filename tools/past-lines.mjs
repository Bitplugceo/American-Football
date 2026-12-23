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
/* Design: The engines for ice hockey and basketball take their results from another source than these lines, with other numbers for teams and games. So the
   games of this source are listed too, and joined by what cannot differ: the hour of the start and the final score. Where only one stored game fits, it votes
   for who is who; a team belongs to the one with most votes. A game counts as joined when both teams and the hour fit.
     list: [[game, start (s), home, away, home's final score, away's]] */
export const SITE = "https://site.api.espn.com/apis/site/v2/sports/", DAY_S = 86400; const ymd = (s) => new Date(s * 1000).toISOString().slice(0, 10).replace(/-/g, "");
export function listed(body) {
  return ((body && body.events) || []).map((e) => { const c = (e.competitions || [])[0], side = (w) => ((c && c.competitors) || []).find((x) => x.homeAway === w), h = side("home"), a = side("away"), t = Date.parse(e.date) / 1000, type = Number(e.season && e.season.type);
    return c && h && a && h.team && a.team && type !== 1 && c.status && c.status.type && c.status.type.completed === true && num(h.score) !== null && num(a.score) !== null && num(h.score) + num(a.score) > 0 && Number(h.team.id) > 0 && Number(a.team.id) > 0 && t > 0 ? [Number(e.id), t, Number(h.team.id), Number(a.team.id), num(h.score), num(a.score)] : null; }).filter(Boolean);
}
/* reads the games day by day from the last day that was read on; had: { upTo, list } */
export async function readGames(ask, path, had, from, now, query = "&limit=500", threads = 8) {
  const start = Math.max(from, (had.upTo || 0) - 4 * DAY_S), days = [], got = new Map((had.list || []).map((g) => [g[0], g])); for (let t = start; t < now / 1000; t += DAY_S) days.push(t); let i = 0, failed = 0, stop = null, first = Infinity;
  const work = async () => { while (i < days.length && !stop) { const t = days[i++]; let j = null; try { j = await ask(SITE + path + "/scoreboard?dates=" + ymd(t) + query); } catch (e) { stop = e; } if (!j) { failed++; first = Math.min(first, t); continue; } for (const g of listed(j)) got.set(g[0], g); } };
  await Promise.all(Array.from({ length: threads }, work)); if (stop && i < days.length) first = Math.min(first, days[i]); had.list = [...got.values()].sort((x, y) => x[1] - y[1] || x[0] - y[0]); had.upTo = Math.min(first, now / 1000); return { days: days.length, failed, stop: stop ? String(stop.message || stop) : undefined };
}
/* stored: [[game, start (s), home, away, home's final score, away's]] of the engine's own source. Returns stored game -> [game of the lines, flipped] */
export function joinGames(list, stored) {
  const S = stored.slice().sort((x, y) => x[1] - y[1]), at = (t) => { let lo = 0, hi = S.length; while (lo < hi) { const m = (lo + hi) >> 1; if (S[m][1] < t) lo = m + 1; else hi = m; } return lo; }, near = (t, w) => { const o = []; for (let i = at(t - w); i < S.length && S[i][1] <= t + w; i++) o.push(S[i]); return o; }, votes = new Map(), vote = (a, b) => { const m = votes.get(a) || (votes.set(a, new Map()), votes.get(a)); m.set(b, (m.get(b) || 0) + 1); };
  for (const g of list) { const fit = near(g[1], 3 * 3600).filter((s) => (s[4] === g[4] && s[5] === g[5]) || (s[4] === g[5] && s[5] === g[4])); if (fit.length !== 1) continue; const s = fit[0], flip = !(s[4] === g[4] && s[5] === g[5]); if (g[4] === g[5]) continue; vote(g[2], flip ? s[3] : s[2]); vote(g[3], flip ? s[2] : s[3]); }
  const who = new Map(); for (const [a, m] of votes) { const v = [...m].sort((x, y) => y[1] - x[1]), all = v.reduce((x, y) => x + y[1], 0); if (v[0][1] >= 3 && v[0][1] >= 0.6 * all) who.set(a, v[0][0]); }
  const out = new Map(); for (const g of list) { const h = who.get(g[2]), a = who.get(g[3]); if (h === undefined || a === undefined) continue; const s = near(g[1], 14 * 3600).filter((x) => (x[2] === h && x[3] === a) || (x[2] === a && x[3] === h)).sort((x, y) => Math.abs(x[1] - g[1]) - Math.abs(y[1] - g[1]))[0]; if (s && !out.has(s[0])) out.set(s[0], [g[0], s[2] !== h]); }
  return { joined: out, teams: who.size, asked: list.length };
}
/* the lines of a game seen from the other side */
export const flipped = (l) => (l ? [l[0] === null ? null : -l[0], l[1], l[3], l[2], l[5], l[4], l[6], l[7]] : l);
