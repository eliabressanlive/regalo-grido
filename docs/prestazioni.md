# Misure

Macchina: Intel Core 7 350, grafica integrata Intel, 32 GB, Windows 11. Chrome 159, Edge 159.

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
Causa non ancora accertata: in M1 si misurano separatamente simulazione e invio.
