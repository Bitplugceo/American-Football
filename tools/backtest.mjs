#!/usr/bin/env node
/* Backtest the v3 engine on the archive, fit parameters on the training window, and write evidence.

   Usage:
     node tools/backtest.mjs --worker https://<worker>.workers.dev --from 2026-10-01 --to 2026-12-16 [--league "Czechia - Czech Liga Pro"] [--upload]
     node tools/backtest.mjs --file archive.json [--league ...]
   Options: --train 0.5 (share of days used for fitting) --no-fit --bootstrap 200 --out results/
   --upload sends params.json and evidence.json to the worker (needs env TT_ADMIN_KEY).
   Output: <out>/backtest-<league>.json, <out>/params.json, <out>/evidence.json */
import fs from "node:fs";
import path from "node:path";
import { runLeague } from "../engine/tt-backtest.js";
import { MODEL_VERSION } from "../engine/tt-model.js";

/* ENGINE-LOCK-V3: the worker refuses requests without the PIN token; the Actions step "Unlock the worker" puts it in
   ENGINE_LOCK_TOKEN and every request to a workers.dev host carries it as lk= (never sent anywhere else). */
const LOCK_TOKEN = String(process.env.ENGINE_LOCK_TOKEN || "").trim();
const fetch = (input, init) => {
  let u = String(input && input.url ? input.url : input);
  if (LOCK_TOKEN && /^https:\/\/[^/]+\.workers\.dev\//.test(u) && !u.includes("/lock/v1/")) u += (u.includes("?") ? "&" : "?") + "lk=" + encodeURIComponent(LOCK_TOKEN);
  return globalThis.fetch(u, init);
};

const args = process.argv.slice(2), flag = (k) => args.includes("--" + k), val = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const out = val("out", "results"), worker = (val("worker", "") || "").replace(/\/+$/, "");
fs.mkdirSync(out, { recursive: true });

async function download(from, to) {
  const rows = []; let d = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (d <= end) {
    const e = new Date(Math.min(end.getTime(), d.getTime() + 30 * 864e5)), f = d.toISOString().slice(0, 10), t = e.toISOString().slice(0, 10);
    const r = await fetch(worker + "/tt/archive?from=" + f + "&to=" + t); const j = await r.json();
    if (!j.ok) throw new Error("archive " + f + ".." + t + ": " + JSON.stringify(j));
    rows.push(...j.rows); console.log("downloaded", f, "..", t, j.n, "rows");
    d = new Date(e.getTime() + 864e5);
  }
  return rows;
}

const rows = val("file") ? JSON.parse(fs.readFileSync(val("file"), "utf8")).rows : await download(val("from"), val("to"));
fs.writeFileSync(path.join(out, "archive.json"), JSON.stringify({ rows }));
const byLeague = new Map(); rows.forEach((r) => { if (!byLeague.has(r.league)) byLeague.set(r.league, []); byLeague.get(r.league).push(r); });
const only = val("league"), leagues = [...byLeague.keys()].filter((l) => !only || l === only).sort();
const params = { model: MODEL_VERSION, fittedAt: Date.now(), byLeague: {} }, evidence = { model: MODEL_VERSION, at: Date.now(), gates: null, leagues: {} };

for (const lg of leagues) {
  const t0 = Date.now(); console.log("\n==", lg, byLeague.get(lg).length, "rows");
  const res = runLeague(byLeague.get(lg), { trainShare: Number(val("train", 0.5)), fit: !flag("no-fit"), bootstrap: Number(val("bootstrap", 200)) });
  fs.writeFileSync(path.join(out, "backtest-" + lg.replace(/[^a-z0-9]+/gi, "-") + ".json"), JSON.stringify(res, null, 1));
  if (res.skipped) { console.log("  skipped:", res.reason); continue; }
  params.byLeague[lg] = res.params; evidence.leagues[lg] = res.evidence;
  for (const mk of ["winner", "firstGame", "total"]) { const e = res.evidence[mk]; console.log("  " + mk.padEnd(10), e.pass ? "PASS" : "fail", "n=" + e.n, e.reason || (mk === "winner" ? `logloss ${e.logLoss.toFixed(4)} vs ${e.logLossBaseline.toFixed(4)}, slope ${e.slope.toFixed(3)} [${e.slopeCI90.map((x) => x.toFixed(3)).join(", ")}]` : `log score ${e.logScore.toFixed(4)} vs ${e.logScoreBaseline.toFixed(4)}, PIT dev ${e.pitMaxDev.toFixed(3)}, cov95 ${e.coverage.c95.rate.toFixed(3)}`)); }
  console.log("  params", JSON.stringify(res.params), "in", ((Date.now() - t0) / 1000).toFixed(1) + "s");
}
evidence.gates = (await import("../engine/tt-backtest.js")).GATES;
fs.writeFileSync(path.join(out, "params.json"), JSON.stringify(params, null, 1));
fs.writeFileSync(path.join(out, "evidence.json"), JSON.stringify(evidence, null, 1));
if (flag("upload")) {
  const key = process.env.TT_ADMIN_KEY; if (!key || !worker) throw new Error("--upload needs --worker and env TT_ADMIN_KEY");
  for (const [route, body] of [["params", params], ["evidence", evidence]]) { const r = await fetch(worker + "/tt/admin/" + route, { method: "POST", headers: { "Content-Type": "application/json", "X-TT-Admin": key }, body: JSON.stringify(body) }); console.log("upload", route, r.status, await r.text()); }
}
