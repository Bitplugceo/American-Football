/* === RAID BEGIN === */
/* Design: the Military Raid (the siren in Tracked Picks), the same in all five engines: shared/raid.js, copied into the page as it is. One tap frees what is stuck, reads everything new,
   settles what is over, shows what is live, repairs the counts and saves. All that waits for the network runs at the same time, and nobody waits longer than LIMIT for it: a slow source goes
   on by itself and the table is drawn and saved once more when it is done.
   The owner's order of 23 Dec 2026: the message stands inside the header and says only RAID IN PROGRESS, then RAID COMPLETE, as it always did. What was done stands in the log (two taps).
   window.engineRaid.run({ log(event, data), open() -> the keys of all open picks,
     first: [[name, fn], ...]   quick repairs on the phone, one after the other
     jobs:  [[name, fn], ...]   all at the same time
     last:  [[name, fn], ...]   one after the other, when the jobs are done; again when a late job ends
     after: [[name, fn], ...] } not waited for */
(function () {
  "use strict";
  var LIMIT = 6000, SAVE_LIMIT = 4000, SHOW = 2400, busy = false, real = null, net = null, clear = 0;
  /* whether the network answered at all, so that a raid without internet never says COMPLETE */
  function watch() {
    if (real || typeof window.fetch !== "function") return; real = window.fetch;
    window.fetch = function () {
      var n = net, p = real.apply(this, arguments);
      if (n && p && typeof p.then === "function") p.then(function (r) { if (r && r.status < 500) n.ok++; else n.bad++; }, function () { n.bad++; });
      return p;
    };
  }
  /* no question to a server lasts for ever: one without its own limit is given up after 45 seconds, so that a sync that hangs never blocks the next one. While the PIN screen stands the time does not count */
  (function () {
    /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (window.__fetchLimit || typeof window.fetch !== "function" || typeof AbortController !== "function") return; window.__fetchLimit = 45000; var open = window.fetch;
    window.fetch = function (url, init) {
      if (init && init.signal || url && typeof url === "object" && url.signal) return open.apply(this, arguments);
      var stop = new AbortController(), timer = setTimeout(function end() { var pin = document.getElementById("engineLockOverlay"); if (pin && pin.classList && !pin.classList.contains("hidden")) timer = setTimeout(end, 5000); else stop.abort(); }, window.__fetchLimit), over = function () { clearTimeout(timer); };
      var p = open.call(this, url, Object.assign({}, init, { signal: stop.signal })); if (p && typeof p.then === "function") p.then(function (r) { if (!r || !r.body) over(); }, over); return p;
    };
  })();
  function say(text, color) {
    var el = document.getElementById("trackerStatusLabel"), title = document.getElementById("trackerHeadTitle"); if (!el) return; clearTimeout(clear);
    el.textContent = text; el.style.color = color || ""; el.style.left = "50%"; if (title) title.style.visibility = "";
    if (!text || !el.getBoundingClientRect || !el.parentNode) return;
    /* the message never lies over the title or a button: with little room it takes the title's place while it is shown */
    var head = el.parentNode.getBoundingClientRect(), acts = el.parentNode.querySelector(".tracker-head-actions"), me = el.getBoundingClientRect(); if (!me.width || !acts) return;
    var from = title ? title.getBoundingClientRect().right + 4 : head.left + 4, to = acts.getBoundingClientRect().left - 4;
    if (me.left >= from && me.right <= to) return;
    if (to - from < me.width) { from = head.left + 8; if (title) title.style.visibility = "hidden"; }
    el.style.left = Math.max(from + me.width / 2, Math.min((from + to) / 2, to - me.width / 2)) - head.left + "px";
  }
  function wait(ms) { return new Promise(function (f) { setTimeout(f, ms); }); }
  async function run(cfg) {
    if (busy) { cfg.log("duplicate_tap_ignored", {}); if (!net) { say("RAID IN PROGRESS ⚡️", "#ffcf73"); clear = setTimeout(function () { say("", ""); }, SHOW); } return null; }
    busy = true; watch(); var n = net = { ok: 0, bad: 0 }, t0 = Date.now(), early = true, tail = null, rep = { settled: 0, late: [], errors: [], ms: {}, did: {} };
    var step = async function (one) {
      var at = Date.now();
      try { var got = await one[1](); if (got !== undefined && got !== null && typeof got !== "object") rep.did[one[0]] = got; }
      catch (e) { var why = String(e && e.message || e); rep.errors.push({ stage: one[0], error: why }); cfg.log("stage_failed", { stage: one[0], error: why }); }
      rep.ms[one[0]] = Date.now() - at;
    };
    var finish = async function () { for (var i = 0; i < cfg.last.length; i++) { let open = true, one = cfg.last[i]; await Promise.race([step(one).then(function () { open = false; }), wait(SAVE_LIMIT)]); if (open && rep.late.indexOf(one[0]) < 0) rep.late.push(one[0]); } };
    try {
      say("RAID IN PROGRESS ⚡️", "#ffcf73"); cfg.log("raid_start", {}); await wait(20);
      var before = cfg.open(), open = cfg.jobs.map(function (j) { return j[0]; });
      var firsts = (async function () { for (var i = 0; i < cfg.first.length; i++) await step(cfg.first[i]); })(); await Promise.race([firsts, wait(LIMIT)]); firsts.then(function () { early = false; });
      var all = Promise.all(cfg.jobs.map(function (j) { return step(j).then(function () { open = open.filter(function (x) { return x !== j[0]; }); }); }));
      await Promise.race([all, wait(LIMIT)]); rep.late = open.slice(); if (early) cfg.first.some(function (f) { return rep.ms[f[0]] === undefined && rep.late.unshift(f[0]); }); var late = rep.late.length > 0; if (late) cfg.log("stage_timeout", { stages: rep.late.slice() });
      var done = finish(); if (late) { tail = Promise.all([all, firsts]).then(function () { return done; }).then(finish).then(function () { cfg.log("late_stages_done", { stages: rep.late, ms: Date.now() - t0 }); }, function () {}); }
      await done; var now = new Set(cfg.open()); rep.settled = before.filter(function (k) { return !now.has(k); }).length; rep.open = now.size; rep.net = { ok: n.ok, bad: n.bad }; rep.took = Date.now() - t0;
      /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      var dead = !n.ok && (navigator.onLine === false || n.bad > 0 || rep.late.length > 0); /* an answer that came counts, whatever the phone thinks of its connection */
      cfg.log(dead ? "raid_failed" : "raid_complete", Object.assign({ summary: (dead ? "Military Raid failed: the network did not answer" : "Military Raid complete") + ". " + rep.settled + " pick(s) settled, " + rep.open + " still open, " + rep.took + " ms" + (rep.late.length ? ", still running: " + rep.late.join(", ") : "") + "." }, rep));
      if (dead) say("RAID FAILED ⚠️", "#ff6b6b"); else if (rep.errors.length || rep.late.length) say("RAID DONE (warnings) ⚡️", "#ffcf73"); else say("RAID COMPLETE ⚡️", "#4ade80");
      (cfg.after || []).forEach(function (a) { step(a); });
      return rep;
    } catch (fatal) { cfg.log("raid_fatal", { error: String(fatal && fatal.message || fatal) }); say("RAID FAILED ⚠️", "#ff6b6b"); return null; }
    finally {
      /* a part that still runs keeps the raid busy, so a second one cannot start on top of it; one that hangs lets go after a minute */
      /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (tail || early && firsts) Promise.race([tail || firsts, wait(60000)]).then(function () { busy = false; }); else busy = false;
      net = null; clear = setTimeout(function () { say("", ""); }, SHOW); }
  }
  /* fn for every item, at most `max` at the same time */
  async function each(list, max, fn) { var i = 0, rows = Array.from(list), out = []; await Promise.all(Array.from({ length: Math.min(max, rows.length) }, async function () { while (i < rows.length) { var k = i++; out[k] = await fn(rows[k], k); } })); return out; }
  window.engineRaid = { run: run, each: each, say: say, limit: LIMIT };
})();
/* === RAID END === */
