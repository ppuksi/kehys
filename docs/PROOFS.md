# kehys — the long-form change history

This is the per-version record as it was written at the time: what was measured, which checks
were added, what was tried and rejected. It lived in `CHANGELOG.md` until 0.28 moved it here so
the changelog could be one line per change. Version numbers, dates and emphasis are as written
then. `CHANGELOG.md` is the summary; `docs/DECISIONS.md` is the why.

## 0.31 — 2026-12-15

**Fixed**
- `Esc` left only the DOM fullscreen `f` enters; the F11 fullscreen the reader actually uses is
  the window manager's state, so `Esc` did nothing (measured: `innerWidth` stayed 1920x1080
  after Escape; KWin's `w.fullScreen = false` restored the 1000x700 window). And `f` "did not
  always work" because `requestFullscreen()` needs the document focused. Fullscreen has two
  owners now (`docs/DECISIONS.md` §26): `POST /api/fullscreen` (token-gated) runs a three-line
  KWin script on the window captioned `kehys — <folder>`, `Esc` leaves the DOM fullscreen and
  posts `{on:false}`, and `f` toggles whichever kind is on with a compositor fallback in the
  `requestFullscreen` catch.
- The overview fetched its 40 thumbnails only when `g` was pressed. `render()` now schedules
  `warmGridFor(pg.start)` (600 ms, skipped while the grid is up, debounced by page) which warms
  the block `g` will show and the one after it, two at a time. On the 300-image fixture the
  block is fully warmed before `g` is pressed and opening the grid adds no request for it.
- `End` threw the loaded window away (`epoch++`, `dims = []`, `pages = []`, 24 files re-fetched)
  and the sweep only ever ran forward, so hitting the end restarted the sizing and the way back
  began on "preparing the previous images…". The jumps now keep every measurement
  (`anchorWindow`), the sweep fills both sides, `render()` re-asks for it, and `reflow` plans
  the range before the anchor and from it separately so a chunk landing behind the reader does
  not re-partition their page. Measured on 4 600 images: `End` keeps every dimension it had
  measured (old build: down to 24), `lo` falls from 4 320 to 0 behind the read, stepping back is
  a page turn with no hint, and `End` again is a no-op.
- `Delete` woke the parked pointer (it was not in `CURSOR_QUIET` and `askDelete` called
  `wakeCursor`). `Delete`, `Del` and `Escape` are quiet now and `closeConfirm` re-arms the rest
  — and so do `closeGrid` and the closing branch of `toggleHelp`, because while an overlay is up
  `cursorRest()` refuses to hide and its timer has already fired.

**An independent review of this change set (Reviewer A)** returned GO WITH NAMED ITEMS: the four
fixes survived tracing; four follow-ups were fixed before the release — Esc stranding the visible
pointer after closing the grid or the sheet (the `rearmCursorRest` above), Home/End silently
no-op'ing when the dims fetch fails (`anchorWindow` now returns false, restores the window and
the caller shows a hint), `f`'s screen-size test false-positiving on a maximized window on a
second monitor (it now also asks for `outerWidth/Height >= screen`), and the KWin caption match
being exact (it also accepts the decorated `kehys — <folder> - <browser>` form). Its
pre-existing notes (the untouched-refresh dims window, a dims gap stalling `grow`, a grid click
during an in-flight refresh) are recorded as known, not introduced here.

