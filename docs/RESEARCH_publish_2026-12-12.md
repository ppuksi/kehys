# Folio — prior art scan + publish-worthiness verdict

Researcher: Reviewer C · Date: 2026-12-12 (all sources accessed 2026-12-12)
Artefact: `~` — 1083 lines Python 3 + PIL, sha256 `8b7489b930a3f3cf`
Method: knowledge-first survey, then page-verified sample. 10 `web_search` calls used of the 15
allowed. Source-code claims are cited by line number. Every item below is one of:

- **VERIFIED (page)** — I read the page / API response myself.
- **VERIFIED (source)** — read from `~` at the cited line.
- **SNIPPET** — search-result text only; the page itself was not fetched. Treat as one notch below.
- **FROM MEMORY** — not checked this session. Do not quote these without a check.
- **UNPROVEN** — I looked and could not establish it either way.

---

## 0. Executive verdict

**Publish after named work — not in its current form, and not under this name.**

The idea as *implemented* is not something I could find anywhere: no viewer I checked picks
"the largest n in 1..k whose row still fills >= 85 % of the screen" and then makes that n a
discrete, arrow-key-paginated screen. That specific rule is folio's own.

The idea as *a class* is 17 years old. Comic readers have done aspect-driven 1-vs-2 switching
since Comix/MComix: a wide (landscape) page gets shown alone, two portrait pages get paired. So the
honest framing is "generalisation of a comic-reader heuristic from {1,2} to {1..6} for ordinary
photo folders", not "new layout algorithm". That is still a defensible project — just say it that
way, because anyone who knows MComix will otherwise call it derivative and be half right.

Blocked today by: **no licence** (so it is not open source, it is "all rights reserved" by default),
**no README**, and a **name that is already a package on PyPI, in the AUR, and on npm**, plus at
least four GitHub repos in the photo space. Nothing here is hard work; it is a weekend, and most of
it is clerical rather than engineering.

---

## 1. Prior art — aspect-aware N-per-screen with arrow paging

Closeness scale: **EXACT** (same rule, paginated) · **NEAR** (aspect drives layout, but scroll or
binary 1-vs-2) · **PARTIAL** (multi-image, but fixed grid/manual) · **NONE** (one image at a time).

### 1a. Comic / manga readers — the closest family by far

| Project | Platform | Closeness | How close, and the one thing it does differently | Status |
|---|---|---|---|---|
| **MComix** | Linux, Windows (Python/GTK3/Pillow) | **NEAR** | Double-page mode toggled with `D`; the first page of an archive is shown alone as a cover; Preferences has an explicit *"Show only one page where appropriate"* — under certain conditions only one page is displayed even with double-page mode on. That is aspect-driven count, binary form. Difference: n is capped at 2, the trigger is cover-position and page width, and it is a library reader for CBR/CBZ/PDF, not a folder browser — you cannot point it at `~/Pictures/2024-06`. | VERIFIED (page) — sourceforge.net/p/mcomix/wiki/Preferences/, /wiki/Documentation/ |
| **YACReader** | Win/mac/Linux/iOS/Android + server | **NEAR** | "Read page by page, in double-page mode, right to left or with continuous scrolling." Android client: single / double / **auto**, where auto turns double-page on in landscape. Difference: same 2-ceiling; the *page pairing* is positional (spread model), not "whatever aspect these files have". | VERIFIED (page) — yacreader.com, android.yacreader.com/user-guide/ |
| **QComicBook** | Linux (Qt) | **NEAR** | Same dual-page-plus-wide-page idiom. | FROM MEMORY |
| **GlobalComix Reader v4** | Web | **PARTIAL** | Double-page reader on by default for browsers wider than a threshold. Difference: viewport-driven, not content-aspect-driven. | SNIPPET |
| **Tachiyomi / Mihon, CDisplayEx, ComicScreen** | Android / Windows | **PARTIAL** | Manga readers all have webtoon/long-strip vs paged modes and wide-page handling. Difference: aspect picks *how to fit one page*, not how many pages. | FROM MEMORY |

This is the prior art that matters. Anyone reviewing the repo will name MComix in the first
sentence, so the README should name it first and state the generalisation.

