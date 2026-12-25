# Misure

Macchina: Intel Core 7 350, grafica integrata Intel, 32 GB, Windows 11. Chrome 159, Edge 159.

## Bagni di legno e Sale Clienti chiuse, 25/12/2026: stessa scena, 40 s, due misure per versione, alternate

Portatile in carica. «Prima» è il commit `d48fc7b`. Le differenze stanno dentro l'oscillazione tra un giro e l'altro.

| Voce | Prima | Adesso | Limite | Esito |
|---|---|---|---|---|
| Frame p95 / p99 | 16,8 / 17,0 ms | 16,8 / 17,0 ms | 16,9 / 20 ms | Sì |
| JavaScript per frame, p95 | 5,9 e 4,7 ms | 3,8 e 5,2 ms | 5 ms | A cavallo del limite, in entrambe |
| Chiamate di disegno | 97 | 94 | 150 | Sì |
| Triangoli, massimo | 321.812 e 301.069 | 322.984 e 300.873 | 300.000 | **No** |
| Pausa di memoria più lunga | 2,1 e 1,7 ms | 1,4 e 5,0 ms | 4 ms | A cavallo del limite |
| Tick del server p99 | 3,6 e 3,0 ms | 1,6 e 3,7 ms | 4 ms | Sì |
| Traffico per giocatore | 26,1 KB/s | 26,2 KB/s | 40 KB/s | Sì |
| Avvio | 13,9 e 12,6 s | 13,7 e 10,0 s | 5 s | **No** |
| Da scaricare la prima volta | 22,2 MB | 22,2 MB | 25 MB | Sì |

**Scheda grafica** (`node scripts/gpu.ts T20,T23,T22,T12`, angolo peggiore): i bagni di legno 7,1 e 8,2 ms, Sala Clienti 2 10,7, Atrio 11,7, su 16,7.
Un giro in più, subito dopo le altre prove, ha dato 6,1 ms di JavaScript e 8,4 di pausa di memoria.

## Sede come nei video, 25/12/2026: stessa scena, 40 s, una misura per versione

Portatile a batteria, le due versioni una dopo l'altra. «Prima» è il commit `dfb32d2`, con le coperture. I limiti superati lo erano già prima.

| Voce | Prima | Adesso | Limite | Esito |
|---|---|---|---|---|
| Frame p95 / p99 | 16,9 / 17,0 ms | 16,9 / 16,9 ms | 16,9 / 20 ms | Sì |
| JavaScript per frame, p95 | 4,5 ms | 4,7 ms | 5 ms | Sì |
| Chiamate di disegno | 83 | 97 | 150 | Sì |
| Triangoli, massimo | 322.535 | 315.200 | 300.000 | **No** |
| Pausa di memoria più lunga | 6,8 ms | 6,4 ms | 4 ms | **No**; nei due giri precedenti della versione nuova 1,8 e 1,3 ms |
| Tick del server p99 | 4,2 ms | 3,7 ms | 4 ms | Sì |
| Traffico per giocatore | 26,1 KB/s | 26,1 KB/s | 40 KB/s | Sì |
| Avvio | 13,4 s | 10,5 s | 5 s | **No** |
| Da scaricare la prima volta | 21,9 MB | 22,2 MB | 25 MB | Sì |

**Avvio:** circa 5 s se ne vanno nella compilazione dei programmi grafici, in entrambe le versioni.
**Scheda grafica** (`node scripts/gpu.ts P6,P7,T12`, angolo peggiore): Mensa 12,6 ms (prima 12,1), Atrio 12,1 (11,5), Magazzino di sopra 11,6 (9,3), su 16,7.

## Brinati ridisegnati, 23/12/2026: stessa scena, 40 s, una misura

| Voce | Misura | Limite | Esito |
|---|---|---|---|
| Frame p50 / p95 / p99 / massimo | 16,7 / 16,8 / 16,8 / 17,1 ms | p95 16,9 / p99 20 ms | Sì |
| JavaScript per frame, p95 | 2,2 ms | 5 ms | Sì |
| Chiamate di disegno / triangoli | 79 / 282.575 | 150 / 300.000 | Sì. Prima 277.937 triangoli |
| Pausa di memoria più lunga | 2,3 ms | 4 ms | Sì |
| Tick del server p99 | 1,2 ms | 4 ms | Sì |
| Traffico per giocatore | 20,1 KB/s | 40 KB/s | Sì |
| Avvio | 3,1 s | 5 s | Sì |
| Da scaricare la prima volta | 21,0 MB, circa 3 per i Brinati | 25 MB | Sì, con meno margine |

