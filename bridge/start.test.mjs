import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError, validate } from "./config.mjs";
import { createI18n, LANGUAGES } from "./i18n.mjs";
import { optionsOf, run } from "./start.mjs";

const load = () => validate({ noticeAccepted: 1 });

// Stands in for t3 and the bridge. Both write down what they get.
function fakes({ bridge }) {
  const dir = mkdtempSync(join(tmpdir(), "table-"));
  const t3 = join(dir, "t3");
  writeFileSync(t3, `#!${process.execPath}
const fs = require("fs");
fs.appendFileSync(${JSON.stringify(join(dir, "t3.log"))}, process.env.T3CODE_HOME + " " + process.argv.slice(2).join(" ") + "\\n");
if (process.argv[4] === "issue") console.log(JSON.stringify({ sessionId: "11111111-2222-4333-8444-555555555555", token: "FAKE.token" }));
`);
  chmodSync(t3, 0o755);
  const script = join(dir, "bridge.cjs");
  writeFileSync(script, `const fs = require("fs");
const got = fs.readFileSync(0, "utf8");
fs.writeFileSync(${JSON.stringify(join(dir, "bridge.log"))}, JSON.stringify({ got, args: process.argv.slice(2) }));
${bridge}`);
  return { dir, node: process.execPath, i18n: createI18n("en-US"), t3, script, home: "/ablage", read: (name) => readFileSync(join(dir, name), "utf8") };
}
const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 25));
};

test("the access goes over stdin only and is revoked on ending", async () => {
  const f = fakes({ bridge: "setInterval(() => {}, 1000);" });
  const said = [];
  const stop = new AbortController();
  const done = run({ ...f, load, serial: "AA:BB:CC:DD:EE:FF", guard: "/app/wache", signal: stop.signal, say: (t) => said.push(t) });
  await until(() => existsSync(join(f.dir, "bridge.log")));
  stop.abort();
  assert.equal(await done, 0);
  const { got, args } = JSON.parse(f.read("bridge.log"));
  assert.equal(got.trim(), "FAKE.token");
  assert.deepEqual(args, ["--serial", "AA:BB:CC:DD:EE:FF", "--guard", "/app/wache"]);
  const calls = f.read("t3.log").trim().split("\n");
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^\/ablage auth session issue --scope orchestration:read --scope orchestration:operate --ttl 8h /);
  assert.equal(calls[1], "/ablage auth session revoke 11111111-2222-4333-8444-555555555555");
  assert.doesNotMatch(said.join("\n") + calls.join("\n"), /FAKE/);
});

test("the access is renewed before it expires, the old one revoked", async () => {
  const f = fakes({ bridge: "setInterval(() => {}, 1000);" });
  const stop = new AbortController();
  const done = run({ ...f, load, serial: "AA:BB:CC:DD:EE:FF", signal: stop.signal, say: () => {}, renewMs: 300 });
  await until(() => existsSync(join(f.dir, "t3.log")) && f.read("t3.log").split("issue").length > 2);
  stop.abort();
  await done;
  const log = f.read("t3.log");
  assert.ok(log.split(" issue ").length > 2);
  assert.equal(log.split(" issue ").length, log.split(" revoke ").length);
});

test("gives up after three quick failures", async () => {
  const f = fakes({ bridge: "process.exit(1);" });
  const code = await run({ ...f, load, serial: "AA:BB:CC:DD:EE:FF", signal: new AbortController().signal, say: () => {}, retryMs: 5 });
  assert.equal(code, 1);
  assert.equal(f.read("t3.log").split(" revoke ").length - 1, 3);
});

