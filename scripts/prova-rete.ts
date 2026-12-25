// Prova di rete senza browser: due client veri, uno su WebRTC e uno su WebSocket, più uno che bara.
import { createSocket, type Socket } from 'node:dgram';
import { constants, setPriority } from 'node:os';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import ndc, { type DataChannel, type PeerConnection } from 'node-datachannel';
import { BTN, P, Sim, TICK_HZ } from '../packages/sim/sim.ts';
import { CMD_BYTES, INPUT_HEAD, INPUT_REPEAT, MSG, PLAYER_BYTES, SnapRing, type ServerJson } from '../packages/proto/proto.ts';
import { loadConfig } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';

setPriority(constants.priority.PRIORITY_ABOVE_NORMAL); // come packages/server/main.ts
const PORT = 18_080;
const UDP = 18_081;
const SECONDS = 10;
const cfg = loadConfig();
const wasm = readFileSync('dist/sim.wasm');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Bot {
  id = -1;
  stanza = '';
  sim!: Sim;
  ws!: WebSocket;
  pc: PeerConnection | null = null;
  dc: DataChannel | null = null;
  seq = 0;
  hist: [number, number][] = [[0, 0]];
  states: Uint8Array[] = [new Uint8Array(PLAYER_BYTES)];
  ring = new SnapRing();
  own = new Uint8Array(PLAYER_BYTES);
  biggest = 0;
  snaps = 0;
  viaRtc = 0;
  /** Indirizzi che il server propone per il WebRTC. */
  proposti = new Set<string>();
  checked = 0;
  mismatches = 0;
  seen = new Set<number>();
  last = { x: 0, z: 0 };
  readonly rtc: boolean;
  readonly port: number;
  constructor(rtc: boolean, port = PORT) { this.rtc = rtc; this.port = port; }

  async open(roomOpts: { crea: true } | { stanza: string }): Promise<this> {
    this.sim = await Sim.load(wasm, cfg);
    this.ws = new WebSocket(`ws://127.0.0.1:${this.port}`);
    await new Promise<void>((ok, ko) => {
      this.ws.on('error', ko);
      this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'ciao', nome: this.rtc ? 'Rtc' : 'Ws', ruolo: 'it', rtc: this.rtc, ...roomOpts })));
      this.ws.on('message', (d, bin) => {
        if (bin) { this.snap(d as Buffer, false); return; }
        const m = JSON.parse(String(d)) as ServerJson;
        if (m.t === 'benvenuto') { this.id = m.id; this.stanza = m.stanza; this.sim.x.join(m.id); ok(); }
        if (m.t === 'sdp' || m.t === 'ice') for (const [, ip] of (m.t === 'sdp' ? m.sdp : m.c).matchAll(/candidate:(?:\S+ ){4}(\S+)/g)) this.proposti.add(ip!);
        if (m.t === 'sdp') {
          this.pc = new ndc.PeerConnection('bot', { iceServers: [] });
          this.pc.onLocalDescription((sdp, tipo) => this.ws.send(JSON.stringify({ t: 'sdp', sdp, tipo })));
          this.pc.onLocalCandidate((c, mid) => this.ws.send(JSON.stringify({ t: 'ice', c, mid })));
          this.pc.onDataChannel((dc) => {
            dc.onMessage((b) => this.snap(Buffer.from(b as Buffer), true));
            dc.onOpen(() => { this.dc = dc; });
            if (dc.isOpen()) this.dc = dc;
          });
          this.pc.setRemoteDescription(m.sdp, 'offer');
        }
        if (m.t === 'ice') this.pc?.addRemoteCandidate(m.c, m.mid);
      });
    });
    return this;
  }

  command(buttons: number, yaw: number): void {
    this.seq++;
    this.hist.push([buttons, yaw]);
    this.sim.command(this.id, buttons, yaw, 0, 0);
    this.sim.x.step_player(this.id);
    this.states.push(this.sim.playerBytes[this.id]!.slice());
    const n = Math.min(INPUT_REPEAT, this.seq);
    const b = Buffer.alloc(INPUT_HEAD + n * CMD_BYTES);
    b[0] = MSG.INPUT;
    b.writeUInt32LE(this.seq, 1);
    b[5] = n;
    for (let k = 0; k < n; k++) {
      const [bt, y] = this.hist[this.seq - n + 1 + k]!, o = INPUT_HEAD + k * CMD_BYTES;
      b.writeUInt16LE(bt, o);
      b.writeUInt16LE(y, o + 2);
    }
    if (this.dc?.isOpen()) this.dc.sendMessageBinary(b); else this.ws.send(b);
  }

  snap(b: Buffer, rtc: boolean): void {
    if (b[0] !== MSG.SNAP) return;
    this.snaps++;
    if (rtc) this.viaRtc++;
    this.biggest = Math.max(this.biggest, b.length);
    this.ring.read(new DataView(b.buffer, b.byteOffset, b.length), this.own, this.sim);
    this.ring.mates.hp.forEach((hp, i) => { if (hp) this.seen.add(i); });
    const f = new Float32Array(this.own.buffer);
    this.last = { x: f[P.x]!, z: f[P.z]! };
    if (this.ring.ack === 0) return;
    // Tutto lo stato del giocatore sul server dopo il comando `ack` deve essere identico a quello previsto qui.
    this.checked++;
    if (Buffer.compare(this.own, this.states[this.ring.ack]!) !== 0) this.mismatches++;
  }

  close(): void { this.pc?.close(); this.ws.close(); }
}

