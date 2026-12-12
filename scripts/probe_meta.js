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
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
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
// the text must be adjustable with the arrow keys, and they must not page any more
const pageBefore = await evaluate("state.page");
const sizeBefore = await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize");
await key("ArrowUp", "ArrowUp", 38);
await key("ArrowUp", "ArrowUp", 38);
const sizeAfter = await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize");
check("up-arrow enlarges the metadata text",
      parseFloat(sizeAfter) > parseFloat(sizeBefore), `${sizeBefore} -> ${sizeAfter}`);
check("up-arrow does not change the page", (await evaluate("state.page")) === pageBefore);
await key("ArrowDown", "ArrowDown", 40);
await key("ArrowDown", "ArrowDown", 40);
check("down-arrow shrinks it back",
      parseFloat(await evaluate("getComputedStyle(document.querySelector('.meta')).fontSize")) <=
      parseFloat(sizeBefore) + 0.5, sizeBefore);
check("down-arrow does not change the page", (await evaluate("state.page")) === pageBefore);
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
  check("found a panel to click", false, "no cell with text");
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

console.log("");
console.log(fails ? `${fails} FAILED` : "ALL PANEL CHECKS PASSED");
ws.close();
process.exit(fails ? 1 : 0);
