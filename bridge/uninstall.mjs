// Removes what this project has written on this Mac. Order: look, show the whole list, ask, delete.
// Without a yes at a terminal nothing is deleted, and no option replaces it. A name alone is not enough:
// a file must also look like ours, an app must have our id, an access exactly our label. Everything else stays.
import { execFile } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync, rmdirSync, rmSync, unlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DISPLAY_PROGRAMS } from "./board.mjs";
import { CONFIG_PATH, loadConfig, t3CliOf } from "./config.mjs";
import { appPlaces, command, createProbe, t3Homes } from "./doctor.mjs";
import { SERVICE, t3Auth } from "./peers.mjs";
import { shellPath } from "./terminal.mjs";

const YES = "yes"; // what a person types, the same in every language
const BUNDLE = "io.github.organicspline.ai-table"; // as in app-macos/build-app.sh
const CLONE = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const ID = /^[0-9a-f-]{36}$/;
const NOT_FOUND = 44; // of "security"
// Of start.mjs, and of the accesses for 2 minutes in peers.mjs and doctor.mjs. A test compares them with the program.
export const T3_LABELS = ["Organics AI Table", "Organics AI Table pairing", "Organics AI Table confirm", "Organics AI Table setup"];
// More than what uses the display: all of these write files or get an access, and an open app belongs to it too.
export const RUNNING = `${DISPLAY_PROGRAMS}|start\\.mjs --|peers\\.mjs confirm|table\\.mjs (setup|flash|start|peers)|build-app\\.sh|AI Table\\.app/Contents/MacOS/`;

export const DELETE = {
  removeFile: unlinkSync, removeEmpty: rmdirSync,
  removeTree: (path) => rmSync(path, { recursive: true }), // deletes links in it, not what they point to
};
// The only way to the system. Tests bring their own Mac, and this one refuses to work for them.
export function createUninstallProbe() {
  if (process.env.NODE_TEST_CONTEXT) throw new Error("A test must never use the real Mac here");
  const home = homedir(), { isT3Home, t3CodeHome } = createProbe();
  return {
    platform: process.platform, home, temp: tmpdir(), configPath: CONFIG_PATH, clone: CLONE, isT3Home, t3CodeHome, t3Auth,
    apps: appPlaces(home).map((guard) => resolve(guard, "../../..")),
    run: (program, args) => new Promise((done) => execFile(program, args, { timeout: 60_000, maxBuffer: 256 << 20 }, (error, out) => done({ code: error ? error.code ?? null : 0, out }))),
    ...DELETE,
  };
}

// The accounts of our entries in what "security dump-keychain" prints. Without -d that has the names of entries, never a secret.
export const keychainAccounts = (dump) => [...new Set(dump.split(/^(?=keychain: )/m).flatMap((entry) => {
  const value = (name) => new RegExp(`^ +"${name}"<blob>="(.*)"$`, "m").exec(entry)?.[1];
  return /^class: "genp"$/m.test(entry) && value("svce") === SERVICE ? [value("acct") ?? ""] : [];
}))];

