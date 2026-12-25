# Permissions

What the display may do is decided on the Mac, in three steps:

1. The **display lock**. While it is locked, nothing you press counts.
2. The **rules** in [bridge/rules.mjs](../bridge/rules.mjs). They allow only what they recognize. Everything else is locked.
3. Your **settings**. They can take away more, and never allow what the rules lock.

Right before an approval goes to T3 Code, the Mac reads the request again and checks all three once more. If the command has changed since you saw it, nothing is approved.

- [Settings file](#settings-file)
- [Features](#features)
- [Kinds of approval](#kinds-of-approval)
- [What is always locked](#what-is-always-locked)
- [What the switches do not stop](#what-the-switches-do-not-stop)
- [Examples](#examples)
- [The display lock](#the-display-lock)
- [Other computers](#other-computers)
- [Revoking access](#revoking-access)

## Settings file

`~/Library/Application Support/Organics AI Table/config.json`. `setup` creates it, and you can edit it with any text editor. Quit the app first and open it again afterwards, then your changes count.

A mistake in the file keeps the display from starting. The message names the key or the line. Unknown keys and keys that are there twice count as mistakes too, so a typo never opens anything by accident. Only you can read the file. If its rights are too open, the next start corrects them.

| Key | Default | Meaning |
|---|---|---|
| `version` | `1` | Version of this format. |
| `language` | `"en-US"` | `en-US`, `en-GB`, `de`, `it` or `es`. The Look menu of the display changes it too. |
| `serial` | `null` | Serial number of your display. `setup` fills it in. Only this display is used. |
| `t3Home` | `null` | Data folder of T3 Code. `null` means `~/.t3`. |
| `whisperPath` | `null` | Path of the program `mlx_whisper`. `null` searches for it. |
| `voiceName` | `null` | macOS voice for reading aloud. `null` takes one that fits the language. |
| `devices` | `{}` | Short names for computers, at most 12 characters: `{ "name in T3": "Office" }` |
| `features` | all `true` | See [Features](#features). |
| `approvals` | all `true` | See [Kinds of approval](#kinds-of-approval). |
| `peers` | `[]` | Confirmed computers. Use `node bridge/table.mjs peers` to add one. |
| `noticeAccepted` | `0` | `1` after a person has accepted the safety notice. |
| `presets` | `null` | Your own quick messages, at most 7, each with `name` (26 characters) and `text` (2600 characters). `null` takes the built-in ones. |

## Features

All are on by default.

| Switch | With `false` |
|---|---|
| `features.approve` | Requests are shown, but can only be approved on the computer. |
| `features.answer` | Questions are shown, but can only be answered on the computer. |
| `features.stop` | No stopping, neither one agent nor all. |
| `features.send` | No messages, no quick messages, no continuing after a limit, and no spoken reason when you decline. |
| `features.newTask` | No new tasks and no second opinion from another agent. |
| `features.voice` | No recording and no reading aloud. New tasks are gone too, because they can only be spoken. |
| `features.peers` | Only this Mac. Confirmed computers are not connected. |

Declining always works, with a plain no or one of the fixed reasons. With `approve`, `answer`, `stop`, `send` and `newTask` all off, the display only shows and declines, and the language cannot be changed on it either.

New tasks and second opinions always start with asking before every change, whatever rights the last agent in that project had.

## Kinds of approval

Every command that the rules allow belongs to one or more kinds. **All of its kinds have to be on.** If a kind is unclear, the command only passes while every switch is on.

| Switch | What belongs to it |
|---|---|
| `approvals.read` | Reading files and searching in named files: `ls`, `cat`, `grep` |
| `approvals.write` | Changing files in the project, `mkdir`, `cp`, `mv`, `rm` for single files, writing into a file with `>`. Also Git commands that change files, such as `git checkout`, `git merge`, `git pull` and `git reset`. Formatters need `run` as well. |
| `approvals.run` | Tests, builds and checks: `npm test`, `npm run build`, `node --test`, `pytest`, `cargo build` |
| `approvals.install` | Installing packages into the project: `npm install`. Needs `run` as well, because packages bring their own scripts. Only `npm` with `--ignore-scripts` does without. |
| `approvals.git` | All allowed Git commands except push: `git status`, `git commit`, `git fetch`, `git merge` |
| `approvals.push` | `git push` to `origin` or `upstream`, without force |
| `approvals.deploy` | `vercel`, and scripts named `deploy`, `deploy:...`, `deploy-...` or `deploy.x`. The scripts need `run` as well. `build:deploy` and `start:deploy` need only `run`. |

Two commands in one line need the kinds of both. `ls && npm test` needs `read` and `run`.

## What is always locked

No setting changes this. Among others:

- `sudo` and `doas`
- `git push --force`, deleting or renaming branches on the server, other Git addresses, skipping hooks with `--no-verify`
- deleting folders (`rm -rf`), deleting with patterns (`rm *.log`), deleting the project
- paths outside of the project, as far as the text of the command shows it
- `.env`, keys, tokens and files whose names look like credentials
- changes to files that run later or steer agents, for example `package.json`, `.github/`, `CLAUDE.md` or Git hooks
- searching whole folders with `grep -r` or `rg` without a file type, because that can read files with credentials
- unknown programs, such as `curl`, `docker`, `make`, `python3 script.py` or `node script.js`
- commands with `$(...)`, backticks, background jobs or patterns that the shell would fill in
- a line that both writes a file and runs project code
- requests that are too long or cannot be shown exactly as they are

You can still approve these in T3 Code on the computer.

## What the switches do not stop

The rules read the text of a command. They do not know what happens when it runs.

- **`run`** allows whatever the project code does. A test that pushes, deletes or sends something is still a test.
- **`run: false`** does not stop Git hooks. `git commit` and `git push` start the ones that the project already has.
- **`write: false`** does not stop tests, builds, installations and Git from writing. It locks what the rules recognize as writing.
- **`deploy: false`** knows only `vercel` and the script names in the table above. If your `build` script publishes something, or a push starts a deploy on a server, switch off `run` or `push`.
- **Symbolic links** are not resolved. A link in the project can lead outside.
- **`git`** includes commands that throw away work. `git branch -D` needs only `git`, `git reset --hard` needs `git` and `write`.
- **Messages and answers** are not checked. An agent acts on them with the rights it has in T3 Code. If a thread there has full access, it does not ask, and nothing shows up on the display for approval.
- **Reading** gives the agent the content of the file. File names that look like credentials are locked, but a password in a file with a harmless name is not recognized.

## Examples

Leave out what you do not want to change. A missing key has its default.

Only watching, declining and stopping:

```json
{
  "features": { "approve": false, "answer": false, "send": false, "newTask": false, "voice": false }
}
```

Reading and local Git from the display, everything else on the computer:

```json
{
  "features": { "send": false, "newTask": false },
  "approvals": { "write": false, "run": false, "install": false, "push": false, "deploy": false }
}
```

These show only the part to change. Keep the other lines of your file, above all `serial`.

An agent can prepare the answers for `setup` in a file. It may switch things off, never on, and it cannot accept the safety notice or confirm computers:

```json
{
  "language": "en-GB",
  "deviceName": "Studio",
  "approvals": { "deploy": false },
  "save": false
}
```

```sh
node bridge/table.mjs setup --answers answers.json
```

With `"save": false` it only shows what would be saved.

## The display lock

- Touch ID or the password of the Mac opens it. The Mac asks, and the display only shows a hint. There is no code to type on the display.
- It locks when the display goes to sleep, when the Mac locks, when the display is unplugged and when the app starts.
- The sleep time is 10 minutes after the last touch by default. You can choose 1, 5, 10, 30 or 60 minutes, or "Always on". The display measures this time itself and then tells the Mac to lock.
- **Always on** means: as long as the Mac is unlocked, everyone who stands at the display can approve commands and start agents.
- While it is locked, the Mac sends only the number of waiting agents and the language. Names and titles are deleted from the display.
- The demo has no lock, because it cannot do anything.

macOS has no documented way to ask whether the screen is locked. The app uses two undocumented ones at the same time. If macOS changed both, the display would no longer notice that the Mac is locked. The sleep time would still work.

## Other computers

Computers that are linked in T3 Code do not appear by themselves. Confirm each one at a terminal, then restart the app:

```sh
node bridge/table.mjs peers
```

From then on the display can approve commands and start agents there too. The connection goes only over Tailscale, and only if the expected computer answers. It needs the Tailscale app in `/Applications`.

To remove one, delete its id from `peers` in the settings file. The app notices this within about 30 seconds and disconnects it. Its access stays in the keychain and is still valid on the other computer, so revoke it there too.

## Revoking access

**Fastest: quit the app "AI Table"** with Cmd+Q, or press Ctrl+C where `start` runs. That ends the connection at once, stops everything the display can do and revokes the access on this Mac. The agents themselves go on. A "Continue at ..." that you set on the display stays in T3 Code. Cancel it there: open the thread and choose "Cancel auto-resume" in the banner about the usage limit. The name comes from the source code of T3 Code, we have not tried it.

**In T3 Code:** open Settings, then "Sharing & access", and look for "Authorized clients". Revoke "Organics AI Table". Do this if the app was killed or the Mac lost power. Otherwise that access ends by itself after 8 hours. The names in the menu come from the source code of T3 Code and can differ in your version.

**For another computer:** revoke "Organics AI Table" in T3 Code on that computer. That is the only place where it really ends. Several entries with this name can belong to different displays.

**Withdrawing the acceptance of the notice:** set `noticeAccepted` to `0` in the settings file **and quit the app**. A running app reads this only when it renews its access, and that can take up to 7.5 hours.

**Everything:** [remove the project](install.md#removing-everything).
