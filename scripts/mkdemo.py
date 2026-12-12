"""Generate the neutral demo set used for the screenshots.

Nothing personal, nothing borrowed: abstract plates drawn with PIL, in six aspect ratios, so a
page of them demonstrates the packing rule (two wide, three tall, five filmstrips) without any
photograph of anybody. Deterministic: same seed, same pictures.

    python3 scripts/mkdemo.py /tmp/kehys-demo
"""
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

# width x height, and what each ratio is there to show
SHAPES = [
    ("wide", 1920, 1080), ("wide", 1600, 900), ("wide", 2100, 900),
    ("tall", 1000, 1500), ("tall", 1200, 1800), ("tall", 900, 1400),
    ("square", 1400, 1400), ("square", 1200, 1200),
    ("strip", 2400, 700), ("strip", 2100, 640),
    ("classic", 1500, 1000), ("classic", 1200, 800),
]
PALETTES = [
    ((24, 26, 31), (206, 176, 120), (92, 104, 120)),      # slate and ochre
    ((232, 228, 220), (86, 92, 104), (176, 122, 88)),     # paper and iron
    ((18, 30, 34), (120, 156, 148), (222, 208, 186)),     # deep green, chalk
    ((40, 32, 44), (168, 132, 160), (232, 214, 200)),     # dusk plum
    ((250, 246, 240), (44, 46, 50), (198, 108, 76)),      # white studio
]


def plate(seed: int, w: int, h: int, palette) -> Image.Image:
    rnd = random.Random(seed)
    bg, ink, accent = palette
    im = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(im, "RGBA")

    # a soft wash, so the plate is not flat
    for i in range(28):
        x = rnd.randint(-w // 3, w)
        y = rnd.randint(-h // 3, h)
        r = rnd.randint(int(min(w, h) * 0.15), int(min(w, h) * 0.8))
        tone = ink if i % 3 else accent
        d.ellipse([x - r, y - r, x + r, y + r],
                  fill=(tone[0], tone[1], tone[2], rnd.randint(6, 22)))
    im = im.filter(ImageFilter.GaussianBlur(max(2, min(w, h) // 220)))
    d = ImageDraw.Draw(im, "RGBA")

    # a few bands, the way a print plate has registration margins
    for _ in range(rnd.randint(2, 4)):
        if rnd.random() < 0.5:
            y0 = rnd.randint(0, h - 10)
            thick = rnd.randint(2, max(3, h // 60))
            d.rectangle([0, y0, w, y0 + thick], fill=(*ink, rnd.randint(30, 70)))
        else:
            x0 = rnd.randint(0, w - 10)
            thick = rnd.randint(2, max(3, w // 90))
            d.rectangle([x0, 0, x0 + thick, h], fill=(*ink, rnd.randint(30, 70)))

    # one solid form to give the eye something to hold on to
    kind = rnd.choice(("disc", "column", "horizon", "aperture"))
    if kind == "disc":
        r = rnd.randint(int(min(w, h) * 0.12), int(min(w, h) * 0.34))
        cx, cy = rnd.randint(r, w - r), rnd.randint(r, h - r)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*accent, 210))
    elif kind == "column":
        cw = rnd.randint(int(w * 0.06), int(w * 0.2))
        cx = rnd.randint(cw, w - cw)
        d.rectangle([cx - cw // 2, 0, cx + cw // 2, h], fill=(*accent, 190))
    elif kind == "horizon":
        cy = rnd.randint(int(h * 0.35), int(h * 0.65))
        d.rectangle([0, cy, w, cy + max(6, h // 40)], fill=(*accent, 220))
    else:
        r = int(min(w, h) * 0.3)
        cx, cy = w // 2, h // 2
        for k in range(6):
            rr = int(r * (1 - k * 0.14))
            d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr],
                      outline=(*ink, 120), width=max(2, min(w, h) // 260))

    # grain
    px = im.load()
    for _ in range((w * h) // 900):
        x, y = rnd.randrange(w), rnd.randrange(h)
        r, g, b = px[x, y]
        n = rnd.randint(-12, 12)
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))
    return im


def prompt_plate(out: str) -> None:
    """One PNG carrying an A1111 parameters block, so the metadata panel has something
    neutral to show. The prompt text is deliberately about nothing in particular."""
    from PIL.PngImagePlugin import PngInfo
    palette = PALETTES[0]
    im = plate(4242, 1200, 1500, palette)
    info = PngInfo()
    info.add_text("parameters", (
        "an abstract composition in slate and ochre, soft studio light, fine grain, 35mm, "
        "no figures, no text\n"
        "Negative prompt: text, watermark, people, logo\n"
        "Steps: 28, Sampler: DPM++ 2M Karras, CFG scale: 6.5, Seed: 481203, "
        "Size: 1200x1500, Model: kehys-demo-xl, Version: v1.9.4"))
    im.save(os.path.join(out, "25-prompt-plate.png"), pnginfo=info)


def main() -> int:
    out = sys.argv[1] if len(sys.argv) > 1 else "kehys-demo"
    os.makedirs(out, exist_ok=True)
    made = 0
    seed = 1
    for round_ in range(2):                    # two of each shape, 24 plates
        for name, w, h in SHAPES:
            palette = PALETTES[(seed + round_) % len(PALETTES)]
            im = plate(seed * 7919, w, h, palette)
            im.save(os.path.join(out, f"{seed:02d}-{name}-{w}x{h}.jpg"), quality=88)
            made += 1
            seed += 1
    prompt_plate(out)
    print(f"{made + 1} plates in {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
