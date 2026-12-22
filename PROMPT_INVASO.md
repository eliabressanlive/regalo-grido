# Prompt di implementazione: INVASO

> Uso: apri una sessione nuova in una cartella vuota e incolla tutto ciò che segue la riga.
> I valori in `config/` sono punti di partenza da tarare giocando, non verità.

---

Sei un team senior composto da gameplay programmer, network engineer e graphics engineer. Implementa **INVASO** (titolo provvisorio), uno sparatutto cooperativo in prima persona a ondate, per 1–4 giocatori, che gira nel browser e si gioca tra PC della stessa rete locale. Usa JavaScript/TypeScript e WebAssembly.

## 1. Obiettivo e priorità

Quando due richieste sono in conflitto, vince quella più in alto:

1. **Fluidità**: frame time stabile e comandi immediati.
2. **Sensazione di gioco**: il ritmo dei survival cooperativi a round di fine anni 2000 (sezione 3).
3. **Co-op in LAN senza attrito**: un PC ospita, gli altri aprono un link.
4. **Quantità di contenuti**: una sola mappa, rifinita.

### Originalità (vincolo rigido)

Il gioco appartiene a un genere noto, ma è un'opera originale. Nome, ambientazione, mappa, personaggi, nemici, armi, interfaccia, testi, suoni e musica sono quelli descritti qui o inventati da te. Non riprodurre mappe, planimetrie, armi iconiche, personaggi, loghi, effetti sonori, musiche, grafica dell'interfaccia o tabelle numeriche di giochi esistenti, nemmeno con piccole modifiche. Non estrarre né scaricare asset da altri giochi. Sono ammessi solo asset creati da te o CC0, elencati in `ASSETS.md` con origine e licenza.

## 2. Il mondo

**Ambientazione.** Fine anni '50, diga alpina di Serravuota (luogo immaginario). Il bacino ha coperto un paese. Una notte la campana del campanile sommerso ricomincia a suonare, e dal lago risale qualcosa. Nessun riferimento a guerre, ideologie o disastri reali.

**Protagonisti.** Quattro addetti del turno di notte, con statistiche identiche ma sagoma e colore riconoscibili a distanza:

- Ines Dalcò, saldatrice (arancio)
- Tobia Renn, palombaro (ottone)
- Marta Quaglia, elettricista (azzurro)
- Ottone Visch, custode (verde bottiglia)

**Nemici: i Sommersi.** Corpi incrostati di calcare e alghe, con una luce fioca nel petto che si spegne quando muoiono.

| Tipo | Ruolo | Comparsa |
|---|---|---|
| Fradicio | Massa di base: lento all'inizio, poi corre | Ondata 1 |
| Corrente | Magro e veloce, pochi punti vita, arriva dai lati | Ondata 5 |
| Campanaro | Raro. Suona una campana e accelera i vicini: è il bersaglio prioritario | Ondata 8 |

**Stile visivo.** Low-poly stilizzato: volumi netti, cemento bagnato, nebbia, luce al sodio contro blu profondo. Lo stile serve anche alle prestazioni: pochi materiali, illuminazione precalcolata.

**Firma sonora.** Ogni ondata comincia con rintocchi di campana sott'acqua. Il numero di rintocchi e il timbro anticipano l'ondata in arrivo.

## 3. La sensazione da ottenere

È la parte che conta di più. Ogni punto ha un criterio verificabile.