**Scheda grafica** (atrio, 1080p, mediana e 95° percentile): 10,1–10,6 ms senza nemici, 10,0–11,0 con 32 Brinati da 1,6 m in poi, 11,2 con sei che vanno in pezzi. Il 95° percentile peggiore è 12,8 su 16,7.
I nemici costano poco perché quelli vicini si disegnano prima della stanza e la coprono. Tre livelli di dettaglio: al massimo 3 corpi completi entro 5,5 m e 9 medi entro 13 m, gli altri semplici.

## Stanze sistemate, 23/12/2026: stessa scena, 40 s, una misura

Frame p50/p95/p99/max 16,7 / 16,8 / 16,9 / 33,4 ms (uno solo oltre 30 ms), JavaScript p95 2,4 ms, 277.937 triangoli, pause GC 2,46 ms al massimo, tick p99 1,3 ms, 20,1 KB/s, avvio 3,0 s. Tutti i nove limiti rispettati.
Rete peggiorata (80 ms, 3% persi): 33 colpi confermati su 34, nessuna correzione, rientro in 1,22 s.

## Stanze rifatte, 22/12/2026: stessa scena, 40 s, due misure

`node scripts/bench.ts 40`, con il portatile a batteria e altri programmi aperti: a corrente i tempi sono più bassi.

| Voce | Misura (seconda) | Limite | Esito |
|---|---|---|---|
| Frame p50 / p95 / p99 / massimo | 16,7 / 16,9 / 17,2 / 18,0 ms (17,7) | p95 16,6 / p99 20 ms | Sì: 16,7 è il minimo dello schermo a 60 Hz |
| Frame oltre 30 ms | 0 e 0 | nessuno | Sì |
| JavaScript per frame, p95 | 4,4 ms (3,6) | 5 ms | Sì, con meno margine |
| Chiamate di disegno / triangoli | 59 / 282.910 (65 / 273.430) | 150 / 300.000 | Sì. Prima erano 52 / 82.972 |
| Pausa di memoria più lunga | 1,9 ms (2,0) | 4 ms | Sì, prima sforava |
| Tick del server p99 | 4,0 ms (3,6) | 4 ms | Al limite. Lo stesso giorno, stessa scena: 1,25 ms. Il server non è cambiato, il portatile era a batteria |
| Traffico per giocatore | 18,7 KB/s | 40 KB/s | Sì |
| Avvio | 2,4 s (2,3) | 5 s | Sì. Prima 0,9 s |
| Da scaricare la prima volta | circa 15 MB | 25 MB | Sì |

**Scheda grafica** (`node scripts/gpu.ts`, 1080p, senza nemici): in media 8,6 ms per frame, nel punto peggiore 13,8 su 16,7. Con le armi rifatte erano 6,3 e 10,9.
La prima versione delle stanze arrivava a 16,0 e raddoppiava dei frame. Tagliato senza differenze visibili: luci spente saltate, rumore letto da una trama,
riflessi di fronte approssimati, stanze vicine disegnate per prime, dettagli sotto i 22 cm tolti oltre 6 m e quelli sotto i 65 cm oltre 11 m.
Il margine è poco: su una scheda più debole il gioco abbassa la risoluzione da solo.

**Rete peggiorata** (80 ms, 3% persi): 62 colpi confermati su 66 in due prove, rientro in 1,18 s.

## Armi rifatte, 22/12/2026: stessa scena di M3, 60 s

`node scripts/bench.ts 60`, seconda di due misure. Tra parentesi la prima, dove è diversa.

| Voce | Misura | Limite | Esito |
|---|---|---|---|
| Frame p50 / p95 / p99 / massimo | 16,7 / 16,8 / 16,9 / 17,4 ms | p95 16,6 / p99 20 ms | Sì: 16,7 è il minimo dello schermo a 60 Hz |
| JavaScript per frame, p95 | 2,0 ms (1,7) | 5 ms | Sì |
| Chiamate di disegno / triangoli | 52 / 82.972 | 150 / 300.000 | Sì. In M3 erano 34 / 21.414 |
| Pausa di memoria più lunga | 4,6 ms (5,9), una su 42 | 4 ms | **No**, ma senza far saltare frame |
| Tick del server p99 | 1,2 ms | 4 ms | Sì |
| Traffico per giocatore | 18,7 KB/s | 40 KB/s | Sì |
| Avvio | 0,9 s | 5 s | Sì. In M3 era 0,5 s |

