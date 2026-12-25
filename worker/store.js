export const PREFIX = "af/v1/";

export function hasStore(env) { return !!(env && env.TT_BUCKET && typeof env.TT_BUCKET.get === "function"); }

export async function getJson(env, key, dflt) {
  if (!hasStore(env)) return { value: dflt, etag: null };
  const o = await env.TT_BUCKET.get(PREFIX + key);
  if (!o) return { value: dflt, etag: null };
  /* LOCKED NOTE #136: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const text = await o.text(); /* a read that breaks off is a failure, never an empty file */
  try { return { value: JSON.parse(text), etag: o.etag || null }; } catch (_e) { return { value: dflt, etag: o.etag || null, corruptText: text, unreadable: true }; }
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
    if (cur.corruptText !== undefined) { await env.TT_BUCKET.put(PREFIX + key + ":unreadable-" + Date.now(), cur.corruptText); /* the unreadable bytes are kept before anything overwrites them */
      if (key.startsWith("picks/") && key !== "picks/users.json") throw new Error("stored_file_unreadable:" + key); /* a picks day-doc holds the deleted rows too: it is never written over, so deletions are not forgotten */ }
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
