# kehys

*A frame for a folder of pictures.*

**kehys** shows a folder as a series of **pages**. Each screen holds as many complete,
uncropped images as it can fit, chosen from their real aspect ratios, and the arrow keys move
from one page to the next.

Two square photos fill a screen. So do three tall portraits, five filmstrips, two stacked
panoramas, or a single 19:9 wallpaper. You never configure that and you never drag a row height
around: it is worked out from the pictures themselves. That is the whole idea.

![Three tall pictures on one page](docs/screenshots/01-three-tall.png)

```
kehys ~/Pictures/2026-06            # open a folder
kehys photo.jpg                     # open that photo's folder, at that photo
kehys -r ~/Pictures                 # walk the subfolders too
kehys --files-only a.jpg b.png      # just these files
```

## How a page is chosen

There are **three page rules**, cycled with `a` (the `--layout` flag picks one at startup, and
the choice is remembered):

| rule | what decides the count | the knob |
|---|---|---|
| `legacy` | the **largest count whose page still covers at least `minFill`** of the screen (the rule since 0.9) | `↑` `↓` / `[` `]` move the fill bar |
| `count` | exactly `perPage` images per screen, last page whatever is left | `1`–`9` or `↑` `↓` pick the count |
| `auto` | the solver below picks the count for each page | `↑` `↓` or a digit drops into `count` |

`legacy` is a page of one or two justified rows: every row is scaled to the screen width and
the rows share the height, scaled down uniformly if they would overflow. It is the default and
it is what the pictures above were packed with.

`auto` and `count` use the newer solver (the same one **kela**, the video sibling, runs): a page
is up to four justified rows — or the same transposed into columns — and every image in a row
gets the **same height**, so a mixed row has a straight bottom edge instead of the ragged one a
single scale per row leaves. Rows (or columns) must be of comparable size, so no page shows one
full-screen image over a strip of thumbnails, and columns are used only when they fill the
screen clearly better. `auto` then scores each candidate page on fill minus a small price per
extra image and runs a dynamic programme over the next 24 images, so the count per page is what
the folder itself asks for (a uniform 16:9 set → 4 per screen, 5:4 → 6, a mixed set → 2 or 5)
and a page never depends on more than those 24, so nothing re-packs under you while the folder
is still being measured.

Nothing is ever cropped or stretched, and the result is a set of discrete pages rather than a
scrolling grid you have to hunt through. `--min-fill 0.75` packs more, smaller pictures onto a
screen in `legacy`; `--layout auto` is the one to try on a mixed folder.

## Install

```sh
./install.sh
```

That puts the script in `~/.local/bin/kehys` and installs the icons, the application entry (so
kehys shows up in *Open With* for folders and images) and the Dolphin action **View in Kehys**.
It is idempotent: run it as often as you like, and it only rewrites the executable path inside
the `.desktop` files.

You need **Python 3.10+**, **Pillow**, and preferably a **Chromium-family browser**. Pillow does
the measuring, so without it every picture is assumed to be 3:2 and kehys tells you so at
startup. kehys serves the folder on loopback and opens a Chromium `--app` window with its own
profile in `~/.cache/kehys/chrome` (kept so repeat opens stay fast), which means your everyday
browser is never involved. If no Chromium-family binary is found it falls back to
`webbrowser.open`. On KDE Wayland it also raises the window of whatever you open through it,
using KWin scripting; elsewhere that step is simply skipped.

### Making it the default image viewer

```sh
for t in image/jpeg image/png image/webp image/avif image/gif image/bmp image/tiff; do
    xdg-mime default kehys.desktop "$t"
done
```

One thing to know first: if kehys handles images, then "open this image" would normally go
through `xdg-open` and launch kehys again. Set an opener so a click inside kehys leaves for your
real image editor instead:

```sh
kehys --opener gwenview ~/Pictures     # for one run
# or keep it, in ~/.config/kehys/settings.json:  "opener": "gwenview"
```

## Keys

