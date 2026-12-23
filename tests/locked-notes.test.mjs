/* Every fix behind a locked note must still stand, and LOCKED-NOTES.md must say the same as the list. */
import fs from "node:fs";
import { check, load, markdown } from "../tools/locked-notes.mjs";
const bad = check(), notes = load();
let page = ""; try { page = fs.readFileSync(new URL("../LOCKED-NOTES.md", import.meta.url), "utf8"); } catch (_e) {}
if (page !== markdown(notes)) bad.push("LOCKED-NOTES.md is not up to date: run node tools/locked-notes.mjs --write");
const known = new Set(notes.map((x) => x.n));
for (const f of new Set(notes.map((x) => x.file))) for (const m of (fs.existsSync(new URL("../" + f, import.meta.url)) ? fs.readFileSync(new URL("../" + f, import.meta.url), "utf8") : "").matchAll(/LOCKED NOTE #(\d+)/g)) if (!known.has(Number(m[1]))) bad.push(`${f} names note #${m[1]}, which is not in the list`);
bad.forEach((b) => console.error("FAIL " + b));
console.log(`locked notes: ${notes.length} checked, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
