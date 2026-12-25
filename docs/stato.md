# Stato

## Telefono: comandi a dita e schermo piccolo (25/12/2026)

Dal telefono si giocava solo con un controller, e gli indicatori coprivano mezzo schermo. Adesso si gioca con le dita, e menu e indicatori sono ridisegnati per i telefoni anche per chi usa il controller. Cambia solo il client: server, core e regole sono quelli di prima. I gesti sono nel README.

| Cosa | Com'è adesso |
|---|---|
| Avvio | «Gioca» aspettava il blocco del mouse, che su iPhone non esiste. Con le dita si entra senza, come già con il controller |
| Comandi | Leva che nasce sotto il pollice sinistro, visuale trascinando a destra anche da un pulsante, nove pulsanti. Per comprare o riparare si tocca la scritta |
| Indicatori | In alto e più piccoli. In classifica i primi tre e chi gioca, delle eliminazioni le ultime tre |
| Campo visivo | Sugli schermi piccoli un valore a parte, 60°: i nemici appaiono circa il 45% più grandi che a 80°. La mira toglie gradi in proporzione |
| Menu | Da 667×331 in su le quattro modalità, «Avvia partita», «Riprendi» e «Un'altra partita» si toccano senza scorrere |
| Primo avvio | Dal sito si scaricano circa 23 MB e poi si prepara la grafica: con un PC 10–19 s, a pulsanti spenti e senza spiegazioni. Ora il menu dice quanto manca, e se il download fallisce lo scrive |
| Orientamento | Android: schermo intero, bloccato in orizzontale. iPhone: a telefono dritto un avviso chiede di girarlo |

- **Come funziona:** `packages/client/tocco.ts` trasforma le dita negli stessi tasti di tastiera e controller; `pollTouch` e `drive` in `main.ts` li passano alla predizione. A ogni tocco il browser aggiunge finti eventi del mouse: `fingers` li scarta, o il gioco tornerebbe a mouse e tastiera.
- **Dove si regola:** leva e soglia dello scatto in cima a `tocco.ts`; velocità della visuale in `DRAG` di `main.ts`; pulsanti e indicatori nel blocco «Schermi piccoli e comandi a dita» di `index.html`. «Schermo piccolo» vuol dire un lato fino a 500 punti: è scritto in `small` di `main.ts` e nelle `@media` di `index.html`, da cambiare insieme. I MB del primo avvio sono in `data-mb` di `#carica`: se non tornano più, `test:tocco` fallisce.
- **Mira e Giù:** con le dita restano attivi finché non si ritoccano, qualunque sia l'opzione in pausa. Con la leva in fondo Giù serve solo a scivolare: alla fine, o se manca lo slancio, si torna a correre in piedi.
- **Chi bara:** girare di scatto e staccare il dito non viene preso per una mira automatica. Nessun errore in 24.000 partite simulate da 60 scatti, tra 15 e 60 fotogrammi al secondo.
- **Limiti:** su iPhone lo schermo intero si ha solo aggiungendo il gioco alla schermata Home. Contro chi usa il mouse, chi gioca con le dita resta svantaggiato anche con la mira assistita.
- **Primo colpo in corsa:** con le armi a colpo singolo va perso, per tutti e non solo con le dita. Dopo uno scatto l'arma è pronta in 0,2 s (`daScattoASparo`), ma il clic viene ricordato per 0,12 (`CLICK_MEMORY` in `player.rs`). Col dito si nota di più, perché per scattare basta spingere la leva in fondo. Regola lasciata com'era.
- **Da provare su telefoni veri:** durata del primo avvio, fluidità, calore, comodità dei pulsanti, schermo intero e rotazione su Android, audio e bordo dello schermo su iPhone. Qui tutto è stato provato in Chrome, che finge misure, dita e funzioni mancanti.
- **Verifiche:** passano tipi, core (62 prove), build e tutte le prove `test:*`, compresa la nuova `test:tocco`. Menu, partita, pausa, console e finale guardati in foto a sei misure di telefono e tablet; a 1280×720 il gioco è quello di prima. `npm run bench` supera i soliti due limiti su nove, senza peggiorare: triangoli (da 301.587 a 311.262 in due misure, su 300.000) e avvio (circa 7,2 s su 5).

## Sede come nei video: tetto, vetrate e arredi (25/12/2026)

Rifatta sui due video dell'atrio e dell'ufficio Prodotto. Pianta, varchi, percorsi e struttura del piano di sopra sono quelli di prima.

| Cosa | Com'è adesso |
|---|---|
| Soffitto | Tetto di legno a tre navate: gronda a 7 m, colmo tra 8,9 e 9,7 m. Si vede da ogni stanza che non ha un piano sopra. Le altre restano alte 4 m, con i travetti a vista |
| Vetrate | Box alti 3 m, aperti in alto, con binario e montanti d'alluminio e fasce satinate. Restano opache: luci e sagome funzionano come prima |
| Bagni | I due WC sono di legno: pareti di tavole fino al tetto, pavimento, divisori, piani dei lavandini, cornici e una porta scorrevole |
| Sale Clienti 1 e 2 | Chiuse in muratura fino al tetto, intonacate come il perimetro. I passaggi sono nello stesso posto |
| Loghi | REGALO-GRIDO (sei pacchetti col nastro), Trigenera (tre anelli allacciati), Bee-Chair (una b a forma di sedia) e Vismondo (un mappamondo con la V) sui vetri delle loro stanze; da dentro si leggono al rovescio |
| Porte chiuse | Scorrevoli di vetro con maniglione: la sagoma di chi c'è dietro si vede anche lì |
| Finestre | Più grandi, in ferro antracite a riquadri, in parte ad arco, con le tende a rullo |
| Arredi | Lampade a campana, cemento chiaro lucidato, scrivanie bianche, piante in vaso, colonne con tubi e valvole. Decorazioni di Natale e coperture sono rimaste |

