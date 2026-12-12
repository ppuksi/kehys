#!/usr/bin/env node
/**
 * Metadata panel check: 'm' pins it, hovering a cell shows that image's metadata,
 * and the box must contain real values (pixels, bytes, EXIF when present).
 *   node probe_meta.js <debug-port> "<viewer-url>?noclose" <out-prefix>
 */
import fs from "fs";
const PORT = process.argv[2] || "9333";
const URL = process.argv[3];
const OUT = process.argv[4] || "./meta";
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
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return "ERR " + JSON.stringify(r.exceptionDetails).slice(0, 200);
  return r.result.value;
};
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(250);
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(`${OUT}_${name}.png`, Buffer.from(r.data, "base64"));
  return `${OUT}_${name}.png`;
};

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL });
await sleep(2000);

console.log("visible:", await evaluate("document.getElementById('meta').classList.contains('on')"));
await key("m", "KeyM", 77);
await sleep(600);
console.log("after 'm':", await evaluate("document.getElementById('meta').classList.contains('on')"));
console.log("box text:", JSON.stringify(await evaluate(
  "document.getElementById('meta').innerText.replace(/\\s+/g,' ').slice(0,400)")));
console.log("shot:", await shot("pinned"));

// hover the second cell and wait past the 650 ms delay
const cell = await evaluate(`(() => {
  const els = document.querySelectorAll('.cell');
  if (els.length < 2) return null;
  const r = els[1].getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2),
           name: state.names[parseInt(els[1].dataset.idx, 10)] };
})()`);
if (cell) {
  await key("m", "KeyM", 77);                 // unpin first, so hover is what shows it
  await sleep(300);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cell.x, y: cell.y, button: "none" });
  await sleep(900);
  console.log("hover target:", cell.name);
  console.log("after hover:", await evaluate("document.getElementById('meta').classList.contains('on')"));
  console.log("box text:", JSON.stringify(await evaluate(
    "document.getElementById('meta').innerText.replace(/\\s+/g,' ').slice(0,300)")));
  console.log("shot:", await shot("hover"));
}
ws.close();
process.exit(0);
