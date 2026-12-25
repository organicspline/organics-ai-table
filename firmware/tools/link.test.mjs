// Feeds lines to firmware/main/link.c, compiled on the Mac with the cJSON of ESP-IDF. Without ESP-IDF it is skipped.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pageLine } from "../../bridge/desk.mjs";
import { demoItems } from "../../bridge/demo.mjs";
import { createI18n } from "../../bridge/i18n.mjs";
import { createVersionCheck, PROTOCOL } from "../../bridge/lock.mjs";
import { applyItems, buildFrame, createKeys, createStore } from "../../bridge/state.mjs";
import { buildLink, noLink } from "./host.mjs";

test("the parser of the board takes the lines of the bridge, and nothing of another version", { skip: noLink }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "link-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const program = buildLink(dir);
  const feed = (...lines) => execFileSync(program, { input: lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)).trim() + "\n").join(""), encoding: "utf8", stdio: "pipe" }).split("\n").filter(Boolean);
  const v = PROTOCOL, close = { v, y: "c" };

  for (const [language, label, sober] of [["de", "werkelt", "arbeitet"], ["en-US", "tinkering", "working"], ["en-GB", "tinkering", "working"], ["it", "smanetta", "lavora"], ["es", "ocupadísimo", "trabaja"]]) {
    const i18n = createI18n(language), store = createStore();
    applyItems(store, demoItems(i18n.t));
    const frame = (lock) => buildFrame([{ id: "mac", tag: "", device: "Mac", store }], { host: "Mac", now: Date.now(), lock, keyOf: createKeys().keyOf, i18n });
    assert.deepEqual(feed(frame(0), frame(1)), [`list ${language} 0 8 ${label} ${sober}`, `list ${language} 1 0  `]);
  }
  // Texts are cut to their room in bytes, never in the middle of a character. Shifted by one, every place gets its turn.
  const agent = { p: "", d: "", t: "", l: "", j: "", s: "run", g: "codex", m: 1, i: 1 };
  for (const [c, room] of [["ä", 23], ["€", 23], ["😀", 23]]) for (const shift of ["", "x", "xx", "xxx"]) {
    const [line] = feed({ v, y: "l", z: "de", k: 0, h: "", n: 1, w: 0, r: 1, a: [{ ...agent, l: shift + c.repeat(40) }] });
    const fits = Math.floor((room - shift.length) / Buffer.byteLength(c));
    assert.equal(line.trim(), `list de 0 1 ${shift}${c.repeat(fits)}`);
  }
  // A language that is too long is cut and leaves the lock behind it alone.
  for (const k of [0, 1, 2]) for (const n of [8, 12, 40]) {
    assert.deepEqual(feed({ v, y: "l", z: "x".repeat(n), k, h: "", n: 0, w: 0, r: 0, a: [] }), [`list xxxxxxx ${k} 0  `], `${k} ${n}`);
  }
  // Three levels are the most, brackets inside a text do not count.
  const nested = (x) => ({ v, y: "m", b: "Hi", x });
  assert.deepEqual(feed(nested([[]]), nested([[[]]]), nested({ a: { b: {} } }), nested("[[[[{{{{"), close), ["note Hi", "dropped", "dropped", "note Hi", "close"]);
  // A big note has a kind and a second line. An unknown kind is dropped, the plain one stays as it was.
  const big = (k) => ({ v, y: "m", b: "Hi", k, t: "More" });
  assert.deepEqual(feed(big(1), big(2), big(3), big("1"), big(0)), ["note 1 Hi: More", "note 2 Hi: More", "dropped", "dropped", "note Hi"]);
  const question = (w) => ({ v, y: "d", x: 8, g: "claude", s: "wait", p: "P", c: "", b: "", w, a: [{ n: "No", f: 2, h: "Only no" }] });
  assert.deepEqual(feed(pageLine(question(1)), pageLine(question(2))), ["ask 8 Only no", "dropped"]);
  const row = { g: "codex", s: "run", t: "T", l: "tinkering", j: "working", m: 1, k: 1 };
  assert.deepEqual(feed(pageLine({ v, y: "d", x: 7, g: "claude", s: "run", p: "P", c: "", b: "", a: [], r: [row], i: 3 }), { v, y: "m", b: "Hi" }, close), ["page 7 3 working", "note Hi", "close"]);

  // Another version: told, nothing shown, and only locking still goes out until the right one is back.
  for (const other of [6, 4, 5.5, 0, 1e300]) {
    assert.deepEqual(feed({ ...close, v: other }, "!act 7 0", "!lang de", "!touch", "#", "!sleep", close, "!act 7 0"), ["outdated", "dropped", `@${v} sleep`, "close", `@${v} act 7 0`], String(other));
  }
  assert.deepEqual(feed({ y: "c" }, { v: "5", y: "c" }, { v: null, y: "c" }, "{", "!open 1"), ["dropped", "dropped", "dropped", "dropped", `@${v} open 1`]);

  // The other way round: what the board writes passes the check of the bridge.
  const check = createVersionCheck({ i18n: createI18n("en-US"), say: assert.fail });
  assert.deepEqual(feed("!act 7 0", "!end").map(check), ["@act 7 0", "@end"]);
  assert.equal(check(feed("#")[0]), `#${"A".repeat(1280)}`);
});
