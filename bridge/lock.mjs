// Lock of the display. The Mac decides, the board may only ask for a prompt or lock.
const PAUSE_MS = 3000;

export function createLock({ ask, onChange, i18n, say = () => {}, now = Date.now }) {
  let open = false;
  let asking = false; // the guard is showing its prompt
  let valid = false; // a yes to this prompt still counts
  let refusedAt = -Infinity;
  const set = (value) => {
    if (open === value) return;
    open = value;
    onChange(open);
  };
  const close = () => {
    valid = false;
    set(false);
  };
  return {
    get open() { return open; },
    close,
    fromBoard(line) {
      if (line === "@sleep") close();
      else if (line === "@touch" && !open && !asking && now() - refusedAt >= PAUSE_MS) {
        asking = valid = true;
        ask();
      }
    },
    fromGuard(line) {
      if (line === "locked") close();
      // The guard sends this once, before its "no".
      if (line === "unconfirmed") say(i18n.t("log.lock_unconfirmed"));
      if (!asking || (line !== "yes" && line !== "no")) return;
      const granted = line === "yes" && valid;
      asking = valid = false;
      if (granted) set(true);
      else refusedAt = now();
    },
  };
}

// Version of the lines in both directions, as in firmware/main/link.c.
export const PROTOCOL = 5;
// Every line of the board names its version: "@5 open 3", "#5 <audio>". Returns it without the number, or null if it must not count.
// Locking counts from any version. Another version is logged once, so make one check for each connection.
export function createVersionCheck({ i18n, say }) {
  let told = false;
  return (line) => {
    if (/^@(\d{1,4} )?sleep$/.test(line)) return "@sleep";
    const [, mark, version, rest] = /^([@#])(\d{1,4}) (.*)$/.exec(line) ?? [];
    if (Number(version) === PROTOCOL) return mark + rest;
    // Up to version 4 there was no number. Anything else is a log line or a piece of a line.
    if (!told && (mark || /^(@[a-z]{3}|#[\w+/]{4})/.test(line))) {
      told = true;
      say(i18n.t("log.other_version"));
    }
    return null;
  };
}

// Makes lines out of pieces of text. Lines that are too long are dropped whole.
export function createLineReader(onLine, max = 64) {
  let line = "";
  let tooLong = false;
  return (text) => {
    for (const c of text) {
      if (c === "\n") {
        if (!tooLong) onLine(line);
        line = "";
        tooLong = false;
      } else if (c !== "\r") {
        if (line.length < max) line += c;
        else tooLong = true;
      }
    }
  };
}
