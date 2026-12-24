import test from "node:test";
import assert from "node:assert/strict";
import { createI18n } from "./i18n.mjs";
import { createLock, createLineReader, createVersionCheck } from "./lock.mjs";

const setup = () => {
  const log = { asked: 0, changes: [] };
  let now = 10_000;
  const lock = createLock({ ask: () => log.asked++, onChange: (open) => log.changes.push(open), now: () => now });
  return { lock, log, later: (ms) => (now += ms) };
};

test("starts locked and opens only after a tap and a yes", () => {
  const { lock, log } = setup();
  assert.equal(lock.open, false);
  lock.fromGuard("yes");
  assert.equal(lock.open, false, "a yes without a question does not count");
  lock.fromBoard("@touch");
  assert.equal(lock.open, false);
  lock.fromGuard("yes");
  assert.equal(lock.open, true);
  assert.equal(log.asked, 1);
});

test("sleep and a locked Mac lock at once", () => {
  for (const close of [(l) => l.fromBoard("@sleep"), (l) => l.fromGuard("locked"), (l) => l.close()]) {
    const { lock, log } = setup();
    lock.fromBoard("@touch");
    lock.fromGuard("yes");
    close(lock);
    assert.equal(lock.open, false);
    assert.deepEqual(log.changes, [true, false]);
  }
});

test("a yes after the Mac was locked no longer counts", () => {
  const { lock } = setup();
  lock.fromBoard("@touch");
  lock.fromGuard("locked");
  lock.fromGuard("yes");
  assert.equal(lock.open, false);
});

test("only one prompt at a time, a short pause after a no", () => {
  const { lock, log, later } = setup();
  lock.fromBoard("@touch");
  lock.fromBoard("@touch");
  assert.equal(log.asked, 1);
  lock.fromGuard("no");
  assert.equal(lock.open, false);
  lock.fromBoard("@touch");
  assert.equal(log.asked, 1);
  later(3000);
  lock.fromBoard("@touch");
  assert.equal(log.asked, 2);
});

test("unknown lines trigger nothing", () => {
  const { lock, log } = setup();
  for (const line of ["", "touch", "@touch ", " @touch", "@TOUCH", "@open", "yes", "I (1) main: @touch"]) lock.fromBoard(line);
  assert.equal(log.asked, 0);
  assert.equal(lock.open, false);
});

test("lines are read across pieces, too long ones thrown away", () => {
  const lines = [];
  const feed = createLineReader((line) => lines.push(line));
  feed("@to");
  feed("uch\r\nlog\n");
  feed("x".repeat(100) + "@touch\n@sleep\n");
  feed("y".repeat(60));
  feed("z".repeat(60));
  feed("\n@touch\n");
  assert.deepEqual(lines, ["@touch", "log", "@sleep", "@touch"]);
});

test("a lock notification that macOS does not confirm names its reason and opens nothing", () => {
  const said = [], changes = [];
  const lock = createLock({ i18n: createI18n("en-US"), ask: () => {}, onChange: (open) => changes.push(open), say: (t) => said.push(t) });
  lock.fromBoard("@touch");
  lock.fromGuard("unconfirmed");
  assert.match(said.join(), /Lock and unlock the Mac once/);
  lock.fromGuard("no");
  assert.equal(lock.open, false);
  assert.deepEqual(changes, []);
});

test("only lines of the same version count, another one is logged once", () => {
  const said = [], check = createVersionCheck({ i18n: createI18n("en-US"), say: (t) => said.push(t) });
  assert.deepEqual(["@5 act 4711 2", "@5 lang en-US", "@5 key <", "#5 QUJD"].map(check), ["@act 4711 2", "@lang en-US", "@key <", "#QUJD"]);
  for (const line of ["", "I (12) main: ready", "@", "#", "@5", "MEM link=1", " @5 menu"]) assert.equal(check(line), null, line);
  assert.deepEqual(said, []);
  for (const line of ["@act 4711 2", "@6 act 4711 2", "@4 open 1", "@55 menu", "@touch", "#QUJDQUJD", "#6 QUJD", "@6 lang de"]) assert.equal(check(line), null, line);
  assert.equal(said.length, 1);
  assert.match(said[0], /do not match/);
  for (const line of ["@6 act 4711 2", "@4 open 1", "#6 QUJD", "@act 4711 2", "#QUJDQUJD"]) {
    const once = [];
    createVersionCheck({ i18n: createI18n("en-US"), say: (t) => once.push(t) })(line);
    assert.equal(once.length, 1, line);
  }
});
test("locking counts from any version", () => {
  const check = createVersionCheck({ i18n: createI18n("en-US"), say: assert.fail });
  assert.deepEqual(["@sleep", "@5 sleep", "@6 sleep"].map(check), ["@sleep", "@sleep", "@sleep"]);
});
