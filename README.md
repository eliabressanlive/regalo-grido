# REGALO-GRIDO

Sparatutto cooperativo a ondate per 1–6 giocatori, nel browser, in rete locale. In Free for All, Deathmatch a squadre e Gioco delle armi si gioca fino in 10. È un gioco originale: nome, mappa, nemici, armi e grafica sono fatti per questo progetto. Superfici, oggetti d'arredo, mani e riprese sonore sono CC0, elencate in [ASSETS.md](ASSETS.md). La musica arriva da YouTube e non fa parte del progetto.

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
| WASD, Maiusc, Spazio | Muoversi, scattare, saltare |
| Ctrl sinistro o C | Accovacciarsi; mentre si scatta, scivolare |
| Mouse sinistro, destro | Sparare, mirare |
| F | Riparare o rialzare un collega (tenere premuto), comprare, aprire, accendere |
| R, V, Q o rotella | Ricaricare, colpo di torcia, cambiare arma |
| G | Pallina esplosiva: si tiene premuto per far bruciare la miccia, si lascia per lanciare |
| Esc, F2, F3 | Pausa e opzioni, console amministratore, misure |

La partita parte quando entra il primo giocatore. Per girare tutta la sede senza nemici: `http://<indirizzo>:8080/?visita`.

**Se un collega non riesce a entrare:** consenti Node.js nel firewall di Windows per il tipo di rete in uso, usa l'indirizzo della stessa rete del collega e prova con il cavo. Molte Wi-Fi aziendali, soprattutto quelle per ospiti, impediscono ai dispositivi di vedersi.

**Se cade la rete:** il gioco riprova da solo e il posto resta riservato per 60 secondi. Ricaricando la pagina basta premere «Rientra».

### Dal telefono

Si gioca in orizzontale, con le dita o con un controller. I comandi compaiono al primo tocco.

| Gesto | Azione |
|---|---|
| Trascinare a sinistra | Muoversi; in avanti oltre il cerchio, scattare |
| Trascinare a destra, anche partendo da un pulsante | Girare la visuale |
| Mira, Giù | Un tocco attiva, un altro toglie. Giù mentre si scatta: scivolare |
| Toccare la scritta che compare | Comprare, aprire, accendere. Tenendola premuta: riparare o rialzare un collega |
| Pallina | Si tiene premuta per far bruciare la miccia, si lascia per lanciare |

- **Android:** il gioco va da solo a schermo intero e resta in orizzontale.
- **iPhone:** Safari non concede lo schermo intero. Per togliere le barre: Condividi, «Aggiungi alla schermata Home», e si apre da lì.
- **Mira assistita:** la stessa del controller. Si spegne in pausa, sotto «Controller Xbox / Joystick».
- **Campo visivo:** sul telefono è a parte, 60° invece di 80°, così i nemici si vedono più grandi. Si cambia in pausa.
- **Primo avvio:** scarica circa 23 MB, meglio in Wi-Fi. I pulsanti del menu si accendono quando è pronto; intanto, in fondo, si legge quanto manca.
- **Se va a scatti:** in pausa, «Misure» mostra quanto dura un fotogramma.

## Stanze

- **Quante:** al massimo 12 insieme, e 3 aperte dallo stesso indirizzo. Entrare nelle stanze degli altri non conta.
- **Molti dallo stesso ufficio:** su Internet hanno tutti lo stesso indirizzo, quindi 3 stanze in tutto. Per alzare il limite: `$env:STANZE_PER_INDIRIZZO=12; npm start`. In rete locale ogni PC ha il suo e non serve.
- **Scadenza:** una stanza in attesa o a partita finita si chiude dopo 10 minuti in cui nessuno entra, esce, cambia nome, ruolo o aspetto. Durante una partita non scade mai.

## Chi bara

Il server decide movimento, colpi, danni e munizioni: mandare comandi in più o valori inventati non serve. In più:

- **Console del browser:** la pagina che si gioca non ha i comandi delle prove (mira automatica, rete finta). Li ha solo con `$env:PROVE=1; npm start`: mai con giocatori veri.
- **Vedere attraverso i muri:** in Free for All, Deathmatch a squadre e Gioco delle armi, di un avversario oltre i 12 metri e fuori vista il server non manda la posizione. Entro i 12 metri la manda sempre, perché se ne vede l'ombra sui vetri.
- **Staccare la rete apposta:** si recupera al massimo mezzo secondo di comandi. Oltre, si torna indietro.
- **Allontanamento automatico:** chi spara senza rinculo, o la cui mira salta da sola sugli avversari, esce con un messaggio e per 10 minuti non rientra in quella stanza. Vale per il suo indirizzo: chi gioca dallo stesso ufficio via Internet resta fuori dalla stanza con lui. Il motivo compare nel terminale del server.

Non ferma chi usa una mira automatica che imita la mano, né chi legge le posizioni degli avversari vicini. Le regole stanno in `packages/server/controllo.ts`.

## Dietro HTTPS

Il server parla solo HTTP: il certificato lo mette un proxy davanti, sullo stesso PC. Con Caddy bastano due righe:

```
gioco.esempio.it {
    reverse_proxy 127.0.0.1:8080
}
```

