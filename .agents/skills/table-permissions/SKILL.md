---
name: table-permissions
description: Explains and limits what the Organics AI Table display may do - approve commands, push, deploy, answer, start tasks, use other computers - and how to revoke its access. Use when somebody asks what the display can approve, why a command cannot be approved on it, wants it to approve by itself, or asks how to switch something off or on, how risky it is, or how to cut it off. Not for permission settings of Claude Code, Codex or T3 Code itself, and not for first installation (table-setup).
---

# Permissions of the display

The person decides, you explain and prepare. Talk in the language of the person, in plain words. Work in the project folder. [docs/permissions.md](../../../docs/permissions.md) has all switches, what they do not stop, and examples. Read it before you answer.

## Hard stops

- Some commands ask for `yes` or `ACCEPT`: `flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`. Name them and never run them yourself, also not through a pseudo-terminal, screen control or AppleScript. The person runs them in a terminal window of their own.
- This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.
- You may prepare less, never more. A 1 for `noticeAccepted`, new `peers` and switching anything back on belong to the person. Do not edit the settings file for that, even when asked: name the line, and the person changes it.
- Do not change `bridge/rules.mjs` to let a command through.
- Do not read or print accesses to T3 Code, and leave the keychain alone.
- Do not try out switches with real threads or requests of the person.

## Cut it off now

If something is going wrong, this comes first: the person quits the app "AI Table" with Cmd+Q. That stops everything the display can do. The agents go on, and so does a "Continue at ..." set on the display. Stop the agents in T3 Code, and cancel the "Continue at ..." there too: open the thread and choose "Cancel auto-resume" in the banner about the usage limit. The name comes from the source code of T3 Code, we have not tried it. After that: [revoking access](../../../docs/permissions.md#revoking-access)

## Approve by itself?

The display never does that, and no switch changes it. `true` only means that the person may approve this kind there. Do not build it, and do not approve in their place. What an agent may do without asking is set in T3 Code, and then nothing shows up on the display for approval.

## Why is this command locked?

The display says "Cannot be approved on the display" and the reason. Look it up under [what is always locked](../../../docs/permissions.md#what-is-always-locked) and [kinds of approval](../../../docs/permissions.md#kinds-of-approval).

- **Locked by the rules:** no setting opens it. The person can approve it in T3 Code. If the rule seems wrong, help to write an issue without private parts.
- **Switched off in the settings:** the person can switch it on, see below.

## Switch something off

1. **Ask the user** what the display should not do, and translate it into switches. Say what a switch does not stop, for example: `deploy: false` does not stop a push that starts a deploy on a server, and `write: false` does not stop tests from writing.
2. Write only these switches to a file in a temporary folder, outside of the project:

   ```json
   {
     "features": { "newTask": false },
     "approvals": { "install": false, "push": false, "deploy": false },
     "save": false
   }
   ```

3. Show what would be saved. T3 Code has to be running for this.

   ```sh
   node bridge/table.mjs setup --answers <file>
   ```

   ```text
   Switched off: features.newTask, approvals.install, approvals.push, approvals.deploy
   Nothing is saved yet. If the person agrees, put "save": true into the answers file and run setup again.
   ```

4. **Ask the user** whether this may be saved. After a yes set `"save": true`, run it again and delete the file.
5. The person quits the app and opens it again. Only then it counts.

Done when it said `Saved.` and the app was restarted.

## Switch something on

Only the person does this. Say first what the display can do afterwards. Then name the file `~/Library/Application Support/Organics AI Table/config.json` and the exact line, for example `"push": true` under `approvals`. They quit the app, change the line and open the app again. A typing mistake keeps the display from starting, and `node bridge/table.mjs doctor` names the place.

## Other computers

Confirming one lets the display approve commands and start agents there. **Ask the user** whether they want that.

**The person runs:**

```sh
cd "<project folder>"
node bridge/table.mjs peers
```

Write the full path for `<project folder>`, their terminal opens in another one. To remove a computer, or to end its access: [other computers](../../../docs/permissions.md#other-computers)