// The shell and Node can name the same folder in two ways, for example through a link.
const realOf = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
};
const shown = (text) => text.replace(/\p{C}/gu, "?"); // names of files can hold terminal codes
const reasonOf = (error, { t }) => (typeof error.code === "string" ? error.code : t("log.reason_unknown"));
const kindOf = (path) => {
  try {
    const info = lstatSync(path);
    return info.isSymbolicLink() ? "link" : info.isFile() ? "file" : info.isDirectory() ? "folder" : "other";
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
};

// Looks, and changes nothing. doomed: [{ text, hand, work }] will be deleted. stays: texts. left: [{ text, hand }] ours, but not deletable from here.
async function look({ probe, i18n, withBackups }) {
  const { t } = i18n, { home, configPath } = probe, temp = resolve(probe.temp);
  const doomed = [], stays = [], left = [], others = new Set();
  const byHand = (path) => t("uninstall.hand_file", { path: shown(path) });
  const problem = (text, hand) => left.push({ text, hand });

  // The first link on the way to a path, below the home folder or the folder for temporary files. What is behind it is not touched.
  function linkOn(path) {
    const base = [temp, home].find((folder) => path.startsWith(folder + sep)) ?? "/";
    let at = base;
    for (const part of relative(base, path).split(sep)) if (kindOf(at = join(at, part)) === "link") return at;
    return null;
  }
  function doom(path, kind, text, still = () => true) {
    const link = linkOn(path);
    if (link) {
      if (!left.some((one) => one.path === link)) left.push({ path: link, text: t("uninstall.link", { path: shown(link) }), hand: byHand(path) });
      return;
    }
    const remove = { file: probe.removeFile, tree: probe.removeTree, empty: probe.removeEmpty }[kind];
    // The person takes time to answer, so it looks again before it deletes.
    const work = async () => {
      const now = kindOf(path);
      if (now === null) return;
      if (linkOn(path) || now !== (kind === "file" ? "file" : "folder") || !(await still())) throw Object.assign(new Error(), { code: "CHANGED" });
      remove(path);
    };
    doomed.push({ text, hand: byHand(path), work });
  }
  // Something that cannot be read is reported, and the rest goes on.
  async function each(path, work) {
    try {
      await work();
    } catch (error) {
      problem(t("uninstall.unreadable", { path: shown(path), reason: reasonOf(error, i18n) }), byHand(path));
    }
  }
  const plist = async (app, key) => {
    const { code, out } = await probe.run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", join(app, "Contents/Info.plist")]);
    return code === 0 ? out.replace(/\n$/, "") : null;
  };
  const idOf = (app) => plist(app, "CFBundleIdentifier"); // null: not readable, for example in half an app
  const isOurs = async (app) => (await idOf(app)) === BUNDLE;

  let config = null, settingsUnknown = false;
  try {
    config = loadConfig(configPath, { readOnly: true });
  } catch (error) {
    settingsUnknown = error.code !== "missing";
    if (settingsUnknown) stays.push(t("uninstall.settings_broken", { problem: error.message }));
  }
  for (const id of config?.peers ?? []) others.add(id);

  await lookForAccesses();
  await lookInKeychain();
  for (const app of probe.apps) await each(app, () => lookForApp(app));
  await lookElsewhere();
  await each(dirname(configPath), lookInFolder);
  const log = join(home, "Library/Logs/organics-ai-table.log"); // as in app-macos/main.applescript
  await each(log, () => kindOf(log) && doom(log, "file", t("uninstall.row_log", { path: log })));
  await each(temp, lookInTemp);
  return { doomed, stays, left, others: [...others], settingsUnknown };

  async function lookForAccesses() {
    const homes = t3Homes(probe, config?.t3Home);
    // Perhaps on a disk that is not connected. The settings can be the only place where such a folder stands, and they go too.
    const missing = [...new Set([config?.t3Home, probe.t3CodeHome])].filter((folder) => folder && !homes.includes(folder));
    for (const folder of missing) problem(t("uninstall.t3_missing", { folder: shown(folder) }), t("uninstall.hand_t3_missing", { command: `T3CODE_HOME=${shellPath(folder)} ${command("uninstall")}` }));
    if (!homes.length && !missing.length) stays.push(t("uninstall.no_t3"));
    for (const folder of homes) {
      const auth = probe.t3Auth(folder), t3 = `T3CODE_HOME=${shellPath(folder)} ${shellPath(t3CliOf(folder, home))} auth session`;
      const sessions = async () => {
        const all = JSON.parse((await auth("list", "--json")).stdout);
        // An access without a label is normal, one without a client is a form this program does not know.
        if (!all.every((one) => one.client && typeof one.client === "object")) throw new Error();
        const found = all.filter((one) => T3_LABELS.includes(one.client.label));
        if (!found.every((one) => ID.test(one.sessionId))) throw new Error();
        return found;
      };
      let found;
      try {
        found = await sessions();
      } catch {
        // No reason: what T3 printed could hold something private.
        problem(t("uninstall.t3_unreadable", { folder: shown(folder) }), t("uninstall.hand_accesses", { list: `${t3} list`, revoke: `${t3} revoke <session-id>`, names: T3_LABELS.join(", ") }));
        continue;
      }
      for (const { sessionId: id, client: { label }, issuedAt } of found) {
        const date = /^\d{4}-\d\d-\d\dT\d\d:\d\d/.exec(issuedAt)?.[0].replace("T", " ") ?? "?";
        doomed.push({
          text: t("uninstall.row_access", { label, date, folder: shown(folder) }),
          hand: t("uninstall.hand_access", { command: `${t3} revoke ${id}` }),
          async work() {
            await auth("revoke", id);
            if ((await sessions()).some((one) => one.sessionId === id)) throw new Error();
          },
        });
      }
    }
  }

  async function lookInKeychain() {
    const security = (...args) => probe.run("/usr/bin/security", args);
    const unreadable = () => problem(t("uninstall.keychain_unreadable", { name: SERVICE }), t("uninstall.hand_keychain_all", { name: SERVICE }));
    // find and delete also say "not found" when the search itself fails, so only the list counts. null: not readable.
    const accountsNow = async () => {
      const { code, out } = await security("dump-keychain");
      return code === 0 ? keychainAccounts(out) : null;
    };
    const accounts = await accountsNow();
    if (!accounts) return unreadable();
    // If the list has none but the search finds one, the list has a form this program does not know.
    if (!accounts.length) return (await security("find-generic-password", "-s", SERVICE)).code === NOT_FOUND ? undefined : unreadable();
    // peers.mjs only writes ids of computers.
    if (accounts.some((account) => !ID.test(account))) stays.push(t("uninstall.stays_keychain", { name: SERVICE }));
    for (const id of accounts.filter((account) => ID.test(account))) {
      others.add(id);
      doomed.push({
        text: t("uninstall.row_keychain", { name: SERVICE, id }),
        hand: t("uninstall.hand_keychain", { name: SERVICE, id }),
        async work() {
          // It deletes one at a time, and another keychain can hold the same one.
          for (let i = 0; i < 10; i++) {
            const { code } = await security("delete-generic-password", "-s", SERVICE, "-a", id);
            if (code !== 0) break;
          }
          if ((await accountsNow())?.includes(id) !== false) throw new Error();
        },
      });
    }
  }

  async function lookForApp(app) {
    const id = kindOf(app) === null ? undefined : await idOf(app);
    if (id === BUNDLE) {
      const from = await plist(app, "OrganicsCloneFolder");
      doom(app, "tree", from !== null && realOf(from) === realOf(probe.clone) ? t("uninstall.row_app", { path: app }) : t("uninstall.row_app_from", { path: app, folder: shown(from ?? "?") }), () => isOurs(app));
    } else if (id === null) problem(t("uninstall.unknown_app", { path: app }), byHand(app));
    else if (id !== undefined) stays.push(t("uninstall.stays_app", { path: app }));
    // What an interrupted build-app.sh leaves behind: the old and the new app in a hidden folder.
    const folder = dirname(app);
    if (!existsSync(folder)) return;
    for (const name of readdirSync(folder).filter((one) => /^\.ai-table\.[A-Za-z0-9]{6}$/.test(one))) {
      const path = join(folder, name);
      if (kindOf(path) !== "folder") continue;
      // The ids of the apps in it. "" for anything that build-app.sh does not put there.
      const ids = () => Promise.all(readdirSync(path).map((inside) => (/^(old|new)\.app$/.test(inside) ? idOf(join(path, inside)) : "")));
      const still = async () => {
        const now = await ids();
        return now.length > 0 && now.every((id) => id === BUNDLE);
      };
      if (await still()) doom(path, "tree", t("uninstall.row_build", { path }), still);
      else if ((await ids()).every((id) => id === BUNDLE || id === null)) problem(t("uninstall.unknown_build", { path }), byHand(path));
    }
  }
  // Somebody can build the app into any folder. Spotlight only knows what it has indexed, so this is a hint.
  async function lookElsewhere() {
    const { code, out } = await probe.run("/usr/bin/mdfind", [`kMDItemCFBundleIdentifier == "${BUNDLE}"`]);
    if (code !== 0) return;
    for (const path of out.split("\n").filter((line) => line.startsWith("/") && !probe.apps.includes(line) && !line.includes("/.ai-table."))) stays.push(t("uninstall.stays_app_elsewhere", { path: shown(path) }));
  }

  function lookInFolder() {
    const folder = dirname(configPath), tools = join(folder, "tools"), backup = join(folder, "backup"), settings = basename(configPath);
    if (kindOf(folder) === null) return;
    if (linkOn(folder)) return doom(folder, "empty", ""); // only reports the link
    if (kindOf(folder) !== "folder") return stays.push(t("uninstall.stays_foreign", { path: folder }));
    // Dooms the files whose names fit and says whether nothing else is in the folder.
    const files = (path, fits, text) => {
      let only = true;
      for (const name of readdirSync(path)) {
        const file = join(path, name), found = kindOf(file);
        if (fits(name) && (found === "file" || found === "link")) {
          if (text) doom(file, "file", text(file));
          if (!text || found === "link") only = false;
        } else if (![tools, backup].includes(file) || found !== "folder") {
          only = false;
          stays.push(t("uninstall.stays_foreign", { path: shown(file) }));
        }
      }
      return only;
    };
    const emptied = (path, only) => only && doom(path, "empty", t("uninstall.row_folder", { path }));

    let only = files(folder, (name) => name === settings || (name.startsWith(`${settings}.`) && /^[0-9a-f-]{36}\.tmp$/.test(name.slice(settings.length + 1))), (path) => t("uninstall.row_settings", { path }));
    if (kindOf(tools) === "folder") {
      const all = files(tools, (name) => /^esptool-[0-9a-f]{12}(\.\d+\.tmp)?$/.test(name), (path) => t("uninstall.row_tool", { path }));
      emptied(tools, all);
      only &&= all;
    }
    if (kindOf(backup) === "folder") {
      const isBackup = (name) => /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-[0-9A-F]{12}\.(bin|json|bin\.part)|unfinished-[0-9A-F]{12}\.json)$/.test(name);
      const all = files(backup, isBackup, withBackups && ((path) => t("uninstall.row_backup", { path })));
      if (!withBackups && readdirSync(backup).some(isBackup)) stays.push(t("uninstall.stays_backups", { path: backup, command: command("uninstall", "--with-backups") }));
      emptied(backup, all);
      only &&= all;
    }
    emptied(folder, only);
  }

  // flash.mjs and voice.mjs delete theirs themselves, unless they were killed. One can hold a recording of the voice.
  // The tests of the firmware keep LVGL there, see firmware/tools/host.mjs.
  function lookInTemp() {
    const KNOWN = { "organics-flash-": /^(esptool\.tar\.gz|part-\d+\.bin|_MEI\w+)$/, "ai-table-": /^(ton\.wav|text\.txt)$/, "organics-lvgl-": /\.o$|^all\.a$/ };
    for (const name of readdirSync(temp)) {
      const inside = KNOWN[/^(organics-flash-|ai-table-|organics-lvgl-)[A-Za-z0-9]{6}$/.exec(name)?.[1]], path = join(temp, name);
      if (/^organics-lvgl-[0-9a-f]{12}\.a$/.test(name) && kindOf(path) === "file") doom(path, "file", t("uninstall.row_temp", { path }));
      if (!inside || kindOf(path) !== "folder") continue;
      const still = () => {
        const files = readdirSync(path);
        return files.length > 0 && files.every((file) => inside.test(file));
      };
      if (still()) doom(path, "tree", t("uninstall.row_temp", { path }), still);
    }
  }
}

