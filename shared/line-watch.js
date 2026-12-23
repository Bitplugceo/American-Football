/* === LINE-WATCH BEGIN === */
/* Design: the bookmaker moves its line during the day. A game and market has ONE pick, the one that was published first; it is never rewritten and it is what the record counts.
   This part only says what a new bet should do now: is the pick still good at the line of this hour, up to which line may it be taken, or is it too late. The same text is used
   in all four engines. A handicap line is always the home side's line. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(); else root.LineWatch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var num = function (v) { return v === null || v === undefined || v === "" || !isFinite(Number(v)) ? null : Number(v); }, EPS = 1e-6;
  /* +1: a higher number is harder for this side (OVER, away side of a handicap); -1: a higher number is easier (UNDER, home side) */
  function hard(side) { side = String(side || "").toLowerCase(); return side === "over" || side === "away" ? 1 : side === "under" || side === "home" ? -1 : 0; }
  /* the last line in steps of a half that is not beyond the limit */
  function half(v, h) { return h > 0 ? Math.floor(v * 2 + EPS) / 2 : Math.ceil(v * 2 - EPS) / 2; }
  /* whole numbers can end level, so the limit is one with a half */
  function noWhole(v, h) { return Math.abs(v - Math.round(v)) < EPS ? v - h * 0.5 : v; }
  /* x = { side, first: line of the pick, now: the bookmaker's line now or null, step: from here a move counts, big: from here a move against us is a warning,
       ref: { line, edge } the newest number of the engine: how far it stands on the side of the pick at that line (negative = other side), need: the edge that is asked for,
       room: the same as edge - need, when the engine decides by chance (see roomOf),
       plays: the newest check still plays this side at its own line (true / false / null = not checked) }
     Returns { state, moved, limit, now }: state is
       "same"   nothing worth telling, "ok" the line went our way and may still be taken, "late" it went too far: only the first line, up to the limit,
       "better" it moved against us a little: easier now, "hold" it moved against us a lot: somebody knows something, no new bet, "off" the newest check does not play it any more */
  function judge(x) {
    var h = hard(x && x.side), first = num(x && x.first); if (!h || first === null) return null;
    var now = num(x.now), step = num(x.step) || 0.5, big = num(x.big) || step * 4, ref = x.ref || {}, rl = num(ref.line), re = num(ref.edge), need = num(x.need), room = num(x.room), limit = null;
    if (room === null && re !== null && need !== null && need > 0) room = re - need;
    if (rl !== null && room !== null) limit = noWhole(half(rl + h * room, h), h);
    var moved = now === null ? 0 : h * (now - first), state = "same";
    if (now === null || Math.abs(moved) < EPS) state = x.plays === false ? "off" : "same";
    else if (moved > 0) state = limit !== null && h * (now - limit) <= EPS && x.plays !== false ? (moved + EPS >= step ? "ok" : "same") : moved + EPS >= step ? "late" : "same";
    else state = -moved + EPS >= big ? "hold" : x.plays === false ? "off" : -moved + EPS >= step ? "better" : "same";
    /* the line of the pick itself was good when it was published; the limit is never told as worse than that */
    if (limit !== null && h * (limit - first) < 0) limit = first;
    if (state === "hold" || state === "off") limit = null;
    return { state: state, moved: moved, limit: limit, now: now, first: first, side: String(x.side).toLowerCase() };
  }
  /* may a new bet be made on it? */
  function open(w) { return !w || (w.state !== "hold" && w.state !== "off"); }
  /* a line that was read more than 20 minutes ago is never shown without its time */
  function clock(w) { var t = num(w.at), d; if (!(t > 0) || w.now === null || Date.now() - t < 12e5) return ""; d = new Date(t); return " (" + (d.getHours() % 12 || 12) + ":" + ("0" + d.getMinutes()).slice(-2) + (d.getHours() < 12 ? " AM)" : " PM)"); }
  /* the one short line under a pick. say(line) writes a line the way the engine writes it (a handicap with the sign of the picked side) */
  function text(w, say) {
    if (!w) return ""; say = say || String;
    var way = w.side === "over" ? "up to " : "down to ", up = w.limit === null || Math.abs(w.limit - w.first) < EPS ? "" : "take it " + way + say(w.limit), only = "take only " + say(w.first) + (up ? " to " + say(w.limit) : "");
    if (w.state === "hold") return "Line now " + say(w.now) + clock(w) + ": big move against us, no new bet";
    if (w.state === "off") return "Newest check: no new bet" + (w.now !== null && Math.abs(w.now - w.first) > EPS ? " at " + say(w.now) + clock(w) : "");
    if (w.state === "late") return "Line now " + say(w.now) + clock(w) + ": too late, " + only;
    if (w.state === "ok") return "Line now " + say(w.now) + clock(w) + ": still good, " + (up || "but no further");
    if (w.state === "better") return "Line now " + say(w.now) + clock(w) + ": better for you" + (up ? ", " + up : "");
    return up ? up.charAt(0).toUpperCase() + up.slice(1) : "";
  }
  /* the same in a few words, for the narrow columns of a table */
  function short(w, say) {
    if (!w) return ""; say = say || String;
    var up = w.limit === null || Math.abs(w.limit - w.first) < EPS ? "" : (w.side === "over" ? "max " : "min ") + say(w.limit), now = w.now === null || w.state === "same" ? "" : "now " + say(w.now) + clock(w);
    if (w.state === "hold" || w.state === "off") return (now && w.now !== w.first ? now + " · " : "") + "no new bet";
    if (w.state === "late") return now + " · too late";
    return [now, up].filter(Boolean).join(" · ");
  }
  /* the pick that counts for a game and market: the one made first among those still open. list: [{ at, … }] */
  function firstOf(list) { return (list || []).reduce(function (a, b) { return !a || (num(b.at) || Infinity) < (num(a.at) || Infinity) ? b : a; }, null); }
  /* the normal curve and its way back */
  function phi(z) { var t = 1 / (1 + 0.2316419 * Math.abs(z)), q = Math.exp(-z * z / 2) / 2.5066282746 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - q : q; }
  function phiAt(p) { var a = -8, b = 8; for (var i = 0; i < 60; i++) { var c = (a + b) / 2; if (phi(c) < p) a = c; else b = c; } return (a + b) / 2; }
  /* how far a line may still move against a chance before it falls under the one that is asked for; sd = how much this market swings */
  function roomOf(chance, need, sd) { chance = num(chance); need = num(need); return chance > 0 && chance < 1 && need > 0 && need < 1 && sd > 0 ? sd * (phiAt(chance) - phiAt(need)) : null; }
  /* Design: what a page needs, the same for the four engines. c = { picks(): all tracked picks, open(p), ids(p), market(p), side(p), line(p), at(p), steps(market, p): [from here a move
     counts, from here it is a warning], newest(ids, market): the newest answer of the engine or null, now(p, market): { at, line } the bookmaker's line
     when the page knows it (may be left out), self(p): the pick as such an answer, name(p): its text,
     plays(m): is this result a play?, fresh(m): a result as a pick made now, wear(m, f): result m with the line, side and chance of the published pick f, none(m): m as NO PLAY, redraw() }
     An answer is { at, line, side, plays, edge + need (points, edge above zero = OVER or home side) or chance + need + sd }. */
  function page(c) {
    var bare = function (v) { return String(v == null ? "" : v).trim().replace(/^sr:match:/i, ""); }, low = function (v) { return String(v == null ? "" : v).toLowerCase(); };
    function openOf(ids) { var want = {}; (ids || []).map(bare).forEach(function (i) { if (i) want[i] = 1; }); return (c.picks() || []).filter(function (p) { return p && c.open(p) && c.ids(p).map(bare).some(function (i) { return want[i]; }); }); }
    /* the open pick that counts for a game and market: the one made first */
    function firstPick(ids, mk) { var f = firstOf(openOf(ids).filter(function (p) { return low(c.market(p)) === low(mk) && hard(c.side(p)) && num(c.line(p)) !== null; }).map(function (p) { return { at: c.at(p), p: p }; })); return f && f.p; }
    /* n: the newest answer when the caller has it (a run of just now), null = there is none, undefined = look it up */
    function watch(p, n) {
      var side = low(c.side(p)), first = num(c.line(p)), h = hard(side), mk = low(c.market(p)); if (!h || first === null) return null;
      if (n === undefined) {
        n = c.newest(c.ids(p), mk); var q = c.now ? c.now(p, mk) : null;
        /* the bookmaker moved after the engine's last answer: that answer still says how far the line may go */
        if (q && num(q.line) !== null && (!n || q.at > n.at && Math.abs(q.line - n.line) > EPS)) n = { at: q.at, line: q.line, plays: null, ref: n };
      }
      if (n && num(n.at) !== null && n.at > 0 && c.at(p) > 0 && n.at + 6e4 < c.at(p)) n = null;
      var st = c.steps(mk, p), ok = n && num(n.line) !== null, e = n && n.ref || n, m = ok && e && (num(e.edge) !== null || num(e.chance) !== null) ? e : c.self(p) || {}, room = null;
      if (num(m.chance) !== null) room = roomOf(low(m.side) === side ? m.chance : 1 - m.chance, m.need, m.sd); else if (num(m.edge) !== null && m.need > 0) room = (side === "over" || side === "home" ? 1 : -1) * m.edge - m.need;
      var w = judge({ side: side, first: first, now: ok ? n.line : null, step: st[0], big: st[1], room: room, ref: { line: m.line }, plays: ok && n.plays !== null ? n.plays === true && low(n.side) === side : null });
      if (w && ok) w.at = n.at || 0; return w;
    }
    /* a line as the picked side reads it */
    function say(p) { var s = low(c.side(p)); return function (v) { if (s !== "home" && s !== "away") return String(v); v = s === "away" ? -v : v; return (v > 0 ? "+" : "") + (v === 0 ? "0" : v); }; }
    function long(p, w) { w = w === undefined ? watch(p) : w; return w ? text(w, say(p)) : ""; }
    function few(p, w) { w = w === undefined ? watch(p) : w; return w ? short(w, say(p)) : ""; }
    /* the line in the box of a result of just now: the published pick stays, whatever this run says. me = the result as a pick, n = the same as an answer */
    function boxLine(me, n, ids) {
      var f = firstPick(ids, c.market(me)); n = Object.assign({}, n, { at: 0 });
      if (f && !(n.plays && low(c.side(f)) === low(n.side) && Math.abs(c.line(f) - n.line) < EPS)) { var t = long(f, watch(f, n)); return "Your pick stays " + c.name(f) + (t ? ". " + t : ""); }
      return n.plays ? long(me, watch(me, n)) : "";
    }
    /* the markets of one game as every screen shows them: where a pick was published, it stands with its own line, side and chance. now(market): the newest answer when the caller has it */
    function publish(picks, ids, now) {
      return (picks || []).map(function (m) {
        if (!m) return m; var mk = low(c.market(m)), own = m.fromTracked === true, f = own ? m : firstPick(ids, mk), n = now ? now(mk) || null : undefined, w, out, t;
        if (!f) { w = c.plays(m) ? watch(c.fresh(m), n || null) : null; return w ? Object.assign({}, m, { lineNote: few(m, w), lineNoteLong: long(m, w) }) : m; }
        w = watch(f, n); out = own ? Object.assign({}, m) : c.wear(m, f); out.published = true; out.lineNote = few(f, w); out.lineNoteLong = long(f, w);
        if (w && !open(w)) { t = c.name(f); out = Object.assign(c.none(out), { pick: "NO PLAY", displayPick: "NO PLAY", heldPick: t, isLock: false }); out.noPlayReason = out.note = out.reason = t + ". " + out.lineNoteLong; }
        return out;
      });
    }
    /* the small grey line under a pick in a table; only for a game that has not started */
    function html(p, start) { var t = ""; try { if (c.open(p) && start > Date.now()) t = few(p); } catch (_h) { t = ""; } return t ? '<div class="line-note" style="font-size:9px;font-weight:600;opacity:.75;white-space:normal">' + t.replace(/[&<>"]/g, "") + "</div>" : ""; }
    function any() { return (c.picks() || []).some(function (p) { return p && c.open(p); }); }
    /* changes when a pick of a game was published or taken away */
    function stamp(ids) { return openOf(ids).map(function (p) { return low(c.market(p)) + low(c.side(p)) + c.line(p); }).sort().join(); }
    /* the tracker was drawn again: an open table follows it */
    var soon = 0; function changed() { if (soon || !c.redraw) return; soon = setTimeout(function () { soon = 0; try { c.redraw(); } catch (_r) {} }, 400); }
    return { firstPick: firstPick, watch: watch, say: say, text: long, short: few, boxLine: boxLine, publish: publish, html: html, any: any, stamp: stamp, changed: changed };
  }
  return { page: page, roomOf: roomOf, judge: judge, open: open, text: text, short: short, firstOf: firstOf, hard: hard };
});
/* === LINE-WATCH END === */
