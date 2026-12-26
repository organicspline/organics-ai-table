import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validate } from "./config.mjs";
import { demoItems } from "./demo.mjs";
import { createDesk, HOLD, MIC, pageLine } from "./desk.mjs";
import { createI18n } from "./i18n.mjs";
import { applyItems, buildFrame, createKeys, createStore } from "./state.mjs";

const DE = JSON.parse(readFileSync(new URL("../locales/de.json", import.meta.url), "utf8"));
const NOW = Date.parse("2026-12-22T12:00:00Z");
const tick = () => new Promise((r) => setTimeout(r, 5));
const thread = (extra = {}) => ({
  id: "thr-1", projectId: "p1", title: "Titel", providerInstanceId: "claudeAgent", lineage: {}, status: "completed", latestRunId: "run-1", activeRunId: null,
  pendingRuntimeRequest: null, updatedAt: "2026-12-22T11:00:00Z", latestRunCompletedAt: "2026-12-22T11:00:00Z", modelSelection: { instanceId: "claudeAgent", model: "m" }, runtimeMode: "auto", ...extra,
});
const approval = (command, extra = {}) => ({
  turnItems: [
    { type: "command_execution", ordinal: 1, status: "running", input: command, nativeItemRef: { driver: "claudeAgent", nativeId: "n1" }, updatedAt: "2026-12-22T11:59:00Z" },
    { type: "approval_request", ordinal: 2, status: "waiting", requestId: "r1", requestKind: "command", prompt: command, nativeItemRef: { driver: "claudeAgent", nativeId: "n1" }, updatedAt: "2026-12-22T11:59:00Z", ...extra },
  ],
  runtimeRequests: [{ id: "r1", status: "pending", responseCapability: { type: "live", supportsFeedback: true } }],
});
const asks = (kind = "command") => thread({ status: "running", activeRunId: "run-1", pendingRuntimeRequest: { id: "r1", kind, createdAt: "2026-12-22T11:55:00Z" } });

function setup({ threads = [thread()], projection = { turnItems: [], runtimeRequests: [] }, features = {}, approvals = {}, available = true, unconfirmed, language = "de", presets = [{ name: "Weiter", text: "Bitte weiter, aber anders." }] } = {}) {
  const config = validate({ features, approvals, presets, language }), i18n = createI18n(language, { onMissing() {} });
  const w = { calls: [], sent: [], open: true, projection, heard: "gesprochen", nonce: 100, reads: [], saved: [], lists: [], said: [] };
  const act = (name) => async (...args) => (w.calls.push([name, ...args]), w.fail && Promise.reject(new Error("nein")));
  const host = { id: "mac", tag: "", label: "Mac", ready: true, store: createStore(), actions: {
    projection: async () => w.projection, ...Object.fromEntries(["approve", "decline", "answer", "stop", "send", "resume", "resumeLater", "launch"].map((n) => [n, act(n)])),
  } };
  applyItems(host.store, [{ kind: "snapshot", snapshot: { projects: [{ id: "p1", title: "Projekt", workspaceRoot: "/w/projekt" }], threads } }]);
  const keys = createKeys();
  for (const t of host.store.threads.values()) keys.keyOf({ host, t });
  const languageChanged = () => w.lists.push(JSON.parse(buildFrame([host], { host: "Mac", now: NOW, keyOf: keys.keyOf, i18n })));
  const desk = createDesk({
    saveLanguage: (code) => { if (w.unsaved) throw new Error("no room"); w.saved.push(code); }, languageChanged, say: (text) => w.said.push(text),
    config, i18n, hosts: [host], unconfirmed, keys, send: (line) => w.sent.push(JSON.parse(line)), isOpen: () => w.open, openOnMac: (...a) => w.calls.push(["open", ...a]), now: () => NOW, random: () => ++w.nonce,
    voice: { available, quiet: () => (w.reading = false), reading: () => Boolean(w.reading), read: (t) => ((w.reading = true), w.reads.push(t)), record: () => ({ add: (d) => w.calls.push(["ton", d]), cancel: () => w.calls.push(["weg"]), finish: async () => (w.finish ? w.finish() : w.heard) }) },
  });
  const last = () => w.sent.findLast((f) => f.y === "d");
  const press = async (name, word) => {
    const page = last(), n = page.a.findIndex((b) => b.n.startsWith(name));
    assert.ok(n >= 0, `button ${name} is missing: ${page.a.map((b) => b.n)}`);
    desk.fromBoard(`@${word ?? "act"} ${page.x} ${n}`);
    await tick();
    return page.a[n];
  };
  const open = async (key = 1) => (desk.fromBoard(`@open ${key}`), await tick(), last());
  const update = (t) => applyItems(host.store, [{ kind: "thread.updated", location: "active", thread: t }]);
  return { ...w, w, config, i18n, desk, host, last, press, open, update, names: () => last().a.map((b) => b.n), did: (name) => w.calls.filter((c) => c[0] === name) };
}

