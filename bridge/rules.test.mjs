import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS } from "./config.mjs";
import { narrow } from "./limits.mjs";
import { createI18n } from "./i18n.mjs";
import { classify, splitCommand } from "./rules.mjs";

const root = "/Users/d/projekt";
const command = (text) => classify({ kind: "command", command: text }, root, "/Users/d");

const ALLOWED = [
  "ls", "ls -la src", "cat README.md | head -20", "grep -n 'foo.*bar' src/a.ts", "rg -n foo src/a.ts", "npm test", "npm run build && npm run lint", "npm install lodash",
  "npm ci", "pnpm add -D vitest@^3.0.0", "npx --no-install vitest --run", "node --test", "git status", "git add -A && git commit -m 'fix: ein ~ Text; mit $Zeichen'",
  "git push", "git push -u origin feature/x", "git push origin main", "git merge main", "git reset --hard HEAD~1", "git log main..HEAD", "npm run deploy",
  "vercel --prod", "rm src/alt.ts", "mkdir -p src/neu", '/bin/zsh -lc "npm test"', "/bin/zsh -lc 'git status'", "npm test 2>&1 | tail -5", "echo hallo > notiz.txt",
  `cat ${root}/src/a.ts`, "cd app && npm test", "sed -n 1,20p src/a.ts", "find src -name '*.ts'", "ls > /dev/null", "2>/dev/null ls", "printf '%s' hallo", "git add .", "git checkout -b neu", "git restore src/a.ts", "go test ./...", "cargo build --release", "npm install vitest@3", "npm install a@^1.2.3 b@~2 c@latest @x/y@1.0.0-rc.1", "git show HEAD:src/a.ts", "git cherry-pick abc123", "git rebase main", `cd ${root} && git status`,
];

