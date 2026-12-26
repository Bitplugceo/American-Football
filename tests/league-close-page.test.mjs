/* Browser regression: the word Close in the league list can be read (it was white on light grey). LOCKED NOTE #272. No network, no real data. */
import { createRequire } from "module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.html"), "utf8");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + " " + JSON.stringify(x)); } };
const b = await chromium.launch();
for (const colorScheme of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
  await c.route("**/*", (r) => (r.request().url().split("?")[0] === "http://phone.test/" ? r.fulfill({ status: 200, contentType: "text/html", body: html }) : r.fulfill({ status: 503, contentType: "application/json", body: "{}" })));
  const p = await c.newPage(); await p.goto("http://phone.test/"); const found = await p.waitForFunction(() => !!document.querySelector('[id$="LeagueClose"]') || (document.querySelector('[id$="LeaguePickBtn"]') || { click() {} }).click(), null, { timeout: 20000 }).then(() => true, () => false); ok(colorScheme + ": the league list is there", found, null);
  const x = found && await p.evaluate(() => { const s = getComputedStyle(document.querySelector('[id$="LeagueClose"]')), light = (t) => { const v = t.match(/[\d.]+/g).slice(0, 3).map((n) => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }, a = light(s.color), k = light(s.backgroundColor); return { word: s.color, under: s.backgroundColor, contrast: (Math.max(a, k) + 0.05) / (Math.min(a, k) + 0.05) }; });
  ok(colorScheme + ": Close can be read", x && x.contrast >= 4.5, x); await c.close();
}
await b.close(); console.log("League list Close: " + pass + " passed, " + fail + " failed"); if (fail) process.exit(1);
