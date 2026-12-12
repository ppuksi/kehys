# AUDIT — kehys code + claim audit (2026-12-12)

Auditor: Reviewer A (verification pass). Mode: read-only on the source. Everything below is backed by a
`file:line` or by output I ran; where I could not confirm something I say so.

Artefact as found: `kehys` 1398 lines / 54 634 bytes (mtime 2026-12-12 20:49:02), `README.md` 5113 B,
`LICENSE` 1061 B, `install.sh` 1533 B, 2 test scripts, 4 node probes, 7 icons, 2 `.desktop` files.
Both test suites pass (quoted in §10). Python 3.14.9, node 24.24.0.

Severity key: **breaks** = wrong behaviour a user will hit / a wrong claim that misleads;
**smells** = real defect with a narrow trigger or a doc that does not match the code;
**nit** = style, dead code, hardening.

## Headline — the five I would fix first

| # | Sev | Where | What |
|---|-----|-------|------|
| 1 | smells | `kehys:503-507` | The re-encode path writes **JPEG bytes under the original MIME type**. Measured: a 7 560 140-byte TIFF served as `Content-Type: image/tiff`, body `ffd8ffe0...JFIF`. |
| 2 | smells | `kehys:154-166`, `432` | A file Pillow cannot decode is cached as **3:2 with its real byte size**, so `verify()` believes it forever. Measured: `verify(idx)= {"fixed": {}}` on an undecodable file, and `/api/meta` reports `w:3,h:2` as if it were pixels. |
| 3 | breaks | `kehys:962-966` | `reflow()` reads the anchor **after** replacing `state.pages`, so `[`, `]`, `1-9` and **any window resize** jump the view. Measured: one `[` press moves the user from files 6..8 to 8..11. |
| 4 | smells | `kehys:1045-1051`, `1067` | The client adds indices to `verified` **before** the request succeeds and never removes them on failure → one failed `/api/verify` disables repair for those images for the session. Plus `kehys:586` truncates to 24 indices. |
| 5 | smells | `kehys:657` vs `1392` | The idle watchdog `os._exit(0)` skips `store.close()`, so the WAL is never checkpointed. Measured after an idle exit: `dims.sqlite-wal` 20 632 B + `-shm` left behind for a 4-row cache. |

---

## 1. README truthfulness

**Confirmed** (read against code and/or exercised):
`--per-page` default 6 / `--min-fill` 0.85 (`kehys:1303-1307`); arrow/space/PgUp/PgDn, Home/End,
`1-9`, `[`/`]`, `m`, hover ≈0.6 s (650 ms, `kehys:997`), click-to-open, `o`, `f`, `z`, `q`
(`kehys:1121-1148`); wheel and background click paging (`kehys:1151-1181`); EXIF panel contents
(`kehys:838-849`, `169-226`); lazy dimensions with a 16-thread pool, sqlite cache and background
sweep (`kehys:373`, `803-804`, `947-955`); `~/.cache/kehys/dims.sqlite` path (`kehys:371-372`);
MIT licence; install.sh doing exactly what §7 says; "server binds 127.0.0.1, routes are index-keyed
and bounds-checked, mutating routes are POST + token" — all measured (§4).

**Claims I cannot confirm**

- **R7 (nit).** README:71-72 "the page is painted in **165 ms** warm (322 ms with an empty cache),
  and the whole folder finishes sizing in 1–8 s" over "2 532 images over an sshfs mount". There is
  no measurement artifact in the repo. The only source of those numbers is
  the measurement note attached to the build request, not a
  recorded run. `scripts/probe_speed.js` can produce the number but nothing stores its output.
  Fix: attach the run, or attribute it ("measured on the author's 2532-image sshfs folder").

**Claims that do not match the code**

- **R1 (smells).** README:20-21 "keeps the **largest n** whose row still covers at least `--min-fill`"
  vs `kehys:783` `const pick = oneRow || twoRow || fallback`. A two-row candidate with a *larger* n
  that clears the threshold is discarded whenever any one-row candidate clears. The real rule is
  "largest n among single-row candidates, else largest two-row, else best-effort". README:22-23
  then states the two-row exception, so the doc contradicts itself one line apart.
  Fix: "the largest n whose **single row** still covers ≥ min-fill; if no single row does, the
  largest two-row arrangement that does; else the fullest arrangement available."

