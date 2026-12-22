# Misure

Macchina: Intel Core 7 350, grafica integrata Intel, 32 GB, Windows 11. Chrome 159, Edge 159.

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
