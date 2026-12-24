#!/usr/bin/env node
// Looks for keys and passwords in everything the current commit and the tags publish: every version of every file, file names,
// commit and tag texts. Needs gitleaks and the whole history. Nothing in the repository can make an exception:
// no .gitleaks.toml, no .gitleaksignore, no gitleaks:allow, no .gitattributes.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const git = (args, input) => execFileSync("git", args, { input, maxBuffer: Infinity, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" }, stdio: ["pipe", "pipe", "inherit"] });
const lines = (text) => text.toString("utf8").split("\n").filter(Boolean);
const KEY_FILE = /(^|\/)(\.env(?!\.example$)(\.[^/]*)?|[^/]*\.(p12|pfx|pem|key|p8|jks|keystore)|id_(rsa|ed25519)[^/]*)$/i;

function everything() {
  if (lines(git(["rev-parse", "--is-shallow-repository"]))[0] !== "false") throw new Error("the history is not complete, check out with fetch-depth: 0");
  const paths = new Map(lines(git(["rev-list", "--objects", "HEAD", "--tags"])).map((line) => [line.split(" ", 1)[0], line.split(" ").slice(1).join(" ")]));
  const data = git(["cat-file", "--batch"], [...paths.keys()].join("\n") + "\n"), items = [];
  for (let at = 0; at < data.length; ) {
    const end = data.indexOf("\n", at), [sha, type, size] = data.toString("latin1", at, end).split(" ");
    if (!/^\d+$/.test(size)) throw new Error(`git cannot read ${sha}`);
    const content = data.subarray(end + 1, end + 1 + Number(size));
    if (type !== "tree") items.push({ label: `${type} ${sha.slice(0, 10)}`, path: type === "blob" ? paths.get(sha) : "", content });
    at = end + 1 + Number(size) + 1;
  }
  return items;
}
// -m: a merge can bring in files of its own.
const names = () => [...new Set(git(["log", "-m", "--root", "--no-renames", "--format=", "--name-only", "-z", "HEAD", "--tags"]).toString("utf8").split("\0").map((name) => name.trim()).filter(Boolean))];

// gitleaks reads 100 KB at once and leaves out what begins like a program or document. So every piece begins with empty lines and
// fits into one reading. Pieces of a large file overlap.
const PAD = Buffer.alloc(1024, "\n"), PIECE = 88_000, OVERLAP = 8_000;
function gitleaks(items) {
  const dir = mkdtempSync(join(tmpdir(), "secret-scan-"));
  try {
    const input = join(dir, "input"), report = join(dir, "report.json"), config = join(dir, "gitleaks.toml"), owner = [];
    mkdirSync(input);
    writeFileSync(config, readFileSync(new URL("gitleaks.toml", import.meta.url)));
    for (const item of items)
      for (let at = 0; at === 0 || at + OVERLAP < item.content.length; at += PIECE - OVERLAP)
        writeFileSync(join(input, String(owner.push(item) - 1)), Buffer.concat([PAD, item.content.subarray(at, at + PIECE)]));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GITLEAKS_")));
    const { status, error } = spawnSync("gitleaks", ["dir", `--config=${config}`, `--gitleaks-ignore-path=${dir}`, "--ignore-gitleaks-allow", "--redact", "--no-banner", "--log-level=error",
      "--report-format=json", `--report-path=${report}`, "."], { cwd: input, env, stdio: ["ignore", "ignore", "inherit"] });
    if (error || (status !== 0 && status !== 1)) throw new Error(`gitleaks did not run (${error?.code ?? status})`);
    const found = JSON.parse(readFileSync(report, "utf8")).map(({ File, RuleID }) => ({ item: owner[Number(File.split("/").at(-1))], rule: RuleID }));
    if ((status === 1) !== found.length > 0) throw new Error("gitleaks gave no clear answer");
    return found;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  const paths = names(), all = { label: "a file name", content: Buffer.from(paths.join("\n\n")) }, items = [all, ...everything()];
  const found = gitleaks(items), secretName = found.some(({ item }) => item === all);
  // The log is public, so it never shows the secret. If a name is one, it shows no names.
  const problems = new Set(found.map(({ item, rule }) => `${item.label}${item.path && !secretName ? ` (${JSON.stringify(item.path)})` : ""}: ${rule}`));
  for (const path of paths) if (KEY_FILE.test(path)) problems.add(`${secretName ? "a file" : JSON.stringify(path)}: the name of a key file`);
  for (const problem of problems) console.error(problem);
  if (problems.size) throw new Error(`${problems.size} found. If one is a real secret, revoke it first: it stays in the history.`);
  console.log(`secret-scan: nothing found in ${items.length - 1} files and texts of the history`);
} catch (error) {
  console.error(`secret-scan: ${error.message}`);
  process.exitCode = 1;
}