test("a bridge that ends with 3 is not started again, and its access is revoked", async () => {
  const f = fakes({ bridge: "process.exit(3);" });
  const code = await run({ ...f, load, serial: "AA:BB:CC:DD:EE:FF", signal: new AbortController().signal, say: () => {}, retryMs: 5 });
  assert.equal(code, 3);
  assert.deepEqual(f.read("t3.log").trim().split("\n").map((l) => l.split(" ")[3]), ["issue", "revoke"]);
});
test("no new access once the acceptance is withdrawn or the settings are broken", async () => {
  const broken = () => { throw new ConfigError("file_syntax", { line: 1, path: "/broken" }, { code: "syntax" }); };
  for (const [later, expected, text] of [[() => validate({}), 3, /not accepted/], [broken, 1, /broken/]]) {
    for (const already of [0, 1]) {
      const f = fakes({ bridge: "process.exit(1);" }), said = [];
      let reads = 0;
      const code = await run({ ...f, load: () => (reads++ < already ? load() : later()), serial: "AA:BB:CC:DD:EE:FF", signal: new AbortController().signal, say: (t) => said.push(t), retryMs: 5 });
      assert.equal(code, expected);
      assert.match(said.join(), text);
      assert.equal(existsSync(join(f.dir, "t3.log")) ? f.read("t3.log").split(" issue ").length - 1 : 0, already);
    }
  }
});
test("an answer that cannot be read is reported: the access may exist for 8 hours", async () => {
  for (const [answer, text, revokes] of [["nonsense", /ends after 8 hours/, 0], [JSON.stringify({ sessionId: "11111111-2222-4333-8444-555555555555" }), /did not issue/, 1]]) {
    const f = fakes({ bridge: "process.exit(1);" }), said = [];
    writeFileSync(f.t3, `#!/bin/sh\necho "$@" >> '${join(f.dir, "t3.log")}'\n[ "$3" = issue ] && echo '${answer}'\nexit 0\n`);
    assert.equal(await run({ ...f, load, serial: "AA:BB:CC:DD:EE:FF", signal: new AbortController().signal, say: (t) => said.push(t), retryMs: 5 }), 1);
    assert.match(said[0], text);
    assert.equal(f.read("t3.log").split(" revoke ").length - 1, revokes * 3);
    assert.equal(existsSync(join(f.dir, "bridge.log")), false);
  }
});
test("the bridge starts again after an update of Homebrew has deleted the old Node", async () => {
  const f = fakes({ bridge: `fs.appendFileSync(${JSON.stringify("COUNT")}, "x"); setInterval(() => {}, 1000);` });
  const count = join(f.dir, "count"), link = join(f.dir, "bin/node"), said = [], stop = new AbortController();
  writeFileSync(f.script, readFileSync(f.script, "utf8").replace("COUNT", count));
  const starts = () => (existsSync(count) ? readFileSync(count, "utf8").length : 0);
  const install = (version) => {
    const bin = join(f.dir, "Cellar/node", version, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "node"), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, { mode: 0o755 });
    rmSync(link, { force: true });
    symlinkSync(join(bin, "node"), link);
  };
  mkdirSync(join(f.dir, "bin"));
  install("26.1.0");
  const { node } = optionsOf(["--node", link, "--guard", "/app/guard", "--parent", "7"]);
  const done = run({ ...f, node, load, serial: "AA:BB:CC:DD:EE:FF", guard: "/app/guard", signal: stop.signal, say: (t) => said.push(t), renewMs: 700, retryMs: 5 });
  await until(() => starts() === 1);
  install("26.2.0");
  rmSync(join(f.dir, "Cellar/node/26.1.0"), { recursive: true });
  await until(() => starts() === 2);
  // Without the link there is no Node any more: proof that this path was used and not the Node of the test.
  rmSync(link);
  await until(() => said.length > 0);
  stop.abort();
  await done;
  assert.equal(starts(), 2);
  assert.match(said[0], /not start/);
});
test("without a Node path nothing starts and no access is issued", async () => {
  const f = fakes({ bridge: "" });
  await assert.rejects(run({ ...f, node: undefined, load, serial: "AA:BB:CC:DD:EE:FF", signal: new AbortController().signal, say: () => {} }), /path of Node/);
  assert.ok(!existsSync(join(f.dir, "t3.log")));
});
test("the options of start, without --node it takes its own Node", () => {
  assert.deepEqual(optionsOf(["--node", "/n", "--guard", "/g", "--parent", "7"]), { node: "/n", guard: "/g", parent: 7 });
  assert.deepEqual(optionsOf(["--guard", "/g"]), { node: process.execPath, guard: "/g", parent: 0 });
});
test("a second display names both ways to end the first one", () => {
  const app = { de: /andere App/, "en-US": /quit the other app/, "en-GB": /quit the other app/, it: /altra app/, es: /otra app/ };
  for (const language of LANGUAGES) {
    const text = createI18n(language).t("start.already_running");
    assert.match(text, /Ctrl\+C/);
    assert.match(text, app[language]);
  }
});
