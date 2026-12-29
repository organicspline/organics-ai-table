# Organics AI Table

[English](README.md) | [Deutsch](README.de.md) | Italiano | [Español](README.es.md)

Un piccolo display touch accanto al tuo Mac che mostra tutti i tuoi agenti di programmazione in [T3 Code](https://t3.codes). Quando uno di loro ti aspetta, lo vedi, leggi il comando e lo approvi o lo rifiuti con un dito.

> **Non ufficiale.** È un progetto per hobby. Non è affiliato a T3 Tools, Inc. (T3 Code), Anthropic, OpenAI o Waveshare, né approvato o gestito da loro. Servono un Mac e T3 Code.

![Il display con un elenco di agenti. Ogni riquadro ha una figura in pixel, il progetto, lo stato e la durata.](docs/images/title.png)

Lo stesso elenco con altri stili. Colori, figure, carattere e layout si scelgono sul display.

| | |
|---|---|
| ![L'elenco nello stile: Cyber con Mostri.](docs/images/theme-monsters.png) | ![L'elenco nello stile: Medusa con Dolcetti.](docs/images/theme-treats.png) |
| Cyber con Mostri | Medusa con Dolcetti |
| ![L'elenco nello stile: Abisso nel tono "Calmo", con Spazio.](docs/images/theme-space.png) | ![L'elenco nello stile: Alghe nel tono "Calmo", con Mare.](docs/images/theme-sea.png) |
| Abisso nel tono "Calmo", con Spazio | Alghe nel tono "Calmo", con Mare |

Le pagine collegate sono in inglese, e anche le immagini. Se questa traduzione dice qualcosa di diverso, vale il [testo inglese](README.md).

- [Che cosa sa fare](#che-cosa-sa-fare)
- [Che cosa non sa fare](#che-cosa-non-sa-fare)
- [Leggi prima questo: i rischi](#leggi-prima-questo-i-rischi)
- [Che cosa ti serve](#che-cosa-ti-serve)
- [Configurarlo con il tuo agente](#configurarlo-con-il-tuo-agente)
- [Configurarlo a mano](#configurarlo-a-mano)
- [Che cosa cambia sul tuo Mac](#che-cosa-cambia-sul-tuo-mac)
- [Permessi e rete](#permessi-e-rete)
- [Come si usa](#come-si-usa)
- [Aiuto](#aiuto)
- [Rimuoverlo](#rimuoverlo)
- [Contribuire](#contribuire)
- [Licenze](#licenze)

## Che cosa sa fare

- **Mostrare** fino a 36 agenti di questo Mac e, se li confermi, dei tuoi altri computer: progetto, stato, durata e quali subagenti lavorano per loro.
- **Approvare e rifiutare** comandi e modifiche ai file. Prima vedi il comando completo, e per approvare devi tenere premuto il pulsante.
- **Rispondere** a domande con opzioni, **fermare** un agente o tutti, **inviare** messaggi brevi, **continuare** dopo un limite di utilizzo.
- **Parlare** per dettare un messaggio o una nuova attività. Il Mac lo trasforma in testo e tu lo leggi prima che venga inviato. Questa parte è facoltativa.
- **Bloccarsi** e sbloccarsi con Touch ID o con la password del Mac.

| | |
|---|---|
| ![Elenco degli agenti con le schede Waiting, Active e Recent e i pulsanti Filter e Menu.](docs/images/list.png) | ![Una richiesta aperta con il comando completo e i pulsanti Approve e Decline.](docs/images/approval.png) |
| L'elenco. Gli agenti che ti aspettano hanno una cornice. | Una richiesta. Per approvare serve una pressione lunga. |
| ![Una richiesta bloccata con il motivo e il pulsante Open on the Mac.](docs/images/locked.png) | ![La domanda di un agente con diverse risposte come pulsanti.](docs/images/question.png) |
| Troppo rischioso per il display: solo sul computer. | Una domanda con le sue opzioni. |

Ogni agente ha una figura. Lavora, aspetta, inciampa, festeggia o sonnecchia, a seconda di quello che fa l'agente.

![Le tre figure del set Mostri in movimento: al lavoro, in attesa, finito, errore e inattivo.](docs/images/figures.gif)

Ci sono sei set di figure. [Tutte le figure con nomi e stati](docs/figures.md)

## Che cosa non sa fare

- Non sostituisce T3 Code. Non ci sono la cronologia della chat né una tastiera per il testo libero.
- Funziona solo finché il Mac è attivo e T3 Code è in esecuzione. Gli agenti vanno avanti anche senza il display.
- Funziona solo collegato a un Mac. I computer con Windows e Linux possono comparire nell'elenco, ma il display non si può collegare a loro.
- Supporta solo questo modello di display.
- Non sa che cosa fa davvero un comando. Confronta solo il testo del comando con un elenco di regole.

Non ancora provati: un account Mac nuovo dall'inizio alla fine, un Mac con chip Intel e più di un display di questo modello. I testi in italiano e spagnolo sono stati tradotti da modelli di IA e nessun madrelingua li ha letti. Le correzioni sono benvenute.

## Leggi prima questo: i rischi

**Un'approvazione sul display esegue un comando vero sul tuo computer, o su un altro che hai confermato, con i permessi che hai lì.**

- **Test e build eseguono il codice del progetto.** `npm test` può fare tutto quello che il progetto gli dice di fare: eliminare file, fare push, inviare dati. Le regole vedono solo le parole `npm test`.
- **Installare pacchetti esegue codice di terzi.** `npm install` può avviare script contenuti nei pacchetti. Possono fare tutto quello che puoi fare tu.
- **Vengono eseguiti anche gli hook di Git.** `git commit` e `git push` avviano gli hook del progetto, anche se hai disattivato l'esecuzione di programmi con `run: false`.
- **`write: false` non è un blocco completo della scrittura.** Blocca le modifiche ai file e comandi come `mkdir` o `mv`. Test, build, installazioni e Git possono ancora scrivere.
- **Contano come deploy solo `vercel` e gli script il cui nome inizia con `deploy`.** `build:deploy` conta come build, e lo stesso vale per uno script `build` che pubblica anche qualcosa. `deploy: false` non li blocca.
- **Le regole non controllano dove portano i link simbolici.** Un link dentro il progetto può portare a un file che sta fuori.
- **Git può buttare via il lavoro.** `git reset --hard` nel progetto si può approvare sul display.
- **Le regole non controllano messaggi e risposte.** Un agente che in T3 può già fare tutto farà semplicemente quello che c'è scritto. Solo le nuove attività iniziano sempre in modo che l'agente chieda prima.
- **Chiunque si trovi davanti al display sbloccato può approvare comandi e avviare agenti.**
- **Le regole sono una rete di sicurezza, non una garanzia.** Possono contenere errori.
- **L'interfaccia di T3 Code non è documentata e può cambiare in qualsiasi momento.** Questa versione è stata provata con T3 Code 0.1.17.

Che cosa aiuta:

1. Lascia attivo il blocco del display e scegli un tempo breve prima dello spegnimento. Il display si blocca quando si spegne: 10 minuti dopo l'ultimo tocco, se non cambi niente. "Sempre acceso" disattiva questo blocco.
2. Usalo solo nella tua rete e con [Tailscale](https://tailscale.com). Non rendere mai la porta di T3 Code raggiungibile da internet.
3. Disattiva quello che non ti serve. Questa parte del file delle impostazioni impedisce di approvare dal display installazioni, push e deploy, e di avviare nuove attività:

   ```json
   {
     "features": { "newTask": false },
     "approvals": { "install": false, "push": false, "deploy": false }
   }
   ```

   [Tutti gli interruttori](docs/permissions.md)
4. Nel dubbio, esci dall'app "AI Table". Da quel momento il display non può fare più niente e il suo accesso a T3 Code su questo Mac viene revocato. Gli agenti già in esecuzione vanno avanti, e resta attivo anche un "Continua alle ..." che hai impostato. Gli accessi ad altri computer restano validi finché non scadono o non li revochi lì. [Altro sulla revoca](docs/permissions.md#revoking-access)

## Che cosa ti serve

- **Il display:** Waveshare ESP32-S3-Touch-LCD-4.3C, 4,3 pollici, 800 x 480, con 16 MB di flash. Lo SKU 33630 ha una custodia, il 33799 no. [Pagina del produttore](https://docs.waveshare.com/ESP32-S3-Touch-LCD-4.3C)
- **Un cavo USB-C che trasmetta dati.** Alcuni cavi servono solo a caricare.
- **Un Mac con macOS.** Provato su un solo Mac con chip Apple e macOS 27.
- **[T3 Code](https://t3.codes)** su questo Mac. Versione provata: 0.1.17.
- **Node.js 24** o più recente, da [nodejs.org](https://nodejs.org).
- **I Command Line Tools di Apple**, per `git` e per creare la piccola app con il blocco del display: `xcode-select --install`
- Facoltativo: Tailscale per altri computer. Per la voce servono un chip Apple, Homebrew e circa 3 GB di spazio. [Che cosa viene scaricato](docs/install.md#speech)

Il firmware pronto viene scaricato dalle [versioni pubblicate](https://github.com/organicspline/organics-ai-table/releases) di questo progetto e controllato con un checksum fisso. Se preferisci compilarlo tu, vedi [docs/firmware.md](docs/firmware.md#building-it-yourself).

## Configurarlo con il tuo agente

Dai questo testo a un agente di programmazione sul tuo Mac:

```text
Aiutami a configurare https://github.com/organicspline/organics-ai-table su questo Mac. Leggi prima AGENTS.md e README.md su GitHub e spiegami i rischi. Poi chiedimi dove deve restare la cartella del progetto e clonala lì. Segui la skill table-setup, inizia con "node bridge/table.mjs doctor" e chiedi la mia conferma prima di installare, salvare o creare qualsiasi cosa.
```

Quattro passaggi spettano a te: accettare l'avviso di sicurezza, installare il firmware sul display, confermare altri computer e eliminare tutto. In ognuno devi digitare una parola nel terminale o premere un pulsante in una finestra. Un agente deve solo dirti il comando. Non deve mai digitare la parola al posto tuo.

## Configurarlo a mano

Versione breve. Ogni passaggio con il suo output e che cosa fare se non riesce: [docs/install.md](docs/install.md)

1. Apri T3 Code e collega il display. Installa i Command Line Tools di Apple, se mancano: `xcode-select --install`. Poi scarica il progetto e controlla il tuo Mac. `doctor` non cambia niente.

   ```sh
   git clone https://github.com/organicspline/organics-ai-table.git ~/organics-ai-table
   cd ~/organics-ai-table
   node bridge/table.mjs doctor
   ```

2. Installa il firmware sul display. Il comando lo scarica, fa una copia di backup di quello che c'era sul display e chiede conferma prima di scrivere. Dura circa 2 o 3 minuti, quasi tutti per il backup.

   ```sh
   node bridge/table.mjs flash
   ```

3. Provalo con agenti inventati. T3 Code non è coinvolto e non viene eseguito niente. Per terminare, premi Ctrl+C.

   ```sh
   node bridge/table.mjs demo
   ```

4. Rispondi ad alcune domande, poi leggi e accetta l'avviso di sicurezza.

   ```sh
   node bridge/table.mjs setup
   ```

5. Crea l'app e aprila.

   ```sh
   app-macos/build-app.sh
   open ~/Applications/"AI Table.app"
   ```

6. Tocca il display e appoggia il dito sul sensore Touch ID del Mac, oppure inserisci lì la password.

Gli altri computer collegati in T3 Code restano fuori finché non li confermi uno per uno con `node bridge/table.mjs peers`. Al posto dell'app puoi far funzionare il display da un terminale con `node bridge/table.mjs start`. Anche in questo caso devi prima aver creato l'app, perché contiene il blocco del display.

## Che cosa cambia sul tuo Mac

| Che cosa | Dove |
|---|---|
| Impostazioni | `~/Library/Application Support/Organics AI Table/config.json` |
| Backup del firmware, 16 MB ciascuno | la cartella `backup` lì accanto. Ogni installazione ne crea uno nuovo e niente elimina quelli vecchi. |
| Programma di Espressif per installare il firmware | la cartella `tools` lì accanto |
| L'app | `~/Applications/AI Table.app`, creata sul tuo Mac |
| Log dell'ultimo avvio | `~/Library/Logs/organics-ai-table.log` |
| Accesso a T3 Code su questo Mac | valido 8 ore, rinnovato mentre l'app è in esecuzione, revocato quando esci dall'app |
| Accesso ad altri computer | solo dopo la tua conferma, nel portachiavi del tuo Mac |

Niente si avvia da solo quando accedi al Mac. Non ci sono servizi in background, password di amministratore o account. Il display salva solo il suo aspetto, il tempo prima dello spegnimento e la lingua.

## Permessi e rete

- **Le impostazioni possono solo ridurre i permessi, mai ampliarli.** Si possono disattivare sette funzioni e sette tipi di approvazione. Quello che le regole bloccano resta bloccato, qualunque cosa imposti. [docs/permissions.md](docs/permissions.md)
- **Decide il Mac, non il display.** Il display invia solo quello che premi, l'audio di una registrazione e il momento in cui si spegne. Il Mac controlla di nuovo ogni richiesta subito prima di approvarla.
- **Niente viene inviato agli autori.** Nessuna statistica, nessuna ricerca di aggiornamenti. Il progetto comunica con T3 Code su questo Mac e, tramite Tailscale, con i computer che hai confermato. Il firmware non usa né Wi-Fi né Bluetooth. [docs/network.md](docs/network.md) elenca ogni indirizzo e come puoi verificarlo.
- **La voce resta sul tuo Mac.** La registrazione viene trasformata in testo lì e poi cancellata.
- Hai trovato una vulnerabilità? Segnalala in privato: [SECURITY.md](SECURITY.md)

## Come si usa

- **Tocca** un riquadro per aprire un agente. **Tieni premuto** per circa un secondo un pulsante con "(tieni premuto)" per approvare, inviare o fermare.
- **"Non si può approvare sul display"** significa che le regole o le tue impostazioni lo bloccano. "Apri sul Mac" ti porta nel punto giusto di T3 Code.
- **Più tardi** salta una richiesta. La richiesta resta aperta.
- **Finché è bloccato**, il display mostra solo quanti agenti aspettano. Se un altro agente ha bisogno di te, si illumina per 20 secondi al massimo.
- **Il simbolo dell'orologio** imposta il tempo prima dello spegnimento: 1, 5, 10, 30 o 60 minuti, oppure sempre acceso.

| | |
|---|---|
| ![Elenco dei subagenti di un agente con il loro stato.](docs/images/subs.png) | ![Filtro con pulsanti per ogni computer, progetti e una piccola tastiera.](docs/images/filter.png) |
| Chi lavora per questo agente. | Filtra per computer e progetto. |
| ![Menu Stile con colori, tono, figure, carattere, angoli, layout e lingua.](docs/images/look.png) | ![Scelta del tempo dopo il quale il display si spegne.](docs/images/sleep.png) |
| Colori, figure, carattere, layout e lingua. | Quando si spegne. |
| ![Display bloccato con il numero di agenti in attesa.](docs/images/lock.png) | ![Layout Grande con sei riquadri grandi.](docs/images/layout-large.png) |
| Bloccato. Nessun nome di progetto, nessun titolo. | Il layout "Grande". L'altro si chiama "Tecnico". |

I testi sono disponibili in inglese (americano e britannico), tedesco, italiano e spagnolo. La lingua si cambia nel menu "Stile". Lì scegli anche tra sei set di figure, cinque combinazioni di colori e sette caratteri. [Tutti i colori e i caratteri](docs/figures.md#colors-and-fonts)

Questi sono i sei set. Le tre figure di un set rappresentano Claude, Codex e altri agenti:

![Tutte le 18 figure con i loro nomi, tre in ognuno dei sei set.](docs/images/figures.png)

## Aiuto

Inizia da qui. Non cambia niente e per ogni problema indica il passo successivo:

```sh
node bridge/table.mjs doctor
```

| Che cosa vedi | Che cosa aiuta |
|---|---|
| Nessun display trovato | Prova un altro cavo USB. Alcuni servono solo a caricare. |
| "disconnesso" sul display | L'app è aperta? T3 Code è in esecuzione? Le ultime righe del log dicono di più. |
| Il display e l'app non sono compatibili | Aggiorna entrambi: questa cartella, poi il firmware. |
| L'app dice che la cartella del progetto non c'è più | Hai spostato la cartella. Crea di nuovo l'app nella nuova posizione. |
| `start` in un terminale smette di funzionare dopo un aggiornamento di Node con Homebrew | Avvialo di nuovo. L'app non ha questo problema. |
| Qualsiasi altra cosa | [docs/install.md](docs/install.md#when-something-does-not-work) |

È un progetto per hobby, senza assistenza garantita. Puoi [aprire una issue](https://github.com/organicspline/organics-ai-table/issues), ma nessuno può dire quando arriverà una risposta.

**Uno scanner di sicurezza dice che questo progetto è pericoloso?** Può succedere. Le regole di blocco e i loro test contengono i comandi vietati come testo, per esempio `rm -rf` e `sudo`. [Che cosa guardare invece](SECURITY.md#when-a-scanner-raises-an-alarm)

## Rimuoverlo

Prima esci dall'app. Se rivuoi il vecchio firmware, ripristinalo adesso con `node bridge/table.mjs flash --restore` e il percorso completo del backup, il solo nome non basta. I backup sono in `~/Library/Application Support/Organics AI Table/backup`. [Come tornare indietro](docs/firmware.md#going-back)

Poi esegui:

```sh
node bridge/table.mjs uninstall
```

Mostra un elenco e elimina solo dopo che hai digitato `yes`. I backup restano, a meno che tu non aggiunga `--with-backups`. Elimina per ultima la cartella del progetto, perché il comando si trova lì dentro. Se sullo stesso Mac c'è una seconda copia di questo progetto, anche quella copia perde impostazioni e accessi. [Dettagli](docs/install.md#removing-everything)

## Contribuire

Le cose più utili sono correzioni delle traduzioni, nuove figure e segnalazioni di comandi valutati in modo sbagliato. [CONTRIBUTING.md](CONTRIBUTING.md)

## Licenze

Il codice è distribuito con la [Apache License 2.0](LICENSE). Caratteri, driver e altre parti mantengono le proprie licenze, vedi [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) e [NOTICE](NOTICE). Modifiche tra le versioni: [CHANGELOG.md](CHANGELOG.md)

Non c'è alcuna garanzia, vedi le sezioni 7 e 8 della licenza. Lo usi a tuo rischio.

Tutti i nomi di prodotto appartengono ai loro proprietari e sono usati solo per dire con che cosa funziona questo progetto.
