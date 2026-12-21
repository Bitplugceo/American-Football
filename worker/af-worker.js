/* thebetceo-tabletennis (the script keeps its name: the ice hockey worker sends its SportyBet requests through this
   script's gate, TtGate): the AMERICAN FOOTBALL engine backend (AF-ENGINE-V1, owner order 21 Dec 2026: "change the table
   tennis engine to American football ... the markets are identical to basketball: FT, 1H, individual teams and handicap").

   Data:  SportyBet's upcoming list (lines and booking ids) through one rate-limit gate (gate.js, Durable Object TtGate,
          shared with ice hockey); ESPN's free scoreboard for every final, history and settlement (espn.js).
   Store: R2 bucket TT_BUCKET, every key under af/v1/ (store.js), at most 120 days.
   Routes: legacy.js (page data and booking), picks.js (tracked picks), learn.js (learner + league trust), push.js
          (phone notifications), usage.js (N/100k badge), the PIN lock (engine-lock.js) and the app mirror below. */
import { createEngineLock } from "./engine-lock.js";
/* ENGINE-LOCK-V3 (owner order 18 Dec 2026: every engine locked by Cloudflare, like basketball): PIN secret TT_ENGINE_PIN */
const TT_LOCK = createEngineLock({ pinVars: ["TT_ENGINE_PIN"], salt: "tt" });
import { hasStore } from "./store.js";
import { cbKeyed } from "./cb-fallback.js";
import { usageRoute, backgroundAllowed } from "./usage.js";
import { picksGet, picksPost, settlePicks, SETTLE_EVERY_MIN } from "./picks.js";
import { legacyRoute, legacyCron } from "./legacy.js";
import { espnCron } from "./espn.js";
import { pushRoute, pushSettled } from "./push.js";
import { learnPost, settleLearn, tuneThresholds, thresholdsGet, savedPredictions, leagueTrustPass, leagueTrustGet } from "./learn.js"; /* TT-LEARN-V1 + LEAGUE-TRUST-V1 */
const TT_PUSH_CFG = { engine: "af", name: "American Football", subject: "https://bitplugceo.github.io/Table-tennis/", watch: false }; /* PUSH-V1 */
export { SbGate as TtGate } from "./gate.js";

export const BUILD = "af-worker-v1.0.0";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-AF-Admin, X-AF-Key, X-TT-Admin, X-TT-Key, X-Engine-Proxy-Token" };
const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS) });

