// The display here is 16 MB of memory in this program, and esptool a stand-in that reads and writes it. No port, no network.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, test } from "node:test";
import { ConfigError } from "./config.mjs";
import { createFlashProbe, ESPTOOL, readImage, runFlash } from "./flash.mjs";
import { createI18n } from "./i18n.mjs";
import { main } from "./table.mjs";

const A = "AA:BB:CC:DD:EE:01", B = "AA:BB:CC:DD:EE:02", FLASH = 16 * 1024 * 1024;
const root = mkdtempSync(join(tmpdir(), "flash-test-"));
after(() => rmSync(root, { recursive: true }));
const sha = (data) => createHash("sha256").update(data).digest("hex");
const files = (dir) => (existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir).sort() : []);

// A small program with one segment and its checksum, as esptool makes it.
function chipProgram(content, chip = 9, hashed = 1) {
  const head = Buffer.alloc(32);
  head.set([0xe9, 1]);
  head.writeUInt16LE(chip, 12);
  head[23] = hashed;
  head.writeUInt32LE(content.length, 28);
  const body = Buffer.concat([head, content]), padded = Buffer.concat([body, Buffer.alloc(16 - (body.length % 16))]);
  return Buffer.concat([padded, createHash("sha256").update(padded).digest()]);
}
function firmware({ chip = 9, name = "organics_table", nvs = 0x6000, content = 5000, hashed } = {}) {
  const description = Buffer.alloc(content, 7), table = Buffer.alloc(96, 0);
  description.fill(0, 0, 256);
  description.writeUInt32LE(0xabcd5432, 0);
  description.write("1.2.3", 16);
  description.write(name, 48);
  for (const [i, [type, sub, offset, size]] of [[1, 2, 0x9000, nvs], [1, 1, 0xf000, 0x1000], [0, 0, 0x10000, 0x600000]].entries()) {
    table.set([0xaa, 0x50, type, sub], 32 * i);
    table.writeUInt32LE(offset, 32 * i + 4);
    table.writeUInt32LE(size, 32 * i + 8);
  }
  const image = Buffer.concat([Buffer.alloc(0x10000, 0xff), chipProgram(description, chip, hashed)]);
  chipProgram(Buffer.alloc(3000, 3)).copy(image, 0);
  table.copy(image, 0x8000);
  return image;
}
const IMAGE = firmware(), TOOL = Buffer.from("this is esptool"), archiveDir = mkdtempSync(join(root, "archive-"));
mkdirSync(join(archiveDir, "esptool-x"));
writeFileSync(join(archiveDir, "esptool-x/esptool"), TOOL);
writeFileSync(join(archiveDir, "esptool-x/another"), "another program");
execFileSync("tar", ["-czf", "tool.tar.gz", "esptool-x"], { cwd: archiveDir });
const ARCHIVE = readFileSync(join(archiveDir, "tool.tar.gz"));

