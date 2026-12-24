// Compiles parts of the firmware on the Mac for the tests. The headers in host/ stand in for those of ESP-IDF.
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";

const main = new URL("../main/", import.meta.url).pathname, stubs = new URL("./host/", import.meta.url).pathname;
const cjson = join(process.env.IDF_PATH ?? join(homedir(), "esp/esp-idf-v5.5.5"), "components/json/cJSON");
const lvgl = process.env.LVGL_PATH ?? new URL("../.vendor/components/lvgl", import.meta.url).pathname;
const LVGL_FLAGS = ["-O1", "-w", "-DLV_CONF_SKIP", "-DLV_COLOR_DEPTH=16", "-DLV_USE_TINY_TTF=1", "-DLV_USE_STDLIB_MALLOC=1", "-DLV_USE_STDLIB_STRING=1", "-DLV_USE_STDLIB_SPRINTF=1", "-DLV_BUILD_EXAMPLES=0"];
const FLAGS = ["-O1", "-g", "-fsanitize=address,undefined", "-fno-sanitize-recover=all", "-I" + stubs, "-iquote", main, "-I" + cjson];

// The reason to skip a test, or false.
const missing = () => (spawnSync("cc", ["--version"]).status !== 0 && "no C compiler (cc) here") || (!existsSync(join(cjson, "cJSON.c")) && `no ESP-IDF here, set IDF_PATH: ${cjson}`);
export const noLink = missing();
export const noUi = noLink || (!existsSync(join(lvgl, "src/lv_init.c")) && `no LVGL here: ${lvgl}. Run firmware/tools/fetch-vendor.sh or set LVGL_PATH`);

export function buildLink(dir) {
  execFileSync("cc", [...FLAGS, "-Wall", "-Wno-unused-function", join(stubs, "link_host.c"), join(cjson, "cJSON.c"), "-o", join(dir, "link")], { stdio: "pipe" });
  return join(dir, "link");
}

// LVGL takes a while and never changes, so it is built once and stays in the temporary folder of the computer.
async function lvglLibrary() {
  const source = realpathSync(lvgl), id = createHash("sha256").update([source, readFileSync(join(source, "lv_version.h")), process.arch, ...LVGL_FLAGS].join("\n")).digest("hex").slice(0, 12);
  const library = join(tmpdir(), `organics-lvgl-${id}.a`);
  if (existsSync(library)) return library;
  const dir = mkdtempSync(join(tmpdir(), "organics-lvgl-"));
  try {
    const files = readdirSync(join(source, "src"), { recursive: true }).filter((name) => name.endsWith(".c")), run = promisify(execFile);
    await Promise.all(Array.from({ length: availableParallelism() }, async () => {
      for (let name; (name = files.pop()); ) await run("cc", [...LVGL_FLAGS, "-c", join(source, "src", name), "-o", join(dir, `${name.replaceAll("/", "-")}.o`)]);
    }));
    execFileSync("ar", ["rcs", "all.a", ...readdirSync(dir)], { cwd: dir, stdio: "pipe" });
    renameSync(join(dir, "all.a"), library); // at once, another run may be looking for it
  } finally {
    rmSync(dir, { recursive: true });
  }
  return library;
}

// An extra file for looks.py with a made-up set.
const BOX = ["", "", "   AAAAAAAAAA", "   AAoAAAAoAA", "   AAAAAAAAAA", "   AABBBBBBAA", "   AAAAAAAAAA", "   CC      CC"].join("\n");
export const EXTRA = `# id|name|figure for Claude, Codex, others\n=100|Café|One|Two|Three\n${["One", "Two", "Three"].map((name) => `@${name}|x|102030|405060|708090|FFFFFF\n${BOX}\n`).join("")}`;

// extra: text of an extra file for looks.py, as with ORGANICS_EXTRA_LOOKS of build.sh
export async function buildUi(dir, extra) {
  const library = await lvglLibrary(), fonts = join(main, "fonts/");
  // As with EMBED_FILES of ESP-IDF
  writeFileSync(join(dir, "fonts.s"), `.data\n${readdirSync(fonts).filter((name) => name.endsWith(".ttf")).map((name) => {
    const symbol = `_binary_${basename(name, ".ttf").replaceAll("-", "_")}_ttf`;
    return `.p2align 4\n.globl ${symbol}_start\n${symbol}_start:\n.incbin "${fonts}${name}"\n.globl ${symbol}_end\n${symbol}_end:\n.byte 0\n`;
  }).join("")}`);
  const looks = [];
  if (extra) {
    writeFileSync(join(dir, "extra.txt"), extra);
    writeFileSync(join(dir, "looks.h"), execFileSync("python3", [join(main, "../looks/looks.py"), "--extra", join(dir, "extra.txt")]));
    looks.push(`-DORGANICS_LOOKS_H="${join(dir, "looks.h")}"`);
  }
  execFileSync("cc", [...LVGL_FLAGS, ...FLAGS, ...looks, "-I" + realpathSync(lvgl), ...["ui_main.c", "ui_host.c"].map((name) => join(stubs, name)), join(main, "mascot.c"), join(cjson, "cJSON.c"), join(dir, "fonts.s"), library, "-lm", "-o", join(dir, "ui")], { stdio: "pipe" });
  return join(dir, "ui");
}

// Without the variables with which git hooks and the like point to a repository, else git here would change that one.
export const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));

// A copy of what build.sh needs, as a git repository. ESP-IDF and the fetching of the drivers are stand-ins, idfPy is the shell script behind idf.py.
export const noBuild = process.platform !== "darwin" && "build.sh is tested on macOS";
export function copyProject(project, idfPy) {
  const root = new URL("../../", import.meta.url).pathname, home = `${project}-home`, idf = `${project}-idf`, firmware = join(project, "firmware");
  for (const path of [home, join(idf, "tools/cmake")]) mkdirSync(path, { recursive: true });
  cpSync(join(root, "firmware"), firmware, { recursive: true, filter: (path) => !/\/firmware\/(build|\.vendor)/.test(path) || path.endsWith("/build.sh") });
  for (const name of [".gitignore", "package.json"]) cpSync(join(root, name), join(project, name));
  writeFileSync(join(firmware, "tools/fetch-vendor.sh"), "#!/bin/sh\n", { mode: 0o755 });
  const setVersion = (major, minor) => writeFileSync(join(idf, "tools/cmake/version.cmake"), `set(IDF_VERSION_MAJOR ${major})\nset(IDF_VERSION_MINOR ${minor})\nset(IDF_VERSION_PATCH 5)\n`);
  setVersion(5, 5);
  writeFileSync(join(idf, "export.sh"), 'export PATH="$IDF_PATH/bin:$PATH"\n');
  mkdirSync(join(idf, "bin"));
  writeFileSync(join(idf, "bin/idf.py"), `#!/bin/sh\n${idfPy}`, { mode: 0o755 });
  const git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=x", "-c", "user.email=x@example.com", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: "pipe", env: cleanEnv });
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "x");
  const run = (args, extra = {}, cwd = project) => {
    const { ORGANICS_EXTRA_LOOKS, ORGANICS_LOOKS_H, ORGANICS_DEBUG, ...env } = process.env;
    return spawnSync("bash", [join(firmware, "build.sh"), ...args], { cwd, encoding: "utf8", env: { ...env, HOME: home, IDF_PATH: idf, ...extra } });
  };
  return { project, home, idf, setVersion, git, run };
}
