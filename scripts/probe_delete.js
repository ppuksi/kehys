#!/usr/bin/env node
/**
 * Delete acts on the pictures on the screen, after asking, and the pointer stops covering
 * a picture once it has been still for two seconds.
 *
 *   node probe_delete.js <debug-port> "<viewer-url>?noclose" <folder>
 *
 * The probe works on copies it makes itself (zz-probe-*.jpg) and removes them through the
 * UI, because the point is that Delete trashes what is on screen. Run it on a temporary
 * folder: `python3 scripts/mktest.py /tmp/kehys-del --many 12`.
 */
import fs from "node:fs";
import path from "node:path";

const PORT = process.argv[2] || "9333";
const URL_ = process.argv[3];
const FOLDER = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!URL_ || !FOLDER) {
  console.log('usage: node probe_delete.js <debug-port> "<viewer-url>?noclose" <folder>');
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
const key = async (k, code, vk, modifiers = 0) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent",
      { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  }
  await sleep(350);
};
const moveTo = async (x, y) => {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
  await sleep(80);
};
const hidden = () => evaluate("document.documentElement.classList.contains('nocursor')");
const screenItems = () => evaluate(`(() => {
  const pg = state.pages[state.page];
  if (!pg) return [];
  return pg.lay.cellRows.flatMap((r) => r.cells.map((c) => state.names[c.idx]));
})()`);
const confirmOn = () => evaluate("document.getElementById('confirm').classList.contains('on')");
const confirmText = () => evaluate("document.querySelector('#confirm .box').innerText");

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride",
  { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: URL_ });
await sleep(3500);

// Start from the documented defaults: settings persist, and a saved perPage of 9 would put
// more cells on the page than the probe made copies for. The sort is the server's state, not
// a setting, and another probe (probe_meta cycles `s`) may have left it on mtime, where the
// fresh copies would land at the END and the page under test would be the folder's own files.
await evaluate(`fetch('/api/settings', { method: 'POST',
  headers: { 'X-Kehys-Token': state.token },
  body: JSON.stringify({ metaScale: 0.7, minFill: 0.85, perPage: 6, layout: 'legacy', hud: 'auto' }) })
  .then(() => fetch('/api/sort', { method: 'POST',
    headers: { 'X-Kehys-Token': state.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ by: 'name' }) }))
  .then(() => location.reload())`);
await sleep(2500);
const sortBack = await evaluate("state.sortBy");
check("the probe starts on a name-sorted folder", sortBack === "name", sortBack);

const before = await evaluate("({ total: state.total, files: state.names })");
// A run that was interrupted (SIGPIPE from `| head`, a failed assertion, a crash) leaves its
// copies behind; they are the probe's own, and picking one as the source would let the sweep
// below delete the file it is copying from.
for (const f of fs.readdirSync(FOLDER)) {
  if (/^00-probe-/.test(f)) fs.unlinkSync(path.join(FOLDER, f));
}
const source = before.files.find((n) => /\.(jpe?g|png)$/i.test(n) && !/^00-probe-/.test(n));
if (!source) {
  console.log("FAIL  no image in the folder to copy");
  process.exit(1);
}
check("the folder has pictures to look at", before.total >= 2, before.total);

/* ------------------------------------------------------------ the pointer -- */

const centre = await evaluate(`(() => {
  const c = document.querySelector(".cell");
  if (!c) return null;
  const r = c.getBoundingClientRect();
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
})()`);
check("a picture is on screen to rest the pointer on", !!centre, JSON.stringify(centre));

await moveTo(centre.x, centre.y);
await sleep(400);
check("the pointer is visible to begin with", (await hidden()) === false);

// A shorter wait than the 2 s timer must not hide it: that is the control for the timing
await sleep(900);
check("it is still visible after a second of stillness", (await hidden()) === false);