/** Come su Fly.io: il server ascolta su un indirizzo interno e da fuori si arriva solo a quello pubblico, che inoltra sulla stessa porta. */
async function dietroNat(): Promise<void> {
  const porta = PORT + 3, interno = '127.0.0.1', pubblico = '127.0.0.2';
  const fuori = createSocket('udp4'), dentro = new Map<number, Socket>();
  let inoltrati = 0;
  fuori.on('message', (b, da) => {
    let s = dentro.get(da.port);
    if (!s) {
      s = createSocket('udp4').on('message', (r) => fuori.send(r, da.port, da.address)).on('error', () => {});
      dentro.set(da.port, s);
    }
    inoltrati++;
    s.send(b, porta, interno);
  });
  await new Promise<void>((ok) => fuori.bind(porta, pubblico, ok));
  const nat = await startServer({ port: PORT + 2, udpPort: porta, udpAscolto: interno, udpPubblico: pubblico });
  const x = new Bot(true, PORT + 2);
  try {
    await x.open({ crea: true });
    x.ws.send(JSON.stringify({ t: 'avvia' }));
    for (let i = 0; i < 100 && !x.dc; i++) await sleep(50);
    assert.deepEqual([...x.proposti], [pubblico], 'dietro un NAT si propone solo l\'indirizzo pubblico');
    assert.ok(x.dc, 'dietro un NAT il WebRTC non si è aperto entro 5 s');
    const prima = inoltrati;
    for (let k = 0; k < 60; k++) { x.command(BTN.FWD, 0); await sleep(1000 / TICK_HZ); }
    await sleep(300);
    console.log('dietro un NAT:', { proposti: [...x.proposti], viaRtc: x.viaRtc, inoltrati: inoltrati - prima, diversi: x.mismatches });
    assert.ok(x.viaRtc > 20 && inoltrati - prima > 40, 'dietro un NAT si gioca attraverso l\'indirizzo pubblico');
    assert.equal(x.mismatches, 0);
  } finally {
    x.close();
    nat.close();
    fuori.close();
    for (const s of dentro.values()) s.close();
  }
}