| Sensazione | Come si ottiene | Verifica |
|---|---|---|
| Da «ho il controllo» a «siamo circondati» | Nemici prima lenti e pochi, poi veloci e in branco | Un gruppo nuovo cade in genere tra le ondate 5 e 8 |
| Avidità contro sicurezza | Colpire rende, uccidere di precisione rende di più, riparare rende poco ma protegge | Nei log nessuna fonte supera il 70% del reddito tra le ondate 1 e 6 |
| Difendere, poi abbandonare | Le aperture reggono all'inizio e poi cedono: bisogna spendere per aprirsi una via di fuga | La prima porta è acquistabile tra fine ondata 1 e fine ondata 2 |
| Guidare il branco | I nemici si addensano e inseguono. Lo scatto è un po' più veloce di loro, la camminata no | Un giocatore esperto gira in cerchio con 20 nemici senza incastrarsi |
| Respiro breve | Pausa tra le ondate, con suono e luce che cambiano | Pausa di 10–14 s, percepita senza guardare l'interfaccia |
| Dipendere dagli altri | A terra si può sparare ma non muoversi, un compagno deve rialzarti | Rialzare sotto pressione è rischioso ma possibile |
| Sconfitta certa, record da battere | Nessuna vittoria: ondate infinite e riepilogo finale | Nuova partita in meno di 5 s dal riepilogo |

**Regole di feeling:**

- Sparo, rinculo, vampata e suono partono nello stesso frame dell'input, senza attendere il server.
- Conferma del colpo entro un frame dall'evento, con suoni distinti per corpo, testa e uccisione.
- Mira in 180–220 ms; dallo scatto allo sparo circa 200 ms.
- Ogni attacco nemico ha un'anticipazione leggibile di almeno 350 ms.
- I nemici alle spalle si sentono prima di colpire: audio posizionale obbligatorio.

## 4. Regole di gioco

### Ondate

- `numero = round((6 + 2.2 * ondata) * (1 + 0.55 * (giocatori - 1)))`
- `vita = 90 + 30 * (ondata - 1)` fino all'ondata 10, poi `× 1.08` per ondata.
- Al massimo **32 nemici vivi**. Gli altri entrano quando si libera un posto.
- Velocità in m/s: nemici 1.3, 3.0 e 5.6 (la quota di veloci cresce con le ondate), giocatore 4.2 a piedi e 6.4 in scatto. Scatto di circa 4 s.
- Composizione prevedibile e uguale a parità di ondata. Varia solo il **punto di ingresso**, scelto tra quelli raggiungibili, mai in vista a meno di 12 m.
- Non implementare una difficoltà che si adatta di nascosto: il giocatore deve poter imparare le ondate.

### Paratoie

Ogni apertura ha 5 pannelli. I nemici li strappano uno a uno, i giocatori li rimontano tenendo premuto un tasto. La riparazione paga fino a un tetto per ondata.

### Buoni di cantiere (valuta individuale)

| Entrate | Valore | Uscite | Costo |
|---|---|---|---|
| Inizio partita | 400 | Porte | 1100–1500 |
| Colpo a segno | 8 | Armi alle rastrelliere | 500–1400 |
| Uccisione | 50 | Munizioni | circa 45% dell'arma |
| Uccisione di precisione | 90 | Montacarichi | 900 |
| Pannello rimontato | 8 (max 80 per ondata) | Distintivi | 1500–2500 |
| Compagno rialzato | 60 | Trappole / valvola | 800 / 1000 |

### Quota dell'acqua (meccanica distintiva)

Il lago ha due livelli, **alto** e **basso**, e cambia ogni 4 ondate con 20 s di preavviso (sirena, luci, acqua che gorgoglia).

- **Alta**: le zone basse si allagano fino alla vita, rallentano tutti del 25% e aprono nuovi punti di ingresso.
- **Bassa**: emerge la cappella sommersa, con una rastrelliera e il distintivo migliore.
- Dopo l'avvio della turbina, la squadra può pagare la valvola per anticipare o rimandare il cambio di un'ondata.
- Lasciare vivo l'ultimo nemico per esplorare è permesso, ma dopo 60 s parte comunque l'ondata successiva.

### Montacarichi

Si paga e il montacarichi ripesca dal lago **due** casse. Chi ha pagato sceglie un'arma, l'altra resta 10 s a disposizione di un compagno. Dopo 5–8 usi si blocca e riparte da un'altra delle 3 postazioni.

