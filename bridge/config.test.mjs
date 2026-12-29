import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_PATH, ConfigError, DEFAULTS, loadConfig, saveConfig, savedTexts, saveLanguage, startSettings, t3CliOf, t3HomeOf, validate } from "./config.mjs";

const SERIAL = "AA:BB:CC:DD:EE:FF";
const PEER = "11111111-2222-4333-8444-555555555555";
const temp = () => join(mkdtempSync(join(tmpdir(), "table-config-")), "config.json");
const file = (text) => {
  const path = temp();
  writeFileSync(path, text);
  return path;
};
const mode = (path) => statSync(path).mode & 0o777;
const caught = (work) => {
  try {
    work();
  } catch (error) {
    assert.ok(error instanceof ConfigError, String(error));
    return error;
  }
  assert.fail("nothing was thrown");
};

test("defaults: English, everything enabled, notice not accepted, nothing owner-specific", () => {
  assert.deepEqual(DEFAULTS, {
    version: 1, language: "en-US", serial: null, t3Home: null, whisperPath: null, voiceName: null, devices: {},
    features: { approve: true, answer: true, stop: true, send: true, newTask: true, voice: true, peers: true },
    approvals: { read: true, write: true, run: true, install: true, git: true, push: true, deploy: true },
    peers: [], noticeAccepted: 0, presets: null,
  });
  assert.equal(CONFIG_PATH, join(homedir(), "Library/Application Support/Organics AI Table/config.json"));
});

test("missing keys come from the defaults, given values stay, defaults cannot be changed through a config", () => {
  const config = validate({ serial: SERIAL, features: { voice: false }, approvals: { push: false } });
  assert.deepEqual(config, { ...DEFAULTS, serial: SERIAL, features: { ...DEFAULTS.features, voice: false }, approvals: { ...DEFAULTS.approvals, push: false } });
  const fresh = validate({});
  fresh.features.stop = false;
  fresh.peers.push(PEER);
  fresh.devices.x = "y";
  assert.deepEqual(validate({}), DEFAULTS);
  assert.equal(DEFAULTS.features.stop, true);
});

test("all supported values are accepted", () => {
  for (const language of ["de", "en-US", "en-GB", "it", "es"]) assert.equal(validate({ language }).language, language);
  const full = {
    ...DEFAULTS, serial: SERIAL, t3Home: "/opt/t3", whisperPath: "/opt/bin/mlx_whisper", voiceName: "Mónica", devices: { "studio-pc": "Studio" },
    peers: [PEER], noticeAccepted: 1, presets: [{ name: "Go on", text: "Please continue.\nThen stop." }],
  };
  assert.deepEqual(validate(full), full);
  assert.deepEqual(validate({ presets: [] }).presets, []);
});

