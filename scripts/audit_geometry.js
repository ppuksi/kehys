#!/usr/bin/env node
/**
 * Geometry audit: page through the whole folder and, for every page, read the
 * real layout out of the DOM -- how many images, what fraction of the screen is
 * used, whether every rendered cell keeps its source aspect ratio (i.e. nothing
 * is stretched or cropped), and whether anything overflows the viewport.
 * No human eyeballing needed.
 */
const PORT = process.argv[2] || "9333";
const URL = process.argv[3] || "http://127.0.0.1:8770/";
const MODE = process.argv[4] || "";       // legacy | auto | count (default: the saved one)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page") || targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id; pending.set(mid, { res, rej });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};
const press = async (key, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(260);
};

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL });
await sleep(1800);
if (MODE) {
  await evaluate(`(() => { state.layout = ${JSON.stringify(MODE)}; reflow(); })()`);
  await sleep(700);
  const got = await evaluate("state.layout");
  if (got !== MODE) { console.log(`could not select the layout rule: got ${got}`); process.exit(1); }
}

const audit = `(() => {
  const pg = state.pages[state.page];
  const imgs = [...document.querySelectorAll('.cell')].map((el, i) => {
    const r = el.getBoundingClientRect();
    const d = state.dims[pg.start + i] || {w: 1, h: 1};
    return { sw: d.w, sh: d.h, rw: Math.round(r.width), rh: Math.round(r.height),
             arErr: Math.abs((r.width / r.height) - (d.w / d.h)) / (d.w / d.h) };
  });
  // a page under the fill contract (legacy only) is legal only when no bigger page could clear it
  let missed = 0;
  if (state.layout === "legacy" && pg.lay.fill < state.minFill) {
    const all = knownItems();
    const base = pg.start - state.lo;
    for (let m = pg.n + 1; m <= Math.min(state.maxPer, all.length - base); m++) {
      for (const sp of candidateSplitsLegacy(m)) {
        const lay = layoutPageLegacy(all.slice(base, base + m),
                                     state.W, state.H, state.gap, sp);
        if (lay.fill >= state.minFill) missed++;
      }
    }
  }
  // the new solver justifies a row (or a column) to ONE size: ragged rows are a bug
  let ragged = 0;
  if (state.layout !== "legacy") {
    const cols = pg.lay.axis === "col";
    for (const line of [...document.querySelectorAll('#stage > div > div')]) {
      const ds = [...line.children].map((el) => {
        const r = el.getBoundingClientRect();
        return Math.round(cols ? r.width : r.height);
      });
      if (ds.length > 1 && Math.max(...ds) - Math.min(...ds) > 2) ragged++;
    }
  }
  return { page: state.page + 1, of: state.pages.length, n: pg.n,
           fill: Math.round(pg.lay.fill * 100), rows: pg.lay.splits.length, imgs, missed, ragged,
           axis: pg.lay.axis || "row",
           overflow: document.documentElement.scrollWidth > state.W + 1 ||
                     document.documentElement.scrollHeight > state.H + 1 };
})()`;

const total = await evaluate("state.total");
const pageCount = await evaluate("state.pages.length");
console.log(`files=${total} pages=${pageCount} viewport=1600x900 layout=${await evaluate("state.layout")}`);
const rows = [];
let worstAspect = 0, overflow = false, mismatch = 0, ragged = 0;
for (let p = 1; p <= pageCount; p++) {
  const a = await evaluate(audit);
  const shapes = a.imgs.map((i) => {
    const r = i.sw / i.sh;
    return r > 1.2 ? "wide" : r < 0.83 ? "tall" : "square";
  });
  for (const i of a.imgs) worstAspect = Math.max(worstAspect, i.arErr);
  if (a.overflow) overflow = true;
  if (a.missed) mismatch += a.missed;
  ragged += a.ragged;
  rows.push(`  p${String(a.page).padStart(2)} n=${a.n} ${a.axis} rows=${a.rows} fill=${String(a.fill).padStart(3)}%` +
            `${a.missed ? " MISSED" : ""}${a.ragged ? " RAGGED" : ""} ` +
            `[${shapes.join(",")}] ` + a.imgs.map((i) => `${i.rw}x${i.rh}`).join(" "));
  if (p < pageCount) await press("ArrowRight", "ArrowRight", 39);
}
console.log(rows.join("\n"));
console.log(`worst aspect error: ${(worstAspect * 100).toFixed(3)}%   viewport overflow: ${overflow}   ` +
            `pages that could have been fuller: ${mismatch}   ragged lines: ${ragged}`);
console.log((worstAspect < 0.01 && !overflow && mismatch === 0 && ragged === 0)
            ? "GEOMETRY AUDIT PASSED" : "GEOMETRY AUDIT FAILED");
ws.close();
process.exit(0);
