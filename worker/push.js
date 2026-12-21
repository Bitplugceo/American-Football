/* PUSH-V1: Web Push for this engine (see the block comment below). */

/* PUSH-V1 19 Dec 2026 (owner: "for the notifications, they shouldn't send only if I'm inside the app, it should be
   working normally"). A phone shuts a Home Screen web app's code down soon after it leaves the screen, so a
   notification with the app closed has to come from this worker as a Web Push message (iPhone 16.4+, Home Screen
   apps only). This block is the same in all four engine workers:
     GET  /push-v1/key          the worker's public VAPID key (made once, kept in R2 next to the engine's data)
     POST /push-v1/subscribe    {sub: PushSubscription JSON}: the phone's push address (at most 6 kept)
     POST /push-v1/unsubscribe  {endpoint}
     POST /push-v1/test         sends "Notifications are working" to every saved phone, now
     POST /push-v1/watch        {picks:[...]}: the page's pending tracked picks (basketball, ice hockey), checked here
     GET  /push-v1/status
   Behind the engine's PIN lock like every other route. Push addresses are only accepted on the real push services
   (Apple, Google, Mozilla, Microsoft), so the worker never posts anywhere else. A message is encrypted for the phone
   (RFC 8291, aes128gcm) and signed with the VAPID key (RFC 8292); no outside library.
   Settled picks: tennis and American football settle tracked picks on this worker already, and each settle pass sends ONE
   grouped push for what it settled. Basketball and ice hockey settle on the page, so the page sends its pending picks
   here; after a game's expected end the cron reads the Sportradar final (match_info, never SportyBet; at most
   PUSH_SR_PER_TICK reads a run) and pushes the result. A verdict is only stated where the final decides it plainly
   (full-game total, ice hockey regulation total); otherwise the push gives the final score and the pick. */
