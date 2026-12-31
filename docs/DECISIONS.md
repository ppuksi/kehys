# Decisions

Why the thing is shaped like this. Read this before "improving" any of it; each entry
names what would overturn it.

## 1. The window is a browser

**Decision.** kehys serves the folder on loopback and drives a Chromium `--app` window.

**Why.** The whole value is a reflow that reacts to real window size, real aspect ratios
and real image decode. A GUI toolkit means Qt or GTK as a dependency plus writing the
packing twice (once for layout, once for hit-testing). CSS already does "fit this, don't
crop that", and the browser's image cache is better than anything written here in a day.

**Cost.** A renderer that is not a browser cannot display anything. Memory: one Chromium
instance per run, its own profile under `~/.cache/kehys/chrome`.

**Would change it if**: kehys had to run on a box with no Chromium and no WebKit, or had
to be distributed as a self-contained binary.

## 2. Justified rows with a screen-fill objective, not a grid

**Decision.** A page is one justified row (two when one cannot fill the screen), chosen as
the largest n in 1..`--per-page` whose row covers at least `--min-fill` of the screen.
Aspect ratios are preserved exactly; nothing is cropped.

**Why.** A uniform thumbnail grid either leaves the screen mostly empty or crops pictures
to a common shape. Comic readers do the right thing for *two* pages; this is the same
heuristic with the count as the variable instead of the fixed {1,2}.

**Cost.** The rule is a heuristic, not an optimum: a greedy scan forward from the current
file can leave a slightly emptier page than a global search would.

**Would change it if**: someone wants a scrolling continuous strip (that is a different
product), or a cropping grid (that is Gwenview).

## 3. One Python file, standard library, Pillow optional

**Decision.** Server, page, layout and CLI live in one ~2 400-line file with the HTML/CSS/JS
embedded as a string. No build step, no package, no dependencies beyond Pillow.

**Why.** It has to be copyable to a laptop, runnable over sshfs, and readable in one
sitting by the one person who maintains it. A build step is a project, and this is a tool.

**Cost.** Quoting an embedded page means `r"""` everywhere and no JS linting on the
string. Editing the front end is editing a Python file.

**Would change it if**: it is ever published with a real user base, at which point the page
becomes a real file with its own tests.

## 4. Dimension cache stamped with the file size

**Decision.** `~/.cache/kehys/dims.sqlite` holds `path -> (w, h, size)`. Dimensions are
served without a stat; `/api/verify` stats the files on screen and re-measures any whose
size moved.

**Why.** One header read per image is the whole cost of opening a big folder (over sshfs,
one round trip per file). Caching by path alone goes subtly wrong the moment a picture is
re-exported over itself, and a wrong aspect ratio makes the page rule look broken.

**Cost.** Rows are never pruned, so deleted or temporary paths leave entries behind
(a few hundred kB after days of testing). Harmless: a stale row is only trusted when the
stat matches.

**Would change it if**: the cache ever has to live on a share that more than one host
writes, which would need the size comparison hardened into a content hash.

## 5. Localhost token, POST-only mutations, Host gate

**Decision.** `/quit`, `/close` and `/open/N` require HTTP POST, the per-run session token
(header or `?t=`) and a loopback `Host`; non-loopback Host is refused on every route.

**Why.** `/open/N` runs `xdg-open` on a path kehys chose, which is a real capability. Any
web page in any tab can POST to 127.0.0.1; it cannot read `/api/list` to learn the token
(no CORS) and the Host gate stops a DNS-rebinding name from reading the file list at all.

**Cost.** Scripted checks need the token from `/api/list`, and the pagehide beacon has to
carry `?t=`. A `curl /quit` no longer works, by design.

**Would change it if**: kehys ever accepts a path from a request (it must not) or binds
anything but loopback (it must not).

## 6. The name

**Decision.** `kehys` (Finnish for *frame*), in `~`, with `folio` kept as a
symlink for muscle memory — the project was `folio` until 2026-12-13, and `imgrid` before that.

**Why.** A frame is what this is: a fixed border the pictures are fitted into, one frame at a
time. `imgrid` described the layout it deliberately is not, and `folio` was taken on PyPI, npm,
crates.io and in the AUR by unrelated projects, so it could never be published under that name.

**Cost.** A rename costs an install refresh, two data directories (`~/.cache/kehys`,
`~/.config/kehys`) and a symlink for the old habit. Everything after this point says `kehys`,
including the token header (`X-Kehys-Token`).

**Would change it if**: the name turns out to collide in a registry that matters, which was
checked first: free on PyPI, npm, crates.io and the AUR on 2026-12-13.

## 7. Image bytes: revalidate, do not cache

**Decision.** `/img/N` sends `Cache-Control: no-cache` with a payload-hash ETag and answers
304.

**Why.** A one-hour cache meant a repaired layout (correct sizes, new page) could still show
the old bitmap, which reads as a bug in the viewer. Hashing the payload is exact, and a
304 is cheap enough that re-rendering a page stays instant.

**Cost.** One conditional request per image per re-render instead of zero.

**Would change it if**: a folder lives on a very slow mount and the round trip shows up;
then the ETag would come from (size, mtime) read during the dims pass instead of the bytes.

## 8. Settings are a tiny JSON file, not a config language

**Decision (revised 2026-12-13, superseding "no config file").** Six preferences live in
`~/.config/kehys/settings.json`: `minFill`, `perPage`, `metaScale` (changed from the viewer
and saved immediately), plus `shrink`, `opener` and `hud` (set-once knobs with no live key
worth spending). Everything else stays a flag.

