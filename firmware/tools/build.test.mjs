// Checks fetch-vendor.sh with a small stand-in for the repository of Waveshare, and the checks of build.sh before and after a build.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, test } from "node:test";
import { cleanEnv, copyProject, noBuild } from "./host.mjs";

const firmware = new URL("../", import.meta.url).pathname;
const dir = realpathSync(mkdtempSync(join(tmpdir(), "build-")));
after(() => rmSync(dir, { recursive: true }));
const write = (path, text) => (mkdirSync(dirname(path), { recursive: true }), writeFileSync(path, text));

const HEADER = "firmware/.vendor/components/lvgl_port/lvgl_port.h", SOURCE = "examples/esp-idf/12_lvgl_transplant/components";
const upstream = join(dir, "upstream");
const git = (...args) => execFileSync("git", ["-C", upstream, "-c", "user.name=x", "-c", "user.email=x@example.com", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: "pipe", env: cleanEnv }).trim();
const lines = (kb) => ` */\n#define LVGL_PORT_TASK_MAX_DELAY_MS (500)    // The maximum delay of the LVGL timer task, in milliseconds\n#define LVGL_PORT_TASK_MIN_DELAY_MS (10)    // The minimum delay of the LVGL timer task, in milliseconds\n#define LVGL_PORT_TASK_STACK_SIZE   (${kb} * 1024) // The stack size of the LVGL timer task, in bytes\n#define LVGL_PORT_TASK_PRIORITY     (2)        // The priority of the LVGL timer task\n#define LVGL_PORT_TASK_CORE         (1)            // The core of the LVGL timer task,\n// \`-1\` means the don't specify the core\n`;
let commit;
function fakeUpstream() {
  if (commit) return;
  const at = (name) => join(upstream, SOURCE, name);
  for (const name of ["gpio", "i2c", "io_extension", "rgb_lcd_port", "touch"]) write(at(`${name}/${name}.c`), `// ${name}\n`);
  write(at("lvgl_port/lvgl_port.h"), lines(6));
  for (const name of ["CMakeLists.txt", "Kconfig", "LICENCE.txt", "lv_version.h", "lvgl.h", "env_support/cmake/esp.cmake", "env_support/cmake/version.cmake", "src/lv_init.c", "demos/big.c"]) write(at(`lvgl_port/lvgl__lvgl/${name}`), `${name}\n`);
  write(join(upstream, "LICENSE"), "license\n");
  write(join(upstream, "firmware/not-needed.bin"), "x\n");
  git("init", "-q");
  git("config", "uploadpack.allowFilter", "true");
  git("add", ".");
  git("commit", "-qm", "x");
  commit = git("rev-parse", "HEAD");
}
// A copy of the script with the stand-in as its source. The checksums are the ones the script itself calculates and names.
function copyScript(name, change = {}) {
  fakeUpstream();
  const root = join(dir, name), script = join(root, "firmware/tools/fetch-vendor.sh");
  mkdirSync(join(root, "firmware/tools"), { recursive: true });
  cpSync(join(firmware, "patches"), join(root, "firmware/patches"), { recursive: true });
  const set = (values) => {
    let text = readFileSync(script, "utf8");
    for (const [key, value] of Object.entries(values)) text = text.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${value}`);
    writeFileSync(script, text, { mode: 0o755 });
  };
  cpSync(join(firmware, "tools/fetch-vendor.sh"), script);
  set({ url: `file://${upstream}`, commit });
  const run = (extra) => spawnSync("bash", [script], { encoding: "utf8", env: { ...process.env, ...extra } });
  for (const key of ["fetched_sha256", "patched_sha256"]) set({ [key]: /\(([0-9a-f]{64})\)/.exec(run().stderr)?.[1] ?? "unknown" });
  set(change);
  return { root, run, header: join(root, HEADER) };
}
const leftovers = (root) => readdirSync(join(root, "firmware")).filter((name) => name.startsWith(".vendor"));

test("the drivers come from one commit, only what the build needs, with the patch", { skip: noBuild }, () => {
  const { root, run, header } = copyScript("good"), first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(readFileSync(header, "utf8"), lines(16));
  assert.deepEqual(readdirSync(join(root, "firmware/.vendor")).sort(), ["LICENSE", "components"]);
  assert.deepEqual(readdirSync(join(root, "firmware/.vendor/components")).sort(), ["gpio", "i2c", "io_extension", "lvgl", "lvgl_port", "rgb_lcd_port", "touch"]);
  assert.deepEqual(readdirSync(join(root, "firmware/.vendor/components/lvgl/demos")), []);
  // A second time it neither fetches nor patches. Finder may have been there.
  writeFileSync(join(root, "firmware/.vendor/.DS_Store"), "x");
  const second = run();
  assert.deepEqual([second.status, second.stderr], [0, ""]);
  assert.equal(readFileSync(header, "utf8"), lines(16));
  assert.deepEqual(leftovers(root), [".vendor"]);
});
test("changed, added or linked driver files stop the build and stay as they are", { skip: noBuild }, () => {
  const { root, run, header } = copyScript("changed");
  assert.equal(run().status, 0);
  const cases = [
    () => appendFileSync(header, "// mine\n"),
    () => writeFileSync(join(root, "firmware/.vendor/components/gpio/more.c"), "x"),
    () => symlinkSync("/etc/hosts", join(root, "firmware/.vendor/components/gpio/link.c")),
  ];
  const vendor = join(root, "firmware/.vendor"), saved = join(root, "saved");
  cpSync(vendor, saved, { recursive: true });
  for (const change of cases) {
    change();
    const files = readdirSync(vendor, { recursive: true }), { status, stderr } = run();
    assert.equal(status, 1);
    assert.match(stderr, /not the expected ones.*Move the folder away/);
    assert.deepEqual(readdirSync(vendor, { recursive: true }), files);
    rmSync(vendor, { recursive: true });
    cpSync(saved, vendor, { recursive: true });
  }
  assert.equal(run().status, 0);
});
test("other files than the expected ones, a patch that does not fit and a missing commit install nothing", { skip: noBuild }, () => {
  const zero = "0".repeat(64);
  for (const [name, change, reason] of [["fetched", { fetched_sha256: zero }, /fetched files are not the expected ones/], ["patched", { patched_sha256: zero }, /lvgl-stack\.patch the files are not/], ["commit", { commit: "1".repeat(40) }, /could not fetch/]]) {
    const { root, run } = copyScript(name, change), { status, stderr } = run();
    assert.equal(status, 1, name);
    assert.match(stderr, reason);
    assert.deepEqual(leftovers(root), [], name);
  }
  const { root, run } = copyScript("patch"), patch = join(root, "firmware/patches/lvgl-stack.patch");
  writeFileSync(patch, readFileSync(patch, "utf8").replace("-#define LVGL_PORT_TASK_STACK_SIZE   (6", "-#define LVGL_PORT_TASK_STACK_SIZE   (8"));
  const { status, stderr } = run();
  assert.equal(status, 1);
  assert.match(stderr, /does not fit/);
  assert.deepEqual(leftovers(root), []);
});

test("another repository in GIT_DIR stays as it is", { skip: noBuild }, () => {
  const { root, run } = copyScript("git-dir"), foreign = join(dir, "foreign");
  execFileSync("git", ["init", "-q", foreign], { env: cleanEnv });
  const state = () => readdirSync(foreign, { recursive: true }).sort().join("\n") + readFileSync(join(foreign, ".git/config"), "utf8"), before = state();
  const { status, stderr } = run({ GIT_DIR: join(foreign, ".git"), GIT_WORK_TREE: foreign, GIT_INDEX_FILE: join(foreign, ".git/index") });
  assert.equal(state(), before);
  assert.equal(status, 0, stderr);
  assert.deepEqual(leftovers(root), [".vendor"]);
});
test("CDPATH leads neither script to another folder", { skip: noBuild }, () => {
  const elsewhere = join(dir, "elsewhere"), { root } = copyScript("cdpath");
  mkdirSync(join(elsewhere, "firmware/tools"), { recursive: true });
  const fetched = spawnSync("bash", ["firmware/tools/fetch-vendor.sh"], { cwd: root, encoding: "utf8", env: { ...process.env, CDPATH: elsewhere } });
  assert.equal(fetched.status, 0, fetched.stderr);
  assert.deepEqual(leftovers(root), [".vendor"]);
  const { project, home, idf } = copyProject(join(dir, "cdpath-build"), "pwd\n");
  const built = spawnSync("bash", ["firmware/build.sh", "build"], { cwd: project, encoding: "utf8", env: { ...cleanEnv, HOME: home, IDF_PATH: idf, CDPATH: elsewhere } });
  assert.deepEqual([built.stdout, built.status], [`${join(project, "firmware")}\n`, 0], built.stderr);
});
test("IDF_PATH may be relative or end with a slash", { skip: noBuild }, () => {
  const { project, home, idf, run } = copyProject(join(dir, "idf-path"), 'echo "$IDF_PATH"\nmkdir -p "$2"\nprintf "a\\0%s\\0b" "$LEAK" > "$2/organics_table.bin"\n');
  for (const IDF_PATH of [idf, `${idf}/`, relative(project, idf)]) {
    const good = run(["build"], { IDF_PATH });
    assert.deepEqual([good.stdout, good.status], [`${idf}\n`, 0], good.stderr);
    const leak = run(["build"], { IDF_PATH, LEAK: `${idf}/x.c` });
    assert.equal(leak.status, 1, IDF_PATH);
    assert.match(leak.stderr, /do not pass it on/);
  }
  assert.equal(run(["build"], { HOME: `${home}/`, LEAK: `${home}/x.c` }).status, 1);
});

test("build.sh says what is wrong with ESP-IDF before it does anything", { skip: noBuild }, () => {
  const { project, idf, setVersion, run } = copyProject(join(dir, "idf-version"), "echo built\n");
  const cases = [[() => {}, "", /IDF_PATH is not set/], [() => {}, join(dir, "nothing"), /no ESP-IDF in IDF_PATH/], [() => setVersion(5, 4), idf, /v5\.4, but this needs v5\.5\.x/], [() => setVersion(6, 5), idf, /v6\.5/]];
  writeFileSync(join(project, "firmware/tools/fetch-vendor.sh"), "#!/bin/sh\necho fetched\n", { mode: 0o755 });
  for (const [prepare, path, reason] of cases) {
    prepare();
    const { status, stdout, stderr } = run(["build"], { IDF_PATH: path });
    assert.deepEqual([status, stdout], [1, ""]);
    assert.match(stderr, reason);
    assert.match(stderr, /v5\.5\.5/);
  }
  setVersion(5, 5);
  assert.equal(run(["build"]).stdout, "fetched\nbuilt\n");
});
test("wrong driver files stop build.sh", { skip: noBuild }, () => {
  const { project, run } = copyProject(join(dir, "vendor-fails"), "echo built\n");
  writeFileSync(join(project, "firmware/tools/fetch-vendor.sh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const { status, stdout } = run(["build"]);
  assert.deepEqual([status, stdout], [1, ""]);
});
test("a finished file with the path of this Mac is reported", { skip: noBuild }, () => {
  const { project, home, idf, run } = copyProject(join(dir, "paths"), 'mkdir -p "$2/bootloader"\nprintf "a\\0%s\\0b" "$LEAK" > "$2/$FILE"\n');
  for (const [leak, status] of [["./.vendor/x.c", 0], ["/IDF/components/x.c", 0], [`${home}/x.c`, 1], [`${project}/firmware/x.c`, 1], [`${idf}/x.c`, 1], ["/Users/somebody/x.c", 1], ["/home/runner/x.c", 1]]) {
    for (const FILE of ["organics_table.bin", "bootloader/bootloader.bin"]) {
      const found = run(["build"], { LEAK: leak, FILE });
      assert.equal(found.status, status, leak);
      if (status) assert.match(found.stderr, /do not pass it on/);
      rmSync(join(project, "firmware/build"), { recursive: true });
    }
  }
});
test("build.sh image makes one file and names its checksum, an old one never survives a failed build", { skip: noBuild }, () => {
  const { project, run } = copyProject(join(dir, "image"), 'echo "$@" >&2\n[ -z "$FAIL" ] || exit 2\nprintf image > "$2/organics-ai-table.bin"\n');
  const image = join(project, "firmware/build/public/organics-ai-table.bin");
  mkdirSync(dirname(image), { recursive: true });
  const good = run(["image"]);
  assert.equal(good.status, 0, good.stderr);
  assert.ok(good.stderr.includes(`build merge-bin -o ${image}`));
  assert.equal(good.stdout, `6105d6cc76af400325e94d588ce511be5bfdbb73b437dc51eca43917d7a43e3d  ${image}\n`);
  assert.equal(run(["image"], { FAIL: "1" }).status, 2);
  assert.ok(!existsSync(image));
});
