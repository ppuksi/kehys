#!/usr/bin/env python3
"""Build the two demo folders the README's showcase screenshots are taken from.

Neither shape is guesswork. The layout engine puts six pictures on a page only when they are
wider than they are tall, and it arranges them three across and three down only in a narrow band
around 5:4; six wide strips land as four-and-two instead. Three tall pictures on one page needs
portraits shorter than about 0.70.

    comic/   three public-domain comic pages, 0.70 and taller  -> three across
    plates/  six 5:4 plates, 1280x1024                         -> three across, three down

The comic pages are downloaded at build time from Wikimedia Commons, checked for licence and
aspect before they are written, and are not redistributed in this repository.

    python3 scripts/mkcomicdemo.py [outdir]
"""
import json
import os
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://commons.wikimedia.org/w/api.php"
UA = "kehys-comicdemo/1.0 (https://github.com/ppuksi/kehys) python-urllib"
TALL_BAND = (0.55, 0.70)
PLATE_W, PLATE_H = 1280, 1024          # the 5:4 shape that gives three and three

# Verified by eye, page by page: these are drawn comic pages, not advertisements or prose.
THREE_TALL = [
    ("File:LittleAudreyNo6pp10.jpg", "10-little-audrey-safe-on-shore.jpg"),
    ("File:LittleAudreyNo6pp17.jpg", "11-little-audrey-the-stowaway.jpg"),
    ("File:Amazing Mystery Funnies 19 page 9.jpg", "12-space-patrol.jpg"),
]


def api(params: dict) -> dict:
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as fh:
        return json.load(fh)


def fetch(title: str, out_path: str, band: tuple) -> str:
    data = api({
        "action": "query", "format": "json", "titles": title,
        "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": "1800",
    })
    page = next(iter(data["query"]["pages"].values()))
    info = page["imageinfo"][0]
    width, height = info["width"], info["height"]
    aspect = width / height
    licence = (info.get("extmetadata", {}).get("LicenseShortName") or {}).get("value", "")
    if "public domain" not in licence.lower() and "cc0" not in licence.lower():
        raise SystemExit(f"{title}: licence is {licence!r}, refusing to use it")
    if not band[0] <= aspect <= band[1]:
        raise SystemExit(f"{title}: aspect {aspect:.3f} is outside {band}")
    url = info.get("thumburl") or info["url"]
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as fh:
        payload = fh.read()
    if payload[:8] == b"\x89PNG\r\n\x1a\n" and out_path.endswith(".jpg"):
        out_path = out_path[:-4] + ".png"
    with open(out_path, "wb") as fh:
        fh.write(payload)
    print(f"  {os.path.basename(out_path):34} {width}x{height}  a={aspect:.3f}  "
          f"{licence:14}  {len(payload) // 1024} kB")
    return info.get("descriptionurl", "")


def make_plates(out: str) -> None:
    """Six 5:4 plates from the same painter the other demo screenshots use."""
    sys.path.insert(0, HERE)
    import mkdemo                                    # noqa: PLC0415 - optional, needs PIL

    os.makedirs(out, exist_ok=True)
    for i in range(6):
        palette = mkdemo.PALETTES[i % len(mkdemo.PALETTES)]
        image = mkdemo.plate((i + 41) * 7919, PLATE_W, PLATE_H, palette)
        name = f"{i + 1:02d}-five-by-four-{PLATE_W}x{PLATE_H}.jpg"
        image.save(os.path.join(out, name), quality=88)
        print(f"  {name}")


def main() -> int:
    root = sys.argv[1] if len(sys.argv) > 1 else "comicdemo"
    comic = os.path.join(root, "comic")
    plates = os.path.join(root, "plates")

    print(f"three tall comic pages -> {comic}")
    os.makedirs(comic, exist_ok=True)
    sources = [(name, fetch(title, os.path.join(comic, name), TALL_BAND))
               for title, name in THREE_TALL]

    print(f"six 5:4 plates -> {plates}")
    make_plates(plates)

    with open(os.path.join(root, "SOURCES.txt"), "w", encoding="utf-8") as fh:
        fh.write("Comic pages: public domain, downloaded from Wikimedia Commons and checked\n"
                 "for licence and aspect at build time. The plates are generated, not scanned.\n\n")
        for name, page in sources:
            fh.write(f"{name}\n  {page}\n")
    print(f"\nready: {root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