| | |
|---|---|
| `→` `←` `space` `PgUp/PgDn` `n` `p` | next / previous page (the wheel and a click on the background do it too) |
| `Home` `End` | first / last picture |
| `a` | the layout rule: `legacy` → `auto` → `count` |
| `1`–`9` | images per screen (`count` mode; from `auto` it also selects the rule) |
| `[` `]` | same as `↑` `↓`: the fill bar in `legacy`, the count in `count` |
| `↑` `↓` | `legacy`: raise / lower the fill threshold (85 % default) · `count`: images per screen |
| `m` | metadata: on hover, every panel, off (cycles) |
| `m` held + `↑` `↓` | metadata text smaller / bigger (70 % default) |
| `,` `.` | the same, without holding `m` |
| hover an image | its own strip, after about 0.6 s |
| click a metadata strip | copy the prompt (shift-click for the raw text) |
| click an image | open it in your image app |
| `o` | open this page's first image |
| `y` / `Y` | copy the path / the filename of this page's first image |
| `Delete` | move the images on screen to the trash — it lists them and waits for `Enter` (`Esc` keeps them) |
| `Ctrl`+`Delete` | the same, without the question |
| `g` | overview grid of thumbnails; arrows move, `Enter` opens, `g` or `Esc` closes |
| `s` | re-sort the folder while it is open: name → mtime → size |
| `f` / `Esc` | fullscreen on / off — `Esc` leaves both the DOM fullscreen and Chrome's own (F11) one |
| `h` | info line: auto (small windows only), always, never |
| `z` | pixelated resampling, for pixel art |
| `i` | re-flash the info line |
| `?` | the key sheet, with every binding on one screen |
| `q` | quit |

`z` only changes how the browser samples the bitmap it was given. For large pixel art you want
`--shrink 0` as well, because kehys downscales anything past 2600 px before sending it and no
amount of CSS can undo that.

## What it looks like

These are captured from a generated demo set (`python3 scripts/mkdemo.py`: 25 abstract plates in
six ratios) and, for the last two, from three public-domain comic pages
(`python3 scripts/mkcomicdemo.py` downloads and checks them). Nothing personal is on display.
Dark background, no browser chrome: that is the window.

| | |
|---|---|
| ![Four pictures of different shapes on one page](docs/screenshots/02-mixed-page.png) | ![Two panoramas, stacked](docs/screenshots/03-two-up.png) |
| **A mixed page.** Four plates of different shapes, packed to fill the screen, nothing cropped. | **Two panoramas.** When one row cannot fill the screen, two rows can. |
| ![The overview grid](docs/screenshots/05-overview.png) | ![The key sheet](docs/screenshots/06-key-sheet.png) |
| **`g`, the overview.** One screenful of thumbnails at a time; the arrows move, `Enter` opens. | **`?`, the key sheet.** Every binding, in one place, from one table. |
| ![Six pictures, three across and three down](docs/screenshots/07-six-boxes.jpg) | ![Three tall comic pages side by side](docs/screenshots/08-three-tall-comic.jpg) |
| **Six on a page.** Plates at 5:4 go three across and three down, which is the arrangement that fills a 16:9 screen best. | **Three tall pages.** Comic pages, whole and side by side. The pages are public domain and credited in `docs/COMIC_DEMO.md`. |

Six pictures only get three-and-three when the pictures are close to 5:4. Six wide strips, which
is what most newspaper comic pages are, fill the screen better as four over two, so that is what
you get instead: the rule follows the shapes, not a fixed grid.

![Metadata strips showing a generation prompt](docs/screenshots/04-metadata.png)

**`m`, the strips.** Size, bytes, format and, for a generated picture, the whole recipe: model,
sampler, steps, seed and the prompt. Click one to copy the prompt.

## Metadata

Every image can carry a strip along its bottom edge, holding at most three blocks: pixel size,
bytes, format and modified date; then either EXIF (camera, lens, exposure, aperture, ISO, focal
length) or the generation settings; then the prompt. Press `m` to show every strip on the page,
or let the pointer rest on one image to see just that one.

Long prompts are readable in full rather than teased: a strip grows upward until it covers 80 %
of the picture, so a 2 000-character recipe shows whole. The text starts at 70 % and `m` + `↑`
`↓` scales it from 50 % to 240 %, with the window height taken into account so a 4K screen does
not end up with twelve-pixel type.