// change: replaces parts of the probe. on(command, call): called before esptool does it. What it returns replaces the result.
async function flash({ change = {}, on = () => {}, answers = ["yes"], onAsk = () => {}, info = {}, busy = async () => false, interactive = true, config = { serial: null }, boards = [A], home = mkdtempSync(join(root, "mac-")), image, imageData = IMAGE, restore, memory = Buffer.alloc(FLASH, 0x55), stop = new AbortController() } = {}) {
  const said = [], calls = [], asked = [], loaded = [], synced = [], folder = join(home, "Organics AI Table");
  if (image === undefined && !restore) writeFileSync(image = join(home, "image.bin"), imageData);
  const chip = { chip: "ESP32-S3", mac: A.toLowerCase(), size: "16MB", ...info };
  const probe = {
    ...createFlashProbe(), platform: "darwin", folder, home,
    tool: { url: "https://example.com/tool.tar.gz", sha256: sha(ARCHIVE), member: "esptool-x/esptool", program: sha(TOOL) },
    loadConfig: () => config, release: () => ({ version: null, url: null, sha256: null, protocol: 5 }),
    boards: () => boards.map((serial, i) => ({ serial, port: `/dev/cu.usbmodem${i}` })),
    now: () => new Date("2026-12-24T17:45:00Z"), wait: async () => {}, sync: (path) => synced.push([basename(path), calls.length]), portUsed: async () => false,
    download: async (url) => (loaded.push(url), ARCHIVE),
    async run(program, args, options) {
      const name = args.find((arg) => /^[a-z]+-(flash|id)$/.test(arg)), rest = args.slice(args.indexOf(name) + 1);
      calls.push({ name, args, options, program: readFileSync(program, "utf8") });
      const instead = await on(name, { rest, memory, stop, folder, calls });
      if (instead) return { out: "", ...instead };
      const pairs = Array.from({ length: rest.length / 2 }, (_, i) => [Number(rest[2 * i]), rest[2 * i + 1]]);
      if (name === "flash-id") return { code: 0, out: `esptool v5.7.0\nConnected to ${chip.chip} on x:\nChip type:          ${chip.chip} (QFN56) (revision v0.2)\nMAC:                ${chip.mac}\n\nFlash Memory Information:\n=====\nDetected flash size: ${chip.size}\n`.split("\n").filter((line) => !chip.without || !line.startsWith(chip.without)).join("\n") };
      if (name === "read-flash") return writeFileSync(rest[2], memory.subarray(Number(rest[0]), Number(rest[0]) + Number(rest[1]))), { code: 0, out: "" };
      if (name === "write-flash") for (const [at, file] of pairs) readFileSync(file).copy(memory, at);
      if (name === "verify-flash") return { code: pairs.every(([at, file]) => { const data = readFileSync(file); return memory.subarray(at, at + data.length).equals(data); }) ? 0 : 2, out: "" };
      return { code: 0, out: "" };
    },
    ...change,
  };
  const code = await runFlash({
    probe, i18n: createI18n("en-US"), say: (text) => said.push(text), interactive, busy, signal: stop.signal, image: image || undefined, restore,
    ask: async (question) => (asked.push(question), onAsk(stop), answers.length ? answers.shift() : null),
  });
  const backups = join(folder, "backup");
  return { code, out: said.join("\n"), said, calls, names: calls.map((call) => call.name), asked, loaded, synced, folder, home, memory, backups, backup: files(backups).filter((name) => name.endsWith(".bin")).map((name) => join(backups, name))[0] };
}
const STEPS = ["flash-id", "read-flash", "verify-flash", "write-flash", "verify-flash", "flash-id"];
const untouched = (found) => {
  assert.equal(found.code, 1, found.out);
  assert.ok(!found.names.includes("write-flash"), "it wrote");
  assert.ok(found.memory.every((byte) => byte === 0x55), "the display changed");
};

test("it backs up, asks, writes, compares and restarts, in this order", async () => {
  const found = await flash();
  assert.equal(found.code, 0, found.out);
  assert.deepEqual(found.names, STEPS);
  assert.deepEqual(found.calls.map(({ args }) => args[args.indexOf("--after") + 1]), ["no-reset", "no-reset", "no-reset", "no-reset", "no-reset", "hard-reset"]);
  for (const { name, args } of found.calls) {
    assert.deepEqual(args.slice(0, 2), ["--port", "/dev/cu.usbmodem0"]);
    if (name !== "flash-id") assert.equal(args[args.indexOf("--chip") + 1], "esp32s3", name);
  }
  assert.match(found.out, /Done[^]*stays dark, press RESET/);
  assert.ok(found.memory.subarray(0, 0x9000).equals(IMAGE.subarray(0, 0x9000)));
  assert.ok(found.memory.subarray(0x10000, IMAGE.length).equals(IMAGE.subarray(0x10000)));
  assert.equal(found.asked.length, 1);
  assert.ok(found.out.includes(A) && found.out.includes(sha(IMAGE)) && found.out.includes(found.backup) && found.out.includes("1.2.3"));
  assert.match(found.out, /--restore '.*\.bin'/);
});
test("the settings of the display and everything behind the firmware stay, nothing is erased", async () => {
  const { memory, calls } = await flash();
  assert.ok(memory.subarray(0x9000, 0x10000).every((byte) => byte === 0x55));
  assert.ok(memory.subarray(IMAGE.length).every((byte) => byte === 0x55));
  for (const { args } of calls) assert.ok(!args.some((arg) => /erase|force|^-e$/.test(arg)), args.join(" "));
});
test("the backup is complete, private and names display, date and checksum", async () => {
  const { backup, backups } = await flash(), note = JSON.parse(readFileSync(backup.replace(/bin$/, "json"), "utf8")), data = readFileSync(backup);
  assert.equal(basename(backup), "2026-12-24T17-45-00-AABBCCDDEE01.bin");
  assert.deepEqual(note, { date: "2026-12-24T17:45:00.000Z", serial: A, size: FLASH, sha256: sha(data) });
  assert.ok(data.length === FLASH && data.every((byte) => byte === 0x55));
  assert.equal(files(backups).length, 2);
  for (const name of files(backups)) assert.equal(statSync(join(backups, name)).mode & 0o777, 0o600);
  assert.equal(statSync(backups).mode & 0o777, 0o700);
});
test("the backup is on the disk before the writing begins", async () => {
  const { synced, backup, names } = await flash(), at = names.indexOf("write-flash");
  assert.ok(synced.some(([name, calls]) => name === `${basename(backup)}.part` && calls <= at), JSON.stringify(synced));
  assert.deepEqual(synced.filter(([name]) => name === "backup"), [["backup", at], ["backup", at]], "the folder with its new names: backup, then marker");
  assert.doesNotThrow(() => createFlashProbe().sync(backup));
  assert.doesNotThrow(() => createFlashProbe().sync(dirname(backup)));
});