export default {
  async fetch(request, env, ctx) {
    { const _mu = new URL(request.url); if (_mu.pathname.startsWith("/app-mirror/")) return await appMirrorRoute(request, _mu, "/Table-tennis/"); } /* APP-MIRROR-V1 */
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      { const u0 = new URL(request.url); const lr = await TT_LOCK.route(request, env, u0); if (lr) return lr;
        const g = await TT_LOCK.gate(request, env, u0); if (g.response) return g.response; request = g.request; }
      const p = new URL(request.url).pathname;
      if (p === "/usage/v1") return usageRoute(env, json); /* the debug page's N/100k badge (whole account: American football + ice hockey) */
      if (p === "/health") return json({ ok: true, build: BUILD, sport: "American Football", store: hasStore(env), cloudbetKey: cbKeyed(env), see: "/af/health" });
      { const _pu = new URL(request.url); const pr = await pushRoute(request, _pu, env, TT_PUSH_CFG); if (pr) return pr; } /* PUSH-V1: phone notifications with the app closed */
      if (p === "/af/learn" || p === "/af/thresholds" || p === "/af/league-trust" || p === "/af/predictions") { /* TT-LEARN-V1: learning rows in, tuned thresholds and change log out */
        if (!hasStore(env)) return json({ ok: false, error: "no_r2_binding" }, 503);
        if (p === "/af/thresholds") return json(await thresholdsGet(env));
        if (p === "/af/predictions") return json(await savedPredictions(env));
        if (p === "/af/league-trust") return json(await leagueTrustGet(env)); /* LEAGUE-TRUST-V1 */
        if (request.method !== "POST") return json({ ok: false, error: "post_required" }, 405);
        const r = await learnPost(request, env); return json(r.body, r.status);
      }
      if (p === "/af/picks") {
        if (!hasStore(env)) return json({ ok: false, error: "no_r2_binding" }, 503);
        const r = request.method === "POST" ? await picksPost(request, env) : request.method === "GET" ? await picksGet(request, new URL(request.url), env) : { status: 405, body: { ok: false, error: "method_not_allowed" } };
        return json(r.body, r.status);
      }
      const lr = await legacyRoute(request, env, ctx, BUILD); if (lr) return lr;
      return json({ ok: false, error: "not_found" }, 404);
    } catch (e) { return json({ ok: false, error: "worker_exception", detail: String(e && e.message || e) }, 500); }
  },
  /* every 5 minutes: ESPN reads + at most one SportyBet request (legacy.js), picks and learner settlement, league trust,
     the nightly threshold check */
  async scheduled(event, env, ctx) {
    const at = (event && event.scheduledTime) || Date.now();
    /* 90k background / 10k app: past 90,000 requests today the cron rests until 00:00 UTC */
    const bg = await backgroundAllowed(env);
    if (!bg.ok) { console.log("background paused: account used " + bg.used + " of the " + bg.cap + " background share today"); return; }
    /* tracked picks: settled every 10 minutes from the stored ESPN finals (never SportyBet) */
    /* PUSH-V1: one grouped phone notification for what the pass settled (works with the app closed) */
    if (hasStore(env) && new Date(at).getUTCMinutes() % SETTLE_EVERY_MIN === 0) ctx.waitUntil(settlePicks(env, at).then(async (r) => { const items = r.notify || []; delete r.notify; if (items.length) r.push = await pushSettled(env, TT_PUSH_CFG, items); console.log("settle", JSON.stringify(r)); }).catch((e) => console.log("settle failed", String(e && e.message || e))));
    /* TT-LEARN-V1: learning rows settled at :05 :15 :25 ...; thresholds re-checked once a day at 02:25 UTC */
    { const _d = new Date(at), _m = _d.getUTCMinutes();
      if (hasStore(env) && _m % 10 === 5) ctx.waitUntil(settleLearn(env, at).then((r) => console.log("learn settle", JSON.stringify(r))).catch((e) => console.log("learn settle failed", String(e && e.message || e))));
      if (hasStore(env) && _m === 45) ctx.waitUntil(leagueTrustPass(env, at).then((r) => console.log("league trust", JSON.stringify(r))).catch((e) => console.log("league trust failed", String(e && e.message || e)))); /* LEAGUE-TRUST-V1 */
      if (hasStore(env) && _d.getUTCHours() === 2 && _m === 25) ctx.waitUntil(tuneThresholds(env, at).then((r) => console.log("learn tune", JSON.stringify(r))).catch((e) => console.log("learn tune failed", String(e && e.message || e)))); }
    ctx.waitUntil(legacyCron(env, at, espnCron).then((r) => console.log("cron", JSON.stringify(r).slice(0, 600))).catch((e) => console.log("cron failed", String(e && e.message || e))));
  },
};

/* APP-MIRROR-V1 19 Dec 2026 (owner: "if I just deployed a new page too it won't update the old one until I turn on vpn").
   The phone's mobile network cannot reach bitplugceo.github.io from the Home Screen app (Safari gets through via iCloud
   Private Relay, Home Screen apps do not), but it reaches this worker. GET /app-mirror/<file> returns that file of this
   engine's own GitHub Pages site, fetched by Cloudflare, so the app's service worker can still load new versions.
   Public on purpose: it only serves the engine's own public page files (same content GitHub Pages serves to anyone);
   only plain file paths under the engine's folder are accepted, and it never forwards anything else. */
const APP_MIRROR_ORIGIN = "https://bitplugceo.github.io";
const APP_MIRROR_TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", css: "text/css; charset=utf-8" };
async function appMirrorRoute(request, url, repoPath) {
  if (!url.pathname.startsWith("/app-mirror/")) return null;
  const H = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-App-Mirror": "1" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "*" }, H) });
  if (request.method !== "GET") return new Response("method not allowed", { status: 405, headers: H });
  const rel = decodeURIComponent(url.pathname.slice("/app-mirror/".length));
  if (!/^[A-Za-z0-9._\/-]{0,200}$/.test(rel) || rel.indexOf("..") >= 0 || rel.indexOf("//") >= 0) return new Response("bad path", { status: 400, headers: H });
  const file = rel === "" || rel.endsWith("/") ? rel + "index.html" : rel;
  const ext = (/\.([a-z0-9]+)$/i.exec(file) || [])[1] || "";
  if (!APP_MIRROR_TYPES[ext.toLowerCase()]) return new Response("not served", { status: 404, headers: H });
  let r;
  try { r = await fetch(APP_MIRROR_ORIGIN + repoPath + file, { cf: { cacheTtl: 20, cacheEverything: true } }); }
  catch (_e) { return new Response("github unreachable", { status: 502, headers: H }); }
  if (!r.ok) return new Response("github " + r.status, { status: r.status === 404 ? 404 : 502, headers: H });
  return new Response(r.body, { status: 200, headers: Object.assign({ "Content-Type": APP_MIRROR_TYPES[ext.toLowerCase()] }, H) });
}
