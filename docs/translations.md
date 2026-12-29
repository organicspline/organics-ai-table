# Translations

The display and the Mac app speak German, American English, British English, Italian and Spanish. The language is `language` in the settings file. It can also be changed on the display, in the Look menu.

## How it works

- Each language has one file: `locales/<language>.json`. `de` and `en-US` are written by hand together and decide what a text means. `en-GB` only holds what differs from `en-US`.
- `bridge/i18n.mjs` reads the files for everything on the Mac side. `{name}` in a text is a placeholder. Keep every placeholder; its position is free.
- Keys that start with `board.` are for the firmware. `node firmware/tools/gen-strings.mjs` turns them into `firmware/main/strings.h`. They use `%d` and `%s`, which must stay in the English order. After a change to such a key, generate the file again and rebuild the firmware.
- A text that depends on a number has two forms: `{ "one": "...", "other": "..." }`. "one" is for exactly 1, "other" for everything else, including 0.
- The Mac app has two kinds of English words of its own, in `app-macos/main.applescript`: a copy of the `app.*` texts for its windows, and the windows about a missing project folder or a missing Node. Without those two it cannot read these files. `app-macos/build-app.sh` also speaks English only.
- A language without a file, or a `board.*` key that is missing in the generator, falls back to English. The tests still ask for every key in every file except `en-GB`.

## Rules for the texts

- Translate the meaning, and look up where a key is used. Address the person informally.
- Many states have two texts: `.playful` for the layout Large, `.sober` for Technical. Keep them different in tone.
- Safety texts say exactly what the German and English ones say: everything about approving, declining, holding, stopping, locking, the notice (`notice.*`), the reasons (`rules.*`), confirming computers, "always on" and updating the firmware. If one does not fit, find a shorter clear wording, never an unclear abbreviation.
- Use one word per concept:

| Concept | German | English | Italian | Spanish |
|---|---|---|---|---|
| approve | freigeben | approve | approvare, "permesso" as status on a tile | aprobar, "permiso" as status on a tile |
| decline | ablehnen | decline | rifiutare | rechazar |
| stop | stoppen | stop | fermare | detener |
| hold | halten | hold | tieni premuto | mantén presionado |
| lock | sperren | lock | bloccare | bloquear |
| computer | Rechner | computer | computer | equipo, but "Dispositivos" as button and title |
| agent | Agent | agent | agente | agente |
| display | Display | display | display | pantalla |

- Spanish is meant for Spain and Latin America. That is why it says "equipo", and "tu Mac" instead of "el Mac" or "la Mac". Alone on a button, "Equipos" could mean teams, so the button and the title of that page say "Dispositivos".
- Use only the plain hyphen `-`.
- Places on the display are small. A status has 12 characters, a button 26. The tests check characters, bytes, pixel widths in every font, and that every font has the letters.

## Adding a language

1. Copy `locales/en-US.json` to `locales/<code>.json` and translate all texts.
2. Add the code to `LANGUAGES` in `bridge/i18n.mjs`.
3. Add a voice of macOS for reading aloud to `VOICES` in `bridge/voice.mjs`: the locale and the start of the name, as `say -v '?'` prints them. If that voice is not installed, macOS uses its system voice.
4. Add the name of the language, in that language, to `NAMES` in `firmware/tools/gen-strings.mjs`.
5. Check the Look menu in `firmware/main/ui.c`: the row of language buttons has room for five. The keyboard of the filter is QWERTZ for German and QWERTY for all others.
6. Run `node firmware/tools/gen-strings.mjs`, then `node --test`. The tests name every text that is missing, too long or not drawable. Some tests list the languages one by one and need the new one too.
7. Build the firmware with `firmware/build.sh`.
8. Have the safety texts translated back by somebody who has not seen the originals, and compare the meaning.

The generator refuses a language whose plural needs more than "exactly one" and "everything else". The firmware would need more forms for it.

## Back-translation check

On 2026-12-24 another model, Astra 6.3, translated 112 texts per language from Italian and Spanish back into German: the notice, the lock reasons, confirming computers, "always on", and the texts about approving, declining, holding, stopping, locking and updating the firmware. It worked blind, without the German or English originals. The results were then compared with `locales/de.json`. No text had a wrong meaning. Some were noted as unclear:

