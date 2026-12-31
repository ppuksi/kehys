# Changelog

Versions are dated; kehys is a personal tool and does not follow a release cadence.
Semantic-ish: `0.x` while the page rule can still change.

One line per change. The long-form notes — every measurement, check count and defect narrative
as written at the time — moved to [`docs/PROOFS.md`](docs/PROOFS.md) in 0.28; the reasoning
behind each design lives in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## 0.38 — 2026-12-31

- P (and p) also toggles the pick on the cursor picture (same as Enter).
- Pictures already in the client's pool from an earlier grab are highlighted orange and
  counted in the bar (`in pool N`): kehook returns `in_pool` from `.picks.json` (the names
  it committed before), so re-opening the folder shows what is already grabbed and only
  the new picks are added; the earlier files keep priority 1 and stay seeding.

## 0.37 — 2026-12-31

- Cursor model like gridaze: **Right Ctrl** walks the slots 1..n and then to 0 (no cursor);
  a digit jumps the cursor to that slot; **Enter** toggles the cursor's picture in or out of
  the selection (it no longer picks whatever the mouse happens to hover — that made Enter
  unpick the wrong tile). The bar shows `picked 3/17 · cursor 2/4 · bridge ok`.
- A stale answer cannot win: every `/pick` carries a sequence number, the server ignores a
  lower one (out-of-order toggles used to be able to send an older pick set last).

## 0.36 — 2026-12-31

- The picker moved OUT of kehys core into `kehys_pick.py`, an extension module loaded only
  when `--pick-hook URL` is given: kehys stays a viewer, with two tiny hooks
  (`window.__kehysExt.afterRender` / `.onKey`) and a `/pick` route that only exists when
  the module is loaded. `install.sh` installs the module beside the script.
- Pick bar in the top-left corner: `picked 3/17 · bridge ok` (or `BRIDGE DOWN` + the reason,
  and the grab summary after a commit) — the bridge state is asked once at load so a dead
  hook is visible before any pick.
