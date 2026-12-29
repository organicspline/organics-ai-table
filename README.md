# Organics AI Table

English | [Deutsch](README.de.md) | [Italiano](README.it.md) | [Español](README.es.md)

A small touch display next to your Mac that shows all your coding agents in [T3 Code](https://t3.codes). When one of them waits for you, you see it, read the command and approve or decline it with a finger.

> **Unofficial.** This is a hobby project. It is not affiliated with, endorsed by or maintained by T3 Tools, Inc. (T3 Code), Anthropic, OpenAI or Waveshare. It needs a Mac and T3 Code.

![The display with a list of agents. Each tile has a pixel figure, the project, the status and how long it has lasted.](docs/images/title.png)

The same list in other looks. You choose colors, figures, font and layout on the display.

| | |
|---|---|
| ![The list in the look: Cyber with Monsters.](docs/images/theme-monsters.png) | ![The list in the look: Jellyfish with Treats.](docs/images/theme-treats.png) |
| Cyber with Monsters | Jellyfish with Treats |
| ![The list in the look: Deep sea in the calm tone, with Space.](docs/images/theme-space.png) | ![The list in the look: Algae in the calm tone, with Sea.](docs/images/theme-sea.png) |
| Deep sea in the calm tone, with Space | Algae in the calm tone, with Sea |

- [What it can do](#what-it-can-do)
- [What it cannot do](#what-it-cannot-do)
- [Read this first: the risks](#read-this-first-the-risks)
- [What you need](#what-you-need)
- [Set it up with your agent](#set-it-up-with-your-agent)
- [Set it up by hand](#set-it-up-by-hand)
- [What the setup changes on your Mac](#what-the-setup-changes-on-your-mac)
- [Permissions and network](#permissions-and-network)
- [Using it](#using-it)
- [Help](#help)
- [Removing it](#removing-it)
- [Contributing](#contributing)
- [Licenses](#licenses)

## What it can do

- **Show** up to 36 agents from this Mac and, if you confirm them, from your other computers: project, status, how long, and which subagents work for them.
- **Approve and decline** commands and file changes. You see the full command first, and to approve you have to hold the button.
- **Answer** questions with options, **stop** one agent or all, **send** short messages, **continue** after a usage limit.
- **Speak** a message or a new task. The Mac turns it into text, and you read the text before it goes out. This part is optional.
- **Lock itself** and open again with Touch ID or the password of the Mac.

| | |
|---|---|
| ![List of agents with the tabs Waiting, Active and Recent, and the buttons Filter and Menu.](docs/images/list.png) | ![An open request with the full command and the buttons Approve and Decline.](docs/images/approval.png) |
| The list. Agents that wait for you have a frame. | A request. Approving needs a long press. |
| ![A request that is locked, with the reason and the button Open on the Mac.](docs/images/locked.png) | ![A question from an agent with its options as buttons.](docs/images/question.png) |
| Too risky for the display: only on the computer. | A question with its options. |

Every agent has a figure. It works, waits, stumbles, celebrates or dozes, depending on what the agent does.

![The three figures of the set Monsters, moving in the states working, waiting, done, error and idle.](docs/images/figures.gif)

There are six sets of figures. [All figures with their names and states](docs/figures.md)

## What it cannot do

- It does not replace T3 Code. There is no chat history and no keyboard for free text.
- It runs only while the Mac is awake and T3 Code is running. The agents themselves go on without it.
- It works only with a Mac as host. Windows and Linux computers can appear in the list, but the display cannot be connected to them.
- It supports only this one display model.
- It knows nothing about what a command really does. It only compares the text of the command with a list of rules.

Not tried yet: a fresh Mac account from start to end, a Mac with an Intel chip, and more than one display of this model. The Italian and Spanish texts were translated by AI models, and no native speaker has read them. Corrections are welcome.

## Read this first: the risks

**An approval on the display runs a real command on your computer, or on another one you confirmed, with your rights there.**

- **Tests and builds run project code.** `npm test` can do everything that the project tells it to do: delete files, push, send data. The rules see only the words `npm test`.
- **Installing packages runs code of strangers.** `npm install` can start scripts that the packages bring along. They can do everything you can do.
- **Git hooks run too.** `git commit` and `git push` start the hooks of the project, even if you switched off running programs with `run: false`.
- **`write: false` is not a full write lock.** It locks file changes and commands such as `mkdir` or `mv`. Tests, builds, installations and Git can still write.
- **Only `vercel` and scripts whose name begins with `deploy` count as a deploy.** `build:deploy` counts as a build, and so does a `build` script that also publishes something. `deploy: false` does not lock these.
- **The rules do not check where symbolic links lead.** A link inside the project can lead to a file outside of it.
- **Git can throw work away.** `git reset --hard` in the project can be approved on the display.
- **Messages and answers are not checked by the rules.** An agent that may already do everything in T3 will just act on them. Only new tasks always start with asking first.
- **Whoever stands at the unlocked display can approve commands and start agents.**
- **The rules are a safety net, not a guarantee.** They can have mistakes.
- **The interface of T3 Code is not documented and can change at any time.** This version was tested with T3 Code 0.1.17.

What helps:

1. Keep the display lock and choose a short sleep time. The display locks itself when it goes to sleep, 10 minutes after the last touch unless you change it. "Always on" switches that off.
2. Use it only in your own network and with [Tailscale](https://tailscale.com). Never make the port of T3 Code reachable from the internet for this.
3. Switch off what you do not need. This part of the settings file keeps the display from installing, pushing and deploying, and from starting new tasks:

   ```json
   {
     "features": { "newTask": false },
     "approvals": { "install": false, "push": false, "deploy": false }
   }
   ```

   [All switches](docs/permissions.md)
4. In doubt, quit the app "AI Table". From then on the display can do nothing, and its access to T3 Code on this Mac is revoked. Agents that already run go on, and so does a "Continue at ..." that you have set. Accesses to other computers stay valid until they end or you revoke them there. [More on revoking](docs/permissions.md#revoking-access)

## What you need

- **The display:** Waveshare ESP32-S3-Touch-LCD-4.3C, 4.3 inches, 800 x 480, with 16 MB flash. SKU 33630 has a case, 33799 does not. [Page of the manufacturer](https://docs.waveshare.com/ESP32-S3-Touch-LCD-4.3C)
- **A USB-C cable that carries data.** Some cables only charge.
- **A Mac with macOS.** Tested on one Mac with an Apple chip and macOS 27.
- **[T3 Code](https://t3.codes)** on this Mac. Tested version: 0.1.17.
- **Node.js 24** or newer, from [nodejs.org](https://nodejs.org).
- **Apple's Command Line Tools**, for `git` and to build the small app with the display lock: `xcode-select --install`
- Optional: Tailscale for other computers. For speech an Apple chip, Homebrew and about 3 GB of space. [What it loads](docs/install.md#speech)

The finished firmware is loaded from the [releases](https://github.com/organicspline/organics-ai-table/releases) of this project and checked with a fixed checksum. If you would rather build it yourself, see [docs/firmware.md](docs/firmware.md#building-it-yourself).

## Set it up with your agent

Give this to a coding agent on your Mac:

```text
Help me set up https://github.com/organicspline/organics-ai-table on this Mac. First read AGENTS.md and README.md on GitHub and explain the risks to me. Then ask me where the project folder should stay, and clone it there. Follow the skill table-setup, start with "node bridge/table.mjs doctor", and ask me before you install, save or build anything.
```

Four steps are yours: accepting the safety notice, writing the firmware, confirming other computers and deleting everything. Each one asks you to type a word in a terminal, or to press a button in a window. An agent should tell you the command and not type the word for you.

## Set it up by hand

Short version. Every step with its output and what to do if it fails: [docs/install.md](docs/install.md)

1. Open T3 Code and plug in the display. Install Apple's Command Line Tools if they are missing: `xcode-select --install`. Then get the project and check your Mac. `doctor` changes nothing.

   ```sh
   git clone https://github.com/organicspline/organics-ai-table.git ~/organics-ai-table
   cd ~/organics-ai-table
   node bridge/table.mjs doctor
   ```

2. Write the firmware to the display. The command loads it, makes a backup of what was on the display and asks before it writes. That takes about 2 to 3 minutes, most of it for the backup.

   ```sh
   node bridge/table.mjs flash
   ```

3. Try it with made-up agents. T3 Code is not involved, and nothing runs. End it with Ctrl+C.

   ```sh
   node bridge/table.mjs demo
   ```

4. Answer a few questions, then read and accept the safety notice.

   ```sh
   node bridge/table.mjs setup
   ```

5. Build the app and open it.

   ```sh
   app-macos/build-app.sh
   open ~/Applications/"AI Table.app"
   ```

6. Tap the display and put your finger on the Touch ID sensor of the Mac, or type your password there.

Other computers that are linked in T3 Code stay out until you confirm each one with `node bridge/table.mjs peers`. Instead of the app, `node bridge/table.mjs start` runs the display in a terminal. The app has to be built for that too, because the display lock is in it.

## What the setup changes on your Mac

| What | Where |
|---|---|
| Settings | `~/Library/Application Support/Organics AI Table/config.json` |
| Firmware backups, 16 MB each | the folder `backup` next to it. Every flash makes a new one, and nothing deletes the old ones. |
| Flash program of Espressif | the folder `tools` next to it |
| The app | `~/Applications/AI Table.app`, built on your Mac |
| Log of the last start | `~/Library/Logs/organics-ai-table.log` |
| Access to T3 Code on this Mac | valid for 8 hours, renewed while the app runs, revoked when you quit it |
| Access to other computers | only after you confirm them, in the keychain of your Mac |

Nothing starts by itself when you log in. There is no background service, no administrator password and no account. The display stores only its look, the sleep time and the language.

## Permissions and network

- **Settings can only take away.** Seven features and seven kinds of approval can be switched off. What the rules lock stays locked whatever you set. [docs/permissions.md](docs/permissions.md)
- **The Mac decides, not the display.** The display sends only what you press, the sound of a recording and when it goes to sleep. The Mac checks every request again right before it approves it.
- **Nothing phones home.** No statistics, no search for updates. The project talks to T3 Code on this Mac and, over Tailscale, to computers you confirmed. The firmware uses neither Wi-Fi nor Bluetooth. [docs/network.md](docs/network.md) lists every address and how you can check it.
- **Speech stays on your Mac.** The recording is turned into text there and then deleted.
- Found a hole? Please report it in private: [SECURITY.md](SECURITY.md)

## Using it

- **Tap** a tile to open an agent. **Hold** a button with "(hold)" on it for about a second to approve, send or stop.
- **"Cannot be approved on the display"** means that the rules or your settings lock it. "Open on the Mac" brings you to the right place in T3 Code.
- **Later** skips a request. It stays open.
- **While the display is locked** it shows only how many agents are waiting. If one more needs you, it lights up for up to 20 seconds.
- **The clock symbol** sets the sleep time: 1, 5, 10, 30 or 60 minutes, or always on.

| | |
|---|---|
| ![List of the subagents of one agent with their status.](docs/images/subs.png) | ![Filter with buttons for each computer, projects and a small keyboard.](docs/images/filter.png) |
| Who is working for this agent. | Filter by computer and project. |
| ![Look menu with colors, tone, figures, font, corners, layout and language.](docs/images/look.png) | ![Choice of the time after which the display goes to sleep.](docs/images/sleep.png) |
| Colors, figures, font, layout and language. | When it goes to sleep. |
| ![Locked display with the number of waiting agents.](docs/images/lock.png) | ![Layout Large with six big tiles.](docs/images/layout-large.png) |
| Locked. No project names, no titles. | The layout "Large". The other one is "Technical". |

It speaks English (US and UK), German, Italian and Spanish. You change the language in the menu "Look". There you also choose one of six sets of figures, five color worlds and seven fonts. [All colors and fonts](docs/figures.md#colors-and-fonts)

These are the six sets. The three figures of a set stand for Claude, Codex and other agents:

![All 18 figures with their names, three in each of the six sets.](docs/images/figures.png)

## Help

Start with this. It changes nothing and names the next step for every problem:

```sh
node bridge/table.mjs doctor
```

| What you see | What helps |
|---|---|
| No display found | Try another USB cable. Some only charge. |
| "disconnected" on the display | Is the app open? Is T3 Code running? The last lines of the log say more. |
| The display and the app do not match | Update both: this folder, then the firmware. |
| The app says that the project folder is gone | You moved the folder. Build the app again in the new place. |
| `start` in a terminal stops working after an update of Node through Homebrew | Start it again. The app does not have this problem. |
| Anything else | [docs/install.md](docs/install.md#when-something-does-not-work) |

This is a hobby project without promised support. You can [open an issue](https://github.com/organicspline/organics-ai-table/issues), but nobody can say when an answer comes.

**A security scanner calls this project dangerous?** That can happen. The locking rules and their tests contain the forbidden commands as text, for example `rm -rf` and `sudo`. [What to look at instead](SECURITY.md#when-a-scanner-raises-an-alarm)

## Removing it

Quit the app first. If you want the old firmware back, write it now with `node bridge/table.mjs flash --restore` and the full path of the backup, its name alone is not enough. The backups are in `~/Library/Application Support/Organics AI Table/backup`. [How to go back](docs/firmware.md#going-back)

Then run:

```sh
node bridge/table.mjs uninstall
```

It shows a list and deletes only after you typed `yes`. The backups stay unless you add `--with-backups`. Delete the project folder last, because the command is in it. If there is a second copy of this project on the same Mac, it loses its settings and access too. [Details](docs/install.md#removing-everything)

## Contributing

Corrections of translations, new figures and reports of commands that are judged wrongly help most. [CONTRIBUTING.md](CONTRIBUTING.md)

## Licenses

The code is under the [Apache License 2.0](LICENSE). Fonts, drivers and other parts keep their own licenses, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [NOTICE](NOTICE). Changes between versions: [CHANGELOG.md](CHANGELOG.md)

It comes without any warranty, as sections 7 and 8 of the license say. You use it at your own risk.

All product names belong to their owners and are used only to say what this project works with.
