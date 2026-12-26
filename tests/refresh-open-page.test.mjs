/* The app on a real page with its real background program: opening it loads it once, and a chosen league stays. LOCKED #275 LOCKED NOTE #275. The same test in every engine. */
import { createRequire } from "module"; import http from "http"; import fs from "fs"; import path from "path"; const need = createRequire(import.meta.url);
let pw = null; for (const m of ["playwright", "/opt/node22/lib/node_modules/playwright"]) { try { pw = need(m); break; } catch (_e) {} }
if (!pw) { console.log("refresh on open, real page: skipped, no playwright here"); process.exit(0); }
const root = new URL("..", import.meta.url).pathname; let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " " + JSON.stringify(x))); } };
const page = fs.readFileSync(path.join(root, "index.html"), "utf8"), T = { js: "text/javascript", json: "application/json", png: "image/png", html: "text/html; charset=utf-8", webmanifest: "application/manifest+json" }; let extra = "", tagged = false, loads = 0;
/* tagged: like GitHub, with the name of the version; without it every answer is a whole page again */
const s = http.createServer((q, r) => { const p = new URL(q.url, "http://x").pathname.replace(/^\//, "") || "index.html", f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  const body = p === "index.html" ? page + extra : fs.readFileSync(f), H = { "Content-Type": T[p.split(".").pop()] || "text/plain" }, tag = '"v' + extra.length + '"'; if (p === "index.html" && tagged) { H.ETag = tag; if (q.headers["if-none-match"] === tag) { r.writeHead(304, H); return r.end(); } } r.writeHead(200, H); r.end(body); });
await new Promise((r) => s.listen(0, "127.0.0.1", r)); const url = "http://127.0.0.1:" + s.address().port + "/", b = await pw.chromium.launch();
for (const mode of [false, true]) { tagged = mode; extra = ""; const w = mode ? " (server names the version)" : " (server names no version)";
  const c = await b.newContext({ viewport: { width: 393, height: 850 }, serviceWorkers: "allow" }); await c.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  await c.addInitScript(() => { const t = JSON.stringify({ token: "v3.1.x", exp: Date.now() + 36e5 }); ["BB_LOCK_TOKEN_V2", "IH_LOCK_TOKEN_V3", "AF_LOCK_TOKEN_V3", "TN_LOCK_TOKEN_V3", "BZ_LOCK_TOKEN_V3", "FB_LOCK_TOKEN_V3"].forEach((k) => localStorage.setItem(k, t)); });
  const p = await c.newPage(); loads = 0; p.on("domcontentloaded", () => loads++);
  /* most engines start the background program on https only; here it is started by hand, as they do */
  const start = () => p.evaluate(async () => { if (!await navigator.serviceWorker.getRegistration()) await navigator.serviceWorker.register("sw-app.js"); await navigator.serviceWorker.ready; });
  await p.goto(url); await start(); await p.waitForTimeout(4500); ok("the first open loads the page once" + w, loads === 1, loads);
  loads = 0; await p.reload(); await p.waitForTimeout(4500); ok("the next open loads it once" + w, loads === 1 && await p.evaluate(() => !!navigator.serviceWorker.controller), loads);
  /* the owner chooses something, then a new version comes */
  await p.evaluate(() => { window.__here = 1; const x = document.createElement("button"); x.id = "zzTap"; x.textContent = "x"; x.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;width:30px;height:30px"; document.body.appendChild(x); }); await p.click("#zzTap", { force: true });
  extra = "\n<script>window.__v = 1;</script>"; await p.evaluate(() => { const D = Date.now, t = D() + 60000; Date.now = () => t; return window.__refreshOnOpen.check("test").finally(() => { Date.now = D; }); }); await p.waitForTimeout(1500);
  ok("a new version never takes the choice away: the page stays and a button offers it" + w, await p.evaluate(() => window.__here === 1 && !!document.getElementById("tbcUpdateBtn")));
  await p.click("#tbcUpdateBtn", { force: true }).catch(() => undefined); await p.waitForTimeout(2500); ok("the button brings the new version" + w, await p.evaluate(() => !window.__here && !document.getElementById("tbcUpdateBtn") && window.__v === 1));
  /* nothing chosen: the new version comes by itself, once */
  extra += "\n<script>window.__v = 2;</script>"; await p.evaluate(() => { sessionStorage.removeItem("tbc-auto-reload-at"); window.__here = 1; const D = Date.now, t = D() + 60000; Date.now = () => t; window.__refreshOnOpen.check("test"); Date.now = D; }); await p.waitForTimeout(4000);
  ok("nothing chosen: the new version comes by itself" + w, await p.evaluate(() => !window.__here && window.__v === 2).catch(() => false)); await c.close(); }
await b.close(); s.close(); console.log("refresh on open, real page: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
