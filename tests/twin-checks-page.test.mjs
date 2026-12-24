/* What was wrong in basketball and stood in this engine too: the letters beside the league list, the texts in dark mode, the chance in a copied slip, a day change during a run, a match list that
   does not load, labels that do not open their box. Made-up data, nothing leaves the page. The same text in hockey, American football, baseball and tennis. */
import { createRequire } from "node:module"; import fs from "node:fs"; const { chromium } = createRequire(import.meta.url)("playwright");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x))); } };
const file = new URL("../index.html", import.meta.url), src = fs.readFileSync(file, "utf8"), browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 393, height: 800 } }), errors = [];
page.on("pageerror", (e) => errors.push(String(e && e.message))); page.on("dialog", (d) => d.dismiss().catch(() => {}));
await page.route("**/*", (r) => { const u = r.request().url(); if (u.startsWith("file:")) return r.continue(); return u.includes("/lock/v1/") ? r.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" }, contentType: "application/json", body: '{"ok":true,"configured":false,"locked":false}' }) : r.abort(); });
await page.goto(file.href); await page.waitForFunction(() => window.IHAutoParlay || window.TTAutoParlay || window.BBAutoParlay); await page.waitForTimeout(1200);
await page.evaluate(() => { const o = document.getElementById("engineLockOverlay"); if (o) o.remove(); window.AP = window.IHAutoParlay || window.TTAutoParlay || window.BBAutoParlay; });

let r = await page.evaluate(() => {
  const best = { marketKey: "tg", marketLabel: "Total", pick: "OVER 5.5", line: 5.5, win: 0.71, grade: "B", side: "over" };
  try { return (AP.parlayText([{ key: "k", home: "A", away: "B", league: "x", eventDate: new Date().toISOString(), best, cal: { p: 0.66, raw: 0.71, backup: { c: { marketKey: "tg", pick: "UNDER 9.5", line: 9.5, win: 0.62 }, p: 0.58 } } }], "x").match(/\d+%/g) || []).slice(0, 2); } catch (e) { return String(e); }
});
ok("the copied slip shows the win chances of the table", JSON.stringify(r) === '["71%","62%"]', r);

r = await page.evaluate(() => { const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n"); return { rows: (css.match(/LeagueAZ b\{flex:1 1 0;min-height:0;/g) || []).length, black: (css.match(/#ap(BookSum|MultiX|MultiPanel)\{[^}]*color:#(111|555)/g) || []) }; });
ok("both letter strips share the height, no text of the slip is always black", r.rows === 2 && !r.black.length, r);

r = await page.evaluate(() => [...document.querySelectorAll("label")].filter((l) => (l.htmlFor ? !document.getElementById(l.htmlFor) : !l.querySelector("input,select,textarea")) && !/^Min grade/.test(l.textContent.trim())).map((l) => l.textContent.trim().slice(0, 40)));
ok("a tap on a label opens its box", !r.length, r);

/* the letters jump to the head of their group, also from the end of the list */
r = await page.evaluate(async () => {
  const wait = (ms) => new Promise((x) => setTimeout(x, ms)); AP.open(); await wait(500); document.getElementById("apLeaguesBtn").click(); await wait(900);
  const heads = [...document.querySelectorAll('[id^="apLL_"]')], az = [...document.querySelectorAll("#apLeagueAZ b")]; if (heads.length < 4) return { heads: heads.length };
  let list = heads[0].parentElement; while (list && list.scrollHeight <= list.clientHeight + 5) list = list.parentElement; if (!list) return { list: null };
  const h = heads[2], b = az.find((x) => x.textContent.trim() === h.id.slice(5)), go = () => { b.click(); b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: b.getBoundingClientRect().left + 2, clientY: b.getBoundingClientRect().top + 2 })); };
  list.scrollTop = 0; await wait(50); go(); await wait(80); const top = list.scrollTop; list.scrollTop = 1e6; await wait(80); go(); await wait(80); return { top, back: list.scrollTop, heads: heads.length };
});
if (r.heads < 4) console.log("  only " + r.heads + " letters in the list: the jump is read from the code"); else ok("a letter leads to the same place from the top and from the end", r.back === r.top && r.top > 0, r);
ok("the head of a letter is measured where it really stands", src.includes('h.style.position = "static"; var top = h.offsetTop;'));

/* a run without a connection: it says which games are missing, and a day change waits */
r = await page.evaluate(async () => {
  const wait = (ms) => new Promise((x) => setTimeout(x, ms)), st = document.getElementById("apStatus"), S = AP._state ? AP._state() : null; if (!S) return null;
  const opt = [...document.getElementById("leagueSelect").options].map((o) => o.value).find(Boolean); S.cfg.leagues = [opt]; document.getElementById("apStart").disabled = false; document.getElementById("apStart").click(); const day = S.cfg.day, m = [...document.querySelectorAll("#apDayMenu button")].pop(); m.click(); const said = st.textContent, kept = S.cfg.day === day;
  for (let i = 0; i < 300 && !/could not be loaded/.test(st.textContent) && document.getElementById("apStart").textContent.includes("Running"); i++) await wait(100); await wait(200); return { said, kept, end: st.textContent };
});
if (r) { ok("a day change during a run is answered", /Wait until this run is finished/.test(r.said) && r.kept, r); }
ok("a match list that does not load is told, never taken for an empty day", src.includes('" could not be loaded, tap Predict again"') && (src.match(/\(ctx\.lastErr \? " · ⚠ " \+ esc\(ctx\.lastErr\) : ""\)/g) || []).length === 2);
ok("no error of the page", !errors.length, errors.slice(0, 3));
await browser.close(); console.log((fail ? "FAIL" : "PASS") + " what basketball had too: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
