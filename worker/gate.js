/* SbGate (bound as TT_GATE, class TtGate): the ONLY door to SportyBet for the table tennis worker. Ported from the
   tennis worker, which measured SportyBet's limit on 17 Dec 2026 (below).
   SbGate: the ONLY door to SportyBet. One Durable Object instance ("tabletennis-<region>", see gatePlace) serialises every SportyBet
   request from every copy of the worker, so SportyBet never sees a burst from us.

     - two lanes, each with its own queue: "read" (factsCenter lists and results, all background work and
       live scores) and "book" (your Book presses), so a booking never waits behind the line fetching
     - read lane: at least GAP_MS (10 MIN) between requests. On 17 Dec 2026 every request sent 10 min or
       more after the previous one was answered (4 of 4); every refusal came less than 10 min after another
       request (10 s, 30 s, and the third in a row at 5-min spacing). After a rate-limit answer the gap
       widens (x2, at most 30 min) and narrows by 10% per answered request, never below 10 min
     - book lane: BOOK_GAP_MS (10 s) between bookings, its own pause on a rate-limit answer
     - identical GETs asked again within `reuseMs` get the last answer (no new request)
     - a rate-limit answer (bizCode 19411, HTTP 429, or a 403 "Request blocked" page) pauses ALL requests:
       10 min, then 20, 40 ... up to 4 h; one clean answer resets it
     - a daily ceiling (DAILY_CAP) that is never exceeded
     - a caller that cannot be served within its maxWaitMs gets { gate: "busy" } instead of waiting forever
     - SHARED BY TWO ENGINES (owner order 18 Dec 2026): the ice hockey worker runs on this Cloudflare account and
       sends its SportyBet requests through this same object (binding to TtGate with script_name, same name as
       gateStub below), so the two engines can never reach SportyBet at the same time: one queue, one gap, one
       pause, one daily ceiling. Each request names its engine (owner "tt" or "ih"). They take turns: when the
       engine that went last asks again while the other engine is waiting (it asked after that request and not
       more than one gap + 2 min ago), the request is refused as "busy" so the other engine goes next. An engine
       that is not asking is skipped, so a quiet engine never holds the other one up.
   Everything is kept in Durable Object storage, so a restart cannot forget a pause.
   The same class runs in-process in tests and as a fallback when the binding is missing (then it only
   serialises within one copy of the worker, which /tn/health reports). */

export const GAP_MS = 10 * 60e3;      /* read lane floor */
export const BOOK_GAP_MS = 10000;     /* book lane */
export const DAILY_CAP = 400; /* safety ceiling: reads are at most 144 a day at the 10-min floor, plus bookings */
const PAUSE_MIN_MS = 10 * 60e3, PAUSE_MAX_MS = 4 * 3600e3;
const SB_BASE = "https://www.sportybet.com/api/ng/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
export const READ_HEADERS = { "User-Agent": UA, Accept: "application/json", Referer: "https://www.sportybet.com/ng/", clientid: "web", operid: "2", platform: "web" };
/* copied from the basketball worker's booking route, which books successfully */
export const BOOK_HEADERS = { "Content-Type": "application/json", Accept: "application/json", clientid: "web", operid: "2", platform: "web", "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36" };

