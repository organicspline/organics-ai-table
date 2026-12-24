// Access to the computers that are already linked in T3. It is kept in the macOS keychain.
// A linked computer is used only after a person confirmed it on this Mac: node peers.mjs confirm
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { CONFIG_PATH, ConfigError, loadConfig, saveConfig, savedTexts, t3CliOf, t3HomeOf } from "./config.mjs";
import { mayConnect, notAcceptedText, NOT_ACCEPTED } from "./notice.mjs";
import { ask, connect, LOCAL } from "./t3.mjs";
import { askLine, atTerminal, isMain, runLine } from "./terminal.mjs";

const exec = promisify(execFile);
export const SERVICE = "Organics AI Table"; // also the name of the entries that uninstall.mjs looks for
const SCOPE = "orchestration:read orchestration:operate";
const ID = /^[0-9a-f-]{36}$/;
const YES = "yes"; // what a person types, the same in every language
const CONFIRM = runLine("table.mjs", "peers");
const TOKEN = /^[A-Za-z0-9._~+/=-]+$/;

// The access goes to "security" on stdin, never as an argument: every process sees arguments.
export const keychain = {
  async load(id) {
    try {
      const { stdout } = await exec("/usr/bin/security", ["find-generic-password", "-s", SERVICE, "-a", id, "-w"], { timeout: 10_000 });
      return JSON.parse(Buffer.from(stdout.trim(), "base64").toString("utf8"));
    } catch {
      return null;
    }
  },
  save: (id, value) => new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/security", ["-i"], { stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", reject);
    child.on("exit", (code) => (code ? reject(new Error("keychain")) : resolve()));
    child.stdin.end(`add-generic-password -U -s "${SERVICE}" -a ${id} -w ${Buffer.from(JSON.stringify(value)).toString("base64")}\n`);
  }),
  forget: (id) => exec("/usr/bin/security", ["delete-generic-password", "-s", SERVICE, "-a", id], { timeout: 10_000 }).catch(() => {}),
};

// Only Tailscale addresses. reaches() checks whether the right computer answers there.
export function trusted(url) {
  try {
    const { protocol, hostname, username } = new URL(url);
    const [a, b] = hostname.split(".").map(Number);
    if (username) return false;
    if (/^[\w-]+\.[\w-]+\.ts\.net$/.test(hostname)) return protocol === "https:";
    return /^\d+\.\d+\.\d+\.\d+$/.test(hostname) && a === 100 && b >= 64 && b < 128 && protocol === "http:";
  } catch {
    return false;
  }
}

// Unencrypted http is acceptable only inside the running tailnet: WireGuard encrypts there, otherwise the access would go out into a foreign network.
export function inTailnet(url, status) {
  if (!trusted(url) || status?.BackendState !== "Running") return false;
  const { hostname } = new URL(url);
  return Object.values(status.Peer ?? {}).some((p) => p.DNSName === `${hostname}.` || p.TailscaleIPs?.includes(hostname));
}

// Before every sending of an access: Tailscale is running, the address belongs to it, and the expected computer answers there.
export async function reaches(url, id) {
  const status = await exec("/Applications/Tailscale.app/Contents/MacOS/tailscale", ["status", "--json"], { timeout: 5000, maxBuffer: 8 << 20 })
    .then(({ stdout }) => JSON.parse(stdout)).catch(() => null);
  return inTailnet(url, status) && (await identity(url)) === id;
}

