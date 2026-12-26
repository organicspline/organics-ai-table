import assert from "node:assert/strict";
import { test } from "node:test";
import { validate } from "./config.mjs";
import { createDesk, HOLD, MIC, pageLine } from "./desk.mjs";
import { createI18n } from "./i18n.mjs";
import { applyItems, buildFrame, createKeys, createStore, listRows } from "./state.mjs";
import { learnSubs } from "./thread.mjs";

const i18n = createI18n("de");
const NOW = Date.parse("2026-12-23T12:00:00Z");
const at = (min) => new Date(NOW - min * 60_000).toISOString();
const tick = () => new Promise((r) => setTimeout(r, 5));
const thread = (id, extra = {}) => ({
  id, projectId: "p1", title: id, providerInstanceId: "claudeAgent", lineage: {}, status: "completed", latestRunId: `run-${id}`, activeRunId: null, settledAt: null,
  pendingRuntimeRequest: null, createdAt: at(30), updatedAt: at(30), latestRunCompletedAt: at(30), lastVisitedAt: at(1), modelSelection: { instanceId: "claudeAgent", model: "m" }, runtimeMode: "auto", ...extra,
});
const main = (extra = {}) => thread("main", { status: "running", activeRunId: "run-main", activityRunStartedAt: at(60), latestRunCompletedAt: null, ...extra });
const child = (id, extra = {}, parent = "main") => thread(id, { lineage: { parentThreadId: parent, relationshipToParent: "subagent" }, ...extra });
// Inside the thread: T3 always reports "idle" and names no run
const native = (id, extra = {}, parent) => child(id, { status: "idle", latestRunId: null, latestRunCompletedAt: null, ...extra }, parent);
const task = (id, extra = {}, parent) => child(`thread:delegated-task:${id}`, { title: id, ...extra }, parent);
const running = { status: "running", activeRunId: "run-x", latestRunId: "run-x", activityRunStartedAt: at(5), latestRunCompletedAt: null };
const asking = (id, min = 3, kind = "command") => ({ pendingRuntimeRequest: { id, kind, createdAt: at(min) } });
const hostOf = (threads, id = "mac") => {
  const host = { id, tag: "", label: id, device: id, ready: true, store: createStore() };
  applyItems(host.store, [{ kind: "snapshot", snapshot: { projects: [{ id: "p1", title: "Projekt", workspaceRoot: "/w/projekt" }], threads } }]);
  return host;
};
const rowsOf = (threads) => listRows([hostOf(threads)], NOW);
const subs = (threads) => rowsOf(threads).find((r) => r.t.id === "main").subs.map((s) => [s.t.title, s.status, s.kind]);
const frame = (threads, extra = {}) => JSON.parse(buildFrame([hostOf(threads)], { host: "Mac", now: NOW, i18n, keyOf: createKeys().keyOf, ...extra }));

