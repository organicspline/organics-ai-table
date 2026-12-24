import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, saveConfig, validate } from "./config.mjs";
import { createI18n } from "./i18n.mjs";
import { confirmPeers, createPeers, pair, peerState } from "./peers.mjs";

const A = "aaaaaaaa-2222-4333-8444-555555555555", B = "bbbbbbbb-2222-4333-8444-555555555555", C = "cccccccc-2222-4333-8444-555555555555";
const LINKS = [{ environmentId: A, label: "studio-pc" }, { environmentId: B, label: "attic-pc" }];
const URL_A = "https://studio.example.ts.net";
const i18n = createI18n("en-US");
const tick = () => new Promise((r) => setTimeout(r, 10));

test("a computer counts as confirmed only when its id is listed and other computers are on", () => {
  assert.equal(peerState(A, validate({ peers: [A] })), "confirmed");
  for (const config of [validate({}), validate({ peers: [B] }), validate({ peers: [A], features: { peers: false } }), {}, undefined]) assert.equal(peerState(A, config), "asks");
  assert.equal(peerState(undefined, { features: { peers: true }, peers: [undefined] }), "asks");
});

// Everything that touches the network or the keychain only writes down that it was called.
function setup(settings, { stored = null } = {}) {
  const calls = [], said = [], hosts = [{ id: "mac" }];
  const note = (name, value) => async (...args) => (calls.push([name, args[0]?.id ?? args[0]]), value);
  const peers = createPeers({
    i18n,
    load: () => validate(settings), hosts, say: (t) => said.push(t),
    newPeer: (id, label) => ({ id, label }),
    follow: note("follow"), reaches: note("reaches", true), pair: note("pair", { urls: [URL_A], access: { url: URL_A, token: "t", until: Date.now() + 1e10 } }),
    keychain: { load: note("load", stored), save: note("save"), forget: note("forget") },
    pause: () => new Promise(() => {}), // one round is enough
  });
  return { peers, calls, said, hosts, links: async () => (calls.push(["links"]), LINKS) };
}

test("an unconfirmed computer is not paired, probed, connected or looked up in the keychain", async () => {
  const s = setup({ peers: [] });
  await s.peers.find(s.links);
  await s.peers.find(s.links); // T3 was gone for a moment
  await tick();
  assert.deepEqual(s.calls, [["links"], ["links"]]);
  assert.deepEqual(s.hosts.map((h) => h.id), ["mac"]);
  assert.deepEqual(s.peers.unconfirmed, ["studio-pc", "attic-pc"]);
  assert.equal(s.said.filter((t) => t.includes("studio-pc")).length, 1, "logged once");
  assert.doesNotMatch(s.said.join(), new RegExp(A));
});

test("only the confirmed one of two computers is paired", async () => {
  const s = setup({ peers: [A] });
  await s.peers.find(s.links);
  await tick();
  assert.deepEqual(s.calls, [["links"], ["load", A], ["pair", A], ["save", A], ["reaches", URL_A], ["follow", A]]);
  assert.deepEqual(s.hosts.map((h) => h.id), ["mac", A]);
  assert.deepEqual(s.peers.unconfirmed, ["attic-pc"]);
});

test("stored access of a computer that is no longer confirmed stays unused", async () => {
  const s = setup({ peers: [] }, { stored: { url: URL_A, token: "t", until: Date.now() + 1e10 } });
  await s.peers.find(s.links);
  await tick();
  assert.deepEqual(s.calls, [["links"]]);
});

test("peers off: T3 is not asked and stored access is not used, even for confirmed computers", async () => {
  const s = setup({ peers: [A], features: { peers: false } }, { stored: { url: URL_A, token: "t", until: Date.now() + 1e10 } });
  await s.peers.find(s.links);
  await tick();
  assert.deepEqual(s.calls, []);
  assert.equal(s.hosts.length, 1);
});

