# The comic pages in the screenshots

Two screenshots in the gallery, `07-six-boxes.jpg` and `08-three-tall-comic.jpg`, exist to show the
two page shapes that were missing from the set: six pictures on one page and three tall ones. The
comic pages in the second are public domain, and this file says where each one comes from.

None of these files are stored in this repository. `scripts/mkcomicdemo.py` downloads them at
build time, and before it writes anything it asks the Wikimedia Commons API for the licence and
the dimensions. A file whose licence is not public domain, or whose aspect ratio is outside the
band the page needs, stops the script with an error. That check is there because the metadata is
not enough on its own: several candidates that looked right by name and size turned out, on
inspection, to be advertisements, prose pages or photographs, and two of them would have gone into
a screenshot if the aspect ratio had been the only test.

## Three tall pages

| File | Source | Licence | Size |
|---|---|---|---|
| `10-little-audrey-safe-on-shore.jpg` | [LittleAudreyNo6pp10.jpg](https://commons.wikimedia.org/wiki/File:LittleAudreyNo6pp10.jpg) | Public domain | 975 × 1486 |
| `11-little-audrey-the-stowaway.jpg` | [LittleAudreyNo6pp17.jpg](https://commons.wikimedia.org/wiki/File:LittleAudreyNo6pp17.jpg) | Public domain | 975 × 1487 |
| `12-space-patrol.jpg` | [Amazing Mystery Funnies 19 page 9.jpg](https://commons.wikimedia.org/wiki/File:Amazing_Mystery_Funnies_19_page_9.jpg) | Public domain | 975 × 1394 |

The first two are the two story pages of the Little Audrey story in *Little Audrey* No. 6. The
third is Basil Wolverton's *Space Patrol*, from *Amazing Mystery Funnies* No. 19. Commons hosts
these as public-domain scans of American comics whose copyright was not renewed.

## Six on a page

The six-box screenshot is not a comic at all, and that is deliberate. Comic pages are either
portrait, which puts three of them on a page, or wide newspaper strips, which the fill rule packs
as four over two. Nothing in the public-domain comic sets I looked at sits near 5:4, which is the
shape that makes six land as three across and three down, so the screenshot uses six generated
plates at 1280 × 1024 instead. They come from the same painter as the other screenshots, and they
are the shape people actually have: screenshots, wallpapers and phone photos.

## Rebuilding the screenshots

```
python3 scripts/mkcomicdemo.py /tmp/comicdemo
kehys --no-open -p 8811 /tmp/comicdemo/plates &
kehys --no-open -p 8812 /tmp/comicdemo/comic &
# then shoot page 1 of each in a 1600 × 900 window
```

The plates are written to `plates/`, the comic pages to `comic/`, and the source URLs to
`SOURCES.txt` in the same directory. The plates use the same seed every time, so the screenshots
can be reproduced exactly.