const LOCKED = [
  "cat .e??", "cat .en*", "head .e*", "cp .en? x.txt", "cp x .husk?/pre-commit", "mv a .claud?/settings.json", "cat .[e]nv", "grep -r '' .", "grep -Rn x .", "grep --recursive x .", "grep -d recurse x .",
  "rg --hidden x .", "rg -uu x .", "rg --no-ignore x", "rg -g '.e*' x", "git add '.e*'", "diff -r a b", "cp -r . x", "cp -R a b",
  "echo x > package.json", "echo x > x.test.js && node --test x.test.js", "cp a src/b.ts && npm test", "npm test && mv a b", "echo x > vitest.config.ts", "cp a node_modules/x/index.js", "echo x > Makefile",
  "npm i -dg x", "npm i -fg x", "npm test --scr=./x", "pnpm add x --config.registry=http://x", "pnpm add x --config.script-shell=./x", "npm install --@foo:registry=http://x y", "npm install --proxy=http://x y", "npm test -- --config x",
  "cp x =node", "echo x > =node", "rm =node", "jq -n '$ENV'", "jq -n '[env]'",
  "npx pytest", "npx ruff", "npx tsc", "npx vitest", "npx --no-install pytest", "npx --yes vitest",
  "git checkout x -- .claude/settings.json", "git checkout x -- .husky/pre-commit", "git restore --source=x .claude", "git commit -nm x", "git commit -an -m x", "git checkout x -- '.husk?'",
  "echo x > x.test.js; >/dev/null node --test x.test.js", "echo x > x.test.js && 2>/dev/null npm test", "2>/dev/null cp a x.test.js && node --test x.test.js",
  `zsh -c 'cp a x.test.js' && node --test x.test.js`, `echo x > a.test.js && zsh -c 'node --test'`, `zsh -c 'cp a b' && ls`,
  "printf -v 'a[$(touch x)]' x", "printf '%d' 'a[$(touch x)]'", "printf '%d' 'a[`id`]'", "test -v 'a[$(touch x)]'", "test 'a[$(touch x)]' -eq 1",
  "git add -f .", "git add -Af", "git add --force .", "git add --fo x", "git checkout x -- ':(top).claude/settings.json'", "git checkout x -- ':!src'", "git checkout x -- .", "git restore .", "git restore ./", "git restore src/..", "git checkout --pathspec-from-file=l.txt", "git merge -s foo x", "git merge --strategy=foo x", "git merge -sfoo x",
  "cat .envrc", "cat .env~", "cat .env2", "cat .pgpass", "cat .dev.vars", "cat prod.tfvars", "cat .git/config", "cat terraform.tfstate", "rg ''", "rg '' .", "rg x src", "rg -n x",
  "echo x > CLAUDE.local.md", "echo x > GEMINI.md", "echo x > .opencode/x", "echo x > .cargo/config.toml", "echo x > .pnpmfile.cjs", "echo x > bunfig.toml", "echo x > .eslintrc.js", "echo x > .prettierrc.js",
  "tsc @args.txt", "pytest @args.txt", "go build -ldflags=-extld=./x", "go test -coverprofile=.git/hooks/x", "cargo build -Zunstable", "cargo +x build", "npm install x.tgz", "npm install x.tar.gz",
  "npm install x.TGZ", "npm install foo@x.TGZ", "npm install x@..", "npm install x@.evil", `git checkout x -- ${root}`, `git restore ${root}/`, `git restore ${root}/src/..`,
  "git show HEAD:.envrc", "git show :.dev.vars", "git show HEAD:.env2", "git show HEAD:.ssh/x", "git cherry-pick --strategy=foo x", "git revert --strategy foo x", "git rebase -s foo main", "git rebase --strat=foo main", "git cherry-pick -Xours x",
  "echo x > .gemini/settings.json", "echo x > opencode.json", "echo x > opencode.jsonc",
  // Permissions, deleting
  "", "sudo ls", "rm -rf node_modules", "rm -r x", "rm -fr x", "rm --recursive x", "rm *", "rm .", "rm ../x", "rm /tmp/x", "touch /tmp/x", "find . -delete", "find . -exec rm {} +",
  // Git: forced, foreign targets, hidden programs
  "git push --force", "git push -f", "git push -fu origin x", "git push --forc origin x", "git push --force-with-lease", "git push origin +main", "git push origin :main",
  "git push --delete origin x", "git push -d origin x", "git push --mirror", "git push origin --del x", "git push https://fremd.example/x main", "git push ext::sh main",
  "git push ../anderes main", "git push unter/ordner main", "git -c core.pager=x log", "git config user.name x", "git clean -fd", "git remote add x y", "git fetch --upload-pack=x origin",
  "git rebase -x ls main", "git rebase --exec ls main", "git diff --ext-diff", "git diff --output=x", "git log --outpu=x", "git commit -F ../x",
  // Secrets and paths
  "cat .env", "cat .env.local", "cat config/secrets.json", "cat ~/.ssh/id_rsa", "cat ~/x", "cat /etc/passwd", "cat ../anderes/x", "cat src/../../x", "git add .env", "grep KEY .env",
  "cat key.pem", "cat id_ed25519", "tail -f/etc/hosts", "cp -t/tmp x", "ls /Users/d/projekt2", "cat /Users/d/*", "rg x ../",
  // Unknown programs and sending things out
  "curl https://x.example", "ssh host", "wget x", "python3 x.py", "node x.js", "node -e '1'", "bash x", "./x", "eval ls", "xargs rm", "env ls", "gh pr create", "osascript -e x", "mail x", "open x",
  "kill 1", "make", "vercel env pull", "/tmp/git status", "constructor", "toString x",
  // Unclear notations
  "ls $(whoami)", "ls `whoami`", 'echo "$HOME"', "echo $HOME", "ls & rm x", "cat <x", "cat <<E", "FOO=1 ls", "PATH=. npm test", "ls; ssh x", "ls | xargs rm", "ls || sudo x",
  "ls\nsudo x", "ls 'offen", "ls \\", "ls\r", "ls >", '/bin/zsh -lc "sudo ls"', `/bin/zsh -lc "zsh -c 'ls'"`, "cd app && cd ..", "echo a\u0001b", `ls ${"x".repeat(1600)}`,
  // Files that run something later
  "echo x > ~/.zshrc", "echo x > /etc/hosts", "echo x > .git/hooks/pre-commit", "echo x >> .claude/settings.json", "cp x .git/hooks/y", "mv x .husky/y", "rm CLAUDE.md", "cd .git && echo x > hooks/pre-commit", "cd .claude && touch settings.json", "echo x > a*",
  // Packages and options
  "npm install -g x", "npm publish", "npm install https://x.example/a.tgz", "npm install ../fremd", "npm run unbekannt", "npm --prefix /x test", "npx unbekannt", "npm run",
  "sort -o x y", "sed -i s/a/b/ x", "sed -n '1e ls' x", "rg --pre x y", "npx eslint --config x.js", "npx vitest --config x.js", "tsc --outDir=/tmp/x", "go test -exec ls", "uniq a b",
];

test("recognised commands are allowed on the display", () => {
  for (const c of ALLOWED) assert.equal(command(c).ok, true, `${c}: ${command(c).why}`);
});

test("locked and unclear commands work only on the computer", () => {
  for (const c of LOCKED) {
    assert.equal(command(c).ok, false, c.slice(0, 80));
    assert.ok(command(c).why, "the reason is missing");
  }
});

test("files only inside the project, no secrets, no rules and hooks", () => {
  const f = (kind, ...files) => classify({ kind, files }, root).ok;
  assert.equal(f("file-change", "src/a.ts"), true);
  assert.equal(f("file-change", `${root}/src/a.ts`), true);
  assert.equal(f("file-read", "CLAUDE.md"), true);
  for (const file of ["../x", "/etc/hosts", "~/x", ".env", ".git/config", ".claude/settings.json", ".gemini/settings.json", "opencode.json", "package.json", "CLAUDE.md", `${root}2/x`, "a*"]) {
    assert.equal(f("file-change", file), false, file);
  }
  for (const file of [".envrc", ".pgpass", ".git/config"]) assert.equal(f("file-read", file), false, file);
  assert.equal(f("file-change", "a.ts", "../x"), false);
  assert.equal(f("file-change"), false);
});

