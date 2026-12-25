/* Design: The Config lab of basketball and ice hockey, for the engines whose records lie on the server: natural experiments. When picks were made under two different values of the same
   setting (the rule, the formula, a minimum edge), it shows which value won more. It needs 30 settled picks for each value, and it only shows: no setting is changed by it.
   rows: { win, set: { name of the setting: its value then } }. The same file stands in American football, tennis and baseball. */
export const LAB = Object.freeze({ MIN: 30, KEEP: 8, Z: 1.96 });
const range = (w, n) => { const z = LAB.Z, p = w / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n); return [(c - h) / d, (c + h) / d]; }, r3 = (x) => Math.round(x * 1000) / 1000;
export function configLab(rows) {
  const by = new Map(); for (const r of rows || []) for (const [key, v] of Object.entries((r && r.set) || {})) { const val = String(v ?? "").trim().slice(0, 60); if (!val) continue; const vals = by.get(key) || by.set(key, new Map()).get(key), s = vals.get(val) || vals.set(val, { val, n: 0, w: 0 }).get(val); s.n++; if (r.win) s.w++; }
  const out = []; for (const [key, vals] of by) {
    const l = [...vals.values()].filter((s) => s.n >= LAB.MIN).sort((a, b) => b.w / b.n - a.w / a.n); if (l.length < 2) continue; const best = l[0], worst = l[l.length - 1];
    /* the best value is only called better when its lowest likely rate stands above the worst one's highest */
    out.push({ key: key.slice(0, 120), best: best.val, bestRate: r3(best.w / best.n), bestN: best.n, worst: worst.val, worstRate: r3(worst.w / worst.n), worstN: worst.n, proven: range(best.w, best.n)[0] > range(worst.w, worst.n)[1] });
  } return out.sort((a, b) => b.bestRate - b.worstRate - (a.bestRate - a.worstRate)).slice(0, LAB.KEEP);
}
export const ruleName = (tag) => (/^meetings-form-\d+$/.test(tag) ? "Hard" : /^meetings-form-\d+-n$/.test(tag) ? "Normal" : "");
