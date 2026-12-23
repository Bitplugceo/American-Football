/* Design: Asks the source of the past lines: three tries, and a source that keeps refusing is left alone. The same file stands in ice hockey, basketball and football. */
export function source(opt = {}) {
  const f = opt.fetch || fetch, wait = opt.wait || ((ms) => new Promise((r) => setTimeout(r, ms))), count = { asked: 0, failed: 0, refused: 0, bytes: 0 };
  const ask = async (url) => { for (let i = 0; ; i++) { if (count.refused >= 5) throw new Error("the source refuses"); count.asked++; let r = null; try { r = await f(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30000) }); if (r.ok) { const t = await r.text(); count.bytes += t.length; count.refused = 0; return JSON.parse(t); } } catch (_e) { /* once more */ }
    if (r && (r.status === 403 || r.status === 429)) count.refused++; if ((r && r.status === 404) || i >= 2) { count.failed++; return null; } await wait(1500 * (i + 1)); } };
  return { ask, count };
}