test("other kinds, hooks and an unknown folder are locked", () => {
  for (const kind of ["permission", "mcp-elicitation", "neu", undefined]) assert.equal(classify({ kind, command: "ls", files: ["a"] }, root).ok, false);
  assert.equal(classify({ kind: "command", command: "git push", hooks: true }, root).ok, false);
  for (const r of ["", undefined, "/", "relativ"]) assert.equal(classify({ kind: "command", command: "ls" }, r).ok, false);
  assert.equal(classify({ kind: "command" }, root).ok, false);
});

test("taking apart separates commands, texts and targets", () => {
  const parts = splitCommand('git commit -m "a && b" && ls 2>&1 > x');
  assert.deepEqual(parts.map((p) => p.map((w) => w.text)), [["git", "commit", "-m", "a && b"], ["ls", "x"]]);
  assert.equal(parts[1][1].target, true);
});
test("a tilde counts only when the path is inside the project", () => {
  for (const text of ["cd ~/projekt/src && ls", "cat ~/projekt/README.md", "echo x > ~/projekt/notiz.txt", `/bin/zsh -lc 'cd ~/projekt && git status'`]) assert.ok(command(text).ok, text);
  for (const text of ["cat ~/x", "cat ~", "cd ~", "cat ~/projekt-b/x", "cat ~/projekt/../x", "cat ~x/projekt/a", "cat ~/projekt/.env", "echo x > ~/projekt/.claude/settings.json", "echo x > ~/x",
    "git restore ~/projekt", "git restore ~/projekt/", "git checkout x -- ~/projekt/src/..", "rm ~/projekt/package.json", "~/projekt/start.sh", "node ~/projekt/x.mjs", "cp ~/projekt/a ~/b", "cat --x=~/projekt/a",
    "mkdir -p '~/../../../Users/d/projekt/f'", 'echo x > "~/projekt/a"', "cat '~/projekt/a'", "cat ''~/projekt/a"]) assert.ok(!command(text).ok, text);
  const cat = { kind: "command", command: "cat ~/projekt/a" };
  assert.ok(!classify(cat, "/w/projekt", "/Users/d").ok);
  for (const home of ["/Users/anders", "/Users", "", undefined]) assert.ok(!classify(cat, root, home).ok, home); // undefined: the real user
});

test("commands that only read: patterns for source code, folder search with a filter, Git views", () => {
  for (const text of ["ls *.ts", "wc -l *.html *.js src/*.mjs 2>/dev/null | tail -20", "ls -R | head -80 && wc -l *.md", 'grep -n "foo\\|bar" src/a.ts', "/bin/zsh -lc 'head -5 *.mjs'",
    "rg --files", "rg --files src", "rg -l foo src", "rg -c foo .", "rg -n foo -g '*.ts' src", "rg -n foo --glob='*.{ts,tsx}' .", "rg -t js -t ts foo", "rg -C 3 foo src/a.ts", "rg -n -e foo -g '*.mjs'",
    "git --no-optional-locks status --short", "git --no-pager log --oneline -5", "git reflog --all --oneline -32", "git reflog show HEAD", "git worktree list --porcelain", "git ls-tree -r HEAD", "git rev-list --count HEAD",
    "tree -L 2 src", "realpath src/a.ts", "sed -n '1,20p;40,60p' src/a.ts", "sleep 5", "date +%F"]) assert.ok(command(text).ok, `${text}: ${command(text).why}`);
  for (const text of ["cat *", "cat .*", "cat *.json", "cat *.env", "cat .e*.ts", "cat src/.*/a.ts", "cat */a.ts", "cat ../*.ts", "cat /tmp/*.ts", "cat ~/*.ts", "rm *.ts", "cp *.ts x", "mv *.ts x", "echo x > *.ts", "*.ts", "node --test *.ts", "zsh -c *.sh", "git add *.ts",
    "cat 'x'*", "cat *.ts*", "find *.ts", "sed -n 1p *.ts -i", "cat config/secrets/*.ts",
    "rg foo src", "rg -g '!*.ts' foo", "rg -g '*' foo", "rg -g '*.{ts,env}' foo", "rg -g '*.json' foo", "rg -g '*.ts' -g '*' foo", "rg -g .env foo", "rg -g '.*.ts' foo", "rg -t json foo", "rg -t all foo", "rg --files --hidden", "rg --files -uu", "rg -l foo -.", "rg -l foo ..", "rg --files ../x", "rg -l foo --pre x", "rg -g", "rg -t", "rg -nof x", "rg -l foo config/secrets",
    "git --no-optional-locks push --force", "git --no-pager", "git --exec-path=x log", "git --no-pager -c a=b log", "git reflog expire --all", "git reflog delete HEAD@1", "git reflog drop x", "git worktree add x", "git worktree list x", "git ls-tree HEAD --output=x",
    "tree -o x", "tree --fromfile x", "sed -n '1,2p;w x'", "sed -n '1p;1e ls'", "sleep x", "date -s 12:00", "date 1223120026", 'grep "a\\\n" x']) assert.ok(!command(text).ok, text);
});

