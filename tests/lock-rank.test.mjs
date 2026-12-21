// LOCK-RANK-V1: the shared lock module, read from this engine's index.html (<script id="lock-rank-v1">).
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "..", "index.html"), "utf8");
const m = html.match(/<script id="lock-rank-v1">([\s\S]*?)<\/script>/);
if (!m) { console.error("lock-rank-v1 script not found"); process.exit(1); }
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(m[1], ctx);
const L = ctx.window.LockRankV1;

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.error("FAIL:", msg); } };

// a seeded random generator, so the simulated seasons are the same on every run
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// 1. no history: the evidence score is the model's own chance and the current rule keeps the lock
{
  L.resetCache();
  const cands = [{ p: 0.55, market: "ft", league: "x", grade: "C" }, { p: 0.57, market: "p1", league: "x", grade: "C" }];
  const r = L.choose(cands, 0, [], { sig: "a" });
  ok(r.idx === 0 && r.rule === "current", "no history keeps the current rule's lock");
  ok(r.newIdx === 1, "with no record the evidence rule takes the higher model chance");
  ok(Math.abs(L.score(cands[1], L.buildStats([])).pAdj - 0.57) < 1e-12, "no record: no shift");
}
// 2. a market that keeps losing against the model is marked down; a winning market is marked up
{
  const rows = [];
  for (let i = 0; i < 400; i++) rows.push({ match: "m" + i, at: i, league: "x", market: "ft", p: 0.6, result: i % 4 === 0 ? "win" : "loss" });
  for (let i = 0; i < 400; i++) rows.push({ match: "n" + i, at: i, league: "x", market: "p1", p: 0.55, result: i % 3 === 0 ? "loss" : "win" });
  const st = L.buildStats(rows);
  const sf = L.score({ p: 0.6, market: "ft", league: "x" }, st), sp = L.score({ p: 0.55, market: "p1", league: "x" }, st);
  ok(sf.shift < -0.15 + 1e-9 || sf.shift < -0.1, "losing market shifted down (" + sf.shift.toFixed(3) + ")");
  ok(sp.shift > 0.05, "winning market shifted up (" + sp.shift.toFixed(3) + ")");
  ok(sf.shift >= -0.15 && sp.shift <= 0.15, "shift stays within 15 points");
  ok(L.chooseNew([{ p: 0.6, market: "ft", league: "x" }, { p: 0.55, market: "p1", league: "x" }], st) === 1, "the evidence rule prefers the market that really wins");
}
// 3. a handful of results barely moves the model
{
  const rows = [0, 1, 2].map((i) => ({ match: "s" + i, at: i, league: "x", market: "ft", p: 0.6, result: "loss" }));
  const s = L.score({ p: 0.6, market: "ft", league: "x" }, L.buildStats(rows));
  ok(s.shift > -0.01, "three losses move the market by less than 1 point (" + s.shift.toFixed(4) + ")");
}
// 4. grade first where the engine ranks by grade
{
  const rows = [];
  for (let i = 0; i < 800; i++) rows.push({ match: "g" + i, at: i, league: "x", market: "ft", p: 0.6, result: "loss" });
  const st = L.buildStats(rows), cands = [{ p: 0.64, grade: "B", market: "ft", league: "x" }, { p: 0.55, grade: "C", market: "p1", league: "x" }];
  ok(L.chooseNew(cands, st, { gradeFirst: true }) === 0, "grade B beats grade C when grades come first");
  ok(L.chooseNew(cands, st, {}) === 1, "without grade-first, the record can move the lock to the C pick");
}
// 5. the price is a second opinion: when the model is close, the pick the bookmaker also rates likely wins; ineligible picks are never chosen
{
  const st = L.buildStats([]);
  ok(L.chooseNew([{ p: 0.595, price: 1.95, market: "a" }, { p: 0.59, price: 1.55, market: "b" }], st) === 1, "the lower-priced pick wins a close call");
  ok(L.chooseNew([{ p: 0.70, price: 1.95, market: "a" }, { p: 0.56, price: 1.75, market: "b" }], st) === 0, "a big model lead still beats the price");
  ok(L.chooseNew([{ p: 0.7, market: "a", eligible: false }, { p: 0.55, market: "b" }], st) === 1, "an ineligible pick is never the lock");
  ok(L.chooseNew([{ p: NaN, market: "a" }], st) === -1, "no usable chance: no evidence lock");
  L.resetCache();
  ok(L.choose([{ p: 0.6, market: "a" }], -1, [], { sig: "z" }).idx === -1, "no lock from the engine: no lock");
}
// 6. closing line: a market whose picks beat the close gets a small step up
{
  const rows = [];
  for (let i = 0; i < 60; i++) rows.push({ match: "c" + i, at: i, league: "x", market: "ft", p: 0.55, result: i % 2 ? "win" : "loss", clv: i % 5 === 0 ? -0.5 : 0.5 });
  const s = L.score({ p: 0.55, market: "ft", league: "x" }, L.buildStats(rows));
  ok(s.clv > 0.01 && s.clv <= 0.04, "beat-the-close market gets a bounded step (" + s.clv.toFixed(3) + ")");
}
// 7. no look-ahead: a match is judged only on results before it
{
  const rows = [
    { match: "early", at: 1, league: "x", market: "ft", p: 0.6, result: "loss", oldLock: true },
    { match: "early", at: 1, league: "x", market: "p1", p: 0.58, result: "win", oldLock: false },
  ];
  for (let i = 0; i < 100; i++) rows.push({ match: "late" + i, at: 10 + i, league: "x", market: "ft", p: 0.6, result: "loss" });
  const bt = L.backtest(rows, {});
  ok(bt.disagreements === 0, "the first match had no earlier results, so both rules chose the same pick");
}
// 8. the switch needs MIN_DISAGREE disagreements and a clear lead
{
  ok(L.decide({ disagreements: 11, newWins: 11, oldWins: 0 }).rule === "current", "11 disagreements are not enough");
  ok(L.decide({ disagreements: 16, newWins: 10, oldWins: 6 }).rule === "evidence", "a clear lead switches (10-6 of 16)");
  ok(L.decide({ disagreements: 100, newWins: 52, oldWins: 48 }).rule === "current", "a lead inside the noise does not switch (52-48 of 100)");
  ok(L.decide({ disagreements: 40, newWins: 20, oldWins: 20 }).rule === "current", "a tie keeps the current rule");
}
// 9. simulated season: the model overrates one market; the evidence rule finds it and takes over the lock
function season(seed, biasFt) {
  const R = rng(seed), rows = [];
  for (let g = 0; g < 1500; g++) {
    const lg = "lg" + (g % 3);
    const picks = ["ft", "p1", "team_a", "team_b"].map((mk) => {
      const p = 0.53 + R() * 0.12;                 // the model's chance: grade C/B range
      const truth = mk === "ft" ? p - biasFt : p;  // the real chance
      return { match: "g" + g, at: g, league: lg, market: mk, p, grade: p >= 0.62 ? "A" : p >= 0.57 ? "B" : "C", result: R() < truth ? "win" : "loss" };
    });
    let oi = 0; picks.forEach((x, i) => { if (x.p > picks[oi].p) oi = i; });
    picks.forEach((x, i) => { x.oldLock = i === oi; });
    rows.push(...picks);
  }
  return rows;
}
{
  const rate = (x) => x.w / (x.w + x.l);
  const bt = L.backtest(season(7, 0.12), {});
  ok(rate(bt.shown) > rate(bt.current) + 0.005, "overrated market: the locks the page shows win more (" + (rate(bt.shown) * 100).toFixed(1) + "% vs " + (rate(bt.current) * 100).toFixed(1) + "%)");
  ok(L.decide(bt).rule === "evidence", "overrated market: the evidence rule takes over (" + bt.newWins + "-" + bt.oldWins + " in " + bt.disagreements + ")");
  let worst = 0;
  for (let seed = 21; seed <= 30; seed++) { const b = L.backtest(season(seed, 0), {}); worst = Math.min(worst, rate(b.shown) - rate(b.current)); }
  ok(worst > -0.015, "accurate model: the shown locks never lose more than 1.5 points to the current rule over 10 seasons (worst " + (worst * 100).toFixed(2) + ")");
}
// 10. describe gives one plain line
{
  L.resetCache();
  const r = L.choose([{ p: 0.6, market: "ft", league: "x" }], 0, [], { sig: "d" });
  ok(/Chosen by the current rule/.test(L.describe(r)), "describe names the rule");
}
console.log("lock-rank tests: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
