# Prompt di implementazione: REGALO-GRIDO

> Uso: apri una sessione in questa cartella, allega la foto della piantina e `mappa.svg`, poi incolla tutto ciò che segue la riga.
> I valori di bilanciamento sono punti di partenza da tarare giocando.

---

Sei un team senior composto da gameplay programmer, network engineer e graphics engineer. Implementa **REGALO-GRIDO**, uno sparatutto cooperativo in prima persona a ondate, per 1–4 giocatori, che gira nel browser e si gioca tra PC della stessa rete locale. Usa JavaScript/TypeScript e WebAssembly.

**In una frase:** quattro colleghi di Regalgrid, azienda di energia fotovoltaica, restano chiusi in sede la notte di Natale dopo la fine del mondo, e devono decidere quali stanze tenere accese mentre qualcosa di gelato cerca di entrare.

## 1. Obiettivo e priorità

Quando due richieste sono in conflitto, vince quella più in alto:

1. **Fluidità**: frame time stabile e comandi immediati.
2. **Sensazione di gioco**: il ritmo dei survival cooperativi a round di fine anni 2000 (sezione 3).
3. **Co-op in LAN senza attrito**: un PC ospita, gli altri aprono un link.
4. **Riconoscere l'ufficio**: chi ci lavora deve orientarsi subito al piano terra.
5. **Quantità di contenuti**: una sola mappa, rifinita.

### Originalità (vincolo rigido)

Il gioco appartiene a un genere noto, ma è un'opera originale. Nomi, mappa, personaggi, nemici, armi, interfaccia, testi, suoni e musica sono quelli descritti qui o inventati da te. Non riprodurre mappe, armi iconiche, personaggi, loghi, effetti sonori, musiche, grafica dell'interfaccia o tabelle numeriche di giochi esistenti, nemmeno con piccole modifiche. Non estrarre né scaricare asset da altri giochi. Niente canzoni di Natale esistenti: solo motivi composti per questo gioco. Sono ammessi solo asset creati da te o CC0, elencati in `ASSETS.md` con origine e licenza.

### Azienda e persone

- «Regalgrid» compare come nome dell'azienda, in un carattere neutro. Non ridisegnare né imitare il logo: se esiste un file in `assets/brand/`, usa quello.
- I nemici **non sono mai colleghi**: nessun volto, nome, badge o abito che ricordi una persona reale.
- I nomi dei giocatori si scrivono all'ingresso. Non inserire nomi reali nel codice.
- Violenza stilizzata: ghiaccio che si spacca e luci che si spengono, niente sangue. Fuoco amico disattivato.

## 2. Il mondo

**Cosa è successo.** La vigilia di Natale una tempesta solare ha bruciato la rete elettrica. Da allora non è più tornato giorno e nevica cenere. L'unica energia rimasta in zona è quella nelle batterie della sede Regalgrid. Quello che si è congelato là fuori sente il calore e la corrente, e viene a prenderseli.

**Il luogo.** Un capannone alto a due piani. **Le pareti sono in vetro opaco**, tra pilastri di cemento e acciaio. La cena aziendale era già apparecchiata: è tutto ancora lì, sotto la brina.

**Atmosfera: post-apocalittica e natalizia insieme, in ogni stanza.** Le due cose devono stare nello stesso oggetto, non una accanto all'altra:

- albero alto 7 m nell'atrio, piegato, acceso a metà
- moduli fotovoltaici crepati usati come barricate, legati con luminarie
- ghirlande sui quadri elettrici, regali mai aperti sulle scrivanie, tazze ghiacciate
- cavi stesi a terra, stufe improvvisate, calendari dell'avvento fermi al 24
- fuori dalle finestre solo tormenta, cenere e sagome

**Palette.** Blu freddo e grigio brina come base. Rosso, verde e ambra delle luminarie solo dove c'è corrente. Low-poly stilizzato, pochi materiali, luce precalcolata.

**Protagonisti.** Quattro colleghi con statistiche identiche, sagoma e colore riconoscibili. Ogni ruolo ha due corpi a scelta. Ruolo, colore e battute stanno in `config/squadra.json`, così il gruppo può personalizzarli.

