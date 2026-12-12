/**
 * Does a re-sort get corrupted by dimension answers that were already in flight?
 *
 * The client sizes the folder ahead of the page in 64-image chunks. Press `s` while those
 * chunks are still in the air and, without a guard, their answers land after the re-sort and
 * write dimensions at indices that now mean different files: a picture laid out with another
 * picture's aspect. The build under test must discard them.
 *
 * usage: node probe_sortrace.js <ws-port> <viewer-url>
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
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res) => { ws.onopen = res; });

let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) => new Promise((res) => {
  const id = ++seq;
  pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result && r.result.result ? r.result.result.value : undefined;
};
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent",
      { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
};

// The server keeps the folder's order across page loads, so start from a known one: otherwise
// this probe presses "s" from wherever the last run left the folder and tests nothing.
{
  const origin = new URL(VIEWER).origin;
  const manifest = await (await fetch(`${origin}/api/list`)).json();
  await fetch(`${origin}/api/sort`, {
    method: "POST",
    headers: { "X-Kehys-Token": manifest.token, "Content-Type": "application/json" },
    body: JSON.stringify({ by: "name" }),
  });
}

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride",
  { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

// Delay every sizing answer from the very first paint, so answers asked for before the
// re-sort come back after it. Installed before navigation: a wrapper added later misses
// the requests already in the air, which is exactly what this probe is about.
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  (() => {
    // Ask straight away (so the server answers for the order of this moment) but hand the
    // answer over two seconds later: that is an answer in flight across the re-sort.
    const real = window.fetch;
    window.fetch = (u, o) => {
      const p = real(u, o);
      if (!String(u).startsWith("/api/dims")) return p;
      return new Promise((res, rej) => setTimeout(() => p.then(res, rej), 2000));
    };
  })();
` });
await send("Page.navigate", { url: VIEWER });
await sleep(1800);                      // painted and interactive, sizing answers still 2 s away

const loaded = await evaluate("!!state.token");
check("the page is loaded and ready for keys", loaded === true, loaded);
const total = await evaluate("state.total");
check("the folder is large enough to have work in flight", total >= 200, total);
const knownAtPress = await evaluate("state.dims.filter(Boolean).length");
check("the first chunk is still in the air", knownAtPress < total, knownAtPress);

const nameBefore = await evaluate("state.names[0]");
await key("s", "KeyS", 83);             // re-sort while the first chunks are pending

// Sample the page's own idea of the sizes: reading them through the page's fetch would
// itself be delayed by the shim, which would push the reading past the moment of interest.
const serverDims = async () => {
  const origin = new URL(VIEWER).origin;
  const loaded = await evaluate("!!state.token");
check("the page is loaded and ready for keys", loaded === true, loaded);
const total = await evaluate("state.total");
  const r = await fetch(`${origin}/api/dims?s=0&n=${total}`);
  return (await r.json()).dims;
};
const compare = async (label) => {
  const dims = await evaluate("JSON.stringify(state.dims)");
  const mine = dims ? JSON.parse(dims) : [];
  const theirs = await serverDims();
  let bad = 0, checked = 0;
  for (let i = 0; i < theirs.length; i++) {
    const d = theirs[i], m = mine[i];
    if (!d || !m || m.guess) continue;
    checked++;
    if (d[0] !== m.w || d[1] !== m.h) bad++;
  }
  console.log(`  ${label}: ${checked} compared, ${bad} wrong, ${mine.filter(Boolean).length}/${theirs.length} known`);
  return { bad, checked };
};

await sleep(500);                       // the re-sort has landed, its own sizing has not
const nameAfter = await evaluate("state.names[0]");
check("the re-sort actually moved files (not a no-op order)", nameAfter !== nameBefore,
      `${nameBefore} -> ${nameAfter}`);
check("and it is ordered by mtime", (await evaluate("state.sortBy")) === "mtime",
      await evaluate("state.sortBy"));

await sleep(300);                      // the pre-sort answers have landed, the new one has not
const early = await compare("mid-flight answer arrives");
// Without the guard this sample is full of the old order's sizes (measured: 24 of 24 wrong).
// With it, the late answer is discarded, so there is simply nothing wrong to find yet.
check("after the re-sort no picture carries a dimension from the old order",
      early.bad === 0, JSON.stringify(early));

await sleep(4000);                      // let the post-sort sizing land
const late = await compare("settled");
check("the sizes settle correctly afterwards", late.bad === 0, JSON.stringify(late));
check("and by then there was plenty to compare", late.checked > 50, JSON.stringify(late));
check("the page still shows pictures",
      (await evaluate("document.querySelectorAll('.cell').length")) > 0);

console.log("");
console.log(fails ? `${fails} FAILED` : "SORT RACE PROBE PASSED");
ws.close();
process.exit(fails ? 1 : 0);