- **Altri proxy:** devono lasciare passare i WebSocket e l'intestazione `Host` originale, o il server rifiuta il collegamento. In nginx: `proxy_set_header Host $host`.
- **Indirizzo di chi gioca:** il server lo legge da `X-Forwarded-For`, solo se il proxy è sullo stesso PC. Caddy lo scrive da solo; in nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`. Senza, tutti sembrano la stessa persona e in tutto si aprono 3 stanze.
- **Porte:** aperte verso Internet TCP 443 e UDP 8081. Il WebRTC non passa dal proxy: se la UDP è chiusa si gioca su WebSocket. La TCP 8080 va chiusa nel firewall, o resta raggiungibile senza HTTPS.
- **Server con un IP interno** (cloud, NAT): `$env:IP_PUBBLICO` dice al WebRTC quale IPv4, o nome, dare a chi gioca. La porta UDP dev'essere la stessa fuori e dentro. `$env:UDP_ASCOLTO` sceglie su quale indirizzo ascoltare, se serve.
- **Misure del server:** `/stato` risponde solo con il codice amministratore, nell'intestazione `Authorization: Bearer <codice>`.

## Su Fly.io

Certificato, indirizzo di chi gioca e IP pubblico per il WebRTC si sistemano da soli. La configurazione sta in `fly.toml` e `Dockerfile`. Sul PC servono Node.js, Rust e [flyctl](https://fly.io/docs/flyctl/install/); Docker no.

La prima volta, dopo `fly auth login`:

```powershell
fly apps create regalo-grido
fly config validate --strict
fly ips allocate-v4
npm run pubblica
```

- **Nome:** è unico in tutto Fly.io. Se è già preso, scegline un altro e cambialo anche in `fly.toml`.
- **IPv4 dedicato:** si paga a parte e va creato prima di pubblicare. Senza, il WebRTC non si apre e si gioca su WebSocket.
- **Una macchina sola:** le stanze stanno in memoria. Usa sempre `npm run pubblica`: costruisce il gioco e ne chiede una. `fly deploy` da solo la prima volta ne crea due, e i giocatori finirebbero divisi. Per controllare: `fly scale show`; per tornare a una: `fly scale count 1`.
- **Aggiornare:** `npm run pubblica` chiude le partite in corso. Chi gioca torna al menu.
- **Codice amministratore:** è in `fly logs`, nuovo a ogni riavvio.
- **Verificare il WebRTC:** in partita, F3 mostra «rete WebRTC». Se dice WebSocket, il motivo è lì accanto. In `fly logs` l'indirizzo dopo «WebRTC annunciato su» dev'essere l'IPv4 dedicato, quello di `fly ips list`. Se è un altro, scrivi quello giusto in `fly.toml`, sotto `[env]`: `IP_PUBBLICO = "..."`.
- **Colleghi nello stesso ufficio:** alza `STANZE_PER_INDIRIZZO` in `fly.toml`.
- **Cosa sale:** solo i file del gioco, elencati in `.dockerignore`. Piantina, foto e video della sede restano sul PC.

## Gioco delle armi

Tutti contro tutti, separato da Free for All e Deathmatch a squadre. Si parte dal Fusibile e a ogni uccisione si passa all'arma dopo, fino al Tagliabete. L'ultimo posto è la torcia: vince chi elimina qualcuno con quella. Se in 10 minuti nessuno ci arriva, vince chi è più avanti.

- **Per salire** serve un'uccisione con l'arma che si ha in mano in quel momento. Un colpo che ne elimina due vale uno.
- **Colpo di torcia:** prima dell'ultimo posto non fa salire, ma chi lo subisce torna all'arma prima. Ci torna anche chi si elimina da solo. All'ultimo posto si dà anche con il tasto di sparo e servono due colpi, come sempre in PvP.
- **Niente acquisti:** non ci sono energia, pacco, trappole, palline né armi a terra. La riserva di colpi non finisce.

Le armi e il loro ordine stanno in `config/scala.json` (da 1 a 16; `torcia` è il colpo di torcia), la durata in `durataArmi` di `config/gioco.json`.

## Radar

In alto a sinistra, in tutte le modalità. Gira con lo sguardo e ha gli anelli a 5, 10 e 15 metri.

- **Verde:** compagni entro 15 metri. In Free for All e nel Gioco delle armi non ce ne sono.
- **Rosso:** avversari che sparano, segnati per quasi 2 secondi dove hanno sparato. Oltre i 15 metri resta solo la direzione, sul bordo. I Brinati non sparano e non compaiono.
- **Oro:** la cassa (il Pacco di Natale). Oltre i 15 metri sta sul bordo, nella sua direzione. Nel Gioco delle armi non c'è.

Una freccia al posto del tondo indica l'altro piano: in su se è di sopra, in giù se è di sotto.

## Musica

In tutte le modalità suona «Carol of the Meows» dei Guster, dal player ufficiale di YouTube. La sezione dedicata alla musica compare solo nel menu di pausa (Esc) — in partita resta nascosta mentre la musica continua in sottofondo — e le preferenze restano salvate nel browser:

- **Riproduzione:** attiva o spenta.
- **Volume musica:** regolabile in modo indipendente dal volume degli effetti di gioco.

Serve Internet sul PC di chi gioca. Senza, dopo 10 secondi il riquadro sparisce e si gioca lo stesso.

## Energia

L'energia si guadagna colpendo i Brinati e riparando, e si spende per tutto il resto. Nei file di `config/` è in Wh; a schermo, da 1000 in su, si legge in kWh con la virgola (1600 Wh = 1,6 kWh).

## Console amministratore

All'avvio il server stampa nel terminale un codice, nuovo ogni volta. In partita si preme F2 (o il pulsante nel menu di pausa) e si inserisce il codice: da lì si riavvia la partita, si caccia un giocatore e si cambiano danno delle armi, salute e velocità dei Brinati, ondate, giocatori ed energia. Le modifiche valgono subito per tutti e finché il server resta acceso; «Rimetti i valori iniziali» torna a quelli dei file.

Chi non ha il codice non può fare niente: lo controlla il server, a ogni comando. Chi viene cacciato può rientrare come nuovo giocatore ricaricando la pagina. L'elenco dei valori e i loro limiti stanno in `packages/sim/valori.ts`.

## Cambiare le regole

Tutti i valori stanno in `config/`: `gioco.json` (giocatore, ondate, nemici, energia), `armi.json`, `scala.json` (ordine del Gioco delle armi), `mappa.json`, `squadra.json`. Dopo una modifica basta riavviare con `npm start`.

## Verifiche

| Comando | Cosa controlla |
|---|---|
| `npm run check` | Tipi |
| `npm run test:sim` | Regole del core: colpi, ondate, economia, percorsi, compensazione della latenza |
| `npm run sim` | Mappa chiusa, stanze raggiungibili, pacco, lucernari, sagome e partite con bot. Per eseguirne una parte: `node scripts/prova-partite.ts 20 mappa`, `pacco`, `pressione`, `1`, `2`, `4` o `6` |
| `npm run bench` | 32 Brinati a 1080p. Fallisce se supera i budget. Da eseguire da solo |
| `npm run test:rete` | Predizione identica al server, messaggi rotti, chi bara, file già scaricati, `/stato` chiuso, WebRTC dietro un NAT come su Fly.io |
| `npm run test:stanze` | Limite di stanze per indirizzo, anche dietro un proxy, e scadenza di quelle ferme |
| `npm run test:bari` | Chi bara: rinculo tolto, mira che salta, rete staccata, posizioni nascoste. Milioni di colpi onesti senza errori, poi due Chrome. Per eseguirne una parte: `node scripts/prova-bari.ts regole`, `rete` o `browser` |
| `npm run test:coop` | Sei client: rialzo, posto riservato, partita in attesa, fine partita, pacco, console amministratore |
| `npm run test:deathmatch`, `npm run test:tdm` | Regole delle due modalità Deathmatch, nel core e con Chrome ed Edge |
| `npm run test:armi` | Gioco delle armi: tutta la scala nel core, la stanza sul server, menu, HUD e classifica con Chrome ed Edge. Per eseguirne una parte: `node scripts/prova-armi.ts nucleo`, `server` o `browser` |
| `npm run test:radar` | Radar nelle tre modalità, letto dai colori disegnati, e prezzi delle rastrelliere, con Chrome ed Edge |
| `npm run test:accovacciamento` | Accovacciata e scivolata: velocità, mira, colpi, comandi, due browser |
| `npm run test:tocco` | Comandi a dita e schermo da telefono, con tre Chrome che si fingono iPhone e Android: ogni pulsante, menu e indicatori da 667×331 al tablet |
| `npm run test:ombre` | Ombre sui vetri e luce, misurate su immagini vere |
| `npm run test:latenza` | Chrome ed Edge con 80 ms e 3% di perdita simulati. Da eseguire da solo |
| `npm run test:browser` | Chrome ed Edge dall'IP locale, pagina ricaricata, ripiego su WebSocket |
| `npm run test:predizione` | Chrome ed Edge nell'atrio mentre entrano i Brinati: nessuno scarto dal server oltre 2 cm. Da eseguire da solo; `-- 12` per 12 giri |
| `npm run test:vista` | Le stanze disegnate sono tutte quelle che si vedono |
| `npm run test:suoni` | Suoni validi e senza saturazione |
| `npm run test:musica` | Musica nelle tre modalità, sezione nel menu di pausa, volume indipendente, spenta e senza Internet. Serve Internet |
| `npm run test:puntatore` | Blocco del mouse, a server acceso con `$env:PROVE=1; npm start`. Apre due finestre |
| `node scripts/foto.ts <cartella> <stanze, piani, sede, arsenale, sopra, sagome, schermate, armi, squadra, ambienti o punti>` | Immagini da guardare a occhio |
| `node scripts/gpu.ts [T12,P6]` | Tempo della scheda grafica stanza per stanza. Da eseguire da solo |
| `node scripts/banco.ts <cartella> [arma ...]` | Ogni arma al fianco, in mira, allo sparo e lungo la ricarica |

Per provare a mano una rete peggiore: `$env:PROVE=1; npm start`, poi `http://<indirizzo>:8080/?ritardo=80&jitter=10&perdita=3`.

Tranne le prime due, richiedono prima `npm run build`. Piano, misure e cose da fare sono in `docs/`.
