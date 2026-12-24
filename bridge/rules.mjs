// Locking rules: may a request be approved on the display? Only what is recognised beyond doubt is allowed.
import { homedir } from "node:os";
import { posix } from "node:path";

// why: the key of the reason in locales/, desk.mjs translates it.
// uses: the kinds of approval an allowed request needs, see limits.mjs. Each program names its own where it is accepted.
const NO = (why) => ({ ok: false, why, uses: [] });
const YES = (uses) => ({ ok: true, why: "", uses });
const OUTSIDE = "rules.outside";
const HOOKS = "rules.hooks";
const UNKNOWN = "rules.unknown_command";
const OPTION = "rules.unknown_option";

const SECRETS = /(^|[/._-])(env|secrets?|credentials?|passwords?|passwd|tokens?|keychain|id_(rsa|dsa|ecdsa|ed25519)|private[_-]?key|(api|access)[_-]?keys?|netrc|npmrc|yarnrc|terraformrc|htpasswd|kubeconfig|client[_-]?secrets?|pypirc|pgpass|git\/config|service[_-]?account|adminsdk)([/._-]|$)|(^|[/:])\.(env|dev\.vars)|[-_]key\.json$|(^|[/:])(auth|\.mcp)\.json$|\.(tfvars|tfstate|pem|p8|jks|ppk|keystore|key|p12|pfx|kdbx|keychain-db)(\.(backup|bak|old|json))?$|(^|[/:])\.(ssh|aws|gnupg|kube|docker|config)(\/|$)/i;
// Files that run something later or steer agents
const EXECUTABLES = /(^|\/)(\.git|\.husky|\.claude|\.codex|\.cursor|\.vscode|\.envrc|\.mcp\.json|\.github|\.agents|\.?lefthook[\w.-]*|\.[\w-]+rc(\.\w+)?|\.profile|\.opencode|opencode\.jsonc?|\.gemini|\.cargo|\.pnpmfile\.cjs|bunfig\.toml|(CLAUDE|AGENTS|GEMINI)(\.[\w-]+)?\.md|mise\.toml|node_modules|package\.json|vercel\.json|Makefile|GNUmakefile|[^/]+\.cmake|package-lock\.json|npm-shrinkwrap\.json|pnpm-(workspace|lock)\.ya?ml|yarn\.lock|bun\.lockb?|idf_component\.yml|rust-toolchain(\.toml)?|(pytest|tox|mypy)\.(ini|toml)|setup\.(cfg|py)|[^/]+\.workspace\.[cm]?[jt]s|go\.work|binding\.gyp|CMakeLists\.txt|Cargo\.toml|build\.rs|go\.mod|pyproject\.toml|conftest\.py|[^/]+\.config\.([cm]?[jt]s|json))(\/|$)/i;
// macOS and Windows treat some characters as equal: "\u017f" is an s there, "\ufb01" is two letters.
const fold = (s) => s.replace(/\p{Default_Ignorable_Code_Point}/gu, "").normalize("NFKC").toUpperCase().toLowerCase();
const either = (pattern) => ({ test: (s) => pattern.test(s) || pattern.test(fold(s)) });
const plainSecret = either(SECRETS);
const SECRET = { test: (s) => plainSecret.test(s) || (!/\.([cm]?[jt]sx?|vue|svelte|py|go|rs|swift)$/.test(s) && plainSecret.test(s.replace(/([a-z])(?=[A-Z])|([A-Z])(?=[A-Z][a-z])/g, "$1$2_"))) }; // authToken.json too, but not authToken.ts
// New dot files only from a short list, without .gitignore: after that "git add" would take in .env too. A file HEAD turns a folder into a Git repo with hooks of its own.
const EXECUTES = either(new RegExp(`${EXECUTABLES.source}|(^|/)\\.(?!\\.?(/|$)|(gitkeep|editorconfig|prettierignore|eslintignore|dockerignore)$)|(^|/)HEAD$|(^|/)((pre|post)-(commit|push|rebase|receive|merge|merge-commit|checkout|rewrite|update|applypatch|auto-gc|index-change)|commit-msg|prepare-commit-msg|applypatch-msg|update|proc-receive|reference-transaction|push-to-checkout|sendemail-validate|fsmonitor-watchman)$`, "i"));
const SAFE_BIN = new Set(["/bin", "/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"]);
const GLOB = /[*?[\]{}]/;