**Tests**
- `scripts/probe_buffer.js` (15 checks): needs a folder over `SWEEP_MAX` (4 096), so
  `mktest.py DIR --many 4600`. Negative control on the 0.30 binary: 6 FAIL ("End keeps every
  dimension it had already measured 1 176 -> 24", "the background sweep fills behind the end too
  lo=4576 total=4600", "the sweep settles with both ends loaded", "Home keeps the measured
  dimensions too 1 176 -> 24", "and it does not restart the sizing", "End on a failed fetch says
  so instead of silently doing nothing"). The last stage blocks `*/api/dims*` with
  `Network.setBlockedURLs` and checks the hint and that the old plan is untouched.
- `scripts/probe_fullscreen.js` (10 checks): a REAL browser window (headless cannot enter DOM
  fullscreen):
  `google-chrome --app="http://127.0.0.1:PORT/?noclose" --user-data-dir=$TMPDIR/fs/profile --no-first-run --remote-debugging-port=9334`.
  Its first cut clicked an image for the activation and opened Gwenview — it clicks the stage
  background at (2, 2) instead, focuses the window through KWin first (a real key event would not
  be needed, but the document must have focus), and calls the shipped `toggleFullscreen()`
  through `evaluate` because a synthetic key event carries no user activation.
- `test_server.py` (100): GET `/api/fullscreen` 404, POST without token 403, POST without a
  boolean 400, POST `{"on": false}` 200.
- `probe_delete.js` (46): four cursor checks — the pointer parks over the picture, `Delete`
  opens the prompt and it stays hidden, `Escape` closes it and it stays hidden.
- `probe_gridblocks.js` (19): the first block is warmed before `g`, opening the grid does not
  re-request it, a jump to a new page warms that page's block too, and the pointer parks again
  after `Esc` closes the overview or the key sheet. Control on 0.30: the two pre-warm checks
  fail (0 warmed).
- `probe_metahold.js` now resets the saved settings (metaScale 0.7, minFill 0.85, perPage 6, hud
  auto) before it starts: a previous run's ArrowUp had raised the fill and left the page with two
  cells, and its `centre(2)` was null.
- Fixture lessons learned the hard way: `probe_refresh` needs at most 8 files (its name-list
  check reads `names.slice(0, 8)` and the renamed `zz_…` file sorts last), `probe_metahold`
  needs pages with at least three cells (its `centre(2)` is null on a two-cell page), and
  `probe_clickstable` needs all six plates on ONE page — 600x500 (aspect 1.2 gives six cells),
  not squares (two per page).

## 0.27 — 2026-12-14

**Fixed**
- Paging flashed the pointer back. Every `keydown` re-woke it, so `→` showed the cursor over the
  picture the reader had just turned to and it faded out again two seconds later — the opposite
  of what the hiding is for. The keys that only turn or re-lay the page (arrows, space,
  `PgUp/PgDn`, `n`/`p`, `Home`/`End`, `1`–`9`, `[`/`]`) no longer wake it: a parked pointer stays
  parked while the reader pages. Keys that open or change something for the pointer to aim at (`m`,
  `g`, `?`, `Delete`, `i`, `h`, `z`) still bring it back, and any mouse motion as before.

**Tests**
- `scripts/probe_delete.js` (42 checks): the pointer is hidden after two seconds, then `→`, PgDn
  and `←` must each leave it hidden, including after the new page has laid out; `i` must bring it
  back and it hides again once the pointer rests. The control build — the same code with the
  `CURSOR_QUIET` check removed, so every keydown wakes the pointer again — fails those four.
- The probe also grew two guards while this was being proven: `landOnFirstPage()` re-asks for page
  0 because a refresh lands on the four-second ping and then jumps to its own anchor (a jump of
  the probe's that overlaps it loses, and page 0 becomes the anchor's page), and
  `guardProbePage()` aborts before `Delete` is pressed if the page holds anything that is not one
  of the probe's own copies. A failed page check had once gone on to trash three fixture
  pictures.

## 0.26 — 2026-12-14

**Added**
- `Delete` moves the pictures on the screen to the trash. It asks first, in a modal that names
  every file it is about to move: `Enter` confirms, `Esc` keeps them, and `Ctrl+Delete` skips
  the question. In the overview the selection is the one picture it acts on; the key sheet has
  both bindings. Nothing is unlinked: each file goes to the freedesktop trash
  (`$XDG_DATA_HOME/Trash` on the home filesystem, the per-mount `.Trash-$uid` elsewhere) with a
  `.trashinfo` record, so a mistyped `Delete`-`Enter` can be taken back. A file that cannot be
  trashed — a read-only mount, a filesystem that refuses the rename — stays where it is and the
  reason is printed (`POST /api/delete`, `docs/DECISIONS.md` §21).
- The pointer hides itself after two seconds of stillness over a picture, and comes back on the
  first mouse motion or key press. On a full-screen page, moving it out of the way was the last
  bit of housekeeping left; now it gets out of the way by itself. It stays visible over anything
  that wants a click: an open metadata strip, the overview, the key sheet, the delete prompt
  (`docs/DECISIONS.md` §22).

**The handshake behind the delete**
- The page sends an index **together with the basename it is showing** for each cell, and the
  server checks both against its live list under one lock. A stale screen — the folder moved
  under an open prompt — gets `409` and nothing is deleted, rather than trashing whatever
  happens to sit at that index now. After a successful trash the server rebuilds its list, bumps
  the generation and the page re-pages around the picture it was on; if that picture was one of
  the deleted ones, the next one slides into its place.

**Tests**
- `scripts/test_server.py`: thirteen more assertions (92 in total) — token gate, a broken body, an
  empty list, one stale `(index, name)` refusing the whole batch, the file landing in the trash
  with a `.trashinfo` naming its old path, the list and generation moving straight away, and a
  read-only folder reporting a failure instead of losing the picture.
- `scripts/probe_delete.js` (35 checks): the pointer hides after 1.9 s and not before, comes back
  on motion, stays visible over an open strip and hides again over the picture; then the prompt
  opens on `Delete` and names exactly the pictures on the page, a second `Delete` does not stack
  a second prompt, `Esc` keeps them, `Enter` trashes every one of them, the list and the hint
  agree, and `Ctrl+Delete` goes without asking. Over the overview, `Delete` names and trashes
  only the selected cell and leaves its neighbours. Control build (class add removed, prompt
  skipped) fails eleven.
- `scripts/probe_meta.js` used to press `m` blindly and expect the pinned state; with the
  three-state mode of 0.19 that only works from one of three states, so it failed 3 of 70 on a
  plain folder. It now asks until the strips are up (`pinPanels`).

## 0.22 — 2026-12-13

**Added**
- Pictures that land in the folder while the window is open now appear without a restart, and
  deletions leave. The page already asks `/ping` every four seconds to keep the server alive, and
  that answer now carries a generation number; when it moves the page re-reads `/api/list` and
  re-pages around the picture that was at the top of the page you were reading, so a file that
  sorts to the front shifts every index without moving what you see. No watcher, no new timer
  (`docs/DECISIONS.md` §17).
- `scripts/probe_live.js`: adds a file to the served folder from outside, waits for the open
  window to notice, checks the reader did not move, then removes it again. Covering both the
  appended and the sorts-first case, 13 checks.

**Measured**
- Noticing is one `stat` per directory: 0.001 ms on a folder of 196 files and 0.8 ms over a
  recursive tree of 2 989 files. Rebuilding and comparing the list costs 1.2 ms, and only happens
  when a directory's mtime actually moved.
- A non-image landing in the folder does not bump the generation, so nothing repaints for a
  stray `.txt`.

**Tests**
- Seven more server assertions (79 in total): the manifest carries a generation, the keepalive
  answers with it, an added file bumps it and gets real dimensions at its new index, and a junk
  file plus a deletion count as one change with the list back where it started.

## 0.25 — 2026-12-13

**Fixed**
- Every picture that landed in the folder made the window twitch. The refresh re-read the list and
  then rebuilt the page unconditionally, which threw away the pictures on screen, refetched every
  image under a new URL, and flashed the info line in the corner, all for a file that had sorted to
  the end and changed nothing the reader could see. Now the refresh compares the page on screen
  with itself: if the same pictures are still at the same positions, nothing is touched. The plan
  is marked stale instead, so the next page move re-plans, the progress bar and the info line (if
  it happens to be up) get the new count without a repaint, and the hint still says what arrived.
- When the page does have to be rebuilt, the info line no longer flashes: it is shown for a page
  turn the reader asked for, not for one a render on disk caused.

**Tests**
- `scripts/probe_flashless.js` marks the cells on screen, drops a file into the folder, then
  watches the info line for eight seconds while the refresh lands. It measures four things: the
  list moved, the page was not torn down, the info line never appeared, and the image URLs were
  left alone, then that the new picture is still reachable with `End`. The control build, which
  rebuilds and flashes like before, fails three of seven.

## 0.24 — 2026-12-13

**Fixed**
- Hiding the metadata with `m` did not stick. "Off" was not a state of its own, it was a way back
  to hover, so anything that re-laid the page with the pointer resting on a picture brought a panel
  straight back: an arrow key was enough, and so was a render landing on disk. `m` is now a cycle
  of three states, `hover` → `every panel` → `off`, and `off` means no panel appears for any
  reason until `m` comes back round to hover. The hint names the state it just entered.
- The grid suspends whatever state it found and gives that same one back, rather than assuming
  "panels on" was the only thing to restore.

**Tests**
- `scripts/probe_metahold.js` now measures the cycle: hover shows one panel; `m` pins all and the
  pin survives a page turn; the second `m` clears them; then an arrow press with the pointer on a
  picture, hovering another picture, paging, a grid round trip and a file landing must all leave
  nothing showing; the third `m` returns to hover. With the off state made ignorable again, the
  same probe fails three of its ten checks.

## 0.23 — 2026-12-13

**Fixed**
- Delete a picture in your image viewer, come back, click another one: you got a different picture
  than the one on screen. The page was drawing the bitmaps of the old list while the indices under
  them had moved, because an image URL was an index and the browser reuses the bytes it already
  has for a URL inside the document. Every image and thumbnail URL now carries an epoch that
  changes whenever indices change meaning (a folder refresh, a re-sort, a verified re-export), so
  a shifted index is a different URL and is fetched again. Measured before the fix: after deleting
  `03.jpg` from a six-picture page, three cells claimed 04, 05, 06 and drew 03, 04, 05, and the
  last cell opened 06 while showing 05.
- The same trap on `s`: a re-sort left the previous order's pictures on screen under the new
  indices, so the folder looked as if it had sorted its labels and nothing else
  (`docs/DECISIONS.md` §18).

**Tests**
- `scripts/probe_clickstable.js`: six solid colours, one deleted from outside, then the pixel
  under each cell is compared with the file that cell claims, and the last cell is clicked to see
  which file actually opens. The fixed build passes all five checks; the same build with the epoch
  removed fails three, which is the old behaviour, so the probe is not agreeing with itself.

## 0.21 — 2026-12-13

**Fixed**
- A krea2 PNG showed a sampler, a seed and no prompt. Its graph is not the whole recipe: the CLIP
  encode takes its text from a builder node that composes the sentence at run time, so the graph
  holds no prompt at all, and the model loader is not a checkpoint loader either. The recipe panel
  now reads every text blob and merges them field by field, so the graph's settings and the saved
  block's prompt, size and model name are shown together (`docs/DECISIONS.md` §16).
- A CLIP encode whose text arrives over a link is followed, up to six hops, instead of being read
  as empty. When the node at the end of the link is a builder with its fields filled in, the
  fields are named (`subject: a fox, place: a snowy wood`), because there is no composed sentence
  anywhere to show.
- The model name is taken from `model_name` and `checkpoint_name` as well, so a
  `DiffusionModelLoaderKJ` reports its model rather than nothing.
- `CFG scale` from an A1111 block is now the same field as `cfg`, which the strip reads. A1111
  files were showing no cfg value at all.
- The size is no longer printed twice when the block writes `1088x1920` and the strip's own line
  uses the multiplication sign.

**Tests**
- Two fixtures and eight assertions: a krea2 graph with a linked, runtime-composed prompt plus the
  block that has the words, and a builder with its fields filled in and nothing to rescue it.
  72 server assertions, all passing.

## 0.20 — 2026-12-13

**Added**
- Two screenshots for the page shapes the gallery was missing: six pictures on one page
  (`07-six-boxes.jpg`) and three tall ones (`08-three-tall-comic.jpg`).
- `scripts/mkcomicdemo.py`, which builds both sets. The comic pages are public domain and are
  downloaded from Wikimedia Commons at build time, with the licence and the aspect ratio checked
  before anything is written. Nothing is redistributed here; `docs/COMIC_DEMO.md` credits each
  page.
- The README now says what the six-box page depends on. Three-and-three happens when the pictures
  are near 5:4; six wide strips fill better as four over two, which is what the rule picks for
  them. It is one rule, not two grids.

**Noticed while building the demos**
- Of the public-domain comic candidates that looked right by title and size, five were not comic
  pages at all: two were advertisements, two were pages of prose, and one was a photograph of a
  club. The licence and aspect checks in the script cannot catch that, so the last word on what
  goes into a screenshot was looking at it.

## 0.19 — 2026-12-13

Published: `https://github.com/ppuksi/kehys`.

**Fixed**
- `Home` and `End` moved the page pointer without moving the loaded window. After a jump to the
  far end of a folder the window can be a single image wide, so `Home` could not reach the top
  at all and `End` could not reach the bottom from the top. Both now move the window and fetch
  what they need. Found by making the probes portable enough to run on a public demo set.

**Added for the public repository**
- Six screenshots in `docs/screenshots/`, captured from a generated demo set
  (`scripts/mkdemo.py`: 25 abstract plates in six ratios). Nothing personal is on display, and
  the set is reproducible from the seed.
- `scripts/mktest.py --many N`: the 300-file folder the overview-grid probes need, with mtimes
  reversed so a re-sort is not a no-op.
- The probes no longer assume the machine they were written on: they look for a prompt wherever
  it is, compare against the file the page actually shows, and skip cleanly when a folder cannot
  exercise them.

## 0.18 — 2026-12-13

Second audit (`docs/AUDIT_0_17_2026-12-13.md`, Reviewer B, briefed to try to break the tests as
well as read the code). It found the thing the first audit could not: my own 0.16 guard had a
hole.

**The check-then-act hole**
- `dims_range()` compared the epoch outside the lock and wrote the cache inside it. Reviewer B
  forced that interleaving and reproduced the original poisoning straight through my fix: 35 of
  40 entries wrong. The comparison, the decision and the write now happen under **one** lock, and
  `resort()` moves the list and the epoch together under the same lock.
- `verify()` had no guard at all, in either half. A `/api/verify` answer that arrived after a
  re-sort marked indices "verified" under an order it never saw. The server now refuses to write
  unless the file at that index is still the file it measured; the client stamps its request with
  `state.epoch` and discards a late answer.
- "You came in here" followed the **index**, so after `s` the outline crowned a different file
  (measured: `n150.png` became `n149.png`). The anchor is stored as a path and follows its file;
  if the file is gone the outline is dropped rather than moved.

**The overview's warming, corrected**
- The prefetch duplicated the visible block at the top of a folder, and it competed with the
  visible block for the server's two decode slots: measured 50 % cold-start overhead. It now
  runs 700 ms after the block is drawn, asks for the block on screen zero times, and cancels
  itself if you have moved on.
- After a re-sort the warmed set described indices that now meant other files, so warming
  silently stopped working. It is cleared with the re-sort.

**Tests that are allowed to fail**
- The probe's `Y` check never dispatched a Shift bit, so both branches produced the same
  clipboard text. It sends `modifiers: 8` now and asserts the filename carries no slash and the
  two copies differ. This was open from the first audit; it is closed.
- `test_server.py` grew a TIFF fixture, because small JPEGs are served raw and never touch the
  payload cache: the "a re-exported file is not served from the cache" assertion passed with
  index keying and proved nothing. With the TIFF it fails on the old code and passes on this one.
- `test_sortrace_server.py` now forces three interleavings deterministically (a `TriggerLock`
  that fires the re-sort at the exact moment of the write) instead of racing a thread, and every
  one of them fails when its guard is removed: epoch check outside the lock → 40 poisoned, verify
  guard removed → the stale answer is cached, anchor reset → the outline moves.
- `KEHYS_BIN=<path>` and `KEHYS_SRC=<path>` exist so any of these can be run against a copy.

**Version** `VERSION` says 0.18. 0.17 shipped with it still reading 0.16.

## 0.17 — 2026-12-13

**The overview now has a memory of its own**
- Thumbnails are cached **on disk** (`~/.cache/kehys/thumbs`, 200 px JPEGs, bounded at 6 000
  files ≈ 8 MB, oldest pruned first). A second look at a folder costs a file read instead of a
  decode: measured **0.8–2 ms against 30–63 ms** on a fresh process.
- The grid **warms the neighbouring blocks in the background**, two thumbnails at a time, while
  you look at this one — the same idea as the dimension sweep for the pages. So stepping right
  into the next screenful is already paid for. The disk cache holds 80 files after one grid
  visit on a 300-image folder (the block on screen plus the one either side).

**A defect found while building it (and it was worse than the cache)**
- The in-memory caches for `/img` and `/thumb` were keyed by **index**, so a re-exported file
  kept serving the old bitmap until the process exited, and its ETag matched the old bytes, so
  the browser revalidated happily to stale pixels. Both caches are now keyed by the file: its
  path, size and mtime. The suite writes new pixels over a file mid-run and asserts that neither
  cache, nor the new thumbnail's disk entry, answers from the old one.

**Verified:** 64 server assertions, 68 browser checks, 11 grid-block checks, both race probes
(client and in-process, each with a negative control), layout, anchor, geometry audit and
114 ms first paint.

## 0.16 — 2026-12-13

Fixes from Reviewer A's independent audit of 0.15 (`docs/AUDIT_0_15_2026-12-13.md`, 24 findings, most
with a reproduction). Every number below was measured, not estimated.