// The settings change while the bridge runs. Each pause ends when the test says so.
function living(settings) {
  const calls = [], said = [], hosts = [{ id: "mac" }], dropped = [], pauses = [];
  const w = { settings, calls, said, hosts, dropped, pauses, links: async () => (calls.push("links"), LINKS) };
  const access = { url: URL_A, token: "t", until: Date.now() + 1e10 };
  w.peers = createPeers({
    i18n,
    load: () => (w.settings ? validate(w.settings) : assert.fail("broken settings")), hosts, say: (t) => said.push(t), onDrop: (peer) => dropped.push(peer.id), checkMs: 10,
    newPeer: (id, label) => ({ id, label }),
    follow: (peer, url, token, signal) => (calls.push("follow"), new Promise((resolve) => signal.addEventListener("abort", () => (calls.push("closed"), resolve()), { once: true }))),
    reaches: async () => (calls.push("reaches"), w.onReach?.(), true), pair: async () => (calls.push("pair"), { urls: [URL_A], access }),
    keychain: { load: async () => (calls.push("load"), access), save: async () => {}, forget: async () => {} },
    pause: () => new Promise((resolve) => pauses.push(resolve)),
  });
  return w;
}
const wait = () => new Promise((r) => setTimeout(r, 60));

test("removing a computer or switching computers off closes the connection and starts no other", async () => {
  for (const [later, names] of [[{ peers: [] }, ["attic-pc", "studio-pc"]], [{ peers: [A], features: { peers: false } }, ["attic-pc"]]]) {
    const w = living({ peers: [A] });
    await w.peers.find(w.links);
    await wait();
    assert.deepEqual(w.calls, ["links", "load", "reaches", "follow"]);
    w.settings = later;
    await wait();
    for (const go of w.pauses.splice(0)) go();
    await wait();
    assert.deepEqual(w.calls, ["links", "load", "reaches", "follow", "closed"]);
    assert.deepEqual(w.hosts.map((h) => h.id), ["mac"]);
    assert.deepEqual(w.dropped, [A]);
    assert.deepEqual(w.peers.unconfirmed, names);
  }
});

test("a computer removed while it is being reached is not connected", async () => {
  const w = living({ peers: [A] });
  w.onReach = () => (w.settings = { peers: [] });
  await w.peers.find(w.links);
  await wait();
  assert.ok(!w.calls.includes("follow"), w.calls.join());
  assert.deepEqual(w.dropped, [A]);
});

test("unreadable settings close the connection too, and it returns once they are readable", async () => {
  const w = living({ peers: [A] });
  await w.peers.find(w.links);
  await wait();
  w.settings = null;
  await wait();
  assert.deepEqual(w.calls, ["links", "load", "reaches", "follow", "closed"]);
  for (const go of w.pauses.splice(0)) go();
  await wait();
  assert.equal(w.calls.length, 5);
  assert.equal(w.said.filter((t) => /settings/i.test(t)).length, 1, w.said.join());
  w.settings = { peers: [A] };
  for (const go of w.pauses.splice(0)) go();
  await wait();
  assert.equal(w.calls.at(-1), "follow");
  w.settings = { peers: [] }; // ends the timer
  await wait();
});

test("T3 is asked for computers by the settings of now, not of the start", async () => {
  const w = living({ peers: [A] });
  for (const settings of [{ features: { peers: false } }, null]) {
    w.settings = settings;
    await w.peers.find(w.links);
  }
  assert.deepEqual(w.calls, []);
  assert.equal(w.said.length, 1, "unreadable settings are named once, switched off computers are no news");
  assert.match(w.said[0], /settings are not readable, so no other computer/);
});

test("a label cannot smuggle lines or control characters into the log or the display", async () => {
  const s = setup({});
  await s.peers.find(async () => [{ environmentId: C, label: "x\nstudio-pc: verbunden\u001b[2K\u202e" }]);
  assert.doesNotMatch(s.said.join("") + s.peers.unconfirmed.join(""), /[\x00-\x1f\u202e]/);
});

