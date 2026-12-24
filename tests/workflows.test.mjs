/* Every test file is started by a workflow after a push, a change of the page included. Run: node tests/workflows.test.mjs */
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), dir = root + "/.github/workflows/", files = fs.readdirSync(root + "/tests").filter((f) => f.endsWith(".test.mjs"));
/* the workflows that run by themselves after a push that changed the page */
const flows = fs.readdirSync(dir).map((f) => fs.readFileSync(dir + f, "utf8")).filter((t) => { const on = t.split("\njobs:")[0], push = (/\n  push:([\s\S]*?)(\n  \w|$)/.exec(on) || [])[1]; return push !== undefined && (!/paths:/.test(push) || /index\.html/.test(push)); });
const all = flows.some((t) => /for f in tests\/\*\.test\.mjs; do(?![^\n]*case)/.test(t)), left = all ? [] : files.filter((f) => !flows.some((t) => t.includes("tests/" + f)));
console.log("workflows: " + (left.length ? "never started: " + left.join(", ") : files.length + " test files, all started after a change of the page")); if (left.length || !flows.length) process.exit(1);