**The grid, properly**
- A 16-bit greyscale file had **no thumbnail at all** (`/thumb` → 404: Pillow's `I;16` cannot be
  resampled). It is converted to `L` first now, and the suite carries a 16-bit fixture.
- Forty thumbnails meant **forty full-resolution decodes**: four 100 MP TIFFs peaked at 3.16 GB
  RSS. Now `draft()` and `reduce()` shrink the decode before the resample, and a two-slot
  semaphore bounds how many decodes run at once. Measured with six concurrent requests on two
  81 MP TIFFs: **3 744 MB before, 1 271 MB after** — and the peak now follows the largest file
  instead of the number of requests.
- `/thumb/N` was cached for ten minutes while the URL is an *index* — after `s` the grid showed
  the old order's pictures. It revalidates with an ETag, like `/img`.
- The wheel and the background-click were not gated by the overview: one scroll over the grid
  paged the stage underneath, and a thumbnail click also ran the page-turn. Both handled.
- Opening the grid **discarded the `m` pin** instead of suspending it. Restored on close.
- `?`, `f`, `h`, `z`, `i` were dead while the grid was up. They pass through; `Home`/`End` now
  move the selection; `y` copies the selection's path.
- The key sheet was **not modal**: `p` paged behind it and `g` opened the grid under it, so `Esc`
  had two things to close. It is modal, and it claims the keys before the grid does.
