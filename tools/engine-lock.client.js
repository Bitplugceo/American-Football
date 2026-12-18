/* [ENGINE-LOCK-V3-CLIENT] 18 Dec 2026 (owner order: "all the locked must use cloudflare too"; one lock for every engine).
   The basketball lock screen and rules: the PIN is checked by the Worker only (it is not in this public page), one
   unlock lasts 12 hours on this device, and the Worker refuses its data without the token.
   - Requests to the Worker carry the token as lk= (no preflight, so no extra Cloudflare request).
   - While the lock screen is up, requests to the Worker WAIT for the unlock (up to 10 min or their own timeout), so
     unlocking never reloads the page; a "PIN required" reply that arrives while you type never clears the box.
   - A Worker without a PIN secret has no lock (the page opens as before).
   Config before this script: window.ENGINE_LOCK_CFG = { base: "<worker url>", key: "<storage key>", title: "<name>" }.
   window.engineRelock() locks now (header button). */
(function () {
  var C = window.ENGINE_LOCK_CFG || {}, base = String(C.base || "").replace(/\/+$/, ""), KEY = C.key || "ENGINE_LOCK_TOKEN_V3";
  if (!base || typeof window.fetch !== "function" || window.__engineLock) return;
  var nf = window.fetch, mode = "checking", mem = null, retries = 0, HOLD_MS = 6e5;
  function load() { if (mem) return mem; try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_e) { return null; } }
  function tok() { var t = load(); return t && t.token && Number(t.exp) > Date.now() + 30000 ? String(t.token) : ""; }
  function save(t) { mem = t; try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (_e) { /* memory copy still works */ } }
  function clearTok() { mem = null; try { localStorage.removeItem(KEY); } catch (_e) { /* nothing stored */ } }
  function open() { return mode === "legacy" || !!tok(); }
  var CSS = "#engineLockOverlay{position:fixed;inset:0;z-index:2147483646;background:#0c0c0e;display:flex;align-items:center;justify-content:center;padding:24px;padding-top:max(24px,env(safe-area-inset-top));padding-bottom:max(24px,env(safe-area-inset-bottom));box-sizing:border-box}"
    + "#engineLockOverlay.hidden{display:none!important}"
    + "body:has(#engineLockOverlay:not(.hidden))>*:not(#engineLockOverlay){visibility:hidden}"
    + ".engine-lock-card{width:100%;max-width:300px;background:#17171a;border:1px solid #2b2b30;border-radius:14px;padding:28px 22px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}"
    + ".engine-lock-title{color:#fff;font-size:16px;font-weight:900;letter-spacing:.5px;margin:0 0 6px}"
    + ".engine-lock-sub{color:#9aa0a8;font-size:12px;margin:0 0 18px}"
    + ".engine-lock-input{width:100%;font-size:22px;letter-spacing:8px;text-align:center;padding:12px 10px;border-radius:8px;border:1px solid #3a3a40;background:#0c0c0e;color:#fff;margin-bottom:12px;box-sizing:border-box}"
    + ".engine-lock-btn{width:100%;padding:12px;border-radius:8px;border:none;background:#c91920;color:#fff;font-weight:800;font-size:14px;cursor:pointer}"
    + ".engine-lock-error{color:#ff5c61;font-size:12px;font-weight:700;min-height:16px;margin-top:10px}";
  function overlay() {
    var o = document.getElementById("engineLockOverlay");
    if (o) { wire(o); return o; } /* a lock screen already in the page: use it, with this lock's buttons */
    if (!document.body) return null;
    if (!document.getElementById("engineLockCss")) { var st = document.createElement("style"); st.id = "engineLockCss"; st.textContent = CSS; (document.head || document.body).appendChild(st); }
    o = document.createElement("div"); o.id = "engineLockOverlay"; o.className = "hidden";
    o.innerHTML = '<div class="engine-lock-card"><div class="engine-lock-title"></div><div class="engine-lock-sub">Enter PIN to unlock</div>'
      + '<div class="engine-lock-sub" style="font-size:10px;opacity:.7;margin-top:6px;">Checked by the server: without your PIN the engine\'s data and feeds stay closed. One unlock lasts 12 hours on this device.</div>'
      + '<input type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="8" id="engineLockInput" class="engine-lock-input" placeholder="••••" aria-label="Engine PIN">'
      + '<button type="button" class="engine-lock-btn" id="engineLockBtn">Unlock</button><div class="engine-lock-error" id="engineLockError"></div></div>';
    o.querySelector(".engine-lock-title").textContent = "🔒 " + (C.title || "TheBetCeo") + " ⚡";
    document.body.appendChild(o); wire(o);
    return o;
  }
  function wire(o) {
    if (o.__engineLockWired) return; o.__engineLockWired = true;
    var b = o.querySelector("#engineLockBtn"), i = o.querySelector("#engineLockInput");
    if (b) b.addEventListener("click", unlock);
    if (i) i.addEventListener("keydown", function (e) { if (e.key === "Enter") unlock(); });
  }
  var pendingShow = null;
  function show(msg) {
    clearTok();
    var o = overlay(); if (!o) { pendingShow = msg || ""; return; }
    var wasHidden = o.classList.contains("hidden"), inp = document.getElementById("engineLockInput"), er = document.getElementById("engineLockError");
    o.classList.remove("hidden");
    if (wasHidden) { if (inp) { inp.value = ""; try { inp.focus(); } catch (_f) { /* no focus on some phones */ } } if (er) er.textContent = msg || ""; }
    else if (er && msg && !er.textContent) er.textContent = msg; /* already up: never clear what is being typed */
  }
  function hide() { pendingShow = null; var o = document.getElementById("engineLockOverlay"); if (o) o.classList.add("hidden"); }
  function sub(t) { var o = overlay(); var s = o && o.querySelector(".engine-lock-sub"); if (s) s.textContent = t; }
  function waitOpen(init) {
    return new Promise(function (res, rej) {
      var t0 = Date.now(), sig = init && init.signal;
      (function poll() {
        if (sig && sig.aborted) { var e; try { e = new DOMException("The operation was aborted.", "AbortError"); } catch (_d) { e = new Error("aborted"); e.name = "AbortError"; } return rej(e); }
        if (open()) return res();
        if (Date.now() - t0 > HOLD_MS) return rej(new TypeError("Failed to fetch (engine locked: enter your PIN)"));
        setTimeout(poll, 400);
      })();
    });
  }
  function workerUrl(input) { var u = ""; try { u = typeof input === "string" ? input : input && input.url ? String(input.url) : String(input || ""); } catch (_e) { u = ""; } return u.indexOf(base + "/") === 0 && u.indexOf(base + "/lock/v1/") !== 0 ? u : ""; }
  function withTok(input, u, t) {
    var h = u.indexOf("#"), core = h >= 0 ? u.slice(0, h) : u, frag = h >= 0 ? u.slice(h) : "";
    var u2 = core + (core.indexOf("?") >= 0 ? "&" : "?") + "lk=" + encodeURIComponent(t) + frag;
    return typeof input === "string" || !input || !input.url ? u2 : new Request(u2, input);
  }
  window.fetch = function (input, init) {
    var u = workerUrl(input); if (!u) return nf.apply(this, arguments);
    var self = this;
    function run() {
      if (mode === "legacy") return nf.call(self, input, init);
      return nf.call(self, withTok(input, u, tok()), init).then(function (res) {
        if (!res || res.status !== 401) return res;
        return res.clone().json().catch(function () { return null; }).then(function (j) {
          if (!j || j.error !== "pin_required") return res;
          mode = "worker"; show("Your unlock expired — enter your PIN"); return waitOpen(init).then(run);
        });
      });
    }
    return open() ? run() : waitOpen(init).then(run);
  };
  function check() {
    var t = load();
    nf(base + "/lock/v1/check?token=" + encodeURIComponent(t && t.token || ""), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.configured === true) { mode = "worker"; retries = 0; if (j.valid === true) hide(); else show(""); return; }
      if (j && (j.configured === false || j.locked === false)) { mode = "legacy"; retries = 0; hide(); return; }
      throw new Error("lock check: unexpected answer");
    }).catch(function () {
      mode = "unreachable";
      if (tok()) { hide(); return; }
      show(""); sub("Enter PIN to unlock (lock server not reachable — check your connection)");
      if (++retries <= 20) setTimeout(function () { if (mode === "unreachable") check(); }, 30000);
    });
  }
  function unlock() {
    var inp = document.getElementById("engineLockInput"), er = document.getElementById("engineLockError"), pin = String(inp && inp.value || "").trim();
    if (!pin) return; if (er) er.textContent = "Checking…";
    nf(base + "/lock/v1/unlock", { method: "POST", cache: "no-store", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ pin: pin }) /* text/plain: no CORS preflight, one request */ })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return [r.status, j]; }); })
      .then(function (a) {
        var s = a[0], j = a[1];
        if (j && j.ok && j.token) { save({ token: String(j.token), exp: Number(j.exp) }); mode = "worker"; if (er) er.textContent = ""; if (inp) inp.value = ""; hide(); return; }
        if (j && j.configured === false) { mode = "legacy"; hide(); return; }
        if (inp) inp.value = "";
        if (j && (j.locked || j.retryInMs > 0)) { if (er) er.textContent = "Too many wrong PINs — try again in " + Math.ceil(Number(j.retryInMs || 0) / 1000) + "s"; return; }
        if (j && j.wrong) { if (er) er.textContent = "Wrong PIN" + (j.triesLeft != null ? " (" + j.triesLeft + " tries before a wait)" : ""); return; }
        if (er) er.textContent = s === 429 ? "Server is rate-limited — wait a minute and press Unlock again" : "Can't reach the lock server — check your connection and try again";
      })
      .catch(function () { if (er) er.textContent = "Can't reach the lock server — check your connection and try again"; });
  }
  window.__engineLock = { mode: function () { return mode; }, token: tok, show: show, check: check };
  window.engineRelock = function () { mode = mode === "legacy" ? "legacy" : "worker"; if (mode === "legacy") return; show(""); };
  /* iOS Safari puts typed values back after a reload: always start with an empty PIN box */
  function boot() { var o = overlay(); if (!o) return; var i = document.getElementById("engineLockInput"); if (i) i.value = ""; if (pendingShow !== null) show(pendingShow); else if (!tok()) { o.classList.remove("hidden"); } check(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
