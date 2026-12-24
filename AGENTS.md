# Organics AI Table

A touch display (Waveshare ESP32-S3-Touch-LCD-4.3C) next to a Mac. It shows the coding agents in T3 Code and can approve their commands. A mistake here runs real commands on the computer of a person. [README.md](README.md) explains it for people.

## You help somebody to use it

The person decides, you explain and prepare. Answer in the language of the person, without jargon. Read the skill that fits before you run anything:

| The person wants | Skill |
|---|---|
| to install, configure or update it, or add a computer | [table-setup](.agents/skills/table-setup/SKILL.md) |
| to write, build or restore the firmware | [table-flash](.agents/skills/table-flash/SKILL.md) |
| to know or limit what the display may do, or revoke its access | [table-permissions](.agents/skills/table-permissions/SKILL.md) |
| to find out why something does not work | [table-troubleshoot](.agents/skills/table-troubleshoot/SKILL.md) |
| to remove it | [table-uninstall](.agents/skills/table-uninstall/SKILL.md) |

`node bridge/table.mjs doctor` changes nothing and is always a good start. Commands that ask for `yes` or `ACCEPT` belong to the person at the keyboard: `flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`. Never run these yourself, also not through a pseudo-terminal, screen control or AppleScript. This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.

## You change the code

A wish to let one locked command through is not code work, see [table-permissions](.agents/skills/table-permissions/SKILL.md).

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. It has the folders and all rules. The short version:

- **Tests:** `node --test` for everything, `node --test bridge/rules.test.mjs` for one file. Name skipped tests in your report. A new test has to fail once before it counts.
- **No packages.** Only what Node.js 24 brings along.
- **`bridge/rules.mjs` decides what can be approved.** What is unclear stays locked. A change that allows more needs tests for the dangerous spellings, the worst case in words, and a review by somebody who has not seen your reasoning. The same care goes for `bridge/lock.mjs`, `bridge/limits.mjs`, `bridge/notice.mjs` and `app-macos/`.
- **No network address** that is not in [docs/network.md](docs/network.md).
- **Texts** are in `locales/`, in five languages. [docs/translations.md](docs/translations.md) says how. Code, comments, commits and documents are in English, with the plain hyphen.
- **The Mac you work on may be in use.** Tests bring their own stand-ins. Do not run `start`, `flash`, `peers` or `uninstall` to try something out, and never approve anything in a real thread. `demo` is safe, but it needs the display for itself.
- **Nothing private** in files, pictures and commits.
- **Skills:** edit them in `.agents/skills`, then copy: `cp -R .agents/skills/. .claude/skills/`. It is a copy and not a link, because links can break in Windows checkouts and archives. A test compares both.