### 1b. General Linux/Unix image viewers

| Project | Platform | Closeness | The one thing it does differently | Status |
|---|---|---|---|---|
| **nsxiv** (successor to sxiv) | Linux, X11 | **NONE** | "Two modes of operation: image and thumbnail mode. The default is image mode, in which only the current image is shown." Thumbnail mode is a **uniform** grid with configurable `-t` size — the exact thing folio exists to avoid. | VERIFIED (page) — man.archlinux.org/man/extra/nsxiv/nsxiv.1.en |
| **feh** | Linux, X11 | **NONE** | One image per window; *multiwindow* mode opens several images in **separate windows** (tiled by the WM), which is not paging. | SNIPPET + FROM MEMORY |
| **imv** | Linux, Wayland/X11 | **NONE** | Single image; a fork (`veilm/imv2`) adds "gallery/thumbnail mode like nsxiv has" — i.e. the community's answer was a thumbnail grid, not N-up. | SNIPPET |
| **pqiv** | Linux | **NONE** | Single image, fast, scriptable. | FROM MEMORY |
| **nomacs** | Win/mac/Linux | **NONE** | Single image + thumbnail pane + a "multi-page" mode for TIFFs. No aspect-driven N-up. | FROM MEMORY |
| **gwenview** | KDE | **NONE** | Browse grid (uniform) or one image in the view. Notably: gwenview is folio's own `xdg-open` target, so folio sits *on top of* the app it would otherwise be compared to. | FROM MEMORY |
| **Koko / Glance** | KDE / GNOME (image viewers) | **NONE** | Single-image viewers with a filmstrip/grid for navigation. | FROM MEMORY |
| **ristretto** | XFCE | **NONE** | Single image. | FROM MEMORY |
| **PhotoQt** | Linux/Win | **NONE** | Single image, heavy on metadata. | FROM MEMORY |
| **qimgv** | Linux (Qt) | **NONE** | Single image + folder panel. | FROM MEMORY |

### 1c. macOS / Windows

| Project | Platform | Closeness | The one thing it does differently | Status |
|---|---|---|---|---|
| **FastStone Image Viewer** | Windows | **PARTIAL** | Has a "browser mode" layout (View -> Layout) that gives a bigger viewing area, and a 4-image side-by-side/compare arrangement. Difference: fixed counts chosen by menu, not derived from the images' aspect ratios. | SNIPPET (a 2015 user asserts "allows 4 images at a time"; site changelog mentions browser-mode Layout) |
| **XnView MP** | Win/mac/Linux | **PARTIAL** | Thumbnails + preview pane; "contact sheet" output is a file, not a browsing mode. | FROM MEMORY |
| **ImageGlass** | Windows | **NONE** | Single image. | FROM MEMORY |
| **Phoenix Slides** | macOS | **NONE** | Slideshow + thumbnail index; single full-screen image. | FROM MEMORY |
| **LilyView** | macOS | **NONE** | Single image, gesture-driven. | FROM MEMORY |

### 1d. Multi-image / comparison tools (found via the Stack Exchange thread, not on the brief's list)

| Project | Platform | Closeness | The one thing it does differently | Status |
|---|---|---|---|---|
| **MulimgViewer** | Win/Ubuntu, Python | **PARTIAL** | "multi-image viewer that can open multiple images in one interface... sequential and parallel mode." Difference: built for **comparison and stitching** — you pick the grid/row/column and the zoom, and there is no pagination through a folder. | VERIFIED (page) — softwarerecs.stackexchange.com/questions/23283 (answer by the author) |
| **Butterfly Viewer** | Win/mac, Python | **PARTIAL** | "auto-arrange as a grid, column, or row", **synchronised panning and zooming**. Difference: comparison, not browsing; fixed arrangements; no 85 %-fill rule. | VERIFIED (page) — same thread |

### 1e. "Justified layout" — the algorithm family

