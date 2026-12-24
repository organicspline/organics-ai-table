import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { runLine, shellPath } from "./terminal.mjs";

test("commands name the whole path, quoted when it needs that", () => {
  assert.match(runLine("table.mjs", "setup"), /^node \/.*\/bridge\/table\.mjs setup$/);
  assert.equal(shellPath("/a b/it's"), "'/a b/it'\\''s'");
  assert.equal(spawnSync("/bin/sh", ["-c", `printf %s ${shellPath("/a b/it's $HOME")}`], { encoding: "utf8" }).stdout, "/a b/it's $HOME");
});
test("a signal ends an open question at once, also while old input is thrown away", () => {
  for (const ms of [20, 500]) {
    const code = `import { askLine } from ${JSON.stringify(new URL("terminal.mjs", import.meta.url).href)}; const stop = new AbortController(); setTimeout(() => stop.abort(), ${ms}); console.log("answer " + await askLine("Name? ", stop.signal) + " " + process.stdin.isRaw);`;
    const { stdout, status } = spawnSync("/usr/bin/expect", ["-c", "set timeout 6\nspawn -noecho $env(NODE) --input-type=module -e $env(CODE)\nexpect {\n eof {}\n timeout { exit 9 }\n}\nexit [lindex [wait] 3]"], { env: { ...process.env, NODE: process.execPath, CODE: code }, encoding: "utf8", timeout: 12_000 });
    assert.equal(status, 0, stdout);
    assert.match(stdout, /answer null false/);
  }
});