- **Right Ctrl** toggles the pick too (gridaze's pick key); Enter still does; the slot
  digits pick the tile when that slot exists.
- Closing the window no longer sends a second grab for a set the hook already took (the
  page remembers the signature it committed; kehook remembers the same signature in
  `.grab.json` and answers from cache).

## 0.35 — 2026-12-31

- Pick mode (`--pick-hook URL`): each picture on the current page gets a slot number, the
  pointer remembers the tile it is on (`state.hotIdx`), **Enter** picks/unpicks it, **Backspace**
  (or `b`) sends the picked set now, and the same slot digits pick a tile when a slot exists
  (digits still set "images per screen" otherwise). The set is keyed on file NAMES, so a
  re-sort or a page flip never moves a pick onto another picture.
- Closing the window with picks is a send: `pagehide` beacons `{picks, commit:true}` to the
  server's `/pick`, which forwards `{dir, picks, commit}` to the hook (kehook). A serve-side
  `/pick` is the only thing that reaches the hook — the page never talks cross-origin to it.
- Picked cells get a green outline and a green number badge; the picked count is in the hint
  line after every toggle.
- `GET /api/list` now also advertises `pickHook` and `dir` so the page knows its folder.

## 0.34 — 2026-12-31

- The idle exit no longer fires while the viewer window exists: the watchdog asks the
  browser process we spawned, not just the page's ping. A background window's timers
  are throttled by Chrome, the ping went quiet, and the window closed itself 45 s in.
- The page asks /ping every 1.2 s for 20 s after the folder last changed (then back to
  4 s), so a feed being fetched into the folder shows up while it grows instead of
  trailing the source by half a minute.
- scripts/probe_windows.py: +3 checks (a silent window keeps its server; it exits when
  the window goes away; 13 in total).

## 0.33 — 2026-12-31

- A viewer window per folder: each window gets its own browser profile
  (`~/.cache/kehys/profiles/<hash>`, last 40 kept), so two folders open two browser
  processes and two windows. A shared `--user-data-dir` made Chrome hand the second
  launch to the first browser: no separate window, and closing one window could take
  the other with it.
- The window now dies with the server (PR_SET_PDEATHSIG in the spawned browser), so an
  exiting kehys never leaves a window pointing at a dead port. (Killing a server hard
  no longer leaves a floating window behind.)
- `/close` is a beacon, not a stop: the watchdog gives it a 5 s grace and cancels it if
  a document load (GET `/`) follows, so a reload survives. A window that really closed
  exits in ~5 s instead of waiting for the idle timeout (45 s).
- Stale browser locks are cleared only when the pid named in `SingletonLock` is dead;
  a live owner keeps its lock, and a force clear is the last resort after a retry.
- `--disable-translate --disable-features=Translate,TranslateUI` on the viewer window.
- scripts/probe_windows.py: fake-browser test of two profiles, the close grace, the
  reload cancel and the death signal (10 checks).

## 0.32 — 2026-12-20

- Three page rules, cycled with `a` and remembered as the `layout` setting (`--layout` /
  `-a` picks one at startup): **legacy** is the 0.31 minFill ladder, kept exactly as it was
  and still the default; **auto** lets the page count choose itself; **count** is the new
  solver with exactly `perPage` images per screen. The HUD and the hint name the rule.
- The solver from kela (its 0.15 state) has been ported: a page is up to four equal-height
  justified rows, or the transposed columns, with the row-spread cap (1.8) and the column
  gain (0.08); `bestLayout` picks the split. `↑` `↓` / `[` `]` step the knob of the current
  rule — the fill bar in legacy, the count in auto/count (a step or a digit from auto lands
  in count, as kela's count keys do).
- `auto` is a dynamic programme over the next 24 images, not kela's one-page lookahead: it
  maximises the mean page score `fill - 0.02 * (count - 1)`, `AUTO_MAX` 6. Measured against
  the same constants with the lookahead on 40 random mixed 48-image folders: mean fill
  91.33 → 92.37 %, pages under 60 % 4 → 0, single-image pages 14 → 9. The fixed horizon
  keeps a page's plan independent of the measured window, so nothing re-packs while the
  background sweep is still reading dimensions.
- `auto` on stills: uniform 16:9 → 4 per screen (99 %), 5:4 → 6 (93 %), squares → 2 (88 %),
  mixed comics → 5/2/2 (columns for the 5:4 + tall mix); legacy still gives 4:3 folders the
  99 % `[2+4]` page that the spread cap rules out and a 16:9 folder one image per screen.
- `scripts/test_layout.py` now asserts the legacy ladder verbatim plus the count and auto
  fixtures, equal row heights, exact counts, aspect preservation and the horizon property;
  `probe_layout.js` (22 checks) covers the `a` cycle, each knob, the HUD label and the saved
  rule; `audit_geometry.js` takes a rule argument and checks the new solver's justification.

## 0.31 — 2026-12-15

- `Esc` leaves fullscreen in both senses. `f` uses the DOM API, but the fullscreen he actually
  uses is F11's, which belongs to the window manager: the DOM can neither see nor leave it, so
  the page now asks the server (`POST /api/fullscreen`, token-gated) and the server clears KWin's
  `fullScreen` on the viewer window. `f` toggles both and falls back to the compositor when the
  DOM API refuses.
- The overview's thumbnails are warmed while the pictures are on screen: the block `g` will show
  (and the one after it, for a jump), two at a time, 600 ms after a page settles. Opening the
  grid used to be the first time those 40 requests were made, which is the pop-in he saw.
- `End` / `Home` and grid jumps keep the loaded window instead of throwing it away: every
  dimension already measured stays, the background sweep fills on **both** sides of the page, so
  stepping back from the end of a list is already paid for. `refreshManifest` gets its own
  `jumpFresh` for the case where indices really did move. `reflow` plans the part before the
  anchor and the part from it separately, so the anchor file is the top of its page and a chunk
  landing behind the reader cannot shift the page they are on.
- `Delete` no longer brings the parked pointer back: the prompt is answered from the keyboard
  (`Enter` / `Esc`), so the pointer stays hidden; closing the prompt re-arms the two-second rest.
  Closing the overview or the key sheet re-arms it too — `Esc` used to wake the pointer and no
  longer does, so the overlays that had shown it park it again when they close.
- `Home` / `End` / a grid jump whose `/api/dims` request fails now say so (a hint) and put the
  window they were on back, instead of leaving the plan empty and dropping the keypress silently.
- `f` only counts a window as fullscreen when its outer bounds AND viewport match the screen, so
  a maximized window on a multi-monitor desktop does not read as fullscreen; the server's KWin
  match also accepts a decorated caption (`kehys — <folder> - <browser>`).
- Tests: `scripts/probe_buffer.js` (15 checks: End/Home on a 4 600-image folder — the window is
  kept, the sweep fills behind the end, stepping back is instant, a blocked dims fetch says so),
  `scripts/probe_fullscreen.js` (10 checks: DOM and window-manager fullscreen, `f` and `Esc`, on
  a real browser window), four new `/api/fullscreen` assertions in `test_server.py` (100), four
  new cursor checks in `probe_delete.js` (46), five in `probe_gridblocks.js` (19: the warm before
  `g`, at a jump, and the pointer parking again after Esc closes the overview / the sheet).
  `probe_metahold.js` now resets the saved settings first (it used to depend on the layout fill
  the previous run left behind).

## 0.30 — 2026-12-15

- Repository hygiene: the internal commission briefs are gone from `docs/` and from every
  commit that carried them, and the audit and decision notes name their reviewers by role
  (Reviewer A / B / C) instead of by internal reviewer name, with scratch paths written as
  `$TMPDIR`. The tags from v0.9 to v0.29 were rewritten to match.
- `scripts/leakscan.py` no longer matches its own source (its ssh-key pattern matched the
  line that defined it, so a clean repo still exited 1), and it now reads an optional local
  word list, `~/.config/kehys/leakwords.txt` (one case-sensitive regex per line), for names
  and review vocabulary that must never appear in a public repo. The list stays outside the
  repository: the words themselves are the leak.

## 0.29 — 2026-12-15

- `--opener` can no longer become a saved preference: `/api/settings` and the manifest's
  `settings` report the **saved** opener, not the running flag, so a client that reads settings
  and writes them back does not persist a per-run `--opener`. Found when a run's probe server,
  started without `XDG_CONFIG_HOME`, saved its temporary opener path into the real
  `~/.config/kehys/settings.json`: clicks then tried to run that script. The setting is restored
  and a running window picks the corrected value up through `POST /api/settings`.
- 0.28 audit items (Reviewer B; Reviewer A's live battery was cut short by the incident above): the
  manifest's one-snapshot read has its own interleave test (two unlocked reads fail it), the
  "same bytes after a sort" check compares the bytes rather than a JPEG magic, `resetWindow(idx,
  fallback)` keeps the boot's `CHUNK` fallback (and `cycleSort`'s new fallback branch is recorded
  as a change), the dead boot `dims` allocation is gone, and §23's control count is three server
  assertions, not four.

## 0.28 — 2026-12-14

- `/img/<id>` and `/thumb/<id>` name the **file** (an id hashed from its path), not its index, so a
  delete, a sort or a re-export cannot put another picture under a URL the browser holds bytes for.
  The `?e=<epoch>` query, `state.imgEpoch` and its bump sites are gone; `?r=` stays for the one
  case a URL cannot see, a re-export that the verify pass re-measured.
- Those routes take the path resolved once from the id; `/api/meta` answers 404 instead of
  labelling what is on screen with whatever moved into the index; a numeric index is a 404.
- Tidy: eight unreachable lines out (`import socket`, `FALLBACK_RATIO`, `.heif`/`.jp2` in
  `TRANSCODE_ALWAYS`, one dead CSS rule, twin `kbd` rules merged), `_meta` bounded at 256 like its
  four siblings, one `resetWindow()` helper where `jumpTo`, `cycleSort` and the boot promise each
  carried their own copy, and the verify path read pinned under the lock.
- The long-form changelog moved to `docs/PROOFS.md`; this file is the summary.

## 0.27 — 2026-12-14

- Paging no longer flashes the pointer back: `CURSOR_QUIET` (arrows, space, PgUp/PgDn, n/p,
  Home/End, 1–9, `[` `]`) wakes nothing, so a parked pointer stays parked while you read.
- Keys with something for the pointer to do (`m`, `g`, `?`, `Delete`, `i`, `h`, `z`) still wake it.

## 0.26 — 2026-12-14

- `Delete` moves the pictures on screen to the trash: a prompt lists every file, `Enter` confirms,
  `Esc` keeps them, `Ctrl+Delete` skips the question; in the overview the selection is the target.
- `POST /api/delete` takes `(index, basename)` pairs and refuses the whole batch with 409 when a
  name is not at that index, so a stale screen deletes nothing.
- Files go to the freedesktop trash with a `.trashinfo` record, never unlinked; a read-only mount
  reports why and keeps the file. The pointer hides after two seconds of stillness over a picture.

## 0.25 — 2026-12-13

- A picture landing in the folder no longer tears the page down, refetches it under new URLs or
  flashes the info line: a refresh that changes nothing on screen touches nothing.

## 0.24 — 2026-12-13

- `m` cycles hover → every panel → off, and `off` holds: no hover, no arrow key, no landing file
  brings a panel back until `m` comes round again. The grid gives back the state it suspended.

## 0.23 — 2026-12-13

- Every image and thumbnail URL carries the epoch of the index that produced it, so a delete or a
  re-sort refetches what moved (the cells had drawn the old bitmaps under the new labels).
  *(Replaced in 0.28 by the file's own id in the URL.)*

## 0.22 — 2026-12-13

- The folder is re-read on the keepalive the page already sends: pictures that land appear, deleted
  ones leave, and the reader stays on the same file (`gen` in `/ping`, anchored re-page).

## 0.21 — 2026-12-13

- Metadata reads every text blob and merges them, so a krea2 graph whose prompt is composed at run
  time shows the saved block's prompt, size and model next to the graph's settings.
- Linked CLIP text is followed (six hops), builder fields are named, A1111 `CFG scale` is `cfg`,
  and the size is not printed twice.

## 0.20 — 2026-12-13

- Two more screenshots (six-box page, three tall comic pages) and `scripts/mkcomicdemo.py` to build
  them from public-domain pages, with licence and aspect checked at build time.

## 0.19 — 2026-12-13

- Published: https://github.com/ppuksi/kehys (MIT, tags from v0.9).
- `Home`/`End` move the loaded window with the page pointer, not only the pointer.
- Screenshots from a generated demo set; `mktest.py --many N`; probes no longer assume this machine.

## 0.18 — 2026-12-13

- Second audit: `dims_range()` compares the epoch, decides and writes under one lock; `verify()`
  refuses a write unless the file at that index is still the one it measured.
- "You came in here" follows the file; the overview's warming waits for the visible block and is
  cleared with a re-sort; three interleavings are forced deterministically instead of raced.

## 0.17 — 2026-12-13

- Thumbnails are cached on disk (200 px, 6 000 files, oldest pruned first): 0.8–2 ms against 30–63
  ms to decode; the grid warms the neighbouring blocks in the background.
- The `/img` and `/thumb` memory caches are keyed by the file (path, size, mtime), not by index, so
  a re-exported picture is not served from the old bitmap.

## 0.16 — 2026-12-13

- Reviewer A's audit of 0.15 answered: 16-bit greyscale thumbnails, a two-slot decode semaphore (3 744 MB
  → 1 271 MB for six concurrent 81 MP TIFFs), ETag revalidation on `/thumb`, wheel and click gated
  by the overview, the `m` pin suspended not dropped, `? f h z i` alive in the grid, a modal sheet.
- The manifest carries `anchor` and `sort`; `POST /api/sort` validates its body; a failed manifest
  reload reloads the page instead of lying.

## 0.15 — 2026-12-13

- Renamed `folio` → `kehys`. `folio` was taken on PyPI, npm, crates.io and the AUR; the old name
  stays as a symlink, and the cache/config directories and token header moved with it.
- Four keys, and no more: `g` overview, `?` key sheet, `y`/`Y` copy path/name, `s` live re-sort.

## 0.14 — 2026-12-13

- `settings.example.json`; six remembered preferences (`minFill`, `perPage`, `metaScale`, `shrink`,
  `opener`, `hud`); `h` cycles the info line; `--shrink`/`--opener` default from the settings.

## 0.13 — 2026-12-12

- Metadata text starts at 70 %; `↑`/`↓` raise and lower the fill threshold; `m` held + `↑`/`↓`
  sizes the text; auto-repeat no longer flashes the strips; settings save themselves.

## 0.12 — 2026-12-12

- Prompts are readable in full (the strip grows to 80 % of the picture); `↑`/`↓` size the text
  again and no longer page; the info line moved to the top-left, small windows only.

## 0.11 — 2026-12-12

- Every text blob is read and unclassifiable ones still show their opening; A1111 JSON debris is
  dropped; a hover no longer clears the other panels; the strip scales with window height.

## 0.10 — 2026-12-12

- A metadata strip on every image (pixels/bytes/format/date, EXIF or generation settings, prompt),
  ComfyUI graphs read through the sampler's links, A1111 `parameters` blocks, click to copy the
  prompt and shift-click for the raw graph; Dolphin's service menu made executable.

## 0.9 — 2026-12-12

- First pass that survived an independent audit: metadata panel with EXIF, lazy dimension streaming
  with a size-stamped sqlite cache and a background sweep, size-change repair via `/api/verify`,
  ETag on `/img`, transcode for what Chromium cannot decode, desktop integration, token-gated
  POST-only mutations on loopback, and the `reflow()` anchor fix.

## 0.1 — 2026-12-11

- First working version: justified rows, 85 % fill rule, arrow-key paging, `--min-fill`/`--per-page`,
  a Chromium `--app` window, click to open in Gwenview.