- **R9 (smells).** README:74-75 "The cache stores the file size it measured, so re-exporting a crop
  over the same path gets noticed and the page is re-laid instead of silently keeping the old aspect
  ratio." True for the *layout*, false in three places:
  (a) `/img/N` is sent `Cache-Control: max-age=3600` (`kehys:604`; measured header), so the browser
  keeps showing the **old bitmap** for an hour inside the newly sized box;
  (b) undecodable files are cached as 3:2 and then trusted (`kehys:154-155`, `432`) — measured
  `{"fixed": {}}`, so they are never repaired at all;
  (c) `State.meta` caches per index forever (`kehys:444-446`, `470-471`) and the client caches the
  promise (`kehys:825-833`), so the `m` panel keeps reporting the old pixel size and byte count.
  Fix: `max-age=0, must-revalidate` (or size-stamp the `/img` URL); do not cache fallback dims;
  drop `_meta[idx]` and `metaCache[idx]` when `verify()` repairs an index.

- **R15 (smells).** README:56 "`z` pixel-perfect resampling, for pixel art" vs `kehys:1310-1311`
  `--shrink` default **2600** and `kehys:499-500`. Any file >2600 px and >900 kB has already been
  resampled with LANCZOS server-side; `z` only sets `image-rendering:pixelated` (`kehys:679`,
  `1131`), which cannot undo it. For big pixel-art PNGs the claim is wrong. Fix: document
  `--shrink 0`, or skip the downscale when `z` is on.

- **R16 (smells).** README:38 "Requirements: … **Pillow**". With no Pillow, `dimensions()`
  swallows the ImportError and returns `FALLBACK_RATIO` for every file (`kehys:143-155`) — the tool
  runs with every image laid out as 3:2 and says nothing. Fix: check the import at startup and
  warn, or exit.

- **R12 (nit).** README:39-40 "throwaway profile" — the profile is persistent at
  `~/.cache/kehys/chrome` (`kehys:1270-1272`), reused every run.
- **R13 (nit).** README:40-41 "On KDE it also raises …; elsewhere that step is skipped" — the real
  gate is `WAYLAND_DISPLAY` + `qdbus6` (`kehys:260`), so KDE-on-X11 is skipped too.
- **R11 (nit).** README:90 "binds 127.0.0.1 on an ephemeral port" — only by default; `-p/--port`
  exists (`kehys:1312`) and is undocumented, so the sentence is conditional.
- **R17 (nit).** README:88-89 "There is no fallback renderer on a box with no Chromium" — true for
  `--app`, but `kehys:1263-1268` falls back to `webbrowser.open(url)`, i.e. the everyday browser the
  README says it never touches.

**Behaviour the README omits** (an undocumented key is a doc bug)

- **R2 (smells).** Keys in `kehys:1121-1148` that the table (README:45-57) does not list:
  `n`/`p` (1123, 1125) as page aliases, `ArrowDown`/`ArrowUp` (1123, 1125), and `i` (1130) which
  only re-flashes the HUD — the module docstring advertises "i info" (`kehys:19`) but nothing else
  happens. Fix: document n/p and the up/down arrows, or delete them; `i` is either dead or should
  show the panel.
- **R14 (smells).** 9 of 13 CLI flags are undocumented: `-s/--sort`, `--shrink`, `-p/--port`,
  `--browser`, `--no-open`, `--idle`, `--list`, `--opener`, and `-n` (README only ever writes
  `--per-page`, never `-n`). `kehys:1296-1323` is the full set; README:12-16 shows four forms.
- **R18 (nit).** Omits the **subfolder auto-walk** (`kehys:1343-1349`: a folder with no top-level
  images silently walks subfolders), the **video skipping + count** (`kehys:102-103`, measured
  "no images found (2 videos skipped)"), the `--files-only` interaction, and the anchor outline on
  the start image (`kehys:989`).

## 2. The layout rule

The mechanism is sound and does what the README pictures: `layoutPage` scales each row to the full
width, shrinks all rows uniformly by `gamma = min(1, budgetH/sumH)` (`kehys:739-740`), and builds
cells at `it.w*r.s*gamma × it.h*r.s*gamma` (`kehys:744`) — aspect-exact, so `object-fit:contain`
(`kehys:678`) never letterboxes visibly and nothing is **ever cropped or stretched**. Verified by
reading plus the mixed fixture (aspect preserved = 0 mismatches, §10).

Edges:
- n=1 — `candidateSplits(1)` → `[[1]]` (`kehys:756`); covered by "wide 16:9 x4" → `[1,1,1,1]`.
- Last page — `limit = Math.min(maxPer, items.length - i)` (`kehys:769`); covered by "tall 2:3 x7"
  → `[3,3,1]`.
