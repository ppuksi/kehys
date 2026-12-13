/** Is what you click what you see? Six distinct colours, one deleted from outside,
 *  then the pixels under each cell are compared with the file that cell claims.
 *
 *  A mismatch means the page kept drawing the old bitmaps while its indices moved,
 *  which is exactly "I clicked one picture and got another".
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];
const DIR = process.argv[4];
const OPENER_LOG = process.argv[5] || "/tmp/opened.txt";
const SHOT = process.argv[6] || "/tmp/clickshot.png";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (label, cond, detail = "") => {
  results.push(cond);
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${cond ? "" : `   [${detail}]`}`);
};

/* name -> colour, so a sampled pixel can be turned back into a filename */
const COLOURS = {
  "01.jpg": [220, 20, 20], "02.jpg": [20, 200, 20], "03.jpg": [30, 60, 220],
  "04.jpg": [230, 220, 30], "05.jpg": [220, 30, 220], "06.jpg": [30, 220, 220],
};
const nameOf = (rgb) => {
  let best = null, bestD = Infinity;
  for (const [name, c] of Object.entries(COLOURS)) {
    const d = Math.hypot(rgb[0] - c[0], rgb[1] - c[1], rgb[2] - c[2]);
    if (d < bestD) { bestD = d; best = name; }
  }
  return bestD < 60 ? best : null;
};

(async () => {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((res) => { ws.onopen = res; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res) => {
    const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.result?.exceptionDetails) console.log("page error", JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result?.result?.value;
  };

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride",
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: VIEWER });
  await sleep(4000);

  /* every cell: its claimed index and filename, its box, and the pixel in the middle */
  const survey = async (tag) => {
    const cells = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.cell')].map((el) => {
      const b = el.getBoundingClientRect();
      return { idx: parseInt(el.dataset.idx, 10), title: el.title.split('  ')[0],
               claim: state.names[parseInt(el.dataset.idx, 10)],
               cx: Math.round(b.left + b.width / 2), cy: Math.round(b.top + b.height / 2) };
    }))`));
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const file = `${SHOT.replace(/\.png$/, "")}-${tag}.png`;
    fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
    const sample = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
from PIL import Image
im = Image.open(${JSON.stringify(file)}).convert("RGB")
pts = json.loads(sys.argv[1])
print(json.dumps([im.getpixel((p["cx"], p["cy"])) for p in pts]))
`, JSON.stringify(cells)]).toString());
    const gen = await ev("state.gen");
    return [cells.map((c, i) => ({ ...c, rgb: sample[i], shows: nameOf(sample[i]) })), gen];
  };

  const [before, gen0] = await survey("before");
  console.log("before:", before.map((c) => `${c.idx}:${c.claim}/${c.shows}`).join("  "));
  check("before any change, every cell shows its own file",
        before.every((c) => c.shows === path.basename(c.claim)),
        JSON.stringify(before.map((c) => [c.claim, c.shows])));

  // Delete one in the middle, the way deleting from the external viewer would.
  fs.unlinkSync(path.join(DIR, "03.jpg"));
  await sleep(9000);

  const [after, gen1] = await survey("after");
  console.log("after: ", after.map((c) => `${c.idx}:${c.claim}/${c.shows}`).join("  "));
  check("the list moved on", gen1 !== gen0 && after.length === 5,
        `gen ${gen0} -> ${gen1}, ${after.length} cells`);
  check("every cell shows the file it claims",
        after.every((c) => c.shows === path.basename(c.claim)),
        JSON.stringify(after.map((c) => [c.claim, c.shows])));

  // Click the LAST cell: after a deletion in the middle, the cells at the end are exactly the
  // ones whose index now means a different file, so this is the check that catches it.
  const target = after[after.length - 1];
  const shownUnderCursor = target.shows;
  fs.writeFileSync(OPENER_LOG, "");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: target.cx,
    y: target.cy, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.cx,
    y: target.cy, button: "left", clickCount: 1 });
  await sleep(1600);
  const opened = fs.existsSync(OPENER_LOG)
    ? fs.readFileSync(OPENER_LOG, "utf8").trim().split("\n").filter(Boolean) : [];
  const openedName = opened.length ? path.basename(opened[opened.length - 1]) : "(nothing opened)";
  console.log(`clicked the last cell: shows ${shownUnderCursor}, opened ${openedName}`);
  check("the click opens the picture that was under the cursor",
        openedName === shownUnderCursor, `${shownUnderCursor} vs ${openedName}`);

  /* A re-sort changes what every index means, which is the same trap by another door.
     The mtimes are reversed against the names first, so sorting by time must reorder the
     page; if it does not, this stage says so instead of passing on nothing. */
  const names = fs.readdirSync(DIR).sort();
  names.forEach((n, i) => {
    const when = new Date(Date.now() - i * 60_000);
    fs.utimesSync(path.join(DIR, n), when, when);
  });
  const beforeSort = await ev("JSON.stringify(state.names)");
  let sortNow = await ev("state.sortBy");
  for (let press = 0; press < 3 && sortNow !== "mtime"; press++) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "s", text: "s" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "s" });
    await sleep(1800);
    sortNow = await ev("state.sortBy");
  }
  const afterSortNames = await ev("JSON.stringify(state.names)");
  const reordered = beforeSort !== afterSortNames;
  console.log(`sort now "${sortNow}", reordered: ${reordered}`);
  if (sortNow === "mtime" && reordered) {
    const [sorted] = await survey("sorted");
    console.log("sorted:", sorted.map((c) => `${c.idx}:${c.claim}/${c.shows}`).join("  "));
    check("after a re-sort every cell still shows the file it claims",
          sorted.every((c) => c.shows === path.basename(c.claim)),
          JSON.stringify(sorted.map((c) => [c.claim, c.shows])));
  } else {
    console.log("SKIP  re-sort stage: the order did not change, so there is nothing to test");
  }

  const failed = results.filter((r) => !r).length;
  console.log(`\n${failed ? `${failed} FAILED` : "ALL CLICK CHECKS PASSED"}`);
  ws.close();
  process.exit(failed ? 1 : 0);
})();