await sleep(1700);                       // total > 2.2 s elapsed since the last move
check("after two seconds over a picture the pointer is hidden", (await hidden()) === true);
check("and the picture really has no cursor",
      (await evaluate("getComputedStyle(document.querySelector('.cell')).cursor")) === "none",
      await evaluate("getComputedStyle(document.querySelector('.cell')).cursor"));

// Turning the page must not flash it back: until 0.27 every keydown re-woke the pointer, so
// each arrow press showed it for two seconds over the picture the reader had just turned to.
await key("ArrowRight", "ArrowRight", 39);
check("an arrow key turns the page without showing the pointer", (await hidden()) === true);
await sleep(900);
check("and the new page lands with it still hidden", (await hidden()) === true);
await key("PageDown", "PageDown", 34);
check("the same for PgDn", (await hidden()) === true);
await key("ArrowLeft", "ArrowLeft", 37);
await sleep(600);
check("and coming back a page does not show it either", (await hidden()) === true);

// Keys that act on the window (not on the page position) still need a visible pointer.
await key("i", "KeyI", 73);
check("a key with something for the pointer to do brings it back", (await hidden()) === false);
await sleep(2400);
check("and it goes again once the pointer rests", (await hidden()) === true);

await moveTo(centre.x + 3, centre.y + 3);
check("any motion brings it straight back", (await hidden()) === false);

// Delete opens a prompt the keyboard answers (Enter / Esc): nothing there to point at, so a
// parked pointer stays parked. It used to wake on every Delete keypress.
await sleep(2400);
check("the pointer parked again over the picture", (await hidden()) === true);
await key("Delete", "Delete", 46);
await sleep(250);
check("Delete opens its prompt without showing the parked pointer",
      (await confirmOn()) === true && (await hidden()) === true);
await key("Escape", "Escape", 27);
await sleep(300);
check("and Esc closes it without showing the pointer either",
      (await confirmOn()) === false && (await hidden()) === true);

// A panel that is up to be clicked keeps the pointer: it is the one thing there to aim at.
await key("m", "KeyM", 77);              // hover -> every panel
await sleep(500);
const strip = await evaluate(`(() => {
  const box = document.querySelector(".cell .meta.on");
  if (!box) return null;
  const r = box.getBoundingClientRect();
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 12) };
})()`);
check("a metadata strip is up to point at", !!strip, JSON.stringify(strip));
if (strip) {
  await moveTo(strip.x, strip.y);
  await sleep(2500);
  check("the pointer stays visible over a metadata strip", (await hidden()) === false);
  await moveTo(centre.x, centre.y);
  await sleep(2500);
  check("and hides again over the picture itself", (await hidden()) === true);
}
await key("m", "KeyM", 77);              // every panel -> off
await key("m", "KeyM", 77);              // off -> hover
await sleep(300);

/* ------------------------------------------------------------- deleting -- */

const stamp = Date.now().toString(36).slice(-4);
const PREFIX = `00-probe-${stamp}`;
const probeName = (i) => `${PREFIX}-${i}.jpg`;

// Copies that sort to the very front, so the page the probe lands on is made of nothing
// but its own files: deleting "what is on screen" must never touch the folder's own.
// Anything a previous step left behind (a page holds fewer cells than a batch does) is
// cleared first, or the readiness count would include the leftovers.
function clearProbes() {
  for (const f of fs.readdirSync(FOLDER)) {
    if (f.startsWith(PREFIX)) fs.unlinkSync(path.join(FOLDER, f));
  }
}

// The window's list catches up on its own keepalive, so wait for it to agree before
// dropping the next batch.
async function waitForNoProbes() {
  for (let i = 0; i < 18; i += 1) {
    await sleep(1000);
    const n = await evaluate(
      `state.names.filter((x) => x.startsWith(${JSON.stringify(PREFIX)})).length`);
    if (n === 0) return true;
  }
  return false;
}