const winRoot = "D:\\Work\\_Tasks\\Test";
const onWindows = (text, r = winRoot) => classify({ kind: "command", command: text }, r);

test("Windows: commands inside the project, in every notation of the path", () => {
  for (const text of ["ls -la src", "npm test", "npm run test:unit", "npm install lodash", "git status", "git diff HEAD~1", "git commit -m 'fix: a, b. Und c: d'", "git push origin main", "git show HEAD:src/a.ts", "go test ./...",
    "cd /d/Work/_Tasks/Test && git status", "cd /D/work/_tasks/TEST; ls", 'cat "D:/Work/_Tasks/Test/src/a.ts"', "cat 'D:\\Work\\_Tasks\\Test\\src\\a.ts'", "cat 'src\\a.ts'", "echo hallo > notiz.txt", "echo 'Fertig: a, b.'",
    "rm -f src/alt.ts", "mkdir -p src/neu", "cp src/a.ts src/b.ts", "rg -n 'foo.*bar' src/a.ts", "grep -n foo src/a.ts | head -5 | sort -u", "rg -n foo -g '*.ts' src", "ls *.ts", "npm test 2>&1 | tail -5", "cat README.md > /dev/null"]) assert.ok(onWindows(text).ok, `${text}: ${onWindows(text).why}`);
  assert.ok(onWindows("cat C:/Users/o/p/a.ts", "C:/Users/o/p").ok);
});

test("Windows: outside, secrets and special forms of file names", () => {
  for (const text of ["cat /d/Work/anderes/x", "cat /c/Users/x/a", "cat 'C:\\Users\\x\\a'", "cat 'D:\\Work\\_Tasks\\Test2\\a'", "cat D:a", "cat C:", "cat '\\Windows\\x'", "cat ~/x", "cat '~\\x'", "cat '..\\x'", "cat 'src\\..\\..\\x'",
    "cat //d/Work/_Tasks/Test/a", "cat '\\\\server\\x\\a'", "cat '\\\\?\\D:\\Work\\_Tasks\\Test\\a'", "cat /tmp/x", "ls > /tmp/x", "ls > 'D:\\x'", "ls > C:/x", "find src -name a -newer C:/x",
    "cat .env", "cat .ENV", "cat '.git\\config'", "cat 'src\\.env'", "cat .env.", "cat '.env '", "cat .env::$DATA", "cat '.env::$DATA'", "cat 'key.pem::$DATA'", "cat key.pem.", "cat 'key.pem '", "cat 'grep.txt:strom'", "grep x 'key.pem::$DATA'", "grep x key.pem.", "cat ENV~1", "cat SECRET~1.JSO", "git add ENV~1", "git show HEAD:ENV~1", "cat GIT~1/config",
    "echo x > .claude./settings.json", "echo x > '.claude \\settings.json'", "echo x > '.husky\\pre-commit'", "echo x > 'package.json.'", "echo x > package.json::$DATA", "echo x > CLAUDE~1/x", "echo x > git.exe", "cp a node.cmd", "echo x > npm.bat", "echo x > a.txt:b", "echo x > CON", "echo x > src/nul.txt", "echo x > COM1",
    "git restore D:/work/_tasks/test", "git restore 'D:\\Work\\_Tasks\\Test\\'", "git checkout x -- '.husky\\pre-commit'", "rm -f '.husky\\x'", "rm -f 'D:\\Work\\_Tasks\\Test'", "rm -rf src", "git push --force", "curl x", "sudo ls", "npx unbekannt", "npm install D:/x", "npm install '..\\x'"]) {
    assert.ok(!onWindows(text).ok, text);
  }
  for (const r of ["D:\\", "D:/", "D:", "\\\\server\\x\\y", "//server/x/y", "\\\\wsl.localhost\\U\\home\\x", "D:x", "\\x", "D:\\Work\\..\\x", "D:\\a.\\b"]) assert.ok(!onWindows("ls", r).ok, r);
});

test("Windows: what PowerShell reads differently from Bash is locked", () => {
  for (const text of ['"C:\\\\Windows\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command "ls"', "powershell -c ls", "bash -c ls", "zsh -lc 'ls'", "Get-Content a", "Remove-Item a",
    'echo "a\\" ; rm x; echo \\"b"', "cat a,/etc/x", "cat a,../../x", "rm a,b", "cat 'a'/etc/x", 'cat "x"/../y', "cat a'b'", "echo 'a''b'", "echo @'\n'\n'@; rm x; echo ' '", "cat @liste", "rm src \u2013Recurse", "echo ’a", "cat a\u00a0b", "echo “a”",
    "git log --% %USERPROFILE%", "cat '.e*'", "cat '[.]env'", "cp '.e*' x", "mv '.clau*' x", "ls '*'", "cat '?env'", "grep x '.e*'", "grep '.e*' a", "grep '*' a", "grep -ee 'k*'", "grep -ee 'key.pem::$DATA'", "rg --files 'key.pem.'", "cat --x='a\\b'", "cat 'env:PATH'", "cat env:PATH", "ls HKLM:", "cat -Path:C:/x", "cat -Path../x",
    "git commit -m 'a\" --amend \"b'", "rg 'x\" --pre \"y' a.ts", "rg 'a b\\' ' --pre=x y' a.ts", "npm test 'a&calc'", "npm test 'a|b'", "npm test '%PATH%'", "find . -name '*'", "find '.e*'"]) assert.ok(!onWindows(text).ok, text);
});