- **Cosa cambia in partita:** negli uffici senza un piano sopra le granate passano sopra le vetrate, e i colpi si fermano sulla falda e non più a 4 m. Tra l'atrio e gli uffici accanto il vetro sale fino al tetto: senza, dal ballatoio si sparerebbe negli uffici. In Prodotto c'è un ostacolo nuovo, la torre dell'aria.
- **Stanze chiuse:** nei bagni e nelle Sale Clienti le sagome si vedono solo dalle finestre, non più attraverso le pareti interne, e le granate non passano sopra i muri. Il passaggio tra WC e Sala Clienti 2, che cede all'ondata 10, è chiuso da assi inchiodate invece che da un vetro.
- **Dove si regola:** una stanza si chiude con `"pareti": "legno"` o `"muratura"` in `config/mappa.json`; forma del tetto in `tetto` di `config/mappa.json` (fino a 4 navate); altezza delle vetrate in `GLASS_H` di `packages/sim/mappa.ts`; tetto, muri, finestre, vetrate e colonne in `scripts/struttura.ts`; posizione dei loghi in `scripts/stanze.ts`, disegno in `scripts/disegni.ts`.
- **Il core conosce il tetto:** `Nave` in `crates/sim/src/lib.rs`. Ferma i colpi e fa rimbalzare le granate secondo la pendenza.
- **Sagome e finestre:** sul perimetro non c'è più una parete tutta di vetro ma muro con finestre, e le sagome si vedono da lì. Regge la regola «9 volte su 10»: in 57 assalti su 59 la sagoma è su una finestra almeno 1 s prima che ceda la barricata (mediana 3,1 s). I posti li sceglie `drawWalls` in `scripts/struttura.ts`, che evita quadri, arredi e colonne ma non le piante.
- **Triangoli:** il tetto ne aggiunge fino a 37.000 per immagine. Per compensare, i dettagli minuti si perdono un po' prima (`#attic` e `#coarse` in `packages/client/scene.ts`) e le armi alle rastrelliere e dei compagni non si disegnano più quando sono alle spalle.
- **Il caso delle pareti:** in `drawWalls` viene da dove sta ognuna, e `restart` rimette la sequenza in pari. Così chiudere una stanza non sposta gli arredi delle altre.
- **Controllo nuovo:** `npm run build` si ferma anche se qualcosa di disegnato chiude un passaggio libero.
- **Prove ritoccate:** `prova-partite.ts`, parte `pressione`, guarda le finestre disegnate davvero e non più tutto il perimetro. In `prova-ombre.ts` una telecamera è spostata: finiva contro un bancone delle coperture. In `browser.ts` chi entra aspetta di vedere in elenco la stanza già aperta: due browser insieme potevano finire in stanze diverse, e `test:latenza` falliva per quello.
- **Verifiche:** passano tipi, core (62 prove, una nuova sul tetto), build e tutte le prove `test:*`. `test:latenza` è passata 3 volte su 4: nell'altra Chrome non aveva aperto WebRTC entro 15 s. Le 34 stanze sono state controllate in foto. Chiusi i bagni e le Sale Clienti, le prove sono state rifatte tutte e passano. `test:puntatore` va lanciata da sola: con altre prove in corso il browser non risponde in tempo.
- **Equilibrio:** in 200 partite simulate l'ondata mediana è 7, 6, 7 e 8 con 1, 2, 4 e 6 giocatori, uguale prima e dopo aver chiuso le quattro stanze. Prima delle coperture era 7, 6, 8 e 9 su 72 partite: quanto dello scarto venga da loro non è stato misurato. Resta da provare giocando.
- **Prestazioni:** come prima delle modifiche, misurate una versione dopo l'altra: tabella in `docs/prestazioni.md`. Triangoli e avvio superano i limiti, come già nella versione di partenza.

## Gioco delle armi (24/12/2026)

Quarta modalità, con la sua voce nel menu e le sue stanze: tutti contro tutti, fino a 10. Si sale una scala di 15 posti, uno a uccisione: 14 armi, dal Fusibile al Tagliabete, e per ultima la torcia; vince chi la completa o, dopo 10 minuti, chi è più avanti. Le regole per chi gioca sono nel README.

- **Dove si regola:** ordine delle armi in `config/scala.json`, durata in `durataArmi` (sezione `deathmatch` di `config/gioco.json`). Durata, attesa di rientro e danno della torcia si cambiano anche dalla console. Danni e rientro sono quelli di Free for All.
- **Come funziona:** `climb_ladder` in `crates/sim/src/enemy.rs`. Il posto nella scala sta in `score`, che in Free for All conta i punti: per questo snapshot, posto riservato e classifica non hanno campi nuovi. Conta solo l'uccisione fatta con l'arma del posto in cui si è.
- **Fine partita:** dopo l'uccisione decisiva si resta in campo 0,8 s senza più danni, il tempo che serve alla killcam.
- **Eliolancia:** in tutte le modalità PvP un razzo in pieno toglie 150 (`razzoDiretto`, anche dalla console) e quindi elimina; prima contava solo l'esplosione, 80-90 su 100. Chi è vicino prende gli stessi danni di prima.
- **Aggiungere una modalità:** numero in `MODE` (core e `sim.ts`), nome in `MODE_ID` (`proto.ts`), voce in `MODE_LABEL` e `MODE_BTN` (`main.ts`).
- **Verifiche:** passano tipi, core (61 prove), build, `test:armi` (nuova), `test:deathmatch`, `test:tdm`, `test:coop`, `test:vista`, `test:suoni` e le partite simulate `mappa`, `pacco` e `4`. Menu e classifica finale controllati in foto a 1280×720. Dopo aver aggiunto la torcia in fondo alla scala sono passate di nuovo tipi, core, build e `test:armi` nelle parti `nucleo` e `server`. Da eseguire: `test:armi browser`, `test:deathmatch`, `test:tdm`, `test:radar`, `test:rete` e `test:browser`.

## Radar e armi a metà prezzo (24/12/2026)

In alto a sinistra c'è un radar, in tutte le modalità: compagni in verde, avversari che sparano in rosso, cassa in oro. Tiene 15 metri; oltre, di chi spara e della cassa resta solo la direzione sul bordo. Le uccisioni stanno ora sotto il radar.