- No candidate clears the threshold — `fallback` keeps the max-fill candidate over all n **and all
  splits** (`kehys:774`), so you get a page under min-fill rather than a crash or an empty page.
  That branch is *exercised* by the mixed fixture (pages at 75 % and 82 %, §10) but **never
  asserted** — see T4.

Findings:
- **L1 (smells).** `fill` is not monotone in n: for one row of identical aspects it is
  `W/(n·a·H)`, i.e. it *falls* as n grows. That is why squares settle at 2 and 1:3 strips at 5 —
  correct behaviour, but the README's "largest n" phrasing implies the opposite shape. Same fix as R1.
- **L2 (smells).** `-n/--per-page` has no upper bound (`kehys:1303`, `type=int`). `./kehys -n 40`
  is accepted (measured rc=0) → 40-image pages, which also makes the repair path wrong (S1) and the
  HUD meaningless. Fix: `choices=range(1, 10)` to match the `1-9` keys.
- **L3 (nit).** `fill` is computed from floats (`kehys:752`) but cells are `Math.round`ed
  (`kehys:990-991`), so the HUD can report "85 % of screen" for a page that renders at 84.6 %.
- **L4 (nit).** `blockW`/`blockH` (`kehys:748-752`) are computed and never used — `render()` centres
  a flex column instead (`kehys:981-982`). Dead code.
- **L5 (nit).** `fallback` may be a *two-row* pick, so a page where nothing clears the threshold can
  still cram 6 tiny images instead of showing 1 big one. Defensible, undocumented.

## 3. Lazy dimensions + the repair path

- **S1 (smells).** `kehys:586` `fixed = self.state.verify(idxs[:24])` truncates the request, while
  the client marks **every index it sent** as verified (`kehys:1047`). Measured on 32 files with
  index 25 re-exported:
  `verify(all 31, idx 25 re-exported) -> 200 fixed = {}` but
  `verify(idx25 alone) -> 200 {"fixed": {"25": [900, 1600]}}`.
  Reachable via `-n > 24` (L2). Fix: don't cap in the handler, or chunk in the client and only
  book the indices the server confirms.
- **S2 (smells).** `verifyVisible` adds all todo indices to `state.verified` *before* the fetch
  resolves (`kehys:1047`), and the null/`.catch` paths (`kehys:1050-1051`, `1067`) keep them there.
  One failed or aborted `/api/verify` permanently disables repair for those images for the session.
  Fix: add to `verified` only inside `.then` after `r.ok`; delete on failure.
- **S3 (smells).** Fallback dimensions are cached as measurements: `dimensions()` returns
  `FALLBACK_RATIO` (3,2) on any exception (`kehys:154-155`), `dims_and_size` stamps it with the real
  byte size (`kehys:158-166`), and `verify()` skips any row whose stored size matches
  (`kehys:432`). Measured: an undecodable `c_broken.jpg` and a fake `.heic` both cache as `[3,2]`,
  `verify` answers `{"fixed": {}}`, and `/api/meta` reports `"w": 3, "h": 2` as fact. Fix: return
  `None`/`0` on failure, store NULL dims, retry on verify, and never present the fallback as pixels.
- **S4 (smells).** Metadata is cached per index forever on both sides (`kehys:444-446`, `470-471`;
  `kehys:825-833`) and never invalidated by a repair → stale size/bytes/pixels in the `m` panel
  after a re-export (see R9c).
- **S5 (smells).** WAL is never checkpointed on the idle path: `watchdog` calls `os._exit(0)`
  (`kehys:657`), bypassing the `finally` that calls `store.close()` (`kehys:1392`), which is the
  only `wal_checkpoint(TRUNCATE)` (`kehys:348`). Measured after an idle exit with a 4-row cache:
  `dims.sqlite 4096 B, dims.sqlite-shm 32768 B, dims.sqlite-wal 20632 B` all still present.
  SQLite recovers, but the WAL only ever gets truncated on a clean `/quit`. Fix: checkpoint (or
  close) in the watchdog before `os._exit`.
- **S5b (nit).** Rows can be stored with `size = 0`: `dims_and_size` swallows the `OSError` and
  returns 0 (`kehys:162-164`), and `put_many` writes it. `get_many` then hands `(w, h, 0)` back
  forever (`kehys:327`), so a file that vanished between the directory read and the header read
  keeps its cached dimensions permanently — `verify()` cannot repair it either, because its own
  `getsize` fails and it `continue`s (`kehys:428-429`). Fix: skip the row when `size == 0`, or
  delete it in `verify()`.
