# Network

Nothing phones home. There are no statistics, no search for updates and no account. This page names every address in the code, what goes there and when.

- [While the display runs](#while-the-display-runs)
- [Downloads that you start](#downloads-that-you-start)
- [Addresses that are only text](#addresses-that-are-only-text)
- [Access to T3 Code](#access-to-t3-code)
- [What does not use the network](#what-does-not-use-the-network)
- [Check it yourself](#check-it-yourself)

## While the display runs

| Address | When | What |
|---|---|---|
| `http://127.0.0.1:3773` | always | T3 Code on this Mac |
| `https://<computer>.<tailnet>.ts.net` | only for confirmed computers | T3 Code on that computer |
| `http://100.64.0.0/10`, the address range of Tailscale | only for confirmed computers | the same, without a name |

Addresses of other computers come from T3 Code on this Mac. Anything that does not have one of these two forms is ignored. Before an access is sent, the Mac asks Tailscale whether it is running and whether the address belongs to your network, and then the other computer for its id. With `http` the program itself does not encrypt. Tailscale does that on the way.

These paths are used at each of them:

| Path | Access needed | What for |
|---|---|---|
| `/.well-known/t3/environment` | no | id and version of T3 Code. `doctor` uses only this one. |
| `/api/auth/websocket-ticket/rpc` | yes | a ticket for the connection |
| `/ws`, as `ws://` or `wss://` | with the ticket | everything else: the list of agents, requests, answers and approvals |
| `/oauth/token` | one-time code | getting an access on another computer, only there |

Over this connection the Mac receives titles, commands, questions and answers of your agents. On its own it only reads, and it pairs with computers you confirmed. Everything else happens because you press something. [bridge/t3.mjs](../bridge/t3.mjs) holds the list: approve, decline, answer, stop, send, continue, start a task.

The project opens no port of its own. Nobody can connect to it from outside.

## Downloads that you start

| Address | When | What |
|---|---|---|
| `https://github.com/espressif/esptool/releases/download/v5.7.0/` | first `table.mjs flash` | the flash program of Espressif, about 60 MB on Apple chips, with a fixed checksum. Later runs use the saved copy. |
| `https://github.com/organicspline/organics-ai-table/releases/download/v0.1.0/organics-ai-table.bin` | `table.mjs flash` without a file of your own | the firmware for the display, about 1 MB, with the fixed checksum in `firmware/release.json` |
| `https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4.3C.git` | first `firmware/build.sh` | display drivers and LVGL, exactly commit `d3ad460`, about 18 MB, with a fixed checksum |

GitHub sends downloads on to a file server of its own, at the moment `release-assets.githubusercontent.com`.

`setup` downloads nothing. For speech recognition it shows you three commands that you can run yourself. They load from Homebrew, from `pypi.org` (mlx-whisper, about 200 MB) and from `huggingface.co` (the model `mlx-community/whisper-large-v3-turbo`, 1.6 GB). If Python 3.12 is missing, uv downloads that too. When the display runs mlx-whisper later, it does so with the setting `HF_HUB_OFFLINE=1`, so it does not look for a newer model.

If you install ESP-IDF to build the firmware, that has downloads of its own.

## Addresses that are only text

These appear in messages and are never opened by the program: `https://t3.codes`, `https://nodejs.org`, `https://brew.sh` and `https://docs.espressif.com/projects/esp-idf/en/v5.5.5/esp32s3/get-started/index.html`.

"Open on the Mac" opens a `t3code://` link. That is T3 Code on your Mac and not the network.

## Access to T3 Code

The project gets its accesses from the command `t3` on your Mac. All of them are shown only to the addresses above.

| Name in T3 Code | Created by | Rights | Valid for |
|---|---|---|---|
| Organics AI Table | app or `start` | read and operate | 8 hours, replaced after 7.5 hours, revoked at the end |
| Organics AI Table setup | `setup` | read | 2 minutes, revoked right away |
| Organics AI Table confirm | `peers` | read | 2 minutes, revoked right away |
| Organics AI Table pairing | app, when it pairs with a confirmed computer | read, operate and manage access | 2 minutes, revoked right away |
| Organics AI Table, on the other computer | app, after pairing | read and operate | as long as the other computer allows |

**Whoever answers on port 3773 of your Mac sees these accesses.** The program assumes that this is T3 Code. It checks no proof of that. If T3 Code is not running and another program on your Mac takes this port, that program gets the access. `setup` limits this to reading for 2 minutes. If it found several data folders of T3, it tries them one after the other, and each time a new access is shown. `peers` shows one like it. The app shows its access with the right to operate. While it pairs with a confirmed computer, it also shows one with the right to manage accesses, for 2 minutes at most. `doctor` creates no access at all.

The access for this Mac is only in memory and is passed on through a pipe, so it does not appear in the list of processes. Accesses to other computers are in the keychain. Treat them as readable for every program that runs with your user account.

T3 Code has no smaller right than "operate" for approving. It allows far more than the display offers: whoever has such an access can run commands with your user rights. Treat it like a password.

## What does not use the network

- **The display.** It is connected by USB. The firmware uses neither Wi-Fi nor Bluetooth, although the chip could do both.
- **Speech.** The sound goes over USB to the Mac. There `mlx_whisper` turns it into text and `say` of macOS reads aloud. The recording is deleted right after that, also when you quit in the middle. If the program is killed or the Mac loses power, the file can stay in the temporary folder. `uninstall` finds it.
- **The log.** `~/Library/Logs/organics-ai-table.log` stays on the Mac. It has names of computers, numbers of agents and kinds of actions, but no commands, titles or answers.

## Check it yourself

A test compares this page with the code. [bridge/network.test.mjs](../bridge/network.test.mjs) searches the source for the usual ways to open a connection and for fixed addresses. It fails when it finds one in another file, or an address that is missing here. It leaves out test files. It is no protection against someone who hides a connection.

Search the code for the usual ways to open a connection:

```sh
grep -rnE "fetch\(|WebSocket\(|https?://" bridge app-macos firmware/build.sh firmware/tools --include="*.mjs" --include="*.sh" --include="*.swift" --include="*.applescript"
```

Show the open connections while the display runs:

```sh
lsof -nP -i -a -p "$(pgrep -f 'bridge\.mjs --' | paste -sd, -)"
```

You should see only `127.0.0.1:3773`, and addresses of your tailnet if you confirmed computers. This shows one moment. A firewall that reports outgoing connections, such as Little Snitch or LuLu, shows them over time. The program appears there as `node`.
