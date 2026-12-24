// Where the lines of the board go, and what a new language sets off. Not in bridge.mjs, because that starts as soon as it is loaded.
import { saveLanguage } from "./config.mjs";
import { createLogFilter } from "./board.mjs";
import { createFilter } from "./filter.mjs";
import { createLineReader, createLock, createVersionCheck } from "./lock.mjs";
import { buildFrame } from "./state.mjs";

// One for each connection. Lines of another version reach nobody.
export function createBoardReader({ i18n, say, lock, filter, desk, sendNow }) {
  const check = createVersionCheck({ i18n, say });
  return createLineReader((sent) => {
    const line = check(sent);
    if (line === null) return;
    lock?.fromBoard(line);
    if (filter.fromBoard(line)) sendNow();
    else desk.fromBoard(line);
  }, 2048);
}

// For createDesk(). refill: only the demo has it, its texts stand in the store and have to be filled in again.
export const languageCallbacks = ({ refill, sendNow, path }) => ({
  saveLanguage: (code) => saveLanguage(code, { demo: Boolean(refill), path }),
  languageChanged: () => {
    refill?.();
    sendNow();
  },
});

// The line to the board: looks for it, opens it again after it was gone, and sends what it gets.
// frame(): the current list, or nothing while there is none. sent(line, arrived): after each list.
// reader(): one for each connection. gone(): the board is no longer there. fail(): the serial number is not one.
export function createLink({ openBoard, serial, frame, sent = () => {}, reader, gone = () => {}, fail, say, i18n: { t } }) {
  let board = null, pages = [], timer = null, repeat = [], stopped = false;
  function sendNow() {
    const line = board && frame();
    if (!line) return;
    const arrived = board.send(line);
    if (!arrived) sendSoon();
    sent(line, arrived);
  }
  const sendSoon = () => (timer ??= setTimeout(() => ((timer = null), sendNow()), 200));
  // Pages go first. While a line is still stuck, the rest follows in order.
  function sendPage(line) {
    if (line) pages.push(line);
    while (board && pages.length) {
      if (!board.send(pages[0])) return void setTimeout(sendPage, 15);
      pages.shift();
    }
  }
  // False when the serial number is none: then there is nothing to wait for.
  function connect() {
    if (board) return true;
    try {
      board = openBoard(serial, {
        onLog: reader(),
        onGone: () => {
          board = null;
          pages = [];
          gone();
          if (!stopped) say(t("log.board_gone"));
        },
      });
    } catch (error) {
      if (error.code === "serial") return fail(), false;
      say(t("log.board_unusable", { reason: error.code ?? t("log.reason_unknown") }));
    }
    if (board) {
      say(t("log.board_found", { port: board.port }));
      sendSoon();
    }
    return true;
  }
  return {
    sendNow, sendSoon, sendPage,
    dropPages: () => (pages = []),
    start() {
      if (!connect()) return;
      if (!board) say(t("log.board_missing"));
      repeat = [setInterval(connect, 3000), setInterval(sendNow, 5000)];
    },
    stop() {
      stopped = true;
      for (const each of repeat) clearInterval(each);
      clearTimeout(timer);
      board?.close();
    },
  };
}

// The link with the lock of the display. hosts[0] is this Mac. ask(): the guard shows its prompt, its answers go to lock.fromGuard.
// desk(): from createDesk(), made later because it sends through this link. log(text): what the display prints, only with showLog.
export function createLockedLink({ i18n, say, serial, openBoard, fail, host, hosts, keys, ask, desk, showLog = false, log }) {
  const { t } = i18n;
  let mustLock = false; // locking reaches the display even while T3 is gone
  let shown = -1;
  const isOpen = () => lock.open;
  const filter = createFilter({ hosts, isOpen });
  const link = createLink({
    i18n, say, serial, openBoard, fail,
    frame: () => (hosts[0].ready || mustLock) && buildFrame(hosts, { host, now: Date.now(), lock: lock.open ? 2 : 1, keyOf: keys.keyOf, filter, i18n }),
    sent: (line, arrived) => {
      if (arrived) mustLock = false;
      const { a, n } = JSON.parse(line);
      if (a.length !== shown && lock.open) say(t("log.sending", { count: a.length, total: n }));
      shown = a.length;
    },
    reader: () => {
      const read = createBoardReader({ i18n, say, lock, filter, desk: desk(), sendNow: link.sendNow }), print = createLogFilter(log);
      return (text) => {
        read(text);
        if (showLog) print(text);
      };
    },
    gone: () => {
      desk().lock();
      lock.close();
    },
  });
  const lock = createLock({
    i18n, say, ask,
    onChange: (open) => {
      say(t(open ? "log.unlocked" : "log.locked"));
      if (!open) {
        mustLock = true;
        link.dropPages();
        filter.reset();
        desk().lock();
      }
      link.sendNow();
    },
  });
  return { ...link, lock, filter, isOpen };
}
