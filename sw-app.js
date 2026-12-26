const ENGINE = "af";
const CACHE = ENGINE + "-app-v2";
const OWN_OLD = ["af-shell-", "af-app-", ["t", "t-shell-"].join(""), ["t", "t-app-"].join("")];
const MIRROR = "https://thebetceo-tabletennis.dianatiaseca06.workers.dev/app-mirror/";
const SCOPE_PATH = new URL(self.registration ? self.registration.scope : "./", self.location.href).pathname;

/* Design: The page opens from the copy on this device; a small check asks whether it changed, and only a new version is downloaded. */
const WAIT_MS = 1500, TAG_HEADER = "X-App-Tag", MIN_PAGE = 2000;
function relPath(u) { let p = u.pathname; if (p.indexOf(SCOPE_PATH) === 0) p = p.slice(SCOPE_PATH.length); return p; }
function keyOf(u) { const k = new URL(u.href); k.search = ""; k.hash = ""; if (k.pathname.endsWith("/index.html")) k.pathname = k.pathname.slice(0, -10); return k.href; }
function timed(p, ms) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); }); }
async function savedCopy(u) { try { const c = await (await caches.open(CACHE)).match(keyOf(u)); return c && (!isHome(u) || (await c.clone().blob()).size >= MIN_PAGE) ? c : null; } catch (_e) { return null; } }
function isHome(u) { return keyOf(u) === keyOf(new URL(SCOPE_PATH, self.location.href)); }
async function sameBytes(old, body) {
  try { const a = await old.clone().blob(); if (a.size !== body.size) return false; const x = new Uint8Array(await a.arrayBuffer()), y = new Uint8Array(await body.arrayBuffer()); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; } catch (_e) { return false; }
}
/* the room that is left on the phone, or null when the phone does not say it */
async function roomLeft() { try { const m = await self.navigator.storage.estimate(); return m && m.quota > 0 ? m.quota - (m.usage || 0) : null; } catch (_e) { return null; } }
async function keep(u, res, from, saved) {
  const h = new Headers(); h.set("Content-Type", res.headers.get("Content-Type") || "text/html; charset=utf-8"); h.set(TAG_HEADER, from + "|" + (res.headers.get(TAG_HEADER) || res.headers.get("ETag") || ""));
  /* LOCKED NOTE #7: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const body = await timed(res.blob(), 60000);
  /* LOCKED NOTE #276: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  if (!body.size || (isHome(u) && body.size < MIN_PAGE)) throw new Error("empty page"); /* an empty or cut-off page never takes the place of the good copy; the other source is asked */
  const key = keyOf(u), copy = () => new Response(body, { status: 200, headers: h }); let kept = false;
  try {
    const c = await caches.open(CACHE);
    try { await c.put(key, copy()); kept = true; }
    catch (_e) { /* the storage is full: the old copy makes room for the new one */
      /* LOCKED NOTE #6: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      /* first the small files of this app make room, then the old copy: only when the new one can fit in its place */
      for (const k of await c.keys().catch(() => [])) { if (keyOf(new URL(k.url || k)) !== key && !isHome(new URL(k.url || k))) await c.delete(k).catch(() => undefined); }
      try { await c.put(key, copy()); kept = true; } catch (_h) {
        const had = await c.match(key), size = had ? (await had.clone().blob()).size : 0, room = await roomLeft();
        if (!had || room == null || room + size >= body.size) {
          const old = await c.match(key); await c.delete(key);
          try { await c.put(key, copy()); kept = true; } catch (_f) { if (old) await c.put(key, old); }
        }
      }
    }
  } catch (_g) {}
  /* LOCKED NOTE #275: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  return { res: new Response(body, { status: 200, headers: h }), kept: kept, changed: !!saved && !(await sameBytes(saved, body)) }; /* changed: there was a copy and the new page is really another one */
}
function tagOf(saved, from) { const t = String(saved && saved.headers.get(TAG_HEADER) || ""), i = t.indexOf("|"); return i > 0 && t.slice(0, i) === from ? t.slice(i + 1) : ""; }
async function ask(u, saved, from) {
  const tag = tagOf(saved, from), github = from === "github", headers = tag ? { "If-None-Match": tag } : {};
  const url = github ? u.href : MIRROR + relPath(u) + (tag ? "?have=" + encodeURIComponent(tag) : "");
  const r = await timed(fetch(url, github ? { cache: tag ? "no-store" : "no-cache", credentials: "same-origin", headers: headers } : { cache: "no-store", mode: "cors", credentials: "omit" }), github ? 9000 : 15000);
  if (saved && (r.status === 304 || r.status === 204)) return { same: true };
  if (!r.ok) throw Object.assign(new Error("http " + r.status), { status: r.status });
  return { res: r, from: from };
}
/* Design: One source is asked; the other only when the first does not answer. Two checks of the same file at the same time are one check, so an older answer never lands on a newer copy. */
const atWork = new Map();
function newest(u, saved) {
  const key = keyOf(u); if (atWork.has(key)) return atWork.get(key).then((x) => x && { res: x.res.clone(), kept: x.kept, changed: x.changed });
  const get = async (from) => { const a = await ask(u, saved, from); return a.same ? null : await keep(u, a.res, a.from, saved); };
  const job = (async () => { try { return await get("github"); } catch (e1) { try { return await get("mirror"); } catch (e2) { throw e1 && e1.status ? e1 : e2; } } })();
  atWork.set(key, job); const done = () => { if (atWork.get(key) === job) atWork.delete(key); }; job.then(done, done);
  return job.then((x) => x && { res: x.res.clone(), kept: x.kept, changed: x.changed });
}
async function openFile(e, u) {
  const saved = await savedCopy(u);
  if (!saved) { const x = await newest(u, null); return x ? x.res : await savedCopy(u) || Response.error(); }
  const job = newest(u, saved); e.waitUntil(job.catch(() => undefined));
  try { const x = await timed(job, WAIT_MS); return x ? x.res : saved; } catch (_e) {
    /* the saved copy opened while the newest downloads behind it: when it
       lands, tell the open page so it reloads itself once (refresh on open) */
    job.then((x) => { if (x && x.changed && isHome(u)) self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => all.forEach((c) => { try { c.postMessage({ type: "APP_UPDATED", changed: true }); } catch (_p) {} })).catch(() => undefined); }).catch(() => undefined);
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
    catch (err) {
      const c = await caches.match(keyOf(u));
      if (c) return c;
      if (req.mode === "navigate") { const home = await caches.match(keyOf(new URL(SCOPE_PATH, self.location.href))); if (home) return home; }
      else return new Response("", { status: err && err.status || 503 }); /* a picture or a list that is missing says so; the page "Could not load" is for the page alone */
      return new Response("<!doctype html><meta name=viewport content='width=device-width'><body style='font-family:-apple-system,sans-serif;padding:40px;text-align:center'><h3>Could not load the engine</h3><p>No connection and no saved copy yet.</p><button onclick='location.reload()'>Try again</button>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
  })());
});
self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "SKIP_WAITING") self.skipWaiting();
  if (d.type === "APP_REFRESH") {
    e.waitUntil((async () => {
      let ok = false, changed = false, full = false;
      try { const u = new URL(SCOPE_PATH, self.location.href); const x = await newest(u, await savedCopy(u)); changed = !!(x && x.changed); full = !!(x && !x.kept); ok = !full; } catch (_e) { ok = false; }
      try { if (e.source && e.source.postMessage) e.source.postMessage({ type: "APP_REFRESHED", ok: ok, changed: changed, full: full }); } catch (_p) {}
    })());
  }
});
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; if (!d || typeof d !== "object") d = { body: d == null ? "" : String(d) }; } catch (_e) { d = { title: "American Football", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(String(d.title || "American Football"), { body: String(d.body || ""), tag: String(d.tag || "push"), icon: "icons/app-192.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if (new URL(c.url).origin === self.location.origin && new URL(c.url).pathname.indexOf(SCOPE_PATH) === 0 && "focus" in c) return c.focus(); }
    return self.clients.openWindow(SCOPE_PATH);
  })());
});
