/** The "m" key is a three-state cycle, and each state has to stick.
 *
 *  hover -> all -> off -> hover.  The state that used to break was "off": it was really just
 *  "back to hover", so re-laying the page with the pointer over a picture brought a panel
 *  back and the setting looked as if it would not hold. This measures all three, including
 *  what a mouse resting on a picture does to the off state.
 */
const fs = require("fs");
const path = require("path");

const PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];
const DIR = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMED = { Escape: 27, Enter: 13, ArrowRight: 39, ArrowLeft: 37,
                ArrowUp: 38, ArrowDown: 40, Home: 36, End: 35 };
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
    await send("Input.dispatchKeyEvent",
      k in NAMED ? { type: "rawKeyDown", ...base }
                 : { type: "keyDown", text: k, ...base });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };
  const move = async (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  const centre = async (n = 0) => JSON.parse(await ev(
    `(() => { const el = [...document.querySelectorAll('.cell')][${n}];
       if (!el) return 'null';
       const b = el.getBoundingClientRect();
       return JSON.stringify({ x: Math.round(b.left + b.width / 2),
                               y: Math.round(b.top + b.height / 2) }); })()`));
  const panels = async () => JSON.parse(await ev(`JSON.stringify({
    mode: metaOff ? "off" : metaAll ? "all" : "hover",
    cells: document.querySelectorAll('.cell').length,
    on: [...document.querySelectorAll('.cell .meta')].filter((b) => b.classList.contains('on')).length,
    grid: state.grid, help: state.help, page: state.page, pages: state.pages.length })`));

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride",
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: VIEWER });
  await sleep(4000);
  // Settings persist: start from the defaults, or a previous run's layout fill leaves the
  // page with fewer cells than the probe's centre(2) needs.
  await ev(`fetch('/api/settings', { method: 'POST',
    headers: { 'X-Kehys-Token': state.token },
    body: JSON.stringify({ metaScale: 0.7, minFill: 0.85, perPage: 6, layout: 'legacy', hud: 'auto' }) })
    .then(() => location.reload())`);
  await sleep(2500);
  console.log("start:", JSON.stringify(await panels()));

  // hover: one panel at a time
  let spot = await centre(1);
  await move(spot.x, spot.y); await sleep(1200);
  let p = await panels();
  console.log("hover second picture:", JSON.stringify(p));
  check("hover shows exactly one panel", p.mode === "hover" && p.on === 1, JSON.stringify(p));

  // all
  await key("m"); await sleep(1200);
  p = await panels();
  console.log("after m:", JSON.stringify(p));
  check("m pins every panel", p.mode === "all" && p.on === p.cells, JSON.stringify(p));

  await key("ArrowRight"); await sleep(1500);
  p = await panels();
  check("the pin holds across a page turn", p.mode === "all" && p.on === p.cells,
        JSON.stringify(p));
  await key("ArrowLeft"); await sleep(1500);

  // off
  await key("m"); await sleep(1000);
  p = await panels();
  console.log("after m twice:", JSON.stringify(p));
  check("m again turns every panel off", p.mode === "off" && p.on === 0, JSON.stringify(p));

  // THE REPORTED BUG: pointer resting on a picture, then a layout key
  spot = await centre(0);
  await move(spot.x, spot.y);
  await sleep(900);
  await key("ArrowUp"); await sleep(1600);
  p = await panels();
  console.log("off + arrow with the pointer on a picture:", JSON.stringify(p));
  check("an arrow press under the pointer does not bring a panel back",
        p.mode === "off" && p.on === 0, JSON.stringify(p));

  // hovering another picture, and paging, while off
  spot = await centre(2);
  await move(spot.x, spot.y); await sleep(1500);
  p = await panels();
  check("hovering another picture while off shows nothing",
        p.mode === "off" && p.on === 0, JSON.stringify(p));
  await key("ArrowRight"); await sleep(1500);
  p = await panels();
  check("paging while off shows nothing", p.mode === "off" && p.on === 0, JSON.stringify(p));
  await key("ArrowLeft"); await sleep(1500);

  // the grid suspends and gives back the state it found
  await key("g"); await sleep(1000);
  await key("Escape"); await sleep(1500);
  p = await panels();
  check("the grid gives the off state back", p.mode === "off" && p.on === 0, JSON.stringify(p));

  // the third press returns to hover, and hovering works again
  await key("m"); await sleep(900);
  spot = await centre(1);
  await move(spot.x, spot.y); await sleep(1400);
  p = await panels();
  console.log("third m, then hover:", JSON.stringify(p));
  check("the third press returns to hover and hover works",
        p.mode === "hover" && p.on === 1, JSON.stringify(p));

  // a picture landing on disk must not disturb the off state either
  await key("m"); await sleep(600);          // hover -> all
  await key("m"); await sleep(600);          // all -> off
  const first = fs.readdirSync(DIR).sort()[0];
  fs.copyFileSync(path.join(DIR, first), path.join(DIR, "99-late.png"));
  await sleep(8000);
  p = await panels();
  console.log("off + a file landed:", JSON.stringify(p));
  check("a file landing does not disturb the off state", p.mode === "off" && p.on === 0,
        JSON.stringify(p));
  fs.rmSync(path.join(DIR, "99-late.png"), { force: true });

  const failed = results.filter((r) => !r).length;
  console.log(`\n${failed ? `${failed} FAILED` : "ALL META-MODE CHECKS PASSED"}`);
  ws.close();
  process.exit(failed ? 1 : 0);
})();
