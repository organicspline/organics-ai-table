#!/usr/bin/env node
// The one command for everything: node table.mjs doctor | setup | demo | start | peers | flash | uninstall
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { busyKey, displayRuns, displayUserOrStart, openBoard } from "./board.mjs";
import { savedTexts, startSettings } from "./config.mjs";
import { runDemo } from "./demo.mjs";
import { BUILD_APP, command, createProbe, findBoards, nodeCheck, noBoard, reportLine, runDoctor } from "./doctor.mjs";
import { runFlash } from "./flash.mjs";
import { runSetup } from "./setup.mjs";
import { askLine, atTerminal, isMain } from "./terminal.mjs";
import { runUninstall } from "./uninstall.mjs";

// Runs start.mjs or peers.mjs as it is, in this terminal, and passes on its exit code.
const runProgram = (name, args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [fileURLToPath(new URL(name, import.meta.url)), ...args], { stdio: "inherit" });
  // Ctrl+C in a terminal reaches the child by itself. This one only waits until it has cleaned up.
  const pass = (signal) => (signal === "SIGINT" && process.stdin.isTTY) || child.kill(signal);
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const signal of signals) process.on(signal, pass);
  child.on("error", reject);
  child.on("exit", (code) => {
    for (const signal of signals) process.off(signal, pass);
    resolve(code ?? 1);
  });
});

export async function main([name, ...args], {
  probe = createProbe(), flashProbe, uninstallProbe, i18n = savedTexts({ readOnly: true }), say = console.log, run = runProgram, busy, open = openBoard,
  signal = new AbortController().signal, ask = (question) => askLine(question, signal), interactive = atTerminal(),
} = {}) {
  const { t } = i18n;
  // Whoever asks for help gets it before anything else is looked at, so a command with --help never runs.
  const asked = args.some((arg) => arg === "--help" || arg === "-h");
  const usage = (...rest) => {
    say(t("log.usage", { command: command(...rest) }));
    if (asked) say(t("table.help").split("\n").find((line) => line.startsWith(`${name}: `)));
    return asked ? 0 : 1;
  };
  // Every command except the doctor needs the right Node, and the doctor says so itself.
  const node = nodeCheck(probe, i18n);
  if (!asked && node.state === "fail" && ["setup", "demo", "start", "peers", "flash", "uninstall"].includes(name)) return say(reportLine(node, i18n)), 1;

  switch (name) {
    case "doctor":
      return asked || args.length ? usage("doctor") : runDoctor({ probe, i18n, say });
    case "setup":
      if (asked || (args.length && !(args.length === 2 && args[0] === "--answers"))) return usage("setup", "[--answers <answers.json>]");
      return runSetup({ probe, i18n, say, ask, interactive, signal, answersPath: args[1] });
    case "demo":
      if (asked || (args.length && !(args.length === 2 && args[0] === "--serial"))) return usage("demo", "[--serial <MAC>]");
      return demo(args);
    case "start": {
      if (asked || args.length) return usage("start");
      const guard = probe.app();
      return guard ? run("start.mjs", ["--guard", guard, "--parent", String(process.pid)]) : (say(t("table.no_app", { command: BUILD_APP })), 1);
    }
    case "peers":
      return asked || (args.length && !(args.length === 1 && args[0] === "confirm")) ? usage("peers") : run("peers.mjs", ["confirm"]);
    case "flash":
      if (asked || (args.length && !(args.length === 2 && ["--image", "--restore"].includes(args[0]) && args[1]))) return usage("flash", "[--image <file.bin> | --restore <backup.bin>]");
      return runFlash({ probe: flashProbe, i18n, say, ask, interactive, busy: busy ?? displayUserOrStart, signal, [args[0] === "--restore" ? "restore" : "image"]: args[1] });
    case "uninstall":
      if (asked || (args.length && !(args.length === 1 && args[0] === "--with-backups"))) return usage("uninstall", "[--with-backups]");
      return runUninstall({ probe: uninstallProbe, i18n, say, ask, interactive, busy: busy ?? displayRuns, signal, withBackups: args.length === 1 });
  }
  const help = [undefined, "help", "--help", "-h"].includes(name);
  if (!help) say(t("table.unknown", { name }));
  say(t("log.usage", { command: command("doctor | setup | demo | start | peers | flash | uninstall") }));
  say(t("table.help"));
  return help ? 0 : 1;

  async function demo(given) {
    const user = await (busy ?? displayUserOrStart)();
    if (user) return say(t(busyKey(user, "demo.busy"))), 1;
    let serial;
    try {
      ({ serial } = startSettings(given, { demo: true, path: probe.configPath }));
    } catch (error) {
      // Only a serial number that is not set yet can come from the board itself.
      if (error.key !== "serial" || given.length || hasSerial(probe)) return say(error.message), 1;
      const { boards, failed } = findBoards(probe, i18n);
      if (failed) return say(reportLine(failed, i18n)), 1;
      if (!boards.length) return say(reportLine(noBoard(i18n), i18n)), 1;
      if (boards.length > 1) return say(t("demo.which", { list: boards.map((board) => board.serial).join(", "), command: command("demo", "--serial", "AA:BB:CC:DD:EE:FF") })), 1;
      ({ serial } = boards[0]);
    }
    return runDemo({ serial, i18n, say, openBoard: open, path: probe.configPath, signal });
  }
}

const hasSerial = (probe) => {
  try {
    return probe.loadConfig().serial !== null;
  } catch (error) {
    return error.code !== "missing";
  }
};

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2), options = {};
  if (["setup", "demo", "flash", "uninstall"].includes(args[0])) {
    const stop = new AbortController();
    for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(name, () => stop.abort());
    options.signal = stop.signal;
  }
  try {
    process.exitCode = await main(args, options);
  } catch (error) {
    // Only the kind of the error: its text could hold something private.
    console.error(savedTexts({ readOnly: true }).t("table.failed", { reason: error.code ?? error.name }));
    process.exitCode = 1;
  }
}
