import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, saveConfig, validate } from "./config.mjs";
import { createI18n } from "./i18n.mjs";
import * as notice from "./notice.mjs";
import { shellPath } from "./terminal.mjs";

const { mayConnect } = notice;
const i18n = createI18n("en-US");
const SERIAL = "AA:BB:CC:DD:EE:FF";
const program = (name) => fileURLToPath(new URL(name, import.meta.url));
const HUMAN = /A person must read and accept this\. Agents must not accept it for them\./;
const APPROVALS = { push: false };

// A computer of its own: home folder, settings, a t3 that only writes down its calls, a guard that only leaves a mark.
function machine(noticeAccepted = 0) {
  const home = mkdtempSync(join(tmpdir(), "table-notice-")), t3Home = join(home, "t3");
  const path = join(home, "Library/Application Support/Organics AI Table/config.json");
  mkdirSync(join(t3Home, "bin"), { recursive: true });
  const calls = join(home, "t3.log"), guard = join(home, "guard"), guarded = join(home, "guarded");
  writeFileSync(join(t3Home, "bin/t3"), `#!/bin/sh\necho "$@" >> '${calls}'\nexit 1\n`);
  writeFileSync(guard, `#!/bin/sh\ntouch '${guarded}'\nsleep 5\n`);
  chmodSync(join(t3Home, "bin/t3"), 0o755);
  chmodSync(guard, 0o755);
  saveConfig({ serial: SERIAL, t3Home, noticeAccepted, approvals: APPROVALS }, path);
  return { path, calls, guard, guarded, env: { ...process.env, HOME: home } };
}
const run = (m, name, ...args) => spawnSync(process.execPath, [program(name), ...args], { env: m.env, encoding: "utf8", input: "", timeout: 10_000 });

test("only an accepted notice allows a connection", () => {
  assert.equal(mayConnect(validate({ noticeAccepted: 1 })), true);
  for (const config of [validate({}), {}, null, undefined, { noticeAccepted: true }, { noticeAccepted: "1" }]) assert.equal(mayConnect(config), false);
});

test("start without an accepted notice asks T3 for nothing and ends with code 3", () => {
  const m = machine();
  const { status, stdout } = run(m, "start.mjs", "--guard", m.guard);
  assert.equal(status, 3);
  assert.ok(stdout.includes(`node ${shellPath(program("notice.mjs"))} --accept`), "the command works from every folder");
  assert.match(stdout, HUMAN);
  assert.equal(existsSync(m.calls), false);
  assert.equal(existsSync(m.guarded), false);
});

test("the bridge started by hand ends with code 3 before it reads the access or starts the guard", async () => {
  const m = machine();
  // stdin stays open and empty: a bridge that waits for the access would hang here.
  const child = spawn(process.execPath, [program("bridge.mjs"), "--guard", m.guard], { env: m.env, stdio: ["pipe", "ignore", "pipe"] });
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  const code = await new Promise((resolve) => child.on("exit", resolve));
  clearTimeout(timer);
  assert.equal(code, 3);
  assert.equal(existsSync(m.guarded), false);
});

test("--check reports accepted, not accepted and broken settings by its code", () => {
  assert.equal(run(machine(1), "notice.mjs", "--check").status, 0);
  assert.equal(run(machine(0), "notice.mjs", "--check").status, 3);
  const m = machine(1);
  writeFileSync(m.path, "{");
  assert.equal(run(m, "notice.mjs", "--check").status, 1);
  assert.equal(run(machine(1), "notice.mjs", "--chekc").status, 1, "a typing mistake is not an accepted notice");
});

test("the notice names the risks, the tips and the settings file, and fits into a dialog", () => {
  const m = machine();
  const { status, stdout } = run(m, "notice.mjs");
  assert.equal(status, 0);
  for (const part of [/run real commands on this computer/i, /project code/i, /unlocked display/i, /not a guarantee/i, /sleep/i, /Tailscale/, /switch off/i, /revoke/i]) assert.match(stdout, part);
  assert.ok(stdout.includes(m.path));
  assert.ok(notice.noticeText(i18n, "/x").length < 1100, String(notice.noticeText(i18n, "/x").length));
  assert.equal(loadConfig(m.path).noticeAccepted, 0, "reading is not accepting");
});

test("--accept without a terminal refuses, whatever is piped in", () => {
  const m = machine();
  const { status, stdout } = spawnSync(process.execPath, [program("notice.mjs"), "--accept"], { env: m.env, input: "ACCEPT\nyes\n", encoding: "utf8", timeout: 10_000 });
  assert.equal(status, 3);
  assert.match(stdout, HUMAN);
  assert.equal(loadConfig(m.path).noticeAccepted, 0);
});

