/* Every fix behind a locked note must still stand, and LOCKED-NOTES.md must say the same as the list. */
import fs from "node:fs";
import { check, load, markdown, weakNotes } from "../tools/locked-notes.mjs";
const bad = check(), notes = load();
let page = ""; try { page = fs.readFileSync(new URL("../LOCKED-NOTES.md", import.meta.url), "utf8"); } catch (_e) {}
if (page !== markdown(notes)) bad.push("LOCKED-NOTES.md is not up to date: run node tools/locked-notes.mjs --write");
const known = new Set(notes.map((x) => x.n));
for (const f of new Set(notes.map((x) => x.file))) for (const m of (fs.existsSync(new URL("../" + f, import.meta.url)) ? fs.readFileSync(new URL("../" + f, import.meta.url), "utf8") : "").matchAll(/LOCKED NOTE #(\d+)/g)) if (!known.has(Number(m[1]))) bad.push(`${f} names note #${m[1]}, which is not in the list`);
/* notes whose snippet does not carry the behaviour: this list is pinned and may only shrink (give the note a behaviour-carrying snippet or a named behaviour test, then take its number out) */
const WEAK = [5,33,44,46,49,61,69,75,76,77,79,84,85,88,89,91,93,95,104,105,108,110,112,119,121,122,130,133,138,141,142,143,145,146,147,148,149,151,152];
const weak = weakNotes(notes); if (JSON.stringify(weak) !== JSON.stringify(WEAK)) bad.push("weak locked notes changed: now " + weak.join(",") + " (a new weak note is not allowed; a strengthened one comes off the pinned list)");
bad.forEach((b) => console.error("FAIL " + b));
console.log(`locked notes: ${notes.length} checked, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
/* LOCKED NOTE #271 (LOCKED #271): home-screen name is TheBetCeo 🏈 (manifest, apple title and page title). */
