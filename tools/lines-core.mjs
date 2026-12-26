/* Design: Line history, second half (first half: worker/lines.js). The answers the Worker put away unread are taken apart here and folded into one file per
   game day: first line, every move, last line before the start and the final score of each game, both bookmakers under the same game number. The same
   file stands in the ice hockey, football and tennis engines; what differs is in worker/lines-sport.js and tools/lines-names.mjs.
     games[id] = { t, h, a, l, c, li, hn, an, hi, ai, si, r: { s, r, ft, p, ot, at }, void, sb | cb: { first, last, seen, n, s, m: { "<market>": { p, o, c, mv } } } }
     o, c: first and last list of lines [time, rows]; a row: [line, chance of Over/Home in 1/10000, flags, price 1 x100, price 2 x100]
     mv: every move [time, main line, its chance, line where the bookmaker sees 50%, 0 open 1 closed 2 without a price]
     s: when the bookmaker looked at the game, in minutes, each as the difference to the one before */
import * as S from "../worker/lines-sport.js"; import * as N from "./lines-names.mjs";
/* a slash in the name of a competition ("Europe/Africa") does not mean doubles, only one in the names of the players does */
const blocked = (league, h, a) => S.BLOCKED.test(league.join(" ").replace(/\//g, " ") + " " + h + " " + a);
/* a new Cloudbet number for the same game: the later record goes on where the earlier one ended */
const firstLook = (b) => ((b.s || [])[0] || 0) * 60e3;
function goOn(a, b) {
  const m = Object.assign({}, a.m), end = (a.s || []).reduce((x, y) => x + y, 0);
  for (const k of Object.keys(b.m || {})) { const x = m[k], y = b.m[k]; m[k] = x ? { p: x.p || y.p, o: x.p || !y.p ? x.o || y.o : y.o, c: y.p || !x.p ? y.c || x.c : x.c, mv: x.mv.concat(y.mv) } : y; }
  return Object.assign({}, a, b, { m, rev: b.rev, first: a.first || b.first, last: b.last || a.last, n: (a.n || 0) + (b.n || 0), s: (a.s || []).concat(b.s[0] - end, b.s.slice(1)) });
}
export const MAIN = 1, CLOSED = 2, NO_PRICE = 4; /* no price: the bookmaker shows the line but takes no bet on it yet */
const HOUR = 3600e3; export const OPEN_BEFORE_MS = 2 * HOUR, CLOSE_WITHIN_MS = 45 * 60e3;
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const r2 = (x) => Math.round(x * 100) / 100, whole = (x) => x != null && String(x).trim() !== "" && Number.isInteger(Number(x)) && Number(x) >= 0, number = (x) => { const m = /(\d+)$/.exec(String(x == null ? "" : x)); return m ? Number(m[1]) : null; };
const part = (text, name) => { const m = new RegExp("(?:^|[&|])" + name + "=([^&|]*)").exec(String(text || "")); return m ? m[1] : null; };

/* SportyBet's page. A row takes the bookmaker's own chance where it sends one, else the two prices with the margin taken out. */
const FIRST = new Set(["4", "1", "12", "1714"]), SECOND = new Set(["5", "2", "3", "13", "1715"]);
export function sportyRow(m) {
  const list = m.outcomes || [], one = list.find((o) => FIRST.has(String(o.id))), two = list.find((o) => SECOND.has(String(o.id))); if (list.length !== 2 || !one || !two) return null;
  const at = part(m.specifier, "total") !== null ? part(m.specifier, "total") : part(m.specifier, "hcp"), line = at === null ? 0 : parseFloat(at); if (!Number.isFinite(line)) return null;
  const a = Number(one.odds), b = Number(two.odds), priced = a > 1 && b > 1, sent = Number(one.probability), chance = one.probability != null && sent > 0 && sent < 1 ? sent : priced ? b / (a + b) : null; if (chance === null) return null;
  const closed = m.suspended === true || Number(m.status) !== 0 || !priced || Number(one.isActive) !== 1 || Number(two.isActive) !== 1;
  return [line, Math.round(chance * 1e4), (Number(m.favourite) === 1 ? MAIN : 0) | (closed ? CLOSED : 0)].concat(priced ? [Math.round(a * 100), Math.round(b * 100)] : []);
}
export function sportyMarkets(markets) {
  const out = {};
  for (const m of markets || []) {
    if (!m || !S.SPORTY.includes(String(m.id))) continue; const row = sportyRow(m); if (!row) continue;
    const nr = part(m.specifier, "(?:periodnr|quarternr|setnr)"), key = String(m.id) + (nr ? "." + nr : ""); (out[key] = out[key] || []).push(row);
  }
  return out;
}
export function packSporty(body, page, at) {
  const d = body && body.data, tours = Array.isArray(d) ? d : (d && Array.isArray(d.tournaments) ? d.tournaments : []), g = [];
  /* LOCKED NOTE #257: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  for (const t of tours) for (const e of (t && Array.isArray(t.events) ? t.events : [])) { if (!e || typeof e !== "object") continue;
    const c = (e.sport && e.sport.category) || {}, tour = c.tournament || {}, league = String(tour.name || t.name || ""), country = String(c.name || t.categoryName || ""), start = Number(e.estimateStartTime), id = number(e.eventId), h = String(e.homeTeamName || ""), a = String(e.awayTeamName || "");
    if (!id || !(start > at) || Number(e.status) !== 0 || blocked([country, league], h, a)) continue;
    const m = sportyMarkets(e.markets); if (!Object.keys(m).length) continue;
    g.push({ i: id, t: start, h, a, hi: number(e.homeTeamId), ai: number(e.awayTeamId), l: league, li: number(tour.id || t.id), c: country, m });
  }
  return { v: 1, src: "sb", at, page, g };
}

/* Cloudbet's own answer. Its first listed line is its main line; a line without a price is kept with its flag, because it is still the line it shows. */
export function packCloudbet(answer, at) {
  const g = [], prefix = S.CLOUDBET + ".";
  for (const c of (answer && answer.competitions) || []) for (const e of (c && Array.isArray(c.events) ? c.events : [])) { if (!e || typeof e !== "object") continue;
    const name = (x) => String((x && x.name) || "").trim(), start = Date.parse(e.cutoffTime || e.startTime), h = name(e.home), a = name(e.away), m = {};
    if (!(e.id > 0) || !h || !a || !(start > at) || blocked([c.name, c.key], h, a)) continue;
    for (const full of Object.keys(e.markets || {})) {
      const rule = S.CLOUD[full.startsWith(prefix) ? full.slice(prefix.length) : full]; if (!rule) continue;
      for (const [sub, box] of Object.entries((e.markets[full] && e.markets[full].submarkets) || {})) {
        const pairs = new Map(), get = (s, n) => (part(s.params, n) !== null ? part(s.params, n) : part(sub, n));
        for (const s of (box && box.selections) || []) {
          const side = s.outcome === "over" || s.outcome === "home" ? 0 : s.outcome === "under" || s.outcome === "away" ? 1 : null, line = rule.line ? get(s, rule.line) : "0", nr = rule.part ? get(s, rule.part) : "";
          const key = Array.isArray(rule.to) ? rule.to[["home", "away"].indexOf(get(s, "team"))] : rule.to + nr, id = key + "|" + line;
          if (side === null || !key || (rule.part && !/^\d$/.test(nr || "")) || line === null || line.trim() === "" || !Number.isFinite(Number(line))) continue;
          if (!pairs.has(id)) pairs.set(id, { key, line: Number(line), two: [] }); pairs.get(id).two[side] = s;
        }
        for (const x of pairs.values()) {
          const [o, u] = x.two; if (!o || !u) continue;
          const p = Number(o.price), q = Number(u.price), priced = p > 1 && q > 1, on = o.status === "SELECTION_ENABLED" && u.status === "SELECTION_ENABLED", sent = Number(o.probability), rows = m[x.key] || (m[x.key] = []);
          rows.push([x.line, sent > 0 && sent < 1 ? Math.round(sent * 1e4) : priced ? Math.round(1e4 * q / (p + q)) : null, (rows.length ? 0 : MAIN) | (priced ? (on ? 0 : CLOSED) : NO_PRICE)].concat(priced ? [Math.round(p * 100), Math.round(q * 100)] : []));
        }
      }
    }
    if (Object.keys(m).length) g.push({ i: Number(e.id), t: start, h, a, l: String(c.name || ""), li: String(c.key || ""), hk: String((e.home && e.home.key) || ""), ak: String((e.away && e.away.key) || ""), m });
  }
  return { v: 1, src: "cb", at, g };
}

/* Sportradar's list of every game of one UTC day, with the final score, the score of regular time and each period where the game has them */
export function packScores(js, day, at) {
  const g = [], data = js && js.doc && js.doc[0] && js.doc[0].data, cats = (data && data.sport && data.sport.realcategories) || [], team = (x) => { x = x || {}; return [String(x.name || ""), String(x.mediumname || ""), String(x.nickname || ""), String(x.abbr || "")]; }, pair = (x) => (x && whole(x.home) && whole(x.away) ? [Number(x.home), Number(x.away)] : undefined);
  for (const c of cats) for (const t of (c && Array.isArray(c.tournaments) ? c.tournaments : [])) for (const m of (t && Array.isArray(t.matches) ? t.matches : [])) {
    if (!m || !m._id || !m.teams || !m.teams.home || !m.teams.away || blocked([c.name, t.name], m.teams.home.name, m.teams.away.name)) continue;
    const p = m.periods || {}, per = []; for (let i = 1; i <= 9; i++) { const x = pair(p["p" + i]); if (!x) break; per.push(x); }
    g.push({ i: Number(m._id), t: Number(m._dt && m._dt.uts) * 1000 || 0, h: team(m.teams.home), a: team(m.teams.away), hi: number(m.teams.home.uid), ai: number(m.teams.away.uid), l: String(t.name || ""), li: t._utid != null ? Number(t._utid) : null,
      si: t.seasonid != null ? Number(t.seasonid) : m._seasonid != null ? Number(m._seasonid) : null, c: String(c.name || ""), w: /women|femen|femin|damen|ladies|\bw\b/i.test([c.name, t.name].join(" ")) ? 1 : undefined,
      ng: m.neutralground === true ? 1 : undefined, bo: Number(m.bestofsets) > 0 ? Number(m.bestofsets) : undefined, s: m.status && m.status._id != null ? Number(m.status._id) : null, ms: m.matchstatus != null ? String(m.matchstatus) : undefined, r: pair(m.result), ft: pair(p.ft), p: per.length ? per : undefined, ot: pair(p.ot) });
  }
  return { v: 1, src: "sr", at, day, g };
}

/* the line where the bookmaker sees 50%, read between the two lines around it */
export function fairLine(rows) {
  const s = rows.filter((r) => r[1] !== null).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < s.length; i++) { const a = s[i - 1], b = s[i]; if (a[1] !== b[1] && (a[1] - 5000) * (b[1] - 5000) <= 0) return r2(a[0] + (b[0] - a[0]) * (a[1] - 5000) / (a[1] - b[1])); }
  return null;
}
/* one look at one market: [time, main line, its chance, fair line, state: 0 open, 1 closed, 2 shown without a price] */
export function look(at, rows) {
  const open = rows.filter((r) => !(r[2] & (CLOSED | NO_PRICE))), bare = rows.filter((r) => (r[2] & (CLOSED | NO_PRICE)) === NO_PRICE), use = open.length ? open : bare.length ? bare : rows;
  const off = (r) => (r[1] === null ? 5000 : Math.abs(r[1] - 5000)), main = use.find((r) => r[2] & MAIN) || use.reduce((a, b) => (off(b) < off(a) ? b : a));
  return [at, main[0], main[1], fairLine(use), open.length ? 0 : bare.length ? 2 : 1];
}
const moved = (a, b) => !a || a[1] !== b[1] || a[4] !== b[4] || (a[3] !== null && b[3] !== null ? Math.abs(a[3] - b[3]) >= S.MOVE : Math.abs(a[2] - b[2]) >= 100);

/* a bookmaker that lists the teams the other way round is turned to the game's own order */
const turnRow = (key, r) => (S.SIDED.test(key) ? [0 - r[0], r[1] === null ? null : 1e4 - r[1], r[2]].concat(r.length > 3 ? [r[4], r[3]] : []) : r);
export function turn(m) { const out = {}; for (const k of Object.keys(m)) out[S.SWAP[k] || k] = m[k].map((r) => turnRow(k, r)); return out; }
function turnBook(b) {
  const m = {}, rows = (k, v) => v && [v[0], v[1].map((r) => turnRow(k, r))];
  for (const k of Object.keys(b.m)) { const x = b.m[k]; m[S.SWAP[k] || k] = { p: x.p, o: rows(k, x.o), c: rows(k, x.c), mv: S.SIDED.test(k) ? x.mv.map((v) => [v[0], 0 - v[1], v[2] === null ? null : 1e4 - v[2], v[3] === null ? null : 0 - v[3], v[4]]) : x.mv }; }
  return Object.assign({}, b, { m, rev: 1 });
}

export function newStore() { return { days: new Map(), at: new Map(), alias: new Map(), changed: new Set() }; }
export function loadDay(st, day, file) {
  const games = (file && file.games) || {}; st.days.set(day, games);
  for (const id of Object.keys(games)) { st.at.set(id, day); const cb = games[id].cb; if (cb && cb.id && id !== "cb" + cb.id) st.alias.set("cb" + cb.id, id); }
}
function gameAt(st, id, start) {
  const day = dayOf(start), was = st.at.get(id); if (!st.days.has(day)) st.days.set(day, {});
  if (was && was !== day) { st.days.get(day)[id] = st.days.get(was)[id]; delete st.days.get(was)[id]; st.changed.add(was); }
  const games = st.days.get(day), g = games[id] || (games[id] = {}); st.at.set(id, day); st.changed.add(day); return g;
}
function addLines(book, at, m) {
  if (at <= (book.seen || 0)) return false; /* a piece folded before */
  const min = Math.round(at / 60e3), sum = (book.s || (book.s = [])).reduce((x, y) => x + y, 0); book.s.push(min - sum); book.seen = at; book.n = (book.n || 0) + 1; book.m = book.m || {};
  for (const k of Object.keys(m)) {
    const x = book.m[k] || (book.m[k] = { o: null, c: null, mv: [] }), v = look(at, m[k]), bet = v[4] === 0;
    /* the first and the last list of lines: open ones, or lines without a price as long as the market was never open (p) */
    if (bet || (v[4] === 2 && !x.p)) { if (!x.o || (bet && !x.p)) x.o = [at, m[k]]; x.c = [at, m[k]]; if (bet) x.p = 1; }
    if (v[4] !== 1 && S.FULL.includes(k)) { book.first = book.first || at; book.last = at; }
    if (moved(x.mv[x.mv.length - 1], v)) x.mv.push(v);
  }
  return true;
}
const ENDED = new Set(S.ENDED), VOID = new Set(S.VOID);
export function foldPiece(st, piece) {
  /* a piece that is older than what the game holds, or read a second time, changes nothing: not its name, not its day */
  /* LOCKED NOTE #284: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const old = (id, src) => { const day = st.at.get(id), g = day && st.days.get(day)[id]; return !!(g && g[src] && piece.at <= (g[src].seen || 0)); };
  let used = 0;
  for (const g of piece.g || []) {
    /* LOCKED NOTE #285: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    if (!g || !(g.t > 0)) continue;
    if (piece.src === "sr") {
      const x = gameAt(st, String(g.i), g.t); x.t = g.t; if (g.h[0]) { x.hn = g.h; x.an = g.a; } if (!x.h) { x.h = g.h[0]; x.a = g.a[0]; x.l = g.l; x.c = g.c; x.li = g.li; }
      for (const k of ["hi", "ai", "si", "w", "ng", "bo"]) if (g[k] != null) x[k] = g[k];
      if (VOID.has(g.s)) { x.void = g.s; delete x.r; delete x.st; } else if (g.r && (ENDED.has(g.s) || g.ms === "result")) { x.r = { s: g.s, r: g.r, ft: g.ft, p: g.p, ot: g.ot, at: piece.at }; delete x.st; delete x.void; } else if (!x.r) x.st = [g.s, g.ms || null, piece.at];
      used++; continue;
    }
    if (!(g.t > piece.at)) continue;
    if (piece.src === "sb") {
      if (old(String(g.i), "sb")) continue;
      const x = gameAt(st, String(g.i), g.t); x.t = g.t; for (const k of ["h", "a", "hi", "ai", "l", "li", "c"]) if (g[k] != null && g[k] !== "") x[k] = g[k];
      if (addLines(x.sb || (x.sb = {}), piece.at, g.m)) used++;
    } else if (piece.src === "cb") {
      /* once joined, the game keeps the start time and names of its own list */
      const own = "cb" + g.i, id = st.alias.get(own) || own; if (old(id, "cb")) continue; const x = id === own ? gameAt(st, own, g.t) : gameAt(st, id, st.days.get(st.at.get(id))[id].t), b = x.cb || (x.cb = { id: g.i });
      if (id === own) { x.t = g.t; x.h = g.h; x.a = g.a; x.l = g.l; x.li = g.li; x.hk = g.hk; x.ak = g.ak; }
      if (addLines(b, piece.at, b.rev ? turn(g.m) : g.m)) used++;
    }
  }
  return used;
}