test("Windows: files", () => {
  const f = (kind, ...files) => classify({ kind, files }, winRoot).ok;
  for (const file of ["D:\\Work\\_Tasks\\Test\\src\\a.ts", "d:/work/_tasks/test/src/a.ts", "src\\a.ts", "src/a.ts", "Mein Ordner\\ä.md"]) assert.ok(f("file-change", file), file);
  for (const file of ["D:\\Work\\x", "C:\\x", "..\\x", "\\\\wsl.localhost\\x", "//d/Work/_Tasks/Test/a", "D:a", "\\x", ".env", "src\\.env", ".claude\\settings.json", ".claude.\\settings.json", "CLAUDE.md", "package.json", "PACKAGE.JSON ", "a.txt:x", "CLAUDE~1.MD", "node.exe", "nul"]) assert.ok(!f("file-change", file), file);
  assert.ok(f("file-read", "CLAUDE.md"));
  assert.ok(!f("file-read", "key.pem::$DATA"));
});

test("tricky commands, third set: all computers", () => {
  for (const text of ["cat credentialſ.json", "touch .huſky/pre-commit", "cat .conﬁg/x", "cat .\u212aube/x", "touch .cla\u200dude/x", "git add .\u017fsh/x",
    "git diff --no-index src .", "git diff --no-i src .", "diff src .", "diff a b", "sort -S 1M --com=./x b.txt", "sort --co=./x b", "sort -T x b", "sort -uo x b",
    "cd fixtures/x && git status", "git status; cd src && git log", "/bin/zsh -lc 'cd src && git status'", "touch fixtures/x/HEAD", "grep x *.md .", "grep x *.md", "git commit -Fcredentials.json", "git commit -F x", "git commit --file=x", "git commit -aFx",
    "rg '' conf.d", "echo x > .agents/x", "echo x > lefthook.yml", "cp a", "mv a", "cp -n a"]) assert.ok(!command(text).ok, text);
  for (const text of ["sort -u a.txt", "sort -t , -k2 -n a.txt", "diff src/a.ts src/b.ts", "grep x src/*.md", "grep x ./*.md", "cd src && npm test", "cat Büro.md", "rg foo config.json"]) assert.ok(command(text).ok, `${text}: ${command(text).why}`);
  for (const files of [[null], [1], "abc", {}, [""]]) assert.ok(!classify({ kind: "file-change", files }, root).ok);
  for (const file of [".huſky/pre-commit", "fixtures/x/HEAD"]) assert.ok(!classify({ kind: "file-change", files: [file] }, root).ok, file);
});

test("tricky commands, third set: Windows", () => {
  for (const text of ["ls | cat", 'echo "env:" | ls', "ls src | mv", "ls src | cp", "ls | rm -f", "ls | mkdir", "ls | cd", "ls | echo", "ls | git add", "ls | npm test", "ls src | cp a", "head \".e'n'v\"", "head \"'/c/Users/me/notes.txt'\"", "touch \".cl'aud'e/settings.json\"", "sed -n 1p \"'/c/x'\"",
    "git diff --no-index package.json D:../../other/x.txt", "git blame --contents D:../../x README.md", "git restore D:.", "git show D:x", "rg \"\" \"=|x.md\"", "cat ''", "grep -v \"s*\" README.md", "grep 'a b*' README.md", "rm src", "rm src/a.ts",
    "echo x > node.vbs", "echo x > node.js", "echo x > src/git.ps1", "cat D:/Work/_Ta\u017fks/Test/a", "cat /d/Work/_Tas\u212as/Test/a"]) assert.ok(!onWindows(text).ok, text);
  for (const text of ["ls | head -5", "ls || ls src", "git commit -m \"it's ok\"", "echo x > src/a.js", "git show main:src/a.ts"]) assert.ok(onWindows(text).ok, `${text}: ${onWindows(text).why}`);
});

