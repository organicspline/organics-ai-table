import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { DISPLAY_PROGRAMS } from "../bridge/board.mjs";
import { appPlaces } from "../bridge/doctor.mjs";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
// Asked first: without the developer tools, starting swiftc would open an install window.
const tools = process.platform === "darwin" && spawnSync("/usr/bin/xcode-select", ["-p"]).status === 0 && spawnSync("/usr/bin/xcrun", ["--find", "swiftc"]).status === 0;
const skip = tools ? false : "swiftc is missing, install the Xcode command line tools";

// Every one of these would create the file "hacked" if a shell or AppleScript ran any part of it.
const HOSTILE = `Tu\u0308st \u00e4 O'rd"ner $(touch hacked) \`touch hacked\` $HOME \\n \\" & (do shell script "touch hacked") & " ; touch hacked #`;
// Only the target folder has the backslashes too: Node runs no modules from a folder with one in its name.
const root = realpathSync(mkdtempSync(join(tmpdir(), "table-app-")));
const home = join(root, "home"), clone = join(root, HOSTILE.replaceAll("\\", "")), target = join(root, `Apps ${HOSTILE}`), app = join(target, "AI Table.app");
const run = (file, args, options) => spawnSync(file, args, { encoding: "utf8", timeout: 120_000, cwd: root, env: { ...process.env, HOME: home }, ...options });
const build = (args = [target], { from = clone, path = process.env.PATH } = {}) => run(join(from, "app-macos/build-app.sh"), args, { env: { ...process.env, HOME: home, PATH: path } });
const info = (key, of = app) => run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", join(of, "Contents/Info.plist")]).stdout.replace(/\n$/, "");
const program = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, 0o755);
};
const hacked = () => readdirSync(root, { recursive: true }).filter((name) => /(^|\/)hacked$/.test(name));

// Calls handlers of the finished app without starting it, so no window and no Dock icon appears.
const call = (lines, { plist = join(app, "Contents/Info.plist") } = {}) => run("/usr/bin/osascript", [
  "-e", "on run {scriptPath, plistPath}", "-e", "set app_ to load script POSIX file scriptPath", "-e", "app_'s readPaths(plistPath)",
  ...lines.flatMap((line) => ["-e", line]), "-e", "end run", join(app, "Contents/Resources/Scripts/main.scpt"), plist,
]);

let built;
before(() => {
  if (!tools) return;
  mkdirSync(join(home, "Library/Logs"), { recursive: true });
  for (const folder of ["app-macos", "bridge", "locales"]) cpSync(here(`../${folder}`), join(clone, folder), { recursive: true });
  // The real one would ask T3 for an access.
  writeFileSync(join(clone, "bridge/start.mjs"), 'import { writeFileSync } from "node:fs";\nwriteFileSync(process.env.HOME + "/started.json", JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), wrapped: process.env.WRAPPED }));\n');
  built = build();
});
after(() => rmSync(root, { recursive: true, force: true }));

