// Reads and writes PNG files, without packages. A picture is { width, height, rgb }.
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");

// raw: pixels of the display, 16 bits each
export function fromRgb565(raw, width, height) {
  if (raw.length !== width * height * 2) throw new Error(`${raw.length} bytes are not ${width} x ${height} pixels`);
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const v = raw.readUInt16LE(i * 2);
    rgb[i * 3] = Math.round(((v >> 11) * 255) / 31);
    rgb[i * 3 + 1] = Math.round((((v >> 5) & 63) * 255) / 63);
    rgb[i * 3 + 2] = Math.round(((v & 31) * 255) / 31);
  }
  return { width, height, rgb };
}

// Puts a picture on another one, enlarged by a whole number.
export function place(on, picture, left, top, zoom = 1) {
  for (let y = 0; y < picture.height * zoom; y++) for (let x = 0; x < picture.width * zoom; x++) {
    const from = (Math.floor(y / zoom) * picture.width + Math.floor(x / zoom)) * 3;
    picture.rgb.copy(on.rgb, ((top + y) * on.width + left + x) * 3, from, from + 3);
  }
  return on;
}

// Writes only the chunks a picture needs: no text, no time, no EXIF.
export function encode({ width, height, rgb }) {
  const size = width * 3 + 1, rows = Buffer.alloc(height * size);
  for (let y = 0; y < height; y++) rgb.copy(rows, y * size + 1, y * width * 3, (y + 1) * width * 3);
  const number = (n) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(n);
    return bytes;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([number(data.length), body, number(crc32(body))]);
  };
  const head = Buffer.concat([number(width), number(height), Buffer.from([8, 2, 0, 0, 0])]); // 8 bits each for red, green, blue
  return Buffer.concat([SIGNATURE, chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

export function chunksOf(png) {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG file");
  const chunks = [];
  for (let at = 8, length; at < png.length; at += 12 + length) {
    length = png.readUInt32BE(at);
    chunks.push({ type: png.toString("latin1", at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
  }
  return chunks;
}

// Reads only what encode() writes.
export function decode(png) {
  const chunks = chunksOf(png), head = chunks[0].data, width = head.readUInt32BE(0), height = head.readUInt32BE(4);
  const rows = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data))), size = width * 3 + 1;
  if (head[8] !== 8 || head[9] !== 2 || rows.length !== size * height) throw new Error("not a PNG file from encode()");
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    if (rows[y * size]) throw new Error("not a PNG file from encode()");
    rows.copy(rgb, y * width * 3, y * size + 1, (y + 1) * size);
  }
  return { width, height, rgb };
}