test("without a complete backup nothing is written", async () => {
  const cases = {
    "read fails": (name) => name === "read-flash" && { code: 2 },
    "read fails at the end": (name, { rest }) => name === "read-flash" && (writeFileSync(rest[2], Buffer.alloc(FLASH, 0x55)), { code: 2 }),
    "too short": (name, { rest }) => name === "read-flash" && (writeFileSync(rest[2], Buffer.alloc(FLASH - 1, 0x55)), { code: 0 }),
    "nothing there": (name) => name === "read-flash" && { code: 0 },
    "differs from the display": (name, { rest }) => name === "read-flash" && (writeFileSync(rest[2], Buffer.alloc(FLASH, 0x56)), { code: 0 }),
    "tool cannot start": (name) => { if (name === "read-flash") throw Object.assign(new Error("private"), { code: "EACCES" }); },
  };
  for (const [name, on] of Object.entries(cases)) {
    const found = await flash({ on });
    untouched(found);
    assert.deepEqual([found.asked, files(found.backups)], [[], []], name);
    assert.match(found.out, /backup is not complete[^]*disk space[^]*cable[^]*RESET/, name);
    assert.equal(found.names.at(-1), "flash-id", "it restarts the display");
    assert.ok(found.calls.at(-1).args.includes("hard-reset"));
  }
  const home = mkdtempSync(join(root, "mac-"));
  mkdirSync(join(home, "Organics AI Table"));
  writeFileSync(join(home, "Organics AI Table/backup"), "in the way");
  untouched(await flash({ home }));
});
test("only a yes at a terminal writes", async () => {
  for (const answer of ["", "y", "YES", "no", null]) {
    const found = await flash({ answers: [answer] });
    untouched(found);
    assert.match(found.out, /nothing was written/);
    assert.ok(found.calls.at(-1).args.includes("hard-reset"));
    assert.ok(found.backup);
  }
  const late = await flash({ onAsk: (stop) => stop.abort() });
  untouched(late);
  assert.match(late.out, /nothing was written/);
  const piped = await flash({ interactive: false });
  untouched(piped);
  assert.deepEqual([piped.calls, piped.asked, piped.loaded, files(piped.folder)], [[], [], [], []]);
  assert.match(piped.out, /person at a terminal/);
});

test("a wrong checksum stops before anything is unpacked or started", async () => {
  let unpacked = 0;
  const wrong = await flash({ change: { download: async () => Buffer.concat([ARCHIVE, Buffer.from("x")]), unpack: () => unpacked++ } });
  untouched(wrong);
  assert.deepEqual([unpacked, wrong.calls, files(join(wrong.folder, "tools"))], [0, [], []]);
  assert.match(wrong.out, /checksum/);
  const other = await flash({ change: { unpack: async () => Buffer.from("something else") } });
  untouched(other);
  assert.deepEqual([other.calls, files(join(other.folder, "tools"))], [[], []]);
  const offline = await flash({ change: { download: async () => { throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }); } } });
  untouched(offline);
  assert.match(offline.out, /ENOTFOUND/);
});
test("esptool is loaded once and checked before every start", async () => {
  const first = await flash(), tool = join(first.folder, "tools", files(join(first.folder, "tools"))[0]);
  assert.equal(first.loaded.length, 1);
  assert.equal(statSync(tool).mode & 0o777, 0o700);
  assert.equal((await flash({ home: first.home, change: { now: () => new Date("2026-12-25T00:00:00Z") } })).loaded.length, 0);
  // Changed between two starts: the backup is done, the writing never begins
  const between = await flash({ on: (name, { folder }) => { if (name === "verify-flash") appendFileSync(join(folder, "tools", files(join(folder, "tools"))[0]), "x"); } });
  assert.ok(between.memory.every((byte) => byte === 0x55));
  assert.deepEqual(between.names, ["flash-id", "read-flash", "verify-flash"]);
  appendFileSync(tool, "x");
  const changed = await flash({ home: first.home });
  untouched(changed);
  assert.deepEqual(changed.calls, []);
  assert.ok(changed.out.includes(tool));
});
test("esptool gets an empty home and nothing of the user's variables", async () => {
  process.env.ESPTOOL_BEFORE = "no-reset";
  try {
    const home = mkdtempSync(join(root, "run-")), { code, out } = await createFlashProbe().run("/usr/bin/env", [], { home, capture: true });
    assert.equal(code, 0);
    assert.ok(out.includes(`HOME=${home}\n`));
    assert.doesNotMatch(out, /ESPTOOL/);
    assert.equal((await createFlashProbe().run("/bin/sh", ["-c", "exit 3"], { home, capture: true })).code, 3);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 50);
    assert.notEqual((await createFlashProbe().run("/bin/sleep", ["20"], { home, capture: true, signal: stop.signal })).code, 0);
  } finally {
    delete process.env.ESPTOOL_BEFORE;
  }
});