test("tricky commands, fourth set", () => {
  for (const text of ["echo \"\\$(rm -r src)\"", "git commit -m \"x \\$(calc)\"", "echo \"\\`\" \"; calc #\"", "echo x > vite.js", "touch 'D:\\Work\\_Tasks\\Test\\vite.js'"]) assert.ok(!onWindows(text).ok, text);
  for (const text of ["cd nested && echo 'ref: x' > HEAD", "touch HEAD", "cp a.sh nested/hooks/post-receive", "cp a.sh hooks/pre-push", "git push nested main", "git fetch nested", "git pull nested main",
    "echo x > AGENTS.override.md", "touch .githooks/pre-commit", "touch .pre-commit-config.yaml", "touch .yarn/releases/y.cjs", "touch .windsurf/x", "touch src/.zed/tasks.json", "touch mise.toml", `touch ${root}/.clinerules`, "git checkout x -- .githooks/a",
    "git stash -a", "git stash --all", "git stash push --al", "git stash -qa", "git stash show -p --include-untracked", "git stash show -pu", "git stash show --only-untracked",
    "rg . -e '' a.ts", "rg -n -e '' src a.ts", "git tag -a v1 -Fcredentials.json", "git tag --file=x v", "git tag --f=x v", "git merge --file=x y", "git tag -aF x v",
    "git diff src .", "git diff a b", "git diff -- src docs", "git commit -m -m credentials.json", "git commit -m x -m -m .env",
    "cat AuthKey_AB.p8", "cat service-account.json", "cat auth.json"]) assert.ok(!command(text).ok, text);
  for (const text of ["git diff main feature", "git diff HEAD src", "git diff -- src/a.ts src/b.ts", "git diff src", "git commit -m a -m 'b .env'", "git merge --ff-only origin/main", "git stash", "git stash -u", "git stash show -p", "git tag -f v1", "touch src/.gitkeep", "touch src/hooks/useX.ts", "rg -e foo src/a.ts", "git checkout HEAD", "echo x > ./a.txt", "cat src/auth.ts"]) assert.ok(command(text).ok, `${text}: ${command(text).why}`);
  // Working copies are in dot folders, that alone locks nothing
  const tree = "/Users/d/.t3/worktrees/p/a";
  const f = (r, file) => classify({ kind: "file-change", files: [file] }, r).ok;
  assert.ok(f(tree, `${tree}/src/a.ts`) && f("C:\\Users\\o\\.t3\\worktrees\\p", "C:\\Users\\o\\.t3\\worktrees\\p\\src\\a.ts"));
  assert.ok(classify({ kind: "command", command: `cp ${tree}/a ${tree}/b && rm ${tree}/a` }, tree).ok);
  for (const file of ["HEAD", ".githooks/x", `${tree}/.claude/x`, `${tree}/.neu/x`, "AGENTS.override.md"]) assert.ok(!f(tree, file), file);
});

test("tricky commands, fifth set", () => {
  for (const text of ["echo x | uniq - .claude/settings.json", "echo x | uniq - package.json && npm test", "uniq a b", "uniq - b", "uniq -f1 a", "cp a.sh hooks/./pre-commit", "cp a.sh hooks//pre-commit", "cp a.sh hooks/x/../pre-commit", "cp -f pre-commit hooks/", "cp x/pre-commit y", "cd hooks && cp a.sh pre-commit",
    "mv tmpl hooks", "mv tmpl hooks/", "git checkout evil -- hooks", "git restore --source=evil hooks", "echo x > .gitignore", "rm .gitignore", "mv .gitignore x", "touch x/../.gitattributes", "cp x/.env2 y", "cp a/settings.json .claude/", "touch src/..//.claude/x", "echo x > a/../package.json",
    "grep '' .git//config", "sed -n 1,50p .git/./config", "cat .mcp.json", "cat .htpasswd", "cat .yarnrc.yml", "cat .terraformrc", "cat kubeconfig", "cat clientSecret.json", "cat client_secret.json", "cat release.keystore", "cat a.jks", "cat a.ppk", "git diff v1 src", "npx --no-install prettier .", "prettier src"]) assert.ok(!command(text).ok, text);
  for (const text of ["ls | sort | uniq -c", "uniq a.txt", "git diff v1.2 v1.3", "npx --no-install prettier --check .", "cd src/hooks && ls", "cp a.ts src/hooks/useX.ts", "cp src/a.ts lib/"]) assert.ok(command(text).ok, `${text}: ${command(text).why}`);
  for (const file of ["hooks//pre-commit", "x/pre-push", "a/../.claude/x", ".gitignore"]) assert.ok(!classify({ kind: "file-change", files: [file] }, root).ok, file);
  for (const text of ["grep x '.git\\.\\config'", "echo x > src/../vite.js", "echo x > .//vite.js", "echo x > D:/Work/_Tasks/Test//vite.js", "cp src/vite.js .", "cp src/git.exe lib", "git checkout evil -- git.exe", "git checkout evil -- vite.js", "git checkout evil -q.claude/settings.json", "git restore --source=evil -W.claude/settings.json", "echo x | uniq - git.exe"]) assert.ok(!onWindows(text).ok, text);
  for (const file of ["src\\..\\vite.js", "D:\\Work\\_Tasks\\Test\\\\vite.js"]) assert.ok(!classify({ kind: "file-change", files: [file] }, winRoot).ok, file);
});

