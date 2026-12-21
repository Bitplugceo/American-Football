/* Tracked picks kept on the worker and settled around the clock (American football, AF-ENGINE-V1). The page speaks this
   contract (index.html syncPicksToWorker / autoSettle):
     POST /af/picks {picks:[page pick objects]}  -> {ok, added, updated}   (marketKey ft, h1, tth, tta or hcp)
     GET  /af/picks?since=<ms>                    -> {ok, rows:[{sig, status, actual, settled, mk, ...}]}
   Optional X-TT-Key header keeps one device group's picks apart from another's (stored under a hash of it).
   The cron settles pending picks every 10 minutes, 3 hours after their start, from the ESPN finals this worker stores
   (worker/espn.js, worker/settle.js): never SportyBet. A postponed or cancelled game settles void; a game with no final
   7 days after its start settles void too (nothing is ever guessed). */
import { getJson, update, list } from "./store.js";
import { verdict, finalsLookup, AF_MARKETS, MARKET_IDS, SIDES } from "./settle.js";
import { pushItemOf } from "./push.js";

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const SETTLE_EVERY_MIN = 10, SETTLE_AFTER_MS = 3 * 3600e3, SETTLE_DAYS = 9, VOID_AFTER_MS = 7 * DAY;
const key = (user, day) => "picks/" + user + "/" + day + ".json";