**Why.** The original reasoning was that a config file is a second source of truth for values
worth adjusting once. What actually happened: the layout fill and the text size are adjusted
*while looking at a folder*, and re-typing a flag on every open is a tax that gets paid ten
times a day. So the live knobs became sticky, and the file stayed naive JSON with a clamps
table, an atomic write and no schema — not a config language. The set-once knobs joined for
the opposite reason: `shrink` (downscale edge) and `opener` (which viewer a click launches)
are decisions about a machine, not about this folder, so they belong in a file and not on a
key.

**Cost.** Two places can now set the same value; the rule that resolves it is "the flag wins
for this run, the file is the default", and argparse defaults are `None` so an explicit flag
is distinguishable from a saved value.

**Would change it if**: per-folder behaviour is ever wanted (different fill for comics than for
photos), at which point the shape is a lookup keyed by path, not a bigger flat file.

## 9. Generation metadata is read from the file, and copied with a click

**Decision.** `/api/meta` parses the prompt graph out of the image's text chunks and returns
a small summary (`gen`); the raw graph lives behind `/api/prompt`, fetched only when a strip
is clicked to copy.

**Why.** A generated image is a recipe as much as a picture: the prompt, the checkpoint, the
sampler settings and the seed are the point. Printing the whole graph in the panel would be
fifty kilobytes of JSON on screen, and shipping it inside `/api/meta` would make every hover
fetch it.

**Cost.** The reader is a heuristic: it follows the sampler's links (positive, negative,
model, latent) and only falls back to "longest text in the graph" when there is no
recognisable sampler. A graph stored only in ComfyUI's *UI* format (`workflow`, widget
arrays) is not summarised, though it can still be copied raw.

**Would change it if**: the UI-format graph has to be summarised too, which means a second
parser and a schema per node type.

## 10. The overview is a screenful, not the whole folder

**Decision.** `g` shows 8 × 5 thumbnails at a time and pages through the folder in those
blocks; it is not one scrollable wall of every picture.

**Why.** A 2 532-image folder has 422 pages of pictures. A wall of 2 532 thumbnails answers
"where am I" by replacing the thing you were looking at with a texture you cannot read, and it
means 2 532 requests. Forty at a time is one screen of forty small requests (48 kB measured),
plus the neighbouring blocks warmed quietly behind them once the visible one has landed (a cold
visit at the top of a folder measures about 120 requests), and the arrows already mean "move in
this direction", so the grid needs no new vocabulary.

**Cost.** Getting to picture 2 000 of 2 532 takes about 50 grid screens instead of one scroll.
The trade was made for the common case (a few dozen to a few hundred images) and accepted.

**Would change it if**: paging the grid feels slow on a real folder of thousands, which would
make a "jump to block N" input the cheaper fix than a full wall.

## 11. New keys must answer a question the viewer already asks

**Decision.** The four keys added in 0.15 (`g`, `?`, `y`, `s`) each resolve a question that
arises while looking at pictures: which file is this, where am I in the folder, what can I
press, in what order is this folder. Anything that invents a new mode of looking is refused.

**Why.** Feature creep in a viewer is invisible until the keyboard is a maze and the page rule
starts bending around features nobody asked for. The test is cheap and it is written down so
the next idea has to pass it.

**Cost.** Some genuinely nice things stay out: zoom and pan at 1:1, per-folder remembered
position, editing, slideshow timing. Each one is a mode; each one can be another tool.

**Would change it if**: a missing feature makes the tool unusable for a folder he actually
has, which is a different bar from "would be nice".

## 12. The folder's order belongs to the server, not to the page

**Decision.** The manifest carries `sort`, and the page adopts it on load. `s` therefore
continues the cycle the server is actually on.

**Why.** The server keeps its order across page loads (it owns the file list), while the page
started from a hard-coded `"name"`. After one `s`, a reload claimed "name" while the files were
still sorted by mtime, so the next `s` re-sorted to mtime — the key appeared to do nothing.
Found while trying to reproduce something else, which is the usual way these turn up.

**Cost.** One more field in the manifest, and the client can no longer assume its own default.

**Would change it if**: the order ever becomes a per-page choice, which would mean the sort key
travels in the URL rather than living in the server.

## 13. A late sizing answer is discarded, not trusted

**Decision.** `ensureRange()` stamps each request with the current `state.epoch` and drops the
answer if the epoch moved (a re-sort or a grid jump) while it was in flight.

**Why.** Dimensions are keyed by index, and a re-sort makes every index mean a different file.
An answer that was asked for before the sort describes the old order: applied afterwards, a
picture is fitted with another picture's aspect ratio until something re-measures it.

**A check outside the lock is not a guard.** The first version compared the epoch, then took
the lock and wrote the cache: an audit forced that interleaving and got the original poisoning
back through the fix. Comparison, decision and write now happen under one lock, and `resort()`
moves the list and the epoch together under the same lock. `verify()` uses the simpler rule,
because it measures one file at a time: before writing index *i*, check that `files[i]` is still
the path it measured.

**How it was proved.** `scripts/probe_sortrace.js` asks the server for sizes immediately but
hands the answer to the page two seconds later, then re-sorts mid-flight. With the guard the
page compares 128 sizes after settling and finds 0 wrong; with the guard removed, the sample
taken the moment the late answer lands shows **24 of 24 wrong**. A test that passes without the
fix proves nothing, so the control run is part of the check.