test("builds from and into a folder with a hostile name, and stores both paths as data", { skip }, () => {
  assert.equal(built.status, 0, built.stderr);
  assert.equal(info("OrganicsCloneFolder"), clone);
  const node = info("OrganicsNode");
  assert.equal(realpathSync(node), realpathSync(process.execPath));
  assert.equal(info("CFBundleIdentifier"), "io.github.organicspline.ai-table");
  assert.equal(info("CFBundleName"), "AI Table");
  assert.equal(run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]).status, 0);
  assert.deepEqual(readFileSync(join(app, "Contents/Resources/applet.icns")), readFileSync(here("icon.icns")));
  assert.deepEqual(hacked(), []);
});
const startedWith = () => {
  const file = join(home, "started.json");
  for (let i = 0; i < 200 && !existsSync(file); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  const started = JSON.parse(readFileSync(file, "utf8"));
  rmSync(file);
  return started;
};
const changedInfo = (key, value) => {
  const plist = join(root, `${key}.plist`);
  cpSync(join(app, "Contents/Info.plist"), plist);
  run("/usr/bin/plutil", ["-replace", key, "-string", value, plist]);
  return plist;
};
test("the app starts the program with exactly these paths and leaves the serial number to the settings", { skip }, () => {
  const guard = `${app}/Contents/Helpers/AI Table`, node = join(root, `Node ${HOSTILE}`, "node");
  program(node, `#!/bin/sh\nexport WRAPPED=yes\nexec '${process.execPath}' "$@"\n`);
  const { stdout, stderr, pid } = call([`return app_'s runProgram(${JSON.stringify(guard)})`], { plist: changedInfo("OrganicsNode", node) });
  assert.match(stdout, /^\d+\n$/, stderr);
  const { args, cwd, wrapped } = startedWith();
  assert.equal(cwd, join(clone, "bridge"));
  assert.equal(wrapped, "yes", "with the Node from the app");
  assert.deepEqual(args, ["--node", node, "--guard", guard, "--parent", String(pid)]);
  assert.deepEqual(hacked(), []);
});
test("a new start empties the log, but not that of a display that runs", { skip }, async () => {
  const log = join(home, "Library/Logs/organics-ai-table.log"), token = `display-${process.pid}-runs`;
  const start = () => {
    writeFileSync(log, "old line\n");
    const { stdout, stderr } = call([`set app_'s displayPrograms to "${token}"`, 'return app_\'s runProgram("/guard")']);
    assert.match(stdout, /^\d+\n$/, stderr);
    startedWith();
    return readFileSync(log, "utf8");
  };
  assert.doesNotMatch(start(), /old line/);
  const other = spawn(process.execPath, ["-e", "console.log(1); setInterval(() => {}, 1000)", token], { stdio: ["ignore", "pipe", "ignore"] });
  try {
    await new Promise((resolve) => other.stdout.once("data", resolve));
    assert.match(start(), /^old line\n/);
  } finally {
    other.kill();
  }
  // The app knows the same programs as the bridge, and start.mjs, which runs a moment before the bridge.
  assert.equal(call(["return app_'s displayPrograms"]).stdout.trimEnd(), `start\\.mjs --|${DISPLAY_PROGRAMS}`);
});
test("the notice: only code 3 asks, only a yes goes on, an error gets a window", { skip }, () => {
  const accepted = (check, dialog) => call([
    "script fake", "property parent : app_", "property shown : {}",
    "on notice(mode)", `if mode is "--check" then return {${check}, ""}`, `if mode is "--dialog" then return {${dialog}, "the reason"}`, "end notice",
    "on showNotStarting(reason)", "set end of shown to reason", "end showNotStarting", "end script",
    "set answer to fake's accepted()", 'return (answer as text) & "," & (count of fake\'s shown) & "," & (fake\'s shown as text)',
  ]).stdout.trimEnd();
  assert.equal(accepted(0, 9), "true,0,");
  assert.equal(accepted(1, 9), "true,0,", "start.mjs reports broken settings");
  assert.equal(accepted(3, 0), "true,0,");
  assert.equal(accepted(3, 3), "false,0,");
  assert.equal(accepted(3, 1), "false,1,the reason");
});
test("the app shows its words in the chosen language, English without settings or without Node", { skip }, () => {
  const settings = join(home, "Library/Application Support/Organics AI Table/config.json");
  const words = (options) => call(["set text item delimiters to linefeed", "return app_'s texts() as text"], options).stdout.trimEnd().split("\n");
  const from = (language) => {
    const texts = JSON.parse(readFileSync(here(`../locales/${language}.json`), "utf8"));
    return ["app.stopped", "app.not_starting", "app.quit", "app.close", "app.restart"].map((key) => texts[key]);
  };
  assert.deepEqual(words(), from("en-US"));
  mkdirSync(dirname(settings), { recursive: true });
  for (const language of ["de", "it", "es"]) {
    writeFileSync(settings, JSON.stringify({ language }), { mode: 0o600 });
    assert.deepEqual(words(), from(language));
  }
  assert.deepEqual(words({ plist: join(root, "none.plist") }), from("en-US"));
  assert.match(call(["return app_'s notice(\"--check\")"]).stdout, /^3,/, "the notice is asked for, not skipped");
});
test("a moved folder and a missing Node each get plain words with the next step", { skip }, () => {
  const problem = (options) => call(["return app_'s problem()"], options).stdout.trimEnd();
  assert.equal(problem(), "");
  const noNode = problem({ plist: changedInfo("OrganicsNode", "/nowhere/bin/node") });
  assert.match(noNode, /Node\.js is no longer at \/nowhere\/bin\/node\./);
  assert.match(noNode, /Install Node 24 or newer/);
  // The command in the window has to work when somebody pastes it.
  const pasted = noNode.split(/[\r\n]+/).at(-1);
  assert.equal(run("/bin/sh", ["-c", `printf %s ${pasted}`]).stdout, join(clone, "app-macos/build-app.sh"));
  program(join(root, "bad/broken"), "#!/bin/sh\nexit 134\n");
  program(join(root, "bad/old"), "#!/bin/sh\necho 22\n");
  for (const [name, words] of [["broken", /does not start/], ["old", /version 22/]]) {
    const text = problem({ plist: changedInfo("OrganicsNode", join(root, "bad", name)) });
    assert.match(text, words);
    assert.match(text, /Install Node 24 or newer/);
  }
  renameSync(clone, `${clone} moved`);
  try {
    const moved = problem();
    assert.ok(moved.includes(clone), moved);
    assert.match(moved, /app-macos\/build-app\.sh/);
  } finally {
    renameSync(`${clone} moved`, clone);
  }
  assert.match(problem({ plist: join(root, "none.plist") }), /app-macos\/build-app\.sh/);
  assert.deepEqual(hacked(), []);
});
test("replaces only an app of this project", { skip }, () => {
  const mark = join(app, "Contents/Resources/old");
  writeFileSync(mark, "");
  assert.equal(build().status, 0);
  assert.ok(!existsSync(mark), "the old one is gone");
  assert.deepEqual(readdirSync(app), ["Contents"], "and not inside the new one");
  const other = join(root, "other"), foreign = join(other, "AI Table.app/Contents/Info.plist");
  for (const text of ['<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.other</string></dict></plist>', "no plist"]) {
    program(foreign, text);
    const refused = build([other]);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /does not belong to this project/);
    assert.equal(readFileSync(foreign, "utf8"), text);
  }
});
test("whatever fails, the old app stays as it was and the next build works", { skip }, () => {
  const mark = join(app, "Contents/Resources/old"), tools = join(root, "failing");
  writeFileSync(mark, "");
  const fails = (name, text, words) => {
    program(join(tools, name), `#!/bin/sh\n${text}\n`);
    const { status, stderr } = build([target], { path: `${tools}:${process.env.PATH}` });
    rmSync(join(tools, name));
    assert.notEqual(status, 0);
    assert.match(stderr, words);
    assert.ok(existsSync(mark), name);
    assert.equal(info("CFBundleIdentifier"), "io.github.organicspline.ai-table");
    assert.deepEqual(readdirSync(target), ["AI Table.app"], "nothing left over");
  };
  fails("codesign", "echo no signature; exit 1", /no signature/);
  fails("mv", 'case "$1" in */old.app|*/build/*) ;; *"/AI Table.app") exit 1;; esac\nexec /bin/mv "$@"', /nothing changed/);
  fails("mv", 'case "$1" in */new.app) exit 1;; esac\nexec /bin/mv "$@"', /nothing changed/);
  const { status, stderr } = build();
  assert.deepEqual([status, stderr], [0, ""]);
  assert.ok(!existsSync(mark));
  assert.deepEqual(readdirSync(target), ["AI Table.app"]);
});
test("the next build brings back the app of a killed one, even if it fails itself", { skip }, () => {
  const left = join(target, ".ai-table.killed"), mark = join(app, "Contents/Resources/old"), tools = join(root, "failing");
  writeFileSync(mark, "");
  mkdirSync(left);
  renameSync(app, join(left, "old.app"));
  program(join(tools, "codesign"), "#!/bin/sh\nexit 1\n");
  const { status, stdout, stderr } = build([target], { path: `${tools}:${process.env.PATH}` });
  rmSync(join(tools, "codesign"));
  assert.notEqual(status, 0);
  assert.ok(existsSync(mark), "the old app is back");
  assert.match(stdout, /Put back/);
  assert.ok(stderr.includes(left), "the folder is named, not deleted");
  assert.deepEqual(readdirSync(target).sort(), [".ai-table.killed", "AI Table.app"]);
  rmSync(left, { recursive: true });
  assert.equal(build().status, 0);
});
test("a target folder that cannot be used is reported before anything is built", { skip }, () => {
  const closed = join(root, "closed"), file = join(root, "a file");
  mkdirSync(closed, { mode: 0o555 });
  writeFileSync(file, "");
  program(join(root, "no-build/osacompile"), "#!/bin/sh\necho building >&2\nexit 1\n");
  for (const folder of [closed, file, join(closed, "new")]) {
    const { status, stderr } = build([folder], { path: `${join(root, "no-build")}:${process.env.PATH}` });
    assert.equal(status, 1);
    assert.match(stderr, /Cannot (create|write)/);
    assert.ok(stderr.includes(folder));
    assert.doesNotMatch(stderr, /building/);
  }
});
test("without a folder it goes to ~/Applications and creates that", { skip }, () => {
  const { status, stdout, stderr } = build([]);
  assert.equal(status, 0, stderr);
  assert.ok(stdout.includes(join(home, "Applications/AI Table.app")));
  assert.equal(info("OrganicsCloneFolder", join(home, "Applications/AI Table.app")), clone);
  assert.ok(existsSync(appPlaces(home)[0]), "where doctor and start look first");
});