**The layout rule is adjustable while you browse.** `↑` and `↓` (or `[` and `]`) move the fill
threshold, which is the single number deciding how many pictures fit on a screen: raise it and
you get bigger pictures, fewer per page. The info line reports the new page count as you go.

**The info line is for small windows.** Page number, file range, fill percentage and filename
appear in the top-left corner only when the window is not large (at most 2100 × 1250 CSS px),
and never in fullscreen. On a big screen the pictures get the whole frame.

**Generated images are read properly.** kehys reads every text blob an image carries and works
out what it is looking at: a ComfyUI graph (following the sampler's links for positive and
negative, the model through LoRA chains, plus sampler, scheduler, steps, cfg, latent size, seed
and LoRA count), an Automatic1111 `parameters` block, or A1111's Exif UserComment in JPEG and
WebP. Anything else with text in it, even a hand-written `Description`, still shows its opening
lines and can be copied. A plain click copies the prompt with its negative prompt; a shift-click
copies the raw text exactly, ready to paste back into ComfyUI or A1111. An image with no text at
all copies its filename instead.

If the image library cannot open a file, kehys says so instead of inventing a pixel size.

## Deleting

`Delete` acts on what is on the screen: the pictures on this page. It asks first, in a modal that
lists every file it is about to move — `Enter` moves them to the trash, `Esc` leaves them alone,
and `Ctrl`+`Delete` skips the question next time. In the overview the selection is the one
picture it acts on.

Nothing is unlinked. The files go to the desktop's trash — `$XDG_DATA_HOME/Trash` on the home
filesystem, the per-mount `.Trash-$uid` on another one — with the `.trashinfo` record your file
manager needs to restore them, so `Delete` then `Enter` on the wrong page is recoverable. A file
that cannot be trashed (a read-only mount, a filesystem that refuses the rename) stays where it
is and the reason is shown instead.

The page sends each index together with the name it is showing, and the server checks both
against its live list before touching anything: if the folder moved under an open prompt, the
whole batch is refused and nothing is deleted. Afterwards the page re-pages around the picture
you were on; if that was one of the deleted ones, the next one slides into its place.

## The pointer

Over the pictures there is nothing to point at, so the pointer hides itself after two seconds of
stillness and comes back the moment the mouse moves or a key with something for the pointer to do
is pressed (`m`, `g`, `?`, `i`). Turning the page does **not** bring it back: arrows, space,
`PgUp/PgDn`, `n`/`p`, `Home`/`End`, `1`–`9` and `[`/`]` leave a parked pointer parked, so it stays
out of the way while you read, and so do `Delete` (its prompt is answered from the keyboard) and
`Esc`. It stays visible over anything that wants a click: an open metadata strip, the overview,
the key sheet. It is one constant in the page (`CURSOR_IDLE_MS`) and one key set
(`CURSOR_QUIET`), not a setting.

## Options

| | |
|---|---|
| `-n`, `--per-page {1..9}` | maximum images on one screen (default: saved, else 6) |
| `-f`, `--min-fill` | minimum share of the screen a page must cover (`legacy`, default: saved, else 0.85) |
| `-a`, `--layout` | page rule: `legacy` (the min-fill ladder), `auto` (the count chooses itself) or `count` (perPage images per screen) (default: saved, else `legacy`) |
| `-r`, `--recursive` | walk subfolders |
| `-s`, `--sort name\|mtime\|size` | order (default by name, naturally: `img10` after `img9`) |
| `--shrink N` | downscale files longer than N px before sending them (default: saved, else 2600; `0` = never) |
| `-p`, `--port N` | fixed port (default 0, the kernel picks a free one) |
| `--browser CMD` | which browser to drive (default: autodetect Chromium, then your default) |
| `--opener CMD` | what clicking an image launches (default: saved, else `xdg-open`) |
| `--files-only` | show exactly the files given, not their folder |
| `--no-open` | serve and print the URL without opening a window |
| `--idle N` | exit after N idle seconds with no viewer (default 45; `0` = never) |
| `--list` | print the resolved file list and exit (`*` marks the starting image) |
| `--version` | print the version and exit |

Videos in the folder are skipped and counted. When you open a single image, it is outlined so
you can see where you came in.

## Settings

