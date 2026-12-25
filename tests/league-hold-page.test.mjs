/* LOCKED NOTE #243 (LOCKED #243) */
/* While the league records of the server are missing every pick is held as NO PLAY; as soon as they come, what was held is predicted again. The same test in American football, tennis and baseball. */
import { createRequire } from "module"; import http from "http"; import fs from "fs"; import path from "path"; const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("..", import.meta.url).pathname; let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " " + JSON.stringify(x).slice(0, 500))); } };
const s = http.createServer((q, r) => { const f = path.join(root, new URL(q.url, "http://x").pathname.replace(/^\//, "") || "index.html"); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : "application/octet-stream" }); fs.createReadStream(f).pipe(r); }); await new Promise((k) => s.listen(0, k));
const b = await chromium.launch(), c = await b.newContext({ serviceWorkers: "block" }), p = await c.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message)); let answer = false, asked = 0;
await p.route((u) => u.hostname !== "127.0.0.1", (r) => { const u = new URL(r.request().url()), H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }, json = (o, st) => r.fulfill({ status: st || 200, headers: H, contentType: "application/json", body: JSON.stringify(o) });
  if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: H }); if (u.pathname === "/lock/v1/check") return json({ ok: true, configured: true, valid: true });
  if (/league-trust$/.test(u.pathname)) { asked++; return answer ? json({ ok: true, leagues: { x: { state: "paused", why: "made up" } } }) : json({ ok: false }, 503); } return json({ ok: false }, 503); });
await p.addInitScript(() => { const x = JSON.stringify({ token: "v3.1.x", exp: Date.now() + 36e5 }); ["AF_LOCK_TOKEN_V3", "TN_LOCK_TOKEN_V3", "BZ_LOCK_TOKEN_V3"].forEach((k) => localStorage.setItem(k, x)); });
await p.goto("http://127.0.0.1:" + s.address().port + "/index.html"); await p.waitForTimeout(1500);
const one = await p.evaluate(async () => {
  const P = typeof afTrustKnown === "function" ? { known: afTrustKnown, why: afLeaguePausedWhy, over: afHoldOver, load: loadLeagueTrust, held: "__afHeld", ready: afTrustReady } : typeof bzTrustKnown === "function" ? { known: bzTrustKnown, why: bzLeaguePausedWhy, over: bzHoldOver, load: loadLeagueTrust, held: "__bzHeld", ready: bzTrustReady } : { known: tnTrustKnown, why: tnLeaguePausedWhy, over: tnHoldOver, load: tnLoadLeagueTrust, held: "__tnHeld", ready: tnTrustReady };
  window.__P = P; window.__came = 0; window.__runs = 0; document.addEventListener("league-trust", () => window.__came++); const t = Date.now(), r = await P.ready(300);
  return { known: P.known(), why: String(P.why("some league")), ready: r, took: Date.now() - t };
});
ok("no records: not known, every league is held", one.known === false && /NOT LOADED/.test(one.why), one); ok("a prediction waits a moment for them, not for ever", one.ready === false && one.took < 3000, one);
const two = await p.evaluate(async () => { const a = window.__P.load(true), b = window.__P.load(true); const same = a === b; await a; return { same, over: window.__P.over("LEAGUE TRUST NOT LOADED YET: x", "some league") }; });
ok("two at once ask once", two.same); ok("still held while they are missing", two.over === false, two);
answer = true; const before = asked;
const three = await p.evaluate(async () => {
  const P = window.__P, own = window.runEngine; let runs = 0; const f = { made: "up" }; const old = AppState.fixture; AppState.fixture = f; window[P.held] = { f, lg: "some league", why: "LEAGUE TRUST NOT LOADED YET: x" };
  const real = runEngine; try { runEngine = () => { runs++; }; } catch (_e) {} await P.load(true); await new Promise((r) => setTimeout(r, 50)); try { runEngine = real; } catch (_e) {} AppState.fixture = old;
  return { known: P.known(), came: window.__came, runs, left: window[P.held], why: P.why("some league") || "", paused: String(P.why("x") || ""), over: P.over("LEAGUE TRUST NOT LOADED YET: x", "some league"), still: P.over("LEAGUE PAUSED by the learner", "x") };
});
ok("the records are there: known, told to the page, asked once", three.known && three.came === 1 && asked === before + 1, [three, asked, before]); ok("a league that is not paused plays", !three.why, three); ok("a paused league stays NO PLAY", /PAUSED/.test(three.paused) && three.still === false, three);
ok("the match on the screen that was held is predicted again, once", three.runs === 1 && !three.left && three.over === true, three); ok("no error on the page", !errs.length, errs.slice(0, 3));
await b.close(); s.close(); console.log("league hold: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
