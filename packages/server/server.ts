// Server autoritativo: esegue lo stesso WASM del client e non si fida di ciò che riceve.
import { createServer, type IncomingMessage } from 'node:http';
import { readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import ndc, { type DataChannel, type PeerConnection } from 'node-datachannel';
import { MAX_PLAYERS, Sim, TICK_HZ } from '../sim/sim.ts';
import { MSG, SNAP_HEAD, SNAP_PLAYER, type ClientJson, type ServerJson } from '../proto/proto.ts';

const ROOT = path(import.meta.dirname, '..', '..');
const STEP_MS = 1000 / TICK_HZ;
const SNAP_EVERY = 2;
const QUEUE = 32;
/** Comandi accumulabili dopo un ritardo di rete: oltre, chi ne manda troppi non va più veloce. */
const BURST = 12;
const MAX_MSG_PER_S = 400;

interface Client {
  id: number;
  nome: string;
  ruolo: string;
  ws: WebSocket;
  pc: PeerConnection | null;
  dc: DataChannel | null;
  seqs: Uint32Array;
  buttons: Uint8Array;
  yaws: Uint16Array;
  head: number;
  len: number;
  lastQueued: number;
  ack: number;
  budget: number;
  msgs: number;
}

export interface ServerOptions { port: number; udpPort: number }

export async function startServer({ port, udpPort }: ServerOptions) {
  const gioco = JSON.parse(readFileSync(path(ROOT, 'config', 'gioco.json'), 'utf8'));
  const squadra = JSON.parse(readFileSync(path(ROOT, 'config', 'squadra.json'), 'utf8')) as { id: string }[];
  const ruoli = new Set(squadra.map((r) => r.id));
  const wasm = readFileSync(path(ROOT, 'dist', 'sim.wasm'));
  const sim = await Sim.load(wasm, gioco.giocatore);

  const files = new Map<string, [string, Buffer]>([
    ['/', ['text/html; charset=utf-8', readFileSync(path(ROOT, 'dist', 'index.html'))]],
    ['/client.js', ['text/javascript; charset=utf-8', readFileSync(path(ROOT, 'dist', 'client.js'))]],
    ['/sim.wasm', ['application/wasm', wasm]],
    ['/config.json', ['application/json', Buffer.from(JSON.stringify({ giocatore: gioco.giocatore, squadra }))]],
  ]);

  const clients: (Client | null)[] = Array(MAX_PLAYERS).fill(null);
  const tickMs = new Float32Array(1200);
  let tick = 0;

  const http = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    if (url === '/stato') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(stats()));
      return;
    }
    const file = req.method === 'GET' ? files.get(url) : undefined;
    if (!file) { res.writeHead(404).end(); return; }
    res.writeHead(200, {
      'content-type': file[0],
      'content-length': file[1].length,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws:; frame-ancestors 'none'",
    }).end(file[1]);
  });

  // Solo la nostra pagina può aprire il canale: un sito qualunque aperto nel browser no.
  const sameOrigin = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    if (!origin) return true; // non è un browser (prove automatiche)
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  };
  const wss = new WebSocketServer({ server: http, maxPayload: 16 * 1024, verifyClient: ({ req }: { req: IncomingMessage }) => sameOrigin(req) });

  const sendJson = (ws: WebSocket, m: ServerJson) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  const roster = () => {
    const giocatori = clients.filter((c) => c !== null).map(({ id, nome, ruolo }) => ({ id, nome, ruolo }));
    for (const c of clients) if (c) sendJson(c.ws, { t: 'squadra', giocatori });
  };

  function onBinary(c: Client, b: Buffer): void {
    if (++c.msgs > MAX_MSG_PER_S || b.length < 6) return;
    const type = b[0];
    if (type === MSG.PING && b.length === 9) {
      const pong = Buffer.from(b);
      pong[0] = MSG.PONG;
      sendFast(c, pong);
    } else if (type === MSG.INPUT) {
      const last = b.readUInt32LE(1);
      const n = b[5]!;
      if (n === 0 || n > 8 || b.length !== 6 + n * 3 || last < n) return;
      for (let k = 0; k < n; k++) {
        const seq = last - n + 1 + k;
        if (seq <= c.lastQueued) continue;
        c.lastQueued = seq;
        if (c.len === QUEUE) { c.head = (c.head + 1) % QUEUE; c.len--; }
        const at = (c.head + c.len++) % QUEUE;
        c.seqs[at] = seq;
        c.buttons[at] = b[6 + k * 3]! & 31;
        c.yaws[at] = b.readUInt16LE(7 + k * 3);
      }
    }
  }

  function sendFast(c: Client, b: Buffer): void {
    try {
      if (c.dc?.isOpen()) {
        if (c.dc.bufferedAmount() < 32_768) c.dc.sendMessageBinary(b);
        return;
      }
    } catch { c.dc = null; }
    if (c.ws.readyState === c.ws.OPEN && c.ws.bufferedAmount < 65_536) c.ws.send(b);
  }

  function openRtc(c: Client): void {
    // Una sola porta UDP per tutti: nel firewall si apre quella e basta.
    const pc = new ndc.PeerConnection(`g${c.id}`, {
      iceServers: [], enableIceUdpMux: true, portRangeBegin: udpPort, portRangeEnd: udpPort,
    });
    c.pc = pc;
    pc.onLocalDescription((sdp, tipo) => sendJson(c.ws, { t: 'sdp', sdp, tipo }));
    pc.onLocalCandidate((cand, mid) => sendJson(c.ws, { t: 'ice', c: cand, mid }));
    const dc = pc.createDataChannel('gioco', { unordered: true, maxRetransmits: 0 });
    dc.onOpen(() => { if (c.pc === pc) c.dc = dc; });
    dc.onClosed(() => { if (c.dc === dc) c.dc = null; });
    dc.onError(() => { if (c.dc === dc) c.dc = null; });
    dc.onMessage((m) => { if (typeof m !== 'string') onBinary(c, Buffer.isBuffer(m) ? m : Buffer.from(m)); });
  }

  function closeRtc(c: Client): void {
    const { pc } = c;
    c.dc = null;
    c.pc = null;
    try { pc?.close(); } catch { /* già chiuso */ }
  }

  wss.on('connection', (ws) => {
    let me: Client | null = null;
    const hello = setTimeout(() => { if (!me) ws.close(); }, 10_000);
    ws.on('error', () => ws.terminate());
    ws.on('message', (data, isBinary) => {
      const buf = data as Buffer;
      if (isBinary) { if (me) onBinary(me, buf); return; }
      if (me && ++me.msgs > MAX_MSG_PER_S) return;
      let m: ClientJson;
      try { m = JSON.parse(buf.toString()); } catch { return; }
      if (m === null || typeof m !== 'object') return;

      if (m.t === 'ciao' && !me) {
        const id = clients.indexOf(null);
        if (id < 0) { sendJson(ws, { t: 'pieno' }); ws.close(); return; }
        const nome = String(m.nome ?? '').replace(/\p{C}/gu, '').trim().slice(0, 16) || `Collega ${id + 1}`;
        const ruolo = ruoli.has(m.ruolo) ? m.ruolo : squadra[id % squadra.length]!.id;
        me = clients[id] = {
          id, nome, ruolo, ws, pc: null, dc: null,
          seqs: new Uint32Array(QUEUE), buttons: new Uint8Array(QUEUE), yaws: new Uint16Array(QUEUE),
          head: 0, len: 0, lastQueued: 0, ack: 0, budget: BURST, msgs: 0,
        };
        sim.join(id);
        sendJson(ws, { t: 'benvenuto', id });
        roster();
        if (m.rtc === true) {
          try { openRtc(me); } catch (e) { console.error('WebRTC non disponibile:', (e as Error).message); closeRtc(me); }
        }
      } else if (me?.pc && m.t === 'sdp' && m.tipo === 'answer' && typeof m.sdp === 'string') {
        try { me.pc.setRemoteDescription(m.sdp, 'answer'); } catch { closeRtc(me); }
      } else if (me?.pc && m.t === 'ice' && typeof m.c === 'string' && typeof m.mid === 'string') {
        try { me.pc.addRemoteCandidate(m.c, m.mid); } catch { /* candidato inutilizzabile: ne arrivano altri */ }
      } else if (me && m.t === 'senza-rtc') {
        closeRtc(me);
      }
    });
    ws.on('close', () => {
      clearTimeout(hello);
      if (!me) return;
      closeRtc(me);
      clients[me.id] = null;
      sim.leave(me.id);
      roster();
    });
  });

  function snapshot(): void {
    let n = 0;
    for (const c of clients) if (c) n++;
    if (n === 0) return;
    const body = Buffer.allocUnsafe(SNAP_HEAD + n * SNAP_PLAYER);
    body[0] = MSG.SNAP;
    body.writeUInt32LE(tick, 1);
    body[9] = n;
    let o = SNAP_HEAD;
    for (const c of clients) {
      if (!c) continue;
      const i = c.id;
      body[o] = i;
      body.writeFloatLE(sim.px[i]!, o + 1);
      body.writeFloatLE(sim.pz[i]!, o + 5);
      body.writeFloatLE(sim.vx[i]!, o + 9);
      body.writeFloatLE(sim.vz[i]!, o + 13);
      body.writeFloatLE(sim.stamina[i]!, o + 17);
      body.writeUInt16LE(sim.yaw[i]! & 0xffff, o + 21);
      o += SNAP_PLAYER;
    }
    for (const c of clients) {
      if (!c) continue;
      const b = Buffer.from(body); // una copia a testa: cambia l'ultimo comando elaborato
      b.writeUInt32LE(c.ack, 5);
      sendFast(c, b);
    }
  }

  function step(): void {
    const t0 = performance.now();
    for (const c of clients) {
      if (!c) continue;
      c.budget = Math.min(c.budget + 1, BURST);
      let todo = c.len > 3 ? 2 : 1; // recupera piano se la coda si allunga
      while (todo-- > 0 && c.len > 0 && c.budget >= 1) {
        sim.buttons[c.id] = c.buttons[c.head]!;
        sim.yaw[c.id] = c.yaws[c.head]!;
        c.ack = c.seqs[c.head]!;
        c.head = (c.head + 1) % QUEUE;
        c.len--;
        c.budget--;
        sim.step(c.id);
      }
      if (tick % TICK_HZ === 0) c.msgs = 0;
    }
    tick++;
    if (tick % SNAP_EVERY === 0) snapshot();
    tickMs[tick % tickMs.length] = performance.now() - t0;
  }

  let next = performance.now();
  let timer: NodeJS.Timeout;
  const loop = () => {
    for (let n = 0; performance.now() >= next && n < 5; n++) { step(); next += STEP_MS; }
    if (performance.now() - next > 250) next = performance.now(); // PC sospeso: non rincorrere
    timer = setTimeout(loop, Math.max(0, next - performance.now()));
  };

  function stats() {
    const s = tickMs.slice(0, Math.min(tick, tickMs.length)).sort();
    const q = (p: number) => Number((s[Math.floor((s.length - 1) * p)] ?? 0).toFixed(3));
    return {
      tick,
      tickMs: { p50: q(0.5), p99: q(0.99), max: q(1) },
      giocatori: clients.filter((c) => c !== null).map((c) => ({
        id: c.id, trasporto: c.dc ? 'WebRTC' : 'WebSocket', ack: c.ack, coda: c.len,
        x: sim.px[c.id], z: sim.pz[c.id],
      })),
    };
  }

  await new Promise<void>((ok, ko) => { http.once('error', ko); http.listen(port, '0.0.0.0', ok); });
  loop();

  return {
    stats,
    close(): void {
      clearTimeout(timer);
      for (const c of clients) if (c) { closeRtc(c); c.ws.terminate(); }
      wss.close();
      http.close();
    },
  };
}