Seven preferences are remembered in `~/.config/kehys/settings.json`, written the moment you
change them and read back at startup. `settings.example.json` in the repo has the same shape
with the defaults, if you would rather write the file yourself before the first run.

| key | default | what it does |
|---|---|---|
| `minFill` | `0.85` | `legacy`: share of the screen a page must cover; `↑` `↓` (`[` `]`) change it |
| `perPage` | `6` | `count`: images per screen; `1`–`9` |
| `layout` | `"legacy"` | the page rule: `legacy`, `auto`, `count`; `a` cycles it |
| `metaScale` | `0.7` | metadata text size; `m` + `↑` `↓` |
| `shrink` | `2600` | downscale images longer than this edge before sending; `0` = never |
| `opener` | `""` | command a click launches (empty means `xdg-open`) |
| `hud` | `"auto"` | the info line: `auto`, `always`, `never`; `h` cycles it |

A flag still wins for the run that passes it (`-f 0.9`, `-n 4`, `--shrink 0`,
`--opener gwenview`), and the saved values are where the keys start from. Delete the file to go
back to the defaults. Values are clamped on the way in, so a hand-edited `0.1` becomes `0.5`
instead of an argument with the parser.

## Speed

Opening a folder does not size it up front. Names come from a single directory read, and
dimensions stream in as pages need them, in chunks, using a 16-thread reader, a persistent cache
at `~/.cache/kehys/dims.sqlite`, and a background sweep so that paging ahead is already paid for
by the time you get there. The sweep runs in both directions, and `Home`/`End` keep the measured
window instead of starting over, so jumping to the end of a big folder and paging back from there
never lands on a half-loaded view.

Measured on a 2 532-image folder on an sshfs mount: the first page is painted in **165 ms** with
a warm cache (322 ms cold), and the whole folder finishes measuring within 1 to 8 seconds behind
you. `scripts/probe_speed.js` reproduces that on your own folder, which is the number that
actually matters.

Images are served `no-cache` with an ETag, so a re-exported crop appears on the next page turn
rather than an hour later, while a repeat render is still a cheap 304. The cache records the file
size it measured, so a file re-exported over the same path is noticed and the page is re-laid
instead of quietly keeping the old aspect ratio.

Pictures that land in the folder while the window is open show up by themselves, without a
restart. There is no watcher and no extra timer: the page already asks the server whether it may
keep running every four seconds, and that answer now carries a number that changes when the
folder's contents change. Reading that number costs one `stat` per directory (0.001 ms measured
on a folder of 196 files, 0.8 ms over a recursive tree of 2 989), and the listing is only rebuilt
when the number moves (1.2 ms). The refresh anchors on the picture at the top of your page rather
than on the page number, so a file that sorts to the front shifts every index without moving what
you are looking at.

## Honest notes

- **Prior art.** Comic readers have shown one wide page or two portrait pages since Comix and
  MComix, and the "justified layout" mathematics (equal-height rows, native aspect, no cropping)
  is everywhere from Flickr to every gallery plugin. kehys's own contribution is small: it makes
  the screen-fill ratio the objective and the image count the variable, then pages the result. If
  you know MComix, this is that heuristic opened up from {1,2} to {1..6} for ordinary photo
  folders.
- **The name.** `kehys` is Finnish for *frame*. It was checked before being settled on: free on
  PyPI, npm, crates.io and in the AUR as of 2026-12-13. The project was called `folio` until then,
  which was taken in all four places, hence the rename. The research in `docs/` was written under
  the old name and still says so.
- **The window is a browser.** That is the price for responsive packing without a GUI toolkit
  dependency, and it means there is no renderer here that is not a browser.
- **The server** binds loopback (an ephemeral port by default), refuses a non-loopback `Host` on
  every route, never accepts a filesystem path from a request (routes are index-keyed and
  bounds-checked), and every mutating route needs a POST plus a per-run token. Another page in
  your browser cannot drive it. The one route that removes anything, `POST /api/delete`, takes
  index-and-name pairs that must match the server's own list, and moves files to the trash rather
  than unlinking them.
