/* === SLIP-BOOK BEGIN === */
/* Design (owner's order of 23 Dec 2026): SportyBet refuses a whole slip when it does not take one single leg, and does not say which. So the slip is sent as it is, and only when it is refused
   the leg is looked for: half of the games, then half of the half that was refused, and so on, then all the others together. A leg that is refused is asked for on the bookmaker's other
   lines of the same market first (its line has moved); only a game SportyBet takes on none of them is left out and named. Every question goes through the server's own queue with its pauses,
   never more than MAX, and a refused leg is remembered for half an hour, so the next tap goes to the other line at once. The same in all five engines. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(); else root.SlipBook = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var MAX = 20, KEEP_MS = 30 * 6e4, bad = new Map(), WHY = "SportyBet does not take this selection now", LATE = "not checked in time, tap Book again",
    LIMIT = 50, FULL = "one code holds at most " + LIMIT + " games. Use Split into codes; nothing was sent";
  /* did SportyBet say no to a selection? Not when it asked for a pause, when nobody answered or when the engine is locked. */
  function refused(js, status) {
    if (!js || js.ok === true) return false; if (js.error === "no_sportybet_id") return true;
    if (js.bizCode == null || Number(js.bizCode) === 19411 || Number(js.bizCode) === 10000 || status === 429) return false;
    return !/^(rate_limited|auth_required|stake_limit)$/.test(String(js.reason || ""));
  }
  function no(message, js, status) { var e = new Error(say(js, status) || message); e.refused = refused(js, status); return e; }
  /* the server's reason in plain words, the same in every engine: who stopped the booking and when it goes on */
  function say(js, status) {
    if (!js || js.ok === true) return ""; var e = String(js.error || ""), r = String(js.reason || ""), s = Number(js.retryAfter), at = Number(js.retryAt) || Date.parse(js.retryAt) || (s > 0 ? Date.now() + s * 1e3 : 0);
    var when = at > Date.now() ? " after " + new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : " in a minute";
    if (e === "locked") return "PIN required: unlock the engine, then book again";
    if (/_must_be_1_to_/.test(e)) return FULL;
    if (/^(gate_)?cap$/.test(r) || /request ceiling/.test(String(js.detail || js.message || ""))) return "the engine's own daily limit for SportyBet is reached; booking works again after midnight UTC. Nothing was sent";
    if (/^(gate_)?busy$/.test(r)) return "many SportyBet requests are waiting; try again" + when + ". Nothing was sent";
    return e === "rate_limited" ? "SportyBet asked us to slow down; try again" + when + ". No code was made" : "";
  }
  /* the page stopped waiting: the server may have made the code all the same */
  function noAnswer(e) { return e && e.refused !== true && (e.name === "AbortError" || /abort|timed out/i.test(String(e.message || ""))) ? new Error("the server did not answer in time, so it is not known whether a code was made") : e; }
  function keyOf(v) { var k = v && v.book || {}; return [k.eventId, k.marketId, k.specifier, k.outcomeId].join("|"); }
  function digits(v) { return (/(\d+)$/.exec(String(v || "")) || [])[1] || ""; }
  /* === the line has moved === */
  var LINE = /((?:^|[|&;,\s])(?:total|hcp|handicap)\s*=\s*)([+-]?\d+(?:\.\d+)?)/i;
  function lineIn(spec) { var m = LINE.exec(String(spec || "")); return m ? Number(m[2]) : NaN; }
  function bare(spec) { return String(spec || "").replace(/&/g, "|").replace(LINE, "$1#").toLowerCase(); }
  function on(o) { return !!o && o.isActive !== 0 && o.isActive !== false && o.active !== 0 && o.active !== false && o.open !== false && (o.status == null || Number(o.status) === 0); }
  /* the other lines the bookmaker offers now for the same market and side: x = { book, markets: [{ id, specifier, status, suspended, favourite, cbMain, outcomes: [{ id, odds, … }] }],
     want: the line of the pick when the saved selection stands on an older one }. The line of the pick first, then the main line, then the nearest to it. Never a line that is closed or that
     belongs to another market, and no whole number when the pick stands on a .5 line. Returns [{ book, line, from }] */
  function lines(x) {
    var k = x && x.book || {}, from = lineIn(k.specifier), base = bare(k.specifier), want = x && x.want == null ? NaN : Number(x.want), half = !(Math.abs(from - Math.round(from)) < 1e-9), rows = [];
    if (!k.marketId || !k.outcomeId || !isFinite(from)) return [];
    (x.markets || []).forEach(function (m) {
      if (!m || String(m.id) !== String(k.marketId) || m.suspended === true || m.derived === true || m.status != null && Number(m.status) !== 0 || bare(m.specifier) !== base) return;
      var line = lineIn(m.specifier), outs = m.outcomes || m.outcomeList || m.selections || [], me = outs.filter(function (o) { return o && String(o.id) === String(k.outcomeId); })[0], live = outs.filter(on), q = live.map(function (o) { return Number(o.odds) > 1 ? 1 / o.odds : NaN; });
      if (!isFinite(line) || !on(me) || live.length < 2) return;
      rows.push({ line: line, m: m, own: Number(m.favourite) === 1, cb: m.cbMain === true || m.main === true, gap: q.length === 2 && isFinite(q[0]) && isFinite(q[1]) ? Math.abs(q[0] - q[1]) : Infinity });
    });
    if (half && rows.some(function (r) { return r.line % 1 !== 0; })) rows = rows.filter(function (r) { return r.line % 1 !== 0; });
    var best = function (a) { return a.slice().sort(function (p, q) { return p.gap === q.gap ? p.line - q.line : p.gap - q.gap; })[0]; }, sorted = rows.slice().sort(function (p, q) { return p.line - q.line; });
    var main = best(rows.filter(function (r) { return r.own; })) || best(rows.filter(function (r) { return r.gap < Infinity; })) || best(rows.filter(function (r) { return r.cb; })) || sorted[Math.floor((sorted.length - 1) / 2)];
    return rows.filter(function (r) { return Math.abs(r.line - from) > 1e-9; }).sort(function (p, q) {
      return (Math.abs(q.line - want) < 1e-9) - (Math.abs(p.line - want) < 1e-9) || Math.abs(p.line - main.line) - Math.abs(q.line - main.line) || Math.abs(p.line - from) - Math.abs(q.line - from);
    }).map(function (r) { return { line: r.line, from: from, book: { eventId: k.eventId, marketId: k.marketId, specifier: String(r.m.specifier).replace(/&/g, "|"), outcomeId: k.outcomeId } }; });
  }
  function turnedOf(b, from) { var was = Number(b.line), p = b.providerLine; return p != null && p !== "" ? Math.abs(Number(p) - was) > 1e-9 : Math.abs(from + was) < Math.abs(from - was); }
  /* the game with its pick on that line; null when the engine's own number stands on the other side of it, or when the
     meetings or the last ten games do not back it with 60% on that line, because then it is no pick any more. A handicap may be written from the other
     team's side (providerLine): the pick's line then moves the other way. */
  function shift(g, r) {
    var b = g.best, was = b.line == null || b.line === "" ? NaN : Number(b.line), hcp = /handicap|hcp/i.test(String(b.marketKey || "")), turned = hcp && turnedOf(b, r.from);
    var now = hcp && turned ? -r.line : r.line, side = /\bOVER\b/i.test(String(b.pick)) ? 1 : /\bUNDER\b/i.test(String(b.pick)) ? -1 : 0, own = b.projection == null || b.projection === "" ? NaN : Number(b.projection);
    if (!hcp && side && isFinite(own) && side * (own - now) <= 0) return null;
    /* the 60% must hold on that line too: reach = [up, down] of shared/one-rule.js, in the lines of this pick; left out in Normal, null when nobody has counted it (then no harder line is taken) */
    var who = String(b.side || "").toLowerCase(), h = side || (/^(over|b|away|team_b|team b)$/.test(who) ? 1 : /^(under|a|home|team_a|team a)$/.test(who) ? -1 : 0), cap = h && b.reach ? Number(b.reach[h > 0 ? 0 : 1]) : NaN;
    if (h && b.reach !== undefined && (isFinite(cap) ? h * (now - cap) > 1e-9 : h * (now - was) > 1e-9)) return null;
    var text = String(b.pick || ""), at = /[+-]?\d+(?:\.\d+)?(?!.*\d)/.exec(text), said = at ? Number(at[0]) : NaN, tell = hcp ? (Math.abs(said - was) < 1e-9 ? now : -now) : now;
    var best = Object.assign({}, b, { line: now, pick: at ? text.slice(0, at.index) + (hcp && tell > 0 ? "+" : "") + tell + text.slice(at.index + at[0].length) : text, push: now % 1 ? 0 : was % 1 ? null : b.push, pushProbability: now % 1 ? 0 : was % 1 ? null : b.pushProbability, pPush: now % 1 ? 0 : was % 1 ? null : b.pPush, back: !(now % 1), book: r.book, movedFrom: b.movedFrom || text });
    if (b.providerLine != null && b.providerLine !== "") best.providerLine = r.line;
    return Object.assign({}, g, { best: best });
  }
  /* the legs of a game on its other lines, the best one first. leg(game, row) makes the engine's own leg */
  function others(g, markets, leg) {
    var b = g.best, want = b.line == null || b.line === "" ? null : Number(b.line);
    if (want !== null && /handicap|hcp/i.test(String(b.marketKey || ""))) want = b.providerLine != null && b.providerLine !== "" ? Number(b.providerLine) : turnedOf(b, lineIn(b.book && b.book.specifier)) ? -want : want;
    return lines({ book: b.book, markets: markets, want: want }).map(function (r) { var n = shift(g, r); return n && leg(n, r); }).filter(Boolean);
  }
  /* what was changed, for the text under the code */
  /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function moved(legs, name) { return (legs || []).filter(function (v) { return v && v.game && v.game.best && v.game.best.movedFrom; }).map(function (v) { return name(v) + ": " + v.game.best.movedFrom + " → " + v.game.best.pick + (v.game.best.back ? " (money back when it lands exactly on it)" : ""); }); }
  /* list: [{ book, … }]; o = { send(part) -> the code or { code, dropped: [{ eventId }] }, name(v), sure(v): SportyBet's own line was read, others(v): the same game on its other lines, say(text) }
     Returns { code, legs: the booked ones, out: the names of the others with the reason }. Throws what send threw when nothing could be booked. */
  async function run(list, o) {
    var now = Date.now(), out = [], tries = 0, best = null, first = null, leave = function (v, why) { out.push(o.name(v) + " (" + why + ")"); };
    bad.forEach(function (t, k) { if (t < now) bad.delete(k); });
    var others = function (v) { var l = []; try { l = o.others && o.others(v) || []; } catch (_o) {} return l.filter(function (x) { return !bad.has(keyOf(x)); }); };
    var legs = list.map(function (v) { if (!bad.has(keyOf(v))) return v; var x = others(v)[0]; if (!x) leave(v, WHY); return x; }).filter(Boolean);
    /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (!legs.length) { var none = new Error("SportyBet does not take any of these selections now"); none.out = out; throw none; }
    if (legs.length > LIMIT) throw new Error(FULL + " (this slip has " + legs.length + ")");
    var ask = async function (part) {
      tries++; if (tries > 1 && o.say) o.say("SportyBet refused a game in this slip. Looking for it: " + tries + " of at most " + MAX + "…");
      try { var r = await o.send(part); r = r && r.code ? r : { code: r }; best = { code: String(r.code), legs: part, dropped: r.dropped || [] }; return true; }
      catch (e) { if (!e || e.refused !== true) throw noAnswer(e); first = first || e; return false; }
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
          var one = part[0], next = others(one), to = null; bad.set(keyOf(one), Date.now() + KEEP_MS);
          /* the line has moved: the same game on another line of now */
          for (var i = 0; i < next.length && !to && tries < MAX; i++) { if (bad.has(keyOf(next[i]))) continue; if (await ask(good.concat([next[i]]))) to = next[i]; else bad.set(keyOf(next[i]), Date.now() + KEEP_MS); }
          /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
          found.push(one); if (!to) leave(one, next.every(function (x) { return bad.has(keyOf(x)); }) ? WHY : LATE); /* every open line was asked for, or the questions were used up */
          rest = rest.filter(not(found)); if (to) { good = good.concat([to]); rest = good.concat(rest.filter(not(good))); legs = legs.filter(not(found)).concat([to]); }
          if (!rest.length || rest.length === good.length) break;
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
  return { run: run, lines: lines, shift: shift, others: others, moved: moved, refused: refused, no: no, say: say, noAnswer: noAnswer, MAX: MAX, LIMIT: LIMIT, forget: function () { bad.clear(); } };
});
/* === SLIP-BOOK END === */
