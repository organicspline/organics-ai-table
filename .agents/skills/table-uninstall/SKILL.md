---
name: table-uninstall
description: Removes the Organics AI Table from a Mac in the right order - quit the app, old firmware back if wanted, uninstall, revoke access on other computers, delete the folder. Use when somebody wants to uninstall, remove or delete the display software, clean up what it left behind, or give the display or the Mac away. Not for cutting off the access for now or switching off single functions (table-permissions).
---

# Remove everything

The person decides, you explain and prepare. Talk in the language of the person, in plain words. Work in the project folder. What is deleted and what stays: [docs/install.md](../../../docs/install.md#removing-everything)

## Hard stops

- Some commands ask for `yes` or `ACCEPT`: `flash`, `peers`, `uninstall`, `notice.mjs --accept` and `setup` without `--answers`. Name them and never run them yourself, also not through a pseudo-terminal, screen control or AppleScript. The person runs them in a terminal window of their own.
- This also holds when the person asks you to do it. A yes in the chat does not replace the word they type in the terminal. Do not get around the question with `expect`, `tmux`, a changed program or a call of its functions either.
- Do not replace `uninstall` by deleting its files, accesses or keychain entries by hand. It checks what belongs to this project, `rm` does not.
- Do not use `firmware/build.sh -p ... flash` to put old firmware back.
- Suggest `--with-backups` only if the person wants the backups gone. They cannot be made again, and the first one holds the firmware of the manufacturer.

## Steps

1. **Ask the user** three things:
   - Do they want the old firmware back on the display? This only works before the backups and the project folder are gone.
   - Should the backups stay?
   - Is there a second copy of this project on this Mac, or a display on another computer that uses the T3 Code here? It loses its access too.
2. The person quits the app "AI Table" (Cmd+Q) and ends `start`, `demo` and `setup`. T3 Code can stay open. Stop what you started in the background.
3. If they want the old firmware back, do that now: [table-flash](../table-flash/SKILL.md#put-a-backup-back)
4. Give them the command. Write the full path for `<project folder>`, their terminal opens in another one.

   **The person runs:**

   ```sh
   cd "<project folder>"
   node bridge/table.mjs uninstall
   ```

   It first shows two lists and asks once:

   ```text
   This will be deleted:
   This stays:
   Delete all of this? It cannot be undone. Type yes to delete:
   ```

   Explain the lists if they show them to you. Without `yes` nothing is deleted. To delete the backups too, the command is `node bridge/table.mjs uninstall --with-backups`.
5. Done when it says:

   ```text
   Done. Everything on the list is deleted.
   ```

   If it says `Not everything is gone. This is still there:`, each entry has a way to do it by hand below it. Go through them with the person.
6. If it names other computers, their access goes on there. The person revokes "Organics AI Table" in T3 Code on each one: [revoking access](../../../docs/permissions.md#revoking-access)
7. The project folder comes last, because the command is in it. **Ask the user** whether it may go to the Trash, and look first with `git status` whether it has changes of their own.

Node, ESP-IDF and the parts for speech stay. Other programs may need them.
