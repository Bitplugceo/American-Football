/* Tracked picks kept on the worker and settled around the clock (owner order 18 Dec 2026: the table tennis tracker
   works like the tennis one). The page already speaks this contract (index.html syncPicksToWorker / autoSettle):
     POST /tt/picks {picks:[page pick objects]}  -> {ok, added, updated}   (total points: marketKey ft or h1)
     GET  /tt/picks?since=<ms>                    -> {ok, rows:[{sig, status, actual, settled, mk}]}
   Optional X-TT-Key header keeps one device group's picks apart from another's (stored under a hash of it).
   The cron settles pending picks every 10 minutes, 20 minutes after their start:
     Setka Cup (SportyBet ids)        from the finals this worker already stores (no SportyBet request)
     Czech Liga Pro, TT Elite (sr:match:<number>)  from Sportradar match_info
   A final must be complete and valid (every set won at 11+ by 2, the winner reached the best-of); walkover,
   retirement or cancellation settles void; anything else stays pending (the page re-checks every row it gets). */
import { getJson, update, list } from "./store.js";
import { findStoredFinal } from "./legacy.js";
import { pushItemOf } from "./push.js";

const DAY = 864e5, dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/";
export const SETTLE_EVERY_MIN = 10, SETTLE_AFTER_MS = 20 * 60e3, SETTLE_DAYS = 4, MAX_GISMO_PER_RUN = 15;
const key = (user, day) => "picks/" + user + "/" + day + ".json";

