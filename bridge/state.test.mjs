import test from "node:test";
import assert from "node:assert/strict";
import { createI18n } from "./i18n.mjs";
import { applyItems, buildFrame as build, createKeys, createStore, deviceOf, labelsOf, LIMITS, localDeviceOf, statusOf } from "./state.mjs";

const i18n = createI18n("de");
const NOW = Date.parse("2026-12-22T12:00:00Z");
const thread = (extra = {}) => ({
  id: "thr-1",
  projectId: "p1",
  title: "Titel",
  providerInstanceId: "claudeAgent",
  lineage: { parentThreadId: null, relationshipToParent: null },
  status: "idle",
  activeRunId: null,
  pendingRuntimeRequest: null,
  settledAt: null,
  archivedAt: null,
  deletedAt: null,
  updatedAt: "2026-12-22T11:00:00Z",
  ...extra,
});
const store = (threads) => {
  const s = createStore();
  applyItems(s, [{ kind: "snapshot", snapshot: { projects: [{ id: "p1", title: "Projekt" }], threads } }]);
  return s;
};
const buildFrame = (s, options) => build([{ id: "mac", tag: "", device: "MacBook", store: s }], { i18n, keyOf: createKeys().keyOf, ...options });
const agents = (threads) => JSON.parse(buildFrame(store(threads), { host: "Mac", now: NOW })).a;

test("a waiting approval is wait with text and duration", () => {
  const [a] = agents([
    thread({ status: "waiting", pendingRuntimeRequest: { id: "r", kind: "command", createdAt: "2026-12-22T11:57:00Z" } }),
  ]);
  assert.deepEqual(a, { i: 1, p: "Projekt", d: "MacBook", t: "Titel", g: "claude", s: "wait", l: "will ein Ja", j: "Freigabe", m: 3 });
});
test("a question says that the agent is asking", () => {
  const s = statusOf(thread({ pendingRuntimeRequest: { kind: "user_input", createdAt: "2026-12-22T11:57:00Z" } }));
  assert.equal(labelsOf(s, i18n).l, "fragt dich");
});
test("a running one is run", () => assert.equal(statusOf(thread({ status: "running" })).status, "run"));
test("an error is err", () => assert.equal(statusOf(thread({ status: "failed" })).status, "err"));
test("a limit is named", () =>
  assert.equal(labelsOf(statusOf(thread({ status: "failed", lastErrorClass: "usage_limit" })), i18n).l, "k.o. (Limit)"));
