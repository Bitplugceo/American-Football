/* Windows and buttons of the page: one booking at a time, a refresh that fails says so, every window keeps its place, both days can be tapped, CUSTOM has room. Made-up data, nothing leaves the
   page. The same text in all five engines. */
import { createRequire } from "node:module"; import fs from "node:fs"; const { chromium } = createRequire(import.meta.url)("playwright");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x))); } };
const file = new URL("../index.html", import.meta.url), browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 393, height: 800 }, hasTouch: true, isMobile: true }), said = [];
page.on("dialog", (d) => { said.push(d.message()); d.accept().catch(() => {}); });
await page.route("**/*", (r) => { const u = r.request().url(); if (u.startsWith("file:")) return r.continue(); return u.includes("/lock/v1/") ? r.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" }, contentType: "application/json", body: '{"ok":true,"configured":false,"locked":false}' }) : r.abort(); });
await page.goto(file.href); await page.waitForFunction(() => window.__v4Fullscreen && (window.BBAutoParlay || window.TTAutoParlay || window.IHAutoParlay)); await page.waitForTimeout(1500); await page.evaluate(() => { const o = document.getElementById("engineLockOverlay"); if (o) o.remove(); window.__v4Fullscreen.check(); });
let r = await page.evaluate(async () => {
  const P = window.IHAutoParlay || window.TTAutoParlay || window.BBAutoParlay, T = P._book || P._t || {}, book = T.bookSlip, a = document.createElement("div"), b = document.createElement("div"), c = document.createElement("div");
  if (!book) return { none: Object.keys(P).join() }; const one = book([], null, a), two = book([], null, b); await two; const during = b.textContent; await one; await book([], null, c); return { first: a.textContent, during, after: c.textContent };
});
ok("a second tap while a booking runs books nothing", /still running/.test(r.during || "") && !/still running/.test(r.first), r); ok("after it the next slip can be booked", r.after === r.first && !!r.after, r);
/* a window over a window: closing it brings back the place in the one below */
r = await page.evaluate(async () => {
  const wait = (ms) => new Promise((x) => setTimeout(x, ms)), mk = (id, z, h) => { const d = document.createElement("div"); d.id = id; d.className = "modal-overlay"; d.style.cssText = "position:fixed;inset:0;z-index:" + z + ";background:#fff;overflow:auto;display:block"; d.innerHTML = '<div style="height:' + h + 'px">x</div>'; return d; };
  const F = window.__v4Fullscreen, low = mk("tLow", 90000, 4000), top = mk("tTop", 90001, 3000); document.body.appendChild(low); F.check(); await wait(300); const n1 = F.stack().length; window.scrollTo(0, 700); await wait(100); const at = window.scrollY;
  document.body.appendChild(top); F.check(); await wait(300); const n2 = F.stack().length, fresh = window.scrollY; top.remove(); F.check(); await wait(300); const back = window.scrollY; low.remove(); F.check(); return { n1, n2, at, fresh, back };
});
ok("the test windows are seen", r.n1 >= 1 && r.n2 === r.n1 + 1 && r.at > 600, r); ok("a new window starts at the top", r.fresh === 0, r); ok("closing it brings back the place in the window below", r.back === r.at, r);
/* the day menu of Auto Parlay: the middle of each button is the button itself */
r = await page.evaluate(async () => {
  const wait = (ms) => new Promise((x) => setTimeout(x, ms)), P = window.IHAutoParlay || window.TTAutoParlay || window.BBAutoParlay; P.open(); await wait(700); const m = document.getElementById("apDayMenu"); m.classList.add("open"); window.__v4Fullscreen.check(); await wait(300);
  return [...m.querySelectorAll("button")].map((b) => { const q = b.getBoundingClientRect(), e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return [b.textContent.trim().slice(0, 20), !!e && (e === b || b.contains(e)), e && (e.id || e.className)]; });
});
ok("Today and Tomorrow can be tapped", r.length >= 2 && r.every((x) => x[1]), r);
/* without a connection the refresh button stays on the page and says so */
r = await page.evaluate(async () => { window.__stay = 1; const b = [...document.querySelectorAll("button")].find((x) => /fab/i.test(x.id + x.className) && /refresh|new/i.test((x.title || "") + (x.getAttribute("aria-label") || "") + x.id)); if (!b) return "no button"; const f = window.fetch; window.fetch = () => Promise.reject(new Error("offline")); b.focus(); b.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await new Promise((x) => setTimeout(x, 1200)); window.fetch = f; return { stay: window.__stay, on: !b.disabled }; }).catch((e) => String(e).slice(0, 120));
ok("without a connection nothing is loaded anew", r && r.stay === 1 && r.on === true, r); ok("and that is said", said.some((t) => /No connection/.test(t)), said);
const src = fs.readFileSync(file, "utf8"), at = src.match(/tracker-custom-settle-btn\\?"[^>]*style=\\?"[^>"]*/g) || []; ok("CUSTOM stands apart from the button above it", at.length > 0 && at.every((x) => /margin-top:8px; padding:8px 6px/.test(x)), at);
/* every class in the styles is used outside them too: as a word, or put together from a piece that ends in - or _. Some names come from the server or from the state of a row */
{ const tag = /<style[^>]*>([\s\S]*?)<\/style>/g, css = [...src.matchAll(tag)].map((m) => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{[^{}]*\}/g, "{}"), rest = src.replace(tag, ""), words = new Set(rest.match(/[A-Za-z_][\w-]*/g)), pieces = [...new Set([...rest.matchAll(/([A-Za-z_][\w-]*[-_])(?=["'`]|\$\{|\\")/g)].map((m) => m[1]))].filter((x) => x.length > 2);
  const given = new Set("ARMED GATHERING MED OFF PROMISING candidate watching neutral soft danger particle force-light".split(" ")), dead = [...new Set([...css.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]))].filter((x) => !words.has(x) && !given.has(x) && !pieces.some((q) => x.startsWith(q))); ok("no style that nothing uses", !dead.length, dead); }
await browser.close(); console.log("windows and buttons: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
