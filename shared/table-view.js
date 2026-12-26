/* === TABLE-VIEW BEGIN === */
/* the same text in all five engines: shared/table-view.js */
/* Design (owner's order of 24 Dec 2026): the engines look the same. What stands in the cells of the output table, of Tracked Picks, of the report and in the "why" box
   is written here once; an engine only gives its own numbers, names and unit. Basketball is the model. */
(function (root, make) { var m = make(root); if (typeof module === "object" && module.exports) module.exports = m; root.TableView = m; })(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";
  var fin = function (v) { return (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var plus = function (t) { return /^-0(\.0+)?$/.test(t) ? t.slice(1) : Number(t) > 0 ? "+" + t : t; };
  function num(v) { return fin(v) ? Number(v).toFixed(1).replace(/^-(0\.0)$/, "$1") : "NaN"; }
  /* one decimal; two only where one would read the same as the needed edge although it is not the same */
  function edge(v, need) {
    if (!fin(v)) return "NaN"; var x = Number(v), n = fin(need) ? Math.abs(Number(need)) : NaN, a = Math.abs(x), d = 1;
    while (d < 6 && a.toFixed(d) === n.toFixed(d) && Math.abs(a - n) > 1e-6) d++;
    return plus(x.toFixed(d));
  }
  /* a handicap line with its sign, "-5.5" or "+5.5" */
  function hcp(v) { return fin(v) ? plus(String(Math.round(Number(v) * 100) / 100)) : ""; }
  function team(name, line) { return String(name || "") + (fin(line) ? " " + hcp(line) : ""); }
  /* a handicap pick with the name of the team. line = the line from the home side */
  function hcpPick(side, home, away, line) { var h = /^(home|a|team_a)$/i.test(String(side || "")); return team(h ? home || "Home" : away || "Away", fin(line) ? (h ? 1 : -1) * Number(line) : null); }
  /* the side a handicap or a winner is played on, HOME or AWAY; in brackets the side it leans to while it is no play. By how much stands in the "why" box. */
  function side(home, noPlay) { var w = home ? "HOME" : "AWAY"; return noPlay ? "(" + w + ")" : w; }
  function margin(v, home, away) { if (!fin(v)) return "NaN"; var x = Number(v); return Math.abs(x) < 0.05 ? "level" : (x > 0 ? home : away) + " by " + Math.abs(x).toFixed(1); }
  /* the score of a settled pick, always "110 - 98"; what an older version saved in its own words is read too */
  function score(t) {
    var s = String(t == null ? "" : t).trim(); if (!s || /^(void|nan)$/i.test(s)) return "";
    var m = /^(?:Team [AB] covers|Push)\s*\((\d+)\s*-\s*(\d+)/i.exec(s) || /^(\d+)\s*[-:]\s*(\d+)(?:\s*\(.*\))?$/.exec(s);
    return m ? m[1] + " - " + m[2] : s;
  }
  function isVoid(p) { var st = String(p && p.resultStatus || "").toLowerCase(); return st === "void" || st === "push" && /^void$/i.test(String(p.actualScore || "").trim()); }
  function word(p) { return isVoid(p) ? "VOID" : String(p && p.resultStatus || "pending").toUpperCase(); }
  function scoreHtml(t) { t = score(t); return t ? '<div class="tracker-status-score" style="font-size:9px; font-weight:800; line-height:1.15; margin-top:2px; color:inherit; opacity:0.95;">' + esc(t) + "</div>" : ""; }
  /* the line above Tracked Picks. c = { live, pending, wins, losses, pushes, voids, waiting (open, but no longer in the table) } */
  function counts(c) {
    var n = function (v, one, more) { return " • " + v + " " + (v === 1 ? one : more); };
    return c.live + " live • " + c.pending + " pending" + n(c.wins, "win", "wins") + n(c.losses, "loss", "losses") + (c.pushes ? n(c.pushes, "push", "pushes") : "") + (c.voids ? n(c.voids, "void", "voids") : "") + (c.waiting ? " • " + c.waiting + " awaiting final score" : "");
  }
  /* a pick stands in the table until ten hours after the start of its game, open or settled; the report, the archive and the counts keep it */
  var STAY = 10 * 36e5;
  function onPage(start, now) { return !(Number(start) > 0) || (now || Date.now()) - Number(start) < STAY; }
  /* no result eight hours after the start: the row says so while it still stands in the table, so it can be settled by hand */
  /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function stale(start, now) { return Number(start) > 0 && (now || Date.now()) - Number(start) > 8 * 36e5; }
  function empty(saved, kind) { return !saved ? "No tracked picks saved yet." : kind && kind !== "all" ? "No picks of this kind. Tap All to see the others." : "No live/recent picks in this window. Older picks are still saved: tap 📊 to see them."; }
  /* the lines of the "why" box. x = { lockWhy, grade, noPlay (why it is no play), chance (0 to 1), h2h, form, games, projection, line, edge, unit, required, more } */
  function why(x) {
    var out = [], r = String(x.noPlay || "").split(/(?<=[.])\s+(?=[A-Z])/)[0].trim().replace(/\.$/, "").replace(/^NO PLAY\s*—\s*/, ""), h = x.h2h;
    if (x.lockWhy) out.push(String(x.lockWhy));
    out.push("Grade: " + (x.grade ? (/^[ABC]$/.test(String(x.grade)) ? x.grade : "—") + (fin(x.chance) && Number(x.chance) > 0 ? " · win chance " + (Number(x.chance) * 100).toFixed(1) + "%" : "") : "NO PLAY" + (r ? " — " + r : "")));
    out.push("H2H check: " + (!h || h === "NONE" ? "no meetings to check, the form decides alone" : h === "GAP" ? "the list of past meetings did not load completely, no pick" : h === "OFF" ? "not checked"
      : Number(h.hits) + "/" + Number(h.used) + " same-market meetings" + (h.need ? " (needed " + Number(h.need) + ")" : "") + " — " + h.result));
    if (x.form && x.form.text) out.push("Form check: last ten " + (x.games || "games") + ", " + x.form.text + " — " + (x.form.status === "PASS" ? "passed" : x.form.status === "FAIL" ? "failed" : "not enough games"));
    var t = x.projection && x.projection !== "NaN" ? "Projection " + x.projection : ""; if (x.line) t += (t ? " vs line " : "Line ") + x.line; if (x.edge && x.edge !== "NaN") t += (t ? " · edge " : "Edge ") + x.edge + (x.unit || "");
    if (t) out.push(t);
    out.push("Required: " + (x.required || "—"));
    return out.concat(x.more || []).filter(Boolean);
  }
  /* a tap, Enter or Space on the prediction opens and closes its box */
  function toggle(el, box) {
    el.style.cursor = "pointer"; el.tabIndex = 0; el.setAttribute("role", "button"); el.setAttribute("aria-expanded", "false");
    var go = function (e) { e.stopPropagation(); box.open = !box.open; el.setAttribute("aria-expanded", box.open ? "true" : "false"); };
    el.addEventListener("click", go); el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
  }
  return { num: num, edge: edge, hcp: hcp, team: team, hcpPick: hcpPick, side: side, margin: margin, score: score, isVoid: isVoid, word: word, scoreHtml: scoreHtml, counts: counts, onPage: onPage, stale: stale, empty: empty, why: why, toggle: toggle };
});
/* === TABLE-VIEW END === */
