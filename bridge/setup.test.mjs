import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS, loadConfig, saveConfig, validate } from "./config.mjs";
import { createI18n, LANGUAGES } from "./i18n.mjs";
import { runSetup } from "./setup.mjs";

const A = "AA:BB:CC:DD:EE:01", B = "AA:BB:CC:DD:EE:02", PEER = "11111111-2222-4333-8444-555555555555";
const board = (serial) => ({ serial, port: "/dev/cu.usbmodem1" });

// A Mac of its own in a temporary folder. typed: answers by the start of the question, everything else gets Enter.
function mac({ config, typed = {}, answers, interactive = true, i18n = createI18n("en-US"), ...extra } = {}) {
  const home = mkdtempSync(join(tmpdir(), "table-setup-")), path = join(home, "settings/config.json"), said = [], asked = [], calls = [];
  if (typeof config === "string") saveConfig({}, path), writeFileSync(path, config);
  else if (config) saveConfig(config, path);
  const t3 = join(home, ".t3");
  const probe = {
    platform: "darwin", arch: "arm64", nodeVersion: "24.1.0", hostName: "Studio-Mac.local", home, configPath: path,
    loadConfig: (options) => loadConfig(path, options), saveConfig: (next) => (calls.push("save"), saveConfig(next, path)), boards: () => [board(A)],
    t3Version: async () => "0.1.17", t3Cli: (folder) => `${folder}/bin/t3`, isT3Home: (folder) => folder === t3, whisper: () => "/bin/mlx_whisper", hasFfmpeg: () => true, hasModel: () => true, app: () => null, settingsOpen: () => false,
    t3Auth: () => async (...args) => (calls.push(args[0]), { stdout: args[0] === "issue" ? JSON.stringify({ sessionId: PEER, token: "SECRET" }) : "" }), accepts: async () => true, ...extra,
  };
  let answersPath;
  if (answers !== undefined) writeFileSync(answersPath = join(home, "answers.json"), typeof answers === "string" ? answers : JSON.stringify(answers));
  const ask = async (question) => {
    asked.push(question);
    const key = Object.keys(typed).find((start) => question.startsWith(start));
    const value = Array.isArray(typed[key]) ? typed[key].shift() : typed[key];
    return typeof value === "function" ? value() : value === undefined ? "" : value;
  };
  return { path, said, asked, calls, probe, out: () => said.join("\n"), run: () => runSetup({ probe, i18n, say: (text) => said.push(text), ask, answersPath, interactive, signal: extra.signal }), saved: () => (existsSync(path) ? loadConfig(path) : null) };
}
const SAVE = { "Save this": "yes" };