- `g` pressed before the manifest landed was swallowed. It waits.
- `Enter` / `Esc` / `,` `.` were missing from the sheet (and `,` `.` from the README): the sheet
  called itself complete, so it now is.

**The order, and answers about it**
- A sizing pass that spanned a re-sort wrote the old files' dimensions into the cache under the
  new indices, and into SQLite under the *new* path. `dims_range()` now carries an epoch and
  reports nothing rather than something wrong, and stores by the path it measured.
  `scripts/test_sortrace_server.py` proves it in-process: guard in place → 0 of 40 wrong; guard
  removed → **31 of 40 wrong**.
- `POST /api/sort` accepted any JSON and killed the handler thread on a list body (a dropped
  connection instead of a 400). It validates the shape.
- If the manifest reload after a sort failed, the labels, `y` and `/img` disagreed about which
  file was which. The page reloads instead of lying.

**Smaller, all real**
- An unreadable picture was laid out as a **3 × 2 "pixel" image** — a 1 px cell. The placeholder
  is now page-sized (median width, 3:2), so the cell stays a cell.
- Opening a folder at its *first* image drew no outline: `state.startIdx && …` is falsy at 0. The
  manifest carries `anchor`, so a folder open is not an anchor and index 0 can be.
- `install.sh` did not create the `folio` symlink the changelog promised. It does.
- A machine with `~/.config/folio` lost its six preferences silently. They are adopted once on
  startup (the old file is left alone); the dimension cache at `~/.cache/folio` is left behind,
  which costs one re-measure and is now said out loud.