test("unknown keys and wrong values name the key and never the value", () => {
  const preset = { name: "Go", text: "Go on" };
  const cases = [
    [{ langauge: "de" }, "langauge"], [{ features: { fly: true } }, "features.fly"], [{ approvals: { sudo: true } }, "approvals.sudo"],
    [JSON.parse('{"__proto__": {}}'), "__proto__"], [{ constructor: 1 }, "constructor"],
    [{ version: 2 }, "version"], [{ version: "1" }, "version"], [{ language: "fr" }, "language"], [{ language: null }, "language"], [{ language: ["de"] }, "language"],
    [{ serial: "aa:bb:cc:dd:ee:ff" }, "serial"], [{ serial: ".*" }, "serial"], [{ serial: "" }, "serial"], [{ serial: [SERIAL] }, "serial"],
    [{ t3Home: "~/.t3" }, "t3Home"], [{ t3Home: 1 }, "t3Home"], [{ whisperPath: "mlx_whisper" }, "whisperPath"], [{ whisperPath: "/a\nb" }, "whisperPath"],
    [{ voiceName: "" }, "voiceName"], [{ voiceName: "-o/tmp/x" }, "voiceName"],
    [{ devices: [] }, "devices"], [{ devices: { "studio-pc": 5 } }, "devices.studio-pc"], [{ devices: { "studio-pc": "x".repeat(13) } }, "devices.studio-pc"],
    [{ features: null }, "features"], [{ features: [] }, "features"], [{ features: { stop: "false" } }, "features.stop"], [{ approvals: { push: 0 } }, "approvals.push"], [{ approvals: { push: null } }, "approvals.push"],
    [{ peers: "x" }, "peers"], [{ peers: [PEER, "x"] }, "peers[1]"], [{ noticeAccepted: true }, "noticeAccepted"], [{ noticeAccepted: 2 }, "noticeAccepted"],
    [{ presets: ["Go on"] }, "presets[0]"], [{ presets: {} }, "presets"], [{ presets: Array(8).fill(preset) }, "presets"], [{ presets: [preset, { name: "Go" }] }, "presets[1].text"],
    [{ presets: [{ ...preset, name: "x".repeat(27) }] }, "presets[0].name"], [{ presets: [{ ...preset, text: "x".repeat(2601) }] }, "presets[0].text"],
    [{ presets: [{ ...preset, run: "x" }] }, "presets[0].run"], [{ presets: [{ ...preset, text: " " }] }, "presets[0].text"],
  ];
  for (const [raw, key] of cases) {
    const error = caught(() => validate(raw));
    assert.deepEqual([error.code, error.key], ["invalid", key], JSON.stringify(raw));
    assert.ok(error.message.includes(key), error.message);
  }
  for (const raw of [null, [], "x", 1, undefined]) assert.equal(caught(() => validate(raw)).code, "invalid");
  assert.doesNotMatch(caught(() => validate({ serial: "GEHEIM" })).message, /GEHEIM/);
  // Something pasted in the wrong place must not end up in the log either.
  assert.doesNotMatch(caught(() => validate({ ["GEHEIM ".repeat(20)]: 1 })).message, /GEHEIM/);
  assert.doesNotMatch(caught(() => validate({ "a\u001b[31m": 1 })).message, /\u001b/);
});

test("broken JSON names the line and not the content", () => {
  const cases = [
    ['{\n  "language": "de",\n  "serial" "GEHEIM"\n}', 3], ['{\n  "language": GEHEIM\n}', 2], ['{\n\n  "version": 1,\n}\n', 4], ['{\n  "version": 1\n  "serial": null\n}', 3],
    ['{\n  "features": {\n    "stop": true,\n    "send": tru\n  }\n}', 4], ['{ "version": 1 }\nGEHEIM', 2], ['{\n  "serial": "GEHEIM\n}', 2], ['{\n  "peers": [\n    1,\n  ]\n}', 4],
    ["", 1], ['{\n  "version": 1\n\n', 2], ["{\n  'version': 1\n}", 2], ['{\n  "peers": [],\n  "x": "\\q"\n}', 3], ['{\n  "version": 01\n}', 2],
  ];
  for (const [text, line] of cases) {
    const error = caught(() => loadConfig(file(text)));
    assert.deepEqual([error.code, error.line], ["syntax", line], text);
    assert.match(error.message, new RegExp(`line ${line}\\b`));
    assert.doesNotMatch(`${error.message}${error.stack}${error.cause ?? ""}`, /GEHEIM/);
  }
});

test("missing and unreadable files are told apart, nothing continues with defaults", () => {
  const path = temp();
  const error = caught(() => loadConfig(path));
  assert.equal(error.code, "missing");
  assert.ok(error.message.includes(path));
  assert.equal(existsSync(path), false);
  mkdirSync(path);
  assert.equal(caught(() => loadConfig(path)).code, "unreadable");
  assert.equal(caught(() => loadConfig(file('{ "language": "fr" }'))).key, "language");
});

test("saving creates folder 0700 and file 0600, replaces atomically and leaves nothing behind", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "table-config-")), "Organics AI Table"), path = join(dir, "config.json");
  saveConfig({ serial: SERIAL }, path);
  assert.deepEqual([mode(dir), mode(path)], [0o700, 0o600]);
  assert.deepEqual(loadConfig(path), { ...DEFAULTS, serial: SERIAL });
  chmodSync(dir, 0o755);
  chmodSync(path, 0o644);
  const before = statSync(path).ino;
  saveConfig({ ...loadConfig(path), language: "de" }, path);
  assert.deepEqual([mode(dir), mode(path)], [0o700, 0o600]);
  assert.notEqual(statSync(path).ino, before); // a new file took its place, the old one was never half written
  assert.equal(loadConfig(path).language, "de");
  assert.deepEqual(readdirSync(dir), ["config.json"]);
});

