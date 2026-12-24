import assert from "node:assert/strict";
import { test } from "node:test";
import { createI18n } from "./i18n.mjs";
import { createText, paginate } from "./text.mjs";

const { cleanBlock, cleanText, readable, redact } = createText(createI18n("de"));

test("control characters, line breaks and special dashes disappear", () => {
  assert.equal(cleanText("a\u0000b\nc\u001b[31m \u2014 \u202Eü \u{1F600}ß", 60), "a b c [31m - ü ß");
  assert.equal([...cleanText("x".repeat(500), 60)].length, 60);
  assert.ok(cleanText("x".repeat(500), 60).endsWith("..."));
});
test("secrets are replaced", () => {
  const fake = [
    "sk-" + "a1B2".repeat(8), "ghp_" + "a1B2".repeat(9), "eyJhbGciOiJI." + "eyJzdWIiOiIx" + ".abc", "AKIA" + "ABCD1234EFGH5678", "Bearer abcdefgh12345", "xoxb-1234567890-abc",
    "password = hunter22", 'API_KEY="abcd1234"', "postgres://nutzer:geheim99@host/db", "aB3".repeat(14), "f0".repeat(32),
    "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
  ];
  for (const s of fake) {
    const out = redact(`vor ${s} nach`);
    assert.match(out, /\[verborgen\]/, s);
    assert.doesNotMatch(out, /hunter22|abcd1234|geheim99|a1B2|aB3aB3|f0f0|EFGH|abcdefgh|\nabc/);
  }
});
test("normal text and Git commits stay", () => {
  for (const s of ["Der Token ist abgelaufen", "a".repeat(10) + "0123456789".repeat(3), "/Users/d/projekt/src/komponenten/sehr/langer/Pfad1.ts", "npm run build"]) assert.equal(redact(s), s);
});
test("Markdown becomes readable", () => {
  const md = "## Fertig\n\n**Wichtig:** siehe [Datei](/a/b.ts) und `npm test`\n\n* eins\n* zwei\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n\n\n```js\nlet x = 1;\n```";
  assert.equal(readable(md), "Fertig\n\nWichtig: siehe Datei und npm test\n\n- eins\n- zwei\n\nA / B\n1 / 2\n\nlet x = 1;");
  assert.equal(cleanBlock("git add * && ls"), "git add * && ls");
});
test("pages break at word breaks and lose nothing", () => {
  const text = Array.from({ length: 400 }, (_, i) => `wort${i}`).join(" ");
  const pages = paginate(text, 300);
  assert.ok(pages.every((p) => p.length <= 300));
  assert.equal(pages.join(" "), text);
  assert.equal(paginate("x".repeat(700), 300).join(""), "x".repeat(700));
  assert.deepEqual(paginate("", 300), [""]);
});
test("huge and hostile texts do not slow anything down", () => {
  for (const s of [" ", "-", "|", "**a", "`", "[", "|-", "\t", "a:", "://a:", "A1b", "\n", "#", "secret"]) {
    // The best of several tries in CPU time, so other programs on the computer do not count.
    let best = Infinity;
    for (let i = 0; i < 5 && best >= 400; i++) {
      const began = process.cpuUsage();
      readable(s.repeat(100_000 / s.length));
      readable("x" + s.repeat(50_000 / s.length) + "x"); // short enough that the last x is not cut off
      const { user, system } = process.cpuUsage(began);
      best = Math.min(best, (user + system) / 1000);
    }
    assert.ok(best < 400, `${JSON.stringify(s)} ${best}`);
  }
});
test("titles lose their secrets too", () => assert.equal(cleanText("TOKEN=ghp_" + "a1B2".repeat(9), 80), "TOKEN=[verborgen]"));
test("what is hidden is named in the chosen language and stays the same when it is cleaned again", () => {
  const i18n = createI18n("en-US"), text = createText(i18n);
  const once = text.cleanBlock("login(password=hunter22) and API_KEY=abcd1234");
  assert.match(once, /^login\(password=\[hidden\]/);
  assert.doesNotMatch(once, /hunter22|abcd1234/);
  assert.equal(text.cleanBlock(once), once);
  assert.equal(text.cleanBlock("run(token=ghp_" + "a1B2".repeat(9) + ")"), "run(token=[hidden])");
  i18n.set("de");
  assert.equal(text.redact("password=hunter22"), "password=[verborgen]");
  assert.equal(text.redact("password=[verborgen])"), "password=[verborgen])");
  i18n.set("en-US");
  assert.equal(text.redact("password=[hidden])"), "password=[hidden])");
});
