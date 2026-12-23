import { constants, networkInterfaces, setPriority } from 'node:os';
import qrcode from 'qrcode-terminal';
import { startServer } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
const udpPort = Number(process.env.UDP_PORT ?? 8081);

// Chi ospita ha anche altri programmi aperti: così la simulazione non aspetta il suo turno.
try { setPriority(constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* si gioca lo stesso */ }

let codice: string;
try {
  ({ codice } = await startServer({ port, udpPort }));
} catch (e) {
  const err = e as NodeJS.ErrnoException;
  console.error(err.code === 'EADDRINUSE'
    ? `La porta ${port} è già occupata. Prova con un'altra: $env:PORT=8090; npm start`
    : err);
  process.exit(1);
}

// Le reti virtuali (WSL, VPN, macchine virtuali) in fondo: quasi mai sono quella giusta.
const virtual = /vethernet|wsl|hyper-v|virtualbox|vmware|vpn|tailscale|zerotier|docker|loopback/i;
const found = Object.entries(networkInterfaces())
  .flatMap(([name, list]) => (list ?? []).map((a) => ({ name, ...a })))
  .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
  .sort((a, b) => Number(virtual.test(a.name)) - Number(virtual.test(b.name)));

console.log('\nREGALO-GRIDO: server acceso. Indirizzi da dare ai colleghi:\n');
for (const a of found) {
  console.log(`  http://${a.address}:${port}   ${a.name}${virtual.test(a.name) ? '  (rete virtuale)' : ''}`);
}
console.log(`\nCodice amministratore: ${codice.slice(0, 4)}-${codice.slice(4)}   (in partita F2: riavvia, caccia, cambia i valori. Non darlo a tutti.)`);
console.log(`\nPorte usate: TCP ${port}, UDP ${udpPort}. Ctrl+C per spegnere.\n`);
if (found[0]) qrcode.generate(`http://${found[0].address}:${port}`, { small: true });
