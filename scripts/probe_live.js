#!/usr/bin/env node
/**
 * Pictures that land on disk while the window is open must show up without a restart, and
 * the reader must not be thrown to a different picture by the refresh.
 *
 * The probe adds a real file to the served folder, waits for the page to notice, checks the
 * anchor survived, then removes it again and checks the page lets it go.
 *
 *   node probe_live.js <debug-port> "<viewer-url>?noclose" <folder>
 */
import fs from "node:fs";
import path from "node:path";

const PORT = process.argv[2] || "9333";
const URL_ = process.argv[3];
const FOLDER = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!URL_ || !FOLDER) {
  console.log("usage: node probe_live.js <debug-port> \"<viewer-url>?noclose\" <folder>");
  process.exit(2);
}

let fails = 0;
const check = (label, cond, detail = "") => {
  console.log((cond ? "PASS  " : "FAIL  ") + label + (cond ? "" : `   [${detail}]`));
  if (!cond) fails += 1;
};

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
  const r = await send("Runtime.evaluate",
    { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return "ERR " + JSON.stringify(r.exceptionDetails).slice(0, 200);
  return r.result.value;
};
const snapshot = () => evaluate(`(() => {
  const pg = state.pages[state.page];
  return JSON.stringify({
    total: state.total, gen: state.gen, page: state.page,
    anchor: pg ? state.names[pg.start] : null,
    files: state.names.slice(0, 40),
    hint: document.getElementById("hint").textContent,
  });
})()`).then(JSON.parse);

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride",
  { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL_ });
await sleep(3500);

// A file to add, copied from one already there so it is a valid image of a known shape.
const before = await snapshot();
const source = before.files.find((n) => /\.(jpe?g|png)$/i.test(n));
if (!source) {
  console.log("FAIL  no image in the folder to copy");
  process.exit(1);
}
check("the page started with a list", before.total > 0 && !!before.anchor, before.total);
check("the list carries a generation", typeof before.gen === "number" && before.gen > 0, before.gen);

const added = "zz-probe-added.jpg";
fs.copyFileSync(path.join(FOLDER, source), path.join(FOLDER, added));

// The page asks every four seconds; allow two intervals plus the re-page.
let during = before;
for (let i = 0; i < 14; i += 1) {
  await sleep(1000);
  during = await snapshot();
  if (during.total > before.total) break;
}
check("a picture added on disk reaches the open window",
      during.total === before.total + 1, `${before.total} -> ${during.total}`);
check("the reader stays on the same picture",
      during.anchor === before.anchor, `${before.anchor} -> ${during.anchor}`);
check("the new file is in the page's list", during.files.includes(added),
      during.files.slice(-3));
check("it said so", /new on disk/.test(during.hint), during.hint);

fs.unlinkSync(path.join(FOLDER, added));

let after = during;
for (let i = 0; i < 14; i += 1) {
  await sleep(1000);
  after = await snapshot();
  if (after.total === before.total) break;
}
check("a picture removed on disk leaves the window too",
      after.total === before.total, `${during.total} -> ${after.total}`);
check("and the reader is still where they were", after.anchor === before.anchor, after.anchor);

// The harder case: a file that sorts *before* everything shifts every index by one. Keeping
// the page number would then show different pictures; keeping the file must not.
const early = "00-probe-first.jpg";
fs.copyFileSync(path.join(FOLDER, source), path.join(FOLDER, early));
let front = after;
for (let i = 0; i < 14; i += 1) {
  await sleep(1000);
  front = await snapshot();
  if (front.total === after.total + 1) break;
}
check("a picture that sorts first arrives too", front.total === after.total + 1,
      `${after.total} -> ${front.total}`);
check("and it does not shift what the reader is looking at",
      front.anchor === after.anchor, `${after.anchor} -> ${front.anchor}`);
check("the page is no longer page one, because the anchor moved",
      front.page >= after.page, `${after.page} -> ${front.page}`);

fs.unlinkSync(path.join(FOLDER, early));
let settled = front;
for (let i = 0; i < 14; i += 1) {
  await sleep(1000);
  settled = await snapshot();
  if (settled.total === after.total) break;
}
check("removing it puts the list back", settled.total === after.total, settled.total);
check("and the anchor is untouched through all of it", settled.anchor === before.anchor,
      settled.anchor);

console.log(fails ? `\n${fails} FAILED` : "\nLIVE REFRESH PASSED");
ws.close();
process.exit(fails ? 1 : 0);
