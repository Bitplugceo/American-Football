/* Browser regression: the meetings (up to ten) and the last ten games are really read in every single market, from the raw games to the answer, by the owner's order of 23 Dec 2026.
   Six of ten behind the pick is enough, five is not; without meetings the form decides alone; a market of one team asks that team only. Synthetic data only, nothing leaves the page. */
import { createRequire } from "module"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), file = "file://" + path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 900))); } };
const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.addInitScript(() => { try { localStorage.setItem("AF_LOCK_TOKEN_V3", JSON.stringify({ token: "t".repeat(64), exp: Date.now() + 36e5 })); } catch (_e) {} });
await page.route("**/*", (r) => (r.request().url().startsWith("file:") ? r.continue() : r.request().url().includes("/lock/v1/") ? r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"locked":false}' }) : r.abort()));
await page.goto(file); await page.waitForFunction(() => typeof afMeetingRow === "function" && !!window.engineRule, null, { timeout: 60000 });
/* every market: [name, line, sides asked]; run(meetings behind the pick or null for none, of team A, of team B) says whether the pick stays */
const R = await page.evaluate(() => {
  const E = window.__afEngineBridge, day = 864e5, now = Date.now();
  /* behind the pick: home 35 to 24, first half 21 to 14; against it: 10 to 17, 3 to 7. The meetings start as the server sends them */
  const met = (k) => (k === null ? [] : Array.from({ length: 10 }, (_, i) => { const g = i < k ? [35, 24, 21, 14] : [10, 17, 3, 7], turn = i % 2; const q = [[g[2], g[3]], [0, 0], [g[0] - g[2], g[1] - g[3]], [0, 0]]; return afMeetingRow({ id: "m" + i, t: now - (i + 1) * 150 * day, h: { id: turn ? "2" : "1" }, a: { id: turn ? "1" : "2" }, hs: turn ? g[1] : g[0], as: turn ? g[0] : g[1], q: turn ? q.map((x) => [x[1], x[0]]) : q }, "1"); }).filter(Boolean));
  const own = (k, t) => Array.from({ length: 10 }, (_, i) => { const g = i < k ? [35, 24, 21, 14] : [10, 17, 3, 7]; return t === "A" ? { pf: g[0], pa: g[1], pf1: g[2], pa1: g[3] } : { pf: g[1], pa: g[0], pf1: g[3], pa1: g[2] }; });
  const M = [["ft", 44.5, "AB"], ["h1", 21.5, "AB"], ["tth", 21.5, "A"], ["tta", 20.5, "B"], ["hcp", 3.5, "AB"]];
  const run = (k, line, m, a, b) => { const h = E.h2hEvidence(met(m), k, "OVER", line); return engineRule.agree({ status: h.status, decided: (h.support || 0) + (h.against || 0) }, E.formEvidence({ A: own(a, "A"), B: own(b, "B") }, k, "OVER", line)) === ""; };
  const count = (k) => E.h2hEvidence(met(6), k, "OVER", 0.5).used;
  return M.map(([k, line, sides]) => { const all = run(k, line, 6, 6, 6), a = run(k, line, 6, 5, 6), b = run(k, line, 6, 6, 5); return [k, all === true, count(k), run(k, line, 5, 6, 6) === false, a === !/A/.test(sides), b === !/B/.test(sides), run(k, line, null, 6, 6) === true, run(k, line, null, 0, 0) === false]; });
});
for (const [k, all, n, met, a, b, never, no] of R) { ok(k + ": six of ten everywhere, the pick stays", all, all); ok(k + ": ten meetings are read", n === 10, n); ok(k + ": the meetings stop it at five of ten", met); ok(k + ": the form of the right teams stops it at five of ten", a && b, [a, b]); ok(k + ": without meetings the form decides alone", never && no, [never, no]); }
/* meetings that all ended exactly on the line say nothing: they are never called a FAIL, and the form decides alone */
const P = await page.evaluate(() => { const E = window.__afEngineBridge, own = (good, t) => Array.from({ length: 10 }, () => { const g = good ? [35, 24] : [10, 17]; return t === "A" ? { pf: g[0], pa: g[1] } : { pf: g[1], pa: g[0] }; });
  const h = E.h2hEvidence(Array.from({ length: 10 }, (_, i) => ({ eventId: "p" + i, t: Date.now() - (i + 1) * 864e5, ft: 44 })), "ft", "OVER", 44), keep = (g) => engineRule.agree({ status: h.status, decided: (h.support || 0) + (h.against || 0) }, E.formEvidence({ A: own(g, "A"), B: own(g, "B") }, "ft", "OVER", 44)) === "";
  return [[h.status + " " + h.push, keep(true), keep(false)]]; });
ok("ten meetings on the line are no FAIL and the form decides alone", P.every((x) => !/FAIL/.test(x[0]) && x[1] === true && x[2] === false), P);
/* the 60% follow the line: every prediction keeps how far its line may go, also after it was saved and went through the Worker */
const { cleanFinal } = await import("../worker/learn.js");
const F = await page.evaluate(() => { const E = window.__afEngineBridge, v = (i, k, m) => (i * k) % m, h2 = Array.from({ length: 10 }, (_, i) => ({ eventId: "r" + i, t: Date.now() - (i + 1) * 864e5, ft: 38 + v(i, 7, 13), h1: 17 + v(i, 5, 11), tth: 18 + v(i, 3, 11), tta: 16 + v(i, 7, 11), hcp: v(i, 5, 13) - 6 }));
  const games = {}; ["A", "B"].forEach((t, j) => { games[t] = Array.from({ length: 10 }, (_, i) => ({ pf: 18 + v(i + j, 7, 13), pa: 17 + v(i + j, 5, 11), pf1: 8 + v(i + j, 3, 7), pa1: 7 + v(i + j, 7, 9) })); });
  const real = evaluate; try { evaluate = (k, L, m, line) => ({ marketKey: k, line, side: m, pick: m + " " + line, grade: "A", edge: 9, pSide: 0.7, reason: "" });
    return [["ft", 44], ["h1", 22], ["tth", 22], ["tta", 22], ["hcp", 0]].map(([k, mid]) => { const go = (l, up) => E.decideLeg(k, {}, up ? "OVER" : "UNDER", l, {}, h2, games).p, p = go(mid + 0.5, true), f = p.reach; let bad = 0, seen = 0; for (let l = mid - 14.5; l <= mid + 15; l++) for (const up of [true, false]) { seen++; if (!f || (go(l, up).pick !== "NO PLAY") !== (up ? l <= f[0] : l >= f[1])) bad++; }
      const a = afOnePick.answer(Object.assign({}, p, { mk: k }), 1).reach; return [k, bad, seen, f, afFinalOf(p), JSON.stringify(a) === JSON.stringify(k === "hcp" ? [0 - f[1], 0 - f[0]] : f)]; }); } finally { evaluate = real; } });
ok("it is kept when it is saved and at the Worker, and a handicap is read from the home side", F.every((x) => JSON.stringify(cleanFinal(x[4]).reach) === JSON.stringify(x[3]) && x[5] === true), F.map((x) => [x[0], x[3], x[5]]));
ok("the saved reach says for every line and both sides what the engine's own check says", F.every((x) => x[1] === 0 && x[2] > 20), F.map((x) => x.slice(0, 4)));
ok("every market of the engine was looked at", R.length === 5, R.length); ok("no page errors", errors.length === 0, errors.slice(0, 3)); await browser.close();
console.log((fail ? "FAIL" : "PASS") + " meetings in every market: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