| Project | Platform | Closeness | The one thing it does differently | Status |
|---|---|---|---|---|
| **Flickr / Google Photos justified layout** | Web | **NEAR (algorithmically)** | Same math: rows of equal height, each item at its native aspect ratio, row stretched to the width, nothing cropped. Difference: **continuous scroll, no paging, no "one screen = one decision"** — and it is a web gallery over a corpus, not a local folder browser. This is the single most-copied layout algorithm on the web, so the *maths* is in no way novel. | FROM MEMORY |
| **Justified Image Grid** (WordPress plugin) | Web/CMS | **NEAR** | "The justified layout respects the original aspect ratio of photos so nothing gets cropped"; FAQ: it "only crops if the range you set is not high enough to make the justified layout mathematically work". Difference: a publishing plugin, fixed row height slider, no keyboard pagination. | SNIPPET (justifiedgrid.com/features/automatic-justified-layout/, /support/faq) |
| **Sigal / llg** | static site generators | **NEAR** | Justified-row HTML output. Difference: build-time output, not a viewer. | FROM MEMORY |

### 1f. Name twins (relevant to Q3, and one is literally a photo viewer)

- **morrishoresh/folio** — macOS Swift app: "Picture viewer that builds albums from folders, reads
  Picasa metadata, and runs slideshows". Grid + single-photo viewer. 0 stars, 0 forks, created
  2026-11-27. VERIFIED (page) — github.com/morrishoresh/folio
- **v-hiker/folio** — "Self-hosted NAS photo & video gallery... 100k+ media libraries", MIT,
  Python/Starlette/SQLite. Masonry photobook view. 0 stars, created 2026-12-04.
  VERIFIED (page) — github.com/v-hiker/folio
- **wasti4/folio-media-gallery** — "A fast, private media gallery and player for Windows". SNIPPET.
- **p1amrit/folio** (browser-local file previewer), **vinayghl/folio** (browser file viewer),
  **Nikozoma/FolioGallery** (Android directory gallery), **Homulilly/folio** (Electron desktop
  看图 app for browsing photo albums, tagged `image-viewer`, `photo-viewer`). SNIPPET — and for
  Homulilly/folio the repo URL 404'd when I fetched it (see DEAD ENDS).

**Nothing reached EXACT.** The nearest thing in the world to folio is MComix's
one-page-or-two-by-aspect behaviour, and it stops at two.

---

## 2. Gap

**The specific combination is not covered by anything mature. The neighbourhood is crowded but the
house is empty.**

Three claims, separately:

1. *Aspect-ratio-driven layout that never crops* — solved, repeatedly, and publicly (Flickr,
   Google Photos, every "justified gallery" library, MComix, Grid plugins). **Zero novelty.**
2. *Aspect-ratio-driven count per screen, quantised into discrete pages, keyboard-paginated* —
   **not found.** Comic readers are the only ones who cross into "the aspect ratio changes how many
   things are on this screen", and they cap at 2 and tie it to the book-spread model.
3. *The 85 %-fill rule as the selector* — **not found.** Everyone else exposes a slider (row height
   / thumbnail size) or hard-codes 2. Making the fill ratio the objective function and n the variable
   is the actual invention here, and it is small and it is good: it means the user has one knob
   (`-n`) and never has to tune a layout.

**Best alternative, if you deleted folio tomorrow:** MComix, for comic folders; and for photo
folders, nothing — you would be back to gwenview's uniform grid or one-image fullscreen, or you
would scroll a web justified gallery you generated yourself.

**So why would anyone install folio instead?** Blunt answer: only one reason, and it must be the
headline — *it is the only tool that opens an arbitrary folder and shows you the biggest legible
amount of it per keypress without you configuring anything.* Not "prettier than gwenview"; it is
not. Not "more features"; it has almost none. The proposition is "a folder of 2532 photos, 165 ms
to first page, and every keypress shows you the largest number of complete, uncropped pictures that
still fills the screen." That is a real and specific proposition, and roughly nobody is looking for
it, which is Q5's problem, not Q2's.

---

## 3. Name check — "folio"

**Verdict: real problem. Change it.** Not for legal reasons — for installability and findability.

### Established collisions (all VERIFIED)