test("done and unread is done, read is idle", () => {
  const done = { status: "completed", latestRunCompletedAt: "2026-12-22T11:50:00Z" };
  assert.equal(statusOf(thread({ ...done, lastVisitedAt: "2026-12-22T11:00:00Z" })).status, "done");
  assert.equal(statusOf(thread({ ...done, lastVisitedAt: "2026-12-22T11:55:00Z" })).status, "idle");
});
test("subagents, side chats, archived and snoozed threads are missing", () => {
  assert.deepEqual(
    agents([
      thread({ lineage: { relationshipToParent: "subagent" } }),
      thread({ id: "2", lineage: { relationshipToParent: null, sideChat: true } }),
      thread({ id: "4", archivedAt: "2026-12-22T11:00:00Z" }),
      thread({ id: "5", snoozedUntil: "2026-12-23T11:00:00Z" }),
    ]),
    [],
  );
});
test("latest activity first, running ones count as active now", () => {
  const ended = (id, at, extra) => thread({ id, title: id, status: "completed", latestRunCompletedAt: at, lastVisitedAt: at, ...extra });
  const list = agents([
    ended("gestern", "2026-12-21T12:00:00Z"),
    ended("eben", "2026-12-22T11:58:00Z"),
    thread({ id: "f", title: "frage", pendingRuntimeRequest: { kind: "command", createdAt: "2026-12-22T11:30:00Z" } }),
    thread({ id: "l", title: "laeuft", status: "running", activityRunStartedAt: "2026-12-22T08:00:00Z" }),
  ]);
  assert.deepEqual(list.map((a) => a.t), ["laeuft", "eben", "frage", "gestern"]);
});
test("settled threads are included and are off duty", () => {
  const [a] = agents([thread({ status: "failed", settledAt: "2026-12-22T11:55:00Z", latestRunCompletedAt: "2026-12-22T11:50:00Z" })]);
  assert.equal(a.s, "idle");
  assert.equal(a.l, "Feierabend");
  assert.equal(a.m, 10);
});
test("waiting and running ones never drop out behind newer ones", () => {
  const recent = Array.from({ length: 60 }, (_, i) =>
    thread({ id: `n${i}`, title: "\u00fc".repeat(80), status: "completed", latestRunCompletedAt: "2026-12-22T11:59:00Z" }));
  const list = agents([
    ...recent,
    thread({ id: "w", title: "wartet", pendingRuntimeRequest: { kind: "command", createdAt: "2026-12-20T11:30:00Z" } }),
    thread({ id: "r", title: "laeuft", status: "running", activityRunStartedAt: "2026-12-20T08:00:00Z" }),
  ]);
  assert.ok(list.length <= LIMITS.agents);
  assert.equal(list[0].t, "laeuft");
  assert.equal(list.at(-1).t, "wartet");
});
test("Codex and unknown agents", () => {
  assert.equal(agents([thread({ providerInstanceId: "codex-pro" })])[0].g, "codex");
  assert.equal(agents([thread({ providerInstanceId: "opencode" })])[0].g, "other");
});
test("the frame stays below the maximum length and is one line", () => {
  const many = Array.from({ length: 200 }, (_, i) => thread({ id: `t${i}`, title: "ü\"\\".repeat(200) }));
  const frame = buildFrame(store(many), { host: "ü".repeat(200), now: NOW });
  assert.ok(Buffer.byteLength(frame) <= LIMITS.frameBytes);
  assert.equal(frame.indexOf("\n"), frame.length - 1);
  assert.equal(JSON.parse(frame).n, 200);
});
test("the frame contains no message, no path, no id", () => {
  const frame = buildFrame(
    store([thread({ worktreePath: "/Users/geheim", latestVisibleMessage: { text: "GEHEIM" }, lastError: "GEHEIM" })]),
    { host: "Mac", now: NOW },
  );
  assert.doesNotMatch(frame, /geheim|thr-1/i);
});
test("updates and removals take effect", () => {
  const s = store([thread()]);
  applyItems(s, [{ kind: "thread.updated", location: "active", thread: thread({ status: "running" }) }]);
  assert.equal(s.threads.get("thr-1").status, "running");
  applyItems(s, [{ kind: "thread.removed", threadId: "thr-1" }]);
  assert.equal(s.threads.size, 0);
});
test("a partial snapshot with only projects deletes no agents", () => {
  const s = store([thread(), thread({ id: "thr-2" })]);
  applyItems(s, [{ kind: "snapshot", snapshot: { projects: [{ id: "p1", title: "Neu" }], threads: [] }, resolvedRepositoryIdentityRoots: ["/x"] }]);
  assert.equal(s.threads.size, 2);
  assert.equal(s.projects.get("p1").title, "Neu");
});
test("a full snapshot replaces everything", () => {
  const s = store([thread(), thread({ id: "thr-2" })]);
  applyItems(s, [{ kind: "snapshot", snapshot: { projects: [], threads: [thread({ id: "thr-3" })] } }]);
  assert.deepEqual([...s.threads.keys()], ["thr-3"]);
  assert.equal(s.projects.size, 0);
});

test("while locked only the number of those waiting goes out", () => {
  const s = store([
    { id: "a", projectId: "p", title: "Geheim", status: "idle", pendingRuntimeRequest: { kind: "command", createdAt: new Date(NOW).toISOString() } },
    { id: "b", projectId: "p", title: "Geheim", status: "running" },
  ]);
  const frame = JSON.parse(buildFrame(s, { host: "Mac", now: NOW, lock: 1 }));
  assert.deepEqual(frame, { v: 5, y: "l", z: "de", k: 1, h: "", n: 0, w: 1, r: 0, a: [] });
  assert.equal(JSON.parse(buildFrame(s, { host: "Mac", now: NOW, lock: 2 })).a.length, 2);
  assert.equal(JSON.parse(buildFrame(s, { host: "Mac", now: NOW })).k, 0);
});
test("a limit names the time, after that it is over", () => {
  const at = (usageLimitResetAt) => labelsOf(statusOf(thread({ status: "failed", lastErrorClass: "usage_limit", usageLimitResetAt }), NOW), i18n).l;
  assert.match(at("2026-12-22T14:30:00Z"), /^Limit \d\d:30$/);
  assert.equal(at("2026-12-22T11:00:00Z"), "Limit vorbei");
  assert.equal(at("2026-12-25T11:00:00Z"), "Limit 3 Tage");
  assert.equal(at("2026-12-31T11:00:00Z"), "Limit 9 Tage");
  assert.equal(at("2027-01-01T11:00:00Z"), "Limit 10 T.");
});
test("every tile names its device, numbers stay and point to the thread", () => {
  const keys = createKeys();
  const hosts = [{ id: "mac", tag: "", device: "MacBook", store: store([thread()]) }, { id: "home", tag: "Heim-PC", device: "Heim-PC", store: store([thread()]) }];
  const read = () => JSON.parse(build(hosts, { host: "Mac", now: NOW, keyOf: keys.keyOf, i18n })).a;
  assert.deepEqual(read().map((a) => [a.i, a.p, a.d]), [[1, "Projekt", "MacBook"], [2, "Projekt", "Heim-PC"]]);
  assert.deepEqual(read().map((a) => a.i), [1, 2]);
  assert.equal(keys.find(2).host.id, "home");
  assert.equal(keys.find(2).threadId, "thr-1");
  for (const bad of [0, 3, -1, NaN, 1.5]) assert.equal(keys.find(bad), null);
});
test("computers are called by the last part of their name", () => {
  assert.deepEqual(["studio-pc", "Mac", "buero-laptop"].map((label) => deviceOf(label)), ["pc", "Mac", "laptop"]);
});
test("device names come from the config, upper and lower case do not matter", () => {
  const devices = { "Studio-PC": "Studio" };
  assert.deepEqual(["studio-pc", "STUDIO-PC", "home-server"].map((label) => deviceOf(label, devices)), ["Studio", "Studio", "server"]);
  assert.equal(deviceOf("constructor", devices), "constructor");
});

