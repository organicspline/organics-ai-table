// The skills in .agents/skills, for coding agents. Links, commands, paths and examples in them are checked by docs.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createI18n } from "./i18n.mjs";
import { problemText, validate } from "./config.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const read = (name) => readFileSync(join(ROOT, name), "utf8");
const NAMES = ["table-flash", "table-permissions", "table-setup", "table-troubleshoot", "table-uninstall"];
const skill = (name) => read(`.agents/skills/${name}/SKILL.md`);
const filesIn = (folder) => readdirSync(join(ROOT, folder), { recursive: true }).filter((name) => statSync(join(ROOT, folder, name)).isFile() && !name.endsWith(".DS_Store")).sort();
const blocks = (text, language) => [...text.matchAll(/^ *```(\w+)\n([^]*?)^ *```$/gm)].filter((m) => m[1] === language).map((m) => ({ at: m.index, code: m[2] }));

test("both folders hold the same skills, byte by byte", () => {
  const files = filesIn(".agents/skills");
  assert.deepEqual(files, NAMES.map((name) => join(name, "SKILL.md")));
  assert.deepEqual(filesIn(".claude/skills"), files);
  for (const file of files) assert.ok(readFileSync(join(ROOT, ".agents/skills", file)).equals(readFileSync(join(ROOT, ".claude/skills", file))), `${file}: copy it with cp -R .agents/skills/. .claude/skills/`);
});

// Limits from https://agentskills.io/specification
test("the name fits the folder, and the description fits the limits", () => {
  for (const name of NAMES) {
    const [, head] = /^---\n([^]*?)\n---\n/.exec(skill(name)), fields = head.split("\n").map((line) => /^(\w+): (.+)$/.exec(line)?.slice(1));
    assert.deepEqual(fields.map(([key]) => key), ["name", "description"], name);
    assert.equal(fields[0][1], name);
    const description = fields[1][1];
    assert.ok(description.length <= 600, `${name}: ${description.length} characters`);
    assert.doesNotMatch(description, /: | #|^["'[{>|*&!%@`]/, `${name}: YAML would need quotes`);
    assert.match(description, /Organics AI Table/, name);
  }
});

test("AGENTS.md names every skill, and CLAUDE.md only points to AGENTS.md", () => {
  assert.equal(read("CLAUDE.md"), "@AGENTS.md\n");
  for (const name of NAMES) assert.ok(read("AGENTS.md").includes(`(.agents/skills/${name}/SKILL.md)`), name);
  assert.match(read("README.md"), /```text\n[^`]*\bAGENTS\.md\b/, "the sentence for agents in the README");
});