| Key | Language | Note | Outcome |
|---|---|---|---|
| `page.decline_plain` | it, es | sounds as if the agent rejects one particular reason | changed: the agent cannot receive a reason |
| `page.request_on_computer` | it | leaves open what cannot be shown | changed: names the request |
| `board.sleep_text.playful`, `.sober` | it, es | sounds like a counter of elapsed time, does not say when the display locks | changed: the display locks after this time without a touch |
| `rules.git_address`, `rules.package_address` | it, es | foreign to whom? | changed: foreign to the project |
| `rules.unclear_file` | it, es | is the content unclear, or which file it is? | changed: it is not clear which file it is |
| `rules.writes_and_runs` | it, es | does not say what is written and run | changed: names code |
| `rules.disconnected` | it, es | a request sounds like a device here | changed: connection lost for this request |
| `peers.confirm_unreadable` | it, es | sounds as if the computers themselves are read | changed: names the list of computers |
| `peers.confirm_saved` | it, es | the start of what? | changed: names the app |
| `peers.confirm_not_revoked` | it, es | the 2 minutes have no clear beginning | changed: access ends when its 2 minutes are up |
| `notice.failed` | it | sounds incomplete | changed: error while handling the notice |
| `rules.hooks`, `ignored_files`, `compares_folders`, `git_settings`, `git_hooks`, `shows_files`, `searches_folders`, `starts_script`, `deletes_files`, `deletes_folder`, `deletes_project`, `changes_folder` | it, es | the verb alone could be read as a request to do it | kept: the reason always follows "Cannot be approved on the display:" |
| `notice.text` | it, es | says that every approval runs everything in the project, "can run any code" would be more exact | kept: German and English say the same, and it is the more careful wording |
| `peers.confirm_question` | it, es | does not say what is being allowed | kept: the warning right above it says so |
| `board.unlock.playful`, `.sober` | it, es | does not name the Touch ID sensor | kept: German and English say the same |

The texts of the command `table.mjs` (`table.*`, `doctor.*`, `setup.*`, `demo.*`, `flash.*`, `uninstall.*`), the notice, the lock reasons, and `README.it.md` and `README.es.md` were checked on the evening of the same day. This time Claude Opus 5.6 translated them back blind, 295 texts per language and the two pages. The translations come from Claude too, so this check is less independent than the first one. The readers also noted what a native reader could misunderstand. No command was described as allowed that is locked, or the other way round. The most important changes:

| Text | Language | Note | Outcome |
|---|---|---|---|
| `uninstall.others`, `.others_unknown` | all | "their access" sounds like the access of the other computers | changed, also in German and English: this display keeps its access to them |
| `uninstall.hand_accesses` | it | sounds as if every access should be revoked | changed: only those with these names |
| `uninstall.shared` | it, es | does not say that the second copy loses its data | changed |
| `notice.not_accepted`, `notice.needs_terminal`, `doctor.notice_fix` | it | "non devono" can also mean "do not have to" | changed: forbidden |
| `flash.*`, `uninstall.row_tool` | es | "grabar" is also the word for recording the screen or the voice | changed: installing the firmware |
| `peers.no_longer_used`, `peers.confirm_off` | es | sounds as if the other computers were switched off | changed: the connection to them is off |
| `doctor.settings_fix` | it, es | leaves open what is never overwritten | changed: names the program and the file |
| README, symbolic links | all | "are not followed" sounds like a protection | changed, also in German and English: the rules do not check where they lead |
| README, holding | all | sounds as if declining needs a hold too | changed, also in German and English: only approving |
| `board.sleep_text.*` | it, es | does not mention that the password of the Mac unlocks too | kept: German and English say the same, the README names both |
| `notice.accept_button` | it, es | "Understood" is weaker than "I accept" | kept: German and English say the same |

On 2026-12-25 the 15 new or changed texts per language of the question layer and the large results were translated back blind by Claude Sonnet 5.6. No meaning was wrong. `head.stop_all_ask` in Spanish asks only "stop all?", without "really", because the longer form does not fit in every font.

On 2026-12-26 `button.stop_listed` got a new text with a number in every language. It was not translated back.

On 2026-12-29 `config.file_missing`, `uninstall.others`, `uninstall.others_unknown` and five passages of the READMEs changed in every language. They were not translated back.

`README.de.md` was compared with `README.md` sentence by sentence. In both checks, the changed texts were not translated back again. No native speaker has read the Italian and Spanish texts.
