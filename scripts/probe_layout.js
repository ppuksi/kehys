#!/usr/bin/env node
/**
 * The three page rules and the `a` key: legacy (the minFill ladder), auto (the solver picks
 * the count) and count (the solver with an exact perPage). Proves the cycling, the knob each
 * rule listens to, the HUD rule label, the anchor across a rule change, and that the rule
 * is saved through /api/settings.
 *   node probe_layout.js <debug-port> "<viewer-url>?noclose"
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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(420);
};
const snap = () => evaluate(`(() => {
  const pg = state.pages[state.page];
  return { layout: state.layout, minFill: state.minFill, maxPer: state.maxPer,
           page: state.page, pages: state.pages.length, start: pg ? pg.start : -1, n: pg ? pg.n : 0,
           ns: state.pages.map(p => p.n), axis: pg && pg.lay.axis ? pg.lay.axis : "row",
           hud: document.getElementById("hud").innerHTML,
           hint: document.getElementById("hint").textContent };
})()`);
let fails = 0;
function check(label, ok, extra) {
  if (!ok) fails++;
  console.log((ok ? "PASS " : "FAIL ") + label + (ok || extra === undefined ? "" : "  " + JSON.stringify(extra)));
}

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL });
await sleep(2500);

// known starting state: legacy, minFill 0.85, maxPer 6 (settings persist, so reset them)
await evaluate(`(() => { state.layout = "legacy"; state.minFill = 0.85; state.maxPer = 6;
                         state.page = 0; reflow(0); saveSettings(); })()`);
await sleep(800);

let s = await snap();
check("starts in legacy", s.layout === "legacy", s.layout);
check("legacy HUD names the fill bar", s.hud.includes("fit ≥"), s.hud);
const legacyStart = s.start;

// a: legacy -> auto, and the reader stays on the same picture
await key("a", "KeyA", 65);
s = await snap();
check("a cycles to auto", s.layout === "auto", s.layout);
check("auto hint says so", /layout auto/.test(s.hint), s.hint);
check("auto HUD says so", s.hud.includes("(auto)"), s.hud);
check("auto kept the anchor", s.start <= legacyStart && legacyStart < s.start + s.n,
      { legacyStart, start: s.start, n: s.n });
check("auto is not one-per-screen on a mixed folder", s.ns.slice(0, -1).every(n => n >= 2), s.ns);

// a: auto -> count
await key("a", "KeyA", 65);
s = await snap();
check("a cycles to count", s.layout === "count", s.layout);
check("count HUD shows the count", s.hud.includes("6 per screen"), s.hud);
check("count is exact", s.ns.slice(0, -1).every(n => n === 6), s.ns);

// ] and [ step the count in count mode (not minFill)
await key("]", "BracketRight", 221);
s = await snap();
check("] adds an image per screen", s.maxPer === 7 && s.ns[0] === 7, { maxPer: s.maxPer, ns: s.ns });
check("count mode leaves minFill alone", s.minFill === 0.85, s.minFill);
await key("[", "BracketLeft", 219);
s = await snap();
check("[ takes it back", s.maxPer === 6 && s.ns[0] === 6, { maxPer: s.maxPer, ns: s.ns });

// a digit is a count too
await key("2", "Digit2", 50);
s = await snap();
check("2 sets two per screen", s.maxPer === 2 && s.ns.every(n => n === 2), { maxPer: s.maxPer, ns: s.ns });

// a: count -> legacy, and the arrows drive minFill again
await key("a", "KeyA", 65);
s = await snap();
check("a cycles back to legacy", s.layout === "legacy", s.layout);
check("legacy HUD is back", s.hud.includes("fit ≥"), s.hud);
const fillBefore = s.minFill;
await key("]", "BracketRight", 221);
s = await snap();
check("legacy ] moves the fill bar", Math.abs(s.minFill - (fillBefore + 0.05)) < 1e-9, s);
check("legacy keeps the rule", s.layout === "legacy", s.layout);

// arrows from auto are a manual choice: they land in count mode and step the count
await evaluate(`(() => { state.layout = "auto"; reflow(); })()`);
await sleep(500);
await key("ArrowDown", "ArrowDown", 40);
s = await snap();
check("ArrowDown from auto lands in count", s.layout === "count", s.layout);
check("and steps the count down", s.maxPer === 1, s.maxPer);

// a digit from auto picks the count and the rule
await evaluate(`(() => { state.layout = "auto"; state.maxPer = 3; reflow(); })()`);
await sleep(500);
await key("4", "Digit4", 52);
s = await snap();
check("a digit from auto lands in count", s.layout === "count" && s.maxPer === 4,
      { layout: s.layout, maxPer: s.maxPer });

// the rule is saved
await sleep(900);
const saved = await (await fetch(new globalThis.URL("/api/settings", URL).href)).json();
check("the rule is persisted", saved.layout === "count" && saved.perPage === 4, saved);

// back to the defaults so a rerun starts clean
await evaluate(`(() => { state.layout = "legacy"; state.minFill = 0.85; state.maxPer = 6;
                         reflow(); saveSettings(); })()`);
await sleep(800);
console.log(fails ? "LAYOUT PROBE FAILURES: " + fails : "ALL LAYOUT PROBE CHECKS PASSED");
ws.close();
process.exit(fails ? 1 : 0);
