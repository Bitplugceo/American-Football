/* Book on SportyBet for the American football page (ported from the tennis worker's sporty.js, 18 Dec 2026). Until now
   the page booked through the basketball worker; the basketball Cloudflare account now carries basketball alone.
     POST /sporty/book    {selections:[{eventId, marketId, specifier, outcomeId}]} -> {ok, bizCode, data:{shareCode, shareURL}}
     GET  /sporty/booking?code=XXXX                    -> SportyBet's answer for that booking code
   One request each, through the shared gate's booking lane (10 s apart, own pause), as the American football engine. */
import { sbGate } from "./gate.js";

export const MAX_BOOK_SELECTIONS = 50;
export function cleanSelections(sels) {
  if (!Array.isArray(sels) || sels.length < 1 || sels.length > MAX_BOOK_SELECTIONS) return { error: "selections_must_be_1_to_" + MAX_BOOK_SELECTIONS };
  const out = [], seen = new Set();
  for (let i = 0; i < sels.length; i++) {
    const s = sels[i]; if (!s || typeof s !== "object") return { error: "invalid_selection_at_index_" + i };
    let eventId = String(s.eventId || "").trim(); const marketId = String(s.marketId || "").trim(), outcomeId = String(s.outcomeId || "").trim(), specifier = s.specifier != null ? String(s.specifier).trim() : "";
    if (!eventId || !marketId || !outcomeId) return { error: "selection_" + i + "_missing_required_field" };
    if (/^\d+$/.test(eventId)) eventId = "sr:match:" + eventId;
    if (!/^sr:match:\d{1,20}$/.test(eventId) || !/^\d{1,6}$/.test(marketId) || !/^\d{1,8}$/.test(outcomeId) || specifier.length > 80 || /[^\w=|.+\-:]/.test(specifier)) return { error: "selection_" + i + "_malformed" };
    const k = eventId + "|" + marketId + "|" + specifier; if (seen.has(k)) return { error: "selection_" + i + "_duplicate_market" }; seen.add(k);
    const sel = { eventId, marketId, outcomeId, specifier }; if (s.productId != null && String(s.productId) !== "") sel.productId = String(s.productId);
    out.push(sel);
  }
  return { selections: out };
}
export function bookReason(bizCode, message) {
  const m = String(message || "").toLowerCase();
  if (bizCode === 10000) return "ok"; if (bizCode === 19411) return "rate_limited";
  if (/suspend|closed|not open|inactive/.test(m)) return "market_suspended"; if (/odds|price|change/.test(m)) return "odds_changed";
  if (/stake|amount|limit|maximum|minimum/.test(m)) return "stake_limit"; if (/not exist|invalid|not found|unknown/.test(m)) return "selection_not_found";
  if (/login|auth|token|session/.test(m)) return "auth_required"; if (/event.*end|finished|result/.test(m)) return "event_finished";
  return "upstream_rejected";
}
const gateRefusal = (r) => ({ ok: false, status: 429, error: "rate_limited", reason: "gate_" + r.gate, message: r.reason || null, retryAt: r.retryAt || null });
export async function bookSelections(env, selections) {
  const r = await sbGate(env, { path: "orders/share", method: "POST", body: JSON.stringify({ selections }), kind: "book", owner: "tt", reuseMs: 0, maxWaitMs: 25e3 });
  if (r.gate === "paused" || r.gate === "limited" || r.gate === "busy" || r.gate === "cap") return gateRefusal(r);
  if (r.gate !== "ok") return { ok: false, status: 502, error: "upstream_fetch_failed", message: r.error || null };
  let data = null; try { data = JSON.parse(r.text); } catch (_e) {}
  if (!data) return { ok: false, status: 502, error: "upstream_not_json", upstreamStatus: r.status };
  const bizCode = data.bizCode != null ? Number(data.bizCode) : null, message = data.message != null ? String(data.message) : "";
  if (bizCode === 10000 && data.data && data.data.shareCode) return { ok: true, status: 200, bizCode, data: { shareCode: String(data.data.shareCode), shareURL: String(data.data.shareURL || data.data.shareUrl || "") } };
  return { ok: false, status: r.status >= 200 && r.status < 300 ? 422 : 502, error: message || "upstream_error", reason: bookReason(bizCode, message), bizCode, upstreamStatus: r.status };
}
export async function bookingLookup(env, code) {
  const c = String(code || "").toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(c)) return { ok: false, status: 400, error: "bad_code", message: "code must be 4-12 letters or digits" };
  const r = await sbGate(env, { path: "orders/share/" + encodeURIComponent(c), method: "GET", kind: "book", owner: "tt", reuseMs: 120e3, maxWaitMs: 25e3 });
  if (r.gate === "paused" || r.gate === "limited" || r.gate === "busy" || r.gate === "cap") return gateRefusal(r);
  if (r.gate !== "ok") return { ok: false, status: 502, error: "upstream_fetch_failed", message: r.error || null };
  let data = null; try { data = JSON.parse(r.text); } catch (_e) {}
  if (!data) return { ok: false, status: 502, error: "upstream_not_json", upstreamStatus: r.status };
  if (Number(data.bizCode) !== 10000) return { ok: false, status: 422, error: data.message || "upstream_error", bizCode: data.bizCode != null ? Number(data.bizCode) : null };
  return Object.assign({ ok: true, status: 200 }, data);
}
