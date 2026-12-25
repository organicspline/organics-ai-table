// Every test has a Mac of its own: a temporary folder as home, and stand-ins for security, T3, plutil and mdfind.
// The real ones hold what a person really uses, so three things keep them out: HOME points to a trap folder before the program
// is loaded, createUninstallProbe() refuses in a test, and the stand-ins fail for every program and path they do not know.
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "uninstall-test-"))), trap = join(root, "trap"), realHome = homedir();
mkdirSync(trap);
process.env.HOME = trap;
process.env.NODE_TEST_CONTEXT ??= "alone"; // node uninstall.test.mjs, without --test
const { CONFIG_PATH, saveConfig } = await import("./config.mjs");
const { createI18n, LANGUAGES } = await import("./i18n.mjs");
const { main } = await import("./table.mjs");
const { createUninstallProbe, DELETE, keychainAccounts, RUNNING, runUninstall, T3_LABELS } = await import("./uninstall.mjs");
after(() => {
  assert.deepEqual(readdirSync(trap), [], "something was written into the home folder");
  rmSync(root, { recursive: true });
});

const NAME = "Organics AI Table", OURS = "io.github.organicspline.ai-table", FOREIGN = "com.example.other", CLONE = "/clone";
const P1 = "11111111-2222-4333-8444-555555555555", P2 = "22222222-2222-4333-8444-555555555555", S = (n) => `${n}0000000-2222-4333-8444-555555555555`;
const session = (n, label, more = {}) => ({ sessionId: S(n), client: { label, deviceType: "unknown" }, issuedAt: "2026-12-24T10:00:00.000Z", ...more });
const entry = (service, account, kind = "genp") => `keychain: "/x/login.keychain-db"\nversion: 512\nclass: "${kind}"\nattributes:\n    0x00000007 <blob>="${service}"\n    "acct"<blob>="${account}"\n    "svce"<blob>="${service}"\n    "type"<uint32>=<NULL>\n`;

// Everything below home, folders with a slash at the end. Links are not followed.
const tree = (dir, at = "") => readdirSync(join(dir, at)).sort().flatMap((name) => {
  const path = join(at, name), info = lstatSync(join(dir, path));
  return info.isDirectory() ? [`${path}/`, ...tree(dir, path)] : [path];
});

