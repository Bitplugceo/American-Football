/* Design: Past seasons of the NFL and of college football from ESPN, the source the app itself uses, so teams and games carry the same numbers. The
   scoreboard answers for a whole week at once. Every season is read once and kept; the running one is read again from two weeks before the last run.
   Preseason games are left out, as in the app. Nothing here goes through the Worker.
     af/v1/seasons/index.json        { v, at, leagues: { nfl: { name, games, seasons: { "2025": { games, listed, done } } }, ncaaf: ... } }
     af/v1/seasons/<league>.json.gz  { v, lk, name, games: [row], next: [coming game], names: { team: name } }
   row: [game, start (s), home, away, home's points in regular time, away's, home's final points, away's, 1 neutral ground + 2 overtime + 4 after the
   regular season, season, home's points per quarter, away's]; coming: [game, start (s), home, away, home's name, away's name, 1 neutral, season] */
import { ESPN_BASE, AF_LEAGUES, rowsOf, validFinal } from "../worker/espn.js";
export const SEASONS = "af/v1/seasons/", FIRST = 2014, DAY = 864e5;
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, ""), sum = (v) => v.reduce((a, b) => a + b, 0);
/* a season runs from August to February */
export const seasonOf = (ms) => { const d = new Date(ms); return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
export function weeksOf(season, now, from) {
  const out = [], end = Math.min(Date.UTC(season + 1, 1, 20), now + 8 * DAY); for (let t = Math.max(Date.UTC(season, 7, 1), from || 0); t <= end; t += 7 * DAY) out.push([ymd(t), ymd(Math.min(t + 6 * DAY, end))]); return out;
}
export function packGame(r) {
  if (!validFinal(r) || r.ty === 1 || r.h.id === r.a.id) return null; const H = r.q.map((x) => x[0]), A = r.q.map((x) => x[1]), h = sum(H), a = sum(A); if (h !== a && (h !== r.hs || a !== r.as)) return null;
  return [Number(r.id), Math.round(r.t / 1000), Number(r.h.id), Number(r.a.id), h, a, r.hs, r.as, (r.ns ? 1 : 0) + (r.ot > 0 ? 2 : 0) + (r.ty === 3 ? 4 : 0), seasonOf(r.t), H, A];
}
export const packNext = (r) => (r.done || r.void || r.ty === 1 ? null : [Number(r.id), Math.round(r.t / 1000), Number(r.h.id), Number(r.a.id), r.h.n, r.a.n, r.ns ? 1 : 0, seasonOf(r.t)]);
/* one request; a source that keeps refusing is left alone */
export function source(opt = {}) {
  const f = opt.fetch || fetch, wait = opt.wait || ((ms) => new Promise((r) => setTimeout(r, ms))), count = { asked: 0, failed: 0, refused: 0, bytes: 0, why: {} };
  const ask = async (url) => {
    for (let i = 0; ; i++) {
      if (count.refused >= 5) throw new Error("the source refuses"); count.asked++; let r = null, why = ""; try { r = await f(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(30000) }); why = "HTTP " + r.status; } catch (e) { why = String((e && e.cause && e.cause.code) || (e && e.name) || e); }
      if (r && r.ok) { const t = await r.text(); count.bytes += t.length; count.refused = 0; try { return JSON.parse(t); } catch (_e) { /* not whole: once more */ } }
      if (r && (r.status === 403 || r.status === 429)) count.refused++; count.why[why] = (count.why[why] || 0) + 1; if (i >= 2) { count.failed++; if (count.failed >= 20 && !count.bytes) throw new Error("the source gives nothing: " + JSON.stringify(count.why)); return null; } await wait(1500 * (i + 1));
    }
  };
  return { ask, count };
}
/* the games of some weeks: { rows: the app's own rows, whole: every week answered } */
export async function readWeeks(ask, L, weeks) {
  const seen = new Map(); let whole = true, i = 0; const work = async () => { while (i < weeks.length) { const [a, b] = weeks[i++], d = await ask(ESPN_BASE + L.espn + "/scoreboard?dates=" + a + "-" + b + (L.q ? L.q.replace(/limit=\d+/, "limit=900") : "&limit=900")); if (!d) { whole = false; continue; } for (const r of rowsOf(d, null)) seen.set(r.id, r); } };
  await Promise.all([work(), work(), work()]); return { rows: [...seen.values()], whole };
}
/* one league: seasons that are not done yet, or not known; old rows stay when their week was not read */
export async function fillLeague(ask, L, note, file, now, first = FIRST) {
  note = note || { name: L.name, games: 0, seasons: {} }; const games = new Map(((file && file.games) || []).map((g) => [g[0], g])), next = new Map(((file && file.next) || []).map((g) => [g[0], g])), names = Object.assign({}, file && file.names); let read = 0;
  for (let s = first; s <= seasonOf(now); s++) {
    const was = note.seasons[s]; if (was && was.done) continue; const weeks = weeksOf(s, now, was && was.at ? was.at - 14 * DAY : 0), got = await readWeeks(ask, L, weeks); read++; let listed = 0;
    for (const r of got.rows) { if (r.ty === 1 || seasonOf(r.t) !== s) continue; names[r.h.id] = r.h.n; names[r.a.id] = r.a.n; if (r.done && !r.void) listed++; const g = packGame(r), n = packNext(r); if (g) { games.set(g[0], g); next.delete(g[0]); } else if (n && r.t > now - DAY) next.set(n[0], n); else { next.delete(Number(r.id)); if (r.void) games.delete(Number(r.id)); } }
    const own = [...games.values()].filter((g) => g[9] === s).length, over = now > Date.UTC(s + 1, 2, 1); note.seasons[s] = { games: own, listed: was && was.at ? Math.max(was.listed || 0, own) : listed, done: over && got.whole, at: got.whole ? now : (was && was.at) || 0 };
  }
  const out = { v: 1, lk: L.key, name: L.name, games: [...games.values()].sort((x, y) => x[1] - y[1] || x[0] - y[0]), next: [...next.values()].filter((g) => g[1] * 1000 > now - DAY && !games.has(g[0])).sort((x, y) => x[1] - y[1]), names }; note.games = out.games.length; return { file: out, note, read };
}
export { AF_LEAGUES };