test("the port check sees who has a file open and never calls a failure free", async () => {
  const path = join(root, "port"), { portUsed } = createFlashProbe();
  writeFileSync(path, "");
  assert.equal(await portUsed(path), false);
  const open = openSync(path, "r");
  assert.equal(await portUsed(path), true);
  closeSync(open);
  await assert.rejects(portUsed(join(root, "no-such-port")));
  await assert.rejects(createFlashProbe({ lsof: "/nowhere/lsof" }).portUsed(path));
  // Its warnings, for example about a network drive, are no failure. -w turns them off.
  const lsof = join(root, "lsof");
  writeFileSync(lsof, '#!/bin/sh\n[ "$1" = -w ] || echo "lsof: WARNING: cannot stat a drive" >&2\nexit 1\n', { mode: 0o755 });
  assert.equal(await createFlashProbe({ lsof }).portUsed(path), false);
});
test("a download stops at its limit", async () => {
  const { download } = createFlashProbe(), url = `data:application/octet-stream;base64,${Buffer.alloc(1000, 1).toString("base64")}`;
  assert.equal((await download(url, 1000)).length, 1000);
  await assert.rejects(download(url, 999), { code: "EFBIG" });
});

test("another chip, another serial number and another flash size stop it", async () => {
  for (const [info, reason] of [[{ chip: "ESP32-C3" }, /ESP32-C3/], [{ mac: B.toLowerCase() }, new RegExp(B)], [{ size: "8MB" }, /8MB/], [{ size: "Unknown" }, /Unknown/], [{ mac: "?" }, /esptool says/], [{ without: "Chip type" }, /esptool says/], [{ without: "MAC" }, /esptool says/], [{ without: "Detected" }, /esptool says/]]) {
    const found = await flash({ info });
    untouched(found);
    assert.deepEqual([found.asked, files(found.backups)], [[], []]);
    assert.match(found.out, reason);
  }
  const silent = await flash({ on: () => ({ code: 2, out: "A fatal error occurred: No serial data received." }) });
  untouched(silent);
  assert.match(silent.out, /No serial data received[^]*BOOT[^]*RESET/);
  const half = await flash({ on: () => ({ code: 2, out: `Chip type:          ESP32-S3\nMAC:                ${A.toLowerCase()}\nDetected flash size: 16MB\n` }) });
  untouched(half);
  assert.match(half.out, /esptool says/);
});
test("the display comes from the settings, or it is the only one, or somebody chooses", async () => {
  const port = (found) => found.calls[0]?.args[1];
  const known = await flash({ config: { serial: B }, boards: [A, B], info: { mac: B.toLowerCase() } });
  assert.deepEqual([known.code, port(known)], [0, "/dev/cu.usbmodem1"]);
  const chosen = await flash({ boards: [B, A], answers: ["", "3", "0", "2", "yes"] });
  assert.deepEqual([chosen.code, port(chosen)], [0, "/dev/cu.usbmodem1"]);
  const missing = () => { throw new ConfigError("file_missing", { path: "x", command: "y" }, { code: "missing" }); };
  assert.equal((await flash({ change: { loadConfig: missing } })).code, 0);
  for (const options of [{ boards: [] }, { config: { serial: B } }, { boards: [A, B], answers: [null] }, { change: { loadConfig: () => { throw new ConfigError("version", {}, { code: "invalid", key: "version" }); } } }]) {
    const found = await flash(options);
    untouched(found);
    assert.deepEqual(found.calls, []);
  }
  assert.match((await flash({ boards: [] })).out, /only charge[^]*BOOT/);
});
test("a display in use is left alone, also when the app starts in the meantime", async () => {
  for (const options of [{ busy: async () => true }, { change: { portUsed: async (port) => port === "/dev/cu.usbmodem0" } }]) {
    const found = await flash(options);
    untouched(found);
    assert.deepEqual(found.calls, []);
    assert.match(found.out, /Quit the app "AI Table"/);
  }
  // Somebody else has the port now, so it gets no reset either.
  let asked = 0;
  const later = await flash({ busy: async () => asked++ > 0 });
  untouched(later);
  assert.equal(asked, 2);
  assert.deepEqual(later.names, ["flash-id", "read-flash", "verify-flash"]);
  assert.match(later.out, /Quit the app "AI Table"[^]*nothing was written[^]*RESET/);
  const other = await flash({ busy: async () => "flash" });
  untouched(other);
  assert.match(other.out, /being flashed right now/);
  assert.doesNotMatch(other.out, /Ctrl\+C/);
});

