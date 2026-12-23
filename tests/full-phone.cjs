/* Loaded before a page test (node --require ./tests/full-phone.cjs tests/<page test>): every browser of that test has a phone storage that is full to the last
   character when the page starts, after the test has put its own values there.
   Design: a page opened as a file gets a web address here, as on a phone: this Chromium loses a full storage of a file page in about 4 of 10 starts even with an
   empty page, and never that of a web address. */
const fs = require("fs"), path = require("path"), Module = require("module"), real = Module._load; let done = false;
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
      b.newContext = async (...x) => { const ctx = await context(...x); await ctx.addInitScript(fill); const make = ctx.newPage.bind(ctx);
        ctx.newPage = async () => {
          const page = await make(), go = page.goto.bind(page); let on = false;
          page.goto = async (url, opt) => {
            if (!String(url).startsWith("file:")) return go(url, opt);
            if (!on) { on = true; await page.route((u) => u.host === "localhost:8099", (r) => { const f = decodeURIComponent(new URL(r.request().url()).pathname); return fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ status: 200, contentType: { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json" }[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }) : r.abort(); }); }
            return go(String(url).replace(/^file:\/\//, "http://localhost:8099"), opt);
          };
          return page;
        };
        return ctx; };
      b.newPage = async (...x) => (await b.newContext(...x)).newPage();
      return b;
    };
  }
  return m;
};
