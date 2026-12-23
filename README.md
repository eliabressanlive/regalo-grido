# REGALO-GRIDO

Sparatutto cooperativo a ondate per 1–6 giocatori, nel browser, in rete locale. È un gioco originale: nome, mappa, nemici, armi e grafica sono fatti per questo progetto. Superfici, oggetti d'arredo, mani e riprese sonore sono CC0, elencate in [ASSETS.md](ASSETS.md).

Ora è a M3: si gioca fino in sei in tutta la sede, su due piani, con 34 stanze arredate. Si parte da Atrio, Legale/Finanza e Commerciale FE e si apre il resto spendendo energia. Ci sono otto armi, il Pacco di Natale, la corrente da distribuire, badge e trappole.

## Giocare

Serve solo sul PC che ospita: Node.js 26 e Rust con il target `wasm32-unknown-unknown`.

```powershell
npm install
npm start
```

Il server stampa gli indirizzi da dare ai colleghi e un codice QR. Chi si collega non installa nulla.
Per cambiare porte: `$env:PORT=8090; $env:UDP_PORT=8091; npm start`.

| Tasto | Azione |
|---|---|
| WASD, Maiusc, Spazio, C | Muoversi, scattare, saltare, accovacciarsi (un tocco per abbassarsi, un altro per rialzarsi) |
| Mouse sinistro, destro | Sparare, mirare |
| F | Riparare o rialzare un collega (tenere premuto), comprare, aprire, accendere |
| R, V, Q o rotella | Ricaricare, colpo di torcia, cambiare arma |
| G | Pallina esplosiva: si tiene premuto per far bruciare la miccia, si lascia per lanciare |
| Esc, F2, F3 | Pausa e opzioni, console amministratore, misure |

La partita parte quando entra il primo giocatore. Per girare tutta la sede senza nemici: `http://<indirizzo>:8080/?visita`.

**Se un collega non riesce a entrare:** consenti Node.js nel firewall di Windows per il tipo di rete in uso, usa l'indirizzo della stessa rete del collega e prova con il cavo. Molte Wi-Fi aziendali, soprattutto quelle per ospiti, impediscono ai dispositivi di vedersi.

**Se cade la rete:** il gioco riprova da solo e il posto resta riservato per 60 secondi. Ricaricando la pagina basta premere «Rientra».

## Energia e macchine

L'energia si guadagna colpendo i Brinati e riparando, e si spende per tutto il resto. Si conta in Wh; da 1000 in su si legge in kWh con la virgola (1600 Wh = 1,6 kWh).

Cinque macchine fisse, una per zona, vendono un potenziamento caro. Funzionano anche al buio.

| Macchina | Dove | Costo | Effetto |
|---|---|---|---|
| Ricarica rapida | Vismondo, Ala ovest | 2,5 kWh | Ricariche in metà tempo |
| Velocità doppia | Mensa, primo piano | 3 kWh | Camminata e scatto al doppio |
| Salute doppia | Atrio est | 3,5 kWh | Il doppio della salute |
| Cadenza doppia | Sales, Ala est | 4 kWh | Il doppio dei colpi al secondo |
| Potenzia arma | Sala Clienti 2 | 5 kWh | L'arma in mano fa il doppio del danno, scintilla e torna piena di munizioni |

I primi quattro restano anche dopo essere stati a terra e si perdono solo restando fuori fino all'ondata successiva. Quello dell'arma resta all'arma.

## Console amministratore

All'avvio il server stampa nel terminale un codice, nuovo ogni volta. In partita si preme F2 (o il pulsante nel menu di pausa) e si inserisce il codice: da lì si riavvia la partita, si caccia un giocatore e si cambiano danno delle armi, salute e velocità dei Brinati, ondate, giocatori ed energia. Le modifiche valgono subito per tutti e finché il server resta acceso; «Rimetti i valori iniziali» torna a quelli dei file.

Chi non ha il codice non può fare niente: lo controlla il server, a ogni comando. Chi viene cacciato può rientrare come nuovo giocatore ricaricando la pagina. L'elenco dei valori e i loro limiti stanno in `packages/sim/valori.ts`.

## Cambiare le regole

Tutti i valori stanno in `config/`: `gioco.json` (giocatore, ondate, nemici, energia, macchine), `armi.json`, `mappa.json`, `squadra.json`. Dopo una modifica basta riavviare con `npm start`.

## Verifiche

| Comando | Cosa controlla |
|---|---|
| `npm run check` | Tipi |
| `npm run test:sim` | Regole del core: colpi, ondate, economia, percorsi, compensazione della latenza |
| `npm run sim` | Mappa chiusa, stanze raggiungibili, pacco, lucernari, sagome e partite con bot. Per eseguirne una parte: `node scripts/prova-partite.ts 20 mappa`, `pacco`, `pressione`, `1`, `2`, `4` o `6` |
| `npm run bench` | 32 Brinati a 1080p. Fallisce se supera i budget. Da eseguire da solo |
| `npm run test:rete` | Predizione identica al server, messaggi rotti, chi bara |
| `npm run test:coop` | Sei client: rialzo, posto riservato, partita in attesa, fine partita, pacco, console amministratore, accovacciata, macchine |
| `npm run test:latenza` | Chrome ed Edge con 80 ms e 3% di perdita simulati. Da eseguire da solo |
| `npm run test:browser` | Chrome ed Edge dall'IP locale, pagina ricaricata, ripiego su WebSocket |
| `npm run test:predizione` | Chrome ed Edge nell'atrio mentre entrano i Brinati: nessuno scarto dal server oltre 2 cm. Da eseguire da solo; `-- 12` per 12 giri |
| `npm run test:vista` | Le stanze disegnate sono tutte quelle che si vedono |
| `npm run test:suoni` | Suoni validi e senza saturazione |
| `npm run test:puntatore` | Blocco del mouse, a server acceso. Apre due finestre |
| `node scripts/foto.ts <cartella> <stanze, piani, sede, arsenale, sopra, sagome, schermate, armi, squadra, ambienti o punti>` | Immagini da guardare a occhio |
| `node scripts/gpu.ts [T12,P6]` | Tempo della scheda grafica stanza per stanza. Da eseguire da solo |
| `node scripts/banco.ts <cartella> [arma ...]` | Ogni arma al fianco, in mira, allo sparo e lungo la ricarica |

Per provare a mano una rete peggiore: `http://<indirizzo>:8080/?ritardo=80&jitter=10&perdita=3`.

Tranne le prime due, richiedono prima `npm run build`. Piano, misure e cose da fare sono in `docs/`.
