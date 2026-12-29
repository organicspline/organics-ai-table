import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ConfigError, validate } from "./config.mjs";
import { appPlaces, checkAll, createProbe, findT3, runDoctor } from "./doctor.mjs";
import { createI18n, LANGUAGES } from "./i18n.mjs";

const A = "AA:BB:CC:DD:EE:01", B = "AA:BB:CC:DD:EE:02";
const HOME = "/Users/x";
const missing = () => { throw new ConfigError("file_missing", { path: "/x", command: "y" }, { code: "missing" }); };
const board = (serial) => ({ serial, port: "/dev/cu.usbmodem1" });
// Everything fine. What changes something is there only to fail.
const probe = (extra = {}) => {
  const never = (name) => () => assert.fail(`the doctor called ${name}`);
  return {
    platform: "darwin", arch: "arm64", nodeVersion: "24.1.0", hostName: "studio.local", home: HOME, t3CodeHome: undefined, configPath: `${HOME}/config.json`,
    loadConfig: (options) => (assert.deepEqual(options, { readOnly: true }), validate({ serial: A, noticeAccepted: 1 })), settingsOpen: () => false, boards: () => [board(A)], t3Version: async () => "0.1.17", t3Cli: (home) => `${home}/bin/t3`,
    isT3Home: (home) => home === `${HOME}/.t3`, whisper: () => `${HOME}/.local/bin/mlx_whisper`, hasFfmpeg: () => true, hasModel: () => true, app: () => "/app/guard",
    t3Auth: never("t3Auth"), accepts: never("accepts"), saveConfig: never("saveConfig"), ...extra,
  };
};
const check = async (id, extra) => (await checkAll(probe(extra))).find((c) => c.id === id);

