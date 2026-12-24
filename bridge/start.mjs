#!/usr/bin/env node
// Starts the display without a terminal: gets an access to read and steer, hands it to the bridge on stdin and revokes it at the end.
//   node start.mjs [--serial <MAC>] --guard <guard> [--parent <PID>] [--node <Node>]
// --parent: ends too when the process PID ends. --node: the Node for the bridge, a path that an update does not delete.
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { busyKey, displayUser } from "./board.mjs";
import { loadConfig, savedTexts, startSettings, t3CliOf, t3HomeOf } from "./config.mjs";
import { mayConnect, notAcceptedText, NOT_ACCEPTED } from "./notice.mjs";

const exec = promisify(execFile);
const HOUR = 3_600_000;

export function optionsOf(args) {
  const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  return { node: arg("--node") ?? process.execPath, guard: arg("--guard"), parent: Number(arg("--parent") ?? 0) };
}

// load reads the settings again before each access: a withdrawn acceptance or a broken file ends the program.
export async function run({ load, i18n, t3, home, script, serial, guard, node, signal, say, renewMs = 7.5 * HOUR, retryMs = 5000 }) {
  if (!node) throw new Error("run() needs the path of Node"); // Before an access exists. No silent fallback: its own path may not survive an update.
  const { t } = i18n;
  const env = { ...process.env, T3CODE_HOME: home };
  const auth = (...args) => exec(t3, ["auth", "session", ...args], { env, timeout: 30_000 });
  let failures = 0;
  while (!signal.aborted) {
    try {
      const config = load();
      if (config.language !== i18n.language) i18n.set(config.language);
      if (!mayConnect(config)) return say(notAcceptedText(i18n)), NOT_ACCEPTED;
    } catch (error) {
      return say(error.message), 1;
    }
    const began = Date.now();
    let session, code, issued = false;
    try {
      const { stdout } = await auth(
        "issue", "--scope", "orchestration:read", "--scope", "orchestration:operate", "--ttl", "8h", "--label", "Organics AI Table", "--json");
      issued = true;
      session = JSON.parse(stdout);
      if (!/^[0-9a-f-]{36}$/.test(session.sessionId)) throw new Error();
    } catch (error) {
      session = null; // Never show the error text, it could contain the access.
      // Without a readable id nobody can revoke it. A command stopped after 30 seconds may have issued one too.
      say(t(issued || error.killed ? "start.not_revoked" : "start.no_access"));
    }
    if (session && typeof session.token !== "string") {
      say(t("start.no_access"));
      await auth("revoke", session.sessionId).catch(() => say(t("start.not_revoked")));
      session = null;
    }
    if (session) {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(renewMs)]);
      if (!limit.aborted) code = await bridge({ node, script, serial, guard, token: session.token, limit, i18n, say });
      await auth("revoke", session.sessionId).catch(() => say(t("start.not_revoked")));
      if (code === NOT_ACCEPTED) return code;
      if (limit.aborted) {
        failures = 0;
        continue;
      }
    }
    failures = Date.now() - began > 60_000 ? 1 : failures + 1;
    if (failures >= 3) return 1;
    await new Promise((resolve) => setTimeout(resolve, retryMs));
  }
  return 0;
}

function bridge({ node, script, serial, guard, token, limit, i18n, say }) {
  return new Promise((resolve) => {
    const child = spawn(node, [script, "--serial", serial, "--guard", guard], { stdio: ["pipe", "inherit", "inherit"] });
    const stop = () => child.kill("SIGTERM");
    limit.addEventListener("abort", stop, { once: true });
    const end = (code) => {
      limit.removeEventListener("abort", stop);
      resolve(code);
    };
    child.on("exit", end);
    child.on("error", () => {
      say(i18n.t("start.bridge_not_starting"));
      end();
    });
    child.stdin.on("error", () => {});
    child.stdin.end(token);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i18n = savedTexts(), { t } = i18n;
  const say = (text) => console.log(text);
  const { node, guard, parent } = optionsOf(process.argv.slice(2));
  if (!guard) {
    say(t("log.usage", { command: "node start.mjs [--serial <MAC>] --guard <guard> [--parent <PID>] [--node <Node>]" }));
    process.exit(1);
  }
  let settings;
  try {
    settings = startSettings(process.argv.slice(2));
  } catch (error) {
    say(error.message);
    process.exit(1);
  }
  const { config, serial } = settings;
  if (!mayConnect(config)) {
    say(notAcceptedText(i18n));
    process.exit(NOT_ACCEPTED);
  }
  const user = await displayUser();
  if (user) {
    say(t(busyKey(user, "start.already_running")));
    process.exit(1);
  }
  const stop = new AbortController();
  for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => stop.abort());
  if (parent > 1) {
    setInterval(() => {
      try { process.kill(parent, 0); } catch { stop.abort(); }
    }, 3000).unref();
  }
  const home = t3HomeOf(config);
  process.exit(await run({
    load: loadConfig, i18n, t3: t3CliOf(home), home, script: fileURLToPath(new URL("bridge.mjs", import.meta.url)), serial, guard, node, signal: stop.signal, say,
  }));
}