// Patterns only for source code in the named folder: matches neither .env nor other hidden files.
const SOURCE = "(?:[cm]?[jt]sx?|py|md|css|html|c|h|cc|cpp|hpp|rs|go|swift|vue|svelte)";
const SOURCE_GLOB = new RegExp(`^(?!-)(\\./)?([\\w-][\\w.-]*/)*([\\w-][\\w.-]*)?\\*[\\w-]*\\.${SOURCE}$`);
const SOURCE_FILTER = new RegExp(`^(\\*\\*/)?([\\w-][\\w.-]*)?\\*\\.(${SOURCE}|\\{${SOURCE}(,${SOURCE})*\\})$`);
const PLAIN_FILE = new RegExp(`\\w\\.(${SOURCE}|jsonc?|jsonl|ya?ml|toml|txt|log|sh|csv|xml|svg|sql|prisma|ini|cfg)$`);
const SOURCE_TYPES = new Set(["js", "ts", "py", "md", "markdown", "css", "html", "c", "cpp", "rust", "go", "swift"]);
const GREPS = new Set(["grep", "egrep", "fgrep"]);
const GLOB_READERS = new Set(["ls", "cat", "head", "tail", "wc", ...GREPS]);

// Windows: a project folder with a drive, written as /d/folder like in Git Bash. "" means: not clear.
const DRIVE = /^[A-Za-z]:[\\/]/;
function winRoot(path) {
  if (!DRIVE.test(path) || winName(path.slice(2))) return "";
  const full = `/${path[0].toLowerCase()}${path.slice(2).replace(/[\\/]+/g, "/").replace(/\/$/, "")}`;
  return full.split("/").length > 2 && !/\/\.{1,2}(\/|$)/.test(full) ? full : "";
}
// D:\\x, D:/x and /D/x are the same place, upper and lower case do not count.
function winPath(path, root) {
  const p = path.replace(/\\/g, "/").replace(/^([A-Za-z]):(?=\/)/, "/$1");
  const lower = (x) => x.replace(/[A-Z]/g, (c) => c.toLowerCase()); // only ASCII, the rest counts as another folder
  return lower(p) === lower(root) || lower(p).startsWith(`${lower(root)}/`) ? root + p.slice(root.length) : p;
}
// Windows knows several names for one file: ".env.", ".env::$DATA", "ENV~1". Also devices like CON and network paths.
function winName(path) {
  const parts = path.split(/[\\/]/);
  if (/^[\\/]{2}/.test(path)) return OUTSIDE;
  if (parts.some((x) => /[. ]$/.test(x) && x !== "." && x !== "..")) return "rules.unclear_file_name";
  if (/~\d/.test(path) || /:/.test(path.replace(DRIVE, ""))) return "rules.unclear_file_name";
  return parts.some((x) => /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[\d\u00b9\u00b2\u00b3])(\.|$)/i.test(x)) ? "rules.unclear_file_name" : "";
}
const PROGRAM_FILE = either(/(^|\/)(node|npm|npx|pnpm|yarn|bun|git|vercel|tsc|eslint|prettier|vitest|jest|biome|cargo|go|python3?)$|\.(exe|com|cmd|bat|dll|ps1|vb[se]|jse|ws[fh]|msc|pif|scr)$|(^|\/)(node|npm|npx|pnpm|yarn|bun|git|vercel|tsc|eslint|prettier|vitest|jest|biome)\.js$/i); // cmd.exe looks for programs in the current folder first

// Is the path inside the project? This does not resolve symlinks.
export function pathProblem(path, root) {
  if (path.startsWith("~")) return OUTSIDE;
  const full = posix.resolve(root, path);
  if (full !== root && !full.startsWith(`${root}/`)) return OUTSIDE;
  return SECRET.test(full.slice(root.length)) ? "rules.secrets" : "";
}

