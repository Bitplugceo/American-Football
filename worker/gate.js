/* SbGate: the ONLY door to SportyBet. One Durable Object instance ("tabletennis") serialises every SportyBet
   request from every copy of the worker, so SportyBet never sees a burst from us.

     - at least GAP_MS (10 s) between any two SportyBet requests, whatever asked for them
     - identical GETs asked again within `reuseMs` get the last answer (no new request)
     - a rate-limit answer (bizCode 19411, HTTP 429, or a 403 "Request blocked" page) pauses ALL requests:
       10 min, then 20, 40 ... up to 4 h; one clean answer resets it
     - a daily ceiling (DAILY_CAP) that is never exceeded
     - a caller that cannot be served within its maxWaitMs gets { gate: "busy" } instead of waiting forever
   Everything is kept in Durable Object storage, so a restart cannot forget a pause.
   The same class runs in-process in tests and as a fallback when the binding is missing (then it only
   serialises within one copy of the worker, which /tn/health reports). */

export const GAP_MS = 10000;
export const DAILY_CAP = 4000; /* safety ceiling; the planned load is about 1,500 a day (see docs) */
const PAUSE_MIN_MS = 10 * 60e3, PAUSE_MAX_MS = 4 * 3600e3;
const SB_BASE = "https://www.sportybet.com/api/ng/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
export const READ_HEADERS = { "User-Agent": UA, Accept: "application/json", Referer: "https://www.sportybet.com/ng/", clientid: "web", operid: "2", platform: "web" };
/* copied from the basketball worker's booking route, which books successfully */
export const BOOK_HEADERS = { "Content-Type": "application/json", Accept: "application/json", clientid: "web", operid: "2", platform: "web", "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36" };

const gapMs = () => (typeof globalThis.__TN_GATE_GAP_MS === "number" ? globalThis.__TN_GATE_GAP_MS : GAP_MS); /* tests only */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
function limitedAnswer(status, text) {
  if (status === 429) return true;
  if (/"bizCode"\s*:\s*19411/.test(text || "") || /rate limit exceeded/i.test(text || "")) return true;
  if (status === 403 && /request blocked|could not be satisfied/i.test(text || "")) return true;
  return false;
}

export class SbGate {
  constructor(state, env) {
    this.state = state; this.env = env; this.chain = Promise.resolve(); this.memo = new Map();
    this.s = { nextAt: 0, pausedUntil: 0, pauseMs: 0, day: today(), count: 0, last: null, limited: 0, lastLimitAt: 0 };
    this.ready = (state && state.storage) ? state.storage.get("gate").then((v) => { if (v) this.s = Object.assign(this.s, v); }) : Promise.resolve();
  }
  async save() { if (this.state && this.state.storage) await this.state.storage.put("gate", this.s); }
  status() { return { nextAt: this.s.nextAt, pausedUntil: this.s.pausedUntil, pauseMs: this.s.pauseMs, today: this.s.day, count: this.s.count, cap: DAILY_CAP, gapMs: gapMs(), last: this.s.last, limitedTotal: this.s.limited, lastLimitAt: this.s.lastLimitAt }; }

