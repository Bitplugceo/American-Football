import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
// LOCKED #273 LOCKED NOTE #273 refresh on open
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw-app.js", import.meta.url), "utf8");
const block = html.match(/\/\* REFRESH-ON-OPEN START \*\/([\s\S]*?)\/\* REFRESH-ON-OPEN END \*\//)[1];

function run({ standalone = true, changed = true, typing = false, newWorker = false } = {}) {
  const listeners = {}, docListeners = {};
  let reloads = 0, checks = 0, timers = [];
  const swListeners = {};
  const ctl = { postMessage(msg) {
    if (msg.type === "APP_REFRESH") { checks++; setImmediate(() => (swListeners.message || []).forEach(f => f({ data: { type: "APP_REFRESHED", ok: true, changed } }))); }
  }};
  const sandbox = {
    console, Promise, Date, Number, String, setImmediate,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    sessionStorage: { _v: {}, getItem(k) { return this._v[k] ?? null; }, setItem(k, v) { this._v[k] = v; } },
    document: {
      visibilityState: "visible",
      made: [], body: { appendChild(x) { sandbox.document.made.push(x); } }, createElement: () => ({ style: {} }), getElementById: (id) => sandbox.document.made.find((x) => x.id === id) || null,
      activeElement: typing ? { tagName: "INPUT" } : { tagName: "BODY" },
      addEventListener: (t, f) => { (docListeners[t] ||= []).push(f); },
      dispatchEvent: () => true,
    },
    navigator: {},
  };
  sandbox.window = sandbox;
  sandbox.window.matchMedia = q => ({ matches: standalone && q.includes("standalone") });
  sandbox.window.navigator = { standalone, serviceWorker: {
    controller: ctl,
    addEventListener: (t, f) => { (swListeners[t] ||= []).push(f); },
    removeEventListener: () => {},
    getRegistration: async () => ({ update: async () => {}, waiting: newWorker ? { postMessage() {} } : null }),
  }};
  sandbox.navigator = sandbox.window.navigator;
  sandbox.window.location = { reload: () => { reloads++; } };
  sandbox.window.addEventListener = (t, f) => { (listeners[t] ||= []).push(f); };
  sandbox.window.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } };
  vm.createContext(sandbox);
  vm.runInContext(block, sandbox);
  return { sandbox, listeners, docListeners, timers, get reloads() { return reloads; }, get checks() { return checks; } };
}
const tick = () => new Promise(r => setImmediate(r));

test("standalone home-screen app detects itself and reloads once on a new version", async () => {
  const r = run({ standalone: true, changed: true });
  assert.equal(r.sandbox.window.__refreshOnOpen.standalone, true);
  await r.sandbox.window.__refreshOnOpen.check("open");
  await tick();
  assert.equal(r.checks, 1);
  assert.equal(r.reloads, 1);
});

test("no new version means no reload", async () => {
  const r = run({ changed: false });
  await r.sandbox.window.__refreshOnOpen.check("open");
  await tick();
  assert.equal(r.reloads, 0);
});

test("never reloads while typing", async () => {
  const r = run({ changed: true, typing: true });
  await r.sandbox.window.__refreshOnOpen.check("open");
  await tick();
  assert.equal(r.reloads, 0);
});

test("foreground after a minute away checks again; a short switch does not", async () => {
  const r = run({ changed: false });
  const vis = r.docListeners.visibilitychange[0];
  r.sandbox.document.visibilityState = "hidden"; vis();
  r.sandbox.document.visibilityState = "visible"; vis();
  await tick();
  assert.equal(r.checks, 0);
  const realNow = Date.now;
  let now = realNow();
  r.sandbox.Date = class extends Date { static now() { return now; } };
  r.sandbox.document.visibilityState = "hidden"; vis();
  now += 61000;
  r.sandbox.document.visibilityState = "visible"; vis();
  await tick(); await tick();
  assert.equal(r.checks, 1);
});

test("pageshow from the back-forward cache checks", async () => {
  const r = run({ changed: false });
  r.listeners.pageshow[0]({ persisted: true });
  await tick(); await tick();
  assert.equal(r.checks, 1);
});

