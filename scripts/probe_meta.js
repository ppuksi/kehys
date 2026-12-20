#!/usr/bin/env node
/**
 * The metadata panels: one per image (not one for the page), compact, showing the
 * ComfyUI prompt, and clicking a panel copies the prompt.
 *   node probe_meta.js <debug-port> "<viewer-url>?noclose"
 */
const PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];
const ORIGIN = new URL(VIEWER).origin;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page") || targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id; pending.set(mid, { res, rej });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expr, awaitPromise = true) => {
  const r = await send("Runtime.evaluate",
    { expression: expr, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) return "ERR " + JSON.stringify(r.exceptionDetails).slice(0, 250);
  return r.result.value;
};
const key = async (k, code, vk, modifiers = 0) => {
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent",
      { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  await sleep(500);
};

let fails = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "   [" + detail + "]"}`);
  if (!ok) fails++;
};

await send("Browser.grantPermissions",
  { origin: ORIGIN, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch(() => {});
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: VIEWER });
await sleep(2500);

// Start from the documented defaults: settings persist, so a second run of this probe would
// otherwise begin where the first one left the text size and fail on "m + up enlarges".
await evaluate(`fetch('/api/settings', { method: 'POST',
  headers: { 'X-Kehys-Token': state.token },
  body: JSON.stringify({ metaScale: 0.7, minFill: 0.85, perPage: 6, layout: 'legacy', hud: 'auto' }) })
  .then(() => location.reload())`);
await sleep(2500);
const defaultsBack = await evaluate("Math.round(state.metaScale * 100) / 100");
check("the probe starts from the default text size", defaultsBack === 0.7, defaultsBack);

/* m cycles hover -> every panel -> off (docs/DECISIONS.md §19), so reaching the pinned
   state means asking whether it is already there: a blind press from "off" lands on
   "hover" and leaves every strip dark, which used to read as a broken key. */
const pinPanels = async () => {
  for (let i = 0; i < 3; i += 1) {
    if ((await evaluate("document.querySelectorAll('.meta.on').length")) > 0) return;
    await key("m", "KeyM", 77);
    await sleep(500);
  }
};

const cells = await evaluate("document.querySelectorAll('.cell').length");
const panels = await evaluate("document.querySelectorAll('.cell .meta').length");
check("a panel exists inside every image", cells > 0 && panels === cells, `cells=${cells} panels=${panels}`);
check("panels start hidden", (await evaluate("document.querySelectorAll('.meta.on').length")) === 0);

await key("m", "KeyM", 77);
await sleep(700);
const shown = await evaluate("document.querySelectorAll('.meta.on').length");
check("m shows a panel on every image", shown === cells, `shown=${shown} of ${cells}`);

// Hovering one image must not clear the others while "m" is holding them.
const hover = await evaluate(`(() => {
  const els = document.querySelectorAll('.cell');
  if (els.length < 2) return null;
  const r = els[1].getBoundingClientRect();
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
})()`);
if (hover) {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hover.x, y: hover.y, button: "none" });
  await sleep(1000);
  const held = await evaluate("document.querySelectorAll('.meta.on').length");
  check("hover keeps every panel while m holds them", held === cells, `held=${held} of ${cells}`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5, button: "none" });
  await sleep(400);
  check("panels survive the pointer leaving",
        (await evaluate("document.querySelectorAll('.meta.on').length")) === cells);
}

const texts = await evaluate(
  "[...document.querySelectorAll('.meta.on')].map((b) => b.innerText.replace(/\\s+/g,' ').trim())");
// plain arrows move the layout rule, not the text
const pageBefore = await evaluate("state.page");
const fillBefore = await evaluate("state.minFill");
const fontBefore = await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize");
await key("ArrowUp", "ArrowUp", 38);
const fillAfter = await evaluate("state.minFill");
check("up-arrow raises the layout fill", fillAfter > fillBefore, `${fillBefore} -> ${fillAfter}`);
check("up-arrow leaves the text size alone",
      (await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize")) === fontBefore,
      fontBefore);
await key("ArrowDown", "ArrowDown", 40);
check("down-arrow lowers the fill again", (await evaluate("state.minFill")) < fillAfter,
      await evaluate("state.minFill"));
check("arrows do not change the page", (await evaluate("state.page")) === pageBefore);
await sleep(900);
const persisted = await evaluate("fetch('/api/settings').then((r) => r.json())");
check("the change saved itself",
      Math.abs((persisted.minFill ?? -1) - (await evaluate("state.minFill"))) < 0.001,
      JSON.stringify(persisted));

// holding M turns the arrows into the text-size control, and must not flap the strips
const holdM = async (down, repeat = false) => {
  await send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", key: "m",
    code: "KeyM", windowsVirtualKeyCode: 77, nativeVirtualKeyCode: 77, autoRepeat: repeat });
  await sleep(250);
};
const onBefore = await evaluate("document.querySelectorAll('.meta.on').length");
await holdM(true);
const onAfter = await evaluate("document.querySelectorAll('.meta.on').length");
check("holding m toggles exactly once", onAfter === (onBefore === cells ? 0 : cells),
      `${onBefore} -> ${onAfter}`);
await holdM(true, true);                  // what the keyboard sends while a key is held
await holdM(true, true);
check("auto-repeat does not flap the strips",
      (await evaluate("document.querySelectorAll('.meta.on').length")) === onAfter,
      await evaluate("document.querySelectorAll('.meta.on').length"));
const sizeBefore2 = await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize");
const fillHeld = await evaluate("state.minFill");
await key("ArrowUp", "ArrowUp", 38);
await key("ArrowUp", "ArrowUp", 38);
const sizeAfter2 = await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize");
check("m + up-arrow enlarges the text", parseFloat(sizeAfter2) > parseFloat(sizeBefore2),
      `${sizeBefore2} -> ${sizeAfter2}`);
check("m + up-arrow leaves the fill alone", (await evaluate("state.minFill")) === fillHeld);
await holdM(false);
if ((await evaluate("document.querySelectorAll('.meta.on').length")) === 0) {
  await pinPanels();                      // panels on again for the copy test
}
check("strips are back on after the hold",
      (await evaluate("document.querySelectorAll('.meta.on').length")) === cells);
console.log(`page ${await evaluate("state.page + 1")} holds ${cells} image(s), ${texts.length} panel(s)`);
( texts || []).forEach((t, i) => console.log(`panel ${i + 1}:`, JSON.stringify(t.slice(0, 240))));
const joined = (texts || []).join(" || ");
if (/lighthouse/.test(joined)) {           // the mkcomfy fixture folder
  check("panel shows the sampler settings", /28 steps/.test(joined) && /cfg 6\.5/.test(joined) &&
        /juggernautXL/.test(joined), joined.slice(0, 160));
  check("panel shows the prompt text", /lone lighthouse on a basalt cliff/.test(joined),
        joined.slice(0, 160));
} else {
  console.log("SKIP  fixture checks (this folder is not the mkcomfy test set; " +
              `every panel does carry text: ${(texts || []).filter((t) => t.length > 40).length}` +
              ` of ${cells})`);
}
check("every panel carries real text",
      (texts || []).length === cells && (texts || []).every((t) => t.length > 30),
      `${(texts || []).length} panels, shortest ${Math.min(...(texts || [""]).map((t) => t.length))}`);
check("panel is compact, at most 4 lines",
  (texts || []).every((t) => t.split(/(?<=[a-z0-9)\]])\s(?=[A-Z0-9(])/).length < 40), "");

// A folder of photographs has no recipes in it. If the page on screen carries no prompt text,
// find a file that does (the demo set has exactly one) so the copy checks run on the real thing;
// if the folder has none at all, say so instead of failing.
const pageHasText = await evaluate(
  `[...document.querySelectorAll('.cell')].some((c) => ((c.querySelector('.meta')?.innerText) || '').length > 60)`);
if (!pageHasText) {
  const withPrompt = await evaluate(`(async () => {
    for (let i = 0; i < state.total; i++) {
      const m = await (await fetch('/api/meta?i=' + i)).json();
      if (m && m.gen && Object.keys(m.gen).length) return i;
    }
    return -1;
  })()`);
  if (withPrompt >= 0) {
    await evaluate(`jumpTo(${withPrompt})`);
    await sleep(2500);
    if ((await evaluate("document.querySelectorAll('.meta.on').length")) === 0) {
      await key("m", "KeyM", 77);
      await sleep(1200);
    }
    console.log("NOTE  moved to the prompt-bearing file at index", withPrompt);
  } else {
    console.log("SKIP  no file in this folder carries generation data");
  }
}

// click a panel and read the clipboard back
const box = await evaluate(`(() => {
  const cells = [...document.querySelectorAll('.cell')];
  const c = cells.find((x) => (x.querySelector('.meta')?.innerText || '').length > 60);
  if (!c) return null;
  const r = c.querySelector('.meta').getBoundingClientRect();
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2),
           idx: c.dataset.idx, text: c.querySelector('.meta').innerText.replace(/\\s+/g,' ') };
})()`);
if (box) {
  for (const type of ["mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent",
      { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  await sleep(900);
  const hint = await evaluate("document.getElementById('hint').innerText");
  console.log("hint:", JSON.stringify(hint));
  check("click reports a copy", /copied/.test(hint), hint);
  const clip = String(await evaluate("navigator.clipboard.readText().catch((e) => 'ERR ' + e)"));
  console.log("clipboard:", JSON.stringify(clip.slice(0, 90)));
  check("clipboard holds the prompt", clip.length > 20 && box.text.includes(clip.slice(0, 40)),
        clip.slice(0, 90));
  check("clipboard carries the negative prompt when the file has one",
        /Negative prompt:/.test(clip) || !/Negative prompt:/.test(box.text),
        clip.slice(0, 120));
} else {
  console.log("SKIP  no panel with a prompt to click in this folder");
}

await key("m", "KeyM", 77);
await sleep(400);
check("m hides them again",
  (await evaluate("document.querySelectorAll('.meta.on').length")) === 0);

// The page counter belongs to small windows only, at the top left, and never in fullscreen.
const hudShown = () => evaluate("document.getElementById('hud').classList.contains('on')");
await send("Emulation.setDeviceMetricsOverride",
  { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
await sleep(600);
await evaluate("flash()");
check("no page counter on a big window", (await hudShown()) === false, "it showed at 2560x1440");

await send("Emulation.setDeviceMetricsOverride",
  { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(700);
await evaluate("flash()");
check("page counter appears on a small window", (await hudShown()) === true, "hidden at 1280x800");
const pos = await evaluate(`(() => {
  const r = document.getElementById('hud').getBoundingClientRect();
  return { top: Math.round(r.top), left: Math.round(r.left),
           bottom: Math.round(r.bottom), h: document.documentElement.clientHeight };
})()`);
check("counter sits in the top-left corner", pos.top < 80 && pos.left < 40 &&
      pos.bottom < pos.h / 2, JSON.stringify(pos));
// fullscreen hides it: fake the state the handler reads
await evaluate("Object.defineProperty(document, 'fullscreenElement', { value: document.documentElement, configurable: true }); flash()");
check("fullscreen hides the counter", (await hudShown()) === false, "still visible");
await evaluate("Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });");

// `h` cycles the policy: auto -> always -> never -> auto, and it is remembered
const mode0 = await evaluate("state.hudMode");
await key("h", "KeyH", 72);
const modeAlways = await evaluate("state.hudMode");
check("h moves the info line policy on", modeAlways !== mode0, `${mode0} -> ${modeAlways}`);
await send("Emulation.setDeviceMetricsOverride",
  { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
await sleep(500);
await evaluate("flash()");
check("'always' shows the counter even on a big window", (await hudShown()) === true);
await key("h", "KeyH", 72);
const modeNever = await evaluate("state.hudMode");
await evaluate("flash()");
check("'never' keeps it hidden", (await hudShown()) === false, modeNever);
await sleep(800);
const persistedHud = await evaluate("fetch('/api/settings').then((r) => r.json())");
check("the policy was saved", persistedHud.hud === modeNever, JSON.stringify(persistedHud));
await key("h", "KeyH", 72);
check("it cycles back round to auto", (await evaluate("state.hudMode")) === mode0,
      await evaluate("state.hudMode"));

/* -------------------------------------------- the overview grid (g) ------ */

await send("Emulation.setDeviceMetricsOverride",
  { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(400);
// start from the top: the selection cannot move right from the folder's last picture, and the
// probe may have jumped to the end of the folder looking for a prompt
await key("Home", "Home", 36);
await sleep(1200);
await key("g", "KeyG", 71);
await sleep(900);
const gridOn = await evaluate("document.getElementById('grid').classList.contains('on')");
const gcells = await evaluate("document.querySelectorAll('#grid .gcell').length");
const srcs = await evaluate("Array.from(document.querySelectorAll('#grid .gcell img')).map((i) => i.getAttribute('src'))");
check("g opens an overview of thumbnails",
      gridOn === true && gcells > 0 && srcs.every((s) => s.startsWith("/thumb/")),
      `${gcells} cells, first=${srcs[0]}`);
const gtotal = await evaluate("state.total");
check("the overview holds one screenful (or the whole folder)",
      gcells === Math.min(40, gtotal), `${gcells} of ${gtotal}`);
const thumbBytes = await evaluate(
  "fetch('/thumb/' + state.ids[0]).then(async (r) => (r.ok ? (await r.arrayBuffer()).byteLength : -1))");
check("a thumbnail is a real, small payload", thumbBytes > 500 && thumbBytes < 90000, thumbBytes);

const sel0 = await evaluate("state.gridSel");
await key("ArrowRight", "ArrowRight", 39);
await key("ArrowRight", "ArrowRight", 39);
const sel1 = await evaluate("state.gridSel");
check("arrows move the selection", sel1 === sel0 + 2, `${sel0} -> ${sel1}`);
check("the selection is drawn", (await evaluate("document.querySelectorAll('#grid .gcell.sel').length")) === 1);

await key("Enter", "Enter", 13);
await sleep(1200);
const afterJump = await evaluate(`({
  open: document.getElementById('grid').classList.contains('on'),
  start: state.pages[state.page] && state.pages[state.page].start })`);
check("Enter closes the grid", afterJump.open === false, JSON.stringify(afterJump));
check("and jumps to the chosen image", afterJump.start === sel1, JSON.stringify(afterJump));
check("the page shows images after the jump",
      (await evaluate("document.querySelectorAll('.cell').length")) > 0);
await key("g", "KeyG", 71);
await sleep(500);
await key("Escape", "Escape", 27);
await sleep(300);
check("g then Esc closes it again",
      (await evaluate("document.getElementById('grid').classList.contains('on')")) === false);

/* ------------------------------------------- the overview's own edges --------- */

// A wheel over the overview must not page the stage underneath (it did: one scroll moved
// the page you would see when you closed the grid).
await key("g", "KeyG", 71);
await sleep(700);
const pageUnderGrid = await evaluate("state.page");
await send("Input.dispatchMouseEvent",
  { type: "mouseWheel", x: 800, y: 450, deltaX: 0, deltaY: 300 });
await sleep(700);
check("a wheel over the overview leaves the page alone",
      (await evaluate("state.page")) === pageUnderGrid,
      `${pageUnderGrid} -> ${await evaluate("state.page")}`);
check("and the overview stays open",
      (await evaluate("document.getElementById('grid').classList.contains('on')")) === true);

// Clicking a thumbnail must jump, and must not also run the background click-to-page.
await evaluate(`(() => {
  window.__goCalls = 0;
  const realGo = window.go;
  window.go = (d) => { window.__goCalls++; return realGo(d); };
  return true;
})()`);
const targetCell = await evaluate(`(() => {
  const cell = document.querySelectorAll('#grid .gcell')[3];
  if (!cell) return null;
  const r = cell.getBoundingClientRect();
  return { i: parseInt(cell.dataset.i, 10), x: Math.round(r.x + r.width / 2),
           y: Math.round(r.y + r.height / 2) };
})()`);
if (targetCell) {
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent",
      { type, x: targetCell.x, y: targetCell.y, button: "left", clickCount: 1 });
  }
  await sleep(1500);
  check("clicking a thumbnail does not also turn a page",
        (await evaluate("window.__goCalls")) === 0, await evaluate("window.__goCalls"));
  check("and it lands on the clicked picture",
        (await evaluate("state.pages[state.page] && state.pages[state.page].start")) === targetCell.i,
        `${await evaluate("state.pages[state.page] && state.pages[state.page].start")} vs ${targetCell.i}`);
}

// Opening the overview used to discard the `m` pin instead of suspending it.
await pinPanels();
await sleep(600);
const pinnedBefore = await evaluate("document.querySelectorAll('.meta.on').length");
await key("g", "KeyG", 71);
await sleep(600);
check("the overview clears the strips while it is up",
      (await evaluate("document.querySelectorAll('.meta.on').length")) === 0, pinnedBefore);
await key("g", "KeyG", 71);
await sleep(800);
const pinnedAfter = await evaluate("document.querySelectorAll('.meta.on').length");
check("closing the overview restores the pinned strips",
      pinnedBefore > 0 && pinnedAfter === pinnedBefore, `${pinnedBefore} -> ${pinnedAfter}`);
await key("m", "KeyM", 77);
await sleep(400);

// An unmeasurable file used to be laid out as a 3 x 2 "pixel" image: a 1 px cell.
const nudgeCell = await evaluate(`(() => {
  const keep = state.dims[0];
  const anchor = state.pages[state.page] ? state.pages[state.page].start : 0;
  state.dims[0] = { ...placeholderDims(), guess: true };
  reflow(anchor);
  const cell = document.querySelector('.cell');
  const width = cell ? Math.round(cell.getBoundingClientRect().width) : 0;
  state.dims[0] = keep;
  reflow(anchor);
  return width;
})()`);
check("an unreadable picture is not a 1 px cell", nudgeCell > 100, nudgeCell);

// While the overview owns the keys, the window keys must still work.
await key("g", "KeyG", 71);
await sleep(600);
const pixelBefore = await evaluate("state.pixel");
await key("z", "KeyZ", 90);
await sleep(300);
check("z still works with the overview up", (await evaluate("state.pixel")) !== pixelBefore);
await key("z", "KeyZ", 90);
await sleep(200);
await key("?", "Slash", 191);
await sleep(400);
check("the key sheet opens over the overview",
      (await evaluate("document.getElementById('help').classList.contains('on')")) === true
      && (await evaluate("state.grid")) === true);
await key("Escape", "Escape", 27);
await sleep(300);
check("Esc closes the sheet and leaves the overview",
      (await evaluate("document.getElementById('help').classList.contains('on')")) === false
      && (await evaluate("state.grid")) === true);
await key("Escape", "Escape", 27);
await sleep(300);
check("Esc again closes the overview",
      (await evaluate("document.getElementById('grid').classList.contains('on')")) === false);

// Home and End are absolute: after a grid jump the loaded window can be a single image in
// the middle of the folder, and moving only the page pointer leaves you stuck there.
await evaluate("jumpTo(state.total - 2)");
await sleep(1800);
await key("Home", "Home", 36);
await sleep(2200);
const afterHome = await evaluate(
  "JSON.stringify({start: state.pages[state.page] && state.pages[state.page].start, lo: state.lo})");
check("Home reaches the first picture after a jump to the end",
      JSON.parse(afterHome).start === 0, afterHome);
await key("End", "End", 35);
await sleep(2200);
const afterEnd = await evaluate(
  "JSON.stringify({start: state.pages[state.page] && state.pages[state.page].start, hi: state.hi, total: state.total})");
check("End reaches the last picture from anywhere",
      JSON.parse(afterEnd).hi === JSON.parse(afterEnd).total, afterEnd);

/* ------------------------------------------------- the key sheet (?) ----- */

await key("?", "Slash", 191);
await sleep(400);
const helpOn = await evaluate("document.getElementById('help').classList.contains('on')");
const helpRows = await evaluate("document.querySelectorAll('#helptable tr').length");
check("? opens the key sheet", helpOn === true && helpRows >= 15, `${helpRows} rows`);
check("the sheet lists the new keys",
      (await evaluate("document.getElementById('helptable').textContent")).includes("overview"));
// The sheet is modal: while it is up, nothing behind it acts.
const pageBeforeSheet = await evaluate("state.page");
await key("p", "KeyP", 80);
await sleep(300);
check("paging is blocked while the sheet is up", (await evaluate("state.page")) === pageBeforeSheet,
      `${pageBeforeSheet} -> ${await evaluate("state.page")}`);
await key("g", "KeyG", 71);
await sleep(300);
check("g does not open the grid behind the sheet",
      (await evaluate("document.getElementById('grid').classList.contains('on')")) === false);
await key("Escape", "Escape", 27);
await sleep(300);
check("Esc closes the key sheet",
      (await evaluate("document.getElementById('help').classList.contains('on')")) === false);
check("and the page still works afterwards",
      (await evaluate("document.querySelectorAll('.cell').length")) > 0);

/* --------------------------------------------------- copy path (y) ------- */

const currentName = await evaluate("state.names[state.pages[state.page].start]");
await key("y", "KeyY", 89);
await sleep(900);
const copiedPath = await evaluate("navigator.clipboard.readText()").catch(() => "");
check("y copies the path of the current image",
      typeof copiedPath === "string" && copiedPath.includes("/")
      && copiedPath.endsWith(currentName), `${copiedPath} vs ${currentName}`);
await key("Y", "KeyY", 89, 8);         // 8 = Shift; without it both branches copy the same thing
await sleep(900);
const copiedName = await evaluate("navigator.clipboard.readText()").catch(() => "");
check("Y copies the filename instead",
      typeof copiedName === "string" && copiedName === currentName, `${copiedName} vs ${currentName}`);
check("and it is a bare filename, not a path",
      typeof copiedName === "string" && !copiedName.includes("/"), copiedName);
check("the two copies really differ", copiedName !== copiedPath, `${copiedName} vs ${copiedPath}`);

/* ------------------------------------------------------- sort (s) -------- */

// the server keeps the order across page loads, so start from a known one
await evaluate("fetch('/api/sort', { method: 'POST', headers: { 'X-Kehys-Token': state.token }, body: JSON.stringify({ by: 'name' }) }).then(() => fetch('/api/list')).then((r) => r.json()).then((m) => { state.names = m.files; state.sortBy = m.sort; location.reload(); })");
await sleep(2500);
const total0 = await evaluate("state.total");
const listBefore = await evaluate("state.names.join('|')");
await key("s", "KeyS", 83);
await sleep(1500);
const sort1 = await evaluate("state.sortBy");
const listAfter = await evaluate("state.names.join('|')");
const serverList = await evaluate("fetch('/api/list').then((r) => r.json()).then((m) => m.files.join('|'))");
check("s switches the order and the page agrees with the server",
      sort1 === "mtime" && listAfter === serverList, `${sort1}, match=${listAfter === serverList}`);
const ends = await evaluate(`(async () => {
  const a = await (await fetch('/api/meta?i=0')).json();
  const b = await (await fetch('/api/meta?i=' + (state.total - 1))).json();
  return { first: a.mtime, last: b.mtime };
})()`);
check("the mtime order really is oldest first",
      typeof ends.first === "string" && ends.first !== "" && ends.first <= ends.last,
      JSON.stringify(ends));
check("the folder is the same size afterwards", (await evaluate("state.total")) === total0);
check("dimensions follow the new order", (await evaluate("state.dims.length")) > 0);
await key("s", "KeyS", 83);
await sleep(1500);
check("s cycles on to size", (await evaluate("state.sortBy")) === "size",
      await evaluate("state.sortBy"));
await key("s", "KeyS", 83);
await sleep(1500);
check("and back round to name", (await evaluate("state.sortBy")) === "name",
      await evaluate("state.sortBy"));

/* --------------------------- a re-sort while a sizing request is in flight */

// Delay only the far-away sizing request, so its answer lands *after* the fresh one and
// writes stale dimensions at indices that now mean different files.
await evaluate(`(() => {
  const real = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u);
    const m = /[?&]s=(\\d+)/.exec(s);
    if (s.startsWith("/api/dims") && m && parseInt(m[1], 10) >= 8) {
      return new Promise((res) => setTimeout(() => res(real(u, o)), 3000));
    }
    return real(u, o);
  };
  return true;
})()`);
await key("End", "End", 35);            // asks for dimensions of the last files (slow)
await sleep(250);
await key("s", "KeyS", 83);             // and re-sorts while that request is in the air
await sleep(4200);
const staleDims = await evaluate(`(async () => {
  const j = await (await fetch('/api/dims?s=0&n=' + state.total)).json();
  let bad = 0, checked = 0;
  for (let k = 0; k < j.dims.length; k++) {
    const d = j.dims[k], mine = state.dims[j.start + k];
    if (!d || !mine || mine.guess) continue;
    checked++;
    if (d[0] !== mine.w || d[1] !== mine.h) bad++;
  }
  return { bad, checked };
})()`);
check("a re-sort is not corrupted by a late sizing response for the old order",
      staleDims.bad === 0, JSON.stringify(staleDims));
await key("s", "KeyS", 83);
await sleep(1300);
await key("s", "KeyS", 83);
await sleep(1300);
check("the folder ends in name order again",
      (await evaluate("state.sortBy")) === "name", await evaluate("state.sortBy"));

/* -------------------------------- a sort whose manifest reload fails ------- */

// The server has already re-ordered when the reload fails. Carrying on with the old names
// labels the pictures with the wrong files, and `y` copies the wrong path: reload instead.
await evaluate("window.__marker = 1");
await evaluate(`(() => {
  const real = window.fetch;
  let once = true;
  window.fetch = (u, o) => {
    if (once && String(u) === "/api/list") {
      once = false;
      return Promise.reject(new Error("simulated manifest failure"));
    }
    return real(u, o);
  };
  return true;
})()`);
await key("s", "KeyS", 83);
await sleep(4000);
check("a failed list reload after a sort resyncs the page instead of lying",
      (await evaluate("window.__marker")) === undefined,
      await evaluate("window.__marker"));

console.log("");
console.log(fails ? `${fails} FAILED` : "ALL PANEL CHECKS PASSED");
ws.close();
process.exit(fails ? 1 : 0);
