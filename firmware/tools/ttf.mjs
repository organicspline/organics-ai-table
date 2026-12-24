// Reads from a font file its names, which characters it has and how wide they are. Enough for the small fonts in main/fonts.
import { readFileSync } from "node:fs";

export function readFont(url) {
  const file = readFileSync(url);
  const table = (name) => {
    for (let i = 0; i < file.readUInt16BE(4); i++) if (file.toString("latin1", 12 + i * 16, 16 + i * 16) === name) return file.subarray(file.readUInt32BE(20 + i * 16));
    throw new Error(`No table ${name} in ${url}`);
  };
  const cmap = table("cmap"), hhea = table("hhea"), hmtx = table("hmtx"), em = table("head").readUInt16BE(18);
  const wide = hhea.readUInt16BE(34), glyphs = new Map();
  let map;
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const at = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
    if (at.readUInt16BE(0) === 4) map = at;
  }
  if (!map) throw new Error(`No character map of format 4 in ${url}`);
  const n = map.readUInt16BE(6); // twice the number of segments
  for (let s = 0; s < n; s += 2) {
    const last = map.readUInt16BE(14 + s), first = map.readUInt16BE(16 + n + s), delta = map.readUInt16BE(16 + 2 * n + s), place = 16 + 3 * n + s, offset = map.readUInt16BE(place);
    for (let c = first; c <= last && c < 0xffff; c++) {
      const found = offset ? map.readUInt16BE(place + offset + (c - first) * 2) : c;
      const glyph = found && (found + delta) & 0xffff;
      if (glyph) glyphs.set(c, glyph);
    }
  }
  const name = table("name"), text = (at) => name.subarray(name.readUInt16BE(4) + name.readUInt16BE(at + 10)).subarray(0, name.readUInt16BE(at + 8));
  const names = Array.from({ length: name.readUInt16BE(2) }, (_, i) => 6 + i * 12).map((at) => ({
    id: name.readUInt16BE(at + 6),
    text: name.readUInt16BE(at) === 1 ? text(at).toString("latin1") : Buffer.from(text(at)).swap16().toString("utf16le"), // 1 is the old Mac platform
  }));
  const units = (c) => hmtx.readUInt16BE(Math.min(glyphs.get(c.codePointAt(0)) ?? 0, wide - 1) * 4);
  return {
    names,
    has: (c) => glyphs.has(c.codePointAt(0)),
    // Both like lv_tiny_ttf: every character is rounded on its own.
    width: (text, size) => [...text].reduce((sum, c) => sum + Math.floor((units(c) * size) / em + 0.5), 0),
    lineHeight: (size) => Math.floor(((hhea.readInt16BE(4) - hhea.readInt16BE(6) + hhea.readInt16BE(8)) * size) / em),
  };
}
