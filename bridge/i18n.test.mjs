import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { MAX_HINT, MAX_NAME, MAX_TEXT } from "./desk.mjs";
import { createI18n, LANGUAGES } from "./i18n.mjs";
import { PROTOCOL } from "./lock.mjs";
import { createText } from "./text.mjs";

const here = (name) => new URL(name, import.meta.url);
const read = (language) => JSON.parse(readFileSync(here(`../locales/${language}.json`), "utf8"));
const FILES = readdirSync(here("../locales/")).map((name) => name.replace(/\.json$/, "")).sort();
const forms = (entry) => (typeof entry === "string" ? [entry] : Object.values(entry));
const names = (entry) => [...new Set(forms(entry).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
const base = read("en-US");
// Everything a language shows, en-GB with what it takes from en-US.
const complete = (language) => (language === "en-GB" ? { ...base, ...read(language) } : read(language));

test("every file belongs to a known language", () => {
  for (const language of FILES) assert.ok(LANGUAGES.includes(language), language);
  for (const language of LANGUAGES) assert.ok(FILES.includes(language), language);
});
test("all files have the same keys and placeholders, en-GB only what differs", () => {
  for (const language of FILES) {
    const texts = read(language);
    if (language !== "en-GB") assert.deepEqual(Object.keys(texts).sort(), Object.keys(base).sort(), language);
    for (const [key, entry] of Object.entries(texts)) {
      assert.ok(Object.hasOwn(base, key), `${language} ${key} is not in en-US`);
      assert.deepEqual(names(entry), names(base[key]), `${language} ${key}`);
      if (typeof entry !== "string") assert.ok("other" in entry && (names(entry).includes("count") || key.startsWith("board.")), `${language} ${key}`); // board.* has %d, see firmware/tools
      for (const text of forms(entry)) assert.ok(text.trim(), `${language} ${key} is empty`);
      if (language === "en-GB") assert.notDeepEqual(entry, base[key], `en-GB ${key} is the same as in en-US`);
    }
  }
});
test("no key stands in a file twice", () => {
  for (const language of FILES) {
    const keys = [...readFileSync(here(`../locales/${language}.json`), "utf8").matchAll(/^ {2}"([^"]+)":/gm)].map((m) => m[1]);
    assert.equal(keys.length, Object.keys(read(language)).length, language);
    assert.equal(new Set(keys).size, keys.length, language);
  }
});
test("texts use only plain hyphens and what the display can draw", () => {
  const { cleanBlock } = createText(createI18n("en-US"));
  for (const language of FILES) for (const [key, entry] of Object.entries(read(language))) for (const text of forms(entry)) {
    assert.doesNotMatch(text, /[\u2010-\u2015\u2212]/, `${language} ${key}`);
    assert.equal(cleanBlock(text), text.trim(), `${language} ${key}`);
  }
});

// The longest values that really occur.
const HIGH = { count: 999, number: 99, part: 99, parts: 99, agent: "Claude", title: "x".repeat(50) };
const filled = (entry, values) => forms(entry).map((text) => text.replace(/\{(\w+)\}/g, (_, name) => (Object.hasOwn(values, name) ? values[name] : assert.fail(`no value for ${name}`))));
const LONGEST = { button: MAX_NAME, status: 12, head: 40, sub: 80, note: 90, hint: MAX_HINT };
// Bytes in firmware/main/model.h and link.c, one of them ends the text.
const model = readFileSync(here("../firmware/main/model.h"), "utf8"), link = readFileSync(here("../firmware/main/link.c"), "utf8");
const size = (source, pattern) => Number(pattern.exec(source)?.[1] ?? assert.fail(String(pattern))) - 1;
const BYTES = {
  button: size(model, /char name\[(\d+)\], hint\[\d+\]; int flags/), hint: size(model, /hint\[(\d+)\]; int flags/), status: Math.min(size(model, /^ +char label\[(\d+)\]/m), size(model, /char title\[\d+\], label\[(\d+)\]/)),
  head: size(model, /char head\[(\d+)\]/), sub: size(model, /, sub\[(\d+)\]/), note: size(link, /kind\[4\] = "", text\[(\d+)\]/),
};
const kindOf = (key) => (/^reasons\..*\.hint$/.test(key) ? "hint" : /^(presets|reasons)\..*\.name$/.test(key) ? "button" : Object.hasOwn(LONGEST, key.split(".")[0]) ? key.split(".")[0] : null);
test("texts fit their place on the display, in characters and in bytes", () => {
  assert.deepEqual(BYTES, { button: 55, status: 23, head: 83, sub: 163, note: 183, hint: 115 });
  for (const language of FILES) {
    const texts = complete(language), i18n = createI18n(language);
    const long = (list) => list.toSorted((a, b) => b.length - a.length)[0];
    const hours = Array.from({ length: 24 }, (_, h) => new Date(2026, 11, 24, h, 58).getTime());
    const ago = long(["ago.now", "ago.minutes", "ago.hours", "ago.days", "past.now", "past.minutes", "past.hours", "past.days"].flatMap((key) => filled(texts[key], { count: 99 })));
    for (const [key, entry] of Object.entries(texts)) {
      const kind = kindOf(key);
      if (!kind) continue;
      const time = long(hours.map((ms) => i18n.clock(ms, kind === "status" ? "short" : undefined)));
      for (const count of [/limit_days/.test(key) ? 9 : kind === "status" ? 99 : HIGH.count]) for (const text of filled(entry, { ...HIGH, count, time, ago })) {
        assert.ok(text.length <= LONGEST[kind], `${language} ${key}: ${text.length} characters, ${text}`);
        assert.ok(Buffer.byteLength(text) <= BYTES[kind], `${language} ${key}: ${Buffer.byteLength(text)} bytes`);
      }
    }
    for (let n = 1; n <= 7; n++) assert.ok(texts[`presets.${n}.text`].length <= MAX_TEXT);
  }
});
test("buttons that decide between two things never have the same name", () => {
  for (const language of FILES) {
    const t = complete(language);
    for (const [a, b] of [["notice.accept_button", "notice.quit_button"], ["app.close", "app.restart"], ["button.approve", "button.decline"], ["button.send", "button.discard"], ["button.stop", "button.stop_all"]]) assert.notEqual(t[a], t[b], `${language} ${a}`);
  }
});

test("an unknown key, a missing value and an unknown language throw", () => {
  const i18n = createI18n("en-US");
  for (const key of ["button.aprove", "", "toString", "__proto__", undefined]) assert.throws(() => i18n.t(key), /text/i, String(key));
  assert.throws(() => i18n.t("page.locked"), /reason/);
  for (const language of ["fr", "en", "", undefined, "../package"]) assert.throws(() => createI18n(language), /language/i);
});
test("values are put in once and as they are", () => {
  const i18n = createI18n("de");
  assert.equal(i18n.t("page.command", { text: "echo {reason} $& $1 {text}" }), "Befehl:\necho {reason} $& $1 {text}");
});
test("one and other follow the language", () => {
  const de = createI18n("de"), en = createI18n("en-US");
  assert.deepEqual([0, 1, 2].map((count) => de.t("count.working", { count })), ["0 arbeiten", "1 arbeitet", "2 arbeiten"]);
  assert.deepEqual([0, 1, 2].map((count) => en.t("count.failed", { count })), ["0 errors", "1 error", "2 errors"]);
  const it = createI18n("it"), es = createI18n("es");
  assert.deepEqual([0, 1, 2].map((count) => it.t("count.waiting_for_you", { count })), ["0 ti aspettano", "1 ti aspetta", "2 ti aspettano"]);
  assert.deepEqual([0, 1, 2].map((count) => es.t("count.done", { count })), ["0 terminados", "1 terminado", "2 terminados"]);
});
test("times follow the language, the short one fits into a status", () => {
  const at = (h, m) => new Date(2026, 11, 24, h, m, 7).getTime();
  const times = (language, form) => [at(0, 5), at(9, 5), at(12, 30), at(14, 30)].map((ms) => createI18n(language).clock(ms, form));
  assert.deepEqual(times("de"), ["00:05", "09:05", "12:30", "14:30"]);
  assert.deepEqual(times("en-GB"), ["00:05", "09:05", "12:30", "14:30"]);
  for (const language of ["it", "es"]) assert.deepEqual([times(language), times(language, "short")], [times("de"), times("de")]);
  assert.deepEqual(times("en-US"), ["12:05 AM", "9:05 AM", "12:30 PM", "2:30 PM"]);
  assert.deepEqual(times("en-US", "short"), ["12:05a", "9:05a", "12:30p", "2:30p"]);
  assert.deepEqual(times("de", "short"), times("de"));
  assert.deepEqual([times("de", "log")[3], times("en-US", "log")[3]], ["14:30:07", "2:30:07 PM"]);
});
test("the language can change while everything keeps the same object", () => {
  const i18n = createI18n("en-US"), { t } = i18n;
  assert.equal(t("button.back"), "Back");
  i18n.set("de");
  assert.deepEqual([i18n.language, t("button.back"), t("count.working", { count: 1 })], ["de", "Zurück", "1 arbeitet"]);
  assert.throws(() => i18n.set("fr"));
  assert.deepEqual([i18n.language, t("button.back")], ["de", "Zurück"]);
});
test("en-GB takes everything else from en-US", () => {
  const uk = createI18n("en-GB");
  assert.equal(uk.t("button.back"), "Back");
  assert.match(uk.t("demo.2.title"), /colours/);
});
test("a language without a file throws, or falls back to English with one line", async (t) => {
  // Every language has its file, so this uses a copy of the program that lacks one.
  const dir = mkdtempSync(join(tmpdir(), "table-i18n-"));
  t.after(() => rmSync(dir, { recursive: true }));
  for (const name of ["bridge", "locales"]) mkdirSync(join(dir, name));
  copyFileSync(here("i18n.mjs"), join(dir, "bridge/i18n.mjs"));
  for (const language of ["de", "en-US"]) copyFileSync(here(`../locales/${language}.json`), join(dir, `locales/${language}.json`));
  const copy = await import(pathToFileURL(join(dir, "bridge/i18n.mjs")));
  assert.throws(() => copy.createI18n("it"), /no texts/i);
  const said = [], i18n = copy.createI18n("it", { onMissing: (text) => said.push(text) });
  assert.deepEqual([i18n.language, i18n.t("button.back"), said.length], ["it", "Back", 1]);
  assert.ok(said[0].includes("it"));
  assert.equal(copy.createI18n("de").t("button.back"), "Zurück");
});

const SOURCES = readdirSync(here("./")).filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs"));
const code = (name) => readFileSync(here(name), "utf8").replace(/(^|\s)\/\/.*$/gm, "$1");
test("no text is left in the program itself", () => {
  const GERMAN = /[äöüÄÖÜß]|\b(nicht|Agent|Agenten|Zurück|wird|Seite|Zugang|Rechner|Befehl|Fehler|Aufruf|Wache|Freigabe|Uhr|kein|keine|ist|und|oder)\b/;
  for (const name of SOURCES) for (const [i, line] of code(name).split("\n").entries()) assert.doesNotMatch(line, GERMAN, `${name}:${i + 1}`);
  // What goes to a person comes from the files, so these never get a text of their own.
  for (const name of SOURCES) assert.doesNotMatch(code(name), /\b(say|note|fail|complain|log)\((?:"[^"]*[a-z] |`[^`$]*[a-z] )/, name);
});
test("every key in the program exists, and every key in the files is used", () => {
  const all = SOURCES.map(code).join("\n") + readFileSync(here("../app-macos/main.applescript"), "utf8");
  const areas = [...new Set(Object.keys(base).map((key) => key.split(".")[0]))].join("|");
  const found = new Set([...all.matchAll(new RegExp(`"((?:${areas})\\.[a-z0-9_.]+)"`, "g"))].map((m) => m[1]).filter((key) => !/\.(mjs|json|txt)$/.test(key)));
  for (const key of found) assert.ok(Object.hasOwn(base, key), `${key} does not exist`);
  const built = [...all.matchAll(new RegExp(`\`((?:${areas})\\.(?:[a-z0-9_.]|\\$\\{[^}]+\\})+)\``, "g"))].map((m) => new RegExp(`^${m[1].replace(/\./g, "\\.").replace(/\$\{[^}]+\}/g, "[a-z0-9_]+")}$`));
  assert.ok(built.length > 3);
  // board.* is for the firmware, gen-strings.test.mjs looks for those
  assert.deepEqual(Object.keys(base).filter((key) => !key.startsWith("board.") && !found.has(key) && !built.some((pattern) => pattern.test(key))), []);
  for (const pattern of built) assert.ok(Object.keys(base).some((key) => pattern.test(key)), String(pattern));
});
test("the firmware speaks the same version", () => {
  assert.equal(Number(/^#define PROTOCOL (\d+)/m.exec(link)[1]), PROTOCOL);
});
test("the guard's own words are the English ones", () => {
  const guard = readFileSync(here("../app-macos/guard.swift"), "utf8");
  assert.equal(/unlockReason = "(.*)"/.exec(guard)[1], base["app.unlock_reason"]);
  assert.equal(/keepLocked = "(.*)"/.exec(guard)[1], base["app.keep_locked"]);
});
test("words for the app and the guard stand on one line", () => {
  for (const language of FILES) for (const [key, entry] of Object.entries(complete(language))) if (key.startsWith("app.")) assert.doesNotMatch(entry, /[\n\r\t]/, `${language} ${key}`);
});
