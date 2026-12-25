/* Design: Past seasons of the NFL and of college football from ESPN, the source the app itself uses, so teams and games carry the same numbers. The
   scoreboard answers for a whole week of a season at once (a range of days is refused). Every season is read once and kept; of the running one only the
   weeks that are not over yet are read again.
   Preseason games are left out, as in the app. Nothing here goes through the Worker.
     af/v1/seasons/index.json        { v, at, leagues: { nfl: { name, games, seasons: { "2025": { games, listed, done, at, closed: [week] } } }, ncaaf: ... } }
     af/v1/seasons/<league>.json.gz  { v, lk, name, games: [row], next: [coming game], names: { team: name } }
   row: [game, start (s), home, away, home's points in regular time, away's, home's final points, away's, 1 neutral ground + 2 overtime + 4 after the
   regular season, season, home's points per quarter, away's]; coming: [game, start (s), home, away, home's name, away's name, 1 neutral, season] */
import { ESPN_BASE, AF_LEAGUES, rowsOf, validFinal } from "../worker/espn.js";
export const SEASONS = "af/v1/seasons/", FIRST = 2014, DAY = 864e5;
const sum = (v) => v.reduce((a, b) => a + b, 0);
/* a season runs from August to February */
export const seasonOf = (ms) => { const d = new Date(ms); return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
/* the weeks of a season as the source numbers them: [2 season or 3 final rounds, week]; week 4 of the NFL's final rounds is the all-star game */
export const weeksOf = (L) => [...Array(L.key === "nfl" ? 18 : 17).keys()].map((i) => [2, i + 1]).concat((L.key === "nfl" ? [1, 2, 3, 5] : [1]).map((w) => [3, w]));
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
      /* LOCKED NOTE #153: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (count.refused >= 5) throw new Error("the source refuses"); count.asked++; let r = null, t = null, why = ""; try { r = await f(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(30000) }); why = "HTTP " + r.status; if (r.ok) t = await r.text(); } catch (e) { why = String((e && e.cause && e.cause.code) || (e && e.name) || e); }
      if (t !== null) { count.bytes += t.length; count.refused = 0; try { return JSON.parse(t); } catch (_e) { /* not whole: once more */ } }
      if (r && (r.status === 403 || r.status === 429)) count.refused++; count.why[why] = (count.why[why] || 0) + 1; if (i >= 2) { count.failed++; if (count.failed >= 20 && !count.bytes) throw new Error("the source gives nothing: " + JSON.stringify(count.why)); return null; } await wait(1500 * (i + 1));
    }
  };
  return { ask, count };
}
const weekUrl = (L, season, [type, week]) => ESPN_BASE + L.espn + "/scoreboard?dates=" + season + "&seasontype=" + type + "&week=" + week + (L.q || "&limit=300");
/* the games of a season's weeks: [{ key, rows, whole }]; the running season is read in order and only as far as the coming week */
export async function readWeeks(ask, L, season, weeks, now, running) {
  const out = []; let i = 0, stop = false;
  const work = async () => { while (i < weeks.length && !stop) { const w = weeks[i++], d = await ask(weekUrl(L, season, w)), rows = d ? rowsOf(d, null) : []; out.push({ key: w.join("-"), rows, whole: !!d }); if (running && w[0] === 2 && rows.length && Math.min(...rows.map((r) => r.t)) > now + 8 * DAY) { stop = true; } } };
  await Promise.all(running ? [work()] : [work(), work(), work()]); return out;
}
/* a week is closed when every game in it is over for three days */
const closed = (w, now) => w.whole && w.rows.length > 0 && w.rows.every((r) => (r.done || r.void) && r.t < now - 3 * DAY);
/* one league: seasons that are not done yet, or not known; old rows stay when their week was not read */
export async function fillLeague(ask, L, note, file, now, first = FIRST) {
  note = note || { name: L.name, games: 0, seasons: {} }; const games = new Map(((file && file.games) || []).map((g) => [g[0], g])), next = new Map(((file && file.next) || []).map((g) => [g[0], g])), names = Object.assign({}, file && file.names); let read = 0;
  for (let s = first; s <= seasonOf(now); s++) {
    const was = note.seasons[s]; if (was && was.done) continue; const over = now > Date.UTC(s + 1, 2, 1), shut = new Set((was && was.closed) || []), weeks = weeksOf(L).filter((w) => !shut.has(w.join("-"))), got = await readWeeks(ask, L, s, weeks, now, !over); read++; let empty = 0;
    for (const w of got) {
      for (const r of w.rows) { if (r.ty === 1 || seasonOf(r.t) !== s || !(Number(r.h.id) > 0 && Number(r.a.id) > 0)) continue; names[r.h.id] = r.h.n; names[r.a.id] = r.a.n; const g = packGame(r), n = packNext(r); if (g) { games.set(g[0], g); next.delete(g[0]); } else { if (r.done && !r.void) empty++; if (n && r.t > now - DAY && r.t < now + 8 * DAY) next.set(n[0], n); else { next.delete(Number(r.id)); if (r.void) games.delete(Number(r.id)); } } }
      if (closed(w, now)) shut.add(w.key);
    }
    const own = [...games.values()].filter((g) => g[9] === s).length, whole = got.every((w) => w.whole); note.seasons[s] = { games: own, listed: own + empty, done: over && whole, at: whole ? now : (was && was.at) || 0, closed: over && whole ? undefined : [...shut] };
  }
  const out = { v: 1, lk: L.key, name: L.name, games: [...games.values()].sort((x, y) => x[1] - y[1] || x[0] - y[0]), next: [...next.values()].filter((g) => g[1] * 1000 > now - DAY && !games.has(g[0])).sort((x, y) => x[1] - y[1]), names }; note.games = out.games.length; return { file: out, note, read };
}
export { AF_LEAGUES };
