# Installation

Read [the risks](../README.md#read-this-first-the-risks) first. All commands here start in the project folder. `~/organics-ai-table` is only an example. Choose a place where the folder can stay, because the app remembers it.

- [1. Get the project](#1-get-the-project)
- [2. Check your Mac](#2-check-your-mac)
- [3. Firmware](#3-firmware)
- [4. Try the demo](#4-try-the-demo)
- [5. Settings](#5-settings)
- [6. The app](#6-the-app)
- [7. First start](#7-first-start)
- [8. Other computers](#8-other-computers)
- [Speech](#speech)
- [Updating](#updating)
- [When something does not work](#when-something-does-not-work)
- [Removing everything](#removing-everything)

## 1. Get the project

You need Apple's Command Line Tools for `git` and for the app: `xcode-select --install`

```sh
git clone https://github.com/organicspline/organics-ai-table.git ~/organics-ai-table
cd ~/organics-ai-table
```

There is nothing to install with npm. The project uses only what Node.js brings along.

## 2. Check your Mac

```sh
node bridge/table.mjs doctor
```

`doctor` only looks. It creates no access, writes nothing and does not open the display. `[ok]` is fine, `[note]` is open or optional, and `[problem]` has to be fixed. The line below it says how. On a new Mac it looks about like this:

```text
[ok] Node 24.0.0
[note] There are no settings yet
    Create them: node /Users/you/organics-ai-table/bridge/table.mjs setup
[note] The safety notice is not accepted yet, until then only the demo starts
    setup shows it after saving: node /Users/you/organics-ai-table/bridge/table.mjs setup
[ok] Display connected, serial number AA:BB:CC:DD:EE:FF
[ok] T3 Code 0.1.17 is running
[ok] Data folder of T3: /Users/you/.t3. Only setup tests whether T3 accepts access from it.
[note] Speech recognition lacks: mlx_whisper, ffmpeg, mlx-community/whisper-large-v3-turbo. Everything else works without it.
    If you want to speak to agents, setup shows the commands for it: node /Users/you/organics-ai-table/bridge/table.mjs setup
[note] The app "AI Table" with the display lock is missing, without it only the demo starts
    Build it: /Users/you/organics-ai-table/app-macos/build-app.sh

No problem found, but the display cannot start yet. The notes name what is missing.
```

A newer T3 Code gives a note, not a problem. Its interface is not documented, so a new version can break something here.

## 3. Firmware

A new display has the test firmware of the manufacturer on it. It has to be replaced once.

<!-- release -->
There is no finished firmware to download yet. Install ESP-IDF first and set `IDF_PATH`, see [firmware.md](firmware.md#building-it-yourself). Then build the firmware and write it:

```sh
firmware/build.sh image
node bridge/table.mjs flash --image firmware/build/public/organics-ai-table.bin
```

## 4. Try the demo

```sh
node bridge/table.mjs demo
```

Eight made-up agents appear. Tap "Client project" and hold "Approve" to practice. Nothing runs, whatever you choose. Every tile and every page says "Demo". The demo needs neither T3 Code nor settings, and it has no lock. End it with Ctrl+C.

Are several displays connected? Then name the right one: `node bridge/table.mjs demo --serial AA:BB:CC:DD:EE:FF`

## 5. Settings

```sh
node bridge/table.mjs setup
```

T3 Code has to be running, and the display has to be connected. `setup` asks for the language and the name of this Mac on the display. It finds the display and the data folder of T3 Code itself and asks only if there are several displays.

To find the right folder, it lets T3 Code issue an access that can only read, shows it to T3 Code on this Mac and revokes it right away. It ends by itself after 2 minutes in any case. This happens before anything is saved. [More on this](network.md#access-to-t3-code)

Nothing is saved until you type `yes`. After that the safety notice appears. Read it, and type `ACCEPT` if you agree. You can also do that later:

```sh
node bridge/notice.mjs --accept
```

If T3 Code keeps its data in another place, name it: `T3CODE_HOME=~/t3-data node bridge/table.mjs setup`

You can run `setup` again at any time. It keeps what you have switched off.

## 6. The app

```sh
app-macos/build-app.sh
```

This builds "AI Table.app" into `~/Applications`. It is built on your Mac, so you need no developer account.

The app contains the display lock and starts the program in this folder. It remembers two paths: the project folder and Node. If you move the folder, or remove this Node, build the app again. An update of Node through Homebrew is fine.

You can name another folder: `app-macos/build-app.sh ~/Desktop`. But `doctor` and `start` look only in `~/Applications` and `/Applications`.

## 7. First start

Open "AI Table" from `~/Applications`. If the notice is not accepted yet, a window shows it now. Then tap the display. The Mac asks for Touch ID or your password, and the list appears.

The app does not start by itself when you log in. If you want that, add it in the system settings of macOS under login items.

You can also start it in a terminal and end it with Ctrl+C:

```sh
node bridge/table.mjs start
```

This way it does not survive every update of Node: if Homebrew deletes the old version, the display stops at the next renewal of its access, after 7.5 hours at the latest. Start it again then. The app does not have this problem.

## 8. Other computers

Link the computers in T3 Code first. Then:

```sh
node bridge/table.mjs peers
```

It asks for each computer. Type `yes` only for those where the display may approve commands and start agents. Restart the app afterwards. This needs the Tailscale app in `/Applications` and a running connection. [More on this](permissions.md#other-computers)

## Speech

Optional, and only on Macs with an Apple chip. `setup` shows three commands and explains what they load: about 200 MB of Python packages and a model with 1.6 GB, and in addition ffmpeg and uv through Homebrew. It does not run them. The Python packages are fixed to a version and a date, the rest is always the newest. We have not run these commands exactly as they are shown.

Without them only the buttons for speaking are missing. Reading aloud works on every Mac.

A recording is at most one minute long. You always see the text before it is sent.

## Updating

There is no automatic update and no message about new versions.

1. Quit the app.
2. Look at what changed in [CHANGELOG.md](../CHANGELOG.md), then run `git pull` in the project folder.
3. Build the app again: `app-macos/build-app.sh`
4. If the display says that it does not match the app, write the new firmware as in [step 3](#3-firmware).

## When something does not work

Run `node bridge/table.mjs doctor` first. The log of the last start:

```sh
tail -n 20 ~/Library/Logs/organics-ai-table.log
```

| What you see | Cause and way out |
|---|---|
| No display found | Try another cable. Many only charge, and the Mac cannot tell that apart from a missing display. |
| "Display not usable" in the log | Another program has the port open, for example a serial monitor. Quit it, or unplug the display and plug it in again. |
| "disconnected" on the display | The Mac has sent nothing for 15 seconds. Open the app, and check that T3 Code is running. |
| "The display and the Mac app do not match" | Firmware and program have different versions. Update both. Until then nothing you press counts. |
| T3 Code "accepts access from none of the data folders" | Quit T3 Code, open it again and repeat `setup`. If the data is somewhere else, name the folder with `T3CODE_HOME=`. |
| The display stays locked although the finger was right | Lock the Mac and unlock it once. macOS had reported a lock that never happened. |
| A computer is missing | "Computers" in the menu of the display says whether it is not confirmed or not reachable. |
| A command is locked that you want to approve | Approve it in T3 Code. If the rule is wrong, open an issue with the command, without private parts. |
| The app does not start | It names the reason in a window. Mostly the folder was moved or Node is gone. |

## Removing everything

1. Quit the app, or end `start` and `demo` with Ctrl+C. `flash` and `uninstall` refuse while something is running.
2. Do you want the old firmware back? Then write it now. The backups are in `~/Library/Application Support/Organics AI Table/backup`. See [firmware.md](firmware.md#going-back).
3. Run:

   ```sh
   node bridge/table.mjs uninstall
   ```

4. Delete the project folder last. The command is in it.

It first shows what will be deleted and what stays, and asks once. It has to be a person at a terminal, no option replaces the `yes`.

**Deleted:** the settings, the flash program, the app in `~/Applications` or `/Applications`, the log, left-over temporary files, the entries of this project in the keychain and its accesses in T3 Code on this Mac.

**Stays:**

- the firmware on the display
- the backups, unless you use `node bridge/table.mjs uninstall --with-backups`
- the access on other computers. `uninstall` lists them. [Revoke it there](permissions.md#revoking-access).
- an app that you built into another folder. It is named if macOS finds it.
- the project folder, Node and everything you installed yourself, for example for speech
- anything in these places that is not from this project

**A second copy of this project on the same Mac is hit too.** It uses the same settings, keychain entries, accesses, log and app. The same goes for a display on another computer that uses the T3 Code on this Mac.

If something could not be deleted, it is listed at the end with a way to do it by hand.

`uninstall` was tested with stand-ins for the keychain and T3 Code. It has not been run for real on a Mac with accesses yet.