- Documentation corrected where the audit found it wrong: "animated GIF and WebP show their
  first frame" (only above the transcode threshold), "~1 300-line file" (2 400), "one request
  batch" (forty requests, 48 kB), and the claim that the key sheet cannot drift from the code.
- The release number existed only in a git subject; `--version` now says 0.16.

**Verified:** 60 server assertions, 68 browser checks, 9 grid-block checks, the browser and
in-process race probes (each with a negative control), layout tests, the anchor probe, the
geometry audit (0.068 % worst aspect error, no overflow) and 113 ms first paint.

## 0.15 — 2026-12-13

**Renamed to `kehys`** (Finnish for *frame*). `folio` was taken on PyPI, npm, crates.io and in
the AUR by unrelated projects, so it could never be published; `kehys` was free in all four
on 2026-12-13. The cache and config directories, the desktop entries, the icon and the token
header (`X-Kehys-Token`) moved with it; `folio` stays as a symlink so the old habit still works.
Changelog entries below this line say `folio` because that is what it was called then.

**Added** — four keys, and no more:
- `g` — overview of the folder as thumbnails, one screenful at a time (8 × 5), arrows move,
  `Enter` jumps, `g`/`Esc` closes. Served by `GET /thumb/N`: 200 px longest edge, JPEG (PNG
  where there is alpha), 96-entry memory cache. The full bitmaps are a megabyte each, which is
  40 MB for one screen of grid — hence a thumbnail route rather than reusing `/img`.