- **Clean here:** SQLite is only touched from request threads, always under `self.lock`
  (`kehys:319-329`, `336-339`, `347-349`). The thread pool runs nothing but `dims_and_size`
  (`kehys:402-403`), so there is no sqlite access from the pool — the `check_same_thread=False`
  connection is defensible. WAL growth is the only sqlite problem, and it is S5.
- **S6 (nit).** `State.meta` reads `self._dims.get(idx)` without `self._lock` (`kehys:455`) while the
  pool writes it under the lock (`kehys:410-411`).
- **S7 (nit).** `payload()` checks the LRU under the lock then decodes outside it (`kehys:491-509`) →
  two concurrent requests for the same index both decode; the cache can also briefly exceed
  `PAYLOAD_CACHE_MAX` by the worker count.
- **S8 (nit).** The client's `inflight` key is the exact range string (`kehys:912`), so prefetch
  (64 from hi) and an edge `go()` (64 from lo) for overlapping-but-different ranges both fire.
- **A reflow loop?** No infinite loop. Repair → `verified.delete(idx)` (`kehys:1059`) → `reflow`
  (`1064`) → `render` → verify again → the server now sees a matching size (`kehys:432`) → stops.
  But a file that is *still being written* yields a new size on every render, so the page visibly
  re-lays on each pass until the write finishes. Fix: debounce or stop after one repair per index.
- **A page that never repairs?** Only while it is on screen: `verifyVisible` is called from
  `render()` alone (`kehys:1036`), so a re-export is only noticed on the next render (a navigation,
  a resize, or a `[`). Acceptable, undocumented.

## 4. The HTTP server

Verified working: `--port 8841` honoured (measured); `--port 0` binds ephemeral in one syscall —
`http://127.0.0.1:42093/` (measured), and since the socket is never closed and rebound
(`kehys:1368-1369`) the old bind/close/rebind race is genuinely gone. Bounds: `/api/meta?i=99` and
`/img/99` → 400; `/api/verify?i=999` → `{"fixed":{}}`; `/api/verify?i=nan` → 400;
`/api/dims?s=-5&n=99999` → clamped, 4 rows from 0. Mutating routes: `GET /quit`, `GET /open` → 404;
`POST /open` without a token → 403; **with** a valid token but `Host: evil.example` → 403 (the Host
gate holds); `POST /close?t=TOKEN` (the pagehide beacon path, `kehys:1193`) → 200 and the process
exits. So no random web page can drive `/open` or `/quit` — that README claim is true.

- **H1 (smells).** No handling around the bind. Measured: a second instance on a taken port dies with
  a raw `OSError: [Errno 98] Address already in use` traceback (rc=1), and `-p 99999` with
  `OverflowError: bind(): port must be 0-65535`. `kehys:1368`. Fix: `try/except OSError` → one-line
  message and exit 2; validate `0 <= port <= 65535`.
- **H2 (nit).** Request-body draining only covers `Content-Length` (`kehys:621-624`). Measured with a
  raw socket: a chunked POST leaves its chunk in the stream and the next keep-alive request is parsed
  from it — `HTTP/1.1 400 Bad request syntax ('c')`. `sendBeacon` always sends Content-Length, so no
  user path breaks. Fix: handle `Transfer-Encoding: chunked`, or close the connection when it appears.
- **H3 (nit).** The Host gate is on `_authorised` only (`kehys:607-615`), so the **read** routes are
  ungated. Measured: `GET /api/meta?i=0` with `Host: evil.example` → 200 and the absolute filesystem
  path. Under DNS rebinding a browsing page could read paths and thumbnails (not mutate). Fix:
  apply the same Host test to `/api/*` and `/img/*`.
- **H4 (nit).** Every request refreshes `state.last_ping` (`kehys:552`, `620`), including `/ping` and
  `/img` from a foreign origin, so any page that can reach loopback keeps the process alive past
  `--idle`. Fix: only count the viewer's own ping (token or `Sec-Fetch-Site: same-origin`).
- **H5 (nit).** `/img` returns the raw exception text on a decode failure (`kehys:602-603`) — a path
  plus a Pillow message. Loopback-only, still more than the client needs.
- **H6 (nit).** `_send(204, b"", ...)` for `/favicon.ico` sends `Content-Length: 0` with a 204
  (`kehys:592`); and the `Server:` header advertises `kehys Python/3.14.9` (measured).