| Ruolo | Colore | Segno distintivo |
|---|---|---|
| Installazione | arancio | casco e imbragatura |
| IT | azzurro | cuffie e cavi a tracolla |
| Commerciale | rosso | giacca e sciarpa natalizia |
| Supply Chain | verde | gilet da magazzino |

**Nemici: i Brinati.** Corpi coperti di ghiaccio, con luminarie strappate avvolte addosso. **Le luci si spengono man mano che perdono vita**: è la loro barra della salute, leggibile al buio e senza interfaccia.

| Tipo | Ruolo | Comparsa |
|---|---|---|
| Brinato | Massa di base: lento all'inizio, poi corre | Ondata 1 |
| Folata | Magro e veloce, pochi punti vita, arriva dai lati | Ondata 5 |
| Zampognaro | Raro. Suona una zampogna distorta e accelera i vicini: bersaglio prioritario | Ondata 8 |

**Firma sonora.** Ogni ondata comincia con sonagli lontani e il ronzio di un trasformatore. Lo Zampognaro si sente da lontano prima di vederlo.

## 3. La sensazione da ottenere

È la parte che conta di più. Ogni punto ha un criterio verificabile.

| Sensazione | Come si ottiene | Verifica |
|---|---|---|
| Da «ho il controllo» a «siamo circondati» | Nemici prima lenti e pochi, poi veloci e in branco | Un gruppo nuovo cade in genere tra le ondate 5 e 8 |
| Vedere il pericolo prima di capirlo | Sagome scure dietro il vetro opaco illuminato | In 9 casi su 10 il giocatore vede la sagoma prima che la barricata ceda |
| Avidità contro sicurezza | Colpire rende, uccidere di precisione rende di più, riparare rende poco ma protegge | Nessuna fonte supera il 70% del reddito tra le ondate 1 e 6 |
| Difendere, poi abbandonare | Le barricate cedono: bisogna spendere per aprirsi una via di fuga | La prima porta è acquistabile tra fine ondata 1 e fine ondata 2 |
| Conquistare il piano di sopra | La scala costa molto e si paga insieme | Il primo piano si apre in genere tra le ondate 4 e 7 |
| Guidare il branco | I nemici si addensano. Lo scatto è un po' più veloce di loro, la camminata no | Un esperto gira in cerchio con 20 nemici senza incastrarsi |
| Respiro breve | Pausa tra le ondate, con suono e luce che cambiano | Pausa di 10–14 s, percepita senza guardare l'interfaccia |
| Dipendere dagli altri | A terra si può sparare ma non muoversi | Rialzare sotto pressione è rischioso ma possibile |
| Sconfitta certa, record da battere | Ondate infinite e riepilogo finale | Nuova partita in meno di 5 s dal riepilogo |

**Regole di feeling:**

- Sparo, rinculo, vampata e suono partono nello stesso frame dell'input, senza attendere il server.
- Conferma del colpo entro un frame dall'evento, con suoni distinti per corpo, testa e uccisione.
- Mira in 180–220 ms; dallo scatto allo sparo circa 200 ms.
- Ogni attacco nemico ha un'anticipazione leggibile di almeno 350 ms.
- I nemici alle spalle si sentono prima di colpire: audio posizionale obbligatorio.

## 4. La mappa

### Come leggere la piantina

La foto è il piano di emergenza del piano terra. Le etichette delle stanze sono capovolte: qui si usa l'orientamento della foto con il titolo dritto. Origine in alto a sinistra, `x` verso destra, `y` verso il basso, in metri. Le misure sono **stimate** da un modulo di 6 m per ufficio, non rilevate.

Applica `scalaMappa = 1.25` a tutte le coordinate orizzontali: a grandezza naturale un corridoio di 1,7 m è troppo stretto per un branco in prima persona. Altezza di ogni piano: 4 m. Atrio e atrio est sono a doppia altezza.

### Piano terra (fedele alla piantina)

