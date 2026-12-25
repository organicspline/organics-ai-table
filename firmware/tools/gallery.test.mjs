// Checks the pictures of the documentation: all there, nothing hidden in them, and the same as gallery.mjs makes now.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { BEATS, DOCS, figureSets, figuresPage, render } from "./gallery.mjs";
import { noUi } from "./host.mjs";
import { chunksOf, decode, encode } from "./picture.mjs";

const AGAIN = "run node firmware/tools/gallery.mjs", images = join(DOCS, "images"), project = join(DOCS, "..");
const read = (name) => readFileSync(join(images, name));
const files = existsSync(images) ? readdirSync(images).sort() : [];
const SCREENS = ["title", "list", "approval", "locked", "question", "subs", "filter", "look", "sleep", "lock", "layout-large", "theme-monsters", "theme-treats", "theme-space", "theme-sea", "figures", "colors", "fonts", "social"];
const WANTED = [...SCREENS, ...figureSets().map((s) => `figures-${s.id}`)].map((name) => `${name}.png`).concat("figures.gif").sort();

// The names of all blocks in a GIF. Comments, plain text and foreign extensions would show up here.
function blocksOf(gif) {
  assert.match(gif.toString("latin1", 0, 6), /^GIF8[79]a$/);
  const blocks = [], table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let at = 13 + table(gif[10]);
  const skip = () => {
    while (gif[at]) at += gif[at] + 1;
    at++;
  };
  while (gif[at] !== 0x3b) {
    if (gif[at] === 0x2c) {
      blocks.push("image");
      at += 10 + table(gif[at + 9]) + 1;
    } else {
      assert.equal(gif[at], 0x21, `unknown block at ${at}`);
      blocks.push({ 0xf9: "control", 0xff: gif.toString("latin1", at + 3, at + 14) }[gif[at + 1]] ?? `extension ${gif[at + 1]}`);
      at += 2;
    }
    skip();
  }
  assert.equal(at, gif.length - 1, "something follows the end");
  return blocks;
}

test("every picture is there, and every picture named in a document exists", () => {
  assert.deepEqual(files, WANTED, AGAIN);
  const documents = [project, DOCS].flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith(".md")).map((name) => join(dir, name)));
  let seen = 0;
  for (const path of documents) for (const [, link] of readFileSync(path, "utf8").matchAll(/(?:\]\(|src(?:set)?=")([^)"\s]+\.(?:png|gif))/g)) {
    if (/^https?:/.test(link)) continue;
    assert.ok(existsSync(join(dirname(path), link)), `${basename(path)}: ${link}`);
    seen++;
  }
  assert.ok(seen >= figureSets().length + 1);
});
test("the pictures carry no texts, times or EXIF data, and are small", () => {
  for (const name of files.filter((f) => f.endsWith(".png"))) {
    const png = read(name), chunks = chunksOf(png);
    assert.deepEqual(chunks.map((c) => c.type), ["IHDR", "IDAT", "IEND"], name);
    assert.equal(png.length, chunks.reduce((sum, c) => sum + c.data.length + 12, 8), `${name}: something follows the end`);
  }
  const blocks = blocksOf(read("figures.gif"));
  assert.deepEqual([...new Set(blocks)].sort(), ["NETSCAPE2.0", "control", "image"]);
  assert.equal(blocks.filter((b) => b === "image").length, BEATS);
  assert.ok(files.reduce((sum, name) => sum + read(name).length, 0) < 10_000_000);
  // GitHub takes at most 1 MB for the picture of shared links
  const { width, height } = decode(read("social.png"));
  assert.deepEqual([width, height, read("social.png").length < 1_000_000], [1280, 640, true]);
});
test("docs/figures.md belongs to the current figures and names all of them", () => {
  const page = readFileSync(join(DOCS, "figures.md"), "utf8");
  assert.equal(page, figuresPage(), AGAIN);
  const names = [...readFileSync(new URL("../looks/figuren.txt", import.meta.url), "utf8").matchAll(/^@(\w+)\|/gm)].map((m) => m[1]);
  assert.deepEqual(figureSets().flatMap((s) => s.figures).sort(), names.sort());
  for (const name of names) assert.match(page, new RegExp(`\\b${name}\\b`));
});
test("a picture survives writing and reading", () => {
  const picture = { width: 3, height: 2, rgb: Buffer.from(Array.from({ length: 18 }, (_, i) => i * 14)) };
  assert.deepEqual(decode(encode(picture)), picture);
});

// Another compiler may round the edge of a letter differently, so small differences are fine.
function same(name, one, other) {
  assert.equal(one.length, other.length, `${name}: another size, ${AGAIN}`);
  for (let i = 0; i < one.length; i++) if (Math.abs(one[i] - other[i]) > 40) assert.fail(`${name} is out of date, ${AGAIN}`);
}
test("the pictures show the current interface and figures", { skip: noUi }, async (t) => {
  const { pictures, frames } = await render();
  assert.deepEqual(Object.keys(pictures).map((name) => `${name}.png`).sort(), WANTED.filter((name) => name.endsWith(".png")));
  for (const [name, picture] of Object.entries(pictures)) same(`${name}.png`, decode(read(`${name}.png`)).rgb, picture.rgb);
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) return t.diagnostic("no ffmpeg here, the GIF is not compared");
  const { status, stdout } = spawnSync("ffmpeg", ["-v", "error", "-i", join(images, "figures.gif"), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 });
  assert.equal(status, 0);
  same("figures.gif", stdout, Buffer.concat(frames.map((f) => f.rgb)));
});
