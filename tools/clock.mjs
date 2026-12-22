/* Design: The clock. GitHub starts timed jobs hours late or drops them, so every hour this looks when each job (tools/clock-jobs.mjs) last began and starts
   the ones that are late. The clock and the background predictor both start themselves again every hour, and each starts the other when it stands still.
   The same file stands in the ice hockey, football and tennis engines.
   GH_TOKEN=... GITHUB_REPOSITORY=... node tools/clock.mjs [workflow file ...]   (without a name: every job except the clock itself) */
import { fileURLToPath } from "url"; import path from "path"; import { JOBS } from "./clock-jobs.mjs"; const HOUR = 3600e3, DAY = 24 * HOUR;
/* runs: the job's latest runs as GitHub lists them. A run that waits or runs now counts as started, a cancelled one does not. */
export function late(job, runs, now) {
  const own = runs.filter((r) => !job.title || job.title.test(r.display_title || "")); if (own.some((r) => r.status !== "completed" && now - Date.parse(r.created_at) < DAY)) return false;
  const last = Math.max(0, ...own.filter((r) => r.conclusion !== "cancelled" && r.conclusion !== "skipped").map((r) => Date.parse(r.created_at)));
  if (job.every) return now - last >= job.every;
  const today = Math.floor(now / DAY) * DAY + job.from * HOUR; return last < (now >= today ? today : today - DAY);
}
async function main() {
  const base = (process.env.GITHUB_API_URL || "https://api.github.com") + "/repos/" + process.env.GITHUB_REPOSITORY + "/actions/workflows/", names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(JOBS).filter((n) => n !== "clock.yml"); let bad = 0;
  const call = (url, opt) => fetch(base + url, Object.assign({ signal: AbortSignal.timeout(30000) }, opt, { headers: { Authorization: "Bearer " + process.env.GH_TOKEN, Accept: "application/vnd.github+json" } }));
  for (const n of names) try {
    const r = await call(n + "/runs?per_page=30"); if (!r.ok) throw new Error("GitHub answered " + r.status); const runs = (await r.json()).workflow_runs || [];
    if (!late(JOBS[n], runs, Date.now())) { console.log(n + ": on time"); continue; }
    const s = await call(n + "/dispatches", { method: "POST", body: JSON.stringify({ ref: "main", inputs: JOBS[n].inputs || {} }) }); if (!s.ok) throw new Error("GitHub answered " + s.status + " to the start"); console.log(n + ": was late, started");
  } catch (e) { bad++; console.log("::warning::" + n + " could not be checked or started: " + ((e && e.message) || e)); }
  if (bad === names.length) process.exit(1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