// Takes a command line apart into commands and words. null means: cannot be taken apart safely.
// win: T3 does not say whether Bash or PowerShell runs the command. Then only what both read the same way counts.
export function splitCommand(text, win = false) {
  if (win && /[^\x20-\x7e\n\t\p{L}]/u.test(text)) return null; // PowerShell also accepts typographic quotes and dashes
  const edge = (i) => i >= text.length || " \t\n;|&>".includes(text[i]);
  const parts = [];
  let words = [], piped = false, word = "", has = false, target = false, tilde = false, glob = false;
  const endWord = () => {
    if (!has) return;
    words.push({ text: word, target, ...(tilde && { tilde }), ...(glob && { glob }) });
    target = has = tilde = glob = false;
    word = "";
  };
  const endPart = () => {
    endWord();
    if (target) return false;
    if (words.length) parts.push(Object.assign(words, piped && { piped }));
    words = [];
    piped = false;
    return true;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (win && (c === "," || ((c === "'" || c === '"') && has && !/^--?[\w-]+=$/.test(word)))) return null;
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) return null;
      word += text.slice(i + 1, end);
      has = true;
      i = end;
      if (win && (!edge(i + 1) || /"|\\$/.test(word))) return null; // PowerShell 5 passes both on wrongly
    } else if (c === '"') {
      has = true;
      for (i++; ; i++) {
        if (i >= text.length || text[i] === "$" || text[i] === "`") return null;
        if (text[i] === '"') break;
        if (text[i] === "\\") {
          if (i + 1 >= text.length || text[i + 1] === "\n" || (win && '"$`'.includes(text[i + 1]))) return null;
          if ('"\\$`'.includes(text[i + 1])) i++; // before other characters the backslash stays
        }
        word += text[i];
      }
      if (win && (!edge(i + 1) || word.endsWith("\\"))) return null;
    } else if (c === " " || c === "\t") endWord();
    else if (c === "\n" || c === ";") {
      if (!endPart()) return null;
    } else if (c === "&" || c === "|") {
      const pipe = c === "|" && text[i + 1] !== c;
      if (text[i + 1] === c) i++;
      else if (c === "&") return null; // background
      if (!endPart()) return null;
      piped = pipe;
    } else if (c === ">") {
      if (/^[012]$/.test(word)) {
        word = "";
        has = false;
      }
      endWord();
      if (target) return null;
      if (text[i + 1] === ">") i++;
      if (text[i + 1] === "&") {
        if (!/^&[12](\s|$|;|\||&)/.test(text.slice(i + 1))) return null;
        i += 2;
      } else target = true;
    } else if ("$`<()\\#!{}?[]".includes(c) || c < " ") return null; // patterns other than * too: the shell puts any files in there
    else if (c === "=" && !has) return null; // zsh turns =node into the path of the program
    else {
      if (c === "*") glob = true;
      if (c === "~" && !has && text[i + 1] === "/") tilde = true; // inside quotes the shell does not resolve it
      word += c;
      has = true;
    }
  }
  return endPart() ? parts : null;
}

const READERS = new Set(["ls", "pwd", "cat", "head", "tail", "wc", "which", "echo", "stat",
  "du", "df", "cut", "basename", "dirname", "true", "tr", "column", "nl", "cmp", "shasum", "md5", "realpath", "readlink", "comm", "fold", "rev"]);
const TEXT_TOOLS = new Set(["grep", "egrep", "fgrep", "rg", "sed", "echo", "printf"]);
// Only these take plain text as input in PowerShell. ls, cat, cp and mv turn the input into paths there.
const PIPE_ENDS = new Set(["head", "tail", "wc", "grep", "egrep", "fgrep", "cut", "tr", "sort", "uniq", "sed"]);
const WRITERS = new Set(["mkdir", "touch", "cp", "mv"]);
const NODE_CHECKERS = new Set(["eslint", "prettier", "vitest", "jest"]);
const CHECKERS = new Set([...NODE_CHECKERS, "tsc", "biome", "ruff", "mypy", "pytest"]);
// Runs code from the project. Together with a write command, code would run that nobody has checked yet.
const RUNS = new Set([...CHECKERS, "npm", "pnpm", "yarn", "bun", "npx", "node", "cargo", "go", "idf.py", "vercel", "sh", "bash", "zsh"]);
const SCRIPTS = /^(test|build|lint|typecheck|type-check|check|format|fmt|dev|start|preview|deploy)([:.-][\w:.-]+)?$/;
// Scripts that rewrite files, by their name: format, lint:fix, check:write, but not format:check.
const REWRITES = /(^|[:.-])(format|fmt|fix|autofix|write|update)([:.-]|$)(?!(.*[:.-])?check$)/;
const GIT_LOCAL = new Set(["status", "diff", "log", "show", "rev-parse", "ls-files", "blame", "describe", "shortlog", "merge-base", "ls-tree", "rev-list",
  "add", "commit", "checkout", "switch", "restore", "stash", "merge", "reset", "cherry-pick", "revert", "branch", "tag"]);
// These change files in the working tree, so they need "write" as well.
const GIT_WRITES = new Set(["checkout", "switch", "restore", "reset", "stash", "merge", "rebase", "pull", "cherry-pick", "revert"]);
const PUSH_OPTIONS = new Set(["-u", "--set-upstream", "--tags", "--follow-tags", "--dry-run", "-n", "-v", "--verbose", "-q", "--quiet", "--progress"]);
const PULL_OPTIONS = new Set(["--ff-only", "--rebase", "--no-rebase", "--prune", "-p", "--tags", "--all", "-q", "--quiet", "-v"]);
const REF = /^[A-Za-z0-9][\w./-]*$/;
const REMOTE = /^(origin|upstream)$/; // another name can also be a folder
const KNOWN_REF = /^(HEAD|main$|master$|origin\/|[0-9a-f]{7,40}$|v\d+\.\d)/;

