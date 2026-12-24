// Puts a finished image on the display with esptool from Espressif. Order: check everything, back up all 16 MB, ask, write, compare.
// Without a complete backup and a yes at a terminal nothing is written. No option replaces the yes.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { busyKey, listBoards, SERIAL } from "./board.mjs";
import { CONFIG_PATH, loadConfig } from "./config.mjs";
import { command, noBoard, reportLine } from "./doctor.mjs";
import { PROTOCOL } from "./lock.mjs";

const YES = "yes"; // what a person types, the same in every language
const MB = 1024 * 1024, FLASH = 16 * MB;
// The checksums of the archives are the ones GitHub names for the release, the ones of the programs come from these archives.
const TOOL_URL = "https://github.com/espressif/esptool/releases/download/v5.7.0/";
export const ESPTOOL = {
  arm64: {
    url: `${TOOL_URL}esptool-v5.7.0-macos-arm64.tar.gz`, sha256: "91ed98320f1f591ba9c2895bf3b85bdda1a64542447fc314547dbd67cd43623c",
    member: "esptool-macos-arm64/esptool", program: "4b6080bb10c37cfd1af0c5554e5ced4cb145a0fde0f5b47115fcd10a5aff60c3",
  },
  x64: {
    url: `${TOOL_URL}esptool-v5.7.0-macos-amd64.tar.gz`, sha256: "a4774eb68d458e8159e3035fd0c4a18542b7fca5bd06482cf258b33f587a77a9",
    member: "esptool-macos-amd64/esptool", program: "7f4cab5a475aef916d8a2086e16ec448e33c32c4f46ab7b739c18a5e6e545585",
  },
};

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const quoted = (path) => (/^[\w/.@+-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);

// The only way to the system. Tests bring their own.
export function createFlashProbe({ lsof = "/usr/sbin/lsof" } = {}) {
  return {
    platform: process.platform, tool: ESPTOOL[process.arch], folder: dirname(CONFIG_PATH), home: homedir(),
    loadConfig: () => loadConfig(CONFIG_PATH, { readOnly: true }),
    release: () => JSON.parse(readFileSync(new URL("../firmware/release.json", import.meta.url), "utf8")),
    boards: listBoards,
    now: () => new Date(),
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    async download(url, max, signal) {
      const response = await fetch(url, { signal });
      if (!response.ok) throw Object.assign(new Error(), { code: `HTTP ${response.status}` });
      const parts = [];
      let size = 0;
      for await (const part of response.body) {
        if ((size += part.length) > max) throw Object.assign(new Error(), { code: "EFBIG" });
        parts.push(part);
      }
      return Buffer.concat(parts);
    },
    // Hands over one file as bytes, so no path inside the archive ever counts.
    unpack: async (archive, member) => (await promisify(execFile)("/usr/bin/tar", ["-xzOf", archive, member], { encoding: "buffer", maxBuffer: 100 * MB })).stdout,
    // Only returns when the file, or the names in a folder, are really on the disk.
    sync(path) {
      const file = openSync(path, "r");
      try { fsyncSync(file); } finally { closeSync(file); }
    },
    // Does another program have the port open? Opens nothing itself. lsof ends with 1 when nobody has, and also when it fails, but then it says something.
    portUsed: (port) => new Promise((done, fail) => execFile(lsof, ["-w", "-t", "--", port, port.replace("/dev/cu.", "/dev/tty.")], (error, found, complaint) =>
      (error && (error.code !== 1 || complaint.trim()) ? fail(error) : done(found.trim() !== "")))),
    // home: an empty folder, so no settings file for esptool and no variable of the user changes what it does.
    run: (program, args, { home, capture, signal }) => new Promise((done, fail) => {
      const env = { PATH: "/usr/bin:/bin", HOME: home, TMPDIR: home, TERM: process.env.TERM ?? "dumb", LC_ALL: "en_US.UTF-8", ...(capture && { COLUMNS: "200", NO_COLOR: "1" }) };
      const child = spawn(program, args, { cwd: home, env, stdio: ["ignore", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"] });
      let out = "";
      for (const stream of [child.stdout, child.stderr]) stream?.on("data", (data) => (out += data));
      const stop = () => child.kill("SIGTERM");
      signal?.addEventListener("abort", stop, { once: true });
      child.on("error", fail);
      child.on("close", (code) => {
        signal?.removeEventListener("abort", stop);
        done({ code, out });
      });
    }),
  };
}

// Is there a whole program for this chip at this place? Checks its own checksum too, so half a file is found.
function chipProgram(data, start) {
  if (data[start] !== 0xe9 || data.readUInt16LE(start + 12) !== 9 || data[start + 23] !== 1) return false; // 9: ESP32-S3
  let at = start + 24;
  for (let i = 0; i < data[start + 1]; i++) {
    if (at + 8 > data.length) return false;
    at += 8 + data.readUInt32LE(at + 4);
  }
  at = start + (Math.floor((at - start) / 16) + 1) * 16; // up to a full 16 bytes, the last one is a simple checksum
  return at + 32 <= data.length && createHash("sha256").update(data.subarray(start, at)).digest().equals(data.subarray(at, at + 32));
}
const TABLE = 0x8000, SETTINGS = 0x9000, APP = 0x10000, APP_SIZE = 6 * MB; // as in firmware/partitions.csv
const partition = (type, sub, offset, size) => {
  const entry = Buffer.alloc(12);
  entry.set([0xaa, 0x50, type, sub]);
  entry.writeUInt32LE(offset, 4);
  entry.writeUInt32LE(size, 8);
  return entry;
};
const PARTITIONS = [partition(1, 2, SETTINGS, 0x6000), partition(1, 1, 0xf000, 0x1000), partition(0, 0, APP, APP_SIZE)];

// Takes the one file that build.sh image makes apart. What lies between the two parts are the settings of the display, they stay.
// null when it is anything else than our firmware for this display.
export function readImage(data) {
  if (data.length < APP + 0x120 || data.length > APP + APP_SIZE) return null;
  const table = PARTITIONS.every((entry, i) => data.subarray(TABLE + 32 * i, TABLE + 32 * i + 12).equals(entry));
  const text = (at) => data.toString("latin1", at, at + 32).replace(/\0.*$/s, "");
  const ours = data.readUInt32LE(APP + 32) === 0xabcd5432 && text(APP + 80) === "organics_table";
  const gap = data.subarray(SETTINGS, APP).every((byte) => byte === 0xff);
  if (!table || !ours || !gap || !chipProgram(data, 0) || !chipProgram(data, APP)) return null;
  return { version: text(APP + 48).replace(/[^\w.+-]/g, "?"), parts: [[0, data.subarray(0, SETTINGS)], [APP, data.subarray(APP)]] };
}

class Stop extends Error {} // ends it with this message, nothing was written
class Busy extends Stop {} // somebody else has the port, so it is left alone

// ask(question): the typed line, null when the person ends it. interactive: is somebody at the terminal? busy(): who uses the display, see displayUserOrStart
// Returns the exit code.
export async function runFlash({ probe = createFlashProbe(), i18n, say, ask, interactive, busy, signal, image, restore }) {
  const { t } = i18n;
  let home; // of esptool, see run above
  try {
    if (probe.platform !== "darwin" || !probe.tool) throw new Stop(`${t("doctor.no_mac")}\n${t("doctor.no_mac_fix")}`);
    if (!interactive) throw new Stop(t("flash.needs_terminal"));
    home = mkdtempSync(join(tmpdir(), "organics-flash-"));
    return await flash();
  } catch (error) {
    if (signal?.aborted) say(t("flash.stopped"));
    else if (error instanceof Stop) say(error.message);
    else throw error;
    return 1;
  } finally {
    if (home) rmSync(home, { recursive: true, force: true });
  }

  async function flash() {
    const wanted = restore ? readBackup(resolve(restore)) : image ? readFile(resolve(image)) : await loadRelease();
    const serial = await chooseBoard(wanted.serial);
    await checkFree(serial);
    const tool = await getTool();
    say(t("flash.begins", { serial }));
    const marker = join(probe.folder, "backup", `unfinished-${serial.replaceAll(":", "")}.json`);
    let backup, earlier, way, parts, result, begun = false;
    try {
      await identify(tool, serial);
      backup = await backUp(tool, serial, existsSync(marker));
      earlier = readMarker(marker, serial);
      way = earlier.path ?? backup;
      say(`\n${[
        t("flash.summary"),
        t("flash.row_display", { serial }),
        restore ? t("flash.row_restore", { path: wanted.path, date: wanted.date }) : t("flash.row_firmware", { version: wanted.version, source: wanted.source }),
        t("flash.row_sha", { value: wanted.sha }),
        wanted.partial && t("flash.row_partial"),
        t("flash.row_backup", { path: backup }),
        earlier.path && t("flash.row_earlier", { path: earlier.path }),
        earlier.unknown && earlierUnknown(),
        t(restore ? "flash.row_replaces_all" : "flash.row_keeps"),
        restore ? null : t("flash.row_model"),
      ].filter(Boolean).join("\n")}\n`);
      if ((await ask(t("flash.question", { word: YES }))) !== YES) throw new Stop(t("flash.stopped"));
      await checkFree(serial, `\n${t("flash.stopped")}`);
      parts = wanted.parts.flatMap(([address, data], i) => {
        const file = join(home, `part-${i}.bin`);
        writeFileSync(file, data, { mode: 0o600 });
        return [`0x${address.toString(16)}`, file];
      });
      say(t("flash.writing"));
      result = await esptool(tool, serial, ["--chip", "esp32s3", "--after", "no-reset", "write-flash", ...parts], {
        starts() {
          if (!earlier.path && !earlier.unknown) leaveMarker(marker, serial, backup);
          begun = true;
        },
      });
    } catch (error) {
      // From the start of the writing on, everything ends with the way out in unfinished().
      if (begun) return unfinished();
      // The display still waits in its download mode. What it runs is unchanged.
      if (!(error instanceof Busy)) await restart();
      throw error;
    }
    if (result.code !== 0) return unfinished();
    say(t("flash.comparing"));
    try {
      result = await esptool(tool, serial, ["--chip", "esp32s3", "--after", "no-reset", "verify-flash", ...parts]);
    } catch (error) {
      if (error instanceof Stop && !signal?.aborted) say(error.message);
      result = { code: null };
    }
    if (result.code !== 0) {
      if (!signal?.aborted) return unfinished();
      await restart();
      say(withBackup("flash.not_compared"));
      if (earlier.unknown) say(earlierUnknown());
      return 1;
    }
    // Only the comparison decides. A restart that fails takes nothing away from it.
    try { rmSync(marker, { force: true }); } catch {}
    await restart();
    const back = await portOf(serial).catch(() => null);
    say(t(back ? "flash.done" : "flash.done_away"));
    if (earlier.unknown) say(earlierUnknown());
    else if (way !== wanted.path) say(t("flash.way_back", { command: commands().backup }));
    return 0;

    function commands() {
      return { again: command("flash", ...(restore ? ["--restore", quoted(resolve(restore))] : image ? ["--image", quoted(resolve(image))] : [])), backup: command("flash", "--restore", quoted(way)) };
    }
    // No command for a backup that may itself hold half a firmware. earlierUnknown() says where to look then.
    function withBackup(key) {
      return [t(key, commands()), !earlier.unknown && t("flash.or_backup", commands())].filter(Boolean).join("\n");
    }
    function unfinished() {
      say(withBackup("flash.unfinished"));
      if (earlier.unknown) say(earlierUnknown());
      say(t("flash.download_mode"));
      return 1;
    }
    async function restart() {
      await esptool(tool, serial, ["--after", "hard-reset", "flash-id"], { capture: true, signal: null }).catch(() => {});
    }
    function earlierUnknown() {
      return t("flash.earlier_unknown", { folder: dirname(marker) });
    }
  }

  // The marker lies next to the backups from the first byte written until a comparison was good. While it is there, a new backup
  // may hold half a firmware, so the way back stays the backup that the marker names. One for each display.
  function leaveMarker(path, serial, backup) {
    try {
      writeFileSync(path, `${JSON.stringify({ serial, backup: basename(backup) }, null, 2)}\n`, { mode: 0o600, flag: "wx", flush: true });
      probe.sync(dirname(path));
    } catch (error) {
      if (error.code !== "EEXIST") try { rmSync(path, { force: true }); } catch {} // half a marker would only raise questions
      throw new Stop(t("flash.no_marker", { reason: error.code ?? t("log.reason_unknown"), path }));
    }
  }
  // {} without an earlier write, { path } of the backup from before it, or { unknown } when that cannot be told any more.
  function readMarker(path, serial) {
    let text;
    try {
      text = readFileSync(path, "utf8");
    } catch (error) {
      return error.code === "ENOENT" ? {} : { unknown: true };
    }
    try {
      const { serial: owner, backup } = JSON.parse(text), found = join(dirname(path), backup);
      if (owner === serial && basename(backup) === backup && readBackup(found).serial === serial) return { path: found };
    } catch {}
    return { unknown: true };
  }

  function readBytes(path) {
    try {
      return readFileSync(path);
    } catch (error) {
      throw new Stop(t("flash.unreadable", { reason: error.code ?? t("log.reason_unknown"), path }));
    }
  }
  function readFile(path) {
    const data = readBytes(path);
    if (data.length === FLASH) throw new Stop(t("flash.image_is_backup", { command: command("flash", "--restore", quoted(path)) }));
    const found = readImage(data);
    if (!found) throw new Stop(t("flash.image_wrong", { path }));
    return { ...found, source: path, sha: sha256(data) };
  }
  function readBackup(path) {
    const data = readBytes(path), about = path.replace(/(\.bin)?$/, ".json");
    let note = null;
    try {
      note = JSON.parse(readFileSync(about, "utf8"));
    } catch {}
    if (data.length !== FLASH) throw new Stop(t("flash.backup_size", { path }));
    if (!SERIAL.test(note?.serial) || typeof note.date !== "string") throw new Stop(t("flash.backup_note", { path: about }));
    if (note.sha256 !== sha256(data)) throw new Stop(t("flash.backup_changed", { path }));
    return { parts: [[0, data]], path, serial: note.serial, date: note.date.replace(/[^\dTZ:.-]/g, "?"), sha: note.sha256, partial: note.afterInterruptedWrite === true };
  }
  async function loadRelease() {
    const { version, url, sha256: sum, protocol } = probe.release(), example = command("flash", "--image", "organics-ai-table.bin");
    if (version === null && url === null && sum === null) throw new Stop(t("flash.no_release", { command: example }));
    if (protocol !== PROTOCOL || typeof version !== "string" || !/^https:\/\/github\.com\//.test(url) || !/^[0-9a-f]{64}$/.test(sum)) throw new Stop(t("flash.release_wrong"));
    say(t("flash.loading", { name: `Organics AI Table ${version}`, url }));
    const data = await load(url, sum), found = readImage(data);
    if (!found) throw new Stop(t("flash.release_wrong"));
    return { ...found, version, source: url, sha: sum };
  }
  async function load(url, sum) {
    let data;
    try {
      data = await probe.download(url, 100 * MB, signal);
    } catch (error) {
      throw new Stop(t("flash.not_loaded", { reason: error.cause?.code ?? error.code ?? t("log.reason_unknown"), url }));
    }
    if (sha256(data) !== sum) throw new Stop(t("flash.checksum", { url }));
    return data;
  }

  async function chooseBoard(needed) {
    const boards = probe.boards().map((board) => board.serial), list = boards.join(", ");
    if (!boards.length) throw new Stop(`${reportLine(noBoard(i18n), i18n)}\n${t("flash.download_mode")}`);
    let known = needed;
    if (!known) {
      try {
        known = probe.loadConfig().serial;
      } catch (error) {
        if (error.code !== "missing") throw error.name === "ConfigError" ? new Stop(`${error.message}\n${t("doctor.settings_fix", { command: command("setup") })}`) : error;
      }
    }
    if (known && boards.includes(known)) return known;
    if (needed) throw new Stop(t("flash.backup_other", { serial: needed, list }));
    if (known) throw new Stop(`${t("doctor.board_other", { serial: known, list })}\n${t("doctor.board_other_fix", { command: command("setup") })}`);
    if (boards.length === 1) return boards[0];
    say([t("setup.board_which"), ...boards.map((name, i) => `  ${i + 1}. ${name}`)].join("\n"));
    for (;;) {
      const typed = await ask(t("setup.choose_open"));
      if (typed === null) throw new Stop(t("flash.stopped"));
      if (/^\d{1,3}$/.test(typed) && boards[Number(typed) - 1]) return boards[Number(typed) - 1];
      say(t("setup.choose_again"));
    }
  }

  // The display drops off the USB for a moment when it restarts.
  async function portOf(serial) {
    for (let i = 0; i < 20; i++) {
      const found = probe.boards().filter((board) => board.serial === serial);
      if (found.length === 1) return found[0].port;
      await probe.wait(500);
    }
    return null;
  }
  async function checkFree(serial, more = "") {
    const port = await portOf(serial);
    if (!port) throw new Stop(t("flash.gone", { serial }));
    const user = await busy();
    if (user || (await probe.portUsed(port))) throw new Busy(t(busyKey(user, "flash.busy")) + more);
  }

  async function getTool() {
    const { url, sha256: sum, member, program } = probe.tool, folder = join(probe.folder, "tools"), path = join(folder, `esptool-${sum.slice(0, 12)}`);
    if (existsSync(path)) return path; // esptool() below checks it every time
    say(t("flash.loading_tool", { url, folder }));
    const archive = join(home, "esptool.tar.gz");
    writeFileSync(archive, await load(url, sum), { mode: 0o600 });
    const data = await probe.unpack(archive, member);
    if (sha256(data) !== program) throw new Stop(t("flash.checksum", { url }));
    privateFolder(folder);
    const draft = `${path}.${process.pid}.tmp`;
    rmSync(draft, { force: true });
    writeFileSync(draft, data, { mode: 0o700, flag: "wx" });
    renameSync(draft, path);
    return path;
  }
  function privateFolder(path) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    chmodSync(path, 0o700);
  }
  // starts(): called last, right before the program runs. What it throws keeps it from running.
  async function esptool(tool, serial, args, { starts, ...options } = {}) {
    const watched = { signal, ...options };
    const port = await portOf(serial);
    if (!port) throw new Stop(t("flash.gone", { serial }));
    if (sha256(readFileSync(tool)) !== probe.tool.program) throw new Stop(t("flash.tool_changed", { path: tool }));
    if (watched.signal?.aborted) throw new Stop(t("flash.stopped")); // it may have come while portOf was waiting
    starts?.();
    return probe.run(tool, ["--port", port, ...args], { home, ...watched });
  }

  async function identify(tool, serial) {
    const { code, out } = await esptool(tool, serial, ["--after", "no-reset", "flash-id"], { capture: true });
    const chip = /^Chip type: +(\S+)/m.exec(out)?.[1], mac = /^MAC: +([0-9a-f:]{17})\s*$/m.exec(out)?.[1]?.toUpperCase(), size = /^Detected flash size: +(\S+)/m.exec(out)?.[1];
    if (chip && chip !== "ESP32-S3") throw new Stop(t("flash.other_chip", { chip }));
    if (mac && mac !== serial) throw new Stop(t("flash.other_serial", { serial, found: mac }));
    if (size && size !== "16MB") throw new Stop(t("flash.other_size", { size }));
    if (code !== 0 || !chip || !mac || !size) throw new Stop(`${t("flash.no_answer", { output: out.trim() || "-" })}\n${t("flash.download_mode")}`);
  }

  // The note next to the backup is written last. Without it a backup does not count.
  async function backUp(tool, serial, afterInterruptedWrite) {
    const folder = join(probe.folder, "backup"), date = probe.now().toISOString();
    const path = join(folder, `${date.slice(0, 19).replaceAll(":", "-")}-${serial.replaceAll(":", "")}.bin`), draft = `${path}.part`;
    const failed = (reason) => new Stop(signal?.aborted ? t("flash.stopped") : t("flash.backup_failed", { reason }));
    say(t("flash.backing_up", { folder }));
    try {
      privateFolder(folder);
      writeFileSync(draft, "", { mode: 0o600, flag: "wx" });
      const read = await esptool(tool, serial, ["--chip", "esp32s3", "--after", "no-reset", "read-flash", "0x0", `0x${FLASH.toString(16)}`, draft]);
      if (read.code !== 0) throw failed(`esptool ${read.code}`);
      const data = readFileSync(draft), sum = sha256(data);
      if (data.length !== FLASH) throw failed(`${data.length} / ${FLASH}`);
      probe.sync(draft);
      // The chip calculates its own checksum for this, so a mistake on the way through the cable shows.
      const same = await esptool(tool, serial, ["--chip", "esp32s3", "--after", "no-reset", "verify-flash", "0x0", draft]);
      if (same.code !== 0 || signal?.aborted) throw failed(`esptool ${same.code}`);
      renameSync(draft, path);
      writeFileSync(path.replace(/\.bin$/, ".json"), `${JSON.stringify({ date, serial, size: FLASH, sha256: sum, ...(afterInterruptedWrite && { afterInterruptedWrite }) }, null, 2)}\n`, { mode: 0o600, flag: "wx", flush: true });
      probe.sync(folder);
      return path;
    } catch (error) {
      if (error instanceof Stop) throw error;
      throw failed(error.code ?? error.name);
    } finally {
      try { rmSync(draft, { force: true }); } catch {}
    }
  }
}