  /* req = { path, method, body, kind, reuseMs, maxWaitMs } -> { gate, status, text, at, reused } */
  run(req) {
    const p = this.chain.then(() => this.one(req));
    this.chain = p.catch(() => {});
    return p;
  }
  async one(req) {
    await this.ready;
    const now0 = Date.now(), key = (req.method || "GET") + " " + req.path;
    if (this.s.day !== today()) { this.s.day = today(); this.s.count = 0; }
    if ((req.method || "GET") === "GET" && req.reuseMs > 0) { const m = this.memo.get(key); if (m && now0 - m.at < req.reuseMs) return { gate: "ok", status: m.status, text: m.text, at: m.at, reused: true }; }
    if (now0 < this.s.pausedUntil) return { gate: "paused", retryAt: this.s.pausedUntil, reason: "SportyBet asked us to slow down; paused until " + new Date(this.s.pausedUntil).toISOString() };
    if (this.s.count >= DAILY_CAP) return { gate: "cap", reason: "daily SportyBet request ceiling (" + DAILY_CAP + ") reached" };
    const wait = Math.max(0, this.s.nextAt - now0);
    if (wait > (req.maxWaitMs || 30000)) return { gate: "busy", retryAt: this.s.nextAt, reason: "SportyBet queue busy for " + Math.round(wait / 1000) + " s" };
    if (wait) await sleep(wait);
    this.s.nextAt = Date.now() + gapMs(); this.s.count++;
    let status = 0, text = "";
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), req.kind === "book" ? 15000 : 20000);
      const res = await fetch(SB_BASE + req.path, { method: req.method || "GET", headers: req.method === "POST" ? BOOK_HEADERS : READ_HEADERS, body: req.body || undefined, signal: ctl.signal });
      status = res.status; text = await res.text(); clearTimeout(t);
    } catch (e) { this.s.last = { at: Date.now(), path: req.path, kind: req.kind, error: String(e && e.message || e) }; await this.save(); return { gate: "error", error: "sportybet_fetch_failed: " + String(e && e.message || e) }; }
    const at = Date.now();
    if (limitedAnswer(status, text)) {
      this.s.pauseMs = Math.min(PAUSE_MAX_MS, this.s.pauseMs ? this.s.pauseMs * 2 : PAUSE_MIN_MS);
      this.s.pausedUntil = at + this.s.pauseMs; this.s.limited++; this.s.lastLimitAt = at;
      this.s.last = { at, path: req.path, kind: req.kind, status, limited: true };
      await this.save();
      return { gate: "limited", status, text: text.slice(0, 300), retryAt: this.s.pausedUntil, reason: "SportyBet rate limit; every SportyBet call paused for " + Math.round(this.s.pauseMs / 60000) + " min" };
    }
    this.s.pauseMs = 0; this.s.last = { at, path: req.path.slice(0, 120), kind: req.kind, status };
    if ((req.method || "GET") === "GET" && status === 200 && req.reuseMs > 0) { this.memo.set(key, { at, status, text }); if (this.memo.size > 12) this.memo.delete(this.memo.keys().next().value); }
    await this.save();
    return { gate: "ok", status, text, at };
  }

  /* Durable Object entry point: POST /run {req} or GET /status. The SportyBet body goes back as the raw
     response body (no re-encoding: that would cost CPU on large pages); the gate verdict rides in X-Gate. */
  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname === "/status") { await this.ready; return Response.json(this.status()); }
    const req = await request.json();
    const r = await this.run(req); const text = r.text || ""; const meta = Object.assign({}, r); delete meta.text;
    return new Response(text, { headers: { "X-Gate": JSON.stringify(meta) } });
  }
}

/* Worker-side helper: send one SportyBet request through the gate. */
let localGate = null;
export function gateMode(env) { return env && env.TT_GATE && typeof env.TT_GATE.idFromName === "function" ? "durable-object" : "in-process (one worker copy only)"; }
export async function sbGate(env, req) {
  if (gateMode(env) === "durable-object") {
    const stub = env.TT_GATE.get(env.TT_GATE.idFromName("tabletennis"));
    const r = await stub.fetch("https://gate/run", { method: "POST", body: JSON.stringify(req) });
    let meta; try { meta = JSON.parse(r.headers.get("X-Gate") || "{}"); } catch (_e) { meta = { gate: "error", error: "gate_reply_unreadable" }; }
    meta.text = await r.text(); return meta;
  }
  if (!localGate) localGate = new SbGate(null, env);
  return localGate.run(req);
}
export async function gateStatus(env) {
  if (gateMode(env) === "durable-object") { const stub = env.TT_GATE.get(env.TT_GATE.idFromName("tabletennis")); return (await stub.fetch("https://gate/status")).json(); }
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