async function redeem(url, credential) {
  const response = await fetch(`${url}/oauth/token`, {
    method: "POST",
    redirect: "error",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token: credential,
      subject_token_type: "urn:t3:params:oauth:token-type:environment-bootstrap",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token", scope: SCOPE, client_label: "Organics AI Table",
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("redeem");
  const { access_token: token, scope, expires_in: seconds } = await response.json();
  if (!TOKEN.test(token ?? "") || scope.split(" ").sort().join(" ") !== SCOPE.split(" ").sort().join(" ")) throw new Error("access");
  return { url, token, until: Date.now() + seconds * 1000 };
}

// Without a readable id nobody can revoke the access, although it exists.
function sessionOf(stdout, lost) {
  let session;
  try {
    session = JSON.parse(stdout);
  } catch {}
  if (ID.test(session?.sessionId)) return session;
  lost();
  throw new Error("access");
}

// Pairs once. T3 wants the right access:write for that; this access lives only for the one request and is revoked at once.
// notRevoked(): this access may live on until its 2 minutes are over.
export async function pair(id, auth, notRevoked = () => {}) {
  if (!ID.test(id)) throw new Error("id");
  const { stdout } = await auth("issue", "--scope", "orchestration:read", "--scope", "orchestration:operate", "--scope", "access:write", "--ttl", "2m", "--label", "Organics AI Table pairing", "--json");
  const session = sessionOf(stdout, notRevoked);
  let client;
  try {
    if (!TOKEN.test(session.token ?? "")) throw new Error("access");
    client = await connect(LOCAL, session.token);
    const answer = await ask(client, "peerLinks.pairClient", { environmentId: id }, 20_000);
    const urls = (answer.urls ?? []).map((u) => u.replace(/\/+$/, "")).filter(trusted);
    if (answer.type !== "credential") return { urls };
    for (const url of urls) {
      if (!(await reaches(url, id))) continue;
      const access = await redeem(url, answer.credential).catch(() => null);
      if (access) return { urls, access };
    }
    return { urls };
  } finally {
    client?.close();
    await auth("revoke", session.sessionId).catch(notRevoked);
  }
}

const identity = (url) => fetch(`${url}/.well-known/t3/environment`, { signal: AbortSignal.timeout(5000), redirect: "error" })
  .then(async (r) => (r.ok ? (await r.json()).environmentId : null)).catch(() => null);

export const peerState = (id, config) =>
  (typeof id === "string" && config?.features?.peers === true && config.peers?.includes(id) ? "confirmed" : "asks");

// Labels come from other computers. No line breaks, terminal codes or invisible characters.
const shown = (label, { t }) => String(label ?? "").replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, 60) || t("peers.no_name");

// Decides which linked computers are used and keeps the connection to them. unconfirmed: names for the display.
// load reads the settings. They are read again for every decision, so a removed computer is cut off without a restart.
// follow(peer, url, token, signal) returns when the connection ends, or when the signal ends it. onDrop(peer): it is no longer used.
// The rest is what this file offers, or a stand-in for tests.
export function createPeers({ load, i18n, hosts, newPeer, follow, keychain, pair, reaches, say, pause, onDrop = () => {}, checkMs = 30_000 }) {
  const { t } = i18n;
  const unconfirmed = new Map();

  // null while the settings are not readable. Nothing is connected then.
  const settings = () => {
    try {
      return load();
    } catch {
      return null;
    }
  };
  const allowed = (peer) => peerState(peer.id, settings()) === "confirmed";

  function needsConfirming(id, name) {
    unconfirmed.set(id, name);
    say(t("peers.unconfirmed", { name, command: CONFIRM }));
  }
  function drop(peer, config) {
    hosts.splice(hosts.indexOf(peer), 1);
    if (config.features.peers) needsConfirming(peer.id, peer.label);
    else say(t("peers.no_longer_used", { name: peer.label }));
    onDrop(peer);
  }

  // Follows until the connection ends or the settings no longer allow it.
  async function followAllowed(peer, access) {
    const stop = new AbortController();
    const timer = setInterval(() => allowed(peer) || stop.abort(), checkMs);
    try {
      if (allowed(peer)) await follow(peer, access.url, access.token, stop.signal);
    } finally {
      clearInterval(timer);
    }
  }

  async function keep(peer) {
    let urls = null, failures = 0, unreadable = false;
    // One attempt. Returns when the connection has ended or could not be made.
    async function attempt() {
      let access = await keychain.load(peer.id);
      if (access && !(trusted(access.url) && access.until > Date.now() + 86_400_000)) access = null;
      if (!access) {
        // first see whether the computer is on, then pair
        if (urls?.length && !(await Promise.all(urls.map((u) => reaches(u, peer.id)))).includes(true)) return;
        if (!allowed(peer)) return;
        ({ urls, access } = await pair(peer.id));
        if (!access) {
          if (!failures) say(t("peers.keeps_trying", { name: peer.label }));
          return;
        }
        await keychain.save(peer.id, access);
        say(t("peers.paired", { name: peer.label }));
      }
      if (!(await reaches(access.url, peer.id))) throw new Error("address");
      const began = Date.now();
      await followAllowed(peer, access);
      if (Date.now() - began > 60_000) failures = 0;
    }
    for (;;) {
      let config = settings();
      if (peerState(peer.id, config) === "confirmed") {
        unreadable = false;
        try {
          await attempt();
        } catch (error) {
          if (error.status === 401 || error.status === 403) await keychain.forget(peer.id);
          if (!failures) say(t("peers.unreachable", { name: peer.label, reason: error.status ?? error.name }));
        }
        config = settings();
      }
      if (config && peerState(peer.id, config) !== "confirmed") return drop(peer, config);
      if (!config && !unreadable) {
        unreadable = true;
        say(t("peers.settings_unreadable", { name: peer.label }));
      }
      await pause(Math.min(300_000, 15_000 * 2 ** failures++));
    }
  }

  return {
    get unconfirmed() { return [...unconfirmed.values()]; },
    // readLinks asks T3 for the linked computers. It is not called when other computers are switched off.
    async find(readLinks) {
      const before = settings();
      if (!before) return say(t("peers.skipped"));
      if (!before.features.peers) return;
      try {
        const links = await readLinks(), config = settings();
        if (!config) return say(t("peers.skipped"));
        if (!config.features.peers) return;
        for (const { environmentId: id, label } of links) {
          if (unconfirmed.has(id) || hosts.some((h) => h.id === id)) continue;
          const name = shown(label, i18n);
          if (peerState(id, config) !== "confirmed") {
            needsConfirming(id, name);
            continue;
          }
          const peer = newPeer(id, name);
          hosts.push(peer);
          void keep(peer);
        }
      } catch {
        say(t("peers.links_unreadable"));
      }
    },
  };
}

// Gives work(token) an access that can only read, for 2 minutes. It is revoked before this returns, also after an error or Ctrl+C.
// notRevoked(): it may live on until its 2 minutes are over. null when anything fails. The error could contain the access, so it never leaves this function.
export async function withReadAccess({ auth, label, work, signal, notRevoked }) {
  let id;
  try {
    const { stdout } = await auth("issue", "--scope", "orchestration:read", "--ttl", "2m", "--label", label, "--json").catch((error) => {
      if (error.unsure) notRevoked();
      throw error;
    });
    const session = sessionOf(stdout, notRevoked);
    id = session.sessionId;
    if (!TOKEN.test(session.token ?? "") || signal?.aborted) throw new Error();
    const stopped = new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error()), { once: true }));
    return await Promise.race([work(session.token), stopped]);
  } catch {
    return null;
  } finally {
    if (id) await auth("revoke", id).catch(notRevoked);
  }
}
const linkedComputers = ({ auth, readLinks, i18n, say, signal }) => withReadAccess({
  auth, signal, label: "Organics AI Table confirm", notRevoked: () => say(i18n.t("peers.confirm_not_revoked")),
  work: async (token) => {
    const links = await readLinks(token);
    return links.filter((link, i) => ID.test(link.environmentId) && links.findIndex((l) => l.environmentId === link.environmentId) === i);
  },
});