async function dropCopies(n) {
  clearProbes();
  await waitForNoProbes();
  const names = [];
  for (let i = 1; i <= n; i += 1) {
    fs.copyFileSync(path.join(FOLDER, source), path.join(FOLDER, probeName(i)));
    names.push(probeName(i));
  }
  for (let i = 0; i < 18; i += 1) {
    await sleep(1000);
    const seen = await evaluate(
      `state.names.filter((x) => x.startsWith(${JSON.stringify(PREFIX)})).length`);
    if (seen >= n) break;
  }
  return names;
}

// A refresh lands on the four-second ping and then jumps to its own anchor, so a jump of ours
// that overlaps it loses (page 0, then the anchor page a moment later). Ask for page 0 until the
// page really is the probe's copies: the folder's own pictures must never be under the cursor
// when Delete is pressed.
async function landOnFirstPage() {
  for (let i = 0; i < 6; i += 1) {
    await evaluate("jumpTo(0)");
    await sleep(900);
    const mine = await evaluate(`(() => {
      const pg = state.pages[state.page];
      if (!pg) return false;
      const names = pg.lay.cellRows.flatMap((r) => r.cells.map((c) => state.names[c.idx] || ""));
      return names.length > 0 && names.every((n) => n.startsWith(${JSON.stringify(PREFIX)}));
    })()`);
    if (mine) return true;
  }
  return false;
}

// A failed guard must abort, not fall through: the next thing the probe does is press Delete.
function guardProbePage(names, label) {
  const ok = names.length > 0 && names.every((n) => n.startsWith(PREFIX));
  check(label, ok, JSON.stringify(names));
  if (!ok) {
    console.log("ABORT  the page holds files that are not the probe's: refusing to press Delete");
    clearProbes();
    ws.close();
    process.exit(1);
  }
}

const copies = await dropCopies(6);
const landed = await evaluate(
  `state.names.filter((x) => x.startsWith(${JSON.stringify(PREFIX)})).length`);
check("the probe's own copies reach the window", landed === copies.length, landed);

await landOnFirstPage();
const showing = await screenItems();
guardProbePage(showing, "the page is made of the probe's own copies");

// Delete asks first, and names every file it is about to move.
await key("Delete", "Delete", 46);
check("Delete opens a prompt", (await confirmOn()) === true);
const promptText = await confirmText();
check("which names every picture on the screen",
      showing.every((n) => promptText.includes(n)), promptText);
const listed = await evaluate("state.confirm ? state.confirm.map((it) => it.name) : []");
check("the prompt holds exactly the pictures on this page",
      JSON.stringify(listed) === JSON.stringify(showing), JSON.stringify(listed));
check("nothing is deleted while it waits",
      showing.every((n) => fs.existsSync(path.join(FOLDER, n))), showing.join(","));

// The prompt stays as it was: a second Delete must not stack another one.
await sleep(2400);
await key("Delete", "Delete", 46);       // a second Delete must not stack a second prompt
check("a second Delete does not stack another prompt",
      (await evaluate("document.querySelectorAll('#confirm').length")) === 1
      && (await evaluate("state.confirm.length")) === showing.length,
      await evaluate("state.confirm.length"));
await key("Escape", "Escape", 27);
check("Esc closes the prompt", (await confirmOn()) === false);
check("and keeps the pictures", showing.every((n) => fs.existsSync(path.join(FOLDER, n))));

// Enter is the yes. It trashes them and the folder moves on.
const totalBefore = await evaluate("state.total");
await key("Delete", "Delete", 46);
await key("Enter", "Enter", 13);
let gone = 0;
for (let i = 0; i < 18; i += 1) {
  await sleep(600);
  gone = showing.filter((n) => !fs.existsSync(path.join(FOLDER, n))).length;
  if (gone === showing.length) break;
}
check("Enter moves every picture the prompt named out of the folder",
      gone === showing.length, `${gone} of ${showing.length}`);
check("and the prompt is gone with them", (await confirmOn()) === false);
const after = await evaluate(
  "({ total: state.total, names: state.names, hint: document.getElementById('hint').textContent })");
check("the page's list is shorter by that many", after.total === totalBefore - gone,
      `${totalBefore} -> ${after.total}`);
