# Draws icon.icns: six figures of the display, one from each set, on tiles in the colors Cyber.
# Only needed after a change to the figures or to this file: python3 icon.py (needs Pillow)
from pathlib import Path
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
TILES = [("Zottel", "2AA9FF"), ("Eule", "3CFFB4"), ("Ufo", "FF5C82"), ("Qualli", "11C2B6"), ("Avo", "1B5272"), ("Buh", "2AA9FF")]
P, RIM = 12, 6   # size of one pixel of a figure, width of its dark outline
EDGE, GAP = 52, 16   # dark border around all tiles, dark line between them
WIDTH, HEIGHT = (824 - 2 * EDGE - 2 * GAP) // 3, (824 - 2 * EDGE - GAP) // 2
DARK = "#1B1420"

figures = {}
for block in HERE.joinpath("../firmware/looks/figuren.txt").read_text().split("\n@")[1:]:
    head, *rows = block.split("\n")
    name, _, *colors = head.split("|")
    figures[name] = [row.ljust(16) for row in rows[:16]], dict(zip("ABCo", colors), k=DARK[1:])

im = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.rounded_rectangle((100, 100, 924, 924), 185, fill="#02131F", outline="#3C464F", width=6)
left0, top0 = 512 - (3 * WIDTH + 2 * GAP) // 2, 512 - (2 * HEIGHT + GAP) // 2
tiles = Image.new("RGBA", im.size, (0, 0, 0, 0))
t = ImageDraw.Draw(tiles)
for i, (name, color) in enumerate(TILES):
    left, top = left0 + i % 3 * (WIDTH + GAP), top0 + i // 3 * (HEIGHT + GAP)
    t.rounded_rectangle((left, top, left + WIDTH - 1, top + HEIGHT - 1), 18, fill="#" + color)
    rows, colors = figures[name]
    cells = [(x, y, c) for y, row in enumerate(rows) for x, c in enumerate(row[:16]) if c != " "]
    low, high = min(y for _, y, _ in cells), max(y for _, y, _ in cells)
    x0, y0 = left + (WIDTH - 16 * P) // 2, top + (HEIGHT - (high - low + 1) * P) // 2 - low * P
    for rim in (RIM, 0):
        for x, y, c in cells:
            box = (x0 + x * P - rim, y0 + y * P - rim, x0 + x * P + P - 1 + rim, y0 + y * P + P - 1 + rim)
            t.rectangle(box, fill=DARK if rim else "#" + colors[c])
# The outer corners follow the corners of the icon, so the border is equally wide everywhere.
inside = Image.new("L", im.size, 0)
ImageDraw.Draw(inside).rounded_rectangle((left0, top0, 1023 - left0, 1023 - top0), 185 - EDGE, fill=255)
im.paste(tiles, (0, 0), Image.composite(tiles.getchannel("A"), Image.new("L", im.size, 0), inside))
im.save(HERE / "icon.icns")
