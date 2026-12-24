#!/usr/bin/env python3
"""Builds main/looks.h from figuren.txt and the lists below. Usage: python3 looks.py [--extra file]

With --extra the header also gets the sets of figures in that file and goes to the standard output, never into the
project. build.sh does that with ORGANICS_EXTRA_LOOKS=file. The file is written like figuren.txt, and before the first
figure it has a line for each set: =identifier|name|figure for Claude|for Codex|for others. The identifier is 100 to 255."""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))

# Identifier, name, figure for Claude, Codex, others. The display stores the identifier: never change or reuse one.
# The first set is the default. ui.c has the names in all languages.
SETS = [(1, "Monster", "Zottel", "Blitz", "Glubsch"), (2, "Meer", "Zwicker", "Tropf", "Qualli"),
        (3, "Weltall", "Ufo", "Ringo", "Marsi"), (4, "Geister", "Buh", "Kuerbi", "Flatter"),
        (5, "Naschen", "Donni", "Pilzi", "Avo"), (6, "Klassik", "Eule", "Robbi", "Kiesel")]
FIELDS = ("bg", "tab", "on", "line", "ink", "sub", "wait", "err", "run", "done", "idle", "night", "num")
# Each world stays within one range of colors, only "waiting" and "error" stand out.
WORLDS = [
    ("Lagune",  "07455A 0D6078 35CDBB 2B8AA0 FFFFFF BFE8EE FFD45C FF9382 35CDBB 9BEBCB 5FA9BC 021F2B FFD45C"),
    ("Tiefsee", "1C1A5E 2E2B8A 5CE1FF 4A46B8 FFFFFF C7C9FF E4FF54 FF7FB5 7C8BFF 5CE1FF 4A48B0 0B0A2E E4FF54"),
    ("Algen",   "0D4F3C 17705A B9F26B 2F9474 FFFFFF CDF0DC FFE156 FF9C70 45CF93 B9F26B 5FA88A 04241A B9F26B"),
    ("Qualle",  "5B1F63 7E3187 FFA8D0 A54FAE FFFFFF F6CFEF FFEF6E FF7A6E FFA8D0 FFCFA8 B77BC4 26082B FFA8D0"),
    ("Cyber",   "05182A 0A2C47 14E0B4 1D6488 E9FAFF 9FCBDD 3DFFB0 FF5C86 2AA9FF 16C2B4 1C5173 020A12 3DFFB0"),
]

def rgb(h): return [int(h[i:i + 2], 16) for i in (0, 2, 4)]
def mix(a, b, t): return "".join(f"{round(x + (y - x) * t):02X}" for x, y in zip(rgb(a), rgb(b)))
def luminance(h):
    r, g, b = ((v / 255 / 12.92) if v <= 10 else ((v / 255 + .055) / 1.055) ** 2.4 for v in rgb(h))
    return .2126 * r + .7152 * g + .0722 * b
def contrast(a, b):
    a, b = sorted((luminance(a), luminance(b)))
    return (b + .05) / (a + .05)

# Calm version of a world: one hue, areas only a little lighter or darker. The status is in the edge and the status word (mark).
def calm(w):
    deep = mix(w["night"], w["bg"], .45)
    r = dict(w, bg=deep, tab=mix(deep, w["tab"], .55), line=mix(deep, w["line"], .5), on=mix(w["tab"], w["on"], .42),
             ink=mix(w["ink"], w["on"], .08), idle=mix(deep, w["tab"], .12), done=mix(deep, w["tab"], .3), run=mix(deep, w["tab"], .55),
             wait=mix(w["tab"], w["on"], .2), err=mix(mix(deep, w["tab"], .4), w["err"], .14))
    r["sub"] = mix(r["ink"], deep, .3)
    for k in ("wait", "err", "run", "done", "idle"):
        while contrast(r["sub"], r[k]) < 4.8: r[k] = mix(r[k], deep, .1)
    r["num"] = mix(w["num"], w["sub"], .3)
    grey = {"wait": .1, "err": .25, "run": .3, "done": .45, "idle": .8}
    r["mark"] = []
    for k, t in grey.items():
        m = mix(w[k], r["sub"], t)
        while contrast(m, r[k]) < 4.5: m = mix(m, "FFFFFF", .1)
        r["mark"].append(m)
        assert contrast(r["ink"], r[k]) >= 4.5 and contrast(r["sub"], r[k]) >= 4.5, k
    return r

def check(ok, reason):
    if not ok: sys.exit(f"looks.py: {reason}")