| Where | What occupies it |
|---|---|
| **PyPI `folio` 0.4** | "A Pythonic static website generator based on Jinja2" (pyfolio.org). `pip install folio` is taken. |
| **AUR `folio`** | "Beautiful markdown note-taking app for GNOME (forked from Paper)" — plus `folio-bin`, `folio-cli-bin`, `folio_tui`. **The `/usr/bin/folio` binary name on Arch is occupied by an unrelated app.** |
| **npm `folio` 0.3.18** | "A customizable test framework to build your own test frameworks. Foundation for the Playwright test runner." |
| **GitHub, photo space** | 4+ repos: morrishoresh/folio (macOS **picture viewer**), v-hiker/folio (NAS photo gallery), wasti4/folio-media-gallery, Homulilly/folio (Electron photo-album viewer) — see 1f. |

Note the shape of the GitHub collision: these are not established products, they are a *swarm of
2-week-old, 0-star repos*. For a new project that is worse than an incumbent, because search results
for "folio image viewer" are already a wall of indistinguishable zero-traction names.

### The Finnish accounting brand — the brief's premise does not hold up

`folio.fi` today serves a generic marketing template, not an accounting product: headline
"Big Ideas and Knowledge - folio.fi - Berlin", body copy about coaching and workshops, and a
placeholder address of **"123 Dream Lane, 12345 Imagination City"**, phone **+358 123 456 7890**.
That is a parked/speculative template site. VERIFIED (page) — folio.fi

I could not find a Finnish accounting brand named Folio. Finland's accounting-software names in
that space are **Fennoa** (Helsinki, founded 2014, cloud financial administration) and **Finago /
Procountor**; neither is or was called Folio. VERIFIED (page) — capman.com/portfolio/fennoa/,
procountor.fi. A search explicitly for `"Folio" Fennoa Finland accounting` returned nothing
linking the two. **Verdict on the accounting angle: not a problem, and probably not a fact.**
Even if such a firm exists in some register, a hobby image viewer and a bookkeeping suite are in
different trademark classes and different markets; the only cost would be a confusing Google result
for a Finnish user, which is the same cost as the four GitHub repos above.

The bigger abstract risk: "folio" is generic in *publishing and document* software (folio = a leaf
of paper). It is a weak mark, so you will never own the name, and you will never be findable by it.

Trademark registers: **UNPROVEN.** I did not query EUIPO/TMview/USPTO — out of budget and not
necessary for a hobby release, but if you ever want the name commercially, that is the check to run.

### Three alternates, all checked for collisions

Semantics first: a *quire* is a gathering of folios — the exact concept of "several leaves treated
as one unit" — which is why the third one below hurts to reject.

| Name | Why it fits | Collisions found | Verdict |
|---|---|---|---|
| **platen** | The glass surface a page is pressed against (scanner/typewriter/printing press): "the page, held flat, seen whole". Unclaimed in this space. | GitHub repos matching `platen image viewer`: **0**. AUR exact name `platen`: **0**. PyPI `platen` 0.8.0 exists ("Press structured data into documents") — different domain, low-confusion, and you would be shipping a binary, not a pip dependency. | **BEST.** Cleanest of the three. |
| **recto** | The right-hand page of an open book — pagination vocabulary, one word, easy to type. | GitHub `recto image viewer`: 1 unrelated repo (manuscriptlink, 2★). AUR: **no package named `recto`** (searches return only substring noise). PyPI `recto` 0.4.0 ("flashcards in the terminal") — different domain. | Good second. Slight risk: reads as a medical/anatomy prefix. |
| **quire** | Literally "a gathering of folios" — semantically perfect. | **AUR already has `quire` + `quire-git`: "Desktop document scanning application — scan, crop, export JPEG".** That is paper-pages-to-images, i.e. adjacent to your space. PyPI `quire` 0.2.0 ("webnovel to EPUB/PDF archiving engine"). GitHub image-viewer: 0. | **Reject.** The AUR hit is too close on both name and subject. |

Also considered and dropped: *signature* (bookbinding term, but drowned by email signatures),
*leaflet* (taken by the JS map library), *cahier* (notebook brand), *vellum* (ebook formatter),
*quarto* (Posit's publishing system — a big, loud neighbour), *contact sheet* (descriptive, not a
name).

