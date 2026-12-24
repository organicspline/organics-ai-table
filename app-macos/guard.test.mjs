import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
// Asked first: without the developer tools, starting swiftc would open an install window.
const tools = process.platform === "darwin" && spawnSync("/usr/bin/xcode-select", ["-p"]).status === 0 && spawnSync("/usr/bin/xcrun", ["--find", "swiftc"]).status === 0;

test("the guard's lock state", { skip: tools ? false : "swiftc is missing, install the Xcode command line tools" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "table-guard-"));
  try {
    copyFileSync(here("lock-state-checks.swift"), join(dir, "main.swift")); // only main.swift may hold statements
    const built = spawnSync("/usr/bin/xcrun", ["swiftc", "-o", join(dir, "checks"), join(dir, "main.swift"), here("lock-state.swift")], { encoding: "utf8", timeout: 120_000 });
    assert.equal(built.status, 0, built.stderr);
    const { stdout } = spawnSync(join(dir, "checks"), { encoding: "utf8", timeout: 10_000 });
    assert.match(stdout, /^done$/m, "the checks ran to the end");
    assert.doesNotMatch(stdout, /FAIL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
