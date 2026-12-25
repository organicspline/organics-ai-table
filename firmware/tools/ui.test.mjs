// Runs the real ui.c and link.c with LVGL on the Mac: lines and touches go in, what the board sends and shows comes out. Skipped without LVGL or ESP-IDF.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pageLine } from "../../bridge/desk.mjs";
import { LANGUAGES } from "../../bridge/i18n.mjs";
import { PROTOCOL as v } from "../../bridge/lock.mjs";
import { readTexts } from "./gen-strings.mjs";
import { buildUi, EXTRA, noUi } from "./host.mjs";

const all = readTexts(), text = (language, key) => all[language]?.[`board.${key}`] ?? all["en-US"][`board.${key}`];
const dir = mkdtempSync(join(tmpdir(), "ui-"));
let program, withExtra;   // withExtra: built with a private set of figures
before(async () => {
  if (noUi) return;
  mkdirSync(join(dir, "extra"));
  [program, withExtra] = [await buildUi(dir), await buildUi(join(dir, "extra"), EXTRA)];
});
after(() => rmSync(dir, { recursive: true }));

// Returns the printed lines. The program ends with an error at the first access outside of an array.
const run = (lines, stored = "") => execFileSync(program, [Buffer.from(stored).toString("hex")], { input: lines.flat(3).map((l) => (typeof l === "string" ? l : JSON.stringify(l)).trim() + "\n").join(""), encoding: "utf8", stdio: "pipe" }).split("\n").filter(Boolean);
const sent = (...lines) => run(lines).filter((l) => l[0] === "@");
const shown = (lines, stored) => run([lines, "!texts"], stored).filter((l) => l.startsWith("text ")).map((l) => l.slice(5));

const agent = { p: "Project", d: "Mac", t: "Title", l: "playful", j: "sober", s: "wait", g: "claude", m: 1, i: 3 };
const list = (more = {}) => ({ v, y: "l", z: "en-US", k: 0, h: "Mac", n: 1, w: 1, r: 0, a: [agent], ...more });
const HOLD = 1, MIC = 4;
const page = (x, buttons = [{ n: "Approve", f: HOLD }, { n: "Later", f: 0 }]) => pageLine({ v, y: "d", x, g: "claude", s: "wait", p: "Project", c: "", b: "npm test", a: buttons });
const other = { v: v + 1, y: "l" };
const german = list({ z: "de" });
const LAYOUTS = [0, 1]; // Large, Technical
const each = (name, check) => test(name, { skip: noUi }, () => LAYOUTS.forEach((n) => check(`!layout ${n}`)));

