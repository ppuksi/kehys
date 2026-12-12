# kehys

A folder of pictures, shown as **pages**: each screen holds the largest number of
complete, uncropped images that still fills it, chosen from their real aspect ratios.
Arrow keys page through the folder.

Two square photos per screen, three tall portraits, five filmstrips, two stacked
panoramas, one 19:9 wallpaper. You do not configure that, and you never tune a row
height. That is the whole idea.

![Three tall pictures on one page](docs/screenshots/01-three-tall.png)

```
kehys ~/Pictures/2026-06            # a folder
kehys photo.jpg                     # that folder, opened at that photo
kehys -r ~/Pictures                 # walk subfolders (a flat folder with no images
                                    #   walks them anyway rather than refusing to start)
kehys --files-only a.jpg b.png      # exactly these files
```

## The rule

For the image at index *i*, kehys tries n = 1..`--per-page` (default 6) and keeps the
**largest n whose single row still covers at least `--min-fill` of the screen**
(default 85 %). A page is one justified row. If no single row clears that bar, it takes
the largest *two-row* arrangement that does, which is what stacked panoramas and mixed
folders need. If nothing clears it, it takes the fullest arrangement available and you
get a slightly emptier page rather than a crash.

Nothing is ever cropped or stretched, and the count is quantised into discrete pages
rather than a scrolling grid. `--min-fill 0.75` packs more, smaller images per screen;
`[` and `]` change it live.

## Install

```sh
./install.sh
```

That copies the script to `~/.local/bin/kehys`, installs the icon set, the application
entry (so kehys appears in *Open With* for folders and images) and the Dolphin
right-click action **View in Kehys**. It is idempotent and only rewrites the executable
path in the `.desktop` files.

Requirements: **Python 3.10+**, **Pillow**, and ideally a **Chromium-based browser**.
Pillow is what makes the whole idea work: without it every image is laid out as 3:2 and
kehys says so on startup. kehys serves the folder on loopback and drives a Chromium
`--app` window with its own cached profile (`~/.cache/kehys/chrome`, kept so repeat opens
are fast), so it never touches your everyday browser; if no Chromium-family binary is
found it falls back to `webbrowser.open`. On KDE Wayland it also raises the app you click
through to via KWin scripting; elsewhere that step is skipped.

## Keys

| | |
|---|---|
| `→` `←` `space` `PgUp/PgDn` `n` `p` | page (also mouse wheel, or click the empty background) |
| `Home` `End` | first / last page |
| `1`–`9` | max images per screen |
| `[` `]` | pack tighter / bigger (the fill rule) |
| `↑` `↓` | raise / lower the layout fill (85 % default) |
| `m` | metadata strips on/off (all images on the page) |
| `m` held + `↑` `↓` | metadata text smaller / bigger (70 % default) |
| `,` `.` | the same, smaller / bigger |
| hover an image | its own strip, after ~0.6 s |
| click a metadata strip | copy the prompt (shift-click: the raw text) |
| click an image | open it in your default image app |
| `o` | open this page's first image |
| `y` / `Y` | copy the path / the filename of this page's first image |
| `g` | overview grid of thumbnails (arrows move, `Enter` opens, `g`/`Esc` closes) |
| `s` | sort the folder live: name → mtime → size |
| `f` / `Esc` | fullscreen on / off (`Esc` is the browser's own fullscreen exit) |
| `h` | info line: auto (small windows) / always / never |
| `z` | pixelated resampling for pixel art |
| `i` | re-flash the status line |
| `?` | the key sheet (every binding, on screen) |
| `q` | quit |

`z` only changes how the browser samples the bitmap. If you are looking at large pixel
art, pass `--shrink 0`: kehys downscales anything past 2600 px before sending it, and no
CSS can undo that.

## What it looks like

Captured from a generated demo set (`python3 scripts/mkdemo.py`, 25 abstract plates in six
ratios), so nothing personal is on display. Dark background, no browser chrome: that is what
the window is.

| | |
|---|---|
| ![Four pictures, different shapes, one page](docs/screenshots/02-mixed-page.png) | ![Two panoramas stacked](docs/screenshots/03-two-up.png) |
| **A mixed page.** Four plates of different shapes, packed to fill the screen; nothing cropped, nothing stretched. | **Two panoramas.** When one row cannot fill the screen, two rows can. |
| ![Thumbnail overview](docs/screenshots/05-overview.png) | ![The key sheet](docs/screenshots/06-key-sheet.png) |
| **`g` — the overview.** One screenful of thumbnails at a time; arrows move, `Enter` opens. | **`?` — the key sheet.** Every binding, on screen, from one table. |

![Metadata strips with a generation prompt](docs/screenshots/04-metadata.png)

**`m` — the strips.** Size, bytes, format, and for a generated picture the recipe: model,
sampler, steps, seed and the prompt. Click a strip to copy the prompt.

## Metadata

Every image carries its own strip along its bottom edge, three blocks at most: pixel size,
bytes, format and modified date; then EXIF (camera, lens, exposure, aperture, ISO, focal
length) or the generation settings; then the prompt. `m` shows every strip on the page at
once, hovering one image reveals just its own.

A long prompt is readable in full, not teased: the strip grows upward until it holds 80 % of
the picture, so a 2 000-character recipe shows whole. The text starts at 70 % and `m` + `↑` /
`↓` scales it (50 %–240 %, also scaled by window height, so a 4K screen does not get 12-pixel
type).

**The layout rule is adjustable while you browse.** `↑` / `↓` (or `[` / `]`) move the fill
threshold, which is the one number that decides how many images fit on a screen: raising it
means bigger pictures, fewer per page. The info line reports the new page count as you go.

**The info line is for small windows.** Page number, file range, fill percentage and filename
appear in the top-left corner only when the window is not big (≤ 2100 × 1250 CSS px), and
never in fullscreen. On a large screen the pictures get the whole frame.

**Generated images are read properly.** kehys reads every text blob an image carries and
works out what it is: ComfyUI's graph (positive/negative through the sampler's links, the
checkpoint found through LoRA chains, sampler, scheduler, steps, cfg, latent size, seed,
LoRA count), Automatic1111's `parameters` block, or A1111's Exif UserComment for JPEG/WebP.
Anything else with text in it, even a hand-written `Description`, still shows its opening
and can be copied. Click a strip to copy the prompt text with its negative prompt,
shift-click to copy the raw text verbatim, ready to paste back into ComfyUI or A1111. An
image with no text at all copies its filename instead.

