# Organics AI Table

[English](README.md) | Deutsch | [Italiano](README.it.md) | [Español](README.es.md)

Ein kleines Touch-Display neben deinem Mac, das alle deine Coding-Agenten in [T3 Code](https://t3.codes) zeigt. Wartet einer auf dich, siehst du es, liest den Befehl und gibst ihn mit dem Finger frei oder lehnst ihn ab.

> **Inoffiziell.** Das ist ein Hobbyprojekt. Es gehört nicht zu T3 Tools, Inc. (T3 Code), Anthropic, OpenAI oder Waveshare und wird von ihnen weder unterstützt noch betreut. Du brauchst einen Mac und T3 Code.

![Das Display mit einer Liste von Agenten. Jede Kachel zeigt eine Pixelfigur, das Projekt, den Status und die Dauer.](docs/images/title.png)

Dieselbe Liste in anderen Looks. Farben, Figuren, Schrift und Aufbau wählst du am Display.

| | |
|---|---|
| ![Die Liste im Look: Cyber mit Monster.](docs/images/theme-monsters.png) | ![Die Liste im Look: Qualle mit Naschen.](docs/images/theme-treats.png) |
| Cyber mit Monster | Qualle mit Naschen |
| ![Die Liste im Look: Tiefsee im ruhigen Ton, mit Weltall.](docs/images/theme-space.png) | ![Die Liste im Look: Algen im ruhigen Ton, mit Meer.](docs/images/theme-sea.png) |
| Tiefsee im ruhigen Ton, mit Weltall | Algen im ruhigen Ton, mit Meer |

Die verlinkten Seiten sind auf Englisch, die Bilder auch. Weicht diese Übersetzung ab, gilt der [englische Text](README.md).

- [Was es kann](#was-es-kann)
- [Was es nicht kann](#was-es-nicht-kann)
- [Lies das zuerst: die Gefahren](#lies-das-zuerst-die-gefahren)
- [Was du brauchst](#was-du-brauchst)
- [Mit deinem Agenten einrichten](#mit-deinem-agenten-einrichten)
- [Von Hand einrichten](#von-hand-einrichten)
- [Was die Einrichtung auf deinem Mac ändert](#was-die-einrichtung-auf-deinem-mac-ändert)
- [Rechte und Netz](#rechte-und-netz)
- [Bedienung](#bedienung)
- [Hilfe](#hilfe)
- [Entfernen](#entfernen)
- [Mitmachen](#mitmachen)
- [Lizenzen](#lizenzen)

## Was es kann

- **Anzeigen:** bis zu 36 Agenten von diesem Mac und, wenn du sie bestätigst, von deinen anderen Rechnern. Du siehst Projekt, Status, Dauer und welche Unteragenten für sie arbeiten.
- **Freigeben und ablehnen:** Befehle und Dateiänderungen. Du siehst zuerst den ganzen Befehl, und zum Freigeben musst du den Knopf halten.
- **Antworten** auf Fragen mit Auswahl, einen Agenten oder alle **stoppen**, kurze Nachrichten **senden**, nach einem Nutzungslimit **weitermachen**.
- **Sprechen:** eine Nachricht oder eine neue Aufgabe. Der Mac macht daraus Text, und du liest ihn, bevor er rausgeht. Dieser Teil ist freiwillig.
- **Sich sperren** und mit Touch ID oder dem Passwort des Macs wieder öffnen.

| | |
|---|---|
| ![Liste der Agenten mit den Reitern Waiting, Active und Recent und den Knöpfen Filter und Menu.](docs/images/list.png) | ![Eine offene Anfrage mit dem ganzen Befehl und den Knöpfen Approve und Decline.](docs/images/approval.png) |
| Die Liste. Agenten, die auf dich warten, haben einen Rahmen. | Eine Anfrage. Zum Freigeben musst du lange drücken. |
| ![Eine gesperrte Anfrage mit dem Grund und dem Knopf Open on the Mac.](docs/images/locked.png) | ![Eine Frage eines Agenten mit mehreren Antworten als Knöpfe.](docs/images/question.png) |
| Zu riskant fürs Display: nur am Rechner. | Eine Frage mit ihren Antworten. |

Jeder Agent hat eine Figur. Sie arbeitet, wartet, stolpert, jubelt oder döst, je nachdem, was der Agent gerade tut.

![Die drei Figuren des Sets Monster in Bewegung: arbeitet, wartet, fertig, Fehler und Leerlauf.](docs/images/figures.gif)

Es gibt sechs Sets von Figuren. [Alle Figuren mit Namen und Zuständen](docs/figures.md)

## Was es nicht kann

- Es ersetzt T3 Code nicht. Es gibt keinen Chatverlauf und keine Tastatur für freien Text.
- Es läuft nur, solange der Mac wach ist und T3 Code läuft. Die Agenten selbst arbeiten auch ohne das Display weiter.
- Es braucht einen Mac als Gastgeber. Rechner mit Windows und Linux können in der Liste stehen, aber das Display lässt sich dort nicht anschließen.
- Es unterstützt nur dieses eine Display-Modell.
- Es weiß nicht, was ein Befehl wirklich tut. Es vergleicht nur den Text des Befehls mit einer Liste von Regeln.

Noch nicht ausprobiert: ein frisches Mac-Konto von Anfang bis Ende, ein Mac mit Intel-Chip und mehr als ein Display dieses Modells. Die italienischen und spanischen Texte haben KI-Modelle übersetzt, und niemand mit dieser Muttersprache hat sie gelesen. Korrekturen sind willkommen.

## Lies das zuerst: die Gefahren

**Eine Freigabe am Display führt einen echten Befehl auf deinem Rechner aus, oder auf einem anderen, den du bestätigt hast, und zwar mit deinen Rechten dort.**

- **Tests und Builds führen Projektcode aus.** `npm test` kann alles, was das Projekt ihm vorgibt: Dateien löschen, pushen, Daten senden. Die Regeln sehen nur die Wörter `npm test`.
- **Beim Installieren von Paketen läuft fremder Code.** `npm install` kann Skripte starten, die die Pakete mitbringen. Sie können alles, was du kannst.
- **Auch Git-Hooks laufen.** `git commit` und `git push` starten die Hooks des Projekts, selbst wenn du das Ausführen von Programmen mit `run: false` abgeschaltet hast.
- **`write: false` ist keine vollständige Schreibsperre.** Es sperrt Dateiänderungen und Befehle wie `mkdir` oder `mv`. Tests, Builds, Installationen und Git können weiterhin schreiben.
- **Als Deploy zählen nur `vercel` und Skripte, deren Name mit `deploy` beginnt.** `build:deploy` zählt als Build, ebenso ein `build`-Skript, das nebenbei etwas veröffentlicht. `deploy: false` sperrt beides nicht.
- **Die Regeln prüfen nicht, wohin symbolische Links führen.** Ein Link im Projekt kann zu einer Datei außerhalb führen.
- **Git kann Arbeit wegwerfen.** `git reset --hard` im Projekt lässt sich am Display freigeben.
- **Nachrichten und Antworten werden nicht von den Regeln geprüft.** Ein Agent, der in T3 schon alles darf, handelt einfach danach. Nur neue Aufgaben starten immer so, dass der Agent erst fragt.
- **Wer am entsperrten Display steht, kann Befehle freigeben und Agenten starten.**
- **Die Regeln sind ein Sicherheitsnetz, keine Garantie.** Sie können Fehler haben.
- **Die Schnittstelle von T3 Code ist nicht dokumentiert und kann sich jederzeit ändern.** Diese Fassung wurde mit T3 Code 0.1.17 getestet.

Was hilft:

1. Lass die Display-Sperre an und wähle eine kurze Schlafzeit. Das Display sperrt sich, wenn es schlafen geht: 10 Minuten nach der letzten Berührung, außer du stellst eine andere Zeit ein. "Immer an" schaltet das ab.
2. Nutze es nur in deinem eigenen Netz und mit [Tailscale](https://tailscale.com). Mach den Port von T3 Code dafür nie aus dem Internet erreichbar.
3. Schalte ab, was du nicht brauchst. Dieser Teil der Einstellungsdatei verhindert, dass am Display Installationen, Pushes und Deploys freigegeben und neue Aufgaben gestartet werden:

   ```json
   {
     "features": { "newTask": false },
     "approvals": { "install": false, "push": false, "deploy": false }
   }
   ```

   [Alle Schalter](docs/permissions.md)
4. Im Zweifel beende die App "AI Table". Ab dann kann das Display nichts mehr tun, und sein Zugang zu T3 Code auf diesem Mac wird widerrufen. Agenten, die schon laufen, machen weiter, ebenso ein "Um ... weiter", das du gesetzt hast. Zugänge zu anderen Rechnern bleiben gültig, bis sie ablaufen oder du sie dort widerrufst. [Mehr zum Widerrufen](docs/permissions.md#revoking-access)

## Was du brauchst

- **Das Display:** Waveshare ESP32-S3-Touch-LCD-4.3C, 4,3 Zoll, 800 x 480, mit 16 MB Flash. SKU 33630 hat ein Gehäuse, 33799 nicht. [Seite des Herstellers](https://docs.waveshare.com/ESP32-S3-Touch-LCD-4.3C)
- **Ein USB-C-Kabel, das Daten überträgt.** Manche Kabel laden nur.
- **Einen Mac mit macOS.** Getestet auf einem einzigen Mac mit Apple-Chip und macOS 27.
- **[T3 Code](https://t3.codes)** auf diesem Mac. Getestete Version: 0.1.17.
- **Node.js 24** oder neuer, von [nodejs.org](https://nodejs.org).
- **Apples Command Line Tools** (Befehlszeilen-Werkzeuge), für `git` und um die kleine App mit der Display-Sperre zu bauen: `xcode-select --install`
- Freiwillig: Tailscale für andere Rechner. Zum Sprechen ein Apple-Chip, Homebrew und etwa 3 GB Platz. [Was dafür geladen wird](docs/install.md#speech)

Die fertige Firmware kommt aus den [Veröffentlichungen](https://github.com/organicspline/organics-ai-table/releases) dieses Projekts und wird mit einer festen Prüfsumme geprüft. Wenn du sie lieber selbst baust, steht der Weg in [docs/firmware.md](docs/firmware.md#building-it-yourself).

## Mit deinem Agenten einrichten

Gib das einem Coding-Agenten auf deinem Mac:

```text
Hilf mir, https://github.com/organicspline/organics-ai-table auf diesem Mac einzurichten. Lies zuerst AGENTS.md und README.md auf GitHub und erkläre mir die Gefahren. Frag mich dann, wo der Projektordner bleiben soll, und klone ihn dorthin. Folge dem Skill table-setup, beginne mit "node bridge/table.mjs doctor" und frag mich, bevor du etwas installierst, speicherst oder baust.
```

Vier Schritte machst du selbst: den Sicherheitshinweis bestätigen, die Firmware schreiben, andere Rechner bestätigen und alles löschen. Bei jedem tippst du ein Wort im Terminal ein oder drückst einen Knopf in einem Fenster. Ein Agent soll dir den Befehl nennen und das Wort nicht für dich eintippen.

## Von Hand einrichten

Die kurze Fassung. Jeder Schritt mit seiner Ausgabe und dem, was bei Fehlern hilft: [docs/install.md](docs/install.md)

1. Öffne T3 Code und steck das Display an. Installiere Apples Command Line Tools, falls sie fehlen: `xcode-select --install`. Hol dir dann das Projekt und prüfe deinen Mac. `doctor` ändert nichts.

   ```sh
   git clone https://github.com/organicspline/organics-ai-table.git ~/organics-ai-table
   cd ~/organics-ai-table
   node bridge/table.mjs doctor
   ```

2. Schreib die Firmware auf das Display. Der Befehl lädt sie herunter, sichert den bisherigen Inhalt des Displays und fragt vor dem Schreiben. Das dauert etwa 2 bis 3 Minuten, das meiste davon für die Sicherung.

   ```sh
   node bridge/table.mjs flash
   ```

3. Probier es mit erfundenen Agenten aus. T3 Code ist nicht beteiligt, und nichts wird ausgeführt. Beenden mit Ctrl+C.

   ```sh
   node bridge/table.mjs demo
   ```

4. Beantworte ein paar Fragen, lies dann den Sicherheitshinweis und bestätige ihn.

   ```sh
   node bridge/table.mjs setup
   ```

5. Bau die App und öffne sie.

   ```sh
   app-macos/build-app.sh
   open ~/Applications/"AI Table.app"
   ```

6. Tipp auf das Display und leg den Finger auf den Touch-ID-Sensor des Macs, oder gib dort dein Passwort ein.

Andere Rechner, die in T3 Code verknüpft sind, bleiben außen vor, bis du jeden einzeln mit `node bridge/table.mjs peers` bestätigst. Statt der App kannst du das Display auch mit `node bridge/table.mjs start` in einem Terminal betreiben. Auch dafür muss die App gebaut sein, denn in ihr steckt die Display-Sperre.

## Was die Einrichtung auf deinem Mac ändert

| Was | Wo |
|---|---|
| Einstellungen | `~/Library/Application Support/Organics AI Table/config.json` |
| Sicherungen der Firmware, je 16 MB | der Ordner `backup` daneben. Jedes Schreiben legt eine neue an, und nichts löscht die alten. |
| Programm von Espressif zum Schreiben der Firmware | der Ordner `tools` daneben |
| Die App | `~/Applications/AI Table.app`, auf deinem Mac gebaut |
| Protokoll des letzten Starts | `~/Library/Logs/organics-ai-table.log` |
| Zugang zu T3 Code auf diesem Mac | 8 Stunden gültig, wird erneuert, solange die App läuft, und widerrufen, wenn du sie beendest |
| Zugang zu anderen Rechnern | erst nach deiner Bestätigung, im Schlüsselbund deines Macs |

Nichts startet von selbst, wenn du dich anmeldest. Es gibt keinen Hintergrunddienst, kein Administratorpasswort und kein Konto. Das Display speichert nur sein Aussehen, die Schlafzeit und die Sprache.

## Rechte und Netz

- **Einstellungen können nur wegnehmen.** Sieben Funktionen und sieben Arten von Freigaben lassen sich abschalten. Was die Regeln sperren, bleibt gesperrt, egal was du einstellst. [docs/permissions.md](docs/permissions.md)
- **Der Mac entscheidet, nicht das Display.** Das Display sendet nur, was du drückst, den Ton einer Aufnahme und wann es schlafen geht. Der Mac prüft jede Anfrage noch einmal, direkt bevor er sie freigibt.
- **Nichts wird nach Hause gemeldet.** Keine Statistik, keine Suche nach Updates. Das Projekt spricht mit T3 Code auf diesem Mac und über Tailscale mit Rechnern, die du bestätigt hast. Die Firmware nutzt weder WLAN noch Bluetooth. [docs/network.md](docs/network.md) nennt jede Adresse und wie du das nachprüfen kannst.
- **Was du sprichst, bleibt auf deinem Mac.** Die Aufnahme wird dort in Text umgewandelt und dann gelöscht.
- Lücke gefunden? Bitte melde sie vertraulich: [SECURITY.md](SECURITY.md)

## Bedienung

- **Tipp** auf eine Kachel, um einen Agenten zu öffnen. **Halte** einen Knopf mit "(halten)" etwa eine Sekunde, um freizugeben, zu senden oder zu stoppen.
- **"Gesperrt am Display"** heißt, dass die Regeln oder deine Einstellungen es sperren. "Am Mac öffnen" bringt dich an die richtige Stelle in T3 Code.
- **Später** überspringt eine Anfrage. Sie bleibt offen.
- **Solange das Display gesperrt ist**, zeigt es nur, wie viele Agenten warten. Braucht dich ein weiterer, geht es für bis zu 20 Sekunden an.
- **Das Uhrsymbol** stellt die Schlafzeit ein: 1, 5, 10, 30 oder 60 Minuten, oder immer an.

| | |
|---|---|
| ![Liste der Unteragenten eines Agenten mit ihrem Status.](docs/images/subs.png) | ![Filter mit Knöpfen für jeden Rechner, Projekten und einer kleinen Tastatur.](docs/images/filter.png) |
| Wer für diesen Agenten arbeitet. | Nach Rechner und Projekt filtern. |
| ![Menü Look mit Farben, Ton, Figuren, Schrift, Ecken, Aufbau und Sprache.](docs/images/look.png) | ![Auswahl der Zeit, nach der das Display schlafen geht.](docs/images/sleep.png) |
| Farben, Figuren, Schrift, Aufbau und Sprache. | Wann es schlafen geht. |
| ![Gesperrtes Display mit der Zahl der wartenden Agenten.](docs/images/lock.png) | ![Aufbau Groß mit sechs großen Kacheln.](docs/images/layout-large.png) |
| Gesperrt. Keine Projektnamen, keine Titel. | Der Aufbau "Groß". Der andere heißt "Technik". |

Es spricht Englisch (USA und Großbritannien), Deutsch, Italienisch und Spanisch. Die Sprache änderst du im Menü "Look". Dort wählst du auch eines von sechs Figurensets, fünf Farbwelten und sieben Schriften. [Alle Farben und Schriften](docs/figures.md#colors-and-fonts)

Das sind die sechs Sets. Die drei Figuren eines Sets stehen für Claude, Codex und andere Agenten:

![Alle 18 Figuren mit ihren Namen, drei in jedem der sechs Sets.](docs/images/figures.png)

## Hilfe

Fang damit an. Es ändert nichts und nennt zu jedem Problem den nächsten Schritt:

```sh
node bridge/table.mjs doctor
```

| Was du siehst | Was hilft |
|---|---|
| Kein Display gefunden | Probier ein anderes USB-Kabel. Manche laden nur. |
| "getrennt" auf dem Display | Ist die App offen? Läuft T3 Code? Die letzten Zeilen des Protokolls sagen mehr. |
| Display und App passen nicht zusammen | Bring beide auf den neuen Stand: erst diesen Ordner, dann die Firmware. |
| Die App sagt, dass der Projektordner fehlt | Du hast den Ordner verschoben. Bau die App am neuen Ort noch einmal. |
| `start` im Terminal geht nach einem Node-Update über Homebrew nicht mehr | Starte es neu. Die App hat dieses Problem nicht. |
| Etwas anderes | [docs/install.md](docs/install.md#when-something-does-not-work) |

Das ist ein Hobbyprojekt ohne zugesagten Support. Du kannst [ein Issue öffnen](https://github.com/organicspline/organics-ai-table/issues), aber niemand kann sagen, wann eine Antwort kommt.

**Ein Sicherheitsscanner nennt dieses Projekt gefährlich?** Das kann vorkommen. Die Sperrregeln und ihre Tests enthalten die verbotenen Befehle als Text, zum Beispiel `rm -rf` und `sudo`. [Worauf du stattdessen achten solltest](SECURITY.md#when-a-scanner-raises-an-alarm)

## Entfernen

Beende zuerst die App. Willst du die alte Firmware zurück, schreib sie jetzt mit `node bridge/table.mjs flash --restore` und dem ganzen Pfad der Sicherung, der Name allein reicht nicht. Die Sicherungen liegen in `~/Library/Application Support/Organics AI Table/backup`. [So geht es zurück](docs/firmware.md#going-back)

Führ dann das hier aus:

```sh
node bridge/table.mjs uninstall
```

Es zeigt eine Liste und löscht erst, nachdem du `yes` eingetippt hast. Die Sicherungen bleiben, außer du hängst `--with-backups` an. Lösch den Projektordner zuletzt, denn der Befehl liegt darin. Gibt es auf demselben Mac eine zweite Kopie dieses Projekts, verliert auch sie ihre Einstellungen und Zugänge. [Einzelheiten](docs/install.md#removing-everything)

## Mitmachen

Am meisten helfen Korrekturen an Übersetzungen, neue Figuren und Hinweise auf Befehle, die falsch eingestuft werden. [CONTRIBUTING.md](CONTRIBUTING.md)

## Lizenzen

Der Code steht unter der [Apache License 2.0](LICENSE). Schriften, Treiber und andere Teile behalten ihre eigenen Lizenzen, siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) und [NOTICE](NOTICE). Änderungen zwischen den Versionen: [CHANGELOG.md](CHANGELOG.md)

Es gibt keine Gewährleistung, siehe Abschnitte 7 und 8 der Lizenz. Du nutzt es auf eigenes Risiko.

Alle Produktnamen gehören ihren Eigentümern und stehen hier nur, um zu sagen, womit dieses Projekt funktioniert.