const typed = (m, answer) => spawnSync("/usr/bin/expect", ["-c", `
set timeout 8
spawn -noecho $env(NODE) $env(PROGRAM) --accept
expect "to accept"
send -- "${answer}"
expect eof
exit [lindex [wait] 3]`], { env: { ...m.env, NODE: process.execPath, PROGRAM: program("notice.mjs") }, encoding: "utf8", timeout: 15_000 });

test("in a terminal only the word itself accepts, and nothing else in the settings changes", () => {
  for (const answer of ["\\r", "y\\r", "accept it\\r", "\\004", "\\003"]) {
    const m = machine();
    assert.equal(typed(m, answer).status, 3, answer);
    assert.equal(loadConfig(m.path).noticeAccepted, 0, answer);
  }
  const m = machine(), before = loadConfig(m.path);
  assert.equal(typed(m, "ACCEPT\\r").status, 0);
  assert.deepEqual(loadConfig(m.path), { ...before, noticeAccepted: 1 });
});

test("what was typed before the question does not answer it", () => {
  const m = machine();
  const { status } = spawnSync("/usr/bin/expect", ["-c", `
set timeout 8
spawn -noecho $env(NODE) $env(PROGRAM) --accept
send "ACCEPT\\r"
expect "to accept"
after 500
send "\\r"
expect eof
exit [lindex [wait] 3]`], { env: { ...m.env, NODE: process.execPath, PROGRAM: program("notice.mjs") }, encoding: "utf8", timeout: 15_000 });
  assert.equal(status, 3);
  assert.equal(loadConfig(m.path).noticeAccepted, 0);
});

test("the dialog accepts only its own button", async () => {
  const say = () => {};
  const broken = async () => { throw new Error("no screen"); };
  for (const [show, code] of [[async () => "refused", 3], [async () => "", 3], [async () => "Understood, start", 3], [broken, 1]]) {
    const m = machine();
    assert.equal(await notice.acceptInDialog({ path: m.path, show, say }), code);
    assert.equal(loadConfig(m.path).noticeAccepted, 0);
  }
  const m = machine();
  let shown;
  assert.equal(await notice.acceptInDialog({ path: m.path, show: async (texts) => ((shown = texts), "accepted"), say }), 0);
  assert.equal(await notice.acceptInDialog({ path: m.path, show: broken, say }), 0, "accepted once, it is not shown again");
  assert.deepEqual(shown, { text: notice.noticeText(i18n, m.path), accept: "Understood, start", quit: "Quit" });
  assert.equal(loadConfig(m.path).noticeAccepted, 1);
});

test("settings changed while the dialog is open are kept, a failed save is reported and not accepted", async () => {
  const m = machine();
  const change = async () => (saveConfig({ ...loadConfig(m.path), features: { voice: false } }, m.path), "accepted");
  assert.equal(await notice.acceptInDialog({ path: m.path, show: change, say: () => {} }), 0);
  assert.equal(loadConfig(m.path).features.voice, false);

  const other = machine(), said = [];
  const save = () => { throw Object.assign(new Error("GEHEIM"), { code: "EROFS" }); };
  const code = await notice.acceptInDialog({ path: other.path, show: async () => "accepted", say: (t) => said.push(t), save });
  assert.equal(code, 1);
  assert.match(said.join(), /not saved \(EROFS\)/);
  assert.doesNotMatch(said.join(), /GEHEIM/);
  assert.equal(loadConfig(other.path).noticeAccepted, 0);
});

test("the dialog script is fixed text, the notice reaches it only as an argument, Enter does not accept", () => {
  const evil = '" & (do shell script "id") & "';
  const args = notice.dialogArgs({ text: evil, accept: evil, quit: `${evil}2` });
  const script = args.filter((_, i) => args[i - 1] === "-e").join("\n");
  assert.doesNotMatch(script, /do shell script/);
  assert.deepEqual(args.slice(-3), [evil, evil, `${evil}2`]);
  assert.match(script, /default button quitButton cancel button quitButton/);
  // osacompile checks the script without showing anything.
  const lines = args.slice(0, -3);
  const { status, stderr } = spawnSync("/usr/bin/osacompile", ["-o", join(mkdtempSync(join(tmpdir(), "table-")), "d.scpt"), ...lines], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
});
