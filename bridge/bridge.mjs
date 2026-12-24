#!/usr/bin/env node
// Bridge between T3 and the board. What the board sends is checked in lock.mjs (lock) and desk.mjs (pages).
// start.mjs gets the access and hands it over on stdin: node bridge.mjs [--serial <MAC>] --guard <guard>
import { execFile, spawn } from "node:child_process";
import { hostname } from "node:os";
import { promisify } from "node:util";
import { openBoard } from "./board.mjs";
import { loadConfig, savedTexts, startSettings, t3CliOf, t3HomeOf } from "./config.mjs";
import { createLineReader } from "./lock.mjs";
import { createDesk } from "./desk.mjs";
import { mayConnect, notAcceptedText, NOT_ACCEPTED } from "./notice.mjs";
import { ask, connect, createActions, LOCAL } from "./t3.mjs";
import { createPeers, keychain, pair, reaches } from "./peers.mjs";
import { applyItems, createKeys, createStore, deviceOf, localDeviceOf, localLabel } from "./state.mjs";
import { runLine } from "./terminal.mjs";
import { createVoice, discardAtExit, voiceLine } from "./voice.mjs";
import { createLockedLink, languageCallbacks } from "./wiring.mjs";

const exec = promisify(execFile);
const args = process.argv.slice(2);
const showLog = args.includes("--log");
let early = []; // said below, say needs i18n first
const i18n = savedTexts({ onMissing: (text) => (early ? early.push(text) : say(text)) }), { t } = i18n;
const say = (text) => console.log(`[${i18n.clock(Date.now(), "log")}] ${text}`);
const fail = (text, code = 1) => {
  console.error(text);
  process.exit(code);
};
const guardPath = args.includes("--guard") ? args[args.indexOf("--guard") + 1] : null;
if (!guardPath) fail(t("log.usage", { command: "node bridge.mjs [--serial <MAC>] --guard <guard> [--log]" }));
let settings;
try {
  settings = startSettings(args);
} catch (error) {
  fail(error.message);
}
const { config, serial } = settings;
if (!mayConnect(config)) fail(notAcceptedText(i18n), NOT_ACCEPTED);
for (const text of early) say(text);
early = null;

const host = localLabel(hostname());
const newHost = (id, label, device, tag = device) => ({ id, label, device, tag, store: createStore(), ready: false, actions: null });
const mac = newHost("mac", host, localDeviceOf(hostname(), config.devices), "");
const hosts = [mac];
const keys = createKeys();
const link = createLockedLink({
  i18n, say, serial, openBoard, host, hosts, keys, showLog,
  fail: () => fail(t("log.serial_invalid", { command: runLine("table.mjs", "setup") })),
  log: (text) => process.stdout.write(text),
  desk: () => desk,
  // The guard shows its window in the language of now. A guard that does not know the first line skips it.
  ask: () => guard.stdin.write(`texts ${t("app.unlock_reason")}\t${t("app.keep_locked")}\nask\n`),
});
const { lock, filter, isOpen, sendNow, sendSoon, sendPage } = link;

// If the guard fails, the bridge ends.
const guard = spawn(guardPath, [], { stdio: ["pipe", "pipe", "ignore"] });
guard.stdin.on("error", () => {});
guard.stdout.setEncoding("utf8").on("data", createLineReader((line) => lock.fromGuard(line)));
guard.on("error", () => fail(t("log.guard_not_starting")));
guard.on("exit", () => fail(t("log.guard_ended")));

const voice = createVoice({ config, i18n });
discardAtExit(voice);
say(voiceLine(voice, config, i18n));
const desk = createDesk({
  config, i18n, hosts, unconfirmed: () => peers.unconfirmed, keys, send: sendPage, say, voice,
  isOpen,
  ...languageCallbacks({ i18n, sendNow }),
  openOnMac: (hostId, threadId) => {
    if (hostId !== "mac" || mac.envId) execFile("/usr/bin/open", [`t3code://threads/${hostId === "mac" ? mac.envId : hostId}/${encodeURIComponent(threadId)}`], () => {});
  },
});

async function readToken() {
  if (process.stdin.isTTY) fail(t("log.token_by_pipe"));
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  const token = text.trim();
  if (!token) fail(t("log.token_missing"));
  if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) fail(t("log.token_format"));
  return token;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Connects to one computer and returns as soon as the connection ends.
async function follow(target, base, access, signal) {
  let ended;
  const closed = new Promise((resolve) => (ended = resolve));
  signal?.addEventListener("abort", ended, { once: true });
  const client = await connect(base, access, ended);
  try {
    if (signal?.aborted) return;
    target.store.threads.clear();
    target.store.projects.clear();
    target.actions = createActions(client);
    if (target === mac) void findPeers(client);
    client.stream("orchestration.subscribeShell", {}, (items) => {
      applyItems(target.store, items);
      if (!target.ready && items.some((i) => i?.kind === "snapshot" && i.resolvedRepositoryIdentityRoots === undefined)) {
        target.ready = true;
        say(t("log.computer_connected", { name: target.label, count: target.store.threads.size }));
      }
      desk.changed();
      sendSoon();
    }, (error) => {
      if (error) say(t("log.stream_ended", { name: target.label }));
      ended();
    });
    await closed;
  } finally {
    target.ready = false; // If it is the Mac, the board shows "disconnected" after 15 seconds.
    target.actions = null;
    if (target !== mac) target.store.threads.clear();
    client.close();
    sendSoon();
  }
}

const t3Home = t3HomeOf(config);
const t3 = (...rest) => exec(t3CliOf(t3Home), ["auth", "session", ...rest], { env: { ...process.env, T3CODE_HOME: t3Home }, timeout: 30_000 });

const peers = createPeers({
  load: loadConfig, i18n, hosts, follow, keychain, reaches, say, pause,
  pair: (id) => pair(id, t3, () => say(t("peers.confirm_not_revoked"))),
  newPeer: (id, label) => newHost(id, label, deviceOf(label, config.devices)),
  onDrop: () => {
    filter.reset(); // it counts the computers by their place in the list
    sendSoon();
  },
});

// Linked computers join as soon as they are confirmed and can be reached.
async function findPeers(client) {
  try {
    mac.envId ??= (await (await fetch(`${LOCAL}/.well-known/t3/environment`, { signal: AbortSignal.timeout(5000) })).json()).environmentId;
  } catch {
    say(t("log.own_id_unreadable"));
  }
  await peers.find(async () => (await ask(client, "peerLinks.names", {})).links);
}

const token = await readToken();
link.start();
for (;;) {
  try {
    await follow(mac, LOCAL, token);
  } catch (error) {
    if (error.status === 401 || error.status === 403) fail(t("log.access_refused", { status: error.status, setting: "T3CODE_HOME=~/.t3" }));
    // Never error.message: Node puts header lines or addresses with the access in there.
    say(t("log.t3_unreachable", { reason: error.status ? `HTTP ${error.status}` : (error.cause?.code ?? error.name) }));
  }
  say(t("log.t3_retry"));
  await pause(5000);
}