- **Come funziona:** `packages/client/radar.ts`. Uno sparo resta segnato 1,8 s dov'è partito: il radar non segue chi ha smesso di sparare. Una freccia al posto del tondo indica l'altro piano.
- **Prezzi:** in Free for All e Deathmatch a squadre armi e munizioni alle rastrelliere costano la metà: `prezzoArmi` (0,5) in `deathmatch` di `config/gioco.json`. Le targhe mostrano il prezzo della modalità. Non cambiano il pacco (900 Wh), la SNOCUTRICE, le palline e tutto Brinati.
- **Verifiche:** sulla versione unita alle sei armi al muro passano tipi, core (57 prove, una nuova sui prezzi), build, il prezzo di ogni rastrelliera nelle tre modalità e un ingresso in Free for All con Chrome. Passano anche `test:radar` (nuova), `test:tdm`, `test:deathmatch` e `test:browser`; quest'ultima al primo giro era fallita (il salto non partiva) con il PC molto lento, poi è passata due volte. Il radar costa in media 0,07 ms per fotogramma. Solo prima dell'unione: `test:vista`, `test:suoni` e 200 partite simulate.

## Deathmatch fino a 10 giocatori (24/12/2026)

Il Deathmatch tutti contro tutti passa da 6 a 10 giocatori, come già quello a squadre (5 contro 5). Brinati resta a 6.

- **Dove si regola:** `roomCapacity` in `packages/proto/proto.ts`. Oltre 10 bisogna alzare anche `MAX_PLAYERS`, nel core e in `packages/sim/sim.ts`.
- **Verifiche:** passano tipi, build, core (55 prove), `test:deathmatch` (con un caso nuovo: dieci in partita, l'undicesimo fuori, nessuno nasce addosso a un altro), `test:tdm` e `test:coop`. Sala d'attesa, pausa, classifica in partita e finale controllate in foto a 1280×720 con dieci giocatori. Resta da provare con dieci persone vere.

## Brinati più lenti, nei passi e nei gesti (24/12/2026)

La velocità massima di tutti i Brinati scende di circa il 20%, e così il ritmo delle animazioni. Chi cammina fa 4,2 m/s: ora semina il Brinato veloce, non la Folata.

| | Prima | Adesso |
|---|---|---|
| Brinato veloce | 4,6 m/s | 3,7 m/s |
| Folata | 5,4 m/s | 4,4 m/s |
| Zampognaro | 2,16 m/s | 1,7 m/s |
| Tetto di chi è potenziato dalla zampogna | 6,05 m/s | 4,9 m/s |
| Carica e recupero del colpo, Brinato | 0,4 e 0,7 s | 0,5 e 0,9 s |
| Scavalco, Brinato | 1,0 s | 1,25 s |

- **Come funziona:** `ritmo` (0,8) in `nemici` di `config/gioco.json`, anche dalla console, rallenta insieme i tempi di gioco e l'animazione di scavalco, colpo, balzo e canto: il danno arriva ancora quando si vede il colpo. Il balzo della Folata è più lento ma copre la stessa distanza. Le falcate sono più lunghe e meno frequenti, coi piedi fermi a terra (scivolano al massimo dell'1,9%).
- **Non cambiano:** i Brinati lenti (1,3 m/s), la quota di veloci per ondata, il tempo per strappare le assi e quanti entrano: in 60 secondi 8, 15 e 24 alle ondate 1, 4 e 8, come prima.
- **Equilibrio:** in 72 partite simulate l'ondata mediana è 8, 6, 9 e 10 con 1, 2, 4 e 6 giocatori, contro 7, 6, 7 e 10. Resta da provare giocando.
- **Verifiche:** passano tipi, core (55 prove, una nuova sul ritmo), partite simulate e tutte le prove `test:*` tranne `test:puntatore`, non eseguita. Il PC di prova rallentava: `test:browser` è passata al secondo tentativo, `test:latenza` 4 volte su 7 (le ultime 4 di fila; `main`, alternata, 5 su 5). `npm run bench` supera più limiti del solito, ma allo stesso modo su `main` misurato subito prima: va rifatto a PC scarico.

## Brinati di base: due velocità, più veloci ondata dopo ondata (24/12/2026)

I Brinati di base sono lenti (1,3 m/s) o veloci (4,6 m/s, la massima di prima). Le velocità di questa sezione sono poi scese: vedi sopra. La velocità intermedia, 3 m/s, non c'è più.

| Ondata | 1 | 2 | 3 | 4 | 5 | 6 e oltre |
|---|---|---|---|---|---|---|
| Quota di veloci | 10% | 28% | 46% | 64% | 82% | 100% |
| Velocità media, un giocatore | 1,7 m/s | 2,3 | 2,8 | 3,5 | 4,2 | 4,6 |
| Velocità media di prima | 1,3 m/s | 1,6 | 2,1 | 2,9 | 3,4 | 3,7 |

- **Da sapere:** prima la prima ondata era tutta lenta e alla sesta correva meno di metà. Con la nuova regola le ondate dalla 1 alla 8 sono quindi in media più veloci di prima; dalla 9 in poi non cambia nulla.
- **Dove si regola:** `nemici` in `config/gioco.json`, anche dalla console: `lento`, `corsa`, `quotaVeloci` (quota alla prima ondata), `ondataVeloci` (da quando corrono tutti).
- **Non cambiano:** Folata e Zampognaro. La velocità dello Zampognaro ora ha una voce sua (`zampognaro`, 2,16 m/s), perché dipendeva da quella intermedia.
- **Equilibrio:** in 72 partite simulate l'ondata mediana è 7, 6, 7 e 10 con 1, 2, 4 e 6 giocatori, contro 7, 6, 8 e 9 sulla stessa mappa con le velocità di prima. I bot non sono persone: resta da provare giocando.
- **Verifiche:** le stesse prove della sezione qui sotto, tutte superate, più una nuova nel core che controlla le due velocità e le quote. `npm run bench` rispetta otto limiti su nove: triangoli al pelo (299.755 su 300.000), avvio oltre (8,0 s su 5; 6,5 nella misura precedente).

## Stanze più grandi e due finestre murate (24/12/2026)

La superficie calpestabile passa da 1950 a 2774 m². L'atrio (T12) e i suoi ballatoi non si sono mossi: stesse pareti, stesso albero, stessi passaggi.