test("interrupted while writing it says that nothing is broken and how to go on", async () => {
  const cases = {
    "cable out": (name) => name === "write-flash" && { code: 2 },
    "not the same afterwards": (name) => name === "write-flash" && { code: 0 },
    "Ctrl+C": (name, { stop }) => name === "write-flash" && (stop.abort(), { code: null }),
    "cannot start": (name) => { if (name === "write-flash") throw new Error("x"); },
  };
  for (const [name, on] of Object.entries(cases)) {
    const found = await flash({ on });
    assert.equal(found.code, 1, name);
    assert.match(found.out, /not broken[^]*--image [^]*--restore '[^]*BOOT[^]*RESET/, name);
    assert.doesNotMatch(found.out, /nothing was written|Done/, name);
    assert.equal(found.names.filter((step) => step === "verify-flash").length, name.startsWith("not the same") ? 2 : 1, name);
    assert.ok(found.backup);
  }
});
test("written but not compared is not called incomplete", async () => {
  const cases = {
    "Ctrl+C while it compares": (name, { stop, calls }) => name === "verify-flash" && calls.length > 3 && (stop.abort(), { code: null }),
    "Ctrl+C when the writing was just done": (name, { stop }) => { if (name === "write-flash") stop.abort(); },
  };
  for (const [name, on] of Object.entries(cases)) {
    const found = await flash({ on });
    assert.equal(found.code, 1, name);
    assert.match(found.out, /[Ww]ritten[^]*not compared[^]*--image [^]*--restore '/, name);
    assert.doesNotMatch(found.out, /incomplete|nothing was written|Done/, name);
    assert.ok(found.calls.at(-1).args.includes("hard-reset"), name);
    assert.equal(files(found.backups).length, 3, "the next run still knows");
  }
});
test("a restart that fails after a good comparison spoils nothing", async () => {
  const found = await flash({ on: (name, { calls }) => name === "flash-id" && calls.length > 1 && { code: 2 } });
  assert.equal(found.code, 0, found.out);
  assert.match(found.out, /Done/);
  assert.equal(files(found.backups).length, 2);
});
test("Ctrl+C while it waits for the display starts no further step", async () => {
  const before = ["flash-id", "read-flash", "verify-flash", "write-flash"];
  for (const [i, step] of before.entries()) {
    // The display is away exactly when the step looks for it. Ctrl+C comes while it waits, then the display is back.
    const stop = new AbortController();
    let done = 0, looks = 0, checked = 0;
    const found = await flash({
      stop, on: (name, { calls }) => { done = calls.length; looks = 0; },
      change: {
        portUsed: async () => { checked++; looks = 0; return false; },
        boards: () => (!stop.signal.aborted && done === i && checked === (i === 3 ? 2 : 1) && looks++ === 0 ? [] : [{ serial: A, port: "/dev/cu.usbmodem0" }]),
        wait: async () => stop.abort(),
      },
    });
    assert.ok(stop.signal.aborted, step);
    untouched(found);
    assert.deepEqual(found.names, [...before.slice(0, i), "flash-id"], step);
    assert.ok(found.calls.at(-1).args.includes("hard-reset"));
    assert.match(found.out, /nothing was written/, step);
    assert.ok(!files(found.backups).some((name) => name.startsWith("unfinished")), step);
  }
});

const later = (day) => ({ now: () => new Date(`2026-12-${day}T00:00:00Z`) });
const cut = (name, { memory }) => { if (name === "write-flash") { memory.fill(0x11, 0, 0x20000); return { code: 2 }; } };
const wayBack = (found) => /--restore '([^']+)'(?![^]*--restore)/.exec(found.out)?.[1];
const marker = (found) => files(found.backups).filter((name) => name.startsWith("unfinished"));
test("after an interrupted write the way back stays the backup from before it", async () => {
  const first = await flash({ on: cut }), again = { home: first.home, memory: first.memory };
  assert.equal(wayBack(first), first.backup);
  assert.deepEqual(marker(first), ["unfinished-AABBCCDDEE01.json"]);
  assert.equal(statSync(join(first.backups, marker(first)[0])).mode & 0o777, 0o600);
  const second = await flash({ ...again, on: cut, change: later(25) });
  assert.equal(wayBack(second), first.backup, "interrupted twice");
  // Stopped before the writing: nothing changes, and it still knows
  const no = await flash({ ...again, answers: ["no"], change: later(26) });
  assert.ok(no.out.includes(`not finished`) && no.out.includes(first.backup));
  assert.equal(marker(no).length, 1);
  const done = await flash({ ...again, change: later(27) });
  assert.equal(done.code, 0, done.out);
  assert.equal(wayBack(done), first.backup);
  assert.deepEqual(marker(done), []);
  assert.ok(readFileSync(first.backup).every((byte) => byte === 0x55));
  // From now on it counts from here again
  const next = await flash({ ...again, change: later(28) });
  assert.ok(basename(wayBack(next)).startsWith("2026-12-28"));
});
test("a successful restore after an interrupted write ends it, a cut one does not", async () => {
  const first = await flash({ on: cut }), again = { home: first.home, memory: first.memory, restore: first.backup };
  const half = await flash({ ...again, on: cut, change: later(25) });
  assert.deepEqual([wayBack(half), marker(half).length], [first.backup, 1]);
  const done = await flash({ ...again, change: later(26) });
  assert.equal(done.code, 0, done.out);
  assert.ok(done.memory.every((byte) => byte === 0x55));
  assert.deepEqual(marker(done), []);
  assert.equal(wayBack(done), undefined, "half a firmware is no way back");
});
test("when the marker or its backup is damaged it says so instead of naming a wrong backup", async () => {
  const cases = {
    "marker damaged": (first) => writeFileSync(join(first.backups, marker(first)[0]), "{"),
    "marker of another display": (first) => writeFileSync(join(first.backups, marker(first)[0]), JSON.stringify({ serial: B, backup: basename(first.backup) })),
    "marker points out of the folder": (first) => writeFileSync(join(first.backups, marker(first)[0]), JSON.stringify({ serial: A, backup: `../backup/${basename(first.backup)}` })),
    "backup missing": (first) => rmSync(first.backup),
    "backup changed": (first) => appendFileSync(first.backup, "x"),
  };
  for (const [name, damage] of Object.entries(cases)) {
    const first = await flash({ on: cut }), again = { home: first.home, memory: first.memory };
    damage(first);
    const half = await flash({ ...again, on: cut, change: later(25) });
    assert.match(half.out, /no longer clear which backup/, name);
    assert.ok(half.said.some((text) => /is backed up in:[^]*no longer clear which backup/.test(text)), `${name}: before the question`);
    assert.equal(marker(half).length, 1, name);
    assert.doesNotMatch(half.out, /put the backup back/, `${name}: no command for a doubtful backup`);
    const done = await flash({ ...again, change: later(26) });
    assert.equal(done.code, 0, name);
    assert.match(done.out, /no longer clear which backup/, name);
    assert.equal(wayBack(done), undefined, name);
    assert.deepEqual(marker(done), [], name);
  }
});
test("a backup from after an interrupted write says so before it is put back", async () => {
  const first = await flash({ on: cut }), again = { home: first.home, memory: first.memory }, second = await flash({ ...again, change: later(25) });
  const partial = join(second.backups, files(second.backups).find((name) => /^2026-12-25.*bin$/.test(name)));
  const no = await flash({ ...again, restore: partial, answers: ["no"], change: later(26) });
  assert.match(no.said.at(-2), /Careful: This backup was made after an interrupted write/);
  assert.doesNotMatch((await flash({ ...again, restore: first.backup, answers: ["no"], change: later(27) })).out, /Careful/);
});
test("two displays do not mix up their backups", async () => {
  const first = await flash({ on: cut }), other = { home: first.home, boards: [A, B], config: { serial: B }, info: { mac: B.toLowerCase() } };
  const second = await flash({ ...other, on: cut, change: later(25) });
  assert.ok(basename(wayBack(second)).endsWith("AABBCCDDEE02.bin"));
  assert.equal(marker(second).length, 2);
  const done = await flash({ ...other, change: later(26), memory: second.memory });
  assert.ok(basename(wayBack(done)).startsWith("2026-12-25"));
  assert.deepEqual(marker(done), ["unfinished-AABBCCDDEE01.json"]);
});
test("without the marker nothing is written", async () => {
  const home = mkdtempSync(join(root, "mac-"));
  const found = await flash({ home, onAsk: () => chmodSync(join(home, "Organics AI Table/backup"), 0o500) });
  chmodSync(found.backups, 0o700);
  untouched(found);
  assert.match(found.out, /EACCES/);
  assert.deepEqual(marker(found), []);
  assert.ok(found.calls.at(-1).args.includes("hard-reset"));
  // Half a marker does not stay either.
  let times = 0;
  const full = await flash({ change: { sync: (path) => { if (basename(path) === "backup" && ++times === 2) throw Object.assign(new Error(), { code: "ENOSPC" }); } } });
  untouched(full);
  assert.match(full.out, /ENOSPC/);
  assert.deepEqual(marker(full), []);
});

