#!/usr/bin/env python3
"""Smoke test of the kehys /pick route: the page posts picks -> the server forwards them
to the hook (kehook) and the manifest advertises pickHook + dir."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

KEHYS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "kehys")
HOOK = "http://127.0.0.1:8795/pick"


def main() -> int:
    root = tempfile.mkdtemp(prefix="kehys-pick-")
    src = os.path.expanduser("~/.cache/kehook")
    got = 0
    for name in os.listdir(src)[:1]:
        d = os.path.join(src, name)
        if os.path.isdir(d):
            for f in sorted(os.listdir(d))[:3]:
                if f.lower().endswith((".jpg", ".jpeg", ".png")):
                    shutil.copy(os.path.join(d, f), os.path.join(root, f))
                    got += 1
    if not got:
        print("no sample pictures found"); return 1

    proc = subprocess.Popen([sys.executable, KEHYS, "--no-open", "--pick-hook", HOOK,
                             "--idle", "30", root],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    url = None
    end = time.time() + 20
    while time.time() < end:
        line = proc.stdout.readline()
        if "http://127.0.0.1:" in line:
            m = re.search(r"http://127\.0\.0\.1:\d+/", line)
            if m:
                url = m.group(0); break
    if not url:
        print("no url from kehys"); proc.kill(); return 1
    print("kehys:", url)

    manifest = json.load(urllib.request.urlopen(url + "api/list", timeout=10))
    print("pickHook:", manifest.get("pickHook"), "| dir:", manifest.get("dir"))
    assert manifest.get("pickHook") == HOOK, "pickHook not advertised"
    assert manifest.get("dir") == root, "dir not advertised"

    names = manifest["files"][:2]
    body = json.dumps({"picks": names, "commit": False}).encode()
    req = urllib.request.Request(url + "pick?t=" + manifest["token"], data=body,
                                 headers={"Content-Type": "application/json"})
    out = json.load(urllib.request.urlopen(req, timeout=30))
    print("pick echo ->", out)

    # now a commit post against the real kehook (will be refused for want of meta, which is
    # the correct answer for a temp folder that kehook never made)
    body = json.dumps({"picks": names, "commit": True}).encode()
    req = urllib.request.Request(url + "pick?t=" + manifest["token"], data=body,
                                 headers={"Content-Type": "application/json"})
    out2 = json.load(urllib.request.urlopen(req, timeout=60))
    print("pick commit ->", out2)

    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
    shutil.rmtree(root, ignore_errors=True)
    print("ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