| Stanza | Prima | Adesso |
|---|---|---|
| Ristoro | 3,0 × 7,9 m | 4,9 × 10,4 m |
| Guardaroba | 2,9 × 7,9 m | 4,6 × 10,4 m |
| Bagni (T20, T23) | 5,0 × 4,0 e 3,9 × 5,6 m | 6,1 × 5,0 e 5,5 × 6,3 m |
| Corridoio ovest, corridoio est | larghi 2,1 e 2,6 m | larghi 3,9 e 4,7 m |
| Corridoio di sopra | largo 2,6 m | largo 4,8 m |
| Disimpegno | 9,8 × 3,6 m | 12,3 × 5,0 m |
| Uffici | 49–84 m² | 79–115 m² |
| Mensa, sala controllo, magazzino | 149, 82 e 95 m² | 223, 135 e 141 m² |

- **Come:** in `config/mappa.json` la sede cresce attorno all'atrio, quindi a ovest e a nord le coordinate sono negative. Atrio est e vano scala hanno la misura di prima, spostati: erano già grandi, o legati ai gradini.
- **Finestre murate:** quella ovest di Prodotto (T1) e quella di Bee-Chair (T14), con `"murata": true` in `ingressi`. Sono muro per tutti e il core non le conosce. Ogni ala tiene altri ingressi.
- **Flusso dei Brinati:** numero e ritmo non sono cambiati. In 60 s ne nascono e ne entrano gli stessi di prima: 8 all'ondata 1, 15 alla 4, 24 alla 8, da quattro stanze diverse. Chi entrava dalle due finestre murate usa gli altri ingressi.
- **Nell'atrio si nota solo questo:** qualche pilastro sottile sulle pareti in comune segue i muri delle stanze accanto.
- **Limiti da ricordare:** griglia dei percorsi 184 × 100 celle da 0,4 m, da −5 m (`nav.rs`, `bot.ts`, `sim.ts`); mappa del suolo 1024 punti a 13 per metro (`GROUND` in `mappa.ts`). Se una stanza esce dalla mappa del suolo, `npm run build` si ferma.
- **Equilibrio:** in 72 partite simulate l'ondata mediana è 7, 6, 8 e 9 con 1, 2, 4 e 6 giocatori; prima era 7, 6, 9 e 10. Con 18 partite per gruppo è uno scarto normale.
- **Due prove corrette, il gioco andava bene:**
  - `test:rete` falliva circa una volta su quattro: misurava la corsa di chi bara prima di conoscerne la posizione, e contava come corsa i 27,5 m dall'origine alla partenza.
  - `npm run sim` sceglieva le stanze con un passo fisso, che con le nuove misure ne saltava una. Ora le prova tutte a turno.
- **Verifiche:** passano tipi, core, partite simulate, `test:coop`, `test:deathmatch`, `test:tdm`, `test:accovacciamento`, `test:ombre`, `test:vista`, `test:suoni`, `test:rete`, `test:browser`, `test:predizione` e `test:latenza`. Tutte le stanze controllate in foto.
  `npm run bench` rispetta otto limiti su nove: i triangoli sono rientrati (294.964 su 300.000), l'avvio resta oltre (6,5 s su 5).

## Musica in tutte le modalità (24/12/2026)

«Carol of the Meows» dei Guster parte entrando in partita in Brinati, Deathmatch, Deathmatch a squadre e nella visita, e si ferma tornando al menu. Accensione, volume e brano stanno nel menu di pausa.

- **Come:** il player di YouTube in un riquadro (`packages/client/musica.ts`), comandato con i messaggi della sua API. Nella pagina non entra codice di YouTube; la CSP del server ora ammette riquadri solo da `www.youtube-nocookie.com`.
- **Peso:** a 1080p p95 16,8 ms con musica accesa e spenta. Il caricamento del player costa un fotogramma da 50–67 ms, all'ingresso.
- **Prove:** `npm run test:musica`. Nelle altre prove con il browser la musica è spenta (`Page.musica` in `scripts/browser.ts`), così non dipendono da Internet.
- **Da sapere:** YouTube può mostrare pubblicità prima del brano.
- **Verifiche:** sulla versione unita al controller passano `test:musica`, `test:browser`, `test:tdm`, `test:deathmatch` e `test:accovacciamento`. Con un clic vero e le regole audio normali la musica parte in Chrome ed Edge.

## `test:coop` falliva una volta su 20: corretta la prova, il gioco andava bene (24/12/2026)

Il pacco compare in uno di 20 posti a caso. In T11 ha accanto una rastrelliera, e la prova premeva «usa» guardando sempre dalla stessa parte: lì comprava alla rastrelliera e il pacco restava chiuso («mai successo: il pacco si apre per tutti»). In T11 falliva sempre, negli altri 19 posti mai (1.200 aperture simulate).

Ora chi apre guarda il pacco, e si apre in tutti e 20. `npm run sim` controlla che resti così in ogni posto, anche se la mappa cambia.

## Unione dei due lavori paralleli (24/12/2026)

Due serie di commit partivano da `3e9174a` e facevano in parte le stesse cose. Dove si sovrapponevano è rimasta la versione che era già su `main`.

| Argomento | Cosa è rimasto |
|---|---|
| Accovacciata | Quella di `main`, con scivolata e bersaglio abbassato in Deathmatch |
| Macchine | Timbratrici e SNOCUTRICE di `main`. Le cinque macchine dell'altra serie non ci sono: velocità e cadenza doppie non esistono nel gioco |
| Inizio ondata | Quello di `main` |
| Energia | Cifre in Wh, e in kWh con la virgola da 1000 in su. Le scrive solo `packages/sim/energia.ts` |
| Granata | Gesto di lancio in `arma.ts` (`COOK` e `TOSS`), scoppio in `esplosione.ts`, grande quanto il raggio vero anche in Deathmatch e per i razzi. Danno, raggio e tempi sono quelli di `main` |

I compagni si vedono lanciare: la sinistra lascia l'arma, carica dietro la spalla e frusta in avanti (`THROW_PATH` in `anim.rs`). Le macchine scartate si ritrovano nel commit `0ad0da7`.

**Verifiche.** Passano tipi, core, partite simulate, `test:coop`, `test:deathmatch`, `test:tdm`, `test:accovacciamento`, `test:ombre`, `test:browser`, `test:vista`, `test:rete`, `test:predizione` e `test:suoni`. Due punti aperti, presenti anche su `main` prima dell'unione (`ef3115e`):

