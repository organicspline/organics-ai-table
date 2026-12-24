// Checks what the display needs. checkAll() only looks: it issues no access, writes nothing and opens no port.
import { existsSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { isAbsolute, join } from "node:path";
import { listBoards } from "./board.mjs";
import { CONFIG_PATH, loadConfig, saveConfig, isProgram, settingsOpen, t3CliOf, t3HomeOf } from "./config.mjs";
import { createI18n } from "./i18n.mjs";
import { ACCEPT, mayConnect } from "./notice.mjs";
import { t3Auth, withReadAccess } from "./peers.mjs";
import { acceptsLocally, localVersion } from "./t3.mjs";
import { pathOf, runLine, shellPath } from "./terminal.mjs";
import { findWhisper, MODEL } from "./voice.mjs";

export const MIN_NODE = 24;
export const TESTED_T3 = "0.1.17";
const T3_SITE = "https://t3.codes";
export const command = (...args) => runLine("table.mjs", ...args);
export const BUILD_APP = pathOf("../app-macos/build-app.sh");
// An example, for people whose T3 keeps its data somewhere else.
export const OTHER_HOME = `T3CODE_HOME=~/t3-data ${command("setup")}`;
// Not the desktop: macOS asks for permission before a program may look there.
export const appPlaces = (home) => [join(home, "Applications"), "/Applications"].map((folder) => join(folder, "AI Table.app/Contents/Helpers/AI Table"));

// The only way to the system for doctor and setup. Tests bring their own.
export function createProbe() {
  const home = homedir();
  const hub = join(home, ".cache/huggingface/hub", `models--${MODEL.replaceAll("/", "--")}`);
  return {
    // only looking
    platform: process.platform, arch: process.arch, nodeVersion: process.versions.node, hostName: hostname(),
    home, t3CodeHome: process.env.T3CODE_HOME, configPath: CONFIG_PATH,
    loadConfig: (options) => loadConfig(CONFIG_PATH, options),
    settingsOpen: () => settingsOpen(CONFIG_PATH),
    boards: listBoards,
    t3Version: localVersion,
    t3Cli: (folder) => t3CliOf(folder, home),
    // A folder without data is left out: asking it for an access would fill it.
    isT3Home: (folder) => existsSync(join(folder, "userdata")) && isProgram(t3CliOf(folder, home)),
    whisper: findWhisper,
    // voice.mjs gives whisper only these folders to look in.
    hasFfmpeg: () => ["/opt/homebrew/bin", "/usr/bin", "/bin"].some((folder) => isProgram(join(folder, "ffmpeg"))),
    hasModel: () => {
      try {
        const files = join(hub, "snapshots", readFileSync(join(hub, "refs/main"), "utf8").trim());
        return existsSync(join(files, "config.json")) && existsSync(join(files, "weights.safetensors"));
      } catch {
        return false;
      }
    },
    app: () => appPlaces(home).find(isProgram) ?? null,
    // changing something, only for setup
    t3Auth, accepts: acceptsLocally,
    saveConfig: (config) => saveConfig(config, CONFIG_PATH),
  };
}

const homesToTry = (probe, known) => [...new Set([known, probe.t3CodeHome, join(probe.home, ".t3"), join(probe.home, ".t3-desktop")])].filter((folder) => folder && isAbsolute(folder));
export const t3Homes = (probe, known) => homesToTry(probe, known).filter(probe.isT3Home);

// The folder whose access the T3 on this Mac takes. This issues an access, so only setup may call it.
// known: the folder from the settings. It is tried first.
export async function findT3(probe, { known, signal, notRevoked = () => {} } = {}) {
  const version = await probe.t3Version();
  if (version === null) return null;
  for (const home of t3Homes(probe, known)) {
    if (signal?.aborted) return null;
    const accepted = await withReadAccess({ auth: probe.t3Auth(home), label: "Organics AI Table setup", work: probe.accepts, signal, notRevoked });
    if (accepted === true) return { home, cli: probe.t3Cli(home), version };
  }
  return null;
}

const numbers = (version) => /^v?(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
const compare = (a, b) => a.map((n, i) => n - b[i]).find((difference) => difference !== 0) ?? 0;
export const missingForSpeech = (probe, configured) =>
  [!probe.whisper(configured) && (configured ?? "mlx_whisper"), !probe.hasFfmpeg() && "ffmpeg", !probe.hasModel() && MODEL].filter(Boolean);
export const nodeCheck = ({ nodeVersion: version }, { t }) => (Number(version.split(".")[0]) >= MIN_NODE
  ? { id: "node", state: "ok", text: t("doctor.node_ok", { version }) }
  : { id: "node", state: "fail", text: t("doctor.node_old", { version, min: MIN_NODE }), fix: t("doctor.node_fix") });
export function t3Check(version, { t }) {
  const result = (state, text, fix, vars) => ({ id: "t3", state, text: t(text, vars), fix: fix && t(fix, { tested: TESTED_T3, link: T3_SITE }) });
  if (version === null) return result("fail", "doctor.t3_off", "doctor.t3_off_fix");
  const found = numbers(version);
  if (!found) return result("warn", "doctor.t3_unknown", "doctor.t3_unknown_fix");
  const difference = compare(found, numbers(TESTED_T3));
  if (difference > 0) return result("warn", "doctor.t3_newer", "doctor.t3_newer_fix", { version, tested: TESTED_T3 });
  if (difference < 0) return result("warn", "doctor.t3_older", "doctor.t3_older_fix", { version, tested: TESTED_T3 });
  return result("ok", "doctor.t3_ok", undefined, { version });
}
export function homesCheck(probe, known, { t }) {
  const found = t3Homes(probe, known);
  return found.length
    ? { id: "t3_home", state: "ok", text: t("doctor.home_ok", { list: found.join(", ") }) }
    : { id: "t3_home", state: "fail", text: t("doctor.home_none", { list: homesToTry(probe, known).join(", ") }), fix: t("doctor.home_fix", { command: OTHER_HOME }) };
}
// With settings only one folder counts: the one that start uses.
function homeCheck(probe, config, i18n) {
  if (!config) return homesCheck(probe, null, i18n);
  const { t } = i18n, home = t3HomeOf(config, probe.home);
  return probe.isT3Home(home)
    ? { id: "t3_home", state: "ok", text: t("doctor.home_ok", { list: home }) }
    : { id: "t3_home", state: "fail", text: t("doctor.home_gone", { home }), fix: t("doctor.home_gone_fix", { command: command("setup") }) };
}
export function findBoards(probe, { t }) {
  try {
    return { boards: probe.boards() };
  } catch (error) {
    // Only the kind of the error: its text could hold something private.
    return { failed: { id: "board", state: "fail", text: t("doctor.board_unreadable", { reason: error.code ?? t("log.reason_unknown") }), fix: t("doctor.board_unreadable_fix") } };
  }
}
export const noBoard = ({ t }) => ({ id: "board", state: "fail", text: t("doctor.board_none"), fix: t("doctor.board_none_fix") });

function boardCheck(probe, config, i18n) {
  const { boards, failed } = findBoards(probe, i18n), serial = config?.serial;
  if (failed) return failed;
  const { t } = i18n, list = boards.map((board) => board.serial).join(", "), setup = command("setup");
  if (!boards.length) return noBoard(i18n);
  if (serial && !boards.some((board) => board.serial === serial)) {
    return { id: "board", state: "fail", text: t("doctor.board_other", { serial, list }), fix: t("doctor.board_other_fix", { command: setup }) };
  }
  if (!serial && boards.length > 1) return { id: "board", state: "warn", blocks: true, text: t("doctor.board_several", { count: boards.length, list }), fix: t("doctor.board_several_fix", { command: setup }) };
  if (!serial && config) return { id: "board", state: "warn", blocks: true, text: t("doctor.board_unset", { serial: list }), fix: t("doctor.board_unset_fix", { command: setup }) };
  return { id: "board", state: "ok", text: t("doctor.board_ok", { serial: serial ?? list }) };
}

function speechCheck(probe, configured, { t }) {
  if (probe.arch !== "arm64") return { id: "speech", state: "warn", text: t("doctor.speech_intel"), fix: t("doctor.speech_intel_fix") };
  const missing = missingForSpeech(probe, configured);
  if (missing.length) return { id: "speech", state: "warn", text: t("doctor.speech_missing", { list: missing.join(", ") }), fix: t("doctor.speech_fix", { command: command("setup") }) };
  return { id: "speech", state: "ok", text: t("doctor.speech_ok", { path: probe.whisper(configured).replace(`${probe.home}/`, "~/") }) };
}

const noticeCheck = (config, { t }) => (mayConnect(config)
  ? { id: "notice", state: "ok", text: t("doctor.notice_ok") }
  : { id: "notice", state: "warn", blocks: true, text: t("doctor.notice_open"), fix: config ? t("doctor.notice_fix", { command: ACCEPT }) : t("doctor.notice_setup_fix", { command: command("setup") }) });

// Returns [{ id, state: "ok" | "warn" | "fail", text, fix, blocks }]. fix: the next step, missing when there is nothing to do.
// blocks: only a note, but start refuses until it is done.
export async function checkAll(probe, i18n = createI18n("en-US")) {
  const { t } = i18n;
  if (probe.platform !== "darwin") return [{ id: "system", state: "fail", text: t("doctor.no_mac"), fix: t("doctor.no_mac_fix") }];
  let config = null, settings;
  try {
    config = probe.loadConfig({ readOnly: true });
    settings = probe.settingsOpen()
      ? { id: "settings", state: "warn", text: t("doctor.settings_open", { path: probe.configPath }), fix: t("doctor.settings_open_fix", { command: `chmod 600 ${shellPath(probe.configPath)}` }) }
      : { id: "settings", state: "ok", text: t("doctor.settings_ok", { path: probe.configPath }) };
  } catch (error) {
    settings = error.code === "missing"
      ? { id: "settings", state: "warn", blocks: true, text: t("doctor.settings_missing"), fix: t("doctor.settings_missing_fix", { command: command("setup") }) }
      : { id: "settings", state: "fail", text: error.message, fix: t("doctor.settings_fix", { command: command("setup") }) };
  }
  const app = probe.app();
  return [
    nodeCheck(probe, i18n),
    settings,
    ...(settings.state === "fail" ? [] : [noticeCheck(config, i18n)]), // nobody knows what a broken file says
    boardCheck(probe, config, i18n),
    t3Check(await probe.t3Version(), i18n),
    homeCheck(probe, config, i18n),
    speechCheck(probe, config?.whisperPath, i18n),
    app ? { id: "app", state: "ok", text: t("doctor.app_ok") } : { id: "app", state: "warn", blocks: true, text: t("doctor.app_missing"), fix: t("doctor.app_missing_fix", { command: BUILD_APP }) },
  ];
}

export const reportLine = ({ state, text, fix }, { t }) => `[${t(`doctor.state_${state}`)}] ${text}${fix ? `\n    ${fix}` : ""}`;

// Exit code 1 when something keeps the display from working.
export async function runDoctor({ probe, i18n, say }) {
  const { t } = i18n, checks = await checkAll(probe, i18n), problems = checks.filter((check) => check.state === "fail").length;
  for (const check of checks) say(reportLine(check, i18n));
  say(`\n${problems ? t("doctor.problems", { count: problems }) : t(checks.some((check) => check.blocks) ? "doctor.not_yet" : "doctor.fine")}`);
  return problems ? 1 : 0;
}