| ID | Stanza | x1, y1 – x2, y2 | Zona | Ingressi nemici |
|---|---|---|---|---|
| T1 | IT | 0, 0 – 6, 8.6 | Ovest | finestre N e O |
| T2 | Operation / Service | 6, 0 – 12, 6.9 | Ovest | finestra N |
| T3 | CEO | 12, 0 – 18.2, 6.9 | Ovest | finestra N |
| T4 | Legale / Finanza | 18.2, 0 – 24.3, 6.9 | **Partenza** | finestra N |
| T5 | GPM | 24.3, 0 – 30.3, 8.6 | Est | finestra N |
| T6 | Commerciale RGE | 30.3, 0 – 36.4, 8.6 | Atrio est | finestra N |
| T7 | Supply Chain | 36.4, 0 – 42.5, 8.6 | Atrio est | finestra N, uscita E |
| T8 | Corridoio ovest | 6, 6.9 – 18.2, 8.6 | Ovest | – |
| T9 | Ufficio Tecnico A | 0, 8.6 – 6, 17 | Ovest | finestre O e S |
| T10 | Ufficio Tecnico B | 6, 8.6 – 12.2, 17 | Ovest | finestra S |
| T11 | Commerciale FE | 12.2, 8.6 – 18.2, 17 | **Partenza** | finestra S |
| T12 | Atrio, con l'albero | 18.2, 6.9 – 24.3, 17 | **Partenza** | portone S (2 ante, 2 barricate) |
| T13 | Corridoio est | 24.3, 8.6 – 36.6, 10.7 | Est | – |
| T14 | B-CER / Quality / Marketing | 24.3, 10.7 – 30.3, 17 | Est | finestra S |
| T15 | Ristoro | 30.3, 10.7 – 33.2, 17 | Est | – |
| T16 | Guardaroba | 33.2, 10.7 – 36.6, 17 | Est | – |
| T17 | Atrio est | 36.6, 8.6 – 42.5, 17 | Atrio est | – |
| T18 | Sala Riunioni 3 | 42.5, 8.2 – 48.7, 14.3 | Scala | porte N ed E |
| T19 | Vano scala | 42.5, 14.3 – 48.7, 17.3 | Scala | – |
| T20 | WC | 36.9, 17 – 40.9, 20.2 | Scala | – |
| T21 | Sala Clienti 1 | 42.7, 20.2 – 48.7, 25 | Clienti | vetrate E e S |
| T22 | Sala Clienti 2 | 36.7, 20.2 – 42.7, 25 | Clienti | vetrate O e S |
| T23 | WC piccolo | 34, 17 – 36.6, 21.5 | Est | breccia dalla T24 |
| T24 | Centrale termica | 30.8, 17 – 34, 21.5 | Chiusa | solo nemici |
| T25 | Disimpegno | 40.9, 17.3 – 48.7, 20.2 | Scala | uscita E |

Passaggi come nella piantina: ogni ufficio dà sul proprio corridoio o atrio; T9 si raggiunge solo da T10; T23 da T16; T20, T21 e T22 da T25; T19 comunica con T17, T18 e T25; T18 comunica anche con T17. Tratta i simboli di anta scorrevole tra uffici adiacenti come porte. Scrivanie nelle posizioni della piantina, ma riducile dove impediscono il passaggio di due persone affiancate.

**Estintori.** Nei 7 punti accessibili segnati in rosso sulla piantina (T1, T5, T6, T9, T17, T18, T25). Solo scenografia: si vedono ma non si usano.

### Primo piano (inventato)

Copre solo la metà est. La metà ovest del capannone è a tutta altezza, con controsoffitto opaco sugli uffici, e non è raggiungibile.

| ID | Stanza | x1, y1 – x2, y2 | Contenuto | Ingressi nemici |
|---|---|---|---|---|
| P1 | Sbarco scala | 42.5, 14.3 – 48.7, 17.3 | Arrivo dalla scala | – |
| P2 | Laboratorio inverter e batterie | 42.5, 8.2 – 48.7, 14.3 | Timbratrice, banchi | lucernario |
| P3 | Corridoio | 24.3, 8.6 – 42.5, 10.7 | – | – |
| P4 | Passerella sull'atrio est | 40.7, 10.7 – 42.5, 17 | Vista sull'atrio est | – |
| P5 | Sala controllo rete | 36.4, 0 – 42.5, 8.6 | **Quadro generale** | lucernario |
| P6 | Mensa, tavolata di Natale | 24.3, 0 – 36.4, 8.6 | Spazio più ampio per guidare il branco | 2 lucernari |
| P7 | Magazzino moduli e addobbi | 24.3, 10.7 – 36.6, 17 | Scaffali stretti, timbratrice | lucernario |
| P8–P9 | Ballatoio a L sull'atrio | 18.2, 6.9 – 24.3, 8.6 e 22.5, 8.6 – 24.3, 17 | Vista sull'albero | – |