test("an invalid config is never saved and a failed save leaves no temporary file", () => {
  const path = temp();
  saveConfig({ serial: SERIAL }, path);
  const text = readFileSync(path, "utf8");
  assert.equal(caught(() => saveConfig({ language: "fr" }, path)).key, "language");
  assert.equal(readFileSync(path, "utf8"), text);
  const blocked = temp();
  mkdirSync(join(blocked, "x"), { recursive: true });
  assert.throws(() => saveConfig({}, blocked));
  assert.deepEqual(readdirSync(join(blocked, "..")), ["config.json"]);
});

test("the serial comes from the config, --serial wins and is checked", () => {
  const path = file(JSON.stringify({ serial: SERIAL, language: "de" }));
  assert.equal(startSettings([], { path }).serial, SERIAL);
  const other = startSettings(["--serial", "AA:BB:CC:DD:EE:01"], { path });
  assert.equal(other.serial, "AA:BB:CC:DD:EE:01");
  assert.deepEqual([other.config.serial, other.config.language], [SERIAL, "de"]); // the override is never saved by accident
  for (const args of [["--serial"], ["--serial", "--guard"], ["--serial", "x"]]) assert.equal(caught(() => startSettings(args, { path })).key, "serial");
  assert.equal(caught(() => startSettings([], { path: file("{}") })).key, "serial");
});

test("only the demo runs without a file, and not with a broken one", () => {
  const args = ["--serial", SERIAL], path = temp();
  assert.equal(caught(() => startSettings(args, { path })).code, "missing");
  assert.deepEqual(startSettings(args, { path, demo: true }), { config: DEFAULTS, serial: SERIAL });
  assert.equal(caught(() => startSettings([], { path, demo: true })).key, "serial");
  assert.equal(caught(() => startSettings(args, { path: file("{"), demo: true })).code, "syntax");
  assert.equal(caught(() => startSettings(args, { path: file('{"x":1}'), demo: true })).key, "x");
});

test("T3 home is ~/.t3 unless configured", () => {
  assert.equal(t3HomeOf(validate({})), join(homedir(), ".t3"));
  assert.equal(t3HomeOf(validate({ t3Home: "/opt/t3" })), "/opt/t3");
});

test("a repeated key is an error, JSON.parse would silently keep the last one", () => {
  const cases = [
    ['{"approvals":{"push":false},"approvals":{"read":true}}', "approvals"], ['{"approvals":{"push":false,"push":true}}', "approvals.push"],
    ['{"features":{"stop":false,"\\u0073top":true}}', "features.stop"], ['{"\\u0066eatures":{"send":false},"language":"de","features":{}}', "features"],
    ['{"presets":[{"name":"a","text":"b"},{"name":"a","text":"b","text":"c"}]}', "presets[1].text"], ['{"devices":{"a":"x","a":"y"}}', "devices.a"],
    ['{"language":"de","language":"de"}', "language"], ['{"__proto__":1,"__proto__":1}', "__proto__"],
  ];
  for (const [text, key] of cases) {
    const error = caught(() => loadConfig(file(text)));
    assert.deepEqual([error.code, error.key], ["invalid", key], text);
    assert.match(error.message, /more than once|mehr als einmal/);
  }
  assert.doesNotMatch(caught(() => loadConfig(file('{"GEHEIM x":1,"GEHEIM x":2}'))).message, /GEHEIM/);
  // The same name in different objects, or as a value, is fine.
  const fine = { devices: { push: "push", read: "push" }, approvals: { push: false }, presets: [{ name: "name", text: "text" }, { name: "name", text: "text" }] };
  assert.deepEqual(loadConfig(file(JSON.stringify(fine))), validate(fine));
});

test("device labels that differ only in upper and lower case are an error", () => {
  const error = caught(() => validate({ devices: { "studio-pc": "A", "Studio-PC": "B" } }));
  assert.deepEqual([error.code, error.key], ["invalid", "devices.Studio-PC"]);
});