test("a subagent inside the thread works only if it belongs to the current work", () => {
  assert.deepEqual(subs([main(), native("neu")]), [["neu", "run", 0]]);
  assert.deepEqual(subs([main(), native("fertig", { settledAt: at(2) })]), [["fertig", "done", 0]]);
  assert.deepEqual(subs([main({ status: "completed" }), native("vergessen")]), [["vergessen", "done", 0]]);
  assert.deepEqual(subs([main(), native("frueher", { createdAt: at(300), updatedAt: at(299) })]), [["frueher", "done", 0]]);
  assert.deepEqual(subs([main(), native("wieder da", { createdAt: at(300), updatedAt: at(2) })]), [["wieder da", "run", 0]]);
});
test("without a start of the work only what has just moved counts", () => {
  assert.deepEqual(subs([main({ activityRunStartedAt: null }), native("alt"), native("neu", { updatedAt: at(1) })]), [["neu", "run", 0], ["alt", "done", 0]]);
});
test("delegated tasks report their own state, even when they are settled", () => {
  assert.deepEqual(subs([main({ status: "completed" }), task("a", running), task("b", { status: "failed", settledAt: at(1) }), task("c", { status: "interrupted" }), task("d", { updatedAt: at(40), latestRunCompletedAt: at(40) })]),
    [["a", "run", 1], ["b", "err", 1], ["c", "idle", 1], ["d", "done", 1]]);
});
test("order: waiting with the oldest request first, working, then ended ones with the latest in front", () => {
  const done = (id, min) => task(id, { latestRunCompletedAt: at(min) });
  assert.deepEqual(subs([main(), done("f2", 20), done("f1", 10), task("e", { status: "failed" }), native("r"), task("w1", asking("1", 2)), task("w2", asking("2", 9))]).map((s) => s[0]),
    ["w2", "w1", "r", "f1", "f2", "e"]);
});
test("done ones disappear after a day, grandchildren count for the topmost agent", () => {
  assert.deepEqual(subs([main(), task("alt", { latestRunCompletedAt: at(1500) }), task("kind", running), native("enkel", { createdAt: at(4) }, "thread:delegated-task:kind")]).map((s) => s[0]), ["enkel", "kind"]);
});
test("a circle in the ancestry holds nothing up", () => {
  assert.deepEqual(rowsOf([native("a", {}, "b"), native("b", {}, "a")]), []);
});
test("started threads belong to it and keep their own tile", () => {
  const from = { delegatedFrom: { environmentId: "env", threadId: "main" } };
  const a = hostOf([main()]), b = hostOf([thread("dort", { ...running, ...from })], "home");
  a.envId = "env";
  const rows = listRows([a, b], NOW);
  assert.deepEqual(rows.map((r) => r.t.id), ["main", "dort"]);
  assert.deepEqual(rows[0].subs.map((s) => [s.t.id, s.kind, s.host.id]), [["dort", 2, "home"]]);
  const c = hostOf([main(), thread("hier", running)]);
  c.launched = new Map([["hier", "main"]]);
  assert.deepEqual(listRows([c], NOW)[0].subs.map((s) => s.t.id), ["hier"]);
});
test("the tile names working and waiting subs, otherwise the fields are missing", () => {
  const f = frame([main(), native("a"), native("b"), task("c", asking("1")), task("d")]);
  assert.equal(f.a.length, 1);
  assert.equal(f.a[0].u, 3);
  assert.equal(f.a[0].w, 1);
  assert.equal(f.w, 1);
  const plain = frame([main(), task("d")]).a[0];
  assert.ok(!("u" in plain) && !("w" in plain));
});
test("a waiting sub counts while locked and does not drop out when shortening", () => {
  const many = Array.from({ length: 60 }, (_, i) => thread(`n${i}`, { latestRunCompletedAt: at(2) }));
  const list = [...many, main({ status: "completed", latestRunCompletedAt: at(900) }), task("c", asking("1"))];
  assert.ok(frame(list).a.some((a) => a.w === 1));
  assert.deepEqual(frame(list, { lock: 1 }), { v: 5, y: "l", z: "de", k: 1, h: "", n: 0, w: 1, r: 0, a: [] });
});
test("if a sub waits without a visible main agent, it gets a tile of its own", () => {
  for (const parent of [[], [main({ archivedAt: at(1) })], [main({ snoozedUntil: at(-99) })]]) {
    const f = frame([...parent, task("c", asking("1")), task("d", running)]);
    assert.deepEqual(f.a.map((a) => [a.t, a.s]), [["c", "wait"]]);
    assert.equal(f.w, 1);
  }
});
test("from the history: started threads and failed subs", () => {
  const launch = (status, threadId) => ({ type: "dynamic_tool", toolName: "mcp__t3-code__t3_thread_launch", status, output: { structuredContent: { threadId } } });
  const host = hostOf([main(), native("kaputt", { settledAt: at(1) }), native("ok", { settledAt: at(2) })]);
  learnSubs(host, "main", { turnItems: [launch("completed", "x"), launch("failed", "y"), { type: "dynamic_tool", toolName: "anderes_t3_thread_launch_x", status: "completed", output: { structuredContent: { threadId: "z" } } }, launch("completed", undefined)],
    subagents: [{ childThreadId: "kaputt", status: "failed" }, { childThreadId: "ok", status: "completed" }] });
  assert.deepEqual([...host.launched], [["x", "main"]]);
  assert.deepEqual(listRows([host], NOW)[0].subs.map((s) => [s.t.id, s.status]), [["kaputt", "err"], ["ok", "done"]]);
});

