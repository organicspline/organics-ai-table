import { execFileSync, spawn } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { createLogFilter, busyKey, DISPLAY_PROGRAMS, displayRuns, displayUser, findBoards, findPort, WITH_START } from "./board.mjs";

const device = (serial, port) => `+-o USB JTAG/serial debug unit@02100000  <class IOUSBHostDevice, id 0x1>
  |   "idVendor" = 12346
  |   "USB Serial Number" = "${serial}"
  +-o AppleUSBACMData  <class AppleUSBACMData>
          "IOCalloutDevice" = "${port}"
`;
const A = "AA:BB:CC:DD:EE:01";
const two = device("AA:BB:CC:DD:EE:FF", "/dev/cu.usbmodem1") + device(A, "/dev/cu.usbmodem2101");

test("finds the port of the right serial number", () => assert.equal(findPort(two, A), "/dev/cu.usbmodem2101"));
test("an unknown serial number gives no port", () => assert.equal(findPort(two, "AA:BB:CC:DD:EE:02"), null));
test("an invalid serial number throws", () => assert.throws(() => findPort(two, ".*")));
test("an unexpected port name is refused", () => assert.equal(findPort(device(A, "/etc/passwd"), A), null));
test("a serial number that is there twice is refused", () =>
  assert.equal(findPort(device(A, "/dev/cu.usbmodem1") + device(A, "/dev/cu.usbmodem2"), A), null));

const logged = (...chunks) => {
  let out = "";
  const log = createLogFilter((text) => (out += text));
  for (const chunk of chunks) log(chunk);
  return out;
};
const AUDIO = `#${"QUJD".repeat(320)}`; // what link_audio in firmware/main/link.c sends: "\n#<base64>\n"
test("--log never shows microphone audio, however the line is cut", () => {
  const stream = `boot\nI (1) main: ready\n\n${AUDIO}\n\n${AUDIO}\n\n@end\nI (2) mic: a # inside\n`;
  const expected = "I (1) main: ready\n@end\nI (2) mic: a # inside\n";
  for (const size of [1, 2, 3, 7, 64, 1000, 4096, stream.length]) assert.equal(logged(...stream.match(new RegExp(`[^]{1,${size}}`, "g"))), expected, `chunks of ${size}`);
  assert.equal(logged("\nlog\n#", "QUJD", "QUJD", "\nnext\n"), "log\nnext\n");
});
test("--log leaves out the first piece, it may be the rest of an audio line", () => {
  assert.equal(logged("QUJDQUJD", "QUJD\nready\n"), "ready\n");
});
test("lists every board with a right serial number and port, each once", () => {
  assert.deepEqual(findBoards(""), []);
  assert.deepEqual(findBoards(two), [{ serial: "AA:BB:CC:DD:EE:FF", port: "/dev/cu.usbmodem1" }, { serial: A, port: "/dev/cu.usbmodem2101" }]);
  assert.deepEqual(findBoards(device("123", "/dev/cu.usbmodem1") + device(A, "/etc/passwd") + device(A, "/dev/cu.usbmodem3")), [{ serial: A, port: "/dev/cu.usbmodem3" }]);
});
test("another bridge or demo is recognised, other programs and this one are not", async () => {
  const uses = (line) => new RegExp(DISPLAY_PROGRAMS).test(line);
  for (const line of ["node bridge.mjs --serial X --guard Y", "/opt/node /a b/bridge/table.mjs demo", "node table.mjs demo --serial X", "node /a/bridge/table.mjs flash --image x"]) assert.ok(uses(line), line);
  for (const line of ["node table.mjs doctor", "node table.mjs start", "vim demo.mjs", "node --test bridge/bridge.mjs"]) assert.ok(!uses(line), line);
  // Between two bridges only start.mjs runs. For start itself that is no reason to stop, for flash and demo it is.
  const start = "node /a/bridge/start.mjs --node /n --guard Y";
  assert.deepEqual([uses(start), new RegExp(WITH_START).test(start)], [false, true]);
  // A pattern of its own: a real bridge may run on this Mac.
  const mark = `other-${process.pid}-${Date.now()}`;
  assert.equal(await displayRuns(mark), false);
  assert.deepEqual([await displayRuns(mark, null), await displayRuns("("), await displayRuns("(", null)], [false, false, null], "pgrep refuses the pattern");
  const other = spawn(process.execPath, ["-e", "console.log(1); setTimeout(() => {}, 20000)", mark], { stdio: ["ignore", "pipe", "ignore"] });
  try {
    await new Promise((resolve) => other.stdout.once("data", resolve));
    assert.equal(await displayRuns(mark), true);
    const none = `none-${mark.slice(6)}`; // unique too: pgrep sees the pgrep of a second test run
    assert.deepEqual([await displayUser(mark, none), await displayUser(none, mark), await displayUser(none, none)], ["flash", "display", null]);
  } finally {
    other.kill();
  }
  // flash looks for others while its own command line fits the pattern, also when a shell started it.
  const self = `import { displayRuns } from ${JSON.stringify(new URL("board.mjs", import.meta.url).href)}; console.log(String(await displayRuns(process.argv[1])));`;
  const ask = (command, args) => execFileSync(command, args, { encoding: "utf8" }).trim();
  const alone = `self-${process.pid}-${Date.now()}`;
  assert.equal(ask(process.execPath, ["--input-type=module", "-e", self, alone]), "false");
  assert.equal(ask("/bin/sh", ["-c", '"$0" --input-type=module -e "$1" "$2"; exit $?', process.execPath, self, alone]), "false");
});
test("while the display is flashed, nobody is told to end that", () => {
  assert.deepEqual([busyKey("flash", "demo.busy"), busyKey("display", "demo.busy"), busyKey(true, "demo.busy")], ["flash.running", "demo.busy", "demo.busy"]);
});
