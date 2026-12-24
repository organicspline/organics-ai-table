// Asks for the settings and saves them after a yes. What stands in the file already stays, also what somebody switched off.
import { readFileSync } from "node:fs";
import { problemText, scan, t3HomeOf, validate } from "./config.mjs";
import { BUILD_APP, command, findBoards, findT3, homesCheck, missingForSpeech, noBoard, OTHER_HOME, reportLine, t3Check } from "./doctor.mjs";
import { LANGUAGES } from "./i18n.mjs";
import { ACCEPT, acceptInTerminal, mayConnect, notAcceptedText } from "./notice.mjs";
import { LIMITS, localDeviceOf, localLabel } from "./state.mjs";
import { MODEL } from "./voice.mjs";

const YES = "yes"; // what a person types, the same in every language
const NAMES = { de: "Deutsch", "en-US": "English (US)", "en-GB": "English (UK)", it: "Italiano", es: "Español" };
const ANSWERS = ["language", "serial", "deviceName", "features", "approvals", "save"];
const PERSON = ["noticeAccepted", "peers"]; // no file may decide these
// The version of each package is fixed, and the date fixes the parts it brings along. Homebrew and the model have no such option.
const UNTIL = "--exclude-newer 2026-12-24";
const SPEECH_STEPS = ["brew install ffmpeg uv", `uv tool install --python 3.12 ${UNTIL} mlx-whisper==0.4.3`, `uvx --python 3.12 ${UNTIL} --from huggingface_hub==2.8.0 hf download ${MODEL}`];

const fits = (name) => typeof name === "string" && name.trim() !== "" && name.length <= LIMITS.device && !/[\x00-\x1f\x7f]/.test(name);

class Stop extends Error {} // ends setup with this message, nothing is saved

// An agent can write the answers. The file may switch something off, never on.
function readAnswers(path, { t }, config, configPath) {
  const stop = (key, vars) => {
    throw new Stop(t(key, vars));
  };
  const wrong = (text, key, vars) => stop("setup.answers", { problem: problemText({ text, key, vars }, t) });
  let text, answers;
  try {
    text = readFileSync(path, "utf8").replace(/^\ufeff/, "");
  } catch (error) {
    stop("setup.answers_unreadable", { reason: error.code ?? t("log.reason_unknown"), path });
  }
  const { line, repeated } = scan(text);
  if (line !== null) stop("setup.answers_syntax", { line, path });
  if (repeated) wrong("repeated", repeated);
  answers = JSON.parse(text);
  if (typeof answers !== "object" || answers === null || Array.isArray(answers)) stop("setup.answers_syntax", { line: 1, path });
  for (const key of Object.keys(answers)) {
    if (PERSON.includes(key)) stop("setup.answers_person", { key: `"${key}"` });
    // A key can be anything somebody pasted, so only plain names are repeated.
    if (!ANSWERS.includes(key)) stop("setup.answers_unknown", { key: /^[\w-]{1,40}$/.test(key) ? `"${key}"` : "(?)", list: ANSWERS.join(", ") });
  }
  if (answers.save !== undefined && typeof answers.save !== "boolean") wrong("boolean", "save");
  const { language, serial, deviceName, features, approvals } = answers;
  if (deviceName !== undefined && !fits(deviceName)) wrong("device_name", "deviceName", { max: LIMITS.device });
  try {
    validate(Object.fromEntries(Object.entries({ language, serial, features, approvals }).filter(([, value]) => value !== undefined)));
  } catch (error) {
    if (error.name !== "ConfigError") throw error;
    wrong(error.text, error.key, error.vars);
  }
  for (const group of ["features", "approvals"]) {
    for (const [name, on] of Object.entries(answers[group] ?? {})) if (on && !config[group][name]) stop("setup.answers_widen", { key: `"${group}.${name}"`, path: configPath });
  }
  return answers;
}