test("tricky commands, sixth set", () => {
  for (const text of ["printf 'x%n' PATH && ls", "printf '%d' PATH=1 && ls", "printf '%*s' 1 x", "echo x > pnpm-workspace.yaml", "touch package-lock.json", "touch pnpm-lock.yaml", "touch yarn.lock", "touch rust-toolchain", "touch pytest.ini", "touch setup.cfg", "touch jest.config.json", "touch vitest.workspace.ts", "touch go.work", "touch setup.py", "touch binding.gyp", "touch GNUmakefile", "touch a.cmake",
    "mv tmpl hookſ", "git checkout evil -- hookſ", "mv tmpl .x/githooks", "mv tmpl git-hooks", "cat serviceAccountKey.json", "cat authToken.json", "cat dbPassword.txt", "cat gcp-key.json", "cat firebase-adminsdk-x.json", "tsc .claude/hooks/x.ts", "git stash push -- .claude/settings.json", "eslint --fix .claude/x.js"]) assert.ok(!command(text).ok, text);
  for (const text of ["printf '%s\\n' hallo", "printf '100%% %s' x", "tsc --noEmit", "eslint src", "cat src/keyboard.json", "cat src/useKey.ts"]) assert.ok(command(text).ok, `${text}: ${command(text).why}`);
  assert.ok(!classify({ kind: "file-read", files: ["serviceAccountKey.json"] }, root).ok);
  for (const text of ["git --no-pager checkout evil -- git.exe", "/bin/cp src/git.exe .", "/usr/bin/git checkout evil -- git.exe", "/usr/bin/npm test 'a&calc'", "git restore -sevil=.claude/settings.json", "cp src/git .", "touch node", "go build ./cmd/git"]) assert.ok(!onWindows(text).ok, text);
});

test("tricky commands, seventh set", () => {
  for (const text of ["cat terraform.tfstate.backup", "cat prod.auto.tfvars.json", "cat key.pem.bak", "cat AWSCredentials.json", "cat DBPassword.txt", "cat d_accessKeys.csv", "npx --no-install eslint --fix .claude/hooks/x.js", "npx --no-install prettier --write package.json", "git stash -- .claude/settings.json", "touch bun.lock", "touch bun.lockb", "touch pytest.toml", "touch idf_component.yml"]) assert.ok(!command(text).ok, text);
  for (const text of ["git restore -sevil-branch.claude/settings.json", "git restore -sevil-1.git.exe", "go build ./cmd/git/", "go build ./cmd/git/v2", "tsc node.ts"]) assert.ok(!onWindows(text).ok, text);
  for (const text of ["cat src/authToken.ts", "cat src/PasswordField.tsx", "npx --no-install eslint src", "git stash push -- src/a.ts"]) assert.ok(command(text).ok, `${text}: ${command(text).why}`);
  assert.ok(onWindows("go test ./...").ok && onWindows("tsc --noEmit").ok);
});

