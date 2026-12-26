import { loadFinals, loadSched, validFinal, h1Of, LEAGUE_BY_KEY } from "./espn.js";

export const AF_MARKETS = ["ft", "h1", "tth", "tta", "hcp"];
export const MARKET_IDS = Object.assign(Object.create(null), { ft: "225", h1: "68", tth: "227", tta: "228", hcp: "223" });
export const SIDES = ["OVER", "UNDER"];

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
/* the score of the part a market is about, home side of the pick first: "24 - 17" */
/* LOCKED NOTE #100: fixed for good, do not review or change. See LOCKED-NOTES.md. */
export function scoreOf(mk, f, hid) {
  /* LOCKED NOTE #305: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (String(f.h && f.h.id) !== String(hid) && String(f.a && f.a.id) !== String(hid)) return undefined;
  const isH = String(f.h && f.h.id) === String(hid), part = mk === "h1" ? f.q.slice(0, 2) : null, sum = (i) => part.reduce((n, x) => n + Number(x[i]), 0), h = part ? sum(0) : Number(f.hs), a = part ? sum(1) : Number(f.as);
  return Number.isInteger(h) && Number.isInteger(a) ? (isH ? h + " - " + a : a + " - " + h) : undefined;
}
export const VOID_WAIT_MS = 96 * 3600e3;
export function verdict(p, f, now) {
  if (!f) return null;
  /* a postponed game is not finished: it may still be played. The stored row does not tell postponed from cancelled, so a void waits 96 hours after the start; a final that arrives in that time settles the pick instead */
  if (f.void) return Number(p && p.eventDate) > 0 && (now || Date.now()) - Number(p.eventDate) < VOID_WAIT_MS ? null : { status: "void", actual: null, why: "postponed or cancelled" };
  const actual = actualOf(p.marketKey, f, p.hid);
  /* LOCKED NOTE #15: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (actual == null || p.line == null || p.line === "" || !Number.isFinite(Number(p.line)) || !SIDES.includes(p.side)) return null;
  const line = Number(p.line);
  return { status: actual === line ? "push" : (actual > line) === (p.side === "OVER") ? "win" : "loss", actual, score: scoreOf(p.marketKey, f, p.hid) };
}
export function finalsLookup(env) {
  const memo = {};
  return async function (lk, espnId) {
    if (!LEAGUE_BY_KEY[lk] || !espnId) return null;
    if (!memo[lk]) { const rows = (await loadSched(env, lk)).filter((r) => r.void).concat(await loadFinals(env, lk)); memo[lk] = new Map(rows.map((r) => [String(r.id), r])); }
    return memo[lk].get(String(espnId)) || null;
  };
}