---

## 4. Publish-worthiness of the CURRENT form

**Verdict: publish after named work.** Today it is a private script; it is not yet a project. Five
blockers, ranked by (fatal-if-ignored x cheapness), with effort in hours:

| # | Blocker | Why it blocks | Effort |
|---|---|---|---|
| **1** | **No licence file** | Under default copyright, *nobody may legally copy, modify or distribute this*. It is not "unlicensed open source", it is closed source that happens to be readable. No distro, no AUR, no Flathub, no packager will touch it, and a reader who wants to fork it cannot. | **0.25 h** (MIT or 0BSD text + SPDX line) |
| **2** | **No README, no screenshot** | The entire value proposition is *visual and instantaneous* and currently invisible. Nobody clones 1083 lines of Python to find out what "aspect-aware" means. One hero GIF of a folder paging at n=1,2,3,5 sells it or kills it. | **2–3 h** (GIF capture, the 85 % rule, install, keys) |
| **3** | **Packaging + the Chrome dependency** | Three separate things wearing one coat. (a) A `pyproject.toml` + PyPI release is trivial *except* the name is taken at PyPI too (see Q3), so packaging forces the rename decision first. (b) AUR is the natural home for a KDE-adjacent single-file tool and takes ~2 h once the licence exists. (c) Flathub is 6–10 h and means shipping a runtime for Python + a browser. **The Chrome requirement is the design cost:** a user on a pure-WebKit or no-Chromium box (many minimal Debian/BSD setups) gets nothing. Options: detect any Chromium (already done per the brief), add `--browser` override (cheap), or fall back to `python3 -m webbrowser` (already the graceful path) — but there is no fallback *renderer*. Honest scope: say "requires a Chromium" in the first line of the README and stop apologising. | **2–4 h** (PyPI) + **2 h** (AUR) + **1 h** (document the browser contract) |
| **4** | **KDE-only raise step** | The KWin scripting call (`qdbus6 org.kde.KWin /Scripting ...`, source lines 195–198) is the only compositor-specific code and it exists to work around *one* app restoring a minimised window. On GNOME/Sway/XFCE it degrades to no raise (fine), but on KDE it is a hard dependency on `qdbus6` + KWin scripting being enabled — and KWin scripting is disabled on some hardened setups, which turns a cosmetic nicety into a silent failure. Cheap fix: try KWin, then `wmctrl`/`xdotool`/`swaymsg`, then give up loudly in `--verbose`. | **1–2 h** |
| **5** | **No in-repo tests** | 1083 lines, 26 functions, a layout algorithm with one interesting rule (the 85 % search) and *zero* assertions on it. The regression scripts live in a separate skill, which is invisible to any contributor and to CI. The single test that matters is a pure function: given a list of (w,h) and a viewport, is the chosen n the largest whose row fills >= 85 %? That is 20 lines and it protects the only thing in the repo worth protecting. | **4–6 h** (incl. CI) |

**Smaller things I would fix while in there** (each < 1 h, none blocking): no `--version`, no
`--help` examples beyond the docstring; no man page; `VIDEO_EXTS` counted but never surfaced in the
UI beyond a count; the idle watchdog `os._exit(0)`s the process rather than shutting the server down
cleanly (fine, just abrupt); no way to hide the file name overlay for projection use.

### Which single one kills the project if not fixed

**The licence.** It is the only blocker whose absence is fatal *by itself* — unlicensed code cannot
be adopted by anyone, so every other item in this table is work you would be doing for an audience
of one. It costs 15 minutes. Everything else merely delays adoption; this one forecloses it.

If you want the second-most fatal: **Q5**. A perfect, licensed, packaged, tested folio with no
demand is a well-built tool nobody installs. That is survivable — it is a lovely tool to own — but
it should be a decision, not a surprise.

### The security posture is not the risk you think it is

You listed the local HTTP server as a suspected blocker. I read it (lines 384–478). It is better
than most:

- Binds `127.0.0.1` only, on a fresh ephemeral port per run (`free_port()`, line 475; server at 1055).
- **No path is ever taken from the request.** `/img/<i>` and `/open/<i>` take an *integer index*,
  bounds-checked against the manifest (`0 <= idx < len(files)`, lines 437, 451). There is no path
  traversal surface at all — the one class of bug that usually kills these servers.
- Threading server with `daemon_threads`, `HTTP/1.1`, and a watchdog that exits if the browser stops
  pinging (lines 463–472), so it does not outlive the window.

The real, small hole is different: **`/open/<i>` and `/quit` are state-changing GET endpoints with
no origin check** (lines 429–447). Any web page you have open in your everyday browser that guesses
the port can `<img src="http://127.0.0.1:PORT/open/0">` and make folio `xdg-open` a local file — i.e.
launch your image app on an attacker-chosen file from your own disk — or shut the viewer down. The
port is random and short-lived, so this is nuisance-grade, not exploit-grade. Fix is ~10 lines:
require POST for `/open` and `/quit`, check the `Host` header is `127.0.0.1:port`, and put the port
in the page URL as a token. That belongs in the release checklist, not the "security" section.

(Also worth a note: `free_port()` binds a socket, closes it, and the server re-binds the same port a
moment later — a textbook TOCTOU race. On a busy machine the port can be taken in between and folio
dies at startup with a traceback. Retry loop, ~5 lines.)

---

## 5. Demand

**Confirmed absence. I found no evidence that anyone is asking for this, and I am reporting that
rather than padding it.**

What I checked and what came back:

- **GitHub issues, `"justified images per screen"` in title: 0 results.** Nothing.
- **GitHub issues, `"multiple images per screen"`: 22 results, all irrelevant** (an image generator
  UI, a Plex plugin, a habit tracker, Pillow). Not one person asking a viewer for this.
- **Two web searches for the plain-language ask** (`more than one image at a time`, `images per
  page`, `several images at once` + viewer/folder) returned **zero results**, and one returned only
  WordPress gallery-plugin chatter.
- **The one live, real request I found** is not for a viewer at all: zabuton-app/meguri issue #715,
  *"Library: a wall view with justified rows that keep each item's aspect ratio"*, opened
  2026-11-27, still open, labelled `needs design`: "The grid view shows every file in a cell of the
  same shape, so portrait photos, panoramas and videos are cropped or letterboxed... A view that
  shows the library's photos and videos as large as possible, each at its own aspect ratio and
  uncropped, packed edge to edge." VERIFIED (page) — github.com/zabuton-app/meguri/issues/715.
  Note what this is: a user of a *library app* asking for the justified wall **inside** the app
  they already use. That is the shape of the demand that exists — "add this view to the tool I have",
  not "give me a new tool".
- **The nearest demand in the wild is comparison, not browsing**: softwarerecs.stackexchange
  question 23283, *"Image Viewer for multiple images side-by-side"* — score 6, **5,462 views**,
  asked 2015-08-24, 5 answers, every one of them a comparison tool (Butterfly Viewer, MulimgViewer,
  PhotoDemon MDI, MultiImage Pro). VERIFIED (page). People do want several images on screen at
  once — but as a *workbench*, at chosen magnifications, not as auto-laid pages you flip through.
