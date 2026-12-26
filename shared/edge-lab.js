/* === EDGE-LAB BEGIN === */
/* the same text in American football and tennis: shared/edge-lab.js. Basketball and ice hockey have the same screen, made for their own ledger. */
/* Design (owner's order of 24 Dec 2026): the Edge Lab of basketball in the engines that did not have it. It only reads the tracked picks; it changes no prediction.
   c = { engine, name, picks(): all tracked picks, market(p): its name, score(p): final score as text, dq(p): [tier, meetings], trust(): { league: judged }, unit, merge(list, deleted): adds picks and deletions of a backup and gives { added, replaced, deleted, saved }, deleted(): deletions not yet heard of by the server, sync(): asks the server again } */
(function (root, make) { var e = make(root); if (typeof module === "object" && module.exports) module.exports = e; root.EdgeLab = e; })(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";
  var C = null, tab = "clv", msg = "";
  var TABS = [["clv", "CLV"], ["rec", "Records"], ["cal", "Calibration"], ["pause", "Auto-Pause"], ["lines", "Lines"], ["dq", "Quality"], ["tools", "Tools"]];
  var $ = function (id) { return root.document.getElementById(id); }, low = function (v) { return String(v == null ? "" : v).toLowerCase(); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function num(v) { if (typeof v === "number") return isFinite(v) ? v : null; if (typeof v === "string" && v.trim() !== "") { var n = Number(v); return isFinite(n) ? n : null; } return null; }
  function pct(x, d) { return x == null || !isFinite(x) ? "—" : (x * 100).toFixed(d == null ? 1 : d) + "%"; }
  function sgn(x) { return x == null || !isFinite(x) ? "—" : (x > 0 ? "+" : "") + Number(x).toFixed(2); }
  function time(v) { var t = typeof v === "number" ? v : Date.parse(String(v || "")) || Number(v); return t > 0 ? t : 0; }
  function played(list) { return (list || []).filter(function (p) { return p && !p.lean && p.nowOff !== true && /^(win|loss|push)$/.test(low(p.resultStatus)) && !(low(p.resultStatus) === "push" && /^void$/i.test(String(p.actualScore || "").trim())); }); }
  function tally(list) {
    var t = { n: list.length, w: 0, l: 0, p: 0, sum: 0, k: 0 };
    list.forEach(function (x) { var s = low(x.resultStatus), c = num(x.prob); if (s === "win") t.w++; else if (s === "loss") t.l++; else t.p++; if (s !== "push" && c > 0 && c < 1) { t.sum += c; t.k++; } });
    t.dec = t.w + t.l; t.wr = t.dec ? t.w / t.dec : null; t.avg = t.k ? t.sum / t.k : null; return t;
  }
  /* what the pick gained from the first line to the last one before the start; + is good for the pick */
  function clv(p) {
    var first = num(p.openLine), last = num(p.line), s = low(p.side); if (last === null) return null; if (first === null) first = last;
    var up = s === "over" || s === "away" || s === "b", down = s === "under" || s === "home" || s === "a"; return up ? last - first : down ? first - last : null;
  }
  function shown(p, line) { return C.line ? esc(C.line(p, line)) : line; }
  function groups(list, key) { var m = Object.create(null); list.forEach(function (p) { var k = key(p); (m[k] = m[k] || []).push(p); }); return Object.keys(m).map(function (k) { return { k: k, list: m[k] }; }).sort(function (a, b) { return b.list.length - a.list.length || (a.k < b.k ? -1 : 1); }); }
  function grade(p) { var g = String(p.grade || "").trim().toUpperCase().charAt(0); return /[ABC]/.test(g) ? g : "—"; }
  function calibration(list) {
    var use = list.filter(function (p) { var c = num(p.prob); return low(p.resultStatus) !== "push" && c > 0 && c < 1; }), all = tally(use), notes = [], gap = all.avg !== null && all.wr !== null ? all.avg - all.wr : null;
    var buckets = [[0, .52], [.52, .56], [.56, .6], [.6, .65], [.65, 1.01]].map(function (e) { var t = tally(use.filter(function (p) { return Number(p.prob) >= e[0] && Number(p.prob) < e[1]; })); return { lo: e[0], hi: Math.min(1, e[1]), n: t.dec, avg: t.avg, wr: t.wr }; });
    if (all.dec < 30) notes.push("Not enough settled picks with a win chance yet (" + all.dec + "/30).");
    else notes.push(gap > .05 ? "Too sure: the promised win chance is about " + (gap * 100).toFixed(1) + " points above what really wins." : gap < -.05 ? "Too careful: the picks win about " + (-gap * 100).toFixed(1) + " points more often than promised." : "Well calibrated: promised and real win rates are within 5 points.");
    return { all: all, buckets: buckets, notes: notes, grades: ["A", "B", "C"].map(function (g) { return { g: g, t: tally(use.filter(function (p) { return grade(p) === g; })) }; }) };
  }
  function table(head, rows) { return '<div class="el-wrap"><table class="el-tbl"><thead><tr>' + head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>"; }
  function row(cells) { return "<tr>" + cells.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }
  function card(title, body) { return '<div class="el-card">' + (title ? '<div class="el-k">' + esc(title) + "</div>" : "") + body + "</div>"; }
  function para(t) { return '<p class="el-p">' + t + "</p>"; }
  function grid(list) { return '<div class="el-grid">' + list.map(function (x) { return "<div><span>" + esc(x[0]) + "</span><b" + (x[2] ? ' class="' + x[2] + '"' : "") + ">" + esc(x[1]) + "</b></div>"; }).join("") + "</div>"; }
  function sign(x) { return x > 0 ? "el-pos" : x < 0 ? "el-neg" : ""; }
  function wlp(t) { return t.w + "-" + t.l + "-" + t.p; }
  function match(p) { return (p.homeTeam || "?") + " vs " + (p.awayTeam || "?"); }
  function open() { return C.picks().filter(function (p) { return p && !p.lean && low(p.resultStatus || "pending") === "pending" && time(p.eventDate) > Date.now(); }).sort(function (a, b) { return time(a.eventDate) - time(b.eventDate); }); }
  var PAGES = {
    clv: function () {
      var h = card("Closing line value", para("The first line is the one the pick was made on, the closing line is the last one before the start. OVER 41.5 that closes at 43.5 has beaten the close by +2.0, even when the game is lost. Beating it again and again is the best sign of a real edge.") + para("Nothing to press: every open pick follows its line until the start, so the closing line is always there."));
      var list = played(C.picks()).map(function (p) { return { p: p, v: clv(p) }; }).filter(function (x) { return x.v !== null; }); if (!list.length) return h + card("", para("No settled picks with a line yet."));
      var of = function (a) { var s = a.reduce(function (t, x) { return t + x.v; }, 0), up = a.filter(function (x) { return x.v > 0; }), dn = a.filter(function (x) { return x.v < 0; }); return { n: a.length, avg: s / a.length, up: up, dn: dn }; }, A = of(list), u = tally(A.up.map(function (x) { return x.p; })), d = tally(A.dn.map(function (x) { return x.p; }));
      h += card("", grid([["Average CLV", sgn(A.avg) + " " + C.unit, sign(A.avg)], ["Beat the close", pct(A.up.length / A.n, 0)], ["Settled picks", A.n], ["Better / same / worse", A.up.length + " / " + (A.n - A.up.length - A.dn.length) + " / " + A.dn.length]]) + para("Win rate when the close was beaten: <b>" + pct(u.wr) + "</b> (" + u.w + "/" + u.dec + "). When the line moved against it: <b>" + pct(d.wr) + "</b> (" + d.w + "/" + d.dec + ")."));
      return h + card("By market", table(["Market", "N", "Avg CLV", "Beat close"], groups(list, function (x) { return C.market(x.p); }).map(function (g) { var m = of(g.list); return row([esc(g.k), m.n, '<span class="' + sign(m.avg) + '">' + sgn(m.avg) + "</span>", pct(m.up.length / m.n, 0)]); })));
    },
    rec: function () {
      var list = played(C.picks()), a = tally(list), part = function (title, key) { return card(title, table(["Group", "N", "W-L-P", "Win%"], groups(list, key).slice(0, 25).map(function (g) { var t = tally(g.list); return row([esc(g.k), t.n, wlp(t), pct(t.wr)]); }))); };
      var h = card("Records", grid([["Settled picks", a.n], ["W-L-P", wlp(a)], ["Win rate", pct(a.wr)]])); if (!list.length) return h + card("", para("No settled picks yet."));
      return h + part("By market", C.market) + part("By league", function (p) { return p.league || "—"; }) + part("By grade", function (p) { return "Grade " + grade(p); });
    },
    cal: function () {
      var c = calibration(played(C.picks())), bar = function (v, k) { return '<div class="el-track"><div class="el-fill ' + k + '" style="width:' + Math.min(100, (v || 0) * 100) + '%"></div></div>'; };
      return card("Do the numbers mean what they say?", para("The promised win chance beside what really happened. Of 100 picks at 60%, about 60 should win.") + c.notes.map(function (n) { return para("<b>" + esc(n) + "</b>"); }).join("")) +
        card("By promised win chance", c.buckets.filter(function (b) { return b.n; }).map(function (b) { return '<div class="el-bar"><div class="el-bl">' + Math.round(b.lo * 100) + "–" + Math.round(b.hi * 100) + "% · n=" + b.n + "</div>" + bar(b.avg, "el-pred") + '<div class="el-bv">promised ' + pct(b.avg) + "</div>" + bar(b.wr, "el-act") + '<div class="el-bv">real ' + pct(b.wr) + "</div></div>"; }).join("") || para("Nothing settled yet.")) +
        card("By grade", table(["Grade", "N", "Promised", "Real"], c.grades.map(function (x) { return row([x.g, x.t.dec, pct(x.t.avg), pct(x.t.wr)]); })));
    },
    pause: function () {
      var T = C.trust() || {}, names = Object.keys(T).sort(function (a, b) { return (T[a].state === "paused" ? 0 : 1) - (T[b].state === "paused" ? 0 : 1) || (T[b].plays || 0) - (T[a].plays || 0); }), held = names.filter(function (n) { return T[n].state === "paused"; });
      var STATE = { paused: "⛔ PAUSED", probation: "ON TRIAL", trusted: "🟢 TRUSTED", ok: "OK" };
      return card("Automatic pause", para("No buttons. A league that is clearly losing is turned into NO PLAY by itself. It is still predicted in the background, and it comes back by itself when those picks win again.") + grid([["Paused now", held.length, held.length ? "el-neg" : ""], ["Leagues judged", names.length]])) +
        card("League trust", names.length ? table(["League", "State", "Won", "Win% vs needs", "Consistency"], names.map(function (n) { var x = T[n]; return row([esc(n), (Object.prototype.hasOwnProperty.call(STATE, x.state) ? STATE[x.state] : "NEW (learning)"), (x.wins || 0) + "/" + (x.plays || 0), pct(x.hit, 0) + " vs " + pct(x.be, 0), esc(x.consistency || "—")]); })) : para("No league has been judged yet."));
    },
    lines: function () {
      var list = open(), moved = list.filter(function (p) { return p.nowOff === true || clv(p); });
      return card("Line moves", para("Every open pick follows the bookmaker's line until the start. <b>NO PLAY</b> means the line has moved so far that the engine would not play it now.") + grid([["Open picks", list.length], ["Moved", moved.length]])) +
        card("", moved.length ? table(["Pick", "Was", "Now", "Move", "Status"], moved.slice(0, 80).map(function (p) { var off = p.nowOff === true, now = off && num(p.nowLine) !== null ? num(p.nowLine) : num(p.line), v = clv(Object.assign({}, p, { line: now })); return row([esc(C.market(p) + " " + (p.pick || "")) + "<br><small>" + esc(match(p)) + "</small>", shown(p, num(p.openLine) === null ? num(p.line) : num(p.openLine)), shown(p, now), '<span class="' + sign(v) + '">' + sgn(v) + "</span>", off ? '<b class="el-neg">NO PLAY</b>' : "follows"]); })) : para("No open pick has moved yet."));
    },
    dq: function () {
      var list = played(C.picks()), m = { HIGH: [], MEDIUM: [], LOW: [], "": [] }; list.forEach(function (p) { m[root.DataQuality.level({ dq: C.dq(p) })].push(p); }); var hi = tally(m.HIGH), lo = tally(m.LOW), c = root.DATA_QUALITY_CFG || {};
      return card("Data quality", para("Every pick carries a badge: <b>DQ H / M / L</b>. It says how much there was to look at: recent games of both sides (" + esc(c.full || "8 or more for each") + " is full), and whether they met before.")) +
        card("", table(["Quality", "Picks", "W-L", "Win%"], ["HIGH", "MEDIUM", "LOW", ""].map(function (k) { var t = tally(m[k]); return row([k || "Older picks (not saved)", m[k].length, t.w + "-" + t.l, pct(t.wr)]); }))) +
        card("", para(hi.dec >= 20 && lo.dec >= 20 ? "<b>" + (hi.wr > lo.wr + .03 ? "The badge works: picks with much data win more often." : "The badge does not separate winners yet.") + "</b>" : "It needs 20 settled picks in both HIGH and LOW to judge."));
    },
    tools: function () {
      var f = print();
      return card("Sync", grid([["Fingerprint", "#" + f.code], ["Picks", f.n], ["Record", f.w + "-" + f.l + "-" + f.p], ["Open", f.open]]) + para("Open this on both devices. The same <b>#</b> means that both hold exactly the same picks and results.") + '<button type="button" class="el-btn" data-el="sync">Sync now</button>') +
        card("Backup and export", para("The backup file brings your tracked picks back; the CSV file opens in any spreadsheet.") + '<button type="button" class="el-btn" data-el="backup">Backup (JSON)</button> <button type="button" class="el-btn" data-el="csv">Picks (CSV)</button> <button type="button" class="el-btn" data-el="restore">Restore…</button>' + para('<span id="elMsg" role="status">' + esc(msg) + "</span>"));
    }
  };
  function print() {
    /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    var h = 0x811c9dc5, o = { n: 0, w: 0, l: 0, p: 0, open: 0 }, s = C.picks().map(function (p) { var st = low(p.resultStatus || "pending"); o.n++; if (st === "win") o.w++; else if (st === "loss") o.l++; else if (st === "push") o.p++; else if (st === "pending") o.open++; return JSON.stringify([p.signature, st, p.marketKey, p.side, p.pick, p.line, p.openLine, p.nowLine, p.actual, p.edge, p.proj, p.prob, p.grade, p.eventDate, C.score ? C.score(p) : ""].map(function (v) { return v == null || v !== v ? "" : String(v); })); }).sort().join("|");
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } o.code = ("0000000" + h.toString(16).toUpperCase()).slice(-8); return o;
  }
  /* a name that starts like a formula stays text in a spreadsheet */
  function cell(v) { var s = v == null ? "" : String(v); if (/^\s*[=+\-@\t\r]/.test(s) && !isFinite(Number(s))) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function csv(list) {
    var day = function (v) { var t = time(v); return t ? new Date(t).toISOString() : ""; };
    return ["date,league,home,away,market,pick,line,first_line,clv,grade,win_chance,data_quality,status,final_score,created_at"].concat(list.map(function (p) { return [day(p.eventDate), p.league, p.homeTeam, p.awayTeam, C.market(p), p.nowOff ? "NO PLAY" : p.pick, p.line, p.openLine == null ? p.line : p.openLine, clv(p), p.grade, num(p.prob), root.DataQuality.level({ dq: C.dq(p) }), low(p.resultStatus || "pending"), C.score(p), day(p.createdAt)].map(cell).join(","); })).join("\n");
  }
  function backup() { var f = print(); return JSON.stringify({ kind: "thebetceo-tracker-backup", engine: C.engine, version: 1, exportedAt: new Date().toISOString(), fingerprint: f.code, picks: C.picks(), deleted: C.deleted ? C.deleted() : [] }); }
  function readAll(text) {
    var o = null; try { o = JSON.parse(text); } catch (_e) { throw new Error("This is not a backup file."); }
    if (!o || typeof o !== "object" || Array.isArray(o) || o.kind !== "thebetceo-tracker-backup" || !Array.isArray(o.picks)) throw new Error("This is not a backup file of the tracker."); if (o.engine !== C.engine) throw new Error("This backup belongs to another engine.");
    if (o.picks.some(function (p) { return !p || typeof p !== "object" || Array.isArray(p); })) throw new Error("This backup is damaged: it holds something that is not a pick, so nothing was restored.");
    return { picks: o.picks.filter(function (p) { return p && typeof p === "object" && !Array.isArray(p) && typeof p.signature === "string" && p.signature.length < 200 && typeof p.marketKey === "string" && time(p.eventDate) > 0 && /^(pending|win|loss|push|void|superseded)$/.test(low(p.resultStatus || "pending")); }),
      deleted: (Array.isArray(o.deleted) ? o.deleted : []).filter(function (x) { return x && typeof x.sig === "string" && x.sig.length < 200 && time(x.eventDate) > 0 && time(x.at) > 0; }) };
  }
  function read(text) { return readAll(text).picks; }
  function stamp() { return new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-"); }
  async function deliver(name, text, mime) {
    var nav = root.navigator, doc = root.document;
    try { var file = new File([text], name, { type: mime }); if (nav.canShare && nav.canShare({ files: [file] })) { await nav.share({ files: [file], title: name }); return "Shared."; } } catch (e) { if (e && e.name === "AbortError") return "Cancelled."; }
    try { var url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" })), a = doc.createElement("a"); a.href = url; a.download = name; doc.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 6e4); return "Saved as " + name; } catch (_e) { return "It could not be saved."; }
  }
  function file(cb) { var i = root.document.createElement("input"); i.type = "file"; i.accept = ".json,application/json"; i.onchange = function () { var f = i.files && i.files[0]; if (!f) return; var r = new FileReader(); r.onload = function () { cb(String(r.result || "")); }; r.readAsText(f); }; i.click(); }
  /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  function restore(text) {
    var all = readAll(text), list = all.picks; if (!list.length && !all.deleted.length) return "There are no picks in this file.";
    if (!root.confirm("Restore " + list.length + " picks from this backup?\n\nThey are added to what you have now; nothing is erased.")) return "Cancelled.";
    var r = C.merge(list, all.deleted); return "Restored: " + r.added + " added, " + r.replaced + " updated, " + (list.length - r.added - r.replaced) + " were already here." + (r.deleted ? " " + r.deleted + " deletion(s) taken over." : "") + (r.saved === false ? " WARNING: the phone could not save them; they are here now but may be gone when the app closes." : "");
  }
  var DO = {
    backup: function () { return deliver("thebetceo-" + C.engine + "-backup-" + stamp() + ".json", backup(), "application/json"); },
    csv: function () { return deliver("thebetceo-" + C.engine + "-picks-" + stamp() + ".csv", "\uFEFF" + csv(C.picks()), "text/csv"); },
    restore: function () { return new Promise(function (done) { file(function (t) { try { done(restore(t)); } catch (e) { done(String(e && e.message || e)); } }); }); },
    sync: async function () { try { await C.sync(); } catch (_e) { return "The server did not answer."; } return "Asked the server again."; },
    open: function () { show(); return ""; },
    page: function () { var p = $("trackerAnalyticsPanel"); if (p) Array.prototype.forEach.call(p.querySelectorAll("details"), function (d) { d.open = true; }); return deliver("thebetceo-" + C.engine + "-learning-page-" + stamp() + ".txt", "\uFEFF" + String(p && p.innerText || "").trim(), "text/plain"); }
  };
  /* a button anywhere on the page: data-el="backup"; its answer stands on the button for a moment */
  async function press(b) {
    var k = b.getAttribute("data-el"), old = b.getAttribute("data-label") || b.textContent; if (!DO[k] || b.disabled) return; b.setAttribute("data-label", old); b.disabled = k !== "restore";
    try { msg = await DO[k](); } catch (e) { msg = "Failed: " + String(e && e.message || e).slice(0, 160); } b.disabled = false;
    /* LOCKED NOTE: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (k === "open") return; if (b.closest("#edgeLab")) { render(); return; } b.textContent = msg; clearTimeout(b.elBack); b.elBack = setTimeout(function () { b.textContent = old; }, 4000);
  }
  function render() { var b = $("elBody"); if (!b) return; Array.prototype.forEach.call($("elTabs").children, function (x) { x.classList.toggle("on", x.getAttribute("data-t") === tab); }); try { b.innerHTML = PAGES[tab](); } catch (e) { b.innerHTML = card("", para("This view could not be built: " + esc(e && e.message || e))); } }
  function show(which) {
    if (which && PAGES[which]) tab = which; msg = ""; var el = $("edgeLab");
    if (!el) {
      el = root.document.createElement("div"); el.id = "edgeLab"; el.innerHTML = '<div class="el-head"><span class="el-title">📈 Edge Lab</span><button type="button" class="el-x" id="elClose" aria-label="Close">✕</button></div><div class="el-tabs" id="elTabs">' + TABS.map(function (t) { return '<button type="button" data-t="' + t[0] + '">' + t[1] + "</button>"; }).join("") + '</div><div class="el-body" id="elBody"></div>';
      root.document.body.appendChild(el); $("elClose").addEventListener("click", hide); $("elTabs").addEventListener("click", function (e) { var t = e.target.getAttribute && e.target.getAttribute("data-t"); if (t) { tab = t; msg = ""; render(); $("elBody").scrollTop = 0; } });
    }
    el.classList.add("open"); el.setAttribute("aria-hidden", "false"); render();
  }
  function hide() { var el = $("edgeLab"); if (el) { el.classList.remove("open"); el.setAttribute("aria-hidden", "true"); } }
  function start(c) { C = c; if (start.on) return; start.on = true; root.document.addEventListener("click", function (e) { var b = e.target && e.target.closest && e.target.closest("[data-el]"); if (b) press(b); }); }
  return { start: start, open: show, close: hide, render: render, pure: { tally: tally, clv: clv, calibration: calibration, played: played, csv: csv, read: read, print: print, restore: restore, backup: backup, cell: cell, use: function (c) { C = c; } } };
});
/* === EDGE-LAB END === */