test("with everything in place all checks are ok", async () => {
  const checks = await checkAll(probe());
  assert.deepEqual(checks.map((c) => [c.id, c.state]), ["node", "settings", "notice", "board", "t3", "t3_home", "speech", "app"].map((id) => [id, "ok"]));
  for (const c of checks) assert.equal(c.fix, undefined);
});
test("an old Node is a problem", async () => {
  const c = await check("node", { nodeVersion: "22.20.0" });
  assert.equal(c.state, "fail");
  assert.match(c.text, /22\.20\.0 is too old/);
  assert.match(c.fix, /nodejs\.org/);
});
test("T3 not running, no folder and a newer version are three different messages", async () => {
  const off = await check("t3", { t3Version: async () => null }), folder = await check("t3_home", { loadConfig: missing, isT3Home: () => false });
  assert.deepEqual([off.state, folder.state], ["fail", "fail"]);
  assert.match(off.text, /not running/);
  assert.match(folder.text, /data folder/i);
  assert.match(folder.fix, /T3CODE_HOME=~\/t3-data node \S+table\.mjs setup/);
  for (const [version, state, text] of [["0.2.0", "warn", /newer/], ["v0.1.18", "warn", /newer/], ["1.0.0-beta.1", "warn", /newer/], ["0.1.9", "warn", /older/], ["", "warn", /readable version/], ["0.1.17", "ok", /running/]]) {
    const c = await check("t3", { t3Version: async () => version });
    assert.equal(c.state, state, version);
    assert.match(c.text, text, version);
  }
});
test("no board, one, several, and another than the one from the settings", async () => {
  const none = await check("board", { boards: () => [] });
  assert.equal(none.state, "fail");
  assert.match(none.fix, /only charge.*cannot tell/);
  const several = await check("board", { loadConfig: missing, boards: () => [board(A), board(B)] });
  assert.equal(several.state, "warn");
  for (const serial of [A, B]) assert.ok(several.text.includes(serial));
  assert.equal((await check("board", { boards: () => [board(B), board(A)] })).state, "ok", "the settings name one of them");
  assert.equal((await check("board", { loadConfig: missing })).state, "ok");
  assert.match((await check("board", { boards: () => [board(B)] })).text, /is not connected, but another one is/);
});
test("missing parts of the speech recognition are only a note and get their names", async () => {
  for (const [extra, name] of [[{ whisper: () => null }, "mlx_whisper"], [{ hasFfmpeg: () => false }, "ffmpeg"], [{ hasModel: () => false }, "whisper-large-v3-turbo"]]) {
    const c = await check("speech", extra);
    assert.equal(c.state, "warn");
    assert.ok(c.text.includes(name), c.text);
  }
  assert.match((await check("speech", { arch: "x64" })).text, /Apple chip/);
});
test("missing settings are a note, broken ones a problem, a missing app a note", async () => {
  assert.equal((await check("settings", { loadConfig: missing })).state, "warn");
  const broken = await check("settings", { loadConfig: () => { throw new ConfigError("file_syntax", { line: 3, path: "/x" }, { code: "syntax" }); } });
  assert.equal(broken.state, "fail");
  assert.match(broken.text, /line 3/);
  assert.equal((await check("app", { app: () => null })).state, "warn");
  const open = await check("settings", { settingsOpen: () => true });
  assert.equal(open.state, "warn");
  assert.match(open.fix, /chmod 600/);
});
test("another system gets one clear message", async () => {
  assert.deepEqual((await checkAll(probe({ platform: "linux" }))).map((c) => [c.id, c.state]), [["system", "fail"]]);
});
test("every note and problem names a next step in every language, the code tells a problem", async () => {
  const bad = { nodeVersion: "22.0.0", loadConfig: missing, boards: () => [], t3Version: async () => null, isT3Home: () => false, whisper: () => null, app: () => null };
  for (const language of LANGUAGES) {
    const checks = await checkAll(probe(bad), createI18n(language));
    assert.equal(checks.length, 8);
    for (const c of checks) assert.ok(c.state !== "ok" && c.text && c.fix, `${language} ${c.id}`);
  }
  const said = [], run = (extra) => runDoctor({ probe: probe(extra), i18n: createI18n("en-US"), say: (text) => said.push(text) });
  assert.equal(await run(bad), 1);
  assert.match(said.at(-1), /4 problems/);
  assert.equal(await run({ hasModel: () => false }), 0);
  assert.match(said.at(-1), /No problem found/);
});
test("while start would refuse, the doctor never says that all is well", async () => {
  const settings = (extra) => ({ loadConfig: () => validate({ serial: A, noticeAccepted: 1, ...extra }) });
  for (const extra of [{ loadConfig: missing }, settings({ noticeAccepted: 0 }), settings({ serial: null }), { app: () => null }]) {
    const said = [];
    assert.equal(await runDoctor({ probe: probe(extra), i18n: createI18n("en-US"), say: (text) => said.push(text) }), 0);
    assert.match(said.at(-1), /cannot start yet/);
  }
  assert.match((await check("notice", { loadConfig: missing })).fix, /shows it after saving.*setup/);
  assert.equal(await check("notice", { loadConfig: () => { throw new ConfigError("file_syntax", { line: 3, path: "/x" }, { code: "syntax" }); } }), undefined);
  const notice = await check("notice", settings({ noticeAccepted: 0 }));
  assert.equal(notice.state, "warn");
  assert.match(notice.fix, /person.*\/notice\.mjs --accept/);
});
test("with settings only the folder that start uses counts", async () => {
  const folder = (t3Home, there) => check("t3_home", { loadConfig: () => validate({ serial: A, noticeAccepted: 1, t3Home }), isT3Home: (home) => home === there, t3CodeHome: there });
  for (const [t3Home, there, named] of [["/gone", `${HOME}/.t3`, "/gone"], [null, `${HOME}/.t3-desktop`, `${HOME}/.t3`]]) {
    const c = await folder(t3Home, there);
    assert.equal(c.state, "fail");
    assert.ok(c.text.includes(named) && c.fix.includes("setup"), c.text);
  }
  assert.equal((await folder("/data", "/data")).state, "ok");
  assert.equal((await folder(null, `${HOME}/.t3`)).state, "ok");
});
test("a USB query that fails becomes a problem and the other checks still run", async () => {
  const checks = await checkAll(probe({ boards: () => { throw Object.assign(new Error("SECRET"), { code: "ETIMEDOUT" }); } }));
  const c = checks.find(({ id }) => id === "board");
  assert.equal(checks.length, 8);
  assert.equal(c.state, "fail");
  assert.match(c.text, /ETIMEDOUT/);
  assert.doesNotMatch(c.text, /SECRET/);
});
test("the app is looked for only where no permission is needed", () => {
  assert.deepEqual(appPlaces("/Users/x"), ["/Users/x/Applications", "/Applications"].map((folder) => `${folder}/AI Table.app/Contents/Helpers/AI Table`));
});
test("a folder with T3's command but without its data is no data folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "table-doctor-"));
  try {
    mkdirSync(join(folder, "bin"));
    writeFileSync(join(folder, "bin/t3"), "", { mode: 0o755 });
    assert.equal(createProbe().isT3Home(folder), false);
    mkdirSync(join(folder, "userdata"));
    assert.equal(createProbe().isT3Home(folder), true);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

const ID = "11111111-2222-4333-8444-555555555555";
// T3 with several data folders. right: the one the running service uses.
function t3(right, extra = {}) {
  const calls = [];
  const auth = (home) => async (...args) => {
    calls.push([home, ...args]);
    return { stdout: args[0] === "issue" ? JSON.stringify({ sessionId: ID, token: `SECRET.${home}` }) : "" };
  };
  return { calls, probe: probe({ isT3Home: () => true, t3Auth: auth, accepts: async (token) => token === `SECRET.${right}`, ...extra }) };
}
const issued = (calls) => calls.filter((c) => c[1] === "issue").map((c) => c[0]);
const revoked = (calls) => calls.filter((c) => c[1] === "revoke").map((c) => c[0]);

test("folders are tried in order, and the one the service accepts wins", async () => {
  const order = ["/data/t3", `${HOME}/.t3`, `${HOME}/.t3-desktop`];
  for (const [i, right] of order.entries()) {
    const { calls, probe } = t3(right, { t3CodeHome: "/data/t3" });
    assert.deepEqual(await findT3(probe), { home: right, cli: `${right}/bin/t3`, version: "0.1.17" });
    assert.deepEqual(issued(calls), order.slice(0, i + 1));
    assert.deepEqual(revoked(calls), issued(calls));
  }
  const known = t3("/known", { t3CodeHome: "/data/t3" });
  await findT3(known.probe, { known: "/known" });
  assert.deepEqual(issued(known.calls), ["/known"], "the folder from the settings comes first");
});
test("the test access can only read, lives 2 minutes, and no folder means null", async () => {
  const { calls, probe } = t3("nobody");
  assert.equal(await findT3(probe), null);
  assert.deepEqual(calls.map((c) => c.slice(1)), [`${HOME}/.t3`, `${HOME}/.t3-desktop`].flatMap(() => [
    ["issue", "--scope", "orchestration:read", "--ttl", "2m", "--label", "Organics AI Table setup", "--json"], ["revoke", ID],
  ]));
  const off = t3("x", { t3Version: async () => null });
  assert.equal(await findT3(off.probe), null);
  assert.deepEqual(off.calls, [], "without a running T3 no access is issued");
  const none = t3("x", { isT3Home: () => false, t3CodeHome: "relative" });
  assert.equal(await findT3(none.probe), null);
  assert.deepEqual(none.calls, []);
});
test("the access is revoked after an error and after Ctrl+C, and a failed revoke is reported", async () => {
  const broken = t3("x", { isT3Home: (home) => home === `${HOME}/.t3`, accepts: async () => { throw new Error("SECRET"); } });
  assert.equal(await findT3(broken.probe), null);
  assert.equal(revoked(broken.calls).length, 1);

  const stop = new AbortController();
  const hanging = t3("x", { accepts: () => (setTimeout(() => stop.abort(), 5), new Promise(() => {})) });
  assert.equal(await findT3(hanging.probe, { signal: stop.signal }), null);
  assert.deepEqual([issued(hanging.calls).length, revoked(hanging.calls).length], [1, 1], "no second folder after Ctrl+C");

  let told = 0;
  const stuck = t3(`${HOME}/.t3`), auth = stuck.probe.t3Auth;
  stuck.probe.t3Auth = (home) => async (...args) => (args[0] === "revoke" ? Promise.reject(new Error("SECRET")) : auth(home)(...args));
  assert.equal((await findT3(stuck.probe, { notRevoked: () => told++ })).home, `${HOME}/.t3`);
  assert.equal(told, 1);
});
test("an access whose answer cannot be read, or that may exist after a killed command, is reported", async () => {
  const one = { isT3Home: (home) => home === `${HOME}/.t3` };
  const killed = Object.assign(new Error("t3"), { unsure: true });
  for (const [answer, told, back] of [
    [async () => ({ stdout: "not json" }), 1, 0], [async () => ({ stdout: JSON.stringify({ sessionId: "?", token: "SECRET" }) }), 1, 0],
    [async () => ({ stdout: JSON.stringify({ sessionId: ID, token: "" }) }), 0, 1], [async () => { throw killed; }, 1, 0], [async () => { throw new Error("t3"); }, 0, 0],
  ]) {
    let count = 0, revokes = 0;
    const p = probe({ ...one, t3Auth: () => async (name) => (name === "issue" ? answer() : revokes++), accepts: async () => true });
    assert.equal(await findT3(p, { notRevoked: () => count++ }), null);
    assert.deepEqual([count, revokes], [told, back]);
  }
});
