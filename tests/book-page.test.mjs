/* Booking a slip (the owner's order of 23 Dec 2026): a line that has moved is booked on the line of now and named, a game is left out only when nothing of its market fits, and one refused leg
   does not stop the others. The page's own code runs over a made-up line list; nothing leaves the page. */
import { createRequire } from "module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x).slice(0, 1200))); } };
const browser = await chromium.launch(), page = await browser.newPage(), errors = [], sent = [], KO = Math.floor(Date.now() / 1000) * 1000 + 5 * 36e5; let bad = () => false;
page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/*", async (r) => { const u = r.request().url(); if (u.startsWith("file:")) return r.continue(); if (u.includes("/lock/v1/check")) return r.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" }, contentType: "application/json", body: JSON.stringify({ ok: true, configured: false }) }); if (!u.includes("/sporty/book")) return r.abort();
  const H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }; if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: H });
  const S = JSON.parse(r.request().postData()).selections; sent.push(S); return S.some(bad) ? r.fulfill({ status: 422, headers: H, contentType: "application/json", body: JSON.stringify({ ok: false, error: "invalid event data, no market there", reason: "selection_not_found", bizCode: 19000 }) }) : r.fulfill({ status: 200, headers: H, contentType: "application/json", body: JSON.stringify({ ok: true, data: { shareCode: "CODE01" } }) }); });
await page.goto("file://" + new URL("../index.html", import.meta.url).pathname); await page.waitForTimeout(2500);
const args = { KO };
await page.evaluate(({ KO }) => {
  const T = window.TTAutoParlay._book, run = async (games) => { const pf = T.preflightLegs(games), skipped = pf.skipped, a = await T.validateLegs(pf.candidates, skipped); let b = { legs: [], moved: [] }; if (a.length) try { b = await T.bookSafe(a, skipped, null); } catch (e) { b.err = String(e); } return { code: b.code, err: b.err, legs: b.legs.map((v) => [v.game.home, v.book.specifier, v.book.outcomeId].join(" ")), moved: b.moved, skipped }; };
  const m = (id, k, l, st, fav) => ({ id, specifier: (id === "223" ? "hcp=" : "total=") + l, status: st || 0, favourite: fav ? 1 : 0, outcomes: (id === "223" ? [["1714", "Home (" + l + ")"], ["1715", "Away (" + -l + ")"]] : [["12", "Over " + l], ["13", "Under " + l]]).map((x) => ({ id: x[0], desc: x[1], isActive: 1 })) });
  const lists = { 1: [m("225", 0, 44.5, 0, 1), m("225", 0, 45.5)], 2: [m("225", 0, 45.5), m("225", 0, 46.5, 0, 1), m("225", 0, 47.5)], 3: [m("225", 0, 52.5, 0, 1)], 4: [m("223", 0, -4.5, 0, 1), m("223", 0, -5.5)], 5: [m("223", 0, -9.5, 0, 1)], 6: [m("225", 0, 41.5, 0, 1), m("225", 0, 42.5)] };
  afFetchVerifiedPrematchEvent = async (f) => { const id = String(f.eventId).replace(/\D/g, ""), l = lists[id]; return l ? { ev: { homeTeamName: "Home " + id, awayTeamName: "Away " + id, markets: l }, id, bookEventId: "sr:match:" + id } : { err: "no such game" }; };
  const G = (id, mk, side, line, own, spec, oc) => ({ key: "k" + id, value: "sr:match:" + id, home: "Home " + id, away: "Away " + id, league: "nfl", eventDate: new Date(KO).toISOString(), best: { marketKey: mk, side, pick: mk === "hcp" ? (side === "OVER" ? "HOME " + (line > 0 ? -line : "+" + -line) : "AWAY " + (line > 0 ? "+" + line : line)) : side + " " + line, line, projection: own, win: 0.6, pAdj: 0.6, missing: [], book: { eventId: "sr:match:" + id, marketId: AUTO_MARKET_ID_T[mk], specifier: spec, outcomeId: oc } } });
  const AUTO_MARKET_ID_T = { ft: "225", hcp: "223" }; window.__run = run; window.__G = G;
}, args);
let R = await page.evaluate(() => __run([__G(1, "ft", "OVER", 44.5, 50, "total=44.5", "12"), __G(2, "ft", "OVER", 44.5, 50, "total=44.5", "12"), __G(3, "ft", "OVER", 44.5, 50, "total=44.5", "12"), __G(4, "hcp", "OVER", 3.5, 7, "hcp=-3.5", "1714"), __G(5, "hcp", "OVER", 3.5, 7, "hcp=-3.5", "1714")]));
ok("the line that stands is booked as it is", R.legs.includes("Home 1 total=44.5 12"), R);
ok("a total that moved is booked on the main line of now", R.legs.includes("Home 2 total=46.5 12") && R.moved.some((t) => /OVER 44\.5 → OVER 46\.5/.test(t)), R);
ok("a handicap that moved goes along, with the right sign", R.legs.includes("Home 4 hcp=-4.5 1714") && R.moved.some((t) => /HOME -3\.5 → HOME -4\.5/.test(t)), R);
ok("a line beyond the engine's own number is no pick any more and is named", R.code === "CODE01" && R.legs.length === 3 && R.skipped.length === 2 && R.skipped.some((t) => /Home 3/.test(t)) && R.skipped.some((t) => /Home 5/.test(t)), R);
bad = (s) => s.specifier === "total=41.5"; sent.length = 0;
R = await page.evaluate(() => __run([__G(1, "ft", "OVER", 44.5, 50, "total=44.5", "12"), __G(6, "ft", "OVER", 41.5, 50, "total=41.5", "12")]));
ok("a refused leg is tried on the next line of its market", R.code === "CODE01" && R.legs.includes("Home 6 total=42.5 12") && R.legs.includes("Home 1 total=44.5 12") && R.skipped.length === 0, R);
ok("no page errors", errors.length === 0, errors); await browser.close(); console.log("booking: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