test("Enter everywhere and a yes save English, the one board and the right folder, then the notice comes", async () => {
  const m = mac({ typed: SAVE });
  assert.equal(await m.run(), 0);
  assert.deepEqual(m.saved(), { ...DEFAULTS, serial: A });
  assert.deepEqual(m.calls, ["issue", "revoke", "save"]);
  assert.match(m.asked.at(-1), /ACCEPT/);
  assert.match(m.said.at(-1), /table\.mjs demo\n[^]*xcode-select --install[^]*build-app\.sh\n[^]*\/notice\.mjs --accept\n[^]*table\.mjs start/, "all steps in order");
  assert.ok(m.said.findIndex((s) => s === "Saved.") < m.said.findIndex((s) => /real commands/.test(s)), "saved before the notice");
  assert.doesNotMatch(m.out(), /SECRET/);
});
test("only the word yes saves, and a summary stands before it", async () => {
  for (const typed of [{}, { "Save this": "y" }, { "Save this": null }, { Number: null }, { "Name of": null }]) {
    const m = mac({ typed });
    assert.equal(await m.run(), 1);
    assert.equal(m.saved(), null);
    assert.match(m.said.at(-1), /nothing was saved/);
  }
  const m = mac({ typed: { "Save this": () => (assert.match(m.said.at(-1), new RegExp(`English \\(US\\)[^]*${A}[^]*Mac[^]*${m.path}`)), "yes") } });
  await m.run();
});
test("the last words name every step in every language", async () => {
  const typed = { "Save this": "yes", "Speichern?": "yes", "Salvare?": "yes", "¿Guardar?": "yes" };
  for (const language of LANGUAGES) {
    const m = mac({ typed, i18n: createI18n(language), config: { serial: A, language, noticeAccepted: 1 } });
    assert.equal(await m.run(), 0);
    assert.match(m.said.at(-1), /table\.mjs demo\n[^]*xcode-select --install[^]*build-app\.sh\n[^]*notice\.mjs --accept\n[^]*table\.mjs start/, language);
  }
});
test("the notice counts only when a person types the word", async () => {
  const yes = mac({ typed: { ...SAVE, "Type ACCEPT": "ACCEPT" } });
  await yes.run();
  assert.equal(yes.saved().noticeAccepted, 1);
  const no = mac({ typed: { ...SAVE, "Type ACCEPT": "no" } });
  assert.equal(await no.run(), 0);
  assert.deepEqual([no.saved().noticeAccepted, no.saved().serial], [0, A]);
});
test("the chosen language counts at once", async () => {
  const m = mac({ typed: { "Number [2]": "1", "Speichern?": "yes" } });
  assert.equal(await m.run(), 0);
  assert.equal(m.saved().language, "de");
  assert.match(m.out(), /Gespeichert/);
});
const FULL = {
  ...DEFAULTS, language: "it", serial: A, t3Home: "/data/t3", voiceName: "Anna", devices: { "studio mac": "Desk", "home-pc": "Home" }, peers: [PEER], noticeAccepted: 1,
  features: { ...DEFAULTS.features, voice: false }, approvals: { ...DEFAULTS.approvals, push: false, deploy: false }, presets: [{ name: "a", text: "b" }],
};
test("a second run keeps everything, also what is switched off, and asks for no notice", async () => {
  const m = mac({ config: FULL, isT3Home: () => true, typed: { Salvare: "yes" }, i18n: createI18n("it") });
  assert.equal(await m.run(), 0, m.out());
  assert.deepEqual(m.saved(), validate(FULL));
  assert.match(m.out(), /features\.voice, approvals\.push, approvals\.deploy/);
  assert.ok(!m.asked.some((question) => /ACCEPT/.test(question)));
});
test("what somebody edits while setup runs is kept", async () => {
  const m = mac({ config: { serial: A }, typed: { "Save this": () => (saveConfig({ ...m.saved(), approvals: { push: false } }, m.path), "yes") } });
  await m.run();
  assert.equal(m.saved().approvals.push, false);
});
test("a new name for this Mac replaces the old one and leaves the others", async () => {
  const m = mac({ config: FULL, isT3Home: () => true, typed: { "Nome di questo": ["a name that is too long", "Studio"], Salvare: "yes" }, i18n: createI18n("it") });
  assert.equal(await m.run(), 0);
  assert.deepEqual(m.saved().devices, { "studio mac": "Studio", "home-pc": "Home" });
});
test("broken settings are reported and stay as they are", async () => {
  for (const text of ['{ "serial": ', '{"features":{"push":true}}']) {
    const m = mac({ config: text, typed: SAVE });
    assert.equal(await m.run(), 1);
    assert.equal(readFileSync(m.path, "utf8"), text);
    assert.match(m.out(), /rename it/);
    assert.deepEqual(m.calls, []);
  }
});