const PUSH_STATE_KEY = "push-v1/state.json";
const PUSH_HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const PUSH_MAX_SUBS = 6, PUSH_MAX_WATCH = 600, PUSH_SR_PER_TICK = 8, PUSH_RECHECK_MS = 10 * 60e3, PUSH_GIVE_UP_MS = 30 * 3600e3;
const PUSH_GISMO = "https://stats.fn.sportradar.com/sportradar/en/Etc:UTC/gismo/match_info/";
function pushBucket(env) { return (env && (env.BRAIN_BUCKET || env.TT_BUCKET)) || null; }
function pushB64u(buf) { const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function pushUnb64u(str) { const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(s + "===".slice((s.length + 3) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
function pushCat() { const parts = Array.prototype.slice.call(arguments); const n = parts.reduce((s, p) => s + p.length, 0); const out = new Uint8Array(n); let o = 0; parts.forEach((p) => { out.set(p, o); o += p.length; }); return out; }
const pushTxt = (s) => new TextEncoder().encode(s);
async function pushHmac(key, data) { const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", k, data)); }
async function pushLoad(env) {
  const b = pushBucket(env); const def = { v: 1, subs: [], watch: {}, done: {}, sentAt: 0, log: [] };
  if (!b) return def;
  try { const o = await b.get(PUSH_STATE_KEY); if (!o) return def; const j = JSON.parse(await o.text()); return Object.assign(def, j && typeof j === "object" ? j : {}); } catch (_e) { return def; }
}
async function pushSave(env, st) { const b = pushBucket(env); if (b) await b.put(PUSH_STATE_KEY, JSON.stringify(st), { httpMetadata: { contentType: "application/json" } }); }
/* the worker's VAPID key pair: made on first use, kept in the state file */
async function pushVapid(env, st) {
  if (!st.vapid || !st.vapid.pub || !st.vapid.jwk) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    st.vapid = { pub: pushB64u(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk: await crypto.subtle.exportKey("jwk", kp.privateKey), at: Date.now() };
    await pushSave(env, st);
  }
  return st.vapid;
}
async function pushJwt(endpoint, vapid, subject) {
  const aud = new URL(endpoint).origin;
  const head = pushB64u(pushTxt(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = pushB64u(pushTxt(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", vapid.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, pushTxt(head + "." + body));
  return head + "." + body + "." + pushB64u(sig);
}
/* RFC 8291: one aes128gcm record. `fixed` (salt, server key pair) is only for the test vector. */
async function pushEncrypt(p256dh, authSecret, plaintext, fixed) {
  const uaPub = pushUnb64u(p256dh), auth = pushUnb64u(authSecret);
  if (uaPub.length !== 65 || auth.length !== 16) throw new Error("bad subscription keys");
  const asKeys = fixed && fixed.asKeys ? fixed.asKeys : await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asKeys.privateKey, 256));
  const prkKey = await pushHmac(auth, ecdh);
  const ikm = await pushHmac(prkKey, pushCat(pushTxt("WebPush: info"), new Uint8Array([0]), uaPub, asPub, new Uint8Array([1])));
  const salt = fixed && fixed.salt ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  const prk = await pushHmac(salt, ikm);
  const cek = (await pushHmac(prk, pushCat(pushTxt("Content-Encoding: aes128gcm"), new Uint8Array([0, 1])))).slice(0, 16);
  const nonce = (await pushHmac(prk, pushCat(pushTxt("Content-Encoding: nonce"), new Uint8Array([0, 1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, pushCat(plaintext, new Uint8Array([2]))));
  const rs = 4096, head = new Uint8Array(21); head.set(salt, 0); head[16] = (rs >>> 24) & 255; head[17] = (rs >>> 16) & 255; head[18] = (rs >>> 8) & 255; head[19] = rs & 255; head[20] = asPub.length;
  return pushCat(head, asPub, ct);
}
async function pushSendOne(sub, msg, vapid, subject) {
  const body = await pushEncrypt(sub.keys.p256dh, sub.keys.auth, pushTxt(JSON.stringify(msg)));
  const jwt = await pushJwt(sub.endpoint, vapid, subject);
  const r = await fetch(sub.endpoint, { method: "POST", headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "normal", Authorization: "vapid t=" + jwt + ", k=" + vapid.pub }, body: body });
  return r.status;
}
/* send one message to every saved phone; addresses the push service calls gone (404/410) are dropped */
async function pushSendAll(env, st, cfg, msg) {
  const subs = Array.isArray(st.subs) ? st.subs : []; if (!subs.length) return { sent: 0, subs: 0 };
  const vapid = await pushVapid(env, st); const res = []; const keep = [];
  for (const s of subs) {
    let code = 0; try { code = await pushSendOne(s, msg, vapid, cfg.subject); } catch (e) { code = -1; }
    res.push(code); if (code !== 404 && code !== 410) keep.push(Object.assign(s, { lastCode: code, lastAt: Date.now() }));
  }
  st.subs = keep; st.sentAt = Date.now();
  st.log = [{ at: Date.now(), title: String(msg.title || "").slice(0, 80), codes: res }].concat(Array.isArray(st.log) ? st.log : []).slice(0, 20);
  await pushSave(env, st);
  return { sent: res.filter((c) => c >= 200 && c < 300).length, subs: subs.length, codes: res };
}
const PUSH_ICON = { win: "✅", loss: "❌", push: "➖", void: "⚪", final: "🏁" };
/* items: [{st: win|loss|push|void|final, pk: "Over 172.5", mt: "A vs B", sc: "88–84"}] -> one grouped message */
function pushSettledMessage(cfg, items) {
  items = (items || []).filter(Boolean); if (!items.length) return null;
  const line = (x) => (PUSH_ICON[x.st] || "") + " " + (x.pk || "pick") + (x.mt ? " · " + x.mt : "") + (x.sc ? " (" + x.sc + ")" : "");
  if (items.length === 1) {
    const x = items[0], word = { win: "WIN", loss: "LOSS", push: "PUSH", void: "VOID", final: "FINAL" }[x.st] || "";
    return { title: (PUSH_ICON[x.st] || "") + " " + word + " · " + (x.pk || cfg.name), body: (x.mt || "") + (x.sc ? " · " + x.sc : ""), tag: cfg.engine + "-settled-" + Date.now() };
  }
  const c = (k) => items.filter((x) => x.st === k).length;
  const parts = [["win", "✅"], ["loss", "❌"], ["push", "➖"], ["void", "⚪"], ["final", "🏁"]].filter(([k]) => c(k)).map(([k, ic]) => c(k) + " " + ic);
  const shown = items.slice(0, 5).map(line); if (items.length > 5) shown.push("… and " + (items.length - 5) + " more in Tracked Picks");
  return { title: cfg.name + " · " + items.length + " settled: " + parts.join(" "), body: shown.join("\n"), tag: cfg.engine + "-settled-" + Date.now() };
}
async function pushSettled(env, cfg, items) {
  try { const msg = pushSettledMessage(cfg, items); if (!msg) return null; const st = await pushLoad(env); if (!st.subs || !st.subs.length) return { sent: 0, subs: 0 }; return await pushSendAll(env, st, cfg, msg); }
  catch (e) { return { error: String(e && e.message || e) }; }
}
/* ---- basketball / ice hockey: the page's pending picks, checked here after the game ---- */
function pushCleanWatch(p) {
  if (!p || typeof p !== "object") return null;
  const k = String(p.k || "").slice(0, 160), ev = String(p.ev || ""), t = Number(p.t);
  const m = /^(?:sr:match:)?(\d{4,12})$/.exec(ev); if (!k || !m || !(t > 0)) return null;
  const g = p.g && typeof p.g === "object" ? { s: ["sum", "home", "away", "hcap"].includes(p.g.s) ? p.g.s : "sum", p: p.g.p === "res" ? "res" : (Array.isArray(p.g.p) ? p.g.p.filter((x) => /^p\d$/.test(String(x))).slice(0, 7) : []), noOt: !!p.g.noOt } : null;
  const side = String(p.side || "").toLowerCase(), line = Number(p.line);
  const okSide = g && g.s === "hcap" ? side === "home" || side === "away" : side === "over" || side === "under";
  return { k, ev: m[1], t, pk: String(p.pk || "").slice(0, 60), mt: String(p.mt || "").slice(0, 80), side: okSide ? side : "", line: Number.isFinite(line) ? line : null, g: g && (g.p === "res" || g.p.length) && okSide && Number.isFinite(line) ? g : null };
}
async function pushSrFinal(id) {
  try {
    const r = await fetch(PUSH_GISMO + id, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) return null; const j = await r.json(); const m = j && j.doc && j.doc[0] && j.doc[0].data && j.doc[0].data.match; return m && m.status ? m : null;
  } catch (_e) { return null; }
}
function pushVerdict(w, m) {
  const name = String(m.status && m.status.name || ""), sid = Number(m.status && m.status._id);
  const th = m.teams && m.teams.home && m.teams.home.name, ta = m.teams && m.teams.away && m.teams.away.name;
  if (/walkover|forfeit|cancel|abandon|postpon|interrupt|suspend/i.test(name)) return { st: "final", pk: w.pk, mt: w.mt, sc: name };
  const ended = String(m.matchstatus || "") === "result" || sid === 100 || sid === 110 || sid === 120;
  if (!ended) return null;
  const r = m.result || {}; if (r.home == null || r.away == null) return null;
  const sc = (th ? th + " " : "") + r.home + "–" + r.away + (ta ? " " + ta : "") + (sid === 110 ? " (OT)" : sid === 120 ? " (pens/SO)" : "");
  const g = w.g; let val = null;
  if (g) {
    let h = null, a = null;
    if (g.p === "res") { if (!(g.noOt && (sid === 110 || sid === 120))) { h = Number(r.home); a = Number(r.away); } }
    else { const per = m.periods || {}; if (g.p.every((k) => per[k] && Number.isFinite(Number(per[k].home)) && Number.isFinite(Number(per[k].away)))) { h = g.p.reduce((s, k) => s + Number(per[k].home), 0); a = g.p.reduce((s, k) => s + Number(per[k].away), 0); } }
    if (h !== null && Number.isFinite(h) && Number.isFinite(a)) val = g.s === "home" ? h : g.s === "away" ? a : g.s === "hcap" ? (w.side === "home" ? h - a : a - h) + w.line : h + a;
  }
  if (val === null) return { st: "final", pk: w.pk, mt: w.mt, sc };
  if (g.s === "hcap") return { st: val === 0 ? "push" : val > 0 ? "win" : "loss", pk: w.pk, mt: w.mt, sc };
  return { st: val === w.line ? "push" : (val > w.line) === (w.side === "over") ? "win" : "loss", pk: w.pk, mt: w.mt, sc: sc + " · " + val };
}
async function pushWatchTick(env, cfg) {
  const st = await pushLoad(env); const watch = st.watch && typeof st.watch === "object" ? st.watch : {};
  const now = Date.now(), keys = Object.keys(watch); if (!keys.length) return { watch: 0 };
  if (!st.done || typeof st.done !== "object") st.done = {};
  const byEv = new Map();
  keys.forEach((k) => {
    const w = watch[k]; if (!w) return;
    if (now - w.t > PUSH_GIVE_UP_MS) { delete watch[k]; return; }
    if (w.t + cfg.endAfterMs > now || (w.chk && now - w.chk < PUSH_RECHECK_MS)) return;
    if (!byEv.has(w.ev)) byEv.set(w.ev, []); byEv.get(w.ev).push(k);
  });
  const evs = Array.from(byEv.keys()).sort((a, b) => (watch[byEv.get(a)[0]].chk || 0) - (watch[byEv.get(b)[0]].chk || 0)).slice(0, PUSH_SR_PER_TICK);
  const items = [];
  for (const ev of evs) {
    const m = await pushSrFinal(ev);
    for (const k of byEv.get(ev)) { const w = watch[k]; w.chk = now; const v = m ? pushVerdict(w, m) : null; if (v) { items.push(v); delete watch[k]; st.done[k] = now; } }
  }
  Object.keys(st.done).forEach((k) => { if (now - st.done[k] > 4 * 864e5) delete st.done[k]; });
  st.watch = watch; st.watchTickAt = now;
  if (items.length && st.subs && st.subs.length) { const msg = pushSettledMessage(cfg, items); await pushSendAll(env, st, cfg, msg); }
  else if (evs.length || keys.length !== Object.keys(watch).length) await pushSave(env, st);
  return { watch: Object.keys(watch).length, read: evs.length, pushed: items.length };
}
/* APP-SETTINGS-V1 (owner 19 Dec 2026: "All engines predict in the current mode ... including shadow"): the app saves its
   prediction mode (normal / hard / strong) here; the 24/7 whole-slate run reads it so its picks use the same mode. */
const APP_SETTINGS_KEY = "app-settings-v1.json";
async function appSettingsRoute(request, url, env) {
  const H = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
  const out = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: H });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  const b = pushBucket(env); if (!b) return out({ ok: false, error: "no_store" }, 503);
  let cur = { mode: "hard", at: 0 };
  try { const o = await b.get(APP_SETTINGS_KEY); if (o) cur = Object.assign(cur, JSON.parse(await o.text()) || {}); } catch (_e) {}
  if (request.method === "GET") return out({ ok: true, mode: cur.mode, at: cur.at });
  if (request.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);
  let body = null; try { body = JSON.parse(await request.text()); } catch (_e) { return out({ ok: false, error: "bad_json" }, 400); }
  const m = String(body && body.mode || "").toLowerCase();
  if (m !== "normal" && m !== "hard" && m !== "strong") return out({ ok: false, error: "bad_mode" }, 400);
  if (m === cur.mode) return out({ ok: true, mode: m, at: cur.at, unchanged: true });
  cur = { mode: m, at: Date.now() };
  await b.put(APP_SETTINGS_KEY, JSON.stringify(cur), { httpMetadata: { contentType: "application/json" } });
  return out({ ok: true, mode: m, at: cur.at });
}
async function pushRoute(request, url, env, cfg) {
  if (url.pathname === "/app-settings-v1") return appSettingsRoute(request, url, env);
  if (!url.pathname.startsWith("/push-v1/")) return null;
  const H = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
  const out = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: H });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (!pushBucket(env)) return out({ ok: false, error: "no_store" }, 503);
  const op = url.pathname.slice("/push-v1/".length);
  let body = {}; if (request.method === "POST") { try { const t = await request.text(); if (t.length > 200000) return out({ ok: false, error: "too_large" }, 413); body = t ? JSON.parse(t) : {}; } catch (_e) { return out({ ok: false, error: "bad_json" }, 400); } }
  const st = await pushLoad(env);
  if (op === "key") { const v = await pushVapid(env, st); return out({ ok: true, key: v.pub }); }
  if (op === "status") return out({ ok: true, subs: (st.subs || []).length, watch: Object.keys(st.watch || {}).length, sentAt: st.sentAt || 0, watchTickAt: st.watchTickAt || 0, log: (st.log || []).slice(0, 5) });
  if (request.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);
  if (op === "subscribe") {
    const s = body && body.sub; let host = "";
    try { const u = new URL(String(s && s.endpoint || "")); host = u.protocol === "https:" ? u.hostname : ""; } catch (_e) { host = ""; }
    if (!PUSH_HOSTS.test(host)) return out({ ok: false, error: "endpoint_not_a_push_service" }, 400);
    const keys = s.keys || {}; try { if (pushUnb64u(keys.p256dh).length !== 65 || pushUnb64u(keys.auth).length !== 16) throw 0; } catch (_e) { return out({ ok: false, error: "bad_keys" }, 400); }
    const rec = { endpoint: String(s.endpoint).slice(0, 1000), keys: { p256dh: String(keys.p256dh), auth: String(keys.auth) }, at: Date.now() };
    st.subs = [rec].concat((st.subs || []).filter((x) => x.endpoint !== rec.endpoint)).slice(0, PUSH_MAX_SUBS);
    await pushVapid(env, st); await pushSave(env, st);
    return out({ ok: true, subs: st.subs.length });
  }
  if (op === "unsubscribe") { const e = String(body && body.endpoint || ""); st.subs = (st.subs || []).filter((x) => x.endpoint !== e); await pushSave(env, st); return out({ ok: true, subs: st.subs.length }); }
  if (op === "test") { const r = await pushSendAll(env, st, cfg, { title: cfg.name, body: "Notifications are working, even with the app closed.", tag: cfg.engine + "-test" }); return out(Object.assign({ ok: r.sent > 0 }, r)); }
  if (op === "watch") {
    if (!cfg.watch) return out({ ok: false, error: "settled_on_worker" }, 400);
    const old = st.watch || {}, next = {}, done = st.done || {};
    (Array.isArray(body && body.picks) ? body.picks : []).slice(0, PUSH_MAX_WATCH).forEach((p) => { const w = pushCleanWatch(p); if (w && !done[w.k]) next[w.k] = Object.assign(w, old[w.k] && old[w.k].ev === w.ev ? { chk: old[w.k].chk || 0 } : {}); });
    st.watch = next; await pushSave(env, st);
    return out({ ok: true, watch: Object.keys(next).length });
  }
  return out({ ok: false, error: "not_found" }, 404);
}
/* a settled pick stored on the worker (tennis, American football) -> one line of the grouped push */
function pushItemOf(p, status, actual) {
  p = p || {}; const side = String(p.side || "").toLowerCase(), line = Number(p.line);
  const pk = String(p.displayPick || p.pick || ((side ? side.charAt(0).toUpperCase() + side.slice(1) : "") + (Number.isFinite(line) ? " " + line : ""))).slice(0, 60);
  const a = p.homeTeam || p.home || p.playerA || "", b = p.awayTeam || p.away || p.playerB || "";
  return { st: status, pk: pk, mt: a && b ? a + " vs " + b : "", sc: actual !== null && actual !== undefined && actual !== "" ? "actual " + actual : "" };
}

export { pushRoute, pushSettled, pushWatchTick, pushItemOf, pushSettledMessage, pushEncrypt, pushVapid, pushJwt };
