# Stato

## Brinati rifatti: 3 categorie, modelli ibridi, moveset e suoni open-source

| Categoria | Ingresso | Ruolo e moveset | Modello 3D (`assets/brinati.bin`) |
|---|---|---|---|
| **Brinato** | Ondata 1 | Massa base (lento→passo→corsa), artigliata (`40` danni), strappa barricate normalmente | Corpo low-poly chiuso ghiacciato (872 tri, 1,76 m), cristalli CC0 Quaternius, artigli e luminarie multicolore |
| **Folata** | Ondata 5 | Snella e veloce (`0,55×` vita), serpeggia lateralmente in avvicinamento, scavalca più in fretta (`0,65×`), balzo/affondo `LUNGE` (`28` danni) | Corpo scarno e affilato (760 tri, 1,60 m), spine dorsali CC0 rivolte indietro, lunghe lame di ghiaccio, luminarie ciano |
| **Zampognaro** | Ondata 8 | Raro e imponente (`2,6×` vita, resistente al contraccolpo `0,45×`), sfonda barricate più in fretta (`0,65×`), suona periodicamente (`CHANT`) accelerando i vicini entro 9 m (`+28%` velocità, `+25%` strappo, aura ambra) e colpisce ad area (`55` danni). Udibile fino a 38 m | Colosso (1.166 tri, 2,05 m), spallacci `ShoulderPads.glb` CC0, corona di cristalli, zampogna a 3 canne con otre pulsante e ghiere d'ottone |

- **Skinning GPU a 11 ossa:** `anim.rs` scrive le matrici 3×4 in `tBones` (`33×32`), disegnate da 3 `InstancedMesh` con shader PBR che campiona `tSup`/`tRel` CC0 (`Ice003`, `snow_02`, `Fabric028`, `pine_bark`, `Metal027`) e culling rapido dietro la camera / oltre 34 m.
- **Suoni 100% open-source:** tutte le 13 categorie audio dei Brinati (`passo`, `zampogna_passo`, `gemito`, `avviso`, `folata_verso`, `folata_balzo`, `zampogna_colpo`, `zampogna_canto`, `uccisione`, `corpo`, `testa`, `scricchiolio`, `strappo`) provengono da registrazioni OpenGameArt (CC0 / OGA-BY / CC-BY 3.0) impacchettate in `assets/suoni.bin` tramite `scripts/suoni-brinati.ts`, elencate in `ASSETS.md`. Le corrispondenti ricette sintetizzate sono state rimosse da `packages/client/audio.ts`.
- **Verifiche (`22/12/2026`):** `npm run check`, `npm run build`, `npm run test:suoni`, `npm run test:rete` (622/0), `node scripts/prova-partite.ts 18`, `cargo check --tests`, verifica WASM di spawn progressivo/moveset e ispezione visiva con `node scripts/foto.ts dist/foto brinati`.
- **Benchmark (`npm run bench`, 32 Brinati a 1080p):** tutti e 9 i controlli `OK` — `59` draw call, `272.940` triangoli max (limite 300.000), frame p50/p95/p99 `16,7 / 16,8 / 16,9 ms`, JS p95 `0,9 ms`, GC max `2,6 ms`, tick p99 `0,829 ms`, traffico `19,6 KB/s`, avvio `1,25 s`.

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
- **Stanze con una sola uscita:** T9, T20 e T23, già previste, più T6, T7, T15 e P5. Quando i pannelli di vetro cedono (ondate 6–12) restano T6, T7, T9 e T20.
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
