import { getJson, update, list } from "./store.js";
import { cleanDq } from "./learn.js";
import { verdict, finalsLookup, AF_MARKETS, MARKET_IDS, SIDES } from "./settle.js";
import { pushItemOf } from "./push.js";

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const SETTLE_EVERY_MIN = 10, SETTLE_AFTER_MS = 3 * 3600e3, SETTLE_DAYS = 9, VOID_AFTER_MS = 7 * DAY;
const key = (user, day) => "picks/" + user + "/" + day + ".json";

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
  return { sig, p: { eventId: id, eventDate: t, marketKey: mk, side, line, lk, espnId, hid, league: String(p.league || "").slice(0, 80), home: String(p.homeTeam || "").slice(0, 60), away: String(p.awayTeam || "").slice(0, 60),
    src: p.src === "shadow" ? "shadow" : "", pick: String(p.pick || "").slice(0, 60), grade: String(p.grade || "").slice(0, 8),
    proj: Number.isFinite(Number(p.proj)) && p.proj !== null ? Number(p.proj) : null, edge: Number.isFinite(Number(p.edge)) && p.edge !== null ? Number(p.edge) : null,
    prob: Number(p.prob) > 0 && Number(p.prob) < 1 ? Number(p.prob) : null, mid: p.midLine != null && Number.isFinite(Number(p.midLine)) ? Number(p.midLine) : null,
    mv: String(p.mv || "").slice(0, 40), created: Number(p.createdAt) > 0 ? Number(p.createdAt) : Date.now(), ...(cleanDq(p.dq) ? { dq: cleanDq(p.dq) } : {}), ...movedOf(p, line) } };
}
/* Design: a pick moves with the bookmaker's line until the game starts, or is NO PLAY. open: the first line, off: NO PLAY now, offLine: the line it was taken off at */
function movedOf(p, line) {
  const n = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null), at = n(p.movedAt); if (!(at > 0)) return {};
  return Object.assign({ moved: at, open: n(p.openLine) === null ? line : n(p.openLine) }, p.nowOff === true ? { off: true, offLine: n(p.nowLine) } : {});
}
const sameBet = (a, b) => a && b && a.eventId === b.eventId && a.marketKey === b.marketKey && a.side === b.side && Number(a.line) === Number(b.line);

