// Server autoritativo: esegue lo stesso WASM del client e non si fida di ciò che riceve.
import { randomBytes, randomInt } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createServer, type IncomingMessage } from 'node:http';
import { readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import ndc, { type DataChannel, type PeerConnection } from 'node-datachannel';
import { M, MAX_PLAYERS, P, PHASE, PLAYER_WORDS, Sim, STATS, TAU, TICK_HZ } from '../sim/sim.ts';
import { Bot } from '../sim/bot.ts';
import { gruppi } from '../sim/valori.ts';
import { CMD_BYTES, INPUT_HEAD, KICKED, MOVED, MSG, SNAP_MAX, writeEvents, writeSnap, type ClientJson, type RosterEntry, type ServerJson } from '../proto/proto.ts';
import { loadConfig, ROOT } from './config.ts';

const STEP_MS = 1000 / TICK_HZ;
const SNAP_EVERY = 2;
/** Oltre due secondi di comandi: quanti ne arrivano insieme se il server resta fermo. Perderne uno sposta chi gioca. */
const QUEUE = 128;
/** Comandi concessi in più del tempo trascorso, per i ritardi di rete: chi ne manda troppi non va più veloce. */
const BURST = 12;
const MAX_MSG_PER_S = 400;
/** Chi perde la rete ritrova posto e stato entro questo tempo. */
const SEAT_MS = 60_000;
/** Senza segni di vita per tanto così, il collegamento è perso anche se nessuno l'ha chiuso. */
const SILENCE_MS = 6000;

/** Posto tenuto a chi ha perso la rete, con il suo stato di quel momento. */
interface Seat { chiave: string; nome: string; ruolo: string; skin: string; until: number; partita: number; bytes: Uint8Array; stats: Uint32Array }

interface Client {
  id: number;
  chiave: string;
  /** Ultimo segno di vita. */
  heard: number;
  nome: string;
  ruolo: string;
  skin: string;
  ws: WebSocket;
  pc: PeerConnection | null;
  dc: DataChannel | null;
  seqs: Uint32Array;
  buttons: Uint16Array;
  yaws: Uint16Array;
  pitches: Int16Array;
  views: Uint32Array;
  head: number;
  len: number;
  /** Ha dato il codice degli amministratori in questo collegamento. */
  admin: boolean;
  lastQueued: number;
  ack: number;
  budget: number;
  msgs: number;
  out: Uint8Array;
  outView: DataView;
}

/** Senza lettere e cifre che si confondono a voce o a mano. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** `bot` e `prova` servono solo alle misure: giocatori automatici, ondata fissa, due armi, nessun danno; `aperta`: tutta la sede, con tre zone accese. */
export interface ServerOptions { port: number; udpPort: number; bot?: number; prova?: { ondata: number; aperta?: boolean; arma?: string }; posto?: number }

export async function startServer({ port, udpPort, bot = 0, prova, posto = SEAT_MS }: ServerOptions) {
  const cfg = loadConfig();
  const { squadra, skin: skinList } = cfg;
  const ruoli = new Set(squadra.map((r) => r.id));
  const skinIds = new Set(skinList.map((s) => s.id));
  const wasm = readFileSync(path(ROOT, 'dist', 'sim.wasm'));
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  sim.match[M.god] = prova ? 1 : 0;

  const files = new Map<string, [string, Buffer]>([
    ['/', ['text/html; charset=utf-8', readFileSync(path(ROOT, 'dist', 'index.html'))]],
    ['/client.js', ['text/javascript; charset=utf-8', readFileSync(path(ROOT, 'dist', 'client.js'))]],
    ['/sim.wasm', ['application/wasm', wasm]],
    ['/config.json', ['application/json', Buffer.from(JSON.stringify(cfg))]],
  ]);
  // Il resto si comprime una volta sola, all'avvio.
  const packed = new Set(['/client.js', '/sim.wasm', '/armi.bin', '/suoni.bin', '/brinati.bin', '/skin.bin', '/stanze.bin']);
  for (const f of ['superfici', 'effetti', 'brinati', 'skin', 'stanze-0', 'stanze-1', 'oggetti', 'ritagli', 'menu-testata', 'menu-brina', 'menu-fine']) files.set(`/${f}.webp`, ['image/webp', readFileSync(path(ROOT, 'dist', `${f}.webp`))]);
  for (const f of ['armi.bin', 'suoni.bin', 'brinati.bin', 'skin.bin', 'stanze.bin']) files.set(`/${f}`, ['application/octet-stream', readFileSync(path(ROOT, 'dist', f))]);
  for (const f of packed) files.get(f)![1] = gzipSync(files.get(f)![1], { level: 6 });

  // Il codice degli amministratori nasce qui e si legge solo nel terminale di chi ospita.
  const codice = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  const knobs = gruppi(cfg).flatMap((g) => g.valori), initial = new Map(knobs.map((k) => [k.id, sim.tune(k.id)]));
  const valori = (): ServerJson => ({ t: 'valori', valori: Object.fromEntries(knobs.map((k) => [k.id, sim.tune(k.id)])) });

  const clients: (Client | null)[] = Array(MAX_PLAYERS).fill(null);
  const bots: (Bot | null)[] = Array(MAX_PLAYERS).fill(null);
  const seats: (Seat | null)[] = Array(MAX_PLAYERS).fill(null);
  let partita = 0;
  const present = (i: number) => clients[i] !== null || bots[i] !== null;
  // Simulazione e invio misurati a parte: servono a capire da dove viene un tick lento.
  const simMs = new Float32Array(1200), botMs = new Float32Array(1200), netMs = new Float32Array(1200), tickMs = new Float32Array(1200);
  let tick = 0;
  let announced = false;
  /** Gli ultimi passi oltre 8 ms: ora, simulazione, invio. */
  const slow: number[][] = [];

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
      ...(packed.has(url) ? { 'content-encoding': 'gzip' } : {}),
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
    const giocatori: RosterEntry[] = [];
    for (let id = 0; id < MAX_PLAYERS; id++) {
      const c = clients[id];
      if (c) giocatori.push({ id, nome: c.nome, ruolo: c.ruolo, skin: c.skin });
      else if (seats[id]) giocatori.push({ id, nome: seats[id]!.nome, ruolo: seats[id]!.ruolo, skin: seats[id]!.skin, via: true });
      else if (bots[id]) giocatori.push({ id, nome: `Bot ${id}`, ruolo: squadra[id % squadra.length]!.id, skin: skinList[id % skinList.length]!.id });
    }
    for (const c of clients) if (c) sendJson(c.ws, { t: 'squadra', giocatori });
  };

  function onBinary(c: Client, b: Buffer): void {
    c.heard = performance.now();
    if (++c.msgs > MAX_MSG_PER_S || b.length < INPUT_HEAD) return;
    const type = b[0];
    if (type === MSG.PING && b.length === 9) {
      const pong = Buffer.from(b);
      pong[0] = MSG.PONG;
      sendFast(c, pong);
    } else if (type === MSG.INPUT) {
      const last = b.readUInt32LE(1);
      const n = b[5]!;
      if (n === 0 || n > 8 || b.length !== INPUT_HEAD + n * CMD_BYTES || last < n) return;
      for (let k = 0; k < n; k++) {
        const seq = last - n + 1 + k;
        if (seq <= c.lastQueued) continue;
        c.lastQueued = seq;
        if (c.len === QUEUE) { c.head = (c.head + 1) % QUEUE; c.len--; }
        const at = (c.head + c.len++) % QUEUE, o = INPUT_HEAD + k * CMD_BYTES;
        c.seqs[at] = seq;
        c.buttons[at] = b.readUInt16LE(o) & 0x1fff;
        c.yaws[at] = b.readUInt16LE(o + 2);
        c.pitches[at] = b.readInt16LE(o + 4);
        c.views[at] = b.readUInt32LE(o + 6);
      }
    }
  }

  function sendFast(c: Client, b: Uint8Array): void {
    try {
      if (c.dc?.isOpen()) {
        if (c.dc.bufferedAmount() < 32_768) c.dc.sendMessageBinary(b); // copiato subito
        return;
      }
    } catch { c.dc = null; }
    if (c.ws.readyState === c.ws.OPEN && c.ws.bufferedAmount < 65_536) c.ws.send(Buffer.from(b));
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

  /** Il collegamento è caduto: in partita non c'è più, ma il posto resta suo. */
  function drop(c: Client, code?: number): void {
    if (clients[c.id] !== c) return;
    closeRtc(c);
    if (code) c.ws.close(code); else c.ws.terminate();
    clients[c.id] = null;
    const phase = sim.match[M.phase];
    if (phase === PHASE.PAUSE || phase === PHASE.WAVE) {
      seats[c.id] = {
        chiave: c.chiave, nome: c.nome, ruolo: c.ruolo, skin: c.skin, until: performance.now() + posto, partita,
        bytes: sim.playerBytes[c.id]!.slice(), stats: sim.stats.slice(c.id * STATS.length, (c.id + 1) * STATS.length),
      };
      sim.x.away(c.id);
    } else vacate(c.id);
    roster();
  }

  /** Cacciato: niente posto tenuto da parte, deve entrare di nuovo come chiunque altro. */
  function kick(c: Client): void {
    closeRtc(c);
    c.ws.close(KICKED);
    clients[c.id] = null;
    vacate(c.id);
    roster();
  }

  /** Cambia i valori di gioco per tutti. Nomi sconosciuti e cose che non sono numeri si ignorano, il resto sta nei limiti. */
  function tune(wanted: Record<string, unknown> | null): void {
    for (const k of knobs) {
      const v = wanted === null ? initial.get(k.id)! : Object.hasOwn(wanted, k.id) ? wanted[k.id] : undefined;
      if (typeof v === 'number' && Number.isFinite(v)) sim.tune(k.id, Math.max(k.min, Math.min(k.max, k.passo >= 1 ? Math.round(v) : v)));
    }
    for (const c of clients) if (c) sendJson(c.ws, valori());
  }

  /** Il posto torna libero. Se non resta nessuno, nemmeno in attesa, la partita finisce qui. */
  function vacate(id: number): void {
    seats[id] = null;
    if (clients.some(Boolean) || seats.some(Boolean)) { sim.x.away(id); return; }
    for (let i = 0; i < MAX_PLAYERS; i++) { bots[i] = null; sim.x.leave(i); }
  }

  /** Rimette al suo posto chi rientra. Se intanto è cominciata un'altra partita, vi entra da capo. */
  function restore(id: number, seat: Seat): void {
    seats[id] = null;
    if (seat.partita !== partita) { sim.x.join(id); return; }
    sim.playerBytes[id]!.set(seat.bytes);
    sim.stats.set(seat.stats, id * STATS.length);
    sim.x.back(id);
  }

  wss.on('connection', (ws) => {
    let me: Client | null = null;
    const hello = setTimeout(() => { if (!me) ws.close(); }, 10_000);
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => { if (me) me.heard = performance.now(); });
    ws.on('message', (data, isBinary) => {
      if (me && clients[me.id] !== me) return; // posto già passato ad altri
      const buf = data as Buffer;
      if (isBinary) { if (me) onBinary(me, buf); return; }
      if (me && ++me.msgs > MAX_MSG_PER_S) return;
      let m: ClientJson;
      try { m = JSON.parse(buf.toString()); } catch { return; }
      if (m === null || typeof m !== 'object') return;

      if (m.t === 'ciao' && !me) {
        const mia = typeof m.chiave === 'string' && m.chiave.length === 32 ? m.chiave : '';
        // Il vecchio collegamento può sembrare ancora vivo: chi ha la chiave lo sostituisce.
        const old = mia ? clients.find((c) => c?.chiave === mia) : null;
        if (old) drop(old, MOVED);
        const mine = mia ? seats.findIndex((s) => s?.chiave === mia) : -1, seat = mine >= 0 ? seats[mine]! : null;
        const id = seat ? mine : clients.findIndex((_, i) => !present(i) && !seats[i]);
        if (id < 0) { sendJson(ws, { t: 'pieno' }); ws.close(); return; }
        const nome = seat?.nome ?? (String(m.nome ?? '').replace(/\p{C}/gu, '').trim().slice(0, 16) || `Collega ${id + 1}`);
        const ruolo = seat?.ruolo ?? (ruoli.has(m.ruolo) ? m.ruolo : squadra[id % squadra.length]!.id);
        const skin = seat?.skin ?? (m.skin && skinIds.has(m.skin) ? m.skin : 'sandro');
        const out = new Uint8Array(SNAP_MAX);
        me = clients[id] = {
          id, nome, ruolo, skin, ws, pc: null, dc: null, chiave: seat?.chiave ?? randomBytes(16).toString('hex'), heard: performance.now(),
          seqs: new Uint32Array(QUEUE), buttons: new Uint16Array(QUEUE), yaws: new Uint16Array(QUEUE), pitches: new Int16Array(QUEUE), views: new Uint32Array(QUEUE),
          head: 0, len: 0, admin: false, lastQueued: 0, ack: 0, budget: BURST, msgs: 0, out, outView: new DataView(out.buffer),
        };
        if (seat) restore(id, seat);
        const yaw = seat ? (sim.playersU[id * PLAYER_WORDS + P.yaw]! / 65536) * TAU : undefined;
        sendJson(ws, valori()); // prima di tutto: la predizione parte già con quelli giusti
        sendJson(ws, { t: 'benvenuto', id, chiave: me.chiave, yaw });
        if (!seat) enter(id);
        roster();
        if (sim.match[M.phase] === PHASE.OVER) finish(me);
        if (m.rtc === true) {
          try { openRtc(me); } catch (e) { console.error('WebRTC non disponibile:', (e as Error).message); closeRtc(me); }
        }
      } else if (me?.pc && m.t === 'sdp' && m.tipo === 'answer' && typeof m.sdp === 'string') {
        try { me.pc.setRemoteDescription(m.sdp, 'answer'); } catch { closeRtc(me); }
      } else if (me?.pc && m.t === 'ice' && typeof m.c === 'string' && typeof m.mid === 'string') {
        try { me.pc.addRemoteCandidate(m.c, m.mid); } catch { /* candidato inutilizzabile: ne arrivano altri */ }
      } else if (me && m.t === 'rigioca' && sim.match[M.phase] === PHASE.OVER) {
        begin();
      } else if (me && m.t === 'senza-rtc') {
        closeRtc(me);
      } else if (me && m.t === 'admin') {
        me.admin = String(m.codice).toUpperCase().replace(/[^A-Z0-9]/g, '') === codice;
        sendJson(ws, { t: 'admin', ok: me.admin });
      } else if (me?.admin && m.t === 'riavvia') {
        begin(true);
      } else if (me?.admin && m.t === 'caccia') {
        const c = clients.find((k) => k?.id === m.id);
        if (c && c !== me) kick(c);
      } else if (me?.admin && m.t === 'valori' && (m.valori === null || typeof m.valori === 'object')) {
        tune(m.valori);
      }
    });
    ws.on('close', () => {
      clearTimeout(hello);
      if (me) drop(me);
    });
  });

  function begin(riavvio = false): void {
    announced = false;
    partita++;
    sim.x.start_match((Math.random() * 0xffffffff) >>> 0);
    if (prova) {
      if (prova.aperta) sim.x.open_zones((1 << cfg.mappa.zone.length) - 1, 0b1000101);
      sim.x.jump_to_wave(prova.ondata);
      const id = prova.arma ? cfg.armi.findIndex((a) => a.id === prova.arma) + 1 : 2, { caricatore, riserva } = cfg.armi[id - 1]!;
      for (let i = 0; i < MAX_PLAYERS; i++) sim.playersU.set([id, sim.playersU[i * PLAYER_WORDS + P.mag]!, caricatore, sim.playersU[i * PLAYER_WORDS + P.reserve]!, riserva], i * PLAYER_WORDS + P.weapon + 1);
    }
    for (const c of clients) if (c) sendJson(c.ws, { t: 'via', riavvio });
  }

  /** Il primo che entra fa partire la partita; gli altri si aggiungono. */
  function enter(id: number): void {
    sim.x.join(id);
    if (sim.match[M.phase] !== PHASE.IDLE) return;
    for (let i = 0, n = bot; i < MAX_PLAYERS && n > 0; i++) if (!present(i) && !seats[i]) { bots[i] = new Bot(sim, i); sim.x.join(i); n--; }
    begin();
  }

  /** Riepilogo per tutti, o solo per chi arriva a partita già finita. */
  function finish(only?: Client): void {
    announced = true;
    const righe = clients.filter((c) => c !== null).map(({ id, nome }) => {
      const s = (k: (typeof STATS)[number]) => sim.stats[id * STATS.length + STATS.indexOf(k)]!;
      return {
        id, nome, uccisioni: s('uccisioni'), teste: s('teste'), colpi: s('colpi'), centri: s('centri'), pannelli: s('pannelli'),
        rialzi: s('rialzi'), spesi: s('spesi'),
      };
    });
    for (const c of only ? [only] : clients) if (c) sendJson(c.ws, { t: 'fine', ondata: sim.match[M.wave]!, righe });
  }

  function watch(now: number): void {
    for (const c of clients) if (c) { if (now - c.heard > SILENCE_MS) drop(c); else if (c.ws.readyState === c.ws.OPEN) c.ws.ping(); }
    let freed = false;
    for (let i = 0; i < MAX_PLAYERS; i++) if (seats[i] && now > seats[i]!.until) { vacate(i); freed = true; }
    if (freed) roster();
  }

  function step(): void {
    const t0 = performance.now();
    if (tick % TICK_HZ === 0) watch(t0);
    // Nessuno collegato ma qualcuno può rientrare: la partita lo aspetta.
    if (seats.some(Boolean) && !clients.some(Boolean)) { tick++; return; }
    for (const c of clients) {
      if (!c) continue;
      // Un comando per tick, anche se il tick è vuoto: quelli in ritardo restano dovuti, o la coda non si smaltirebbe più.
      c.budget = Math.min(c.budget + 1, QUEUE);
      let todo = c.len > 3 ? 2 : 1; // recupera piano se la coda si allunga
      while (todo-- > 0 && c.len > 0 && c.budget >= 1) {
        sim.command(c.id, c.buttons[c.head]!, c.yaws[c.head]!, c.pitches[c.head]!, c.views[c.head]!);
        c.ack = c.seqs[c.head]!;
        c.head = (c.head + 1) % QUEUE;
        c.len--;
        c.budget--;
        sim.x.step_player(c.id);
      }
      if (tick % TICK_HZ === 0) c.msgs = 0;
    }
    const b0 = performance.now();
    for (let i = 0; i < MAX_PLAYERS; i++) if (bots[i]) { bots[i]!.think(); bots[i]!.finish(); }
    const spentByBots = performance.now() - b0;
    for (let i = 0; i < MAX_PLAYERS; i++) if (bots[i]) sim.x.step_player(i);
    sim.x.tick();
    if (prova && sim.match[M.phase] === PHASE.PAUSE) sim.x.jump_to_wave(prova.ondata);
    tick++;
    const t1 = performance.now();

    if (!announced && sim.match[M.phase] === PHASE.OVER) finish();
    const events = writeEvents(sim);
    sim.eventN[0] = 0;
    if (events) for (const c of clients) if (c && c.ws.readyState === c.ws.OPEN) c.ws.send(events);
    if (sim.match[M.tick]! % SNAP_EVERY === 0) {
      for (const c of clients) if (c) sendFast(c, c.out.subarray(0, writeSnap(c.outView, c.out, sim, c.id, c.ack, present)));
    }
    const t2 = performance.now(), at = tick % tickMs.length;
    botMs[at] = spentByBots;
    simMs[at] = t1 - t0 - spentByBots;
    netMs[at] = t2 - t1;
    if (t2 - t0 > 8 && slow.push([Math.round(performance.timeOrigin + t2), +(t1 - t0).toFixed(1), +(t2 - t1).toFixed(1)]) > 32) slow.shift();
    tickMs[at] = t2 - t0 - spentByBots; // i bot esistono solo nelle prove
  }

  let next = performance.now();
  let timer: NodeJS.Timeout;
  const loop = () => {
    for (let n = 0; performance.now() >= next && n < 5; n++) { step(); next += STEP_MS; }
    const behind = performance.now() - next;
    if (behind > 250) { // PC sospeso: non si rincorre, ma chi giocava ha continuato e i suoi comandi valgono
      for (const c of clients) if (c) c.budget = Math.min(c.budget + Math.round(behind / STEP_MS), QUEUE);
      next = performance.now();
    }
    timer = setTimeout(loop, Math.max(0, next - performance.now()));
  };

  function stats() {
    const spread = (v: Float32Array) => {
      const s = v.slice(0, Math.min(tick, v.length)).sort();
      const q = (p: number) => Number((s[Math.floor((s.length - 1) * p)] ?? 0).toFixed(3));
      return { p50: q(0.5), p99: q(0.99), max: q(1) };
    };
    return {
      tick,
      tickMs: spread(tickMs), simMs: spread(simMs), botMs: spread(botMs), invioMs: spread(netMs), lenti: slow,
      ondata: sim.match[M.wave]!, vivi: sim.match[M.alive]!, fase: sim.match[M.phase]!, attesi: seats.filter(Boolean).length,
      giocatori: clients.filter((c) => c !== null).map((c) => ({
        id: c.id, trasporto: c.dc ? 'WebRTC' : 'WebSocket', ack: c.ack, coda: c.len,
        x: sim.players[c.id * PLAYER_WORDS + P.x]!, z: sim.players[c.id * PLAYER_WORDS + P.z]!,
      })),
    };
  }

  await new Promise<void>((ok, ko) => { http.once('error', ko); http.listen(port, '0.0.0.0', ok); });
  loop();

  return {
    stats,
    codice,
    /** Solo per le prove: lo stato vero della partita. */
    sim,
    close(): void {
      clearTimeout(timer);
      for (const c of clients) if (c) { closeRtc(c); c.ws.terminate(); }
      wss.close();
      http.close();
    },
  };
}