- **H7 (nit).** `raise_window` writes `kehys-raise-<pid>.js` into the temp dir on every
  click-to-open and never removes it (`kehys:262-267`) — the two `/open` probes I ran left
  `kehys-raise-218090.js` and `kehys-raise-219985.js` (323 B each) behind. Worse, the retry loop
  runs `loadScript`+`start` **four times** for the same script (`kehys:271-278`) and never calls
  `unloadScript`, so KWin accumulates four script instances per image opened, for the life of the
  session. Fix: one `sleep` then a single load/start; remove the file in a `finally`; unload the
  script when done.

## 5. The embedded page JS

- **J1 (smells).** The token is empty until `/api/list` resolves (`kehys:799` vs `1197-1204`) but the
  key and click handlers are installed at parse time (`kehys:1121`, `1173`). In that window `q` posts
  `/quit` with `X-Kehys-Token: ""` → 403, then still calls `window.close()` (`kehys:1111`), leaving
  the server to die on the idle timer; a click reports "could not open that file: bad token". Fix:
  ignore `q`/`o`/clicks until `state.token` is non-empty (or await the manifest first).
- **J3 (breaks).** `reflow()` reassigns `state.pages` (`kehys:963`) and only then computes the anchor
  from `state.pages[state.page]` (`kehys:965-966`), so the anchor is a page of the *new* plan at the
  *old* ordinal. Any caller without an explicit anchor — `[`/`]` (`1138-1144`), `1-9` (`1145-1147`)
  and the resize handler (`1184-1187`) — therefore loses your place. Measured with the real
  extracted functions on 15 tall 9:16 images at 1600×900: at 0.85 pages are `[0..2][3..5][6..8]…`;
  pressing `[` once (→0.70) repaginates to `[0..3][4..7][8..11][12..14]`, and the code lands on
  files **8..11** — "JUMP = 2 files forward"; the correct anchor (6, captured before the reassign)
  lands on 4..7. Every window resize does the same. Fix: capture the anchor *before* `state.pages = pages`.
- **J4 (nit).** `pending` is one global (`kehys:806`, `938-943`). Two quick presses at the edge are
  collapsed into one step, and if `ensureRange` returns early because that range is already
  `inflight` (`kehys:913`) the deferred step waits for an unrelated `grow()`.
- **J5 (nit).** `hoverTimer` is not cleared in `render()` (`kehys:994-1002` vs `973`), so a 650 ms
  timer armed on the previous page can pop the panel after the page turned; and the panel is only
  hidden when the *page index* changes (`kehys:1031-1035`), so a reflow that keeps the index (resize,
  `[`) leaves a panel describing a file that is no longer on screen. `showMeta` also shows
  unconditionally after its `await` (`kehys:836-857`), so a slow response can display over a new page.
- **J6 (nit).** `metaPinned` holds a file index (`kehys:815`, `872`); after a reflow that index can
  point off-page while the panel stays pinned. Same class as J5.
- **J7 (nit).** Dead branch: `if (state.hi === state.lo)` after the first `ensureRange`
  (`kehys:1213-1217`) can never fire, because `/api/dims` always returns a pair (the 3:2 fallback),
  never null.
- **J8 (nit).** `stage.innerHTML = ""` on every render (`kehys:974`) rebuilds every `<img>`, so each
  page turn re-decodes from the HTTP cache — the same `max-age=3600` that breaks the repair (R9a)
  is what makes this cheap. The two decisions conflict; fix them together.
- **J9 (nit).** `keydown` has no modifier guard, so Ctrl/Cmd+Q quits and Ctrl+F toggles fullscreen
  (`kehys:1121-1147`); digits don't `preventDefault` (`kehys:1145`).
- **J10 (nit).** `Esc` is not handled in code at all — the README's "`f` / `Esc` fullscreen on/off"
  relies on Chromium's native exit. It works; the code just never mentions it.
- **Clean here:** `escapeHtml` covers filenames in the HUD and every meta key/value (`kehys:853-854`,
  `1023`, `1070-1072`), so a filename cannot inject markup. The favicon is a well-formed inline SVG
  data URI with `#` escaped as `%23` (`kehys:669`) and `/favicon.ico` answers 204. The 4 s ping
  (`kehys:1190`) and the `?noclose` guard on the pagehide beacon (`kehys:1191-1195`) are correct, and
  the beacon's `?t=` form is accepted by the server (measured 200). `m` does not conflict with
  anything.

## 6. Metadata / EXIF

