# Stato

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
- **I pannelli delle porte interne** verso le zone chiuse non si comprano ancora: arrivano in M3.
- Chi cade rientra all'ondata successiva. A terra e rialzo arrivano in M2.

## Non verificato

- **Un secondo PC fisico.** Tutte le prove girano sullo stesso computer, quindi non passano da firewall, switch o Wi-Fi.
  Come farlo: `npm start`, aprire da un altro PC l'indirizzo stampato, premere F3 e leggere la riga `rete`.
- **I suoni all'orecchio.** Sono validi e non saturano, ma nessuno li ha ancora ascoltati.
- Firefox e Safari.
- **La causa dei frame lunghi isolati** visti nella prova da 10 minuti. Sembra esterna al gioco.
  Come farlo: chiudere gli altri programmi e ripetere `node scripts/bench.ts 600`.

## Rimandato

- Simulatore di latenza e perdita, riconnessione con stato conservato: M2.
- Velocità, tempi e costi: da ritoccare dopo la prima partita vera.
