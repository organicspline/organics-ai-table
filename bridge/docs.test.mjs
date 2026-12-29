// Checks what the documents promise: links, switches, commands, versions, and that all READMEs have the same structure.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, validate } from "./config.mjs";
import { ESPTOOL } from "./flash.mjs";
import { MIN_NODE, TESTED_T3 } from "./doctor.mjs";
import { LANGUAGES } from "./i18n.mjs";
import { ACCEPT } from "./notice.mjs";
import { T3_LABELS } from "./uninstall.mjs";
import { MODEL } from "./voice.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const read = (name) => readFileSync(join(ROOT, name), "utf8");
const inFolder = (folder) => (existsSync(join(ROOT, folder)) ? readdirSync(join(ROOT, folder)).filter((name) => name.endsWith(".md")).map((name) => join(folder, name)) : []);
const skillsIn = (folder) => readdirSync(join(ROOT, folder)).map((name) => join(folder, name, "SKILL.md"));
const DOCS = [...inFolder(""), ...inFolder("docs"), ...inFolder(".github"), ...skillsIn(".agents/skills")]; // .claude/skills is a copy, see skills.test.mjs
const READMES = DOCS.filter((name) => /^README(\.\w+)?\.md$/.test(name));
// The pictures come from a program of their own and arrive together. As soon as their folder is there, every one has to be.
const PICTURES = /^docs\/(images\/|figures\.md$)/, havePictures = existsSync(join(ROOT, "docs/images"));

// What stands in code is an example: neither a link nor a heading.
const prose = (text) => text.replace(/^ *```[^]*?^ *```$/gm, "").replace(/`[^`\n]*`/g, (code) => code.replace(/[[\]()#<>]/g, " "));
const linksOf = (text) => [...prose(text).matchAll(/\]\(<?([^)\s>]+)>?(?: "[^"]*")?\)|\b(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
const headings = (text) => [...prose(text).matchAll(/^(#{1,6}) +(.+?)\s*$/gm)].map(([, marks, title]) => ({ level: marks.length, title }));
const blocks = (text) => [...text.matchAll(/^ *```(\w*)\n([^]*?)^ *```$/gm)].map(([, language, code]) => ({ language, code }));
// As GitHub makes them out of a heading. The second one of the same name gets -1.
function anchors(text) {
  const seen = new Map();
  return headings(text.replace(/`/g, "")).map(({ title }) => {
    const slug = title.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, "").replace(/ /g, "-"), n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  });
}

test("every document that the project needs is there", () => {
  const names = ["README.md", "SECURITY.md", "CONTRIBUTING.md", "CODE_OF_CONDUCT.md", "CHANGELOG.md", "NOTICE", "LICENSE", "THIRD_PARTY_NOTICES.md",
    "docs/install.md", "docs/permissions.md", "docs/network.md", "docs/firmware.md", ".github/pull_request_template.md", ".github/ISSUE_TEMPLATE/bug.yml", ".github/ISSUE_TEMPLATE/idea.yml", ".github/ISSUE_TEMPLATE/config.yml"];
  assert.deepEqual(names.filter((name) => !existsSync(join(ROOT, name))), []);
});

test("every relative link and every anchor leads somewhere", (t) => {
  const broken = [], waiting = new Set();
  for (const name of DOCS) {
    for (const link of linksOf(read(name))) {
      if (/^[a-z][a-z+.-]*:/i.test(link)) continue;
      const [path, anchor] = decodeURI(link).split("#"), target = path ? relative(ROOT, join(ROOT, dirname(name), path)) : name;
      if (!havePictures && PICTURES.test(target)) waiting.add(target);
      else if (target.startsWith("..") || !existsSync(join(ROOT, target))) broken.push(`${name}: ${link}`);
      else if (anchor && (statSync(join(ROOT, target)).isDirectory() || !anchors(read(target)).includes(anchor))) broken.push(`${name}: ${link} (no such heading)`);
    }
  }
  assert.deepEqual(broken, []);
  if (waiting.size) t.diagnostic(`docs/images is not there yet, so these were not checked: ${[...waiting].join(", ")}`);
});

test("a list of contents names every section", () => {
  let lists = 0;
  for (const name of DOCS) {
    const text = read(name), listed = [...text.matchAll(/^- \[[^\]]+\]\(#([^)]+)\)$/gm)].map(([, anchor]) => anchor);
    if (listed.length < 3) continue;
    const slugs = anchors(text), sections = headings(text).flatMap(({ level }, i) => (level === 2 ? [slugs[i]] : []));
    assert.deepEqual(listed, sections, name);
    lists++;
  }
  assert.ok(lists >= 5);
});

test("every picture has a text for people who cannot see it", () => {
  const without = [];
  for (const name of DOCS) {
    const text = prose(read(name));
    for (const [all, alt] of text.matchAll(/!\[([^\]]*)\]\([^)]*\)/g)) if (alt.trim().length < 15) without.push(`${name}: ${all}`);
    for (const [tag] of text.matchAll(/<img\b[^>]*>/g)) if (!/\balt="[^"]{15,}"/.test(tag)) without.push(`${name}: ${tag}`);
  }
  assert.deepEqual(without, []);
});