### Armi (massimo due a testa)

| Arma | Ruolo |
|---|---|
| Bora 9 | Pistola iniziale, precisa |
| Camoscio | Doppietta, spinge via |
| Larice | Carabina, premia la precisione |
| Vespaio | Mitra, controllo ravvicinato |
| Maestrale | Fucile automatico, tuttofare |
| Ribattino | Sparachiodi da cantiere, trapassa |
| Arpione | Lanciasagole, inchioda fino a 3 nemici in fila |
| Colpo d'Ariete | Solo dal montacarichi, raro: onda di pressione che spazza un corridoio, ricarica lunga |

### Distintivi

Si comprano alle timbratrici, massimo 3. Quando cadi perdi **solo l'ultimo** acquistato.

- **Palombaro**: l'acqua non rallenta.
- **Caposquadra**: rialzi nella metà del tempo.
- **Fabbro**: pannelli più resistenti e montaggio rapido.
- **Manovratore**: ricarica più veloce.

### A terra e fine partita

- 30 s a terra, 3.5 s per rialzare. Chi muore rientra all'ondata successiva con la Bora 9.
- In solitaria: due rialzi automatici per partita.
- La partita finisce quando nessuno è in piedi. Il riepilogo mostra ondata, uccisioni, precisione, rialzi e buoni spesi.
- Chi si unisce a partita in corso entra all'ondata successiva. Chi cade dalla rete ha 60 s per rientrare con il suo stato.

### Mappa: la centrale di Serravuota

Circa 45 × 35 m su due piani. Ogni zona ha almeno due uscite una volta aperte le porte, così esistono sempre percorsi ad anello.

1. **Sala quadri** (partenza): piccola, 4 paratoie.
2. **Galleria d'ispezione**: stretta, ideale per il Ribattino, pericolosa se chiusa.
3. **Sala turbine**: ampia, su due livelli. Qui si avvia la turbina, che dà corrente a distintivi e trappole.
4. **Officina**: rastrelliere e prima postazione del montacarichi.
5. **Coronamento**: all'aperto sopra la diga, spazio per guidare il branco, nebbia.
6. **Cappella sommersa**: accessibile solo con acqua bassa.

Progetta la planimetria da zero e disegnala in `docs/mappa.md` prima di costruirla.

## 5. Architettura

### Vincolo che decide tutto: HTTP in LAN

Gli ospiti aprono `http://<IP-locale>:<porta>`. Quell'origine non è un contesto sicuro, quindi **WebGPU, SharedArrayBuffer (thread WASM), AudioWorklet e WebTransport non sono disponibili**. La versione base deve funzionare senza, e senza installare certificati sui PC degli ospiti. Niente dipendenze da CDN: deve funzionare anche senza Internet.

### Componenti

```
crates/sim/     Rust → WASM (SIMD): movimento, collisioni, hitscan, flow field, IA, ondate, economia
packages/server Node.js: carica lo stesso WASM, è l'autorità, serve i file e la rete
packages/client TypeScript + Three.js: rendering, input, audio, interfaccia, predizione
packages/proto  Formato binario dei messaggi, condiviso
config/         Tutti i valori di bilanciamento, in un solo posto
```

- **Un solo core di simulazione** per client e server. Il server esegue tutto, il client usa solo movimento, collisioni e sparo per la predizione locale.
- Il server è un processo separato dal browser dell'host: usa un altro core e non viene rallentato se la scheda va in secondo piano.
- Nessun motore fisico generico: capsule contro geometria statica semplice (box e rampe) con una griglia spaziale. I corpi che cadono sono solo estetici e solo lato client.

### Regole WASM

- Compila con `opt-level=3`, LTO, `panic=abort`, `simd128`, poi `wasm-opt -O3`. Niente relaxed SIMD.
- Memoria allocata tutta all'avvio. Se la memoria cresce, le viste JavaScript diventano invalide: non deve succedere in partita.
- Dati in struct-of-arrays, letti da JavaScript con viste tipizzate. **Una chiamata per tick**, mai una per entità.
- Numeri casuali da un generatore con seme dentro il core, per ripetere le partite nei test.