**Cost.** One integer, one comparison, and a guard whose only symptom is a slightly longer
wait for correct sizes.

The same reasoning applies server-side, and the audit found it there too: `dims_range()` now
carries the same epoch, so a pass that spans a re-sort reports nothing instead of answering with
the old order's numbers, and it stores its results under the path it measured rather than under
"whatever is at that index now".

**Would change it if**: never, on this design. Any state keyed by index that can be re-ordered
needs the same treatment.

## 14. A thumbnail is decoded small, and never trusted by URL

**Decision.** `/thumb/N` drafts JPEGs down to a DCT scale and `reduce()`s everything else before
it resamples, converts 16-bit greyscale to `L` first, and revalidates with an ETag instead of
being cached.

**Why.** The grid asks for forty thumbnails at once, and the first version decoded each source at
full resolution: four 100 MP TIFFs peaked at 3.16 GB of RSS, and forty of those is a machine that
stops responding. Worse, a 16-bit greyscale file could not be thumbnailed at all — `I;16` has no
resample path — so the cell was simply broken. And because `/thumb/N` is an index, a ten-minute
cache keeps showing the previous order's pictures after `s`; the same reasoning as §7.

**Cost.** `draft()`/`reduce()` give up a little fidelity that a 200 px thumbnail cannot show; the
ETag means forty conditional requests instead of forty cached hits, which measured cheaper than
it sounds (they are 304s with no body). Thumbnails are decoded two at a time, so a grid of huge
scans fills in more slowly than it would with forty threads — the alternative measured 3.7 GB of
RSS for six of them.

**Would change it if**: the grid ever shows a magnified thumbnail, where the reduced decode would
start to be visible.

## 15. Two caches, keyed by the file rather than by the index

**Decision.** `payload()` and `thumb()` keep their in-memory LRUs under `path|size|mtime`, and
`/thumb` adds a bounded on-disk cache in `~/.cache/kehys/thumbs`. The client warms the blocks
either side of the one on screen in the background.

**Why.** An index is not a file. A re-exported crop keeps its path, so an index-keyed cache
answers with the old bitmap and, worse, hands the browser an ETag that matches the stale bytes:
revalidation then *confirms* the wrong picture. Keying by the file makes a re-export a different
entry. The disk cache exists because thumbnails are cheap to keep and expensive to make: a
200 px JPEG is 1.2 kB, and a decode of a scan is 30–63 ms.

**Cost.** 8 MB of disk, pruned oldest-first at 6 000 files; a second request now stats a file
before it can answer. A file *edited without changing size or mtime* would still be stale, which
is the same assumption `make` makes.

**Would change it if**: the cache ever needs to survive a folder being rewritten in place with
preserved timestamps, at which point the key needs a content hash and stops being cheap.

## 16. Every text blob is read, and they are merged

**Decision.** The recipe panel is built from *all* the text an image carries, not from the first
blob that yields anything. A graph and a saved block are merged field by field: a field a later
blob supplies fills a gap, and a real prompt replaces a guessed one.

**Why.** krea2 splits one recipe across two blobs. The API graph in `prompt` has the sampler
settings, but its CLIP encode takes its text from a builder node that composes the sentence at
run time, so the graph holds no prompt at all: all ninety of the builder's fields are empty. The
words are in the `parameters` block that the save node writes, together with the size and the
model name. Reading the graph and stopping showed a sampler, a seed and no prompt, which looked
like missing metadata rather than what it was: half a recipe.

**Cost.** A field can now come from a blob the user did not expect, so the copied text and the
displayed fields can have different sources. When the graph's prompt is only a guess (the longest
string it can find), it is marked as one, and a real prompt from another blob wins.

**Would change it if**: two blobs ever disagree about the same field and both are real. There is
one case already: a krea2 PNG whose graph seed and saved seed differ, which means the seed was
re-rolled after the queue and the graph holds the post-roll value. The graph is shown because it
is the payload that ran; the disagreement is the workflow's, not the reader's.

## 17. The folder is re-read on the keepalive, and the reader is anchored to a file

**Decision.** New or deleted pictures are noticed without a restart, using the four-second
keepalive the page already sends. `/ping` answers with a generation number; when it moves, the
page re-reads `/api/list` and re-pages around the file that was at the top of the page it was
showing.

**Why.** Renders land in a folder while you are looking at it, and a viewer that shows the folder
from the moment it started is lying about what is on disk. A separate watcher (inotify, a file
polling loop, a second timer in the page) would be a new mechanism with its own failure modes
for something the window already does: it talks to this server every four seconds to stay open.
A directory's mtime moves when an entry is added, removed or renamed, so the whole question is
one `stat` per directory.

**Cost.** 0.001 ms per poll on a 196-file folder, 0.8 ms over a recursive tree of 2 989 files,
and 1.2 ms when the list actually has to be rebuilt and compared. Every index-keyed cache (dims,
metadata, prompts, thumbnails on screen) is dropped when the list changes, which is the same
invalidation `resort()` already does, and `dims_epoch` is bumped so measurements in flight for the
old indices are discarded rather than written under the new ones.

**Would change it if**: a folder has so many directories that walking them every four seconds
stops being free, at which point the poll belongs on a slower cadence or wants inotify. A file
being written *while* it is listed can be measured at 0×0 for a moment; the size-stamp check
re-measures it on the next look, which is the mechanism that already handles re-exported files.