const gapMs = () => (typeof globalThis.__TN_GATE_GAP_MS === "number" ? globalThis.__TN_GATE_GAP_MS : GAP_MS); /* tests only */
const bookGapMs = () => (typeof globalThis.__TN_GATE_GAP_MS === "number" ? globalThis.__TN_GATE_GAP_MS : BOOK_GAP_MS);
export const GAP_MAX_MS = 30 * 60e3;
export function widenGap(cur, base) { return Math.min(GAP_MAX_MS, Math.max(base * 3, (cur || base) * 2)); }
export function narrowGap(cur, base) { const g = Math.round((cur || base) * 0.9); return g <= base ? base : g; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const OWNERS = { tt: "american football", ih: "ice hockey" }; /* owner "tt" is the American football engine (this script, formerly table tennis) */
export function ownerOf(req) { const o = String((req && req.owner) || "tt").toLowerCase(); return Object.prototype.hasOwnProperty.call(OWNERS, o) ? o : "tt"; }
/* the engine that should go next on a lane, or null when the asker may go: another engine asked after the last
   served request on this lane, and not long ago (gap + 2 min), while the asker was the one served last */
export function turnHolder(T, owner, now, gap) {
  if (!T || T.last !== owner) return null;
  for (const o of Object.keys(T.want || {})) { if (o === owner) continue; const w = T.want[o] || 0; if (w >= (T.at || 0) && w > 0 && now - w <= gap + 120e3) return o; }
  return null;
}
const today = () => new Date().toISOString().slice(0, 10);
function limitedAnswer(status, text) {
  if (status === 429) return true;
  if (/"bizCode"\s*:\s*19411/.test(text || "") || /rate limit exceeded/i.test(text || "")) return true;
  if (status === 403 && /request blocked|could not be satisfied/i.test(text || "")) return true;
  return false;
}

export class SbGate {
  constructor(state, env) {
    this.state = state; this.env = env; this.chains = { read: Promise.resolve(), book: Promise.resolve() }; this.memo = new Map();
    this.s = { nextAt: 0, pausedUntil: 0, pauseMs: 0, day: today(), count: 0, last: null, limited: 0, lastLimitAt: 0, gap: 0, book: null };
    const fix = () => {
      if (!this.s.book) this.s.book = { nextAt: 0, pausedUntil: 0, pauseMs: 0 };
      if (!this.s.turn) this.s.turn = { read: { last: null, at: 0, want: {} }, book: { last: null, at: 0, want: {} } };
      if (!this.s.byOwner || this.s.byOwner.day !== today()) this.s.byOwner = { day: today() };
    };
    fix(); this.ready = (state && state.storage) ? state.storage.get("gate").then((v) => { if (v) this.s = Object.assign(this.s, v); fix(); }) : Promise.resolve();
  }
  gap() { return Math.max(gapMs(), Math.min(GAP_MAX_MS, this.s.gap || 0)); }
  laneOf(req) { return req.kind === "book" ? "book" : "read"; }
  async save() { if (this.state && this.state.storage) await this.state.storage.put("gate", this.s); }
  /* the Cloudflare colo (and country) this gate's outgoing requests leave from; not a SportyBet request. Re-checked every 6 h */
  async locate() {
    const w = this.s.where; if (w && Date.now() - w.at < 6 * 3600e3) return;
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 5000);
      const txt = await (await fetch("https://www.cloudflare.com/cdn-cgi/trace", { signal: ctl.signal })).text(); clearTimeout(t);
      const kv = Object.fromEntries(txt.split("\n").map((l) => l.split("=")).filter((a) => a.length === 2));
      this.s.where = { at: Date.now(), colo: kv.colo || null, loc: kv.loc || null }; await this.save();
    } catch (_e) { /* unknown is fine */ }
  }
  status() { return { where: this.s.where || null, nextAt: this.s.nextAt, pausedUntil: this.s.pausedUntil, pauseMs: this.s.pauseMs, today: this.s.day, count: this.s.count, cap: DAILY_CAP, gapMs: this.gap(), baseGapMs: gapMs(), last: this.s.last, limitedTotal: this.s.limited, lastLimitAt: this.s.lastLimitAt, book: this.s.book, turn: this.s.turn, byOwner: this.s.byOwner, owners: OWNERS }; }

  /* req = { path, method, body, kind, reuseMs, maxWaitMs } -> { gate, status, text, at, reused } */
  run(req) {
    const lane = this.laneOf(req);
    const p = this.chains[lane].then(() => this.one(req));
    this.chains[lane] = p.catch(() => {});
    return p;
  }
  async one(req) {
    await this.ready;
    const now0 = Date.now(), key = (req.method || "GET") + " " + req.path;
    if (this.s.day !== today()) { this.s.day = today(); this.s.count = 0; }
    if (!this.s.byOwner || this.s.byOwner.day !== today()) this.s.byOwner = { day: today() };
    const owner = ownerOf(req);
    if ((req.method || "GET") === "GET" && req.reuseMs > 0) { const m = this.memo.get(key); if (m && now0 - m.at < req.reuseMs) return { gate: "ok", status: m.status, text: m.text, at: m.at, reused: true }; }
    const book = this.laneOf(req) === "book", L = book ? this.s.book : this.s;
    if (now0 < L.pausedUntil) return { gate: "paused", retryAt: L.pausedUntil, reason: "SportyBet asked us to slow down; " + (book ? "booking" : "reading") + " paused until " + new Date(L.pausedUntil).toISOString() };
    if (this.s.count >= DAILY_CAP) return { gate: "cap", reason: "daily SportyBet request ceiling (" + DAILY_CAP + ") reached" };
    const laneGap = book ? bookGapMs() : this.gap(), T = this.s.turn[book ? "book" : "read"];
    T.want = T.want || {}; T.want[owner] = now0; /* this engine is asking now */
    const next = turnHolder(T, owner, now0, laneGap);
    if (next) { const retryAt = Math.max(L.nextAt, now0) + laneGap; await this.save(); return { gate: "busy", turn: next, retryAt, reason: "the " + OWNERS[next] + " engine's turn at SportyBet (the " + OWNERS[owner] + " engine went last)" }; }
    const wait = Math.max(0, L.nextAt - now0);
    if (wait > (req.maxWaitMs || 30000)) { await this.save(); return { gate: "busy", retryAt: L.nextAt, reason: "SportyBet queue busy for " + Math.round(wait / 1000) + " s" }; }
    if (wait) await sleep(wait);
    L.nextAt = Date.now() + laneGap; this.s.count++;
    T.last = owner; T.at = Date.now(); this.s.byOwner[owner] = (this.s.byOwner[owner] || 0) + 1;
    let status = 0, text = "";
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), req.kind === "book" ? 15000 : 20000);
      const res = await fetch(SB_BASE + req.path, { method: req.method || "GET", headers: req.method === "POST" ? BOOK_HEADERS : READ_HEADERS, body: req.body || undefined, signal: ctl.signal });
      status = res.status; text = await res.text(); clearTimeout(t);
    } catch (e) { this.s.last = { at: Date.now(), path: req.path, kind: req.kind, error: String(e && e.message || e) }; await this.save(); return { gate: "error", error: "sportybet_fetch_failed: " + String(e && e.message || e) }; }
    const at = Date.now();
    if (limitedAnswer(status, text)) {
      L.pauseMs = Math.min(PAUSE_MAX_MS, L.pauseMs ? L.pauseMs * 2 : PAUSE_MIN_MS);
      L.pausedUntil = at + L.pauseMs; this.s.limited++; this.s.lastLimitAt = at;
      if (!book) this.s.gap = widenGap(this.gap(), gapMs());
      this.s.last = { at, path: req.path.slice(0, 120), kind: req.kind, owner, status, limited: true, sample: String(text || "").replace(/\s+/g, " ").slice(0, 240) }; /* what SportyBet actually said (no secrets in it) */
      await this.save();
      return { gate: "limited", status, text: text.slice(0, 300), retryAt: L.pausedUntil, reason: "SportyBet rate limit; " + (book ? "booking" : "SportyBet reads") + " paused for " + Math.round(L.pauseMs / 60000) + " min" };
    }
    L.pauseMs = 0; if (!book) this.s.gap = narrowGap(this.gap(), gapMs()); this.s.last = { at, path: req.path.slice(0, 120), kind: req.kind, owner, status };
    if ((req.method || "GET") === "GET" && status === 200 && req.reuseMs > 0) { this.memo.set(key, { at, status, text }); if (this.memo.size > 12) this.memo.delete(this.memo.keys().next().value); }
    await this.save();
    return { gate: "ok", status, text, at };
  }

  /* Durable Object entry point: POST /run {req} or GET /status. The SportyBet body goes back as the raw
     response body (no re-encoding: that would cost CPU on large pages); the gate verdict rides in X-Gate. */
  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname === "/status") { await this.ready; await this.locate(); return Response.json(this.status()); }
    const req = await request.json();
    const r = await this.run(req); const text = r.text || ""; const meta = Object.assign({}, r); delete meta.text;
    return new Response(text, { headers: { "X-Gate": JSON.stringify(meta) } });
  }
}

