/* Today's Cloudflare usage for the whole account (owner order 18 Dec 2026: "a tiny N/100k at the top right of the
   debug page"). Read from Cloudflare's GraphQL analytics with a read-only analytics token (secret CF_USAGE_TOKEN: repo secret TT_CF_ANALYTICS_TOKEN, else the deploy token, account in
   CF_USAGE_ACCOUNT, both set by the deploy workflow). The answer is kept 5 minutes in the edge cache, so the page
   asking often costs Cloudflare's analytics nothing extra. Counts only; the token never leaves the worker. */
export const USAGE_CACHE_S = 300;
export const FREE_DAILY = 100000;
export async function readUsage(env, fetchImpl) {
  const T = String(env && env.CF_USAGE_TOKEN || "").trim(), A = String(env && env.CF_USAGE_ACCOUNT || "").trim();
  if (!T || !A) return { ok: false, error: "usage_token_not_set" };
  const now = new Date(), d0 = now.toISOString().slice(0, 10) + "T00:00:00Z";
  const q = "query($a:String!,$s:Time!,$u:Time!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:1000,filter:{datetime_geq:$s,datetime_leq:$u}){sum{requests}}}}}";
  const r = await (fetchImpl || fetch)("https://api.cloudflare.com/client/v4/graphql", { method: "POST", headers: { Authorization: "Bearer " + T, "Content-Type": "application/json" },
    body: JSON.stringify({ query: q, variables: { a: A, s: d0, u: now.toISOString().slice(0, 19) + "Z" } }) });
  let j = null; try { j = await r.json(); } catch (_e) {}
  const acc = j && j.data && j.data.viewer && j.data.viewer.accounts && j.data.viewer.accounts[0];
  if (!acc) return { ok: false, error: "analytics_unreadable", status: r.status };
  const used = (acc.workersInvocationsAdaptive || []).reduce((s, x) => s + (Number(x && x.sum && x.sum.requests) || 0), 0);
  return { ok: true, used, cap: FREE_DAILY, day: d0.slice(0, 10), at: Date.now() };
}
export async function usageRoute(env, json, fetchImpl) {
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null;
  const key = new Request("https://usage.cache/v1");
  if (cache) { try { const hit = await cache.match(key); if (hit) return json(Object.assign(await hit.json(), { cached: true })); } catch (_e) {} }
  let out; try { out = await readUsage(env, fetchImpl); } catch (e) { out = { ok: false, error: String(e && e.message || e).slice(0, 120) }; }
  if (cache && out.ok) { try { await cache.put(key, new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=" + USAGE_CACHE_S } })); } catch (_e) {} }
  return json(out, out.ok ? 200 : 503);
}

/* Background stop (owner order 18 Dec 2026: "70k for background and 30k for me using the app", later "90k background and 10k for me"): the cron's own work
   pauses for the rest of the UTC day once the whole account has used BACKGROUND_CAP requests, so the app always
   keeps 10,000. The count is read at most every 5 minutes (edge cache). Unreadable usage never stops the cron. */
export const BACKGROUND_CAP = 90000;
export async function backgroundAllowed(env, fetchImpl) {
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null, key = new Request("https://usage.cache/v1");
  let u = null;
  if (cache) { try { const hit = await cache.match(key); if (hit) u = await hit.json(); } catch (_e) {} }
  if (!u) {
    try { u = await readUsage(env, fetchImpl); } catch (_e) { u = null; }
    if (cache && u && u.ok) { try { await cache.put(key, new Response(JSON.stringify(u), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=" + USAGE_CACHE_S } })); } catch (_e) {} }
  }
  if (!u || !u.ok) return { ok: true, why: "usage unreadable" };
  return { ok: u.used < BACKGROUND_CAP, used: u.used, cap: BACKGROUND_CAP };
}
