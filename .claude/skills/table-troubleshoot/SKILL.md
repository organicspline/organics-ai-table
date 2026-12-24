---
name: table-troubleshoot
description: Finds out why the Organics AI Table display does not work, starting with a check that changes nothing. Use when the display is not found, says disconnected, stays dark or locked, shows no agents or misses a computer, when the app does not start, when speech fails, or when one of its commands says that something is still running. Not for a command that is locked on purpose (table-permissions), and not for problems of T3 Code without this display.
---

# Find the problem

The person decides, you explain and prepare. Talk in the language of the person, in plain words. Work in the project folder.

## Hard stops

- Some commands ask for `yes` or `ACCEPT`: `flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`. Name them and never run them yourself, also not through a pseudo-terminal, screen control or AppleScript. The person runs them in a terminal window of their own.
- This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.
- Do not get around the display lock or change `bridge/rules.mjs` to make something work.
- In the settings file, `noticeAccepted`, `peers` and switching anything back on belong to the person.
- Do not read or print accesses to T3 Code, and leave the keychain alone.
- Do not use `firmware/build.sh -p ... flash`, and never stop a running `flash`.
- Do not upload or post a log or the output of `doctor` without asking. They hold names of computers, paths and the serial number.
- Do not test with real threads or requests of the person. The demo is there for that.

## Steps

1. If the display does something it should not do, the person quits the app "AI Table" first (Cmd+Q). Then go on with [SECURITY.md](../../../SECURITY.md#something-is-wrong-right-now).
2. Look. Both commands change nothing:

   ```sh
   node bridge/table.mjs doctor
   tail -n 20 ~/Library/Logs/organics-ai-table.log
   ```

   Fix each `[problem]` from top to bottom, as the line below it says. The words are in the language of the settings, and exit code 1 means that there is a problem. The log is from the last start of the app. `start` in a terminal prints into that terminal, not into the log.
3. Compare what the person sees with the table in [docs/install.md](../../../docs/install.md#when-something-does-not-work).
4. If `doctor` finds no problem, split it. The person quits the app, then start the demo in the background, and stop it with Ctrl+C or SIGTERM:

   ```sh
   node bridge/table.mjs demo
   ```

   - Made-up agents appear: display, cable and firmware are fine. Look at T3 Code, the settings and the app.
   - Nothing appears: look at the cable, other programs that use the port, and the firmware with [table-flash](../table-flash/SKILL.md).
5. **Ask the user** before you install, save, build or restart anything. Change one thing, then run `doctor` again.

Done when the person says that it works, not when `doctor` is content: it does not open the display and does not test an access.

## The settings file is broken

`doctor` names the line or the key. `setup`, `demo` and `flash` refuse until it is right. Show the person the mistake and **ask the user** before you correct only that. Keep a copy.

If the mistake is in a switch, never just delete the line: a missing switch counts as on. Correct the name, and take `false` if it is unclear.

Do not suggest starting over before you have said that a new file switches everything back on that was off, and forgets the confirmed computers. List what was off, and switch it off again with `setup --answers`, see [table-permissions](../table-permissions/SKILL.md#switch-something-off).

## A command says that something is still running

```text
The display is already in use. Quit the app "AI Table", or end the other start or demo in its terminal with Ctrl+C.
```

The person quits the app and ends `start` or `demo`. If it says that a flash is running, wait. If nothing seems to run, look for a process that has one of these names in its command line. It can also be a wrapper such as `caffeinate`, or a demo that you left in the background:

```sh
pgrep -fl "AI Table|(start|bridge|table)\.mjs"
```

End only what you started. For everything else, **ask the user**.

## Nothing helps

Prepare an issue with the fields of [the form](../../../.github/ISSUE_TEMPLATE/bug.yml). Take out names, paths, serial numbers, addresses and project titles, and show the person the text. They decide whether it is sent. A security hole goes only through the private form in [SECURITY.md](../../../SECURITY.md#reporting-a-problem).