- **Formats.** Whatever Pillow can open can be transcoded for display, so TIFF, HEIC and their
  friends show up even though browsers cannot decode them. Animated GIF and WebP pass through
  untouched while they are under the transcode threshold, so the browser plays them; above it
  they are re-encoded and only the first frame survives. If you would rather have the frame than
  the animation, lowering the threshold is how you get it.

## Caches

Two of them, both safe to delete and both rebuilt on demand:

- `~/.cache/kehys/dims.sqlite` holds measured dimensions, stamped with each file's size so a
  re-export is noticed. This is what makes a second look at a big folder instant.
- `~/.cache/kehys/thumbs/` holds the overview's 200 px JPEGs. It is bounded by count (6 000
  files, which works out at roughly 7–15 MB depending on how much detail the pictures carry) and
  the oldest are pruned first. A fresh run answers a thumbnail from here in 1–2 ms instead of
  decoding it again.

`XDG_CACHE_HOME` moves both. `~/.config/kehys/settings.json` is the only file in there worth
keeping.

## Tests

```sh
python3 scripts/test_layout.py      # the 85 % rule and the packing cases (needs node)
python3 scripts/test_server.py      # dimensions, repair, metadata, token gate, ETag, Host
python3 scripts/test_sortrace_server.py   # forced interleavings: epoch, verify, anchor
node scripts/probe_meta.js 9333 "http://127.0.0.1:PORT/?noclose"     # strips and copying
node scripts/probe_gridblocks.js 9333 "http://127.0.0.1:PORT/?noclose"  # the overview's blocks
node scripts/probe_sortrace.js 9333 "http://127.0.0.1:PORT/?noclose"    # late sizing answers
node scripts/probe_live.js 9333 "http://127.0.0.1:PORT/?noclose" DIR   # new pictures on disk
node scripts/probe_anchor.js 9333 "http://127.0.0.1:PORT/?noclose"      # stays on your picture
node scripts/audit_geometry.js 9333 "http://127.0.0.1:PORT/?noclose"    # live DOM geometry
node scripts/probe_speed.js 9333 "http://127.0.0.1:PORT/?noclose"       # time to first page
node scripts/probe_refresh.js 9333 "http://127.0.0.1:PORT/?noclose" DIR   # files landing on disk
node scripts/probe_clickstable.js 9333 "http://127.0.0.1:PORT/?noclose" DIR LOG SHOT   # clicks match pixels
node scripts/probe_metahold.js 9333 "http://127.0.0.1:PORT/?noclose" DIR   # the m pin survives moving
node scripts/probe_flashless.js 9333 "http://127.0.0.1:PORT/?noclose" DIR   # a landing render does not twitch
node scripts/probe_delete.js 9333 "http://127.0.0.1:PORT/?noclose" DIR   # Delete, the prompt, the pointer
node scripts/probe_buffer.js 9333 "http://127.0.0.1:PORT/?noclose"     # End/Home and the window buffer (4600+ files)
node scripts/probe_fullscreen.js 9334 "http://127.0.0.1:PORT/?noclose"  # Esc/f fullscreen (real browser window)

python3 scripts/mktest.py [dir]          # 9 known shapes
python3 scripts/mktest.py [dir] --many 300   # the 300-image folder the grid probes want
python3 scripts/mktest.py [dir] --many 4600  # over the sweep's 4096 cap, for probe_buffer
python3 scripts/mkcomfy.py [dir]         # PNGs carrying ComfyUI prompt data
python3 scripts/mkdemo.py [dir]          # the abstract plates used in the screenshots
python3 scripts/mkcomicdemo.py [dir]     # the public-domain comic pages, plus the 5:4 plates
python3 scripts/leakscan.py              # no secrets, personal paths, author emails, local words
```

The two Python suites need no browser. The rest drive a headless Chromium over the DevTools
protocol; start one with `google-chrome --headless=new --remote-debugging-port=9333 about:blank`.
Add `?noclose` to the viewer URL, or the pagehide beacon shuts the server down in the middle of
the test.

`test_server.py` and `test_sortrace_server.py` both accept a path to a different binary
(`KEHYS_BIN`, `KEHYS_SRC`), which is how the negative controls are run: take a guard out, point
the suite at the copy, and watch it fail. A test that cannot fail is decoration.

## License

MIT, see `LICENSE`.
