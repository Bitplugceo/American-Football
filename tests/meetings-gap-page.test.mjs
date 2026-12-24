/* A list of past meetings that did not load is not the same as two teams that never met: there is no pick then. An answer without a meeting is an answer. Made-up data, nothing leaves the page.
   The same text in hockey, American football, baseball and tennis. */
import { createRequire } from "node:module"; import fs from "node:fs"; const { chromium } = createRequire(import.meta.url)("playwright");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x))); } };
const file = new URL("../index.html", import.meta.url), src = fs.readFileSync(file, "utf8"), browser = await chromium.launch(), page = await browser.newPage(), errors = []; let mode = "down";
page.on("pageerror", (e) => errors.push(String(e && e.message))); page.on("dialog", (d) => d.dismiss().catch(() => {}));
await page.route("**/*", (r) => { const u = r.request().url(); if (u.startsWith("file:")) return r.continue(); const say = (status, b) => r.fulfill({ status, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }, contentType: "application/json", body: JSON.stringify(b) });
  if (u.includes("/lock/v1/")) return say(200, { ok: true, configured: false, locked: false });
  if (/\/(af|bz)\/h2h/.test(u)) return mode === "down" ? say(500, { ok: false }) : say(200, { ok: true, meetings: [], errors: mode === "part" ? ["2024: espn_http_503"] : mode === "none" ? ["2019: espn_http_404"] : [] });
  if (/versusrecent/.test(u)) return mode === "down" ? say(500, {}) : say(200, { doc: [mode === "none" ? { event: "exception", data: { message: "no data" } } : { event: "x", data: { matches: [] } }] }); return r.abort(); });
await page.goto(file.href); await page.waitForFunction(() => window.engineRule && (window.IHAutoParlay || window.TTAutoParlay || window.BBAutoParlay)); await page.waitForTimeout(800);
ok("the rule: a gap is no pick, two teams that never met leave the form to decide", JSON.stringify(await page.evaluate(() => [engineRule.agree({ status: "GAP", decided: 0 }, { status: "PASS" }), engineRule.agree({ status: "UNAVAILABLE", decided: 0 }, { status: "PASS" })])) === '["meetings",""]');
if (/ice-hockey|IHAutoParlay = /i.test(src)) {
  ok("the check of the engine reads the mark, and the load sets it", (src.match(/data\.h2hIncomplete\) return fail\("H2H_PROVIDER_INCOMPLETE"/g) || []).length === 2 && src.includes('if (jobs[2].status === "rejected" && !/usable Gismo data|empty data payload/'));
  ok("youth leagues have the youth rank, the ones with a letter behind the age too", await page.evaluate(() => { const o = Object.keys(IHAutoParlay.leagueTier ? { a_u20: 1, a_u18_b: 1, wjc_u20a: 1 } : {}); return o.every((k) => IHAutoParlay.leagueTier(k) === 0); }));
} else if (/async function loadH2H/.test(src)) {
  const ask = (m) => { mode = m; return page.evaluate(async () => { _cache.clear(); const none = { list: [] }, f = { hid: "sr:competitor:11", aid: "sr:competitor:12", start: Date.now() + 36e5 }, x = await loadH2H(f, "One, A", "Two, B", none, none, { cat: "ATP", bo: 3 }); AppState.h2hScope = x.scope; const q = tnH2HQualify({ marketKey: "tg", side: "OVER", line: 20.5 }); AppState.h2hScope = null; return q.status; }); };
  const r = [await ask("down"), await ask("none"), await ask("empty")]; ok("no answer is a gap, an answer without a match is not", JSON.stringify(r) === '["GAP","UNAVAILABLE","UNAVAILABLE"]', r);
} else {
  const ask = (m) => { mode = m; return page.evaluate(async () => { _cache.clear(); const af = typeof afLoadMatchData === "function", lg = Object.values(af ? AF_LEAGUES : BZ_LEAGUES)[0], F = { homeEspn: "1", awayEspn: "2", eventId: "1", start: Date.now() + 36e5 }; let h = [];
    const none = async () => ({ home: [], away: [], opponents: {} }); if (af) window.afFetchHistory = none; else window.bzFetchHistory = none; h = (await (af ? afLoadMatchData : bzLoadMatchData)(lg, F, Date.now())).h2h; const e = (window.__afEngineBridge || window.__bzEngineBridge); return [!!h.failed, h.length, /could not be loaded/.test(e.h2hGateReason({ status: "GAP" }))]; }); };
  const r = [await ask("down"), await ask("part"), await ask("none"), await ask("empty")]; ok("no answer and a season that did not load are a gap, an answer without a game is not", JSON.stringify(r) === "[[true,0,true],[true,0,true],[false,0,true],[false,0,true]]", r);
}
ok("no error of the page", !errors.length, errors.slice(0, 3)); await browser.close(); console.log((fail ? "FAIL" : "PASS") + " meetings that did not load: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
