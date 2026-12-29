# Changelog

All notable changes for users. Versions follow [Semantic Versioning](https://semver.org). Before 1.0 a minor version can also change how something works.

## 0.2.1 - 2026-12-29

- The button that stops all agents now says how many it stops, for example "Yes, stop all 7". Before, it spoke of a list, which sounded as if you could choose.
- `--help` after a command, for example `flash --help`, explains that command and runs nothing.
- `start` without settings names the command that creates them.
- `uninstall` names the place in T3 Code where you revoke an access as T3 Code does: "Sharing & access".
- The instructions say to plug in the display before the first check, where the backups are, and what to ask before the project is cloned.

The firmware is the same as in 0.2.0.

## 0.2.0 - 2026-12-25

- Declining and stopping all agents ask first, in a layer with an exclamation mark. To stop all, a tap on that question is enough, without holding.
- What you did is confirmed in large letters for two seconds. If something did not work, that stays until you tap it.
- "Not now" is called "Later" and also asks the agent to come back to it at the end.
- While the display is locked and somebody waits, it flashes three times quickly every minute. The button "Zz" turns that off until somebody new is waiting. It does not unlock anything.

The new layers need the new firmware. With the old one everything works as before.

## 0.1.0 - 2026-12-25

The first public version.

- Shows the agents of T3 Code on a Waveshare ESP32-S3-Touch-LCD-4.3C: a list with up to 36 agents, filters, subagents, last steps and last answers.
- Approves and declines requests, answers questions, stops agents, sends messages and starts new tasks, by touch or speech.
- Locking rules, switches for seven features and seven kinds of approval, and a display lock with Touch ID or the password of the Mac.
- A safety notice that a person must accept before the first start.
- One command, `table.mjs`, with `doctor`, `setup`, `demo`, `start`, `peers`, `flash` and `uninstall`.
- Other computers over Tailscale, each only after a confirmation on the Mac.
- Skills for coding agents that help with setup, firmware, permissions, problems and removal.
- Texts in English (US and UK), German, Italian and Spanish.
- Six sets of figures, five color worlds in two tones, seven fonts, two layouts.

Tested with T3 Code 0.1.17. The finished firmware is in the release, see [docs/firmware.md](docs/firmware.md).
