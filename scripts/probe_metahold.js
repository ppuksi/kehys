/** Does the "all metadata panels" state survive moving between views?
 *
 *  Every stage prints how many cells are on screen and how many of them have their panel
 *  showing, so the first stage that loses it is the one that names the bug.
 */
const fs = require("fs");
const path = require("path");

const PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];
const DIR = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    if (r.result?.exceptionDetails) console.log("page error", JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result?.result?.value;
  };
  const NAMED = { Escape: 27, Enter: 13, ArrowRight: 39, ArrowLeft: 37,
                  ArrowUp: 38, ArrowDown: 40, Home: 36, End: 35 };
  const key = async (k) => {
    const named = k in NAMED;
    const base = { key: k, code: k, windowsVirtualKeyCode: NAMED[k] || 0,
                   nativeVirtualKeyCode: NAMED[k] || 0 };
    await send("Input.dispatchKeyEvent",
      named ? { type: "rawKeyDown", ...base }
            : { type: "keyDown", text: k, ...base });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };
  const panels = async () => JSON.parse(await ev(`JSON.stringify({
    all: metaAll, grid: state.grid, help: state.help, page: state.page, pages: state.pages.length,
    cells: document.querySelectorAll('.cell').length,
    on: [...document.querySelectorAll('.cell .meta')].filter((b) => b.classList.contains('on')).length,
    filled: [...document.querySelectorAll('.cell .meta')].filter((b) => b.dataset.filled === '1').length,
  })`));

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride",
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: VIEWER });
  await sleep(4000);
  console.log("start:", JSON.stringify(await panels()));

  await key("m");
  await sleep(1200);
  const pinned = await panels();
  console.log("after m:", JSON.stringify(pinned));
  check("m turns every panel on", pinned.all && pinned.on === pinned.cells, JSON.stringify(pinned));

  // 1. next page
  await key("ArrowRight");
  await sleep(1500);
  const nextPage = await panels();
  console.log("next page:", JSON.stringify(nextPage));
  check("still on after paging forward", nextPage.all && nextPage.on === nextPage.cells,
        JSON.stringify(nextPage));

  // 2. previous page
  await key("ArrowLeft");
  await sleep(1500);
  const prevPage = await panels();
  console.log("previous page:", JSON.stringify(prevPage));
  check("still on after paging back", prevPage.all && prevPage.on === prevPage.cells,
        JSON.stringify(prevPage));

  // 3. a layout change, which re-plans every page
  await key("ArrowUp");
  await sleep(1600);
  const relaid = await panels();
  console.log("after layout change:", JSON.stringify(relaid));
  check("still on after a layout change", relaid.all && relaid.on === relaid.cells,
        JSON.stringify(relaid));

  // 4. out to the grid and back
  await key("g");
  await sleep(1200);
  const inGrid = await panels();
  await key("Escape");
  await sleep(1500);
  const afterGrid = await panels();
  console.log("grid:", JSON.stringify(inGrid), "back:", JSON.stringify(afterGrid));
  check("still on after visiting the grid", afterGrid.all && afterGrid.on === afterGrid.cells,
        JSON.stringify(afterGrid));

  // 5. a picture lands, which re-reads the list and re-pages
  const first = fs.readdirSync(DIR).sort()[0];
  fs.copyFileSync(path.join(DIR, first), path.join(DIR, "99-late.png"));
  await sleep(8000);
  const afterLand = await panels();
  console.log("after a file landed:", JSON.stringify(afterLand));
  check("still on after the folder changed",
        afterLand.all && afterLand.on === afterLand.cells, JSON.stringify(afterLand));
  fs.rmSync(path.join(DIR, "99-late.png"), { force: true });

  const failed = results.filter((r) => !r).length;
  console.log(`\n${failed ? `${failed} FAILED` : "ALL META-HOLD CHECKS PASSED"}`);
  ws.close();
  process.exit(failed ? 1 : 0);
})();