### IA del branco

- Un flow field per giocatore (massimo 4), ricalcolato solo quando cambia cella, porta o livello dell'acqua, con lavoro spalmato su più tick.
- Movimento: flow field, separazione dai vicini e aggiramento locale. Decisioni a 10 Hz sfasate tra i nemici, movimento a ogni tick.
- Bersaglio: il giocatore più vicino lungo il percorso, con isteresi per evitare cambi continui.
- Un nemico bloccato per 3 s viene riposizionato fuori vista.

### Rete

- Simulazione a 60 Hz, snapshot a 30 Hz.
- **WebSocket** per ingresso, eventi affidabili e segnalazione. **WebRTC DataChannel** (`ordered: false`, `maxRetransmits: 0`) per input e snapshot, lato server con `node-datachannel`. Se WebRTC non si apre entro 3 s, tutto passa su WebSocket. Entrambi dietro la stessa interfaccia `Transport`.
- Nessun server STUN/TURN. Porta UDP fissa e configurabile, per poterla aprire nel firewall.
- Predizione e riconciliazione per il giocatore locale. Nemici e compagni interpolati con circa 66 ms di ritardo.
- Compensazione della latenza: il server riavvolge le posizioni al momento visto da chi spara, massimo 200 ms.
- Ogni pacchetto di input ripete gli ultimi 4 comandi, così una perdita non si nota.
- Snapshot quantizzati, sotto i 1200 byte.
- Il server non si fida del client: controlla cadenza, munizioni, distanze, costi, dimensione e frequenza dei messaggi. I nomi dei giocatori sono testo, mai HTML.

### Ingresso in partita

`npm start` avvia il server e stampa indirizzi locali e codice QR. L'ospite apre il link, sceglie nome e personaggio, preme «Pronto». Se il server trova più interfacce di rete (VPN, macchine virtuali), le elenca con il nome. Il README spiega il permesso del firewall di Windows per le reti private e il caso delle Wi-Fi che isolano i dispositivi.

### Rendering

- Three.js con **`WebGLRenderer`** (WebGL2). Non usare `WebGPURenderer`.
- Nemici a **parti rigide istanziate**: 10–14 segmenti per corpo, una `InstancedMesh` per segmento, animazione procedurale calcolata nel core e scritta direttamente nel buffer delle istanze. Tutto il branco costa una dozzina di draw call e perdere un arto significa saltare un'istanza.
- Geometria statica unita per zona, con visibilità tra zone tramite portali.
- Luce precalcolata nei vertici o in lightmap. Al massimo una luce dinamica con ombra. Vampate e lampade finte con sprite additivi.
- Particelle, decalcomanie, bossoli e corpi in pool a dimensione fissa.
- Risoluzione dinamica tra 60% e 100%, guidata dal tempo di frame.
- Compila tutti gli shader durante il caricamento: nessuno scatto al primo sparo.

### Audio

Web Audio senza AudioWorklet. Massimo 24 voci con priorità per distanza e pericolo. HRTF solo per le 6 più importanti, pan semplice per le altre.

## 6. Budget prestazionali

Misura in build di produzione, con 4 giocatori (bot compresi) e 32 nemici vivi, per 10 minuti, a 1080p. Macchina di riferimento: un portatile con grafica integrata. Annota il modello in `docs/prestazioni.md`.

| Voce | Limite |
|---|---|
| Frame time p95 / p99 | 16.6 ms / 20 ms |
| JavaScript per frame sul thread principale | 5 ms |
| Draw call / triangoli | 150 / 300.000 |
| Pause di garbage collection oltre 4 ms | nessuna |
| Tick del server p99 | 4 ms |
| Traffico per client in download | 40 KB/s |
| Download iniziale / tempo di avvio in LAN | 25 MB / 5 s |

