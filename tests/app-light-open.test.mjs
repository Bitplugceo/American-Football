/* The app opens from its saved copy and downloads the page only when it changed. */
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), src = fs.readFileSync(path.join(root, "sw-app.js"), "utf8");
const scope = "https://x.test" + (/github\.io|SCOPE_PATH/.test(src) ? "/Engine/" : "/");
let pass = 0, fail = 0; const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("FAIL " + n + (d ? " | " + d : "")); } };
/* the phone: a storage that can be full, tabs that can be open, a clock of its own */
const store = new Map(), other = new Map(), H = {}, calls = [], did = { skip: 0, claim: 0, notes: [], opened: [], focused: [], told: [] }; let gh, mir, quota = Infinity, clients = [];
const sizeOf = async (r) => (await r.clone().blob()).size, used = async () => { let n = 0; for (const r of store.values()) n += await sizeOf(r); return n; };
const cache = { match: async (k) => { const v = store.get(String(k && k.url || k)); return v ? v.clone() : undefined; }, keys: async () => [...store.keys()].map((url) => ({ url })), delete: async (k) => store.delete(String(k && k.url || k)),
  put: async (k, r) => { if (await used() + await sizeOf(r) > quota) throw new Error("QuotaExceededError"); store.set(String(k && k.url || k), r); } };
const CACHE = /const ENGINE = "(\w+)"/.exec(src)[1] + /ENGINE \+ "([\w-]+)"/.exec(src)[1];
const caches = { open: async (n) => { if (n !== CACHE) throw new Error("another cache: " + n); return cache; }, match: cache.match, keys: async () => [CACHE, ...other.keys()], delete: async (k) => { if (k === CACHE) store.clear(); return other.delete(k); } };
const self = { registration: { scope: scope, showNotification: async (t, o) => { did.notes.push([t, o.body]); } }, location: { href: scope + "sw-app.js", origin: "https://x.test" }, navigator: { storage: { estimate: async () => ({ quota: quota === Infinity ? 1e12 : quota, usage: await used() }) } },
  addEventListener: (t, f) => { H[t] = f; }, skipWaiting() { did.skip++; }, clients: { claim: async () => { did.claim++; }, matchAll: async () => clients, openWindow: async (u) => { did.opened.push(u); } } };
const fetchFake = async (url, o) => { url = String(url); const m = url.indexOf("/app-mirror/") > 0; calls.push({ m: m, url: url, tag: (o.headers || {})["If-None-Match"] || "" }); return await (m ? mir : gh)(url, o); };
vm.runInNewContext(src, { self, caches, fetch: fetchFake, Response, Headers, URL, Promise, Uint8Array, Map, Object, setTimeout, clearTimeout, console });
const big = (v, n) => ("page " + v + " ").padEnd(n || 3000, "."), named = (t) => (/^page (\w+) \.+$/.exec(t) || [0, t])[1];
const pageOf = (v, n) => async (_u, o) => (o.headers || {})["If-None-Match"] === '"' + v + '"' ? new Response(null, { status: 304 }) : new Response(big(v, n), { status: 200, headers: { ETag: '"' + v + '"' } });
const down = async () => { throw new TypeError("Load failed"); };
const fire = async (t, e) => { const waits = []; let r; H[t](Object.assign({ waitUntil: (p) => waits.push(p), respondWith: (p) => { r = p; } }, e)); const res = r && await r; return { res, waits, all: () => Promise.all(waits) }; };
const get = async (url, mode) => { calls.length = 0; const t0 = Date.now(), f = await fire("fetch", { request: { method: "GET", url: url || scope, mode: mode || "navigate" } }), text = f.res && await f.res.text(), ms = Date.now() - t0; return { text: text == null ? null : named(text), raw: text, status: f.res && f.res.status, ms, f }; };
const open = async (url, mode) => { const r = await get(url, mode); await r.f.all(); return r; };
const refresh = async () => { const said = []; const f = await fire("message", { data: { type: "APP_REFRESH" }, source: { postMessage: (m) => said.push(m) } }); await f.all(); return said[0]; };
/* LOCKED NOTE #278 (LOCKED #278): the page points to its app file, so a phone can install it, and the two name the same colour */
{ const html = fs.readFileSync(path.join(root, "index.html"), "utf8"), m = /<link rel="manifest" href="([^"?]+)/.exec(html), man = m && JSON.parse(fs.readFileSync(path.join(root, m[1]), "utf8")), col = /name="theme-color"\s+content="([^"]+)"/.exec(html);
  ok("the app file is linked", man && man.display === "standalone" && man.icons.every((i) => fs.existsSync(path.join(root, i.src.split("?")[0]))), m && m[1]); ok("one colour", man && (!col || col[1] === man.theme_color), man && man.theme_color); }
