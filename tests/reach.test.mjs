/* The 60% are counted again whenever the line moves (owner's order of 24 Dec 2026): how far a line may go, the pick that follows the line, and the leg that is booked on another line.
   The same test in all four engines, because the shared parts are the same. */
import { createRequire } from "module"; const need = createRequire(import.meta.url), LW = need("../shared/line-watch.js"), SB = need("../shared/slip-book.js"); need("../shared/one-rule.js"); const R = globalThis.engineRule;
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " " + JSON.stringify(x))); } };
/* counted line by line, the answer is the same as the saved reach */
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, vals = (n) => Array.from({ length: n }, () => 200 + Math.floor(rnd() * 30)); let wrong = 0;
for (let t = 0; t < 400; t++) {
  const A = vals(10), B = vals(10), M = vals(Math.floor(rnd() * 11)), holds = (l, up) => { const s = up ? "OVER" : "UNDER", c = R.count(M, l, s, 10); return R.agree({ status: c.decided >= 2 && c.hits < c.required ? "FAIL" : "PASS", decided: c.decided }, R.form({ A, B }, l, s)) === ""; };
  const f = R.reach(214 + rnd() * 3, holds); for (let l = 190.5; l < 240; l++) if (holds(l, true) !== (l <= f[0]) || holds(l, false) !== (l >= f[1])) wrong++;
}
ok("the reach says for every line what counting says", wrong === 0, wrong); ok("no line, no reach", R.reach("", () => true) === null);
/* a side that never stands gets a line nobody offers */
ok("a side that never stands", R.reach(100.5, () => false)[0] < 41 && R.reach(100.5, () => false)[1] > 160);
/* one pick that follows the line of now. The engine's number leaves much room, so only the 60% can stop it */
const world = (side, line, reach, plays) => {
  const p = { side, line, at: 1 }, st = { now: line, at: 100 };
  const P = LW.page({ picks: () => [p], open: () => true, ids: () => ["1"], market: () => "ft", side: () => p.side, line: () => p.line, at: () => p.at, start: () => Date.now() + 36e5, steps: () => [0.5, 40], opened: () => p.open ?? null, off: () => p.off === true, seen: () => p.moved, shown: () => p.offAt,
    newest: () => ({ at: 50, line, side, plays: plays !== false, reach, edge: side === "over" || side === "home" ? 30 : -30, need: 2 }), now: () => ({ at: st.at, line: st.now }), self: () => null,
    move: (q, x) => { if (q.open == null) q.open = x.first; q.moved = x.at; if (!x.play) { q.off = true; q.offAt = x.line; } else { q.off = false; q.line = x.line; } } });
  return (now) => { st.now = now; st.at += 10; P.step(p); return p.off ? "NO PLAY" : p.line; };
};
let go = world("over", 210.5, [212.5, 220.5]);
ok("OVER goes up with the line while the 60% hold", go(212.5) === 212.5); ok("one line further they do not hold: NO PLAY", go(213.5) === "NO PLAY"); ok("the line comes back, the pick too", go(211.5) === 211.5); ok("an easier line always holds", go(205.5) === 205.5);
go = world("under", 210.5, [200.5, 209.5]); ok("UNDER the other way", go(209.5) === 209.5 && go(208.5) === "NO PLAY" && go(215.5) === 215.5);
go = world("home", -3.5, [-9.5, -4.5]); ok("a handicap on the home side", go(-4.5) === -4.5 && go(-5.5) === "NO PLAY" && go(-1.5) === -1.5); go = world("away", -3.5, [-2.5, 9.5]); ok("a handicap on the away side", go(-2.5) === -2.5 && go(-1.5) === "NO PLAY" && go(-6.5) === -6.5);
go = world("over", 210.5, null); ok("nobody has counted it: no harder line, an easier one is fine", go(209.5) === 209.5 && go(211.5) === "NO PLAY");
go = world("over", 210.5, [208.5, 230.5], false); ok("stopped by the 60%: an easier line below the limit brings it back", go(209.5) === "NO PLAY" && go(208.5) === 208.5);
go = world("over", 210.5, undefined); ok("Normal: the 60% do not stop it", go(214.5) === 214.5);
{ const w = LW.judge({ side: "over", first: 210.5, now: 210.5, step: 1, big: 40, room: 20, cap: 212.5, ref: { line: 210.5 }, plays: true }); ok("the line that may still be taken is not told beyond the 60%", w.limit === 212.5, w.limit); }
{ const w = LW.judge({ side: "over", first: 210.5, now: 213.5, step: 1, big: 40, room: 20, cap: 212.5, rule: false, ref: { line: 210.5 }, plays: null }); ok("the reason is told", /from 210\.5 to 213\.5, and the meetings and the last ten games do not back it there: NO PLAY/.test(LW.text(w)), LW.text(w)); }
/* booking on another line */
const leg = (b, line, from) => { const g = SB.shift({ best: Object.assign({ marketKey: "ft", pick: "OVER 210.5", line: 210.5, projection: 230, book: {} }, b) }, { line, from: from === undefined ? 210.5 : from, book: {} }); return g ? g.best.pick : null; };
ok("booked on a harder line only while the 60% hold", leg({ reach: [212.5, 230.5] }, 212.5) === "OVER 212.5" && leg({ reach: [212.5, 230.5] }, 213.5) === null && leg({ reach: [212.5, 230.5] }, 208.5) === "OVER 208.5");
ok("not counted: only an easier line", leg({ reach: null }, 211.5) === null && leg({ reach: null }, 209.5) === "OVER 209.5"); ok("Normal: as before", leg({}, 215.5) === "OVER 215.5");
const hcp = { marketKey: "handicap", pick: "Home -3.5", line: -3.5, side: "home", projection: null, reach: [9.5, -4.5] }; ok("a handicap", leg(hcp, -4.5, -3.5) === "Home -4.5" && leg(hcp, -5.5, -3.5) === null && leg(hcp, -2.5, -3.5) === "Home -2.5");
ok("a handicap written from the other team's side", leg(hcp, 4.5, 3.5) === "Home -4.5" && leg(hcp, 5.5, 3.5) === null);
console.log((fail ? "FAIL" : "PASS") + " the 60% follow the line: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