A file the image library cannot open says so rather than inventing a pixel size.

## Options

| | |
|---|---|
| `-n`, `--per-page {1..9}` | max images on one screen (default: saved, else 6) |
| `-f`, `--min-fill` | minimum screen area a page must cover (default: saved, else 0.85) |
| `-r`, `--recursive` | walk subfolders |
| `-s`, `--sort name\|mtime\|size` | order (default name, natural: `img10` after `img9`) |
| `--shrink N` | downscale files longer than N px before sending (default: saved, else 2600, `0` = never) |
| `-p`, `--port N` | fixed port (default 0 = the kernel picks a free one) |
| `--browser CMD` | browser to drive (default: autodetect Chromium family, then your default) |
| `--opener CMD` | what a click opens (default: saved, else `xdg-open`, e.g. `--opener gwenview`) |
| `--files-only` | show exactly the files given, not their folder |
| `--no-open` | serve and print the URL, do not open a window |
| `--idle N` | exit after N idle seconds with no viewer (default 45, `0` = never) |
| `--list` | print the resolved file list and exit (`*` marks the start image) |
| `--version` | print the version and exit |

Videos in the folder are skipped and counted. When you open a single image, that image
is outlined so you can see where you came in.

## Settings

Six preferences are remembered in `~/.config/kehys/settings.json`, saved the moment you
change them and read back at startup. `settings.example.json` in the repo is the same shape
with the defaults, if you would rather write the file by hand before the first run.

| key | default | what it does |
|---|---|---|
| `minFill` | `0.85` | share of the screen a page must cover; `↑` `↓` (`[` `]`) change it |
| `perPage` | `6` | max images on one screen; `1`–`9` |
| `metaScale` | `0.7` | metadata text size; `m` + `↑` `↓` |
| `shrink` | `2600` | downscale images longer than this edge before sending; `0` = never |
| `opener` | `""` | command a click launches (empty = `xdg-open`, else e.g. `"gwenview"`) |
| `hud` | `"auto"` | the info line: `auto` (small windows), `always`, `never`; `h` cycles it |

Flags still win for the run that passes them (`-f 0.9`, `-n 4`, `--shrink 0`,
`--opener gwenview`), and the saved values are what the keys start from. Delete the file to
return to the defaults. Values are clamped on the way in, so a hand-edited `0.1` becomes
`0.5` instead of a crash.

## Speed

Opening a folder does not size it up front. Names come from one directory read;
dimensions stream in as pages need them, in chunks, with a 16-thread reader, a persistent
cache (`~/.cache/kehys/dims.sqlite`) and a background sweep that keeps paging paid for.