gh = pageOf("1"); mir = down;
let r = await open(); ok("the first open downloads the page once, from one place", r.text === "1" && calls.length === 1 && !calls[0].m && calls[0].url === scope, JSON.stringify(calls));
r = await open(); ok("an unchanged page is not downloaded again", r.text === "1" && calls.length === 1 && calls[0].tag === '"1"', JSON.stringify(calls));
gh = pageOf("2"); r = await open(scope + "index.html?x=1#y"); ok("a new version shows at once, under every address of the page", r.text === "2" && store.size === 1, r.text + " " + [...store.keys()]);
gh = async (u, o) => { await new Promise((s) => setTimeout(s, 2600)); return await pageOf("3")(u, o); };
clients = [{ url: scope, postMessage: (m) => did.told.push(m) }];
r = await get(); ok("a slow network never holds the app back, and a fair moment is waited for the new page", r.text === "2" && r.ms < 2300 && r.ms >= 1400, r.text + " " + r.ms); await r.f.all(); await new Promise((s) => setTimeout(s, 50));
ok("the open page hears that the new version came behind it", did.told.length === 1 && did.told[0].type === "APP_UPDATED" && did.told[0].changed === true, JSON.stringify(did.told));
gh = pageOf("3"); r = await open(); ok("the version loaded in the background is there on the next open", r.text === "3" && calls[0].tag === '"3"');
gh = down; mir = async (u) => u.indexOf("have=") > 0 ? new Response(null, { status: 204 }) : new Response(big("4"), { status: 200, headers: { "X-App-Tag": '"m4"' } });
r = await open(); ok("without GitHub the engine's own server gives the page", r.text === "4" && calls.length === 2 && calls[1].m, r.text);
ok("it is this engine's own server", new URL(calls[1].url).origin === "https://thebetceo-tabletennis.dianatiaseca06.workers.dev" && new URL(calls[1].url).pathname === "/app-mirror/", calls[1].url);
r = await open(); ok("the server copy is not downloaded again either", r.text === "4" && decodeURIComponent(calls[1].url).endsWith('have="m4"'), JSON.stringify(calls));
mir = down; r = await open(); ok("with no network the saved copy opens", r.text === "4");
gh = async () => new Response(big("err"), { status: 500 }); r = await open(); ok("an error page is never shown or saved", r.text === "4");
/* LOCKED #275 LOCKED NOTE #275 the page loads itself again only for another page */
gh = async () => new Response(big("4"), { status: 200 }); let an = await refresh(); ok("the same page from the other server is no new version", an.ok === true && an.changed === false, JSON.stringify(an));
an = await refresh(); ok("a server that names no version: still no new version", an.ok === true && an.changed === false, JSON.stringify(an));
gh = async () => new Response(big("4").replace(/\.$/, "!"), { status: 200 }); an = await refresh(); ok("one letter of the same length differs: a new version", an.changed === true, JSON.stringify(an));
store.clear(); gh = pageOf("5"); an = await refresh(); ok("the first copy on the phone is no new version", an.ok === true && an.changed === false && store.size === 1, JSON.stringify(an));
gh = down; an = await refresh(); ok("no connection: not ok", an.ok === false && an.changed === false && !an.full, JSON.stringify(an));
/* LOCKED #276 LOCKED NOTE #276 the app file: empty pages, a full phone, two checks at once, missing pictures, other tabs */
gh = async () => new Response("", { status: 200, headers: { ETag: '"empty"' } }); mir = async () => new Response(big("6"), { status: 200, headers: { "X-App-Tag": '"m6"' } }); r = await open(); ok("an empty page never replaces the good copy: the server is asked", r.text === "6" && calls.length === 2, r.raw && r.raw.slice(0, 40));
gh = mir = async () => new Response("<html>cut", { status: 200 }); r = await open(); ok("a cut-off page neither, from both places", r.text === "6" && named(await (await cache.match(scope)).text()) === "6", r.raw && r.raw.slice(0, 40));
store.set(scope, new Response("", { status: 200, headers: { "X-App-Tag": 'github|"empty"' } })); gh = pageOf("7"); r = await open(); ok("an empty copy that was saved before is thrown away", r.text === "7", r.raw && r.raw.slice(0, 40));
let let1, let2; gh = (u, o) => new Promise((s) => { const go = (v) => () => s(new Response(big(v), { status: 200 })); if (!let1) let1 = go("8"); else let2 = go("9"); });
{ const x = refresh(), y = refresh(); await new Promise((s) => setTimeout(s, 20)); if (let2) let2(); await new Promise((s) => setTimeout(s, 20)); let1(); const b = await Promise.all([x, y]); ok("two checks at the same time are one check", !let2 && named(await (await cache.match(scope)).text()) === "8" && b.every((z) => z.ok && z.changed), JSON.stringify(b)); }
const icon = scope + "icons/a.png"; gh = async () => new Response("i".repeat(500), { status: 200 }); r = await open(icon, "no-cors"); ok("a picture is saved too", store.has(icon) && r.status === 200);
quota = 3400; gh = pageOf("a"); mir = down; an = await refresh(); ok("a full phone: the small files and the old copy make room", an.ok && !an.full && store.size === 1 && named(await (await cache.match(scope)).text()) === "a", JSON.stringify(an) + [...store.keys()]);
gh = pageOf("b", 9000); an = await refresh(); ok("a page that can not fit is told, and the old copy stays", an.ok === false && an.full === true && named(await (await cache.match(scope)).text()) === "a", JSON.stringify(an));
{ const est = self.navigator.storage.estimate; self.navigator.storage.estimate = async () => { throw new Error("not known"); }; an = await refresh(); self.navigator.storage.estimate = est; ok("a phone that does not tell its room: the old copy comes back", an.full === true && named(await (await cache.match(scope)).text()) === "a", JSON.stringify(an)); }
r = await open(); ok("the page itself still opens as the newest", r.text === "b", r.raw && r.raw.slice(0, 20)); quota = Infinity;
gh = mir = async () => new Response("no", { status: 404 }); r = await open(scope + "icons/gone.png", "no-cors"); ok("a missing picture says missing, not a page", r.status === 404 && r.raw === "", r.status + " " + r.raw); gh = mir = down; r = await open(scope + "data.json", "cors"); ok("a list without connection: an empty 503", r.status === 503 && r.raw === "");
r = await open(scope + "other", "navigate"); ok("any page of the app without connection opens the saved app", r.text === "a", r.raw && r.raw.slice(0, 40));
{ const keep = [...store]; store.clear(); r = await open(); ok("nothing saved and no connection: the page that says so", r.status === 503 && /Could not load the engine/.test(r.raw)); keep.forEach(([k, v]) => store.set(k, v)); }
for (const [n, q] of [["a POST", { method: "POST", url: scope }], ["another site", { method: "GET", url: "https://y.test/Engine/" }], ["another app of this site", { method: "GET", url: "https://x.test/Other/" }]]) { calls.length = 0; const f = await fire("fetch", { request: q }); ok(n + " is left alone", f.res === undefined && !calls.length); }
store.clear(); gh = pageOf("c"); did.skip = 0; { const f = await fire("install", {}); await f.all(); ok("the start saves the page", did.skip === 1 && store.has(scope)); }
const OLD = new Function("return " + /const OWN_OLD = (\[.*\]);/.exec(src)[1])(); [OLD[0] + "x1", "zz-app-v2", "zz-shell-v1"].forEach((k) => other.set(k, 1)); did.claim = 0; { const f = await fire("activate", {}); await f.all(); ok("only this engine's own old stores go", store.has(scope) && other.size === 2 && !other.has(OLD[0] + "x1") && did.claim === 1, [...other.keys()].join()); }
for (const [n, d, want] of [["null", { json: () => null }, ""], ["a bare text", { json: () => "hello" }, "hello"], ["no JSON", { json: () => { throw new Error("x"); }, text: () => "plain" }, "plain"], ["nothing", null, ""], ["a full one", { json: () => ({ title: "T", body: "B" }) }, "B"]]) { did.notes.length = 0; const f = await fire("push", { data: d }); await f.all(); ok("a notification with " + n + " is shown", did.notes.length === 1 && did.notes[0][1] === want && !!did.notes[0][0], JSON.stringify(did.notes)); }
{ const tab = (url) => ({ url, focus: () => { did.focused.push(url); } }), click = async () => { did.focused.length = did.opened.length = 0; const f = await fire("notificationclick", { notification: { close() {} } }); await f.all(); };
  clients = [tab("https://x.test/other/?next=" + new URL(scope).pathname), tab("https://y.test" + new URL(scope).pathname)]; await click(); ok("a tap on a notification never opens a page of something else", !did.focused.length && did.opened.length === 1, JSON.stringify(did));
  clients.push(tab(scope + "index.html")); await click(); ok("a tap goes to the open app", did.focused.join() === scope + "index.html" && !did.opened.length, JSON.stringify(did)); }