test("boards: none stops, several are asked for and never guessed, the known one stays when unplugged", async () => {
  const none = mac({ boards: () => [], typed: SAVE });
  assert.equal(await none.run(), 1);
  assert.match(none.out(), /only charge/);
  const several = { boards: () => [board(A), board(B)] };
  const picked = mac({ ...several, typed: { "Number: ": ["", "3", "2"], ...SAVE } });
  assert.equal(await picked.run(), 0);
  assert.equal(picked.saved().serial, B);
  assert.equal(picked.asked.filter((q) => q === "Number: ").length, 3, "Enter and a wrong number choose nothing");
  const unplugged = mac({ config: { serial: B }, boards: () => [], typed: SAVE });
  await unplugged.run();
  assert.equal(unplugged.saved().serial, B);
  const replaced = mac({ config: { serial: B }, typed: { "Number [2]": ["", ""], ...SAVE } });
  await replaced.run();
  assert.equal(replaced.saved().serial, B, "Enter keeps the one from the settings");
  assert.match(replaced.out(), /not connected, but another one is/);
});
test("T3: not running, no folder and refused stop with different messages, a newer version goes on", async () => {
  for (const [extra, text] of [[{ t3Version: async () => null }, /not running/], [{ isT3Home: () => false }, /No data folder/], [{ accepts: async () => false }, /accepts access from none/]]) {
    const m = mac({ ...extra, typed: SAVE });
    assert.equal(await m.run(), 1);
    assert.match(m.out(), text);
    assert.equal(m.said.filter((s) => /not running|No data folder|accepts access from none/.test(s)).length, 1);
    assert.equal(m.saved(), null);
  }
  const newer = mac({ t3Version: async () => "0.3.0", typed: SAVE });
  assert.equal(await newer.run(), 0);
  assert.match(newer.out(), /newer than the tested/);
});
test("Ctrl+C during the test of T3 revokes the access and saves nothing", async () => {
  const stop = new AbortController();
  const m = mac({ signal: stop.signal, accepts: () => (stop.abort(), new Promise(() => {})), typed: SAVE });
  assert.equal(await m.run(), 1);
  assert.deepEqual(m.calls, ["issue", "revoke"]);
  assert.match(m.said.at(-1), /nothing was saved/);
  assert.equal(m.saved(), null);
});
test("speech recognition: source, size and license come first, commands only after a yes, nothing is run", async () => {
  const lacks = { whisper: () => null, hasModel: () => false };
  const no = mac({ ...lacks, typed: SAVE });
  await no.run();
  for (const part of [/pypi\.org/, /170 MB/, /huggingface\.co/, /1\.6 GB/, /MIT license/, /downloads none/]) assert.match(no.out(), part);
  assert.doesNotMatch(no.out(), /brew install/);
  assert.equal(no.saved().features.voice, true, "a no switches nothing off");
  const yes = mac({ ...lacks, typed: { ...SAVE, "Show the commands": "yes" } });
  await yes.run();
  const steps = yes.said.find((s) => /brew install/.test(s)).split("\n").slice(1).map((s) => s.trim());
  assert.equal(steps.length, 3);
  for (const step of steps.filter((s) => !s.startsWith("brew "))) {
    assert.match(step, /--exclude-newer \d{4}-\d\d-\d\d /, "the parts of the package are fixed by date");
    assert.match(step, / [\w-]+==\d+\.\d+\.\d+( |$)/, step);
  }
  assert.match(steps[2], /hf download mlx-community\/whisper-large-v3-turbo$/);
  assert.match(no.out(), /always give the newest state/);
  assert.match(no.out(), /page of the converted model names no license.*OpenAI/);
  const intel = mac({ ...lacks, arch: "x64", typed: SAVE });
  await intel.run();
  assert.ok(!intel.asked.some((q) => q.startsWith("Show the commands")));
});

