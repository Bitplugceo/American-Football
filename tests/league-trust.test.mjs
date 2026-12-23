/* LEAGUE-TRUST-V1: leagues are judged on their own record (consistent / inconsistent), paused when they lose beyond bad
   luck or collapse, keep being scored in the background while paused, and come back after earning trust.
   Run: node tests/league-trust.test.mjs */
import { evaluateLeagues, leagueStats, wilson, leaguePaused, LEAGUE_TRUST_RULES as R } from "../worker/league-trust.js";
import { leagueTrustPass, leagueTrustGet } from "../worker/learn.js";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
const DAY = 864e5, now = Date.parse("2026-12-19T12:00:00Z");
const mk = (lg, pattern, t0, step) => pattern.split("").map((c, i) => ({ lg, t: t0 + i * (step || 3600e3), win: c === "W", odds: 1.85, play: true }));
const [lo, hi] = wilson(8, 25); ok(hi < 0.54 && lo > 0.15, "Wilson 80% range of 8/25: " + lo.toFixed(3) + "-" + hi.toFixed(3));
/* a league losing beyond bad luck: 8 of 25 at 1.85 */
const bad = mk("Bad League", "WLLLWLLLLWLLWLLLLWLLWLLWW".replace(/./g, (c, i) => (i % 3 === 0 ? "W" : "L")).slice(0, 25), now - 20 * DAY, 12 * 3600e3);
let st = evaluateLeagues(bad, null, now - 7 * DAY);
ok(st.leagues["Bad League"].state === "paused" && leaguePaused(st, "Bad League"), "8-9 of 25 at 1.85: paused (" + JSON.stringify(st.leagues["Bad League"]).slice(0, 200) + ")");
ok(st.log[0] && st.log[0].to === "paused" && /beyond bad luck/.test(st.log[0].why), "the pause is logged with its numbers: " + (st.log[0] && st.log[0].why));
/* shadow plays after the pause: 11 of 15 -> probation */
const shadow = mk("Bad League", "WWLWWWLWWLWWLWW", now - 6 * DAY, 6 * 3600e3);
st = evaluateLeagues(bad.concat(shadow), st, now - 2 * DAY);
ok(st.leagues["Bad League"].state === "probation", "15 shadow plays since the pause, 11 won: probation, picks come back (" + st.leagues["Bad League"].state + ")");
/* probation passed */
const after = mk("Bad League", "WLWWLWWLWWLWWLW", now - 2 * DAY + 3600e3, 3600e3);
st = evaluateLeagues(bad.concat(shadow, after), st, now);
ok(st.leagues["Bad League"].state === "ok", "probation passed after 15 more plays in profit (" + st.leagues["Bad League"].state + ")");
/* a consistent winner -> trusted */
const good = mk("Good League", "WWLWWLWLWW".repeat(4), now - 30 * DAY, 12 * 3600e3);
st = evaluateLeagues(good, null, now);
ok(st.leagues["Good League"].state === "trusted" && st.leagues["Good League"].consistency === "consistent", "40 plays, every 10-play block above break-even: trusted / consistent");
/* too few plays: not judged */
st = evaluateLeagues(mk("Small", "LLLLLLLLLLLLLLL", now - 5 * DAY), null, now);
ok(st.leagues["Small"].state === "new", "15 straight losses but under 20 plays: not judged yet");
/* inconsistent: alternating hot and cold blocks */
const swing = mk("Swing", "WWWWWWWWWL" + "LLLLLLLLWL" + "WWWWWWWWWL" + "LLLLLLLLLW", now - 30 * DAY, 12 * 3600e3);
const ss = leagueStats(swing.map((x) => ({ t: x.t, win: x.win, odds: 1.85 })));
ok(ss.consistency === "inconsistent", "hot and cold blocks: inconsistent (" + ss.consistency + ", swing " + ss.swing + ")");
/* a collapse after a decent start */
const col = mk("Collapse", "WWLWWLWWLW" + "WLWWLWWLWL" + "LLLLWLLLLL" + "LLLLWLLLLL", now - 20 * DAY, 8 * 3600e3);
st = evaluateLeagues(col, null, now);
ok(st.leagues["Collapse"].state === "paused" && /collapse|bad luck/.test(st.log[0].why), "last 20 plays 2/20: paused (" + st.log[0].why + ")");
/* NO PLAY rows and old rows are not scored */
st = evaluateLeagues(mk("Old", "L".repeat(30), now - 100 * DAY).concat(mk("NoPlay", "L".repeat(30), now - 5 * DAY).map((x) => Object.assign(x, { play: false }))), null, now);
ok(!st.leagues["Old"] && !st.leagues["NoPlay"], "rows older than " + R.WINDOW_DAYS + " days and NO PLAY rows are not scored");
/* worker pass over stored learner rows */
const store = new Map(); const env = { TT_BUCKET: { get: async (k) => store.has(k) ? { text: async () => store.get(k), etag: "e" } : null, put: async (k, v) => { store.set(k, String(v)); return {}; } } };
const day = new Date(now - DAY).toISOString().slice(0, 10), rows = {};
for (let i = 0; i < 24; i++) rows["sr:match:" + i + "|ft"] = { id: "sr:match:" + i, mk: "ft", t: now - DAY + i * 60e3, lg: "USA - NCAA", edge: 3, need: 2, status: i % 4 === 0 ? "win" : "loss", price: 1.85 };
store.set("af/v1/learn/" + day + ".json", JSON.stringify({ rows }));
const pr = await leagueTrustPass(env, now), got = await leagueTrustGet(env);
ok(pr.rows === 24 && got.leagues["USA - NCAA"].state === "paused", "worker pass: 6/24 settled rows -> league paused (" + JSON.stringify(pr) + ")");
/* a new formula starts with a clean record; its markets that are not open yet are not judged */
rows["sr:match:90|ft"] = { id: "sr:match:90", mk: "ft", t: now - 36e5, at: now, mv: "af-new", lg: "USA - NCAA", edge: 3, need: 2, status: "win" };
for (let i = 0; i < 24; i++) rows["sr:match:" + (100 + i) + "|hcp"] = { id: "sr:match:" + (100 + i), mk: "hcp", t: now - 36e5, at: now - 1, mv: "af-new", shut: true, lg: "USA - NCAA", edge: 3, need: 2, status: "loss" };
store.set("af/v1/learn/" + day + ".json", JSON.stringify({ rows }));
const p2 = await leagueTrustPass(env, now), g2 = await leagueTrustGet(env), p3 = await leagueTrustPass(env, now + 1);
ok(p2.rows === 1 && g2.leagues["USA - NCAA"].state === "new" && g2.leagues["USA - NCAA"].plays === 1 && g2.mv === "af-new" && /new formula/.test(g2.log[0].why) && p3.changes === 0, "a new formula: pause gone, only its own open markets count (" + JSON.stringify([p2, g2.leagues]) + ")");
console.log("league trust tests: " + pass + " passed, " + fail + " failed"); if (fail) process.exit(1);
