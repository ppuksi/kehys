#!/usr/bin/env python3
"""Extract the layout JS from kehys and assert the three page rules in node.

Reads the kehys right next to this script, so the test can never drift from the tool.
The three rules: legacy (the 0.31 minFill ladder, unchanged), count (exact perPage in the
new solver) and auto (the solver picks the count per page).
"""
import os
import pathlib
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = pathlib.Path(os.path.join(HERE, "kehys"))
src = SRC.read_text()
start = src.index("/* ---------------------------------------------------------------- layout --")
end = src.index("/* ---------------------------------------------------------------- viewer --")
js = src[start:end]

harness = js + r"""
const W = 1600, H = 900, GAP = 8;
let _id = 0;
function mk(w, h, n) { return Array.from({length:n}, () => ({idx:_id++, name:"x", w, h})); }
function mkList(dims) { return dims.map(([w, h]) => ({idx:_id++, name:"x", w, h})); }
function pages(items, mode, maxPer=6, minFill=0.85) {
  return planPages(items, W, H, GAP, maxPer, minFill, mode);
}
function ns(ps) { return ps.map(p => p.n); }
function sp(ps) { return ps.map(p => p.lay.splits.join("+")); }
let fails = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "PASS " : "FAIL ") + label.padEnd(32) + " got=" + JSON.stringify(got) +
              (ok ? "" : "  want=" + JSON.stringify(want)));
}

/* ---- legacy: the 0.31 ladder, must not have moved ---- */
check("legacy square 1024x1024 x6", ns(pages(mk(1024,1024,6), "legacy")), [2,2,2]);
check("legacy tall 2:3 x7",          ns(pages(mk(1000,1500,7), "legacy")), [3,3,1]);
check("legacy tall 9:16 x15",        ns(pages(mk(928,1664,15), "legacy")), [3,3,3,3,3]);
check("legacy wide 16:9 x4",         ns(pages(mk(1600,900,4), "legacy")),  [1,1,1,1]);
check("legacy pano 4:1 x4",          ns(pages(mk(2400,600,4), "legacy")),  [2,2]);
check("legacy strip 1:3 x7",         ns(pages(mk(500,1500,7), "legacy")),  [5,2]);
check("legacy strip 1:3 cap 4",      ns(pages(mk(500,1500,7), "legacy", 4)), [4,3]);
check("legacy cap 2 on tall",        ns(pages(mk(1000,1500,6), "legacy", 2)), [2,2,2]);
check("legacy pack looser (0.70)",   ns(pages(mk(928,1664,15), "legacy", 6, 0.70)), [4,4,4,3]);

/* ---- count: the new solver with an exact count ---- */
check("count 16:9 x12 at 4",  ns(pages(mk(1600,900,12), "count", 4)), [4,4,4]);
check("count 16:9 split",     sp(pages(mk(1600,900,12), "count", 4)), ["2+2","2+2","2+2"]);
check("count 5:4 x12 at 6",   ns(pages(mk(1280,1024,12), "count", 6)), [6,6]);
check("count 5:4 split",      sp(pages(mk(1280,1024,12), "count", 6)), ["3+3","3+3"]);
check("count 9:16 x15 at 3",  ns(pages(mk(928,1664,15), "count", 3)), [3,3,3,3,3]);
check("count 1",              ns(pages(mk(1000,1500,4), "count", 1)), [1,1,1,1]);
check("count 9 on 4 images",  ns(pages(mk(1000,1500,4), "count", 9)), [4]);

/* ---- auto: the count chooses itself ---- */
check("auto 16:9 x12",        ns(pages(mk(1600,900,12), "auto")), [4,4,4]);
check("auto 5:4 x12",         ns(pages(mk(1280,1024,12), "auto")), [6,6]);
check("auto 4:3 x12",         ns(pages(mk(4000,3000,12), "auto")), [5,6,1]);
check("auto 3:2 x12",         ns(pages(mk(3000,2000,12), "auto")), [5,6,1]);
check("auto square x6",       ns(pages(mk(1024,1024,6), "auto")), [2,2,2]);
{
  const comics = mkList([[1280,1024],[1280,1024],[900,1400],[1280,1024],[1280,1024],
                         [900,1400],[1280,1024],[1280,1024],[900,1400]]);
  const p = pages(comics, "auto");
  check("auto mixed comics x9", ns(p), [5,2,2]);
  check("auto comics uses columns", p[0].lay.axis, "col");
  const photos = mkList([[3000,2000],[2000,3000],[4000,3000],[1920,1080],[3000,2000],[2000,3000],
                         [4000,3000],[1920,1080],[2000,3000],[3000,2000],[1920,1080],[4000,3000]]);
  check("auto mixed photos x12", ns(pages(photos, "auto")), [5,2,5]);
}

/* ---- invariants of the new solver, both modes, on a mixed fixture ---- */
{
  const dims = [[1000,1500],[1000,1500],[1000,1500],[1000,1500],[1500,1000],[1500,1000],
                [1500,1000],[1500,1000],[1024,1024],[1024,1024],[1024,1024],[1024,1024],
                [2400,600],[2400,600]];
  for (const mode of ["count", "auto"]) {
    const items = mkList(dims);
    const p = pages(items, mode, 4);
    let badAspect = 0, badRow = 0, covered = 0, badCount = 0, lonely = 0;
    p.forEach((pg, k) => {
      covered += pg.n;
      const last = k === p.length - 1;
      if (mode === "count" && !last && pg.n !== 4) badCount++;
      if (mode === "auto" && !last && pg.n < 2) lonely++;
      for (const row of pg.lay.cellRows) {
        const hs = row.cells.map(c => c.h);
        if (pg.lay.axis === "row" && Math.max(...hs) - Math.min(...hs) > 1e-6) badRow++;
        for (const c of row.cells) {
          const it = items.find(x => x.idx === c.idx);
          if (Math.abs((c.w / c.h) - (it.w / it.h)) > 1e-6) badAspect++;
        }
      }
    });
    check(mode + " aspect preserved", badAspect, 0);
    check(mode + " equal heights per row", badRow, 0);
    check(mode + " every image paged once", covered, items.length);
    if (mode === "count") check("count is exact", badCount, 0);
    if (mode === "auto") check("auto never isolates one image", lonely, 0);
  }
}

/* ---- auto's horizon: a page depends only on the AUTO_HORIZON images after it, so the
   pictures on screen do not re-pack while the background sweep measures more of the folder ---- */
{
  const shapes = [[3000,2000],[2000,3000],[4000,3000],[1920,1080],[1280,1024],[900,1400],[2400,600]];
  const items = Array.from({length: 48}, (_, i) => {
    const d = shapes[(i * 3 + 1) % shapes.length];
    return { idx: i, name: "x", w: d[0], h: d[1] };
  });
  const first = (n) => { const p = pages(items.slice(0, n), "auto")[0];
                         return p.n + ":" + p.lay.splits.join("+"); };
  const ref = first(24);
  check("auto horizon: first page is stable", [first(25), first(30), first(48)], [ref, ref, ref]);
}

console.log(fails ? "FAILURES: " + fails : "ALL LAYOUT TESTS PASSED");
process.exit(fails ? 1 : 0);
"""

out = subprocess.run(["node", "-e", harness], capture_output=True, text=True)
print(out.stdout, end="")
print(out.stderr, end="", file=sys.stderr)
sys.exit(out.returncode)
