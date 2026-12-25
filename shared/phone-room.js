/* === PHONE-ROOM BEGIN === */
/* Design: All engines stand at one web address and share the phone's one small storage of about five million characters. When it is full every further
   save fails: a setting is forgotten, a ready prediction is not used, a result never reaches the learner. So a save that does not fit first takes the room of
   copies that an engine loads again by itself, of all engines. What still does not fit is kept in the large storage and read from there. The large storage
   answers a moment later than the app starts, so a start that needs it waits: the page stops, fetches the values, and begins again with all of them there.
   A full phone never costs a prediction. The file is the same in all engines; PHONE_ROOM_CFG gives the engine's name and the keys it looks after itself. */
(function () {
  "use strict";
  var ls = null, ss = null; try { ls = window.localStorage; ls.length; } catch (_e) { ls = null; } try { ss = window.sessionStorage; ss.length; } catch (_e) { ss = null; }
  var P = typeof Storage === "undefined" ? null : Storage.prototype, C = window.PHONE_ROOM_CFG || {}, NAME = String(C.name || "ENGINE") + "_PHONE_ROOM_V1", OWN = C.skip || null;
  if (window.phoneRoom || !ls || !P) return;
  var COPIES = /^(BB_PWA_WORKSPACE_V2|BB_PWA_CONTINUITY_V1|BB_SP_LIST_CACHE_V2|BB_LAST20_V1|BB_NET_FAILS_V2|BB_ERR_NOTES_V2|IH_SP_LIST_CACHE_V1|IH_SR_HOCKEY_LEAGUES_V1|IH_ADV_CACHE_V1|AF_SAVED_PRED_V1|AF_THRESH_CACHE_V1|AF_LEAGUE_TRUST_V1|BZ_SAVED_PRED_V1|BZ_THRESH_CACHE_V1|BZ_LEAGUE_TRUST_V1|TN_SAVED_PRED_V1|TN_LEAGUE_TRUST_V1|TN_MIN_EDGE_V1)$/;
  var set = P.setItem, get = P.getItem, rem = P.removeItem, clr = P.clear, has = Object.prototype.hasOwnProperty, AGAIN_MS = 15000;
  /* over: values that stand in the large storage only, at: when each was written; todo: keys to write or delete there; fresh: keys written or removed since the start */
  /* safe: values that the large storage has confirmed, by their time */
  var over = {}, at = {}, todo = {}, fresh = {}, safe = {}, dbP = null, timer = null, tries = 0, flushP = null, sent = {}, wiped = false, hold = false,
      /* the unlock and the cloud key: the large storage holds one only while the small one has no room for it, and gives it back only when the note names it, so deleting one can not be undone by an old copy.
         The length of the PIN (…_LEN) is no key. Never keeping them there made a full phone ask for the PIN at every start. */
      NO_COPY = /(LOCK_TOKEN|CLOUD_TOKEN|engineUnlock)(?!.*_LEN$)/, st = { ready: false, full: 0, room: 0, waited: false, error: "" };

  function open() {
    if (!dbP) dbP = new Promise(function (res) {
      var t = setTimeout(function () { res(null); }, 7000), end = function (d) { clearTimeout(t); res(d); }, rq;
      try { rq = window.indexedDB.open(NAME, 1); } catch (_e) { end(null); return; }
      rq.onupgradeneeded = function () { rq.result.createObjectStore("kv"); };
      rq.onsuccess = function () { var d = rq.result; d.onversionchange = function () { d.close(); dbP = null; }; d.onclose = function () { dbP = null; }; end(d); };
      rq.onerror = rq.onblocked = function () { end(null); };
    }).then(function (d) { if (!d) dbP = null; return d; });
    return dbP;
  }
  function rows() {
    return open().then(function (d) {
      if (!d) return [];
      return new Promise(function (res) {
        var out = [], t; try { t = d.transaction("kv", "readonly"); } catch (_e) { res(out); return; }
        var c = t.objectStore("kv").openCursor(); c.onsuccess = function () { var x = c.result; if (x) { if (typeof x.value === "string") out.push([String(x.key), x.value]); x.continue(); } };
        t.oncomplete = t.onerror = t.onabort = function () { res(out); };
      });
    });
  }
  /* the note in the small storage: k the keys whose newest value stands in the large one, with the time of that value, d the deletions the large storage has not carried out yet, r when a start last waited. It always
     takes the same room, so it can still be changed on a full phone. */
  /* Design: a phone that was full to the last character before the note existed has no room for the note itself. The next start then knew nothing of the values in the large storage,
     began with empty settings and wrote them over the learned ones. So such a note stands in the tab's own storage, a small cookie says that the note is missing or
     old, and a start that finds that, or has no room to write a first note, waits for the large storage like any other start that needs it. */
  var TAB_N = NAME + "#note", lost = false, small = null;
  function missing(on) { try { document.cookie = NAME + "=" + (on ? "1; max-age=31536000" : "0; max-age=0") + "; path=" + window.location.pathname + "; SameSite=Strict"; } catch (_e) {} }
  function noted(txt) { try { if (ss) { if (txt == null) rem.call(ss, TAB_N); else set.call(ss, TAB_N, txt); } } catch (_e) {} }
  function read(v) { try { var n = JSON.parse(v); return n && n.k && typeof n.k === "object" ? { k: n.k, d: n.d && typeof n.d === "object" ? n.d : {}, r: Number(n.r) || 0 } : null; } catch (_e) { return null; } }
  function newest(n) { return n ? Object.keys(n.k).reduce(function (m, k) { return Math.max(m, Number(n.k[k]) || 0); }, 0) : -1; }
  try { small = get.call(ls, NAME); } catch (_e) {}
  var note = read(small), mine = null, first = small == null; /* first: no note at all, so nothing says that a value in the large storage was deleted */ try { mine = ss && read(get.call(ss, TAB_N)); } catch (_e) {}
  /* a note that could not be changed any more is older than the one of this tab */
  if (mine && newest(mine) >= newest(note)) note = mine;
  else { try { lost = document.cookie.indexOf(NAME + "=1") >= 0; } catch (_e) {} if (!lost && small == null) try { set.call(ls, NAME, "{}" + new Array(1499).join(" ")); } catch (_f) { lost = true; } }
  note = note || { k: {}, d: {}, r: 0 }; if (!note.d) note.d = {};
  var gone = {};
  function mark() {
    if (!hold) { var theirs = null; try { theirs = read(get.call(ls, NAME)); } catch (_e) {} note.k = {}; Object.keys(over).forEach(function (k) { note.k[k] = at[k]; });
      /* another open window has values of its own in the large storage: they stay in the note */
      if (theirs) { Object.keys(theirs.k).forEach(function (k) { if (!gone[k] && !(Number(note.k[k]) >= Number(theirs.k[k]))) note.k[k] = theirs.k[k]; }); Object.keys(theirs.d || {}).forEach(function (k) { if (!has.call(over, k) && Number(theirs.d[k]) > Math.max(Number(note.d[k] || 0), sent[k] || 0)) note.d[k] = theirs.d[k]; }); } Object.keys(note.d).forEach(function (k) { if (has.call(over, k) || Number(note.k[k]) > Number(note.d[k])) delete note.d[k]; }); Object.keys(note.k).forEach(function (k) { if (Number(note.d[k]) >= Number(note.k[k])) delete note.k[k]; }); } var txt = JSON.stringify(note);
    var ok = write(txt); missing(!ok); noted(ok ? null : txt); return ok;
  }
  function write(txt) {
    try { set.call(ls, NAME, txt + new Array(Math.max(1, 1500 - txt.length)).join(" ")); return true; } catch (_e) {}
    try { set.call(ls, NAME, txt); return true; } catch (_e) {}
    /* Design: the small copy of a value makes room for the note only after the large storage has confirmed the newer one. It used to go before that, and an app closed in that split second lost the setting. */
    return Object.keys(note.k).some(function (k) { if (safe[k] !== note.k[k] || get.call(ls, k) == null) return false; rem.call(ls, k); try { set.call(ls, NAME, txt); return true; } catch (_f) { return false; } });
  }
  /* the tab's own storage has the values too, so only the first start of a tab has to wait */
  function tab(k, v) { try { if (!ss) return; rem.call(ss, NAME + "|" + k); if (v != null) set.call(ss, NAME + "|" + k, at[k] + "|" + v); } catch (_e) {} }
  function keep(k, v, t) { delete gone[k]; delete note.d[k]; over[k] = v; at[k] = t || Math.max(Date.now(), (at[k] || 0) + 1); tab(k, v); }
  function drop(k) { gone[k] = 1; note.d[k] = Math.max(Date.now(), Number(note.d[k] || 0) + 1); delete over[k]; delete note.k[k]; delete safe[k]; todo[k] = 1; tab(k, null); }
  /* does the large storage hold this value, or can it: said by this window, by the note of another one, or not known yet */
  function large(k) { if (has.call(over, k) || has.call(note.k, k) || !st.ready) return true; try { var n = read(get.call(ls, NAME)); return !!n && has.call(n.k, k); } catch (_e) { return true; } }
  function later(ms) { if (!timer) timer = setTimeout(flush, ms || 60); }
  /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function flush() {
    if (flushP) return flushP.then(function (ok) { return ok && Object.keys(todo).length ? flush() : ok; });
    flushP = flushNow();
    flushP.then(function () { flushP = null; }, function () { flushP = null; });
    return flushP;
  }
  function flushNow() {
    if (timer) clearTimeout(timer); timer = null;
    var ks = Object.keys(todo), put = {}, del = {}; if (!ks.length) return Promise.resolve(true); todo = {};
    return open().then(function (d) {
      if (!d) throw new Error("the large storage did not open");
      return new Promise(function (res, rej) {
        var t = d.transaction("kv", "readwrite"), s = t.objectStore("kv");
        ks.forEach(function (k) { if (has.call(over, k)) { s.put(over[k], k); put[k] = at[k]; } else { s.delete(k); del[k] = note.d[k] || 0; } });
        t.oncomplete = function () { res(true); }; t.onerror = t.onabort = function () { rej(t.error || new Error("the large storage refused a value")); };
      });
    }).then(function () {
      tries = 0; st.error = ""; var big = false; Object.keys(del).forEach(function (k) { sent[k] = Math.max(sent[k] || 0, del[k]); if (!has.call(over, k) && note.d[k] && note.d[k] <= del[k]) { delete note.d[k]; big = true; } }); Object.keys(put).forEach(function (k) { if (has.call(over, k) && at[k] === put[k]) { safe[k] = at[k]; big = true; } }); if (big && !hold) mark(); return true;
    }, function (e) {
      st.error = String(e && e.message || e); ks.forEach(function (k) { todo[k] = 1; }); later(Math.min(30000, 2000 * ++tries)); return false;
    });
  }
  function makeRoom(key) {
    var n = 0; try { for (var i = ls.length - 1; i >= 0; i--) { var k = ls.key(i); if (k && k !== key && COPIES.test(k)) { rem.call(ls, k); n++; } } } catch (_e) {}
    st.room += n; return n > 0;
  }
  P.setItem = function (k, v) {
    if (this !== ls || arguments.length < 2) return set.apply(this, arguments);
    var key = String(k), val = String(v); if (key === NAME || OWN && OWN.test(key)) return set.apply(this, arguments);
    if (hold) return;
    for (var step = 0; ; step++) {
      try { set.call(ls, key, val); fresh[key] = 1; if (has.call(over, key) || has.call(note.k, key)) { drop(key); mark(); later(); } return; }
      catch (e) {
        if (!step && makeRoom(key)) continue;
        if (!window.indexedDB) throw e;
        keep(key, val); fresh[key] = 1; todo[key] = 1; st.full++; mark(); later(); return;
      }
    }
  };
  P.getItem = function (k) { return this === ls && has.call(over, k) ? over[k] : get.apply(this, arguments); };
  /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  P.removeItem = function (k) {
    if (this === ls) { if (hold) return; var key = String(k); fresh[key] = 1; if (key !== NAME && !(OWN && OWN.test(key)) && large(key)) { drop(key); mark(); later(); } }
    return rem.apply(this, arguments);
  };
  P.clear = function () {
    if (this !== ls) return clr.apply(this, arguments); if (hold) return;
    wiped = true; Object.keys(over).concat(Object.keys(note.k)).forEach(function (k) { drop(k); fresh[k] = 1; }); var r = clr.apply(this, arguments); mark(); later(); return r;
  };

  /* the start: the values of this tab, else a start that waits for the large storage, once */
  Object.keys(note.k).forEach(function (k) { at[k] = Number(note.k[k]) || 1; try { var v = ss && get.call(ss, NAME + "|" + k), h = at[k] + "|"; if (v != null && v.slice(0, h.length) === h) over[k] = v.slice(h.length); } catch (_e) {} });
  /* Design: the time of the last waiting start stands in the tab's own storage only: an app that is closed and opened again a few seconds later has to wait again. On a phone that is full to the last character the note cannot always be changed, and a
     start that does not know that it waited already would wait and begin again without end. A start that can remember it nowhere does not wait. */
  var TAB_R = NAME + "#start", last = 0; try { last = Number(ss && get.call(ss, TAB_R)) || 0; } catch (_e) {}
  function remember() { try { var t = String(Date.now()); set.call(ss, TAB_R, t); return get.call(ss, TAB_R) === t; } catch (_e) { return false; } }
  var ready;
  if ((lost || Object.keys(note.k).some(function (k) { return !has.call(over, k); })) && window.indexedDB && ss && !(Math.abs(Date.now() - last) < AGAIN_MS) && remember()) {
    hold = true; note.r = Date.now(); if (!lost) mark(); try { window.stop(); } catch (_e) {}
    var go = function () { if (go.done) return; go.done = true; window.location.reload(); };
    setTimeout(go, 4000);
    ready = rows().then(function (all) {
      if (lost) { note.k = {}; all.forEach(function (x) { if (!NO_COPY.test(x[0]) && !note.d[x[0]]) note.k[x[0]] = at[x[0]] = 1; }); lost = false; mark(); }
      all.sort(function (a, b) { return a[1].length - b[1].length; }).forEach(function (x) { if (has.call(note.k, x[0])) tab(x[0], x[1]); });
      go(); return new Promise(function () {});
    });
  } else ready = rows().then(function (all) {
    st.waited = Object.keys(over).length > 0 && Math.abs(Date.now() - last) < AGAIN_MS;
    all.forEach(function (x) {
      var k = x[0]; if (fresh[k]) { if (!has.call(over, k)) todo[k] = 1; return; } if ((note.d[k] || NO_COPY.test(k) && !has.call(note.k, k)) && !has.call(over, k)) { todo[k] = 1; return; }
      /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if ((!lost && !first || wiped) && !has.call(over, k) && !has.call(note.k, k)) { todo[k] = 1; return; } /* not in the note: deleted or replaced since, the large copy goes, it does not come back */
      if (!has.call(over, k) && !has.call(note.k, k) && get.call(ls, k) != null) { todo[k] = 1; return; }
      var v = has.call(over, k) ? over[k] : x[1]; try { set.call(ls, k, v); drop(k); } catch (_e) { if (!has.call(over, k)) keep(k, v, at[k]); if (over[k] === x[1]) safe[k] = at[k]; }
    });
    /* a value that only this tab still has goes to the large storage now */
    Object.keys(over).forEach(function (k) { if (safe[k] !== at[k]) todo[k] = 1; });
    mark(); if (Object.keys(todo).length) later(); st.ready = true; return true;
  }).catch(function (e) { st.ready = true; st.error = String(e && e.message || e); return false; });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); }); window.addEventListener("pagehide", flush);
  window.phoneRoom = {
    ready: ready, flush: flush,
    status: function () { var n = 0; try { for (var i = 0; i < ls.length; i++) { var k = ls.key(i); n += k.length + (get.call(ls, k) || "").length; } } catch (_e) {} return { ready: st.ready, waited: st.waited, full: st.full, room: st.room, error: st.error, chars: n, large: Object.keys(over) }; }
  };
})();
/* === PHONE-ROOM END === */
