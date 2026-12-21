/* APP-SW-V2 19 Dec 2026 (owner: "I'm concerned about the PWA not safari ... if I just deployed a new page too it won't
   update the old one until I turn on vpn"). Service worker for the American football engine's Home Screen app.
   - Page files are fetched fresh from GitHub Pages AND, at the same time, through this engine's own worker
     (/app-mirror/, which Cloudflare fetches from GitHub). Whichever answers first is used and saved, so a phone network
     that blocks github.io still gets every new version. If both fail, the saved copy opens the app.
   - Only this engine's own saved copies are ever deleted (all four engines share bitplugceo.github.io, and the old
     service workers deleted each other's saved copies, which left an engine unable to open without VPN).
   - Worker data calls (other addresses) are never touched.
   - Web push (pick settled, Auto Parlay finished) is shown even when the app is closed. */
const ENGINE = "af";
const CACHE = ENGINE + "-app-v2";
/* this engine's own saved copies under its earlier cache names are deleted too (AF-NAMES-V1) */
const OWN_OLD = ["af-shell-", "af-app-", ["t", "t-shell-"].join(""), ["t", "t-app-"].join("")];
const MIRROR = "https://thebetceo-tabletennis.dianatiaseca06.workers.dev/app-mirror/";
const SCOPE_PATH = new URL(self.registration ? self.registration.scope : "./", self.location.href).pathname;

function relPath(u) { let p = u.pathname; if (p.indexOf(SCOPE_PATH) === 0) p = p.slice(SCOPE_PATH.length); return p; }
function keyOf(u) { const k = new URL(u.href); k.search = ""; k.hash = ""; if (k.pathname.endsWith("/index.html")) k.pathname = k.pathname.slice(0, -10); return k.href; }
function timed(p, ms) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); }); }
async function okOrThrow(r) { if (!r || !r.ok) throw new Error("http " + (r && r.status)); return r; }
function fromGithub(u) { return timed(fetch(new Request(u.href, { cache: "no-store", credentials: "same-origin" })).then(okOrThrow), 9000); }
function fromMirror(u) {
  const rel = relPath(u);
  return timed(fetch(MIRROR + rel, { cache: "no-store", mode: "cors", credentials: "omit" }).then(okOrThrow), 15000)
    .then(async (r) => new Response(await r.blob(), { status: 200, headers: { "Content-Type": r.headers.get("Content-Type") || "text/html; charset=utf-8" } }));
}
function firstOk(list) {
  return new Promise((res, rej) => { let left = list.length; list.forEach((p) => p.then(res, () => { if (--left === 0) rej(new Error("all sources failed")); })); });
}
async function freshCopy(u) {
  const r = await firstOk([fromGithub(u), fromMirror(u)]);
  try { const c = await caches.open(CACHE); await c.put(keyOf(u), r.clone()); } catch (_e) {}
  return r;
}
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(freshCopy(new URL(SCOPE_PATH, self.location.href)).catch(() => undefined));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    try {
      const ks = await caches.keys();
      await Promise.all(ks.filter((k) => k !== CACHE && OWN_OLD.some((p) => k.indexOf(p) === 0)).map((k) => caches.delete(k)));
    } catch (_e) {}
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.pathname.indexOf(SCOPE_PATH) !== 0) return;
  e.respondWith((async () => {
    try { return await freshCopy(u); }
    catch (_e) {
      const c = await caches.match(keyOf(u));
      if (c) return c;
      if (req.mode === "navigate") { const home = await caches.match(keyOf(new URL(SCOPE_PATH, self.location.href))); if (home) return home; }
      return new Response("<!doctype html><meta name=viewport content='width=device-width'><body style='font-family:-apple-system,sans-serif;padding:40px;text-align:center'><h3>Could not load the engine</h3><p>No connection and no saved copy yet.</p><button onclick='location.reload()'>Try again</button>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
  })());
});
self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "SKIP_WAITING") self.skipWaiting();
  if (d.type === "APP_REFRESH") {
    e.waitUntil((async () => {
      let ok = false;
      try { await freshCopy(new URL(SCOPE_PATH, self.location.href)); ok = true; } catch (_e) { ok = false; }
      try { if (e.source && e.source.postMessage) e.source.postMessage({ type: "APP_REFRESHED", ok: ok }); } catch (_p) {}
    })());
  }
});
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_e) { d = { title: "American Football", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(String(d.title || "American Football"), { body: String(d.body || ""), tag: String(d.tag || "push"), icon: "icons/app-192.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if (c.url.indexOf(SCOPE_PATH) >= 0 && "focus" in c) return c.focus(); }
    return self.clients.openWindow(SCOPE_PATH);
  })());
});
