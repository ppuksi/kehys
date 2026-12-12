#!/usr/bin/env python3
"""Extract the layout JS from folio and assert the packing rules in node.

Reads the folio right next to this script, so the test can never drift from the tool.
"""
import os
import pathlib
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = pathlib.Path(os.path.join(HERE, "folio"))
src = SRC.read_text()
start = src.index("function layoutPage(")
end = src.index("/* ---------------------------------------------------------------- viewer --")
js = src[start:end]

harness = js + r"""
const W = 1600, H = 900, GAP = 8;
let _id = 0;
function mk(w, h, n) { return Array.from({length:n}, () => ({idx:_id++, name:"x", w, h})); }
function perPage(items, maxPer=6, minFill=0.85) {
  return planPages(items, W, H, GAP, maxPer, minFill).map(p => p.n);
}
let fails = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "PASS " : "FAIL ") + label.padEnd(30) + " got=" + JSON.stringify(got) +
              (ok ? "" : "  want=" + JSON.stringify(want)));
}
check("square 1024x1024 x6", perPage(mk(1024,1024,6)), [2,2,2]);
check("tall 2:3 x7",         perPage(mk(1000,1500,7)), [3,3,1]);
check("tall 9:16 x15",       perPage(mk(928,1664,15)), [3,3,3,3,3]);
check("wide 16:9 x4",        perPage(mk(1600,900,4)),  [1,1,1,1]);
check("pano 4:1 x4",         perPage(mk(2400,600,4)),  [2,2]);
check("strip 1:3 x7",        perPage(mk(500,1500,7)),  [5,2]);
check("strip 1:3 cap 4",     perPage(mk(500,1500,7), 4), [4,3]);
check("cap 2 on tall",       perPage(mk(1000,1500,6), 2), [2,2,2]);
check("pack looser (0.70)",  perPage(mk(928,1664,15), 6, 0.70), [4,4,4,3]);
{
  const items = mk(1000,1500,4).concat(mk(1500,1000,4), mk(1024,1024,4), mk(2400,600,2));
  const pages = planPages(items, W, H, GAP, 6, 0.85);
  let badAspect = 0, notOptimal = 0, covered = 0;
  for (const p of pages) {
    covered += p.n;
    let area = 0;
    for (const row of p.lay.cellRows) for (const c of row.cells) {
      const it = items.find(x => x.idx === c.idx);
      if (Math.abs((c.w / c.h) - (it.w / it.h)) > 1e-6) badAspect++;
      area += c.w * c.h;
    }
    const fill = area / (W * H);
    if (fill < 0.85 - 1e-9) {
      const more = items.slice(p.start, p.start + p.n + 1);
      if (more.length > p.n && layoutPage(more, W, H, GAP, [more.length]).fill > fill + 1e-9) notOptimal++;
    }
  }
  check("aspect preserved (mixed)", badAspect, 0);
  check("fill rule honoured (mixed)", notOptimal, 0);
  check("every image paged once", covered, items.length);
  console.log("   mixed pages: " + pages.map(p => p.n).join(",") +
              "  fills: " + pages.map(p => Math.round(p.lay.fill*100) + "%").join(","));
}
console.log(fails ? "FAILURES: " + fails : "ALL LAYOUT TESTS PASSED");
process.exit(fails ? 1 : 0);
"""

out = subprocess.run(["node", "-e", harness], capture_output=True, text=True)
print(out.stdout, end="")
print(out.stderr, end="", file=sys.stderr)
sys.exit(out.returncode)