## 18. An image URL names a file, not just an index

**Decision.** `/img/N` and `/thumb/N` are asked for with an epoch in the query (`?e=…`), and the
epoch moves whenever indices change meaning: a folder refresh, a re-sort, or a re-export that the
verify pass repairs.

**Why.** A URL is a cache key, and the browser keeps the bytes it already has for a URL for as
long as the document lives. The URL carried only the index, so when the list shifted under it the
page went on drawing the old bitmaps: after deleting `03.jpg` from a six-picture page, three cells
claimed 04, 05 and 06 while drawing 03, 04 and 05, and a click opened the file the index now meant
rather than the one on screen. The server was already right: `/img` revalidates, and its ETag is a
hash of the bytes. The stale copy was the browser's own.

**Cost.** A refresh refetches the pictures on screen and the prefetched neighbours, which are
local files coming out of the server's payload cache; the epoch is one integer, and the grid's
thumbnail warming uses the same URL so it warms the entry the grid will then ask for.

**Would change it if**: URLs could name the file directly (a path-safe id), at which point the
epoch would be unnecessary. The test is `scripts/probe_clickstable.js`: with the epoch removed,
the same build fails three of its five checks.

**Taken in 0.28 — see §23.** The URLs now carry the file's own id, the epoch is gone, and the same
probe passes; the control build that puts indices back in the URL fails the same three of five.

## 19. `m` is a mode with three states, not a switch with two

**Decision.** `m` cycles `hover` → `every panel` → `off`. In `off` no panel appears for any
reason, hover included, until `m` comes back round.

**Why.** With two states, "off" was really "back to hover", so hiding the metadata did not hold:
pressing an arrow re-lays the page, the browser recomputes what is under the pointer, a fresh
`.cell` gets `mouseenter`, and 650 ms later the panel the user had just dismissed was back. The
same happened on any render, including a picture landing on disk. He read that, correctly, as the
setting not sticking.

**Cost.** One more flag and a cycle in the hint text, and `closeGrid()` has to remember which of
the three states it suspended instead of only whether the panels were on.

**Would change it if**: the off state should also survive a restart, which would make it a saved
setting rather than a session mode; it is deliberately not saved, because a viewer that comes back
with no metadata and no obvious reason looks broken.

## 20. A refresh that changes nothing on screen touches nothing

**Decision.** When the folder changes, the page on screen is compared with itself first. If the
same pictures are still at the same positions, the DOM is left alone: no rebuild, no new image
URLs, no info line. The plan is marked stale so the next page move re-plans, and only then is the
hint still shown, because something did happen on disk.

**Why.** A render landing at the end of a folder is the common case, and rebuilding for it threw
away the bitmaps under the reader's eyes, refetched each one under a bumped URL, and flashed the
corner info line, every few seconds while a batch ran. Nothing about the picture on screen had
changed, so all of that was self-inflicted noise. When a rebuild is unavoidable, the info line is
now suppressed as well: it belongs to page turns the reader asked for.

**Cost.** The plan can be briefly stale, so `go()` re-plans before it moves, and anything that
changes the list still takes the old path. The `untouched` test is a name-for-name comparison of
the visible page, which is a handful of strings.

**Would change it if**: insertions in the middle of the folder became common, at which point the
untouched test rarely fires and the plan would want patching in place instead of being redone.

## 21. Delete trashes what is on screen, and refuses a screen it cannot vouch for

**Decision.** `Delete` acts on the cells of the page in front of the reader (in the overview, on
the selected cell). It asks first — a modal naming every file, `Enter` confirms, `Esc` cancels —
and `Ctrl+Delete` skips the question. The client posts `(index, basename)` pairs to
`POST /api/delete`; the server checks every pair against its live list under one lock, and if
any name is not the name at that index it answers `409` and deletes nothing. Files are moved to
the freedesktop trash, never unlinked.

**Why.** Two separate hazards, and both are cheap to close. The first is losing a picture: a
key that acts on several files at once with one keystroke afterwards is a way to lose four
pictures to a slip, so it asks, says the names in full, and sends them to the trash where the
desktop's file manager can bring them back. The second is the index: an index is not a file.
Between a prompt being drawn and `Enter` arriving, a render can land, a sort can run, or another
window can delete; acting on the index alone would then trash whatever moved into its place. The
name is the file's own claim about which picture the reader is looking at, so sending both is the
same anchor discipline §17 and §18 already use, applied to the one route that destroys data.

**Cost.** One extra field per cell in the request and one comparison per item in the server.
`trash_file()` is 60 lines of the freedesktop Trash spec (home trash, per-mount `.Trash-$uid`,
`.trashinfo` record, no collision with an existing name). A path on a filesystem that cannot
hold a trash — a read-only mount, a root-owned top directory — is refused with its reason, so on
those mounts the key does nothing rather than lying.

**Would change it if**: the viewer ever deletes in bulk from the overview across several blocks
(it would want per-item reporting instead of one batch verdict), or if a "delete permanently"
mode were asked for: that one would need its own confirmation every time and no trash step.

## 22. The pointer gets out of the way, and only over the pictures

**Decision.** After two seconds without mouse motion the page adds `nocursor` to `<html>`, which
sets `cursor: none` on everything. Any `mousemove`, any key that has something for the pointer to
do (`m`, `g`, `?`, `Delete`, `i`, `h`, `z`) or any overlay opening removes the class. The keys
that only turn or re-lay the page — arrows, space, `PgUp/PgDn`, `n`/`p`, `Home`/`End`, `1`–`9`,
`[`/`]` — are in `CURSOR_QUIET` and wake nothing: a parked pointer stays parked while the reader
pages. The timer does not hide the pointer while the overview, the key sheet or the delete
prompt is up, nor while the pointer is over an open metadata strip (`elementFromPoint` at the
last known position decides).