function mac({ sessions = [], keys = [], config = { peers: [P1] }, on = () => {}, t3 = ".t3", change = {} } = {}) {
  const home = mkdtempSync(join(root, "mac-")), said = [], asked = [], calls = [], removed = [];
  const put = (path, text = "x") => (mkdirSync(dirname(join(home, path)), { recursive: true }), writeFileSync(join(home, path), text), join(home, path));
  const folder = "Library/Application Support/Organics AI Table", configPath = join(home, folder, "config.json");
  if (config) saveConfig(config, configPath);
  mkdirSync(join(home, "tmp"));
  const app = (path, { id = OURS, clone = CLONE } = {}) => (put(`${path}/Contents/Info.plist`, JSON.stringify({ CFBundleIdentifier: id, OrganicsCloneFolder: clone })), put(`${path}/Contents/Helpers/AI Table`), join(home, path));
  const state = { sessions, keys, spotlight: "" };
  const inside = (path) => assert.ok(path.startsWith(home + sep), `outside of the test: ${path}`);
  const remove = (work) => (path) => (inside(path), on("remove", path), removed.push(path), calls.push(["remove", path]), work(path));
  const programs = {
    "/usr/bin/plutil"([extract, key, raw, o, dash, file]) {
      assert.deepEqual([extract, raw, o, dash], ["-extract", "raw", "-o", "-"]);
      inside(file);
      const value = existsSync(file) ? JSON.parse(readFileSync(file, "utf8"))[key] : undefined;
      return value === undefined ? { code: 1, out: "error" } : { code: 0, out: `${value}\n` };
    },
    "/usr/bin/mdfind": () => ({ code: 0, out: state.spotlight }),
    "/usr/bin/security"([command, ...args]) {
      const has = (key) => key.service === NAME && (args[3] === undefined || key.id === args[3]);
      if (command === "dump-keychain") return assert.deepEqual(args, []), { code: 0, out: state.keys.map((key) => entry(key.service, key.id)).join("") };
      assert.deepEqual([args[0], args[1]], ["-s", NAME]);
      if (command === "find-generic-password") return assert.equal(args.length, 2, "never asks for the secret"), { code: state.keys.some(has) ? 0 : 44, out: "" };
      assert.equal(command, "delete-generic-password");
      assert.deepEqual([args.length, args[2]], [4, "-a"], "deletes only one certain entry");
      const at = state.keys.findIndex(has);
      if (at < 0) return { code: 44, out: "" };
      state.keys.splice(at, 1);
      return { code: 0, out: "" };
    },
  };
  const probe = {
    platform: "darwin", home, temp: join(home, "tmp"), configPath, clone: CLONE, t3CodeHome: undefined,
    apps: [join(home, "Applications/AI Table.app"), join(home, "All/AI Table.app")],
    isT3Home: (path) => path === join(home, t3),
    t3Auth: (path) => async (command, ...args) => {
      assert.equal(path, join(home, t3));
      calls.push(["t3", command, ...args]);
      const instead = on(`t3 ${command}`, args);
      if (instead) return instead;
      if (command === "list") return assert.deepEqual(args, ["--json"]), { stdout: JSON.stringify(state.sessions) };
      assert.equal(command, "revoke");
      state.sessions = state.sessions.filter((one) => one.sessionId !== args[0]);
      return { stdout: "" };
    },
    async run(program, args) {
      assert.ok(Object.hasOwn(programs, program), `a real program: ${program}`);
      calls.push([program, ...args]);
      return on(args[0], args) ?? programs[program](args);
    },
    ...Object.fromEntries(Object.entries(DELETE).map(([name, work]) => [name, remove(work)])), ...change,
  };
  const run = async ({ answer = "yes", interactive = true, busy = async () => false, language = "en-US", ...more } = {}) => {
    said.length = asked.length = 0;
    const code = await runUninstall({ probe, i18n: createI18n(language), say: (text) => said.push(text), interactive, busy, ask: async (question) => (asked.push(question), typeof answer === "function" ? answer() : answer), ...more });
    return { code, out: said.join("\n") };
  };
  return { home, folder, configPath, put, app, state, said, asked, calls, removed, run, probe, tree: () => tree(home) };
}
const key = (id, service = NAME) => ({ id, service });
const BACKUP = "2026-12-24T17-45-00-AABBCCDDEE01";

// Everything the project writes, and next to each thing something foreign.
function full(options) {
  const m = mac({
    sessions: [...T3_LABELS.map((label, i) => session(i + 1, label)), session(7, "Organics AI Table 2"), session(8, "organics ai table"), session(9, undefined), session(6, "Phone")],
    keys: [key(P1), key(P2), key(P1, "Other program"), key(P1, "Organics AI Table 2")], ...options,
  });
  m.app("Applications/AI Table.app");
  m.app("Applications/.ai-table.Ab12Cd/old.app");
  for (const path of [`config.json.${P1}.tmp`, "tools/esptool-91ed98320f1f", "tools/esptool-91ed98320f1f.123.tmp", `backup/${BACKUP}.bin`, `backup/${BACKUP}.json`, "backup/unfinished-AABBCCDDEE01.json"]) m.put(`${m.folder}/${path}`);
  m.put("Library/Logs/organics-ai-table.log");
  m.put("tmp/ai-table-Ab12Cd/ton.wav");
  m.put("tmp/organics-flash-Ab12Cd/part-0.bin");
  m.put("tmp/organics-lvgl-0123456789ab.a");
  m.put("tmp/organics-lvgl-Ab12Cd/core-lv_obj.c.o");
  m.app("Applications/Other.app", { id: FOREIGN });
  m.app("All/AI Table.app", { id: FOREIGN });
  m.app("Applications/.ai-table.Zz12Cd/old.app", { id: FOREIGN });
  for (const path of ["Library/Logs/other.log", "Library/Application Support/Other/config.json", "tmp/ai-table-Zz12Cd/thesis.txt", "tmp/ai-table-notes/ton.wav", "tmp/organics-lvgl-mine.a", ".t3/userdata/x"]) m.put(path);
  mkdirSync(join(m.home, "tmp/ai-table-Em12ty"));
  return m;
}
const KEPT = [
  ".t3/", ".t3/userdata/", ".t3/userdata/x", "All/", "All/AI Table.app/", "All/AI Table.app/Contents/", "All/AI Table.app/Contents/Helpers/", "All/AI Table.app/Contents/Helpers/AI Table", "All/AI Table.app/Contents/Info.plist",
  "Applications/", ...["Applications/.ai-table.Zz12Cd/old.app/", "Applications/Other.app/"].flatMap((app) => [...(app.includes("old") ? ["Applications/.ai-table.Zz12Cd/"] : []), app, `${app}Contents/`, `${app}Contents/Helpers/`, `${app}Contents/Helpers/AI Table`, `${app}Contents/Info.plist`]),
  "Library/", "Library/Application Support/", "Library/Application Support/Other/", "Library/Application Support/Other/config.json", "Library/Logs/", "Library/Logs/other.log",
  "tmp/", "tmp/ai-table-Em12ty/", "tmp/ai-table-Zz12Cd/", "tmp/ai-table-Zz12Cd/thesis.txt", "tmp/ai-table-notes/", "tmp/ai-table-notes/ton.wav", "tmp/organics-lvgl-mine.a",
];

