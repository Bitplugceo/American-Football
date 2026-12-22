/* Loaded before a page test (node --require ./tests/full-phone.cjs tests/<page test>): every browser of that test has a phone storage that is full to the last
   character when the page starts, after the test has put its own values there. */
const Module = require("module"), real = Module._load; let done = false;
const fill = () => {
  if (location.protocol === "about:") return;
  const see = new MutationObserver(() => {
    see.disconnect();
    try { if (localStorage.getItem("OTHER_done")) return; localStorage.setItem("OTHER_done", "1"); let n = 1 << 20, i = 0; while (n >= 8) { try { localStorage.setItem("OTHER_" + i++, "o".repeat(n)); } catch (_e) { n >>= 1; } } } catch (_e) {}
  });
  see.observe(document, { childList: true, subtree: true });
};
Module._load = function (id, ...rest) {
  const m = real.call(this, id, ...rest);
  if (/^playwright(-core)?$/.test(id) && m && m.chromium && !done) {
    done = true; const c = m.chromium, launch = c.launch.bind(c);
    c.launch = async (...a) => {
      const b = await launch(...a), context = b.newContext.bind(b);
      b.newContext = async (...x) => { const ctx = await context(...x); await ctx.addInitScript(fill); return ctx; };
      b.newPage = async (...x) => (await b.newContext(...x)).newPage();
      return b;
    };
  }
  return m;
};
