import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createKeys, createStore } from "./state.mjs";
import { DEFAULTS, loadConfig, saveConfig } from "./config.mjs";
import { createI18n } from "./i18n.mjs";
import { createBoardReader, createLink, createLockedLink, languageCallbacks } from "./wiring.mjs";

function board(filtered = () => false) {
  const got = { lock: [], filter: [], desk: [], frames: 0, said: [] };
  const read = createBoardReader({
    i18n: createI18n("en-US"), say: (text) => got.said.push(text), sendNow: () => got.frames++,
    lock: { fromBoard: (line) => got.lock.push(line) }, desk: { fromBoard: (line) => got.desk.push(line) },
    filter: { fromBoard: (line) => (got.filter.push(line), filtered(line)) },
  });
  return { got, read };
}

test("only lines of the same version reach the lock, the filter and the desk", () => {
  const { got, read } = board();
  read("@4 act 7 0\n@6 act 7 0\n@act 7 0\n#6 QUJD\nI (12) main: ready\n");
  assert.deepEqual([got.lock, got.filter, got.desk, got.frames], [[], [], [], 0]);
  assert.equal(got.said.length, 1);
  read("@5 act 7 0\n#5 QU");
  read("JD\n");
  for (const seen of [got.lock, got.filter, got.desk]) assert.deepEqual(seen, ["@act 7 0", "#QUJD"]);
  assert.equal(got.frames, 0);
});
test("what the filter takes brings a new list and does not reach the desk", () => {
  const { got, read } = board((line) => line.startsWith("@key"));
  read("@5 key a\n@5 menu\n");
  assert.deepEqual([got.lock, got.desk, got.frames], [["@key a", "@menu"], ["@menu"], 1]);
});
test("locking from another version still arrives, and the demo has no lock", () => {
  const { got, read } = board();
  read("@6 sleep\n");
  assert.deepEqual(got.lock, ["@sleep"]);
  const desk = [];
  createBoardReader({ i18n: createI18n("en-US"), say: assert.fail, lock: null, filter: { fromBoard: () => false }, desk: { fromBoard: (line) => desk.push(line) }, sendNow: assert.fail })("@5 menu\n");
  assert.deepEqual(desk, ["@menu"]);
});
test("a new language is saved and sent, and only the demo fills in its texts again", () => {
  const path = join(mkdtempSync(join(tmpdir(), "table-wiring-")), "config.json");
  saveConfig({ ...DEFAULTS, language: "en-US" }, path);
  for (const demo of [false, true]) {
    let frames = 0, refilled = 0;
    const calls = languageCallbacks({ refill: demo ? () => refilled++ : undefined, path, sendNow: () => frames++ });
    calls.languageChanged();
    calls.saveLanguage(demo ? "en-US" : "es");
    assert.equal(loadConfig(path).language, demo ? "en-US" : "es");
    assert.deepEqual([frames, refilled], [1, demo ? 1 : 0]);
  }
  rmSync(path);
  assert.throws(() => languageCallbacks({ path }).saveLanguage("de"), /No settings file/);
  languageCallbacks({ refill() {}, path }).saveLanguage("de");
});

test("the link sends pages in order, a list again when the line was stuck, and finds the board again", async (t) => {
  const said = [], got = [], gone = [];
  let stuck = 2, handlers, present = false;
  const link = createLink({
    i18n: createI18n("en-US"), say: (text) => said.push(text), serial: "AA:BB:CC:DD:EE:01", fail: assert.fail,
    openBoard: (serial, given) => {
      assert.equal(serial, "AA:BB:CC:DD:EE:01");
      handlers = given;
      return present ? { port: "/dev/cu.usbmodem1", close: () => given.onGone(), send: (line) => (stuck > 0 ? (stuck--, false) : (got.push(line), true)) } : null;
    },
    frame: () => "list", reader: () => (text) => got.push(`read ${text}`), gone: () => gone.push(1),
  });
  t.mock.timers.enable({ apis: ["setInterval"] });
  link.start();
  assert.match(said.at(-1), /not found/);
  link.sendPage("a");
  present = true;
  t.mock.timers.tick(3000);
  assert.match(said.at(-1), /usbmodem1/);
  link.sendPage("b");
  await new Promise((r) => setTimeout(r, 350));
  assert.deepEqual(got, ["a", "b", "list"]);
  stuck = 1;
  link.sendNow();
  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(got, ["a", "b", "list", "list"]);
  handlers.onLog("x");
  assert.equal(got.at(-1), "read x");
  handlers.onGone();
  assert.equal(gone.length, 1);
  t.mock.timers.tick(3000);
  assert.match(said.at(-1), /usbmodem1/);
  link.stop();
  assert.equal(gone.length, 2);
});
test("a serial number that is none ends the link", () => {
  let failed = 0;
  const link = createLink({ i18n: createI18n("en-US"), say: assert.fail, openBoard() { throw Object.assign(new Error(), { code: "serial" }); }, reader() {}, fail: () => failed++ });
  link.start();
  link.stop();
  assert.equal(failed, 1);
});