each("a button to hold sends nothing when let go early, and exactly one approval after 0.9 s", (layout) => {
  assert.deepEqual(sent(layout, list(), page(11), "!tap Approve", "!down Approve", "!wait 750", "!up", "!wait 1000"), []);
  assert.deepEqual(sent(layout, list(), page(11), page(12), "!down Approve", "!wait 1100", "!up"), ["@5 act 12 0"]);
  assert.deepEqual(sent(layout, list(), page(11), "!down Approve", "!wait 4000", "!up", "!tap Approve"), ["@5 act 11 0"]);
  // Two short presses do not add up
  assert.deepEqual(sent(layout, list(), page(11), "!down Approve", "!wait 600", "!up", "!down Approve", "!wait 600", "!up"), []);
});
each("each page takes one press, the next page takes another one", (layout) => {
  assert.deepEqual(sent(layout, list(), page(11), "!tap Later", "!tap Later", "!down Approve", "!wait 1100", "!up"), ["@5 act 11 1"]);
  assert.deepEqual(sent(layout, list(), page(11), "!tap Later", page(12), "!tap Later"), ["@5 act 11 1", "@5 act 12 1"]);
});
each("a page that is drawn again ends the hold", (layout) => {
  const held = [layout, list(), page(11), "!down Approve", "!wait 600"];
  assert.deepEqual(run([held, "!holding", page(12), "!holding"]).slice(-2), ["holding 1", "holding 0"]);
  assert.deepEqual(sent(...held, page(12), "!wait 2000", "!up"), []);
  assert.deepEqual(sent(...held, page(12), "!wait 2000", "!up", "!down Approve", "!wait 1100", "!up"), ["@5 act 12 0"]);
});
each("a new language ends the hold and keeps the page", (layout) => {
  const held = [layout, list(), page(11), "!down Approve", "!wait 600", german];
  assert.deepEqual(run([held, "!holding"]).slice(-2), ["saved de", "holding 0"]);
  assert.deepEqual(sent(...held, "!wait 2000", "!up"), []);
  assert.deepEqual(sent(...held, "!wait 2000", "!up", "!down Approve", "!wait 1100", "!up"), ["@5 act 11 0"]);
  assert.ok(shown(held).some((t) => t.startsWith("Approve") && t.includes(text("de", "hold"))));
});
each("another version ends the hold, and nothing can be pressed until a list of the same version comes", (layout) => {
  const held = [layout, list(), page(11), "!down Approve", "!wait 600", other];
  assert.deepEqual(sent(...held, "!wait 2000", "!up", page(12), "!wait 100"), []);
  // The page, the tiles and the menu are gone. That holds for ui.c alone too, without link.c, which also lets nothing out.
  for (const wrong of [other, "!outdated"]) {
    const texts = shown([layout, german, page(11), wrong]);
    assert.ok(texts.includes(text("de", "update_firmware")), String(texts));
    for (const gone of ["Approve", "Later", "Project", text("de", "menu"), text("de", "disconnected")]) assert.ok(!texts.some((t) => t.includes(gone)), gone);
    assert.ok(!shown([layout, german, wrong, page(12)]).some((t) => t.includes("Approve")));
  }
  assert.deepEqual(sent(layout, list(), "!outdated", `!tap ${text("en-US", "look")}`, "!tap Italiano"), []);
  assert.deepEqual(sent(...held, "!up", list(), page(13), "!tap Later"), ["@5 act 13 1"]);
});
each("a new language during a recording throws it away once", (layout) => {
  const speak = [layout, list(), page(11, [{ n: "Speak", f: MIC }]), "!tap Speak"];
  assert.deepEqual(sent(...speak, german, "!wait 2000"), ["@5 rec 11 0", "@5 drop"]);
  assert.ok(!shown([speak, german]).includes(text("de", "rec_done")));
  assert.deepEqual(sent(...speak, "!wait 500", `!tap ${text("en-US", "rec_done")}`), ["@5 rec 11 0", "@5 end"]);
});
const MAIN = 2;
const question = (x, main = MAIN) => pageLine({ v, y: "d", x, g: "claude", s: "wait", w: 1, p: "Really?", c: "Nothing sent", b: "Text", a: [{ n: "Yes", f: main, h: "Only no" }, { n: "Explain", f: 0, h: "Why" }, { n: "Other", f: 0, h: "Way" }, { n: "Later", f: 0, h: "Asks again" }, { n: "Back", f: 0, h: "Waits" }] });
each("a question shows both lines of its buttons, and every button sends its own number once", (layout) => {
  const texts = shown([layout, list(), question(21)]);
  for (const one of ["Really?", "Nothing sent", "Yes", "Only no", "Explain", "Why", "Later", "Asks again", "Back", "Waits"]) assert.ok(texts.includes(one), one);
  for (const [n, name] of ["Yes", "Explain", "Other", "Later", "Back"].entries()) assert.deepEqual(sent(layout, list(), question(21), `!tap ${name}`, "!tap Explain"), [`@5 act 21 ${n}`]);
  // Next to the buttons nothing can be pressed, not even the tiles behind the layer.
  assert.deepEqual(sent(layout, list(), question(21), "!press 10 200", "!press 100 60"), []);
  assert.deepEqual(sent(layout, list(), question(21, MAIN | HOLD), "!tap Yes", "!down Yes", "!wait 1100", "!up"), ["@5 act 21 0"]);
  // The next normal page looks like always
  assert.deepEqual(sent(layout, list(), question(21), "!wait 900", page(22), "!wait 900", "!tap Later"), ["@5 act 22 1"]);
});
const big = (k) => ({ v, y: "m", k, b: "Result", t: "Detail" });
each("what worked covers the display for 2 seconds, what failed until somebody taps", (layout) => {
  const has = (...lines) => shown([layout, list(), page(11), ...lines]).includes("Result");
  assert.ok(has(big(1), "!wait 1500"));
  assert.ok(!has(big(1), "!wait 2600"));
  assert.ok(has(big(2), "!wait 9000", list(), "!wait 9000", list()));
  assert.ok(!has(big(2), "!tap Result"));
  // The tap that closes it presses nothing below it
  assert.deepEqual(sent(layout, list(), page(11), big(2), "!tap Later"), []);
  assert.deepEqual(sent(layout, list(), page(11), big(2), "!tap Result", "!tap Later"), ["@5 act 11 1"]);
  assert.ok(!has(big(2), other));
  // Nothing of it is there after locking
  assert.ok(!has(big(2), list({ k: 1, a: [] })));
});
each("asleep the display lights up for somebody new and then blinks once a minute, until Zz or nobody waits", (layout) => {
  const locked = (w) => list({ k: 1, w, a: [] });
  // Every second one line, as the Mac does it: the light and how often it went on.
  const watch = (seconds, w) => Array.from({ length: seconds * 5 }, (_, i) => [...(i % 25 ? [] : [locked(w)]), "!wait 200", "!light"]);
  const flashes = (lines) => run([layout, lines]).filter((l) => l.startsWith("light ")).map((l) => l === "light 0").reduce((n, on, i, all) => n + (on && !all[i - 1]), 0);
  assert.equal(flashes([list({ w: 0 }), locked(0), watch(130, 0)]), 0);
  assert.equal(flashes([list({ w: 0 }), locked(0), watch(2, 0), watch(15, 1)]), 1); // somebody new
  assert.equal(flashes([list({ w: 0 }), locked(0), watch(2, 0), watch(150, 1)]), 3); // and two reminders
  assert.equal(flashes([list({ w: 0 }), locked(0), watch(2, 0), watch(5, 1), "!tap Zz", watch(150, 1)]), 1);
  assert.deepEqual(sent(layout, list({ w: 0 }), locked(0), locked(1), "!wait 500", "!tap Zz"), sent(layout, list({ w: 0 }), locked(0), locked(1), "!wait 500")); // it unlocks nothing
  assert.equal(flashes([list({ w: 0 }), locked(0), watch(2, 0), watch(5, 1), "!tap Zz", watch(70, 1), watch(5, 2)]), 2); // the next one counts again
  assert.ok(!shown([layout, list({ w: 0 }), locked(0)]).includes("Zz"));
  assert.ok(!shown([layout, list({ w: 0 }), locked(0), locked(1), "!tap Zz"]).includes("Zz"));
});
test("a stored or sent language the board does not know changes nothing", { skip: noUi }, () => {
  const no = (language) => text(language, "disconnected");
  for (const language of LANGUAGES) assert.ok(shown([], language).includes(no(language)), language);
  for (const odd of ["", "xx", "DE", "en-US-extra", "x".repeat(70), Buffer.from([255, 255, 255, 255]), Buffer.from([5, 0, 0, 0]), Buffer.from([255, 255, 255, 127])]) {
    assert.ok(shown([], odd).includes(no("en-US")), String(odd));
  }
  for (const z of ["", "xx", "en-US-extra"]) {
    const out = run([german, list({ z }), "!texts"]);
    assert.deepEqual(out.filter((l) => l.startsWith("saved")), ["saved de"]);
    assert.ok(out.includes(`text ${text("de", "menu")}`), z);
  }
});