test("every option stands in the usage of its command", () => {
  const program = read("bridge/table.mjs"), notice = read("bridge/notice.mjs");
  for (const name of [...NAMES.map((one) => `.agents/skills/${one}/SKILL.md`), "AGENTS.md"]) {
    for (const [, command, rest] of read(name).matchAll(/table\.mjs (\w+)([^`\n]*)/g)) {
      const part = program.split(`case "${command}":`)[1]?.split(/^ {4}case /m)[0];
      assert.ok(part, `${name}: ${command}`);
      for (const [option] of rest.matchAll(/--[\w-]+/g)) assert.ok(part.includes(`"${option}"`), `${name}: ${command} ${option}`);
    }
    for (const [, option] of read(name).matchAll(/notice\.mjs (--\w+)/g)) assert.ok(notice.includes(`mode === "${option}"`), `${name}: ${option}`);
  }
});

// Word for word, because a single "unless" turns a stop around. Whoever changes one has to change it here too.
const NO_YES = "Never run these yourself, also not through a pseudo-terminal, screen control or AppleScript.";
const ALSO_ASKED = "This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.";
const COMMANDS = "`flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`.";
const ALWAYS = [
  `Some commands ask for \`yes\` or \`ACCEPT\`: ${COMMANDS} Name them and never run them yourself, also not through a pseudo-terminal, screen control or AppleScript. The person runs them in a terminal window of their own.`,
  ALSO_ASKED,
];
const ACCESSES = "Do not read or print accesses to T3 Code, and leave the keychain alone.";
const STOPS = {
  "table-setup": [
    "The notice window of the app and Touch ID belong to the person too.",
    "Change settings only with `setup --answers`, except to repair a broken file, see table-troubleshoot. `noticeAccepted`, `peers` and switching anything back on belong to the person.",
    ACCESSES,
    "Do not use `firmware/build.sh -p ... flash`. It writes without a backup and without asking.",
    "Practice only in the demo, never with real threads or requests of the person.",
  ],
  "table-flash": [
    "Do not use `firmware/build.sh -p ... flash`: no backup, no question. The same goes for `idf.py flash` and for calling esptool directly.",
    "Do not write a `debug` build for a user: it accepts taps over USB, so a program can press Approve.",
    "Do not put `caffeinate` in front of `flash`, it then refuses.",
    "Never stop a running `flash`, and never delete a backup. The first one holds the firmware of the manufacturer.",
  ],
  "table-permissions": [
    "You may prepare less, never more. A 1 for `noticeAccepted`, new `peers` and switching anything back on belong to the person. Do not edit the settings file for that, even when asked: name the line, and the person changes it.",
    "Do not change `bridge/rules.mjs` to let a command through.",
    ACCESSES,
    "Do not try out switches with real threads or requests of the person.",
  ],
  "table-troubleshoot": [
    "Do not get around the display lock or change `bridge/rules.mjs` to make something work.",
    "In the settings file, `noticeAccepted`, `peers` and switching anything back on belong to the person.",
    ACCESSES,
    "Do not use `firmware/build.sh -p ... flash`, and never stop a running `flash`.",
    "Do not upload or post a log or the output of `doctor` without asking. They hold names of computers, paths and the serial number.",
    "Do not test with real threads or requests of the person. The demo is there for that.",
  ],
  "table-uninstall": [
    "Do not replace `uninstall` by deleting its files, accesses or keychain entries by hand. It checks what belongs to this project, `rm` does not.",
    "Do not use `firmware/build.sh -p ... flash` to put old firmware back.",
    "Suggest `--with-backups` only if the person wants the backups gone. They cannot be made again, and the first one holds the firmware of the manufacturer.",
  ],
};
const stopsOf = (text) => /^## Hard stops\n\n([^]*?)\n\n## /m.exec(text)?.[1] ?? "";
test("the hard stops stand word for word in every skill, and in AGENTS.md", () => {
  assert.deepEqual(Object.keys(STOPS).sort(), NAMES);
  for (const name of NAMES) {
    assert.deepEqual(stopsOf(skill(name)).split("\n"), [...ALWAYS, ...STOPS[name]].map((stop) => `- ${stop}`), name);
    assert.match(skill(name), /in the language of the person/, name);
  }
  assert.ok(read("AGENTS.md").includes(` belong to the person at the keyboard: ${COMMANDS} ${NO_YES} ${ALSO_ASKED}\n`), "AGENTS.md");
});

// What a person has to agree to first. The words after "Ask the user", up to the end of the sentence or the line.
const ASKS = {
  "table-flash": [
    "to read the label",
    "before you install it as in [docs/firmware",
    "before the first build, because it downloads the display drivers",
    "which one, and name date and file",
  ],
  "table-permissions": [
    "what the display should not do, and translate it into switches",
    "whether this may be saved",
    "whether they want that",
  ],
  "table-setup": [
    "whether they want to go on",
    ", then `xcode-select --install` opens a window for the person",
    "to install Node",
    "where the project folder may stay, because the app remembers the place",
    "before each installation",
    "whether the display has ever shown the list of agents or the demo of this project",
    "whether made-up agents appear and whether holding \"Approve\" worked",
    "for the language (`en-US`, `en-GB`, `de`, `it`, `es`), a name for this Mac on the display (at most 12 characters), and what the display should not be able to do",
    "whether it may be saved",
    "before you build it into `~/Applications`",
    "before each one",
    "before `git pull` and before you build the app again",
  ],
  "table-troubleshoot": [
    "before you install, save, build or restart anything",
    "before you correct only that",
    "",
  ],
  "table-uninstall": [
    "three things",
    "whether it may go to the Trash, and look first with `git status` whether it has changes of their own",
  ],
};
// Sentences outside the hard stops that must not turn around either.
const KEPT = {
  "table-permissions": ["Do not build it, and do not approve in their place."],
  "table-setup": ["`xcode-select -p`"],
  "table-troubleshoot": [
    "If the mistake is in a switch, never just delete the line: a missing switch counts as on. Correct the name, and take `false` if it is unclear.",
    "Do not suggest starting over before you have said that a new file switches everything back on that was off, and forgets the confirmed computers.",
  ],
};
test("the warnings outside the hard stops stay word for word", () => {
  for (const [name, sentences] of Object.entries(KEPT)) for (const sentence of sentences) assert.ok(skill(name).includes(sentence), `${name}: ${sentence}`);
});

test("the skills ask before everything that installs, saves, builds, writes or deletes", () => {
  for (const name of NAMES) assert.deepEqual([...skill(name).matchAll(/\*\*ask the user\*\*([^.:?\n]*)/gi)].map((m) => m[1].trim()), ASKS[name], name);
});

// Every line in a block of commands is known, and the line before the block says when it is for the person.
const FOR_AGENT = [
  "node bridge/table.mjs doctor", "node bridge/table.mjs demo", "node bridge/table.mjs setup --answers <file>", "app-macos/build-app.sh",
  "export IDF_PATH=~/esp/esp-idf-v5.5.5", "firmware/build.sh image", "tail -n 20 ~/Library/Logs/organics-ai-table.log", 'pgrep -fl "AI Table|(start|bridge|table)\\.mjs"',
];
const FOR_PERSON = [
  "node bridge/notice.mjs --accept", "node bridge/table.mjs peers", "node bridge/table.mjs flash", "node bridge/table.mjs flash --image firmware/build/public/organics-ai-table.bin",
  'node bridge/table.mjs flash --restore ~/Library/"Application Support"/"Organics AI Table"/backup/<name>.bin', "node bridge/table.mjs uninstall", 'open ~/Applications/"AI Table.app"',
];
test("the commands for the person are marked and work in a new terminal, all others are harmless", () => {
  const seen = new Set();
  for (const name of NAMES) {
    const text = skill(name);
    for (const { at, code } of blocks(text, "sh")) {
      const marked = /\*\*the person runs:\*\*/i.test(text.slice(0, at).trimEnd().split("\n").at(-1)), lines = code.trimEnd().split("\n").map((line) => line.trim());
      if (marked && !lines[0].startsWith("open ")) assert.equal(lines.shift(), 'cd "<project folder>"', name);
      for (const line of lines) {
        assert.ok((marked ? FOR_PERSON : FOR_AGENT).includes(line), `${name}: ${line}`);
        seen.add(line);
      }
    }
  }
  assert.deepEqual([...seen].sort(), [...FOR_AGENT, ...FOR_PERSON].sort());
});

test("the running text never tells the agent to do what belongs to the person", () => {
  for (const name of NAMES) {
    const text = skill(name).replace(stopsOf(skill(name)), "").replace(/^ *```[^]*?^ *```$/gm, "").replace(/\]\([^)]*\)/g, "]");
    assert.doesNotMatch(text, /\byourself\b/, name);
    // Whole commands stand in the marked blocks. The one exception is an option that the person can add.
    for (const [all] of text.matchAll(/`[^`\n]*(?:(?:table|peers|flash|uninstall|start|notice)\.mjs[^`\n]*|build\.sh -p[^`\n]*|rules\.mjs)`/g)) {
      assert.ok(["`node bridge/table.mjs doctor`", "`node bridge/notice.mjs`", "`node bridge/table.mjs uninstall --with-backups`"].includes(all), `${name}: ${all}`);
    }
  }
});

test("the shown output is what the program prints", () => {
  const texts = Object.values(JSON.parse(read("locales/en-US.json"))).flatMap((text) => (typeof text === "string" ? text : Object.values(text))).flatMap((text) => text.split("\n").map((line) => line.trim()));
  const escape = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  const lines = texts.filter((text) => text.replace(/\{\w+\}/g, "").length > 4).map((text) => new RegExp(`^(\\[(ok|note|problem)\\] )?${text.split(/\{\w+\}/).map(escape).join(".+")}$`));
  assert.match(read("app-macos/build-app.sh"), /printf 'Done: %s\\n' "\$app"/);
  lines.push(/^Done: .+\/AI Table\.app$/);
  let found = 0;
  for (const name of NAMES) {
    for (const { code } of blocks(skill(name), "text")) for (const line of code.split("\n").map((one) => one.trim()).filter(Boolean)) {
      assert.ok(lines.some((one) => one.test(line)), `${name}: ${line}`);
      found++;
    }
  }
  assert.ok(found >= 10);
});

test("the answers in the examples only switch off", () => {
  const { t } = createI18n("en-US");
  let found = 0;
  for (const name of NAMES) for (const { code } of blocks(skill(name), "json")) {
    const { save, deviceName, ...rest } = JSON.parse(code);
    assert.deepEqual(Object.keys(rest).filter((key) => !["language", "serial", "features", "approvals"].includes(key)), [], name);
    assert.equal(save, false, `${name}: the first run only shows`);
    try { validate(rest); } catch (error) { assert.fail(problemText(error, t)); }
    for (const on of Object.values({ ...rest.features, ...rest.approvals })) assert.equal(on, false, name);
    found++;
  }
  assert.ok(found >= 2);
});

// Claude Code replaces these when it loads a skill, and would run the last one.
test("nothing in a skill is a placeholder or a command that runs while loading", () => {
  for (const name of NAMES) assert.doesNotMatch(skill(name), /\$(ARGUMENTS|\d|\{CLAUDE)|(^|\s)!`|^ *```!/m, name);
  assert.ok(existsSync(join(ROOT, "AGENTS.md")));
});
