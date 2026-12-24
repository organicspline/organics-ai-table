// The demo: made-up agents on the real board. No T3, no guard, no notice. Nothing in here can reach T3 or start a program.
import { validate } from "./config.mjs";
import { createDesk } from "./desk.mjs";
import { createFilter } from "./filter.mjs";
import { applyItems, buildFrame, createKeys, createStore } from "./state.mjs";
import { runLine } from "./terminal.mjs";
import { createBoardReader, createLink, languageCallbacks } from "./wiring.mjs";

const NAME = "Demo"; // the same in every language
const COMMAND = "npm run deploy:preview";

// Eight agents, one for every state.
export function demoItems(t, now = Date.now()) {
  const at = (minutes) => new Date(now - minutes * 60_000).toISOString();
  const base = { lineage: {}, updatedAt: at(5) };
  const rows = [
    ["claudeAgent", { pendingRuntimeRequest: { id: "practice", kind: "command", createdAt: at(4) } }],
    ["codex", { pendingRuntimeRequest: { kind: "user_input", createdAt: at(1) } }],
    ["claudeAgent", { status: "running", activityRunStartedAt: at(12) }],
    ["codex", { status: "running", activityRunStartedAt: at(75) }],
    ["claudeAgent", { status: "completed", latestRunCompletedAt: at(3) }],
    ["codex", { status: "failed", latestRunCompletedAt: at(30) }],
    ["claudeAgent", { status: "idle" }],
    ["opencode", { status: "idle" }],
  ];
  const projects = rows.map((_, i) => ({ id: `p${i}`, title: t(`demo.${i + 1}.project`), workspaceRoot: `/demo/${i + 1}` }));
  const threads = rows.map(([providerInstanceId, extra], i) => ({
    ...base, id: `t${i}`, projectId: `p${i}`, title: t(`demo.${i + 1}.title`), providerInstanceId, status: "idle", ...extra,
  }));
  return [{ kind: "snapshot", snapshot: { projects, threads } }];
}

const noVoice = { available: false, quiet() {}, reading: () => false };

// "Demo" stands on every tile as the name of the device and in front of the title of every page.
// The board has no line for it in the list itself. In the layout Technical the button of the filter names the chosen device.
export function markDemo(line) {
  const data = JSON.parse(line);
  if (data.y === "d") data.p = `${NAME}: ${data.p}`.slice(0, 40);
  if (data.y === "l" && data.f) {
    data.f.d ||= 1;
    if (data.f.c) data.f.c = `${NAME}: ${data.f.c}`.slice(0, 40);
  }
  return `${JSON.stringify(data)}\n`;
}

// Stands in for createActions() in t3.mjs. Only the one request can be answered, and that only changes the list in here.
export function createPractice({ store, t, changed }) {
  const projection = (threadId) => {
    const waits = store.threads.get(threadId)?.pendingRuntimeRequest?.id === "practice";
    const native = { driver: "claudeAgent", nativeId: "practice" };
    return {
      turnItems: waits ? [{ type: "approval_request", ordinal: 1, status: "waiting", requestId: "practice", requestKind: "command", prompt: COMMAND, reason: t("demo.reason"), nativeItemRef: native }] : [],
      runtimeRequests: waits ? [{ id: "practice", status: "pending", responseCapability: { type: "live", supportsFeedback: true } }] : [],
    };
  };
  const settle = (threadId, status, times) => {
    applyItems(store, [{ kind: "thread.updated", thread: { ...store.threads.get(threadId), pendingRuntimeRequest: null, status, ...times } }]);
    changed();
  };
  return {
    projection: async (threadId) => projection(threadId),
    approve: async (threadId) => settle(threadId, "running", { activityRunStartedAt: new Date().toISOString() }),
    decline: async (threadId) => settle(threadId, "completed", { latestRunCompletedAt: new Date().toISOString() }),
  };
}

// Runs until the signal ends it. openBoard comes from board.mjs, or is a stand-in for tests.
export function runDemo({ serial, i18n, say, openBoard, path, signal }) {
  const { t } = i18n, store = createStore(), refill = () => applyItems(store, demoItems(t));
  // Settings of its own: everything that would need T3 is off, whatever the file says.
  const off = { answer: false, stop: false, send: false, newTask: false, voice: false, peers: false };
  const config = validate({ language: i18n.language, features: off });
  const host = { id: "demo", tag: "", label: NAME, device: NAME, store, ready: true };
  host.actions = createPractice({ store, t, changed: () => (desk.changed(), sendNow()) });
  const hosts = [host], keys = createKeys(), isOpen = () => true, filter = createFilter({ hosts, isOpen });
  let badSerial = false;
  const link = createLink({
    i18n, say, serial, openBoard,
    fail: () => ((badSerial = true), say(t("log.serial_invalid", { command: runLine("table.mjs", "setup") }))),
    frame: () => markDemo(buildFrame(hosts, { host: NAME, now: Date.now(), keyOf: keys.keyOf, filter, i18n })),
    reader: () => createBoardReader({ i18n, say, lock: null, filter, desk, sendNow }),
    gone: () => desk.lock(),
  });
  const { sendNow, sendPage } = link;
  const desk = createDesk({
    config, i18n, hosts, keys, isOpen, say, voice: noVoice, send: (line) => sendPage(markDemo(line)),
    ...languageCallbacks({ refill, sendNow, path }),
  });
  refill();
  say(t("log.demo"));
  say(t("demo.how", { project: t("demo.1.project"), button: t("button.approve") }));
  link.start();
  if (badSerial) return link.stop(), Promise.resolve(1);
  return new Promise((resolve) => {
    const end = () => (link.stop(), resolve(0));
    if (signal.aborted) end();
    else signal.addEventListener("abort", end, { once: true });
  });
}