**Rete peggiorata** (80 ms, 3% persi): 35 colpi confermati su 38 in una prova, nessuna correzione, rientro in 1,15 s.

## M3, 22/12/2026: tutta la sede aperta, 4 giocatori (3 bot), 32 Brinati, 1080p, 60 s

`node scripts/bench.ts 60`

| Voce | Misura | Limite | Esito |
|---|---|---|---|
| Frame p50 / p95 / p99 | 16,7 / 16,8 / 16,9 ms | p95 16,6 / p99 20 ms | Sì: 16,7 è il minimo dello schermo a 60 Hz |
| Frame oltre 30 ms | 2 su circa 3.600, il peggiore 35 ms | nessuno | **No**, con JavaScript sotto i 3 ms |
| JavaScript per frame, p95 | 1,7 ms | 5 ms | Sì |
| Chiamate di disegno / triangoli | 34 / 21.414 | 150 / 300.000 | Sì |
| Pausa di memoria più lunga | 4,25 ms, una su 39 | 4 ms | **No**, di poco |
| Tick del server p50 / p99 | 0,5 / 1,1 ms | p99 4 ms | Sì |
| Traffico per giocatore | 18,6 KB/s | 40 KB/s | Sì |
| Correzioni della predizione | 0 | non visibili | Sì |
| Avvio | 0,5 s | 5 s | Sì |

**Rete peggiorata** (80 ms, 3% persi): 89 colpi confermati su 92 in tre prove, correzioni al massimo di 0,4 cm, rientro in 1,2 s.

**Corretto grazie alle prove**

- **Ingressi spenti.** Il client non sapeva quali finestre erano attive nelle zone comprate, quindi lì non avrebbe mostrato «ripara». Anche la prova «a sede aperta»
  lasciava chiuse le altre zone: la prima misura di M3 è stata scartata e rifatta.
- **Stanze che sparivano.** Passando rasente a una porta, la ricerca delle stanze visibili poteva scartarne una. Ora `npm run test:vista` la confronta con una ricerca completa.
- **Memoria.** La stessa ricerca produceva un terzo degli scarti: da 1.148 a 752 KB/s, e la pausa peggiore da 7,8 a 4,25 ms.
- **WebRTC al primo avvio.** Un browser appena aperto può metterci 3 s, e il gioco rinunciava proprio a 3. Ora aspetta 15 s, giocando intanto su WebSocket.

## M2, 22/12/2026: rete peggiorata apposta

`node scripts/prova-latenza.ts [ritardo] [jitter] [perdita] [ws]`: Chrome spara, Edge corre, con 2 bot e 20 s di misura.
Il ritardo è andata e ritorno. La latenza misurata è più alta perché comprende la variazione casuale.

| Voce | 80 ms, 3% | 160 ms, 5% | 80 ms, 3%, solo WebSocket |
|---|---|---|---|
| Requisito di M2 | Sì | No, solo misura | No, solo misura |
| Latenza misurata | 98 ms | 190 ms | 142 ms |
| Colpi visti e confermati | 76 su 78, in tre prove | 26 su 27 | 33 su 35 |
| Correzioni, la peggiore | 3, di 2,6 cm | 0 | 19, di 32 cm |
| Frame senza uno snapshot recente | 0,6% | 0,8% | 10,3% |
| Rialzo | 3,7 s | 3,8 s | 3,8 s |

**Con il solo WebSocket** ogni pacchetto perso blocca i successivi: i nemici vanno a scatti. Serve solo se WebRTC è bloccato,
e su una rete locale via cavo le perdite sono rare. Il ritardo di visualizzazione ora si adatta, ma non può superare i 200 ms di compensazione.

