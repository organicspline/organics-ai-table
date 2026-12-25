import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LANGUAGES } from "../../bridge/i18n.mjs";
import { generate, idOf, NAMES, readTexts, TARGET, textFonts } from "./gen-strings.mjs";

const fonts = textFonts(), all = readTexts();
const small = (en, other = {}) => ({ "en-US": en, de: en, ...other });
const T = { "board.a": "%d of %s", "board.b": "Plain" }, P = { a: "%d %s" };

test("strings.h is what the generator makes out of locales/", () => {
  assert.equal(readFileSync(TARGET, "utf8"), generate(), "run node firmware/tools/gen-strings.mjs");
});
test("%d and %s stand in the same order in every language and both forms", () => {
  for (const text of ["%s of %d", "%d", "of", "%d %s %s", "%d of %i", "%d of %s 5%", "%d of %s %%%d"]) assert.throws(() => generate(small(T, { de: { ...T, "board.a": text } }), fonts, P), /de board\.a/, text);
  assert.throws(() => generate(small(T, { it: { "board.a": { one: "%d of %s", other: "%s of %d" } } }), fonts, P), /it board\.a/);
  // Also if every language makes the same mistake: ui.c still passes a number and a text.
  for (const text of ["%s of %d", "%d", "Plain"]) assert.throws(() => generate(small({ ...T, "board.a": text }), fonts, P), /board\.a needs %d %s/, text);
  assert.throws(() => generate(small({ ...T, "board.b": "%d" }), fonts, P), /board\.b needs no %/);
  assert.throws(() => generate(small({ "board.b": "Plain" }), fonts, P), /board\.a is missing/);
  assert.match(generate(small(T, { de: { ...T, "board.a": "%d von %s, 5%%" } }), fonts, P), /SAME\("%d von %s, 5%%"\)/);
});
test("a missing key or file becomes English, but not in German or English itself", () => {
  const out = generate(small(T, { it: { "board.b": "Semplice" } }), fonts, P);
  const part = (name) => new RegExp(`\\[${name}\\] = \\{[^]*?\\n    \\}`).exec(out)[0];
  assert.match(part("LANG_IT"), /T_A\] = SAME\("%d of %s"\)[^]*T_B\] = SAME\("Semplice"\)/);
  for (const name of ["LANG_ES", "LANG_EN_GB"]) assert.match(part(name), /T_A\] = SAME\("%d of %s"\)[^]*T_B\] = SAME\("Plain"\)/);
  assert.throws(() => generate(small(T, { de: { "board.a": "%d von %s" } }), fonts, P), /de board\.b is missing/);
  assert.throws(() => generate({ "en-US": T }, fonts, P), /de board\.a is missing/);
  assert.throws(() => generate(small(T, { es: { "board.c": "x" } }), fonts, P), /es board\.c is not in en-US/);
});
test("a character that a font cannot draw is refused", () => {
  for (const text of ["Ελλάδα", "A \u2026", "\t", " "]) assert.throws(() => generate(small({ ...T, "board.b": text }), fonts, P), /board\.b/, text);
  // What Italian and Spanish need, in every font a text can be shown in
  assert.equal(Object.keys(fonts).length, 10);
  for (const [name, font] of Object.entries(fonts)) for (const c of "àèéìòùñáíóúü¿¡ÀÈÉÌÒÙÑÁÍÓÚÜäöüÄÖÜß") assert.ok(font.has(c), `${name} ${c}`);
});
test("quotes, backslashes, line breaks and trigraphs reach C as they are", () => {
  const out = generate(small({ "board.a": 'a "b" \\ c\nd ??) %%' }), fonts, {});
  assert.ok(out.includes(String.raw`SAME("a \"b\" \\ c\nd ?\?) %%")`), out);
});
test("the language names are always the same", () => {
  assert.deepEqual(LANGUAGES.map((l) => NAMES[l]), ["Deutsch", "English (US)", "English (UK)", "Italiano", "Español"]);
  assert.match(generate(), /static lang_t s_lang = LANG_EN_US;/);
});

