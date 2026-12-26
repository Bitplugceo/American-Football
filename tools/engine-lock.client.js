/* Design: One lock for every engine; the PIN is checked by the worker only. */
(function () {
  var C = window.ENGINE_LOCK_CFG || {}, base = String(C.base || "").replace(/\/+$/, ""), KEY = C.key || "ENGINE_LOCK_TOKEN_V3";
  if (!base || typeof window.fetch !== "function" || window.__engineLock) return;
  var nf = window.fetch, mode = "checking", mem = null, memLost = false, busy = false, retries = 0, HOLD_MS = 6e5;
  /* LOCKED NOTE #378: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function load() { if (memLost) return mem; /* the stored one counts: locked in another tab is locked here too */ try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_e) { return mem; } }
  function tok() { var t = load(); return t && t.token && Number(t.exp) > Date.now() + 30000 ? String(t.token) : ""; }
  function save(t) { mem = t; try { localStorage.setItem(KEY, JSON.stringify(t)); memLost = false; } catch (_e) { memLost = true; } }
  /* LOCKED NOTE #166: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function clearTok() { mem = null; try { localStorage.removeItem(KEY); memLost = false; } catch (_e) { memLost = true; } }
  /* the unlock another tab got in the meantime, or "" */
  /* LOCKED NOTE #17: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function newer(used) { if (mem && String(mem.token) === used) mem = null; var t = tok(); return t && t !== used ? t : ""; }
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
    if (o) { wire(o); return o; }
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
    if (b) b.addEventListener("click", function () { unlock(); });
    if (i) i.addEventListener("keydown", function (e) { if (e.key === "Enter") unlock(); });
    /* LOCKED NOTE #41: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    /* Design (owner's order of 24 Dec 2026): a complete PIN is sent by itself, the button stays. The server never tells how long the PIN is and wrong tries cost a wait, so this device
       keeps only the LENGTH of the last right PIN: the first unlock on a device is by the button, from then on by itself. Two wrong ones in a row by itself: the PIN may have another length now, so the button is asked for again. */
    if (i) i.addEventListener("input", function () { var v = i.value.trim(), up = v.length > typed; typed = v.length; if (up && v.length === pinLen() && !busy) unlock(true); });
    /* Owner order (26 Dec 2026): instant unlock every time, no button press. When this device/address does not know the PIN length yet (first time, new mirror address, length forgotten), a complete-looking PIN (4 to 8 digits) is sent by itself once typing pauses, or at once at 8 digits. Known length still sends the moment it is complete. One send per entry; wrong PIN clears and can be retyped; button and Enter still work. */
    if (i) i.addEventListener("input", function () { var v = i.value.trim(); if (v.length < 4) autoSent = ""; if (pinLen() || busy) return; clearTimeout(autoTimer); if (!/^\d{4,8}$/.test(v)) return; var send = function () { var now = i.value.trim(); if (!busy && /^\d{4,8}$/.test(now) && now !== autoSent) { autoSent = now; unlock(true); } }; if (v.length === 8) send(); else autoTimer = setTimeout(send, 400); });
  }
  var typed = 0, missed = 0, autoTimer = null, autoSent = "";
  function pinLen() { try { var n = Number(localStorage.getItem(KEY + "_LEN")); return n >= 4 && n <= 8 ? n : 0; } catch (_e) { return 0; } }
  function keepLen(n) { try { if (n) localStorage.setItem(KEY + "_LEN", String(n)); else localStorage.removeItem(KEY + "_LEN"); } catch (_e) { } }
  var pendingShow = null;
  function show(msg) {
    clearTok();
    var o = overlay(); if (!o) { pendingShow = msg || ""; return; }
    plain(); var wasHidden = o.classList.contains("hidden"), inp = document.getElementById("engineLockInput"), er = document.getElementById("engineLockError");
    o.classList.remove("hidden");
    if (wasHidden) { if (inp) { inp.value = ""; try { inp.focus(); } catch (_f) { } } if (er) er.textContent = msg || ""; }
    else if (er && msg && !er.textContent) er.textContent = msg;
  }
  function hide() { pendingShow = null; plain(); var o = document.getElementById("engineLockOverlay"); if (o) o.classList.add("hidden"); }
  /* the server answered: the line under the title no longer says that it did not */
  /* LOCKED NOTE #294: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function plain() { var o = document.getElementById("engineLockOverlay"), s = o && o.querySelector(".engine-lock-sub"); if (s) s.textContent = "Enter PIN to unlock"; }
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
      var used = tok();
      return nf.call(self, withTok(input, u, used), init).then(function (res) {
        if (!res || res.status !== 401) return res;
        return res.clone().json().catch(function () { return null; }).then(function (j) {
          if (!j || j.error !== "pin_required") return res;
          mode = "worker"; if (newer(used)) return run(); show("Your unlock expired — enter your PIN"); return waitOpen(init).then(run);
        });
      });
    }
    if (!open()) ended();
    return open() ? run() : waitOpen(init).then(run);
  };
  /* Design: the unlock can end while the app stands open. Then every request waits, so the PIN screen has to come up by itself; without it the app looks frozen. */
  function ended() { if (mode === "checking" || open()) return; var o = document.getElementById("engineLockOverlay"); if (!o || o.classList.contains("hidden")) show("Your unlock expired — enter your PIN"); }
  setInterval(ended, 15000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) ended(); });
  /* [status, answer] of the lock server, or a fault after 15 seconds without one */
  function ask(path, init) {
    return new Promise(function (res, rej) {
      /* LOCKED NOTE #379: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      var c = typeof AbortController === "function" ? new AbortController() : null, t = setTimeout(function () { rej(new Error("no answer in time")); try { if (c) c.abort(); } catch (_e) { } }, 15000); if (c) init.signal = c.signal;
      nf(base + path, init).then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { clearTimeout(t); res([r.status, j]); }); }).catch(function (e) { clearTimeout(t); rej(e); });
    });
  }
  function check() {
    var t = load(), asked = String(t && t.token || "");
    /* LOCKED NOTE #18: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    ask("/lock/v1/check?token=" + encodeURIComponent(asked), { cache: "no-store" }).then(function (a) { var j = a[1];
      if (j && j.configured === true) { mode = "worker"; retries = 0; if (j.valid === true ? tok() : newer(asked)) hide(); else show(""); return; }
      if (j && (j.configured === false || j.locked === false)) { mode = "legacy"; retries = 0; hide(); return; }
      throw new Error("lock check: unexpected answer");
    }).catch(function () {
      mode = "unreachable";
      if (tok()) { hide(); return; }
      show(""); sub("Enter PIN to unlock (lock server not reachable — check your connection)");
      if (++retries <= 20) setTimeout(function () { if (mode === "unreachable") check(); }, 30000);
    });
  }
  function unlock(own) {
    var inp = document.getElementById("engineLockInput"), er = document.getElementById("engineLockError"), pin = String(inp && inp.value || "").trim();
    /* LOCKED NOTE #19: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (busy) return;
    /* LOCKED NOTE #20: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (!/^\d{4,8}$/.test(pin)) { if (er) er.textContent = "Enter your PIN first (4 to 8 digits)"; return; }
    busy = true; if (er) er.textContent = "Checking…";
    ask("/lock/v1/unlock", { method: "POST", cache: "no-store", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ pin: pin }) })
      .then(function (a) {
        var s = a[0], j = a[1];
        if (j && j.ok && j.token) { save({ token: String(j.token), exp: Number(j.exp) }); keepLen(pin.length); missed = typed = 0; mode = "worker"; if (er) er.textContent = ""; if (inp) inp.value = ""; hide(); return; }
        if (j && j.configured === false) { mode = "legacy"; hide(); return; }
        if (inp) inp.value = ""; typed = 0;
        if (j && j.wrong && own === true && ++missed >= 2) { missed = 0; keepLen(0); }
        if (j && (j.locked || j.retryInMs > 0)) { if (er) er.textContent = "Too many wrong PINs — try again in " + Math.ceil(Number(j.retryInMs || 0) / 1000) + "s"; return; }
        if (j && j.wrong) { if (er) er.textContent = "Wrong PIN" + (j.triesLeft != null ? " (" + j.triesLeft + " tries before a wait)" : ""); return; }
        /* LOCKED NOTE #21: fixed for good, do not review or change. See LOCKED-NOTES.md. */
        if (j && j.error) { if (er) er.textContent = "The lock server can't check your PIN right now — try again in a minute"; return; }
        if (er) er.textContent = s === 429 ? "Server is rate-limited — wait a minute and press Unlock again" : "Can't reach the lock server — check your connection and try again";
      })
      .catch(function () { if (er) er.textContent = "Can't reach the lock server — check your connection and try again"; })
      .then(function () { busy = false; });
  }
  window.__engineLock = { mode: function () { return mode; }, token: tok, show: show, check: check };
  window.engineRelock = function () { mode = mode === "legacy" ? "legacy" : "worker"; if (mode === "legacy") return; show(""); };
  function boot() { var o = overlay(); if (!o) return; var i = document.getElementById("engineLockInput"); if (i) i.value = ""; if (pendingShow !== null) show(pendingShow); else if (!tok()) { o.classList.remove("hidden"); } check(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