// The titles are translated, so the levels, the pictures, the commands and the links are compared.
const skeleton = (text) => ({
  headings: headings(text).map(({ level }) => level),
  code: blocks(text).filter(({ language }) => language !== "text").map(({ code }) => code),
  links: linksOf(text).filter((link) => !link.startsWith("#") && !/^README(\.\w+)?\.md$/.test(link)).sort(),
  marks: text.match(/<!-- [\w-]+ -->/g) ?? [],
});
test("all READMEs have the same sections, commands, pictures and links, and name each other", () => {
  assert.ok(READMES.includes("README.md"));
  const wanted = skeleton(read("README.md"));
  for (const name of READMES) {
    const text = read(name), links = linksOf(text);
    assert.deepEqual(skeleton(text), wanted, name);
    for (const other of READMES) if (other !== name) assert.ok(links.includes(other), `${name} does not link to ${other}`);
  }
});

test("docs/permissions.md explains every setting and every switch", () => {
  const text = read("docs/permissions.md"), missing = [];
  for (const key of Object.keys(DEFAULTS)) if (!text.includes(`| \`${key}\` |`)) missing.push(key);
  for (const group of ["features", "approvals"]) for (const name of Object.keys(DEFAULTS[group])) if (!text.includes(`| \`${group}.${name}\` |`)) missing.push(`${group}.${name}`);
  assert.deepEqual(missing, []);
  for (const [, group, name] of text.matchAll(/`(features|approvals)\.(\w+)`/g)) assert.ok(Object.hasOwn(DEFAULTS[group], name), `${group}.${name} does not exist`);
  for (const code of LANGUAGES) assert.ok(text.includes(`\`${code}\``), code);
});

test("every example of the settings is valid, and only switches off", () => {
  let found = 0;
  for (const name of DOCS) {
    for (const { code } of blocks(read(name)).filter(({ language }) => language === "json")) {
      const { save, deviceName, ...settings } = JSON.parse(code); // both only exist in an answers file
      assert.doesNotThrow(() => validate(settings), name);
      assert.ok(!settings.noticeAccepted && !settings.peers, `${name}: only a person decides about these`);
      found++;
    }
  }
  assert.ok(found >= 2);
});

test("every command in the documents exists, and the README names all of them", () => {
  const program = readFileSync(new URL("table.mjs", import.meta.url), "utf8");
  const known = [...program.matchAll(/^ {4}case "(\w+)":/gm)].map((m) => m[1]);
  assert.ok(known.length >= 7);
  for (const name of DOCS) for (const [, word] of read(name).matchAll(/table\.mjs (\w+)/g)) assert.ok(known.includes(word), `${name}: table.mjs ${word}`);
  for (const word of known) assert.match(read("README.md"), new RegExp(`table\\.mjs ${word}\\b`), word);
  for (const name of DOCS) {
    for (const [, path] of read(name).matchAll(/(?:node|bash)? ?((?:bridge|app-macos|firmware)\/[\w./-]+\.(?:mjs|sh|c|h|py|swift|applescript|patch|json|txt))\b/g)) {
      assert.ok(existsSync(join(ROOT, path)), `${name}: ${path}`);
    }
    // Only a build makes this file.
    for (const [path] of read(name).matchAll(/firmware\/[\w./-]+\.bin\b/g)) assert.equal(path, "firmware/build/public/organics-ai-table.bin", name);
  }
});

