# Draws icon.icns from the owl grid (16 x 16). Only needed after a change to the drawing: python3 icon.py (needs Pillow)
from pathlib import Path
from PIL import Image, ImageDraw
HERE = Path(__file__).parent
OWL = HERE.joinpath("owl.txt").read_text().split("\n")
im = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.rounded_rectangle((100, 100, 924, 924), 185, fill=(0x18, 0x1E, 0x23, 255), outline=(0x3C, 0x46, 0x4F, 255), width=6)
P = 38
for y, row in enumerate(OWL[:16]):
    for x, c in enumerate(row):
        if c == "#":
            d.rectangle((512 - 8 * P + x * P, 512 - 8 * P + y * P, 512 - 8 * P + x * P + P - 1, 512 - 8 * P + y * P + P - 1), fill=(0xE0, 0x9A, 0x55, 255))
im.save(HERE / "icon.icns")