- `npm run bench` supera due limiti su nove: triangoli (357.282 nella peggiore immagine, 304.552 prima dell'unione, limite 300.000) e avvio (6,3 s, prima 6,8 s, limite 5 s). La fluidità resta nei limiti: p95 16,8 ms.
- `npm run test:latenza` è instabile: chiede oltre il 90% di colpi confermati, ma ne conta meno di venti. Sulla versione unita ha dato 88,2% e poi 100%, su `main` 90,0%.

## Scatti vicino al portone dell'atrio: corretti

**Cosa si vedeva.** Nell'atrio la posizione a volte saltava, e `npm run test:browser` falliva ogni tanto con «correzioni visibili nella predizione».
Il portone non c'entra: è solo il posto dove si gioca nei primi 25 secondi. Client e server vedevano i Brinati negli stessi punti, tranne nel terzo caso qui sotto.

| Causa | Scarto misurato | Correzione |
|---|---|---|
| **Comandi buttati dal server.** Se il processo resta fermo oltre 0,3 s salta dei tick, ma concedeva comunque un comando per tick: l'arretrato non si smaltiva più. Restavano 0,3–0,5 s di ritardo fino a fine partita, poi la coda da 32 traboccava e i comandi più vecchi sparivano | Fino a 3,8 m, in 3 giri su 12 | `packages/server/server.ts`: anche i tick vuoti o saltati danno diritto a un comando, e la coda ne tiene 128. Chi ne manda troppi non corre comunque di più |
| **Cadute e rialzi.** Il server fermava o liberava il giocatore all'istante, mentre il client aveva già previsto altri passi | Da 1 a 21 cm le cadute, fino a 40 cm i rialzi, che il contatore non registrava | `on_foot` in `player.rs`: per il movimento valgono da quando il comando li vede (`view` arriva a `life_at`). A quel punto il client ha già ricevuto lo snapshot che li annuncia |
| **Comandi vecchi di oltre 200 ms.** Il server urtava i Brinati in un punto diverso da quello visto dal client | Fino a 4,4 cm, con il server fermato apposta | `rewind` in `player.rs`: per camminare vale tutta la storia, circa mezzo secondo. Per colpire il limite resta 200 ms |

- **Cosa cambia giocando:** chi cade fa ancora qualche passo, per il tempo che il colpo impiega ad apparire sul suo schermo (mezzo secondo al massimo). Danni, bersagli e conto alla rovescia partono subito, come prima.
- **Perché capitava solo ogni tanto:** serviva una caduta, oppure un rallentamento del PC che ospita.
- **Verifiche (`23/12/2026`):** 12 giri di `npm run test:predizione -- 12` con due browser: 24 misure, 10 cadute, nessuna correzione. `test:latenza`, `test:rete` e `test:coop` superate; `test:browser` superata cinque volte di fila.
  Con il server fermato apposta per 0,6 e 1 s: nessuna correzione, e la coda torna subito a 2–3 comandi. `test:rete` ora comprende un blocco di 0,7 s, che con il server di prima fallisce.
- **Unita il 23/12/2026 ai file con i Brinati nuovi** (commit `b320cb1`, ramo `claude/funny-rhodes-c6a3e9`). Con due browser, la stessa prova prima e dopo:

| Prova | Prima | Adesso |
|---|---|---|
| Server fermato apposta per 0,7 e 1 s | 10 correzioni, la peggiore di 297 cm; restano 31 comandi in coda | nessuna; 2 in coda |
| Partite con cadute e rialzi continui, 40 s | 236 correzioni, la peggiore di 228 cm (12 cadute, 11 rialzi) | nessuna (10 cadute, 9 rialzi) |

Finché nessuno cade, il motore dà partite identiche a prima: 216 partite, 2,8 milioni di confronti. Alla caduta cambia solo lo slancio di chi cade (147 casi): in rete locale, correndo, si avanza ancora di circa mezzo metro.
Passano `npm run check`, `npm run build`, `test:sim`, `test:rete`, `test:predizione` (3 giri), `test:browser`, `test:latenza`, `test:coop`, `test:vista`, `test:suoni` e `npm run bench` (nove limiti su nove). In 72 partite simulate l'ondata mediana con 1, 2, 4 e 6 giocatori è 7, 7, 9 e 10 (prima 7, 6, 9 e 10).

- **Resta una quarta causa, rara e piccola, che c'era già.** Quando muore un Brinato che tocca chi gioca, il client lo toglie subito, mentre il server per qualche passo lo considera ancora lì. Con 32 Brinati addosso: 2 correzioni in 75 s, di 2,2 e 3,3 cm, ammorbidite sullo schermo. Provocandola apposta arriva a 9 cm (11 con la versione di prima); senza morti, nessuna.
- **Resta aperto:** la prima di sei esecuzioni di `test:browser` è fallita su un altro controllo, 35 snapshot in 1,5 s dopo il ripiego su WebSocket quando ne servono più di 35. Sembra un rallentamento del PC, ma non è dimostrato.

## Prove del core: quattro da aggiornare, nessun difetto nel gioco (23/12/2026)

Commit `3b19751`, ramo `claude/affectionate-grothendieck-91c604`. Con le prove nuove di tutti i lavori di oggi, `npm run test:sim` ne passa 47 su 47.

| Prova | Caso | Perché falliva |
|---|---|---|
| `cook_throw_bounce_and_explode_kills_enemies` | Prova sbagliata, mai passata | Tirata dritta, la granata rimbalza sul davanzale e scoppia a 3,6 m: lì toglie circa 197, non 300. Ora si mira in basso, e una prova nuova controlla il danno che cala con la distanza |
| `drops_insta_ammo_double_and_despawn_work` | Prova sbagliata, mai passata | Il giocatore partiva dentro il muro della scala e il colpo andava di lato. I punti attesi erano quelli del corpo, ma il colpo andava in testa |
| `the_battery_holds_three_zones_and_two_in_a_storm` | Regola cambiata di proposito (`b00b31f`) | Il quadro generale ora aspetta l'inverter, che accende da solo la zona 1. La prova controlla anche i rifiuti senza inverter |
| `a_late_shot_hits_what_was_on_screen` | Regola cambiata di proposito (`ecd3cea`) | Un nemico appena comparso si colpisce dove il client lo mostra. **Il limite di 200 ms regge**: ora è provato al tick esatto, da entrambi i lati |

## Estintori: solo scenografia (23/12/2026)

- I sette estintori restano appesi dov'erano, ma non si usano più: niente scritta «svuota l'estintore», nuvola, suono o spia verde.
- Il core non li conosce: `mappa.ts` li mette in `extinguishers`, a parte dai punti usabili.
- Il rallentamento resta per Mezzogiorno e Arco Voltaico. In `config/gioco.json` si chiama `velocitaRallentato` (prima `lentezzaNuvola`).
- La modifica è quella del commit `ecc6df0` (ramo `claude/affectionate-grothendieck-91c604`), unita ai file di oggi. In più, il controllo delle pareti in `scripts/stanze.ts` guarda anche gli estintori.
- **Verifiche:** sulle stesse 9 partite il motore di prima, con gli estintori irraggiungibili, e quello nuovo danno stati ed eventi identici in quasi due milioni di confronti: il resto del gioco non è cambiato. Nel gioco vero, davanti a tutti e sette, nessuna scritta e nessun effetto premendo «usa».
  Passano `npm run check`, `npm run build`, `test:rete`, `test:coop`, `test:vista`, `test:browser`, `test:latenza`, `test:suoni` e `npm run bench` (nove limiti su nove, traffico 19,4 KB/s).
- **Equilibrio:** nelle 200 partite simulate l'ondata mediana con 1, 2, 4 e 6 giocatori è 7, 6, 9 e 10 (prima 7, 6, 8 e 11). Anche i giocatori simulati usavano gli estintori: senza, la differenza è minima.

## Brinati ridisegnati: tre personaggi e un movimento nuovo, 23/12/2026

| Categoria | Chi è | Triangoli da vicino / a media distanza / da lontano |
|---|---|---|
| **Brinato** | Chi è rimasto fuori con il piumino addosso: cappuccio gelato, penne di galaverna sulla schiena sempre dallo stesso lato, pala da neve o piccozza. La stoffa cambia tinta da uno all'altro | 4.916 / 1.571 / 509 |
| **Folata** | Una discesa mai finita: tuta da sci strappata, maschera incrinata che brilla, cresta di brina, sciarpa al vento, racchetta con la punta di ghiaccio | 4.111 / 1.436 / 562 |
| **Zampognaro** | Il pastore della novena: cappellaccio, vello, mantella, barba di ghiaccioli, zampogna sotto il braccio e bastone da pastore | 5.621 / 1.881 / 603 |

- **Disegno originale**, come chiede il brief: nessun personaggio esistente. Il corpo di base è quello CC0 di MakeHuman, tutto il resto nasce in `scripts/brinati.ts`.
- **Luci:** la luminaria strappata attorno al busto è la barra della vita, sette lampadine che si spengono dall'ultima alla prima. Gli occhi sono verde aurora e diventano viola quando lo Zampognaro chiama (prima l'aura era ambra).
- **Movimento** (`crates/sim/src/brinati.rs`): 21 ossa, piedi fermi a terra, gambe e braccia che si adattano da sole, davanzali scavalcati davvero, sciarpa e falde in ritardo sul corpo. Lo Zampognaro suona premendo l'otre e batte il tempo con il bastone.
- **Morte:** il corpo si congela un istante e va in 46 schegge. È solo grafica, più contenuta con le animazioni ridotte. Quando si ricomincia la partita spariscono e basta.
- **Non cambiati:** bersagli, tempi dei colpi, danni, velocità e suoni.
- **Per ritoccarli:** `node scripts/brinati.ts` (12 secondi, la prima volta scarica da GitHub il corpo di base), poi `npm run build`. Foto di controllo: `node scripts/foto.ts dist/foto brinati`.
- **Verifiche:** il motore di prima e quello nuovo, sulle stesse 30 partite, danno stati identici in oltre un milione di confronti: è cambiata solo la grafica. Passano `npm run check`, `npm run build`, `npm run sim` (200 partite), `test:rete`, `test:vista`, `test:coop`, `test:browser`, `test:suoni` e `npm run bench` (misure in `docs/prestazioni.md`). Due prove nuove nel core: i piedi appoggiati non scivolano e un colpo alla testa che si vede conta come tale.
- **Stabilità di `npm run test:latenza`,** misurata prima di correggere gli scatti di posizione: alternando le due versioni tre volte ciascuna, quella di prima è fallita una volta (troppo pochi colpi per giudicare) e quella nuova mai, con correzioni di posizione fino a 3,9 e a 0,6 cm. Con altre prove in corso sullo stesso computer anche quella nuova è fallita una volta, per 4 correzioni (la peggiore di 42 cm).

