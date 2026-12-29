---
name: table-setup
description: Sets up the Organics AI Table on a Mac from start to finish - check, demo, settings, safety notice, app, first unlock - and adds other computers, speech or an update later. Use when somebody wants to install, set up, connect, configure or update the display for T3 Code. Not for writing or restoring firmware alone (table-flash), changing what the display may approve (table-permissions) or something that worked and stopped (table-troubleshoot).
---

# Set up the display

The person decides, you explain and prepare. Talk in the language of the person, in plain words. Work in the project folder. Details for each step: [docs/install.md](../../../docs/install.md)

## Hard stops

- Some commands ask for `yes` or `ACCEPT`: `flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`. Name them and never run them yourself, also not through a pseudo-terminal, screen control or AppleScript. The person runs them in a terminal window of their own.
- This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.
- The notice window of the app and Touch ID belong to the person too.
- Change settings only with `setup --answers`, except to repair a broken file, see table-troubleshoot. `noticeAccepted`, `peers` and switching anything back on belong to the person.
- Do not read or print accesses to T3 Code, and leave the keychain alone.
- Do not use `firmware/build.sh -p ... flash`. It writes without a backup and without asking.
- Practice only in the demo, never with real threads or requests of the person.

## Before you start

Only a Mac can be the host. On Windows or Linux, stop and say so. Such a computer can only appear in the list of a Mac. The person also needs T3 Code, open on this Mac, and the display on a USB cable that carries data.

Read [the risks](../../../README.md#read-this-first-the-risks) and explain them in your own words. The most important one: an approval on the display runs a real command with the rights of the person. **Ask the user** whether they want to go on.

## Steps

### 1. Get the project

1. If `xcode-select -p` fails, Apple's Command Line Tools are missing. Git and the app need them. **Ask the user**, then `xcode-select --install` opens a window for the person.
2. If `node --version` is missing or below 24, **ask the user** to install Node.js from nodejs.org.
3. **Ask the user** where the project folder may stay, because the app remembers the place. Then clone it as in [docs/install.md](../../../docs/install.md), unless you are already in it.

### 2. Check the Mac

```sh
node bridge/table.mjs doctor
```

It changes nothing. `[ok]` is fine, `[note]` is open or optional, `[problem]` has to be fixed, and the line below says how. **Ask the user** before each installation. Done when no line begins with `[problem]`. On a new Mac the end is:

```text
No problem found, but the display cannot start yet. The notes name what is missing.
```

`doctor` ends with exit code 1 if there is a problem. The words here are the English ones. `setup --answers` with a `language` already answers in that language, all other commands do so after saving.

### 3. Firmware

Neither `doctor` nor you can see which firmware is on the display. **Ask the user** whether the display has ever shown the list of agents or the demo of this project. If it has, go on with the demo. If it has not, or if they are not sure, follow [table-flash](../table-flash/SKILL.md) and come back. A new display has the firmware of the manufacturer, and our demo does not appear on it.

### 4. Demo

It runs until it is stopped, so start it in the background:

```sh
node bridge/table.mjs demo
```

```text
Demo data, no connection to T3
To practice, tap "Client project" on the display and hold "Approve". End with Ctrl+C.
```

**Ask the user** whether made-up agents appear and whether holding "Approve" worked. Nothing runs, whatever they choose. Then stop it with Ctrl+C or SIGTERM.

### 5. Settings

**Ask the user** for the language (`en-US`, `en-GB`, `de`, `it`, `es`), a name for this Mac on the display (at most 12 characters), and what the display should not be able to do. [table-permissions](../table-permissions/SKILL.md) helps with the last one.

They can answer the questions of `setup` themselves in a terminal, or you write the answers to a file in a temporary folder, outside of the project:

```json
{
  "language": "en-GB",
  "deviceName": "Studio",
  "features": { "newTask": false },
  "approvals": { "push": false, "deploy": false },
  "save": false
}
```

Always write `save`, without it `setup` asks for `yes` in a terminal. The other keys are optional. One more is `serial`, for when several displays are connected. The file can only switch off. `setup` refuses it with unknown keys, with `noticeAccepted` or `peers`, or when it would switch something back on. Look first:

```sh
node bridge/table.mjs setup --answers <file>
```

T3 Code has to be running: `setup` lets it issue an access that can only read, and revokes it right away. At the end you see:

```text
This will be saved:
Nothing is saved yet. If the person agrees, put "save": true into the answers file and run setup again.
```

Show the person that list. **Ask the user** whether it may be saved. After a yes set `"save": true` and run the same command again. Done when it says:

```text
Saved.
```

Delete the answers file.

### 6. Safety notice

`node bridge/notice.mjs` shows the text and changes nothing. Go through it with the person. The app shows it too, so they can accept there in step 8, or now:

**The person runs:**

```sh
cd "<project folder>"
node bridge/notice.mjs --accept
```

Write the full path for `<project folder>`, their terminal opens in another one. If they do not want to accept, stop here. The demo still works.

### 7. App

It contains the display lock. **Ask the user** before you build it into `~/Applications`:

```sh
app-macos/build-app.sh
```

```text
Done: /Users/you/Applications/AI Table.app
```

### 8. First start

**The person runs:** (or opens the app in Finder)

```sh
open ~/Applications/"AI Table.app"
```

Then they tap the display and unlock it with Touch ID or the password of the Mac. Done when the person sees their own agents and `doctor` ends with:

```text
No problem found. Notes name what is still open or optional.
```

Tell them three things at the end: the sleep time is behind the clock symbol, quitting the app stops everything the display can do (agents that already run go on, and so does a "Continue at ..."), and "Always on" leaves it open for everybody who stands there.

## Only if the person wants it

- **Other computers.** They have to be linked in T3 Code and reachable over Tailscale. Explain that the display can then approve commands and start agents there too. The app has to be restarted afterwards.

  **The person runs:**

  ```sh
  cd "<project folder>"
  node bridge/table.mjs peers
  ```

- **Speech.** Needs an Apple chip. `setup` prints three commands and what they load, about 3 GB. **Ask the user** before each one.
- **Update.** Follow [docs/install.md](../../../docs/install.md#updating). The person quits the app first. Show what is new in [CHANGELOG.md](../../../CHANGELOG.md) and **ask the user** before `git pull` and before you build the app again.
