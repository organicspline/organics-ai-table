// User settings. Anything wrong in the file stops the start: an error names the key or line, never the content.
import { randomUUID } from "node:crypto";
import { accessSync, chmodSync, closeSync, constants, fchmodSync, fstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { SERIAL } from "./board.mjs";
import { MAX_BUTTONS, MAX_NAME, MAX_TEXT } from "./desk.mjs";
import { createI18n, LANGUAGES } from "./i18n.mjs";
import { LIMITS } from "./state.mjs";
import { runLine } from "./terminal.mjs";

export const CONFIG_PATH = join(homedir(), "Library/Application Support/Organics AI Table/config.json");
const allOn = (...names) => Object.freeze(Object.fromEntries(names.map((name) => [name, true])));

// null: serial is not set up yet, t3Home is ~/.t3, whisperPath is searched, voiceName fits the language, presets are the ones in locales/.
export const DEFAULTS = Object.freeze({
  version: 1,
  language: "en-US",
  serial: null,
  t3Home: null,
  whisperPath: null,
  voiceName: null,
  devices: Object.freeze({}), // T3 label -> name on the display
  features: allOn("approve", "answer", "stop", "send", "newTask", "voice", "peers"),
  approvals: allOn("read", "write", "run", "install", "git", "push", "deploy"),
  peers: Object.freeze([]), // T3 environment ids
  noticeAccepted: 0,
  presets: null,
});

// What is wrong, without saying in which file. problem: a ConfigError with the code "invalid".
export const problemText = ({ text, vars, key }, t) => t(`config.${text}`, { ...vars, key: key ? `"${key}"` : t("config.whole_file") });

// The message is in the language of the file, English if that is unknown.
// code: "missing" | "unreadable" | "permissions" | "syntax" (with line) | "invalid" (with key) | "not_saved"
export class ConfigError extends Error {
  constructor(text, vars, { code, key, line, language = DEFAULTS.language }) {
    const { t } = createI18n(language, { onMissing: () => {} });
    const problem = problemText({ text, vars, key }, t);
    super(code === "invalid" ? t("config.settings", { problem }) : problem);
    this.name = "ConfigError";
    Object.assign(this, { code, text, vars });
    this.key = key;
    this.line = line;
  }
}

// A key can be anything somebody pasted, so only plain names are repeated.
const inner = (parent, name) => `${parent ? `${parent}.` : ""}${/^[\w-]{1,40}$/.test(name) ? name : "(unusual name)"}`;
// Only validate() catches this one and names it in the right language.
class Problem extends Error {
  constructor(key, text, vars) {
    super(text);
    Object.assign(this, { key, text, vars });
  }
}
const invalid = (key, text, vars) => {
  throw new Problem(key, text, vars);
};
const languageOf = (raw) => (LANGUAGES.includes(raw?.language) ? raw.language : DEFAULTS.language);
const named = (raw, work) => {
  try {
    return work();
  } catch (error) {
    if (error instanceof Problem) throw new ConfigError(error.text, error.vars, { code: "invalid", key: error.key, language: languageOf(raw) });
    throw error;
  }
};
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value, max, forbidden = /[\x00-\x1f\x7f]/) => typeof value === "string" && value.trim() !== "" && value.length <= max && !forbidden.test(value);
const isSerial = (value) => typeof value === "string" && SERIAL.test(value);

// text: the end of a key config.* in locales/
const rule = (ok, text, vars) => (value, key) => (ok(value) ? value : invalid(key, text, vars));
const orNull = (check) => (value, key) => (value === null ? null : check(value, key));
const path = rule((value) => isText(value, 1000) && isAbsolute(value), "path");
const flag = rule((value) => typeof value === "boolean", "boolean");
const list = (check, max, text, vars) => (value, key) =>
  (Array.isArray(value) && value.length <= max ? value.map((entry, i) => check(entry, `${key}[${i}]`)) : invalid(key, text, vars));