test("a test can never reach the real Mac", async () => {
  assert.ok(CONFIG_PATH.startsWith(trap) && !CONFIG_PATH.startsWith(realHome + sep), "the program would use the real home folder");
  assert.throws(() => createUninstallProbe(), /never use the real Mac/);
  await assert.rejects(runUninstall({ i18n: createI18n("en-US"), say() {}, ask: assert.fail, interactive: true, busy: async () => false }), /never use the real Mac/);
  const m = mac();
  await assert.rejects(m.probe.run("/bin/rm", []), /a real program/);
  assert.throws(() => m.probe.removeFile(join(realHome, "x")), /outside of the test/);
});

test("a yes deletes everything of the project with --with-backups, and nothing else", async () => {
  const m = full(), { code, out } = await m.run({ withBackups: true });
  assert.equal(code, 0, out);
  assert.deepEqual(m.tree(), KEPT);
  assert.deepEqual(m.state.sessions.map((one) => one.sessionId), [S(7), S(8), S(9), S(6)]);
  assert.deepEqual(m.state.keys, [key(P1, "Other program"), key(P1, "Organics AI Table 2")]);
  assert.match(out, /Done\. Everything/);
});
test("the backups stay without --with-backups, and it says where", async () => {
  const m = full(), { code, out } = await m.run(), backup = `${m.folder}/backup/`;
  assert.equal(code, 0, out);
  assert.deepEqual(m.tree().filter((path) => path.startsWith(m.folder)), [`${m.folder}/`, backup, `${backup}${BACKUP}.bin`, `${backup}${BACKUP}.json`, `${backup}unfinished-AABBCCDDEE01.json`]);
  const before = m.said.slice(0, -2).join("\n");
  assert.ok(before.includes(`backups in ${join(m.home, m.folder, "backup")}\n`));
  assert.match(before, /table\.mjs uninstall --with-backups/);
});
test("without the word yes nothing is deleted, and every deleted thing stood in the list before the question", async () => {
  for (const answer of [null, "", "y", "YES", "yes please", "no"]) {
    const m = full(), before = m.tree(), { code, out } = await m.run({ answer, withBackups: true });
    assert.deepEqual([code, m.tree(), m.state.keys.length, m.state.sessions.length, m.removed], [1, before, 4, 8, []], String(answer));
    assert.match(out, /Stopped, nothing was deleted\.$/);
    assert.ok(!m.calls.some((call) => call.includes("revoke") || call.includes("delete-generic-password")));
  }
  const m = full();
  let list;
  await m.run({ withBackups: true, answer: () => ((list = m.said.join("\n")), "yes") });
  assert.ok(m.removed.length >= 14);
  for (const path of m.removed) assert.ok(list.includes(path), path);
  for (const id of [P1, P2]) assert.ok(list.includes(`"${NAME}" with the access to the computer ${id}`));
  for (const label of T3_LABELS) assert.ok(list.includes(`"${label}" from 2026-12-24 10:00 UTC`), label);
  assert.match(list, /second copy of this project[^]*This stays:[^]*firmware on the display[^]*flash --restore[^]*project folder[^]*\/clone/);
});
test("without a terminal it does not even look, and an end by Ctrl+C deletes nothing", async () => {
  const m = full(), { code, out } = await m.run({ interactive: false, busy: assert.fail });
  assert.deepEqual([code, m.calls, m.removed, m.asked], [1, [], [], []]);
  assert.match(out, /needs a person at a terminal/);
  const stopped = await m.run({ signal: AbortSignal.abort() });
  assert.deepEqual([stopped.code, m.removed], [1, []]);
  assert.match(stopped.out, /Stopped, nothing was deleted\.$/);
});
test("it refuses while the display runs, also when it was started during the question", async () => {
  const m = full(), first = await m.run({ busy: async () => true });
  assert.deepEqual([first.code, m.calls, m.asked], [1, [], []]);
  assert.match(first.out, /Quit the app "AI Table" first[^]*Ctrl\+C/);
  const unknown = await m.run({ busy: async (pattern, answer) => answer });
  assert.deepEqual([unknown.code, m.calls, m.asked], [1, [], []]);
  assert.match(unknown.out, /does not say whether the display is still running/);
  let times = 0;
  const second = await m.run({ busy: async (pattern) => (assert.equal(pattern, RUNNING), times++ > 0) });
  assert.deepEqual([second.code, m.removed, m.asked.length], [1, [], 1]);
  const running = new RegExp(RUNNING);
  for (const line of ["node bridge.mjs --serial x", "/n/node start.mjs --node /n", "node /a/table.mjs demo", "node table.mjs flash", "node table.mjs setup", "node peers.mjs confirm", "/Users/x/Desktop/AI Table.app/Contents/MacOS/applet", "bash app-macos/build-app.sh"]) assert.match(line, running);
  for (const line of ["node /a/bridge/table.mjs uninstall", "node /a/bridge/table.mjs doctor"]) assert.doesNotMatch(line, running);
});

