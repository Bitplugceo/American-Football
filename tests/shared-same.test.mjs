/* The files in shared/ that several engines use hold the same text in every engine. This list of their fingerprints is the same in all five engines:
   whoever changes one of these files changes it in every engine that has it, and this list in all five. node tests/shared-same.test.mjs --show prints the new list. */
import fs from "node:fs"; import { createHash } from "node:crypto";
const SAME = {
  "absences.js": "b8fc05876577f616",
  "brain-watch.js": "c2c125272369d34b",
  "data-quality.js": "961e08fc6a452c4d",
  "decided.js": "be8f586c2e0ab7b1",
  "edge-lab.js": "8e98c76541b53da1",
  "line-watch.js": "b8c9be19a69b4814",
  "match-open.js": "7376bca256a65fca",
  "one-rule.js": "2530751c344bb8cc",
  "phone-room.js": "09d40b5cc04d2981",
  "raid.js": "d448db97e354242f",
  "slip-book.js": "50d2b4f099f8ec6a",
  "table-view.js": "c8bd25c89998c1af",
};
const dir = new URL("../shared/", import.meta.url), print = (f) => createHash("sha256").update(fs.readFileSync(new URL(f, dir))).digest("hex").slice(0, 16), here = fs.readdirSync(dir).filter((f) => f in SAME); let bad = 0;
if (process.argv.includes("--show")) { here.forEach((f) => console.log(`  "${f}": "${print(f)}",`)); process.exit(0); }
/* LOCKED NOTE #244: fixed for good, do not review or change. See LOCKED-NOTES.md. */
for (const f of here) if (print(f) !== SAME[f]) { bad++; console.error(`FAIL shared/${f} is not the text the other engines have: change it in all five, then this list in all five`); }
const page = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8"); for (const f of here) if (!page.includes(fs.readFileSync(new URL(f, dir), "utf8").trim())) { bad++; console.error(`FAIL the page does not hold shared/${f} word for word`); }
console.log(`shared files: ${here.length} checked, ${bad} failed`); process.exit(bad || here.length < 9 ? 1 : 0);