**Why.** On a full-screen page the pointer sits on top of a picture and the only way to read what
is under it was to move it to a corner, which is a chore per page turn. Two seconds is long
enough that it never vanishes while the reader is aiming at something, and short enough that it
is gone by the time they are reading. The overlays are excluded because there the pointer *is*
the instrument: a strip is clicked to copy a prompt, the grid is clicked to jump, the prompt
asks for a decision. Paging is excluded for the same reason in reverse: the first version woke on
every `keydown`, so every `→` flashed the pointer over the picture the reader had just turned to
and it faded two seconds later — noise that undid the whole point. Paging only moves pictures, so
it has nothing for a pointer to do.

**Cost.** One class, one timer, one listener, one set of paging keys (`CURSOR_QUIET`). Hovering a
cell still triggers its metadata strip after 650 ms regardless of the hidden pointer, so nothing
about the panels changes.

**Would change it if**: it should be a setting (a saved `cursorIdle` in milliseconds, `0` = never),
which is a two-line change to `clamp_settings()` and the settings table — deliberately not done
until someone wants the delay gone, because a preferences dialog inside an image viewer is how a
viewer stops being one.

## 23. A URL carries the file's own id, not an epoch

**Decision.** `/img/<id>` and `/thumb/<id>` address a file by an id hashed from its path
(`file_id()`, 16 hex characters). The manifest carries the ids beside the names, `State` keeps an
id → path map rebuilt with the list, and the two image routes resolve the id to a path once and
serve that path. No index appears in an image URL. `?r=<imgRev>` survives as a revision, bumped
only when the verify pass has re-measured a file whose bytes changed — the one case a URL cannot
see. A numeric index is simply an unknown id: 404.

**Why.** §18 had already named this as its own exit clause, and 0.23's epoch had a cost that only
showed up in maintenance: three places had to remember to bump it (refresh, sort, verify-repair),
and the fourth one to be written would not. The id cannot be forgotten because it is not state: it
is derived from the path. Two bugs of the same family disappear by construction — a re-exported
file no longer needs a bumped epoch to be refetched (its ETag moves instead), and a stale screen
can only ask for an id that is either the right file or gone. The `?e=` epoch, `state.imgEpoch`
and its bumps are deleted, and a re-sort no longer invalidates every image URL: the pictures on
screen keep their URLs, so the browser reuses them instead of refetching under a new epoch.

**Cost.** The manifest is ~19 bytes per file larger (`ids` beside `files`: 6 KB on a 300-file
folder, 48 KB on a 2 500-file one, read once per list change). `State` holds a second path-keyed
dict, rebuilt whenever the list moves, under the same lock as the move. A deleted file's id is
unknown and the route answers 404 where the epoch build would have served another picture with a
200 — the honest answer.

**Would change it if**: the ids should survive a rename of the folder or a move of the file across
a directory boundary without invalidating cached bytes (they would then want a content hash
rather than a path hash — which would cost a read per file at listing time, and that is the one
thing the listing must not do). The parity proof is `scripts/test_server.py`: an id follows its
file through a re-sort, a numeric URL is refused, and the old URL shape is a 404. The control
build, with ids set to indices again, fails three server assertions and three of five checks in
`scripts/probe_clickstable.js` (a variant that also lets `path_for_id` accept digits fails a
fourth, "an id that names no file is refused"; my first note said four because my first control
was that variant — Reviewer B measured the faithful one in the 0.28 audit).

**A note on `?r=`.** The revision is belt-and-braces, not the identity: `/img` and `/thumb` answer
`Cache-Control: no-cache` with a content-hash ETag, so a revalidation would carry the new bytes
anyway. §18's own evidence is that Chrome reuses a URL's decoded bytes inside one document without
revalidating (that was the 0.23 bug), which is why the revision stays: it costs one extra 200 per
repaired picture and nothing on any other page turn. If a measurement ever shows the browser
revalidating properly on a re-used URL, the revision can go and the URL stays the file's id.

## 24. The tidy that followed: dead lines, one bound, one helper, one pinned read

**Decision.** After the three-way study of 0.27 (complexity, measurement, field comparison), 0.28
cut what was provably unused and nothing else: `import socket`, `FALLBACK_RATIO`, the `.heif` and
`.jp2` entries in `TRANSCODE_ALWAYS` (neither extension is in `IMG_EXTS`), the `.pr.empty` CSS
rule nothing emits, the duplicate `kbd` rule (merged into one selector); `_meta` is capped at 256
like its four siblings; `jumpTo`, `cycleSort` and the boot promise share one `resetWindow(idx)`
helper instead of three hand-written copies of the same reset; and `State.path_at()` resolves an
index under the lock so `/api/meta`, `/api/verify` and the deleted-index paths read the list once.

**Why.** The study's finding was that kehys is already lean — the cuts are small because there
was nothing large to cut — but the three-copy reset and the unbounded `_meta` were the two places
where the next change could go wrong silently. The dead lines matter less than their absence:
a reader who greps for `FALLBACK_RATIO` and finds a definition but no use learns to distrust the
file.

