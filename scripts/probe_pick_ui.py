#!/usr/bin/env python3
"""UI probe for the kehys pick extension: pick bar, badges, keys (slot digit, Enter,
Right Ctrl, Backspace), and no second grab when the window closes after a commit.

needs: kehook running, headless Firefox with --marionette on 2829 (see direct_probe.py),
a kehys folder that has .topic.json labels + .topic.torrent (the Emmanuelle topic).
"""
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request

HOST, PORT = "127.0.0.1", 2829
KEHYS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "kehys")
FOLDER = os.path.expanduser(
    "~/.cache/kehook/emmanuelle-london-14-pack-2011-2013-big--c8efa831d1")
HOOK = "http://127.0.0.1:8795/pick"


class M:
    def __init__(self):
        self.sock = socket.create_connection((HOST, PORT), timeout=180)
        self.buf = b""
        self._id = 0
        self._recv()
    def _recv(self):
        while b":" not in self.buf:
            self.buf += self.sock.recv(4096)
        ln, rest = self.buf.split(b":", 1)
        n = int(ln)
        self.buf = rest
        while len(self.buf) < n:
            self.buf += self.sock.recv(65536)
        pkt, self.buf = self.buf[:n], self.buf[n:]
        return json.loads(pkt.decode())
    def cmd(self, name, params=None):
        self._id += 1
        msg = json.dumps([0, self._id, name, params or {}]).encode()
        self.sock.sendall(str(len(msg)).encode() + b":" + msg)
        r = self._recv()
        if r[2]:
            raise RuntimeError(f"{name}: {str(r[2])[:300]}")
        return r[3]
    def js(self, script):
        return self.cmd("WebDriver:ExecuteScript", {
            "script": script, "args": [], "scriptTimeout": 60000}).get("value")


def journal():
    try:
        out = subprocess.run(["journalctl", "--user", "-u", "kehook", "--since", "2 minutes ago",
                              "--no-pager"], capture_output=True, text=True).stdout
        return out
    except Exception:
        return ""


def main() -> int:
    if not os.path.isdir(FOLDER):
        print("no folder:", FOLDER); return 1
    proc = subprocess.Popen([sys.executable, KEHYS, "--no-open", "--pick-hook", HOOK,
                             "--idle", "60", FOLDER],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    url = None
    end = time.time() + 20
    while time.time() < end:
        line = proc.stdout.readline()
        m = re.search(r"http://127\.0\.0\.1:\d+/", line or "")
        if m:
            url = m.group(0); break
    if not url:
        print("no url"); proc.kill(); return 1
    print("kehys:", url)

    m = M()
    m.cmd("WebDriver:NewSession", {"capabilities": {"alwaysMatch": {"acceptInsecureCerts": True}}})
    m.cmd("WebDriver:SetWindowRect", {"width": 1400, "height": 900})
    m.cmd("WebDriver:Navigate", {"url": url})
    time.sleep(3)

    js0 = r"""
const out = {};
out.bar = (document.getElementById('pickbar') || {}).textContent || null;
out.cells = document.querySelectorAll('.cell').length;
out.badges = document.querySelectorAll('.cell .pnum').length;
return JSON.stringify(out);
"""
    print("initial:", m.js(js0))

    print("digit 3 (slot 3 = a titled picture):", m.js(r"""
window.dispatchEvent(new KeyboardEvent('keydown', {key: '3', code: 'Digit3', bubbles: true}));
return JSON.stringify({bar: (document.getElementById('pickbar')||{}).textContent,
  pickedCells: document.querySelectorAll('.cell.picked').length,
  pickedNums: [...document.querySelectorAll('.cell.picked .pnum')].map((n) => n.textContent)});
"""))
    time.sleep(1.0)

    print("Enter (toggles the hovered/first):", m.js(r"""
window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', bubbles: true}));
return JSON.stringify({bar: (document.getElementById('pickbar')||{}).textContent,
  pickedCells: document.querySelectorAll('.cell.picked').length});
"""))
    print("Enter again (unpick that same one):", m.js(r"""
window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', bubbles: true}));
return JSON.stringify({bar: (document.getElementById('pickbar')||{}).textContent,
  pickedCells: document.querySelectorAll('.cell.picked').length});
"""))
    print("Right Ctrl (toggles again):", m.js(r"""
window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Control', code: 'ControlRight', bubbles: true}));
return JSON.stringify({bar: (document.getElementById('pickbar')||{}).textContent,
  pickedCells: document.querySelectorAll('.cell.picked').length});
"""))
    time.sleep(1.0)

    print("digit 4 too, then Backspace commits:", m.js(r"""
window.dispatchEvent(new KeyboardEvent('keydown', {key: '4', code: 'Digit4', bubbles: true}));
window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Backspace', code: 'Backspace', bubbles: true}));
return JSON.stringify({bar: (document.getElementById('pickbar')||{}).textContent,
  pickedCells: document.querySelectorAll('.cell.picked').length});
"""))
    time.sleep(4)
    print("after commit bar:", m.js("return (document.getElementById('pickbar')||{}).textContent;"))

    # close the page: the beacon must NOT send a second grab
    before = journal().count("kehook: pick ok=True picks=")
    m.cmd("WebDriver:Navigate", {"url": "about:blank"})
    time.sleep(1.5)
    after = journal().count("kehook: pick ok=True picks=")
    print("pick posts before close:", before, "after close:", after)
    proc.terminate()
    return 0


if __name__ == "__main__":
    sys.exit(main())
