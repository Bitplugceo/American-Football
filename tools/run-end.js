/* Design: how a background run ends, the same text in all five engines. A run that made predictions and could save none of them, one whose page never started, or one in which every game broke
   did nothing for the owner, so it ends red. A quiet day, a dry run and a run in which only a part went wrong stay green. The next run starts by itself in every case. */
"use strict";
const FEW = 3; /* one or two games that break are not yet a broken run */
/* r = { dry, started: false when the page never got ready, games, errors, saves: [{ what, made, kept, why }] }. Returns the reason, or "" */
function runFault(r) {
  r = r || {}; if (r.dry) return "";
  if (r.started === false) return "The app never got ready, so no game was predicted.";
  if (Number(r.games) >= FEW && Number(r.errors) >= Number(r.games)) return "Every one of " + r.games + " games ended with an error.";
  const lost = (r.saves || []).find((s) => s && Number(s.made) > 0 && !(Number(s.kept) > 0));
  return lost ? "None of the " + lost.what + " could be saved" + (lost.why ? ": " + String(lost.why).slice(0, 160) : "") + "." : "";
}
function endRun(r, log) { const why = runFault(r); if (why) (log || console.log)("::error::" + why); return why ? 1 : 0; }
module.exports = { runFault, endRun, FEW };