Anelli: P1 → P2 → P3 → P4 → P1, e P3 → P6 → P8 → P9 → P7 → P3. Da P9 un varco nella ringhiera permette di **saltare giù** nell'atrio, senza danni e senza ritorno. Anche i nemici lo usano.

### Nessuna uscita (vincolo rigido)

Non si può **mai** lasciare l'edificio. Tutte le porte EXIT della piantina sono murate da neve, ghiaccio e barricate: i nemici entrano, i giocatori no. L'esterno è solo scenografia. La geometria di collisione è chiusa, il server rifiuta ogni posizione fuori dalle stanze sbloccate e un test automatico lo verifica (sezione 9).

### Vetro opaco

- **Fuori**: ghiacciato e indistruttibile, tranne gli ingressi elencati. Si vedono le sagome dei nemici che si ammassano.
- **Dentro**: ferma proiettili e nemici. Quattro pannelli segnati da una crepa si rompono a ondate fisse e aprono scorciatoie: T10–T11 alla 6, T14–T15 alla 8, T22–T23 alla 10, P5–P6 alla 12. Tra T21 e T22 il pannello è già rotto a inizio partita, così le sale clienti formano un anello.
- Le sagome si vedono solo se dietro al vetro c'è luce. Una stanza spenta è cieca.

### Sblocchi

| Passaggio | Costo |
|---|---|
| Atrio → Ala ovest (T8) | 1100 |
| Atrio → Ala est (T13) | 1100 |
| Ala est → Atrio est (T17) | 1200 |
| Atrio est → Scala e Sala Riunioni 3 | 1300 |
| Disimpegno → Sale Clienti | 1200 |
| **Scala → Primo piano** | **1000 + 500 per giocatore, pagabile a rate da 250 da chiunque** |

La scala è bloccata da un secondo albero caduto, pallet e moduli fotovoltaici. Quando la somma è completa la squadra vede l'ostacolo cedere. Quando due zone confinanti sono aperte, le porte scorrevoli tra loro si sbloccano gratis: così nessuna zona resta senza via di fuga.

## 5. Regole di gioco

### Ondate

- `numero = round((6 + 2.2 * ondata) * (1 + 0.55 * (giocatori - 1)))`
- `vita = 90 + 30 * (ondata - 1)` fino all'ondata 10, poi `× 1.08` per ondata.
- Al massimo **32 nemici vivi**. Gli altri entrano quando si libera un posto.
- Velocità in m/s: nemici 1.3, 3.0 e 5.6 (la quota di veloci cresce con le ondate), giocatore 4.2 a piedi e 6.4 in scatto. Scatto di circa 4 s.
- Composizione uguale a parità di ondata. Varia solo il **punto di ingresso**, tra quelli delle zone aperte, mai in vista a meno di 8 m.
- Nessuna difficoltà che si adatta di nascosto: le ondate si devono poter imparare.
- Lasciare vivo l'ultimo nemico per esplorare è permesso, ma dopo 60 s parte comunque l'ondata successiva.

### Giocatore

Vita 100, si rigenera dopo 5 s senza danni. Un colpo nemico toglie 40: due non uccidono, il terzo sì.

### Barricate

Ogni ingresso ha 5 pannelli fatti di moduli fotovoltaici, ante e luminarie. I nemici li strappano uno a uno, i giocatori li rimontano tenendo premuto un tasto. I lucernari non si riparano.

### Energia (valuta individuale, in Wh; da 1000 in su si legge in kWh con la virgola: 1600 Wh = 1,6 kWh)

| Entrate | Valore | Uscite | Costo |
|---|---|---|---|
| Inizio partita | 400 | Sblocchi | vedi sezione 4 |
| Colpo a segno | 8 | Armi alle rastrelliere | 500–1400 |
| Uccisione | 50 | Munizioni | circa 45% dell'arma |
| Uccisione di precisione | 90 | Pacco di Natale | 900 |
| Pannello rimontato | 8 (max 80 per ondata) | Badge | 1500–2500 |
| Compagno rialzato | 60 | Trappole | 800 |

### Bilanciare la rete (meccanica distintiva)