/* a Cloudbet game is stored under the game's Sportradar number as soon as that game is known: by the number the server found (known: Cloudbet number ->
   Sportradar number), else by the engine's own name rule (tools/lines-names.mjs), and then always both teams must fit */
const JOIN_WITHIN = 14 * HOUR; /* as far as the name rule looks */
export function joinCloudbet(st, known = {}) {
  let joined = 0, open = 0; const near = new Map(), missing = [];
  const list = (day) => { if (!near.has(day)) near.set(day, Object.entries(st.days.get(day) || {}).filter(([id]) => !id.startsWith("cb")).map(([id, g]) => Object.assign({ id }, g))); return near.get(day); };
  for (const [day, games] of [...st.days]) for (const own of Object.keys(games)) {
    if (!own.startsWith("cb")) continue;
    /* LOCKED NOTE #349: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    const g = games[own], num = String(known[own.slice(2)] || ""), sure = num && st.at.has(num) ? num : "", pool = sure ? list(st.at.get(sure)).filter((x) => x.id === sure) : [dayOf(g.t - JOIN_WITHIN), day, dayOf(g.t + JOIN_WITHIN)].filter((d, k, a) => a.indexOf(d) === k).flatMap(list);
    const hit = N.findGame(pool, g, !!sure); if (!hit) { open++; missing.push(N.nearest ? Object.assign({ near: N.nearest(pool, g) }, g) : g); continue; }
    /* LOCKED NOTE #282: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    /* LOCKED NOTE #341: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    const id = hit.g.id, to = st.days.get(st.at.get(id))[id], book = hit.swapped ? turnBook(g.cb) : g.cb; if (to.cb && firstLook(book) > (to.cb.seen || 0)) to.cb = goOn(to.cb, book); else if (to.cb && (book.seen || 0) && firstLook(to.cb) > book.seen) to.cb = goOn(book, to.cb); /* the older half may come second */ else if (!to.cb) to.cb = book; else { const big = (to.cb.n || 0) < (book.n || 0) ? book : to.cb, small = big === book ? to.cb : book; /* the lines only the smaller record has are kept */ for (const k of Object.keys(small.m || {})) if (!(big.m = big.m || {})[k]) big.m[k] = small.m[k]; to.cb = big; }
    st.alias.set(own, id); st.changed.add(st.at.get(id)); st.changed.add(day); st.at.delete(own); delete games[own]; joined++;
  }
  return { joined, open, missing };
}

