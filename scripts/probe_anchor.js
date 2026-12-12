#!/usr/bin/env node
/**
 * The anchor must survive plan changes: `[`/`]`/1-9 and window resizes re-pack the
 * folder, and the reader must stay on the picture they were looking at.
 *   node probe_anchor.js <debug-port> "<viewer-url>?noclose"
 */
const PORT = process.argv[2] || "9333";
const URL = process.argv[3];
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
  await sleep(350);
};
const snapshot = () => evaluate(`(() => {
  const pg = state.pages[state.page];
  if (!pg) return null;
  return { page: state.page, start: pg.start, n: pg.n, pages: state.pages.length,
           minFill: state.minFill, known: state.dims.filter(Boolean).length,
           first: state.names[pg.start] };
})()`);

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL });
await sleep(2500);

// walk to page 3
await key("ArrowRight", "ArrowRight", 39);
await key("ArrowRight", "ArrowRight", 39);
const before = await snapshot();
console.log("before      :", JSON.stringify(before));

// pressing "[" re-packs the whole folder at a lower fill
await key("[", "BracketLeft", 219);
await key("[", "BracketLeft", 219);
const after = await snapshot();
console.log("after   [   :", JSON.stringify(after));

const anchored = after.start <= before.start && before.start < after.start + after.n;
console.log(`anchor kept : ${anchored ? "PASS" : "FAIL"} (was on file ${before.start} ` +
            `"${before.first}", now page covers ${after.start}..${after.start + after.n - 1})`);
if (!anchored) console.log(`JUMP = ${after.start - before.start} files`);

// and a window resize must behave the same way
const mark = after.start;
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
await sleep(900);
const resized = await snapshot();
const resizeOk = resized.start <= mark && mark < resized.start + resized.n;
console.log("after resize:", JSON.stringify(resized));
console.log(`resize kept : ${resizeOk ? "PASS" : "FAIL"} (anchor ${mark}, page covers ` +
            `${resized.start}..${resized.start + resized.n - 1})`);
ws.close();
process.exit(anchored && resizeOk ? 0 : 1);
