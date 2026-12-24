// Questions to the person at the keyboard. Without a terminal there is nobody to ask, so callers refuse.
import { realpathSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// Commands in texts work from any folder, so they name the whole path.
export const shellPath = (path) => (/^[\w/.@+-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);
export const pathOf = (name) => shellPath(fileURLToPath(new URL(name, import.meta.url)));
export const runLine = (name, ...args) => ["node", pathOf(name), ...args].join(" ");

export const atTerminal = () => process.stdin.isTTY === true && process.stdout.isTTY === true;

// Throws away what was typed before the question, until nothing comes for a moment. False when that was Ctrl+C or Ctrl+D, or the signal came.
const discardTyped = (signal) => new Promise((resolve) => {
  const { stdin } = process;
  let timer;
  const end = (value) => {
    clearTimeout(timer);
    stdin.off("data", drop);
    signal?.removeEventListener("abort", stop);
    stdin.pause();
    if (!value) stdin.setRawMode(false);
    resolve(value);
  };
  const stop = () => end(false);
  const quiet = () => {
    clearTimeout(timer);
    timer = setTimeout(end, 150, true);
  };
  const drop = (data) => (/[\x03\x04]/.test(data.toString("latin1")) ? end(false) : quiet());
  stdin.setRawMode(true); // also hands over a line without its end, stays on until the answer is there
  stdin.on("data", drop);
  signal?.addEventListener("abort", stop, { once: true });
  quiet();
});

// null when the person ends the input (Ctrl+C, Ctrl+D) instead of answering, or when the signal ends the question.
export const askLine = async (question, signal) => (!signal?.aborted && (await discardTyped(signal)) ? readAnswer(question, signal) : null);
const readAnswer = (question, signal) => new Promise((resolve) => {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  let answer = null;
  const stop = () => lines.close();
  signal?.addEventListener("abort", stop, { once: true });
  lines.on("close", () => {
    signal?.removeEventListener("abort", stop);
    resolve(answer);
  });
  lines.question(question, (text) => {
    answer = text.trim();
    lines.close();
  });
});

// True when this file was started by itself, also through a symbolic link.
export function isMain(url) {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
}
