"""Pick mode for kehys — an extension module, not part of the viewer.

kehys stays an image viewer. When it is started with ``--pick-hook URL`` (kehook does that
in the Pornolab flow) it imports this file, which adds everything pick-specific:

  * a pick bar in the top-left corner: ``picked 3/17 · bridge ok`` (or ``BRIDGE DOWN``
    and the reason) so the bridge's state is visible before any pick is made
  * a slot number on every cell of the current page, a green badge + outline on the
    picked ones
  * keys: **Enter** or **Right Ctrl** toggles the picture under the pointer, the slot
    digits pick that tile (they still set "images per screen" when there is no such slot),
    **Backspace** sends the picks now, closing the window sends if anything changed
  * the server side of the bridge: ``POST /pick {picks, commit}`` -> it remembers the
    marked set and, on commit, forwards ``{dir, picks, commit}`` to the hook URL. The page
    only ever talks to its own server (a browser-origin POST to the hook would be
    cross-origin and kehook rejects any request with an http(s) Origin).

The module is imported only when the flag is given: kehys without --pick-hook carries
none of this.
"""
import json
import urllib.request

PICK_CSS = r"""
  #pickbar { position:fixed; left:12px; top:12px; z-index:50; padding:6px 10px;
    border-radius:8px; background:rgba(0,0,0,.66); color:#e8eef7;
    font:600 13px/1.2 ui-monospace,Menlo,monospace; pointer-events:none; white-space:nowrap; }
  #pickbar.bad { background:#7a1f1f; color:#fff; }
  .cell.picked { outline:3px solid #3ddc84; outline-offset:-3px; }
  .cell.cur { outline:2px dashed #4ea1ff; outline-offset:-2px; }
  .cell.have { outline:2px solid #f0a020; outline-offset:-2px; }
  .cell.have .pnum { background:#f0a020; color:#221400; }
  .cell .pnum { position:absolute; left:7px; top:7px; min-width:22px; height:22px; padding:0 7px;
    display:flex; align-items:center; justify-content:center; border-radius:6px;
    background:rgba(0,0,0,.62); color:#e8eef7; font:600 13px/1 ui-monospace,Menlo,monospace;
    pointer-events:none; z-index:3; }
  .cell.picked .pnum { background:#3ddc84; color:#06220f; }
"""

PICK_JS = r"""
(() => {
  // The cursor is gridaze's model: Right Ctrl walks the slots 1..n and then back to 0
  // (nothing), a digit jumps straight to that slot, Enter toggles the cursor's picture
  // into or out of the selection. Nothing else toggles: Enter selects WHICH are sent.
  const P = {
    picks: new Set(),
    cursor: 0,            // 0 = none, 1..n = the slot on this page
    committed: "",        // signature of the set the hook already grabbed
    bridge: null,         // null = not asked yet, true/false after the first answer
    bridgeMsg: "",
    have: new Set(),      // pictures already in the client's pool (earlier grabs)
  };
  state.picks = P.picks;

  const sig = () => [...P.picks].sort().join("\n");
  let seq = 0;                      // a stale answer (out-of-order fetch) must not win

  function slots() {
    const pg = state.pages[state.page];
    if (!pg) return [];
    const out = [];
    for (const row of pg.lay.cellRows) for (const c of row.cells) out.push(c.idx);
    return out;
  }

  function drawBar() {
    let el = document.getElementById("pickbar");
    if (!el) { el = document.createElement("div"); el.id = "pickbar"; document.body.appendChild(el); }
    const n = P.picks.size, total = state.names ? state.names.length : 0;
    const nSlots = slots().length;
    if (P.cursor > nSlots) P.cursor = nSlots;
    let bridge = "bridge …";
    if (P.bridge === true) bridge = "bridge ok";
    else if (P.bridge === false) bridge = "BRIDGE DOWN";
    el.textContent = "picked " + n + "/" + total + " · cursor " + P.cursor + "/" + nSlots +
      (P.have.size ? " · in pool " + P.have.size : "") +
      " · " + bridge + (P.bridgeMsg ? " · " + P.bridgeMsg : "");
    el.classList.toggle("bad", P.bridge === false);
  }

  function post(commit) {
    fetch("/pick?t=" + encodeURIComponent(state.token), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ picks: [...P.picks], commit: !!commit, seq: ++seq }),
    }).then((r) => r.json()).then((j) => {
      P.bridge = !!(j && j.ok);
      if (j && Array.isArray(j.in_pool)) {
        P.have = new Set(j.in_pool);
        render();
      }
      if (commit) {
        P.bridgeMsg = j ? (j.summary || j.error || "") : "";
        if (j && j.ok) P.committed = sig();
        showHint(j && j.ok ? (j.summary || "grab sent") : ("grab: " + ((j && j.error) || "failed")), 5000);
      } else {
        P.bridgeMsg = "";
      }
      drawBar();
    }).catch((err) => {
      P.bridge = false;
      P.bridgeMsg = String((err && err.message) || err).slice(0, 60);
      drawBar();
    });
  }

  function toggleSlot(slot) {          // slot is 1-based
    const s = slots();
    if (slot < 1 || slot > s.length) return;
    const name = state.names ? state.names[s[slot - 1]] : null;
    if (!name) return;
    const had = P.picks.has(name);
    if (had) P.picks.delete(name); else P.picks.add(name);
    render();
    post(false);
    showHint((had ? "unpicked " : "picked ") + slot + " · " + P.picks.size + " selected", 1400);
  }

  function cycle() {
    const n = slots().length;
    if (!n) return;
    P.cursor = P.cursor >= n ? 0 : P.cursor + 1;
    render();
    showHint(P.cursor ? ("cursor " + P.cursor + "/" + n) : "cursor off", 700);
  }

  function commit() {
    if (!P.picks.size) {
      showHint("nothing picked — Right Ctrl cycles the cursor, Enter picks the picture", 2500);
      return;
    }
    showHint("sending " + P.picks.size + " to the grab…", 2500);
    post(true);
  }

  function afterRender() {
    if (window.__kehysPickAsk) window.__kehysPickAsk();
    const pg = state.pages[state.page];
    if (pg && state.names) {
      let slot = 0;
      for (const row of pg.lay.cellRows) for (const c of row.cells) {
        slot++;
        const el = document.querySelector('.cell[data-idx="' + c.idx + '"]');
        if (!el) continue;
        el.classList.toggle("picked", P.picks.has(state.names[c.idx]));
        el.classList.toggle("have", P.have.has(state.names[c.idx]));
        el.classList.toggle("cur", P.cursor === slot);
        let num = el.querySelector(".pnum");
        if (!num) { num = document.createElement("div"); num.className = "pnum"; el.appendChild(num); }
        num.textContent = String(slot);
      }
    }
    drawBar();
  }

  window.__kehysExt = {
    afterRender,
    onKey(e) {
      const k = e.key;
      if (e.code === "ControlRight") { e.preventDefault(); if (!e.repeat) cycle(); return true; }
      if (k === "Enter" || k === "p" || k === "P") {
        e.preventDefault();
        if (e.repeat) return true;
        if (P.cursor) toggleSlot(P.cursor);
        else showHint("cursor is off — Right Ctrl cycles it to a picture, then Enter/P picks it", 2200);
        return true;
      }
      if (k === "Backspace") { e.preventDefault(); if (!e.repeat) commit(); return true; }
      if (/^[1-9]$/.test(k)) {
        const n = parseInt(k, 10);
        if (slots().length >= n) {
          e.preventDefault();
          P.cursor = n;
          render();
          showHint("cursor " + n + "/" + slots().length, 700);
          return true;
        }
        return false;          // no such slot on the page: the digit sets images per screen
      }
      return false;
    },
  };

  // closing the window sends the picks — but never a second grab for the same set
  window.addEventListener("pagehide", () => {
    if (!P.picks.size || sig() === P.committed) return;
    try {
      navigator.sendBeacon("/pick?t=" + encodeURIComponent(state.token),
        JSON.stringify({ picks: [...P.picks], commit: true }));
    } catch (e) {}
  });

  let asked = false;
  function askBridge() {
    if (asked || !state.token || !state.names || !state.names.length) return;
    asked = true;
    post(false);
  }
  window.__kehysPickAsk = askBridge;
  drawBar();
  setTimeout(askBridge, 200);
})();
"""