test("this Mac is called Mac unless the settings name it", () => {
  assert.equal(localDeviceOf("Annas-MacBook-Pro.local"), "Mac");
  assert.equal(localDeviceOf("Annas-MacBook-Pro.local", { "studio-pc": "Studio" }), "Mac");
  for (const label of ["Annas-MacBook-Pro", "annas-macbook-pro", "Annas MacBook Pro"]) assert.equal(localDeviceOf("Annas-MacBook-Pro.local", { [label]: "Laptop" }), "Laptop", label);
});
test("every state has a playful and a sober word, and the status itself stays a code", () => {
  const labels = (language) => {
    const at = (extra) => JSON.parse(buildFrame(store([thread(extra)]), { host: "Mac", now: NOW, i18n: createI18n(language) })).a[0];
    const ended = { status: "completed", latestRunCompletedAt: "2026-12-22T11:50:00Z" };
    return [{ status: "running" }, {}, ended, { status: "failed" }, { settledAt: "2026-12-22T11:55:00Z" }, { pendingRuntimeRequest: { kind: "command" } }, { pendingRuntimeRequest: { kind: "user_input" } }, { pendingRuntimeRequest: { kind: "auth_refresh" } }]
      .map(at).map((a) => [a.s, a.l, a.j]);
  };
  // The sober words go along as "j", the layout Technical shows those.
  assert.deepEqual(labels("de"), [["run", "werkelt", "arbeitet"], ["idle", "döst", "Pause"], ["done", "geschafft", "fertig"], ["err", "gestolpert", "Fehler"], ["idle", "Feierabend", "beendet"], ["wait", "will ein Ja", "Freigabe"], ["wait", "fragt dich", "Frage"], ["wait", "Login fehlt", "Login fehlt"]]);
  assert.deepEqual(labels("en-US").map((a) => a[0]), labels("de").map((a) => a[0]));
  assert.deepEqual(labels("en-US")[0], ["run", "tinkering", "working"]);
});
test("titles get shorter only down to 10 characters, whatever else fills the frame", (t) => {
  const before = LIMITS.frameBytes;
  t.after(() => (LIMITS.frameBytes = before));
  LIMITS.frameBytes = 1000;
  const waiting = Array.from({ length: 20 }, (_, i) => thread({ id: `t${i}`, title: "abcdefghij".repeat(10), pendingRuntimeRequest: { kind: "command" } }));
  assert.deepEqual([...new Set(agents(waiting).map((a) => a.t))], ["abcdefg..."]);
});
test("36 agents with the longest texts fit, whoever waits never drops out", () => {
  const wide = "\u00fc".repeat(300), request = { pendingRuntimeRequest: { kind: "auth_refresh", createdAt: "2026-12-22T11:30:00Z" } };
  for (const language of ["de", "en-US", "en-GB"]) for (const waiting of [0, 5, 20, 36, 50]) {
    const s = store(Array.from({ length: 60 }, (_, i) => thread({ id: `t${i}`, title: wide, status: "running", ...(i >= 60 - waiting && request) })));
    s.projects.set("p1", { id: "p1", title: wide });
    const line = build([{ id: "mac", tag: "", device: "\u00fc".repeat(12), store: s }], { keyOf: createKeys().keyOf, host: wide, now: NOW, lock: 2, i18n: createI18n(language) });
    assert.ok(Buffer.byteLength(line) <= 15000);
    const shown = JSON.parse(line).a;
    assert.equal(shown.filter((a) => a.s === "wait").length, Math.min(waiting, 36), `${language} ${waiting}`);
    assert.ok(shown.length > 25);
  }
});
