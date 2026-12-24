// Texts in the chosen language, from locales/<language>.json. en-GB holds only what differs from en-US.
import { readFileSync } from "node:fs";

export const LANGUAGES = Object.freeze(["de", "en-US", "en-GB", "it", "es"]);
const ENGLISH = "en-US";
const read = (language) => JSON.parse(readFileSync(new URL(`../locales/${language}.json`, import.meta.url), "utf8"));
const TIMES = { minutes: { minute: "2-digit" }, log: { minute: "2-digit", second: "2-digit" } };

// One object for the whole program: set() changes the language for everybody who holds it.
// onMissing(line): called when a language has no file yet, the texts are then English. Without it that is an error.
export function createI18n(first, { onMissing } = {}) {
  let language, texts, plural, times;

  function set(wanted) {
    if (!LANGUAGES.includes(wanted)) throw new TypeError("Unknown language");
    let own, shown = wanted;
    try {
      own = read(wanted);
    } catch (error) {
      if (error.code !== "ENOENT" || !onMissing) throw new Error(`No texts for the language ${wanted}`, { cause: error });
      own = {};
      shown = ENGLISH;
    }
    const format = (options) => new Intl.DateTimeFormat(shown, { hour: shown === ENGLISH ? "numeric" : "2-digit", hourCycle: shown === ENGLISH ? "h12" : "h23", ...options });
    texts = shown === wanted && wanted !== "en-GB" ? own : { ...read(ENGLISH), ...own };
    plural = new Intl.PluralRules(shown);
    times = { minutes: format(TIMES.minutes), log: format(TIMES.log) };
    language = wanted;
    if (shown !== wanted) onMissing(t("log.language_missing", { language }));
  }

  // key: for example "button.approve". vars fill the {placeholders}, count also picks between one and other.
  function t(key, vars = {}) {
    if (!Object.hasOwn(texts, key)) throw new Error(`No text for ${key}`);
    const entry = texts[key], text = typeof entry === "string" ? entry : entry[plural.select(vars.count)] ?? entry.other;
    return text.replace(/\{(\w+)\}/g, (_, name) => {
      if (!Object.hasOwn(vars, name)) throw new Error(`Text ${key} needs ${name}`);
      return String(vars[name]);
    });
  }

  // form: "short" for the few characters of a status, "log" with seconds.
  function clock(ms, form) {
    const text = times[form === "log" ? "log" : "minutes"].format(ms).replace(/\s/g, " ");
    return form === "short" ? text.replace(/ ([AP])M$/, (_, half) => half.toLowerCase()) : text;
  }

  set(first);
  return { get language() { return language; }, set, t, clock };
}
