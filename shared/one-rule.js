/* === ONE-RULE BEGIN === */
/* Design: the rule of the engine, the same in all five (shared/one-rule.js, copied into the page as it is), by the owner's orders of 23 Dec 2026.
   Hard: a pick stays only when the meetings (up to 10) AND the recent form (the last 10 games) stand behind it, on the same market, the same line and the same side, 60% each. One of them against
   it: no play. Fewer than two meetings that decide: the form decides alone. A market of both teams (total, a half, a period, handicap, winner) asks the last ten of both; a market of one team only
   that team's own. A game that ended exactly on the line says nothing and is left out. A team with fewer than MIN games that decide is not known well enough, and there is no pick.
   Normal: both checks are shown, neither stops a pick. The page always starts in Hard, the choice is never saved, and the background run is always Hard.
   tag(): saved with a prediction, so one made in the other mode or under an older rule is not shown as if it were this one. */
(function (root) {
  "use strict";
  var MEETINGS = 10, FORM = 10, MIN = 5, ID = "meetings-form-1", mode = "hard";
  function num(v) { if (v && typeof v === "object" && !Array.isArray(v)) v = v.value; return typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Number(v) : NaN; }
  /* how many of n deciding games must stand behind the pick: 2 of 2, 2 of 3, 3 of 4, 3 of 5, 4 of 6, 5 of 7, 5 of 8, 6 of 9, 6 of 10 */
  function need(n) { n = Math.floor(Number(n)); return !(n >= 2) ? NaN : n > 5 ? Math.ceil(0.6 * n - 1e-9) : Math.min(Math.max(n - 1, 2), 3); }
  /* values: newest first. side OVER or UNDER the line; for a handicap or a winner the margins seen from the picked team, OVER minus its handicap */
  function count(values, line, side, max) {
    var l = (Array.isArray(values) ? values : []).map(num).filter(isFinite).slice(0, max), hits = 0, pushes = 0;
    l.forEach(function (v) { if (Math.abs(v - line) < 1e-9) pushes++; else if ((v > line) === (side === "OVER")) hits++; });
    var decided = l.length - pushes; return { used: l.length, hits: hits, pushes: pushes, decided: decided, required: decided >= 2 ? need(decided) : null };
  }
  /* the last ten games. teams: { A: values, B: values }, or only the one team of a team market. PASS when every one of them stands behind the pick, FAIL when one does not, UNAVAILABLE when one
     has too few games */
  function form(teams, line, side) {
    line = num(line); side = String(side || "").toUpperCase(); var keys = Object.keys(teams || {}), out = { status: "UNAVAILABLE", A: null, B: null, text: "no line or side to check" };
    if (!isFinite(line) || side !== "OVER" && side !== "UNDER" || !keys.length) return out;
    var few = false, bad = false; keys.forEach(function (k) { var t = out[k] = count(teams[k], line, side, FORM); if (t.decided < MIN) few = true; else if (t.hits < t.required) bad = true; });
    out.status = few ? "UNAVAILABLE" : bad ? "FAIL" : "PASS";
    out.text = keys.map(function (k) { var t = out[k]; return "Team " + k + " " + t.hits + "/" + t.decided + (t.decided < MIN ? " (" + MIN + " games needed)" : " (needs " + t.required + ")"); }).join(", ");
    return out;
  }
  /* the two together: "" when nothing stands in the way, else what does. met: the engine's own answer on the meetings { status, decided }; GAP: the list could not be loaded, which is not the
     same as never having met, so there is no pick; else anything but FAIL, or fewer than two that decide, says nothing */
  function agree(met, frm) { met = met || {}; return met.status === "GAP" ? "meetings" : String(met.status || "").toUpperCase() === "FAIL" && !(Number(met.decided) < 2) ? "meetings" : frm && frm.status === "PASS" ? "" : "form"; }
  /* Design (owner's order of 24 Dec 2026): the 60% are counted again whenever the line moves. So every prediction keeps how far its line may go: reach = [up, down]. up: the highest line at which the
     side stands that a higher line makes harder (OVER; the away side of a handicap), down: the lowest line for the other side. ok(line, up) is the engine's own check, true when the rule holds.
     Lines with a half only, 60 steps to each side; beyond them the last one looked at is told, and a side that never stands gets a line nobody offers. */
  function reach(line, ok) {
    var mid = Math.floor(num(line)) + 0.5; if (!isFinite(mid)) return null;
    var last = function (h) { if (!ok(mid - 60 * h, h > 0)) return mid - 61 * h; if (ok(mid + 60 * h, h > 0)) return mid + 60 * h; var a = -60, b = 60; while (b - a > 1) { var c = Math.floor((a + b) / 2); if (ok(mid + c * h, h > 0)) a = c; else b = c; } return mid + a * h; };
    return [last(1), last(-1)];
  }
  function hard() { return mode === "hard"; }
  function paint() {
    var b = typeof document !== "undefined" && document.getElementById("engineMode"); if (!b) return;
    b.dataset.mode = mode; b.textContent = hard() ? "Hard" : "Normal"; b.setAttribute("aria-pressed", hard() ? "false" : "true");
    b.title = hard() ? "Hard: the meetings and the recent form must both back a pick, 60% each. Without meetings the form decides. Tap for Normal." : "Normal: both checks are only shown. Tap for Hard. The page always starts in Hard.";
    b.setAttribute("aria-label", b.title);
  }
  function setMode(m) { m = m === "normal" ? "normal" : "hard"; if (m === mode) return mode; mode = m; paint(); try { document.dispatchEvent(new CustomEvent("engine-mode", { detail: m })); } catch (_e) {} return mode; }
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", function (e) { if (e.target && e.target.id === "engineMode") setMode(hard() ? "normal" : "hard"); });
    document.addEventListener("DOMContentLoaded", paint);
  }
  root.engineRule = Object.freeze({ id: ID, MEETINGS: MEETINGS, FORM: FORM, MIN: MIN, need: need, count: count, form: form, agree: agree, reach: reach, hard: hard, mode: function () { return mode; }, setMode: setMode, paint: paint, tag: function () { return hard() ? ID : ID + "-n"; } });
})(typeof window !== "undefined" ? window : globalThis);
/* === ONE-RULE END === */
