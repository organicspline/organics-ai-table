// Prepares texts for the display: only printable characters, no secrets, no Markdown.

const FIX = [
  [/[\u2010-\u2015\u2212]/g, "-"], [/[\u2018\u2019\u201A]/g, "'"], [/[\u201C-\u201E]/g, '"'], [/\u2026/g, "..."], [/[\u2022\u25CF\u25AA]/g, "-"],
  [/[\u2190\u21D0]/g, "<-"], [/[\u2192\u21D2]/g, "->"], [/[\u2713\u2705\u2714]/g, "ok"], [/[\u274C\u2717\u2718]/g, "x"], [/\u2264/g, "<="], [/\u2265/g, ">="], [/\u20AC/g, "EUR"],
];
// Only Latin-1 and ASCII: the board cannot be sure to draw more.
const MAX_INPUT = 60_000;
const latin = (value) => FIX.reduce((s, [from, to]) => s.replace(from, to), String(value ?? "").normalize("NFC"))
  .replace(/[^\x20-\x7E\u00A1-\u00AC\u00AE-\u00FF]+/g, " ");

const SECRETS = [
  /-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)[\s\S]*?(-----END [A-Z ]+-----|$)/g,
  /\b(sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g, /\bgh[a-z]_[A-Za-z0-9]{20,}/g, /\bgithub_pat_\w{20,}/g, /\bglpat-[\w-]{16,}/g, /\bxox[a-z]-[\w-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[\w-]{30,}/g, /\beyJ[\w-]{8,}\.[\w-]{8,}(\.[\w-]*)?/g, /\b(sb[a-z]*|npm|hf|fal|tskey|whsec)[-_][A-Za-z0-9_-]{16,}/g,
  /(?<=:\/\/[^\s/:@]{0,80}:)[^\s/@]+(?=@)/g, /(?<=\b(Bearer|Basic) )[\w.~+/=-]{8,}/gi,
];
// What stands behind "password =". Something hidden before stays as it is.
const patterns = new Map(); // one for each hidden word
const assigned = (hidden) => patterns.get(hidden) ?? patterns.set(hidden, new RegExp(`(?<=(pass(word|wort|wd)?|secret|token|api[_-]?key|access[_-]?key|kennwort|geheimnis)["']?[ \\t]{0,3}(=|:)[ \\t]{0,3}["']?)(?!${RegExp.escape(hidden)})[^\\s"',;]{4,}`, "gi")).get(hidden);
// Long random runs of letters and digits. Pure hex numbers of up to 40 digits are mostly Git commits.
const RANDOM = /(?<![\w/.-])[A-Za-z0-9_+-]{32,}={0,2}(?![\w/.-])/g;
const isRandom = (s) => /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s) || (/^[0-9a-f]+$/i.test(s) && s.length > 40);

function hide(value, hidden) {
  const text = [...SECRETS, assigned(hidden)].reduce((s, re) => s.replace(re, () => hidden), String(value ?? ""));
  return text.replace(RANDOM, (s) => (isRandom(s) ? hidden : s));
}

// Line by line and without expressions that get stuck on long runs of spaces
function plainLine(line) {
  const t = line.trim();
  if (t.startsWith("```") || t.startsWith("~~~") || (t.includes("---") && /^[ \t:|-]+$/.test(t))) return null;
  let s = line;
  if (t.length > 1 && t.startsWith("|") && t.endsWith("|")) s = t.slice(1, -1).split("|").map((c) => c.trim()).filter(Boolean).join(" / ");
  else if (/^#{1,6} /.test(t)) s = t.replace(/^#+ +/, "");
  else if (t.startsWith("> ")) s = t.slice(2);
  else if (/^[*+] /.test(t)) s = `${line.slice(0, line.indexOf(t))}- ${t.slice(2)}`;
  return s.replace(/!?\[([^[\]]{1,300})\]\([^()\s]{0,500}\)/g, "$1").replace(/\*\*|__(?=\S)|(?<=\S)__|`/g, "");
}
const lines = (value) => String(value ?? "").slice(0, MAX_INPUT).replace(/\r/g, "").split("\n").map((l) => l.trimEnd().slice(0, 4000));
const unmark = (value) => lines(value).map(plainLine).filter((l) => l !== null).join("\n");

// i18n names what stands in place of a secret.
export function createText(i18n) {
  const redact = (value) => hide(value, i18n.t("text.hidden"));
  // text of several lines without a limit on its length
  const cleanBlock = (value) => redact(lines(value).join("\n")).split("\n").map((l) => latin(l).replace(/\t/g, "  ").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    redact, cleanBlock,
    readable: (value) => cleanBlock(unmark(value)),
    // Shortens to at most max characters.
    cleanText(value, max) {
      const text = latin(redact(String(value ?? "").slice(0, 2000))).replace(/ +/g, " ").trim();
      return text.length > max ? `${text.slice(0, max - 3)}...` : text;
    },
  };
}

// Splits into pages at line or word breaks.
export function paginate(text, max) {
  const pages = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = [window.lastIndexOf("\n\n"), window.lastIndexOf("\n"), window.lastIndexOf(" ")].find((i) => i > max * 0.6) ?? max;
    pages.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return [...pages, rest];
}
