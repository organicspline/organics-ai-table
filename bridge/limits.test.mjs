import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS } from "./config.mjs";
import { KINDS, narrow } from "./limits.mjs";
import { classify } from "./rules.mjs";

const without = (...off) => ({ ...DEFAULTS.approvals, ...Object.fromEntries(off.map((kind) => [kind, false])) });
const check = (command, approvals) => narrow(classify({ kind: "command", command }, "/w/project", "/w"), approvals);

test("the kinds here are the switches in the settings", () => {
  assert.deepEqual([...KINDS].sort(), Object.keys(DEFAULTS.approvals).sort());
});
test("with everything on nothing changes", () => {
  for (const result of [{ ok: true, why: "", uses: ["git"] }, { ok: true, why: "", uses: [] }, { ok: false, why: "x", uses: [] }]) assert.equal(narrow(result, DEFAULTS.approvals), result);
});
test("push off locks git push and leaves git status", () => {
  assert.equal(check("git push", without("push")).ok, false);
  assert.equal(check("git --no-pager push", without("push")).ok, false);
  assert.equal(check("git status", without("push")).ok, true);
});
test("a command of several kinds needs all of them", () => {
  for (const kind of ["push", "run"]) assert.equal(check("npm test && git push", without(kind)).ok, false, kind);
  assert.equal(check("npm test && git push", without("git", "read", "write", "install", "deploy")).ok, true);
});
test("no kind or an unknown one is refused as soon as any switch is off", () => {
  for (const uses of [[], undefined, null, "git", ["new"], ["git", "new"], ["toString"], ["__proto__"], [undefined]]) for (const kind of KINDS)
    assert.equal(narrow({ ok: true, why: "", uses }, without(kind)).ok, false, `${uses} ${kind}`);
  // a switch that is not one of the kinds opens nothing
  assert.equal(narrow({ ok: true, why: "", uses: ["new"] }, { ...without("push"), new: true }).ok, false);
});
test("missing or odd switches count as off", () => {
  const result = { ok: true, why: "", uses: ["git"] };
  for (const approvals of [undefined, null, {}, { git: 1 }, { ...DEFAULTS.approvals, git: "true" }, { ...DEFAULTS.approvals, git: undefined }]) assert.equal(narrow(result, approvals).ok, false);
});
test("a locked result keeps its own reason, a switched off one says so", () => {
  const locked = check("sudo ls", without(...KINDS));
  assert.deepEqual([locked.ok, locked.why, locked.off], [false, "rules.sudo", undefined]);
  const off = check("npm test && git push", without("push"));
  assert.equal(off.off, true);
  assert.deepEqual([off.why, off.kinds], ["limits.off_kinds", ["push"]]);
  assert.deepEqual(narrow({ ok: true, uses: ["new"] }, without("push")).kinds, ["unknown"]);
});
