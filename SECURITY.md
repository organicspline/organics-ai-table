# Security

This project can approve commands and start agents on your computers. A mistake in it can do real harm, so reports are very welcome.

## Reporting a problem

Please use only the [private form on GitHub](https://github.com/organicspline/organics-ai-table/security/advisories/new). You also find it in this repository under "Security and quality", then "Report a vulnerability". Do not open a public issue for it.

Helpful are:

- what an attacker or a wrong command can achieve
- the exact command or steps, tried only in a project made for testing
- version or commit, macOS and T3 Code

This is a hobby project. There is no promised time for an answer and no reward. Only the newest version gets fixes.

## What counts

- A command that should be locked can be approved on the display. Please send the exact text of the command.
- Something can be triggered while the display is locked.
- The display or another computer makes the Mac do more than the lists in [bridge/t3.mjs](bridge/t3.mjs) and [bridge/peers.mjs](bridge/peers.mjs) allow.
- An access to T3 Code gets into a log, a file, the list of processes or to a wrong address.
- `flash` writes without a complete backup or without a yes.
- `uninstall` deletes something that does not belong to this project.

## Known limits

[docs/permissions.md](docs/permissions.md#what-the-switches-do-not-stop) explains the first three.

- Tests, builds and Git hooks run code of the project. Nobody checks what it does.
- Symbolic links are not resolved.
- Messages, answers and spoken tasks are not checked by the rules.
- Whoever stands at the unlocked display can use it.
- A program that already runs with your user account can change the settings and this program, read the keychain entries and use T3 Code itself. The display lock does not protect against that.
- An agent that opens a terminal of its own could type `yes` or `ACCEPT`. The program can only check that there is a terminal, not who sits at it.
- Whoever answers on port 3773 of your Mac sees the accesses to T3 Code. `setup` and `peers` show one that can only read, for 2 minutes at most. The app shows one that can operate, for 8 hours at most. While it pairs with a confirmed computer, it also shows one that can manage other accesses, for 2 minutes at most. `doctor` shows none. See [docs/network.md](docs/network.md#access-to-t3-code).
- The interface of T3 Code is not documented. After an update of T3 Code, a request could look different from what this program expects. What it does not recognize is locked.
- On the display and when reading aloud, texts that look like passwords or tokens are replaced by "[hidden]". This works by patterns and can miss some.

## Something is wrong right now

Quit the app "AI Table". That stops everything the display can do, at once. Then [revoke the access](docs/permissions.md#revoking-access). The agents themselves go on, so stop those in T3 Code. A "Continue at ..." that you set on the display stays in T3 Code too. Cancel it there: open the thread and choose "Cancel auto-resume" in the banner about the usage limit. The name comes from the source code of T3 Code, we have not tried it.

## When a scanner raises an alarm

Tools that scan skills and repositories, for example skillspector, can rate this project as critical. The reason is mostly this: [bridge/rules.mjs](bridge/rules.mjs), its tests and the documents contain the forbidden commands and file names as text, because they lock them. Look at these places yourself:

| Question | Where |
|---|---|
| What can it do in T3 Code? | [bridge/t3.mjs](bridge/t3.mjs), `createActions`, and for linking other computers [bridge/peers.mjs](bridge/peers.mjs), `pair` |
| What may be approved? | [bridge/rules.mjs](bridge/rules.mjs), and its test [bridge/rules.test.mjs](bridge/rules.test.mjs) |
| Where does it connect to? | [docs/network.md](docs/network.md), with a command to check it |
| Which programs does it start? | the `import` lines with `node:child_process` in `bridge/` |
| What does the app do? | [app-macos/main.applescript](app-macos/main.applescript), [app-macos/guard.swift](app-macos/guard.swift) |
| What does it delete? | [bridge/uninstall.mjs](bridge/uninstall.mjs), with the question before it |
| What comes from others? | [firmware/tools/fetch-vendor.sh](firmware/tools/fetch-vendor.sh) and `ESPTOOL` in [bridge/flash.mjs](bridge/flash.mjs), both with checksums |

There are no npm packages and no install scripts.