test("loading tightens the file to 0600 and refuses if that fails", () => {
  const path = file("{}");
  chmodSync(path, 0o644);
  loadConfig(path);
  assert.equal(mode(path), 0o600);
  chmodSync(path, 0o644);
  execFileSync("/usr/bin/chflags", ["uchg", path]); // a locked file cannot be changed, not even by its owner
  try {
    const error = caught(() => loadConfig(path));
    assert.equal(error.code, "permissions");
    assert.ok(error.message.includes("0600") && error.message.includes(path), error.message);
  } finally {
    execFileSync("/usr/bin/chflags", ["nouchg", path]);
  }
});

test("a UTF-8 byte order mark is accepted", () => {
  assert.equal(loadConfig(file('\ufeff{ "language": "de" }')).language, "de");
  assert.equal(caught(() => loadConfig(file('\ufeff{\n"language": de }'))).line, 2);
});

// The programs run with a temporary HOME, so the user's own settings are never touched.
const program = (name) => fileURLToPath(new URL(name, import.meta.url));
const homeWith = (text) => {
  const home = mkdtempSync(join(tmpdir(), "table-home-"));
  const dir = join(home, "Library/Application Support/Organics AI Table");
  mkdirSync(dir, { recursive: true });
  if (text !== undefined) writeFileSync(join(dir, "config.json"), text);
  return { ...process.env, HOME: home };
};
test("start and bridge end with code 1 and a clear text when settings or serial are missing or wrong", () => {
  for (const name of ["start.mjs", "bridge.mjs"]) {
    for (const [text, pattern] of [[undefined, /^No settings file: .*config\.json\nCreate it: node .*\/bridge\/table\.mjs setup$/], ["{}", /"serial"/], ["{\n\n", /line 1\b/], ['{"serial":"x"}', /"serial"/]]) {
      const { status, stdout, stderr } = spawnSync(process.execPath, [program(name), "--guard", "/nowhere"], { env: homeWith(text), encoding: "utf8", input: "", timeout: 10_000 });
      assert.equal(status, 1, `${name} ${text}`);
      assert.match(`${stdout}${stderr}`.trim(), pattern);
      assert.equal(`${stdout}${stderr}`.trim().split("\n").length, text === undefined ? 2 : 1); // the second line is the next step
    }
  }
});
test("an error speaks the language of the file, English if that is unknown", () => {
  const message = (text) => caught(() => loadConfig(file(text))).message;
  assert.equal(message('{"language":"de","features":{"stop":1}}'), 'Einstellungen: "features.stop" muss true oder false sein');
  assert.equal(message('{"language":"xx","features":{"stop":1}}'), 'Settings: "language" must be one of de, en-US, en-GB, it, es');
  assert.equal(message('{"language":"it","features":{"stop":"x"}}').includes('"features.stop"'), true);
  assert.equal(message("[]"), "Settings: the file must be an object in { }");
  assert.match(caught(() => startSettings([], { path: file('{"language":"de"}') })).message, /Seriennummer des Displays/);
  assert.match(message('{"language":"de"'), /not valid JSON, see line 1 /);
});
test("programs speak the saved language, and English without settings, whatever the system speaks", () => {
  assert.equal(savedTexts({ path: file('{"language":"de"}') }).t("button.back"), "Zurück");
  for (const path of [temp(), file("{"), file("{}")]) assert.equal(savedTexts({ path }).language, "en-US");
  const out = (text) => spawnSync(process.execPath, [program("app-texts.mjs")], { env: { ...homeWith(text), LANG: "de_DE.UTF-8", LC_ALL: "de_DE.UTF-8" }, encoding: "utf8" }).stdout.trimEnd().split("\n");
  assert.deepEqual(out('{"language":"de"}'), ["Die Anzeige wurde beendet.", "AI Table startet nicht.", "Beenden", "Schließen", "Neu starten"]);
  // The app has these in English for the case that this program does not run.
  const inApp = /return \{(".*")\}\nend texts/.exec(readFileSync(fileURLToPath(new URL("../app-macos/main.applescript", import.meta.url)), "utf8"))[1];
  assert.deepEqual(out(), JSON.parse(`[${inApp}]`));
});
test("an accepted bridge starts its guard, looks for the board and retries T3", async () => {
  const env = homeWith(), guard = join(env.HOME, "guard");
  writeFileSync(join(env.HOME, "Library/Application Support/Organics AI Table/config.json"), JSON.stringify({ serial: SERIAL, noticeAccepted: 1, whisperPath: "/nowhere" }));
  writeFileSync(guard, "#!/bin/sh\necho locked\nexec sleep 20\n", { mode: 0o755 });
  // T3 is never asked for real here.
  const child = spawn(process.execPath, ["--import", "data:text/javascript,globalThis.fetch=async()=>{throw new TypeError()}", program("bridge.mjs"), "--guard", guard], { env, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.end("FAKE.token");
  const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
  let out = "";
  child.stderr.on("data", (chunk) => (out += chunk));
  for await (const chunk of child.stdout) if ((out += chunk).includes("next try")) break;
  clearTimeout(timer);
  child.kill();
  for (const text of [/"whisperPath" is not a program/, /Display not found, still looking/, /T3 not reachable \(TypeError\)/, /next try/]) assert.match(out, text);
  assert.doesNotMatch(out, /FAKE/);
});
test("readOnly reads a file that others can read without changing it, everybody else repairs it", () => {
  const path = file('{"language":"de"}');
  chmodSync(path, 0o644);
  assert.equal(loadConfig(path, { readOnly: true }).language, "de");
  assert.equal(savedTexts({ path, readOnly: true }).language, "de");
  assert.equal(mode(path), 0o644);
  loadConfig(path);
  assert.equal(mode(path), 0o600);
});
test("the t3 command comes from the folder of T3, otherwise from ~/.local/bin", () => {
  const user = join(temp(), ".."), home = join(user, ".t3"), own = join(home, "bin/t3"), shared = join(user, ".local/bin/t3");
  assert.equal(t3CliOf(home, user), own);
  for (const path of [shared, own]) {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "#!/bin/sh\n", { mode: 0o755 });
    assert.equal(t3CliOf(home, user), path);
  }
});

test("saving the language keeps every other setting, also what was edited since the start", () => {
  const path = temp(), full = { ...DEFAULTS, language: "de", serial: SERIAL, devices: { "studio-pc": "Studio" }, approvals: { ...DEFAULTS.approvals, push: false }, peers: [PEER], noticeAccepted: 1 };
  saveConfig(full, path);
  saveLanguage("it", { path });
  assert.deepEqual(loadConfig(path), { ...full, language: "it" });
  saveConfig({ ...full, voiceName: "Anna" }, path);
  saveLanguage("en-GB", { path });
  assert.deepEqual(loadConfig(path), { ...full, voiceName: "Anna", language: "en-GB" });
  assert.equal(mode(path), 0o600);
});
test("a language that cannot be saved gives a readable error and leaves the file alone", () => {
  const broken = file('{ "language": "de", ');
  assert.equal(caught(() => saveLanguage("es", { path: broken })).code, "syntax");
  assert.equal(readFileSync(broken, "utf8"), '{ "language": "de", ');
  assert.equal(caught(() => saveLanguage("de", { path: temp() })).code, "missing");
  const path = temp(), dir = join(path, "..");
  saveConfig({ ...DEFAULTS, language: "de" }, path);
  assert.throws(() => saveLanguage("fr", { path }), ConfigError);
  assert.equal(loadConfig(path).language, "de");
  // The draft next to it gets a longer name, and this one leaves no room for that: reading works, writing does not.
  const long = join(dir, "x".repeat(240));
  writeFileSync(long, readFileSync(path), { mode: 0o600 });
  const error = caught(() => saveLanguage("en-US", { path: long }));
  assert.deepEqual([error instanceof ConfigError, error.code], [true, "not_saved"]);
  assert.match(error.message, /ENAMETOOLONG/);
  assert.equal(loadConfig(long).language, "de");
  // A folder where the file belongs: reading fails with something else than "missing"
  assert.notEqual(caught(() => saveLanguage("de", { path: dir, demo: true })).code, "missing");
});
test("the demo without a file makes none up", () => {
  const path = temp();
  saveLanguage("it", { path, demo: true });
  assert.equal(existsSync(path), false);
  saveConfig({ ...DEFAULTS, serial: SERIAL }, path);
  saveLanguage("it", { path, demo: true });
  assert.deepEqual([loadConfig(path).language, loadConfig(path).serial], ["it", SERIAL]);
});
