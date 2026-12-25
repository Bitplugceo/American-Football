/* Design: ESPN's box scores and its lists of missing players in plain numbers. The same file stands in the basketball, ice hockey and football engines. */
export const SITE = "https://site.api.espn.com/apis/site/v2/sports/";
/* "34", "34:12", "--" as minutes */
export function minutes(x) { const m = /^(\d+)(?::(\d\d))?$/.exec(String(x == null ? "" : x).trim()); return m ? Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0) : 0; }
export const column = (g, name) => { for (const l of [g.labels, g.names, g.keys]) { const i = (l || []).findIndex((x) => String(x).toUpperCase() === name); if (i >= 0) return i; } return -1; };
/* one answer: { "<team>": [[player, group, measure, value], ...] } or null when a side has no players */
export function readBox(body, readTeam) {
  const out = {}; for (const t of (body && body.boxscore && body.boxscore.players) || []) { const id = Number(t && t.team && t.team.id); if (!(id > 0)) continue; const by = new Map(); for (const x of readTeam(t.statistics || [])) { if (!(x[0] > 0) || !(x[2] > 0)) continue; const o = by.get(x[0]); if (o && o[1] === x[1]) { o[2] += x[2]; o[3] += x[3]; } else if (!o) by.set(x[0], x.slice()); } if (by.size) out[id] = [...by.values()].map((x) => [x[0], x[1], Math.round(x[2] * 10) / 10, x[3]]); }
  return Object.keys(out).length === 2 ? out : null;
}
/* the players who are surely out: "<team>": [player, ...]; a doubtful one is not counted */
export function readOut(body) {
  /* LOCKED NOTE #171: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  /* LOCKED NOTE #173: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  const out = {}; let n = 0; for (const t of (body && Array.isArray(body.injuries) ? body.injuries : [])) { const id = Number(t && (t.id || (t.team && t.team.id))); if (!(id > 0)) continue; for (const x of (t && Array.isArray(t.injuries) ? t.injuries : [])) { const s = String(x && (x.status || (x.type && x.type.description)) || ""), a = (x && x.athlete) || {}, p = Number(a.id) || Number((/\/id\/(\d+)/.exec(JSON.stringify(a.links || [])) || [])[1]); if (!/^(out|injured reserve|ir\b|suspen)/i.test(s) || !(p > 0)) continue; const list = out[id] = out[id] || []; if (!list.includes(p)) { list.push(p); n++; } } } return { out, n };
}
/* reads the boxes that are missing, newest first */
export async function readBoxes(ask, espn, list, had, readTeam, max, threads = 8) {
  const todo = list.filter((g) => had[g[0]] === undefined).sort((x, y) => y[1] - x[1]).slice(0, max), out = { asked: 0, got: 0, none: 0, failed: 0 }; let i = 0, stop = null; const work = async () => { while (i < todo.length && !stop) { const g = todo[i++]; let j = null; try { j = await ask(SITE + espn + "/summary?event=" + g[0]); } catch (e) { stop = String((e && e.message) || e); break; } out.asked++; if (!j || !j.boxscore) { out.failed++; continue; } const b = readBox(j, readTeam); had[g[0]] = b || 0; if (b) out.got++; else out.none++; } };
  await Promise.all(Array.from({ length: threads }, work)); out.left = list.filter((g) => had[g[0]] === undefined).length; out.stop = stop; return out;
}
