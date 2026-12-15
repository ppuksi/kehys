/**
 * Esc must leave fullscreen in BOTH senses:
 *   - DOM fullscreen, entered with `f` (requestFullscreen)
 *   - the window manager's fullscreen, which is what F11 gives Chrome — the DOM can
 *     neither see nor leave it, so the page asks the server, which clears it through
 *     KWin's scripting interface.
 *
 * Needs a REAL browser window with a debugging port (headless cannot enter DOM
 * fullscreen), e.g.:
 *   google-chrome --app="http://127.0.0.1:8776/?noclose" --user-data-dir=$TMPDIR/fs/profile \
 *                 --no-first-run --remote-debugging-port=9334
 *   node scripts/probe_fullscreen.js 9334 "http://127.0.0.1:8776/?noclose"
 * The window-manager half is SKIPped where there is no KWin (no qdbus6 / no Wayland).
 */
const { execFileSync } = await import("node:child_process");
const fs = await import("node:fs");
const os = await import("node:os");
const path = await import("node:path");

const PORT = process.argv[2] || "9334";
const VIEWER = process.argv[3] || "http://127.0.0.1:8776/?noclose";

let fails = 0, skips = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "   [" + detail + "]"}`);
  if (!ok) fails++;
};
const skip = (label, why) => { console.log(`SKIP  ${label}   [${why}]`); skips++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hasKwin = !!process.env.WAYLAND_DISPLAY && (() => {
  try { execFileSync("which", ["qdbus6"], { stdio: "ignore" }); return true; } catch (e) { return false; }
})();

async function kwinScript(body) {
  const file = path.join(os.tmpdir(), `kehys-probe-fs-${process.pid}-${Date.now()}.js`);
  fs.writeFileSync(file, body);
  try {
    const out = execFileSync("qdbus6", ["org.kde.KWin", "/Scripting",
      "org.kde.kwin.Scripting.loadScript", file], { encoding: "utf8" }).trim();
    execFileSync("qdbus6", ["org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting.start"]);
    if (/^\d+$/.test(out)) {
      try {
        execFileSync("qdbus6", [`/Scripting/Script${out}`, "org.kde.kwin.Script.unload"],
          { stdio: "ignore" });
      } catch (e) {}
    }
  } finally {
    try { fs.unlinkSync(file); } catch (e) {}
  }
}

async function kwinFullscreen(caption, on) {
  await kwinScript(`const caption = ${JSON.stringify(caption)};\n` +
    `const on = ${on ? "true" : "false"};\n` +
    `for (const w of workspace.windowList()) {\n` +
    `  if ((w.caption || "") === caption) { w.fullScreen = on; print("kehys-probe fs " + on + " " + w.caption); }\n` +
    `}\n`);
}

// The DOM fullscreen request needs the document focused; a window that was just touched by
// a script may not have focus.
async function kwinFocus(caption) {
  await kwinScript(`const caption = ${JSON.stringify(caption)};\n` +
    `for (const w of workspace.windowList()) {\n` +
    `  if ((w.caption || "") === caption) { workspace.activeWindow = w; }\n` +
    `}\n`);
}

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page" && (t.url || "").startsWith("http"));
const ws = new WebSocket((page || targets.find((t) => t.type === "page")).webSocketDebuggerUrl);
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
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.result?.exceptionDetails) console.log("EXC", JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const key = async (k, code, vk) => {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
};
const size = () => ev("window.innerWidth + 'x' + window.innerHeight");
const meta = () => ev("JSON.stringify({inner: window.innerWidth + 'x' + window.innerHeight, " +
  "screen: screen.width + 'x' + screen.height, dom: !!document.fullscreenElement, title: document.title})");

await send("Page.enable");
await send("Page.navigate", { url: VIEWER });
await sleep(2200);

const info = JSON.parse(await meta());
check("the viewer page loaded", await ev("typeof state !== 'undefined' && state.total > 0"),
      JSON.stringify(info));
check("the window starts out of fullscreen", info.dom === false &&
      (await ev("window.innerWidth < screen.width || window.innerHeight < screen.height")),
      JSON.stringify(info));

/* ---- the DOM fullscreen that `f` enters ----
   A synthetic key event carries no user activation, so requestFullscreen would be refused;
   focus the window and click the stage's own background (never a picture) for the
   activation, then call the shipped `f` handler — toggleFullscreen — directly. */
if (hasKwin) await kwinFocus(info.title);
await sleep(300);
await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 2, y: 2, button: "left", clickCount: 1 });
await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 2, y: 2, button: "left", clickCount: 1 });
await sleep(200);
await ev("toggleFullscreen()");
await sleep(700);
const domOn = await ev("!!document.fullscreenElement");
if (!domOn) {
  skip("f enters DOM fullscreen", "this browser refused requestFullscreen (headless cannot)");
} else {
  check("f enters fullscreen", domOn === true, await meta());
  await key("Escape", "Escape", 27);
  await sleep(700);
  const afterDom = JSON.parse(await meta());
  check("Esc leaves the DOM fullscreen", afterDom.dom === false, JSON.stringify(afterDom));
  check("and the window is its normal size again",
        await ev("window.innerWidth < screen.width || window.innerHeight < screen.height"),
        JSON.stringify(afterDom));
}

/* ---- the window-manager fullscreen that F11 gives (KWin) ---- */
if (!hasKwin) {
  skip("Esc leaves the window-manager fullscreen", "no KWin here (needs WAYLAND_DISPLAY and qdbus6)");
} else {
  const caption = info.title;                 // "kehys — <folder>"
  await kwinFullscreen(caption, true);
  let full = false;
  for (let i = 0; i < 20 && !full; i++) {
    await sleep(200);
    full = await ev("window.innerWidth >= screen.width && window.innerHeight >= screen.height");
  }
  check("a window-manager fullscreen (F11) covers the screen", full, await meta());
  await key("Escape", "Escape", 27);
  let left = false;
  for (let i = 0; i < 20 && !left; i++) {
    await sleep(200);
    left = await ev("window.innerWidth < screen.width || window.innerHeight < screen.height");
  }
  check("Esc leaves the window-manager fullscreen", left, await meta());
  check("and it stays out (no second Esc needed)", await ev("!document.fullscreenElement") === true,
        await meta());

  // `f` on a window that is already compositor-fullscreen toggles it back out.
  await kwinFullscreen(caption, true);
  for (let i = 0; i < 20; i++) {
    await sleep(200);
    if (await ev("window.innerWidth >= screen.width && window.innerHeight >= screen.height")) break;
  }
  await key("f", "KeyF", 70);
  let off = false;
  for (let i = 0; i < 20 && !off; i++) {
    await sleep(200);
    off = await ev("window.innerWidth < screen.width || window.innerHeight < screen.height");
  }
  check("f toggles a window-manager fullscreen off too", off, await meta());
}

/* the viewer is still alive and usable after all of that */
await key("ArrowRight", "ArrowRight", 39);
await sleep(400);
check("the viewer still pages afterwards", (await ev("document.querySelectorAll('.cell').length")) > 0,
      await ev("document.querySelectorAll('.cell').length"));

// Leave the window as it was found, whatever failed above.
await ev("(document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : 0)");
if (hasKwin) { try { await kwinFullscreen(info.title, false); } catch (e) {} }
await sleep(400);

console.log("");
console.log(fails ? `${fails} FAILED` + (skips ? ` (${skips} skipped)` : "")
                  : `FULLSCREEN PROBE PASSED` + (skips ? ` (${skips} skipped)` : ""));
ws.close();
process.exit(fails ? 1 : 0);