// A display with a lock, but without a guard, T3 and desk. The display takes a line only while it is not stuck.
function locked(t, options = {}) {
  const got = [], logged = [], desk = { locks: 0, lines: [], lock: () => desk.locks++, fromBoard: (line) => desk.lines.push(line) };
  const mac = { id: "mac", tag: "", label: "Mac", device: "Mac", store: createStore(), ready: true }, w = { got, logged, desk, mac, asked: 0, stuck: false };
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  w.link = createLockedLink({
    i18n: createI18n("en-US"), say() {}, serial: "AA:BB:CC:DD:EE:01", fail: assert.fail, host: "Mac", hosts: [mac], keys: createKeys(), desk: () => desk,
    ask: () => w.asked++, log: (text) => logged.push(text), ...options,
    openBoard: (_, handlers) => ((w.handlers = handlers), { port: "/dev/cu.usbmodem1", close() {}, send: (line) => !w.stuck && (got.push(line.startsWith("{") ? JSON.parse(line) : line), true) }),
  });
  w.link.start();
  w.unlock = () => (w.handlers.onLog("@5 touch\n"), w.link.lock.fromGuard("yes"));
  w.lists = () => got.filter((line) => line.y === "l").map((line) => line.k);
  t.after(() => w.link.stop());
  return w;
}
test("the display gets the locked list first, and the open one only after a yes of the guard", (t) => {
  const w = locked(t);
  w.link.sendNow();
  w.handlers.onLog("@5 touch\n");
  assert.equal(w.asked, 1);
  w.link.sendNow();
  assert.deepEqual(w.lists(), [1, 1]);
  w.link.lock.fromGuard("yes");
  assert.deepEqual(w.lists(), [1, 1, 2]);
});
test("a display that was unplugged comes back locked", (t) => {
  const w = locked(t);
  w.unlock();
  assert.equal(w.link.lock.open, true);
  w.handlers.onGone();
  assert.equal(w.link.lock.open, false);
  assert.ok(w.desk.locks > 0);
  t.mock.timers.tick(3000);
  w.link.sendNow();
  assert.equal(w.lists().at(-1), 1);
});
test("locking ends the filter", (t) => {
  const w = locked(t);
  w.unlock();
  w.handlers.onLog("@5 key a\n");
  const text = () => w.link.filter.apply([], String, String).view.text;
  assert.equal(text(), "a");
  w.link.lock.close();
  assert.equal(text(), "");
});
test("locking throws away waiting pages", (t) => {
  const w = locked(t);
  w.unlock();
  w.stuck = true;
  w.link.sendPage("secret page");
  w.link.lock.close();
  w.stuck = false;
  t.mock.timers.tick(1000);
  assert.ok(!w.got.includes("secret page"));
  assert.equal(w.lists().at(-1), 1);
  assert.ok(w.desk.locks > 0);
});
test("locking reaches the display without T3, also when the line is stuck at first", (t) => {
  const w = locked(t);
  w.unlock();
  w.mac.ready = false;
  w.stuck = true;
  const before = w.lists().length;
  w.link.lock.close();
  assert.equal(w.lists().length, before);
  w.stuck = false;
  t.mock.timers.tick(200);
  assert.deepEqual(w.lists().slice(before), [1]);
  w.link.sendNow();
  assert.equal(w.lists().length, before + 1, "without T3 there is nothing more to send");
});
test("what the display prints is shown only when asked for", (t) => {
  for (const showLog of [undefined, true]) {
    const w = locked(t, { showLog });
    w.handlers.onLog("first\nI (1) hello\n");
    assert.deepEqual(w.logged, showLog ? ["I (1) hello\n"] : []);
    t.mock.timers.reset();
  }
});
test("pages from before a lost connection are not sent afterwards", (t) => {
  const got = [];
  let stuck = true, handlers;
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const link = createLink({
    i18n: createI18n("en-US"), say() {}, serial: "AA:BB:CC:DD:EE:01", fail: assert.fail, frame: () => "", reader: () => () => {},
    openBoard: (_, given) => ((handlers = given), { port: "p", close() {}, send: (line) => !stuck && (got.push(line), true) }),
  });
  link.start();
  link.sendPage("old");
  handlers.onGone();
  stuck = false;
  t.mock.timers.tick(3000);
  link.sendPage("new");
  t.mock.timers.tick(1000);
  assert.deepEqual(got, ["new"]);
  link.stop();
});