test("every option in the documents exists, and every option is described", () => {
  const program = readFileSync(new URL("table.mjs", import.meta.url), "utf8"), options = new Map(), named = new Set();
  for (const [, word, usage] of program.matchAll(/\busage\("(\w+)", "([^"]+)"\)/g)) options.set(word, usage.match(/--[\w-]+/g));
  assert.deepEqual([...options.keys()].sort(), ["demo", "flash", "setup", "uninstall"]);
  const all = [...options.values()].flat();
  for (const name of DOCS) {
    const text = read(name);
    for (const [, word, rest] of text.matchAll(/table\.mjs (\w+)([^`\n]*)/g)) for (const option of rest.match(/--[\w-]+/g) ?? []) {
      assert.ok(options.get(word)?.includes(option), `${name}: table.mjs ${word} ${option}`);
      named.add(option);
    }
    // An option that stands alone. Every command knows --help, the other two belong to other programs.
    for (const [, option] of text.matchAll(/`(--[\w-]+)`/g)) assert.ok([...all, "--help", "--no-verify", "--ignore-scripts"].includes(option), `${name}: ${option}`);
    for (const [, option] of text.matchAll(/notice\.mjs (--[\w-]+)/g)) assert.ok(ACCEPT.endsWith(` ${option}`), `${name}: notice.mjs ${option}`);
  }
  assert.deepEqual(all.filter((option) => !named.has(option)), []);
});

test("uninstall and docs/permissions.md name the same place in T3 Code", () => {
  const [, place] = /open Settings, then "([^"]+)", and look for "Authorized clients"/.exec(read("docs/permissions.md"));
  for (const code of LANGUAGES) {
    const texts = JSON.parse(read(`locales/${code}.json`));
    for (const key of ["uninstall.others", "uninstall.others_unknown"]) if (code !== "en-GB" || texts[key]) assert.ok(texts[key].includes(`"${place}"`), `${code}: ${key}`);
  }
});

test("how long an access is valid stands in the documents as in the code", () => {
  const code = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
  const issued = (name) => [...code(name).matchAll(/"issue"[^;]*?"--ttl", "(\d+)([hm])", "--label", ("[^"]+"|label)/g)].map(([, count, unit, label]) => [label.replaceAll('"', ""), `${count} ${{ h: "hours", m: "minutes" }[unit]}`]);
  assert.deepEqual(readdirSync(new URL(".", import.meta.url)).filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs") && code(name).includes("--ttl")).sort(), ["peers.mjs", "start.mjs"]);
  // withReadAccess() in peers.mjs gets its label from setup and from peers.
  const valid = new Map([...issued("start.mjs"), ...issued("peers.mjs")]), short = valid.get("label");
  valid.delete("label");
  for (const label of ["Organics AI Table setup", "Organics AI Table confirm"]) valid.set(label, short);
  assert.deepEqual([...valid.keys()].sort(), [...T3_LABELS].sort());
  const network = read("docs/network.md");
  for (const [label, time] of valid) assert.match(network, new RegExp(`^\\| ${label} \\|.*\\| ${time}, [^|]*\\|$`, "m"), `${label}: ${time}`);
  const renewed = /renewMs = ([\d.]+) \* HOUR/.exec(code("start.mjs"))[1], hours = [valid.get("Organics AI Table"), `${renewed} hours`];
  for (const name of DOCS) for (const line of read(name).split("\n")) {
    for (const [time] of line.matchAll(/[\d.]+ hours/g)) assert.ok(hours.includes(time), `${name}: ${time}`);
    if (/\baccess(es)?\b/.test(line)) for (const [time] of line.matchAll(/[\d.]+ minutes/g)) assert.equal(time, short, `${name}: ${line}`);
  }
});

test("versions in the documents are the ones in the code", () => {
  const { version } = JSON.parse(read("package.json")), flasher = /esptool-v([\d.]+)-/.exec(ESPTOOL.arm64.url)[1];
  for (const name of DOCS) {
    const text = read(name);
    for (const [found, number] of text.matchAll(/T3 Code[^\n]{0,60}?\b(\d+\.\d+\.\d+)\b(?!\.)/g)) assert.equal(number, TESTED_T3, `${name}: ${found}`);
    for (const [found, number] of text.matchAll(/esptool[^\n|]{0,60}?\bv?(\d+\.\d+\.\d+)\b/g)) assert.equal(number, flasher, `${name}: ${found}`);
  }
  for (const name of READMES) {
    assert.ok(read(name).includes(TESTED_T3), `${name}: T3 Code ${TESTED_T3}`);
    assert.match(read(name), new RegExp(`Node(\\.js)? ${MIN_NODE}\\b`), name);
  }
  assert.match(read("CHANGELOG.md"), new RegExp(`^## ${version.replaceAll(".", "\\.")}\\b`, "m"));
});

test("the notices name every font, and what gets downloaded", () => {
  const text = read("THIRD_PARTY_NOTICES.md");
  for (const file of readdirSync(join(ROOT, "firmware/main/fonts"))) assert.ok(text.includes(file), file);
  assert.ok(text.includes(MODEL));
  assert.ok(text.includes(`esptool](https://github.com/espressif/esptool) ${/esptool-v([\d.]+)-/.exec(ESPTOOL.arm64.url)[1]}`));
  const commit = /^commit=(\w{40})$/m.exec(read("firmware/tools/fetch-vendor.sh"))[1];
  for (const name of ["THIRD_PARTY_NOTICES.md", "docs/network.md"]) assert.ok(read(name).includes(commit.slice(0, 7)), name);
});

test("no typographic dashes in the documents", () => {
  assert.deepEqual(DOCS.filter((name) => /[\u2012-\u2015]/.test(read(name))), []);
});
