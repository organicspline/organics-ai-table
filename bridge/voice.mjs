// Speech: turns the sound of the board into text and reads aloud. All on this Mac, nothing leaves it.
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { DEFAULTS, isProgram } from "./config.mjs";

const exec = promisify(execFile);
const RATE = 16_000;
const MAX_BYTES = RATE * 2 * 65;
export const MODEL = "mlx-community/whisper-large-v3-turbo";
// Preferred voice for each language: its locale in "say -v ?" and the start of its name.
const VOICES = { de: ["de_DE", "Anna"], "en-US": ["en_US", "Samantha"], "en-GB": ["en_GB", "Eddy"], it: ["it_IT", "Alice"], es: ["es_ES", "Mónica"] };
// Takes most of a second, so it is asked once at the start. Without an answer it is empty.
export const listVoices = () => exec("/usr/bin/say", ["-v", "?"], { timeout: 5000 }).then(({ stdout }) => stdout, () => "");
// Arguments for "say". It needs the full name, and that depends on the system language: "Eddy (English (UK))", "Eddy (Englisch (UK))".
// A name it does not know gives the system voice without an error, so without a match there is no -v at all.
export function voiceArgs(voiceName, language, list) {
  if (voiceName) return ["-v", voiceName];
  const [locale, short] = VOICES[language];
  const names = list.split("\n").map((line) => /^(.+?)\s+([a-z]{2,3}_\w+)\s+#/.exec(line)).filter((found) => found?.[2] === locale).map((found) => found[1]);
  const name = names.find((n) => n.normalize() === short) ?? names.find((n) => n.normalize().startsWith(`${short} (`));
  return name ? ["-v", name] : [];
}

export function whisperDirs(home = homedir(), frameworks = "/Library/Frameworks/Python.framework/Versions") {
  let versions = [];
  try {
    versions = readdirSync(frameworks).filter((name) => /^\d+\.\d+$/.test(name));
  } catch {}
  versions.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  return [join(home, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", ...versions.map((v) => join(frameworks, v, "bin"))];
}

// configured: whisperPath from the config. If set, only that program counts. null if there is none.
export function findWhisper(configured, dirs = whisperDirs()) {
  return (configured ? [configured] : dirs.map((dir) => join(dir, "mlx_whisper"))).find(isProgram) ?? null;
}

export function wav(pcm) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

// Raises quiet recordings. null when there is nothing audible in it: Whisper makes up text otherwise.
export function level(pcm) {
  const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)));
  if (samples.length < RATE * 0.4) return null;
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  // The loudest tenth of the sections instead of the peak, otherwise a click passes for speech.
  const blocks = [];
  for (let i = 0; i + 800 <= samples.length; i += 800) {
    let sum = 0;
    for (let j = i; j < i + 800; j++) sum += (samples[j] - mean) ** 2;
    blocks.push(Math.sqrt(sum / 800));
  }
  blocks.sort((a, b) => a - b);
  const loud = blocks[Math.floor(blocks.length * 0.9)];
  if (loud < 60) return null;
  const gain = Math.min(30, Math.max(1, 5000 / loud));
  const out = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((v - mean) * gain))), i * 2));
  return out;
}

async function runWhisper(program, language, file, dir, signal) {
  if (!program) throw new Error("mlx_whisper not found");
  await exec(program, [file, "--model", MODEL, "--language", language.split("-")[0], "--output-dir", dir, "--output-name", "text", "--output-format", "txt",
    "--verbose", "False", "--condition-on-previous-text", "False"], {
    timeout: 60_000, signal, env: { HOME: process.env.HOME, PATH: "/opt/homebrew/bin:/usr/bin:/bin", HF_HUB_OFFLINE: "1" },
  });
  return readFile(join(dir, "text.txt"), "utf8");
}

const runSay = (text, args) => {
  const child = spawn("/usr/bin/say", [...args, "-f", "-"], { stdio: ["pipe", "ignore", "ignore"] });
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  child.stdin.end(text);
  return child;
};

// What the log says about it at the start.
export const voiceLine = ({ program }, config, { t }, home = homedir()) =>
  (program ? t("log.voice_program", { path: program.replace(`${home}/`, "~/") }) : t(config.whisperPath ? "log.voice_bad_path" : "log.voice_missing"));

// available: can this Mac turn speech into text? Reading aloud always works.
// i18n names the language, for listening and for reading. voices: what "say -v ?" prints, or a promise of it.
export function createVoice({ i18n, config = DEFAULTS, voices = listVoices(), whisper = findWhisper(config.whisperPath), transcribe = (file, dir, signal) => runWhisper(whisper, i18n.language, file, dir, signal), speak = runSay }) {
  const quitting = new AbortController(), folders = new Set(); // the folders with a sound in them
  let reader = null;
  let list = typeof voices === "string" ? voices : null;
  const listed = Promise.resolve(voices).then((text) => (list = text));
  const quiet = () => {
    reader?.kill();
    reader = null;
  };
  return {
    available: whisper !== null,
    program: whisper,
    quiet,
    // When the program ends: stops Whisper and deletes the sound. Has to be done at once, nothing runs after it.
    discard() {
      quitting.abort();
      for (const dir of folders) rmSync(dir, { recursive: true, force: true });
    },
    reading: () => reader !== null,
    read(text) {
      quiet();
      const mine = (reader = { kill() {} }); // nothing to stop until the list is there
      const start = () => {
        if (reader !== mine) return;
        const child = speak(text.slice(0, 4000), voiceArgs(config.voiceName, i18n.language, list));
        const done = () => {
          if (reader === mine) reader = null;
        };
        mine.kill = () => child.kill();
        child.on("exit", done);
        child.on("error", done);
      };
      if (list === null) listed.then(start);
      else start();
    },
    record() {
      let parts = [], size = 0;
      return {
        add(line) {
          if (!/^[A-Za-z0-9+/]+={0,2}$/.test(line) || size >= MAX_BYTES) return;
          const part = Buffer.from(line, "base64");
          parts.push(part);
          size += part.length;
        },
        cancel: () => (parts = []),
        async finish() {
          const pcm = level(Buffer.concat(parts));
          parts = [];
          if (!pcm) return "";
          const dir = mkdtempSync(join(tmpdir(), "ai-table-")); // readable only for this user
          folders.add(dir);
          try {
            const file = join(dir, "ton.wav");
            writeFileSync(file, wav(pcm), { mode: 0o600 });
            return (await transcribe(file, dir, quitting.signal)).replace(/\s+/g, " ").trim();
          } finally {
            rmSync(dir, { recursive: true, force: true });
            folders.delete(dir);
          }
        },
      };
    },
  };
}

// Quitting can come in the middle of a transcription. A signal alone would end the program without the "exit" below.
export function discardAtExit(voice) {
  process.on("exit", voice.discard);
  for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => process.exit());
}
