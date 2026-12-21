/* R2 JSON store for the American football worker (bucket binding TT_BUCKET, every key under af/v1/; the table tennis
   keys under tt/v3/ are not read any more).
   update() is read-modify-write guarded by the object's etag, retried on a concurrent write, so two
   devices syncing picks at the same moment cannot silently drop each other's rows. */
export const PREFIX = "af/v1/";

export function hasStore(env) { return !!(env && env.TT_BUCKET && typeof env.TT_BUCKET.get === "function"); }

export async function getJson(env, key, dflt) {
  if (!hasStore(env)) return { value: dflt, etag: null };
  const o = await env.TT_BUCKET.get(PREFIX + key);
  if (!o) return { value: dflt, etag: null };
  try { return { value: JSON.parse(await o.text()), etag: o.etag || null }; } catch (_e) { return { value: dflt, etag: o.etag || null, corrupt: true }; }
}
export async function putJson(env, key, value, onlyIf) {
  if (!hasStore(env)) throw new Error("no_r2_binding");
  const opts = { httpMetadata: { contentType: "application/json" } };
  if (onlyIf) opts.onlyIf = onlyIf;
  return env.TT_BUCKET.put(PREFIX + key, JSON.stringify(value), opts);
}
/* fn(value) mutates or returns a new value; returning false skips the write. */
export async function update(env, key, dflt, fn) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await getJson(env, key, typeof dflt === "function" ? dflt() : JSON.parse(JSON.stringify(dflt)));
    const out = await fn(cur.value);
    if (out === false) return cur.value;
    const next = out === undefined ? cur.value : out;
    const put = await putJson(env, key, next, cur.etag ? { etagMatches: cur.etag } : null /* first write of a key: unconditional */);
    if (put) return next; /* R2 returns null when the precondition failed */
  }
  throw new Error("store_conflict:" + key);
}
export async function list(env, prefix) {
  if (!hasStore(env)) return [];
  const out = []; let cursor;
  do { const r = await env.TT_BUCKET.list({ prefix: PREFIX + prefix, cursor }); (r.objects || []).forEach((o) => out.push(o.key.slice(PREFIX.length))); cursor = r.truncated ? r.cursor : undefined; } while (cursor);
  return out;
}
export async function del(env, key) { if (hasStore(env) && typeof env.TT_BUCKET.delete === "function") await env.TT_BUCKET.delete(PREFIX + key); }