const GIT_PLAIN = new Set(["--no-optional-locks", "--no-pager"]);

function git(all, root, use) {
  const args = [...all];
  while (GIT_PLAIN.has(args[0])) args.shift();
  const [sub, ...rest] = args;
  use(sub === "push" ? "push" : "git");
  if (GIT_WRITES.has(sub) && !(sub === "stash" && /^(list|show)$/.test(rest[0] ?? ""))) use("write");
  const flags = rest.filter((a) => a.startsWith("-"));
  const names = rest.filter((a) => !a.startsWith("-"));
  // git also accepts long options cut short, so the beginning counts.
  if (flags.some((f) => /^--(ex|up|rec|out|te|no-v|no-i|git|work|conf)/.test(f))) return OPTION;
  if (rest.some((a) => GLOB.test(a))) return "rules.unclear_target";
  if (sub === "commit" && flags.some((f) => /^-[a-zA-Z]*[nt]/.test(f))) return OPTION;
  if (/^(commit|tag|merge)$/.test(sub) && flags.some((f) => /^(-[a-zA-Z]*F|--f(il?e?)?(=|$))/.test(f))) return OPTION; // text from a file
  if (sub === "stash" && (names[0] === "push" || rest.includes("--")) && changes(names, root)) return HOOKS;
  if (sub === "stash" && flags.some((f) => /^(-[a-z]*a|--a)/.test(f) || (names[0] === "show" && /^(-[a-z]*u|--[io])/.test(f)))) return "rules.ignored_files";
  // without a repo, git diff compares two folders including .env
  if (sub === "diff" && names.length > 1 && !names.some((n) => KNOWN_REF.test(n)) && !names.every((n) => PLAIN_FILE.test(n))) return "rules.compares_folders";
  if (sub === "add" && flags.some((f) => /^(--f|-[a-zA-Z]*f)/.test(f))) return "rules.ignored_files";
  if (/^(merge|cherry-pick|revert|rebase)$/.test(sub) && flags.some((f) => /^(--str|-[a-zA-Z]*[sX])/.test(f))) return OPTION;
  if (sub === "checkout" || sub === "restore") {
    if (flags.some((f) => f.startsWith("--p"))) return OPTION;
    return names.some((n) => n.startsWith(":") || posix.resolve(root, n) === root) ? "rules.unclear_target" : (names.some((n) => HOOK_FOLDER.test(inside(n, root))) && HOOKS) || changes(names.filter((n) => n !== "HEAD"), root);
  }
  if (GIT_LOCAL.has(sub)) return "";
  if (sub === "push" || sub === "fetch" || sub === "pull") {
    const known = sub === "push" ? PUSH_OPTIONS : PULL_OPTIONS;
    if (flags.some((f) => !known.has(f))) return sub === "push" ? "rules.push_option" : OPTION;
    if (names[0] && !REMOTE.test(names[0])) return "rules.git_address";
    return names.some((n) => !REF.test(n)) ? "rules.push_target" : "";
  }
  if (sub === "remote") return rest.every((a) => a === "-v") ? "" : "rules.git_settings";
  if (sub === "worktree") return rest[0] === "list" && rest.slice(1).every((a) => a === "--porcelain") ? "" : UNKNOWN;
  if (sub === "reflog") return !names.length || names[0] === "show" || names[0] === "HEAD" ? "" : UNKNOWN;
  if (sub === "rebase") return flags.some((f) => /^-[a-z]*[xi]/.test(f) || f.startsWith("--i")) ? OPTION : "";
  return UNKNOWN;
}