const ui = readFileSync(new URL("../main/ui.c", import.meta.url), "utf8");
const keys = Object.keys(all["en-US"]).filter((key) => key.startsWith("board."));
test("ui.c uses every text and has none of its own", () => {
  for (const key of keys) assert.match(ui, new RegExp(`\\b${idOf(key).replace(/_(PLAYFUL|SOBER)$/, "")}\\b`), key);
  // Words that nobody reads on the display: files, settings, commands to the Mac, the debug build and the keys. "Zz" is a sign, not a word.
  const internal = /^#include|asm\("|_Static_assert|\bnvs_|link_say\(|snprintf\(word,|\bprintf\(|\*const keys\[3\]|"Zz"|await_sheet\(.*"menu"\)/;
  for (const [i, line] of ui.split("\n").entries()) {
    const own = internal.test(line) ? [] : line.replace(/\/\/.*/, "").match(/"([^"\\]|\\.)*"/g) ?? [];
    for (const text of own) assert.doesNotMatch(text, /[A-Za-z]{2}|[^\x00-\x7f]/, `ui.c:${i + 1}`);
  }
});

// Where each text stands: font, pixels wide, lines. Same numbers as in ui.c, for the layouts Large and Technical.
const HEADS = ["RubikBubbles-Regular", "RubikWetPaint-Regular", "SourGummy-ExtraBold", "Nunito-ExtraBold", "BarlowCondensed-SemiBold", "ChakraPetch-SemiBold", "OrganicsMono-Medium"];
const BODY = ["Nunito-SemiBold", "Barlow-Medium", "OrganicsSans-Medium"];
const LAYOUTS = [{ name: "Large", tech: false, head: 28, big: 40, text: 16, text_l: 20 }, { name: "Technical", tech: true, head: 20, big: 28, text: 16, text_l: 18 }];
const PLACES = (tech) => [
  [/^(update_firmware)$/, "text_l", 768, 3], [/^(update_firmware)$/, "big", 768, 8], [/^disconnected$/, "big", 540, 1],
  [/^(no_mac\.|empty_)/, "text_l", 768, 1], [/^no_mac\.sober/, "text_l", 488, 1],
  [/^tab_/, "head", tech ? 125 : 176, 1, tech ? " 99" : " 12"], [/^menu$/, "head", tech ? 69 : 236, 1], [/^menu_page$/, "head", tech ? 1e4 : 236, 1], [/^menu_head$/, "head", tech ? 580 : 500, 1],
  [/^tap_to_go_on$/, "text_l", 530, 1], [/^(mac_silent|mic_)/, "big", 530, 3], [/^loading$/, "text_l", tech ? 580 : 500, 1], [/^overview$/, "text_l", tech ? 114 : 146, 1], [/^page_(up|down)$/, "text_l", 60, 1], [/^type_/, "text", 166, 1],
  [/^listening/, "big", 768, 1], [/^rec_discard$/, "head", 172, 1], [/^rec_done$/, "head", 396, 1],
  ...(tech ? [[/^filter$/, "head", 97, 1], [/^filter_all_devices$/, "text_l", 121, 1], [/^filter_reset$/, "text_l", 124, 1], [/^filter_hint$/, "text_l", 600, 1], [/^filter_hits$/, "text_l", 164, 1], [/^filter_delete$/, "text", 76, 1], [/^filter_show$/, "head", 230, 1]] : []),
  [/^unlock\./, "head", 768, 1], [/^always$/, "text", tech ? 72 : 84, 1], [/^(sleep_never|minutes|hours)$/, "head", 236, 1], [/^(minutes|hours)$/, "text", tech ? 72 : 84, 1],
  [/^(sleep|look)_head\./, "head", 768, 1], [/^sleep_text\./, "text_l", 768, 2], [/^sleep_never_warning$/, "text_l", 768, 3],
  [/^look$/, "text", tech ? 58 : 84, 1], [/^look_(colors|tone|figures|font|corners|layout)$/, "text_l", 84, 1], [/^look_done\./, "head", 750, 1], [/^(world|tone|set|font|corner|layout)_/, "head", 200, 1],
];
// These stand next to a text from the Mac. The tile cuts the time, never the words of a page.
const FREE = /^(since_|subs|hold$|filter_(project|typing))/;
const other = (key, tech) => (tech ? /\.playful$|^menu_head$/ : /\.sober$/).test(key);
const lines = (font, size, text, wide) => text.split("\n").reduce((sum, row) => {
  let count = 1, used = "";
  for (const word of row.split(" ")) {
    const next = used ? `${used} ${word}` : word;
    if (used && font.width(next, size) > wide) count++, (used = word);
    else used = next;
    if (font.width(used, size) > wide) return Infinity; // one word alone is too wide
  }
  return sum + count;
}, 0);
const sample = (text) => text.replace(/%d/g, "36").replace(/%s/g, "abc").replaceAll("%%", "%");

