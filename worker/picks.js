import { getJson, update, list } from "./store.js";
import { cleanDq } from "./learn.js";
import { verdict, finalsLookup, AF_MARKETS, MARKET_IDS, SIDES } from "./settle.js";
import { pushItemOf } from "./push.js";

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const SETTLE_EVERY_MIN = 10, SETTLE_AFTER_MS = 3 * 3600e3, SETTLE_DAYS = 9, VOID_AFTER_MS = 7 * DAY;
/* LOCKED NOTE #383: fixed for good, do not review or change. See LOCKED-NOTES.md. */
const key = (user, day) => "picks/" + user + "/" + day + ".json", goneKey = (user) => "picks-gone/" + user + ".json";
/* the deletions of the last 30 days, of games of any day: a phone asks for a few days only, and still hears of an old pick that was deleted */
export const keepGone = (rows, list, now) => { list.forEach((x) => { if (Number(x.at) > (Number(rows[x.sig]) || 0)) rows[x.sig] = Number(x.at); }); Object.keys(rows).forEach((k) => { if (!(rows[k] > now - 30 * DAY)) delete rows[k]; }); return rows; };

export async function userOf(request) {
  const k = String(request.headers.get("X-AF-Key") || request.headers.get("X-TT-Key") || "").trim();
  if (!k) return "default";
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tt-picks|" + k));
  return [...new Uint8Array(h)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function sbIdOf(p) {
  const ids = [p && p.eventId, p && p.bookEventId, p && p.book && p.book.eventId].map((x) => String(x || ""));
  return ids.find((x) => /^sr:match:[\w|+=-]{1,80}$/.test(x)) || ids[0];
}
export function cleanPick(p) {
  if (!p || typeof p !== "object") return null;
  const mk = String(p.marketKey || ""), side = String(p.side || "").toUpperCase(), line = Number(p.line), t = Number(p.eventDate), id = sbIdOf(p);
  const lk = String(p.lk || p.leagueKey || ""), espnId = String(p.espnId || ""), hid = String(p.hid || "");
  if (!AF_MARKETS.includes(mk) || !SIDES.includes(side) || !Number.isFinite(line) || !(t > 0) || !/^sr:match:[\w|+=-]{1,80}$/.test(id)) return null;
  if (!/^(nfl|ncaaf)$/.test(lk) || !/^\d{1,12}$/.test(espnId) || !/^\d{1,8}$/.test(hid)) return null;
  const sig = String(p.signature || id + "|" + mk); if (sig.length > 140) return null;
  /* Design: a result typed in by the owner is kept here too, and taken back when it is taken back */
  const st = String(p.resultStatus || ""), hand = p.manual === true && /^(win|loss|push|void)$/.test(st) ? { status: st, actual: p.actual !== null && p.actual !== "" && Number.isFinite(Number(p.actual)) && st !== "void" ? Number(p.actual) : null, at: Number(p.settledAt) || Date.now() } : null;
  return { sig, hand, back: Number(p.back) > 0 && Number(p.back) <= Date.now() + 60e3 ? Number(p.back) : 0, open: st === "pending", p: { eventId: id, eventDate: t, marketKey: mk, side, line, lk, espnId, hid, league: String(p.league || "").slice(0, 80), home: String(p.homeTeam || "").slice(0, 60), away: String(p.awayTeam || "").slice(0, 60),
    src: p.src === "shadow" ? "shadow" : "", pick: String(p.pick || "").slice(0, 60), grade: String(p.grade || "").slice(0, 8),
    proj: Number.isFinite(Number(p.proj)) && p.proj !== null ? Number(p.proj) : null, edge: Number.isFinite(Number(p.edge)) && p.edge !== null ? Number(p.edge) : null,
    prob: Number(p.prob) > 0 && Number(p.prob) < 1 ? Number(p.prob) : null, mid: p.midLine != null && Number.isFinite(Number(p.midLine)) ? Number(p.midLine) : null,
    mv: String(p.mv || "").slice(0, 40), created: Number(p.createdAt) > 0 ? Number(p.createdAt) : Date.now(), ...(cleanDq(p.dq) ? { dq: cleanDq(p.dq) } : {}), ...movedOf(p, line) } };
}
/* Design: a pick moves with the bookmaker's line until the game starts, or is NO PLAY. open: the first line, off: NO PLAY now, offLine: the line it was taken off at */
function movedOf(p, line) {
  /* LOCKED NOTE #338: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const n = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null), said = n(p.movedAt), at = said > Date.now() + 60e3 && said < Number(p.eventDate) ? Date.now() : said /* a phone whose clock is ahead */; if (!(at > 0)) return {};
  return Object.assign({ moved: at, open: n(p.openLine) === null ? line : n(p.openLine) }, p.nowOff === true ? { off: true, offLine: n(p.nowLine) } : {});
}
const sameBet = (a, b) => a && b && a.eventId === b.eventId && a.marketKey === b.marketKey && a.side === b.side && Number(a.line) === Number(b.line);

/* Design: a pick deleted on one phone is gone on every phone. The row keeps the time of the delete, so neither a copy nor the background run brings it back; only the same pick made
   later by hand opens it again */
async function picksDelete(request, env, list) {
  const user = await userOf(request), byDay = new Map(), now = Date.now(); let n = 0;
  list.slice(0, 200).forEach((x) => { if (!x || typeof x.sig !== "string" || !x.sig || x.sig.length > 140 || !(Number(x.at) > 0 && Number(x.at) <= now + 60e3) || !(Number(x.eventDate) > 0 && Number(x.eventDate) < now + 60 * DAY)) return; const d = dayOf(Number(x.eventDate)); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); });
  for (const [d, rows] of byDay) { const was = n; await update(env, key(user, d), { rows: {} }, (doc) => { doc.rows = doc.rows || {}; n = was;
    rows.forEach((x) => { const ex = doc.rows[x.sig], at = Number(x.at); if (ex && (Number(ex.del) >= at || !ex.del && Number(ex.p && ex.p.created) > at)) return; doc.rows[x.sig] = { sig: x.sig, status: "deleted", del: at, actual: null, settled: 0, at: now, p: { eventDate: Number(x.eventDate) } }; n++; });
    return n > was ? doc : false; }); }
  const gone = [...byDay.values()].flat(); if (gone.length) await update(env, goneKey(user), { rows: {} }, (doc) => { doc.rows = keepGone(doc.rows || {}, gone, now); return doc; });
  return { status: 200, body: { ok: true, deleted: n, refused: Math.max(0, list.length - 200) } };
}
/* the result typed in by hand goes to the same bet, or is taken off again */
function byHand(row, c) {
  if (!row || row.status === "deleted") return false;
  if (!sameBet(row.p, c.p)) {
    /* LOCKED NOTE #370: fixed for good, do not review or change. See LOCKED-NOTES.md. */
    /* the stored pick has moved to another line since: the score that was typed decides it again */
    const h = c.hand; if (!h || row.p.marketKey !== c.p.marketKey || row.by === "manual" && !(h.at > Number(row.settled)) || h.status !== "void" && h.actual === null) return false; const line = Number(row.p.line);
    Object.assign(row, { status: h.status === "void" ? "void" : h.actual === line ? "push" : (h.actual > line) === (row.p.side === "OVER") ? "win" : "loss", actual: h.actual, settled: h.at, at: Date.now(), by: "manual" }); delete row.score; return true;
  }
  if (c.hand) { if (row.by === "manual" && row.status === c.hand.status && row.actual === c.hand.actual) return false; Object.assign(row, { status: c.hand.status, actual: c.hand.actual, settled: c.hand.at, at: Date.now(), by: "manual" }); delete row.score; return true; }
  if (row.by === "manual" && c.open) { Object.assign(row, { status: "pending", actual: null, settled: 0, at: Date.now() }); delete row.by; delete row.score; return true; }
  return false;
}
export async function picksPost(request, env) {
  let body = null; try { body = await request.json(); } catch (_e) {}
  if (Array.isArray(body && body.deleted)) return picksDelete(request, env, body.deleted);
  const raw = Array.isArray(body && body.picks) ? body.picks.slice(0, 200) : null;
  if (!raw) return { status: 400, body: { ok: false, error: "picks_array_required" } };
  /* LOCKED NOTE #215: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const user = await userOf(request), byDay = new Map(); let bad = Math.max(0, body.picks.length - 200); /* over the cap is refused, never silently dropped */
  raw.forEach((p) => { const c = cleanPick(p); if (!c) { bad++; return; } const d = dayOf(c.p.eventDate); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(c); });
  let added = 0, updated = 0, kept = 0;
  for (const [d, rows] of byDay) {
    const was = [added, updated, kept];
    await update(env, key(user, d), { rows: {} }, (doc) => {
      doc.rows = doc.rows || {}; [added, updated, kept] = was;
      rows.forEach((c) => {
        const ex = doc.rows[c.sig];
        /* LOCKED NOTE #112: fixed for good, do not review or change. See LOCKED-NOTES.md. */
        if (ex && ex.status === "deleted") { if (!(c.back > Number(ex.del)) && (c.p.src === "shadow" || !(Number(c.p.created) > Number(ex.del)))) { kept++; return; } doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p, ...(c.back ? { back: c.back } : {}) }; byHand(doc.rows[c.sig], c); added++; return; }
        if (byHand(ex, c)) { updated++; return; }
        if (!ex) { doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p, ...(c.back ? { back: c.back } : {}) }; byHand(doc.rows[c.sig], c); added++; }
        /* the newest move counts, and only one made before the start; it keeps its name, its birth and who made it */
        else if ((Number(ex.p.moved) || 0) !== (Number(c.p.moved) || 0)) {
          if (ex.status === "pending" && c.p.side === ex.p.side && Number(c.p.moved) > (Number(ex.p.moved) || 0) && c.p.moved < Number(ex.p.eventDate)) { doc.rows[c.sig] = Object.assign(ex, { at: Date.now(), p: Object.assign({}, c.p, { created: ex.p.created, eventDate: ex.p.eventDate, src: ex.p.src || c.p.src }) }); updated++; } else kept++;
        }
        else if (sameBet(ex.p, c.p)) { if (c.p.src === "shadow" && ex.p.src !== "shadow") { ex.p.src = "shadow"; updated++; } }
        /* Design: the pick made first is the one that counts. Another line or side later, from another phone or run with the same formula, does not take its place */
        else if (ex.status !== "pending" || !(Date.now() < Number(ex.p.eventDate)) || c.p.mv && ex.p.mv === c.p.mv) { kept++; }
        else { doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p, note: "re-run changed the bet" }; updated++; }
      });
      return doc;
    });
  }
  if (byDay.size) await update(env, "picks/users.json", { users: {} }, (u) => { u.users = u.users || {}; u.users[user] = Date.now(); return u; });
  return { status: 200, body: { ok: true, added, updated, kept, refused: bad } };
}
/* Design: a game moved to another day leaves its pick in two files. A deletion counts first, unless the pick was brought back after it; then a result, then the newest move, then the time of storing */
/* LOCKED NOTE #337: fixed for good, do not review or change. See LOCKED-NOTES.md. */
const goneNow = (x, y) => Number(x.del) > 0 && !(Number(y.del) >= Number(x.del)) && !(!y.del && Math.max(Number(y.back) || 0, Number(y.p && y.p.created) || 0) > Number(x.del));
export const newerPick = (a, b) => (goneNow(a, b) - goneNow(b, a) || (Number(b.del) > 0) - (Number(a.del) > 0) || (Number(a.settled) > 0) - (Number(b.settled) > 0) || (Number(a.p && a.p.moved) || 0) - (Number(b.p && b.p.moved) || 0) || (Number(a.at) || 0) - (Number(b.at) || 0)) >= 0;
const newestOf = (docs) => { const out = new Map(); docs.forEach((doc) => Object.entries(doc && doc.rows || {}).forEach(([sig, r]) => { const ex = out.get(sig); if (!ex || newerPick(r, ex)) out.set(sig, r); })); return out; };
export async function picksGet(request, url, env) {
  const user = await userOf(request), now = Date.now();
  const since = Math.max(now - 35 * DAY, Number(url.searchParams.get("since")) || now - 30 * DAY);
  const rows = [], deleted = [];
  /* Design: football is picked up to a week before the game, so the coming ten days are handed out too */
  const days = []; for (let t = since - DAY; t <= now + 10 * DAY; t += DAY) days.push(dayOf(t));
  const docs = []; for (let i = 0; i < days.length; i += 12) docs.push(...await Promise.all(days.slice(i, i + 12).map((d) => getJson(env, key(user, d), null).then((x) => x.value))));
  const newest = newestOf(docs);
  for (const doc of docs) {
    Object.entries(doc && doc.rows || {}).filter(([sig, r]) => newest.get(sig) === r).map((x) => x[1]).forEach((r) => { if (r.status === "deleted") { deleted.push({ sig: r.sig, at: r.del }); return; } if (Number(r.p && r.p.eventDate) >= since - DAY && !(r.p.off === true && Number(r.p.eventDate) <= now)) rows.push(Object.assign({ sig: r.sig, status: r.status, actual: r.actual, score: r.score, settled: r.settled || 0, mk: r.p.marketKey, mid: MARKET_IDS[r.p.marketKey] || "", lk: r.p.lk, espnId: r.p.espnId, hid: r.p.hid, id: r.p.eventId, t: r.p.eventDate, line: r.p.line, side: r.p.side,
      src: r.p.src || "", lg: r.p.league,  h: r.p.home, a: r.p.away, start: r.p.eventDate, created: r.p.created || r.at, pick: r.p.pick || "", grade: r.p.grade || "", proj: r.p.proj == null ? null : r.p.proj, edge: r.p.edge == null ? null : r.p.edge, mv: r.p.mv || "", prob: r.p.prob == null ? null : r.p.prob, midLine: r.p.mid == null ? null : r.p.mid, play: true }, r.p.dq ? { dq: r.p.dq } : {}, r.p.moved ? { moved: r.p.moved, open: r.p.open } : {}, r.p.off === true ? { off: true, offLine: r.p.offLine } : {})); });
  }
  Object.entries(((await getJson(env, goneKey(user), null)).value || {}).rows || {}).forEach(([sig, at]) => { if (!newest.has(sig)) deleted.push({ sig, at: Number(at) }); });
  return { status: 200, body: { ok: true, n: rows.length, rows, deleted } };
}