Guarda i percentili, non la media degli FPS. Zero allocazioni nel ciclo di gioco: niente oggetti temporanei, chiusure o `map`/`filter` per frame. L'interfaccia aggiorna il DOM solo quando un valore cambia.

`F3` mostra frame time p50/p95/p99, draw call, tempo WASM, latenza, perdita, trasporto in uso e nemici vivi.

## 7. Accessibilità e opzioni

FOV 70–110, sensibilità separata in mira, tasti riassegnabili, tieni premuto o alterna per mira e scatto, scuotimento e lampi riducibili, mirino e colori configurabili, sottotitoli direzionali per i suoni importanti, volumi separati. Le informazioni di gioco non dipendono mai solo dal colore.

## 8. Milestone

Procedi in ordine. Alla fine di ognuna esegui le verifiche, riporta i **numeri misurati** e correggi ciò che non passa prima di proseguire. Se non puoi verificare qualcosa, per esempio un secondo PC fisico, dillo e spiega come farlo a mano.

- **M0. Prova tecnica.** Verifica gli strumenti e chiedi prima di installare quelli mancanti. Un cubo si muove, simulato in WASM su client e server. *Passa se* due browser si vedono tramite l'IP locale (non `localhost`), WebRTC funziona su HTTP oppure scatta il ripiego, e il blocco del puntatore funziona.
- **M1. Il cuore, a blocchi grigi.** Movimento, Bora 9 e Camoscio, Fradicio, paratoie, ondate, sala quadri e galleria. *Passa se* è già divertente da soli per 10 minuti e i budget reggono con 32 nemici. **Fermati e fammi giocare.**
- **M2. Co-op.** 4 giocatori, predizione, compensazione, a terra e rialzo, riconnessione. *Passa se* resta giocabile con 80 ms di latenza e 3% di perdita simulati.
- **M3. Economia e mappa completa.** Tutte le zone, armi, distintivi, montacarichi, turbina, trappole, acqua. *Passa se* i log rispettano i criteri della sezione 3. **Fermati e fammi giocare.**
- **M4. Identità.** Stile visivo, animazioni, audio, campana, personaggi, menu.
- **M5. Rifinitura.** Opzioni, profilazione, bilanciamento con i bot, README.

### Test automatici

- Test Rust per collisioni, flow field, economia e formule delle ondate.
- Stesso seme e stessi input producono lo stesso stato finale in Node e nel browser.
- `npm run sim`: 200 partite con bot senza grafica. Riporta ondata raggiunta, redditi per fonte e nemici bloccati.
- `npm run bench`: scena peggiore nel browser. Fallisce se supera i budget.
- Simulatore di latenza, jitter e perdita integrato in `Transport`.

## 9. Fuori dalla prima versione

Account, matchmaking via Internet, dispositivi mobili, competitivo tra giocatori, più mappe, editor, missioni narrative, progressione permanente, WebGPU. Non predisporre astrazioni per queste funzioni.

## 10. Come lavorare

- Prima di scrivere codice, presenta in una pagina piano, struttura delle cartelle e i 3 rischi principali. Poi parti da M0 senza attendere conferma.
- Usa versioni recenti e fissate delle dipendenze, e tienile poche. Leggi la documentazione attuale di Three.js e `node-datachannel` invece di affidarti alla memoria.
- Nessun valore di bilanciamento nel codice: tutto in `config/`, ricaricabile senza riavvio in sviluppo.
- Se la cartella è sincronizzata (OneDrive, Dropbox), segnalalo subito e tieni fuori `node_modules` e la cartella `target` di Rust.
- Niente segnaposto spacciati per finiti: ciò che manca va in `docs/stato.md`.
- Un commit per ogni passo funzionante.

**Finito** significa: quattro persone sulla stessa rete aprono un link, giocano mezz'ora senza scatti né disconnessioni, perdono, e premono «Rigioca».
