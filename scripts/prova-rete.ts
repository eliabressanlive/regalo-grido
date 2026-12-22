// Prova di rete senza browser: due client veri, uno su WebRTC e uno su WebSocket, più uno che bara.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import ndc, { type DataChannel, type PeerConnection } from 'node-datachannel';
import { BTN, Sim, TICK_HZ } from '../packages/sim/sim.ts';
import { INPUT_REPEAT, MSG, SNAP_HEAD, SNAP_PLAYER, type ServerJson } from '../packages/proto/proto.ts';
import { startServer } from '../packages/server/server.ts';

const PORT = 18_080;
const UDP = 18_081;
const SECONDS = 10;
const cfg = JSON.parse(readFileSync('config/gioco.json', 'utf8')).giocatore;
const wasm = readFileSync('dist/sim.wasm');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Bot {
  id = -1;
  sim!: Sim;
  ws!: WebSocket;
  pc: PeerConnection | null = null;
  dc: DataChannel | null = null;
  seq = 0;
  hist: [number, number][] = [[0, 0]];
  states: [number, number][] = [[0, 0]];
  snaps = 0;
  viaRtc = 0;
  checked = 0;
  mismatches = 0;
  seen = new Set<number>();
  last = { x: 0, z: 0 };
  readonly rtc: boolean;
  constructor(rtc: boolean) { this.rtc = rtc; }

  async open(): Promise<this> {
    this.sim = await Sim.load(wasm, cfg);
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    await new Promise<void>((ok, ko) => {
      this.ws.on('error', ko);
      this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'ciao', nome: this.rtc ? 'Rtc' : 'Ws', ruolo: 'it', rtc: this.rtc })));
      this.ws.on('message', (d, bin) => {
        if (bin) { this.snap(d as Buffer, false); return; }
        const m = JSON.parse(String(d)) as ServerJson;
        if (m.t === 'benvenuto') { this.id = m.id; this.sim.join(m.id); ok(); }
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
    this.sim.buttons[this.id] = buttons;
    this.sim.yaw[this.id] = yaw;
    this.sim.step(this.id);
    this.states.push([this.sim.px[this.id]!, this.sim.pz[this.id]!]);
    const n = Math.min(INPUT_REPEAT, this.seq);
    const b = Buffer.alloc(6 + n * 3);
    b[0] = MSG.INPUT;
    b.writeUInt32LE(this.seq, 1);
    b[5] = n;
    for (let k = 0; k < n; k++) {
      const [bt, y] = this.hist[this.seq - n + 1 + k]!;
      b[6 + k * 3] = bt;
      b.writeUInt16LE(y, 7 + k * 3);
    }
    if (this.dc?.isOpen()) this.dc.sendMessageBinary(b); else this.ws.send(b);
  }

  snap(b: Buffer, rtc: boolean): void {
    if (b[0] !== MSG.SNAP) return;
    this.snaps++;
    if (rtc) this.viaRtc++;
    const ack = b.readUInt32LE(5);
    for (let k = 0, o = SNAP_HEAD; k < b[9]!; k++, o += SNAP_PLAYER) {
      const x = b.readFloatLE(o + 1), z = b.readFloatLE(o + 5);
      this.seen.add(b[o]!);
      if (b[o] !== this.id) continue;
      this.last = { x, z };
      if (ack === 0) continue;
      // Lo stato del server dopo il comando `ack` deve essere identico a quello previsto qui.
      this.checked++;
      const [px, pz] = this.states[ack]!;
      if (px !== x || pz !== z) this.mismatches++;
    }
  }

  close(): void { this.pc?.close(); this.ws.close(); }
}

const server = await startServer({ port: PORT, udpPort: UDP });
let failed = false;
try {
  const foreign = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: 'http://sito-estraneo.example' });
  const refused = await new Promise((r) => { foreign.on('error', () => r(true)); foreign.on('open', () => r(false)); });
  assert.equal(refused, true, 'una pagina estranea non deve potersi collegare');

  const [a, b, cheat] = await Promise.all([new Bot(true).open(), new Bot(false).open(), new Bot(false).open()]);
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
      a.command(BTN.FWD | (sent % 200 < 100 ? BTN.SPRINT : 0), (sent * 180) & 0xffff);
      b.command(sent % 90 < 60 ? BTN.FWD | BTN.RIGHT : BTN.BACK, (sent * 97) & 0xffff);
      for (let k = 0; k < 3; k++) cheat.command(BTN.FWD, (sent * 400) & 0xffff); // il triplo dei comandi
      if (cheatFrom) cheatPath += Math.hypot(cheat.last.x - cheatFrom.x, cheat.last.z - cheatFrom.z);
      cheatFrom = { ...cheat.last };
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
    'tick del server, ms': st.tickMs,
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
  for (const x of [a, b, cheat]) x.close();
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
