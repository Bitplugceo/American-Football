/* Book on SportyBet and booking-code lookup on the American football worker (worker/book.js): one request each through the
   gate's booking lane, as the engine that the gate knows as "tt" when no name is given. Run: node tests/book.test.mjs */
globalThis.__TN_GATE_GAP_MS = 0;
const W = (await import("../worker/af-worker.js")).default;
const { _resetLocalGate } = await import("../worker/gate.js");
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL:", msg); } };
const sent = [];
let reply = { bizCode: 10000, data: { shareCode: "TT12AB", shareURL: "https://www.sportybet.com/?shareCode=TT12AB" } };
globalThis.fetch = async (u, init) => { sent.push({ url: String(u), method: (init && init.method) || "GET", body: init && init.body }); return { status: 200, text: async () => JSON.stringify(reply) }; };
const call = async (path, init) => { const r = await W.fetch(new Request("https://tt.local" + path, init), {}, { waitUntil() {} }); return { status: r.status, cors: r.headers.get("Access-Control-Allow-Origin"), body: await r.json().catch(() => null) }; };
const post = (sel) => call("/sporty/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ selections: sel }) });
const leg = { eventId: "sr:match:61234567", marketId: "238", specifier: "total=74.5", outcomeId: "12" };

_resetLocalGate();
let r = await post([leg]);
ok(r.status === 200 && r.body.ok && r.body.data.shareCode === "TT12AB" && r.cors === "*", "booking answered with the share code (" + JSON.stringify(r.body) + ")");
ok(sent.length === 1 && sent[0].url === "https://www.sportybet.com/api/ng/orders/share" && sent[0].method === "POST" && JSON.parse(sent[0].body).selections[0].specifier === "total=74.5", "one POST to orders/share with the legs");
r = await post([leg, leg]);
ok(r.status === 400 && /duplicate/.test(r.body.error) && sent.length === 1, "duplicate market refused before SportyBet");
r = await post([{ eventId: "x", marketId: "1", outcomeId: "2" }]);
ok(r.status === 400 && sent.length === 1, "malformed leg refused before SportyBet");
reply = { bizCode: 4300, message: "Market suspended" };
r = await post([leg]);
ok(r.status === 422 && r.body.reason === "market_suspended", "SportyBet refusal explained (" + JSON.stringify(r.body) + ")");
reply = { bizCode: 10000, data: { outcomes: [{ eventId: "sr:match:61234567" }] } };
r = await call("/sporty/booking?code=tt12ab");
ok(r.status === 200 && r.body.ok && r.body.data.outcomes.length === 1 && sent[sent.length - 1].url.endsWith("orders/share/TT12AB"), "booking code looked up (" + r.status + ")");
r = await call("/sporty/booking?code=!!");
ok(r.status === 400, "bad code refused");
const o = await W.fetch(new Request("https://tt.local/sporty/book", { method: "OPTIONS" }), {}, {});
ok(o.status === 204 && o.headers.get("Access-Control-Allow-Origin") === "*", "preflight answered");
/* a busy shared gate (the ice hockey engine's turn) sends nothing and says so */
_resetLocalGate(); globalThis.__TN_GATE_GAP_MS = 60e3; reply = { bizCode: 10000, data: { shareCode: "A1B2" } };
const n0 = sent.length;
await post([leg]);
const busy = await post([leg]);
ok(busy.status === 429 && busy.body.error === "rate_limited" && sent.length === n0 + 1, "second booking inside the gap: rate_limited, nothing sent (" + JSON.stringify(busy.body) + ")");
console.log("booking route tests: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