test("every text fits its place in every language, font and layout", () => {
  const names = Object.values(NAMES);
  for (const { name, tech, ...sizes } of LAYOUTS) {
    const places = PLACES(tech);
    for (const font of BODY) for (const own of names) assert.ok(fonts[font].width(own, sizes.text_l) <= 140, own);
    for (const key of keys) {
      const short = key.slice("board.".length), found = places.filter(([pattern]) => pattern.test(short));
      if (FREE.test(short) || (!tech && /^filter/.test(short) && short !== "filter")) continue;
      if (!found.length && !(short === "filter" && !tech)) assert.fail(`${short} has no place`);
      if (other(short, tech)) continue;
      for (const [language, texts] of Object.entries(all)) for (const [, role, wide, most, extra = ""] of found) {
        const entry = texts[key];
        if (entry === undefined) continue;
        for (const text of typeof entry === "string" ? [entry] : Object.values(entry)) for (const font of role.startsWith("text") ? BODY : HEADS) {
          const needs = lines(fonts[font], sizes[role], sample(text) + extra, wide);
          assert.ok(needs <= most, `${language} ${short} in ${name}, ${font} ${sizes[role]} px: ${needs} lines in ${wide} px, ${text}`);
        }
      }
    }
  }
});
// The narrowest button is one of four in a row. ui.c takes the small font before it cuts anything.
test("a button to hold always shows its whole name and the hint", () => {
  const held = ["approve", "stop", "send", "send_reason", "answer_this", "resume", "resume_at", "ask_agent", "start_task"];
  const desk = readFileSync(new URL("../../bridge/desk.mjs", import.meta.url), "utf8");
  const used = [...desk.matchAll(/name: t\("button\.(\w+)"[^)]*(?:\([^)]*\))?[^)]*\), flags: HOLD|confirmText\((?:row|null), [\w.]+, "button\.(\w+)"/g)].map((m) => m[1] ?? m[2]);
  assert.deepEqual([...new Set(used)].sort(), held.toSorted());
  for (const [language, texts] of Object.entries(all)) for (const key of held) for (const font of BODY) for (const room of [40, 64]) {
    const get = (k) => texts[k] ?? all["en-US"][k], name = get(`button.${key}`).replace("{time}", language === "en-US" ? "12:58 PM" : "22:58").replace("{agent}", "Claude");
    const f = fonts[font], rows = lines(f, 16, `${name}\n${get("board.hold")}`, 171);
    assert.ok(rows * f.lineHeight(16) - (rows - 1) * 4 <= room, `${language} ${key} ${font}: ${rows} lines in ${room} px`);
  }
});
// The layer that asks before something happens. Same numbers as ask_button() in ui.c: names have 28 px in both layouts.
test("the buttons of a question show their name and their second line completely", () => {
  const half = ["reasons.other_way", "reasons.explain", "reasons.not_now"].flatMap((key) => [[`${key}.name`, "name"], [`${key}.hint`, "text_l"]]).concat([["button.speak_reason", "name"], ["hint.speak_reason", "text_l"]]);
  const whole = ["button.confirm_no", "button.back_unsent", "button.back", "button.stop_listed"].map((key) => [key, "name"]);
  const titles = [["head.decline", "big"], ["head.stop_all_ask", "big"], ["sub.nothing_sent", "text_l"]];
  for (const [language, texts] of Object.entries(all)) for (const { name, ...sizes } of LAYOUTS) for (const [list, wide] of [[half, 318], [whole, 660], [titles, 588]]) for (const [key, role] of list) {
    const text = texts[key] ?? all["en-US"][key], size = role === "name" ? 28 : sizes[role];
    for (const font of role.startsWith("text") ? BODY : HEADS) assert.ok(fonts[font].width(text, size) <= wide, `${language} ${key} in ${name}, ${font}: ${text}`);
  }
});
