#!/usr/bin/env python3
"""Make a test folder of known shapes: 3 squares, 3 tall, 2 wide, 1 panoramic.

    python3 scripts/mktest.py [outdir]        # default ./testset
"""
import os
import sys

from PIL import Image, ImageDraw

root = sys.argv[1] if len(sys.argv) > 1 else "./testset"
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
for name, size, colour in specs:
    im = Image.new("RGB", size, colour)
    d = ImageDraw.Draw(im)
    d.rectangle([4, 4, size[0] - 5, size[1] - 5], outline=(255, 255, 255), width=6)
    d.text((30, 30), f"{name}\n{size[0]}x{size[1]}", fill=(255, 255, 255))
    im.save(os.path.join(root, name), quality=88)
print(f"wrote {len(specs)} files to {root}")