const fill = (entry, ...values) => values.reduce((t, value) => t.replace(/%[ds]/, value), typeof entry === "string" ? entry : entry[values[0] === 1 ? "one" : "other"]);
test("numbers and names stand at their place in every language, also the largest ones", { skip: noUi }, () => {
  const MINUTES = [[0, "now"], [59, "minutes", 59], [1439, "hours", 23], [99999, "days", 69]];
  const f = { d: 0, m: 9999, t: "", c: "", v: [], p: [], q: [] };
  for (const language of LANGUAGES) for (const layout of LAYOUTS) {
    const say = (key, ...values) => fill(text(language, key), ...values).replaceAll("\n", " "), status = layout ? "sober" : "playful";
    const has = (lines, ...wanted) => {
      const texts = shown([`!layout ${layout}`, lines]);
      for (const one of wanted) assert.ok(texts.includes(one), `${language} ${layout}: ${one} in ${texts}`);
    };
    const a = [[9999, 9999], [9999, 1], [1, 0], [0, 0]].map(([u, w], i) => ({ ...agent, i, t: "€".repeat(100), m: MINUTES[i][0], u, w }));
    has([list({ z: language, n: 9999, w: 9999, r: 9999, a })],
      ...MINUTES.map(([, name, ...n]) => say(`since_${name}`, status, ...n)),
      fill(text(language, "subs_waiting").other ?? text(language, "subs_waiting"), 9999, 9999), fill(text(language, "subs_waiting").one ?? text(language, "subs_waiting"), 9999, 1), say("subs", 1));
    has([list({ z: language, n: 36, w: 36, a: Array.from({ length: 36 }, (_, i) => ({ ...agent, i: 999999 - i, p: "ä".repeat(60), t: "€".repeat(40), l: "😀".repeat(9), j: "€".repeat(9), d: "ü".repeat(20) })) }), `!tap ${text(language, layout ? "tab_wait.sober" : "tab_wait.playful")}`], ...(layout ? [] : [say("menu_page", 1, 6)]));
    has([list({ z: language }), page(2147483647, [{ n: "Speak", f: MIC }]), "!tap Speak", "!wait 500"], say("listening_for", 60));
    has([list({ z: language }), `!tap ${say("minutes", 10)}`], say("minutes", 30), say("hours", 1));
    if (!layout) continue;
    const open = [list({ z: language, f }), `!tap ${say("filter")}`];
    has(open, say("filter_hits", 9999));
    has([open, list({ z: language, f: { ...f, m: 1, t: "abc" } })], say("filter_hits", 1), say("filter_typing", "abc"));
    has([open, list({ z: language, f: { ...f, c: "Lorem" } })], say("filter_project", "Lorem"));
  }
});

