/* AF-SETTLE-V1: one verdict for tracked picks and learner rows, from the ESPN finals this worker stores (espn.js).
   Markets (all "incl. overtime" except the 1st half, as SportyBet's 225 / 227 / 228 / 223 are):
     ft   Total points (225)            actual = home + away (final score)
     h1   1st half total points (68)    actual = quarters 1 + 2 of both teams
     tth  Home team total points (227)  actual = SportyBet's home team's final points
     tta  Away team total points (228)  actual = SportyBet's away team's final points
     hcp  Handicap (223)                actual = SportyBet's home team's winning margin (home - away). The engine keeps a
                                        handicap pick as a margin line: OVER m = home -m covers (home wins by more than m),
                                        UNDER m = away +m covers. A margin equal to the line is a push.
   `hid` is the ESPN id of SportyBet's home team (the ESPN listing may have home and away the other way round). */
import { loadFinals, loadSched, validFinal, h1Of, LEAGUE_BY_KEY } from "./espn.js";

export const AF_MARKETS = ["ft", "h1", "tth", "tta", "hcp"];
export const MARKET_IDS = { ft: "225", h1: "68", tth: "227", tta: "228", hcp: "223" };
export const SIDES = ["OVER", "UNDER"];

/* the pick's actual number from an ESPN final, oriented to SportyBet's home team; null when it cannot be told */
export function actualOf(mk, f, hid) {
  if (!validFinal(f)) return null;
  const homeIsH = String(f.h.id) === String(hid), homeIsA = String(f.a.id) === String(hid);
  if (!homeIsH && !homeIsA && (mk === "tth" || mk === "tta" || mk === "hcp")) return null;
  const hs = homeIsA ? f.as : f.hs, as = homeIsA ? f.hs : f.as, h1 = h1Of(f);
  if (mk === "ft") return f.hs + f.as;
  if (mk === "h1") return h1 ? h1[0] + h1[1] : null;
  if (mk === "tth") return hs;
  if (mk === "tta") return as;
  if (mk === "hcp") return hs - as;
  return null;
}
/* {status: win|loss|push|void, actual} or null (no final yet) */
export function verdict(p, f) {
  if (!f) return null;
  if (f.void) return { status: "void", actual: null, why: "postponed or cancelled" };
  const actual = actualOf(p.marketKey, f, p.hid);
  if (actual == null || !Number.isFinite(Number(p.line)) || !SIDES.includes(p.side)) return null;
  const line = Number(p.line);
  return { status: actual === line ? "push" : (actual > line) === (p.side === "OVER") ? "win" : "loss", actual };
}
/* the stored ESPN final, or a postponed / cancelled game from the schedule (void), for an ESPN game id; memoised per league for one cron pass */
export function finalsLookup(env) {
  const memo = {};
  return async function (lk, espnId) {
    if (!LEAGUE_BY_KEY[lk] || !espnId) return null;
    if (!memo[lk]) { const rows = (await loadSched(env, lk)).filter((r) => r.void).concat(await loadFinals(env, lk)); memo[lk] = new Map(rows.map((r) => [String(r.id), r])); }
    return memo[lk].get(String(espnId)) || null;
  };
}
