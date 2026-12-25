# Firmware

The firmware is the program on the display. It draws what the Mac sends and reports what you press. It has no access, decides nothing and has no network.

- [Before you start](#before-you-start)
- [Building it yourself](#building-it-yourself)
- [Writing it to the display](#writing-it-to-the-display)
- [What flash does](#what-flash-does)
- [When it was interrupted](#when-it-was-interrupted)
- [Going back](#going-back)
- [For developers](#for-developers)

## Before you start

This firmware is only for the **Waveshare ESP32-S3-Touch-LCD-4.3C**. The chip does not say which display it is in. `flash` checks the chip, the serial number and the 16 MB of memory, but it cannot tell apart two displays with the same chip. Look at the label. Models with a similar name, for example without the C, are something else.

You do not have to build anything. `node bridge/table.mjs flash` loads the finished firmware from the [releases](https://github.com/organicspline/organics-ai-table/releases) of this project and compares it with the checksum in `firmware/release.json`. If it does not match, nothing is written.

## Building it yourself

This is optional. You need [ESP-IDF](https://docs.espressif.com/projects/esp-idf/en/v5.5.5/esp32s3/get-started/index.html) v5.5.x, the development tools of Espressif. We use v5.5.5. It takes several GB and some time. The short version for macOS with [Homebrew](https://brew.sh), the linked page has the long one:

```sh
brew install cmake ninja dfu-util python3
mkdir -p ~/esp
cd ~/esp
git clone -b v5.5.5 --recursive https://github.com/espressif/esp-idf.git esp-idf-v5.5.5
cd esp-idf-v5.5.5
./install.sh esp32s3
```

Then in the folder of this project:

```sh
cd ~/organics-ai-table
export IDF_PATH=~/esp/esp-idf-v5.5.5
firmware/build.sh image
```

The first run also loads the display drivers of Waveshare and LVGL, about 18 MB. It takes exactly one version and compares every file with a fixed checksum. If something does not match, it stops and builds nothing.

At the end there is one file, and its SHA-256 on the screen: `firmware/build/public/organics-ai-table.bin`

The same source gave the same file in different folders on one Mac. The file that GitHub builds on Linux has the same size, but 65 bytes are different: a checksum of the debug information, and the two checksums at the end that depend on it. So the SHA-256 is another one.

## Writing it to the display

Quit the app first. Then:

```sh
node bridge/table.mjs flash
```

For a file that you built yourself:

```sh
node bridge/table.mjs flash --image firmware/build/public/organics-ai-table.bin
```

It takes about 2 to 3 minutes, most of it for the backup. On 24 December 2026 we tried it on a real display: backup, writing, a full restore, an interruption and the repair after it. On 25 December 2026 it was written once more, followed by setup and the first start with the app and Touch ID.

- **Do not put `caffeinate` in front of it.** `flash` then finds a second process with its own name, takes it for another flash and refuses.
- **It needs a person at a terminal.** There is no option that replaces the `yes`.
- **Do not unplug the display** while it writes.
- **You have another display than before?** Then run `node bridge/table.mjs setup` first and choose it. `flash` writes only to the display in your settings. Without settings it takes the only one connected, or asks.

## What flash does

1. It checks the file: both parts complete, right chip, right project.
2. It loads esptool 5.7.0 of Espressif, once, and compares it with a fixed checksum before every start.
3. The display restarts and stays dark. `flash` reads chip, serial number and memory size.
4. **It backs up all 16 MB** and lets the chip compare the copy. Without a complete backup nothing is written.
5. It shows what it will do. Up to here nothing has changed. Only `yes` goes on.
6. It writes, compares and restarts the display. The look and the language on it stay.

The backups are in `~/Library/Application Support/Organics AI Table/backup`. Every run makes a new one of 16 MB, also when you say no at the end. Nothing deletes old ones. Keep the first one, because it has the firmware of the manufacturer. A backup and the `.json` file next to it belong together. Without that file it is not accepted.

## When it was interrupted

This normally does not damage the display. It may stay dark, but as a rule you can write it again. Run the same command again.

If the display does not answer:

1. Hold down the button BOOT on the display.
2. Press RESET briefly. It is also called RST.
3. Let go of BOOT. The screen stays dark.
4. Run the command again. If the screen is still dark at the end, press RESET.

After an interruption the next backup may contain half a firmware. `flash` remembers this and names the backup from before as the way back.

## Going back

`flash` prints the full command at the end. It looks like this:

```sh
node bridge/table.mjs flash --restore ~/Library/"Application Support"/"Organics AI Table"/backup/2026-01-31-12-00-00-AABBCCDDEEFF.bin
```

The names of the files begin with date and time in UTC. A restore replaces everything on the display, also look and language. It makes a backup before that too. A backup goes only onto the display it came from.

## For developers

- `firmware/build.sh build` builds without the single file.
- `firmware/build.sh -p /dev/cu.usbmodemXXXX flash` writes straight to the display, **without a backup and without asking**. Quit the app first.
- `firmware/build.sh debug image` builds a test version that sends screenshots and accepts taps over USB. Do not use it every day: every program that can open the port can then tap for you while the display is unlocked. It lies in `firmware/build/public-debug`.
- Your own figures: write them like [figuren.txt](../firmware/looks/figuren.txt) and set `ORGANICS_EXTRA_LOOKS=<file>` when you build. The beginning of [looks.py](../firmware/looks/looks.py) explains the format.
- Texts of the firmware come from `locales/`, see [translations.md](translations.md).

If you pass on a firmware file, pass on [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), [NOTICE](../NOTICE), [LICENSE](../LICENSE) and the `*-OFL.txt` files from [firmware/main/fonts](../firmware/main/fonts) with it.