test("Ctrl+C before that writes nothing", async () => {
  for (const step of ["flash-id", "read-flash", "verify-flash"]) {
    const found = await flash({ on: (name, { stop }) => { if (name === step) stop.abort(); } });
    untouched(found);
    assert.deepEqual(found.asked, []);
    assert.deepEqual(found.names.slice(0, -1), ["flash-id", "read-flash", "verify-flash"].slice(0, found.names.length - 1));
    assert.equal(found.names.at(-2), step, "the next step still began");
    assert.match(found.out, /nothing was written/);
  }
});
test("a display that drops off right after the good comparison was still written", async () => {
  let gone = false;
  const found = await flash({ on: (name, { calls }) => { gone = calls.length === 5; }, change: { boards: () => (gone ? [] : [{ serial: A, port: "/dev/cu.usbmodem0" }]) } });
  assert.deepEqual([found.code, found.names], [0, STEPS.slice(0, -1)], found.out);
  assert.deepEqual(marker(found), []);
});
test("a display that does not come back is named, the writing was still fine", async () => {
  for (const missing of [() => [], () => { throw new Error("ioreg"); }]) {
    let gone = false;
    const found = await flash({ on: (name, { calls }) => { gone = name === "flash-id" && calls.length > 1; }, change: { boards: () => (gone ? missing() : [{ serial: A, port: "/dev/cu.usbmodem0" }]) } });
    assert.equal(found.code, 0);
    assert.match(found.out, /has not come back/);
  }
});

