/* === SLIP-BOOK BEGIN === */
/* Design (owner's order of 23 Dec 2026): SportyBet refuses a whole slip when it does not take one single leg, and does not say which. So the slip is sent as it is, and only when it is refused
   the leg is looked for: half of the games, then half of the half that was refused, and so on, then all the others together. What SportyBet does not take is left out and named. Every
   question goes through the server's own queue with its pauses, never more than MAX, and a refused leg is remembered for half an hour, so the next tap leaves it out at once. The same in all four engines. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(); else root.SlipBook = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var MAX = 10, KEEP_MS = 30 * 6e4, bad = new Map(), WHY = "SportyBet does not take this selection now", LATE = "not checked in time, tap Book again";
  /* did SportyBet say no to a selection? Not when it asked for a pause, when nobody answered or when the engine is locked. */
  function refused(js, status) {
    if (!js || js.ok === true) return false; if (js.error === "no_sportybet_id") return true;
    if (js.bizCode == null || Number(js.bizCode) === 19411 || Number(js.bizCode) === 10000 || status === 429) return false;
    return !/^(rate_limited|auth_required|stake_limit)$/.test(String(js.reason || ""));
  }
  function no(message, js, status) { var e = new Error(message); e.refused = refused(js, status); return e; }
  function keyOf(v) { var k = v && v.book || {}; return [k.eventId, k.marketId, k.specifier, k.outcomeId].join("|"); }
  function digits(v) { return (/(\d+)$/.exec(String(v || "")) || [])[1] || ""; }
  /* list: [{ book, … }]; o = { send(part) -> the code or { code, dropped: [{ eventId }] }, name(v), sure(v): SportyBet's own line was read, say(text) }
     Returns { code, legs: the booked ones, out: the names of the others with the reason }. Throws what send threw when nothing could be booked. */
  async function run(list, o) {
    var now = Date.now(), out = [], tries = 0, best = null, first = null, leave = function (v, why) { out.push(o.name(v) + " (" + why + ")"); };
    bad.forEach(function (t, k) { if (t < now) bad.delete(k); });
    var legs = list.filter(function (v) { if (!bad.has(keyOf(v))) return true; leave(v, WHY); return false; });
    if (!legs.length) throw new Error("SportyBet does not take any of these selections now");
    var ask = async function (part) {
      tries++; if (tries > 1 && o.say) o.say("SportyBet refused a game in this slip. Looking for it: " + tries + " of at most " + MAX + "…");
      try { var r = await o.send(part); r = r && r.code ? r : { code: r }; best = { code: String(r.code), legs: part, dropped: r.dropped || [] }; return true; }
      catch (e) { if (!e || e.refused !== true) throw e; first = first || e; return false; }
    };
    if (!await ask(legs)) {
      var not = function (l) { return function (v) { return l.indexOf(v) < 0; }; }, sure = legs.filter(function (v) { return !!(o.sure && o.sure(v)); }), found = [], good = [], late = false;
      legs = sure.concat(legs.filter(not(sure)));
      try {
        for (var rest = legs, cut = sure.length; rest.length && !late;) {
          /* part holds a leg that is refused; good are those SportyBet has taken together */
          var part = rest.filter(not(good));
          while (part.length > 1 && !late) {
            if (tries >= MAX) { late = true; break; }
            var n = cut && cut < part.length ? cut : Math.ceil(part.length / 2), some = part.slice(0, n); cut = 0;
            if (await ask(good.concat(some))) { good = good.concat(some); part = part.slice(n); } else part = some;
          }
          if (late) break;
          found.push(part[0]); bad.set(keyOf(part[0]), Date.now() + KEEP_MS); leave(part[0], WHY);
          rest = rest.filter(not(found)); if (!rest.length || rest.length === good.length) break;
          if (tries >= MAX) { late = true; break; }
          /* most slips hold one such leg only: all the others together */
          if (await ask(rest)) break;
        }
      } catch (e) { if (!best) throw e; }
      if (best) legs.filter(not(found)).filter(not(best.legs)).forEach(function (v) { leave(v, LATE); });
      else { first.out = out; throw first; }
    }
    /* a game the server left out because it knows no SportyBet number for it is not on the code */
    var gone = {}; best.dropped.forEach(function (d) { var n = digits(d && d.eventId); if (n) gone[n] = 1; });
    return { code: best.code, tries: tries, out: out, legs: best.legs.filter(function (v) { if (!gone[digits(v.book && v.book.eventId)]) return true; leave(v, "SportyBet has no number for this game yet"); return false; }) };
  }
  return { run: run, refused: refused, no: no, MAX: MAX, forget: function () { bad.clear(); } };
});
/* === SLIP-BOOK END === */
