#!/usr/bin/env python3
"""Check the multi-window / close / reload behaviour of kehys with a fake browser.

The fake browser behaves like the viewer page: it records its argv (so the test can see
which --user-data-dir it was given) and its pid, then keeps hitting the server so kehys
counts it as a live client. "Closing the window" = killing that process; "reloading" =
a close beacon followed at once by a document load.
"""
from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request

KEHYS = os.environ.get("KEHYS_BIN") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "kehys")
ROOT = tempfile.mkdtemp(prefix="kehys-multi-")
FAKE = os.path.join(ROOT, "fake-browser.sh")
LOG = os.path.join(ROOT, "fake.log")

ONEPING_SRC = """#!/bin/sh
# behaves like a window whose background timers are throttled: one check-in, then quiet
echo "PID $$ ARGS $*" >> "$FAKE_LOG"
url=""
for a in "$@"; do
  case "$a" in
    --app=http*) url="${a#--app=}" ;;
  esac
done
[ -n "$url" ] && curl -s -o /dev/null "${url}api/list"
sleep 60
"""

FAKE_SRC = """#!/bin/sh
echo "PID $$ ARGS $*" >> "$FAKE_LOG"
url=""
for a in "$@"; do
  case "$a" in
    --app=http*) url="${a#--app=}" ;;
  esac
done
while [ -n "$url" ]; do
  curl -s -o /dev/null "${url}api/list" 2>/dev/null
  sleep 1
done
"""


def make_pics(name: str, n: int) -> str:
    folder = os.path.join(ROOT, name)
    os.makedirs(folder, exist_ok=True)
    from PIL import Image
    for i in range(n):
        Image.new("RGB", (640, 360), (30 * i % 255, 90, 160)).save(
            os.path.join(folder, f"{i:02d}.jpg"), quality=70)
    return folder