## Brinati rifatti: 3 categorie, modelli ibridi, moveset e suoni open-source

Ruoli e suoni valgono ancora; modelli, ossa e colori delle luci sono quelli della sezione qui sopra.

| Categoria | Ingresso | Ruolo e moveset | Modello 3D (`assets/brinati.bin`) |
|---|---|---|---|
| **Brinato** | Ondata 1 | Massa base (lento o veloce), artigliata (`40` danni), strappa barricate normalmente | Corpo low-poly chiuso ghiacciato (872 tri, 1,76 m), cristalli CC0 Quaternius, artigli e luminarie multicolore |
| **Folata** | Ondata 5 | Snella e veloce (`0,55×` vita), serpeggia lateralmente in avvicinamento, scavalca più in fretta (`0,65×`), balzo/affondo `LUNGE` (`28` danni) | Corpo scarno e affilato (760 tri, 1,60 m), spine dorsali CC0 rivolte indietro, lunghe lame di ghiaccio, luminarie ciano |
| **Zampognaro** | Ondata 8 | Raro e imponente (`2,6×` vita, resistente al contraccolpo `0,45×`), sfonda barricate più in fretta (`0,65×`), suona periodicamente (`CHANT`) accelerando i vicini entro 9 m (`+28%` velocità, `+25%` strappo, aura ambra) e colpisce ad area (`55` danni). Udibile fino a 38 m | Colosso (1.166 tri, 2,05 m), spallacci `ShoulderPads.glb` CC0, corona di cristalli, zampogna a 3 canne con otre pulsante e ghiere d'ottone |

