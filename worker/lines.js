/* Design: Line recorder. Every line both bookmakers show until a game begins is kept, so the learner can see a game's first line, each move and its last
   line. The Worker only puts away what was read, one piece per read and unread, which costs almost no computing time: SportyBet's page that the timer has
   just fetched, and one answer of Cloudbet's own list a run. No request to SportyBet is added. tools/lines-job.mjs takes the pieces apart every hour, adds
   the final scores and folds them into one file per game day. Nothing here is shown or used in a pick. The same file stands in the ice hockey, football
   and tennis engines; what differs between them is in lines-sport.js. */
import { PREFIX, CLOUDBET, READS } from "./lines-sport.js";
const HOUR = 3600e3, MIN = 60e3, JSON_TYPE = { httpMetadata: { contentType: "application/json" } };

/* Cloudbet answers with every game that starts between two times and its lines, at most 7 markets in one read, so the games that start next are read often
   and the others seldom. A slot: [from hour, to hour, every minutes, minutes the slot ends early, markets]. The slots of the next games end just before
   :00, :15, :30 and :45, when games start, so the last line is a few minutes old at the start. */
export function linesPath(task, now) {
  const [from, to, , , markets] = READS[task], s = (h) => Math.floor((now + h * HOUR) / 1000);
  return "/events?sport=" + CLOUDBET + "&from=" + s(from) + "&to=" + s(to) + markets.map((m) => "&markets=" + CLOUDBET + "." + m).join("");
}
/* the task whose slot has gone by without a read: the next games go first, then the one that is most overdue */
export function linesNext(last, now) {
  const slot = (t, k) => Math.floor((t + READS[k][3] * MIN) / (READS[k][2] * MIN)), at = (k) => Number(last[k]) || 0, due = Object.keys(READS).filter((k) => slot(now, k) > slot(at(k), k));
  return due.find((k) => READS[k][3]) || due.sort((a, b) => (now - at(b)) / READS[b][2] - (now - at(a)) / READS[a][2])[0] || null;
}
async function cloudbet(env, path) {
  const key = String((env && env.CLOUDBET_API_KEY) || "").trim(); if (!key) return { error: "no_key" };
  const r = await fetch("https://sports-api.cloudbet.com/pub/v2/odds" + path, { headers: { "X-API-Key": key, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  const text = await r.text(); return r.ok ? { text } : { error: "http_" + r.status };
}

/* SportyBet's page that the timer has just read, as { text, page, at } */
const piece = (bucket, src, at, head, text) => bucket.put(PREFIX + "raw/" + src + "-" + at + ".json", '{"v":1,"src":"' + src + '","at":' + at + "," + head + ',"raw":' + text + "}", JSON_TYPE);
export async function linesPage(bucket, page) { if (!bucket || !page || !page.text) return false; await piece(bucket, "sb", Number(page.at) || Date.now(), '"page":' + (Number(page.page) || 1), page.text); return true; }

/* One timer run: at most one read of Cloudbet. Its errors stay here. */
export async function linesTick(env, bucket, now = Date.now(), ask = cloudbet) {
  if (!bucket) return { ok: false, why: "no_store" };
  const key = PREFIX + "state.json";
  /* LOCKED NOTE #290: fixed for good, do not review or change. See LOCKED-NOTES.md. */
  /* its own notes could not be read once: nothing is asked or written this time */
  let st = {}, text0 = null; try { const o = await bucket.get(key); text0 = o ? await o.text() : ""; } catch (_e) { return { ok: false, task: null, why: "notes_not_read" }; }
  try { st = JSON.parse(text0 || "{}"); } catch (_e) { st = {}; } if (!st || typeof st !== "object" || Array.isArray(st)) st = {}; if (!st.last || typeof st.last !== "object") st.last = {};
  const last = {}; for (const k of Object.keys(READS)) last[k] = Number(st.last && st.last[k]) || 0;
  const task = linesNext(last, now); if (!task) return { ok: true, task: null, why: "not_due" };
  const today = new Date(now).toISOString().slice(0, 10), s = st.cb = Object.assign({}, st.cb);
  if (s.day !== today) Object.assign(s, { before: s.day ? [s.day, s.tries, s.oks] : undefined, day: today, tries: 0, oks: 0 });
  /* written before the work: a run that is cut off shows as a try without a success, and is not repeated at once */
  last[task] = now; st.last = last; s.tries = (Number(s.tries) || 0) + 1; s.oks = Number(s.oks) || 0; await bucket.put(key, JSON.stringify(st), JSON_TYPE);
  let n = null, why = null;
  try {
    const r = await ask(env, linesPath(task, now)), text = String((r && r.text) || "");
    /* only two words are looked for: games without a single line are a failure, a time without games is not */
    if (text[0] !== "{" || r.error) why = String((r && r.error) || "unexpected_answer");
    else if (text.indexOf('"cutoffTime"') < 0) n = 0;
    else if (text.indexOf('"outcome"') < 0) why = "games_without_lines";
    else { n = text.length; await piece(bucket, "cb", now, '"task":"' + task + '"', text); }
  } catch (e) { n = null; why = String((e && e.message) || e).slice(0, 120); }
  if (n) { s.okAt = now; s.n = n; }
  if (n !== null) s.oks++; else { s.err = why; s.errAt = now; }
  await bucket.put(key, JSON.stringify(st), JSON_TYPE);
  return { ok: n !== null, task, n, why };
}
