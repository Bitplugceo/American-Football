/* Design: The jobs the clock watches. every: at the latest this long after the last start; from: once a day, as soon as this hour of the day (UTC) has come;
   title: only runs of this kind count; inputs: what the job is started with. */
const HOUR = 3600e3;
export const JOBS = { "clock.yml": { every: 1.4 * HOUR }, "shadow-run.yml": { every: 1.4 * HOUR }, "backtest.yml": { from: 6.1, title: /^Backtest: daily$/, inputs: { what: "daily", mode: "write" } } };