- **Skinning GPU a 11 ossa:** `anim.rs` scrive le matrici 3×4 in `tBones` (`33×32`), disegnate da 3 `InstancedMesh` con shader PBR che campiona `tSup`/`tRel` CC0 (`Ice003`, `snow_02`, `Fabric028`, `pine_bark`, `Metal027`) e culling rapido dietro la camera / oltre 34 m.
- **Suoni 100% open-source:** tutte le 13 categorie audio dei Brinati (`passo`, `zampogna_passo`, `gemito`, `avviso`, `folata_verso`, `folata_balzo`, `zampogna_colpo`, `zampogna_canto`, `uccisione`, `corpo`, `testa`, `scricchiolio`, `strappo`) provengono da registrazioni OpenGameArt (CC0 / OGA-BY / CC-BY 3.0) impacchettate in `assets/suoni.bin` tramite `scripts/suoni-brinati.ts`, elencate in `ASSETS.md`. Le corrispondenti ricette sintetizzate sono state rimosse da `packages/client/audio.ts`.
- **Verifiche (`22/12/2026`):** `npm run check`, `npm run build`, `npm run test:suoni`, `npm run test:rete` (622/0), `node scripts/prova-partite.ts 18`, `cargo check --tests`, verifica WASM di spawn progressivo/moveset e ispezione visiva con `node scripts/foto.ts dist/foto brinati`.
- **Benchmark (`npm run bench`, 32 Brinati a 1080p):** tutti e 9 i controlli `OK` — `59` draw call, `272.940` triangoli max (limite 300.000), frame p50/p95/p99 `16,7 / 16,8 / 16,9 ms`, JS p95 `0,9 ms`, GC max `2,6 ms`, tick p99 `0,829 ms`, traffico `19,6 KB/s`, avvio `1,25 s`.

## Stanze allargate: ogni cosa di nuovo al suo posto, 23/12/2026

- **Causa principale:** allargando l'atrio, il suo angolo era finito dentro Sales (1,25 × 2,13 m con pareti e pavimenti doppi). Ora il confine tra CEO e Sales segue l'atrio: CEO è 1,25 m più larga, Sales 1,25 m più stretta.
- **Oggetti:** quadri, scritte, cavi, catene, neve e arredi spostati dove c'è davvero parete, soffitto o pavimento. La rastrelliera delle palline sul ballatoio est era dentro un pilastro: ora è 1,45 m più a sud.
- **Le macchie di sangue** si dipingono dopo gli arredi e saltano i punti già occupati.
- **Controllo automatico:** `npm run build` si ferma se due stanze si sovrappongono, se qualcosa è sospeso nel vuoto, davanti a un'apertura, dietro un pilastro o fuori dalla propria stanza. Sulla versione di prima segnala 59 punti, adesso nessuno.
- **Le coordinate in `scripts/ambienti.ts` sono in metri:** se si ridimensiona una stanza non la seguono. Il controllo dice quali vanno spostate.
- **Già presenti prima di questa modifica, corretti dopo** (vedi le prime due sezioni): quattro prove del core falliscono (`cook_throw_bounce_and_explode_kills_enemies`, `a_late_shot_hits_what_was_on_screen`, `drops_insta_ammo_double_and_despawn_work`, `the_battery_holds_three_zones_and_two_in_a_storm`). Vicino al portone, quando entrano i Brinati, la posizione prevista a volte si scosta da quella del server (fino a 103 cm prima, 31 cm dopo): per questo `npm run test:browser` fallisce ogni tanto.

## Stanze rifatte: superfici, luce e un segno per ognuna

| Cosa | Com'è adesso |
|---|---|
| Identità | Ognuna delle 34 stanze ha un oggetto che c'è solo lì: elenco in `scripts/ambienti.ts` |
| Superfici | 26 materiali fotografici CC0 con rilievo e lucentezza. Spigoli smussati ovunque |
| Vetri | Brina, colature, aloni e la luce della stanza accanto. Le sagome dei Brinati sono più nette di prima |
| Luce | Neon che sfarfallano, una luce d'accento per stanza, riflessi su pavimenti bagnati, buio negli angoli e ai bordi dello sguardo |
| Varchi | Pannelli, bancali e abete caduto al posto dei blocchi |

- **Diciannove arredi nuovi sono ostacoli veri** (`arredi.altri` in `config/mappa.json`): mappa, percorsi e partite con i bot sono stati riprovati.
- **I modelli dei Brinati non sono stati toccati**, come richiesto. Anche i compagni sono ancora a blocchi.
- La costruzione si ferma se un arredo intralcia porte, varchi, rastrelliere o pacco, se un ostacolo è invisibile o se qualcosa di esterno entra in una stanza.
- Con le animazioni ridotte nel sistema operativo i neon non sfarfallano.
- Per ritoccare la grafica: `node scripts/client.ts` ricostruisce in pochi secondi, `node scripts/foto.ts dist/foto ambienti T3,P6` fotografa le stanze.

## Armi rifatte: aspetto, movimento e suono

| Cosa | Com'è adesso |
|---|---|
| Forme | Otto disegni originali con spigoli smussati, da 5.400 a 11.700 triangoli |
| Superfici | Metallo, vernice graffiata, legno, cuoio e maglia, con riflessi, brina e la luce della stanza in cui ci si trova |
| Mani | Guanti e maglione del colore del ruolo. Il dito preme il grilletto, la sinistra fa la ricarica |
| Rinculo | Molle diverse per ogni arma, uguali a qualsiasi numero di immagini al secondo |
| Ricariche | A fasi, con caricatore, canne o tamburo che si muovono. Ogni suono parte con il suo pezzo |
| Sparo | Vampata, fumo, bossoli, scia e sbuffo d'impatto |
| Suono | Ripresa vera più il timbro dell'arma, tre varianti, eco del capannone. Quando i colpi stanno per finire si sente |

- **Il bilanciamento non cambia:** danni, cadenza, dispersione e rinculo sulla mira sono quelli di prima. Il resto è solo a schermo.
- **Chi ha ridotto le animazioni nel sistema operativo** vede anche rollio, lampi e contraccolpo nuovi attenuati.
- Puntale e Mezzogiorno hanno solo suoni sintetizzati: non ho trovato riprese adatte.
- `node scripts/banco.ts` fotografa ogni arma in 12 momenti senza avviare una partita.

## M3, economia e mappa completa: pronta da giocare

