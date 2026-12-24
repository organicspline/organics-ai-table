// Finds and opens exactly this one board. What comes from the board is checked in lock.mjs.
import { execFile, execFileSync } from "node:child_process";
import { closeSync, constants, openSync, read, write } from "node:fs";

export const SERIAL = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;

// Every board with a serial number and a port that look right: [{ serial, port }].
export const findBoards = (ioreg) => ioreg.split(/^(?=\+-o )/m).flatMap((block) => {
  const serial = /"USB Serial Number" = "([^"]*)"/.exec(block)?.[1], port = /"IOCalloutDevice" = "(\/dev\/cu\.usbmodem[A-Za-z0-9]+)"/.exec(block)?.[1];
  return SERIAL.test(serial) && port ? [{ serial, port }] : [];
});

// Programs that use the display. "--" and not "--serial": a bridge started by hand may take the serial number from the settings.
// flash counts too: between two steps of it the port is free, and whoever takes it then ruins the writing.
const FLASHING = "table\\.mjs flash";
export const DISPLAY_PROGRAMS = `bridge\\.mjs --|table\\.mjs demo|${FLASHING}`;
// Does another one run? pgrep leaves out the program that asks, and everything that started it. It ends with 1 when it finds nothing.
// unknown: the answer when pgrep itself fails. A start or a demo then goes on, uninstall.mjs does not.
export const displayRuns = (pattern = DISPLAY_PROGRAMS, unknown = false) =>
  new Promise((resolve) => execFile("/usr/bin/pgrep", ["-f", pattern], (error, found) => resolve(error && error.code !== 1 ? unknown : found.trim() !== "")));

// "flash", "display" or null
export const displayUser = async (flashing = FLASHING, all = DISPLAY_PROGRAMS) => ((await displayRuns(flashing)) ? "flash" : (await displayRuns(all)) ? "display" : null);
// For flash and demo. Between two bridges start.mjs waits for a new access and only it runs, then the next bridge takes the port.
export const WITH_START = `start\\.mjs --|${DISPLAY_PROGRAMS}`;
export const displayUserOrStart = () => displayUser(FLASHING, WITH_START);
// Which text to show. The usual ones name Ctrl+C, and nobody should end a flash that way.
export const busyKey = (user, usual) => (user === "flash" ? "flash.running" : usual);

export function findPort(ioreg, serial) {
  if (!SERIAL.test(serial)) throw Object.assign(new Error("invalid serial"), { code: "serial" });
  const found = findBoards(ioreg).filter((board) => board.serial === serial);
  return found.length === 1 ? found[0].port : null;
}

const readBoards = () => execFileSync("/usr/sbin/ioreg", ["-r", "-c", "IOUSBHostDevice", "-n", "USB JTAG/serial debug unit", "-l", "-w0"], {
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
});
// Only looks them up, opens nothing.
export const listBoards = () => findBoards(readBoards());

export function openBoard(serial, { onLog, onGone }) {
  const port = findPort(readBoards(), serial);
  if (!port) return null;
  const fd = openSync(port, constants.O_RDWR | constants.O_NOCTTY | constants.O_NONBLOCK);
  // Open first, then set it up: without -echo, logs of the board would go back to the board.
  execFileSync("/bin/stty", ["-f", port, "raw", "-echo", "clocal", "115200"]);
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    try { closeSync(fd); } catch {}
    onGone();
  };
  let queue = Buffer.alloc(0);
  let busy = false;
  const pump = () => {
    if (busy || !open || queue.length === 0) return;
    busy = true;
    write(fd, queue, 0, Math.min(queue.length, 512), null, (error, n) => {
      busy = false;
      if (error?.code === "EAGAIN") return void setTimeout(pump, 20);
      if (error) return close();
      queue = queue.subarray(n);
      pump();
    });
  };
  const buffer = Buffer.alloc(4096);
  const drain = () => {
    if (!open) return;
    read(fd, buffer, 0, buffer.length, null, (error, n) => {
      if (error && error.code !== "EAGAIN") return close();
      if (n > 0) onLog?.(buffer.toString("latin1", 0, n).replace(/[^\x20-\x7E\n]/g, ""));
      setTimeout(drain, n > 0 ? 0 : 100);
    });
  };
  drain();
  return {
    port,
    close,
    // While an old line is still stuck, the new one is left out. The next one comes anyway.
    send(line) {
      if (!open || queue.length > 0) return false;
      queue = Buffer.from(line);
      pump();
      return true;
    },
  };
}

// For --log: passes on what the board prints, but never a line with microphone audio ("#", see link_audio in link.c).
// One filter per connection. The first piece may be the end of an audio line, so it is left out up to its line break.
export function createLogFilter(write) {
  let skip = true, empty = true;
  return (text) => {
    let out = "";
    for (const c of text) {
      if (c === "\n") {
        if (!skip && !empty) out += c;
        skip = false;
        empty = true;
      } else if (!skip) {
        if (empty && c === "#") skip = true;
        else out += c;
        empty = false;
      }
    }
    if (out) write(out);
  };
}