// ask(question): the typed line, null when the person ends it. interactive: is somebody at the terminal? busy(pattern, null): does such a program run? null when nobody knows.
// Returns the exit code.
export async function runUninstall({ probe, i18n, say, ask, interactive, busy, signal, withBackups = false }) {
  const { t } = i18n, rows = (list) => list.map((text) => `- ${text.replaceAll("\n", "\n  ")}`).join("\n");
  // Before anything else: without a person it does not even look.
  if (!interactive) return say(t("uninstall.needs_terminal")), 1;
  probe ??= createUninstallProbe();
  if (probe.platform !== "darwin") return say(`${t("doctor.no_mac")}\n${t("doctor.no_mac_fix")}`), 1;
  // The text says that nothing was deleted, so it is only for the time before the first step.
  const mayGoOn = async () => {
    const runs = await busy(RUNNING, null);
    if (signal?.aborted) return say(t("uninstall.stopped")), false; // Ctrl+C ends pgrep too, that is no trouble with the Mac
    if (runs !== false) say(t(runs === null ? "uninstall.busy_unknown" : "uninstall.busy"));
    return runs === false;
  };
  if (!(await mayGoOn())) return 1;

  say(t("uninstall.looking"));
  const { doomed, stays, left, others, settingsUnknown } = await look({ probe, i18n, withBackups });
  if (doomed.length) say(`\n${t("uninstall.summary")}\n${rows(doomed.map((one) => one.text))}\n\n${t("uninstall.shared")}`);
  say(`\n${t("uninstall.stays")}\n${rows([
    ...left.map((one) => one.text), ...stays,
    t("uninstall.stays_firmware", { command: command("flash", "--restore", "<backup.bin>") }),
    t("uninstall.stays_repo", { path: probe.clone }),
    t("uninstall.stays_own"),
  ])}\n`);
  if (doomed.length) {
    if ((await ask(t("uninstall.question", { word: YES }))) !== YES || signal?.aborted) return say(t("uninstall.stopped")), 1;
    if (!(await mayGoOn())) return 1;
  }

  let removed = 0;
  for (const { text, hand, work } of doomed) {
    await new Promise(setImmediate); // Ctrl+C only arrives while the program waits
    if (signal?.aborted) {
      left.push({ text: `${text} (${t("uninstall.not_tried")})`, hand });
      continue;
    }
    try {
      await work();
      removed++;
    } catch (error) {
      left.push({ text: `${text} (${reasonOf(error, i18n)})`, hand });
    }
  }
  if (others.length) say(t("uninstall.others", { list: others.join(", "), label: T3_LABELS[0] }));
  else if (settingsUnknown) say(t("uninstall.others_unknown", { label: T3_LABELS[0] }));
  if (left.length) return say(`${t("uninstall.not_done")}\n${rows(left.map(({ text, hand }) => `${text}\n${hand}`))}`), 1;
  return say(removed ? t("uninstall.done") : t("uninstall.nothing")), 0;
}