| Criterio | Esito |
|---|---|
| Tutta la sede giocabile, due piani, scala pagata a rate | Sì: 34 stanze, 17 varchi, 7 zone |
| Nessuno esce dall'edificio | Sì: 1.000.000 di passi su 8 combinazioni di zone aperte |
| Pacco in una stanza a caso su 20 | Sì: su 10.000 partite ogni stanza esce tra il 4,8% e il 5,2% delle volte |
| Un gruppo nuovo cade tra l'ondata 5 e la 8 | Con i bot: 5 da soli o in due, 6 in quattro |
| Nessuna fonte di kWh oltre il 70% nelle ondate 1–6 | Sì, la più alta è la precisione, 46–56% |
| Prima porta pagabile tra la fine della prima e della seconda ondata | Sì |
| Primo piano aperto tra l'ondata 4 e la 7 | In quattro sempre e in due quasi sempre, all'ondata 4. **Da soli di rado**: 4 partite su 30, e 0 su 7 nell'ultima serie |
| La sagoma si vede prima che la barricata ceda, 9 volte su 10 | Sul vetro c'è da almeno 1 s in 71 casi su 72. Che chi gioca la noti è da giudicare |
| In cerchio con 20 nemici senza incastrarsi | Nessun incastro in 4 minuti simulati. Che il giro sia bello da fare è **da giudicare giocando** |

**Regole scelte qui**

- **Folata e Zampognaro** sono nella tabella dei nemici del prompt, ma non nell'elenco di M3: arrivano con M4.
- **Stanze con una sola uscita:** T9, T20 e T23, già previste, più T6, T7, T15 e P5. Quando i pannelli di vetro e le assi cedono (ondate 6–12) restano T6, T7, T9 e T20.
- **Lucernari:** di sopra non ci sono barricate. I Brinati cadono ad almeno 8 m da chi gioca e il primo arriva addosso dopo circa 5 s.
- Il salto dal ballatoio è a senso unico, per chi gioca e per i Brinati.
- **Salto (Spazio):** circa 50 cm, un salto per pressione, costa il 12% del fiato. Gli ostacoli valgono dal pavimento in su anche in aria:
  non si sale su scrivanie, armadi e ringhiere, non si scavalcano finestre e Brinati, e saltare non evita i colpi. Chi supera il bordo del ballatoio può tornare indietro in volo,
  ma non attraverso il solaio. I valori sono in `config/gioco.json`: `altezzaSalto`, `fiatoSalto`, `controlloInAria`.
- I bot non comprano mai i badge: il loro equilibrio non è provato.

## M2, la cooperativa: pronta da giocare

| Criterio | Esito |
|---|---|
| Quattro giocatori, il quinto resta fuori | Sì |
| A terra 30 s, rialzo in 3,5 s, due rialzi automatici da soli | Sì |
| Chi perde la rete rientra entro 60 s con posto, posizione, kWh e colpi | Sì, da solo in circa 1,2 s. Vale anche ricaricando la pagina |
| Giocabile con 80 ms e 3% di perdita simulati | Sì: vedi `prestazioni.md` |
| Limiti di velocità con 32 nemici | Tutti tranne le pause di memoria, come in M1 |

**Regole scelte qui**

- A terra si spara ma non ci si muove, e i Brinati ignorano chi è a terra.
- Il conto alla rovescia si ferma mentre un compagno aiuta. Chi rialza non può sparare e guadagna 60 kWh.
- Se restano tutti scollegati la partita si ferma e aspetta, al massimo 60 s.
- Una seconda scheda con la stessa chiave prende il posto della prima, che si ferma.
- Un collegamento muto viene chiuso dal server dopo 6 s.
- Il pulsante «Pronto» del prompt non c'è: la partita parte con il primo che entra, e chi arriva durante la prima ondata gioca subito.

## M1, il cuore a blocchi grigi: pronto da giocare

| Criterio | Esito |
|---|---|
| Tutto il piano terra come volumi, giocabile la zona di partenza | Sì, 25 stanze con targhe. Le altre si vedono con `?visita` |
| Fusibile, Schiaccianoci, Brinato, barricate, ondate, kWh | Sì |
| Sagome sul vetro | Sì, visibili prima che i nemici arrivino all'ingresso |
| Mappa chiusa | Sì: 1.000.000 di passi, nessuna uscita |
| Budget con 32 nemici | Quasi: fuori limite 2 pause di memoria su 265 e 21 frame su circa 36.000 in 10 minuti. Vedi `prestazioni.md` |
| Chi lavora in sede riconosce le stanze | **Da giudicare giocando** |
| Divertente da soli per 10 minuti | **Da giudicare giocando** |

I bot arrivano all'ondata 5 da soli e 7 in quattro, in 3–6 minuti: mirano bene ma si muovono male.
Servono a scoprire regole rotte, non a dire se il gioco è divertente.

## Scelte da confermare

- **Due varchi non presenti nella piantina:** tra Commerciale FE e Atrio, e tra le due sale clienti. Senza, la zona di partenza non ha un percorso ad anello.
- **Corridoio ovest** diviso in due: la metà vicina all'atrio è nella zona di partenza, l'altra dietro uno sbarramento.

## Non verificato

- **Un secondo PC fisico.** Tutte le prove girano sullo stesso computer, quindi non passano da firewall, switch o Wi-Fi.
  Come farlo: `npm start`, aprire da un altro PC l'indirizzo stampato, premere F3 e leggere la riga `rete`.
- **I suoni all'orecchio.** Sono validi e non saturano, ma nessuno li ha ancora ascoltati. Vale anche per gli spari registrati e per le ricariche.
- **Le stanze giocando.** Le ho guardate in fotografia: se sono troppo buie, o se qualche arredo dà fastidio durante un'ondata, si capisce solo in partita.
- **La sensazione delle armi.** Rinculo, tempi delle ricariche e scosse sono stati guardati in fotografia, non giocati.
- **Quattro persone vere.** Le prove usano due browser e due bot, oppure quattro client senza grafica.
- **La difficoltà in gruppo.** I bot cadono quasi sempre tutti insieme e si rialzano di rado (0,4 volte a partita in quattro): non dicono se 30 s e 3,5 s sono i tempi giusti.
- Firefox e Safari.
- **La causa dei frame lunghi isolati** visti nella prova da 10 minuti. Sembra esterna al gioco.
  Come farlo: chiudere gli altri programmi e ripetere `node scripts/bench.ts 600`.

## Rimandato

- Velocità, tempi e costi: da ritoccare dopo la prima partita vera.