test("only a whole image of this firmware for this chip is written", async () => {
  assert.deepEqual(readImage(IMAGE).parts.map(([at, data]) => [at, data.length]), [[0, 0x9000], [0x10000, IMAGE.length - 0x10000]]);
  const changed = (at, value) => { const data = Buffer.from(IMAGE); data[at] = value; return data; };
  const cases = {
    empty: Buffer.alloc(0), text: Buffer.from("hello"), cut: IMAGE.subarray(0, -40), "other chip": firmware({ chip: 5 }), "other project": firmware({ name: "blink" }), "other partitions": firmware({ nvs: 0x5000 }),
    "no checksum of its own": firmware({ hashed: 0 }), "damaged app": changed(IMAGE.length - 100, 1), "damaged bootloader": changed(100, 1), "settings inside": changed(0x9100, 1), "too large": Buffer.concat([IMAGE, Buffer.alloc(6 * 1024 * 1024)]),
    "only the app": IMAGE.subarray(0x10000), "segment behind the end": changed(0x10000 + 1, 200), "huge segment": (() => { const data = Buffer.from(IMAGE); data.writeUInt32LE(0xfffffff0, 0x10000 + 28); return data; })(),
  };
  for (const [name, imageData] of Object.entries(cases)) {
    const found = await flash({ imageData });
    untouched(found);
    assert.deepEqual([found.calls, found.loaded], [[], []], name);
    assert.match(found.out, /not a complete firmware file/, name);
  }
  assert.match((await flash({ imageData: Buffer.alloc(FLASH) })).out, /--restore/);
  assert.match((await flash({ image: join(root, "missing.bin") })).out, /ENOENT/);
});

