"""Interleaving controls for the index-keyed caches.

The first two tests force the exact moment an audit walked through, rather than hoping for it:

  * a sizing pass whose re-sort lands between "the epoch was fine" and "write the cache"
  * a verify pass whose re-sort lands between measuring the file and caching the result
and the third covers the anchor: "you came in here" is a file, so it must follow the file.

All three fail on a build where the guard sits outside the lock, or is absent.
`KEHYS_SRC=<path>` points the file at a copy of the program.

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

fails = []


def check(label, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + label + ("" if ok else f"   [{detail}]"))
    if not ok:
        fails.append(label)


def load_module():
    loader = importlib.machinery.SourceFileLoader("kehys_mod", SRC)
    spec = importlib.util.spec_from_loader("kehys_mod", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


class Opts:
    per_page = 6
    min_fill = 0.85
    layout = "legacy"
    recursive = False
    sort = "name"
    idle = 0
    shrink = 0
    opener = ""
    files_only = True


def make_state(mod, root, count=40):
    from PIL import Image
    imgs = os.path.join(root, "imgs")
    os.makedirs(imgs, exist_ok=True)
    for i in range(count):
        w, h = 40 + (count - i) * 10, 30      # name order opposite to size order
        Image.new("RGB", (w, h), (i * 5, 40, 90)).save(os.path.join(imgs, f"f{i:02d}.png"))
    os.environ["XDG_CACHE_HOME"] = os.path.join(root, "cache")
    os.environ["XDG_CONFIG_HOME"] = os.path.join(root, "config")
    files = [os.path.join(imgs, f) for f in sorted(os.listdir(imgs))]
    return mod.State(files, Opts())


class TriggerLock:
    """The real lock, except that the first time it is entered after `arm()` it runs
    `action()` before acquiring. That is the sub-millisecond window in question."""

    def __init__(self, real):
        self.real = real
        self.action = None
        self.armed = False
        self.fired = False
        self.skip = 0          # how many entries to let through before firing

    def arm(self, action, after=0):
        """Run `action()` before the (after + 1)-th acquisition from now on."""
        self.action = action
        self.armed = True
        self.skip = after

    def __enter__(self):
        if self.armed and not self.fired:
            if self.skip > 0:
                self.skip -= 1
            else:
                self.fired = True
                self.action()
        self.real.acquire()
        return self

    def __exit__(self, *exc):
        self.real.release()
        return False


def main():
    mod = load_module()

    # ------------------------------------------------ the sizing pass, exactly -----
    root = tempfile.mkdtemp(prefix="kehys-interleave-size-")
    state = make_state(mod, root)
    lock = TriggerLock(state._lock)
    state._lock = lock
    real_map = state.pool.map

    def slow_map(fn, iterable):
        items = list(iterable)
        result = real_map(fn, items)
        lock.arm(lambda: state.resort("size"))     # re-sort just before the cache write
        return result

    state.pool.map = slow_map
    served = state.dims_range(0, len(state.files))
    served_any = sum(1 for d in served if d[0])
    check("a re-sort between the epoch check and the write poisons nothing",
          served_any == 0, f"{served_any} numbers served for the old order")

    state.pool.map = real_map
    fresh = state.dims_range(0, len(state.files))
    truth = [[mod.dimensions(p)[0], mod.dimensions(p)[1]] for p in state.files]
    wrong = sum(1 for a, b in zip(fresh, truth) if a != b)
    check("and the next pass fills them correctly", wrong == 0, f"{wrong} wrong")

    # ------------------------------------------------ the verify pass, exactly -----
    root = tempfile.mkdtemp(prefix="kehys-interleave-verify-")
    state2 = make_state(mod, root, count=8)
    lock2 = TriggerLock(state2._lock)
    state2._lock = lock2
    state2._dims[0] = (1, 1, 12345)                # stale stamp, so verify() re-measures
    # verify() now resolves the path under the lock first (H), so the re-sort has to land on
    # the second acquisition: after the path is taken, before the result is cached. That is
    # the window the guard is about -- a re-sort between the path and the write.
    lock2.arm(lambda: state2.resort("size"), after=1)
    state2.verify([0])
    # resort() cleared the cache; a guarded write leaves index 0 empty, an unguarded one
    # fills it with the dimensions of the file that used to be there
    stored = state2._dims.get(0)
    check("a verify answer about the old order is not cached", stored is None, f"cached {stored}")

    # ------------------------------------------------------------- the anchor -----
    root = tempfile.mkdtemp(prefix="kehys-anchor-")
    state3 = make_state(mod, root, count=12)
    wanted = state3.files[5]
    state3.start_index = 5
    state3.start_anchor = True
    state3.anchor_path = wanted
    state3.resort("size")
    check("the anchor follows its file across a re-sort",
          state3.files[state3.start_index] == wanted,
          f"{state3.files[state3.start_index]} vs {wanted}")
    check("and it is still an anchor", state3.start_anchor is True, state3.start_anchor)

    # ------------------------------------------------------ the manifest snapshot --
    # Names and ids are two arrays built from one list. Reading the list twice could pair a
    # name from the old order with an id from the new one; the trigger fires a list change
    # (one file gone, ids rebuilt) on the manifest's own lock acquisition.
    root = tempfile.mkdtemp(prefix="kehys-manifest-")
    state4 = make_state(mod, root, count=8)
    lock4 = TriggerLock(state4._lock)
    state4._lock = lock4

    def drop_one():
        state4.files = state4.files[1:]
        state4.reindex_ids()

    lock4.arm(drop_one)
    man = state4.manifest()
    by_name = {os.path.basename(p): mod.file_id(p) for p in state4.files}
    aligned = (len(man["files"]) == len(man["ids"]) == man["total"]
               and all(ident and by_name.get(name) == ident
                       for name, ident in zip(man["files"], man["ids"])))
    check("a list change on the manifest's lock is seen whole, not half", lock4.fired and aligned,
          f"fired={lock4.fired} files={len(man['files'])} ids={man['ids'][:3]}")

    print("")
    print(f"{len(fails)} FAILED" if fails else "INTERLEAVE CONTROLS PASSED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
