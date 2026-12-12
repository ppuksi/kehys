# Decisions

Why the thing is shaped like this. Read this before "improving" any of it; each entry
names what would overturn it.

## 1. The window is a browser

**Decision.** folio serves the folder on loopback and drives a Chromium `--app` window.

**Why.** The whole value is a reflow that reacts to real window size, real aspect ratios
and real image decode. A GUI toolkit means Qt or GTK as a dependency plus writing the
packing twice (once for layout, once for hit-testing). CSS already does "fit this, don't
crop that", and the browser's image cache is better than anything written here in a day.

**Cost.** A renderer that is not a browser cannot display anything. Memory: one Chromium
instance per run, its own profile under `~/.cache/folio/chrome`.

**Would change it if**: folio had to run on a box with no Chromium and no WebKit, or had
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

**Decision.** Server, page, layout and CLI live in one ~1 300-line file with the HTML/CSS/JS
embedded as a string. No build step, no package, no dependencies beyond Pillow.

**Why.** It has to be copyable to a laptop, runnable over sshfs, and readable in one
sitting by the one person who maintains it. A build step is a project, and this is a tool.

**Cost.** Quoting an embedded page means `r"""` everywhere and no JS linting on the
string. Editing the front end is editing a Python file.

**Would change it if**: it is ever published with a real user base, at which point the page
becomes a real file with its own tests.

## 4. Dimension cache stamped with the file size

**Decision.** `~/.cache/folio/dims.sqlite` holds `path -> (w, h, size)`. Dimensions are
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

**Why.** `/open/N` runs `xdg-open` on a path folio chose, which is a real capability. Any
web page in any tab can POST to 127.0.0.1; it cannot read `/api/list` to learn the token
(no CORS) and the Host gate stops a DNS-rebinding name from reading the file list at all.

**Cost.** Scripted checks need the token from `/api/list`, and the pagehide beacon has to
carry `?t=`. A `curl /quit` no longer works, by design.

**Would change it if**: folio ever accepts a path from a request (it must not) or binds
anything but loopback (it must not).

## 6. The name

**Decision.** `folio`, in `~`, with `imgrid` kept as a symlink for muscle
memory.

**Why.** The design is a folio of plates, not a grid. `imgrid` described the layout it
deliberately is not.

**Cost.** The name is taken on PyPI, npm and the AUR, and several gallery repos use it.
Publishing would start with a rename (see `docs/RESEARCH_publish_2026-12-12.md`).

**Would change it if**: it is published. Then: `platen`.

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
`~/.config/folio/settings.json`: `minFill`, `perPage`, `metaScale` (changed from the viewer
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
