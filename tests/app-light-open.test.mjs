/* The app opens from its saved copy and downloads the page only when it changed. */
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), src = fs.readFileSync(path.join(root, "sw-app.js"), "utf8");
const scope = "https://x.test" + (/github\.io|SCOPE_PATH/.test(src) ? "/Engine/" : "/");
let pass = 0, fail = 0; const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("FAIL " + n + (d ? " | " + d : "")); } };
const store = new Map(), H = {}, calls = []; let gh, mir;
const cache = { match: async (k) => { const v = store.get(String(k)); return v ? v.clone() : undefined; }, put: async (k, r) => { store.set(String(k), r); } };
const self = { registration: { scope: scope }, location: { href: scope + "sw-app.js", origin: "https://x.test" }, addEventListener: (t, f) => { H[t] = f; }, skipWaiting() {}, clients: { claim: async () => {} } };
const fetchFake = async (url, o) => { url = String(url); const m = url.indexOf("/app-mirror/") > 0; calls.push({ m: m, url: url, tag: (o.headers || {})["If-None-Match"] || "" }); return await (m ? mir : gh)(url, o); };
vm.runInNewContext(src, { self, caches: { open: async () => cache, match: cache.match, keys: async () => [], delete: async () => true }, fetch: fetchFake, Response, Headers, URL, Promise, setTimeout, clearTimeout, console });
const pageOf = (v) => async (_u, o) => (o.headers || {})["If-None-Match"] === '"' + v + '"' ? new Response(null, { status: 304 }) : new Response("page " + v, { status: 200, headers: { ETag: '"' + v + '"' } });
const down = async () => { throw new TypeError("Load failed"); };
const open = async () => { calls.length = 0; const waits = []; let r; const t0 = Date.now(); H.fetch({ request: { method: "GET", url: scope, mode: "navigate" }, waitUntil: (p) => waits.push(p), respondWith: (p) => { r = p; } }); const text = await (await r).text(), ms = Date.now() - t0; await Promise.all(waits); return { text, ms }; };
gh = pageOf("1"); mir = down;
let r = await open(); ok("the first open downloads the page once, from one place", r.text === "page 1" && calls.length === 1 && !calls[0].m, JSON.stringify(calls));
r = await open(); ok("an unchanged page is not downloaded again", r.text === "page 1" && calls.length === 1 && calls[0].tag === '"1"', JSON.stringify(calls));
gh = pageOf("2"); r = await open(); ok("a new version shows at once", r.text === "page 2", r.text);
gh = async (u, o) => { await new Promise((s) => setTimeout(s, 2200)); return await pageOf("3")(u, o); };
r = await open(); ok("a slow network never holds the app back", r.text === "page 2" && r.ms < 1900, r.text + " " + r.ms);
gh = pageOf("3"); r = await open(); ok("the version loaded in the background is there on the next open", r.text === "page 3" && calls[0].tag === '"3"');
gh = down; mir = async (u) => u.indexOf("have=") > 0 ? new Response(null, { status: 204 }) : new Response("page 4", { status: 200, headers: { "X-App-Tag": '"m4"' } });
r = await open(); ok("without GitHub the engine's own server gives the page", r.text === "page 4" && calls.length === 2 && calls[1].m, r.text);
r = await open(); ok("the server copy is not downloaded again either", r.text === "page 4" && decodeURIComponent(calls[1].url).endsWith('have="m4"'), JSON.stringify(calls));
mir = down; r = await open(); ok("with no network the saved copy opens", r.text === "page 4");
gh = async () => new Response("busy", { status: 500 }); r = await open(); ok("an error page is never shown or saved", r.text === "page 4");
/* the server side of the check */
const wf = ["new-worker.js", "worker/af-worker.js", "worker/tennis-worker.js"].map((f) => path.join(root, f)).find((f) => fs.existsSync(f)), w = fs.readFileSync(wf, "utf8"), i = w.indexOf("async function appMirrorRoute"), body = w.slice(i, w.indexOf("\n}\n", i) + 3);
const real = globalThis.fetch; globalThis.fetch = async () => new Response("page", { status: 200, headers: { ETag: 'W/"abc"' } });
const types = (w.match(/^(?:const|var|let) APP_MIRROR_[A-Z]+ = .*$/gm) || []).join("\n");
const route = new Function(types + "\n" + body.replace(/^async function appMirrorRoute/, "return async function appMirrorRoute"))(), ask = (q) => { const u = new URL("https://w.test/app-mirror/index.html" + q); return route(new Request(u, { headers: { Origin: "https://bitplugceo.github.io" } }), u, "/Engine/"); };
const a = await ask(""), b = await ask("?have=" + encodeURIComponent('"abc"')), c = await ask("?have=old"); globalThis.fetch = real;
ok("the server names its version", a.status === 200 && a.headers.get("X-App-Tag") === '"abc"' && /X-App-Tag/.test(a.headers.get("Access-Control-Expose-Headers") || ""), a.status + " " + a.headers.get("X-App-Tag"));
ok("the server sends nothing when the phone already has it", b.status === 204, String(b.status)); ok("an old copy gets the new page", c.status === 200 && await c.text() === "page");
/* the repository was renamed: the new address first, the old one only while the new one does not have the file */
{ const seen = []; let has = "/New/"; globalThis.fetch = async (u) => { seen.push(new URL(u).pathname); return new URL(u).pathname.startsWith(has) ? new Response("page", { status: 200 }) : new Response("no", { status: 404 }); };
  const go = async () => { seen.length = 0; const u = new URL("https://w.test/app-mirror/index.html"), r = await route(new Request(u), u, "/New/", "/Old/"); return r.status + " " + seen.join(); };
  const x = await go(); has = "/Old/"; const y = await go(); has = "/none/"; const z = await go(); globalThis.fetch = real;
  ok("renamed: the new address first, then the old one", x === "200 /New/index.html" && y === "200 /New/index.html,/Old/index.html" && z === "404 /New/index.html,/Old/index.html", [x, y, z].join(" | ")); ok("the server asks the new address of this engine", w.includes('_mu, "/TheBetCeo-American-Football/", "/American-Football/")')); }
console.log(`app light open tests: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