export async function userOf(request) {
  const k = String(request.headers.get("X-TT-Key") || "").trim();
  if (!k) return "default";
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tt-picks|" + k));
  return [...new Uint8Array(h)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
/* TT-SETKA-ID-V1 (19 Dec 2026: Setka Cup picks never reached the worker). A Setka Cup fixture is listed by its Setka game
   number ("47539"), but its stored final and its SportyBet booking use the SportyBet id ("sr:match:B..."). The pick
   already carries that id in its booking selection, so the worker keys the pick by it. */
export function sbIdOf(p) {
  const ids = [p && p.eventId, p && p.bookEventId, p && p.sourceEventId, p && p.book && p.book.eventId].map((x) => String(x || ""));
  return ids.find((x) => /^sr:match:[\w|+=-]{1,80}$/.test(x)) || ids[0];
}
/* the parts of a page pick the settler needs (the page keeps its full copy) */
export function cleanPick(p) {
  if (!p || typeof p !== "object") return null;
  const mk = String(p.marketKey || ""), side = String(p.side || "").toUpperCase(), line = Number(p.line), t = Number(p.eventDate), id = sbIdOf(p);
  if (!["ft", "h1"].includes(mk) || !["OVER", "UNDER"].includes(side) || !Number.isFinite(line) || !(t > 0) || !/^sr:match:[\w|+=-]{1,80}$/.test(id)) return null;
  const sig = String(p.signature || id + "|" + mk); if (sig.length > 140) return null;
  const bo = Number(p.bo);
  return { sig, p: { eventId: id, eventDate: t, marketKey: mk, side, line, bo: [3, 5, 7].includes(bo) ? bo : null, league: String(p.league || "").slice(0, 80), home: String(p.homeTeam || "").slice(0, 60), away: String(p.awayTeam || "").slice(0, 60),
    /* TT-SHADOW-V1 (owner order 18 Dec 2026, LOCK-46 lifted for page-made auto picks): the whole-slate run's picks carry
       src "shadow" and the fields the tracker shows, so every device can list them as Auto */
    src: p.src === "shadow" ? "shadow" : "", pick: String(p.pick || "").slice(0, 40), grade: String(p.grade || "").slice(0, 8),
    proj: Number.isFinite(Number(p.proj)) && p.proj !== null ? Number(p.proj) : null, edge: Number.isFinite(Number(p.edge)) && p.edge !== null ? Number(p.edge) : null,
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
    Object.values(doc && doc.rows || {}).forEach((r) => { if (Number(r.p && r.p.eventDate) >= since - DAY) rows.push({ sig: r.sig, status: r.status, actual: r.actual, settled: r.settled || 0, mk: r.p.marketKey === "ft" ? "238" : "h1", id: r.p.eventId, t: r.p.eventDate, line: r.p.line, side: r.p.side,
      src: r.p.src || "", lg: r.p.league, bo: r.p.bo, h: r.p.home, a: r.p.away, start: r.p.eventDate, created: r.p.created || r.at, pick: r.p.pick || "", grade: r.p.grade || "", proj: r.p.proj == null ? null : r.p.proj, edge: r.p.edge == null ? null : r.p.edge, mv: r.p.mv || "", play: true }); });
  }
  return { status: 200, body: { ok: true, n: rows.length, rows } };
}

/* ---------- finals ---------- */
const validSet = (a, b) => Number.isInteger(a) && Number.isInteger(b) && Math.max(a, b) >= 11 && Math.abs(a - b) >= 2 && (Math.max(a, b) === 11 ? Math.min(a, b) <= 9 : Math.abs(a - b) === 2);
/* {sets:[[a,b],...], sa, sb} or {void:true} or null (not final / not valid) */
export function finalFromSporty(r) {
  if (!r) return null;
  const ms = String(r.matchStatus || "");
  if (/walkover|retire|cancel|abandon|w\.?o\.?$/i.test(ms)) return { void: true, why: ms };
  if (!/ended|finished|^ft$|aet/i.test(ms) && Number(r.status) !== 4) return null;
  const sets = (Array.isArray(r.gameScore) ? r.gameScore : []).map((x) => String(x).split(":").map(Number));
  return checkSets(sets);
}
export function finalFromGismo(m) {
  if (!m) return null;
  if (m.walkover || m.retired || m.canceled || m.removed) return { void: true, why: m.walkover ? "walkover" : m.retired ? "retired" : "cancelled" };
  const st = m.status || {};
  if (!(Number(st._id) === 100 || /^ended$/i.test(String(st.name || "")))) return null;
  const sets = []; for (let i = 1; i <= 7; i++) { const p = m.periods && m.periods["p" + i]; if (!p) break; sets.push([Number(p.home), Number(p.away)]); }
  return checkSets(sets);
}
function checkSets(sets) {
  if (!sets.length || !sets.every(([a, b]) => validSet(a, b))) return null;
  const sa = sets.filter(([a, b]) => a > b).length, sb = sets.length - sa;
  return { sets, sa, sb };
}
/* the pick's verdict from a final, or null */
export function verdict(p, f) {
  if (!f) return null;
  if (f.void) return { status: "void", actual: null, why: f.why || "void" };
  const need = Number(p.bo) ? (Number(p.bo) + 1) / 2 : null, win = Math.max(f.sa, f.sb);
  if (need ? win !== need : ![2, 3, 4].includes(win)) return null; /* the winner must have reached the match's best-of */
  const total = f.sets.reduce((s, [a, b]) => s + a + b, 0), set1 = f.sets[0][0] + f.sets[0][1];
  const actual = p.marketKey === "ft" ? total : set1;
  if (!(p.marketKey === "ft" ? total >= 33 : set1 >= 11)) return null;
  const line = Number(p.line);
  return { status: actual === line ? "push" : (actual > line) === (p.side === "OVER") ? "win" : "loss", actual };
}
async function gismoMatch(id, fetchImpl) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await (fetchImpl || fetch)(GISMO + "match_info/" + id, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: ctl.signal });
    if (!r.ok) return null; const j = await r.json(); return j && j.doc && j.doc[0] && j.doc[0].data && j.doc[0].data.match || null;
  } catch (_e) { return null; } finally { clearTimeout(t); }
}
/* the cron's settle pass: every user's pending picks of the last SETTLE_DAYS days */
export async function settlePicks(env, now, fetchImpl) {
  now = now || Date.now();
  const users = Object.keys(((await getJson(env, "picks/users.json", { users: {} })).value || {}).users || {}).slice(0, 30);
  const out = { users: users.length, checked: 0, settled: 0, void: 0, gismo: 0, waiting: 0, notify: [] }; /* notify: PUSH-V1 */
  for (const user of users) {
    for (let i = 0; i < SETTLE_DAYS; i++) {
      const d = dayOf(now - i * DAY), doc = (await getJson(env, key(user, d), null)).value;
      const pend = Object.values(doc && doc.rows || {}).filter((r) => r.status === "pending" && Number(r.p.eventDate) < now - SETTLE_AFTER_MS);
      if (!pend.length) continue;
      const got = new Map(), memo = new Map();
      for (const r of pend) {
        out.checked++;
        let f = memo.get(r.p.eventId);
        if (f === undefined) {
          const num = /^sr:match:(\d+)$/.exec(r.p.eventId);
          if (num) { if (out.gismo >= MAX_GISMO_PER_RUN) { out.waiting++; continue; } out.gismo++; f = finalFromGismo(await gismoMatch(num[1], fetchImpl)); }
          else f = finalFromSporty(await findStoredFinal(env, r.p.eventId, r.p.eventDate));
          memo.set(r.p.eventId, f);
        }
        const v = verdict(r.p, f); if (v) got.set(r.sig, v); else out.waiting++;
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