**Cost.** Two behaviour changes, both on purpose: `/api/meta` with an index whose file has gone
answers 404 (it used to 500 on occasion, or worse, describe another picture), and a verify pass
whose path is resolved under the lock now races the re-sort in a different place. The interleave
test had to be re-armed one lock acquisition later (`after=1` in `TriggerLock.arm`) to keep
forcing the same window; with the guard removed it still fails.

**Two more deltas, named by the 0.28 audit and fixed in 0.29.** The single helper changed two
counts nobody meant to change: the boot's "nothing readable at the start" fallback asked for
`CHUNK` (64) and got 24, and `cycleSort` gained the fallback branch it never had. The first is
restored (`resetWindow(idx, fallback = 24)`, and the boot passes `CHUNK`); the second is kept and
this line is its record, because a sort that lands on an unreadable first page is exactly when the
fallback is wanted. The dead `state.dims = new Array(state.total).fill(null)` the boot allocated
only for the helper to throw away is gone too. And the manifest's one-snapshot read now has its
own interleave test (`TriggerLock` fires a list change on its lock): with the snapshot unwound to
two unlocked reads it fails.

**Would change it if**: `_meta`'s 256 cap proved too small for a folder of mixed sources (the
cost is one re-read of EXIF/PNG text per panel after 256 different pictures have been looked at in
one session — measured as sub-millisecond per file on the small test set, and the panel is
fetched on demand).

## 25. A command-line flag must not become a preference

**Decision.** `settings_payload()` — the body of `GET /api/settings` and the manifest's
`settings` — reports the **saved** `opener`, not `opts.opener`. The running value stays what the
`--opener` flag or the saved setting resolved to; only the report changed.

**Why.** A read-then-write of the settings API wrote a per-run flag into the user's file. A probe
run started a server with `--opener <its temp dir>/opener.sh` and *without* `XDG_CONFIG_HOME`,
read `/api/settings` (which answered with the running opener) and posted it back: the saved file
then said `"opener": ".../opener.sh"`, and every click in the real viewer tried to run a script
that belonged to a test. The run's missing env var is the primary fault (probes must point
`XDG_CONFIG_HOME` at their own temp dir); the server answering with a flag value is the
amplification, and it is the part the code can prevent. `minFill`/`perPage`/`shrink` still report
the running values on purpose: the page draws from them and a `-n 3` on the command line must win
over the saved 6.

**Cost.** One field changes source. A client that wants the effective opener no longer sees it
through `/api/settings`; nothing in the page reads it (the server uses `opts.opener` to open).
`test_server.py` now launches the server with `--opener flag-only-opener` and the "sane defaults"
check asserts `opener == ""`: with the old field that check fails.

**Would change it if**: the settings API grows a way to set an opener for one run only (a query
parameter), at which point the effective value could be reported separately and honestly.

## 26. Fullscreen has two owners, so Escape has to reach both

**Decision.** `POST /api/fullscreen` takes `{"on": true|false}` (token-gated like `/api/delete`)
and sets KWin's `fullScreen` property on the window whose caption is `kehys — <folder>` through
KWin's scripting interface — the same mechanism `raise_window()` already uses for the external
viewer. The page leaves both kinds on `Esc`: `document.exitFullscreen()` when there is a DOM
fullscreen, and the server request in every case. `f` is a toggle over both: DOM fullscreen → out;
a viewport as big as the screen (`innerWidth/Height >= screen`) → out through the server;
otherwise `requestFullscreen()`, whose `catch` asks the server for compositor fullscreen.

