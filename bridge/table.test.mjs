import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, saveConfig } from "./config.mjs";
import { createI18n } from "./i18n.mjs";
import { main } from "./table.mjs";

const A = "AA:BB:CC:DD:EE:01", B = "AA:BB:CC:DD:EE:02";
async function table(args, { config, probe = {}, busy = false } = {}) {
  const said = [], ran = [], opened = [], configPath = join(mkdtempSync(join(tmpdir(), "table-main-")), "config.json");
  if (config) saveConfig(config, configPath);
  const code = await main(args, {
    i18n: createI18n("en-US"), say: (text) => said.push(text), run: async (...call) => (ran.push(call), 7), busy: async () => busy, ask: assert.fail, interactive: false, signal: AbortSignal.abort(),
    open: (serial) => (opened.push(serial), null),
    probe: { platform: "darwin", nodeVersion: "24.0.0", configPath, loadConfig: (options) => loadConfig(configPath, options), boards: () => [{ serial: A }], app: () => "/a b/guard", ...probe },
  });
  return { code, out: said.join("\n"), ran, opened };
}

test("without a command, with help and with a typing mistake it lists the commands", async () => {
  for (const [args, code] of [[[], 0], [["--help"], 0], [["setpu"], 1], [["constructor"], 1]]) {
    const found = await table(args);
    assert.equal(found.code, code);
    for (const name of ["doctor", "setup", "demo", "start", "peers", "flash", "uninstall"]) assert.ok(found.out.includes(`${name}:`), name);
  }
});
test("start and peers run the existing programs and pass on their code", async () => {
  const start = await table(["start"]);
  assert.deepEqual([start.code, start.ran], [7, [["start.mjs", ["--guard", "/a b/guard", "--parent", String(process.pid)]]]]);
  assert.deepEqual((await table(["peers"])).ran, [["peers.mjs", ["confirm"]]]);
  const locked = await table(["start"], { probe: { app: () => null } });
  assert.deepEqual([locked.code, locked.ran], [1, []]);
  assert.match(locked.out, /build-app\.sh/);
});
test("with an old Node only the doctor and the help work", async () => {
  for (const name of ["setup", "demo", "start", "peers", "flash", "uninstall"]) {
    const found = await table([name], { probe: { nodeVersion: "22.1.0" } });
    assert.deepEqual([found.code, found.ran, found.opened], [1, [], []], name);
    assert.match(found.out, /too old/);
  }
  assert.equal((await table([], { probe: { nodeVersion: "22.1.0" } })).code, 0);
});
test("options that do not exist are refused", async () => {
  for (const args of [["doctor", "--fix"], ["setup", "--yes"], ["setup", "--answers"], ["demo", "--serial"], ["start", "--serial", A], ["peers", "all"]]) {
    const found = await table(args);
    assert.deepEqual([found.code, found.ran], [1, []], args.join(" "));
    assert.match(found.out, /Usage/);
  }
});
test("asking a command for help explains it, runs nothing and is no mistake", async () => {
  const asked = [["doctor", "--help"], ["setup", "-h"], ["setup", "--answers", "--help"], ["demo", "--help"], ["demo", "--serial", "-h"], ["start", "--help"], ["peers", "--help"],
    ["flash", "--help"], ["flash", "--image", "--help"], ["flash", "--restore", "x.bin", "-h"], ["uninstall", "--help"], ["uninstall", "--with-backups", "--help"]];
  for (const nodeVersion of ["24.0.0", "22.1.0"]) for (const args of asked) {
    const { code, out, ran, opened } = await table(args, { probe: { nodeVersion, app: assert.fail, boards: assert.fail } });
    assert.deepEqual([code, ran, opened], [0, [], []], args.join(" "));
    const [usage, ...about] = out.split("\n");
    assert.match(usage, new RegExp(`^Usage: node .*table\\.mjs ${args[0]}\\b`), args.join(" "));
    assert.equal(about.length, 1, args.join(" "));
    assert.ok(about[0].startsWith(`${args[0]}: `), args.join(" "));
  }
  assert.equal((await table(["setpu", "--help"])).code, 1);
});
test("the demo starts without a settings file, with the only board, and never guesses", async () => {
  const boards = (...serials) => ({ probe: { boards: () => serials.map((serial) => ({ serial })) } });
  const plain = await table(["demo"]);
  assert.deepEqual([plain.code, plain.opened], [0, [A]]);
  assert.match(plain.out, /Demo data, no connection/);
  assert.deepEqual((await table(["demo"], { config: { serial: B } })).opened, [B], "the settings come first");
  assert.deepEqual((await table(["demo"], { config: {} })).opened, [A], "settings without a serial number");
  assert.deepEqual((await table(["demo", "--serial", B], { config: { serial: A } })).opened, [B]);
  const none = await table(["demo"], boards()), several = await table(["demo"], boards(A, B));
  assert.deepEqual([none.code, none.opened, several.code, several.opened], [1, [], 1, []]);
  assert.match(none.out, /only charge/);
  assert.match(several.out, /--serial/);
  const wrong = await table(["demo", "--serial", "x"]);
  assert.deepEqual([wrong.code, wrong.opened], [1, []]);
});
test("the demo leaves a display alone that another program uses", async () => {
  const { code, out, opened } = await table(["demo"], { busy: true });
  assert.deepEqual([code, opened], [1, []]);
  assert.match(out, /already in use/);
});
// Without a stand-in for busy. A harmless program with the same words in its command line plays the other one.
const besides = async (words, work) => {
  const other = spawn(process.execPath, ["-e", "console.log(1); setTimeout(() => {}, 60000)", words], { stdio: ["ignore", "pipe", "ignore"] });
  try {
    await new Promise((resolve) => other.stdout.once("data", resolve));
    return await work();
  } finally {
    other.kill();
  }
};
test("demo, flash and start really look whether a flash runs", { skip: process.platform !== "darwin" }, () => besides("table.mjs flash", async () => {
  const home = mkdtempSync(join(tmpdir(), "table-busy-")), said = [];
  const run = (args, more) => main(args, { i18n: createI18n("en-US"), say: (text) => said.push(text), ask: assert.fail, interactive: true, open: assert.fail, probe: { nodeVersion: "24.0.0" }, ...more });
  assert.equal(await run(["demo"]), 1);
  assert.match(said.at(-1), /being flashed right now/);
  const image = join(home, "backup.bin");
  const data = Buffer.alloc(16 * 1024 * 1024);
  writeFileSync(image, data);
  writeFileSync(join(home, "backup.json"), JSON.stringify({ serial: A, date: "2026-12-24T00:00:00Z", sha256: createHash("sha256").update(data).digest("hex") }));
  const flashProbe = { platform: "darwin", tool: {}, folder: home, boards: () => [{ serial: A, port: "/dev/cu.none" }], portUsed: async () => false, run: assert.fail, download: assert.fail, loadConfig: () => ({ serial: A }) };
  assert.equal(await run(["flash", "--restore", image], { flashProbe }), 1);
  assert.match(said.at(-1), /being flashed right now/);
  // start.mjs as its own process, with a home and a T3 folder in which there is nothing.
  saveConfig({ serial: A, noticeAccepted: 1, t3Home: join(home, "no t3") }, join(home, "Library/Application Support/Organics AI Table/config.json"));
  const start = await new Promise((resolve) => execFile(process.execPath, [fileURLToPath(new URL("start.mjs", import.meta.url)), "--guard", "/none"], { env: { HOME: home, PATH: "/usr/bin:/bin" }, timeout: 20_000 }, (error, stdout) => resolve({ code: error?.code, stdout })));
  assert.equal(start.code, 1);
  assert.match(start.stdout, /being flashed right now/);
}));
test("a failing USB query ends the demo with a next step", async () => {
  const { code, out } = await table(["demo"], { probe: { boards: () => { throw Object.assign(new Error(), { code: "EPERM" }); } } });
  assert.equal(code, 1);
  assert.match(out, /EPERM[^]*plug it in again/);
});
