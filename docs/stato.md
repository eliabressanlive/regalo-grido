# Stato

## M0, prova tecnica: superata su un solo PC

| Verifica | Esito |
|---|---|
| Due browser si vedono dall'IP locale (non `localhost`) | Sì, Chrome ed Edge |
| WebRTC su HTTP | Sì |
| Ripiego su WebSocket se WebRTC non si apre in 3 s | Sì |
| Blocco del puntatore su HTTP | Sì, Chrome ed Edge, con mouse grezzo |
| Stesso risultato in Node, Chrome ed Edge | Sì, impronte identiche |
| Su HTTP mancano WebGPU, SharedArrayBuffer, AudioWorklet, WebTransport | Confermato |

## Non verificato

- **Un secondo PC fisico.** Tutte le prove girano sullo stesso computer, quindi non passano da firewall, switch o Wi-Fi.
  Come farlo: `npm start`, aprire da un altro PC l'indirizzo stampato, premere F3 e leggere la riga `rete`.
  - Pagina che non si apre: firewall (TCP 8080) o rete che isola i dispositivi.
  - Si apre ma dice `WebSocket`: UDP 8081 bloccato. Si gioca lo stesso.
- Firefox e Safari.

## Rimandato

- Simulatore di latenza e perdita: M2, dove serve per la prova di accettazione.
- Snapshot quantizzati: M1. Ora viaggiano numeri interi a 32 bit per confrontare gli stati bit per bit.
- Riconnessione con stato conservato: M2.
- La stanza è un ambiente di prova, non una stanza dell'ufficio: la mappa vera arriva in M1.