**Why.** `f` enters DOM fullscreen (`requestFullscreen`), but the fullscreen the user actually
uses is F11's, which is the window manager's state: `document.fullscreenElement` is null, `Esc`
does nothing (measured on a live Wayland session: `innerWidth` stayed 1920x1080 after Escape, and
KWin's `w.fullScreen = false` brought the 1000x700 window back), and `requestFullscreen()` only
works with the document focused — which is why `f` "did not always work" when a script or another
window had the focus. The DOM simply offers no API to leave or even detect the compositor's
fullscreen, so the page has to ask the one process that can: the server, which is on the same
machine and already owns the KWin glue. The `windowFullscreenNow()` test is the only signal the
page has; it is exact for a window that covers the screen and is used only as the `f` direction,
never as a gate on `Esc` (which always asks).

**Cost.** One new mutating route and one thread per request; qdbus loading/starting/unloading a
three-line script takes tens of milliseconds and is only paid on an `Esc`/`f` press. The caption
is matched exactly (`kehys — <title>`) or as a decorated prefix (`kehys — <title> - <browser>`),
so a window that is a tab rather than `--app` still answers, while a folder named `f30` cannot
match the window of `f300`; two viewer windows on the same folder both respond. `Esc` on a
non-fullscreen window sends a request that changes nothing. No KWin (or no
`WAYLAND_DISPLAY`/`qdbus6`) means the helper returns silently and `Esc` still does the DOM exit.

**The `f` direction needs the window size, and that is a heuristic.** `windowFullscreenNow()`
asks for `outerWidth/Height >= screen` AND `innerWidth/Height >= screen`: a maximized window on a
desktop with a panel fails the outer test, and a window maximized on a larger secondary monitor
fails the inner one. It decides only which way `f` goes; `Esc` never consults it.

**Would change it if**: kehys ran on a desktop where no scripting interface can touch a window's
fullscreen state, at which point `f` would be the only honest path and `Esc` would have to say so.

## 27. The loaded window is kept, and it grows on both sides

**Decision.** A jump (`jumpTo`, `Home`, `End`) re-anchors the dimension window with
`anchorWindow()` and keeps every measurement already taken: dims are keyed by absolute index and
the order has not changed. Only `refreshManifest` (pictures landed or left) and `cycleSort` use a
reset (`jumpFresh` / `resetWindow`) that drops index-keyed state and bumps the epoch. The
background sweep runs in **both** directions (`prefetch()`: forward while
`hi - (page.start+n) < SWEEP_MAX`, backward while `page.start - lo < SWEEP_MAX`) and is re-asked
on every `render()`. `reflow()` plans `[lo, anchor)` and `[anchor, hi)` as two separate runs so
the anchor file is the top of its page.

**Why.** Hitting `End` used to bump the epoch, clear `dims` and `pages` and re-fetch 24 files
from `total - 24`; with a forward-only sweep the way back from the end then began with "preparing
the previous images…" on an empty view, and the sizing process visibly restarted. Keeping the
measurements costs nothing (they are valid for that order) and the backward sweep is the buffer
he asked for. The split plan is what keeps the "no twitch" promise (§20, §17) true with a window
that grows behind the reader: planning from `lo` alone picks page boundaries relative to `lo`, so
a chunk landing left of the page re-partitions the page they are on and shifts its pictures; with
the anchor as a page boundary the visible page stays put and only the pages before it are planned
from `lo` (they are re-planned when the reader pages back into them, which is when it matters).

**Cost.** Two `planPages()` runs per reflow instead of one (the area is the same); the backward
sweep adds up to `SWEEP_MAX` dims behind the page on large folders, which the server answers from
its sqlite cache in a chunk of 64 at a time; the page count before the current page can change
while the head is still being sized. 4 600 images: the sweep stops short of the end, `End` lands
on the last page with every measurement kept, and the window settles to `[0, total)` — the old
build lost its window on the same fixture (`probe_buffer.js`: 15 PASS / 6 FAIL on the old binary).

`anchorWindow()` returns `false` when no dims landed (a failed request: the page restores the
window it cleared and the caller says "could not load the last images" instead of dropping the
keypress on an empty plan).

**Would change it if**: a folder's dimension requests were expensive per call rather than per
file (the sweep assumes a chunk of 64 is as cheap as one stat).

## 28. A key that opens a keyboard-answered prompt does not wake the pointer

**Decision.** `Delete`, `Del` and `Escape` join `CURSOR_QUIET`; `askDelete()` no longer calls
`wakeCursor()`. `closeConfirm()` re-arms the two-second rest timer instead.

**Why.** Pressing `Delete` flashed the hidden pointer back over the picture although the prompt
is answered by `Enter`/`Esc` and has nothing to point at (reported as "clicking delete brings up
the mouse cursor"). `Esc` was in the same class — it closes the prompt or leaves fullscreen and
never has a mouse target. Because `cursorRest()` refuses to hide while
`state.confirm` is set, the timer that ran during the prompt had already fired and returned, so
closing the prompt now re-arms it: a pointer that was visible before the prompt still goes away
after its two seconds.

**Cost.** Nothing is woken by Delete any more; a pointer that was already visible stays visible
until the rest period, which is the same behaviour as the arrow keys (§22). `probe_delete.js`
checks both halves (`Delete` opens the prompt with the parked pointer still hidden; `Esc` closes
it and it is still hidden).

**Every overlay that showed the pointer has to park it again.** While the overview, the key
sheet or the prompt is up, `cursorRest()` returns early, so the rest timer that `wakeCursor()`
armed has fired and returned by the time the overlay closes. `rearmCursorRest()` is called from
`closeConfirm()`, `closeGrid()` and the closing branch of `toggleHelp()`. Without it, `Esc` in
the overview — quiet since this version — left the pointer sitting on the pictures.

## 29. Three page rules, cycled with `a`, instead of replacing the fill ladder

**Decision.** The layout rule is a setting with three values — `legacy` (the 0.31 minFill
ladder, byte-for-byte the old geometry), `auto` (the solver picks the count per page) and
`count` (the solver, exactly `perPage` images per screen). `a` cycles them; `-a`/`--layout`
picks one at startup; the choice is saved like the other knobs. `legacy` stays the default.
The knob keys follow the rule: `↑` `↓` and `[` `]` step `minFill` in legacy and `perPage` in
count, and a step or a digit from auto lands in count.

**Why.** kela (the video fork of 0.31) grew a better solver: equal-height justified rows,
every contiguous cut into up to four rows plus the transposed columns, a spread cap and a
per-page count picker. Measured on image folders it is a large win exactly where the fill
ladder is weak (a mixed folder went from 9 pages with 5 single-image pages to 3 full pages;
a mixed 5:4 + tall comics set 59 % → 93 % fill) and a small loss where the ladder is strong
(a uniform 4:3 set: the 99 % `[2+4]` page has row heights 2x apart and the spread cap rejects
it). Making it a rule rather than a replacement is the owner's call and it is the right one:
the ladder is what he browses with, the new solver is what he reaches for on mixed folders,
and neither has to be tuned to keep the other happy. Keeping the legacy code verbatim also
keeps the ladder table in the README true.

**Why a real DP in auto.** kela looks ONE page ahead. Stills arrive in exact counts (12, 24,
36) and the greedy lookahead left a lone tail page: 12 x 4:3 went 5, 6, 1. A DP over the next
AUTO_HORIZON images maximising the mean page score (`fill - AUTO_COST * (count - 1)`,
Dinkelbach: solve for a mean lambda, then set lambda to the mean of the partition found;
2-4 rounds) fixes the tail and is cheap. Measured on 40 random mixed 48-image folders against
the same constants with the lookahead: mean fill 91.33 → 92.37 %, pages under 60 % 4 → 0,
single-image pages 14 → 9. The horizon is FIXED at 24 rather than the end of the measured
window: a page then depends only on the 24 images after it, so the plan cannot re-pack the
pictures on screen while the background sweep is still measuring dimensions (the test
`auto horizon: first page is stable` pins that and `probe_layout.js` checks the anchor across
an `a` press).

**AUTO_MAX 6 and AUTO_COST 0.02, not kela's 5 and 0.04.** kela's 5 was tuned on video clips:
a stills folder packs six-up a lot (5:4 x12 mean fill 79 % at 5, 93 % at 6), and 7..9 stay a
manual choice. 0.02 was measured on the same 40 folders (mean 92.37 % at 0.04, 93.91 % at
0.02, single-image pages 9 → 6). Neither constant moves the column decision: `MAX_ROW_SPREAD`
1.8 and `COL_GAIN` 0.08 were kept at kela's values, and 2.2 was tried and rejected — it put
uniform 4:3 folders into 3-clip column pages (`[1+2]C`, one big cell beside two stacked).

**Cost.** Two geometry functions and two plan loops live side by side in the page; a reader of
the file has to notice the `mode` argument to `planPages`. `auto` costs ~10x the planning time
of `legacy` per reflow (128 ms vs 5 ms on 2000 measured images; count is 13 ms) because it
tries every candidate count for every page, which is the price of the lookahead and is only
paid on a reflow, not on a page turn.

**A Chrome profile per folder, and the window dies with the server (0.33).** Two viewer
windows used to share one `--user-data-dir` (`~/.cache/kehys/chrome`). Chrome hands a
launch naming the same profile to the browser that is already running: the second
window is created by the first process, its window flags are ignored, and the two
windows die together. The video sibling had already split its stage window onto its own
profile for exactly this reason; kehys now goes further and keys the profile on the
folder path (`~/.cache/kehys/profiles/<sha1>`, last 40 kept, mtime touched on use), so
opening a second topic gives a second browser process and a second window. The viewer
is spawned with PR_SET_PDEATHSIG(SIGTERM) so an exiting kehys never leaves a window
pointing at a dead port. Measured with scripts/probe_windows.py (10 checks: two
profiles, independent ports, a close beacon honoured after 5 s of grace, a reload's
document GET cancelling the beacon, and the browser child dying with a SIGKILLed
server) plus a real-Chrome run: two topics -> two chrome processes with distinct
`--user-data-dir` and distinct `--app` ports.

**/close is a beacon with a grace, not a stop.** The page sends it on `pagehide`, which
fires for a reload as well as for a closed window. It only stamps `close_req`; the
watchdog cancels that when a document load (GET `/`, the one request a reloaded page
makes) lands within 2 s of the beacon, and otherwise exits after CLOSE_GRACE 5 s. Hence
a reload no longer kills the server, and a closed window exits in ~5 s instead of
waiting out the 45 s idle timer. `last_ping` stays "any request" for the idle timer;
`last_load` is the document-only clock the beacon compares against — the first version
compared `last_ping`, which the beacon's own POST had just refreshed, so a close could
never fire.

**The viewer window's existence decides the idle exit (0.34).** Timers in a browser
window that is not in front are throttled; a kehys window left in the background behind
the forum stopped pinging after a while, the 45 s idle watchdog fired, and since the
window now dies with its server (0.33) the window closed itself mid-review — the
extension saw the kehys process gone and dropped the feed. The spawned browser Popen is
the ground truth: `_viewer_alive()` is checked before the idle exit, so the server stays
as long as its browser does, and exits a moment after the browser is killed (measured
0.3 s with `--idle 3` and a fake browser that pings once then stays quiet).

**A faster ping while the folder grows.** The page asked /ping every 4 s, so the count
on screen trailed the browser's badge during a fetch. It now asks every 1.2 s for 20 s
after the last generation change and 4 s otherwise — the same endpoint, just a faster
beat while something is happening.


## 0.35 — pick mode is a server-mediated hook, not a cross-origin call

The page posts `{picks, commit}` to its own server (`POST /pick?t=<token>`); the Python side
forwards `{dir, picks, commit}` to `--pick-hook`. Two reasons: the hook (kehook) rejects any
request that carries an `http(s)://` Origin, and a browser-origin POST from the page would need
CORS on the hook. Server-to-server keeps the page single-origin.

Picks are stored by file NAME, not index (index moves with sort/append); digits pick a slot
only when that slot exists on the current page so the "images per screen" digit binding stays
usable. Closing the window with picks is a send (`pagehide` beacon, `commit:true`), Backspace
is the explicit send.


## 0.36 — the picker is a module, kehys stays the viewer

Pick mode began as edits all over the page script. That is not a viewer feature: it is one
person's grab workflow. So the whole picker (pick bar, badges, keys, the `/pick` bridge)
moved to `kehys_pick.py`, imported only when `--pick-hook` is passed. kehys core keeps two
hooks (`window.__kehysExt.afterRender`, `.onKey`) and a `/pick` route that answers 404
when the module is absent. A normal kehys run carries no pick code at all.
