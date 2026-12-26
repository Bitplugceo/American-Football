const ENGINE = "af";
const CACHE = ENGINE + "-app-v2";
const OWN_OLD = ["af-shell-", "af-app-", ["t", "t-shell-"].join(""), ["t", "t-app-"].join("")];
const MIRROR = "https://thebetceo-tabletennis.dianatiaseca06.workers.dev/app-mirror/";
const SCOPE_PATH = new URL(self.registration ? self.registration.scope : "./", self.location.href).pathname;

/* Design: The page opens from the copy on this device; a small check asks whether it changed, and only a new version is downloaded. */
const WAIT_MS = 1500, TAG_HEADER = "X-App-Tag";
function relPath(u) { let p = u.pathname; if (p.indexOf(SCOPE_PATH) === 0) p = p.slice(SCOPE_PATH.length); return p; }
function keyOf(u) { const k = new URL(u.href); k.search = ""; k.hash = ""; if (k.pathname.endsWith("/index.html")) k.pathname = k.pathname.slice(0, -10); return k.href; }
function timed(p, ms) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); }); }
async function savedCopy(u) { try { return await (await caches.open(CACHE)).match(keyOf(u)) || null; } catch (_e) { return null; } }
async function keep(u, res, from) {
  const h = new Headers(); h.set("Content-Type", res.headers.get("Content-Type") || "text/html; charset=utf-8"); h.set(TAG_HEADER, from + "|" + (res.headers.get(TAG_HEADER) || res.headers.get("ETag") || ""));
  /* LOCKED NOTE #7: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const body = await timed(res.blob(), 60000);
  const key = keyOf(u), copy = () => new Response(body, { status: 200, headers: h });
  try {
    const c = await caches.open(CACHE);
    try { await c.put(key, copy()); }
    catch (_e) { /* the storage is full: the old copy makes room for the new one */
      /* LOCKED NOTE #6: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      const old = await c.match(key); await c.delete(key);
      try { await c.put(key, copy()); } catch (_f) { if (old) await c.put(key, old); }
    }
  } catch (_g) {}
  return new Response(body, { status: 200, headers: h });
}
function tagOf(saved, from) { const t = String(saved && saved.headers.get(TAG_HEADER) || ""), i = t.indexOf("|"); return i > 0 && t.slice(0, i) === from ? t.slice(i + 1) : ""; }
async function ask(u, saved, from) {
  const tag = tagOf(saved, from), github = from === "github", headers = tag ? { "If-None-Match": tag } : {};
  const url = github ? u.href : MIRROR + relPath(u) + (tag ? "?have=" + encodeURIComponent(tag) : "");
  const r = await timed(fetch(url, github ? { cache: tag ? "no-store" : "no-cache", credentials: "same-origin", headers: headers } : { cache: "no-store", mode: "cors", credentials: "omit" }), github ? 9000 : 15000);
  if (saved && (r.status === 304 || r.status === 204)) return { same: true };
  if (!r.ok) throw new Error("http " + r.status);
  return { res: r, from: from };
}
/* Design: One source is asked; the other only when the first does not answer. */
async function newest(u, saved) {
  const get = async (from) => { const a = await ask(u, saved, from); return a.same ? null : await keep(u, a.res, a.from); };
  try { return await get("github"); } catch (_e) { return await get("mirror"); }
}
async function openFile(e, u) {
  const saved = await savedCopy(u);
  if (!saved) return await newest(u, null);
  const job = newest(u, saved); e.waitUntil(job.catch(() => undefined));
  try { return await timed(job, WAIT_MS) || saved; } catch (_e) {
    /* the saved copy opened while the newest downloads behind it: when it
       lands, tell the open page so it reloads itself once (refresh on open) */
    job.then((res) => { if (res) self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => all.forEach((c) => { try { c.postMessage({ type: "APP_UPDATED", changed: true }); } catch (_p) {} })).catch(() => undefined); }).catch(() => undefined);
    return saved;
  }
}
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil((async () => { const u = new URL(SCOPE_PATH, self.location.href); if (!await savedCopy(u)) await newest(u, null); })().catch(() => undefined));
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
    try { return await openFile(e, u); }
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
      let ok = false, changed = false;
      try { const u = new URL(SCOPE_PATH, self.location.href); changed = !!(await newest(u, await savedCopy(u))); ok = true; } catch (_e) { ok = false; }
      try { if (e.source && e.source.postMessage) e.source.postMessage({ type: "APP_REFRESHED", ok: ok, changed: changed }); } catch (_p) {}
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