def start(folder: str, idle: int = 60):
    env = dict(os.environ, FAKE_LOG=LOG)
    proc = subprocess.Popen(
        [sys.executable, KEHYS, "--browser", FAKE, "--idle", str(idle), folder],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    url = None
    deadline = time.time() + 20
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        if "->" in line:
            url = line.rsplit("->", 1)[1].strip()
            break
    return proc, url


def api_list(url: str) -> dict:
    with urllib.request.urlopen(url + "api/list", timeout=5) as r:
        return json.load(r)


def post_close(url: str, token: str) -> None:
    req = urllib.request.Request(url + "close?t=" + token, data=b"", method="POST")
    urllib.request.urlopen(req, timeout=5).read()


def alive(proc) -> bool:
    return proc.poll() is None


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def wait_dead(pid: int, timeout: float = 5.0) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        if not pid_alive(pid):
            return True
        time.sleep(0.2)
    return not pid_alive(pid)


def main() -> int:
    with open(FAKE, "w") as fh:
        fh.write(FAKE_SRC)
    os.chmod(FAKE, 0o755)

    failures = []

    def check(name, ok, detail=""):
        print(f"{'PASS' if ok else 'FAIL'}  {name}{(' — ' + detail) if detail else ''}")
        if not ok:
            failures.append(name)

    def argv_for(profile_contains: str):
        out = []
        for line in open(LOG):
            if line.startswith("PID "):
                parts = line.split()
                out.append((int(parts[1]), line))
        return out

    a_dir = make_pics("topic-a", 4)
    b_dir = make_pics("topic-b", 4)

    proc_a, url_a = start(a_dir)
    proc_b, url_b = start(b_dir)
    check("both instances answered with a URL", bool(url_a and url_b), f"{url_a} / {url_b}")
    time.sleep(2.5)

    lines = [l for l in open(LOG) if l.startswith("PID ")]
    profiles = []
    for l in lines:
        for f in l.split():
            if f.startswith("--user-data-dir="):
                profiles.append(f.split("=", 1)[1])
    check("two different --user-data-dir profiles", len(set(profiles)) >= 2,
          f"{len(set(profiles))} distinct of {len(profiles)}")

    la, lb = api_list(url_a), api_list(url_b)
    check("separate ports / independent manifests",
          url_a != url_b and la.get("token") != lb.get("token"))

    # pick the fake-browser pid of each instance by the profile it was started with
    by_profile = {}
    for l in lines:
        pid = int(l.split()[1])
        for f in l.split():
            if f.startswith("--user-data-dir="):
                by_profile[f.split("=", 1)[1]] = pid
    pid_a = by_profile.get(profiles[0]) if profiles else None
    pid_b = by_profile.get(profiles[1]) if len(profiles) > 1 else None
    check("both fake browsers are running", bool(pid_a and pid_b and pid_alive(pid_a) and pid_alive(pid_b)),
          f"{pid_a} {pid_b}")

    # 3. window A closes: the fake stops pinging, the pagehide beacon arrives, the grace
    #    expires and A exits (not instantly, not after the idle timeout)
    os.kill(pid_a, signal.SIGKILL)
    time.sleep(0.3)
    t_close = time.time()
    post_close(url_a, la["token"])
    while time.time() - t_close < 12 and alive(proc_a):
        time.sleep(0.25)
    dt = time.time() - t_close
    check("A exits after the close beacon", not alive(proc_a), f"{dt:.1f}s")
    check("A's grace honoured (4-9 s, not instant, not the 60 s idle)", 4.0 <= dt <= 9.0, f"{dt:.1f}s")

    # 4. the browser child dies with the server (PR_SET_PDEATHSIG): kill B's server hard
    proc_b.send_signal(signal.SIGKILL)
    time.sleep(0.5)
    check("B's browser child dies with the server", wait_dead(pid_b, 3.0), f"pid {pid_b}")
    check("B exited", not alive(proc_b))

    # 4b. a window in the background: its pings stop (throttled timers) but the browser
    #     process is still there, so the idle timeout must NOT close it
    oneping = os.path.join(ROOT, "oneping-browser.sh")
    with open(oneping, "w") as fh:
        fh.write(ONEPING_SRC)
    os.chmod(oneping, 0o755)
    d_dir = make_pics("topic-d", 2)
    env = dict(os.environ, FAKE_LOG=LOG)
    proc_d = subprocess.Popen(
        [sys.executable, KEHYS, "--browser", oneping, "--idle", "3", d_dir],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    url_d = None
    end = time.time() + 20
    while time.time() < end:
        line = proc_d.stdout.readline()
        if "->" in line:
            url_d = line.rsplit("->", 1)[1].strip()
            break
    check("silent-window kehys started", bool(url_d), str(url_d))
    time.sleep(7)                       # well past --idle 3
    check("idle timeout ignored while the window is alive", alive(proc_d))
    # the window is closed now: kill the fake browser process
    for l in open(LOG):
        if l.startswith("PID ") and "oneping" not in l:
            pass
    pids_d = []
    for line in open(LOG):
        if line.startswith("PID "):
            pids_d.append(int(line.split()[1]))
    # the newest fake pid belongs to this kehys
    if pids_d:
        try:
            os.kill(pids_d[-1], signal.SIGKILL)
        except OSError:
            pass
    t = time.time()
    while time.time() - t < 8 and alive(proc_d):
        time.sleep(0.25)
    check("exits once the window is gone", not alive(proc_d), f"{time.time() - t:.1f}s")
    if alive(proc_d):
        proc_d.kill()

    # 5. reload keeps the server: close beacon followed straight away by a document load
    c_dir = make_pics("topic-c", 3)
    proc_c, url_c = start(c_dir)
    time.sleep(2.0)
    lc = api_list(url_c)
    post_close(url_c, lc["token"])
    urllib.request.urlopen(url_c, timeout=5).read()   # the reloaded document's GET /
    time.sleep(7)
    check("reload (beacon + load) keeps C alive", alive(proc_c))

    # 6. and a real close still exits
    lines = [l for l in open(LOG) if l.startswith("PID ")]
    pid_c = None
    for l in lines:
        if any(f.startswith("--user-data-dir=") for f in l.split()):
            pid_c = int(l.split()[1]) if ("topic-c" in l or pid_c is None) else pid_c
    # kill every fake browser whose pid is still alive except none of A/B remain
    for l in lines:
        pid = int(l.split()[1])
        if pid_alive(pid):
            os.kill(pid, signal.SIGKILL)
    time.sleep(0.3)
    post_close(url_c, lc["token"])
    t = time.time()
    while time.time() - t < 12 and alive(proc_c):
        time.sleep(0.25)
    check("C exits on a real close", not alive(proc_c), f"{time.time() - t:.1f}s")

    for p in (proc_a, proc_b, proc_c):
        if alive(p):
            p.kill()
    shutil.rmtree(ROOT, ignore_errors=True)
    print("\n%d failed" % len(failures) if failures else "\nall passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
