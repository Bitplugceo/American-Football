/* N/100k badge: the worker's usage route (test data only, no network) */
import { readUsage, usageRoute } from "../worker/usage.js";
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x ? " — " + x : "")); } };
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
let asked = null;
const fake = async (u, o) => { asked = { u, body: JSON.parse(o.body), auth: o.headers.Authorization }; return new Response(JSON.stringify({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [{ sum: { requests: 1200 } }, { sum: { requests: 345 } }] }] } } })); };
let r = await readUsage({ CF_USAGE_TOKEN: "t", CF_USAGE_ACCOUNT: "acc" }, fake);
ok("sums today's requests for the whole account", r.ok && r.used === 1545 && r.cap === 100000, JSON.stringify(r));
ok("asks Cloudflare's analytics for this account from 00:00 UTC", asked.u === "https://api.cloudflare.com/client/v4/graphql" && asked.body.variables.a === "acc" && /T00:00:00Z$/.test(asked.body.variables.s) && asked.auth === "Bearer t");
r = await readUsage({}, fake);
ok("no token: says so, asks nothing", !r.ok && r.error === "usage_token_not_set");
const res = await usageRoute({ CF_USAGE_TOKEN: "t", CF_USAGE_ACCOUNT: "acc" }, json, fake); const j = await res.json();
ok("route answers the count, never the token", res.status === 200 && j.used === 1545 && !JSON.stringify(j).includes("\"t\""), JSON.stringify(j));
/* background share: 90,000 */
{ const { backgroundAllowed } = await import("../worker/usage.js");
  const at = (n) => async () => new Response(JSON.stringify({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [{ sum: { requests: n } }] }] } } }));
  const E = { CF_USAGE_TOKEN: "t", CF_USAGE_ACCOUNT: "acc" };
  ok("89,999 used: background runs", (await backgroundAllowed(E, at(89999))).ok === true);
  ok("90,000 used: background rests (10k kept for the app)", (await backgroundAllowed(E, at(90000))).ok === false);
  ok("usage unreadable: background runs", (await backgroundAllowed({}, at(99999))).ok === true); }
console.log(`usage tests: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