test("an answers file fills in everything, saves only with save, and never accepts the notice", async () => {
  const answers = { language: "es", serial: B, deviceName: "Mesa", approvals: { push: false } };
  const both = { boards: () => [board(A), board(B)], interactive: false };
  const look = mac({ ...both, answers });
  assert.equal(await look.run(), 0);
  assert.equal(look.saved(), null);
  assert.match(look.out(), /"save": true/);
  const m = mac({ ...both, answers: { ...answers, save: true } });
  assert.equal(await m.run(), 0);
  assert.deepEqual(m.saved(), { ...DEFAULTS, language: "es", serial: B, devices: { "Studio-Mac": "Mesa" }, approvals: { ...DEFAULTS.approvals, push: false } });
  assert.deepEqual(m.asked, []);
  assert.match(m.out(), /notice\.mjs --accept/);
  const atTerminal = mac({ answers: { save: true }, typed: { "Type ACCEPT": "ACCEPT" } });
  await atTerminal.run();
  assert.equal(atTerminal.saved().noticeAccepted, 0, "also not when somebody sits at the terminal");
});
test("an answers file with something wrong changes nothing", async () => {
  const config = { serial: A, approvals: { push: false }, features: { peers: false } };
  for (const [answers, text] of [
    [{ noticeAccepted: 1 }, /"noticeAccepted", never a file/], [{ peers: [PEER] }, /"peers", never a file/],
    [{ approvals: { push: true } }, /"approvals\.push" is switched off/], [{ features: { peers: true } }, /"features\.peers" is switched off/],
    [{ langauge: "de" }, /"langauge" is not known/], [{ t3Home: "/x" }, /"t3Home" is not known/], [{ approvals: { psuh: false } }, /Answers file: "approvals\.psuh" is not/], [{ language: "fr" }, /Answers file: "language" must be one of/],
    [{ serial: B }, /is not connected/], [{ deviceName: "" }, /Answers file: "deviceName".*1 to 12/], [{ deviceName: 7 }, /1 to 12/], [{ save: "yes" }, /Answers file: "save" must be/],
    ["{\n  nope", /line 2/], ["[]", /JSON object/], ['{"approvals":{"git":false},"approvals":{}}', /Answers file: "approvals" is there more than once/],
  ]) {
    const m = mac({ config, interactive: false, answers: typeof answers === "string" ? answers : { save: true, ...answers } });
    assert.equal(await m.run(), 1, JSON.stringify(answers));
    assert.match(m.out(), text);
    assert.deepEqual(m.saved(), validate(config));
    assert.ok(!m.calls.includes("save"));
  }
  const german = mac({ interactive: false, i18n: createI18n("de"), answers: { approvals: { push: 1 } } });
  await german.run();
  assert.equal(german.out(), 'Antwortdatei: "approvals.push" muss true oder false sein');
  const unclear = mac({ boards: () => [board(A), board(B)], interactive: false, answers: { save: true } });
  assert.equal(await unclear.run(), 1);
  assert.match(unclear.out(), /not clear which display/);
});
test("an answers file cannot switch on what somebody switches off while setup runs", async () => {
  const m = mac({ config: { serial: A }, interactive: false, answers: { approvals: { push: false, git: true }, features: { voice: true }, save: true }, accepts: async () => (saveConfig({ ...m.saved(), approvals: { git: false }, features: { voice: false } }, m.path), true) });
  assert.equal(await m.run(), 0);
  assert.deepEqual([m.saved().approvals.push, m.saved().approvals.git, m.saved().features.voice], [false, false, false]);
});
test("Ctrl+C right before saving still saves nothing", async () => {
  const stop = new AbortController();
  const m = mac({ signal: stop.signal, interactive: false, answers: { save: true }, whisper: () => (stop.abort(), "/bin/mlx_whisper") });
  assert.equal(await m.run(), 1);
  assert.ok(!m.calls.includes("save"));
  assert.match(m.said.at(-1), /nothing was saved/);
});
test("a USB query that fails stops with a next step", async () => {
  const m = mac({ typed: SAVE, boards: () => { throw Object.assign(new Error("SECRET"), { code: "EPERM" }); } });
  assert.equal(await m.run(), 1);
  assert.match(m.out(), /EPERM[^]*plug it in again/);
});
test("without a terminal and without answers it refuses, in every language", async () => {
  for (const language of LANGUAGES) {
    const m = mac({ interactive: false, i18n: createI18n(language) });
    assert.equal(await m.run(), 1);
    assert.match(m.out(), /--answers/);
    assert.deepEqual(m.calls, []);
  }
});
test("a file that cannot be written is reported without the text of the error", async () => {
  const m = mac({ typed: SAVE, saveConfig: () => { throw Object.assign(new Error("SECRET"), { code: "EROFS" }); } });
  assert.equal(await m.run(), 1);
  assert.match(m.out(), /not saved \(EROFS\)/);
  assert.doesNotMatch(m.out(), /SECRET/);
});
