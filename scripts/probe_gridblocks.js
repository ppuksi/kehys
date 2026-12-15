/**
 * The overview grid pages through a folder in blocks of 40. probe_meta only ever sees one
 * block (15 images), so this walks the block boundary on a 300-image folder.
 *
 * usage: node probe_gridblocks.js <ws-port> <viewer-url>
 */
const WS_PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];

let fails = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "   [" + detail + "]"}`);
  if (!ok) fails++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch(`http://127.0.0.1:${WS_PORT}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((res) => { ws.onopen = res; });
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise((res) => {
  const id = ++seq; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expression) => {
  const r = await send("Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  return r.result?.result?.value;
};
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent",
      { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
};
const snap = () => ev("JSON.stringify({start: state.gridStart, sel: state.gridSel, cells: document.querySelectorAll('#grid .gcell').length, on: document.getElementById('grid').classList.contains('on')})");

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride",
  { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: VIEWER });
await sleep(2500);

const total = await ev("state.total");
if (total <= 80) {
  console.log(`SKIP  this folder has ${total} images, the overview fits in one block.`);
  console.log("      Point this probe at a folder of 100+ images (python3 scripts/mktest.py --many).");
  ws.close();
  process.exit(0);
}
check("the folder spans several grid blocks", total > 80, total);

// The overview is a key away and its thumbnails are warmed while the pictures are still on
// screen — opening it used to be the first time those 40 requests were made.
const warmBeforeG = await (async () => {
  for (let i = 0; i < 25; i++) {          // wait up to ~3 s for the background warm
    const n = await ev("Array.from(thumbWarmed).filter((i) => i < 40).length");
    if (n >= 30) return n;
    await sleep(120);
  }
  return await ev("Array.from(thumbWarmed).filter((i) => i < 40).length");
})();
check("the overview's first block is warmed before g is pressed", warmBeforeG >= 30, warmBeforeG);

await key("g", "KeyG", 71);
await sleep(700);
const first = JSON.parse(await snap());
check("the first block starts at 0 and holds 40", first.start === 0 && first.cells === 40,
      JSON.stringify(first));
const warmAfterG = await ev("Array.from(thumbWarmed).filter((i) => i < 40).length");
check("opening the overview does not request the block on screen again",
      warmAfterG === warmBeforeG, `${warmBeforeG} -> ${warmAfterG}`);

// The next screenful is warmed in the background, after the visible one has had its turn.
await sleep(2500);
const warmedAhead = await ev("Array.from(thumbWarmed).filter((i) => i >= 40).length");
check("the next block is warmed in the background", warmedAhead >= 10, warmedAhead);

for (let i = 0; i < 39; i++) await key("ArrowRight", "ArrowRight", 39);
await sleep(300);
const last = JSON.parse(await snap());
check("walking right stays inside the block", last.start === 0 && last.sel === 39,
      JSON.stringify(last));

await key("ArrowRight", "ArrowRight", 39);       // crosses the boundary
await sleep(500);
const crossed = JSON.parse(await snap());
check("one step past it moves to the next block", crossed.start === 40 && crossed.sel === 40,
      JSON.stringify(crossed));
check("the drawn cells follow the block", crossed.cells === 40, JSON.stringify(crossed));
// Having left the first block, it becomes a neighbour and gets warmed; coming back would
// make it visible again and cancel that (which is why this is checked before the step back).
await sleep(2500);
const warmedBehind = await ev("Array.from(thumbWarmed).filter((i) => i < 40).length");
check("the block behind you is warmed once you leave it", warmedBehind >= 10, warmedBehind);

await key("ArrowLeft", "ArrowLeft", 37);         // back over the boundary
await sleep(500);
const back = JSON.parse(await snap());
check("coming back re-opens the previous block", back.start === 0 && back.sel === 39,
      JSON.stringify(back));

await key("ArrowDown", "ArrowDown", 40);         // a row down, still inside
await sleep(300);
const down = JSON.parse(await snap());
check("down moves a row, not a page", down.sel === 39 + 8, JSON.stringify(down));

const beforeClick = JSON.parse(await snap());
const clickedIndex = beforeClick.start;      // the click lands on the block's first cell
await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 20, y: 20, button: "left", clickCount: 1 });
await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 20, y: 20, button: "left", clickCount: 1 });
await sleep(1500);
const clicked = JSON.parse(await snap());
check("clicking a cell jumps and closes the grid", clicked.on === false, JSON.stringify(clicked));
check("and lands on that cell",
      (await ev("state.pages[state.page] && state.pages[state.page].start")) === clickedIndex,
      `${await ev("state.pages[state.page] && state.pages[state.page].start")} vs ${clickedIndex}`);

// A jump re-anchors the page somewhere else, and that page's overview block is warmed while
// the pictures are on screen; nothing is fetched by opening the grid there.
await ev(`jumpTo(${Math.max(80, total - 100)})`);
await sleep(600);
const deepStart = await ev("state.pages[state.page] ? state.pages[state.page].start : 0");
const deepBlock = Math.floor(deepStart / 40) * 40;
let deepWarm = 0;
for (let i = 0; i < 25 && deepWarm < 30; i++) {
  await sleep(120);
  deepWarm = await ev(`Array.from(thumbWarmed).filter((i) => i >= ${deepBlock} && i < ${deepBlock + 40}).length`);
}
check("the block at a newly landed page is warmed too", deepWarm >= 30,
      `block ${deepBlock}, warmed ${deepWarm}`);

// Closing an overlay with Esc must park the pointer again: the overlay woke it, cursorRest
// refuses to hide while it is up, and Esc no longer wakes anything itself.
const park = async (label) => {
  const spot = await ev(`(() => {
    const c = document.querySelector('.cell img');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x, y: spot.y });
  await sleep(2400);
  const hidden = await ev("document.documentElement.classList.contains('nocursor')");
  check(`the pointer parks over a picture (${label})`, hidden === true, hidden);
};
const pointerHidden = () => ev("document.documentElement.classList.contains('nocursor')");

await park("before the overview");
await key("g", "KeyG", 71);
await sleep(500);
check("the overview brings the pointer back", (await pointerHidden()) === false);
await key("Escape", "Escape", 27);
await sleep(2400);
check("Esc closes the overview and the pointer parks again",
      (await ev("state.grid")) === false && (await pointerHidden()) === true,
      await pointerHidden());

await key("?", "Slash", 191);
await sleep(500);
check("the key sheet brings the pointer back", (await pointerHidden()) === false);
await key("Escape", "Escape", 27);
await sleep(2400);
check("Esc closes the key sheet and the pointer parks again",
      (await ev("state.help")) === false && (await pointerHidden()) === true,
      await pointerHidden());

console.log("");
console.log(fails ? `${fails} FAILED` : "GRID BLOCK PROBE PASSED");
ws.close();
process.exit(fails ? 1 : 0);
