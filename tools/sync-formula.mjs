/* Design: The shared files stand whole in the page, between their own marks, so the app, its learner and the backtest work with the same text.
   node tools/sync-formula.mjs           copies it into index.html
   node tools/sync-formula.mjs --check   fails when the copy is another one */
import fs from "fs"; const page = new URL("../index.html", import.meta.url), FILES = [["AF-FORMULA", "af-formula.js"], ["PHONE-ROOM", "phone-room.js"], ["LINE-WATCH", "line-watch.js"], ["SLIP-BOOK", "slip-book.js"], ["BRAIN-WATCH", "brain-watch.js"], ["ABSENCES", "absences.js"], ["RAID", "raid.js"], ["ONE-RULE", "one-rule.js"], ["DATA-QUALITY", "data-quality.js"], ["MATCH-OPEN", "match-open.js"], ["TABLE-VIEW", "table-view.js"], ["DECIDED", "decided.js"], ["EDGE-LAB", "edge-lab.js"]]; let html = fs.readFileSync(page, "utf8"); const off = [];
for (const [name, file] of FILES) {
  const b = "/* === " + name + " BEGIN === */", e = "/* === " + name + " END === */", text = fs.readFileSync(new URL("../shared/" + file, import.meta.url), "utf8").trimEnd(), x = html.indexOf(b), y = html.indexOf(e);
  if (x < 0 || y < x || html.indexOf(b, x + 1) >= 0) throw new Error("index.html must hold exactly one copy of " + file);
  if (html.slice(x, y + e.length) !== text) { off.push(file); html = html.slice(0, x) + text + html.slice(y + e.length); }
}
const check = process.argv.includes("--check"); if (off.length && !check) fs.writeFileSync(page, html);
console.log(off.length ? (check ? "copy OUT OF DATE: " : "copied: ") + off.join(", ") : "the page has the same shared files"); if (off.length && check) process.exit(1);
