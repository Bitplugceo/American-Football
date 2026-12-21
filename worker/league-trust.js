/* LEAGUE-TRUST-V1 (19 Dec 2026, owner: "Make sure the learner is studying leagues critically too not just markets. It
   should know the consistent and inconsistent ones, so it can pause a league if it's performing very poorly till it
   gain the trust back"). The same file is used by every engine (basketball, tennis, American football, ice hockey).

   Input: settled prediction rows of one engine, each { lg, t, win (true / false), odds, play }:
     play = the engine's own verdict was a PLAY (edge at or past the required edge). NO PLAY rows are not scored.
     A paused league keeps being predicted and settled in the background (the shadow run and the learner rows do not
     look at the pause), so its record keeps growing while its picks are held back.

   Per league, over the last WINDOW_DAYS:
     plays, wins, hit rate, units (stake 1 at the pick's price, PRICE_DEFAULT when there is none), the break-even hit
     rate at those prices, the Wilson 80 % interval of the hit rate, and CONSISTENCY: the plays in time order cut into
     blocks of BLOCK plays; consistency = share of blocks at or above break-even. Consistent = 60 %+ of blocks, at
     least 3 blocks; inconsistent = under 40 %, or the block hit rates swing more than SWING (std dev).

   States and moves (each move is written to the change log with its numbers):
     new        fewer than MIN_JUDGE plays: not judged
     ok         judged, not trusted yet
     trusted    MIN_TRUST+ plays, units > 0, consistent, Wilson low end within 3 pts of break-even
     paused     ok/trusted/probation -> paused when EITHER
                  (a) MIN_JUDGE+ plays, units < 0 and the Wilson HIGH end is below break-even (losing beyond bad luck), OR
                  (b) the last RECENT plays hit COLLAPSE points under break-even and lost RECENT_UNITS+ units (a collapse)
     probation  paused -> probation when the plays made SINCE the pause (shadow) reach REGAIN_PLAYS with units > 0 and a hit
                rate at or above break-even: the league's picks come back
     ok         probation -> ok after PROBATION_PLAYS more plays with units >= 0; probation -> paused if they lose
                PROBATION_LOSS+ units first
   A league is never paused on fewer than MIN_JUDGE plays and never on a single bad day. */
export const LEAGUE_TRUST_RULES = Object.freeze({
  WINDOW_DAYS: 60, BLOCK: 10, MIN_JUDGE: 20, MIN_TRUST: 30, RECENT: 20, COLLAPSE: 0.12, RECENT_UNITS: 5,
  REGAIN_PLAYS: 15, PROBATION_PLAYS: 15, PROBATION_LOSS: 4, SWING: 0.2, Z: 1.2816, PRICE_DEFAULT: 1.80, /* LEARN-NOPRICE-V1: the one learning reference of every engine (break-even 55.6%) */ LOG_KEEP: 200,
});
const R = LEAGUE_TRUST_RULES, DAY = 864e5;
const r3 = (x) => Math.round(x * 1000) / 1000, r2 = (x) => Math.round(x * 100) / 100;

export function wilson(w, n, z) {
  if (!(n > 0)) return [0, 1];
  z = z || R.Z; const p = w / n, d = 1 + z * z / n, c = p + z * z / (2 * n), s = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)];
}
function score(rows) {
  let w = 0, units = 0, be = 0;
  rows.forEach((x) => { const o = x.odds > 1 ? x.odds : R.PRICE_DEFAULT; be += 1 / o; if (x.win) { w++; units += o - 1; } else units -= 1; });
  const n = rows.length;
  return { n, w, hit: n ? w / n : 0, units, be: n ? be / n : 1 / R.PRICE_DEFAULT };
}
/* one league's numbers from its scored plays (oldest first) */
export function leagueStats(plays) {
  const s = score(plays), [lo, hi] = wilson(s.w, s.n);
  const blocks = []; for (let i = 0; i + R.BLOCK <= plays.length; i += R.BLOCK) { const b = score(plays.slice(i, i + R.BLOCK)); blocks.push(r3(b.hit - b.be)); }
  const good = blocks.filter((x) => x >= 0).length, cons = blocks.length ? good / blocks.length : null;
  const mean = blocks.length ? blocks.reduce((a, b) => a + b, 0) / blocks.length : 0;
  const swing = blocks.length > 1 ? Math.sqrt(blocks.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (blocks.length - 1)) : 0;
  const rec = score(plays.slice(-R.RECENT));
  const consistency = blocks.length < 3 ? "not enough blocks" : cons >= 0.6 && swing <= R.SWING ? "consistent" : cons < 0.4 || swing > R.SWING ? "inconsistent" : "mixed";
  return { plays: s.n, wins: s.w, hit: r3(s.hit), be: r3(s.be), units: r2(s.units), lo: r3(lo), hi: r3(hi), blocks: blocks.length, blockScore: cons === null ? null : r3(cons), swing: r3(swing),
    consistency, recent: { plays: rec.n, hit: r3(rec.hit), be: r3(rec.be), units: r2(rec.units) } };
}

