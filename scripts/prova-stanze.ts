// Limiti sulle stanze: quante ne apre un indirizzo, anche dietro un proxy, e quando si chiudono quelle ferme. Senza browser.
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { M, PHASE } from '../packages/sim/sim.ts';
import { EXPIRED, type ClientJson, type ServerJson } from '../packages/proto/proto.ts';
import { indirizzo, startServer } from '../packages/server/server.ts';
import { LAN_IP, sleep } from './browser.ts';

const PORT = 18_180, FERMA = 3000;
const ok = (s: string) => console.log('OK  ', s);

interface Guest { ws: WebSocket; stanza: string; esito: ServerJson['t']; tue: number | undefined; closed: number }
/** Chiede di entrare; `da` è ciò che un proxy scriverebbe in X-Forwarded-For. */
function join(port: number, opts: { stanza?: string; da?: string; host?: string } = {}): Promise<Guest> {
  const ws = new WebSocket(`ws://${opts.host ?? '127.0.0.1'}:${port}`, { headers: opts.da ? { 'x-forwarded-for': opts.da } : {} });
  const g: Guest = { ws, stanza: '', esito: 'valori', tue: undefined, closed: 0 };
  ws.on('close', (code) => { g.closed = code; });
  ws.on('open', () => ws.send(JSON.stringify({ t: 'ciao', nome: 'Prova', ruolo: 'it', rtc: false, ...(opts.stanza ? { stanza: opts.stanza } : { crea: true }) })));
  return new Promise((r, ko) => {
    ws.on('error', ko);
    ws.on('message', (d, bin) => {
      const m = bin ? null : JSON.parse(String(d)) as ServerJson;
      if (m?.t === 'benvenuto') { g.esito = m.t; g.stanza = m.stanza; r(g); }
      if (m?.t === 'troppe-stanze') { g.esito = m.t; g.tue = m.tue; r(g); }
    });
  });
}
const say = (g: Guest, m: ClientJson) => g.ws.send(JSON.stringify(m));

const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const corto = await startServer({ port: PORT + 2, udpPort: PORT + 3, ferma: FERMA, perIndirizzo: 12 });
let failed = false;
try {
  // Chiave dell'indirizzo, senza rete.
  const da = (remoteAddress: string, xff?: string) => indirizzo({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress } });
  assert.equal(da('203.0.113.7', '198.51.100.1'), '203.0.113.7', 'senza proxy l\'intestazione non si ascolta');
  assert.equal(da('127.0.0.1', '1.1.1.1, 198.51.100.1'), '198.51.100.1', 'vale solo quello aggiunto dal proxy');
  assert.equal(da('::ffff:127.0.0.1', '::ffff:198.51.100.1'), '198.51.100.1');
  for (const rotto of ['', 'ciao', '1.2.3', ',']) assert.equal(da('127.0.0.1', rotto), '127.0.0.1');
  assert.equal(da('127.0.0.1', '2001:db8:0:1::5'), da('127.0.0.1', '2001:0db8:0000:0001:aaaa:bbbb:cccc:dddd'), 'stesso blocco /64, stessa casa');
  assert.notEqual(da('127.0.0.1', '2001:db8:0:1::5'), da('127.0.0.1', '2001:db8:0:2::5'));
  const fly = (headers: Record<string, string>) => indirizzo({ headers, socket: { remoteAddress: '172.16.0.1' } }, true);
  assert.equal(fly({ 'fly-client-ip': '198.51.100.1', 'x-forwarded-for': '1.1.1.1, 198.51.100.1, 66.241.0.9' }), '198.51.100.1', 'su Fly.io l\'ultimo dell\'elenco è l\'app stessa');
  assert.equal(fly({ 'fly-client-ip': '2001:db8:0:1::5' }), fly({ 'fly-client-ip': '2001:db8:0:1::6' }));
  assert.equal(da('172.16.0.1', '9.9.9.9'), '172.16.0.1');
  ok('indirizzo: proxy sullo stesso PC, Fly.io, intestazioni inventate, IPv6');

  // Otto richieste insieme: contano anche le stanze ancora in preparazione.
  const burst = await Promise.all(Array.from({ length: 8 }, () => join(PORT)));
  const mine = burst.filter((g) => g.esito === 'benvenuto');
  assert.equal(mine.length, 3, 'tre stanze per indirizzo, anche chiedendole tutte insieme');
  assert.ok(burst.filter((g) => g.esito === 'troppe-stanze').every((g) => g.tue === 3), 'chi è rifiutato deve sapere perché');
  assert.equal((await join(PORT, { stanza: mine[0]!.stanza })).esito, 'benvenuto', 'entrare in una stanza aperta resta possibile');
  mine[1]!.ws.close();
  await sleep(200);
  assert.equal((await join(PORT)).esito, 'benvenuto', 'chiusa una stanza se ne può aprire un\'altra');
  assert.equal((await join(PORT)).esito, 'troppe-stanze');
  ok('tre stanze per indirizzo, una in più solo quando se ne chiude una');

  // Dietro un proxy ognuno conta per sé, e resta il tetto di 12 in tutto.
  for (const chi of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) for (let k = 0; k < 3; k++) assert.equal((await join(PORT, { da: `${k}.9.9.9, ${chi}` })).esito, 'benvenuto', `${chi}, stanza ${k + 1}`);
  assert.equal((await join(PORT, { da: '7.7.7.7, 198.51.100.1' })).tue, 3, 'inventare il primo indirizzo non serve');
  const full = await join(PORT, { da: '198.51.100.4' });
  assert.deepEqual([full.esito, full.tue, server.stanze().length], ['troppe-stanze', undefined, 12], 'dodici stanze in tutto');
  if (LAN_IP) assert.equal((await join(PORT, { host: LAN_IP, da: '127.0.0.1' })).tue, undefined, 'da fuori non ci si può spacciare per un altro indirizzo');
  ok('dietro un proxy ognuno ha le sue tre, dodici in tutto');

  // Quattro stanze: ferma, con qualcuno che cambia nome, in partita, finita.
  const [ferma, viva, gioca, finita] = await Promise.all([0, 1, 2, 3].map(() => join(PORT + 2))) as [Guest, Guest, Guest, Guest];
  for (const g of [gioca, finita]) say(g, { t: 'avvia' });
  await sleep(200);
  const end = corto.simOf(finita.stanza)!;
  assert.notEqual(end.match[M.phase], PHASE.IDLE);
  corto.simOf(gioca.stanza)!.match[M.god] = 1;
  end.match[M.phase] = PHASE.OVER;
  const tardi = await join(PORT + 2, { stanza: ferma.stanza });
  for (let k = 0; k < 5; k++) { await sleep(FERMA / 4); say(viva, { t: 'profilo', nome: `Nome ${k}`, ruolo: 'it' }); }
  await sleep(FERMA / 4 + 600);
  assert.deepEqual([ferma.closed, tardi.closed, finita.closed], [EXPIRED, EXPIRED, EXPIRED], 'le stanze ferme si chiudono, e tutti sanno perché');
  assert.deepEqual([viva.closed, gioca.closed], [0, 0], 'chi si sta preparando o gioca non viene toccato');
  assert.deepEqual(corto.stanze().map((r) => r.id).sort(), [viva.stanza, gioca.stanza].sort(), 'il posto si libera');
  ok('si chiudono le stanze in attesa e finite, non quelle usate o in partita');
  console.log('PROVA DELLE STANZE SUPERATA');
} catch (e) {
  failed = true;
  console.error('PROVA DELLE STANZE FALLITA:', (e as Error).message);
}
server.close();
corto.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