**Velocità, 60 s con 32 Brinati a 1080p** (`node scripts/bench.ts 60`, seconda di due misure): frame p99 16,9 ms e massimo 17,4,
JavaScript p95 1,5 ms, tick p99 0,8 ms, nessun frame lungo. Una pausa di memoria su 37 supera i 4 ms (5,4) senza far saltare frame.
Nella prima misura c'erano 6 frame oltre 30 ms, il peggiore di 297, e due pause oltre il limite (6,6 ms): in due di quei momenti il JavaScript
durava meno di 1 ms, e in uno rallentava anche il server. Fa pensare di nuovo a qualcosa di esterno, senza prova.

**Corretto grazie alle prove.** In solitaria, l'onda del rialzo automatico spingeva i Brinati nel vano delle finestre, dove restavano bloccati
tre secondi: 25 casi in 67 partite, ora zero.

## M1, 22/12/2026: 4 giocatori (3 bot), 32 Brinati, atrio, 1080p, 10 minuti

`node scripts/bench.ts 600`, Chrome con finestra nascosta e altri programmi aperti sul PC.

| Voce | Misura | Limite | Esito |
|---|---|---|---|
| Frame p50 / p95 / p99 | 16,7 / 16,8 / 16,9 ms | p95 16,6 / p99 20 ms | Sì: 16,7 è il minimo dello schermo a 60 Hz |
| Frame oltre 30 ms | 21 su circa 36.000, il peggiore 299 ms | nessuno | **No**, vedi sotto |
| JavaScript per frame, p95 | 2,0 ms | 5 ms | Sì |
| Chiamate di disegno / triangoli | 16 / 14.576 | 150 / 300.000 | Sì |
| Pausa di memoria più lunga | 7,0 ms | 4 ms | **No**, vedi sotto |
| Tick del server p50 / p99 | 0,3 / 1,4 ms | p99 4 ms | Sì |
| Traffico per giocatore | 13,5 KB/s | 40 KB/s | Sì |
| Correzioni della predizione | 1, di 0,1 cm | non visibili | Sì |
| Avvio | 0,5 s | 5 s | Sì |

**Frame lunghi.** 18 su 21 cadono tra il secondo 352 e il 374, gli altri intorno a 405 e 430. Negli stessi momenti rallenta
anche il server, che è un altro processo, e il JavaScript del gioco dura quasi sempre meno di 6 ms.
Fa pensare a un altro programma che occupa il PC, ma non è dimostrato. Il test ora stampa gli istanti, per poterli confrontare.

**Pause di memoria.** 2 su 265 superano i 4 ms: 5,3 ms (4,5 di CPU) e 7,0 ms (3,0 di CPU, il resto è attesa). Nessuna coincide con un frame lungo.
La memoria torna ogni volta a 4 MB: non cresce. La prima misura da 10 minuti aveva dato una pausa di 60 ms, mai più vista e senza una causa accertata.

**Corretto grazie alla prova lunga.** Prima erano 13.973 correzioni, fino a 1,1 m: ripetendo i comandi non confermati, il client urtava
i nemici nella posizione attuale invece che in quella vista al momento del comando.

**Tempi del server.** La coda notata in M0 viene in buona parte dagli altri programmi. Con due server insieme sotto lo stesso carico, il p99 della
simulazione era 1,1–2,5 ms a priorità normale e 0,3–0,4 ms a priorità superiore al normale, che ora è quella usata.

## M0, 22/12/2026: stanza di prova, 2 giocatori, nessun nemico

| Voce | Misura | Limite |
|---|---|---|
| Frame p50 / p95 / p99 | 16,7 / 16,8 / 16,9 ms | p95 16,6 / p99 20 ms |
| JavaScript per frame, p95 | 1,2 ms | 5 ms |
| Tick del server p50 / p99 | 0,02 / 3,5 ms (picco 76 ms) | p99 4 ms |
| Snapshot ricevuti | circa 30 al secondo, 0 persi | 30 |
| Correzioni della predizione | 0 | non visibili |
| Download iniziale | 0,6 MB | 25 MB |

I frame sono fermi a 60 Hz per via dello schermo: 16,7 ms è il minimo possibile, non un ritardo.
I browser della prova erano a 1280×720 con finestra nascosta. Il budget vero (1080p, 32 nemici) si misura in M1.

**Da tenere d'occhio:** il p99 del tick è vicino al limite pur senza nemici, mentre la mediana è minima.
Le misure comprendono l'avvio dei browser sullo stesso PC; a regime, con due giocatori, era 2,1 ms.
In M1 la causa è risultata in buona parte esterna: vedi sopra.