// The stored look, one byte each: sleep, world, set, typo, corner, tone, layout, version. Up to version 0 (7 bytes and less) the set was a place in the old order.
const SETS = ["monsters", "sea", "space", "ghosts", "treats", "classic"].map((name) => text("en-US", `set_${name}`));
const look = (stored, lines = [], board = program) => execFileSync(board, stored === undefined ? [] : ["", stored], { input: ["!tap Look", "!texts", ...lines].map((l) => `${l}\n`).join(""), encoding: "utf8", stdio: "pipe" }).split("\n");
const shownSet = (out) => [...SETS, "Café"].filter((name) => out.includes(`text ${name}`));
const saved = (out) => out.filter((l) => l.startsWith("look ")).at(-1)?.slice(5);
// Steps in a row of the Look menu, the places are those in ui.c.
const FIGURES = 2, next = (row, layout = 1) => `!press 428 ${layout ? 116 + row * 49 : 132 + row * 46}`, previous = (row) => next(row).replace("428", "140");
const done = `!tap ${text("en-US", "look_done.sober")}`, minutes = (n) => `!tap ${fill(text("en-US", "minutes"), n)}`;

test("a new board starts with the monsters and 10 minutes", { skip: noUi }, () => {
  for (const board of [program, withExtra]) {
    const out = look(undefined, [], board);
    assert.deepEqual(shownSet(out), [SETS[0]]);
    assert.ok(out.includes(`text ${fill(text("en-US", "minutes"), 10)}`));
  }
  assert.equal(saved(look(undefined, [next(0, 0), `!tap ${text("en-US", "look_done.playful")}`])), "0301010001000001");
});
test("an old stored look is converted once and keeps its other values", { skip: noUi }, () => {
  for (const [board, first, name] of [[program, "01", SETS[0]], [withExtra, "64", "Café"]]) {
    for (const [old, rest] of [["02040004010001", "04010001"], ["03010002", "02010000"], ["0402000002", "00020000"]]) {
      const close = old.length === 14 ? done : `!tap ${text("en-US", "look_done.playful")}`; // the short ones are Large
      const out = look(old, [close], board);
      assert.deepEqual(shownSet(out), [name], old);
      assert.equal(saved(out), `${old.slice(0, 4)}${first}${rest}01`, old);
      // The converted value is not converted again
      assert.equal(saved(look(saved(out), [close], board)), saved(out));
    }
    SETS.forEach((own, i) => {
      const out = look(`0204${`0${i + 1}`}04010001`, [done], board);
      assert.deepEqual(shownSet(out), [own]);
      assert.equal(saved(out), `02040${i + 1}0401000101`);
    });
  }
});
test("an unknown set shows the monsters and stays stored until another one is chosen", { skip: noUi }, () => {
  const stored = "0204640401000101";
  const out = look(stored, [done, minutes(5), minutes(30)]);
  assert.deepEqual(shownSet(out), [SETS[0]]);
  assert.equal(saved(out), "0404640401000101");
  assert.equal(saved(look(stored, [next(0), done])), "0200640401000101"); // other colors are no other figures
  const chosen = look(stored, [next(FIGURES), "!texts", done]);
  assert.ok(chosen.includes(`text ${SETS[1]}`));
  assert.equal(saved(chosen), "0204020401000101");
  assert.deepEqual(shownSet(look(stored, [], withExtra)), ["Café"]);
  for (const board of [program, withExtra]) for (const odd of ["00", "ff"]) assert.deepEqual(shownSet(look(`0204${odd}0401000101`, [], board)), [SETS[0]]);
});
test("the figures can be changed all the way round, also with an extra set", { skip: noUi }, () => {
  for (const [board, ids] of [[program, [1, 2, 3, 4, 5, 6]], [withExtra, [1, 2, 3, 4, 5, 6, 100]]]) ids.forEach((id, i) => {
    const stored = (n) => `0204${n.toString(16).padStart(2, "0")}0401000101`;
    assert.equal(saved(look(stored(id), [next(FIGURES), done], board)), stored(ids[(i + 1) % ids.length]));
    assert.equal(saved(look(stored(id), [previous(FIGURES), done], board)), stored(ids.at(i - 1)));
  });
});
test("a damaged stored look gives the defaults", { skip: noUi }, () => {
  const good = "0204040401000101", defaults = "0300010001000001", close = `!tap ${text("en-US", "look_done.playful")}`;
  for (let at = 0; at < 8; at++) {
    const bad = `${good.slice(0, at * 2)}ff${good.slice(at * 2 + 2)}`;
    if (at === 2) assert.equal(saved(look(bad, [done])), bad); // no damage but an unknown set: see above
    else assert.equal(saved(look(bad, [close])), defaults, bad);
  }
  for (const size of [0, 3, 9]) assert.equal(saved(look(`${good}01`.slice(0, size * 2), [close])), defaults, `${size} bytes`);
  assert.equal(saved(look(good, [done])), good);
});