test("the app goes only with our id, and it says when it comes from another folder", async () => {
  const m = mac({ config: null });
  const app = m.app("Applications/AI Table.app", { clone: "/somewhere/else" });
  m.app("All/AI Table.app", { id: `${OURS}.other` });
  m.state.spotlight = `${app}\n/Users/x/Desktop/AI Table.app\n`;
  const { code, out } = await m.run();
  assert.equal(code, 0, out);
  assert.deepEqual(m.removed, [app]);
  assert.match(out, /not built from this project folder, but from: \/somewhere\/else/);
  assert.match(out, /does not belong to this project: .*All\/AI Table\.app/);
  assert.match(out, /Another "AI Table" app.*\/Users\/x\/Desktop\/AI Table\.app/);
  assert.equal(out.split(app).length, 2, "the app in the list is not also another one");
});
test("an app that was replaced during the question stays", async () => {
  const m = mac({ config: null });
  m.app("Applications/AI Table.app");
  const { code, out } = await m.run({ answer: () => (m.app("Applications/AI Table.app", { id: FOREIGN }), "yes") });
  assert.deepEqual([code, m.removed], [1, []]);
  assert.match(out, /still there:\n- App: .*\(CHANGED\)/);
});
// What changes on the disk while the person reads the list.
const during = async (m, change, options) => m.run({ ...options, answer: () => (change(), "yes") });
test("what became a link during the question is not followed", async () => {
  const m = mac({ config: null }), log = m.put("Library/Logs/organics-ai-table.log");
  const { code, out } = await during(m, () => (renameSync(dirname(log), join(m.home, "elsewhere")), symlinkSync(join(m.home, "elsewhere"), dirname(log))));
  assert.deepEqual([code, m.removed, existsSync(join(m.home, "elsewhere/organics-ai-table.log"))], [1, [], true]);
  assert.match(out, /Log: .*\(CHANGED\)/);
});
test("a folder that took the place of a file during the question is not touched", async () => {
  const m = mac({ config: null }), log = m.put("Library/Logs/organics-ai-table.log");
  const { code, out } = await during(m, () => (rmSync(log), mkdirSync(log)));
  assert.deepEqual([code, m.removed, existsSync(log)], [1, [], true]);
  assert.match(out, /Log: .*\(CHANGED\)/);
});
test("a file that came into one of our folders during the question stays, and the folder too", async () => {
  const m = mac({ config: {} });
  m.put(`${m.folder}/tools/esptool-91ed98320f1f`);
  m.put("tmp/ai-table-Ab12Cd/ton.wav");
  m.app("Applications/.ai-table.Ab12Cd/old.app");
  const mine = [`${m.folder}/tools/mine.txt`, "tmp/ai-table-Ab12Cd/mine.txt", "Applications/.ai-table.Ab12Cd/mine.txt"];
  const { code, out } = await during(m, () => mine.forEach((path) => m.put(path)));
  assert.equal(code, 1);
  for (const path of mine) assert.ok(existsSync(join(m.home, path)) && out.slice(out.indexOf("still there:")).includes(dirname(join(m.home, path))), path);
});
test("half an app and a leftover with half an app are named, not deleted", async () => {
  const m = mac({ config: null });
  m.put("Applications/AI Table.app/Contents/Helpers/AI Table");
  m.app("Applications/.ai-table.Ab12Cd/old.app");
  m.put("Applications/.ai-table.Ab12Cd/new.app/Contents/x");
  mkdirSync(join(m.home, "Applications/.ai-table.Em12ty"));
  const { code, out } = await m.run();
  assert.deepEqual([code, m.removed, m.asked], [1, [], []]);
  for (const name of ["AI Table.app", ".ai-table.Ab12Cd", ".ai-table.Em12ty"]) assert.ok(out.includes(`Look at it yourself: ${join(m.home, "Applications", name)}\n`), name);
  assert.match(out, /the next build puts it back/);
});
test("the same project folder under another name is not another one", async () => {
  const m = mac({ config: null, change: { clone: join(root, "real-clone") } });
  mkdirSync(join(root, "real-clone"), { recursive: true });
  symlinkSync(join(root, "real-clone"), join(root, "linked-clone"));
  m.app("Applications/AI Table.app", { clone: join(root, "linked-clone") });
  assert.doesNotMatch((await m.run()).out, /not built from this project folder/);
});
test("links are not followed: neither to a file, nor to an app, nor through a folder", async () => {
  const outside = (m, path) => m.put(`elsewhere/${path}`);
  for (const [name, make] of Object.entries({
    settings: (m) => (outside(m, "config.json"), mkdirSync(join(m.home, m.folder), { recursive: true }), symlinkSync(join(m.home, "elsewhere/config.json"), m.configPath)),
    folder: (m) => (outside(m, "config.json"), outside(m, "tools/esptool-91ed98320f1f"), mkdirSync(dirname(join(m.home, m.folder)), { recursive: true }), symlinkSync(join(m.home, "elsewhere"), join(m.home, m.folder))),
    app: (m) => (m.app("elsewhere/AI Table.app"), mkdirSync(join(m.home, "Applications")), symlinkSync(join(m.home, "elsewhere/AI Table.app"), join(m.home, "Applications/AI Table.app"))),
    applications: (m) => (m.app("elsewhere/AI Table.app"), symlinkSync(join(m.home, "elsewhere"), join(m.home, "Applications"))),
    logs: (m) => (outside(m, "organics-ai-table.log"), mkdirSync(join(m.home, "Library")), symlinkSync(join(m.home, "elsewhere"), join(m.home, "Library/Logs"))),
  })) {
    const m = mac({ config: null });
    make(m);
    const before = m.tree(), { code, out } = await m.run();
    assert.deepEqual([code, m.tree(), m.removed], [1, before, []], name);
    assert.match(out, /This is a link, and what it points to is not touched/, name);
  }
});
test("a link inside a deleted app goes without what it points to", async () => {
  const m = mac({ config: null }), app = m.app("Applications/AI Table.app");
  m.put("photos/one.jpg");
  symlinkSync(join(m.home, "photos"), join(app, "Contents/photos"));
  assert.equal((await m.run()).code, 0);
  assert.ok(existsSync(join(m.home, "photos/one.jpg")) && !existsSync(app));
});
test("foreign files in the project's folders stay, and with them these folders", async () => {
  const m = mac();
  for (const path of ["notes.txt", "config.json.old", "tools/esptool", "tools/esptool-91ed98320f1f", "backup/mine.bin", `backup/${BACKUP}.bin`]) m.put(`${m.folder}/${path}`);
  const { code, out } = await m.run({ withBackups: true });
  assert.equal(code, 0, out);
  assert.deepEqual(m.tree().filter((path) => path.startsWith(`${m.folder}/`)).map((path) => path.slice(m.folder.length + 1)), ["", "backup/", "backup/mine.bin", "config.json.old", "notes.txt", "tools/", "tools/esptool"]);
  for (const name of ["notes.txt", "tools/esptool\n", "backup/mine.bin"]) assert.ok(out.includes(`Not from this project, so its folder stays too: ${join(m.home, m.folder)}/${name}`), name);
});

