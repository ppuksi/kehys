#!/usr/bin/env node
/**
 * Measure how fast the viewer becomes usable: time from navigation to the first
 * painted page, and time until the whole folder's dimensions are known
 * (i.e. the background preparation is done).
 *   node probe_speed.js <debug-port> <viewer-url> [label]
 */
const PORT = process.argv[2] || "9333";
const URL = process.argv[3];
const LABEL = process.argv[4] || "run";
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
  if (r.exceptionDetails) return undefined;
  return r.result.value;
};

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

const t0 = Date.now();
await send("Page.navigate", { url: URL });

let firstReady = null, dimsDone = null, snapshot = null;
for (let i = 0; i < 1200; i++) {           // up to 60 s
  const s = await evaluate(`(() => {
    if (typeof state === "undefined" || !state.total) return null;
    const img = document.querySelector('.cell img');
    return { total: state.total, known: state.hi - state.lo, lo: state.lo, hi: state.hi,
             cells: document.querySelectorAll('.cell').length,
             painted: !!(img && img.complete && img.naturalWidth > 0),
             page: state.page + 1, pages: state.pages.length };
  })()`);
  if (s) {
    if (!firstReady && s.painted && s.cells > 0) firstReady = Date.now() - t0;
    if (s.hi >= s.total) { dimsDone = Date.now() - t0; snapshot = s; break; }
    snapshot = s;
  }
  await sleep(50);
}
console.log(`${LABEL}: first painted page ${firstReady ?? ">"}ms   ` +
            `all dims known ${dimsDone ?? "not within 60s"}ms   ` +
            `files=${snapshot ? snapshot.total : "?"} pages=${snapshot ? snapshot.pages : "?"} ` +
            `page=${snapshot ? snapshot.page : "?"} window=[${snapshot ? snapshot.lo : "?"},${snapshot ? snapshot.hi : "?"})`);
ws.close();
process.exit(0);
