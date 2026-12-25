/* === LINE-WATCH BEGIN === */
/* Design (owner's order of 23 Dec 2026): the bookmaker moves its line during the day and the pick moves with it. A game and market has ONE pick. While the engine still plays it at the
   line of this hour, the pick stands on that line; when it does not, the pick is NO PLAY at once, and comes back when it may be played again. It never changes its side. The first
   line stays beside it in small letters. When the game starts the pick stays as it is then: that line counts for the record; a pick that is NO PLAY then goes out. The same rules
   are used in all five engines. A handicap line is always the home side's line. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(); else root.LineWatch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  /* LOCKED NOTE #188: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  var num = function (v) { return typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Number(v) : null; }, EPS = 1e-6;
  /* +1: a higher number is harder for this side (OVER, away side of a handicap); -1: a higher number is easier (UNDER, home side) */
  function hard(side) { side = String(side || "").toLowerCase(); return side === "over" || side === "away" ? 1 : side === "under" || side === "home" ? -1 : 0; }
  /* the last line in steps of a half that is not beyond the limit */
  function half(v, h) { return h > 0 ? Math.floor(v * 2 + EPS) / 2 : Math.ceil(v * 2 - EPS) / 2; }
  /* whole numbers can end level, so the limit is one with a half */
  function noWhole(v, h) { return Math.abs(v - Math.round(v)) < EPS ? v - h * 0.5 : v; }
  /* x = { side, first: line of the pick, open: the line it was published with (when it has moved since), now: the bookmaker's line now or null, step: from here a move counts, big: from here a move against us is a warning,
       ref: { line, edge } the newest number of the engine: how far it stands on the side of the pick at that line (negative = other side), need: the edge that is asked for,
       room: the same as edge - need, when the engine decides by chance (see roomOf),
       plays: the newest check still plays this side at its own line (true / false / null = not checked),
       cap: the hardest line at which the one rule (60% of the meetings and of the last ten games) still holds for this side, or null; rule: false when it does not hold on the line of now }
     Returns { state, moved, limit, now }: state is
       "same"   nothing worth telling, "ok" the line went our way and may still be taken, "late" it went too far: only the first line, up to the limit,
       "better" it moved against us a little: easier now, "hold" it moved against us a lot: somebody knows something, no new bet, "off" the newest check does not play it any more */
  function judge(x) {
    var h = hard(x && x.side), first = num(x && x.first); if (!h || first === null) return null;
    var now = num(x.now), step = num(x.step) || 0.5, big = num(x.big) || step * 4, ref = x.ref || {}, rl = num(ref.line), re = num(ref.edge), need = num(x.need), room = num(x.room), limit = null, open = num(x.open); if (open === null) open = first;
    if (room === null && re !== null && need !== null && need > 0) room = re - need;
    if (rl !== null && room !== null) limit = noWhole(half(rl + h * room, h), h);
    if (limit !== null && num(x.cap) !== null && h * (limit - x.cap) > EPS) limit = Number(x.cap);
    var moved = now === null ? 0 : h * (now - first), state = "same";
    /* a big fall is counted from the first line, however small the steps were */
    if (now !== null && h * (open - now) + EPS >= big) state = "hold";
    else if (now === null || Math.abs(moved) < EPS) state = x.plays === false ? "off" : "same";
    else if (moved > 0) state = x.plays === true || x.plays !== false && limit !== null && h * (now - limit) <= EPS ? (moved + EPS >= step ? "ok" : "same") : moved + EPS >= step ? "late" : "same";
    else state = x.plays === false ? "off" : -moved + EPS >= step ? "better" : "same";
    if (x.rule === false && state !== "hold") state = "off";
    /* the line of the pick itself was good when it was published; the limit is never told as worse than that */
    var top = limit; if (limit !== null && h * (limit - first) < 0) limit = first;
    if (state === "hold" || state === "off") limit = null;
    return { state: state, moved: moved, limit: limit, top: top, rule: x.rule !== false, plays: x.plays === undefined ? null : x.plays, now: now, first: first, side: String(x.side).toLowerCase() };
  }
  /* may a new bet be made on it? */
  function open(w) { return !w || (w.state !== "hold" && w.state !== "off"); }
  /* where the pick stands now: { play, line } on the line of this hour; play false = NO PLAY */
  function stand(w) {
    var line = w.now === null ? w.first : w.now, h = hard(w.side);
    return { line: line, play: open(w) && w.state !== "late" && w.plays !== false && (h * (line - w.first) <= EPS || w.plays === true || w.top !== null && h * (line - w.top) <= EPS) };
  }
  /* why, in one sentence. first: the line it was published with; say(line) writes a line the way the engine writes it (a handicap with the sign of the picked side) */
  function text(w, say, first) {
    if (!w) return ""; say = say || String; first = num(first); if (first === null) first = w.first;
    var s = stand(w), way = "from " + say(first) + " to " + say(s.line), moved = Math.abs(s.line - first) > EPS;
    if (s.play) return moved ? "The line moved " + way + " and is still playable" : "";
    if (w.state === "hold") return "The line moved " + way + ", a big move against the pick: NO PLAY now";
    if (w.rule === false && moved) return "The line moved " + way + ", and the meetings and the last ten games do not back it there: NO PLAY now";
    return moved ? "The line moved " + way + " and is not playable any more: NO PLAY now" : "The newest check does not play it any more: NO PLAY now";
  }
  /* the pick that counts for a game and market: the one made first among those still open. list: [{ at, … }] */
  function firstOf(list) { return (list || []).reduce(function (a, b) { return !a || (num(b.at) || Infinity) < (num(a.at) || Infinity) ? b : a; }, null); }
  /* the normal curve and its way back */
  function phi(z) { var t = 1 / (1 + 0.2316419 * Math.abs(z)), q = Math.exp(-z * z / 2) / 2.5066282746 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - q : q; }
  function phiAt(p) { var a = -8, b = 8; for (var i = 0; i < 60; i++) { var c = (a + b) / 2; if (phi(c) < p) a = c; else b = c; } return (a + b) / 2; }
  /* how far a line may still move against a chance before it falls under the one that is asked for; sd = how much this market swings */
  function roomOf(chance, need, sd) { chance = num(chance); need = num(need); return chance > 0 && chance < 1 && need > 0 && need < 1 && sd > 0 ? sd * (phiAt(chance) - phiAt(need)) : null; }
  /* Design: what a page needs, the same for the five engines. c = { picks(): all tracked picks, open(p), ids(p), market(p), side(p), line(p), at(p), start(p): when the game starts,
       steps(market, p): [from here a move counts, from here it is a warning], newest(ids, market): the newest answer of the engine or null, now(p, market): { at, line } the
       bookmaker's line when the page knows it (may be left out), self(p): the pick as such an answer, name(p): its text, plays(m): is this result a play?,
       wear(m, f): result m with the line, side and chance of the published pick f, none(m): m as NO PLAY, redraw(),
       opened(p): the first line when the pick has moved, else null, off(p): it is NO PLAY now, seen(p): the time of the answer that moved it last, shown(p): the line of a NO PLAY,
       move(p, x): writes x into the pick, drop(list): takes picks out (false when it kept them), save(): keeps the picks and draws them again, quiet(): true in the background run, which moves nothing }
       all(): every pick for the record too, when picks() holds only a part (may be left out)
     x = { play, line, at, first: the line to keep as the first one, edge, chance, grade, m: the answer it comes from }; without play only at and line count.
     An answer is { at, line, side, plays, reach (see shared/one-rule.js, in home lines; null = not counted, left out = the rule is not asked, as in Normal), edge + need (points, edge above zero = OVER or home side) or chance + need + sd, win, grade }. */
  function page(c) {
    var bare = function (v) { return String(v == null ? "" : v).trim().replace(/^sr:match:/i, ""); }, low = function (v) { return String(v == null ? "" : v).toLowerCase(); };
    function openOf(ids) { var want = {}; (ids || []).map(bare).forEach(function (i) { if (i) want[i] = 1; }); return (c.picks() || []).filter(function (p) { return p && c.open(p) && c.ids(p).map(bare).some(function (i) { return want[i]; }); }); }
    /* the open pick that counts for a game and market: the one made first */
    function firstPick(ids, mk) { var f = firstOf(openOf(ids).filter(function (p) { return low(c.market(p)) === low(mk) && hard(c.side(p)) && num(c.line(p)) !== null; }).map(function (p) { return { at: c.at(p), p: p }; })); return f && f.p; }
    function opened(p) { return c.opened ? num(c.opened(p)) : null; }
    function isOff(p) { return !!(c.off && c.off(p)); }
    /* Design (owner's order of 23 Dec 2026): every game with a pick has ONE lock, on every screen. The lock the engine gave stays while its pick plays. When that pick is NO PLAY, deleted or
       never came into the tracker, the strongest pick of the game carries it; the winner market only when there is no other. Nothing is written into a pick for it: it is worked out from what
       is there, so two devices never argue about it and the record of the engine's own choice stays as it was. */
    function winOf(p) { var v = [p.winProbability, p.probAdj, p.pAdj, p.prob, p.pSide].map(num).filter(function (x) { return x !== null && x > 0; })[0]; return v === undefined ? -1 : v; }
    function strongest(list) {
      var own = list.filter(function (p) { return p.isLock === true; }), rest = own.length ? own : list, main = rest.filter(function (p) { return !/^(winner|win|ml|moneyline|w)$/.test(low(c.market(p))); });
      return (main.length ? main : rest).reduce(function (a, b) { if (!a) return b; var d = winOf(b) - winOf(a); return Math.abs(d) > EPS ? (d > 0 ? b : a) : low(c.market(b)) < low(c.market(a)) ? b : a; }, null);
    }
    var locks = null;
    /* a screen may draw a copy of a pick, so the pick is known by its game, market, side, line and time */
    function sameKey(p) { return [c.ids(p).map(bare).join(), low(c.market(p)), low(c.side(p)), num(c.line(p)), Number(c.at(p)) || 0].join("|"); }
    function lockSet() {
      if (locks) return locks; var games = [], of = {}, set = new Set();
      (c.all ? c.all() : c.picks() || []).forEach(function (p) {
        if (!p || p.lean || p.isShadow === true || isOff(p) || low(p.resultStatus) === "superseded") return; var id = c.ids(p).map(bare).filter(Boolean), g = id.map(function (i) { return of[i]; }).filter(Boolean)[0];
        if (!id.length) return; if (!g) games.push(g = []); g.push(p); id.forEach(function (i) { of[i] = g; });
      });
      games.forEach(function (g) { set.add(sameKey(strongest(g))); });
      locks = set; Promise.resolve().then(function () { locks = null; }); return set;
    }
    /* does this tracked pick carry the lock of its game? */
    function locked(p) { return !!p && !isOff(p) && (lockSet().has(sameKey(p)) || p.isLock === true && !c.ids(p).map(bare).some(Boolean)); }
    /* n: the newest answer when the caller has it (a run of just now), null = there is none, undefined = look it up */
    function watch(p, n) {
      var side = low(c.side(p)), first = num(c.line(p)), h = hard(side), mk = low(c.market(p)); if (!h || first === null) return null;
      /* a whole number at the bookmaker is played half a step in the pick's favour */
      var whole = function (x) { var v = x && num(x.line); return v === null || v === undefined || Math.abs(v - first) < EPS || noWhole(v, h) === v ? x : Object.assign({}, x, { line: noWhole(v, h) }); };
      if (n === undefined) {
        n = whole(c.newest(c.ids(p), mk)); var q = whole(c.now ? c.now(p, mk) : null);
        /* the bookmaker moved after the engine's last answer: that answer still says how far the line may go */
        if (q && num(q.line) !== null && (!n || q.at > n.at && Math.abs(q.line - n.line) > EPS)) n = { at: q.at, line: q.line, plays: null, ref: n };
        else if (q && n && q.at > n.at && Math.abs(q.line - n.line) <= EPS) n = Object.assign({}, n, { at: q.at, said: n.at });
      }
      /* LOCKED NOTE #2: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      n = whole(n); if (n && c.same && !c.same(p, n)) n = Object.assign({}, n, { plays: false }); if (n && num(n.at) !== null && n.at > 0 && c.at(p) > 0 && n.at + 6e4 < c.at(p)) n = null;
      /* an answer older than the one that moved the pick does not move it back, and an older one about the same line does not overrule a newer NO PLAY */
      var seen = c.seen ? num(c.seen(p)) || 0 : 0;
      if (n && n.at > 0 && (n.at < seen && Math.abs(num(n.line) - first) > EPS || isOff(p) && (n.said || n.at) < seen && Math.abs(num(n.line) - num(c.shown(p))) < EPS)) n = null;
      /* no newer word: a pick that is NO PLAY stays it, at the line it was taken off at */
      if (!n && isOff(p) && num(c.shown(p)) !== null) n = { at: seen, line: num(c.shown(p)), plays: false };
      var st = c.steps(mk, p), ok = n && num(n.line) !== null, e = n && n.ref || n, m = ok && e && (num(e.edge) !== null || num(e.chance) !== null) ? e : c.self(p) || {}, room = null;
      if (num(m.chance) !== null) room = roomOf(low(m.side) === side ? m.chance : 1 - m.chance, m.need, m.sd); else if (num(m.edge) !== null && m.need > 0) room = (side === "over" || side === "home" ? 1 : -1) * m.edge - m.need;
      /* the 60% on the line of now: counted by the engine on its own line; on any other line the saved reach says it, and a harder line that nobody has counted is not played */
      var cap = Array.isArray(m.reach) ? num(m.reach[h > 0 ? 0 : 1]) : null, by = ok && num(m.line) !== null ? h * (n.line - m.line) : 0;
      var holds = m.reach === undefined || Math.abs(by) < EPS || (cap !== null ? h * (n.line - cap) <= EPS : by < 0 && m.plays !== false);
      var w = judge({ side: side, first: first, open: opened(p), now: ok ? n.line : null, step: st[0], big: st[1], room: room, cap: cap, rule: holds, ref: { line: m.line }, plays: ok && n.plays !== null ? n.plays === true && low(n.side) === side : null });
      if (w) { w.m = m; w.at = ok ? n.at || 0 : 0; } return w;
    }
    /* the numbers of the pick on another line, from the answer m */
    function carry(m, side, line) {
      var h = hard(side), d = num(m.line) === null ? 0 : h * (line - m.line), same = Math.abs(d) < EPS, sgn = side === "over" || side === "home" ? 1 : -1, mine = low(m.side) === side, e = num(m.edge), k = num(m.chance), v = num(m.win), out = {};
      if (e !== null) { out.edge = sgn * (sgn * e - d); if (v !== null && mine && sgn * e > 0) out.chance = same ? v : phi(phiAt(v) * (sgn * e - d) / (sgn * e)); }
      if (k !== null) { if (!mine) k = 1 - k; out.chance = same ? k : m.sd > 0 ? phi(phiAt(k) - d / m.sd) : k; }
      if (same && mine && m.plays && m.grade) out.grade = m.grade; return out;
    }
    /* puts the pick on the line of this hour, or on NO PLAY; true when something changed */
    function step(p, n) {
      if (!c.move || c.quiet && c.quiet() || !(num(c.start(p)) > Date.now())) return false;
      var w = watch(p, n); if (!w || w.now === null) return false;
      var s = stand(w), first = opened(p), line = num(c.line(p)), at = w.at || Date.now(); if (first === null) first = line;
      if (!s.play) { if (isOff(p) && Math.abs((num(c.shown(p)) === null ? line : c.shown(p)) - s.line) < EPS) return false; c.move(p, { play: false, line: s.line, at: at, first: first }); return true; }
      if (!isOff(p) && Math.abs(s.line - line) < EPS) return false;
      c.move(p, Object.assign({ play: true, line: s.line, at: at, first: first, m: w.m }, carry(w.m || {}, w.side, s.line))); return true;
    }
    /* all open picks; one that is NO PLAY when its game starts goes out */
    function follow() {
      if (!c.move || c.quiet && c.quiet()) return false; var did = false, out = [];
      (c.picks() || []).slice().forEach(function (p) { if (!p || !c.open(p)) return; if (isOff(p) && num(c.start(p)) > 0 && c.start(p) <= Date.now()) out.push(p); else if (step(p)) did = true; });
      if (out.length && c.drop(out) !== false) did = true; return did;
    }
    /* a line as the picked side reads it */
    function say(p) { var s = low(c.side(p)); return function (v) { if (s !== "home" && s !== "away") return String(v); v = s === "away" ? -v : v; return (v > 0 ? "+" : "") + (v === 0 ? "0" : v); }; }
    function long(p, w) { w = w === undefined ? watch(p) : w; return w ? text(w, say(p), opened(p)) : ""; }
    /* the tiny line under a pick: the line it was published with, once the pick has left it */
    function few(p) { var o = opened(p); if (o === null && isOff(p)) o = num(c.line(p)); return o !== null && (isOff(p) || Math.abs(o - c.line(p)) > EPS) ? "Opening line " + say(p)(o) : ""; }
    /* the line in the box of a result of just now: this run is the newest answer, so the published pick follows it */
    function boxLine(me, n, ids) {
      var f = firstPick(ids, c.market(me)); if (!f) return ""; n = Object.assign({}, n, { at: Date.now() }); var t = long(f, watch(f, n)); if (step(f, n)) changed(); return t;
    }
    /* the markets of one game as every screen shows them: where a pick was published, it stands with its own line, side and chance. now(market): the newest answer when the caller has it */
    function publish(picks, ids, now) {
      locks = null; var held = null, list = (picks || []).map(function (m) {
        if (!m) return m; var mk = low(c.market(m)), own = m.fromTracked === true, f = own ? m : firstPick(ids, mk), n = now ? now(mk) || null : undefined, w, out, t;
        if (!f) return m;
        if (!own && n && step(f, n)) changed();
        w = watch(f, n); out = own ? Object.assign({}, m) : c.wear(m, f); out.published = true; out.lineNote = few(f); out.lineNoteLong = long(f, w);
        if (isOff(f) || w && !stand(w).play) { t = c.name(f); out = Object.assign(c.none(out), { pick: "NO PLAY", displayPick: "NO PLAY", heldPick: t, isLock: false }); out.noPlayReason = out.note = out.reason = t + ". " + (out.lineNoteLong || "NO PLAY at the line of now"); }
        else if (locked(f)) held = out;
        return out;
      }), plays = list.filter(function (m) { return m && c.plays(m) && !/^(lean\b|no play$)/i.test(String(m.displayPick || m.pick || "")); }), one = plays.indexOf(held) >= 0 ? held : strongest(plays);
      return list.map(function (m) { return m && !!m.isLock !== (m === one) ? Object.assign({}, m, { isLock: m === one }) : m; });
    }
    /* the small grey line under a pick in a table */
    function html(p) { var t = ""; try { t = few(p); } catch (_h) { t = ""; } return t ? '<div class="line-note" style="font-size:8px;font-weight:700;line-height:1.25;margin-top:2px;opacity:.75;white-space:normal">' + t.replace(/[&<>"]/g, "") + "</div>" : ""; }
    function any() { return (c.picks() || []).some(function (p) { return p && c.open(p); }); }
    /* changes when a pick of a game was published or taken away */
    function stamp(ids) { return openOf(ids).map(function (p) { return low(c.market(p)) + low(c.side(p)) + c.line(p) + (isOff(p) ? "no" : ""); }).sort().join(); }
    /* the tracker was drawn again: an open table follows it */
    var soon = 0; function changed() { if (soon || !c.redraw) return; soon = setTimeout(function () { soon = 0; try { if (follow()) c.save(); } catch (_f) {} try { c.redraw(); } catch (_r) {} }, 400); }
    /* the lines are looked at again every minute while the app is open */
    if (c.move && typeof document !== "undefined" && typeof window !== "undefined") setInterval(function () { if (!document.hidden && any()) changed(); }, 6e4);
    return { firstPick: firstPick, watch: watch, step: step, follow: follow, off: isOff, say: say, text: long, short: few, boxLine: boxLine, publish: publish, locked: locked, html: html, any: any, stamp: stamp, changed: changed };
  }
  return { page: page, roomOf: roomOf, judge: judge, stand: stand, open: open, text: text, firstOf: firstOf, hard: hard };
});
/* === LINE-WATCH END === */