All'inizio è alimentata solo la partenza. Attivando il **Quadro generale** in sala controllo (P5) la batteria può tenere accese **3 zone su 7**: Partenza, Ovest, Est, Atrio est, Scala, Clienti, Primo piano.

- **Zona accesa**: luce, sagome visibili sul vetro, timbratrici e trappole attive. Ma il calore attira: i suoi ingressi hanno probabilità doppia.
- **Zona spenta**: buio, solo torcia, niente servizi, meno nemici.
- Ogni zona ha un quadro locale per accenderla o spegnerla, gratis, con 20 s di attesa tra un cambio e l'altro.
- Ogni 4 ondate arriva una **tempesta**: per quell'ondata le zone alimentabili scendono a 2. Preavviso di 20 s con sirena e luci che calano.

### Pacco di Natale (armi casuali)

- È una cassa regalo, e si trova in **una stanza casuale diversa a ogni partita**. Il server la sceglie all'avvio con il seme della partita, con probabilità uguale tra 20 stanze: T1–T7, T9–T11, T14–T16, T18, T21, T22, P2, P5, P6, P7. Resta lì per tutta la partita.
- Ogni stanza candidata ha un punto fisso già verificato, dove la cassa non blocca passaggi.
- L'interfaccia non indica la posizione. La si scopre dal carillon, udibile entro 12 m, e dal bagliore rosso attraverso il vetro. Funziona anche senza corrente.
- **Regalo segreto**: si paga e il pacco mostra **una** sola arma. La può prendere solo chi ha pagato, entro 10 s: agli altri non passa mai.

### Armi (massimo due a testa)

| Arma | Ruolo | Dove |
|---|---|---|
| Fusibile | Pistola iniziale, precisa | Tutti |
| Schiaccianoci | Doppietta, spinge via | T4 e pacco |
| Abete | Carabina, premia la precisione | T11 e pacco |
| Sonaglio | Mitra, controllo ravvicinato | T2 e pacco |
| Trifase | Fucile a raffiche di tre, tuttofare | T7 e pacco |
| Rivettatrice | Attrezzo da cantiere fotovoltaico, trapassa | T9 e pacco |
| Puntale | Balestra che lancia puntali dell'albero, inchioda fino a 3 nemici in fila | T21 e pacco |
| Mezzogiorno | Rara: libera luce solare accumulata in un cono che scioglie e rallenta. Si ricarica solo nelle zone accese | Solo pacco |

### Badge (massimo tre)

Si attivano alle timbratrici, solo in zone accese. Quando cadi perdi **solo l'ultimo** acquistato.

- **Responsabile sicurezza** (T17): rialzi nella metà del tempo.
- **Straordinari** (T1): ricarica più veloce.
- **Manutentore** (P7): barricate più resistenti e montaggio rapido.
- **Lettura contatori** (P2): vedi le luci dei nemici anche attraverso il vetro delle zone spente.

### Trappole (solo in zone accese)

- **Luminarie** nel corridoio ovest: fermano chi le attraversa per 15 s.
- **Albero** nell'atrio: un lampo stordisce tutti i nemici presenti.
- **Tapparella** tra T17 e T19: chiude il passaggio per 20 s.

### A terra e fine partita

- 30 s a terra, 3.5 s per rialzare. Chi muore rientra all'ondata successiva con la Fusibile.
- In solitaria: due rialzi automatici per partita.
- La partita finisce quando nessuno è in piedi. Il riepilogo ha la forma di un cartellino di fine turno: ondata, uccisioni, precisione, rialzi, energia spesa.
- Chi si unisce a partita in corso entra all'ondata successiva. Chi cade dalla rete ha 60 s per rientrare con il suo stato.

## 6. Architettura

### Vincolo che decide tutto: HTTP in LAN

Gli ospiti aprono `http://<IP-locale>:<porta>`. Quell'origine non è un contesto sicuro, quindi **WebGPU, SharedArrayBuffer (thread WASM), AudioWorklet e WebTransport non sono disponibili**. Il gioco deve funzionare senza, e senza installare certificati sui PC degli ospiti. Niente dipendenze da CDN: deve funzionare anche senza Internet.

### Componenti