// A Node made up of a script, in the folders of Homebrew.
const fakeNode = (path, version) => program(path, `#!/bin/sh\ncase "$2" in *execPath*) echo '${path}';; *) echo ${version};; esac\n`);
test("takes the Node path that survives an update of Homebrew", { skip }, () => {
  const stored = (brew, version, formula, bin) => {
    // Without bin the link leads to another version.
    const real = join(root, brew, "Cellar", formula, version, "bin/node");
    fakeNode(real, version.split(".")[0]);
    mkdirSync(join(root, brew, "opt"), { recursive: true });
    symlinkSync(`../Cellar/${formula}/${version}`, join(root, brew, "opt", formula));
    fakeNode(join(root, brew, "Cellar/node/27.0.0/bin/node"), "27");
    mkdirSync(join(root, brew, "bin"));
    symlinkSync(bin ? `../Cellar/${formula}/${version}/bin/node` : "../Cellar/node/27.0.0/bin/node", join(root, brew, "bin/node"));
    const { status, stderr } = build([join(root, brew)], { path: `${dirname(real)}:${process.env.PATH}` });
    assert.equal(status, 0, stderr);
    return info("OrganicsNode", join(root, brew, "AI Table.app"));
  };
  assert.equal(stored("brew one", "26.1.0", "node", true), join(root, "brew one/bin/node"));
  assert.equal(stored("brew two", "24.1.0", "node@24", false), join(root, "brew two/opt/node@24/bin/node"));
});
test("stops with a next step without the tools, without Node, with an old one and in a folder that cannot work", { skip }, () => {
  const stops = (path, pattern, options) => {
    const result = build([join(root, "never")], { path, ...options });
    assert.equal(result.status, 1);
    assert.match(result.stderr, pattern);
    assert.ok(!existsSync(join(root, "never")));
  };
  const system = "/usr/bin:/bin:/usr/sbin:/sbin";
  program(join(root, "no-tools/xcode-select"), "#!/bin/sh\nexit 2\n");
  stops(`${join(root, "no-tools")}:${process.env.PATH}`, /xcode-select --install/);
  program(join(root, "no-swift/xcrun"), "#!/bin/sh\nexit 72\n");
  stops(`${join(root, "no-swift")}:${process.env.PATH}`, /xcode-select --install/);
  stops(system, /Node 24 or newer/);
  fakeNode(join(root, "old/node"), "22");
  stops(`${join(root, "old")}:${system}`, /Node 22.*needs Node 24 or newer/);
  for (const [name, words] of [["line\nbreak", /line break/], ["back\\slash", /backslash/]]) {
    const broken = join(root, name);
    cpSync(join(clone, "app-macos"), join(broken, "app-macos"), { recursive: true });
    stops(process.env.PATH, words, { from: broken });
  }
});
