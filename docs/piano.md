# REGALO-GRIDO: piano

Gioco originale: nome, mappa, nemici, armi, grafica e suoni sono nostri. Il progetto completo è in `PROMPT_REGALO_GRIDO.md`.

## Cartelle

```
crates/sim/        Core Rust → WASM: movimento, armi, nemici, percorsi, ondate, economia, pose
packages/sim/      Caricatore del WASM e della mappa, uguale per server e client; giocatore automatico
packages/proto/    Messaggi binari
packages/server/   Node: autorità, HTTP, WebSocket, WebRTC
packages/client/   Three.js: grafica, input, predizione
config/            Mappa, armi, regole, ruoli
scripts/           Build e prove automatiche
docs/              Piano, prestazioni, stato
```

## Ordine

M0 prova tecnica → M1 zona di partenza a blocchi grigi (ci fermiamo e giochi) → M2 co-op → M3 mappa ed economia complete (ci fermiamo e giochi) → M4 identità → M5 rifinitura.

## I tre rischi principali

1. **La rete aziendale blocca il gioco.** Firewall di Windows sul profilo pubblico, Wi-Fi che isola i dispositivi, WebRTC filtrato. M0 lo misura; se WebRTC non passa, il gioco continua su WebSocket.
2. **La grafica integrata non regge 32 nemici.** Vetro opaco come geometria piena, portali tra stanze e parti istanziate. Si misura in M1, prima di costruire il resto.
3. **Predizione e server non coincidono.** Un solo core WASM e un comando per passo. Le prove confrontano gli stati, non le impressioni.
