/* The owner locked every part that fetches stats, fixtures and market lines: a changed or removed part fails here and stops the deploy. */
import { check } from "../tools/lock-inputs.mjs";
const r = check(); r.bad.forEach((b) => console.log("  FAIL LOCKED INPUT " + b + ". Change it back, or ask the owner first."));
console.log((r.bad.length ? "FAIL" : "PASS") + " locked inputs: " + (r.n - r.bad.length) + " passed, " + r.bad.length + " failed");
process.exit(r.bad.length || r.n < 5 ? 1 : 0);
