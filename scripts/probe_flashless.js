/** A picture landing on disk must not make the window twitch.
 *
 *  Two things are measured, both of them things the reader sees: whether the page was torn
 *  down and rebuilt (a marker attribute on each cell survives a rebuild, so it is gone), and
 *  whether the info line in the corner was flashed at them. Then it checks that the new
 *  picture is still reachable, because not rebuilding defers the plan instead of dropping it.
 */
const fs = require("fs");
const path = require("path");

const PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];
const DIR = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMED = { End: 35, Home: 36, ArrowRight: 39, ArrowLeft: 37 };
const results = [];
const check = (label, cond, detail = "") => {
  results.push(cond);
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${cond ? "" : `   [${detail}]`}`);
};

(async () => {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((res) => { ws.onopen = res; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res) => {
    const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.result?.exceptionDetails) {
      console.log("page error", JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    }
    return r.result?.result?.value;
  };
  const key = async (k) => {
    const base = { key: k, code: k, windowsVirtualKeyCode: NAMED[k] || 0,
                   nativeVirtualKeyCode: NAMED[k] || 0 };
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };
  const spot = async () => JSON.parse(await ev(`JSON.stringify({
    total: state.total, pages: state.pages.length, page: state.page, gen: state.gen,
    rev: state.imgRev,
    srcs: [...document.querySelectorAll('.cell img')].map((i) => i.getAttribute('src')),
    cells: document.querySelectorAll('.cell').length,
    marked: document.querySelectorAll('.cell[data-probe]').length,
    hudOn: document.getElementById('hud').classList.contains('on'),
    hint: (document.getElementById('hint') || {}).textContent || '',
    lastPageItems: (state.pages.length ? state.pages[state.pages.length - 1] : {})?.lay
      ? state.pages[state.pages.length - 1].lay.cellRows
          .flatMap((r) => r.cells.map((c) => state.names[c.idx])) : [] })`));

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride",
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: VIEWER });
  await sleep(4000);
  // mark the cells on screen: a rebuild throws these nodes away
  await ev(`[...document.querySelectorAll('.cell')].forEach((el) => { el.dataset.probe = 'kept'; }); 1`);
  await sleep(2500);                     // let the first paint's hud flash fade
  const before = await spot();
  console.log("before:", JSON.stringify(before));
  check("the info line is not showing before anything happens", !before.hudOn, before.hudOn);

  // a picture lands at the end of the folder, which is what a render does
  const first = fs.readdirSync(DIR).sort()[0];
  fs.copyFileSync(path.join(DIR, first), path.join(DIR, "99-late.png"));
  // watch the info line for the whole window in which the refresh lands, and the cells' marks:
  // a flash lasts 1.8 s and sampling once at the end would miss it
  const watched = JSON.parse(await ev(`new Promise((res) => {
    const hud = document.getElementById('hud');
    let flashed = false, ticks = 0;
    const t = setInterval(() => {
      ticks++;
      if (hud.classList.contains('on')) flashed = true;
    }, 100);
    setTimeout(() => {
      clearInterval(t);
      res(JSON.stringify({ flashed, ticks,
        marked: document.querySelectorAll('.cell[data-probe]').length }));
    }, 8000);
  })`));
  const after = await spot();
  console.log("after:", JSON.stringify(after), "watched:", JSON.stringify(watched));

  check("the list moved on", after.total === before.total + 1 && after.gen !== before.gen,
        `${before.total}->${after.total} gen ${before.gen}->${after.gen}`);
  check("the page was not torn down",
        watched.marked === before.marked && watched.marked > 0,
        `${before.marked} marked before, ${watched.marked} after`);
  check("the same pictures are still in the same cells", after.cells === before.cells,
        `${before.cells} -> ${after.cells}`);
  check("the info line never flashed at the reader", !watched.flashed,
        `flashed=${watched.flashed} over ${watched.ticks} samples`);
  // the URL names the file now (F), so "left alone" is the list of srcs and the revision
  check("the image urls were left alone",
        after.rev === before.rev && JSON.stringify(after.srcs) === JSON.stringify(before.srcs),
        `${before.rev} -> ${after.rev} | ${JSON.stringify(before.srcs)} vs ${JSON.stringify(after.srcs)}`);

  // and the new picture is still reachable, because not rebuilding defers the plan
  await key("End");
  await sleep(2000);
  const end = await spot();
  console.log("after End:", JSON.stringify(end));
  check("the new picture is on the last page",
        end.lastPageItems.includes("99-late.png"), JSON.stringify(end.lastPageItems));

  fs.rmSync(path.join(DIR, "99-late.png"), { force: true });
  const failed = results.filter((r) => !r).length;
  console.log(`\n${failed ? `${failed} FAILED` : "ALL FLASHLESS CHECKS PASSED"}`);
  ws.close();
  process.exit(failed ? 1 : 0);
})();