test("broken settings do not stop it, and it says what nobody knows now", async () => {
  for (const text of ["{ broken", '{"version": 1, "nonsense": true}']) {
    const m = full({ keys: [] });
    writeFileSync(m.configPath, text);
    const { code, out } = await m.run({ withBackups: true });
    assert.equal(code, 0, out);
    assert.deepEqual(m.tree(), KEPT);
    assert.match(out, /nobody knows which T3 folder[^]*T3CODE_HOME=[^]*If you had confirmed other computers/);
  }
});
test("for every other computer it says how to end the access there, also for one that left the settings", async () => {
  const m = mac({ keys: [key(P2)] }), { out } = await m.run();
  assert.ok(out.includes(`coupled with this display: ${P1}, ${P2}\n`), out);
  assert.match(out, /on each one: Open the settings of T3 Code[^]*Authorized clients[^]*revoke "Organics AI Table"/);
  assert.doesNotMatch((await mac({ config: {} }).run()).out, /Authorized clients/);
});
test("a keychain entry with our name but without the id of a computer stays", async () => {
  const m = mac({ keys: [key("someone@example.com"), key(P1), key(P1)] }), { code, out } = await m.run();
  assert.equal(code, 0, out);
  assert.deepEqual(m.state.keys, [key("someone@example.com")]);
  assert.match(out, /named "Organics AI Table" that this project did not make/);
});
test("the list of the keychain is read without mixing up entries", () => {
  assert.deepEqual(keychainAccounts(entry("Other", P2) + entry(NAME, P1) + entry(NAME, P1) + entry(NAME, S(3), "inet") + entry(`${NAME} 2`, S(4)) + entry(NAME, "")), [P1, ""]);
  assert.deepEqual(keychainAccounts(""), []);
});
test("a search in the keychain that fails is not taken for an empty one", async () => {
  // "security" ends with 44 for that too, here for every search and every deletion.
  const m = mac({ keys: [key(P1)], on: (step) => (/^(find|delete)-generic-password$/.test(step) ? { code: 44, out: "" } : undefined) }), { code, out } = await m.run();
  assert.equal(code, 1);
  assert.match(out, new RegExp(`still there:\\n- Keychain entry .*${P1}`));
  assert.match((await mac({ on: (step) => (step === "dump-keychain" ? { code: 1, out: "" } : undefined) }).run()).out, /still there:\n- The keychain entries .* are not readable/);
});

