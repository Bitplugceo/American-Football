/* AF-BUFFER-LINE-V1: a played Over/Under moves one listed SportyBet line to its safe side when the model still plays
   that side there and the side price is >= 1.55; pickMainLine keeps the priced ladder. Synthetic markets only. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
import path from "path"; import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); } };
const browser = await chromium.launch(); const page = await browser.newPage();
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", (r) => r.request().url().startsWith("file:") ? r.continue() : r.abort());
await page.goto("file://" + path.join(__dirname, "..", "index.html"));
await page.waitForTimeout(2500);
const R = await page.evaluate(() => {
  const out = {};
  const mkt = (ln, fav) => ({ id: 225, favourite: fav ? 1 : 0, specifier: "total=" + ln, status: 0, outcomes: [{ id: "12", desc: "Over " + ln, isActive: 1 }, { id: "13", desc: "Under " + ln, isActive: 1 }] });
  const main = pickMainLine([mkt(73.5), mkt(74.5, 1), mkt(75.5), mkt(76.5)], "ft", "sr:match:1");
  out.main = main && main.line; out.ladder = main && main.ladder.map((x) => x.line); out.bookOk = !!(main && main.ladder[2].underBook);
  const calls = [];
  const decAt = (sideAt) => (x) => { calls.push(x.line); return { p: { pick: sideAt(x.line) + " " + x.line, side: sideAt(x.line), line: x.line }, gated: false }; };
  const u = afBufferLeg(main, "UNDER", decAt(() => "UNDER")); out.u = u && { line: u.o.line, steps: u.steps, priced: 'price' in u, book: u.o.underBook && u.o.underBook.specifier };
  const o = afBufferLeg(main, "OVER", decAt(() => "OVER")); out.o = o && { line: o.o.line };
  const flip = afBufferLeg(main, "UNDER", decAt((l) => l > 75 ? "OVER" : "UNDER")); out.flip = flip;
  const noplay = afBufferLeg(main, "UNDER", () => ({ p: { pick: "NO PLAY" }, gated: false })); out.noplay = noplay;
  const gated = afBufferLeg(main, "UNDER", (x) => ({ p: { pick: "UNDER " + x.line, side: "UNDER" }, gated: true })); out.gated = gated;
  out.last = afBufferCandidates(main.ladder, 75.5, "UNDER", 1).map((x) => x.line); out.end = afBufferCandidates(main.ladder, 76.5, "UNDER", 1).length;
  out.single = afBufferLeg(Object.assign({}, main, { ladder: [main.ladder[1]] }), "UNDER", decAt(() => "UNDER"));
  /* AF handicap 223: hcp=X is the home handicap, outcomes 1714 home / 1715 away; the line is the home margin -X */
  const hm = (x, fav) => ({ id: 223, favourite: fav ? 1 : 0, specifier: "hcp=" + x, status: 0, outcomes: [{ id: "1714", desc: "Home (" + x + ")", isActive: 1 }, { id: "1715", desc: "Away (" + (-x) + ")", isActive: 1 }] });
  const hc = pickMainLine([hm(-2.5), hm(-3.5, 1), hm(-4.5)], "hcp", "sr:match:1", { homeTeamName: "A", awayTeamName: "B" });
  out.hcp = hc && { line: hc.line, ladder: hc.ladder.map((x) => x.line), home: hc.overBook.outcomeId, away: hc.underBook.outcomeId, text: afPickText("hcp", "OVER", hc.line) + " / " + afPickText("hcp", "UNDER", hc.line), box: afLineBoxValue("hcp", hc.line) };
  const hb = afBufferLeg(hc, "UNDER", decAt(() => "UNDER")); out.hb = hb && { line: hb.o.line, spec: hb.o.underBook.specifier };
  return out;
});
ok("handicap main line is the home margin", R.hcp && R.hcp.line === 3.5 && JSON.stringify(R.hcp.ladder) === "[2.5,3.5,4.5]" && R.hcp.home === "1714" && R.hcp.away === "1715", JSON.stringify(R.hcp));
ok("handicap pick text and box", R.hcp && R.hcp.text === "HOME -3.5 / AWAY +3.5" && R.hcp.box === "-3.5", JSON.stringify(R.hcp));
ok("away handicap buffer moves to +4.5", R.hb && R.hb.line === 4.5 && R.hb.spec === "hcp=-4.5", JSON.stringify(R.hb));
ok("main line is the marked one", R.main === 74.5, String(R.main));
ok("ladder keeps every open line", JSON.stringify(R.ladder) === "[73.5,74.5,75.5,76.5]", JSON.stringify(R.ladder));
ok("ladder lines carry booking selections", R.bookOk);
ok("Under moves to 75.5, without a price", R.u && R.u.line === 75.5 && R.u.steps === 1 && R.u.priced === false && R.u.book === "total=75.5", JSON.stringify(R.u));
ok("Over moves to 73.5", R.o && R.o.line === 73.5, JSON.stringify(R.o));
ok("side flips at the alt line: no move", R.flip === null);
ok("not a play at the alt line: no move", R.noplay === null);
ok("H2H-gated at the alt line: no move", R.gated === null);
ok("any next listed line may be used; the last line has none", JSON.stringify(R.last) === "[76.5]" && R.end === 0);
ok("single listed line: no move", R.single === null);
ok("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log((fail ? "FAIL" : "PASS") + " af buffer-line: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
