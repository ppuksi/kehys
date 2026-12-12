# Changelog

Versions are dated; folio is a personal tool and does not follow a release cadence.
Semantic-ish: `0.x` while the page rule can still change.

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
- Desktop integration: icon set, app entry, Dolphin "View in Folio" service menu,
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
