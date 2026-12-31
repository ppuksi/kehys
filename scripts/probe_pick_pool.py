#!/usr/bin/env python3
"""P key + in-pool highlight test on the emmanuelle folder (headless Firefox, marionette)."""
import json, os, re, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from probe_pick_ui import M

KEHYS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "kehys")
FOLDER = os.path.expanduser("~/.cache/kehook/emmanuelle-london-14-pack-2011-2013-big--c8efa831d1")
HOOK = "http://127.0.0.1:8795/pick"


def start():
    proc = subprocess.Popen([sys.executable, KEHYS, "--no-open", "--pick-hook", HOOK, "--idle", "60", FOLDER],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    url = None
    end = time.time() + 20
    while time.time() < end:
        line = proc.stdout.readline()
        m = re.search(r"http://127\.0\.0\.1:\d+/", line or "")
        if m:
            url = m.group(0); break
    return proc, url


def key(m, key_, code):
    return m.js("""
window.dispatchEvent(new KeyboardEvent('keydown', {key: %r, code: %r, bubbles: true}));
return JSON.stringify({bar: (document.getElementById('pickbar')||{}).textContent,
  picked: document.querySelectorAll('.cell.picked').length,
  have: document.querySelectorAll('.cell.have').length});
""" % (key_, code))


def bar(m):
    return m.js("return (document.getElementById('pickbar')||{}).textContent;")


def main():
    m = M()
    m.cmd("WebDriver:NewSession", {"capabilities": {"alwaysMatch": {"acceptInsecureCerts": True}}})
    m.cmd("WebDriver:SetWindowRect", {"width": 1400, "height": 900})

    proc, url = start()
    print("url", url)
    m.cmd("WebDriver:Navigate", {"url": url})
    time.sleep(3)
    print("initial:", bar(m))
    print("digit 3 (slot 3 = titled picture):", key(m, "3", "Digit3"))
    print("P:", key(m, "p", "KeyP"))
    time.sleep(0.7)
    print("P again:", key(m, "p", "KeyP"))
    time.sleep(0.7)
    print("P again:", key(m, "p", "KeyP"))
    time.sleep(0.7)
    print("commit backspace:", key(m, "Backspace", "Backspace"))
    time.sleep(4)
    print("bar after commit:", bar(m))
    proc.terminate()

    # reopen: the earlier pick must show as in-pool
    proc2, url2 = start()
    m.cmd("WebDriver:Navigate", {"url": url2})
    time.sleep(3)
    print("reopened:", bar(m))
    print("reopened cells:", m.js("""return JSON.stringify({picked: document.querySelectorAll('.cell.picked').length,
  have: document.querySelectorAll('.cell.have').length});"""))
    proc2.terminate()


if __name__ == "__main__":
    main()