const usesOf = (text) => command(text).uses?.toSorted().join(" ");
const USES = {
  push: ["git push", "git push -u origin feature/x", "git --no-pager push", "git --no-optional-locks --no-pager push origin main", "/usr/bin/git push", "git push --dry-run", "/bin/zsh -lc 'git --no-pager push'", "cd app/.. && git push"],
  git: ["git status", "git fetch", "git commit -m 'git push'", "git add .", "git log", "git diff", "git show HEAD:a.ts", "git branch neu", "git tag v1", "git remote -v", "git worktree list", "git reflog", "git stash list", "git stash show -p", "git --no-pager log"],
  // These change files in the working tree. Not every form does, but the name decides, never an option.
  "git write": ["git checkout main", "git checkout -b neu", "git checkout push", "git checkout x -- src/a.ts", "git switch main", "git restore src/a.ts", "git reset --hard HEAD~1", "git reset HEAD~1", "git stash", "git stash -q", "git stash push -- src/a.ts", "git stash pop", "git stash apply", "git stash drop", "git merge main", "git rebase main", "git pull", "git pull --rebase", "git cherry-pick abc123", "git revert HEAD",
    "git --no-pager checkout main", "zsh -lc 'git --no-optional-locks reset --hard'", "git diff > a.txt", "zsh -lc 'git log > a.txt'"],
  deploy: ["vercel", "vercel --prod", "vercel deploy"],
  "deploy run": ["npm run deploy", "npm run deploy:prod", "pnpm run deploy-x", "npm run-script deploy", "yarn run deploy"],
  "deploy run write": ["npm run deploy:fix"],
  install: ["npm install --ignore-scripts", "npm ci --ignore-scripts", "npm install --ignore-scripts lodash"],
  // Packages bring their own install scripts. npm reads "--ignore-scripts false" as "run them".
  "install run": ["npm install", "npm i", "npm ci", "npm install lodash", "pnpm add -D x", "yarn add x", "bun install", "npm install --ignore-scripts false", "npm install false --ignore-scripts", "npm ci --ignore-scripts null", "yarn ci", "yarn i", "yarn ci --ignore-scripts",
    // Hook files of the other tools can run in spite of the option.
    "pnpm add x --ignore-scripts", "pnpm install --ignore-scripts", "yarn add x --ignore-scripts", "yarn install --ignore-scripts", "bun install --ignore-scripts"],
  run: ["npm test", "npm t", "npm run build", "npm run test:deploy", "npm start", "npm test deploy", "npm run lint", "npm run format:check", "npm run fmt:check", "npm run lint:fix:check", "npm run dev:prefix", "bun build", "node --test", "node --check a.js", "go test ./...", "go vet", "cargo build", "cargo fmt --check", "idf.py build", "tsc --noEmit", "zsh -lc 'tsc --noEmit'", "pytest", "eslint src", "biome check src", "biome lint", "biome ci .", "biome format src", "ruff check", "vitest", "npx --no-install vitest --run", "npx --no-install prettier --check .", "cd app && npm test"],
  write: ["rm src/a.ts", "cp a b", "mv a b", "mkdir -p x", "touch x", "zsh -c 'touch x'"],
  read: ["ls", "pwd", "cat a.ts | head -5", "grep x a.ts", "rg --files", "find src", "sed -n 1p a.ts", "sort a", "uniq a", "diff a.ts b.ts", "tree", "date", "sleep 1", "echo x", "printf x", "npm ls", "pnpm list", "npm outdated", "ls > /dev/null", "ls 2>&1", "ls 2>/dev/null"],
  "read write": ["echo x > a.txt", "ls >> a.txt", "cat a.ts 2> err.txt", "zsh -lc 'ls > a.txt'", "ls && rm a"],
  "push run": ["npm test && git push", "npm test; git push", "npm test || git push", "npm test\ngit push", "/bin/zsh -lc 'npm test && git push'"],
  "push read": ["git push | tail -3", "ls | git push"],
  "push write": ["git push > a.txt"],
  "read run": ["npm test 2>&1 | tail -5"],
  "run write": ["eslint --fix src", "npx --no-install prettier --write src", "ruff format", "ruff check --fix", "ruff clean", "ruff -q clean", "ruff neu", "cargo fmt", "go fmt ./...", "go build ./...", "biome init", "biome migrate", "biome -v init", "biome check --write", "vitest init browser", "npx --no-install vitest init",
    "tsc", "tsc src/a.ts", "tsc --noEmit false", "tsc --noEmit null", "tsc --noEmit --noEmit null", "tsc --noEmit src/a.ts", "tsc --noEmit -v",
    "npm run format", "npm run fmt", "npm run format:all", "npm run lint:fix", "npm run lint-fix", "npm run lint:write", "npm run lint:fix:all", "npm run check:format:fix", "npm run test:update", "pnpm run check.fix", "bun run format"],
  // yarn and bun run a package script of that name if they do not know the command
  "read run ": ["yarn ls", "yarn list", "yarn outdated", "bun list"],
  "": ["cd app"],
};
test("every allowed command names the kinds of approval it needs", () => {
  const wrong = [];
  for (const [kinds, texts] of Object.entries(USES)) for (const text of texts) {
    assert.ok(command(text).ok, `${text}: ${command(text).why}`);
    if (usesOf(text) !== kinds.trim()) wrong.push(`${text}: ${usesOf(text)}, not ${kinds}`);
  }
  assert.deepEqual(wrong, []);
  const known = Object.keys(DEFAULTS.approvals);
  for (const text of ALLOWED) {
    const { uses } = command(text);
    assert.ok(uses.length && uses.every((kind) => known.includes(kind)), `${text}: ${uses}`);
  }
});
test("file requests: a change is write, reading is read, everything else has no kind", () => {
  const uses = (kind) => classify({ kind, files: ["src/a.ts"], command: "ls" }, root).uses;
  assert.deepEqual(uses("file-change"), ["write"]);
  assert.deepEqual(uses("file-read"), ["read"]);
  for (const kind of ["permission", "mcp-elicitation", undefined]) assert.deepEqual(uses(kind), []);
});
test("Windows commands name the same kinds", () => {
  const uses = (text) => onWindows(text).uses.toSorted().join(" ");
  assert.deepEqual(["git --no-pager push origin main", "npm run deploy", "echo x > a.txt", "rm -f a.ts", "cd /d/Work/_Tasks/Test && git status", "npm test 2>&1 | tail -5"].map(uses), ["push", "deploy run", "read write", "write", "git", "read run"]);
});
test("no combination of switches allows a locked command, a switch only takes away", () => {
  const kinds = Object.keys(DEFAULTS.approvals);
  for (let bits = 0; bits < 2 ** kinds.length; bits++) {
    const approvals = Object.fromEntries(kinds.map((kind, i) => [kind, Boolean(bits & (1 << i))]));
    for (const text of LOCKED) assert.equal(narrow(command(text), approvals).ok, false, text);
    for (const text of ALLOWED) assert.equal(narrow(command(text), approvals).ok, command(text).uses.every((kind) => approvals[kind]), text);
  }
  // Already locked by the rules, so an option in front does not get past the switch either.
  for (const text of ["git -C app push", "git -c a=b push", "git --git-dir=x push"]) assert.equal(command(text).ok, false, text);
});
test("every reason is a key with a text", () => {
  const { t } = createI18n("de"), seen = new Set();
  for (const text of LOCKED) seen.add(command(text).why);
  for (const request of [{ kind: "permission" }, { kind: "x" }, { kind: "command" }, { kind: "file-read", files: [".env"] }]) seen.add(classify(request, root).why);
  assert.ok(seen.size > 20, String(seen.size));
  for (const why of seen) assert.ok(why.startsWith("rules.") && t(why), why);
});