function asking(settings = {}, { answers = [], links = LINKS, ...broken } = {}) {
  const path = join(mkdtempSync(join(tmpdir(), "table-peers-")), "config.json");
  saveConfig({ noticeAccepted: 1, approvals: { push: false }, ...settings }, path);
  const calls = [], said = [], questions = [];
  const auth = async (...args) => {
    calls.push(args);
    if (args[0] === "issue") return { stdout: broken.issue ?? JSON.stringify({ sessionId: C, token: "FAKE.token" }) };
    if (broken.revoke) throw new Error("FAKE.token");
  };
  const run = (extra) => confirmPeers({
    path, auth, say: (t) => said.push(t),
    readLinks: async (token) => {
      calls.push(["read", token]);
      if (broken.read) throw new Error(`cannot use ${token}`);
      return links;
    },
    askLine: async (q) => (questions.push(q), assert.ok(calls.some(([n]) => n === "revoke"), "the access is gone before the person is asked"), answers.shift() ?? null),
    ...extra,
  });
  return { path, calls, said, questions, run, revoked: () => calls.filter(([n]) => n === "revoke").map((c) => c[1]) };
}

test("confirm asks for each unconfirmed computer by name and saves only a yes", async () => {
  const s = asking({ peers: [C] }, { answers: ["yes", "no"], links: [...LINKS, { environmentId: C, label: "known-pc" }] });
  const before = loadConfig(s.path);
  assert.equal(await s.run(), 0);
  assert.deepEqual(s.questions.map((q) => /studio-pc|attic-pc|known-pc/.exec(q)?.[0]), ["studio-pc", "attic-pc"]);
  assert.deepEqual(loadConfig(s.path), { ...before, peers: [C, A] });
  assert.match(s.said.join("\n"), /next start/);
  const issue = s.calls[0].join(" ");
  assert.match(issue, /^issue --scope orchestration:read --ttl 2m /);
  assert.doesNotMatch(issue, /operate|write/);
  assert.deepEqual(s.revoked(), [C]);
});

test("anything but yes confirms nothing, and ending the input drops the earlier answers", async () => {
  for (const answers of [["", ""], ["y", "Yes!"], ["yes", null], [null]]) {
    const s = asking({}, { answers: [...answers] });
    await s.run();
    assert.deepEqual(loadConfig(s.path).peers, [], JSON.stringify(answers));
  }
});

test("the access is revoked in every case and never shown", async () => {
  for (const broken of [{ read: true }, { links: null }, { links: [] }, { read: true, revoke: true }, { issue: JSON.stringify({ sessionId: C }) }]) {
    const s = asking({}, broken);
    await s.run();
    assert.deepEqual(s.revoked(), [C], JSON.stringify(broken));
    assert.doesNotMatch(s.said.join(), /FAKE/);
  }
  const s = asking({}, { issue: "FAKE.token" });
  assert.equal(await s.run(), 1);
  assert.doesNotMatch(s.said.join(), /FAKE/);
});

test("an interruption while T3 is asked still revokes the access", async () => {
  const s = asking(), stop = new AbortController();
  const done = s.run({ signal: stop.signal, readLinks: () => (setTimeout(() => stop.abort(), 5), new Promise(() => {})) });
  assert.equal(await done, 1);
  assert.deepEqual(s.revoked(), [C]);
  assert.deepEqual(s.questions, []);
});

test("an interruption while the access is issued revokes it unused", async () => {
  const s = asking({}, { answers: ["yes"] }), stop = new AbortController();
  stop.abort();
  assert.equal(await s.run({ signal: stop.signal }), 1);
  assert.deepEqual(s.calls.map(([n]) => n), ["issue", "revoke"]);
});

