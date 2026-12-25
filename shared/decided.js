/* === DECIDED BEGIN === */
/* the same text in all engines: shared/decided.js */
/* Design (owner's order of 24 Dec 2026): a bet is settled as soon as its market is decided, not only when the whole game is over, and never wrongly.
   Decided means: (1) the count has gone past the line (points, goals and games only go up, so OVER has won and UNDER has lost), or (2) the part of the game the bet is on has ended.
   One look at a live score is not enough, because a score can be taken back or read wrongly: the same must stand in a second look a minute later. Only a part that has ended,
   with points in the next part already and all part scores adding up to the total, counts at the first look.
   After that the pick is still followed: when two looks a minute apart say it was wrong it is open again, and the final score checks every such result once more. */
(function (root, make) { var m = make(); if (typeof module === "object" && module.exports) module.exports = m; root.Decided = m; })(typeof window !== "undefined" ? window : globalThis, function () {
  var GAP = 60000, KEEP = 900, seen = new Map(), due = [];
  function num(v) {
    var x = v && typeof v === "object" ? (v.value != null ? v.value : v.displayValue) : v;
    if (typeof x === "string" ? !/^\s*\d+(\.0+)?\s*$/.test(x) : typeof x !== "number") return NaN;
    x = Number(x); return Number.isInteger(x) && x >= 0 ? x : NaN;
  }
  /* what the count n says about a bet: "" while it is open. over = the part is over, so nothing more is added */
  function grade(side, line, n, over) {
    var s = String(side || "").trim().toUpperCase(), l = typeof line === "number" && isFinite(line) ? line : typeof line === "string" && line.trim() !== "" && isFinite(Number(line)) ? Number(line) : NaN;
    if ((s !== "OVER" && s !== "UNDER") || !Number.isFinite(l) || !Number.isFinite(n) || n < 0) return "";
    if (n > l) return s === "OVER" ? "win" : "loss";
    if (!over) return "";
    return n === l ? "push" : s === "UNDER" ? "win" : "loss";
  }
  /* two looks at least a minute apart that say the same (what); n = a count that may only grow in between */
  function sure(key, what, n, at) {
    var now = Number(at) || Date.now(), s = seen.get(key);
    if (!s || s.what !== what || (Number.isFinite(n) && n < s.n)) {
      seen.delete(key); if (seen.size >= KEEP) seen.delete(seen.keys().next().value);
      seen.set(key, { what: what, n: Number.isFinite(n) ? n : 0, at: now }); again(now + GAP); return false;
    }
    if (Number.isFinite(n)) s.n = n;
    return now - s.at >= GAP;
  }
  function forget(key) { seen.delete(key); }
  /* the next look is made as soon as the minute is over, not at the next usual time */
  function again(at) { due.push(at); if (due.length > 200) due.shift(); }
  function wait(usual, at) {
    var now = Number(at) || Date.now(), w = Number(usual);
    due = due.filter(function (t) { return t + 400 > now; });
    due.forEach(function (t) { w = Math.min(w, Math.max(1000, t + 500 - now)); });
    return w;
  }
  /* the scores of a running game: h and a are the points of each part, H and A the totals, part = the part being played, of = the regular parts.
     read(from, to) counts the parts from..to (1 = the first): { h, a, n, over, firm } or null when the numbers do not fit together. Parts not started count as nothing. */
  function game(g) {
    var part = Number(g && g.part) || 0, h = (g && g.h || []).map(num), a = (g && g.a || []).map(num), H = num(g && g.H), A = num(g && g.A), of = Number(g && g.of) || 0;
    var add = function (x, i, j) { return x.slice(i, j).reduce(function (p, c) { return p + c; }, 0); };
    if (part < 1 || h.length !== a.length || !Number.isInteger(H) || !Number.isInteger(A)) return null;
    if (h.slice(0, part).concat(a.slice(0, part)).some(function (x) { return !Number.isInteger(x); })) return null;
    var th = add(h, 0, part), ta = add(a, 0, part), whole = h.length >= part && th === H && ta === A;
    return {
      whole: whole,
      read: function (from, to) {
        if (th > H || ta > A || !(from >= 1 && to >= from) || h.length < Math.min(part, to)) return null;
        var end = Math.min(part, to), x = add(h, from - 1, end), y = add(a, from - 1, end), over = part > to;
        return { h: x, a: y, n: x + y, over: over, firm: over && whole && add(h, to, part) + add(a, to, part) > 0 };
      },
      /* the whole game: the smaller of the total and the sum of the parts, so a late or a wrong book never counts a point too many */
      total: function () { return h.length ? { h: Math.min(th, H), a: Math.min(ta, A), n: Math.min(th, H) + Math.min(ta, A), over: false, firm: false } : { h: H, a: A, n: H + A, over: false, firm: false }; },
      /* the regular time has ended in a draw and more time is being played */
      extra: function () { return of > 0 && part > of && h.length >= of && th === H && ta === A && add(h, 0, of) === add(a, 0, of); }
    };
  }
  return { GAP: GAP, num: num, grade: grade, sure: sure, forget: forget, again: again, wait: wait, game: game, clear: function () { seen.clear(); due = []; } };
});
/* === DECIDED END === */
