/* Design: The storage, reached directly at Cloudflare and not through the Worker, so a job uses none of the Worker's daily requests. Without an account
   number the token's only account is taken. The same file stands in the ice hockey, football and tennis engines. */
import zlib from "zlib";
export function openStore(env = process.env) {
  const T = String(env.CF_TOKEN || "").replace(/\s+/g, ""), api = env.CF_API || "https://api.cloudflare.com/client/v4", bucket = String(env.R2_BUCKET || "").trim(); let A = String(env.CF_ACC || "").replace(/\s+/g, "");
  if (!T || !bucket) throw new Error("CF_TOKEN and R2_BUCKET are needed.");
  const call = async (url, opt) => {
    for (let i = 0; ; i++) {
      const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(60000) }, opt, { headers: Object.assign({ Authorization: "Bearer " + T }, opt && opt.headers) })).catch((e) => ({ ok: false, status: 0, why: String((e && e.message) || e) }));
      if (r.ok || r.status === 404) return r;
      if (i >= 4 || (r.status && r.status !== 429 && r.status < 500)) throw new Error("storage answered " + (r.status || r.why));
      await new Promise((f) => setTimeout(f, 1500 * (i + 1)));
    }
  };
  const base = async () => { if (!A) { const j = await (await call(api + "/accounts?per_page=50")).json(), l = j.result || []; if (l.length !== 1) throw new Error("the token reaches " + l.length + " accounts: CF_ACC is needed"); A = l[0].id; } return api + "/accounts/" + A + "/r2/buckets/" + bucket + "/objects"; };
  const obj = async (k) => (await base()) + "/" + encodeURIComponent(k), get = async (k) => { const r = await call(await obj(k)); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; }, put = async (k, body, type) => { const r = await call(await obj(k), { method: "PUT", headers: { "Content-Type": type }, body }); if (!r.ok) throw new Error("the storage did not take " + k); return r; };
  /* Design: every name under a folder, page by page, so the list never ends before the files do; meta adds the time of the last change */
  const list = async (prefix, meta) => { const out = [], b = await base(); let cur = null; for (;;) { const r = await call(b + "?per_page=1000&prefix=" + encodeURIComponent(prefix) + (cur ? "&cursor=" + encodeURIComponent(cur) : "")), j = r.ok ? await r.json() : null; if (!j) throw new Error("the storage has no bucket " + bucket); (j.result || []).forEach((o) => out.push(meta ? { key: o.key, at: Date.parse(o.last_modified) || 0, size: Number(o.size) || 0 } : o.key)); cur = j.result_info && j.result_info.cursor; if (!cur || !(j.result_info && j.result_info.is_truncated)) return out; } };
  return {
    list, remove: async (k) => { const r = await call(await obj(k), { method: "DELETE" }); return r.ok; },
    json: async (k) => { const b = await get(k); return b ? JSON.parse(k.endsWith(".gz") ? zlib.gunzipSync(b) : b) : null; }, text: async (k) => { const b = await get(k); return b ? b.toString("utf8") : null; },
    save: (k, v) => (k.endsWith(".gz") ? put(k, zlib.gzipSync(JSON.stringify(v), { level: 9 }), "application/gzip") : put(k, JSON.stringify(v), "application/json")),
  };
}