- **E10 (smells).** `payload()` sets the MIME in the RGBA branch but **not** in the RGB re-encode
  branch (`kehys:502-507`). Measured on a 7 560 140-byte TIFF served from `/img/0`:
  `Content-Type: image/tiff`, `Content-Length: 1889197`, first bytes `ffd8 ffe0 0010 4a46 4946` —
  i.e. a JPEG labelled TIFF (Pillow confirms the served bytes are JPEG 1800×1400). This hits every
  large non-JPEG RGB file (PNG, WebP, BMP, TIFF, HEIC): Chromium sniffs and usually still displays
  it, but any client that trusts the type is wrong. Fix: `mime = "image/jpeg"` in the else branch.
- **E9 (smells).** The pass-through decision is by *size*, not format (`kehys:485`): anything
  ≤900 000 B is served raw, and `.tif/.tiff/.heic/.jxl` are in `IMG_EXTS` (`kehys:52-55`) although
  Chromium cannot decode them in `<img>`. Measured: a 360 140-byte TIFF served raw as
  `Content-Type: image/tiff` with `II*` magic → a blank cell, no error, no hint. The same file over
  900 kB *would* display (via the re-encode path). Fix: re-encode anything outside Chromium's native
  set regardless of size, or drop those extensions.
- **E1 (smells).** EXIF ASCII tags arriving as `bytes` are rendered as `b'...'`: `read_exif` does
  `text = str(val).strip()` (`kehys:221`) with no decode. Some cameras and most EXIF editors write
  `Software`/`Make`/`Model` that way. Fix: `val.decode(errors="replace")` when `isinstance(bytes)`.
- **E2 (nit).** Exposure bias (37380) falls through to `str()` (`kehys:220-223`), so an `IFDRational`
  renders as `-0.3333333333333333` instead of `-1/3`. Fix: route it through `_fmt_rational`.
- **E3 (nit).** `_fmt_rational` returns the numerator when `den == 0` (`kehys:186-187`), so a 0/0
  focal length reads "0 mm".
- **E4 (smells).** Fallback dims presented as pixels — same root as S3. Measured twice:
  `/api/meta` on a garbage `.jpg` and on a fake `.heic` → 200, `"w": 3, "h": 2`, and **no `format`
  key**, so the panel silently drops the Format row and shows a fabricated size.
- **Does `/api/meta` ever raise?** No — every branch is wrapped (`kehys:449-469`) and both probes
  returned 200, including for a file Pillow cannot open. Missing tags, GPS-only EXIF (`get_ifd`
  returns `{}`), tuples vs `IFDRational` (`kehys:178-192`), PNG without EXIF and `None` values are
  all handled. That part is solid.
- **E8 (nit).** `info.setdefault("w", im.size[0])` (`kehys:461-462`) deliberately keeps the
  EXIF-rotated size from `_dims` over Pillow's raw size — correct, but worth a comment, because
  `format`/`mode` then come from the un-rotated file.

## 7. install.sh and packaging

- **P1 (smells).** `packaging/kehys.desktop:14` advertises `MimeType=…;image/svg+xml;`, but `.svg` is
  **not** in `IMG_EXTS` (`kehys:52-55`). "Open With Kehys" on an SVG silently shows the folder, or
  exits 1 with "no images found" if the folder holds only SVGs. Fix: drop `image/svg+xml` from both
  MimeType lines (or add `.svg` and a rasteriser).
- **P2 (smells).** Both shipped `.desktop` files hardcode the author's path —
  `Exec=~ %F` (`packaging/kehys.desktop:9`,
  `packaging/kehys-servicemenu.desktop:15`). The repo is not portable as shipped; only install.sh's
  `sed` makes it work for someone else, so copying a `.desktop` by hand points at ~
  Fix: ship `Exec=kehys %F` and let the sed rewrite it.
- **P3 (nit).** The sed replaces the whole line — `s|^Exec=.*|Exec=${BIN}/kehys %F|`
  (`install.sh:27-29`) — so any argument the packaged file ever carries (e.g. `--files-only`) is
  silently dropped, and an `&` or `|` in `$HOME` would corrupt the replacement. Neither file carries
  flags today, so no live damage.
- **P4 (nit).** A missing asset aborts *after* the binary is installed, with only coreutils'
  `install: cannot stat` (`install.sh:14-23`, `set -eu`) — a half-install and no summary. All six
  PNGs are present and correctly sized (verified with Pillow: 16, 22, 32, 48, 64, 128, all RGBA) and
  `kehys.svg` is 1082 B of well-formed SVG, so the loop is safe today.
- **P5 (nit).** `kbuildsycoca6` only (`install.sh:31`): on Plasma 5 the service-menu cache is never
  refreshed and the right-click entry appears only after a relogin. Fix: try 6, then 5.
