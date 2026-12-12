#!/usr/bin/env python3
"""End-to-end test of the folio server, no browser needed.

Covers the things that would otherwise be discovered by a user: dimensions streaming,
the repair of a re-exported image (the cache's size stamp), the metadata payload, and
the token gate in front of the mutating routes.

    python3 scripts/test_server.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from PIL import Image

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOLIO = os.path.join(HERE, "folio")
fails: list[str] = []


def check(label, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + label + ("" if cond else f"   [{detail}]"))
    if not cond:
        fails.append(label)


def call(url, method="GET", token=None):
    req = urllib.request.Request(url, method=method)
    if token:
        req.add_header("X-Folio-Token", token)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def main() -> int:
    if not os.path.exists(FOLIO):
        print(f"no folio binary next to the tests ({FOLIO})")
        return 2

    tmp = tempfile.mkdtemp(prefix="folio-test-")
    wide = os.path.join(tmp, "a_wide.jpg")
    tall = os.path.join(tmp, "b_tall.jpg")
    Image.new("RGB", (1600, 900), (30, 40, 50)).save(wide, quality=85)
    Image.new("RGB", (800, 1200), (50, 40, 30)).save(tall, quality=85)
    Image.new("RGB", (1000, 1000), (10, 90, 60)).save(os.path.join(tmp, "c_square.jpg"),
                                                     quality=85)
    with open(os.path.join(tmp, "d_broken.jpg"), "wb") as fh:
        fh.write(b"not an image at all" * 100)

    proc = subprocess.Popen([sys.executable, FOLIO, "--no-open", "--idle", "60", tmp],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            env={**os.environ,
                                 "XDG_CACHE_HOME": os.path.join(tmp, "cache")})
    base = None
    try:
        deadline = time.time() + 20
        while time.time() < deadline:
            line = proc.stdout.readline()
            if not line:
                break
            if "http://127.0.0.1:" in line:
                base = line.split("->")[-1].strip()
                break
        check("server started", base is not None, "no URL printed")

        if base:
            status, body = call(base + "api/list")
            manifest = json.loads(body) if status == 200 else {}
            check("manifest served", status == 200, status)
            check("manifest lists the 4 files", manifest.get("total") == 4, manifest.get("total"))
            check("manifest carries a session token", len(manifest.get("token", "")) >= 16,
                  manifest.get("token"))

            status, body = call(base + "api/dims?s=0&n=3")
            dims = json.loads(body).get("dims") if status == 200 else []
            check("dims for all three files", dims == [[1600, 900], [800, 1200], [1000, 1000]],
                  dims)

            # Re-export the tall file as a landscape one: same path, new geometry.
            Image.new("RGB", (1200, 400), (90, 10, 10)).save(tall, quality=85)
            status, body = call(base + "api/verify?i=1")
            fixed = json.loads(body).get("fixed", {}) if status == 200 else {}
            check("verify notices the re-export", fixed.get("1") == [1200, 400], fixed)
            status, body = call(base + "api/dims?s=0&n=3")
            dims = json.loads(body).get("dims") if status == 200 else []
            check("dims follow the repair", dims[1] == [1200, 400], dims)

            status, body = call(base + "api/meta?i=1")
            meta = json.loads(body) if status == 200 else {}
            check("metadata has size and type",
                  meta.get("w") == 1200 and meta.get("h") == 400 and meta.get("format") == "JPEG",
                  meta)

            # A file Pillow cannot open must not be reported as 3x2 pixels.
            status, body = call(base + "api/meta?i=3")
            broken_meta = json.loads(body) if status == 200 else {}
            check("unreadable file reports no pixels", "w" not in broken_meta, broken_meta)

            # The image route revalidates instead of caching for an hour: a re-export
            # has to appear on the next page turn.
            req = urllib.request.Request(base + "img/0")
            with urllib.request.urlopen(req, timeout=15) as r:
                etag = r.headers.get("ETag")
                ctype = r.headers.get("Content-Type")
            check("img sends an ETag", bool(etag), etag)
            check("img is revalidated, not cached", "no-cache" in (r.headers.get("Cache-Control") or ""),
                  r.headers.get("Cache-Control"))
            req = urllib.request.Request(base + "img/0")
            req.add_header("If-None-Match", etag or "")
            try:
                with urllib.request.urlopen(req, timeout=15) as r2:
                    code = r2.status
            except urllib.error.HTTPError as exc:
                code = exc.code
            check("img answers 304 to its own ETag", code == 304, code)

            # DNS rebinding: a foreign Host must not read the folder.
            req = urllib.request.Request(base + "api/list")
            req.add_header("Host", "evil.example")
            try:
                with urllib.request.urlopen(req, timeout=15) as r3:
                    code = r3.status
            except urllib.error.HTTPError as exc:
                code = exc.code
            check("foreign Host cannot read the API", code == 403, code)

            status, _ = call(base + "quit")
            check("GET /quit is gone", status == 404, status)
            status, _ = call(base + "open/0")
            check("GET /open is gone", status == 404, status)
            status, _ = call(base + "quit", method="POST")
            check("POST /quit without a token is refused", status == 403, status)
            status, _ = call(base + "open/0", method="POST")
            check("POST /open without a token is refused", status == 403, status)

            # the pagehide beacon sends the token in the query string, and a header token
            # is accepted too: /open/99 proves the token passes without launching anything
            status, _ = call(base + "open/99", method="POST", token=manifest.get("token"))
            check("POST /open with a header token is accepted (bad index rejected)",
                  status == 400, status)

            status, _ = call(base + "quit?t=" + manifest.get("token", ""), method="POST")
            check("POST /quit with ?t= is accepted", status == 200, status)
            for _ in range(50):
                if proc.poll() is not None:
                    break
                time.sleep(0.1)
            check("server exits when told to", proc.poll() is not None)
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)

    print()
    if fails:
        print(f"{len(fails)} FAILED: " + ", ".join(fails))
        return 1
    print("ALL SERVER TESTS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