// Keeps the spelling of the computer that the file already has.
function nameDevice(devices, hostName, name) {
  const short = hostName.split(".")[0], same = (a, b) => a.toLowerCase() === b.toLowerCase();
  if (localDeviceOf(hostName, devices) === name) return devices;
  const key = Object.keys(devices).find((k) => same(k, short)) ?? Object.keys(devices).find((k) => same(k, localLabel(hostName))) ?? short;
  return { ...devices, [key]: name };
}

// ask(question): the typed line, null when the person ends it. interactive: is somebody at the terminal?
// Returns the exit code.
export async function runSetup(options) {
  try {
    return await setup(options);
  } catch (error) {
    if (!(error instanceof Stop) && error.name !== "ConfigError") throw error;
    options.say(error.message);
    return 1;
  }
}

async function setup({ probe, i18n, say, ask: askPerson, answersPath, interactive, signal }) {
  const { t } = i18n;
  if (probe.platform !== "darwin") throw new Stop(`${t("doctor.no_mac")}\n${t("doctor.no_mac_fix")}`);
  const read = () => {
    try {
      return probe.loadConfig();
    } catch (error) {
      if (error.code === "missing") return null;
      throw new Stop(`${error.message}\n${t("doctor.settings_fix", { command: command("setup") })}`);
    }
  };
  const before = read() ?? validate({});
  if (!answersPath && !interactive) throw new Stop(t("setup.needs_terminal", { command: command("setup", "--answers", "answers.json") }));
  const answers = answersPath ? readAnswers(answersPath, i18n, before, probe.configPath) : null;
  const ask = async (question) => {
    const answer = signal?.aborted ? null : await askPerson(question);
    if (answer === null) throw new Stop(t("setup.stopped"));
    return answer;
  };
  // options: [{ value, name }]. Enter takes the one with the value usual, if there is one.
  const choose = async (title, options, usual) => {
    const place = options.findIndex((option) => option.value === usual) + 1;
    say([title, ...options.map(({ name }, i) => `  ${i + 1}. ${name}`)].join("\n"));
    for (;;) {
      const typed = await ask(place ? t("setup.choose", { number: place }) : t("setup.choose_open")), number = typed === "" ? place : /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
      if (options[number - 1]) return options[number - 1].value;
      say(t("setup.choose_again"));
    }
  };

  if (!answers) say(t("setup.intro"));
  const language = answers ? answers.language ?? before.language : await choose(t("setup.language"), LANGUAGES.map((value) => ({ value, name: NAMES[value] })), before.language);
  i18n.set(language);
  const serial = await chooseBoard();
  const home = await chooseT3();
  const deviceName = await chooseName();
  offerSpeech();
  if (!answers && missingSpeech().length && (await ask(t("setup.speech_question", { word: YES }))) === YES) showSpeechSteps();

  // On top of what stands in the file at that moment: somebody may have edited it meanwhile.
  const apply = (config) => ({
    ...config, language, serial,
    t3Home: home === t3HomeOf({ t3Home: null }, probe.home) ? null : home,
    devices: nameDevice(config.devices, probe.hostName, deviceName),
    features: { ...config.features, ...onlyOff(answers?.features) },
    approvals: { ...config.approvals, ...onlyOff(answers?.approvals) },
  });
  const planned = validate(apply(before));
  const switchedOff = ["features", "approvals"].flatMap((group) => Object.entries(planned[group]).filter(([, on]) => !on).map(([name]) => `${group}.${name}`));
  say(`\n${[
    t("setup.summary"),
    t("setup.row_language", { value: NAMES[language] }),
    t("setup.row_board", { value: serial }),
    t("setup.row_t3", { value: home }),
    t("setup.row_device", { value: deviceName }),
    switchedOff.length && t("setup.row_off", { value: switchedOff.join(", ") }),
    t("setup.row_file", { value: probe.configPath }),
  ].filter(Boolean).join("\n")}\n`);
  if (answers?.save !== true) {
    if (!interactive || answers?.save === false) return say(t("setup.save_answer", { key: '"save": true' })), 0;
    if ((await ask(t("setup.save", { word: YES }))) !== YES) throw new Stop(t("setup.stopped"));
  }
  if (signal?.aborted) throw new Stop(t("setup.stopped"));
  const saved = apply(read() ?? validate({}));
  try {
    probe.saveConfig(saved);
  } catch (error) {
    throw error.name === "ConfigError" ? error : new Stop(t("config.not_saved", { reason: error.code ?? t("log.reason_unknown"), path: probe.configPath }));
  }
  say(t("setup.saved"));
  if (!mayConnect(saved)) {
    // Only a person at the terminal can accept, so an answers file never gets there.
    if (answers || !interactive) say(notAcceptedText(i18n));
    else await acceptInTerminal(i18n, say, { path: probe.configPath, terminal: true, ask: askPerson });
  }
  say(t("setup.next", { demo: command("demo"), tools: "xcode-select --install", build: BUILD_APP, accept: ACCEPT, start: command("start") }));
  return 0;

  async function chooseBoard() {
    const { boards: found, failed } = findBoards(probe, i18n), known = before.serial;
    if (failed) throw new Stop(reportLine(failed, i18n));
    const boards = found.map((board) => board.serial);
    if (answers?.serial) {
      if (answers.serial !== known && !boards.includes(answers.serial)) throw new Stop(t("setup.board_unknown", { serial: answers.serial, list: boards.join(", ") || "-" }));
      return answers.serial;
    }
    if (!boards.length && !known) throw new Stop(reportLine(noBoard(i18n), i18n));
    if (!boards.length || (boards.length === 1 && (!known || known === boards[0]))) return known ?? boards[0];
    if (answers) {
      if (boards.includes(known)) return known;
      throw new Stop(t("setup.board_answer", { key: '"serial"', list: boards.join(", ") }));
    }
    const missing = known && !boards.includes(known);
    return choose(t(missing ? "setup.board_replaced" : "setup.board_which"), [
      ...boards.map((value) => ({ value, name: value })), ...(missing ? [{ value: known, name: t("setup.board_away", { serial: known }) }] : []),
    ], known);
  }

  async function chooseT3() {
    const running = t3Check(await probe.t3Version(), i18n), homes = homesCheck(probe, before.t3Home, i18n);
    if (running.state !== "ok") say(reportLine(running, i18n));
    if (running.state === "fail") throw new Stop(t("setup.stopped"));
    if (homes.state === "fail") throw new Stop(reportLine(homes, i18n));
    say(t("setup.t3_testing"));
    const found = await findT3(probe, { known: before.t3Home, signal, notRevoked: () => say(t("peers.confirm_not_revoked")) });
    if (signal?.aborted) throw new Stop(t("setup.stopped"));
    if (!found) throw new Stop(t("setup.t3_refused", { command: OTHER_HOME }));
    return found.home;
  }

  async function chooseName() {
    const known = localDeviceOf(probe.hostName, before.devices);
    if (answers) return answers.deviceName ?? known;
    for (;;) {
      const name = (await ask(t("setup.device", { name: known, max: LIMITS.device }))) || known;
      if (fits(name)) return name;
      say(t("setup.device_bad", { max: LIMITS.device }));
    }
  }

  function missingSpeech() {
    return probe.arch === "arm64" ? missingForSpeech(probe, before.whisperPath) : [];
  }
  // Nothing is downloaded here: the parts of mlx-whisper have no fixed checksums that this program could compare.
  function offerSpeech() {
    if (probe.arch !== "arm64") return say(t("doctor.speech_intel"));
    const missing = missingSpeech();
    if (!missing.length) return;
    say(t("setup.speech_offer", { list: missing.join(", "), model: MODEL }));
    if (answers) showSpeechSteps();
  }
  function showSpeechSteps() {
    say([t("setup.speech_steps", { link: "https://brew.sh" }), ...SPEECH_STEPS.map((step) => `  ${step}`)].join("\n"));
  }
}

const onlyOff = (switches = {}) => Object.fromEntries(Object.entries(switches).filter(([, on]) => !on));