- **Comic-reader users complain about fixed grids**, but in-reader: MComix feature requests #58
  ("Fit to height with auto-rotate" — "display every page full-screen, using as much of a wide-screen
  laptop or tablet display as possible") and #124 (smart-scrolling axes for wide images) are exactly
  the right itch, filed against the app they already use. SNIPPET.

**Interpretation.** The itch is real but it is a *feature request against an existing app*, not a
gap in the market. folio's realistic audience is: people with large flat photo folders who are
already comfortable on a keyboard and annoyed by gwenview/EOG — a small, quiet, technically literate
group who mostly do not search for things, they write a script like yours. That is a fine audience
for a repo. It is not a growth story, and the README should not pretend otherwise.

---

## THE ONE SURPRISE

**The dimension cache is keyed by path alone, and its own docstring asserts a falsehood — so your
layout silently goes wrong after you edit an image in place.**

`DimStore` (source lines 212–233) creates exactly one table:

    CREATE TABLE IF NOT EXISTS dims (path TEXT PRIMARY KEY, w INTEGER, h INTEGER)

There is no mtime, no size, no inode in the key. The `put_many` is `INSERT OR REPLACE`, and the
docstring justifies it with: *"They never change for a given path in practice, so they are cached on
disk and reused without a stat."* — and, explicitly, "reused without a stat".

For a *read-only* archive of camera originals that is true. For your actual workflow it is not: crop
and re-export `DSC_0142.jpg` over itself, rotate a scan, replace a placeholder, run a batch resize —
the path is identical, the aspect ratio is not, and folio keeps paging by the *old* geometry until
you remember the docstring's escape hatch ("delete `~/.cache/folio/dims.sqlite` to force a rebuild").
The failure mode is not an error; it is a page that fits four images where three now belong, or one
that leaves a 20 % gap and makes you think the 85 % rule is broken. That is the worst kind of bug:
it looks like a design flaw.

Two-line fix: add `mtime REAL` and `size INTEGER` to the table, include them in the SELECT, and treat
a row as a miss when either differs. Or, if you want to keep it stat-free, key on
`(path, size)` — you already have the size from the directory listing you just did, so it is free.

Runner-up surprise, because it changes your priority order rather than your code: your HTTP server
has **no** path-traversal surface (index-keyed, loopback, ephemeral port) — the thing you feared is
absent, and the thing that is actually there (`/open` and `/quit` as unauthenticated GETs with no
`Host` check) is a 10-line afternoon, not a design problem. See the end of Q4.

---

## DEAD ENDS

Sources I went to and could not read, so that nobody walks them again:

1. **github.com/mmatyas/sxiv — HTTP 404.** The sxiv repo is gone (superseded by nsxiv); I used the
   nsxiv man page instead, which is the authoritative successor anyway.
2. **github.com/Homulilly/folio — HTTP 404.** It appears in GitHub's `photo-viewer` topic listing as
   a Chinese Electron "browse photo albums" desktop app, which makes it the most interesting name
   twin, but the repo URL does not resolve. I could not check whether it does N-up layout — flagged
   as the one name collision whose feature set I could not compare.
3. **mcomix.sourceforge.net/documentation.html — HTTP 404.** Used the SourceForge wiki pages
   (`/wiki/Documentation/`, `/wiki/Preferences/`) instead; those are what gave the decisive
   "Show only one page where appropriate" quote.
4. **man.archlinux.org/man/mcomix.1.en — HTTP 404.** No MComix man page in the Arch extra repo.
5. **Flathub API v2 search — HTTP 405 Method Not Allowed** on `GET /api/v2/search?query=folio`.
   So **I did not check whether a "Folio" app already exists on Flathub.** Unverified gap in Q3;
   worth 2 minutes with a browser before naming.
6. **Four `web_search` calls returned nothing at all** (the plain-language demand queries and the
   `site:reddit.com` one). I did not re-run them with different wording — per the brief, a
   non-progressing search gets logged, not repeated. Consequence: Q5's "no demand" verdict is based
   on a bounded look, not an exhaustive crawl of Reddit/forums. If someone wants to overturn it, the
   place to look is r/kde and r/linux_questions history, which I did not reach.
7. **Trademark registers (EUIPO / TMview / USPTO) — not queried.** Q3's legal-risk verdict rests on
   market/class reasoning, not a register search. Marked UNPROVEN in the text.
8. **The ~80 % FROM MEMORY tail in Q1** (QComicBook, Tachiyomi/Mihon, pqiv, nomacs, gwenview,
   Koko/Glance, ristretto, PhotoQt, qimgv, XnView, ImageGlass, Phoenix Slides, LilyView, Sigal, llg,
   Flickr/Google Photos). I verified the 20 % that decide the verdict — MComix and YACReader (the only
   NEAR matches), nsxiv (the contrast case), and the justified-layout plugins. The memory-marked
   ones were checked against the question "could this be an EXACT match?" — and none of them, to my
   knowledge, has ever shipped an aspect-driven page-size rule. That is a knowledge claim, not a
   verified one, and it is the weakest link in this report.
DONE 29368