class PickExtension:
    """Server-side half: keeps the marked set and forwards it to the hook URL."""

    def __init__(self, hook_url: str) -> None:
        self.hook_url = hook_url
        self.picks: set[str] = set()
        self._dir = ""
        self._seq = 0

    @staticmethod
    def _seq_of(payload: dict) -> int:
        raw = payload.get("seq")
        return raw if isinstance(raw, int) else 0

    # ---- kehys API -----------------------------------------------------------
    def manifest_fields(self, state) -> dict:
        self._dir = state.source_paths[0] if getattr(state, "source_paths", None) else ""
        return {"pickHook": self.hook_url, "dir": self._dir}

    def decorate(self, html: str) -> str:
        """The page with the pick CSS and the pick script appended (a second classic
        script: the main one's top-level `state` / `render` / `showHint` are visible to it)."""
        out = html
        if "</style>" in out:
            out = out.replace("</style>", PICK_CSS + "</style>", 1)
        if "</body>" in out:
            out = out.replace("</body>", "<script>" + PICK_JS + "</script>\n</body>", 1)
        else:
            out = out + "<script>" + PICK_JS + "</script>"
        return out

    def on_post(self, payload: dict) -> dict:
        seq = self._seq_of(payload)
        if seq and seq < self._seq:      # an older toggle answered late: ignore it
            return {"ok": True, "stale": True, "picks": len(self.picks)}
        if seq:
            self._seq = seq
        names = payload.get("picks")
        if isinstance(names, list):
            self.picks = {n for n in names if isinstance(n, str)}
        return self.forward_picks(bool(payload.get("commit")))

    # ---- the bridge ----------------------------------------------------------
    def forward_picks(self, commit: bool) -> dict:
        payload = {"dir": self._dir, "picks": sorted(self.picks), "commit": bool(commit)}
        try:
            req = urllib.request.Request(
                self.hook_url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=180) as resp:
                body = resp.read().decode("utf-8", "replace")
            try:
                out = json.loads(body)
            except ValueError:
                out = {"ok": True, "raw": body[:200]}
            if isinstance(out, dict):
                out["picks"] = len(self.picks)
                return out
            return {"ok": True, "picks": len(self.picks)}
        except Exception as exc:  # noqa: BLE001 - a dead hook must not hang the page
            return {"ok": False, "error": "%s: %s" % (type(exc).__name__, exc),
                    "picks": len(self.picks)}