export async function picksPost(request, env) {
  let body = null; try { body = await request.json(); } catch (_e) {}
  const raw = Array.isArray(body && body.picks) ? body.picks.slice(0, 200) : null;
  if (!raw) return { status: 400, body: { ok: false, error: "picks_array_required" } };
  const user = await userOf(request), byDay = new Map(); let bad = 0;
  raw.forEach((p) => { const c = cleanPick(p); if (!c) { bad++; return; } const d = dayOf(c.p.eventDate); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(c); });
  let added = 0, updated = 0, kept = 0;
  for (const [d, rows] of byDay) {
    const was = [added, updated, kept];
    await update(env, key(user, d), { rows: {} }, (doc) => {
      doc.rows = doc.rows || {}; [added, updated, kept] = was;
      rows.forEach((c) => {
        const ex = doc.rows[c.sig];
        if (!ex) { doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p }; added++; }
        /* the newest move counts, and only one made before the start; it keeps its name, its birth and who made it */
        else if ((Number(ex.p.moved) || 0) !== (Number(c.p.moved) || 0)) {
          if (ex.status === "pending" && c.p.side === ex.p.side && Number(c.p.moved) > (Number(ex.p.moved) || 0) && c.p.moved < Number(ex.p.eventDate)) { doc.rows[c.sig] = Object.assign(ex, { at: Date.now(), p: Object.assign({}, c.p, { created: ex.p.created, eventDate: ex.p.eventDate, src: ex.p.src || c.p.src }) }); updated++; } else kept++;
        }
        else if (sameBet(ex.p, c.p)) { if (c.p.src === "shadow" && ex.p.src !== "shadow") { ex.p.src = "shadow"; updated++; } }
        /* Design: the pick made first is the one that counts. Another line or side later, from another phone or run with the same formula, does not take its place */
        else if (ex.status !== "pending" || c.p.mv && ex.p.mv === c.p.mv) { kept++; }
        else { doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p, note: "re-run changed the bet" }; updated++; }
      });
      return doc;
    });
  }
  if (byDay.size) await update(env, "picks/users.json", { users: {} }, (u) => { u.users = u.users || {}; u.users[user] = Date.now(); return u; });
  return { status: 200, body: { ok: true, added, updated, kept, refused: bad } };
}
export async function picksGet(request, url, env) {
  const user = await userOf(request), now = Date.now();
  const since = Math.max(now - 35 * DAY, Number(url.searchParams.get("since")) || now - 30 * DAY);
  const rows = [];
  /* Design: football is picked up to a week before the game, so the coming ten days are handed out too */
  const days = []; for (let t = since - DAY; t <= now + 10 * DAY; t += DAY) days.push(dayOf(t));
  const docs = []; for (let i = 0; i < days.length; i += 12) docs.push(...await Promise.all(days.slice(i, i + 12).map((d) => getJson(env, key(user, d), null).then((x) => x.value))));
  for (const doc of docs) {
    Object.values(doc && doc.rows || {}).forEach((r) => { if (Number(r.p && r.p.eventDate) >= since - DAY && !(r.p.off === true && Number(r.p.eventDate) <= now)) rows.push(Object.assign({ sig: r.sig, status: r.status, actual: r.actual, settled: r.settled || 0, mk: r.p.marketKey, mid: MARKET_IDS[r.p.marketKey] || "", lk: r.p.lk, espnId: r.p.espnId, hid: r.p.hid, id: r.p.eventId, t: r.p.eventDate, line: r.p.line, side: r.p.side,
      src: r.p.src || "", lg: r.p.league,  h: r.p.home, a: r.p.away, start: r.p.eventDate, created: r.p.created || r.at, pick: r.p.pick || "", grade: r.p.grade || "", proj: r.p.proj == null ? null : r.p.proj, edge: r.p.edge == null ? null : r.p.edge, mv: r.p.mv || "", prob: r.p.prob == null ? null : r.p.prob, midLine: r.p.mid == null ? null : r.p.mid, play: true }, r.p.dq ? { dq: r.p.dq } : {}, r.p.moved ? { moved: r.p.moved, open: r.p.open } : {}, r.p.off === true ? { off: true, offLine: r.p.offLine } : {})); });
  }
  return { status: 200, body: { ok: true, n: rows.length, rows } };
}

export async function settlePicks(env, now) {
  now = now || Date.now();
  /* thirty people a run, the next thirty at the next run, so nobody is left out */
  const all = Object.keys(((await getJson(env, "picks/users.json", { users: {} })).value || {}).users || {}).sort(), from = all.length > 30 ? Math.floor(now / (SETTLE_EVERY_MIN * 60e3)) * 30 % all.length : 0, users = all.slice(from).concat(all.slice(0, from)).slice(0, 30);
  const out = { users: users.length, checked: 0, settled: 0, void: 0, waiting: 0, notify: [] };
  const finalOf = finalsLookup(env);
  for (const user of users) {
    for (let i = 0; i < SETTLE_DAYS; i++) {
      const d = dayOf(now - i * DAY), doc = (await getJson(env, key(user, d), null)).value;
      const pend = Object.values(doc && doc.rows || {}).filter((r) => r.status === "pending" && r.p.off !== true && Number(r.p.eventDate) < now - SETTLE_AFTER_MS);
      if (!pend.length) continue;
      const got = new Map();
      for (const r of pend) {
        out.checked++;
        const v = verdict(r.p, await finalOf(r.p.lk, r.p.espnId));
        if (v) got.set(r.sig, v);
        else if (now - Number(r.p.eventDate) > VOID_AFTER_MS) got.set(r.sig, { status: "void", actual: null, why: "no ESPN final 7 days after the start" });
        else out.waiting++;
      }
      if (!got.size) continue;
      /* what is told and counted belongs to the write that got through: a write that met another one is made again from the start */
      let told = [], voids = 0;
      const kept = await update(env, key(user, d), { rows: {} }, (cur) => {
        let n = 0; told = []; voids = 0;
        got.forEach((v, sig) => { const r = cur.rows && cur.rows[sig]; if (!r || r.status !== "pending" || r.p.off === true) return; r.status = v.status; r.actual = v.actual; r.settled = now; if (v.why) r.why = v.why; n++; told.push(pushItemOf(r.p, v.status, v.actual)); if (v.status === "void") voids++; });
        return n ? cur : false;
      });
      if (kept) { out.notify.push(...told); out.void += voids; out.settled += told.length - voids; }
    }
  }
  return out;
}