- **P6 (nit).** The requirements banner prints *after* everything is installed (`install.sh:39-43`);
  nothing checks for python3 / Pillow / Chromium up front.
- **P9 (nit).** The two MimeType lists disagree: the app entry has `image/bmp` and `image/svg+xml`,
  the service menu has neither; neither lists `image/jxl` although `.jxl` is in `IMG_EXTS`.
- **Clean here:** install.sh is idempotent (`mkdir -p` + `install` overwrite), quoting is correct
  throughout (`"$SRC/..."`, `CDPATH= cd -- "$(dirname -- "$0")"`), modes are right (755 script, 644
  assets), the `case ":$PATH:"` warning (`install.sh:34-37`) is correct, the assets land in the
  standard XDG locations, and the service-menu file uses the current KDE form
  (`Type=Service`, `X-KDE-ServiceTypes=KonqPopupMenu/Plugin`, `Actions=` + `[Desktop Action openKehys]`,
  `%F` for a multi-selection).

## 8. The tests

Both suites pass (§10). What they actually protect: the packing table (9 aspect/cap cases), aspect
preservation, "every image paged once", and on the server side the manifest, dims streaming, one
repair of a *decodable* re-export, a metadata payload, and the token gate on both mutating routes.

- **T2 (smells).** The "fill rule honoured" assertion only re-plans with `[n+1]`, **one row**
  (`test_layout.py:55-57`), so it cannot notice a page that a two-row (or n+2) arrangement would have
  filled better. Fix: try every split for every larger n.
- **T3 (smells).** Nothing pins the README's central claim, "a second row is used only when a single
  row cannot fill". The pano case shows a two-row page being *chosen*, but there is no fixture where
  a one-row candidate clears 0.85 **and** a larger-n two-row candidate also clears, asserting that
  the one-row wins. That is exactly the case R1 mis-describes.
- **T4 (smells).** No assertion for the fallback path (no candidate clears min-fill): that it happens,
  that it takes the maximum fill, that n is sane. The mixed fixture *prints* 75 % and 82 % pages
  (§10) and asserts nothing about them.
- **T6 (smells).** `test_server.py` never exercises the path the page itself uses: the `?t=` query
  token on `/close` (the pagehide beacon, `kehys:1193`) and on `/open`. Only the header path
  (`test_server.py:108`). I measured the query path working (200), so it is a coverage gap.
- **T7 (smells).** No Host-gate test at all (`test_server.py:33-41` sends no Host header), and the
  Host check is the one security control the README advertises. I measured 403 with
  `Host: evil.example` and 200 with the right Host.
- **T8 (smells).** No test for the 24-index cap (S1) or the fallback-cache staleness (S3) — the two
  cache bugs I found by probing. The repair test only covers a decodable file whose size changed.
- **T5/T9/T10 (nits).** Missing: a single-image folder; `--per-page` > 6 (only the cap-4 case); an
  extreme 10:1 aspect; an undecodable file (`/img` 500 path, `/api/meta` with no `format`);
  keep-alive/body draining (H2); and WAL/close on the idle path (S5).
- **T11 (nit).** If `node` is missing, `test_layout.py` dies with a Python traceback
  (`test_layout.py:69`) instead of the "needs node" line the README promises.
- **T12 (nit).** The extraction end-marker is a cosmetic comment string
  `"/* ---...--- viewer --"` (`test_layout.py:15`); rewording that comment makes the test either
  crash (`ValueError` from `index`) or silently test the wrong slice.
- **T13 (nit).** `scripts/mktest.py:4` writes into
  `$TMPDIR` — another run's temp directory,
  hardcoded, no argument. It will fail on any other machine and it does not belong in the repo.

## 9. LICENSE

- **L1 — clean.** `LICENSE` is byte-for-byte the canonical MIT/Expat text apart from the copyright
  line. I diffed it against the standard template: `IDENTICAL to canonical MIT/Expat apart from the
  copyright line` (21 lines, 1060 chars + trailing newline = 1061 B on disk).
- **L2 (nit).** `Copyright (c) 2026 the user` — correct for a single author and legally sufficient, but a
  first name alone is weak for enforcement. Add a surname or a handle. The source carries
  `# SPDX-License-Identifier: MIT` (`kehys:2`); the LICENSE file itself has no SPDX line (fine).
- **L3 — clean.** README:112-114 ("MIT, see `LICENSE`") matches.

## 10. Test run (real output)