test("service worker reports whether the copy changed and tells open pages", () => {
  assert.match(sw, /APP_REFRESHED", ok: ok, changed: changed/);
  assert.match(sw, /APP_UPDATED/);
});

/* LOCKED #275 LOCKED NOTE #275: the page never loads itself again under the owner's hands */
test("a chosen league stays: a new version waits behind a button, and comes after ten quiet minutes", async () => {
  const r = run({ changed: true }); let now = Date.now(); r.sandbox.Date = class extends Date { static now() { return now; } };
  r.docListeners.change[0]({ target: {} });
  await r.sandbox.window.__refreshOnOpen.check("open"); await tick();
  assert.equal(r.reloads, 0);
  assert.equal(r.sandbox.document.made.length, 1); assert.equal(r.sandbox.document.made[0].id, "tbcUpdateBtn");
  await r.sandbox.window.__refreshOnOpen.reloadOnce(); assert.equal(r.sandbox.document.made.length, 1);
  const vis = r.docListeners.visibilitychange[0], away = async (ms) => { r.sandbox.document.visibilityState = "hidden"; vis(); now += ms; r.sandbox.document.visibilityState = "visible"; vis(); await tick(); await tick(); };
  await away(5 * 60000); assert.equal(r.reloads, 0);
  await away(6 * 60000); assert.equal(r.reloads, 1);
});
test("the button loads the new version at once", async () => {
  const r = run({ changed: true }); r.docListeners.click[0]({ target: {} }); await r.sandbox.window.__refreshOnOpen.check("open"); await tick();
  r.sandbox.document.made[0].onclick(); assert.equal(r.reloads, 1);
});
test("a run or a save that is busy is never cut off", async () => {
  for (const k of ["__engineRunInProgress", "g_manualSettleInFlight", "g_trackerSaveInFlight"]) {
    const r = run({ changed: true }); r.sandbox[k] = true; await r.sandbox.window.__refreshOnOpen.check("open"); await tick(); assert.equal(r.reloads, 0, k);
  }
});
test("a tap in the PIN card or a change made by the page itself holds nothing", async () => {
  const r = run({ changed: true }); r.docListeners.input[0]({ target: { closest: (q) => /engineLockOverlay/.test(q) ? {} : null } }); r.docListeners.change[0]({ isTrusted: false, target: {} });
  await r.sandbox.window.__refreshOnOpen.check("open"); await tick(); assert.equal(r.reloads, 1);
});
test("another background program with the same page is no reason to load again", async () => {
  const r = run({ changed: false, newWorker: true }); await r.sandbox.window.__refreshOnOpen.check("open"); await tick(); assert.equal(r.reloads, 0);
});

/* LOCKED #277 LOCKED NOTE #277: the refresh button says it when the newest version did not come */
const fab = "function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }\n" + html.slice(html.indexOf("  async function refreshToNewest"), html.indexOf("  function install()", html.indexOf("async function refreshToNewest")));
async function press({ answer, page }) {
  const said = []; let reloads = 0; const on = []; const sw = { controller: answer === undefined ? null : { postMessage() { if (answer) setImmediate(() => on.slice().forEach((f) => f({ data: Object.assign({ type: "APP_REFRESHED" }, answer) }))); } }, addEventListener: (_t, f) => on.push(f), removeEventListener() {}, getRegistration: async () => null };
  const box = { Promise, navigator: { serviceWorker: sw }, location: { pathname: "/", reload() { reloads++; } }, setTimeout: (f) => setTimeout(f, 40), fetch: page || (async () => { throw new Error("x"); }), alert: (m) => said.push(m), console };
  vm.createContext(box); vm.runInContext(fab + "\nthis.go = refreshToNewest;", box); const btn = { classList: { add() {}, remove() {} } }; await box.go(btn); return { reloads, said: said.join(), stuck: btn.disabled };
}
test("the refresh button: loads again only when the newest version is really there", async () => {
  let r = await press({ answer: { ok: true } }); assert.deepEqual([r.reloads, r.said], [1, ""]);
  r = await press({ page: async () => ({ ok: true }) }); assert.deepEqual([r.reloads, r.said], [1, ""]);
  for (const [n, o] of [["the app file says no", { answer: { ok: false } }], ["the app file never answers", { answer: null }], ["an error page", { page: async () => ({ ok: false, status: 404 }) }], ["no connection", {}], ["never an answer", { page: () => new Promise(() => {}) }]]) {
    r = await press(o); assert.equal(r.reloads, 0, n); assert.match(r.said, /^No connection/, n); assert.equal(r.stuck, false, n);
  }
  r = await press({ answer: { ok: false, full: true } }); assert.equal(r.reloads, 0); assert.match(r.said, /^The phone is full/);
});