- `?` — the key sheet, generated from one table so it cannot drift from the code.
- `y` / `Y` — copy the path / the filename of the page's first image.
- `s` — re-sort the folder live (name → mtime → size) through `POST /api/sort`, token-gated;
  the page reloads the manifest and re-flows at the top. Not remembered: a folder's own order
  is the honest default.

**Why only these four.** The point is a small tool that does one thing. Everything added here
answers a question the viewer already raised (which file is this, where am I in the folder,
what can I press) rather than inventing a new mode.

**Fixed while verifying them**
- The manifest now carries `sort`, and the page adopts it. The server keeps its order across
  page loads while the page started from `"name"`, so after one `s` a reload made the next `s`
  a no-op. (`docs/DECISIONS.md` §12.)
- A sizing answer that was in flight across a re-sort is discarded instead of applied: it
  describes the old order, and applying it fits a picture with another picture's aspect.
  Measured with `scripts/probe_sortrace.js`, which fails loudly without the guard: 24 of 24
  dimensions wrong at the moment the late answer lands. (§13.)

## 0.14 — 2026-12-13

**Added**
- `settings.example.json` in the repo, and the settings file grew to the six preferences
  worth keeping: `minFill`, `perPage`, `metaScale`, plus `shrink` (downscale edge, `0` =
  never), `opener` (what a click launches, empty = `xdg-open`) and `hud` (the info line).
