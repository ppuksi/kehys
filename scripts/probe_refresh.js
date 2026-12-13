/** Does the viewer notice pictures landing on disk while it is open?
 *
 *  Reads the page's own state before and after touching the folder, so the answer is
 *  measured rather than assumed. Run it against a build with poll_folder disabled and
 *  every check must fail, which is what makes passing mean something.
 */
const fs = require("fs");
const path = require("path");

const PORT = process.argv[2] || "9333";
const VIEWER = process.argv[3];
const DIR = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (label, cond, detail = "") => {
  results.push(cond);
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${cond ? "" : `   [${detail}]`}`);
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
    if (r.result?.exceptionDetails) console.log("page error", JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    return r.result?.result?.value;
  };
  const snapshot = async () => JSON.parse(await ev(`JSON.stringify({
    gen: state.gen, total: state.total, names: state.names.length,
    nameList: state.names.slice(0, 8),
    pages: state.pages.length, page: state.page,
    firstOnPage: state.names[state.pages[state.page] ? state.pages[state.page].start : 0],
    imgs: document.querySelectorAll('img').length,
    hint: (document.getElementById('hint') || {}).textContent || '',
  })`));

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride",
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: VIEWER });
  await sleep(3500);

  const before = await snapshot();
  console.log("before:", JSON.stringify(before));

  // A picture arrives, the way a render would: a new file in the folder.
  const source = fs.readdirSync(DIR).find((n) => n.endsWith(".jpg"));
  fs.copyFileSync(path.join(DIR, source), path.join(DIR, "zz_new_coin.jpg"));
  await sleep(7000);
  const afterAdd = await snapshot();
  console.log("after add:", JSON.stringify(afterAdd));
  check("a new picture is noticed", afterAdd.total === before.total + 1,
        `${before.total} -> ${afterAdd.total}`);
  check("the folder's generation moved", afterAdd.gen !== before.gen,
        `${before.gen} -> ${afterAdd.gen}`);
  check("the page says so", /new on disk/.test(afterAdd.hint), afterAdd.hint);

  // A picture leaves.
  fs.unlinkSync(path.join(DIR, "zz_new_coin.jpg"));
  await sleep(7000);
  const afterRemove = await snapshot();
  console.log("after remove:", JSON.stringify(afterRemove));
  check("a deleted picture is noticed", afterRemove.total === afterAdd.total - 1,
        `${afterAdd.total} -> ${afterRemove.total}`);
  check("the generation moved again when it went", afterRemove.gen !== afterAdd.gen,
        `${afterAdd.gen} -> ${afterRemove.gen}`);
  check("the hint says it went", /gone from disk|folder changed/.test(afterRemove.hint),
        afterRemove.hint);

  // A rename is neither of the above and must still count.
  fs.renameSync(path.join(DIR, source), path.join(DIR, "zz_renamed.jpg"));
  await sleep(7000);
  const afterRename = await snapshot();
  console.log("after rename:", JSON.stringify(afterRename));
  const renamedSeen = afterRename.nameList.includes("zz_renamed.jpg")
                      && !afterRename.nameList.includes(source);
  check("a renamed picture is noticed", renamedSeen,
        JSON.stringify(afterRename.nameList));
  check("the generation moved on the rename", afterRename.gen !== afterRemove.gen,
        `${afterRemove.gen} -> ${afterRename.gen}`);
  fs.renameSync(path.join(DIR, "zz_renamed.jpg"), path.join(DIR, source));

  const failed = results.filter((r) => !r).length;
  console.log(`\n${failed ? `${failed} FAILED` : "ALL REFRESH CHECKS PASSED"}`);
  ws.close();
  process.exit(failed ? 1 : 0);
})();
