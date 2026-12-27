#!/usr/bin/env python3
"""
Lighter copy of the headings font (Bricolage Grotesque, SIL Open Font License): bold
only, the one weight the interface uses, and the characters of French and English.
41 kB become 18 kB, on the first screen.

    pip install fonttools brotli
    python3 scripts/subset-fonts.py
"""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
SOURCE = (
    ROOT
    / "node_modules/@fontsource-variable/bricolage-grotesque/files"
    / "bricolage-grotesque-latin-wght-normal.woff2"
)
TARGET = ROOT / "src/ui/fonts/bricolage-grotesque-bold.woff2"
CHARACTERS = (
    set(range(0x20, 0x7F))
    | set(range(0xA0, 0x100))
    | {ord(c) for c in "ŒœŸ–—‘’“”…€−≈•→\u2009\u202f"}
)

font = instancer.instantiateVariableFont(TTFont(SOURCE), {"wght": 700})
options = subset.Options()
options.flavor = "woff2"
options.layout_features = ["kern", "liga", "tnum", "lnum", "pnum", "mark", "ccmp", "locl"]
options.hinting = False
options.name_IDs = ["*"]
options.notdef_outline = True
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=CHARACTERS)
subsetter.subset(font)
font.flavor = "woff2"
TARGET.parent.mkdir(parents=True, exist_ok=True)
font.save(TARGET)
print(f"{TARGET.relative_to(ROOT)}: {TARGET.stat().st_size} bytes")