test("when one step fails the others still run, and it says what is left and how to remove it", async () => {
  const failing = {
    "t3 list": [(step) => { if (step === "t3 list") throw new Error("SECRET"); }, /accesses in .*\.t3 are not readable[^]*auth session list\n.*Organics AI Table setup.*revoke <session-id>/],
    "t3 list without sense": [(step) => (step === "t3 list" ? { stdout: "SECRET" } : undefined), /accesses in .*\.t3 are not readable/],
    "t3 revoke": [(step, args) => { if (step === "t3 revoke" && args[0] === S(1)) throw new Error("SECRET"); }, new RegExp(`T3CODE_HOME=\\S+/\\.t3 \\S+/\\.t3/bin/t3 auth session revoke ${S(1)}`)],
    "t3 revoke that does nothing": [(step, args) => (step === "t3 revoke" && args[0] === S(1) ? { stdout: "" } : undefined), new RegExp(`auth session revoke ${S(1)}`)],
    "t3 access without a client": [(step) => (step === "t3 list" ? { stdout: JSON.stringify([{ sessionId: S(1), label: NAME }]) } : undefined), /accesses in .*\.t3 are not readable/],
    "t3 access without a usual id": [(step) => (step === "t3 list" ? { stdout: JSON.stringify([session(1, NAME, { sessionId: "--all" })]) } : undefined), /accesses in .*\.t3 are not readable/],
    "keychain search": [(step) => (step === "dump-keychain" ? { code: 1, out: "SECRET" } : undefined), /keychain entries named "Organics AI Table" are not readable[^]*Keychain Access/],
    "keychain list": [(step) => (step === "dump-keychain" ? { code: 0, out: "new format" } : undefined), /keychain entries named "Organics AI Table" are not readable/],
    "keychain delete": [(step, args) => (step === "delete-generic-password" && args[4] === P1 ? { code: 128, out: "" } : undefined), new RegExp(`Keychain Access[^\\n]*${P1}`)],
    app: [(step, path) => { if (step === "remove" && path.endsWith("/AI Table.app")) throw Object.assign(new Error(), { code: "EPERM" }); }, /App: .*AI Table\.app \(EPERM\)\n.*Trash: .*AI Table\.app/],
    settings: [(step, path) => { if (step === "remove" && path.endsWith("config.json")) throw Object.assign(new Error(), { code: "EACCES" }); }, /Settings: .*config\.json \(EACCES\)/],
  };
  const all = full();
  await all.run({ withBackups: true });
  for (const [name, [on, expected]] of Object.entries(failing)) {
    const m = full({ on }), { code, out } = await m.run({ withBackups: true }), end = out.slice(out.lastIndexOf("still there:"));
    assert.equal(code, 1, name);
    assert.match(end, expected, name);
    assert.doesNotMatch(out, /SECRET|Done\./, name);
    const rest = m.tree().filter((path) => !KEPT.includes(path)).filter((path) => !(name === "app" && path.startsWith("Applications/AI Table.app/")) && !(name === "settings" && [`${m.folder}/`, `${m.folder}/config.json`].includes(path)));
    assert.deepEqual(rest, [], name);
    if (!name.startsWith("t3")) assert.equal(m.state.sessions.length, 4, name);
    if (name.startsWith("t3 revoke")) assert.equal(m.state.sessions.length, 5, name);
    if (!name.startsWith("keychain")) assert.equal(m.state.keys.length, 2, name);
    if (name === "keychain delete") assert.equal(m.state.keys.length, 3, name);
  }
});
test("a second run finds nothing, asks nothing and is fine", async () => {
  const m = full();
  await m.run({ withBackups: true });
  const before = m.tree(), { code, out } = await m.run({ withBackups: true });
  assert.deepEqual([code, m.asked, m.tree()], [0, [], before]);
  assert.match(out, /There was nothing to delete\.$/);
});
test("without T3 on this Mac it says that it could not look there", async () => {
  const m = mac({ change: { isT3Home: () => false } }), { code, out } = await m.run();
  assert.equal(code, 0);
  assert.match(out, /No T3 was found/);
});