test("confirm asks T3 for nothing when computers are off or the notice is open", async () => {
  for (const [settings, code] of [[{ features: { peers: false } }, 1], [{ noticeAccepted: 0 }, 3]]) {
    const s = asking(settings);
    assert.equal(await s.run(), code);
    assert.deepEqual(s.calls, []);
  }
});

test("the question shows the id and no control characters of a label", async () => {
  const s = asking({}, { answers: ["no"], links: [{ environmentId: A, label: "\u001b[2Jstudio\r\n\u202epc" }, { environmentId: "../x", label: "odd" }] });
  await s.run();
  assert.equal(s.questions.length, 1, "an id that is none is never offered");
  assert.ok(s.questions[0].includes(A));
  assert.doesNotMatch(s.questions[0], /[\x00-\x1f\u202e]/);
});

// peers.mjs as a program with a t3 that answers slowly. Its token has a wrong format, so nothing ever connects.
function program() {
  const home = mkdtempSync(join(tmpdir(), "table-peers-")), t3Home = join(home, "t3"), log = join(home, "t3.log");
  const path = join(home, "Library/Application Support/Organics AI Table/config.json");
  mkdirSync(join(t3Home, "bin"), { recursive: true });
  writeFileSync(join(t3Home, "bin/t3"), `#!/bin/sh\necho "$@" >> '${log}'\nn=0; until [ -e '${home}/go-'"$3" ] || [ $n -ge 200 ]; do sleep 0.1; n=$((n+1)); done\n[ "$3" = issue ] && echo '{"sessionId":"${C}","token":"not a token"}'\necho "$3 done" >> '${log}'\n`);
  chmodSync(join(t3Home, "bin/t3"), 0o755);
  saveConfig({ t3Home, noticeAccepted: 1 }, path);
  return { home, path, log, file: fileURLToPath(new URL("peers.mjs", import.meta.url)), env: { ...process.env, HOME: home } };
}

test("confirm without a terminal refuses and asks T3 for nothing", () => {
  const { path, log, file, env } = program();
  const { status, stdout, stderr } = spawnSync(process.execPath, [file, "confirm"], { env, input: "yes\nyes\n", encoding: "utf8", timeout: 10_000 });
  assert.equal(status, 1);
  assert.match(stdout + stderr, /terminal/);
  assert.equal(existsSync(log), false);
  assert.match(readFileSync(path, "utf8"), /"peers": \[\]/);
});

// The fake T3 answers only when the test lets it. So each Ctrl+C comes while T3 is at work, however slow the computer is.
test("Ctrl+C in the terminal, even twice, leaves no access behind", () => {
  const { home, log, file, env } = program();
  const { status, stdout } = spawnSync("/usr/bin/expect", ["-c", `
set timeout 30
proc interrupt {step} {
  for {set i 0} {$i < 300 && ([catch {exec grep "auth session $step" $::env(CALLS)}])} {incr i} {after 100}
  send "\\003"
  after 200
  close [open "$::env(HOME)/go-$step" w]
}
spawn -noecho $env(NODE) $env(PROGRAM) confirm
interrupt issue
interrupt revoke
expect eof
exit [lindex [wait] 3]`], { env: { ...env, HOME: home, CALLS: log, NODE: process.execPath, PROGRAM: file }, encoding: "utf8", timeout: 90_000 });
  assert.equal(status, 1, stdout);
  const calls = readFileSync(log, "utf8").trim().split("\n");
  assert.deepEqual(calls.slice(1), ["issue done", `auth session revoke ${C}`, "revoke done"]);
  assert.doesNotMatch(stdout, /not a token/);
});
test("pairing reports an access that it cannot revoke", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("no network here"); });
  for (const [stdout, told] of [["nonsense", 1], [JSON.stringify({ sessionId: A, token: "?" }), 1]]) {
    let count = 0;
    const auth = async (name) => (name === "issue" ? { stdout } : Promise.reject(new Error("t3")));
    await assert.rejects(pair(B, auth, () => count++));
    assert.equal(count, told);
  }
});