# Reads the figures of a file into known, and returns the lines before the first one.
def figures(path, known):
    try: text = open(path, encoding="utf-8-sig").read()   # with or without a byte order mark
    except (OSError, ValueError) as e: sys.exit(f"looks.py: {path}: {e}")
    start, *blocks = text.split("@")
    for block in blocks:
        head, *rows = block.split("\n")
        name, *colors = head.split("|")
        check(re.fullmatch("[A-Za-z0-9]+", name), f"a name of a figure has only plain letters and digits: {name!r}")
        check(not any(r.strip() for r in rows[16:]), f"{name}: more than 16 rows")
        rows = [r.ljust(16) for r in rows][:16]
        rows += [" " * 16] * (16 - len(rows))
        check(all(re.fullmatch("[ ABCok]{16}", r) for r in rows), f"{name}: a row is too long or has another character than A B C o k")
        check(len(colors) == 5 and all(re.fullmatch("[0-9A-Fa-f]{6}", c) for c in colors[1:]), f"{name}: needs a family and four colors like D0A050")
        check(name not in known, f"{name}: this figure is there twice")
        known[name] = (colors[1:], rows)
    return start

def extra_sets(path, known):
    out = []
    for line in figures(path, known).split("\n"):
        if not line.strip() or line.startswith("#"): continue
        check(line.startswith("=") and line.count("|") == 4, f"not a set: {line}")
        number, name, *parts = line[1:].split("|")
        check(re.fullmatch("[0-9]{3}", number) and 100 <= int(number) <= 255, f"the identifier has to be 100 to 255: {number}")
        check(int(number) not in [s[0] for s in out], f"the identifier {number} is there twice")
        check(name.strip() and re.fullmatch(r"[ -\[\]-~\u00a1-\u00ff]+", name), f"this name is empty, has a \\ or something the fonts cannot draw: {name!r}")   # see fonts.py
        for t in parts: check(t in known, f"there is no figure {t}")
        out.append((int(number), name, *parts))
    check(out, f"no set in {path}")
    return out

def world(text):
    return dict(zip(FIELDS, text.split()))

if __name__ == "__main__":
    check(len(sys.argv) in (1, 3) and sys.argv[1:2] in ([], ["--extra"]), "Usage: python3 looks.py [--extra file]")
    f = {}
    figures(os.path.join(HERE, "figuren.txt"), f)
    extra = extra_sets(sys.argv[2], f) if len(sys.argv) > 1 else []
    c = ["// Generated by looks/looks.py, do not edit by hand.", "#pragma once", "#include <stddef.h>", "#include <stdint.h>", "",
         "typedef struct { uint32_t a, b, c, eye; const char *px[16]; } figure_t;",
         "typedef struct { uint8_t id; const char *name; figure_t fig[3]; } figure_set_t;   // Name only for extra sets, figures for Claude, Codex, others",
         "typedef struct { uint32_t bg, tab, on, line, ink, sub, status[5], night, num, mark[5]; } world_t;   // mark: edge and status word, only in the calm tone", "",
         f"#define SET_N {len(SETS + extra)}", f"#define WORLD_N {len(WORLDS)}", "", "static const figure_set_t SETS[SET_N] = {"]
    for number, name, *parts in SETS + extra:
        c.append(f"    {{{number}, {json.dumps(name, ensure_ascii=False) if number >= 100 else 'NULL'}, {{   // {name}")
        for t in parts:
            colors, rows = f[t]
            c.append("        {" + ", ".join("0x" + x for x in colors) + ", {   // " + t)
            c += [f'            "{r}",' for r in rows]
            c.append("        }},")
        c.append("    }},")
    c += ["};", "", "// [0] bold, [1] calm", "static const world_t WORLDS[2][WORLD_N] = {"]
    for tone in (lambda w: w, calm):
        c.append("    {")
        for name, text in WORLDS:
            w = tone(world(text))
            h = lambda *keys: ", ".join("0x" + w[k] for k in keys)
            mark = ", ".join("0x" + m for m in w.get("mark", ["000000"] * 5))
            c.append(f'        {{{h("bg", "tab", "on", "line", "ink", "sub")}, {{{h("wait", "err", "run", "done", "idle")}}}, {h("night", "num")}, {{{mark}}}}},   // {name}')
        c.append("    },")
    c += ["};", ""]
    out = "\n".join(c).encode("utf8")
    if extra: sys.stdout.buffer.write(out)
    else: open(os.path.join(HERE, "../main/looks.h"), "wb").write(out)