test("the list in this program holds what the others write", () => {
  const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
  const names = readdirSync(new URL(".", import.meta.url)).filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs") && name !== "uninstall.mjs");
  const labels = names.flatMap((name) => [...source(name).matchAll(/(?:"--label", |\blabel: |client_label: )"(Organics[^"]*)"/g)].map((found) => found[1]));
  assert.deepEqual([...new Set(labels)].sort(), [...T3_LABELS].sort());
  assert.ok(source("../app-macos/build-app.sh").includes(`CFBundleIdentifier -string ${OURS} `));
  assert.deepEqual([...new Set(source("../app-macos/main.applescript").match(/~\/Library\/[\w/.-]+/g))], ["~/Library/Logs/organics-ai-table.log"]);
  // A new place where the program writes must be looked at here too.
  const writes = names.filter((name) => /\b(writeFile(Sync)?|mkdir(Sync)?|mkdtemp(Sync)?|appendFile(Sync)?|createWriteStream|copyFile(Sync)?)\(/.test(source(name)));
  assert.deepEqual(writes, ["config.mjs", "flash.mjs", "voice.mjs"]);
});
test("every language says the whole way", async () => {
  for (const language of LANGUAGES) {
    const m = full({ on: (step) => { if (step === "t3 list") throw new Error(); } }), { code, out } = await m.run({ language });
    assert.equal(code, 1);
    for (const word of ["flash --restore", "uninstall --with-backups", "Authorized clients", "/clone", P1]) assert.ok(out.includes(word), `${language} ${word}`);
  }
});

test("Ctrl+C after the yes ends it before the next step and names what is left", async () => {
  const stop = new AbortController();
  // As a real Ctrl+C: it only arrives when the program lets the system have a turn.
  const m = full({ on: (step) => void (step === "remove" && setImmediate(() => stop.abort())) }), { code, out } = await m.run({ signal: stop.signal, withBackups: true });
  assert.deepEqual([code, m.removed.length], [1, 1]);
  assert.match(out, /still there:[^]*Settings: .*config\.json \(stopped before this\)\n.*Trash/);
  assert.doesNotMatch(out, /Done\.|nothing was deleted/i);
  assert.ok(existsSync(m.configPath));
});
test("T3 and the keychain come first, while the settings still say where to look", async () => {
  const m = full();
  await m.run();
  const steps = m.calls.map((call) => (call[1] === "revoke" ? "T3" : call[1] === "delete-generic-password" ? "keychain" : call[0] === "remove" ? "disk" : null)).filter(Boolean);
  assert.deepEqual([...new Set(steps)], ["T3", "keychain", "disk"]);
  assert.deepEqual(steps, steps.toSorted((a, b) => ["T3", "keychain", "disk"].indexOf(a) - ["T3", "keychain", "disk"].indexOf(b)));
});
test("a T3 folder of one's own from the settings is used, and named when it is not there", async () => {
  const m = mac({ t3: "own t3", config: null, sessions: [session(1, NAME)] }), own = join(m.home, "own t3");
  saveConfig({ t3Home: own }, m.configPath);
  assert.equal((await m.run()).code, 0);
  assert.deepEqual(m.state.sessions, []);

  const away = mac({ config: { t3Home: "/Volumes/Disk 2/t3" } }), { code, out } = await away.run();
  const list = away.said.findIndex((text) => text.includes("This stays:"));
  assert.equal(code, 1);
  assert.match(away.said[list], /not there right now[^]*: \/Volumes\/Disk 2\/t3\n[^]*Write this folder down/);
  assert.match(away.said.at(-1), /still there:[^]*T3CODE_HOME='\/Volumes\/Disk 2\/t3' node \S*table\.mjs uninstall$/);
});

test("a missing folder from T3CODE_HOME is named too, also without settings", async () => {
  const m = mac({ change: { t3CodeHome: "/Volumes/Ext/t3" } }), { code, out } = await m.run();
  assert.equal(code, 1);
  assert.match(out, /still there:[^]*\/Volumes\/Ext\/t3\n/);
  assert.doesNotMatch(out, /nothing to delete/);
});
test("a list of the keychain that fails only after the deletion counts as left", async () => {
  let lists = 0;
  const m = mac({ keys: [key(P1)], on: (step) => (step === "dump-keychain" && ++lists > 1 ? { code: 1, out: "" } : undefined) }), { code, out } = await m.run();
  assert.deepEqual([code, lists], [1, 2]);
  assert.match(out, new RegExp(`still there:\\n- Keychain entry .*${P1}`));
});
test("Ctrl+C during the check after the yes says stopped, not that the Mac is in trouble", async () => {
  const stop = new AbortController(), m = full();
  let checks = 0;
  const { code, out } = await m.run({ signal: stop.signal, busy: async () => (++checks > 1 ? (stop.abort(), null) : false) });
  assert.deepEqual([code, checks, m.removed], [1, 2, []]);
  assert.match(out, /Stopped, nothing was deleted/);
  assert.doesNotMatch(out, /Restart the Mac/);
});
test("table.mjs uninstall passes on what it is given, and refuses other options", async () => {
  const start = async (args, m, options = {}) => {
    const said = [], code = await main(["uninstall", ...args], { i18n: createI18n("en-US"), probe: { nodeVersion: "24.0.0" }, uninstallProbe: m.probe, say: (text) => said.push(text), ask: async () => "yes", interactive: true, busy: async () => false, signal: new AbortController().signal, ...options });
    return { code, out: said.join("\n") };
  };
  const plain = full(), all = full(), none = full();
  assert.deepEqual([(await start([], plain)).code, existsSync(join(plain.home, plain.folder, "backup"))], [0, true]);
  assert.deepEqual([(await start(["--with-backups"], all)).code, all.tree()], [0, KEPT]);
  for (const args of [["--yes"], ["--with-backups", "--yes"], ["-y"]]) assert.match((await start(args, none)).out, /Usage.*--with-backups/);
  assert.equal((await start([], none, { interactive: false })).code, 1);
  assert.equal((await start([], none, { busy: async () => true })).code, 1);
  assert.deepEqual(none.removed, []);
});
