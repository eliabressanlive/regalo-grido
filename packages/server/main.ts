import { lookup } from 'node:dns/promises';
import { constants, networkInterfaces, setPriority } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import qrcode from 'qrcode-terminal';
import { startServer } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
const udpPort = Number(process.env.UDP_PORT ?? 8081);
/** Da alzare se molti giocano dallo stesso ufficio: su Internet hanno tutti lo stesso indirizzo. */
const perIndirizzo = Number(process.env.STANZE_PER_INDIRIZZO) || undefined;

/** Nome dell'app su Fly.io, che lo mette da solo. Lì l'UDP arriva solo su un indirizzo suo, e l'IPv4 pubblico è quello del sito. */
const fly = process.env.FLY_APP_NAME;
const sito = fly && `${fly}.fly.dev`;

/** Da nome o indirizzo a IPv4. All'accensione la rete può non essere ancora pronta: si riprova. */
async function ipv4(nome: string | undefined): Promise<string | undefined> {
  if (!nome) return undefined;
  for (let n = 0; n < 5; n++) {
    try { return (await lookup(nome, 4)).address; } catch { await sleep(1000); }
  }
  console.warn(`\nATTENZIONE: indirizzo di ${nome} non trovato. Il WebRTC può non aprirsi: si gioca su WebSocket.`);
  return undefined;
}
const [udpAscolto, udpPubblico] = await Promise.all([ipv4(process.env.UDP_ASCOLTO ?? (fly && 'fly-global-services')), ipv4(process.env.IP_PUBBLICO ?? sito)]);

// Chi ospita ha anche altri programmi aperti: così la simulazione non aspetta il suo turno.
try { setPriority(constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* si gioca lo stesso */ }

let codice: string;
try {
  ({ codice } = await startServer({ port, udpPort, perIndirizzo, udpAscolto, udpPubblico }));
} catch (e) {
  const err = e as NodeJS.ErrnoException;
  console.error(err.code === 'EADDRINUSE'
    ? `La porta ${port} è già occupata. Prova con un'altra: $env:PORT=8090; npm start`
    : err);
  process.exit(1);
}

// Le reti virtuali (WSL, VPN, macchine virtuali) in fondo: quasi mai sono quella giusta.
const virtual = /vethernet|wsl|hyper-v|virtualbox|vmware|vpn|tailscale|zerotier|docker|loopback/i;
const found = sito ? [] : Object.entries(networkInterfaces())
  .flatMap(([name, list]) => (list ?? []).map((a) => ({ name, ...a })))
  .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
  .sort((a, b) => Number(virtual.test(a.name)) - Number(virtual.test(b.name)));

console.log('\nREGALO-GRIDO: server acceso. Indirizzi da dare ai colleghi:\n');
if (sito) console.log(`  https://${sito}`);
for (const a of found) {
  console.log(`  http://${a.address}:${port}   ${a.name}${virtual.test(a.name) ? '  (rete virtuale)' : ''}`);
}
console.log(`\nCodice amministratore: ${codice.slice(0, 4)}-${codice.slice(4)}   (in partita F2: riavvia, caccia, cambia i valori. Non darlo a tutti.)`);
if (process.env.PROVE) console.warn('\nATTENZIONE: PROVE è attivo, chi gioca può barare dalla console del browser. Solo per le prove.');
console.log(`\nPorte usate: TCP ${port}, UDP ${udpPort}${udpPubblico ? ` (WebRTC annunciato su ${udpPubblico})` : ''}. Ctrl+C per spegnere.\n`);
if (found[0]) qrcode.generate(`http://${found[0].address}:${port}`, { small: true });
