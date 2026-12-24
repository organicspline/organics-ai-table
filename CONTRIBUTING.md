# Contributing

Thank you for looking into this. It is a hobby project of one person, made in spare time. **There is no promised support.** Issues and pull requests can stay unanswered for a long time, and some ideas will not fit. For anything bigger, please open an issue before you start.

Security problems belong only into the [private form](SECURITY.md).

## What helps most

- **Commands that are judged wrongly.** Above all those that are allowed and should not be. Report these in private.
- **Better translations.** Italian and Spanish were translated by AI models. [docs/translations.md](docs/translations.md)
- **New figures.** Draw them yourself. No mascots, logos or characters of others.
- **Reports from other Macs and T3 Code versions**, also when everything works.

Not planned for now: Windows or Linux as host, other displays, a login service, statistics of any kind.

## Working on it

You need a Mac and Node.js 24 or newer. There are no packages to install.

```sh
node --test
```

Some tests compile parts of the firmware on the Mac. They need ESP-IDF (`IDF_PATH`), Apple's Command Line Tools and the drivers from `firmware/tools/fetch-vendor.sh`. If something is missing, these tests are skipped, and the output says so. A run with skipped tests is not a full run.

`node bridge/table.mjs demo` shows a change on the display without T3 Code. Try real approvals only in a thread made for that, with harmless commands.

| Folder | What is in it |
|---|---|
| `bridge/` | The program on the Mac: rules, pages, connection to T3 Code, all commands |
| `app-macos/` | The app and the display lock |
| `firmware/` | The program on the display, figures and fonts |
| `locales/` | All texts |
| `docs/` | Instructions |

For the maintainer: [settings of the repository and steps of a release](docs/maintaining.md).

## Rules

- **No new dependencies.** Only what Node.js brings along.
- **Every new test has to fail once**, before the change or when you break the code. Otherwise nobody knows whether it tests anything.
- **The rules lock what is unclear.** Whoever allows a new command says what is the worst it can do, and adds tests for the dangerous spellings too.
- **Settings only take away.** No switch may allow what the rules lock.
- **No new network address** without an entry in [docs/network.md](docs/network.md).
- **Texts** belong into `locales/`, in all languages. Plain words, short sentences, the normal hyphen.
- **Nothing private** in code, pictures, tests and commits: no names of people or computers, serial numbers, addresses, tokens or real project titles. Use `AA:BB:CC:DD:EE:FF` and the data of the demo.
- Comments, commits and documents are in English.

If you used an AI model, that is fine. You are still responsible for the result, so read and test it.

With a contribution you agree that it is under the [Apache License 2.0](LICENSE). Everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md).
