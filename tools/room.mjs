/* Design: How much of Cloudflare's free room is used: requests of each day of the last week (100,000 a day are free, every engine shall stay under 60,000), and
   what lies in the storage, by folder (10 GB are free). Only reads; prints folders, counts and sizes, never a name of a file. The same file stands in the ice hockey,
   football and tennis engines.   CF_TOKEN=... [CF_ACC=...] R2_BUCKET=... node tools/room.mjs */
import { fileURLToPath } from "url"; import path from "path"; import { openStore } from "./r2-store.mjs";
const DAY = 864e5, MB = (b) => (b / 1e6).toFixed(1) + " MB";
/* the first two parts of a name that are no number, date or user: "af/v1/picks/", so the public log shows no person and no game */
export function folderOf(key) { const p = String(key).split("/").slice(0, -1), out = []; for (const x of p) { if (out.length >= 4 || !/^[a-z][a-z0-9_-]{0,24}$/i.test(x) || /\d{3,}/.test(x) || (out.some((y) => /^(picks|users?|learn|evidence|kv|hist|ledger|sync|tracker|push|settings|brain)$/i.test(y)) && !/^v\d$/.test(x))) break; out.push(x); } return (out.join("/") || "(top)") + "/"; }
export function folders(list, now) {
  const m = new Map(); for (const o of list) { const k = folderOf(o.key), x = m.get(k) || { n: 0, size: 0, old: 0, oldSize: 0 }, s = Number(o.size) || 0; x.n++; x.size += s; if (now - Number(o.at) > 30 * DAY) { x.old++; x.oldSize += s; } m.set(k, x); }
  return [...m].sort((a, b) => b[1].size - a[1].size);
}
export async function requests(env, now) {
  const T = String(env.CF_TOKEN || "").replace(/\s+/g, ""), api = "https://api.cloudflare.com/client/v4", get = (u, o) => fetch(u, Object.assign({ signal: AbortSignal.timeout(60000) }, o, { headers: { Authorization: "Bearer " + T, "Content-Type": "application/json" } })).then((r) => r.json());
  let A = String(env.CF_ACC || "").replace(/\s+/g, ""); if (!A) { const l = (await get(api + "/accounts?per_page=50")).result || []; if (l.length !== 1) throw new Error("the account is not clear"); A = l[0].id; }
  const j = await get(api + "/graphql", { method: "POST", body: JSON.stringify({ query: "query($a:String!,$s:Time!,$u:Time!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:1000,filter:{datetime_geq:$s,datetime_leq:$u}){sum{requests errors} dimensions{date scriptName}}}}}", variables: { a: A, s: new Date(now - 6 * DAY).toISOString().slice(0, 10) + "T00:00:00Z", u: new Date(now).toISOString() } }) });
  const rows = j && j.data && j.data.viewer.accounts[0]; if (!rows) throw new Error(((j && j.errors) || [{ message: "no answer" }])[0].message);
  const days = {}; for (const r of rows.workersInvocationsAdaptive) { const d = days[r.dimensions.date] || (days[r.dimensions.date] = { all: 0, by: {} }); d.all += r.sum.requests; d.by[r.dimensions.scriptName] = (d.by[r.dimensions.scriptName] || 0) + r.sum.requests; } return days;
}
export async function run(env = process.env, now = Date.now(), store = openStore(env), ask = requests) {
  try { const days = await ask(env, now); for (const d of Object.keys(days).sort()) console.log(d + ": " + days[d].all + " requests (" + Object.entries(days[d].by).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + " " + v).join(", ") + ")"); const top = Math.max(0, ...Object.values(days).map((d) => d.all)); console.log((top > 6e4 ? "::warning::" : "") + "Busiest day: " + top + " of 100,000 free requests."); } catch (e) { console.log("The requests could not be read: " + String((e && e.message) || e).slice(0, 160)); }
  const list = await store.list("", true), all = list.reduce((s, o) => s + (Number(o.size) || 0), 0); console.log((all > 7e9 ? "::warning::" : "") + "Storage: " + list.length + " files, " + MB(all) + " of 10,000 MB.");
  for (const [k, x] of folders(list, now).slice(0, 40)) console.log("  " + MB(x.size).padStart(10) + "  " + String(x.n).padStart(6) + " files  " + k + (x.old ? "  (untouched for 30 days: " + x.old + ", " + MB(x.oldSize) + ")" : ""));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch((e) => { console.log("::error::Room: " + String((e && e.message) || e)); process.exit(1); });