test("without a release it says so, and one that does not fit is refused", async () => {
  const none = await flash({ image: null });
  untouched(none);
  assert.deepEqual([none.loaded, none.calls], [[], []]);
  assert.match(none.out, /no finished firmware[^]*--image/);
  const good = { version: "2.0.0", url: "https://github.com/x/y/releases/download/v2/table.bin", sha256: sha(IMAGE), protocol: 5 };
  const download = async (url) => (url === good.url ? IMAGE : ARCHIVE);
  const release = (change) => flash({ image: null, change: { release: () => ({ ...good, ...change }), download } });
  // The right checksum, but another project
  const blink = firmware({ name: "blink" }), foreign = await flash({ image: null, change: { release: () => ({ ...good, sha256: sha(blink) }), download: async () => blink } });
  untouched(foreign);
  assert.deepEqual(foreign.calls, []);
  assert.match(foreign.out, /does not fit this version/);
  const done = await release({});
  assert.equal(done.code, 0, done.out);
  assert.ok(done.out.includes("2.0.0"));
  for (const change of [{ protocol: 4 }, { protocol: 6 }, { url: "http://github.com/x" }, { url: "https://example.com/x" }, { url: null }, { sha256: "x" }, { version: null }, { sha256: sha(ARCHIVE) }]) {
    const found = await release(change);
    untouched(found);
    assert.deepEqual(found.calls, [], JSON.stringify(change));
    if (change.sha256 !== sha(ARCHIVE)) assert.match(found.out, /does not fit this version/, JSON.stringify(change));
  }
});
test("the file in the repository names a release completely or not at all", () => {
  const release = createFlashProbe().release();
  assert.deepEqual(Object.keys(release), ["version", "url", "sha256", "protocol"]);
  assert.equal(release.protocol, 5);
  assert.equal(new Set([release.version, release.url, release.sha256].map((value) => value === null)).size, 1);
  for (const { url } of Object.values(ESPTOOL)) assert.match(url, /^https:\/\/github\.com\/espressif\/esptool\/releases\/download\/v5\.7\.0\//);
});

test("restore brings back every byte, after a backup of what is there now", async () => {
  const first = await flash(), again = await flash({ restore: first.backup, home: first.home, memory: first.memory, change: { now: () => new Date("2026-12-25T00:00:00Z") } });
  assert.equal(again.code, 0, again.out);
  assert.ok(again.memory.every((byte) => byte === 0x55));
  assert.equal(files(again.backups).length, 4);
  assert.match(again.out, /also its settings/);
  assert.deepEqual(again.names, STEPS);
});
test("restore takes only an unchanged full backup of exactly this display", async () => {
  const { backup } = await flash(), dir = mkdtempSync(join(root, "backups-"));
  const copy = (name, change = () => {}) => {
    const to = join(dir, `${name}.bin`), note = to.replace(/bin$/, "json");
    copyFileSync(backup, to);
    copyFileSync(backup.replace(/bin$/, "json"), note);
    change(to, note);
    return to;
  };
  const edit = (note, values) => writeFileSync(note, JSON.stringify({ ...JSON.parse(readFileSync(note, "utf8")), ...values }));
  const cases = [
    [copy("short", (to) => writeFileSync(to, Buffer.alloc(100))), /exactly 16 MB/], [copy("no-note", (_, note) => rmSync(note)), /note/], [copy("broken-note", (_, note) => writeFileSync(note, "{")), /note/],
    [copy("changed", (to) => writeFileSync(to, Buffer.alloc(FLASH, 1))), /damaged/], [copy("other", (_, note) => edit(note, { serial: B })), new RegExp(`backup belongs to the display ${B}`)], [copy("no-serial", (_, note) => edit(note, { serial: undefined })), /note/], [join(dir, "missing.bin"), /ENOENT/],
  ];
  for (const [restore, reason] of cases) {
    const found = await flash({ restore });
    untouched(found);
    assert.deepEqual(found.calls, [], restore);
    assert.match(found.out, reason, restore);
  }
  // The backup decides which display it is, not the settings.
  const both = await flash({ restore: copy("good"), boards: [B, A], config: { serial: B } });
  assert.deepEqual([both.code, both.calls[0].args[1]], [0, "/dev/cu.usbmodem1"]);
  // The note says this display, but the chip is another one.
  untouched(await flash({ restore: copy("moved"), info: { mac: B.toLowerCase() } }));
});

test("every language says what to do next", () => {
  for (const language of ["de", "en-US", "en-GB", "it", "es"]) {
    const { t } = createI18n(language), text = (key) => t(`flash.${key}`, { reason: "x", path: "x", serial: A, found: B, chip: "x", again: "x", backup: "x" });
    for (const key of ["done", "backup_failed", "not_compared"]) assert.match(text(key), /RESET/, `${language} ${key}`);
    for (const key of ["backup_failed", "backup_changed", "gone", "other_serial", "other_chip", "no_marker"]) assert.match(text(key), /\bflash\b/, `${language} ${key}`);
    assert.match(text("other_chip"), /Waveshare ESP32-S3-Touch-LCD-4\.3C/, language);
  }
});
test("table.mjs flash passes its options on and knows no way around the question", async () => {
  const said = [], table = (args, more = {}) => main(args, { i18n: createI18n("en-US"), say: (text) => said.push(text), probe: { nodeVersion: "24.0.0" }, busy: async () => false, ask: assert.fail, interactive: false, flashProbe: { platform: "darwin", tool: {}, folder: root }, ...more });
  for (const args of [["--yes"], ["--image"], ["--image", ""], ["--image", "a", "--yes"], ["--restore"], ["--force", "x"], ["x"]]) {
    said.length = 0;
    assert.equal(await table(["flash", ...args]), 1);
    assert.match(said.join(), /Usage: .*flash/, args.join(" "));
  }
  for (const args of [[], ["--image", "x"], ["--restore", "x"]]) {
    said.length = 0;
    assert.equal(await table(["flash", ...args]), 1);
    assert.match(said.join(), /person at a terminal/);
  }
  for (const [option, reason] of [["--image", /ENOENT[^]*missing-a/], ["--restore", /ENOENT[^]*missing-a/]]) {
    said.length = 0;
    assert.equal(await table(["flash", option, join(root, "missing-a")], { interactive: true }), 1);
    assert.match(said.join(), reason);
  }
  said.length = 0;
  assert.equal(await table(["flash"], { probe: { nodeVersion: "22.0.0" } }), 1);
  assert.match(said.join(), /too old/);
});
