#!/usr/bin/env python3
"""Make a test folder of known shapes: 3 squares, 3 tall, 2 wide, 1 panoramic.

    python3 scripts/mktest.py [outdir]              # default ./testset
    python3 scripts/mktest.py [outdir] --many 300    # 300 files, for the overview-grid probes
"""
import os
import sys

from PIL import Image, ImageDraw

args = [a for a in sys.argv[1:] if not a.startswith("--")]
root = args[0] if args else "./testset"
many = 0
if "--many" in sys.argv:
    many = int(sys.argv[sys.argv.index("--many") + 1])
os.makedirs(root, exist_ok=True)

specs = [
    # (name, size, colour)
    ("01_square_a.jpg", (1024, 1024), (34, 139, 34)),
    ("02_square_b.jpg", (1024, 1024), (70, 130, 180)),
    ("03_square_c.jpg", (1024, 1024), (180, 70, 70)),
    ("10_tall_a.jpg", (1000, 1500), (200, 160, 60)),
    ("11_tall_b.jpg", (1000, 1500), (110, 90, 200)),
    ("12_tall_c.jpg", (1000, 1500), (200, 90, 150)),
    ("20_wide_a.jpg", (1500, 1000), (60, 180, 180)),
    ("21_wide_b.jpg", (1500, 1000), (160, 160, 160)),
    ("30_pano.jpg", (2400, 600), (120, 60, 60)),
]

if many:
    # small and fast: the grid probes care about count and aspect, not about detail
    shapes = [(40, 30), (30, 40), (36, 36), (60, 20)]
    base = 1_760_000_000
    written = 0
    for i in range(many):
        w, h = shapes[i % len(shapes)]
        im = Image.new("RGB", (w, h), ((i * 7) % 255, 60, 90))
        ImageDraw.Draw(im).text((2, 2), str(i), fill=(255, 255, 255))
        path = os.path.join(root, f"r{i:03d}.jpg")
        im.save(path, quality=70)
        # mtime order opposite to name order, so a re-sort is not a no-op
        stamp = base + (many - i) * 60
        os.utime(path, (stamp, stamp))
        written += 1
    print(f"wrote {written} files to {root}")
    raise SystemExit(0)

for name, size, colour in specs:
    im = Image.new("RGB", size, colour)
    d = ImageDraw.Draw(im)
    d.rectangle([4, 4, size[0] - 5, size[1] - 5], outline=(255, 255, 255), width=6)
    d.text((30, 30), f"{name}\n{size[0]}x{size[1]}", fill=(255, 255, 255))
    im.save(os.path.join(root, name), quality=88)
print(f"wrote {len(specs)} files to {root}")