function packages(args, root, use, tool) {
  const [sub, ...rest] = args;
  const adds = /^(install|i|ci|add)$/.test(sub ?? ""), lists = /^(ls|list|outdated)$/.test(sub ?? "");
  const script = sub === "run" || sub === "run-script" ? rest[0] ?? "" : "";
  if (adds) use("install");
  else if (lists) use("read");
  else use("run");
  if (/^deploy/.test(script)) use("deploy");
  if (REWRITES.test(script)) use("write");
  // Packages bring their own install scripts. "--ignore-scripts false" means "run them".
  // For the other tools the option does not count, hook files in the project can run in spite of it.
  if (adds && (tool !== "npm" || !rest.includes("--ignore-scripts") || rest.some((a) => /^(false|null)$/i.test(a)))) use("run");
  // yarn and bun run the package script of that name if they do not know the command
  if ((lists || (adds && sub.length < 3)) && (tool === "yarn" || tool === "bun")) use("run");
  // Only known options: npm also understands short forms and bundled letters.
  if (args.some((a) => a.startsWith("-") && !/^(-D|--save-dev|-E|--save-exact|-s|--silent|--ignore-scripts|--frozen-lockfile)$/.test(a))) return OPTION;
  if (adds) {
    // only packages from the registry, no addresses and folders
    return rest.some((a) => /\.(tgz|tar|gz)$/i.test(a) || !a.startsWith("-") && !/^(@[\w.-]+\/)?\w[\w.-]*(@([\^~]?\d[\w.-]*|[a-z][\w-]*))?$/i.test(a)) ? "rules.package_address" : "";
  }
  if (sub === "run" || sub === "run-script") return SCRIPTS.test(rest[0] ?? "") ? "" : "rules.unknown_script";
  if (lists) return "";
  return /^(test|t|start|build)$/.test(sub ?? "") ? "" : UNKNOWN;
}

// Checks only known harmless options, because many tools load foreign code through options.
const checker = (args, tool) => (tool === "prettier" && !args.some((a) => a === "--check" || a === "--write") ? "rules.shows_files" : args.some((a) => /^[-@]/.test(a) && !/^(--noEmit|--fix|--check|--write|--run|--coverage|--watch=false|-q|-v|-x|--quiet|--verbose)$/.test(a)) ? OPTION : "");
// Subcommands that only look. Any other word there, like "init" or "clean", counts as writing.
const LOOKS = { biome: new Set(["check", "lint", "ci", "format"]), ruff: new Set(["check"]) };
// Tests and linters are "run". Those that can change files in the project need "write" as well.
function check(args, tool, use) {
  use("run");
  const sub = args.find((a) => !a.startsWith("-"));
  if (args.some((a) => a === "--fix" || a === "--write") || (LOOKS[tool] && !LOOKS[tool].has(sub)) || (tool === "ruff" && args.includes("format")) || (tool === "vitest" && args.includes("init")) ||
    (tool === "tsc" && !(args.length === 1 && args[0] === "--noEmit"))) use("write"); // "--noEmit null" writes, so nothing may follow
  return checker(args, tool);
}
// The path from the project folder on, without "./", "//" and "x/.."
const inside = (path, root) => posix.resolve(root, path).slice(root.length + 1);
const changes = (args, root) => (args.some((a) => a && !a.startsWith("-") && EXECUTES.test(inside(a, root))) ? HOOKS : "");
const HOOK_FOLDER = either(/(^|\/)(git-?)?hooks$/i);
// Into a folder, cp and mv put the file under its old name.
const landings = (args, root) => {
  const names = args.filter((a) => !a.startsWith("-")), to = names.at(-1);
  return [...names, ...names.slice(0, -1).map((n) => posix.join(to, posix.basename(posix.resolve(root, n))))];
};
const none = (args, bad, why = OPTION) => (args.some((a) => bad.test(a)) ? why : "");

const search = (args) => none(args, /^-(?![nivclwoqEFHhABCe\d]+$)/); // not recursive, that would read .env too

// rg always searches folders completely. It shows contents there only from source code, otherwise file names at most.
function ripgrep(args) {
  const names = [];
  let filtered = false, namesOnly = false, pattern = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const [, option, joined] = /^(-g|--glob|-t|--type)(?:=(.*))?$/s.exec(a) ?? [];
    if (option) {
      const value = joined ?? args[++i] ?? "";
      if (!(option.includes("g") ? SOURCE_FILTER.test(value) : SOURCE_TYPES.has(value))) return OPTION;
      filtered = true;
    } else if (/^-[ABCm]$/.test(a)) {
      if (!/^\d+$/.test(args[++i] ?? "")) return OPTION;
    } else if (a === "-e") {
      if (args[++i] === undefined) return OPTION;
      pattern = true;
    } else if (a === "--files") namesOnly = pattern = true;
    else if (/^-[nilwcvFSoHN]+$/.test(a)) namesOnly ||= /[lc]/.test(a);
    else if (a.startsWith("-")) return OPTION;
    else names.push(a);
  }
  const files = pattern ? names : names.slice(1); // with -e every name is a path
  return filtered || namesOnly || (files.length && files.every((f) => PLAIN_FILE.test(f))) ? "" : "rules.searches_folders";
}

