#!/usr/bin/env python3
"""Makes a Google font smaller for the board: python3 fonts.py source.ttf target.ttf [digits | weight]
Kerning tables have to go: the font reader of LVGL 9.2 (stb_truetype) crashes on them.
The license of IBM Plex reserves the name "Plex", so a changed copy gets another one: Organics Mono and Organics Sans."""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

src, dst, *rest = sys.argv[1:]
weight = int(rest.pop()) if rest and rest[0].isdigit() else 800
t = TTFont(src)
if "fvar" in t:
    t = instantiateVariableFont(t, {a.axisTag: weight if a.axisTag == "wght" else a.defaultValue for a in t["fvar"].axes})
o = subset.Options()
o.hinting = False
o.drop_tables += ["GPOS", "GSUB", "GDEF", "kern", "STAT"]
o.name_IDs += [13, 14]   # license
s = subset.Subsetter(o)
s.populate(unicodes=range(48, 58) if rest else [*range(0x20, 0x7F), *range(0xA1, 0x100)])
s.subset(t)
for n in t["name"].names:
    if n.nameID in (0, 13, 14): continue   # copyright and license stay as they are
    n.string = n.toUnicode().replace("IBM Plex", "Organics").replace("IBMPlex", "Organics")
    assert "plex" not in n.toUnicode().lower(), n
t.save(dst)
