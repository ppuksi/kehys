"""Server-side half of the re-sort race: an in-flight sizing pass must not poison the cache.

`probe_sortrace.js` proves the *page* discards a late answer. This proves the *server* does not
store one: `dims_range()` measured paths under the old indices, and after a `resort()` those
indices mean different files. Loaded in-process so the ordering can be forced deterministically.

    python3 scripts/test_sortrace_server.py
"""
import importlib.machinery
import importlib.util
import os
import sys
import tempfile
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.environ.get("KEHYS_SRC") or os.path.join(ROOT, "kehys")   # KEHYS_SRC: negative control


def load_module():
    loader = importlib.machinery.SourceFileLoader("kehys_mod", SRC)
    spec = importlib.util.spec_from_loader("kehys_mod", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


fails = []


def check(label, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + label + ("" if ok else f"   [{detail}]"))
    if not ok:
        fails.append(label)


def main():
    from PIL import Image
    mod = load_module()
    tmp = tempfile.mkdtemp(prefix="kehys-sortrace-")
    # names sort one way, sizes the other, so a re-sort really re-indexes
    for i in range(40):
        w, h = 40 + i * 10, 30
        Image.new("RGB", (w, h), (i * 5, 40, 90)).save(
            os.path.join(tmp, f"f{i:02d}.png"))
    files = [os.path.join(tmp, f) for f in sorted(os.listdir(tmp))]

    class Opts:
        per_page = 6
        min_fill = 0.85
        recursive = False
        sort = "name"
        idle = 0
        shrink = 0
        opener = ""
        files_only = True

    os.environ["XDG_CACHE_HOME"] = os.path.join(tmp, "cache")
    os.environ["XDG_CONFIG_HOME"] = os.path.join(tmp, "config")
    state = mod.State(files, Opts())

    # Make the measurement pass slow enough to interrupt, without touching the real code path.
    real_map = state.pool.map

    def slow_map(fn, iterable):
        items = list(iterable)
        time.sleep(0.4)
        return real_map(fn, items)

    state.pool.map = slow_map

    results = {}

    def pass_one():
        results["dims"] = state.dims_range(0, len(files))

    thread = threading.Thread(target=pass_one)
    thread.start()
    time.sleep(0.1)                      # the pass has captured the old paths by now
    state.resort("size")
    thread.join()

    truth = []
    for path in state.files:
        w, h = mod.dimensions(path)
        truth.append([w, h])
    served = state.dims_range(0, len(files))
    wrong = sum(1 for a, b in zip(truth, served) if a[0] and b[0] and a != b)
    check("a sizing pass that spans a re-sort reports nothing for the old order",
          wrong == 0, f"{wrong} of {len(truth)} wrong")

    state.pool.map = real_map
    clean = state.dims_range(0, len(files))
    wrong2 = sum(1 for a, b in zip(truth, clean) if a != b)
    check("the next pass fills them correctly", wrong2 == 0, f"{wrong2} wrong")
    check("and the cache is not holding the old order",
          all(state._dims.get(i, (0, 0))[0] in (0, truth[i][0]) for i in range(len(truth))),
          "a stale entry survived")

    print("")
    print(f"{len(fails)} FAILED" if fails else "SORT RACE (SERVER) PASSED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