- `h` cycles the info line: `auto` (small windows only) → `always` → `never`, remembered.
- `--shrink` and `--opener` become defaults-from-settings when not passed, so a machine
  preference is set once instead of remembered per command line.

**Fixed (documentation)**
- `docs/DECISIONS.md` still claimed "no config file" after 0.13 introduced one. Rewritten as
  decision 8, with the reversal and its reasoning stated rather than quietly dropped.
- The options table said the fill and per-screen defaults were fixed; they are "saved, else".

## 0.13 — 2026-12-12

**Changed**
- The metadata text now starts at **70 %** (the size he settled on) instead of 100 %.
- `↑` / `↓` are the layout control: they raise and lower the fill threshold (85 % default),
  which is the number that decides how many images share a screen, and the hint reports the
  new page count. `[` / `]` remain aliases.
- **`m` held + `↑` / `↓`** sizes the metadata text, so both live on the arrows without a
  mode. Holding `m` no longer flashes the strips: OS auto-repeat is ignored, one press is
  one toggle.

**Added**
- Settings save themselves: fill, per screen and text size go to
  `~/.config/kehys/settings.json` (atomic write) the moment they change, and are restored on
  the next open. Flags still win for the run that passes them.

## 0.12 — 2026-12-12

**Changed**
- The prompt is readable in full instead of teased: the strip grows upward to hold up to
  80 % of the picture (17-20 prompt lines on a tall 3-up page), where it used to clamp at
  four lines.
- `↑` / `↓` now size the metadata text (70-240 %, 100 % default); they no longer page.
  Page with `←` `→`, space, `PgUp`/`PgDn`, `n`/`p`, the wheel, or a background click.
  `,` `.` stay as aliases.
- The info line (page, range, fill %, filename) moved to the **top-left** and now only shows
  on smaller windows (≤ 2100 × 1250 CSS px) and never in fullscreen, instead of flashing at
  the bottom on every page change.

## 0.11 — 2026-12-12

**Fixed**
- `m` no longer loses the panels when the pointer moves: a hover only reveals its own strip
  and never clears the others while "show all" is on.
