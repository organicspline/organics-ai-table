import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// Before anything of the program is loaded: every way out is replaced and writes down that it was used.
const used = [];
const caught = (name) => function (...args) {
  used.push([name, args[0]]);
  throw new Error(name);
};
globalThis.fetch = caught("fetch");
globalThis.WebSocket = caught("WebSocket");
for (const name of ["exec", "execFile", "execFileSync", "execSync", "fork", "spawn", "spawnSync"]) childProcess[name] = caught(name);
syncBuiltinESMExports();
const { runDemo } = await import("./demo.mjs");
const { createI18n, LANGUAGES } = await import("./i18n.mjs");
const { HOLD } = await import("./desk.mjs");
const { PROTOCOL } = await import("./lock.mjs");

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function start(t, language = "en-US") {
  const lines = [], said = [], stop = new AbortController(), path = join(mkdtempSync(join(tmpdir(), "table-demo-")), "config.json");
  let handlers, closed = 0;
  const done = runDemo({
    serial: "AA:BB:CC:DD:EE:01", i18n: createI18n(language), say: (text) => said.push(text), path, signal: stop.signal,
    openBoard: (_, given) => ((handlers = given), { port: "/dev/cu.usbmodem1", close: () => closed++, send: (line) => (lines.push(JSON.parse(line)), true) }),
  });
  t.after(() => stop.abort()); // also when a test fails, otherwise the demo runs on
  const last = (kind) => lines.findLast((line) => line.y === kind);
  const send = async (text) => (handlers.onLog(`@${PROTOCOL} ${text}\n`), await wait());
  const press = async (name) => {
    const page = last("d"), place = page.a.findIndex((button) => button.n.startsWith(name));
    assert.ok(place >= 0, `${name} is missing: ${page.a.map((b) => b.n)}`);
    const button = page.a[place];
    await send(`act ${page.x} ${place}`);
    return button;
  };
  await wait(250);
  return { lines, said, path, last, send, press, end: async () => (stop.abort(), assert.equal(await done, 0), assert.equal(closed, 1)) };
}
const marked = (line) => (line.y === "d" ? line.p.startsWith("Demo: ") : line.y !== "l" || (line.f.d === 1 && line.f.v[0] === "Demo" && line.a.length > 0 && line.a.every((tile) => tile.d === "Demo")));

test("one approval can be practised by holding, and nothing leaves the program", async (t) => {
  const demo = await start(t);
  const tile = demo.last("l").a.find((a) => a.p === "Client project");
  assert.equal(tile.s, "wait");
  await demo.send(`open ${tile.i}`);
  const page = demo.last("d");
  assert.match(page.b, /npm run deploy:preview/);
  assert.match(page.b, /only practice/);
  assert.ok(!page.a.some((b) => b.n === "Open on the Mac"), "there is no T3 to open");
  const button = await demo.press("Approve");
  assert.ok(button.f & HOLD);
  assert.equal(demo.last("m").b, "Approved");
  await wait(20);
  assert.equal(demo.last("l").a.find((a) => a.i === tile.i).s, "run");
  assert.ok(demo.last("l").w > 0, "somebody always waits, so the list Waiting is never empty and always says Demo");
  await demo.end();
  assert.deepEqual(used, []);
});
test("declining can be practised too", async (t) => {
  const demo = await start(t);
  await demo.send(`open ${demo.last("l").a.find((a) => a.p === "Client project").i}`);
  await demo.press("Decline");
  await demo.press("Confirm: decline");
  assert.equal(demo.last("m").b, "Declined");
  assert.notEqual(demo.last("l").a.find((a) => a.p === "Client project").s, "wait");
  await demo.end();
  assert.deepEqual(used, []);
});
test("Demo stands on every list and page, also with a filter and in every language", async (t) => {
  for (const language of LANGUAGES) {
    const demo = await start(t, language);
    for (const line of ["menu", "all", "device 0", "project 1", "device 1", "all"]) await demo.send(line);
    for (const { i } of demo.last("l").a) await demo.send(`open ${i}`);
    await demo.send("menu");
    for (let place = 0; place < demo.last("d").a.length; place++) {
      await demo.send("menu");
      await demo.send(`act ${demo.last("d").x} ${place}`);
    }
    assert.ok(demo.lines.filter((line) => line.y === "d").length > 10);
    for (const line of demo.lines) assert.ok(marked(line), JSON.stringify(line).slice(0, 300));
    await demo.end();
  }
  assert.deepEqual(used, []);
});
test("the demo offers nothing that would need T3", async (t) => {
  const demo = await start(t);
  await demo.send("menu");
  for (const name of ["New task", "Stop all"]) assert.ok(!demo.last("d").a.some((b) => b.n === name), name);
  await demo.end();
});
test("a new language on the display shows at once and makes up no settings file", async (t) => {
  const demo = await start(t);
  await demo.send("lang de");
  assert.ok(demo.last("l").a.some((a) => a.p === "Kundenprojekt"));
  assert.equal(demo.last("l").z, "de");
  assert.equal(existsSync(demo.path), false);
  await demo.end();
});
test("a serial number that is none ends the demo with a message", async () => {
  const said = [], open = () => { throw Object.assign(new Error(), { code: "serial" }); };
  assert.equal(await runDemo({ serial: "x", i18n: createI18n("en-US"), say: (text) => said.push(text), openBoard: open, signal: new AbortController().signal }), 1);
  assert.match(said.at(-1), /serial number of the display is not valid.*table\.mjs setup/);
});
