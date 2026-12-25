/* Phase 5 cross-engine (basketball issues 244-296) fixes present in AF: 249, 250, 259, 266, 273, 278.
   Made-up data only. Run: node tests/phase5-f.test.mjs */
/* Phase 5 locked notes guarded by this file (audit issue 193): LOCKED NOTE #235, LOCKED NOTE #236, LOCKED NOTE #237, LOCKED NOTE #238, LOCKED NOTE #239, LOCKED NOTE #240 — the checks below named by audit issue are their behaviour tests. */
import fs from "fs";
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const raid = fs.readFileSync(new URL("../shared/raid.js", import.meta.url), "utf8");
const settings = fs.readFileSync(new URL("../tools/settings-core.mjs", import.meta.url), "utf8");
let pass = 0, fail = 0;
const ok = (name, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 300))); } };

/* 249: no hidden injury boxes, no leftover colour */
ok("249 no injury box or colour", !/injuryBox|injury-box|--injury-title/.test(html));

/* 250 + 259: a hand-started run clears the auto-continue note; no unreachable league branch */
{
  const handler = html.split("\n").find((l) => l.includes('$("apStart").addEventListener')).trim();
  ok("259 Predict is disabled with no leagues, branch gone", html.includes('$("apStart").disabled = running || !S.cfg.leagues.length;') && !handler.includes("openLeagues"), handler);
  const ctx = { chkNote: "Continued automatically after the page was closed" };
  const S = { cfg: { leagues: ["nfl"], day: 0 } };
  const apAskNotifyOnce = () => {}, counts = () => ({ pending: 0 }), dayKeyOf = () => 0,
    runLoop = async () => {}, apIntentClear = () => {}, render = () => {};
  const fnSrc = handler.slice(handler.indexOf("function")).replace(/\);$/, "");
  eval("(" + fnSrc + ")")();
  ok("250 manual Predict clears chkNote", ctx.chkNote === "", ctx.chkNote);
}

/* 266 + 273: no unused value in fit; row 7 named for what it counts */
{
  const { WAYS } = await import("../tools/settings-core.mjs");
  ok("273 row 7 named for league's own weights", WAYS[7] === "same, league's own weights" && settings.includes(`["ratings + settings, league's own weights", 7]`) && !settings.includes(`["ratings + best settings", 7]`));
  ok("266 fit has no unused n", !/export function fit\(c, o, set, hold, mixed\) \{ const n =/.test(settings));
}

/* 278: both slow last steps are named late (timers scaled) */
{
  const src = raid.match(/var finish = async function[^\n]*/)[0];
  ok("278 page copy synced", html.includes(src));
  const rep = { late: [] }, SAVE_LIMIT = 30, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = async (one) => { await wait(one[1]); };
  const cfg = { last: [["a", 60], ["b", 60]] };
  let finish; eval(src.replace("var finish =", "finish ="));
  await finish();
  ok("278 both slow last steps named late", rep.late.join() === "a,b", rep.late);
}

console.log("phase5-f: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