// The program counts as this kind, whatever its options are.
const as = (kind, problem) => (args, root, use) => (use(kind), problem(args, root, use));
const PROGRAMS = {
  git,
  npm: packages, pnpm: packages, yarn: packages, bun: packages,
  // Without --no-install, npx downloads any package of that name.
  npx: (a, root, use) => (/^--no(-install)?$/.test(a[0] ?? "") && NODE_CHECKERS.has(a[1]) ? check(a.slice(2), a[1], use) || changes(a.slice(2), root) : "rules.unknown_program"),
  node: as("run", (a) => (a[0] === "--test" && !a.slice(1).some((x) => x.startsWith("-")) ? "" : a[0] === "--check" && a.length === 2 ? "" : "rules.starts_script")),
  cargo: (a, root, use) => (use("run"), a[0] === "fmt" && !a.includes("--check") && use("write"), /^(build|test|check|clippy|fmt)$/.test(a[0] ?? "") ? none(a, /^(\+|-(?!(-release|-workspace|-all|-all-targets|-tests|-locked|-check|-quiet|-verbose|q|v)$))/) : UNKNOWN),
  // go build puts the program into the folder it runs in
  go: (a, root, use) => (use("run"), /^(build|fmt)$/.test(a[0] ?? "") && use("write"), /^(build|test|vet|fmt)$/.test(a[0] ?? "") ? none(a, /^-(?!(v|race|short|cover|count=\d+)$)/) : UNKNOWN),
  "idf.py": as("run", (a) => (a.length === 1 && a[0] === "build" ? "" : UNKNOWN)),
  vercel: as("deploy", (a) => (a.every((x) => /^(deploy|--prod|--yes|-y)$/.test(x)) ? "" : UNKNOWN)),
  find: as("read", (a) => none(a, /^-(exec|ok|delete|fprint|fls|files0)/, "rules.find_action")),
  sort: as("read", (a) => none(a, /^-(?![bdfghinrsuVMk\d.,]+$|t.?$)/)),
  uniq: as("read", (a) => (a.filter((x) => !/^-[cdiu]+$/.test(x)).length > 1 ? "rules.overwrites_file" : none(a, /^-(?![cdiu]*$)/))), // "-" counts as the first file
  sed: as("read", (a) => (a[0] === "-n" && /^[\d,$]+p(;[\d,$]+p)*$/.test(a[1] ?? "") && !a.slice(2).some((x) => x.startsWith("-")) ? "" : "rules.sed")),
  rg: as("read", ripgrep),
  tree: as("read", (a) => none(a, /^-(?![adfL\d]+$)/)),
  date: as("read", (a) => (a.every((x) => x === "-u" || /^\+/.test(x)) ? "" : OPTION)),
  sleep: as("read", (a) => (a.length === 1 && /^\d{1,3}$/.test(a[0]) ? "" : UNKNOWN)),
  // In zsh and bash, "printf -v 'a[$(...)]'" runs commands.
  printf: as("read", (a) => (a.some((x) => /^-|[$`[]/.test(x)) || /%(?!s)/.test((a[0] ?? "").replaceAll("%%", "")) ? "rules.unclear_notation" : "")), // "%n" and "%d" change variables like PATH in the shell,
  grep: as("read", search), egrep: as("read", search), fgrep: as("read", search),
  diff: as("read", (a) => (a.some((x) => !x.startsWith("-") && !PLAIN_FILE.test(x)) ? "rules.compares_folders" : none(a, /^-(?![uwbBq\d]+$)/))),
  rm: as("write", (a, root) => {
    if (!a.length || a.some((x) => GLOB.test(x))) return "rules.deletes_files";
    if (a.some((x) => x.startsWith("-") && x !== "-f")) return "rules.deletes_folder";
    return a.some((x) => posix.resolve(root, x) === root) ? "rules.deletes_project" : changes(a, root);
  }),
  // null: needs no kind of its own, the commands after it do
  cd: (a, root, use) => (use(null), a.length === 1 && !a[0].startsWith("-") ? changes(a, root) : "rules.changes_folder"),
};

const startable = (path, root) => PROGRAM_FILE.test(path) || /^[^/]+\.js$/i.test(inside(winPath(path, root), root));

// Places where the text of a commit message stands
function messages(args) {
  const at = new Set();
  for (let i = 1; i < args.length; i++) if (/^(-a?m|--message)$/.test(args[i])) at.add(++i);
  return at;
}

// What also applies on Windows, for every word of a command.
function winProblem(words, root) {
  const [first = "", ...args] = words.filter((w) => !w.target).map((w) => w.text);
  const name = posix.basename(first);
  if (first !== name) return "rules.unclear_command"; // every shell reads programs with a path differently
  while (name === "git" && GIT_PLAIN.has(args[0])) args.shift();
  if (/^(sh|bash|zsh)$/.test(name)) return "rules.unclear_command";
  if (words.piped && !PIPE_ENDS.has(name)) return "rules.unclear_notation";
  if (name === "rm" && !args.includes("-f")) return "rules.may_delete_folder"; // PowerShell does not know -f and gives up
  const isPackage = PROGRAMS[name] === packages;
  const pattern = name === "rg" && !args.some((a) => /^-\w*e|^--files$/.test(a)) ? args.findIndex((a) => !a.startsWith("-")) : -1;
  for (const { text } of words.filter((w) => w.target)) {
    const why = text === "/dev/null" ? "" : winName(text) || (startable(text, root) && HOOKS);
    if (why) return why;
  }
  const written = name === "cp" || name === "mv" ? landings(args.map((a) => winPath(a, root)), root) : WRITERS.has(name) || (name === "git" && /^(checkout|restore)$/.test(args[0])) || name === "go" ? args.slice(name === "git") : name === "tsc" ? args.map((a) => a.replace(/\.[cm]?tsx?$/, ".js")) : [];
  if (name === "go") written.push(...args.map((a) => posix.normalize(a).replace(/(\/v\d+)?\/?$/, "")));
  if (written.some((a) => !a.startsWith("-") && startable(a, root))) return HOOKS;
  for (const [i, arg] of args.entries()) {
    if (/^-(?!-).*\./.test(arg)) return OPTION; // PowerShell splits "-q.claude" into two words
    if (!arg || arg === "--%" || (arg.startsWith("@") && !isPackage)) return "rules.unclear_notation";
    if (RUNS.has(name) && /[&|^%<>!()]/.test(arg)) return "rules.unclear_notation"; // goes through cmd.exe there
    if (name === "echo" || (name === "git" && args[0] === "commit" && messages(args).has(i))) continue;
    if (arg.includes("'")) return "rules.unclear_notation"; // under PowerShell the Unix tools remove it themselves
    if (i === pattern) continue;
    if (arg.startsWith("-") && /[\\:]/.test(arg)) return OPTION;
    if (GLOB.test(arg) && !SOURCE_FILTER.test(arg.replace(/^--glob=/, "")) && !SOURCE_GLOB.test(arg)) return "rules.unclear_target";
    if (isPackage || (name === "go" && arg === "./...")) continue;
    // HEAD~1 and HEAD:file exist only in git
    const path = name === "git" ? arg.replace(/^HEAD~\d+(?=$|:|\.\.)/, "HEAD").replace(/^(\w[\w/-]+)?:(?!:|[\\/])/, "") : arg;
    const why = winName(path);
    if (why) return why;
  }
  return "";
}

// uses: collects the kinds, only valid if there is no problem.
function simple(rawWords, root, depth, home, win, uses) {
  if (win) {
    const why = winProblem(rawWords, root);
    if (why) return why;
    rawWords = rawWords.map((w) => ({ ...w, text: winPath(w.text, root) }));
  }
  // The shell turns ~/ into the home folder. Resolved before all checks, so they see the real path.
  const words = rawWords.map((w) => (w.tilde && home && root.startsWith(`${home}/`) ? { ...w, text: home + w.text.slice(1) } : w));
  for (const { text } of words.filter((w) => w.target)) {
    if (text === "/dev/null") continue;
    const why = GLOB.test(text) ? "rules.unclear_target" : pathProblem(text, root) || changes([text], root);
    if (why) return why;
    uses.add("write");
  }
  const [first, ...args] = words.filter((w) => !w.target).map((w) => w.text);
  if (!first) return "rules.unclear_command";
  if (first.includes("/") && !SAFE_BIN.has(posix.dirname(first))) return "rules.unknown_program";
  const name = posix.basename(first);
  if (words.some((w) => w.glob && (!GLOB_READERS.has(name) || !SOURCE_GLOB.test(w.text.startsWith(`${root}/`) ? w.text.slice(root.length + 1) : w.text) || (GREPS.has(name) && w.text.startsWith("*"))))) return "rules.unclear_target"; // grep *.md would take a file "-rfx.md" as an option
  if (name === "sudo" || name === "doas") return "rules.sudo";
  // Codex wraps commands like this: /bin/zsh -lc "..."
  if (name === "sh" || name === "bash" || name === "zsh") {
    if (depth || args.length !== 2 || !/^-l?c$/.test(args[0])) return "rules.unclear_command";
    return classifyText(args[1], root, depth + 1, home, win, uses);
  }
  for (const [i, arg] of args.entries()) {
    if (name === "git" && args[0] === "commit" && messages(args).has(i)) continue; // text of the message
    const value = arg.startsWith("-") ? arg.replace(/^--?[\w-]*=?/, "") : arg;
    if (!value || value === "/dev/null") continue;
    if (SECRET.test(value) || SECRET.test(posix.normalize(value))) return "rules.secrets";
    if (TEXT_TOOLS.has(name) && !/^[/~]|\.\./.test(value)) continue; // search pattern
    if (name === "git" && /^[\w@^~/-]+\.\.\.?[\w@^~/-]*$/.test(value) && !/^[/~]/.test(value) && !value.includes("/..")) continue; // main..HEAD
    const why = pathProblem(value, root);
    if (why) return why;
  }
  const own = new Set();
  const why = accept(name, args, root, (kind) => own.add(kind));
  // A program that names no kind must not hide behind its neighbours.
  for (const kind of own.size ? own : ["unknown"]) uses.add(kind);
  return why;
}

function accept(name, args, root, use) {
  if (Object.hasOwn(PROGRAMS, name)) return PROGRAMS[name](args, root, use, name);
  if (CHECKERS.has(name)) return check(args, name, use) || changes(args, root);
  if (READERS.has(name)) return use("read"), "";
  if (WRITERS.has(name)) use("write");
  if (name === "cp" || name === "mv") {
    if (args.filter((a) => !a.startsWith("-")).length < 2) return "rules.unclear_target";
    if (args.some((a) => HOOK_FOLDER.test(inside(a, root)))) return HOOKS;
    if (args.some((a) => a.startsWith("-") && !/^-[pfnv]+$/.test(a))) return OPTION;
    return changes(landings(args, root), root);
  }
  if (WRITERS.has(name)) return args.some((a) => a.startsWith("-") && !/^-[pfnv]+$/.test(a)) ? OPTION : changes(args, root);
  return UNKNOWN;
}

function isRoot(word, root, home, win) {
  if (!word) return false;
  const path = win ? winPath(word.text, root) : word.tilde && home ? home + word.text.slice(1) : word.text;
  return posix.resolve(root, path) === root;
}

function classifyText(text, root, depth, home, win, uses) {
  const parts = splitCommand(text, win);
  if (!parts?.length) return "rules.unclear_command";
  const names = parts.map((p) => posix.basename(p.find((w) => !w.target)?.text ?? "")); // a redirection can stand before the program
  if (parts.length > 1 && names.some((n) => /^(sh|bash|zsh)$/.test(n))) return "rules.unclear_command"; // otherwise every level checks only itself
  const writes = parts.some((p, i) => names[i] === "cp" || names[i] === "mv" || p.some((w) => w.target && w.text !== "/dev/null"));
  if (writes && names.some((n) => RUNS.has(n))) return "rules.writes_and_runs";
  // A subfolder can be a repo of its own whose settings start programs.
  if (names.includes("git") && parts.some((p, i) => names[i] === "cd" && !isRoot(p.filter((w) => !w.target)[1], root, home, win))) return "rules.git_subfolder";
  for (const words of parts) {
    const why = simple(words, root, depth, home, win, uses);
    if (why) return why;
  }
  return "";
}

// request: { kind, command?, files?, hooks? }, root: project folder, home: home folder for ~/
export function classify({ kind, command, files, hooks }, rootPath, home = homedir()) {
  const given = String(rootPath ?? "");
  const win = DRIVE.test(given);
  const root = win ? winRoot(given) : given.replace(/\/+$/, "");
  if (!root.startsWith("/") || root.startsWith("//")) return NO("rules.no_project_folder");
  if (hooks) return NO("rules.git_hooks");
  if (kind === "command") {
    if (typeof command !== "string" || !command) return NO("rules.no_command");
    if (command.length > 1500) return NO("rules.long_command");
    const uses = new Set();
    const why = classifyText(command, root, 0, win ? "" : home, win, uses); // the Mac does not know the home folder there
    return why ? NO(why) : YES([...uses].filter(Boolean));
  }
  if (kind === "file-change" || kind === "file-read") {
    if (!Array.isArray(files) || !files.length || files.some((f) => typeof f !== "string" || !f)) return NO("rules.no_file");
    for (const file of files) {
      const path = win ? winPath(file, root) : file;
      const why = (GLOB.test(file) && "rules.unclear_file") || (win && winName(file)) || pathProblem(path, root) ||
        (kind === "file-change" && (changes([path], root) || (win && startable(path, root) && HOOKS)));
      if (why) return NO(why);
    }
    return YES([kind === "file-change" ? "write" : "read"]);
  }
  return NO(kind === "permission" ? "rules.more_rights" : "rules.unknown_kind");
}
