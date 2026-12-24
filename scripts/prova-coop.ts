// Cooperativa senza browser: sei client veri, rialzo, rete che cade, posto riservato, partita in attesa.
import { constants, setPriority } from 'node:os';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { readFileSync } from 'node:fs';
import { BTN, LIFE, M, MAX_PLAYERS, P, PHASE, PLAYER_WORDS, S, Sim, SITE_WORDS } from '../packages/sim/sim.ts';
import { loadConfig } from '../packages/server/config.ts';
import { CMD_BYTES, INPUT_HEAD, KICKED, MATE, MOVED, MSG, PLAYER_BYTES, SnapRing, type ClientJson, type RosterEntry, type ServerJson, type Summary } from '../packages/proto/proto.ts';
import { startServer } from '../packages/server/server.ts';

setPriority(constants.priority.PRIORITY_ABOVE_NORMAL);
const PORT = 18_130, SEAT_MS = 4000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean, ms = 5000) => { for (const end = performance.now() + ms; !ok(); await sleep(10)) assert.ok(performance.now() < end, `mai successo: ${what}`); };

const wasm = readFileSync('dist/sim.wasm'), cfg = loadConfig();

class Mate {
  /** Il core di chi gioca, separato da quello del server. */
  sim!: Sim;
  id = -1;
  chiave = '';
  stanza = '';
  nomeStanza = '';
  host = -1;
  fase = -1;
  yaw: number | undefined;
  full = false;
  missing = false;
  closed = 0;
  buttons = 0;
  /** Dove guarda, in 65536 parti di giro. */
  look = 16_384;
  seq = 0;
  snaps = 0;
  roster: RosterEntry[] = [];
  end: Summary | null = null;
  admin: boolean | null = null;
  starts = 0;
  restarts = 0;
  ring = new SnapRing();
  own = new Uint8Array(PLAYER_BYTES);
  f = new Float32Array(this.own.buffer);
  u = new Uint32Array(this.own.buffer);
  ws!: WebSocket;
  #timer!: NodeJS.Timeout;
  async join(
    nome: string,
    opts: { stanza?: string; crea?: boolean; nomeStanza?: string; chiave?: string; autoPong?: boolean; skin?: string } = {},
  ): Promise<this> {
    const autoPong = opts.autoPong ?? true;
    const skin = opts.skin ?? 'sandro';
    this.sim = await Sim.load(wasm, loadConfig()); // ognuno il suo: un amministratore può cambiare i valori
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { autoPong } as object);
    this.ws.on('error', () => {});
    this.ws.on('close', (code) => { this.closed = code; clearInterval(this.#timer); });
    this.ws.on('open', () => this.ws.send(JSON.stringify({
      t: 'ciao', nome, ruolo: 'it', skin, rtc: false,
      chiave: opts.chiave, stanza: opts.stanza, crea: opts.crea, nomeStanza: opts.nomeStanza,
    })));
    this.ws.on('message', (d, bin) => {
      const b = d as Buffer;
      if (bin) { if (b[0] === MSG.SNAP) { this.snaps++; this.ring.read(new DataView(b.buffer, b.byteOffset, b.length), this.own, this.sim); } return; }
      const m = JSON.parse(String(d)) as ServerJson;
      if (m.t === 'benvenuto') { this.id = m.id; this.chiave = m.chiave; this.yaw = m.yaw; this.stanza = m.stanza; this.nomeStanza = m.nomeStanza; this.host = m.host; this.fase = m.fase; }
      if (m.t === 'squadra') { this.roster = m.giocatori; this.host = m.host; }
      if (m.t === 'fine') this.end = m;
      if (m.t === 'pieno') this.full = true;
      if (m.t === 'stanza-mancante') this.missing = true;
      if (m.t === 'admin') this.admin = m.ok;
      if (m.t === 'via') { this.starts++; if (m.riavvio) this.restarts++; }
      if (m.t === 'valori') for (const [id, v] of Object.entries(m.valori)) this.sim.tune(id, v);
    });
    await until(`${nome} entra`, () => this.id >= 0 || this.full || this.missing);
    if (autoPong && this.id >= 0) this.#timer = setInterval(() => this.#input(), 16);
    return this;
  }
  #input(): void {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    const b = Buffer.alloc(INPUT_HEAD + CMD_BYTES);
    b[0] = MSG.INPUT;
    b.writeUInt32LE(++this.seq, 1);
    b[5] = 1;
    b.writeUInt16LE(this.buttons, INPUT_HEAD);
    b.writeUInt16LE(this.look, INPUT_HEAD + 2);
    this.ws.send(b);
  }
  say(m: ClientJson): void { this.ws.send(JSON.stringify(m)); }
  /** Uscita volontaria dalla stanza: nessun posto riservato. */
  leave(): void { this.say({ t: 'esci' }); clearInterval(this.#timer); }
  /** La rete cade di colpo: nessun saluto. */
  cut(): void { this.ws.terminate(); }
}

const server = await startServer({ port: PORT, udpPort: PORT + 1, posto: SEAT_MS });
const F = (i: number, k: number) => i * PLAYER_WORDS + k;
let failed = false;
const ok = (s: string) => console.log('OK  ', s);
const fetchRooms = async () => await (await fetch(`http://127.0.0.1:${PORT}/stanze`)).json() as { id: string; nome: string; giocatori: number; massimo: number; fase: string; ondata: number }[];
try {
  // Menu stanze e sala d'attesa: creazione, lista /stanze, blocco avvio ai non-host, passaggio host, stanza inesistente.
  assert.deepEqual(await fetchRooms(), [], 'all\'avvio non ci devono essere stanze');
  const ghost = await new Mate().join('Fantasma', { stanza: '999' });
  assert.ok(ghost.missing, 'una stanza inesistente deve rispondere stanza-mancante');

  const skins = ['sandro', 'steve', 'michael', 'masterchief', 'mario', 'jinx'];
  const firstHost = await new Mate().join('Ada', { crea: true, nomeStanza: 'Sala Nord', skin: skins[0] });
  const room1 = firstHost.stanza;
  const sim = server.simOf(room1)!;
  sim.match[M.god] = 1; // qui si provano le regole di squadra, non la bravura
  assert.equal(firstHost.fase, PHASE.IDLE, 'una stanza appena creata deve partire in sala d\'attesa');
  assert.equal(firstHost.nomeStanza, 'Sala Nord');
  assert.equal(firstHost.host, firstHost.id);
  const b = await new Mate().join('Bruno', { stanza: room1, skin: skins[1] });
  assert.equal(b.fase, PHASE.IDLE, 'chi entra prima dell\'avvio resta in sala d\'attesa');
  assert.equal(b.host, firstHost.id);
  let list = await fetchRooms();
  assert.equal(list.length, 1);
  assert.deepEqual([list[0]!.nome, list[0]!.giocatori, list[0]!.fase], ['Sala Nord', 2, 'attesa']);

  // Aggiornamento profilo in tempo reale dentro la sala d'attesa (nome, reparto e skin).
  b.say({ t: 'profilo', nome: 'Bruno', ruolo: 'support', skin: 'steve' });
  await until('il profilo aggiornato arriva a tutti in sala d\'attesa', () =>
    firstHost.roster.some((g) => g.id === b.id && g.nome === 'Bruno' && g.ruolo === 'support' && g.skin === 'steve'));

  // Bruno non è host: il suo `avvia` va ignorato.
  b.say({ t: 'avvia' });
  await sleep(100);
  assert.equal(sim.match[M.phase], PHASE.IDLE, 'solo l\'host può avviare la partita');

  // L'host esce volontariamente dalla sala d'attesa: il ruolo passa al giocatore successivo (Bruno) senza tenere posti.
  firstHost.leave();
  await until('il ruolo host passa a Bruno', () => b.host === b.id && b.roster.length === 1);
  const a = await new Mate().join('Ada', { stanza: room1, skin: skins[0] });
  assert.equal(a.host, b.id);
  b.say({ t: 'avvia' });
  await until('la partita si avvia per tutti', () => a.starts === 1 && b.starts === 1 && sim.match[M.phase] === PHASE.PAUSE);
  // A partita iniziata il cambio profilo non deve più avere effetto.
  b.say({ t: 'profilo', nome: 'Finto', ruolo: 'it', skin: 'jinx' });
  await sleep(80);
  assert.equal(a.roster.find((g) => g.id === b.id)?.nome, 'Bruno', 'in partita il profilo non deve cambiare');
  ok('sala d\'attesa, profilo in diretta, solo host avvia, passaggio host all\'uscita e avvio partita');

  // Chi si unisce a partita già avviata salta la sala d'attesa.
  const [c, d, e, f] = await Promise.all(['Carla', 'Dario', 'Elena', 'Franco'].map((n, i) => new Mate().join(n, { stanza: room1, skin: skins[i + 2] }))) as [Mate, Mate, Mate, Mate];
  assert.ok([c, d, e, f].every((x) => x.fase !== PHASE.IDLE), 'chi entra a partita avviata entra subito in partita');
  assert.equal(new Set([a, b, c, d, e, f].map((x) => x.id)).size, 6);
  const seventh = await new Mate().join('Settimo', { stanza: room1 });
  assert.ok(seventh.full, 'il settimo deve trovare la squadra al completo');
  await until('tutti vedono gli altri cinque', () => [a, b, c, d, e, f].every((x) => x.ring.mates.flags.filter((fl) => fl & MATE.HERE).length === 5));
  assert.equal(a.roster.find((g) => g.id === c.id)?.skin, 'michael', 'la skin scelta deve propagarsi in roster');
  assert.equal(f.roster.find((g) => g.id === b.id)?.skin, 'steve', 'Steve deve propagarsi in roster');
  ok('sei giocatori con skin distinte, il settimo resta fuori');

  // Seconda stanza isolata in parallelo: nome automatico, admin isolato, eliminazione quando si svuota.
  const zeno = await new Mate().join('Zeno', { crea: true });
  assert.equal(zeno.nomeStanza, 'Stanza di Zeno', 'nome stanza automatico quando non inserito');
  assert.notEqual(zeno.stanza, room1);
  list = await fetchRooms();
  assert.equal(list.length, 2, 'devono comparire entrambe le stanze attive');
  zeno.say({ t: 'admin', codice: server.codice });
  await until('Zeno diventa admin nella sua stanza', () => zeno.admin === true);
  zeno.say({ t: 'valori', valori: { 'armi.fusibile.danno': 99 } });
  await until('valore cambiato solo nella stanza di Zeno', () => server.simOf(zeno.stanza)!.tune('armi.fusibile.danno') === 99);
  assert.equal(sim.tune('armi.fusibile.danno'), 30, 'la console admin deve restare isolata alla stanza');
  zeno.leave();
  await until('la stanza vuota sparisce subito', () => server.stanze().length === 1);
  ok('stanze multiple isolate, nome automatico e chiusura automatica quando vuote');

  sim.x.jump_to_wave(2);
  // Ada cade accanto a Bruno, che tiene premuto F.
  sim.playersU[F(a.id, P.alive)] = LIFE.DOWN;
  sim.players[F(a.id, P.hp)] = 0;
  sim.players[F(a.id, P.down)] = 30;
  sim.players[F(b.id, P.x)] = sim.players[F(a.id, P.x)]! + 1;
  sim.players[F(b.id, P.z)] = sim.players[F(a.id, P.z)]!;
  await until('Carla vede Ada a terra', () => (c.ring.mates.flags[a.id]! & MATE.DOWN) !== 0);
  assert.ok(c.ring.mates.hp[a.id]! >= 29, 'i secondi rimasti viaggiano nello snapshot');
  const kwh = b.u[P.kwh]!, t0 = b.seq;
  b.buttons = BTN.USE;
  await until('Ada vede chi la aiuta', () => a.f[P.help]! > 0.2 && (a.ring.mates.flags[b.id]! & MATE.HELPING) !== 0);
  await until('Ada in piedi', () => a.u[P.alive] === LIFE.UP);
  const secs = (b.seq - t0) / 60; // un comando = un passo di chi aiuta: l'orologio del PC dipende dal carico
  b.buttons = 0;
  assert.ok(secs > 3.3 && secs < 4.2, `rialzo in ${secs.toFixed(2)} s`);
  await until('Bruno incassa', () => b.u[P.kwh] === kwh + 60);
  ok(`rialzo in ${secs.toFixed(2)} s, +60 Wh`);

  // Zone, scala a rate e quote: ciò che cambia sul server deve arrivare identico a tutti.
  const front = (i: number, x: number, z: number, yaw: number) => { sim.players[F(i, P.x)] = x; sim.players[F(i, P.z)] = z; sim.playersU[F(i, P.kwh)] = 5000; return yaw; };
  const st = sim.map.stairs;
  sim.site[S.zones] = 0b11101; // la scala è raggiungibile
  sim.x.jump_to_wave(2);
  const due = sim.site[S.due]!;
  assert.equal(due, sim.map.zones[sim.map.zones.length - 1]!.costo + cfg.gioco.sede.scalaPerGiocatore * 6, 'il prezzo della scala segue la squadra');
  for (const x of [a, b]) { front(x.id, st[0] - 0.7, st[4] + 0.9 - x.id * 0.3, 0); x.buttons = BTN.USE; }
  for (let n = 0; n < 40 && !(sim.site[S.zones]! >> 6 & 1); n++) { await sleep(60); for (const x of [a, b]) x.buttons = x.buttons ? 0 : BTN.USE; }
  a.buttons = b.buttons = 0;
  assert.ok(sim.site[S.zones]! >> 6 & 1, `la scala deve aprirsi pagando in due: mancano ${sim.site[S.due]}`);
  assert.ok(sim.playersU[F(a.id, P.kwh)]! < 5000 && sim.playersU[F(b.id, P.kwh)]! < 5000, 'hanno versato entrambi');
  sim.players[F(d.id, P.x)] = 40; sim.players[F(d.id, P.z)] = 12; sim.players[F(d.id, P.y)] = 4; sim.playersU[F(d.id, P.floor)] = 1;
  sim.site[S.grid] = 1;
  sim.site[S.lit] = 0b1000001;
  await sleep(150);
  for (const x of [a, b, c, d, e, f]) for (const w of [S.zones, S.lit, S.gates, S.due, S.grid, S.gift, S.giftState]) assert.equal(x.sim.site[w], sim.site[w], `sede diversa per ${x.id}, parola ${w}`);
  assert.ok(SITE_WORDS > 40);
  const at = ((c.ring.len - 1) % SnapRing.SIZE) * MAX_PLAYERS + d.id;
  assert.equal(c.ring.pY[at], 4, 'chi è di sopra si vede di sopra');
  sim.players[F(d.id, P.y)] = 0; sim.playersU[F(d.id, P.floor)] = 0; sim.players[F(d.id, P.x)] = sim.players[F(c.id, P.x)]!; sim.players[F(d.id, P.z)] = sim.players[F(c.id, P.z)]!;
  ok('scala pagata a rate in due, sede e quote uguali per tutti');

  // Il pacco: una sola arma, e solo per chi ha pagato. Il collega preme «usa» lì davanti e non succede niente.
  const box = sim.map.gifts[sim.site[S.gift]!]!, arms = (i: number) => [sim.playersU[F(i, P.weapon)]!, sim.playersU[F(i, P.weapon + 1)]!], had = arms(b.id);
  for (const x of [a, b]) { front(x.id, box.x + box.nx * 1.1, box.z + box.nz * 1.1, 0); sim.playersU[F(x.id, P.floor)] = box.floor; sim.players[F(x.id, P.y)] = box.floor * 4; }
  // Va guardato: in T11 c'è una rastrelliera accanto, e di fianco si userebbe quella.
  a.look = b.look = Math.round((Math.atan2(box.nx, box.nz) / (Math.PI * 2)) * 65_536) & 0xffff;
  await sleep(100);
  a.buttons = BTN.USE;
  await until('il pacco si apre per tutti', () => [a, b, c].every((x) => x.sim.site[S.giftState] === 2));
  a.buttons = 0;
  const prize = sim.site[S.giftW]!, saved = sim.playersU[F(b.id, P.kwh)]!;
  assert.ok(prize > 0 && [a, b, c].every((x) => x.sim.site[S.giftW] === prize && x.sim.site[S.giftBy] === a.id), 'tutti vedono la stessa arma e di chi è');
  for (let n = 0; n < 10; n++) { b.buttons = b.buttons ? 0 : BTN.USE; await sleep(60); }
  b.buttons = 0;
  assert.deepEqual([arms(b.id), sim.playersU[F(b.id, P.kwh)], sim.site[S.giftState]], [had, saved, 2], 'chi non ha pagato non prende e non spende');
  a.buttons = BTN.USE;
  await until('Ada prende la sua arma', () => arms(a.id).includes(prize));
  a.buttons = 0;
  assert.deepEqual([sim.site[S.giftState], sim.site[S.giftW]], [0, 0], 'presa l\'arma, il pacco si richiude');
  for (const x of [a, b]) { sim.playersU[F(x.id, P.floor)] = 0; sim.players[F(x.id, P.y)] = 0; front(x.id, sim.players[F(c.id, P.x)]!, sim.players[F(c.id, P.z)]!, 0); }
  a.look = b.look = 16_384;
  ok('il pacco dà una sola arma, e solo a chi ha pagato');

  // Carla perde la rete e rientra con la chiave.
  sim.playersU[F(c.id, P.kwh)] = 1234;
  sim.playersU[F(c.id, P.mag)] = 4;
  await sleep(100);
  const place = [c.f[P.x], c.f[P.z]], look = c.u[P.yaw]!;
  c.cut();
  await until('gli altri la vedono scollegata', () => a.roster.some((g) => g.id === c.id && g.via === true));
  assert.equal(sim.playersU[F(c.id, P.alive)], LIFE.DEAD, 'mentre è via i Brinati non la trovano');
  const thief = await new Mate().join('Intruso', { stanza: room1, chiave: 'f'.repeat(32) });
  assert.ok(thief.full, 'il posto riservato non si dà ad altri, nemmeno con una chiave inventata');
  const c2 = await new Mate().join('Nome diverso', { stanza: room1, chiave: c.chiave, skin: 'jinx' });
  await until('Carla riceve il suo stato', () => c2.u[P.kwh] === 1234);
  assert.deepEqual([c2.id, c2.u[P.mag], c2.f[P.x], c2.f[P.z]], [c.id, 4, ...place]);
  assert.ok(Math.abs(c2.yaw! - (look / 65536) * Math.PI * 2) < 1e-6);
  assert.equal(a.roster.find((g) => g.id === c.id)?.nome, 'Carla');
  assert.equal(a.roster.find((g) => g.id === c.id)?.skin, 'michael', 'la skin si conserva al rientro');
  ok('chi rientra ritrova posto, posizione, skin, energia e colpi');

  // Stessa chiave con il vecchio collegamento ancora aperto: lo sostituisce.
  const c3 = await new Mate().join('Carla', { stanza: room1, chiave: c.chiave });
  await until('il vecchio collegamento viene chiuso', () => c2.closed > 0);
  assert.equal(c2.closed, MOVED, 'deve sapere perché, o le due schede si rubano il posto a vicenda');
  assert.equal(c3.id, c.id);
  ok('un secondo collegamento con la stessa chiave prende il posto del primo');

  // Tutti fuori: la partita aspetta, ferma.
  const wave = sim.match[M.wave];
  for (const x of [a, b, c3, d, e, f]) x.cut();
  await until('nessuno collegato', () => server.stats(room1).giocatori.length === 0);
  await sleep(100);
  const frozen = sim.match[M.tick];
  await sleep(1000);
  assert.equal(sim.match[M.tick], frozen, 'senza nessuno la partita deve fermarsi');
  const a2 = await new Mate().join('Ada', { stanza: room1, chiave: a.chiave });
  await until('la partita riparte', () => sim.match[M.tick]! > frozen! + 20);
  assert.deepEqual([sim.match[M.wave], sim.match[M.phase]], [wave, PHASE.WAVE]);
  ok('tutti fuori: la partita si ferma e riparte dalla stessa ondata');

  // Scaduto il tempo i posti si liberano.
  await until('i posti scadono', () => server.stats(room1).attesi === 0, SEAT_MS + 3000);
  const g = await new Mate().join('Giulia', { stanza: room1 });
  assert.equal(g.full, false);
  assert.equal(g.u[P.kwh] === 1234, false);
  ok('scaduto il tempo il posto si libera');

  // Collegamento muto ma non chiuso: niente risposta ai segnali di vita.
  const mute = await new Mate().join('Muto', { stanza: room1, autoPong: false });
  await until('il muto viene staccato', () => mute.closed > 0, 9000);
  ok('un collegamento muto viene staccato da solo');

  // Cadono tutti: riepilogo, anche per chi arriva dopo.
  for (let i = 0; i < MAX_PLAYERS; i++) if (sim.playersU[F(i, P.alive)]) sim.playersU[F(i, P.alive)] = LIFE.DEAD;
  await until('riepilogo', () => a2.end !== null);
  assert.ok(a2.end!.righe.every((q) => Number.isInteger(q.rialzi) && Number.isInteger(q.spesi)));
  const last = await new Mate().join('Ultimo', { stanza: room1 });
  await until('riepilogo anche per chi arriva dopo', () => last.end !== null);
  ok('fine partita con rialzi ed energia spesa');

  // Console degli amministratori: il server ascolta solo chi ha dato il codice.
  const DMG = 'armi.fusibile.danno', HP = 'gioco.giocatore.vita', all = [a2, g, last];
  g.say({ t: 'riavvia' });
  g.say({ t: 'valori', valori: { [DMG]: 999 } });
  g.say({ t: 'caccia', id: a2.id });
  g.say({ t: 'admin', codice: 'AAAA-AAAA' });
  await until('il codice sbagliato viene rifiutato', () => g.admin === false);
  assert.deepEqual([sim.match[M.phase], sim.tune(DMG), a2.closed, g.restarts], [PHASE.OVER, 30, 0, 0], 'senza codice non si comanda niente');
  a2.say({ t: 'admin', codice: `${server.codice.slice(0, 4)}-${server.codice.slice(4)}`.toLowerCase() });
  await until('il codice giusto viene accettato', () => a2.admin === true);
  a2.say({ t: 'valori', valori: { [DMG]: 77, [HP]: 1e9, 'gioco.giocatore.raggio': 3, 'armi.abete.danno': 'tanto' as unknown as number, '__proto__.x.y': 1 } });
  await until('tutti hanno il danno nuovo', () => all.every((x) => x.sim.tune(DMG) === 77));
  assert.deepEqual([sim.tune(DMG), sim.tune(HP), sim.tune('gioco.giocatore.raggio'), sim.tune('armi.abete.danno')], [77, 1000, 0.35, 85], 'limiti rispettati, il resto non si tocca');
  assert.ok(all.every((x) => x.sim.tune(HP) === 1000), 'server e client devono avere gli stessi valori');
  a2.say({ t: 'riavvia' });
  await until('la partita ricomincia per tutti', () => all.every((x) => x.restarts === 1));
  await until('di nuovo in piedi, con la salute nuova', () => all.every((x) => x.u[P.alive] === LIFE.UP && x.f[P.hp] === 1000));
  assert.deepEqual([sim.match[M.phase], sim.match[M.wave]], [PHASE.PAUSE, 0]);
  const late = await new Mate().join('Tardi', { stanza: room1 });
  assert.deepEqual([late.sim.tune(DMG), late.sim.tune(HP)], [77, 1000], 'chi arriva dopo parte già con i valori giusti');
  sim.playersU[F(g.id, P.kwh)] = 4321;
  a2.say({ t: 'caccia', id: g.id });
  await until('Giulia è fuori', () => g.closed > 0);
  assert.equal(g.closed, KICKED, 'deve sapere perché, o proverebbe a rientrare da sola');
  await until('sparisce dalla squadra', () => !a2.roster.some((x) => x.id === g.id));
  const back = await new Mate().join('Giulia', { stanza: room1, chiave: g.chiave });
  await until('Giulia rientra da capo', () => back.u[P.kwh] === cfg.gioco.economia.iniziale);
  a2.say({ t: 'valori', valori: null });
  await until('valori di nuovo come all\'inizio', () => [a2, last, late, back].every((x) => x.sim.tune(DMG) === 30 && x.sim.tune(HP) === 100));
  await until('la salute rientra nel massimo', () => a2.f[P.hp] === 100);
  ok('console: solo con il codice si riavvia, si caccia e si cambiano i valori, uguali per tutti');
  for (const x of [a2, last, late, back]) x.leave();
  await until('la stanza si chiude del tutto', () => server.stanze().length === 0);
  assert.equal(sim.match[M.phase], PHASE.IDLE);
  console.log('PROVA COOPERATIVA SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA COOPERATIVA FALLITA:', (err as Error).message);
}
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
