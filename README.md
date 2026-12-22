# BUIO NATALE

Sparatutto cooperativo a ondate per 1–4 giocatori, nel browser, in rete locale. Ora è alla prova tecnica (M0): una stanza e quattro cubi.

## Giocare

Serve solo sul PC che ospita: Node.js 26 e Rust con il target `wasm32-unknown-unknown`.

```powershell
npm install
npm start
```

Il server stampa gli indirizzi da dare ai colleghi e un codice QR. Chi si collega non installa nulla.
Per cambiare porte: `$env:PORT=8090; $env:UDP_PORT=8091; npm start`.

**Se un collega non riesce a entrare:** consenti Node.js nel firewall di Windows per il tipo di rete in uso, usa l'indirizzo della stessa rete del collega e prova con il cavo. Molte Wi-Fi aziendali, soprattutto quelle per ospiti, impediscono ai dispositivi di vedersi.

## Verifiche

| Comando | Cosa controlla |
|---|---|
| `npm run check` | Tipi |
| `npm run test:sim` | Movimento, collisioni, stanza chiusa |
| `npm run test:rete` | Predizione identica al server, messaggi rotti, chi bara |
| `npm run test:browser` | Chrome ed Edge dall'IP locale, ripiego su WebSocket |
| `npm run test:puntatore` | Blocco del mouse, a server acceso. Apre due finestre |

Le ultime tre richiedono prima `npm run build`. Piano, misure e cose da fare sono in `docs/`.
