/* The end of a background run: red when nothing came out of it. Made-up numbers. The same text in all five engines. Run: node tests/run-end.test.mjs */
import { createRequire } from "node:module"; import fs from "node:fs"; const { runFault, endRun } = createRequire(import.meta.url)("../tools/run-end.js");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " — " + JSON.stringify(x))); } };
const S = (made, kept, why) => ({ saves: [{ what: "picks", made, kept, why }] });
ok("predictions that could not be saved are a fault, with the reason", runFault(S(5, 0, "HTTP 500")) === "None of the picks could be saved: HTTP 500.", runFault(S(5, 0, "HTTP 500")));
ok("a part that was saved, and a day without games, are none", runFault(S(5, 1)) === "" && runFault(S(0, 0)) === "" && runFault({}) === "" && runFault() === "");
ok("a dry run saves nothing and is fine", runFault(Object.assign({ dry: true }, S(5, 0))) === ""); ok("a page that never started is a fault", /never got ready/.test(runFault({ started: false })));
ok("every game broken is a fault, one or two or a part are not", /Every one of 4/.test(runFault({ games: 4, errors: 4 })) && runFault({ games: 2, errors: 2 }) === "" && runFault({ games: 4, errors: 3 }) === "");
const said = []; ok("the end is told to GitHub", endRun(S(1, 0), (t) => said.push(t)) === 1 && said[0].startsWith("::error::") && endRun(S(1, 1), (t) => said.push(t)) === 0 && said.length === 1, said);
const dir = new URL("../tools/", import.meta.url), job = fs.readFileSync(new URL(fs.existsSync(new URL("shadow-run.js", dir)) ? "shadow-run.js" : "shadow-slate-job.js", dir), "utf8"); ok("the background run ends with this check", /endRun\(\{/.test(job));
console.log((fail ? "FAIL" : "PASS") + " end of a background run: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
