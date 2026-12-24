// Checks looks.py with and without an extra file, how build.sh passes it on, and the names inside the fonts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { copyProject, EXTRA, noBuild } from "./host.mjs";
import { readFont } from "./ttf.mjs";

const firmware = new URL("../", import.meta.url).pathname, header = readFileSync(join(firmware, "main/looks.h"), "utf8");
const dir = mkdtempSync(join(tmpdir(), "looks-"));
after(() => rmSync(dir, { recursive: true }));
const noPython = spawnSync("python3", ["--version"]).status !== 0 && "no python3 here";

const file = join(dir, "extra.txt");
const looks = (text) => (writeFileSync(file, text), spawnSync("python3", [join(firmware, "looks/looks.py"), "--extra", file], { encoding: "utf8" }));
const sets = (text) => [...text.matchAll(/^ {4}\{(\d+), (NULL|".*"), \{ {3}\/\/ (.*)$/gm)].map((m) => m.slice(1));
const PUBLIC = [["1", "NULL", "Monster"], ["2", "NULL", "Meer"], ["3", "NULL", "Weltall"], ["4", "NULL", "Geister"], ["5", "NULL", "Naschen"], ["6", "NULL", "Klassik"]];

test("looks.h is what looks.py makes out of figuren.txt, with fixed identifiers", { skip: noPython }, () => {
  cpSync(join(firmware, "looks"), join(dir, "looks"), { recursive: true });
  mkdirSync(join(dir, "main"));
  assert.equal(spawnSync("python3", [join(dir, "looks/looks.py")]).status, 0);
  assert.equal(readFileSync(join(dir, "main/looks.h"), "utf8"), header, "run python3 firmware/looks/looks.py");
  assert.deepEqual(sets(header), PUBLIC);
});
test("an extra file adds its sets behind the public ones and changes nothing else", { skip: noPython }, () => {
  const { status, stdout } = looks(EXTRA);
  assert.equal(status, 0);
  assert.deepEqual(sets(stdout), [...PUBLIC, ["100", '"Café"', "Café"]]);
  const at = stdout.indexOf("    {100,"), end = stdout.indexOf("\n};", at) + 1;
  assert.equal((stdout.slice(0, at) + stdout.slice(end)).replace("#define SET_N 7", "#define SET_N 6"), header);
  assert.equal(readFileSync(join(firmware, "main/looks.h"), "utf8"), header);
  assert.equal(looks(`\ufeff${EXTRA}`).stdout, stdout); // some editors put a mark at the start
});
test("a broken extra file is refused with a reason", { skip: noPython }, () => {
  const broken = {
    "": /no set/, "=100|Café|One|Two|Three\n": /One/, [EXTRA.replace("=100", "=6")]: /100/, [EXTRA.replace("=100", "=256")]: /255/, [EXTRA.replace("=100", "=x")]: /x/,
    [EXTRA.replace("=100|Café|", "=100||")]: /name/, [EXTRA.replace("Café", "Κύβος")]: /name/, [EXTRA.replace("|Three\n", "\n")]: /set/, [EXTRA.replace("=100", "=100|a|One|One|One\n=100")]: /twice/,
    [EXTRA.replace("Café", "Caf\\")]: /name/, [EXTRA.replaceAll("One", "On\\")]: /name/, [EXTRA.replaceAll("One", "On e")]: /name/,
    [EXTRA.replace("AAAA", "AxAA")]: /One/, [EXTRA.replace("102030", "10203")]: /One/, [EXTRA.replace("@Two", "@One")]: /twice/, [EXTRA.replace("@One", "@Zottel")]: /twice/,
    [`${EXTRA}${"\n".repeat(20)}=101|Late|One|One|One\n`]: /Three/, [`Words\n${EXTRA}`]: /Words/,
  };
  for (const [text, reason] of Object.entries(broken)) {
    const { status, stdout, stderr } = looks(text);
    assert.notEqual(status, 0, text);
    assert.equal(stdout, "", text);
    assert.match(stderr, reason, text);
  }
  assert.notEqual(spawnSync("python3", [join(firmware, "looks/looks.py"), "--extra", join(dir, "missing.txt")]).status, 0);
  assert.notEqual(spawnSync("python3", [join(firmware, "looks/looks.py"), "--extra"]).status, 0);
});

// build.sh in a copy of the project, see build.test.mjs: idf.py only prints what it gets.
test("build.sh takes the extra file into a build folder of its own and never into the project", { skip: noPython || noBuild }, () => {
  const { project, git, run } = copyProject(join(dir, "project"), 'echo "folder $2"\necho "looks ${ORGANICS_LOOKS_H-none}"\n');
  const tree = () => readdirSync(project, { recursive: true }).filter((name) => !/__pycache__|^firmware\/build|^\.git\//.test(name)).sort();
  const build = (extra, ...args) => {
    const { status, stdout } = run([...args, "build"], extra, dir);
    return { status, folder: /^folder (.*)$/m.exec(stdout)?.[1], looks: /^looks (.*)$/m.exec(stdout)?.[1] };
  };
  writeFileSync(file, EXTRA);
  const before = tree(), plain = build({}), folders = new Set([plain.folder]);
  assert.deepEqual([plain.status, plain.looks], [0, "none"]);
  for (const args of [[], ["debug"]]) {
    const own = build({ ORGANICS_EXTRA_LOOKS: "extra.txt" }, ...args); // relative to where it is started
    assert.equal(own.looks, join(own.folder, "looks.h"));
    assert.ok(sets(readFileSync(own.looks, "utf8")).some(([id]) => id === "100"));
    folders.add(own.folder);
  }
  folders.add(build({}, "debug").folder);
  assert.equal(folders.size, 4);
  // Afterwards without the variable, also with a leftover of the inner one or an empty value: public again
  for (const extra of [{}, { ORGANICS_EXTRA_LOOKS: "" }, { ORGANICS_LOOKS_H: "/x/looks.h" }]) assert.deepEqual(build(extra), plain);
  assert.ok(!existsSync(join(plain.folder, "looks.h")));
  for (const text of ["missing", "broken"]) {
    if (text === "broken") writeFileSync(file, EXTRA.replace("AAAA", "AxAA"));
    const { status, folder } = build({ ORGANICS_EXTRA_LOOKS: text === "broken" ? file : join(dir, "missing.txt") });
    assert.notEqual(status, 0, text);
    assert.equal(folder, undefined, text);
  }
  assert.deepEqual(tree(), before);
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "", "git would take something from the build folders");
  assert.equal(readFileSync(join(project, "firmware/main/looks.h"), "utf8"), header);
});

// The one of ESP-IDF is there wherever the firmware can be built.
const idfCmake = join(homedir(), ".espressif/tools/cmake"), cmake = spawnSync("cmake", ["--version"]).status === 0 ? "cmake"
  : existsSync(idfCmake) && readdirSync(idfCmake).flatMap((v) => ["CMake.app/Contents/bin/cmake", "bin/cmake"].map((p) => join(idfCmake, v, p))).find(existsSync);
test("the build uses the header with extra figures exactly when build.sh passes one on", { skip: !cmake && "no cmake here" }, () => {
  const script = join(dir, "main.cmake"), { ORGANICS_LOOKS_H, ORGANICS_DEBUG, ...env } = process.env;
  writeFileSync(script, `function(idf_component_register)\nendfunction()\nfunction(target_compile_definitions)\n  message("defines \${ARGN}")\nendfunction()\ninclude("${join(firmware, "main/CMakeLists.txt")}")\n`);
  const defines = (more) => {
    const { status, stderr } = spawnSync(cmake, ["-P", script], { encoding: "utf8", env: { ...env, ...more } });
    assert.equal(status, 0, stderr);
    return stderr.split("\n").filter((l) => l.startsWith("defines "));
  };
  const looks = 'defines PRIVATE;ORGANICS_LOOKS_H="/build folder/looks.h"', debug = "defines PRIVATE;ORGANICS_DEBUG=1";
  assert.deepEqual(defines({}), []);
  assert.deepEqual(defines({ ORGANICS_LOOKS_H: "/build folder/looks.h" }), [looks]);
  assert.deepEqual(defines({ ORGANICS_LOOKS_H: "/build folder/looks.h", ORGANICS_DEBUG: "1" }), [looks, debug]);
});

const LEGAL = [0, 13, 14]; // copyright, license, address of the license
test("no font carries the reserved name, copyright and license stay", () => {
  const fonts = new URL("../main/fonts/", import.meta.url), files = readdirSync(fonts);
  for (const name of files) assert.doesNotMatch(name, /plex/i);
  for (const name of files.filter((n) => n.endsWith(".ttf"))) {
    const { names } = readFont(new URL(name, fonts));
    assert.match(names.find(({ id }) => id === 0).text, /^Copyright /, name);
    for (const { id, text } of names) if (!LEGAL.includes(id)) assert.doesNotMatch(text, /plex/i, `${name} ${id}`);
  }
  for (const [file, family] of [["OrganicsMono-Medium", "Organics Mono"], ["OrganicsSans-Medium", "Organics Sans"]]) {
    const { names } = readFont(new URL(`${file}.ttf`, fonts)), get = (id) => names.find((n) => n.id === id).text;
    assert.ok(get(1).startsWith(family) && get(4).startsWith(family) && get(6).startsWith(family.replace(" ", "")), file);
    assert.match(get(0), /IBM Corp/);
  }
  // Fonts whose license reserves a name must not use it. Only IBM reserves one.
  for (const name of files.filter((n) => n.endsWith(".txt"))) {
    const reserved = [...readFileSync(new URL(name, fonts), "utf8").split("-----")[0].matchAll(/Reserved Font Name[s]? "?([^"\n]+)"?/gi)].map((m) => m[1]);
    assert.deepEqual(reserved, name === "Organics-OFL.txt" ? ["Plex"] : [], name);
  }
});
