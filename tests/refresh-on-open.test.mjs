import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
// LOCKED #273 LOCKED NOTE #273 refresh on open
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw-app.js", import.meta.url), "utf8");
const block = html.match(/\/\* REFRESH-ON-OPEN START \*\/([\s\S]*?)\/\* REFRESH-ON-OPEN END \*\//)[1];

function run({ standalone = true, changed = true, typing = false } = {}) {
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
    getRegistration: async () => ({ update: async () => {}, waiting: null }),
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
