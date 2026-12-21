/* Design: input fetching is locked by the owner. This checks that nothing between the LOCKED INPUT notes was changed.
   node tools/lock-inputs.mjs          -> lists what was changed and fails
   node tools/lock-inputs.mjs --accept -> saves the current code as the locked code; only when the owner asked for the change */
import fs from "fs"; import path from "path"; import { createHash } from "crypto"; import { fileURLToPath } from "url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), listPath = path.join(root, "tools", "locked-inputs.json");
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 20);
export function read(file) {
  let s = fs.readFileSync(path.join(root, file), "utf8"); const out = {}, seen = {};
  s = s.replace(/<!-- TN-V2-BEGIN[\s\S]*?<!-- TN-V2-END -->/, "");
  if (/^\/\* LOCKED INPUT FILE\b/.test(s)) return { "whole file": sha(s) };
  const re = /\/\* LOCKED INPUT ([\w$.]+): [^*]*\*\/([\s\S]*?)\/\* END LOCKED INPUT \*\//g; let m;
  while ((m = re.exec(s))) { const n = (seen[m[1]] = (seen[m[1]] || 0) + 1); out[m[1] + (n > 1 ? "#" + n : "")] = sha(m[2]); }
  return out;
}
export function check() {
  const want = JSON.parse(fs.readFileSync(listPath, "utf8")), bad = []; let n = 0;
  for (const f of Object.keys(want)) { const got = read(f); for (const k of Object.keys(want[f])) { n++; if (got[k] !== want[f][k]) bad.push(f + ": " + k + (got[k] ? " was changed" : " or its lock note was removed")); } }
  return { n, bad };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--accept")) { const cur = JSON.parse(fs.readFileSync(listPath, "utf8")); for (const f of Object.keys(cur)) cur[f] = read(f); fs.writeFileSync(listPath, JSON.stringify(cur, null, 1) + "\n"); console.log("locked code saved"); }
  else { const r = check(); r.bad.forEach((b) => console.log("LOCKED INPUT " + b)); console.log(r.bad.length ? "FAIL" : "PASS", r.n, "locked parts,", r.bad.length, "changed"); process.exit(r.bad.length ? 1 : 0); }
}
