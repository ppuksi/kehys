#!/usr/bin/env python3
"""End-to-end test of the kehys server, no browser needed.

Covers the things that would otherwise be discovered by a user: dimensions streaming,
the repair of a re-exported image (the cache's size stamp), the metadata payload, and
the token gate in front of the mutating routes.

    python3 scripts/test_server.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image, ImageDraw
from PIL.PngImagePlugin import PngInfo

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff")
KEHYS = os.environ.get("KEHYS_BIN") or os.path.join(HERE, "kehys")   # KEHYS_BIN: negative control
fails: list[str] = []

# The generation metadata ComfyUI writes: an API graph keyed by node id, with the
# sampler pointing at a LoRA which points at the checkpoint.
COMFY_GRAPH = {
    "3": {"class_type": "KSampler",
          "inputs": {"seed": 424242, "steps": 28, "cfg": 6.5, "sampler_name": "dpmpp_2m",
                     "scheduler": "karras", "model": ["8", 0], "positive": ["6", 0],
                     "negative": ["7", 0], "latent_image": ["5", 0]}},
    "4": {"class_type": "CheckpointLoaderSimple",
          "inputs": {"ckpt_name": "juggernautXL_v9.safetensors"}},
    "5": {"class_type": "EmptyLatentImage", "inputs": {"width": 1344, "height": 896}},
    "6": {"class_type": "CLIPTextEncode",
          "inputs": {"text": "a lone lighthouse on a basalt cliff, storm light", "clip": ["4", 1]}},
    "7": {"class_type": "CLIPTextEncode",
          "inputs": {"text": "blurry, watermark", "clip": ["4", 1]}},
    "8": {"class_type": "LoraLoader",
          "inputs": {"lora_name": "film_grain_v2.safetensors", "model": ["4", 0],
                     "clip": ["4", 1]}},
}

# krea2's own shape, and the one that used to show a sampler and no prompt: the CLIP encode
# takes its text from a builder node, the builder composes the sentence at run time (so its
# fields can all be empty), the model loader is not a checkpoint loader, and the latent size
# comes from a resolution selector. Only the saved block carries the words.
KREA2_GRAPH = {
    "2": {"class_type": "KSampler",
          "inputs": {"seed": 96604351258654, "steps": 8, "cfg": 1.0, "sampler_name": "euler",
                     "scheduler": "beta57", "denoise": 1.0, "model": ["28", 0],
                     "positive": ["6", 0], "negative": ["8", 0], "latent_image": ["90", 0]}},
    "6": {"class_type": "CLIPTextEncode", "inputs": {"text": ["206", 0], "clip": ["28", 1]}},
    "8": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["6", 0]}},
    "28": {"class_type": "Power Lora Loader (rgthree)",
           "inputs": {"model": ["120", 0], "clip": ["9", 0]}},
    "90": {"class_type": "EmptyLatentImage",
           "inputs": {"width": ["91", 0], "height": ["91", 0], "batch_size": 1}},
    "91": {"class_type": "ResolutionSelector",
           "inputs": {"aspect_ratio": "9:16 (Portrait Widescreen)", "megapixels": 2.0}},
    "120": {"class_type": "DiffusionModelLoaderKJ",
            "inputs": {"model_name": "Krea2/BSS_DesireX2_Amateur_Soft_INT8_ConvRot.safetensors"}},
    "206": {"class_type": "Krea2Roll",
            "inputs": {"seed": 1886217141, "subject": "", "place": "", "lighting": ""}},
}
KREA2_PARAMETERS = (
    "a neutral hyper-realistic photograph, a woman hanging ornaments on a tall tree\n"
    "Negative prompt: \n"
    "Steps: 8, Sampler: Euler, CFG scale: 1.0, Seed: 133406798400108, Size: 1088x1920, "
    "Scheduler: beta57, Model: BSS_DesireX2_Amateur_Soft_INT8_ConvRot, Version: ComfyUI"
)

# The same link, but with the builder's own fields filled: there is still no composed
# sentence anywhere, so naming the fields is the honest answer.
BUILDER_GRAPH = {
    "3": {"class_type": "KSampler",
          "inputs": {"seed": 7, "steps": 4, "cfg": 2.0, "sampler_name": "euler",
                     "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["5", 0]}},
    "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sdxl.safetensors"}},
    "5": {"class_type": "EmptyLatentImage", "inputs": {"width": 1024, "height": 1024}},
    "6": {"class_type": "CLIPTextEncode", "inputs": {"text": ["9", 0], "clip": ["4", 1]}},
    "7": {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["4", 1]}},
    "9": {"class_type": "PromptBuilder",
          "inputs": {"subject": "a fox", "place": "a snowy wood", "lighting": "low sun"}},
}


def check(label, cond, detail: object = ""):
    print(("PASS  " if cond else "FAIL  ") + label + ("" if cond else f"   [{detail}]"))
    if not cond:
        fails.append(label)


def call(url, method="GET", token=None, body=None):
    req = urllib.request.Request(url, method=method, data=body)
    if token:
        req.add_header("X-Kehys-Token", token)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def main() -> int:
    if not os.path.exists(KEHYS):
        print(f"no kehys binary next to the tests ({KEHYS})")
        return 2

    tmp = tempfile.mkdtemp(prefix="kehys-test-")
    wide = os.path.join(tmp, "a_wide.jpg")
    tall = os.path.join(tmp, "b_tall.jpg")
    Image.new("RGB", (1600, 900), (30, 40, 50)).save(wide, quality=85)
    Image.new("RGB", (800, 1200), (50, 40, 30)).save(tall, quality=85)
    Image.new("RGB", (1000, 1000), (10, 90, 60)).save(os.path.join(tmp, "c_square.jpg"),
                                                     quality=85)
    with open(os.path.join(tmp, "d_broken.jpg"), "wb") as fh:
        fh.write(b"not an image at all" * 100)
    comfy = Image.new("RGB", (1024, 1024), (25, 35, 55))
    info = PngInfo()
    info.add_text("prompt", json.dumps(COMFY_GRAPH))
    info.add_text("workflow", json.dumps({"nodes": [], "version": 0.4}))
    comfy.save(os.path.join(tmp, "e_comfy.png"), pnginfo=info)

    # A1111 saved to JPEG keeps its recipe in Exif UserComment, with JSON debris in the tail.
    a1111 = (
        "a rain-soaked neon alley, reflected signage, 35mm\n"
        "Negative prompt: lowcontrast, badhands\n"
        "Steps: 24, Sampler: DPM++ 2M Karras, CFG scale: 7, Seed: 81234, "
        "Size: 832x1216, Model: hassakuXL_v14, "
        "Civitai resources: [{\"modelName\":\"detail slider\",\"type\":\"lora\"}]"
    )
    exif = Image.Exif()
    exif[37510] = "UNICODE\x00" + a1111
    Image.new("RGB", (832, 1216), (25, 25, 40)).save(
        os.path.join(tmp, "f_a1111.jpg"), quality=85, exif=exif)

    # 16-bit greyscale: opened as I;16, which Pillow refuses to thumbnail or draft.
    sixteen = Image.new("I;16", (800, 600))
    sixteen.putdata([(i * 37) % 65535 for i in range(800 * 600)])
    sixteen.save(os.path.join(tmp, "h_sixteen.png"))

    # A TIFF always goes through the transcode path, so it is the fixture that actually
    # exercises the /img payload cache (small JPEGs are served raw and never cached).
    Image.new("RGB", (1400, 1000), (90, 40, 120)).save(
        os.path.join(tmp, "i_plate.tiff"), compression="tiff_lzw")

    # A text blob that is neither a graph nor an A1111 block must still show and copy.
    odd = Image.new("RGB", (900, 900), (40, 40, 25))
    note = PngInfo()
    note.add_text("Description", "hand-written note about the plate: plate 12, second state")
    odd.save(os.path.join(tmp, "g_note.png"), pnginfo=note)

    # krea2: graph with a linked, runtime-composed prompt, plus the block that has the words.
    krea2 = Image.new("RGB", (1088, 1920), (35, 30, 25))
    info = PngInfo()
    info.add_text("prompt", json.dumps(KREA2_GRAPH))
    info.add_text("parameters", KREA2_PARAMETERS)
    krea2.save(os.path.join(tmp, "j_krea2.png"), pnginfo=info)

    # The same link with the builder's fields filled in and no block to rescue it.
    builder = Image.new("RGB", (1024, 1024), (30, 35, 30))
    info = PngInfo()
    info.add_text("prompt", json.dumps(BUILDER_GRAPH))
    builder.save(os.path.join(tmp, "k_builder.png"), pnginfo=info)

    # --opener here is a per-run flag: it must not show up as a saved setting, so the
    # "sane defaults" check below also proves settings_payload() reports the saved opener.
    proc = subprocess.Popen([sys.executable, KEHYS, "--no-open", "--idle", "60",
                             "--opener", "flag-only-opener", tmp],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            env={**os.environ,
                                 "XDG_CACHE_HOME": os.path.join(tmp, "cache"),
                                 "XDG_CONFIG_HOME": os.path.join(tmp, "config"),
                                 "XDG_DATA_HOME": os.path.join(tmp, "data")})
    base = None
    try:
        deadline = time.time() + 20
        while time.time() < deadline:
            line = proc.stdout.readline()
            if not line:
                break
            if "http://127.0.0.1:" in line:
                base = line.split("->")[-1].strip()
                break
        check("server started", base is not None, "no URL printed")

        if base:
            status, body = call(base + "api/list")
            manifest = json.loads(body) if status == 200 else {}
            check("manifest served", status == 200, status)
            on_disk = len([f for f in os.listdir(tmp)
                           if f.lower().endswith(IMAGE_EXTS)])
            check("manifest lists every image on disk", manifest.get("total") == on_disk,
                  f'{manifest.get("total")} vs {on_disk}')
            check("manifest carries a session token", len(manifest.get("token", "")) >= 16,
                  manifest.get("token"))

            status, body = call(base + "api/dims?s=0&n=3")
            dims = json.loads(body).get("dims") if status == 200 else []
            check("dims for all three files", dims == [[1600, 900], [800, 1200], [1000, 1000]],
                  dims)

            # Re-export the tall file as a landscape one: same path, new geometry.
            Image.new("RGB", (1200, 400), (90, 10, 10)).save(tall, quality=85)
            status, body = call(base + "api/verify?i=1")
            fixed = json.loads(body).get("fixed", {}) if status == 200 else {}
            check("verify notices the re-export", fixed.get("1") == [1200, 400], fixed)
            status, body = call(base + "api/dims?s=0&n=3")
            dims = json.loads(body).get("dims") if status == 200 else []
            check("dims follow the repair", dims[1] == [1200, 400], dims)

            status, body = call(base + "api/meta?i=1")
            meta = json.loads(body) if status == 200 else {}
            check("metadata has size and type",
                  meta.get("w") == 1200 and meta.get("h") == 400 and meta.get("format") == "JPEG",
                  meta)

            # A file Pillow cannot open must not be reported as 3x2 pixels.
            status, body = call(base + "api/meta?i=3")
            broken_meta = json.loads(body) if status == 200 else {}
            check("unreadable file reports no pixels", "w" not in broken_meta, broken_meta)

            # Generation metadata: ComfyUI's graph in a PNG text chunk, read back as the
            # fields a person wants and copied through /api/prompt.
            status, body = call(base + "api/meta?i=4")
            gen = (json.loads(body).get("gen") if status == 200 else {}) or {}
            check("reads the prompt graph",
                  gen.get("positive", "").startswith("a lone lighthouse")
                  and gen.get("negative", "").startswith("blurry"), gen)
            check("follows the sampler to the model through the LoRA",
                  gen.get("model") == "juggernautXL_v9.safetensors", gen.get("model"))
            check("carries sampler settings and latent size",
                  gen.get("steps") == 28 and gen.get("cfg") == 6.5
                  and gen.get("size") == "1344×896" and gen.get("seed") == 424242, gen)
            check("lists the loras", gen.get("loras") == ["film_grain_v2.safetensors"],
                  gen.get("loras"))
            status, body = call(base + "api/prompt?i=4")
            raw = json.loads(body) if status == 200 else {}
            check("raw prompt graph is available for copying",
                  raw.get("chars", 0) > 200 and "KSampler" in raw.get("text", ""), raw.get("chars"))
            status, body = call(base + "api/prompt?i=0")
            check("a plain JPEG has no prompt to copy",
                  json.loads(body).get("chars") == 0 if status == 200 else False, status)
            status, _ = call(base + "api/prompt?i=99")
            check("prompt route bounds-checks the index", status == 400, status)

            # krea2: the prompt is not in the graph at all, only in the saved block; the model
            # loader is not a checkpoint loader; the size is a link. Reading one blob and
            # returning showed a sampler and nothing else.
            status, body = call(base + "api/meta?i=9")
            gen = (json.loads(body).get("gen") if status == 200 else {}) or {}
            check("a linked prompt is filled from the block that has it",
                  gen.get("positive", "").startswith("a neutral hyper-realistic photograph"),
                  str(gen.get("positive"))[:60])
            check("the graph's settings survive the block's prompt",
                  gen.get("sampler") == "euler" and gen.get("scheduler") == "beta57"
                  and gen.get("steps") == 8, gen)
            check("the model comes from the loader that names it",
                  gen.get("model") == "Krea2/BSS_DesireX2_Amateur_Soft_INT8_ConvRot.safetensors",
                  gen.get("model"))
            check("cfg is one field, not two spellings",
                  gen.get("cfg") == 1.0 and "cfg scale" not in gen, gen)
            check("a size the graph only links comes from the block",
                  gen.get("size") == "1088x1920", gen.get("size"))
            status, body = call(base + "api/prompt?i=9")
            raw = json.loads(body) if status == 200 else {}
            check("copying a krea2 image copies the readable block",
                  raw.get("text", "").startswith("a neutral hyper-realistic photograph"),
                  str(raw.get("text"))[:50])

            # A builder with its fields filled: no composed sentence exists, so the fields
            # are named instead of showing nothing.
            status, body = call(base + "api/meta?i=10")
            gen = (json.loads(body).get("gen") if status == 200 else {}) or {}
            check("a builder's named fields stand in for a prompt",
                  "subject: a fox" in gen.get("positive", "")
                  and "place: a snowy wood" in gen.get("positive", ""), gen.get("positive"))

            # Overview thumbnails: small, valid images, addressed by the file's id.
            listing = json.loads(call(base + "api/list")[1])
            names, ids = listing["files"], listing["ids"]
            status, body = call(base + "thumb/" + ids[0])
            check("thumbnail is served", status == 200 and body[:2] == b"\xff\xd8", status)
            check("thumbnail is small",
                  len(body) < os.path.getsize(os.path.join(tmp, "a_wide.jpg")), len(body))
            status, _ = call(base + "thumb/0")
            check("an index is not an id: the old URL is refused", status == 404, status)
            status, _ = call(base + "thumb/" + "0" * 16)
            check("an id that names no file is refused", status == 404, status)

            # A 16-bit greyscale file must still have a thumbnail (Pillow's I;16 cannot be
            # resampled, and the first version of /thumb answered 404 for it).
            status, body = call(base + "thumb/" + ids[names.index("h_sixteen.png")])
            check("a 16-bit greyscale image has a thumbnail",
                  status == 200 and body[:2] == b"\xff\xd8", f"{status} {body[:40]!r}")
            check("and a broken file does not",
                  call(base + "thumb/" + ids[names.index("d_broken.jpg")])[0] == 404)

            # Thumbnails are cached on disk, so a second run of kehys does not decode again.
            thumbs_root = os.path.join(tmp, "cache", "kehys", "thumbs")
            cached = [os.path.join(dp, f) for dp, _, fs in os.walk(thumbs_root) for f in fs]
            check("thumbnails are written to a disk cache", len(cached) >= 1, len(cached))
            first_bytes = call(base + "thumb/" + ids[1])[1]

            # A re-exported file is a different file: neither cache may answer with the old
            # pixels (the in-memory caches used to be keyed by index only).
            tiff_id = ids[names.index("i_plate.tiff")]
            img_before = call(base + f"img/{tiff_id}")[1]
            img_again = call(base + f"img/{tiff_id}")[1]
            check("the transcoded payload is what the cache is holding",
                  img_again == img_before, f"{len(img_before)} vs {len(img_again)}")
            Image.new("RGB", (1400, 1000), (10, 200, 40)).save(
                os.path.join(tmp, "i_plate.tiff"), compression="tiff_lzw")
            img_after = call(base + f"img/{tiff_id}")[1]
            check("a re-exported file is not served from the /img cache",
                  img_after != img_before, f"{len(img_before)} -> {len(img_after)}")
            Image.new("RGB", (1600, 900), (200, 20, 20)).save(wide, quality=85)
            Image.new("RGB", (1600, 900), (20, 200, 20)).save(tall, quality=85)
            thumb_after = call(base + "thumb/" + ids[1])[1]
            check("nor from the /thumb cache", thumb_after != first_bytes,
                  f"{len(first_bytes)} -> {len(thumb_after)}")
            check("and the new thumbnail lands on disk too",
                  len([f for dp, _, fs in os.walk(thumbs_root) for f in fs]) > len(cached),
                  len(cached))

            # The URL names the file, so the browser may keep it: the ETag has to carry
            # the revalidation instead of a short max-age.
            req = urllib.request.Request(base + "thumb/" + ids[0])
            with urllib.request.urlopen(req, timeout=15) as r:
                cache_control = r.headers.get("Cache-Control", "")
                etag = r.headers.get("ETag", "")
            check("a thumbnail is revalidated, not cached for ten minutes",
                  cache_control == "no-cache" and etag.startswith('"'), cache_control)
            req = urllib.request.Request(base + "thumb/" + ids[0],
                                         headers={"If-None-Match": etag})
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    revalidate = r.status
            except urllib.error.HTTPError as exc:
                revalidate = exc.code
            check("and answers 304 to a matching validator", revalidate == 304, revalidate)

            # Live re-sort: order changes, everything index-keyed survives.
            status, _ = call(base + "api/sort", method="POST",
                             body=json.dumps({"by": "size"}).encode())
            check("sort refuses a request without the token", status == 403, status)
            status, _ = call(base + "api/sort", method="POST", token=manifest.get("token"),
                             body=json.dumps({"by": "colour"}).encode())
            check("sort rejects an unknown key", status == 400, status)
            status, _ = call(base + "api/sort", method="POST", token=manifest.get("token"),
                             body=json.dumps([]).encode())
            check("sort rejects a body that is not an object", status == 400, status)
            wide_before = call(base + "img/" + ids[names.index("a_wide.jpg")])[1]
            status, body = call(base + "api/sort", method="POST", token=manifest.get("token"),
                                body=json.dumps({"by": "size"}).encode())
            check("sort accepts a real key", status == 200, status)
            status, body = call(base + "api/list")
            man3 = json.loads(body) if status == 200 else {}
            smallest = min((f for f in os.listdir(tmp) if f.endswith((".jpg", ".png"))),
                           key=lambda f: os.path.getsize(os.path.join(tmp, f)))
            check("the folder is now ordered by size",
                  man3.get("files", [""])[0] == smallest,
                  f"{man3.get('files', [''])[0]} vs {smallest}")
            status, body = call(base + "api/dims?s=0&n=3")
            check("dimensions still work after a re-sort", status == 200, status)
            # An index moved under every picture; the id belongs to the file, so the same
            # URL is still the same picture (the old epoch URL was a different one).
            sorted_ids = json.loads(call(base + "api/list")[1])["ids"]
            moved = ids[names.index("a_wide.jpg")]
            check("the id follows its file through a re-sort",
                  sorted_ids.index(moved) != names.index("a_wide.jpg"),
                  f"{names.index('a_wide.jpg')} -> {sorted_ids.index(moved)}")
            same_twice = call(base + "img/" + moved)
            check("so the URL for that picture serves the same bytes after the sort",
                  same_twice[0] == 200 and same_twice[1] == wide_before,
                  f"{same_twice[0]} {len(wide_before)} -> {len(same_twice[1])}")
            # and the bytes under our name are still that file's, not a neighbour's
            other_bytes = call(base + "img/" + sorted_ids[names.index("a_wide.jpg")])
            check("while the index it used to sit at names a different picture now",
                  other_bytes[0] == 200 and other_bytes[1] != wide_before, other_bytes[0])
            # put the folder back in name order: the checks below use fixed indices
            status, _ = call(base + "api/sort", method="POST", token=manifest.get("token"),
                             body=json.dumps({"by": "name"}).encode())
            status, body = call(base + "api/list")
            check("sorting back to name restores the original order",
                  json.loads(body).get("files", [""])[0] == "a_wide.jpg", status)

            # Remembered settings: the knobs must survive a save and come back clamped.
            status, body = call(base + "api/list")
            man2 = json.loads(body) if status == 200 else {}
            check("the manifest carries the folder's order", man2.get("sort") in
                  ("name", "mtime", "size"), man2.get("sort"))
            check("a folder open is not an anchor", man2.get("anchor") is False,
                  man2.get("anchor"))

            status, body = call(base + "api/settings")
            first = json.loads(body) if status == 200 else {}
            check("settings have sane defaults and a --opener flag stays out of them",
                  first == {"minFill": 0.85, "perPage": 6, "layout": "legacy", "metaScale": 0.7,
                            "shrink": 2600, "opener": "", "hud": "auto"}, first)
            status, _ = call(base + "api/settings", method="POST",
                             body=json.dumps({"minFill": 0.6}).encode())
            check("settings refuse a save without the token", status == 403, status)
            status, body = call(base + "api/settings", method="POST",
                                token=manifest.get("token"),
                                body=json.dumps({"minFill": 0.62, "perPage": 3,
                                                 "layout": "auto",
                                                 "metaScale": 0.55}).encode())
            saved = json.loads(body) if status == 200 else {}
            check("settings save and echo", saved.get("minFill") == 0.62
                  and saved.get("perPage") == 3 and saved.get("metaScale") == 0.55, saved)
            check("the layout rule saves", saved.get("layout") == "auto", saved)
            status, body = call(base + "api/settings")
            check("settings persist for the next request",
                  json.loads(body).get("minFill") == 0.62
                  and json.loads(body).get("layout") == "auto", body)
            status, body = call(base + "api/list")
            man2 = json.loads(body) if status == 200 else {}
            check("the manifest carries the saved layout",
                  man2.get("minFill") == 0.62 and man2.get("maxPerPage") == 3
                  and man2.get("layout") == "auto" and man2.get("settings", {}).get("layout") == "auto",
                  man2.get("settings"))
            status, body = call(base + "api/settings", method="POST",
                                token=manifest.get("token"),
                                body=json.dumps({"minFill": 0.1, "perPage": 40,
                                                 "metaScale": 9, "shrink": 99999,
                                                 "hud": "sometimes",
                                                 "layout": "mosaic",
                                                 "opener": "  gwenview  "}).encode())
            clamped = json.loads(body) if status == 200 else {}
            check("out-of-range numbers are clamped",
                  clamped.get("minFill") == 0.5 and clamped.get("perPage") == 9
                  and clamped.get("metaScale") == 2.4 and clamped.get("shrink") == 8000, clamped)
            check("an unknown hud mode falls back to auto", clamped.get("hud") == "auto", clamped)
            check("an unknown layout rule falls back to legacy", clamped.get("layout") == "legacy", clamped)
            check("the opener is trimmed", clamped.get("opener") == "gwenview", clamped)
            status, body = call(base + "api/list")
            check("the opener setting reaches the running viewer",
                  json.loads(body).get("settings", {}).get("opener") == "gwenview", body[:120])
            status, _ = call(base + "api/settings", method="POST",
                             token=manifest.get("token"), body=b"not json")
            check("settings reject a broken body", status == 400, status)
            check("settings land in a file",
                  os.path.exists(os.path.join(tmp, "config", "kehys", "settings.json")))

            # A1111 written into Exif UserComment (the JPEG/WebP path), with JSON debris in
            # the tail: read the fields, drop the debris.
            status, body = call(base + "api/meta?i=5")
            gen = (json.loads(body).get("gen") if status == 200 else {}) or {}
            check("reads A1111 out of Exif UserComment",
                  gen.get("positive", "").startswith("a rain-soaked neon alley")
                  and gen.get("negative", "").startswith("lowcontrast"), gen)
            check("keeps the useful A1111 fields",
                  gen.get("steps") == "24" and gen.get("model") == "hassakuXL_v14"
                  and gen.get("cfg") == "7", gen)
            check("drops the JSON debris from the tail",
                  not any("civitai" in k.lower() for k in gen), list(gen))
            status, body = call(base + "api/prompt?i=5")
            check("A1111 block is copyable verbatim",
                  json.loads(body).get("chars", 0) > 120, status)

            # Any text blob at all: show it and copy it rather than claiming nothing.
            status, body = call(base + "api/meta?i=6")
            gen = (json.loads(body).get("gen") if status == 200 else {}) or {}
            check("an unrecognised text blob still shows", "plate 12" in gen.get("positive", ""),
                  gen)
            status, body = call(base + "api/prompt?i=6")
            check("and is copyable", "plate 12" in json.loads(body).get("text", ""), status)

            # The image route revalidates instead of caching for an hour: a re-export
            # has to appear on the next page turn.
            req = urllib.request.Request(base + "img/" + ids[0])
            with urllib.request.urlopen(req, timeout=15) as r:
                etag = r.headers.get("ETag")
                ctype = r.headers.get("Content-Type")
            check("img sends an ETag", bool(etag), etag)
            check("img is revalidated, not cached", "no-cache" in (r.headers.get("Cache-Control") or ""),
                  r.headers.get("Cache-Control"))
            req = urllib.request.Request(base + "img/" + ids[0])
            req.add_header("If-None-Match", etag or "")
            try:
                with urllib.request.urlopen(req, timeout=15) as r2:
                    code = r2.status
            except urllib.error.HTTPError as exc:
                code = exc.code
            check("img answers 304 to its own ETag", code == 304, code)

            # DNS rebinding: a foreign Host must not read the folder.
            req = urllib.request.Request(base + "api/list")
            req.add_header("Host", "evil.example")
            try:
                with urllib.request.urlopen(req, timeout=15) as r3:
                    code = r3.status
            except urllib.error.HTTPError as exc:
                code = exc.code
            check("foreign Host cannot read the API", code == 403, code)

            # Pictures that land while the window is open: the keepalive the page already
            # sends carries a generation, so the folder is re-read without a restart.
            status, body = call(base + "api/list")
            start_total = json.loads(body).get("total")
            start_gen = json.loads(body).get("gen")
            check("the manifest carries a generation", isinstance(start_gen, int) and start_gen >= 1,
                  start_gen)
            status, body = call(base + "ping")
            ping = json.loads(body) if status == 200 else {}
            check("the keepalive answers with the generation", ping.get("gen") == start_gen, ping)

            added = os.path.join(tmp, "z_added.jpg")
            Image.new("RGB", (640, 480), (12, 34, 56)).save(added, quality=85)
            status, body = call(base + "ping")
            check("a picture added on disk bumps the generation",
                  json.loads(body).get("gen") == start_gen + 1, json.loads(body))
            status, body = call(base + "api/list")
            listed = json.loads(body)
            check("and the list has it",
                  listed.get("total") == start_total + 1
                  and listed.get("files", [])[-1] == "z_added.jpg", listed.get("total"))
            status, body = call(base + f"api/dims?s={start_total}&n=1")
            dims = (json.loads(body).get("dims") if status == 200 else []) or []
            check("the new index measures, instead of keeping a stale shape",
                  dims == [[640, 480]], dims)

            # A junk file changes the folder's mtime but not the list: no churn, no repaint.
            with open(os.path.join(tmp, "z_notes.txt"), "w", encoding="utf-8") as fh:
                fh.write("not a picture\n")
            os.unlink(added)
            status, body = call(base + "ping")
            check("a non-image and a deletion are one change, not two",
                  json.loads(body).get("gen") == start_gen + 2, json.loads(body))
            status, body = call(base + "api/list")
            check("and the list is back where it started",
                  json.loads(body).get("total") == start_total, json.loads(body).get("total"))
            os.unlink(os.path.join(tmp, "z_notes.txt"))

            # Deleting what is on screen: POST /api/delete takes (index, name) pairs, refuses
            # the whole batch when a name no longer sits at that index, and trashes rather
            # than unlinks, so the fast key is recoverable.
            status, body = call(base + "api/list")
            cur = json.loads(body)
            first_name, second_name = cur["files"][0], cur["files"][1]
            status, _ = call(base + "api/delete", method="POST",
                             body=json.dumps({"items": [[0, first_name]]}).encode())
            check("POST /api/delete without a token is refused", status == 403, status)
            status, _ = call(base + "api/delete", method="POST", token=manifest.get("token"),
                             body=b"not json")
            check("delete rejects a broken body", status == 400, status)
            status, _ = call(base + "api/delete", method="POST", token=manifest.get("token"),
                             body=json.dumps({"items": []}).encode())
            check("delete rejects an empty list", status == 400, status)
            status, _ = call(base + "api/delete", method="POST", token=manifest.get("token"),
                             body=json.dumps({"items": [[0, "not_what_is_there.jpg"],
                                                        [1, second_name]]}).encode())
            check("one stale name refuses the whole batch", status == 409, status)
            check("so neither file was touched",
                  os.path.exists(os.path.join(tmp, first_name))
                  and os.path.exists(os.path.join(tmp, second_name)), first_name)
            status, body = call(base + "api/delete", method="POST", token=manifest.get("token"),
                                body=json.dumps({"items": [[0, first_name],
                                                            [1, second_name]]}).encode())
            gone = json.loads(body) if status == 200 else {}
            check("delete trashes every picture the page named",
                  status == 200 and sorted(gone.get("deleted", []))
                  == sorted([first_name, second_name]), body[:200])
            check("and they are gone from the folder",
                  not os.path.exists(os.path.join(tmp, first_name))
                  and not os.path.exists(os.path.join(tmp, second_name)), first_name)
            trash_files = os.path.join(tmp, "data", "Trash", "files")
            check("trashed, not unlinked", os.path.exists(os.path.join(trash_files, first_name)),
                  trash_files)
            info = os.path.join(tmp, "data", "Trash", "info", first_name + ".trashinfo")
            check("with a Trash Info record naming the path it came from",
                  os.path.exists(info)
                  and f"Path={urllib.parse.quote(os.path.join(tmp, first_name))}"
                  in open(info, encoding="utf-8").read(), info)
            status, body = call(base + "api/list")
            after = json.loads(body)
            check("the list is shorter straight away",
                  after.get("total") == cur["total"] - 2
                  and first_name not in after.get("files", []), after.get("total"))
            check("and the generation moved with it", after.get("gen", 0) > cur.get("gen", 0),
                  f'{cur.get("gen")} -> {after.get("gen")}')

            # A folder that cannot be written must not lose the picture: the reply reports
            # the failure and the file stays put.
            status, body = call(base + "api/list")
            survivor = json.loads(body)["files"][0]
            os.chmod(tmp, 0o555)
            try:
                status, body = call(base + "api/delete", method="POST",
                                    token=manifest.get("token"),
                                    body=json.dumps({"items": [[0, survivor]]}).encode())
            finally:
                os.chmod(tmp, 0o755)
            refused = json.loads(body) if status == 200 else {}
            check("a file that cannot be trashed is reported, not swallowed",
                  status == 200 and not refused.get("deleted")
                  and len(refused.get("failed", [])) == 1, body[:200])
            check("and stays exactly where it was",
                  os.path.exists(os.path.join(tmp, survivor)), survivor)

            status, _ = call(base + "quit")
            check("GET /quit is gone", status == 404, status)
            status, _ = call(base + "open/0")
            check("GET /open is gone", status == 404, status)
            status, _ = call(base + "api/fullscreen")
            check("GET /api/fullscreen is gone", status == 404, status)
            status, _ = call(base + "api/fullscreen", method="POST",
                             body=json.dumps({"on": False}).encode())
            check("POST /api/fullscreen without a token is refused", status == 403, status)
            status, _ = call(base + "api/fullscreen", method="POST",
                             token=manifest.get("token"), body=b"{}")
            check("POST /api/fullscreen wants a boolean", status == 400, status)
            status, body = call(base + "api/fullscreen", method="POST",
                                token=manifest.get("token"),
                                body=json.dumps({"on": False}).encode())
            check("POST /api/fullscreen with a token is accepted",
                  status == 200 and json.loads(body).get("fullscreen") is False, body[:120])
            status, _ = call(base + "quit", method="POST")
            check("POST /quit without a token is refused", status == 403, status)
            status, _ = call(base + "open/0", method="POST")
            check("POST /open without a token is refused", status == 403, status)

            # the pagehide beacon sends the token in the query string, and a header token
            # is accepted too: /open/99 proves the token passes without launching anything
            status, _ = call(base + "open/99", method="POST", token=manifest.get("token"))
            check("POST /open with a header token is accepted (bad index rejected)",
                  status == 400, status)

            status, _ = call(base + "quit?t=" + manifest.get("token", ""), method="POST")
            check("POST /quit with ?t= is accepted", status == 200, status)
            for _ in range(50):
                if proc.poll() is not None:
                    break
                time.sleep(0.1)
            check("server exits when told to", proc.poll() is not None)
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)

    print()
    if fails:
        print(f"{len(fails)} FAILED: " + ", ".join(fails))
        return 1
    print("ALL SERVER TESTS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
