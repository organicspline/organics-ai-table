#!/usr/bin/env node
// The notice before the first real start. Until a person accepts it, the display gets no access to T3. Only setup asks before that, with an access that can read and ends after 2 minutes.
//   node notice.mjs            shows the notice
//   node notice.mjs --check    says by its code whether it is accepted
//   node notice.mjs --accept   asks in the terminal
//   node notice.mjs --dialog   asks in a macOS dialog, for the app
// Codes: 0 fine or accepted, 3 not accepted, 1 anything that went wrong.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CONFIG_PATH, ConfigError, loadConfig, saveConfig, savedTexts } from "./config.mjs";
import { askLine, atTerminal, isMain, runLine } from "./terminal.mjs";

export const NOT_ACCEPTED = 3;
export const ACCEPT = runLine("notice.mjs", "--accept");
const WORD = "ACCEPT"; // the same in every language

export const mayConnect = (config) => config?.noticeAccepted === 1;
export const notAcceptedText = ({ t }) => t("notice.not_accepted", { command: ACCEPT });
export const noticeText = ({ t }, path = CONFIG_PATH) => t("notice.text", { path });

// Reads the settings again: the person takes time to answer, and the file may have changed meanwhile.
function store(path, { t }, say, save) {
  try {
    save({ ...loadConfig(path), noticeAccepted: 1 }, path);
    return 0;
  } catch (error) {
    say(error instanceof ConfigError ? error.message : t("config.not_saved", { reason: error.code ?? t("log.reason_unknown"), path }));
    return 1;
  }
}

// The texts are arguments of a fixed script, so nothing in them can become AppleScript or shell.
// The script answers with a word of its own, so no translated button is ever compared here.
export const dialogArgs = ({ text, accept, quit }) => [
  "-e", "on run argv",
  "-e", "set {noticeText, acceptButton, quitButton} to argv",
  "-e", "activate",
  "-e", 'set answer to button returned of (display dialog noticeText with title "AI Table" buttons {quitButton, acceptButton} default button quitButton cancel button quitButton with icon caution)',
  "-e", 'if answer is acceptButton and answer is not quitButton then return "accepted"',
  "-e", 'return "refused"',
  "-e", "end run",
  text, accept, quit,
];
const showDialog = (texts) => promisify(execFile)("/usr/bin/osascript", dialogArgs(texts)).then(
  ({ stdout }) => stdout.replace(/\n$/, ""),
  (error) => {
    if (/\(-128\)/.test(error.stderr)) return "refused"; // the cancel button ends the script with this number
    throw error;
  },
);

// The app starts without a terminal. This window is the only way to accept there, no option skips it.
export async function acceptInDialog({ path = CONFIG_PATH, i18n = savedTexts({ path }), show = showDialog, say, save = saveConfig }) {
  const { t } = i18n;
  if (mayConnect(loadConfig(path))) return 0;
  let answer;
  try {
    answer = await show({ text: noticeText(i18n, path), accept: t("notice.accept_button"), quit: t("notice.quit_button") });
  } catch {
    say(t("notice.not_shown", { command: ACCEPT }));
    return 1;
  }
  return answer === "accepted" ? store(path, i18n, say, save) : NOT_ACCEPTED;
}

export async function acceptInTerminal(i18n, say, { path = CONFIG_PATH, terminal = atTerminal(), ask = askLine } = {}) {
  const { t } = i18n;
  if (!terminal) {
    say(t("notice.needs_terminal"));
    return NOT_ACCEPTED;
  }
  loadConfig(path); // a broken file is reported before the question
  say(`${noticeText(i18n, path)}\n`);
  if ((await ask(t("notice.question", { word: WORD }))) !== WORD) {
    say(t("notice.declined"));
    return NOT_ACCEPTED;
  }
  const code = store(path, i18n, say, saveConfig);
  if (code === 0) say(t("notice.accepted"));
  return code;
}

async function main([mode, ...rest]) {
  const i18n = savedTexts(), { t } = i18n;
  const say = (text) => console.log(text);
  const complain = (text) => console.error(text); // the app shows what stands on stderr
  try {
    if (rest.length === 0) {
      if (mode === undefined) return say(noticeText(i18n)), 0;
      if (mode === "--check") return mayConnect(loadConfig()) ? 0 : NOT_ACCEPTED;
      if (mode === "--accept") return await acceptInTerminal(i18n, say);
      if (mode === "--dialog") return await acceptInDialog({ i18n, say: complain });
    }
    complain(t("log.usage", { command: runLine("notice.mjs", "[--check | --accept | --dialog]") }));
  } catch (error) {
    complain(error instanceof ConfigError ? error.message : t("notice.failed"));
  }
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