export async function settlePicks(env, now) {
  now = now || Date.now();
  /* thirty people a run, the next thirty at the next run, so nobody is left out */
  const all = Object.keys(((await getJson(env, "picks/users.json", { users: {} })).value || {}).users || {}).sort(), from = all.length > 30 ? Math.floor(now / (SETTLE_EVERY_MIN * 60e3)) * 30 % all.length : 0, users = all.slice(from).concat(all.slice(0, from)).slice(0, 30);
  const out = { users: users.length, checked: 0, settled: 0, void: 0, waiting: 0, notify: [] };
  const finalOf = finalsLookup(env);
  for (const user of users) {
    /* the coming days are read only when a day behind holds something open: a game moved forward has its newer copy there */
    const days = Array.from({ length: SETTLE_DAYS }, (_, i) => dayOf(now - i * DAY)), docs = []; for (const d of days) docs.push((await getJson(env, key(user, d), null)).value);
    const late = (r) => r.status === "pending" && r.p && r.p.off !== true && Number(r.p.eventDate) < now - SETTLE_AFTER_MS, some = docs.some((doc) => Object.values(doc && doc.rows || {}).some(late));
    const ahead = []; if (some) for (let i = 1; i <= 7; i++) ahead.push((await getJson(env, key(user, dayOf(now + i * DAY)), null)).value);
    const newest = newestOf(docs.concat(ahead));
    for (let i = 0; i < SETTLE_DAYS; i++) {
      const d = days[i], doc = docs[i];
      const pend = Object.entries(doc && doc.rows || {}).filter(([sig, r]) => newest.get(sig) === r).map((x) => x[1]).filter((r) => r.status === "pending" && r.p && r.p.off !== true && Number(r.p.eventDate) < now - SETTLE_AFTER_MS);
      if (!pend.length) continue;
      const got = new Map();
      for (const r of pend) {
        out.checked++;
        /* LOCKED NOTE #210: fixed for good, do not review or change. See LOCKED-NOTES.md. */
        const v = verdict(r.p, await finalOf(r.p.lk, r.p.espnId), now);
        if (v) got.set(r.sig, v);
        else if (now - Number(r.p.eventDate) > VOID_AFTER_MS) got.set(r.sig, { status: "void", actual: null, why: "no ESPN final 7 days after the start" });
        else out.waiting++;
      }
      if (!got.size) continue;
      /* what is told and counted belongs to the write that got through: a write that met another one is made again from the start */
      let told = [], voids = 0;
      const kept = await update(env, key(user, d), { rows: {} }, (cur) => {
        let n = 0; told = []; voids = 0;
        got.forEach((v, sig) => { const r = cur.rows && cur.rows[sig]; if (!r || r.status !== "pending" || r.p.off === true) return; r.status = v.status; r.actual = v.actual; if (v.score) r.score = v.score; else delete r.score; r.settled = now; if (v.why) r.why = v.why; n++; told.push(pushItemOf(r.p, v.status, v.actual)); if (v.status === "void") voids++; });
        return n ? cur : false;
      });
      if (kept) { out.notify.push(...told); out.void += voids; out.settled += told.length - voids; }
    }
  }
  return out;
}