test("an allowed approval shows the command and is confirmed by holding", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const page = await s.open();
  assert.match(page.b, /Befehl:\nnpm test/);
  const button = await s.press("Freigeben");
  assert.ok(button.f & HOLD);
  assert.deepEqual(s.did("approve"), [["approve", "thr-1", "r1"]]);
  assert.equal(s.w.sent.at(-1).y, "c");
});
test("locked commands have no button to approve, declining works", async () => {
  for (const command of ["sudo ls", "git push --force", "ls \u202E x", "echo \u{1F600}", "irgendwas"]) {
    const s = setup({ threads: [asks()], projection: approval(command) });
    await s.open();
    assert.ok(!s.names().includes("Freigeben"), command);
    assert.match(s.last().b, /Gesperrt am Display/);
    await s.press("Ablehnen");
    await s.press("Andere Lösung suchen");
    assert.deepEqual(s.did("decline"), [["decline", "thr-1", "r1", "Nimm bitte einen anderen Weg."]]);
    assert.equal(s.did("approve").length, 0);
  }
});
test("a reason from Codex does not count as a command", async () => {
  const p = approval("npm test");
  p.turnItems = [{ ...p.turnItems[1], prompt: "npm test", nativeItemRef: { driver: "codex", nativeId: "x" } }];
  const s = setup({ threads: [asks()], projection: p });
  await s.open();
  assert.ok(!s.names().includes("Freigeben"));
});
test("a request and a run with different commands are locked", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test", { prompt: "ls" }) });
  await s.open();
  assert.ok(!s.names().includes("Freigeben"));
});
test("checked again before approving: a changed command or a settled request does not get through", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  await s.open();
  s.w.projection = approval("npm run build");
  await s.press("Freigeben");
  assert.equal(s.did("approve").length, 0);
  const z = setup({ threads: [asks()], projection: approval("npm test") });
  await z.open();
  z.update(thread());
  await z.press("Freigeben");
  assert.equal(z.did("approve").length, 0);
  assert.match(z.w.sent.findLast((f) => f.y === "m").b, /geändert/);
});
test("wrong, old and repeated page numbers do nothing", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const page = await s.open();
  for (const line of [`@act ${page.x + 1} 0`, `@act ${page.x} 9`, `@act ${page.x}`, `@act ${page.x} 0 `, `@rec ${page.x} 0`, "@act", `@ACT ${page.x} 0`, `@act ${page.x} -1`]) s.desk.fromBoard(line);
  await tick();
  assert.equal(s.did("approve").length, 0);
  s.desk.fromBoard(`@act ${page.x} 0`);
  s.desk.fromBoard(`@act ${page.x} 0`);
  await tick();
  assert.equal(s.did("approve").length, 1);
});
test("nothing works while locked, and after locking the old page no longer counts", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const page = await s.open();
  s.w.open = false;
  s.desk.lock();
  const before = s.w.sent.length;
  for (const line of ["@open 1", "@menu", `@act ${page.x} 0`]) s.desk.fromBoard(line);
  await tick();
  assert.equal(s.w.sent.length, before);
  s.w.open = true;
  s.desk.fromBoard(`@act ${page.x} 0`);
  await tick();
  assert.equal(s.did("approve").length, 0);
});
test("if the display locks during the check, nothing is approved", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const page = await s.open();
  s.host.actions.projection = async () => ((s.w.open = false), s.w.projection);
  s.desk.fromBoard(`@act ${page.x} 0`);
  await tick();
  assert.equal(s.did("approve").length, 0);
});
test("questions: choose, check, send", async () => {
  const questions = [
    { id: "q1", header: "Farbe", question: "Welche Farbe?", options: [{ label: "Rot", description: "warm" }, { label: "Blau", description: "kalt", value: "blue" }] },
    { id: "q2", header: "Teile", question: "Welche Teile?", multiSelect: true, options: [{ label: "A", description: "A" }, { label: "B", description: "B" }] },
  ];
  const s = setup({ threads: [asks("user_input")], projection: { turnItems: [{ type: "user_input_request", ordinal: 1, requestId: "r1", questions }], runtimeRequests: [{ id: "r1", status: "pending" }] } });
  await s.open();
  await s.press("2. Blau");
  await s.press("1. A");
  await s.press("2. B");
  await s.press("Weiter damit");
  assert.match(s.last().b, /-> Blau[\s\S]*-> A, B/);
  assert.equal(s.did("answer").length, 0);
  assert.ok((await s.press("Abschicken")).f & HOLD);
  assert.deepEqual(s.did("answer"), [["answer", "thr-1", "r1", { q1: "blue", q2: ["A", "B"] }]]);
});
test("stopping hits only the run that is shown", async () => {
  const running = thread({ status: "running", activeRunId: "run-1", activityRunStartedAt: "2026-12-22T11:00:00Z" });
  const s = setup({ threads: [running] });
  await s.open();
  assert.ok((await s.press("Stoppen")).f & HOLD);
  assert.deepEqual(s.did("stop"), [["stop", "thr-1", "run-1"]]);
  await s.open();
  s.update({ ...running, activeRunId: "run-2" });
  await s.press("Stoppen");
  assert.equal(s.did("stop").length, 1);
});
test("a spoken task is shown first and sent after that", async () => {
  const s = setup();
  await s.open();
  const button = await s.press("Sprechen", "rec");
  assert.ok(button.f & MIC);
  s.desk.fromBoard("#QUJD");
  s.desk.fromBoard("@end");
  await tick();
  assert.equal(s.last().b, "gesprochen");
  assert.equal(s.did("send").length, 0);
  await s.press("Abschicken");
  assert.deepEqual(s.did("send"), [["send", "thr-1", "gesprochen", false]]);
  assert.deepEqual(s.did("ton"), [["ton", "QUJD"]]);
});
test("silence, cancelling and locking throw the recording away", async () => {
  const s = setup();
  await s.open();
  s.w.heard = "";
  await s.press("Sprechen", "rec");
  s.desk.fromBoard("@end");
  await tick();
  assert.match(s.w.sent.findLast((f) => f.y === "m").b, /nichts verstanden/);
  assert.ok(s.names().includes("Sprechen"));
  await s.press("Sprechen", "rec");
  s.desk.fromBoard("@drop");
  assert.equal(s.did("weg").length, 1);
  await s.press("Sprechen", "rec");
  s.desk.lock();
  s.desk.fromBoard("#QUJD");
  s.desk.fromBoard("@end");
  await tick();
  assert.equal(s.did("ton").length, 0);
  assert.equal(s.did("send").length, 0);
});
test("a quick message shows its full text, for working agents it goes into the queue", async () => {
  const s = setup({ threads: [thread({ status: "running", activeRunId: "run-1" })] });
  await s.open();
  await s.press("Kurzauftrag");
  await s.press("Weiter");
  assert.equal(s.last().b, "Bitte weiter, aber anders.");
  await s.press("Abschicken");
  assert.deepEqual(s.did("send"), [["send", "thr-1", "Bitte weiter, aber anders.", true]]);
});
test("after a limit: continue now or later", async () => {
  const limit = (usageLimitResetAt) => thread({ status: "failed", lastErrorClass: "usage_limit", usageLimitResetAt });
  const a = setup({ threads: [limit("2026-12-22T11:30:00Z")] });
  await a.open();
  await a.press("Weitermachen");
  assert.deepEqual(a.did("resume"), [["resume", "thr-1", "run-1"]]);
  const b = setup({ threads: [limit("2026-12-22T14:30:00Z")] });
  await b.open();
  await b.press("Um ");
  assert.deepEqual(b.did("resumeLater"), [["resumeLater", "thr-1", "run-1", "2026-12-22T14:30:00Z"]]);
});
test("a new task takes project and model, but never the rights of the last thread", async () => {
  const s = setup({ threads: [thread({ runtimeMode: "full-access" })] });
  s.desk.fromBoard("@menu");
  await s.press("Neue Aufgabe");
  assert.doesNotMatch(s.last().b, /Rechte/);
  assert.match(s.last().b, /ohne zu fragen/);
  await s.press("Projekt");
  await s.press("Sprechen", "rec");
  s.desk.fromBoard("@end");
  await tick();
  await s.press("Loslegen");
  assert.deepEqual(s.did("launch")[0][1], { projectId: "p1", title: "gesprochen", text: "gesprochen", modelSelection: { instanceId: "claudeAgent", model: "m" }, runtimeMode: "approval-required" });
});
test("a second opinion starts the other provider, which has to ask", async () => {
  const s = setup({ threads: [thread(), thread({ id: "thr-2", providerInstanceId: "codex", modelSelection: { instanceId: "codex", model: "g" } })] });
  await s.open(1);
  await s.press("Zweite Meinung");
  await s.press("Codex fragen");
  const [, launch] = s.did("launch")[0];
  assert.equal(launch.modelSelection.model, "g");
  assert.equal(launch.runtimeMode, "approval-required");
});
test("stop all stops only runs from the preview", async () => {
  const run = (id) => thread({ id, status: "running", activeRunId: `run-${id}` });
  const s = setup({ threads: [run("a"), run("b"), thread({ id: "c" })] });
  s.desk.fromBoard("@menu");
  await s.press("Alle stoppen");
  s.update(run("neu"));
  s.update({ ...run("b"), activeRunId: "anderer" });
  await s.press("Ja, alle 2 stoppen");
  assert.deepEqual(s.did("stop"), [["stop", "a", "run-a"]]);
});
test("decisions come one after the other, Later skips one", async () => {
  const s = setup({ threads: [asks(), { ...asks(), id: "thr-2", title: "Zweiter", pendingRuntimeRequest: { id: "r2", kind: "command", createdAt: "2026-12-22T11:50:00Z" } }], projection: approval("npm test") });
  s.w.projection.turnItems.push({ ...s.w.projection.turnItems[1], requestId: "r2" });
  s.w.projection.runtimeRequests.push({ ...s.w.projection.runtimeRequests[0], id: "r2" });
  s.desk.fromBoard("@menu");
  await s.press("Entscheidungen");
  assert.match(s.last().b, /Zweiter/);
  await s.press("Später");
  assert.match(s.last().b, /Titel/);
  await s.press("Später");
  assert.equal(s.w.sent.at(-1).y, "c");
});
test("all pages of the menu open", async () => {
  for (const name of ["Entscheidungen", "Neue Aufgabe", "Seit du weg warst", "Ich habe kurz Zeit", "Feierabend", "Rechner", "Alle stoppen"]) {
    const s = setup();
    s.desk.fromBoard("@menu");
    const before = s.last().x;
    await s.press(name);
    assert.notEqual(s.last().x, before, name);
    await s.press("Zurück");
    assert.equal(s.last().p, "Was machen wir?");
  }
});
test("when the request is settled on the Mac, the page is drawn again", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const old = (await s.open()).x;
  s.desk.changed();
  await tick();
  assert.equal(s.last().x, old);
  s.update(thread());
  s.desk.changed();
  await tick();
  assert.ok(!s.names().includes("Freigeben"));
});
test("refused actions are reported, and a disconnected computer gets nothing", async () => {
  const s = setup();
  await s.open();
  await s.press("Kurzauftrag");
  await s.press("Weiter");
  s.host.ready = false;
  await s.press("Abschicken");
  assert.equal(s.did("send").length, 0);
  s.host.ready = true;
  s.w.fail = true;
  await s.open();
  await s.press("Kurzauftrag");
  await s.press("Weiter");
  await s.press("Abschicken");
  assert.match(s.w.sent.findLast((f) => f.y === "m").b, /nicht angenommen/);
});
test("pages always fit into the buffer of the board and are flat", async () => {
  const line = pageLine({ v: 5, y: "d", x: 1, p: "ü".repeat(40), c: "ü".repeat(80), b: '"\\ü\n'.repeat(3000), a: Array.from({ length: 8 }, () => ({ n: "ü".repeat(26), f: 7 })) });
  assert.ok(Buffer.byteLength(line) <= 8000);
  assert.equal(line.indexOf("\n"), line.length - 1);
});
test("secrets in answers do not reach the display", async () => {
  const s = setup({ projection: { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Fertig. password = hunter22 und mehr", updatedAt: "2026-12-22T11:00:00Z" }], runtimeRequests: [] } });
  const page = await s.open();
  assert.match(page.b, /\[verborgen\]/);
  assert.doesNotMatch(JSON.stringify(s.w.sent), /hunter22|thr-1|\/w\/projekt/);
});
test("only an open display counts, even without a report of the lock", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const page = await s.open();
  s.w.open = false;
  s.desk.fromBoard(`@act ${page.x} ${s.names().indexOf("Am Mac öffnen")}`);
  await tick();
  assert.equal(s.w.calls.length, 0);
});
test("the microphone button and a normal button cannot be swapped", async () => {
  const s = setup();
  const page = await s.open();
  assert.doesNotThrow(() => s.desk.fromBoard(`@act ${page.x} ${s.names().indexOf("Sprechen")}`));
  s.desk.fromBoard(`@rec ${page.x} ${s.names().indexOf("Kurzauftrag")}`);
  s.desk.fromBoard("#QUJD");
  await tick();
  assert.equal(s.w.calls.length, 0);
  assert.equal(s.last().x, page.x);
});
test("a request that is already answered cannot be approved", async () => {
  const p = approval("npm test");
  p.runtimeRequests[0].status = "resolved";
  const s = setup({ threads: [asks()], projection: p });
  await s.open();
  assert.ok(!s.names().includes("Freigeben"));
});
test("a list of files that does not fit on the page in full is locked", async () => {
  const p = approval("x");
  p.turnItems = [{ ...p.turnItems[1], requestKind: "file-change", prompt: undefined },
    ...Array.from({ length: 80 }, (_, i) => ({ type: "file_change", ordinal: 10 + i, fileName: `src/komponenten/unterordner/langer-name-${i}.ts`, nativeItemRef: p.turnItems[1].nativeItemRef }))];
  const s = setup({ threads: [asks("file-change")], projection: p });
  await s.open();
  assert.ok(!s.names().includes("Freigeben"));
  p.turnItems.length = 3;
  await s.open();
  assert.ok(s.names().includes("Freigeben"));
});
test("a broken answer from T3 does not end the bridge", async () => {
  const s = setup({ threads: [asks()], projection: {} });
  s.desk.fromBoard("@open 1");
  await tick();
  assert.match(s.w.sent.findLast((f) => f.y === "m").b, /nicht anzeigen/);
});
test("reading aloud can be stopped on the answer and on the page for the evening", async () => {
  const s = setup({ projection: { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Lange Antwort" }], runtimeRequests: [] } });
  await s.open();
  const evening = async () => (s.desk.fromBoard("@menu"), await s.press("Feierabend"));
  for (const go of [async () => {}, evening]) {
    await go();
    assert.ok(!s.names().includes("Vorlesen stoppen"));
    await s.press("Vorlesen");
    assert.ok(s.w.reading);
    await s.press("Vorlesen stoppen");
    assert.ok(!s.w.reading);
    assert.ok(s.names().includes("Vorlesen"));
  }
  assert.equal(s.w.reads.length, 2);
});

// Switches from the settings. "late" tests flip a switch while the page is open: the button is still there, the action must not happen.
const running = () => thread({ status: "running", activeRunId: "run-1", activityRunStartedAt: "2026-12-22T11:00:00Z" });
const limited = (usageLimitResetAt) => thread({ status: "failed", lastErrorClass: "usage_limit", usageLimitResetAt });
const question = { turnItems: [{ type: "user_input_request", ordinal: 1, requestId: "r1", questions: [{ id: "q1", question: "Welche Farbe?", options: [{ label: "Rot" }, { label: "Blau" }] }] }], runtimeRequests: [{ id: "r1", status: "pending" }] };
const lastNote = (s) => s.w.sent.findLast((f) => f.y === "m")?.b;
const microphones = (s) => s.last().a.filter((b) => b.f & MIC).length;

test("a desk without settings does not start", () => {
  const parts = { i18n: createI18n("de"), hosts: [], keys: createKeys(), send() {}, isOpen: () => true, voice: {} };
  for (const config of [undefined, null, {}, { features: {} }, { approvals: {} }]) assert.throws(() => createDesk({ ...parts, config }), /config/);
});
test("approve off: locked with its own reason, declining still works", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test"), features: { approve: false } });
  const page = await s.open();
  assert.ok(!s.names().includes("Freigeben"));
  assert.match(page.c, /Bitte am Rechner bestätigen/);
  assert.match(page.b, /In den Einstellungen abgeschaltet/);
  assert.doesNotMatch(page.b, /Gesperrt am Display/);
  assert.match(page.b, /npm test/);
  await s.press("Ablehnen");
  await s.press("Ablehnung bestätigen");
  assert.equal(s.did("decline").length, 1);
  assert.equal(s.did("approve").length, 0);
});
test("a kind that is off locks only its commands and is named", async () => {
  for (const [command, ok] of [["git push", false], ["npm test && git push", false], ["git status", true]]) {
    const s = setup({ threads: [asks()], projection: approval(command), approvals: { push: false } });
    await s.open();
    assert.equal(s.names().includes("Freigeben"), ok, command);
    if (!ok) assert.match(s.last().b, /Einstellungen abgeschaltet: Git-Push/);
  }
  const locked = setup({ threads: [asks()], projection: approval("sudo ls"), features: { approve: false }, approvals: { read: false } });
  assert.match((await locked.open()).b, /Gesperrt am Display: sudo/);
});
test("late: approving checks the feature and the kinds again", async () => {
  for (const flip of [(c) => (c.features.approve = false), (c) => (c.approvals.run = false), (c) => delete c.features.approve]) {
    const s = setup({ threads: [asks()], projection: approval("npm test") });
    await s.open();
    flip(s.config);
    await s.press("Freigeben");
    assert.equal(s.did("approve").length, 0);
    assert.match(lastNote(s), /abgeschaltet/);
  }
});
test("late: a switch that goes off while T3 answers still counts", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  await s.open();
  s.host.actions.projection = async () => ((s.config.features.approve = false), s.w.projection);
  await s.press("Freigeben");
  assert.equal(s.did("approve").length, 0);
});
test("answer off: the question is shown without choices", async () => {
  const s = setup({ threads: [asks("user_input")], projection: question, features: { answer: false } });
  const page = await s.open();
  assert.match(page.b, /Welche Farbe/);
  assert.match(page.b, /abgeschaltet/);
  assert.equal(microphones(s), 0);
  assert.ok(!s.names().some((n) => /^\d\./.test(n)));
  const late = setup({ threads: [asks("user_input")], projection: question });
  await late.open();
  await late.press("1. Rot");
  late.config.features.answer = false;
  await late.press("Abschicken");
  assert.equal(late.did("answer").length, 0);
  assert.match(lastNote(late), /abgeschaltet/);
});
test("stop off: neither one nor all", async () => {
  const s = setup({ threads: [running()], features: { stop: false } });
  await s.open();
  assert.ok(!s.names().includes("Stoppen"));
  s.desk.fromBoard("@menu");
  assert.ok(!s.names().includes("Alle stoppen"));
  const one = setup({ threads: [running()] });
  await one.open();
  one.config.features.stop = false;
  await one.press("Stoppen");
  const all = setup({ threads: [running()] });
  all.desk.fromBoard("@menu");
  await all.press("Alle stoppen");
  all.config.features.stop = false;
  await all.press("Ja, stoppen");
  for (const w of [one, all]) {
    assert.equal(w.did("stop").length, 0);
    assert.match(lastNote(w), /abgeschaltet/);
  }
});
test("send off: no talking, no presets, no going on after a limit", async () => {
  for (const t of [thread(), running(), limited("2026-12-22T11:30:00Z"), limited("2026-12-22T14:30:00Z")]) {
    const s = setup({ threads: [t], features: { send: false } });
    await s.open();
    assert.ok(!s.names().some((n) => /^(Sprechen|Kurzauftrag|Weitermachen|Um )/.test(n)), String(s.names()));
  }
  for (const [t, ...path] of [[thread(), "Kurzauftrag", "Weiter", "Abschicken"], [limited("2026-12-22T11:30:00Z"), "Weitermachen"], [limited("2026-12-22T14:30:00Z"), "Um "]]) {
    const s = setup({ threads: [t] });
    await s.open();
    for (const name of path.slice(0, -1)) await s.press(name);
    s.config.features.send = false;
    await s.press(path.at(-1));
    assert.equal(s.w.calls.length, 0, String(path));
    assert.match(lastNote(s), /abgeschaltet/);
  }
});
test("newTask off: no new task and no second opinion", async () => {
  const threads = [thread(), thread({ id: "thr-2", providerInstanceId: "codex", modelSelection: { instanceId: "codex", model: "g" } })];
  const s = setup({ threads, features: { newTask: false } });
  await s.open();
  assert.ok(!s.names().includes("Zweite Meinung"));
  s.desk.fromBoard("@menu");
  assert.ok(!s.names().includes("Neue Aufgabe"));
  const opinion = setup({ threads });
  await opinion.open();
  await opinion.press("Zweite Meinung");
  opinion.config.features.newTask = false;
  await opinion.press("Codex fragen");
  const task = setup({ threads });
  task.desk.fromBoard("@menu");
  await task.press("Neue Aufgabe");
  await task.press("Projekt");
  await task.press("Sprechen", "rec");
  task.desk.fromBoard("@end");
  await tick();
  task.config.features.newTask = false;
  await task.press("Loslegen");
  for (const w of [opinion, task]) {
    assert.equal(w.did("launch").length, 0);
    assert.match(lastNote(w), /abgeschaltet/);
  }
});
test("no voice input: no microphone button anywhere, reading aloud depends on the switch only", async () => {
  for (const [options, reads] of [[{ features: { voice: false } }, false], [{ available: false }, true], [{ available: null }, true]]) {
    const s = setup(options);
    await s.open();
    assert.equal(microphones(s), 0);
    assert.ok(s.names().includes("Kurzauftrag"));
    assert.equal(s.names().includes("Vorlesen"), reads);
    s.desk.fromBoard("@menu");
    assert.ok(!s.names().includes("Neue Aufgabe"), "a new task can only be spoken");
    await s.press("Feierabend");
    assert.equal(s.names().includes("Vorlesen"), reads);
    const a = setup({ ...options, threads: [asks()], projection: approval("npm test") });
    await a.open();
    await a.press("Ablehnen");
    assert.equal(microphones(a), 0);
    const q = setup({ ...options, threads: [asks("user_input")], projection: question });
    await q.open();
    assert.equal(microphones(q), 0);
    assert.ok(q.names().includes("1. Rot"));
  }
});
test("late: recording lines from the board are ignored once voice is off", async () => {
  const s = setup();
  const page = await s.open(), talk = s.names().indexOf("Sprechen");
  s.config.features.voice = false;
  for (const line of [`@rec ${page.x} ${talk}`, "#QUJD", "@end"]) s.desk.fromBoard(line);
  await tick();
  assert.equal(s.w.calls.length, 0);
  const mid = setup();
  await mid.open();
  await mid.press("Sprechen", "rec");
  mid.config.features.voice = false;
  for (const line of ["#QUJD", "@end"]) mid.desk.fromBoard(line);
  await tick();
  assert.equal(mid.did("ton").length, 0);
  assert.equal(mid.did("weg").length, 1);
  assert.notEqual(mid.last().b, "gesprochen");
  const read = setup({ projection: { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Antwort" }], runtimeRequests: [] } });
  await read.open();
  read.config.features.voice = false;
  await read.press("Vorlesen");
  assert.equal(read.w.reads.length, 0);
});
test("send off: a refusal keeps the fixed reasons, free text needs the switch", async () => {
  const start = async (features) => {
    const s = setup({ threads: [asks()], projection: approval("npm test"), features });
    await s.open();
    await s.press("Ablehnen");
    return s;
  };
  const s = await start({ send: false });
  assert.equal(microphones(s), 0);
  await s.press("Bitte begründen");
  assert.equal(s.did("decline")[0][3], "Erkläre mir erst, warum das nötig ist.");
  const plain = await start({ send: false });
  await plain.press("Ablehnung bestätigen");
  assert.equal(plain.did("decline").length, 1);
  for (const [send, calls] of [[false, []], [true, [["decline", "thr-1", "r1", "gesprochen"]]]]) {
    const late = await start({});
    await late.press("Ich sage dir, warum", "rec");
    late.desk.fromBoard("@end");
    await tick();
    late.config.features.send = send;
    await late.press("Als Grund schicken");
    assert.deepEqual(late.did("decline"), calls);
    if (!send) assert.match(lastNote(late), /abgeschaltet/);
  }
});
test("late: voice that goes off during transcription throws the text away", async () => {
  const s = setup();
  await s.open();
  let heard;
  s.w.finish = () => new Promise((resolve) => (heard = resolve));
  await s.press("Sprechen", "rec");
  s.desk.fromBoard("@end");
  await tick();
  s.config.features.voice = false;
  heard("zu spaet");
  await tick();
  assert.doesNotMatch(JSON.stringify(s.w.sent), /zu spaet/);
  assert.match(lastNote(s), /abgeschaltet/);
  assert.equal(s.w.sent.at(-1).y, "c");
});
test("stop all: a switch that goes off on the way is named, a real failure still counts as one", async () => {
  const run = (id) => ({ ...running(), id });
  for (const [fail, expected] of [[false, /abgeschaltet/], [true, /T3 hat das nicht angenommen/]]) {
    const s = setup({ threads: [run("a"), run("b")] });
    s.desk.fromBoard("@menu");
    await s.press("Alle stoppen");
    const { stop } = s.host.actions;
    s.host.actions.stop = (...args) => ((s.config.features.stop = false), (s.w.fail = fail), stop(...args));
    await s.press("Ja, alle 2 stoppen");
    assert.equal(s.did("stop").length, 1);
    assert.match(lastNote(s), expected);
  }
});

// Presses every number on every page it can reach and returns what arrived at T3. Each path starts with a new desk.
async function walk(options, look = () => {}) {
  const settle = () => new Promise(setImmediate);
  const reached = new Set(), pages = new Set(), paths = [["@open 1"], ["@menu"]];
  while (paths.length) {
    const path = paths.shift(), s = setup(options);
    for (const step of path) {
      if (step[0] === "@") s.desk.fromBoard(step);
      else {
        s.desk.fromBoard(`@${step[0] === "r" ? "rec" : "act"} ${s.last().x} ${step.slice(1)}`);
        if (step[0] === "r") for (const line of ["#QUJD", "@end"]) s.desk.fromBoard(line);
      }
      await settle();
    }
    for (const [name, , , reason] of s.w.calls) reached.add(name === "decline" && reason === "gesprochen" ? "spoken reason" : name);
    if (s.w.reads.length) reached.add("read");
    const page = s.last(), id = JSON.stringify([page.p, page.c, page.b, page.a]);
    if (pages.has(id) || s.w.sent.at(-1).y === "c") continue;
    pages.add(id);
    look(page, s);
    assert.ok(pages.size < 300, "too many pages");
    for (let n = 0; n < 10; n++) paths.push([...path, `a${n}`], [...path, `r${n}`]);
  }
  return { reached: [...reached].sort(), pages: pages.size };
}
test("every number on every reachable page: with all switches off only a refusal gets through", async () => {
  const features = { approve: false, answer: false, stop: false, send: false, newTask: false, voice: false };
  const other = thread({ id: "thr-2", providerInstanceId: "codex", modelSelection: { instanceId: "codex", model: "g" } });
  const answer = { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Antwort" }], runtimeRequests: [] };
  const all = new Set();
  for (const [t, projection, off] of [[asks(), approval("npm test"), ["decline", "open"]], [asks("user_input"), question, ["open"]], [running(), answer, ["open"]], [thread(), answer, ["open"]], [limited("2026-12-22T11:30:00Z"), answer, ["open"]], [limited("2026-12-22T14:30:00Z"), answer, ["open"]]]) {
    const threads = [t, other];
    const open = await walk({ threads, projection }), closed = await walk({ threads, projection, features });
    for (const name of open.reached) all.add(name);
    assert.deepEqual(closed.reached, off);
    assert.ok(closed.pages > 5 && open.pages > closed.pages, `${open.pages} ${closed.pages}`);
  }
  const noSend = await walk({ threads: [asks(), other], projection: approval("npm test"), features: { send: false } });
  assert.deepEqual(noSend.reached.filter((name) => ["spoken reason", "send"].includes(name)), []);
  // The same walk with everything on finds every action, so it does look everywhere.
  assert.deepEqual([...all].sort(), ["answer", "approve", "decline", "launch", "open", "read", "resume", "resumeLater", "send", "spoken reason", "stop", "ton"]);
});
test("an unconfirmed computer stands on the computers page with what to do, and not as disconnected", async () => {
  const s = setup({ unconfirmed: () => ["studio-pc"] });
  s.desk.fromBoard("@menu");
  assert.doesNotMatch(s.last().b, /studio-pc/);
  await s.press("Rechner");
  assert.match(s.last().b, /^studio-pc: am Mac bestätigen$/m);
  assert.match(s.last().b, /^Mac: verbunden/m);
});

// Every page in every language, with titles and answers that stay out of the way.
const STATES = [[asks(), approval("npm test")], [asks(), approval("sudo ls")], [asks("user_input"), question], [running(), undefined], [thread(), undefined], [limited("2026-12-22T11:30:00Z"), undefined], [limited("2026-12-22T14:30:00Z"), undefined]];
test("every reachable page speaks only its own language and fits the display", async () => {
  const GERMAN = /[äöüß]|\b(nicht|der|die|das|und|ist|wird|ein|kein|Zurück|Agenten|Rechner|Befehl|seit|Uhr|warten|arbeiten)\b/;
  for (const [language, foreign] of [["en-US", GERMAN], ["en-GB", GERMAN], ["de", /\b(the|this|and|is|not|back|computer|agent|waiting|working|since)\b/],
    ["it", /[¿¡ñß]|\b(the|this|and|is|not|back|waiting|working|nicht|und|wird|Rechner|el|los|pantalla|equipo|esperan)\b/], ["es", /[àèìòùß]|\b(the|this|and|is|not|back|waiting|working|nicht|und|wird|Rechner|il|gli|sul|che|aspettano)\b/]]) {
    let seen = 0;
    for (const [t, projection = { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Lorem" }], runtimeRequests: [] }] of STATES) {
      const own = t.pendingRuntimeRequest?.kind === "user_input" ? { ...projection, turnItems: projection.turnItems.map((i) => ({ ...i, questions: [{ id: "q1", question: "Lorem?", options: [{ label: "Ipsum" }] }] })) } : projection;
      await walk({ threads: [t, thread({ id: "thr-2", providerInstanceId: "codex", modelSelection: { instanceId: "codex", model: "g" } })], projection: own, language, presets: null, unconfirmed: () => ["studio-pc"] }, (page, s) => {
        seen++;
        const texts = [page.p, page.c, page.b, ...page.a.map((b) => b.n), ...s.w.sent.filter((f) => f.y === "m").map((f) => f.b)].map((text) => text.replaceAll("gesprochen", ""));
        for (const text of texts) {
          assert.doesNotMatch(text, foreign, language);
          assert.doesNotMatch(text, /\{\w+\}|undefined|\bnull\b|NaN|\b(rules|limits|kinds|button|page)\.[a-z_]+/, language);
        }
        for (const b of page.a) assert.ok(!b.n.endsWith("..."), `${language}: ${b.n}`);
      });
    }
    assert.ok(seen > 100, String(seen));
  }
});
test("fixed reasons, presets and the second opinion go out in the chosen language", async () => {
  for (const [language, reason, preset, opinion] of [["en-US", "Please find another way.", "Please continue.", /^Another agent worked on "Titel"[^]*\n\nLorem\n\n/], ["de", "Nimm bitte einen anderen Weg.", "Mach bitte weiter.", /^Ein anderer Agent hat in diesem Projekt an "Titel" gearbeitet/]]) {
    const no = setup({ threads: [asks()], projection: approval("npm test"), language, features: { send: false } });
    await no.open();
    await no.press(no.i18n.t("button.decline"));
    await no.press(no.i18n.t("reasons.other_way.name"));
    assert.equal(no.did("decline")[0][3], reason);
    const s = setup({ threads: [thread(), thread({ id: "thr-2", providerInstanceId: "codex", modelSelection: { instanceId: "codex", model: "g" } })], language, presets: null, projection: { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Lorem" }], runtimeRequests: [] } });
    await s.open();
    await s.press(s.i18n.t("button.preset"));
    assert.equal(s.last().a.length, 8);
    await s.press(s.i18n.t("presets.1.name"));
    assert.equal(s.last().b, preset);
    await s.press(s.i18n.t("button.send"));
    assert.equal(s.did("send")[0][2], preset);
    await s.open();
    await s.press(s.i18n.t("button.opinion"));
    const ask = s.last().a.find((b) => b.n.includes("Codex")).n;
    await s.press(ask);
    assert.match(s.did("launch")[0][1].text, opinion);
  }
});
test("words of a fixed reason that were spoken still count as spoken", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  s.w.heard = "Nimm bitte einen anderen Weg.";
  await s.open();
  await s.press("Ablehnen");
  await s.press("Ich sage dir, warum", "rec");
  s.desk.fromBoard("@end");
  await tick();
  s.config.features.send = false;
  await s.press("Als Grund schicken");
  assert.equal(s.did("decline").length, 0);
});
test("the last steps say how long ago they were, a waiting request how long it waits", async () => {
  for (const [language, steps, waits] of [["en-US", "Last steps, 1 h ago", "Needs your approval, for 5 min"], ["de", "Letzte Schritte, seit 1 h", "Möchte dein Ja, seit 5 min"]]) {
    const ended = setup({ threads: [thread()], language });
    await ended.open();
    await ended.press(ended.i18n.t("button.last_steps"));
    assert.equal(ended.last().c, steps);
    assert.equal((await setup({ threads: [asks()], projection: approval("npm test"), language }).open()).c, waits);
  }
});
test("the next page speaks a new language, and an open approval still checks the same command", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  await s.open();
  s.i18n.set("en-US");
  await s.press("Freigeben");
  assert.deepEqual(s.did("approve"), [["approve", "thr-1", "r1"]]);
  s.desk.fromBoard("@menu");
  assert.equal(s.last().p, "What shall we do?");
});
test("a command is shown exactly as it is, whatever it looks like", async () => {
  const command = "echo '{reason} {text} $&' && npm test";
  for (const language of ["de", "en-US"]) {
    const s = setup({ threads: [asks()], projection: approval(command), language });
    assert.ok((await s.open()).b.includes(`\n${command}\n`));
  }
});

test("@lang saves, and the next list names the language", async () => {
  const s = setup();
  s.desk.fromBoard("@lang it");
  await tick();
  assert.deepEqual([s.w.saved, s.config.language, s.i18n.language, s.w.lists.map((l) => l.z)], [["it"], "it", "it", ["it"]]);
  s.desk.fromBoard("@lang en-GB");
  await tick();
  assert.deepEqual([s.w.saved, s.w.lists.at(-1).z, s.w.lists.at(-1).a[0].l], [["it", "en-GB"], "en-GB", "nailed it"]);
});
test("an unknown language, a locked display and switched off control change nothing", async () => {
  const off = { approve: false, answer: false, stop: false, send: false, newTask: false };
  for (const [options, line, open] of [[{}, "@lang fr"], [{}, "@lang "], [{}, "@lang de "], [{}, "@lang ../de"], [{}, "@lang EN-US"], [{}, "@lang de"], [{}, "@lang en-US", false], [{ features: off }, "@lang en-US"]]) {
    const s = setup(options);
    s.w.open = open ?? true;
    s.desk.fromBoard(line);
    await tick();
    assert.deepEqual([s.w.saved, s.w.lists, s.i18n.language, s.config.language], [[], [], "de", "de"], line);
    assert.equal(s.w.sent.length, options.features ? 1 : 0); // only the note that it is off
  }
});
test("a language that cannot be saved is not used, and the desk goes on", async () => {
  const s = setup();
  await s.open();
  s.w.unsaved = true;
  const before = s.last();
  s.desk.fromBoard("@lang en-US");
  await tick();
  assert.deepEqual([s.i18n.language, s.config.language, s.w.lists, s.w.said, s.last()], ["de", "de", [], ["no room"], before]);
  assert.match(s.w.sent.at(-1).b, /nicht speichern/);
  await s.press("Letzte Schritte");
  assert.match(s.last().c, /Letzte Schritte/);
});
test("an open approval is drawn again for the same request, and only its new number counts", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  const old = await s.open();
  let loads = 0;
  s.host.actions.projection = async () => (loads++, s.w.projection);
  s.desk.fromBoard("@lang en-US");
  await tick();
  const page = s.last();
  assert.deepEqual([loads, page.a[0].n, page.b.split("\n").slice(0, 2)], [0, "Approve", ["Command:", "npm test"]]);
  s.desk.fromBoard(`@act ${old.x} 0`);
  await tick();
  assert.equal(s.did("approve").length, 0);
  // Meanwhile another request is waiting. The page still means the first one, so nothing is approved.
  const other = asks();
  s.update({ ...other, pendingRuntimeRequest: { ...other.pendingRuntimeRequest, id: "r9" } });
  s.desk.fromBoard("@lang de");
  await tick();
  assert.match(s.last().b, /npm test/);
  await s.press("Freigeben");
  assert.equal(s.did("approve").length, 0);
  const z = setup({ threads: [asks()], projection: approval("npm test") });
  await z.open();
  z.desk.fromBoard("@lang en-US");
  await tick();
  await z.press("Approve");
  assert.deepEqual(z.did("approve"), [["approve", "thr-1", "r1"]]);
});
test("words that were spoken or chosen stay as they are when the language changes", async () => {
  const s = setup({ threads: [asks("user_input")], projection: question });
  await s.open();
  await s.press("1. Rot");
  s.desk.fromBoard("@lang en-US");
  await tick();
  assert.match(s.last().b, /Welche Farbe\?\n-> Rot/);
  await s.press("Send");
  assert.deepEqual(s.did("answer")[0].slice(1), ["thr-1", "r1", { q1: "Rot" }]);
  const z = setup();
  await z.open();
  await z.press("Sprechen", "rec");
  const { x } = z.last();
  z.desk.fromBoard("@lang en-US"); // the recording goes on
  await tick();
  assert.equal(z.last().x, x);
  assert.equal(z.did("weg").length, 0);
  z.desk.fromBoard("@end");
  await tick();
  assert.deepEqual([z.last().b, z.last().a[0].n], ["gesprochen", "Send"]);
});
test("every page can be drawn again in another language", async () => {
  const GERMAN = /[äöüß]|\b(nicht|der|die|das|und|ist|wird|ein|kein|Zurück|Agenten|Rechner|Befehl|seit|Uhr|warten|arbeiten)\b/;
  let seen = 0;
  for (const [t, projection = { turnItems: [{ type: "assistant_message", ordinal: 1, text: "Lorem" }], runtimeRequests: [] }] of STATES) {
    const own = t.pendingRuntimeRequest?.kind === "user_input" ? { ...projection, turnItems: projection.turnItems.map((i) => ({ ...i, questions: [{ id: "q1", question: "Lorem?", options: [{ label: "Ipsum" }] }] })) } : projection;
    await walk({ threads: [t, thread({ id: "thr-2", providerInstanceId: "codex", modelSelection: { instanceId: "codex", model: "g" } })], projection: own, presets: null }, (page, s) => {
      if (s.i18n.language !== "de" || !s.desk.page || s.desk.page.nonce !== page.x) return;
      seen++;
      s.i18n.set("en-US");
      s.desk.page.same();
      const again = s.last();
      assert.notEqual(again.x, page.x);
      assert.deepEqual(again.a.map((b) => b.f), page.a.map((b) => b.f), page.p);
      // A quick message is shown as it will be sent, so it keeps its language.
      const sent = Object.values({ ...DE }).filter((x) => typeof x === "string");
      for (const text of [again.p, again.c, sent.includes(again.b) ? "" : again.b, ...again.a.map((b) => b.n)].map((x) => x.replaceAll("gesprochen", ""))) assert.doesNotMatch(text, GERMAN);
      s.i18n.set("de");
      s.desk.page.same();
    });
  }
  assert.ok(seen > 30, String(seen));
});
test("the demo changes its texts too", () => {
  const i18n = createI18n("de"), store = createStore();
  const titles = () => (applyItems(store, demoItems(i18n.t, NOW)), JSON.parse(buildFrame([{ id: "mac", tag: "", device: "Mac", store }], { host: "Mac", now: NOW, keyOf: createKeys().keyOf, i18n })));
  const de = titles();
  i18n.set("en-US");
  const en = titles();
  assert.deepEqual([de.z, en.z, de.a.length, en.a.length], ["de", "en-US", 8, 8]);
  assert.deepEqual([de.a.some((a) => a.p === "Kundenprojekt"), en.a.some((a) => a.p === "Kundenprojekt"), en.a.some((a) => a.p === "Client project")], [true, false, true]);
});

const lastNoteLine = (s) => s.w.sent.findLast((f) => f.y === "m");
test("declining is a question of its own, and the result covers the display", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  await s.open();
  await s.press("Ablehnen");
  const page = s.last();
  assert.equal(page.w, 1);
  assert.equal(page.p, "Wirklich ablehnen?");
  assert.deepEqual(page.a.map((b) => b.n), ["Ablehnung bestätigen", "Andere Lösung suchen", "Bitte begründen", "Später", "Ich sage dir, warum", "Zurück, nichts abschicken"]);
  assert.equal(s.did("decline").length, 0);
  await s.press("Zurück");
  assert.equal(s.did("decline").length, 0);
  assert.equal(s.last().w, undefined);
  await s.press("Ablehnen");
  await s.press("Später");
  assert.match(s.did("decline")[0][3], /frag mich am Ende noch einmal/);
  assert.deepEqual([lastNoteLine(s).k, lastNoteLine(s).b, lastNoteLine(s).t], [1, "Abgelehnt", "Der Agent hat dein Nein bekommen."]);
});
test("a failed action is a big note that stays, something by the way is a small one", async () => {
  const s = setup({ threads: [asks()], projection: approval("npm test") });
  await s.open();
  s.w.fail = true;
  await s.press("Freigeben");
  assert.equal(lastNoteLine(s).k, 2);
  await s.open();
  await s.press("Am Mac öffnen");
  assert.equal(lastNoteLine(s).k, undefined);
});
test("stopping all happens only after the question", async () => {
  const s = setup({ threads: [thread({ status: "running", activeRunId: "run-1" })] });
  s.desk.fromBoard("@menu");
  await s.press("Alle stoppen");
  assert.equal(s.last().w, 1);
  assert.match(s.last().b, /Titel/);
  await s.press("Zurück");
  assert.equal(s.did("stop").length, 0);
  await s.press("Alle stoppen");
  await s.press("Ja, stoppen");
  assert.equal(s.did("stop").length, 1);
});
test("the yes to stopping all says how many, also those that do not fit on the page", async () => {
  const run = (id, extra = {}) => ({ ...running(), id, ...extra }), sub = run("sub", { lineage: { parentThreadId: "a", relationshipToParent: "subagent" } });
  for (const [language, one, all] of [["de", "Ja, stoppen", "Ja, alle 7 stoppen"], ["en-GB", "Yes, stop", "Yes, stop all 7"], ["it", "Sì, ferma", "Sì, ferma tutti e 7"], ["es", "Sí, detener", "Sí, detener los 7"]]) {
    for (const [threads, wanted] of [[[run("a")], one], [[..."abcdef"].map((id) => run(id)).concat(sub), all]]) {
      const s = setup({ language, threads });
      s.desk.fromBoard("@menu");
      await s.press(s.i18n.t("button.stop_all"));
      assert.equal(s.names()[0], wanted);
      await s.press(wanted);
      assert.equal(s.did("stop").length, threads.length);
    }
  }
});