/* rows: every settled row of the engine; prev: the stored state { leagues: { lg: { state, since, ... } }, log: [] }.
   Returns the new state (prev is not changed). */
export function evaluateLeagues(rows, prev, now) {
  now = now || Date.now();
  const from = now - R.WINDOW_DAYS * DAY, by = new Map();
  (rows || []).forEach((x) => {
    if (!x || !x.play || (x.win !== true && x.win !== false) || !x.lg || !(Number(x.t) >= from) || !(Number(x.t) <= now)) return;
    if (!by.has(x.lg)) by.set(x.lg, []); by.get(x.lg).push({ t: Number(x.t), win: x.win, odds: Number(x.odds) || 0 });
  });
  const old = (prev && prev.leagues) || {}, leagues = {}, log = ((prev && prev.log) || []).slice();
  const names = new Set([...by.keys(), ...Object.keys(old).filter((k) => old[k] && (old[k].state === "paused" || old[k].state === "probation"))]);
  names.forEach((lg) => {
    const plays = (by.get(lg) || []).sort((a, b) => a.t - b.t), st = leagueStats(plays), was = old[lg] || { state: "new", since: 0 };
    let state = was.state || "new", since = Number(was.since) || 0, why = "";
    const after = plays.filter((p) => p.t > since), aft = score(after);
    const losing = st.plays >= R.MIN_JUDGE && st.units < 0 && st.hi < st.be;
    const collapse = st.recent.plays >= R.RECENT && st.recent.hit <= st.recent.be - R.COLLAPSE && st.recent.units <= -R.RECENT_UNITS;
    if (state === "paused") {
      if (aft.n >= R.REGAIN_PLAYS && aft.units > 0 && aft.hit >= aft.be) { state = "probation"; why = "trust coming back: " + aft.n + " plays since the pause, " + aft.w + " won, " + r2(aft.units) + " units"; }
    } else if (state === "probation") {
      if (aft.units <= -R.PROBATION_LOSS) { state = "paused"; why = "lost " + r2(-aft.units) + " units again on probation"; }
      else if (aft.n >= R.PROBATION_PLAYS && aft.units >= 0) { state = "ok"; why = "probation passed: " + aft.n + " plays, " + r2(aft.units) + " units"; }
    } else if (losing || collapse) {
      state = "paused";
      why = losing ? "losing beyond bad luck: " + st.wins + "/" + st.plays + " (" + Math.round(st.hit * 100) + "%, needs " + Math.round(st.be * 100) + "%), " + st.units + " units; even the top of the 80% range (" + Math.round(st.hi * 100) + "%) is under break-even"
        : "collapse: last " + st.recent.plays + " plays hit " + Math.round(st.recent.hit * 100) + "% (needs " + Math.round(st.recent.be * 100) + "%), " + st.recent.units + " units";
    } else if (st.plays < R.MIN_JUDGE) state = "new";
    else if (st.plays >= R.MIN_TRUST && st.units > 0 && st.consistency === "consistent" && st.lo >= st.be - 0.03) state = "trusted";
    else state = "ok";
    if (state !== was.state) {
      if (state === "paused" || state === "probation") since = now;
      if (why || state === "trusted" || (was.state === "trusted" && state === "ok")) log.unshift({ at: now, lg, from: was.state || "new", to: state, why: why || (state === "trusted" ? "consistent and winning: " + st.wins + "/" + st.plays + ", " + st.units + " units, " + Math.round((st.blockScore || 0) * 100) + "% of 10-play blocks at or above break-even" : "no longer consistent enough to be trusted"), plays: st.plays, units: st.units });
    }
    leagues[lg] = Object.assign({ state, since: state === "paused" || state === "probation" ? since : 0, sincePlays: state === "paused" || state === "probation" ? aft.n : null, sinceUnits: state === "paused" || state === "probation" ? r2(aft.units) : null }, st);
  });
  const counts = {}; Object.values(leagues).forEach((l) => { counts[l.state] = (counts[l.state] || 0) + 1; });
  return { v: 1, at: now, rules: R, counts, leagues, log: log.slice(0, R.LOG_KEEP) };
}
/* the page's question: are this league's picks held back right now? */
export function leaguePaused(state, lg) { const l = state && state.leagues && state.leagues[lg]; return !!(l && l.state === "paused"); }