// Asks for every linked computer that is not confirmed yet. Returns the exit code.
export async function confirmPeers({ path = CONFIG_PATH, i18n = savedTexts({ path }), auth, readLinks, askLine, say, signal }) {
  const { t } = i18n;
  const config = loadConfig(path);
  if (!mayConnect(config)) return say(notAcceptedText(i18n)), NOT_ACCEPTED;
  if (!config.features.peers) return say(t("peers.confirm_off", { setting: '"features.peers"' })), 1;
  const links = await linkedComputers({ auth, readLinks, i18n, say, signal });
  if (!links) return say(t("peers.confirm_unreadable")), 1;
  const open = links.filter((l) => peerState(l.environmentId, config) !== "confirmed");
  if (!open.length) return say(t("peers.confirm_none")), 0;
  say(t("peers.confirm_warning"));
  const chosen = [];
  for (const { environmentId, label } of open) {
    const answer = await askLine(t("peers.confirm_question", { name: shown(label, i18n), id: environmentId, word: YES }));
    if (answer === null) return say(t("peers.confirm_stopped")), 1;
    if (answer === YES) chosen.push(environmentId);
  }
  if (!chosen.length) return say(t("peers.confirm_nothing")), 0;
  const now = loadConfig(path); // the file may have changed while the person was reading
  try {
    saveConfig({ ...now, peers: [...new Set([...now.peers, ...chosen])] }, path);
  } catch (error) {
    return say(error instanceof ConfigError ? error.message : t("config.not_saved", { reason: error.code ?? t("log.reason_unknown"), path })), 1;
  }
  return say(t("peers.confirm_saved", { count: chosen.length })), 0;
}

// In a process group of its own, so Ctrl+C in the terminal does not stop the revoking.
// unsure: the command was stopped after 30 seconds, nobody knows how far it got.
export const t3Auth = (home) => (...args) => new Promise((resolve, reject) => {
  const child = spawn(t3CliOf(home), ["auth", "session", ...args], {
    env: { ...process.env, T3CODE_HOME: home }, stdio: ["ignore", "pipe", "ignore"], detached: true, timeout: 30_000,
  });
  let stdout = "";
  child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
  child.on("error", () => reject(new Error("t3")));
  child.on("close", (code) => (code === 0 ? resolve({ stdout }) : reject(Object.assign(new Error("t3"), { unsure: code === null }))));
});

async function readLocalLinks(token) {
  const client = await connect(LOCAL, token);
  try {
    return (await ask(client, "peerLinks.names", {})).links;
  } finally {
    client.close();
  }
}

async function main(args) {
  const i18n = savedTexts(), { t } = i18n;
  const say = (text) => console.log(text);
  if (args.length !== 1 || args[0] !== "confirm") return say(t("log.usage", { command: CONFIRM })), 1;
  if (!atTerminal()) return say(t("peers.confirm_terminal")), 1;
  const stop = new AbortController(), abort = () => stop.abort(), signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const name of signals) process.on(name, abort);
  try {
    return await confirmPeers({
      i18n,
      auth: t3Auth(t3HomeOf(loadConfig())), readLinks: readLocalLinks, say, signal: stop.signal,
      askLine: (question) => {
        for (const name of signals) process.off(name, abort); // nothing left to revoke
        return askLine(question);
      },
    });
  } catch (error) {
    return say(error instanceof ConfigError ? error.message : t("peers.confirm_failed")), 1;
  }
}

if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(2)));