```
crates/sim/     Rust → WASM (SIMD): movimento, collisioni, hitscan, flow field, IA, ondate, economia
packages/server Node.js: carica lo stesso WASM, è l'autorità, serve i file e la rete
packages/client TypeScript + Three.js: rendering, input, audio, interfaccia, predizione
packages/proto  Formato binario dei messaggi, condiviso
config/         Bilanciamento, squadra e mappa.json, in un solo posto
```

- **Un solo core di simulazione** per client e server. Il server esegue tutto, il client usa solo movimento, collisioni e sparo per la predizione locale.
- **Una sola fonte per la mappa**: da `config/mappa.json` si generano geometria, collisioni, portali, celle di navigazione, ingressi e punti del pacco.
- Il server è un processo separato dal browser dell'host: non viene rallentato se la scheda va in secondo piano.
- Nessun motore fisico generico: capsule contro geometria statica semplice (box e rampe) con una griglia spaziale. I nemici abbattuti si frantumano solo lato client.

### Regole WASM

- Compila con `opt-level=3`, LTO, `panic=abort`, `simd128`, poi `wasm-opt -O3`. Niente relaxed SIMD.
- Memoria allocata tutta all'avvio. Se la memoria cresce, le viste JavaScript diventano invalide: non deve succedere in partita.
- Dati in struct-of-arrays, letti da JavaScript con viste tipizzate. **Una chiamata per tick**, mai una per entità.
- Numeri casuali da un generatore con seme dentro il core, per ripetere le partite nei test.

### IA del branco

- Un flow field per giocatore (massimo 4) su **due piani**, collegati da scala e salto a senso unico. Ricalcolalo solo quando cambia cella, porta o pannello, con lavoro spalmato su più tick.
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
- Il server non si fida del client: controlla posizione, cadenza, munizioni, distanze, costi, dimensione e frequenza dei messaggi. I nomi dei giocatori sono testo, mai HTML.

### Ingresso in partita

`npm start` avvia il server e stampa indirizzi locali e codice QR. L'ospite apre il link, scrive il nome, sceglie il ruolo e preme «Pronto». Se il server trova più interfacce di rete (VPN, macchine virtuali), le elenca con il nome. Il README spiega il permesso del firewall di Windows per le reti private e il caso delle Wi-Fi aziendali che isolano i dispositivi.

### Rendering

- Three.js con **`WebGLRenderer`** (WebGL2). Non usare `WebGPURenderer`.
- **Il vetro opaco è geometria opaca**, non trasparente: niente rifrazione, niente ordinamento, niente overdraw. Le sagome sono ombre morbide calcolate nello shader del pannello, a partire dalle posizioni di massimo 6 personaggi vicini.
- Poiché il vetro nasconde ciò che c'è dietro, usa stanze e porte come **portali** e disegna solo le stanze visibili. È il risparmio più grande di questa mappa.
- Nemici a **parti rigide istanziate**: 10–14 segmenti per corpo, una `InstancedMesh` per segmento, animazione procedurale calcolata nel core e scritta nel buffer delle istanze. Le luminarie addosso sono un attributo per istanza.
- Geometria statica unita per stanza. Due set di luce precalcolata per zona, accesa e spenta, con dissolvenza.
- Luminarie, vampate e lampade sono sprite o materiali emissivi, non luci vere. Al massimo una luce dinamica con ombra: la torcia locale.
- Esterno: un piano di nebbia con sagome istanziate. Neve e cenere in un solo sistema di particelle sulla GPU.
- Particelle, decalcomanie e frammenti in pool a dimensione fissa. Risoluzione dinamica tra 60% e 100%.
- Compila tutti gli shader durante il caricamento: nessuno scatto al primo sparo.

### Audio

Web Audio senza AudioWorklet. Massimo 24 voci con priorità per distanza e pericolo. HRTF solo per le 6 più importanti. Suoni oltre un vetro chiuso: filtro passa-basso.

## 7. Budget prestazionali

Misura in build di produzione, con 4 giocatori (bot compresi) e 32 nemici vivi, per 10 minuti, a 1080p, nell'atrio con l'albero acceso. Macchina di riferimento: un portatile aziendale con grafica integrata. Annota il modello in `docs/prestazioni.md`.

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

`F3` mostra frame time p50/p95/p99, draw call, stanze disegnate, tempo WASM, latenza, perdita, trasporto in uso e nemici vivi.

## 8. Accessibilità e opzioni