// Only the keys in checks are allowed. Without defaults every key has to be there.
const object = (checks, defaults = {}) => (value, key) => {
  if (!isObject(value)) invalid(key, "object");
  for (const name of Object.keys(value)) if (!Object.hasOwn(checks, name)) invalid(inner(key, name), "unknown");
  return Object.fromEntries(Object.entries(checks).map(([name, check]) => [name, check(Object.hasOwn(value, name) ? value[name] : defaults[name], inner(key, name))]));
};
const flags = (defaults) => object(Object.fromEntries(Object.keys(defaults).map((name) => [name, flag])), defaults);
const deviceName = rule((value) => isText(value, LIMITS.device), "device_name", { max: LIMITS.device });
// Labels are compared without upper and lower case, see deviceOf.
const devices = (value, key) => {
  if (!isObject(value)) invalid(key, "object");
  const seen = new Set();
  return Object.fromEntries(Object.entries(value).map(([label, name]) => {
    if (seen.has(label.toLowerCase())) invalid(inner(key, label), "repeated_label");
    seen.add(label.toLowerCase());
    return [label, deviceName(name, inner(key, label))];
  }));
};
const preset = object({
  name: rule((value) => isText(value, MAX_NAME), "text", { max: MAX_NAME }),
  // The display shows a preset in full before it is sent, so it must fit on the page.
  text: rule((value) => isText(value, MAX_TEXT, /[\x00-\x08\x0b-\x1f\x7f]/), "text", { max: MAX_TEXT }),
});

const config = object({
  version: rule((value) => value === 1, "version"),
  language: rule((value) => LANGUAGES.includes(value), "language", { list: LANGUAGES.join(", ") }),
  serial: orNull(rule(isSerial, "serial")),
  t3Home: orNull(path),
  whisperPath: orNull(path),
  voiceName: orNull(rule((value) => isText(value, 100) && !value.startsWith("-"), "voice")),
  devices,
  features: flags(DEFAULTS.features),
  approvals: flags(DEFAULTS.approvals),
  peers: list(rule((value) => typeof value === "string" && /^[0-9a-f-]{36}$/.test(value), "peer"), 100, "list"),
  noticeAccepted: rule((value) => value === 0 || value === 1, "notice"),
  presets: orNull(list(preset, MAX_BUTTONS - 1, "presets", { max: MAX_BUTTONS - 1 })),
}, DEFAULTS);

// Returns a fresh, complete config. Missing keys come from DEFAULTS, so a new version can add some.
export const validate = (raw) => named(raw, () => config(raw, ""));

// JSON.parse names no line for many errors and quotes the file, so this finds the place itself.
const TOKEN = /[ \t\r\n]*(?:([{}[\],:])|("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")|(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null))/y;
// line: where the text stops being JSON, else null. repeated: first key that an object holds twice, else null.
export function scan(text) {
  let at = 0, last = "", repeated = null;
  const take = (...kinds) => {
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(text);
    const kind = found && (found[1] ?? (found[2] ? "string" : "literal"));
    if (!kinds.includes(kind)) throw new Error("here");
    at = TOKEN.lastIndex;
    last = found[2];
    return kind;
  };
  const VALUE = ["{", "[", "string", "literal"];
  const value = (path, kind = take(...VALUE)) => {
    if (kind === "{" && take("}", "string") === "string") {
      const seen = new Set();
      do {
        const name = JSON.parse(last), key = inner(path, name); // decoded: "\u0070ush" is "push"
        if (seen.has(name)) repeated ??= key;
        seen.add(name);
        take(":");
        value(key);
      } while (take(",", "}") === "," && take("string"));
    } else if (kind === "[") {
      const first = take("]", ...VALUE);
      if (first === "]") return;
      value(`${path}[0]`, first);
      for (let i = 1; take(",", "]") === ","; i++) value(`${path}[${i}]`);
    }
  };
  let complete = false;
  try {
    value("");
    complete = true;
  } catch {}
  // The next thing after the last good one is wrong. At the end of the file it is the last good one itself.
  const next = text.slice(at).search(/\S/);
  if (complete && next < 0) return { line: null, repeated };
  return { line: text.slice(0, next < 0 ? at : at + next).split("\n").length, repeated };
}

