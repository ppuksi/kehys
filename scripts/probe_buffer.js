#!/usr/bin/env node
/**
 * End / Home on a folder too big for the background sweep, and the buffer on both sides.
 *
 * The bug this pins: landing at the end of a list threw the loaded window away (dims, page
 * plan, epoch) and re-fetched 24 files, so hitting End restarted the sizing process and the
 * way back from the end landed on a "preparing the previous images…" empty view. The sweep
 * also only ever ran forward.
 *
 * Needs a folder bigger than SWEEP_MAX (4096) so the sweep genuinely stops short of the end:
 *   python3 scripts/mktest.py $TMPDIR/kehys-buf --many 4600
 *   node scripts/probe_buffer.js <debug-port> "<viewer-url>?noclose"
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = process.argv[2] || "9333";
const URL_ = process.argv[3];
if (!URL_) {
  console.log('usage: node probe_buffer.js <debug-port> "<viewer-url>?noclose"');
  process.exit(2);
}

let fails = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "   [" + detail + "]"}`);
  if (!ok) fails++;
};

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((res) => { ws.onopen = res; });
let seq = 0; const pending = new Map();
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
  if (r.result?.exceptionDetails) console.log("EXC", JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent",
      { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
};
const snap = async () => JSON.parse(await ev(`JSON.stringify({
  lo: state.lo, hi: state.hi, total: state.total, pages: state.pages.length,
  firstStart: state.pages.length ? state.pages[0].start : -1,
  page: state.page, start: state.pages[state.page] ? state.pages[state.page].start : -1,
  n: state.pages[state.page] ? state.pages[state.page].n : -1,
  known: state.dims.filter(Boolean).length,
  cells: document.querySelectorAll(".cell").length,
  hint: document.getElementById("hint").textContent })`));
const waitFor = async (fn, ms, step = 150) => {
  for (let t = 0; t < ms; t += step) {
    if (await fn()) return true;
    await sleep(step);
  }
  return fn();
};

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride",
  { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL_ });
await sleep(900);

const boot = await snap();
if (boot.total <= 4096) {
  console.log(`SKIP  this folder has ${boot.total} images; the sweep reaches the end below ` +
              `4097. Use python3 scripts/mktest.py DIR --many 4600.`);
  ws.close();
  process.exit(0);
}
await waitFor(async () => (await ev("state.hi")) > 400, 4000);
const partial = await snap();
check("the sweep stopped short of the end (fixture is bigger than the buffer)",
      partial.hi < partial.total && partial.hi > 400, JSON.stringify(partial));

const knownBefore = partial.known;

// ---------------------------------------------------------------- End ----
await key("End", "End", 35);
const landedEnd = await waitFor(async () => {
  const s = await snap();
  return s.hi === s.total && s.page === s.pages - 1;
}, 5000);
const endSnap = await snap();
check("End lands on the last page", landedEnd && endSnap.start + endSnap.n === endSnap.total,
      JSON.stringify(endSnap));
check("End keeps every dimension it had already measured", endSnap.known >= knownBefore,
      `${knownBefore} -> ${endSnap.known}`);
check("and the page plan still covers the whole loaded window",
      endSnap.pages > 1 && endSnap.firstStart === endSnap.lo, JSON.stringify(endSnap));

// The sweep used to run forward only, so the files behind the landing point were never
// fetched and stepping back hit the edge of what was known.
const filledBack = await waitFor(async () => (await ev("state.lo")) < endSnap.total - 100, 4000);
const backSnap = await snap();
check("the background sweep fills behind the end too", filledBack && backSnap.lo < endSnap.total - 100,
      `lo=${backSnap.lo} total=${backSnap.total}`);

// Stepping back from the end must be paid for already: a real page, no "preparing" hint.
// Snapshot right before the key: the background sweep may re-plan and re-number the pages
// while it fills, so an older page number means nothing.
const beforeStep = await snap();
await key("ArrowLeft", "ArrowLeft", 37);
await sleep(200);
const stepBack = await snap();
check("stepping back from the end turns the page at once",
      stepBack.start < beforeStep.start && stepBack.cells > 0, JSON.stringify(stepBack));
check("and never shows the preparing hint", !/preparing/.test(stepBack.hint), stepBack.hint);

// -------------------------------------------------------------- settled ----
const settled = await waitFor(async () => {
  const s = await snap();
  return s.lo === 0 && s.hi === s.total;
}, 6000);
const stableA = await snap();
check("the sweep settles with both ends loaded", settled && stableA.lo === 0 &&
      stableA.hi === stableA.total, JSON.stringify(stableA));

// End again with everything loaded: the landing is part of the plan, so nothing restarts.
await key("End", "End", 35);
await sleep(400);
const again = await snap();
check("End again is a no-op, not another preparation round",
      again.pages === stableA.pages && again.known === stableA.known &&
      again.start + again.n === again.total, JSON.stringify(again));

// --------------------------------------------------------------- Home ----
await key("Home", "Home", 36);
const atHome = await waitFor(async () => (await ev("state.pages[state.page] && state.pages[state.page].start")) === 0, 3000);
const homeSnap = await snap();
check("Home reaches the first page", atHome && homeSnap.start === 0, JSON.stringify(homeSnap));
check("Home keeps the measured dimensions too", homeSnap.known >= knownBefore,
      `${knownBefore} -> ${homeSnap.known}`);
check("and it does not restart the sizing", homeSnap.hi === homeSnap.total, JSON.stringify(homeSnap));
await key("ArrowRight", "ArrowRight", 39);
await sleep(200);
const afterHome = await snap();
check("paging right from the first page is instant too",
      afterHome.page === 1 && afterHome.cells > 0 && !/preparing/.test(afterHome.hint),
      JSON.stringify(afterHome));

// A dims request that fails must say so and keep the reader where they were, instead of the
// key silently doing nothing with a stale plan (the mid-review finding on Home/End).
await send("Network.enable");
await send("Network.setBlockedURLs", { urls: ["*/api/dims*"] });
await send("Page.navigate", { url: URL_ });
await sleep(1200);
const blockedBefore = await snap();
await key("End", "End", 35);
await sleep(800);
const blockedEnd = await snap();
check("End on a failed fetch says so instead of silently doing nothing",
      /could not load the last images/.test(blockedEnd.hint), blockedEnd.hint);
check("and the plan it could not replace is left as it was",
      blockedEnd.pages === blockedBefore.pages && blockedEnd.page === blockedBefore.page &&
      blockedEnd.cells === blockedBefore.cells, JSON.stringify({ blockedBefore, blockedEnd }));
await send("Network.setBlockedURLs", { urls: [] });

console.log("");
console.log(fails ? `${fails} FAILED` : "BUFFER PROBE PASSED");
ws.close();
process.exit(fails ? 1 : 0);