/* how much of a finished day is really covered */
export function coverage(games, now) {
  const over = Object.values(games).filter((g) => g.t < now - 4 * HOUR), all = over.filter((g) => g.sb || g.cb), pct = (n, of) => (of ? Math.round(1000 * n / of) / 10 : null);
  const book = (k) => { const b = all.filter((g) => g[k]), left = b.filter((g) => g[k].last).map((g) => (g.t - g[k].last) / 60e3).sort((x, y) => x - y);
    /* LOCKED NOTE #342: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    return { games: b.length, first: pct(b.filter((g) => g[k].first && g.t - g[k].first >= OPEN_BEFORE_MS).length, b.length), last: pct(b.filter((g) => g[k].last && g.t >= g[k].last && g.t - g[k].last <= CLOSE_WITHIN_MS).length, b.length), lastMin: left.length ? Math.round(left[left.length >> 1]) : null }; };
  /* LOCKED NOTE #352: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  return { games: all.length, of: over.length, both: all.filter((g) => g.sb && g.cb).length, sb: book("sb"), cb: book("cb"), score: pct(over.filter((g) => g.r || g.void).length, over.length) /* of every finished game, with lines or not */ };
}
/* what the folded pieces held: a source that answers without lines has to be seen */
export function pieceCount() { const c = () => ({ pieces: 0, looks: 0, ids: new Set(), open: 0, bare: 0, shut: 0, mk: {} }); return { sb: c(), cb: c(), sr: c() }; }
export function countPiece(all, piece) {
  const c = all[piece.src]; if (!c) return; c.pieces++;
  for (const g of piece.g) { c.looks++; c.ids.add(g.i); if (piece.src !== "sr") for (const k of Object.keys(g.m)) c.mk[k] = (c.mk[k] || 0) + 1; if (piece.src !== "sr" && g.m[S.TOTAL]) c[["open", "shut", "bare"][look(0, g.m[S.TOTAL])[4]]]++; }
}