function setup(threads, projection = { turnItems: [], runtimeRequests: [] }) {
  const w = { calls: [], sent: [], projection, open: true, nonce: 100 };
  const act = (name) => async (...args) => void w.calls.push([name, ...args]);
  const host = hostOf(threads);
  host.actions = { projection: async (id) => (w.calls.push(["lesen", id]), w.projection), ...Object.fromEntries(["approve", "decline", "answer", "stop", "send", "launch"].map((n) => [n, act(n)])) };
  const keys = createKeys();
  for (const t of host.store.threads.values()) keys.keyOf({ host, t });
  const desk = createDesk({
    config: validate({ presets: [] }), i18n,
    hosts: [host], keys, send: (line) => w.sent.push(JSON.parse(line)), isOpen: () => w.open, openOnMac: () => {}, now: () => NOW, random: () => ++w.nonce,
    voice: { available: true, quiet() {}, reading: () => false, read() {}, record: () => ({}) },
  });
  const last = () => w.sent.findLast((f) => f.y === "d");
  const say = async (line) => (desk.fromBoard(line), await tick(), last());
  return {
    w, host, desk, last, say, open: () => say("@open 1"), row: (n) => say(`@row ${last().x} ${n}`), names: () => last().a.map((b) => b.n), titles: () => last().r?.map((r) => r.t),
    press: (name) => say(`@act ${last().x} ${last().a.findIndex((b) => b.n.startsWith(name))}`), did: (name) => w.calls.filter((c) => c[0] === name),
    update: async (t) => (applyItems(host.store, [{ kind: "thread.updated", location: "active", thread: t }]), desk.changed(), await tick()),
  };
}
const approval = { runtimeRequests: [{ id: "r1", status: "pending", responseCapability: { type: "live" } }],
  turnItems: [{ type: "approval_request", ordinal: 2, status: "waiting", requestId: "r1", requestKind: "command", prompt: "npm test", nativeItemRef: { driver: "claudeAgent", nativeId: "n" }, updatedAt: at(1) }] };

