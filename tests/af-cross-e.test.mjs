/* Cross-engine fixes (basketball audit issues 201-243) that stand in American football too, plus the ones already guarded here. Made-up data only, no network. */
/* Phase 5 locked notes guarded by this file (audit issue 193): LOCKED NOTE #223, LOCKED NOTE #224, LOCKED NOTE #225, LOCKED NOTE #226, LOCKED NOTE #227, LOCKED NOTE #228, LOCKED NOTE #229, LOCKED NOTE #230, LOCKED NOTE #231, LOCKED NOTE #232, LOCKED NOTE #233, LOCKED NOTE #234 — the checks below named by audit issue are their behaviour tests. */
import fs from "fs"; import os from "os"; import path from "path"; import { execFileSync } from "child_process"; import { createRequire } from "module";
const need = createRequire(import.meta.url); let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (x === undefined ? "" : " " + JSON.stringify(x).slice(0, 400))); } };
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

/* 201: an unlisted locked part and an unlisted locked file fail the guard and are named; --accept adds both */
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "af-lock-")); fs.mkdirSync(path.join(dir, "tools"));
  fs.copyFileSync(new URL("../tools/lock-inputs.mjs", import.meta.url), path.join(dir, "tools/lock-inputs.mjs"));
  const { createHash } = await import("crypto"), sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 20);
  fs.writeFileSync(path.join(dir, "index.html"), "/* LOCKED INPUT knownFn: x */\nfunction knownFn(){return 1}\n/* END LOCKED INPUT */\n/* LOCKED INPUT brandNewFn: x */\nfunction brandNewFn(){return 2}\n/* END LOCKED INPUT */\n");
  fs.writeFileSync(path.join(dir, "newfile.js"), "/* LOCKED INPUT FILE. x */\nfunction z(){return 3}\n");
  fs.writeFileSync(path.join(dir, "tools/locked-inputs.json"), JSON.stringify({ "index.html": { knownFn: sha("\nfunction knownFn(){return 1}\n") } }));
  let out = ""; try { execFileSync("node", [path.join(dir, "tools/lock-inputs.mjs")], { encoding: "utf8" }); } catch (e) { out = String(e.stdout || ""); }
  ok("201 unlisted locked part+file named", /brandNewFn is locked but not in the list/.test(out) && /newfile\.js: whole file is locked but not in the list/.test(out), out);
  execFileSync("node", [path.join(dir, "tools/lock-inputs.mjs"), "--accept"], { encoding: "utf8" });
  const list = JSON.parse(fs.readFileSync(path.join(dir, "tools/locked-inputs.json"), "utf8"));
  ok("201 --accept adds both", !!(list["index.html"].brandNewFn && list["newfile.js"]["whole file"]), list);
  fs.rmSync(dir, { recursive: true, force: true });
}
/* 243: gone-only note with empty has passes; malformed notes are reported, not thrown */
{
  const ln = await import("../tools/locked-notes.mjs");
  ok("243 empty-has gone-only", ln.check([{ n: 1, title: "t", was: "w", now: "n", file: "index.html", has: [], gone: ["ZZZ_NOT_PRESENT_123"] }]).length === 0);
  ok("243 missing file reported", ln.check([{ n: 1, title: "t", was: "w", now: "n", gone: ["x"] }]).length === 1);
  ok("243 string has reported", ln.check([{ n: 1, title: "t", was: "w", now: "n", file: "index.html", has: "x" }]).length === 1);
  ok("243 markdown no undefined", !/undefined/.test(ln.markdown([{ n: 1, title: "t", was: "w", file: "index.html" }])));
}
/* 202 already: a Cloudbet event with no markets does not block the SportyBet copy */
{
  const cb = await import("../worker/cb-fallback.js"), now = Date.now();
  const snap = [{ eventId: "sr:match:1", estimateStartTime: now + 36e5, checkedAt: now, markets: [{ id: "225" }] }];
  const out = cb.withSupplement(snap, { events: [{ eventId: "sr:match:1", lk: "nfl", estimateStartTime: now + 36e5, markets: [] }] }, "nfl", now);
  ok("202 zero-market Cloudbet keeps SportyBet line", out.length === 1 && out[0].markets.length === 1, out);
}
/* 203: a corrupt stored file is not overwritten by a delete/write */
{
  const store = await import("../worker/store.js"); let stored = "{corrupt", threw = "";
  const env = { TT_BUCKET: { get: async () => ({ text: async () => stored, etag: "e1" }), put: async (k, v) => { stored = v; return {}; } } };
  try { await store.update(env, "picks/x.json", { rows: {} }, (doc) => { doc.rows.new = { sig: "new", status: "deleted" }; return doc; }); } catch (e) { threw = e.message; }
  ok("203 corrupt file untouched", stored === "{corrupt" && /stored_file_unreadable/.test(threw), [stored, threw]);
}
/* 208: a first raid step is cut at the 6s limit */
{
  globalThis.window = globalThis; globalThis.document = { getElementById: () => null };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
  eval(fs.readFileSync(new URL("../shared/raid.js", import.meta.url), "utf8"));
  const t0 = Date.now(); await window.engineRaid.run({ log: () => {}, open: () => [], first: [["slow", () => new Promise((r) => setTimeout(r, 9000))]], jobs: [], last: [] });
  const ms = Date.now() - t0; ok("208 first step cut at 6s", ms >= 5900 && ms < 8000, ms);
}
/* 212: single and split/random booking share one guard */
ok("212 shared booking guard", /if \(ctx\.multiBusy\) \{ out\.innerHTML/.test(html) && /if \(ctx\.multiBusy \|\| ctx\.bookBusy\) return null;/.test(html));
/* 219/220/221/222/223/224 edge lab + data quality */
{
  need("../shared/data-quality.js"); const DQ = globalThis.DataQuality, EL = need("../shared/edge-lab.js"), now = Date.now();
  let picks = [{ signature: "s|ft", resultStatus: "win", line: 41.5, actual: 44, score: "24 - 20", marketKey: "ft", eventDate: now }];
  EL.pure.use({ engine: "af", picks: () => picks, market: () => "ft", dq: () => null, score: (p) => p.score || "", deleted: () => [{ sig: "gone|ft", eventDate: now, at: now }] });
  const c1 = EL.pure.print().code; picks = [{ signature: "s|ft", resultStatus: "win", line: 99.5, actual: 10, score: "10 - 0", marketKey: "ft", eventDate: now }];
  ok("219 fingerprint covers line/score", c1 !== EL.pure.print().code, [c1, EL.pure.print().code]);
  ok("220 csv formula stays text, number stays number", EL.pure.cell("=2+5") === "'=2+5" && EL.pure.cell("-4.5") === "-4.5" && EL.pure.cell("@SUM(1)") === "'@SUM(1)");
  ok("221 unknown tier is no-data", DQ.level({ sampleTier: "unknown", hasH2H: false }) === "");
  ok("222 bad stored level does not crash", DQ.level({ dataQuality: { level: "high" } }) === "");
  const file = EL.pure.backup(), parsed = JSON.parse(file);
  ok("223 backup carries deletions", Array.isArray(parsed.deleted) && parsed.deleted[0].sig === "gone|ft", parsed.deleted);
  let merged = null; EL.pure.use({ engine: "af", picks: () => picks, market: () => "ft", dq: () => null, score: () => "", merge: (list, gone) => { merged = gone; return { added: 0, replaced: 0, deleted: gone.length }; } });
  globalThis.confirm = () => true; const msg = EL.pure.restore(file);
  ok("223 restore takes deletions over", merged && merged.length === 1 && /1 deletion/.test(msg), msg);
  const no = (x) => { try { EL.pure.read(x); return false; } catch (_e) { return true; } };
  ok("224 string picks refused", no(JSON.stringify({ kind: "thebetceo-tracker-backup", engine: "af", picks: "abcde" })));
  EL.pure.use({ engine: "af", picks: () => picks, market: () => "ft", dq: () => null, score: () => "", merge: () => ({ added: 1, replaced: 0, saveFailed: true }) });
  ok("224 save failure is said", /could not store/.test(EL.pure.restore(file)));
}
/* 225: final_score column is the score, not the market value */
ok("225 score callback", /score: \(p\) => \(afScoreOk\(p\.score\) \? p\.score : ""\)/.test(html));
/* 226: a rejected service-worker notification falls back to the page Notification */
{
  const src = html.slice(html.indexOf("async function show(kind")); const fn = src.slice(0, src.indexOf("\n  }") + 4);
  let fallback = 0; const cfg = () => ({ settled: true }), perm = () => "granted", swReg = async () => ({ showNotification: async () => { throw new Error("no active worker"); } });
  globalThis.Notification = function () { fallback++; };
  const show = eval("(" + fn.replace("async function show", "async function") + ")");
  ok("226 fallback after rejection", (await show("settled", "t", "b", "x")) === true && fallback === 1, fallback);
}
/* 228 already: handicap sides are told apart by side */
{
  const afBookAt = eval("(" + html.match(/function afBookAt[\s\S]*?\n\}/)[0].replace("function afBookAt", "function") + ")");
  const ms = { marketLines: { hcp: -3.5 }, books: { hcp: { OVER: "homeBook", UNDER: "awayBook" } }, ladders: { hcp: [{ line: -3.5, overBook: "homeBook", underBook: "awayBook" }] } };
  ok("228 handicap sides apart", afBookAt(ms, "hcp", -3.5, "OVER") === "homeBook" && afBookAt(ms, "hcp", -3.5, "UNDER") === "awayBook");
}
/* 230 already: a null JSON body is a 400, not a crash */
{
  const picksMod = await import("../worker/picks.js"), learn = await import("../worker/learn.js");
  const req = () => new Request("https://x/af/picks", { method: "POST", body: "null" });
  ok("230 null body 400", (await picksMod.picksPost(req(), {})).status === 400 && (await learn.learnPost(req(), {})).status === 400);
}
/* 241/242 book route fields and failure reason */
{
  const book = await import("../worker/book.js");
  ok("241 object productId refused", !!book.cleanSelections([{ eventId: "sr:match:1", marketId: "225", outcomeId: "12", specifier: "total=41.5", productId: { x: 1 } }]).error);
  ok("241 huge productId refused", !!book.cleanSelections([{ eventId: "sr:match:1", marketId: "225", outcomeId: "12", productId: "x".repeat(500) }]).error);
  ok("241 normal selection still passes", !!book.cleanSelections([{ eventId: 123, marketId: 225, outcomeId: 12, specifier: "total=41.5", productId: 7 }]).selections);
  ok("241 object/whitespace fields refused", !!book.cleanSelections([{ eventId: { x: 1 }, marketId: ["a"], outcomeId: " ", specifier: "x".repeat(1000) }]).error);
  const W = (await import("../worker/af-worker.js")).default;
  const big = await W.fetch(new Request("https://x/sporty/book", { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": "70000" }, body: "{}" }), {}, { waitUntil() {} });
  ok("241 oversized book body 413", big.status === 413, big.status);
  ok("242 failure reason is not ok (source)", /missing_share_code/.test(fs.readFileSync(new URL("../worker/book.js", import.meta.url), "utf8")));
}
console.log((fail ? "FAIL" : "PASS") + " af-cross-e: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