```
$ python3 --version
Python 3.14.9

$ python3 scripts/test_layout.py
PASS square 1024x1024 x6            got=[2,2,2]
PASS tall 2:3 x7                    got=[3,3,1]
PASS tall 9:16 x15                  got=[3,3,3,3,3]
PASS wide 16:9 x4                   got=[1,1,1,1]
PASS pano 4:1 x4                    got=[2,2]
PASS strip 1:3 x7                   got=[5,2]
PASS strip 1:3 cap 4                got=[4,3]
PASS cap 2 on tall                  got=[2,2,2]
PASS pack looser (0.70)             got=[4,4,4,3]
PASS aspect preserved (mixed)       got=0
PASS fill rule honoured (mixed)     got=0
PASS every image paged once         got=14
   mixed pages: 3,2,6,3  fills: 87%,75%,97%,82%
ALL LAYOUT TESTS PASSED
exit=0

$ python3 scripts/test_server.py
PASS  server started
PASS  manifest served
PASS  manifest lists 3 files
PASS  manifest carries a session token
PASS  dims for all three files
PASS  verify notices the re-export
PASS  dims follow the repair
PASS  metadata has size and type
PASS  GET /quit is gone
PASS  GET /open is gone
PASS  POST /quit without a token is refused
PASS  POST /open without a token is refused
PASS  POST /quit with the token is accepted
PASS  server exits when told to

ALL SERVER TESTS PASSED
exit=0
```

Note the mixed fixture: pages at **75 %** and **82 %** on a 0.85 minimum — the fallback path, passing
silently because nothing asserts on it (T4).

Live probes I ran (`$TMPDIR`,
`probe_audit2.py`, `probe_reflow.mjs`), all with `XDG_CACHE_HOME` redirected into my own temp dir so
`~/.cache/kehys` was never touched, ports 8841-8847 only, every process killed by PID:

```
--port 8841 honoured: PASS          port 0 -> http://127.0.0.1:42093/
dims  = 200 {"start": 0, "dims": [[1600, 900], [800, 1200], [3, 2], [3, 2]]}
meta(broken jpg) = 200 {"name": "c_broken.jpg", ... "w": 3, "h": 2}
meta(heic)       = 200 {"name": "d_heic.heic", ... "w": 3, "h": 2}
img(broken jpg)  = 200 not a jpeg at all
meta(bad idx)    = 400 bad index
verify(nan)      = 400 bad index list
verify(oob)      = 200 {"fixed": {}}
POST /open no token        = 403 bad token
POST /open with token      = 200 {"file": "a_wide.jpg", "cmd": "xdg-open ..."}
POST /open token+evil Host = 403 bad token
POST /close?t=TOKEN (query)=  200 bye
second instance on a taken port: rc=1, OSError: [Errno 98] Address already in use (traceback)
-p 99999: OverflowError: bind(): port must be 0-65535.
WAL after idle exit rc=0: dims.sqlite 4096, -shm 32768, -wal 20632  (all still present)
keep-alive, Content-Length body: 2 responses, correct
keep-alive, chunked body:        HTTP/1.1 400 Bad request syntax ('c')
/img/0 (7 560 140-byte TIFF): Content-Type: image/tiff, Content-Length 1889197,
                              magic ffd8ffe000104a4649460001 -> Pillow: JPEG 1800x1400
/img/1 (360 140-byte TIFF):  Content-Type: image/tiff, magic 49492a00 (raw TIFF)
verify(idx31 broken, cached fallback) -> 200 {"fixed": {}}
verify(all 31, idx 25 re-exported)    -> 200 fixed = {}
verify(idx25 alone)                   -> 200 {"fixed": {"25": [900, 1600]}}
reflow: pressing [ once on 15 tall images -> lands on files 8..11 instead of 4..7 (JUMP = 2 forward)
LICENSE: IDENTICAL to canonical MIT/Expat apart from the copyright line
icons: 16,22,32,48,64,128 all match their filenames, RGBA
```

## Verdict

The engineering is better than most of what I audit: no crop/stretch path, aspect-exact cells, a
real token gate with a second Host check, port 0 done correctly, bounds checks on every route, and
`/api/meta` genuinely cannot be made to raise. The defects cluster in three places — the MIME type on
the re-encode path (1), the cache's treatment of "I could not read this file" as a measurement (2),
and the client's `verified` bookkeeping plus its post-reassignment anchor (3, 4). Fix those four and
the README's two overclaims (R1, R9) and the gap between the repo and its own documentation closes.

Sections 1-10 all checked. Nothing marked NOT CHECKED.

DONE 33362