/* Worker-side helper: send one SportyBet request through the gate. */
let localGate = null;
/* Where the gate runs decides which address SportyBet sees. The first gate ("tabletennis", created without a
   location hint by the deploy check from GitHub's US runners) got bizCode 19411 on EVERY request SportyBet did not
   reject as "Invalid": 3 of 3 between 22:50 and 00:05 UTC on 17/18 Dec 2026, the last two 30 min after the request
   before. The tennis gate, reading the same lists with the same headers at a 10-min spacing, is answered. So the gate
   is pinned to a region (TT_GATE_PLACE, default western Europe); the region is part of the object's name, so changing
   it starts a fresh gate there. /tt/health shows the colo the gate's requests leave from (gate.where). */
export const GATE_PLACE = "weur";
export function gatePlace(env) { const p = String((env && env.TT_GATE_PLACE) || GATE_PLACE).trim().toLowerCase(); return /^(wnam|enam|sam|weur|eeur|apac|oc|afr|me)$/.test(p) ? p : GATE_PLACE; }
/* The ice hockey worker reaches this object by the same name ("tabletennis-" + place); keep them in step. */
function gateStub(env) { const place = gatePlace(env); return env.TT_GATE.get(env.TT_GATE.idFromName("tabletennis-" + place), { locationHint: place }); }
export function gateMode(env) { return env && env.TT_GATE && typeof env.TT_GATE.idFromName === "function" ? "durable-object" : "in-process (one worker copy only)"; }
export async function sbGate(env, req) {
  if (gateMode(env) === "durable-object") {
    const stub = gateStub(env);
    const r = await stub.fetch("https://gate/run", { method: "POST", body: JSON.stringify(req) });
    let meta; try { meta = JSON.parse(r.headers.get("X-Gate") || "{}"); } catch (_e) { meta = { gate: "error", error: "gate_reply_unreadable" }; }
    meta.text = await r.text(); return meta;
  }
  if (!localGate) localGate = new SbGate(null, env);
  return localGate.run(req);
}
export async function gateStatus(env) {
  if (gateMode(env) === "durable-object") { const st = await (await gateStub(env).fetch("https://gate/status")).json(); st.place = gatePlace(env); return st; }
  if (!localGate) localGate = new SbGate(null, env);
  return localGate.status();
}
export function _resetLocalGate() { localGate = null; }
/* JSON read through the gate: { body } or { error, reason, retryAt } */
export async function sbJson(env, path, opt) {
  const r = await sbGate(env, Object.assign({ path, method: "GET", kind: "read", reuseMs: 0, maxWaitMs: 30000 }, opt || {}));
  if (r.gate !== "ok") return { error: "gate_" + r.gate, reason: r.reason || r.error || null, retryAt: r.retryAt || null };
  let body; try { body = JSON.parse(r.text); } catch (_e) { return { error: "sportybet_http_" + r.status + "_not_json", reason: String(r.text || "").slice(0, 160) }; }
  if (!body || body.bizCode !== 10000) return { error: "sportybet_bizcode_" + (body && body.bizCode), reason: body && (body.message || body.innerMsg) || null };
  return { body, at: r.at, reused: !!r.reused };
}