/* the server side of the check */
const wf = ["new-worker.js", "worker/af-worker.js", "worker/tennis-worker.js"].map((f) => path.join(root, f)).find((f) => fs.existsSync(f)), w = fs.readFileSync(wf, "utf8"), i = w.indexOf("async function appMirrorRoute"), body = w.slice(i, w.indexOf("\n}\n", i) + 3);
const hosts = new Set(), real = globalThis.fetch; globalThis.fetch = async (u) => (hosts.add(new URL(u).origin), 0) || new Response("page", { status: 200, headers: { ETag: 'W/"abc"' } });
const types = (w.match(/^(?:const|var|let) APP_MIRROR_[A-Z]+ = .*$/gm) || []).join("\n");
const route = new Function(types + "\n" + body.replace(/^async function appMirrorRoute/, "return async function appMirrorRoute"))(), ask = (q) => { const u = new URL("https://w.test/app-mirror/index.html" + q); return route(new Request(u, { headers: { Origin: "https://bitplugceo.github.io" } }), u, "/Engine/"); };
const a = await ask(""), b = await ask("?have=" + encodeURIComponent('"abc"')), c = await ask("?have=old"); globalThis.fetch = real;
ok("the server asks our own GitHub page", [...hosts].join() === "https://bitplugceo.github.io", [...hosts].join());
ok("the server names its version", a.status === 200 && a.headers.get("X-App-Tag") === '"abc"' && /X-App-Tag/.test(a.headers.get("Access-Control-Expose-Headers") || ""), a.status + " " + a.headers.get("X-App-Tag"));
ok("the server sends nothing when the phone already has it", b.status === 204, String(b.status)); ok("an old copy gets the new page", c.status === 200 && await c.text() === "page");
/* the repository was renamed: the new address first, the old one only while the new one does not have the file */
{ const seen = []; let has = "/New/"; globalThis.fetch = async (u) => { seen.push(new URL(u).pathname); return new URL(u).pathname.startsWith(has) ? new Response("page", { status: 200 }) : new Response("no", { status: 404 }); };
  const go = async () => { seen.length = 0; const u = new URL("https://w.test/app-mirror/index.html"), r = await route(new Request(u), u, "/New/", "/Old/"); return r.status + " " + seen.join(); };
  const x = await go(); has = "/Old/"; const y = await go(); has = "/none/"; const z = await go(); globalThis.fetch = real;
  ok("renamed: the new address first, then the old one", x === "200 /New/index.html" && y === "200 /New/index.html,/Old/index.html" && z === "404 /New/index.html,/Old/index.html", [x, y, z].join(" | ")); ok("the server asks the new address of this engine", w.includes('_mu, "/TheBetCeo-American-Football/", "/American-Football/")')); }
console.log(`app light open tests: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
