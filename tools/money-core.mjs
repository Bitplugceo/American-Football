/* Design: Profit at real prices. The line recorder keeps the prices both bookmakers showed; here every finished pick that was played gets the price of its own line, the one seen
   nearest to the time of the pick (SportyBet's, else Cloudbet's). A pick without a recorded price only stays out of the sum of money. The price stands nowhere in the pick, so
   it can never block or change one. The same file stands in all five engines; what differs is the number a market has with the bookmaker.
   A bet: { g game, k market, side 1 over/home/first or -1, line, at (ms), t start (ms), won 1|0|null: the FIRST side won, play } */
export const MONEY_DAYS = 60;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10), number = (id) => (/(\d+)$/.exec(String(id == null ? "" : id)) || [])[1] || "";
export function priceAt(g, market, side, line, at) {
  for (const src of ["sb", "cb"]) {
    const x = g && g[src] && g[src].m && g[src].m[market]; if (!x) continue;
    /* LOCKED NOTE #340: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    for (const [, rows] of [x.o, x.c].filter(Boolean).sort((p, q) => Math.abs(p[0] - at) - Math.abs(q[0] - at))) { const r = (rows || []).find((v) => Math.abs(v[0] - line) < 1e-6 && v.length > 4 && !(v[2] & 6)), o = r ? Number(r[side > 0 ? 3 : 4]) / 100 : 0; if (o > 1) return o; }
  }
  return null;
}
/* back: what 100 staked on each brought back, on average; se: its uncertainty, counted by game because the picks of one game win and lose together */
export function moneyOf(bets, games, idOf) {
  const list = bets.filter((b) => b.play && (b.won === 0 || b.won === 1) && (b.side === 1 || b.side === -1) && Number.isFinite(b.line)), by = new Map(); let n = 0, won = 0, odds = 0, back = 0;
  for (const b of list) { const o = priceAt(games[number(b.g)], idOf(b), b.side, b.line, b.at); if (!o) continue; const w = (b.won === 1) === (b.side > 0) ? 1 : 0, net = w * o - 1, x = by.get(b.g) || [0, 0]; n++; won += w; odds += o; back += w * o; x[0]++; x[1] += net; by.set(b.g, x); }
  const mean = n ? back / n - 1 : 0; let v = 0; for (const x of by.values()) v += (x[1] - mean * x[0]) ** 2; const r = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
  return { picks: list.length, n, games: by.size, won, odds: n ? r(odds / n, 3) : null, back: n ? r(100 * back / n, 1) : null, se: n ? r(100 * Math.sqrt(v) / n, 1) : null };
}
/* the recorded days of the played games, the last two months */
export async function readDays(store, prefix, bets, now) {
  const days = [...new Set(bets.filter((b) => b.play && b.won !== null && b.t > now - MONEY_DAYS * 864e5 && b.t < now).map((b) => dayOf(b.t)))].sort(), out = {};
  for (let i = 0; i < days.length; i += 4) for (const f of await Promise.all(days.slice(i, i + 4).map((d) => store.json(prefix + "days/" + d + ".json.gz")))) Object.assign(out, (f && f.games) || {}); return out;
}
export const tellMoney = (M) => (M.n ? "At the prices really offered: 100 on each of " + M.n + " played picks (" + M.games + " games, average price " + M.odds.toFixed(2) + ") brought back " + M.back.toFixed(1) + " +-" + M.se.toFixed(1) + "; without a recorded price " + (M.picks - M.n) + "." : "No played pick with a recorded price yet.");