FOV 70–110, sensibilità separata in mira, tasti riassegnabili, tieni premuto o alterna per mira e scatto, scuotimento e lampi riducibili (luminarie intermittenti comprese), luminosità minima regolabile per le zone spente, mirino e colori configurabili, sottotitoli direzionali per i suoni importanti, volumi separati. Le informazioni di gioco non dipendono mai solo dal colore.

## 9. Milestone

Procedi in ordine. Alla fine di ognuna esegui le verifiche, riporta i **numeri misurati** e correggi ciò che non passa prima di proseguire. Se non puoi verificare qualcosa, per esempio un secondo PC fisico, dillo e spiega come farlo a mano.

- **M0. Prova tecnica.** Verifica gli strumenti e chiedi prima di installare quelli mancanti. Un cubo si muove, simulato in WASM su client e server. *Passa se* due browser si vedono tramite l'IP locale (non `localhost`), WebRTC funziona su HTTP oppure scatta il ripiego, e il blocco del puntatore funziona.
- **M1. Il cuore, a blocchi grigi.** Tutto il piano terra come volumi, giocabile solo la zona di partenza. Movimento, Fusibile e Schiaccianoci, Brinato, barricate, ondate, prime sagome sul vetro. *Passa se* chi lavora in sede riconosce le stanze, è divertente da soli per 10 minuti e i budget reggono con 32 nemici. **Fermati e fammi giocare.**
- **M2. Co-op.** 4 giocatori, predizione, compensazione, a terra e rialzo, riconnessione. *Passa se* resta giocabile con 80 ms di latenza e 3% di perdita simulati.
- **M3. Economia e mappa completa.** Sblocchi, primo piano, rete elettrica, pacco casuale, armi, badge, trappole, estintori. *Passa se* i log rispettano i criteri della sezione 3. **Fermati e fammi giocare.**
- **M4. Identità.** Natale post-apocalittico in ogni stanza, animazioni, audio, zampogna, personaggi, menu.
- **M5. Rifinitura.** Opzioni, profilazione, bilanciamento con i bot, README.

### Test automatici

- Test Rust per collisioni, flow field sui due piani, economia e formule delle ondate.
- **Mappa chiusa**: bot che camminano, scattano e saltano a caso contro ogni parete per un milione di tick. Nessuno esce dall'edificio o entra in una zona non sbloccata.
- **Pacco casuale**: su 10.000 semi ogni stanza candidata esce tra il 4% e il 6% delle volte, e la cassa è sempre raggiungibile una volta aperta la zona.
- **Vie di fuga**: ogni zona aperta ha almeno due uscite, oppure è un vicolo cieco dichiarato (T9, T23, T20).
- Stesso seme e stessi input producono lo stesso stato finale in Node e nel browser.
- `npm run sim`: 200 partite con bot senza grafica. Riporta ondata raggiunta, ondata di apertura del primo piano, redditi per fonte, nemici bloccati e risultato per posizione del pacco.
- `npm run bench`: scena peggiore nel browser. Fallisce se supera i budget.
- Simulatore di latenza, jitter e perdita integrato in `Transport`.

## 10. Fuori dalla prima versione

Account, matchmaking via Internet, dispositivi mobili, competitivo tra giocatori, altre mappe, zone esterne, editor, missioni narrative, progressione permanente, WebGPU. Non predisporre astrazioni per queste funzioni.

## 11. Come lavorare

- Prima di scrivere codice, presenta in una pagina piano, struttura delle cartelle e i 3 rischi principali. Poi parti da M0 senza attendere conferma.
- Se la piantina e la tabella della sezione 4 non coincidono, segui la piantina e segnala la differenza.
- Usa versioni recenti e fissate delle dipendenze, e tienile poche. Leggi la documentazione attuale di Three.js e `node-datachannel` invece di affidarti alla memoria.
- Nessun valore di bilanciamento nel codice: tutto in `config/`, ricaricabile senza riavvio in sviluppo.
- Niente segnaposto spacciati per finiti: ciò che manca va in `docs/stato.md`.
- Inizializza git e fai un commit per ogni passo funzionante. La foto della piantina resta fuori dal repository e dal gioco pubblicato.

**Finito** significa: quattro colleghi sulla stessa rete aprono un link, riconoscono il proprio ufficio, giocano mezz'ora senza scatti né disconnessioni, perdono, e premono «Rigioca».
