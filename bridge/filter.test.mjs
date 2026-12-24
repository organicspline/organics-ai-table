import test from "node:test";
import assert from "node:assert/strict";
import { createFilter } from "./filter.mjs";
import { createI18n } from "./i18n.mjs";
import { applyItems, buildFrame, createKeys, createStore } from "./state.mjs";

const i18n = createI18n("de");
const NOW = Date.parse("2026-12-22T12:00:00Z");
const host = (id, device, rows) => {
  const store = createStore();
  applyItems(store, [{ kind: "snapshot", snapshot: {
    projects: rows.map(([title], i) => ({ id: `p${i}`, title })),
    threads: rows.map(([, age, extra], i) => ({ id: `${id}${i}`, projectId: `p${i}`, title: "T", providerInstanceId: "codex", lineage: {},
      status: "idle", updatedAt: new Date(NOW - age * 60_000).toISOString(), ...extra })),
  } }]);
  return { id, tag: "", device, store };
};
const setup = (open = true) => {
  const hosts = [
    host("a", "MacBook", [["Organics-AI-Table", 1], ["Recipes", 2], ...Array.from({ length: 50 }, () => ["Viel", 3])]),
    host("b", "Heim-PC", [["Übungen", 900], ["Organics-AI-Table", 901], ["Wartet hier", 5, { pendingRuntimeRequest: { kind: "command", createdAt: new Date(NOW).toISOString() } }]]),
  ];
  const state = { open }, filter = createFilter({ hosts, isOpen: () => state.open });
  const frame = (lock = 2) => JSON.parse(buildFrame(hosts, { host: "Mac", now: NOW, lock, keyOf: createKeys().keyOf, filter, i18n }));
  const type = (text) => [...text].forEach((c) => filter.fromBoard(`@key ${c}`));
  return { hosts, filter, frame, type, state };
};
const names = (f) => f.a.map((a) => a.p);

test("a device also shows agents that do not fit on the display without the filter", () => {
  const { filter, frame } = setup();
  assert.ok(!names(frame()).includes("Übungen"));
  assert.equal(filter.fromBoard("@device 2"), true);
  const f = frame();
  assert.deepEqual(new Set(names(f)), new Set(["Übungen", "Organics-AI-Table", "Wartet hier"]));
  assert.equal(f.f.d, 2);
  assert.deepEqual(f.f.v, ["MacBook", "Heim-PC"]);
  filter.fromBoard("@device 0");
  assert.equal(frame().a.length, 36);
});

test("typing searches project names without umlauts, hyphens and capitals", () => {
  const { filter, frame, type } = setup();
  type("ubun");
  assert.deepEqual(names(frame()), ["Übungen"]);
  for (let i = 0; i < 4; i++) filter.fromBoard("@key <");
  type("csait");
  assert.deepEqual(names(frame()), ["Organics-AI-Table", "Organics-AI-Table"]);
  assert.equal(frame().f.t, "csait");
});

test("tapping a project shows exactly that one, the next key starts a new search", () => {
  const { filter, frame, type } = setup();
  const { p, q } = frame().f;
  assert.deepEqual(p.slice(0, 3), ["Wartet hier", "Organics-AI-Table", "Recipes"]);
  assert.ok(p.length <= 6);
  assert.equal(new Set(p).size, p.length);
  filter.fromBoard(`@project ${q[p.indexOf("Recipes")]}`);
  assert.deepEqual(names(frame()), ["Recipes"]);
  assert.equal(frame().f.c, "Recipes");
  type("v");
  assert.equal(frame().f.c, "");
  assert.ok(names(frame()).every((n) => n === "Viel"));
});

test("the number of those waiting stays complete", () => {
  const { filter, frame } = setup();
  filter.fromBoard("@device 1");
  assert.equal(frame().w, 1);
  assert.ok(!names(frame()).includes("Wartet hier"));
});

test("no key counts while locked and nothing goes to the board", () => {
  const { filter, frame, state } = setup();
  filter.fromBoard("@key t");
  assert.equal(frame(1).f, undefined);
  filter.reset();
  state.open = false;
  assert.equal(filter.fromBoard("@key t"), false);
  assert.equal(frame().f.t, "");
});

test("anything unknown is thrown away", () => {
  const { filter, frame } = setup();
  for (const line of ["@device 3", "@device 99", "@device -1", "@project 999", "@project 0", "@key ä", "@key ab", "@key", "@menu", "@open 1"])
    assert.equal(filter.fromBoard(line), false, line);
  assert.equal(frame().a.length, 36);
  for (let i = 0; i < 40; i++) filter.fromBoard("@key x");
  assert.equal(frame().f.t.length, 16);
  assert.equal(filter.fromBoard("@all"), true);
  assert.equal(frame().f.t, "");
});
test("threads without a project can be chosen, and the choice survives a change of language", () => {
  const { hosts, filter, frame } = setup();
  hosts[1].store.projects.delete("p0");
  filter.fromBoard("@device 2");
  const { p, q } = frame().f;
  filter.fromBoard(`@project ${q[p.indexOf("ohne Projekt")]}`);
  assert.deepEqual([names(frame()), frame().f.c], [["ohne Projekt"], "ohne Projekt"]);
  i18n.set("en-US");
  assert.deepEqual([names(frame()), frame().f.c], [["no project"], "no project"]);
  i18n.set("de");
});
