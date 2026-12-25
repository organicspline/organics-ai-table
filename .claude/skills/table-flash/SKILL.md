---
name: table-flash
description: Puts the Organics AI Table firmware on the Waveshare display, or a backup back on it. Covers building it with ESP-IDF, the flash command, an interrupted write and a screen that stays dark afterwards. Use when somebody wants to flash, build, update or restore the firmware, or when display and Mac app do not match. Not for the Mac app and settings (table-setup), and not for ESP32 projects in general.
---

# Write the firmware

The person decides, you explain and prepare. Talk in the language of the person, in plain words. Work in the project folder. Details: [docs/firmware.md](../../../docs/firmware.md)

## Hard stops

- Some commands ask for `yes` or `ACCEPT`: `flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`. Name them and never run them yourself, also not through a pseudo-terminal, screen control or AppleScript. The person runs them in a terminal window of their own.
- This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.
- Do not use `firmware/build.sh -p ... flash`: no backup, no question. The same goes for `idf.py flash` and for calling esptool directly.
- Do not write a `debug` build for a user: it accepts taps over USB, so a program can press Approve.
- Do not put `caffeinate` in front of `flash`, it then refuses.
- Never stop a running `flash`, and never delete a backup. The first one holds the firmware of the manufacturer.

## Before you start

1. **Ask the user** to read the label: it has to be the Waveshare **ESP32-S3-Touch-LCD-4.3C**. The program cannot tell it apart from another display with the same chip. If the label says something else or nobody is sure, stop.
2. `node bridge/table.mjs doctor` has to show the display:

   ```text
   [ok] Display connected, serial number AA:BB:CC:DD:EE:FF
   ```

   If the settings name another display than the one connected, the person first chooses it with `setup`.

## Get the firmware file

The command below loads the finished firmware that [firmware/release.json](../../../firmware/release.json) names, and checks its checksum. So normally there is nothing to do here, go on with [Write it](#write-it).

Only if the person wants to build it from the source:

1. That needs ESP-IDF v5.5.x, several GB, and Homebrew to install it. Look whether `IDF_PATH` is set or `~/esp/esp-idf-v5.5.5` exists. If not, **ask the user** before you install it as in [docs/firmware.md](../../../docs/firmware.md#building-it-yourself).
2. **Ask the user** before the first build, because it downloads the display drivers. Then:

   ```sh
   export IDF_PATH=~/esp/esp-idf-v5.5.5
   firmware/build.sh image
   ```

The build is done when it exits with 0 and the last line is a SHA-256 with the path of `firmware/build/public/organics-ai-table.bin`. If a checksum does not match, stop and report it. Do not work around it.

## Write it

1. Tell the person what happens: the display goes dark, all 16 MB are backed up, a list appears, and only `yes` writes. The first time it also downloads esptool. The cable stays in. [More on this](../../../docs/firmware.md#what-flash-does)
2. The person quits the app "AI Table" and ends any demo.
3. Give them the command. Write the full path for `<project folder>`, their terminal opens in another one.

   **The person runs:**

   ```sh
   cd "<project folder>"
   node bridge/table.mjs flash
   ```

   Only for a firmware that was built here, **the person runs:**

   ```sh
   cd "<project folder>"
   node bridge/table.mjs flash --image firmware/build/public/organics-ai-table.bin
   ```

4. Help them to read the list before they answer:

   ```text
   This will be written:
   Write this to the display? Type yes to write:
   ```

Done when the person sees the first line. If the second one follows, let them keep it, it is the way back:

```text
Done. The display is written, compared and restarted. If the screen stays dark, press RESET.
The way back to what was on it before: node /Users/you/organics-ai-table/bridge/table.mjs flash --restore <backup.bin>
```

Then check with the demo, as in [table-setup](../table-setup/SKILL.md#4-demo).

## Put a backup back

The backups are in `~/Library/Application Support/Organics AI Table/backup`. The names begin with date and time in UTC. The oldest one of a display is normally the firmware of the manufacturer. A backup only fits the display it came from, and needs the `.json` file next to it. A restore also replaces look and language. The app has to be quit. **Ask the user** which one, and name date and file.

**The person runs:**

```sh
cd "<project folder>"
node bridge/table.mjs flash --restore ~/Library/"Application Support"/"Organics AI Table"/backup/<name>.bin
```

## If it stops in the middle

The display is not broken. The person runs the same command again. If the display does not answer, go through BOOT and RESET with them: [docs/firmware.md](../../../docs/firmware.md#when-it-was-interrupted). A backup made after an interruption can hold half a firmware, so use the one that `flash` names.
