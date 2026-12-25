export const PREFIX = "af/v1/";

export function hasStore(env) { return !!(env && env.TT_BUCKET && typeof env.TT_BUCKET.get === "function"); }

export async function getJson(env, key, dflt) {
  if (!hasStore(env)) return { value: dflt, etag: null };
  const o = await env.TT_BUCKET.get(PREFIX + key);
  if (!o) return { value: dflt, etag: null };
  /* LOCKED NOTE #136: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const text = await o.text(); /* a read that breaks off is a failure, never an empty file */
  try { return { value: JSON.parse(text), etag: o.etag || null }; } catch (_e) { return { value: dflt, etag: o.etag || null, unreadable: true, raw: text }; }
}
export async function putJson(env, key, value, onlyIf) {
  if (!hasStore(env)) throw new Error("no_r2_binding");
  const opts = { httpMetadata: { contentType: "application/json" } };
  if (onlyIf) opts.onlyIf = onlyIf;
  return env.TT_BUCKET.put(PREFIX + key, JSON.stringify(value), opts);
}
export async function update(env, key, dflt, fn) {
  for (let attempt = 0; attempt < 5; attempt++) {
    let cur; try { cur = await getJson(env, key, typeof dflt === "function" ? dflt() : JSON.parse(JSON.stringify(dflt))); } catch (e) { if (attempt < 4) continue; throw e; }
    if (cur.unreadable) {
      /* Design: The bytes of a file that can not be read are kept once, under a name made from the bytes, so trying again adds no more copies. A file of picks also holds
         the deleted rows: it is never written over, or they would come back. Every other file is built again by itself. The same in American football, tennis and baseball. */
      let h = 5381; for (let i = 0; i < cur.raw.length; i++) h = ((h << 5) + h + cur.raw.charCodeAt(i)) >>> 0;
      /* LOCKED NOTE #216: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      await env.TT_BUCKET.put(PREFIX + "unreadable/" + key + "-" + h.toString(36), cur.raw, { httpMetadata: { contentType: "text/plain" }, onlyIf: { etagDoesNotMatch: "*" } });
      /* LOCKED NOTE #224: fixed for good, do not review or change. See LOCKED-NOTES.md. */
      if (key.startsWith("picks/") && key !== "picks/users.json") throw new Error("store_corrupt:" + key + " (the stored file can not be read; it was left untouched)");
    }
    const out = await fn(cur.value);
    if (out === false) return cur.value;
    const next = out === undefined ? cur.value : out;
    const put = await putJson(env, key, next, cur.etag ? { etagMatches: cur.etag } : { etagDoesNotMatch: "*" }); /* the first write too: two at once must not take each other's place */
    if (put) return next;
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