const server = await startServer({ port: PORT, udpPort: UDP });
let failed = false;
try {
  const foreign = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: 'http://sito-estraneo.example' });
  const refused = await new Promise((r) => { foreign.on('error', () => r(true)); foreign.on('open', () => r(false)); });
  assert.equal(refused, true, 'una pagina estranea non deve potersi collegare');

  const a = await new Bot(true).open({ crea: true });
  const [b, cheat] = await Promise.all([new Bot(false).open({ stanza: a.stanza }), new Bot(false).open({ stanza: a.stanza })]);

  // Campi del tipo sbagliato, da chi è già dentro e da chi entra adesso: un oggetto così non si può nemmeno trasformare in testo.
  const strano = { toString: 1, valueOf: 1 };
  for (const m of [{ t: 'profilo', nome: strano, ruolo: strano, skin: strano }, { t: 'admin', codice: strano }]) b.ws.send(JSON.stringify(m));
  for (const m of [{ nome: strano, crea: true, nomeStanza: strano, modo: strano }, { nome: strano, stanza: strano, chiave: strano }]) {
    const x = new WebSocket(`ws://127.0.0.1:${PORT}`);
    await new Promise((r) => x.on('open', r));
    x.send(JSON.stringify({ t: 'ciao', ruolo: strano, skin: strano, rtc: false, ...m }));
    const answer = JSON.parse(String(await new Promise((r) => x.once('message', r)))) as ServerJson;
    assert.equal(answer.t, 'crea' in m ? 'valori' : 'stanza-mancante', 'un campo del tipo sbagliato vale come vuoto');
    x.close();
  }
  assert.equal(server.stanze().find((r) => r.id === a.stanza)?.giocatori, 3, 'un messaggio malformato non deve far cadere nessuno');

  // Chi ha già un file non lo riscarica, e lo stato del server lo legge solo chi ha il codice.
  const get = (path: string, headers = {}) => fetch(`http://127.0.0.1:${PORT}${path}`, { headers });
  for (const path of ['/', '/client.js', '/stanze.bin', '/stanze-0.webp']) {
    const first = await get(path), etag = first.headers.get('etag') ?? '';
    assert.ok(first.status === 200 && etag && (await first.arrayBuffer()).byteLength > 0, `${path}: manca l'impronta`);
    for (const known of [etag, `W/${etag}`]) assert.equal((await get(path, { 'if-none-match': known })).status, 304, `${path}: già scaricato, non va rimandato`);
    assert.equal((await get(path, { 'if-none-match': '"vecchio"' })).status, 200, `${path}: cambiato, va rimandato`);
  }
  assert.equal((await get('/stato')).status, 404, 'senza codice lo stato non si legge');
  assert.equal((await get('/stato', { authorization: 'Bearer AAAAAAAA' })).status, 404, 'con un codice sbagliato lo stato non si legge');
  assert.equal((await get('/stato', { authorization: `Bearer ${server.codice}` })).status, 200, 'con il codice lo stato si legge');

  a.ws.send(JSON.stringify({ t: 'avvia' }));
  for (let i = 0; i < 60 && !a.dc; i++) await sleep(50);
  assert.ok(a.dc, 'WebRTC non si è aperto entro 3 s');

  // Messaggi rotti: il server deve ignorarli e restare in piedi.
  for (const junk of [Buffer.alloc(0), Buffer.from([1]), Buffer.from([1, 255, 255, 255, 255, 200]), Buffer.from([99, 1, 2, 3, 4, 5, 6])]) b.ws.send(junk);
  for (const junk of ['', '{', 'null', '[]', '{"t":"sdp","sdp":5}', '{"t":"ciao"}']) b.ws.send(junk);

  const start = performance.now();
  let sent = 0;
  let cheatPath = 0;
  let cheatFrom: { x: number; z: number } | null = null;
  while (performance.now() - start < SECONDS * 1000) {
    const due = Math.floor((performance.now() - start) / 1000 * TICK_HZ);
    for (; sent < due; sent++) {
      a.command(BTN.FWD | (sent % 200 < 100 ? BTN.SPRINT : 0) | (sent % 50 === 0 ? BTN.JUMP : 0), (sent * 180) & 0xffff);
      b.command(sent % 90 < 60 ? BTN.FWD | BTN.RIGHT : BTN.BACK, (sent * 97) & 0xffff);
      for (let k = 0; k < 3; k++) cheat.command(BTN.FWD, (sent * 400) & 0xffff); // il triplo dei comandi
      if (cheatFrom) cheatPath += Math.hypot(cheat.last.x - cheatFrom.x, cheat.last.z - cheatFrom.z);
      if (cheat.snaps) cheatFrom = { ...cheat.last }; // prima del primo snapshot la posizione è 0, 0 e il viaggio fino alla partenza conterebbe come corsa
    }
    await sleep(4);
  }
  await sleep(400);
  const st = server.stats();
  const report = {
    'snapshot/s (WebRTC, WebSocket)': [a.snaps / SECONDS, b.snaps / SECONDS].map((v) => +v.toFixed(1)),
    'snapshot arrivati via WebRTC': `${a.viaRtc} su ${a.snaps}`,
    'stati confrontati / diversi': `${a.checked + b.checked} / ${a.mismatches + b.mismatches}`,
    'chi bara: m/s ottenuti (camminata 4.2)': +(cheatPath / SECONDS).toFixed(2),
    'snapshot più grande, byte': Math.max(a.biggest, b.biggest),
    'tick, simulazione, invio (ms)': [st.tickMs, st.simMs, st.invioMs],
    trasporti: st.giocatori.map((g) => g.trasporto),
  };
  console.log(report);

  assert.ok(a.seen.has(b.id) && b.seen.has(a.id), 'i due client devono vedersi');
  assert.equal(a.mismatches + b.mismatches, 0, 'predizione e server devono coincidere bit per bit');
  assert.ok(a.checked > 200 && b.checked > 200);
  assert.ok(a.viaRtc > a.snaps * 0.9, 'gli snapshot devono passare da WebRTC');
  assert.ok(a.snaps / SECONDS > 27 && b.snaps / SECONDS > 27, 'servono circa 30 snapshot al secondo');
  assert.ok(cheatPath / SECONDS < 4.2 * 1.1, 'mandare più comandi non deve far correre di più');
  assert.ok(st.tickMs.p99 < 4, 'tick p99 oltre 4 ms');

  // Il server resta fermo 0,7 s mentre si continua a giocare: nessun comando va perso e il ritardo non resta.
  const jam = performance.now();
  while (performance.now() - jam < 700);
  for (let k = 0; k < 120; k++) {
    for (let n = k === 0 ? 42 : 1; n > 0; n--) for (const x of [a, b]) x.command(BTN.FWD, (x.seq * 180) & 0xffff);
    await sleep(1000 / TICK_HZ);
  }
  await sleep(400);
  const queued = server.stats().giocatori.filter((g) => g.id !== cheat.id).map((g) => g.coda);
  console.log('dopo un blocco di 0,7 s:', { diversi: a.mismatches + b.mismatches, coda: queued, eseguiti: [a.ring.ack - a.seq, b.ring.ack - b.seq] });
  assert.equal(a.mismatches + b.mismatches, 0, 'un blocco del server non deve far perdere comandi');
  assert.ok(Math.max(...queued) <= 3, 'dopo un blocco la coda deve smaltirsi');
  for (const x of [a, b, cheat]) x.close();
  await dietroNat();
  console.log('PROVA DI RETE SUPERATA');
} catch (e) {
  failed = true;
  console.error('PROVA DI RETE FALLITA:', (e as Error).message);
} finally {
  await sleep(200);
  server.close();
  ndc.cleanup();
  process.exit(failed ? 1 : 0);
}