const OTHERS = 0o177;
// May others on this Mac read or change the file? Only looks.
export function settingsOpen(path = CONFIG_PATH) {
  try {
    return (statSync(path).mode & OTHERS) !== 0;
  } catch {
    return false;
  }
}
// The settings decide what the display may approve, so nobody else may read or change the file.
// readOnly: for the doctor, which changes nothing. A file that others may read is then read as it is.
function readPrivate(path, readOnly) {
  let fd;
  try {
    fd = openSync(path, "r");
    const info = fstatSync(fd);
    if (!info.isFile()) throw Object.assign(new Error(), { code: "EFTYPE" });
    if (info.mode & OTHERS && !readOnly) {
      try {
        fchmodSync(fd, 0o600);
      } catch {
        throw new ConfigError("file_mode", { path }, { code: "permissions" });
      }
    }
    return readFileSync(fd, "utf8");
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    if (error.code === "ENOENT") throw new ConfigError("file_missing", { path, command: runLine("table.mjs", "setup") }, { code: "missing" });
    throw new ConfigError("file_unreadable", { reason: error.code, path }, { code: "unreadable" });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function loadConfig(path = CONFIG_PATH, { readOnly = false } = {}) {
  const text = readPrivate(path, readOnly).replace(/^\ufeff/, "");
  const { line, repeated } = scan(text);
  let raw;
  try {
    if (line === null) raw = JSON.parse(text);
  } catch {}
  if (raw === undefined) {
    throw new ConfigError("file_syntax", { line: line ?? 1, path }, { code: "syntax", line: line ?? 1 });
  }
  // JSON.parse keeps the last one. A second "approvals" block would bring back what the first one forbids.
  if (repeated) named(raw, () => invalid(repeated, "repeated"));
  return validate(raw);
}

// Writes a complete new file next to the old one and swaps them, so a crash never leaves half a file.
export function saveConfig(config, path = CONFIG_PATH) {
  const text = `${JSON.stringify(validate(config), null, 2)}\n`;
  const dir = dirname(path), draft = `${path}.${randomUUID()}.tmp`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  try {
    writeFileSync(draft, text, { mode: 0o600, flag: "wx", flush: true });
    renameSync(draft, path);
  } catch (error) {
    rmSync(draft, { force: true });
    throw error;
  }
}

// Changes only the language and reads the file again first, so nothing that was edited in the meantime gets lost.
// The demo also runs without a file. Then the language counts until it ends, and no file is made up.
export function saveLanguage(language, { demo = false, path = CONFIG_PATH } = {}) {
  try {
    saveConfig({ ...loadConfig(path), language }, path);
  } catch (error) {
    if (demo && error.code === "missing") return;
    if (error instanceof ConfigError) throw error;
    throw new ConfigError("not_saved", { reason: error.code ?? error.name, path }, { code: "not_saved", language });
  }
}

// What start.mjs and bridge.mjs need. --serial wins over the file but stays out of the config, so it is never saved.
export function startSettings(args, { demo = false, path = CONFIG_PATH } = {}) {
  let config;
  try {
    config = loadConfig(path);
  } catch (error) {
    if (!demo || error.code !== "missing") throw error;
    config = validate({});
  }
  const given = args.includes("--serial");
  const serial = given ? args[args.indexOf("--serial") + 1] : config.serial;
  if (!isSerial(serial)) named(config, () => invalid("serial", given ? "serial" : "serial_missing"));
  return { config, serial };
}

export const t3HomeOf = (config, user = homedir()) => config.t3Home ?? join(user, ".t3");
export function isProgram(path) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
// The T3 app puts its command into its own folder, the installer for the terminal into ~/.local/bin.
export const t3CliOf = (home, user = homedir()) => {
  const own = join(home, "bin/t3"), shared = join(user, ".local/bin/t3");
  return !isProgram(own) && isProgram(shared) ? shared : own;
};

// Texts for a program that has not read its settings yet. While they are missing or broken it speaks English.
export function savedTexts({ path = CONFIG_PATH, readOnly = false, onMissing = () => {} } = {}) {
  let { language } = DEFAULTS;
  try {
    ({ language } = loadConfig(path, { readOnly }));
  } catch {}
  return createI18n(language, { onMissing });
}