export async function userOf(request) {
  const k = String(request.headers.get("X-AF-Key") || request.headers.get("X-TT-Key") || "").trim(); /* AF-NAMES-V1: new header name; the old one still read for pages not yet updated */
  if (!k) return "default";
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tt-picks|" + k));
  return [...new Uint8Array(h)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
/* the SportyBet id of a pick (the page's eventId, or its booking selection's) */
export function sbIdOf(p) {
  const ids = [p && p.eventId, p && p.bookEventId, p && p.book && p.book.eventId].map((x) => String(x || ""));
  return ids.find((x) => /^sr:match:[\w|+=-]{1,80}$/.test(x)) || ids[0];
}
/* the parts of a page pick the settler needs (the page keeps its full copy) */
export function cleanPick(p) {
  if (!p || typeof p !== "object") return null;
  const mk = String(p.marketKey || ""), side = String(p.side || "").toUpperCase(), line = Number(p.line), t = Number(p.eventDate), id = sbIdOf(p);
  const lk = String(p.lk || p.leagueKey || ""), espnId = String(p.espnId || ""), hid = String(p.hid || "");
  if (!AF_MARKETS.includes(mk) || !SIDES.includes(side) || !Number.isFinite(line) || !(t > 0) || !/^sr:match:[\w|+=-]{1,80}$/.test(id)) return null;
  if (!/^(nfl|ncaaf)$/.test(lk) || !/^\d{1,12}$/.test(espnId) || !/^\d{1,8}$/.test(hid)) return null;
  const sig = String(p.signature || id + "|" + mk); if (sig.length > 140) return null;
  return { sig, p: { eventId: id, eventDate: t, marketKey: mk, side, line, lk, espnId, hid, league: String(p.league || "").slice(0, 80), home: String(p.homeTeam || "").slice(0, 60), away: String(p.awayTeam || "").slice(0, 60),
    /* the whole-slate run's picks carry src "shadow" and the fields the tracker shows, so every device lists them as Auto */
    src: p.src === "shadow" ? "shadow" : "", pick: String(p.pick || "").slice(0, 60), grade: String(p.grade || "").slice(0, 8),
    proj: Number.isFinite(Number(p.proj)) && p.proj !== null ? Number(p.proj) : null, edge: Number.isFinite(Number(p.edge)) && p.edge !== null ? Number(p.edge) : null,
    prob: Number(p.prob) > 0 && Number(p.prob) < 1 ? Number(p.prob) : null, mid: p.midLine != null && Number.isFinite(Number(p.midLine)) ? Number(p.midLine) : null,
    mv: String(p.mv || "").slice(0, 40), created: Number(p.createdAt) > 0 ? Number(p.createdAt) : Date.now() } };
}
const sameBet = (a, b) => a && b && a.eventId === b.eventId && a.marketKey === b.marketKey && a.side === b.side && Number(a.line) === Number(b.line);

export async function picksPost(request, env) {
  let body = null; try { body = await request.json(); } catch (_e) {}
  const raw = Array.isArray(body && body.picks) ? body.picks.slice(0, 200) : null;
  if (!raw) return { status: 400, body: { ok: false, error: "picks_array_required" } };
  const user = await userOf(request), byDay = new Map(); let bad = 0;
  raw.forEach((p) => { const c = cleanPick(p); if (!c) { bad++; return; } const d = dayOf(c.p.eventDate); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(c); });
  let added = 0, updated = 0;
  for (const [d, rows] of byDay) {
    await update(env, key(user, d), { rows: {} }, (doc) => {
      doc.rows = doc.rows || {};
      rows.forEach((c) => {
        const ex = doc.rows[c.sig];
        if (!ex) { doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p }; added++; }
        else if (sameBet(ex.p, c.p)) { if (c.p.src === "shadow" && ex.p.src !== "shadow") { ex.p.src = "shadow"; updated++; } } /* the same bet made by you and by the auto run stays Auto */
        else if (!sameBet(ex.p, c.p)) { doc.rows[c.sig] = { sig: c.sig, status: "pending", actual: null, settled: 0, at: Date.now(), p: c.p, note: "re-run changed the bet" }; updated++; }
      });
      return doc;
    });
  }
  if (byDay.size) await update(env, "picks/users.json", { users: {} }, (u) => { u.users = u.users || {}; u.users[user] = Date.now(); return u; });
  return { status: 200, body: { ok: true, added, updated, refused: bad } };
}
export async function picksGet(request, url, env) {
  const user = await userOf(request), now = Date.now();
  const since = Math.max(now - 35 * DAY, Number(url.searchParams.get("since")) || now - 30 * DAY);
  const rows = [];
  for (let t = since - DAY; t <= now + 2 * DAY; t += DAY) {
    const doc = (await getJson(env, key(user, dayOf(t)), null)).value;
    Object.values(doc && doc.rows || {}).forEach((r) => { if (Number(r.p && r.p.eventDate) >= since - DAY) rows.push({ sig: r.sig, status: r.status, actual: r.actual, settled: r.settled || 0, mk: r.p.marketKey, mid: MARKET_IDS[r.p.marketKey] || "", lk: r.p.lk, espnId: r.p.espnId, hid: r.p.hid, id: r.p.eventId, t: r.p.eventDate, line: r.p.line, side: r.p.side,
      src: r.p.src || "", lg: r.p.league,  h: r.p.home, a: r.p.away, start: r.p.eventDate, created: r.p.created || r.at, pick: r.p.pick || "", grade: r.p.grade || "", proj: r.p.proj == null ? null : r.p.proj, edge: r.p.edge == null ? null : r.p.edge, mv: r.p.mv || "", prob: r.p.prob == null ? null : r.p.prob, midLine: r.p.mid == null ? null : r.p.mid, play: true }); });
  }
  return { status: 200, body: { ok: true, n: rows.length, rows } };
}

/* the cron's settle pass: every user's pending picks of the last SETTLE_DAYS days */
export async function settlePicks(env, now) {
  now = now || Date.now();
  const users = Object.keys(((await getJson(env, "picks/users.json", { users: {} })).value || {}).users || {}).slice(0, 30);
  const out = { users: users.length, checked: 0, settled: 0, void: 0, waiting: 0, notify: [] }; /* notify: PUSH-V1 */
  const finalOf = finalsLookup(env);
  for (const user of users) {
    for (let i = 0; i < SETTLE_DAYS; i++) {
      const d = dayOf(now - i * DAY), doc = (await getJson(env, key(user, d), null)).value;
      const pend = Object.values(doc && doc.rows || {}).filter((r) => r.status === "pending" && Number(r.p.eventDate) < now - SETTLE_AFTER_MS);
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
      await update(env, key(user, d), { rows: {} }, (cur) => {
        let n = 0;
        got.forEach((v, sig) => { const r = cur.rows && cur.rows[sig]; if (!r || r.status !== "pending") return; r.status = v.status; r.actual = v.actual; r.settled = now; if (v.why) r.why = v.why; n++; out.notify.push(pushItemOf(r.p, v.status, v.actual)); if (v.status === "void") out.void++; else out.settled++; });
        return n ? cur : false;
      });
    }
  }
  return out;
}