Measured on the author's box, 2 532 images on an sshfs mount: the page is painted in
**165 ms** with a warm cache (322 ms cold), and the whole folder finishes sizing in 1–8 s
behind you. `scripts/probe_speed.js` reproduces that on your own folder, which is the
number that matters.

Images are served `no-cache` with an ETag, so a re-exported crop shows up on the next
page turn instead of an hour later, and a repeat render is still a 304. The cache stores
the file size it measured, so a file re-exported over the same path is noticed and the
page is re-laid instead of silently keeping the old aspect ratio.

## Honest notes

- **Prior art.** Comic readers have shown one wide page or two portrait pages since
  Comix/MComix, and the "justified layout" maths (equal-height rows, native aspect, no
  cropping) is everywhere from Flickr to every gallery plugin. kehys's own bit is small:
  making the screen-fill ratio the objective and the image count the variable, then
  paging that. If you know MComix, think of this as that heuristic opened up from {1,2}
  to {1..6} for ordinary photo folders.
- **The name.** `kehys` is Finnish for *frame*, and it was checked before committing to it:
  free on PyPI, npm, crates.io and the AUR as of 2026-12-13. The project was called `folio`
  until then, which was taken in all four places — hence the rename. (The prior-art research
  in `docs/` was written under the old name and says so.)
- **The window is a browser.** That is the price for responsive packing with no GUI
  toolkit dependency, and it means no renderer that is not a browser.
- **The server** binds 127.0.0.1 (ephemeral port by default), refuses a non-loopback
  `Host` on every route, never takes a path from a request (routes are index-keyed and
  bounds-checked), and the mutating routes need POST plus a per-run token, so another
  page in your browser cannot drive it.
- **Formats.** Whatever Pillow can open can be transcoded for display, so TIFF, HEIC and
  friends show up even though browsers cannot decode them natively. Animated GIF and WebP
  are passed through untouched while they are under the transcode threshold, so the browser
  plays them; above it they are re-encoded and only the first frame survives. If you would
  rather see the frame than the animation, that is what the threshold is for.

## Caches

Two of them, both safe to delete and both rebuilt on demand:

- `~/.cache/kehys/dims.sqlite` — measured dimensions, stamped with each file's size, so a
  re-export is noticed. This is what makes a second look at a big folder instant.
- `~/.cache/kehys/thumbs/` — the overview's 200 px JPEGs, bounded at 6 000 files (about 8 MB),
  oldest first (count-bounded, so that is roughly 7–15 MB depending on how much detail the
  pictures carry). A fresh run answers a thumbnail in 1–2 ms from here instead of decoding again.

`XDG_CACHE_HOME` moves both. `~/.config/kehys/settings.json` is the only thing worth keeping.

## Tests

```sh
python3 scripts/test_layout.py     # the 85 % rule and the packing cases (needs node)
python3 scripts/test_server.py     # dimensions, repair, metadata, token gate, ETag, Host
node scripts/audit_geometry.js 9333 http://127.0.0.1:PORT/?noclose   # live DOM geometry
node scripts/probe_speed.js 9333 "http://127.0.0.1:PORT/?noclose"    # time to first page
node scripts/probe_anchor.js 9333 "http://127.0.0.1:PORT/?noclose"   # stays on your picture
node scripts/probe_meta.js 9333 "http://127.0.0.1:PORT/?noclose"     # the strips, and the copy
python3 scripts/test_sortrace_server.py   # forced interleavings: epoch, verify, anchor
node scripts/probe_gridblocks.js 9333 "http://127.0.0.1:PORT/?noclose"  # the overview's blocks
node scripts/probe_sortrace.js 9333 "http://127.0.0.1:PORT/?noclose"   # late sizing answers
python3 scripts/mktest.py [dir]        # 9 known shapes
python3 scripts/mkcomfy.py [dir]       # PNGs carrying ComfyUI prompt data
python3 scripts/mkdemo.py [dir]        # the abstract plates used in the screenshots
```

`test_server.py` and `test_sortrace_server.py` both accept a path to a different binary
(`KEHYS_BIN`, `KEHYS_SRC`), which is how the negative controls work: remove a guard, run the
suite against the copy, and watch it fail. A test that cannot fail is decoration.

The two python suites need no browser. The rest drive a headless Chromium over the
DevTools protocol; start one with
`google-chrome --headless=new --remote-debugging-port=9333 about:blank`. Add `?noclose`
to the viewer URL or the pagehide beacon shuts the server down mid-test.

## License

MIT, see `LICENSE`.