- The strip had no prompt line whenever the file's text blob was neither a ComfyUI graph nor
  an A1111 block, which read as a two-row box and copied nothing. kehys now reads *every*
  text blob (including A1111's Exif UserComment in JPEG/WebP) and, for anything it cannot
  classify, still shows the opening and copies it verbatim.
- A1111 tails full of JSON debris (`Civitai resources: [...]`) no longer print junk fields;
  only the known generation fields are kept.

**Changed**
- The strip is bigger and scales with window height (`clamp(12px, 1.25vh, 19px)`), so a 4K
  screen is not stuck with 1080p type, and `,` / `.` scale it by hand. Prompt clamp 4 lines.

## 0.10 — 2026-12-12

**Added**
- A metadata strip on *every* image, not one box per page: three lines at most (pixel size,
  bytes, format, date; then EXIF or the generation settings; then the prompt). `m` shows
  them all at once, hover shows just one.
- Generation metadata: ComfyUI's PNG `prompt` chunk is read through the sampler's own links,
  so the strip shows the checkpoint (following LoRA chains back to the loader), sampler,
  scheduler, steps, cfg, latent size, seed, LoRA count and the positive prompt. Automatic1111
  `parameters` blocks work too.
- Click a metadata strip to copy the prompt (with its negative prompt); shift-click copies the
  whole raw graph as JSON through the new `/api/prompt` route. Clipboard with a legacy
  textarea fallback, so it works in the Chromium app window.
- `scripts/mkcomfy.py` builds PNGs carrying ComfyUI prompt data; `scripts/probe_meta.js`
  checks the strips and reads the clipboard back.

**Fixed**
- Dolphin's "View in Kehys" failed with *"You are not authorized to execute this file"*:
  Plasma 6 runs service menus through KIO, which refuses a `.desktop` that is not itself
  executable. `install.sh` now `chmod 755`s it.

**Changed**
- The single stacked label/value box is gone; it covered half the screen once two images were
  in view.

## 0.9 — 2026-12-12

The first pass that survived an independent audit. Everything before this is history.

**Added**
- Metadata panel: `m` pins it for the page's first image, hovering shows ~0.6 s later.
  Pixels, bytes, format, modified time, EXIF (camera, model, lens, exposure, aperture,
  ISO, focal length, taken). Unreadable files say "could not be read".
- Lazy dimension streaming: `/api/dims` in chunks, 16-thread reader, sqlite cache stamped
  with the file size, background sweep. A 2 532-image sshfs folder paints in ~165 ms warm.
- Size-change repair: `/api/verify` re-measures files whose byte size moved and re-lays
  the page, so a re-exported crop does not keep the old aspect ratio.
- `/img` revalidates with an ETag instead of a one-hour cache.
- Formats Chromium cannot decode (TIFF, HEIC, JXL) are transcoded with the right MIME.
- Desktop integration: icon set, app entry, Dolphin "View in Kehys" service menu,
  `install.sh` (idempotent, checks assets first).
- Test suite in `scripts/`: layout rule, 20 server assertions, live DOM geometry,
  first-paint timing, anchor stability, metadata panel.

**Security**
- Mutating routes (`/quit`, `/close`, `/open/N`) are POST-only, require the per-run
  session token and a loopback `Host`; a non-loopback Host is refused on every route.
- The server binds port 0 (kernel-assigned) and never takes a path from a request.

**Fixed**
- `reflow()` anchored on the new plan, so `[`, `]`, `1-9` and window resizes jumped the
  reader forward. Measured: files 6..8 + one `[` landed on 8..11; now 4..7.
- Re-encoded payloads were served with the original MIME type (JPEG bytes as image/tiff).
- Unreadable files were cached as 3:2 and reported as "3 × 2" pixels.
- A failed `/api/verify` disabled repair for those files for the whole session, and the
  client marked indices it had never asked about (the server truncates at 24).
- The idle watchdog left the sqlite WAL/-shm behind on every idle exit.
- `--per-page 40` was accepted while only `1-9` did anything; `Ctrl+Q` quit the viewer.
- KWin raise loaded its script four times per image opened and never cleaned up the file.
- The one-image argument opened a one-image viewer; it now means "this folder, at this
  image", with `--files-only` for the literal reading.
- Opening a 2 532-image folder took 11.4 s before names and dimensions were split.

## 0.1 — 2026-12-11

- First working version: justified rows, 85 % screen-fill rule, arrow-key paging,
  `--min-fill`/`--per-page` controls, Chromium `--app` window, click to open in Gwenview.