test("if subs are working their list opens, with title, state, duration and kind", async () => {
  const s = setup([main(), native("Code lesen"), task("Tests bauen", running)]);
  const page = await s.open();
  assert.deepEqual(page.r, [{ g: "claude", s: "run", t: "Tests bauen", l: "werkelt", j: "arbeitet", m: 5, k: 1 }, { g: "claude", s: "run", t: "Code lesen", l: "werkelt", j: "arbeitet", m: 30, k: 0 }]);
  assert.match(page.c, /^2 arbeiten/);
  assert.ok(!page.a.some((b) => b.f & (HOLD | MIC)));
  await s.press("Hauptagent");
  assert.deepEqual([page.i, s.last().i], [1, undefined]); // the number of the agent, only on a list
  assert.equal(s.last().r, undefined);
  assert.match(s.last().b, /Aufgabe: main/);
  assert.ok(s.names().includes("Subs [2]"));
  await s.press("Subs");
  assert.equal(s.titles().length, 2);
});
test("only done subs or a request of its own: the usual page", async () => {
  const s = setup([main({ status: "completed" }), task("fertig")]);
  assert.equal((await s.open()).r, undefined);
  assert.ok(s.names().includes("Subs"));
  const z = setup([main(asking("r1")), native("a")], approval);
  assert.match((await z.open()).b, /npm test/);
  assert.ok(z.names().includes("Subs [1]"));
  const o = setup([main()]);
  await o.open();
  assert.ok(!o.names().some((n) => n.startsWith("Subs")));
});
test("three done ones, the rest at the press of a button, at most 24 rows, the page fits the board", async () => {
  const many = Array.from({ length: 40 }, (_, i) => task(`ü"${i}`.padEnd(200, "ü\"")));
  const s = setup([main(), native("a"), ...many]);
  assert.equal((await s.open()).r.length, 4);
  await s.press("Fertige zeigen (40)");
  assert.ok(s.last().r.length > 10 && s.last().r.length <= 24);
  assert.ok(Buffer.byteLength(JSON.stringify(s.last())) < 8000);
});
test("the head tells errors from done ones", async () => {
  const s = setup([main(), native("a"), task("b", { status: "failed" }), task("c"), task("d", asking("1"))]);
  assert.equal((await s.open()).c, "1 wartet auf dich, 1 arbeitet, 1 Fehler, 1 fertig");
});
test("a row opens the sub, back leads to the list, numbers count only once", async () => {
  const s = setup([main(), native("a"), task("b", running)]);
  const page = await s.open();
  for (const line of [`@row ${page.x + 1} 0`, `@row ${page.x} 2`, `@row ${page.x} 24`, `@row ${page.x}`, `@row ${page.x} -1`]) await s.say(line);
  assert.equal(s.last(), page);
  await s.row(1);
  assert.match(s.last().b, /Aufgabe: a/);
  assert.ok(!s.names().some((n) => /Sprechen|Kurzauftrag|Stoppen/.test(n)), "a subagent inside the thread accepts nothing");
  await s.say(`@row ${page.x} 0`);
  assert.match(s.last().b, /Aufgabe: a/);
  await s.press("Zurück");
  assert.equal(s.titles().length, 2);
  await s.row(0);
  assert.ok(s.names().includes("Stoppen"));
  await s.press("Stoppen");
  assert.deepEqual(s.did("stop"), [["stop", "thread:delegated-task:b", "run-x"]]);
});
test("a row does nothing while locked", async () => {
  const s = setup([main(), native("a")]);
  const page = await s.open(), sent = s.w.sent.length;
  s.w.open = false;
  await s.say(`@row ${page.x} 0`);
  assert.equal(s.w.sent.length, sent);
});
test("the list follows the subs without loading the history again", async () => {
  const s = setup([main(), task("a", running), task("b", running)]);
  await s.open();
  const reads = s.did("lesen").length;
  await s.update(task("a", { latestRunCompletedAt: at(0) }));
  assert.deepEqual(s.last().r.map((r) => r.s), ["run", "done"]);
  assert.equal(s.did("lesen").length, reads);
  const x = s.last().x;
  s.desk.changed();
  assert.equal(s.last().x, x, "no new page without a change");
  s.w.projection = approval;
  await s.update(main(asking("r1")));
  assert.match(s.last().b, /npm test/);
});
test("whoever switched to the main agent stays there, even if something changes", async () => {
  const s = setup([main(), native("a")]);
  await s.open();
  await s.press("Hauptagent");
  await s.update(main({ latestRunId: "run-neu" }));
  assert.equal(s.last().r, undefined);
  assert.match(s.last().b, /Aufgabe: main/);
});
test("decisions reach waiting subs too, with the same rules", async () => {
  const s = setup([main(), task("c", asking("r1"))], approval);
  await s.say("@menu");
  assert.match(s.last().b, /^1 wartet auf dich, 1 arbeitet,/);
  await s.press("Entscheidungen");
  await s.press("Freigeben");
  assert.deepEqual(s.did("approve"), [["approve", "thread:delegated-task:c", "r1"]]);
  const z = setup([main(), task("c", asking("r1"))], { ...approval, turnItems: [{ ...approval.turnItems[0], prompt: "sudo ls" }] });
  await z.open();
  await z.row(0);
  assert.ok(!z.names().includes("Freigeben"));
});
test("stop all stops running delegated tasks too, subagents end with their agent", async () => {
  const s = setup([main(), native("a"), task("b", running), task("c")]);
  await s.say("@menu");
  await s.press("Alle stoppen");
  assert.equal(s.last().c, "1 Agent, 1 Sub");
  await s.press("Ja, alle 2 stoppen");
  assert.deepEqual(s.did("stop").map((c) => c[1]).sort(), ["main", "thread:delegated-task:b"]);
});
test("a page with rows ends without text too and stays small", () => {
  const line = pageLine({ v: 5, b: "", a: [], r: Array.from({ length: 200 }, () => ({ t: "ü".repeat(90) })) });
  assert.ok(Buffer.byteLength(line) <= 8000);
});
