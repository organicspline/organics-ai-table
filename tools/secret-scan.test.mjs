import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("secret-scan.mjs", import.meta.url));
const skip = spawnSync("gitleaks", ["version"]).status !== 0 && "gitleaks is not installed";
const dir = mkdtempSync(join(tmpdir(), "secret-scan-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
// Made up. In two parts, so that no scanner takes this file for a leak.
const KEY = "ghp_" + "x7Kq2Vn9RbT4mZ8cLw3JfY6sHd1PgA5uEoQi";

let count = 0;
function repository(...commits) {
  const at = join(dir, String(count++));
  mkdirSync(at);
  const git = (...args) => execFileSync("git", ["-C", at, "-c", "user.name=x", "-c", "user.email=x@example.com", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { env, stdio: "pipe" });
  git("init", "-q");
  for (const { files = {}, message = "x" } of commits) {
    for (const [name, content] of Object.entries(files)) {
      if (content === null) { rmSync(join(at, name)); continue; }
      mkdirSync(dirname(join(at, name)), { recursive: true });
      writeFileSync(join(at, name), content);
    }
    git("add", "-Af");
    git("commit", "-q", "--allow-empty", "-m", message);
  }
  return { at, git };
}
const scan = (at, extra = {}) => spawnSync(process.execPath, [script], { cwd: at, encoding: "utf8", env: { ...env, ...extra } });
function finds(at, pattern, extra) {
  const { status, stdout, stderr } = scan(at, extra);
  assert.equal(status, 1, stdout);
  assert.match(stderr, pattern);
  assert.ok(!(stdout + stderr).includes(KEY), "the log never shows the secret");
}

// One line there could hide a secret: an [allowlist], disabledRules or a weaker rule of the same name.
test("nobody changes the rules by accident", () => {
  const rules = readFileSync(new URL("gitleaks.toml", import.meta.url), "utf8").replace(/^#.*\n/gm, "");
  assert.equal(createHash("sha256").update(rules).digest("hex"), "0c5bf7d03dfa17f68f555f1f2a5a52668fecc0fb8ab6e272dcef20ec83a21ade",
    "tools/gitleaks.toml has changed. Check that it still finds everything, then put the new checksum here.");
});
test("a clean history passes", { skip }, () => {
  const { status, stdout, stderr } = scan(repository({ files: { "a.txt": "hello\n" } }, { files: { "b/ä b.txt": "world\n", ".env.example": "NAME=\n" } }).at);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /nothing found in 5 files/);
});
test("finds a key that a later commit removed, and one in a commit or tag text", { skip }, () => {
  finds(repository({ files: { "a b.txt": `k = ${KEY}\n` } }, { files: { "a b.txt": null } }).at, /^blob [0-9a-f]{10} \("a b\.txt"\): github-pat$/m);
  finds(repository({ message: `text ${KEY} text` }).at, /^commit [0-9a-f]{10}: github-pat$/m);
  const { at, git } = repository({ files: { a: "a\n" } });
  git("tag", "-a", "v1", "-m", `text ${KEY}`);
  finds(at, /^tag [0-9a-f]{10}: github-pat$/m);
});
test("nothing in the repository or the environment makes an exception", { skip }, () => {
  const all = "[allowlist]\npaths = ['''.*''']\nregexes = ['''.*''']\n";
  const { at } = repository({ files: {
    "a.txt": `k = ${KEY} # gitleaks:allow\n`, ".gitleaks.toml": all, ".gitleaksignore": "a.txt:github-pat:1\n0:github-pat:1025\n1:github-pat:1025\n2:github-pat:1025\n", ".gitattributes": "* binary -diff\n",
  } });
  finds(at, /"a\.txt"\): github-pat/, { GITLEAKS_CONFIG: join(at, ".gitleaks.toml"), GITLEAKS_CONFIG_TOML: all });
});
test("finds a key in what looks like a program or picture, in a lock file and across the border of two pieces", { skip }, () => {
  finds(repository({ files: { "a.pdf": Buffer.concat([Buffer.from("%PDF-1.4\n\0\0"), Buffer.from(`k = ${KEY}\n`)]) } }).at, /"a\.pdf"\): github-pat/);
  finds(repository({ files: { "package-lock.json": `{"k": "${KEY}"}\n` } }).at, /"package-lock\.json"\): github-pat/);
  finds(repository({ files: { big: `${"a b\n".repeat(21_995)}k = ${KEY}\n${"a b\n".repeat(30_000)}` } }).at, /"big"\): github-pat/);
});
test("finds secrets in names and names of key files, and then shows no names", { skip }, () => {
  finds(repository({ files: { "folder/my.p12": "x\n" } }).at, /^"folder\/my\.p12": the name of a key file$/m);
  finds(repository({ files: { ".env": "x\n" } }).at, /^"\.env": the name of a key file$/m);
  finds(repository({ files: { [`${KEY}.pem`]: `k = ${KEY}\n` } }).at, /^a file name: github-pat\n(.*\n)*a file: the name of a key file$/m);
});
test("stops without the whole history and without gitleaks", { skip }, () => {
  const { at } = repository({ files: { a: "1\n" } }, { files: { a: "2\n" } }), shallow = join(dir, "shallow");
  execFileSync("git", ["clone", "-q", "--depth", "1", `file://${at}`, shallow], { env, stdio: "pipe" });
  finds(shallow, /the history is not complete/);
  const onlyGit = join(dir, "bin");
  mkdirSync(onlyGit);
  symlinkSync(execFileSync("/usr/bin/which", ["git"], { encoding: "utf8" }).trim(), join(onlyGit, "git"));
  finds(at, /gitleaks did not run \(ENOENT\)/, { PATH: onlyGit });
});