check("none of them is still in the list",
      !showing.some((n) => after.names.includes(n)), showing.join(","));
check("the page says what it did", /trash/.test(after.hint), after.hint);

// Ctrl+Delete never asks.
const copies2 = await dropCopies(6);
const landed2 = await evaluate(
  `state.names.filter((x) => x.startsWith(${JSON.stringify(PREFIX)})).length`);
check("a second batch of copies is on disk", landed2 === copies2.length, landed2);
await landOnFirstPage();
const showing2 = await screenItems();
guardProbePage(showing2, "and on screen");
await key("Delete", "Delete", 46, 2);      // modifiers 2 = Ctrl
check("Ctrl+Delete asks nothing", (await confirmOn()) === false);
let gone2 = 0;
for (let i = 0; i < 18; i += 1) {
  await sleep(600);
  gone2 = showing2.filter((n) => !fs.existsSync(path.join(FOLDER, n))).length;
  if (gone2 === showing2.length) break;
}
check("and trashes the pictures on the screen at once",
      gone2 === showing2.length, `${gone2} of ${showing2.length}`);

// In the overview the selection is what Delete acts on, not the whole page behind it.
const copies3 = await dropCopies(3);
const landed3 = await evaluate(
  `state.names.filter((x) => x.startsWith(${JSON.stringify(PREFIX)})).length`);
check("a third batch of copies is on disk", landed3 === copies3.length, landed3);
await landOnFirstPage();
await key("g", "KeyG", 71);
await sleep(700);
check("the overview is open with its selection on a cell", (await evaluate(
  "state.grid && document.querySelectorAll('#grid .gcell').length > 0")) === true);
await key("ArrowRight", "ArrowRight", 39);
await sleep(300);
const selName = await evaluate("state.names[state.gridSel]");
guardProbePage([selName], "the grid's selection is one of the probe's own copies");
await key("Delete", "Delete", 46);
const listed3 = await evaluate("state.confirm ? state.confirm.map((it) => it.name) : []");
check("over the grid, Delete names only the selected picture",
      JSON.stringify(listed3) === JSON.stringify([selName]), JSON.stringify(listed3));
await key("Enter", "Enter", 13);
let gone3 = false;
for (let i = 0; i < 18; i += 1) {
  await sleep(600);
  if (!fs.existsSync(path.join(FOLDER, selName))) { gone3 = true; break; }
}
check("and trashes just that one", gone3, selName);
const left3 = copies3.filter((n) => n !== selName);
check("leaving its neighbours alone",
      left3.every((n) => fs.existsSync(path.join(FOLDER, n))), left3.join(","));
check("and the overview is still up after the refresh",
      (await evaluate("state.grid")) === true, await evaluate("state.grid"));
await key("g", "KeyG", 71);
await sleep(400);

// The trash is the desktop's, not a place of kehys's own: the harness runs the server with
// XDG_DATA_HOME set, so the deleted copies can be found there by name.
const dataHome = process.env.KEHYS_XDG_DATA_HOME;
if (dataHome) {
  const trashFiles = path.join(dataHome, "Trash", "files");
  const trashed = fs.existsSync(trashFiles) ? fs.readdirSync(trashFiles) : [];
  const all = [...new Set(showing.concat(showing2, [selName]))];
  // a name that collided in the trash carries a ".1" suffix
  const found = all.filter((n) => trashed.some((t) => t === n || t.startsWith(n + ".")));
  check("every deleted picture is recoverable from the trash", found.length === all.length,
        `${found.length} of ${all.length}`);
} else {
  console.log("SKIP  the trash is not inspected (set KEHYS_XDG_DATA_HOME to the server's)");
}

// Clean up whatever the assertions left behind, so a failed run does not litter the folder.
for (const name of copies.concat(copies2, copies3)) {
  const p = path.join(FOLDER, name);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

console.log(fails ? `\n${fails} FAILED` : "\nDELETE + CURSOR PASSED");
ws.close();
process.exit(fails ? 1 : 0);
