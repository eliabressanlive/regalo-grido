// Server autoritativo: esegue lo stesso WASM del client e non si fida di ciò che riceve.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createServer, type IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import ndc, { type DataChannel, type PeerConnection } from 'node-datachannel';
import { EV, EVENT_WORDS, GRENADE_WORDS, M, MAX_GRENADES, MAX_PLAYERS, P, PHASE, PLAYER_WORDS, Sim, STATS, TAU, TEAM_COLORS, TEAM_MAX, TICK_HZ, TORCH } from '../sim/sim.ts';
import { Bot } from '../sim/bot.ts';
import { gruppi } from '../sim/valori.ts';
import { asMode, CHEAT, CMD_BYTES, EXPIRED, INPUT_HEAD, isDmMode, KICKED, MATE, MODE_ID, MOVED, MSG, roomCapacity, SNAP_MAX, writeEvents, writeSnap, type ClientJson, type GameMode, type KillcamClip, type KillcamEvent, type KillcamFrame, type RoomInfo, type RosterEntry, type ServerJson } from '../proto/proto.ts';
import { loadConfig, ROOT } from './config.ts';
import { Controllo, Visibili } from './controllo.ts';

const STEP_MS = 1000 / TICK_HZ;
const SNAP_EVERY = 2;
/** Oltre due secondi di comandi: quanti ne arrivano insieme se il server resta fermo. Perderne uno sposta chi gioca. */
const QUEUE = 128;
/** Comandi concessi in più del tempo trascorso, per i ritardi di rete: chi ne manda troppi non va più veloce. */
const BURST = 12;
/** Tra avversari se ne recuperano al massimo mezzo secondo: di più, e staccare la rete apposta farebbe riapparire altrove. */
const CATCH_UP = 30;
const MAX_MSG_PER_S = 400;
/** Chi perde la rete ritrova posto e stato entro questo tempo. */
const SEAT_MS = 60_000;
/** Senza segni di vita per tanto così, il collegamento è perso anche se nessuno l'ha chiuso. */
const SILENCE_MS = 6000;
/** Limite di sicurezza sulle stanze contemporanee per proteggere la memoria di chi ospita. */
const MAX_ROOMS = 12;
/** Stanze aperte insieme dallo stesso indirizzo: una persona sola non deve occuparle tutte. */
const ROOMS_PER_ADDRESS = 3;
/** Una stanza in attesa o a partita finita si chiude se per tanto così non entra, non esce e non cambia nessuno. */
const STALE_MS = 10 * 60_000;
/** Chi viene allontanato dal controllo automatico non rientra nella stessa stanza per tanto così. */
const BAN_MS = 10 * 60_000;

/** Posto tenuto a chi ha perso la rete, con il suo stato di quel momento. */
interface Seat { chiave: string; nome: string; ruolo: string; skin: string; squadra: 0 | 1; until: number; partita: number; bytes: Uint8Array; stats: Uint32Array }

interface Client {
  id: number;
  /** Indirizzo da cui è collegato. */
  da: string;
  controllo: Controllo;
  chiave: string;
  /** Ordine di ingresso nella stanza: serve a passare il ruolo di host al giocatore successivo. */
  joinedAt: number;
  /** Ultimo segno di vita. */
  heard: number;
  nome: string;
  ruolo: string;
  skin: string;
  squadra: 0 | 1;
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

/** Testo scritto da chi gioca. Dalla rete può arrivare qualunque cosa: se non è una stringa, è vuoto. */
const testo = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\p{C}/gu, '').trim().slice(0, max) : '');

/**
 * Da dove arriva un collegamento. Con un proxy sullo stesso PC arriverebbero tutti da 127.0.0.1: lì vale l'ultimo indirizzo
 * dell'elenco, quello scritto dal proxy. Gli altri li può inventare chi gioca. In IPv6 una casa ha un blocco /64 intero: conta quello.
 * Su Fly.io il proxy non è sullo stesso PC e l'ultimo dell'elenco è l'app stessa: lì vale `Fly-Client-IP`, che scrive lui.
 */
export function indirizzo(req: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string | undefined } }, fly = !!process.env.FLY_APP_NAME): string {
  const plain = (a: string) => a.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  const direct = plain(req.socket.remoteAddress ?? '');
  const given = fly ? plain(String(req.headers['fly-client-ip'] ?? '')) : direct === '::1' || direct.startsWith('127.') ? plain(String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!) : '';
  const ip = isIP(given) ? given : direct;
  if (isIP(ip) !== 6) return ip;
  const [head, tail] = ip.split('::').map((h) => h.split(':').filter(Boolean)) as [string[], string[]?];
  const all = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return all.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}

/** `bot` e `prova` servono solo alle misure: giocatori automatici, ondata fissa, due armi, nessun danno; `aperta`: tutta la sede, con tre zone accese. */
export interface ServerOptions { port: number; udpPort: number; bot?: number; prova?: { ondata: number; aperta?: boolean; arma?: string }; posto?: number; modo?: GameMode; ferma?: number; perIndirizzo?: number | undefined;
  /** Indirizzo su cui ascoltare in UDP, se non va bene uno qualunque. */
  udpAscolto?: string | undefined;
  /** IPv4 pubblico, se il server ne conosce solo uno interno (cloud, NAT). La porta UDP dev'essere la stessa fuori e dentro. */
  udpPubblico?: string | undefined }

export async function startServer({ port, udpPort, bot = 0, prova, posto = SEAT_MS, modo, ferma = STALE_MS, perIndirizzo = ROOMS_PER_ADDRESS, udpAscolto, udpPubblico }: ServerOptions) {
  const cfg = loadConfig();
  const { squadra, skin: skinList } = cfg;
  const ruoli = new Set(squadra.map((r) => r.id));
  const skinIds = new Set(skinList.map((s) => s.id));
  const wasm = readFileSync(path(ROOT, 'dist', 'sim.wasm'));

  const files = new Map<string, [string, Buffer]>([
    ['/', ['text/html; charset=utf-8', readFileSync(path(ROOT, 'dist', 'index.html'))]],
    // Con PROVE il gioco ha i comandi delle prove automatiche: mira da sola, rete finta. Mai per giocare.
    ['/client.js', ['text/javascript; charset=utf-8', readFileSync(path(ROOT, 'dist', process.env.PROVE ? 'client-prove.js' : 'client.js'))]],
    ['/sim.wasm', ['application/wasm', wasm]],
    ['/config.json', ['application/json', Buffer.from(JSON.stringify(cfg))]],
  ]);
  // Il resto si comprime una volta sola, all'avvio.
  const packed = new Set(['/client.js', '/sim.wasm', '/armi.bin', '/suoni.bin', '/brinati.bin', '/skin.bin', '/stanze.bin']);
  for (const f of ['superfici', 'effetti', 'brinati', 'skin', 'stanze-0', 'stanze-1', 'oggetti', 'ritagli', 'menu-testata', 'menu-brina', 'menu-fine']) files.set(`/${f}.webp`, ['image/webp', readFileSync(path(ROOT, 'dist', `${f}.webp`))]);
  for (const f of ['armi.bin', 'suoni.bin', 'brinati.bin', 'skin.bin', 'stanze.bin']) files.set(`/${f}`, ['application/octet-stream', readFileSync(path(ROOT, 'dist', f))]);
  for (const f of packed) files.get(f)![1] = gzipSync(files.get(f)![1], { level: 6 });
  // L'impronta del contenuto: chi ha già il file uguale non lo riscarica, dopo un aggiornamento prende subito quello nuovo.
  const etags = new Map([...files].map(([url, [, body]]) => [url, `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`]));

  // Il codice degli amministratori nasce qui e si legge solo nel terminale di chi ospita.
  const codice = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  const isCodice = (v: unknown): boolean => typeof v === 'string' && v.toUpperCase().replace(/[^A-Z0-9]/g, '') === codice;

  const sendJson = (ws: WebSocket, m: ServerJson) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

  let nextRoomId = 0;
  /** Stanze in preparazione: da che indirizzo le hanno chieste. */
  const pending: string[] = [];
  let joinSeq = 0;
  let rtcSeq = 0;

  interface Room {
    id: string;
    /** Indirizzo di chi l'ha aperta. */
    da: string;
    nome: string;
    modo: GameMode;
    maxPlayers: number;
    sim: Sim;
    clients: (Client | null)[];
    bots: (Bot | null)[];
    seats: (Seat | null)[];
    hostId: number;
    partita: number;
    /** Indirizzi allontanati dal controllo, e fino a quando. */
    banned: Map<string, number>;
    announced: boolean;
    autoStart: boolean;
    keepEmpty: boolean;
    present: (i: number) => boolean;
    teamCount: (t: 0 | 1) => number;
    pickTeam: (wanted?: number) => 0 | 1 | -1;
    info: () => RoomInfo;
    valori: () => ServerJson;
    pickHost: () => void;
    roster: () => void;
    begin: (riavvio?: boolean, motivo?: 'squadre') => void;
    enter: (id: number) => void;
    drop: (c: Client, code?: number) => void;
    leave: (c: Client) => void;
    kick: (c: Client, code?: number) => void;
    vacate: (id: number, keepRoom?: boolean) => void;
    restore: (id: number, seat: Seat) => void;
    tune: (wanted: Record<string, unknown> | null) => void;
    finish: (only?: Client) => void;
    watch: (now: number) => void;
    step: () => { botMs: number; simMs: number; netMs: number };
  }

  const rooms = new Map<string, Room>();

  function sendFast(c: Client, b: Uint8Array): void {
    try {
      if (c.dc?.isOpen()) {
        if (c.dc.bufferedAmount() < 32_768) c.dc.sendMessageBinary(b); // copiato subito
        return;
      }
    } catch { c.dc = null; }
    if (c.ws.readyState === c.ws.OPEN && c.ws.bufferedAmount < 65_536) c.ws.send(Buffer.from(b));
  }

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
        c.buttons[at] = b.readUInt16LE(o) & 0x3fff;
        c.yaws[at] = b.readUInt16LE(o + 2);
        c.pitches[at] = b.readInt16LE(o + 4);
        c.views[at] = b.readUInt32LE(o + 6);
      }
    }
  }

  /** Dietro un NAT l'indirizzo che il server vede di sé non è raggiungibile: a chi gioca si dà quello pubblico. */
  const raggiungibile = (s: string) => (udpPubblico ? s.replace(/(candidate:(?:\S+ ){4})\S+/g, `$1${udpPubblico}`) : s);

  function openRtc(room: Room, c: Client): void {
    // Una sola porta UDP per tutti: nel firewall si apre quella e basta.
    const pc = new ndc.PeerConnection(`r${room.id}-g${c.id}-${++rtcSeq}`, {
      iceServers: [], enableIceUdpMux: true, portRangeBegin: udpPort, portRangeEnd: udpPort,
      ...(udpAscolto ? { bindAddress: udpAscolto } : {}),
    });
    c.pc = pc;
    pc.onLocalDescription((sdp, tipo) => sendJson(c.ws, { t: 'sdp', sdp: raggiungibile(sdp), tipo }));
    pc.onLocalCandidate((cand, mid) => sendJson(c.ws, { t: 'ice', c: raggiungibile(cand), mid }));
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

  async function createRoom(nome: string, opts: { modo?: GameMode; autoStart?: boolean; keepEmpty?: boolean; id?: string; da?: string; roomBot?: number; roomProva?: ServerOptions['prova'] } = {}): Promise<Room> {
    const id = opts.id ?? String(++nextRoomId);
    const modo = opts.modo ?? 'brinati';
    const maxPlayers = roomCapacity(modo);
    const dmLike = isDmMode(modo);
    const durata = modo === 'gun_game' ? 'gioco.deathmatch.durataArmi' : 'gioco.deathmatch.durata';
    // Ogni stanza ha la sua copia di gioco e armi così la console amministratore resta isolata alla stanza.
    const roomCfg = { ...cfg, gioco: structuredClone(cfg.gioco), armi: structuredClone(cfg.armi) };
    const sim = await Sim.load(wasm, roomCfg);
    sim.match[M.authority] = 1;
    sim.match[M.god] = opts.roomProva ? 1 : 0;
    sim.x.set_mode(MODE_ID[modo]);

    const knobs = [...new Map(gruppi(roomCfg).flatMap((g) => g.valori).map((k) => [k.id, k])).values()];
    const initial = new Map(knobs.map((k) => [k.id, sim.tune(k.id)]));
    const clients: (Client | null)[] = Array(MAX_PLAYERS).fill(null);
    const bots: (Bot | null)[] = Array(MAX_PLAYERS).fill(null);
    const seats: (Seat | null)[] = Array(MAX_PLAYERS).fill(null);
    const roomBot = opts.roomBot ?? 0;
    const roomProva = opts.roomProva;
    const autoStart = opts.autoStart ?? false;
    const keepEmpty = opts.keepEmpty ?? false;
    /** In Deathmatch a squadre: true appena la partita ha avuto almeno un giocatore per squadra. */
    let tdmHadBoth = false;
    const visibili = new Visibili(sim);
    /** L'ultima volta che si è giocato, o che qualcuno è entrato, uscito o cambiato. */
    let lastUse = performance.now();

    const present = (i: number) => clients[i] !== null || bots[i] !== null;
    const teamOf = (i: number): 0 | 1 => clients[i]?.squadra ?? seats[i]?.squadra ?? ((i & 1) as 0 | 1);
    const teamCount = (t: 0 | 1): number => {
      let n = 0;
      for (let i = 0; i < maxPlayers; i++) if ((clients[i] || seats[i] || bots[i]) && teamOf(i) === t) n++;
      return n;
    };
    const pickTeam = (wanted?: number): 0 | 1 | -1 => {
      if (modo !== 'team_deathmatch') return 0;
      const c0 = teamCount(0), c1 = teamCount(1);
      if ((wanted === 0 || wanted === 1) && (wanted === 0 ? c0 : c1) < TEAM_MAX) return wanted;
      if (c0 <= c1 && c0 < TEAM_MAX) return 0;
      if (c1 < TEAM_MAX) return 1;
      return -1;
    };

    // Registrazione circolare degli ultimi ~4,5 s per il filmato dell'ultima uccisione (Deathmatch / Deathmatch a squadre).
    const KC_KEEP = 270;
    const KC_PRE = 192;
    const KC_POST = 48;
    const KC_EVENTS = new Set<number>([EV.SHOT, EV.HIT, EV.HURT, EV.DEAD, EV.BOOM, EV.THROW, EV.BOUNCE, EV.MELEE, EV.TRAP]);
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const roleColor = (ruolo: string) => squadra.find((r) => r.id === ruolo)?.colore ?? '#ffb454';
    const playerColor = (ruolo: string, team: 0 | 1) => (modo === 'team_deathmatch' ? TEAM_COLORS[team]! : roleColor(ruolo));
    let kcFrames: KillcamFrame[] = [];
    let kcEvents: KillcamEvent[] = [];
    let kcLast: KillcamClip | null = null;
    interface PendingKill {
      killer: number;
      victim: number;
      source: number;
      head: boolean;
      killTick: number;
      endTick: number;
      killerName: string;
      victimName: string;
      killerSkin: string;
      killerColor: string;
      cast: { id: number; nome: string; skin: string; colore: string }[];
    }
    let kcPending: PendingKill | null = null;
    const resetKillcam = () => { kcFrames = []; kcEvents = []; kcPending = null; kcLast = null; };
    const snapshotCast = () => {
      const out: { id: number; nome: string; skin: string; colore: string }[] = [];
      for (let i = 0; i < maxPlayers; i++) {
        const c = clients[i];
        if (c) out.push({ id: i, nome: c.nome, skin: c.skin, colore: playerColor(c.ruolo, c.squadra) });
        else if (seats[i]) out.push({ id: i, nome: seats[i]!.nome, skin: seats[i]!.skin, colore: playerColor(seats[i]!.ruolo, seats[i]!.squadra) });
        else if (bots[i]) out.push({ id: i, nome: `Bot ${i}`, skin: skinList[i % skinList.length]!.id, colore: playerColor(squadra[i % squadra.length]!.id, teamOf(i)) });
      }
      return out;
    };
    const freezeKillcam = (upToTick: number) => {
      if (!kcPending) return;
      const startT = Math.max(0, kcPending.killTick - KC_PRE);
      const frames = kcFrames.filter((f) => f.t >= startT && f.t <= upToTick).map((f) => ({ ...f, t: f.t - startT }));
      const events = kcEvents.filter((e) => e.t >= startT && e.t <= upToTick).map((e) => ({ ...e, t: e.t - startT }));
      if (frames.length > 0) {
        kcLast = {
          killer: kcPending.killer,
          victim: kcPending.victim,
          killerName: kcPending.killerName,
          victimName: kcPending.victimName,
          killerSkin: kcPending.killerSkin,
          killerColor: kcPending.killerColor,
          source: kcPending.source,
          head: kcPending.head,
          killT: Math.max(0, kcPending.killTick - startT),
          endT: Math.max(1, upToTick - startT),
          cast: kcPending.cast,
          frames,
          events,
        };
      }
      kcPending = null;
    };
    const captureFrame = (curTick: number) => {
      const p: number[] = [];
      for (let i = 0; i < MAX_PLAYERS; i++) {
        if (!present(i)) continue;
        const b = i * PLAYER_WORDS, f = sim.players, u = sim.playersU, slot = u[b + P.slot]!;
        const life = u[b + P.alive]!;
        const yaw = (u[b + P.yaw]! / 65536) * TAU;
        const pitch = ((u[b + P.pitch]! | 0) / 65536) * TAU;
        const sliding = f[b + P.slideT]! > 0;
        const crouched = sliding || f[b + P.crouch]! > 0.35;
        const flags = (life ? MATE.HERE : 0) | (f[b + P.aim]! > 0.5 ? MATE.AIM : 0) | ((u[b + P.running]! || sliding) ? MATE.RUN : 0) | (f[b + P.reload]! > 0 ? MATE.RELOAD : 0) | (crouched ? MATE.CROUCH : 0);
        p.push(i, r3(f[b + P.x]!), r3(f[b + P.y]!), r3(f[b + P.z]!), r3(yaw), r3(pitch), flags, u[b + P.weapon + slot]! || (modo === 'gun_game' ? TORCH : 1), life);
      }
      const g: number[] = [];
      for (let k = 0; k < MAX_GRENADES; k++) {
        const go = k * GRENADE_WORDS, fuse = sim.grenades[go + 6]!;
        if (fuse <= 0) continue;
        g.push(sim.grenadesU[go + 8]! & 0x7f, sim.grenadesU[go + 10]! & 1, r3(sim.grenades[go]!), r3(sim.grenades[go + 1]!), r3(sim.grenades[go + 2]!), r3(fuse));
      }
      kcFrames.push(g.length > 0 ? { t: curTick, p, g } : { t: curTick, p });
    };

    const room: Room = {
      id,
      da: opts.da ?? '',
      nome,
      modo,
      maxPlayers,
      sim,
      clients,
      bots,
      seats,
      hostId: -1,
      partita: 0,
      banned: new Map(),
      announced: false,
      autoStart,
      keepEmpty,
      present,
      teamCount,
      pickTeam,
      info(): RoomInfo {
        let giocatori = 0;
        for (let i = 0; i < maxPlayers; i++) if (clients[i] || seats[i] || bots[i]) giocatori++;
        const ph = sim.match[M.phase]!;
        return {
          id,
          nome,
          modo,
          giocatori,
          massimo: maxPlayers,
          fase: ph === PHASE.IDLE ? 'attesa' : ph === PHASE.OVER ? 'fine' : 'partita',
          ondata: sim.match[M.wave]!,
          tempo: dmLike && ph !== PHASE.IDLE && ph !== PHASE.OVER ? Math.ceil(sim.matchF[M.timer]!) : 0,
          ...(modo === 'team_deathmatch' ? { squadre: [teamCount(0), teamCount(1)] as [number, number] } : {}),
        };
      },
      valori: () => ({ t: 'valori', valori: Object.fromEntries(knobs.map((k) => [k.id, sim.tune(k.id)])) }),
      pickHost(): void {
        if (room.hostId >= 0 && clients[room.hostId]) return;
        let next: Client | null = null;
        for (const c of clients) if (c && (!next || c.joinedAt < next.joinedAt)) next = c;
        room.hostId = next ? next.id : -1;
      },
      roster(): void {
        lastUse = performance.now();
        const giocatori: RosterEntry[] = [];
        for (let i = 0; i < maxPlayers; i++) {
          const c = clients[i];
          const sq = modo === 'team_deathmatch' ? { squadra: teamOf(i) } : {};
          if (c) giocatori.push({ id: i, nome: c.nome, ruolo: c.ruolo, skin: c.skin, ...sq });
          else if (seats[i]) giocatori.push({ id: i, nome: seats[i]!.nome, ruolo: seats[i]!.ruolo, skin: seats[i]!.skin, via: true, ...sq });
          else if (bots[i]) giocatori.push({ id: i, nome: `Bot ${i}`, ruolo: squadra[i % squadra.length]!.id, skin: skinList[i % skinList.length]!.id, ...sq });
        }
        for (const c of clients) if (c) sendJson(c.ws, { t: 'squadra', giocatori, host: room.hostId });
      },
      begin(riavvio = false, motivo?: 'squadre'): void {
        room.announced = false;
        room.partita++;
        resetKillcam();
        if (roomBot > 0) {
          for (let i = 0, n = roomBot - bots.filter(Boolean).length; i < maxPlayers && n > 0; i++) {
            if (!present(i) && !seats[i]) { bots[i] = new Bot(sim, i); sim.x.set_team(i, (i & 1) as 0 | 1); sim.x.join(i); n--; }
          }
        }
        for (let i = 0; i < maxPlayers; i++) if (clients[i] || bots[i]) sim.x.set_team(i, teamOf(i));
        tdmHadBoth = modo === 'team_deathmatch' && teamCount(0) > 0 && teamCount(1) > 0;
        sim.x.start_match((Math.random() * 0xffffffff) >>> 0);
        if (roomProva && modo === 'brinati') {
          if (roomProva.aperta) sim.x.open_zones((1 << cfg.mappa.zone.length) - 1, 0b1000101);
          sim.x.jump_to_wave(roomProva.ondata);
          const wid = roomProva.arma ? cfg.armi.findIndex((a) => a.id === roomProva.arma) + 1 : 2, { caricatore, riserva } = cfg.armi[wid - 1]!;
          for (let i = 0; i < MAX_PLAYERS; i++) sim.playersU.set([wid, sim.playersU[i * PLAYER_WORDS + P.mag]!, caricatore, sim.playersU[i * PLAYER_WORDS + P.reserve]!, riserva], i * PLAYER_WORDS + P.weapon + 1);
        }
        for (const c of clients) if (c) sendJson(c.ws, { t: 'via', riavvio, ...(motivo ? { motivo } : {}) });
      },
      enter(playerId: number): void {
        sim.x.set_team(playerId, teamOf(playerId));
        sim.x.join(playerId);
        if (autoStart && sim.match[M.phase] === PHASE.IDLE) room.begin();
        else if (modo === 'team_deathmatch' && sim.match[M.phase] === PHASE.WAVE && !tdmHadBoth && teamCount(0) > 0 && teamCount(1) > 0) {
          room.begin(false, 'squadre');
        }
      },
      vacate(playerId: number, keepRoom = false): void {
        seats[playerId] = null;
        if (clients.some(Boolean)) { sim.x.leave(playerId); return; }
        if (seats.some(Boolean)) { sim.x.away(playerId); return; }
        for (let i = 0; i < MAX_PLAYERS; i++) { bots[i] = null; sim.x.leave(i); }
        if (!keepEmpty && !keepRoom) rooms.delete(id);
      },
      drop(c: Client, code?: number): void {
        if (clients[c.id] !== c) return;
        closeRtc(c);
        if (code) c.ws.close(code); else c.ws.terminate();
        clients[c.id] = null;
        const phase = sim.match[M.phase];
        if (phase === PHASE.PAUSE || phase === PHASE.WAVE) {
          seats[c.id] = {
            chiave: c.chiave, nome: c.nome, ruolo: c.ruolo, skin: c.skin, squadra: c.squadra, until: performance.now() + posto, partita: room.partita,
            bytes: sim.playerBytes[c.id]!.slice(), stats: sim.stats.slice(c.id * STATS.length, (c.id + 1) * STATS.length),
          };
          sim.x.away(c.id);
        } else room.vacate(c.id, code === MOVED);
        room.pickHost();
        if (rooms.has(id)) room.roster();
      },
      leave(c: Client): void {
        if (clients[c.id] !== c) return;
        closeRtc(c);
        c.ws.close();
        clients[c.id] = null;
        room.vacate(c.id);
        room.pickHost();
        if (rooms.has(id)) room.roster();
      },
      kick(c: Client, code = KICKED): void {
        if (clients[c.id] !== c) return;
        closeRtc(c);
        c.ws.close(code);
        clients[c.id] = null;
        room.vacate(c.id);
        room.pickHost();
        if (rooms.has(id)) room.roster();
      },
      restore(playerId: number, seat: Seat): void {
        seats[playerId] = null;
        if (seat.partita !== room.partita) { sim.x.join(playerId); return; }
        sim.playerBytes[playerId]!.set(seat.bytes);
        sim.stats.set(seat.stats, playerId * STATS.length);
        sim.x.back(playerId);
      },
      tune(wanted: Record<string, unknown> | null): void {
        const prevDur = sim.tune(durata);
        for (const k of knobs) {
          const v = wanted === null ? initial.get(k.id)! : Object.hasOwn(wanted, k.id) ? wanted[k.id] : undefined;
          if (typeof v === 'number' && Number.isFinite(v)) sim.tune(k.id, Math.max(k.min, Math.min(k.max, k.passo >= 1 ? Math.round(v) : v)));
        }
        if (dmLike && sim.match[M.phase] === PHASE.WAVE) {
          const newDur = sim.tune(durata);
          if (newDur !== prevDur) sim.matchF[M.timer] = Math.max(1, Math.min(newDur, sim.matchF[M.timer]! + (newDur - prevDur)));
        }
        for (const c of clients) if (c) sendJson(c.ws, room.valori());
      },
      finish(only?: Client): void {
        room.announced = true;
        if (dmLike && kcPending) freezeKillcam(sim.match[M.tick]!);
        const rows = clients.filter((c) => c !== null).map(({ id: pid, nome: pnome, squadra: psq }) => {
          const s = (k: (typeof STATS)[number]) => sim.stats[pid * STATS.length + STATS.indexOf(k)]!;
          return {
            id: pid, nome: pnome, uccisioni: s('uccisioni'), teste: s('teste'), colpi: s('colpi'), centri: s('centri'), pannelli: s('pannelli'),
            rialzi: s('rialzi'), spesi: s('spesi'), morti: s('cadute'), punti: sim.playersU[pid * PLAYER_WORDS + P.score]!,
            ...(modo === 'team_deathmatch' ? { squadra: psq } : {}),
            ultima: s('ultimaUccisione'),
          };
        });
        let vincitore: number | undefined;
        let squadraVincitrice: 0 | 1 | undefined;
        let squadreScore: [number, number] | undefined;
        if (dmLike) {
          rows.sort((a, b) => (b.punti - a.punti) || (b.ultima - a.ultima) || (a.morti - b.morti));
          if (modo === 'team_deathmatch') {
            const s0 = sim.match[M.teamScore]!, s1 = sim.match[M.teamScore + 1]!;
            const lk0 = sim.match[M.teamLastKill]!, lk1 = sim.match[M.teamLastKill + 1]!;
            squadreScore = [s0, s1];
            if (s0 > 0 || s1 > 0) squadraVincitrice = (s0 > s1 || (s0 === s1 && lk0 >= lk1)) ? 0 : 1;
          } else if (rows.length > 0 && rows[0]!.punti > 0) {
            vincitore = rows[0]!.id;
          }
        }
        const righe = rows.map(({ ultima: _, ...r }) => r);
        const payload: ServerJson = {
          t: 'fine',
          modo,
          ondata: sim.match[M.wave]!,
          ...(dmLike ? { durata: Math.round(sim.tune(durata)) } : {}),
          ...(vincitore !== undefined ? { vincitore } : {}),
          ...(squadraVincitrice !== undefined ? { squadraVincitrice } : {}),
          ...(squadreScore ? { squadre: squadreScore } : {}),
          ...(dmLike && kcLast ? { killcam: kcLast } : {}),
          righe,
        };
        for (const c of only ? [only] : clients) if (c) sendJson(c.ws, payload);
      },
      watch(now: number): void {
        const phase = sim.match[M.phase];
        if (phase !== PHASE.IDLE && phase !== PHASE.OVER) lastUse = now;
        else if (!keepEmpty && now - lastUse > ferma) {
          for (const c of clients) if (c) { clients[c.id] = null; closeRtc(c); c.ws.close(EXPIRED); }
          rooms.delete(id);
          return;
        }
        for (const c of clients) if (c) {
          c.msgs = 0;
          if (now - c.heard > SILENCE_MS) room.drop(c);
          else if (c.ws.readyState === c.ws.OPEN) c.ws.ping();
        }
        let freed = false;
        for (let i = 0; i < MAX_PLAYERS; i++) if (seats[i] && now > seats[i]!.until) { room.vacate(i); freed = true; }
        if (freed && rooms.has(id)) { room.pickHost(); room.roster(); }
      },
      step(): { botMs: number; simMs: number; netMs: number } {
        if (sim.match[M.phase] === PHASE.IDLE && room.partita === 0) return { botMs: 0, simMs: 0, netMs: 0 };
        // Nessuno collegato ma qualcuno può rientrare: la partita lo aspetta.
        if (seats.some(Boolean) && !clients.some(Boolean)) return { botMs: 0, simMs: 0, netMs: 0 };
        const t0 = performance.now();
        const dmRec = dmLike && sim.match[M.phase] === PHASE.WAVE;
        const tickShots: { player: number; shots: number[] }[] = [];
        for (const c of clients) {
          if (!c) continue;
          // Un comando per tick, anche se il tick è vuoto: quelli in ritardo restano dovuti, o la coda non si smaltirebbe più.
          // Il credito in più, dato quando è il server a fermarsi, scade in pochi secondi.
          c.budget = dmLike && c.budget > CATCH_UP ? c.budget - 0.25 : Math.min(c.budget + 1, dmLike ? CATCH_UP : QUEUE);
          // Finito il credito, i più vecchi si buttano: restando in coda sarebbero ritardo per sempre.
          if (dmLike && c.budget <= 1 && c.len > 3) { c.head = (c.head + c.len - 3) % QUEUE; c.len = 3; }
          let todo = c.len > 3 ? 2 : 1; // recupera piano se la coda si allunga
          while (todo-- > 0 && c.len > 0 && c.budget >= 1) {
            sim.command(c.id, c.buttons[c.head]!, c.yaws[c.head]!, c.pitches[c.head]!, c.views[c.head]!);
            const seq = c.ack = c.seqs[c.head]!, yaw = c.yaws[c.head]!, pitch = c.pitches[c.head]!, own = c.id * PLAYER_WORDS, shots = sim.playersU[own + P.shots]!, evs = sim.eventN[0]!;
            c.head = (c.head + 1) % QUEUE;
            c.len--;
            c.budget--;
            sim.x.step_player(c.id);
            if (dmRec) {
              let rinculo = 0, hit = false;
              if (sim.playersU[own + P.shots]! > shots) {
                const slot = sim.playersU[own + P.slot]!, w = sim.weaponCfg(sim.playersU[own + P.weapon + slot]!, sim.playersU[own + P.upgraded + slot]! ? 1 : 0);
                rinculo = (w?.rinculo ?? 0) * (1 - 0.3 * sim.players[own + P.aim]!) * (1 - 0.28 * sim.players[own + P.crouch]!); // come `onMyShot` nel client
                for (let k = evs; k < sim.eventN[0]!; k++) if (sim.events[k * EVENT_WORDS] === EV.HIT && sim.events[k * EVENT_WORDS + 1] === c.id) hit = true;
              }
              const bara = c.controllo.next(seq, yaw, pitch, rinculo, hit);
              if (bara) {
                console.warn(`Controllo: ${c.nome} allontanato da «${nome}» (${bara === 'rinculo' ? 'spara senza rinculo' : 'la mira salta da sola sugli avversari'}).`);
                room.banned.set(c.da, performance.now() + BAN_MS);
                room.kick(c, CHEAT);
                break;
              }
            }
            if (dmRec && sim.shotN[0]! > 0) {
              const sn = Math.min(9, sim.shotN[0]!), pts: number[] = [];
              for (let k = 0; k < sn; k++) {
                const o = k * 5;
                pts.push(r3(sim.shots[o]!), r3(sim.shots[o + 1]!), r3(sim.shots[o + 2]!), sim.shotsU[o + 3]!);
              }
              tickShots.push({ player: c.id, shots: pts });
            }
          }
        }
        const b0 = performance.now();
        for (let i = 0; i < MAX_PLAYERS; i++) if (bots[i]) { bots[i]!.think(); bots[i]!.finish(); }
        const spentByBots = performance.now() - b0;
        for (let i = 0; i < MAX_PLAYERS; i++) if (bots[i]) sim.x.step_player(i);
        sim.x.tick();
        if (roomProva && modo === 'brinati' && sim.match[M.phase] === PHASE.PAUSE) sim.x.jump_to_wave(roomProva.ondata);
        const t1 = performance.now();

        if (dmRec) {
          const curTick = sim.match[M.tick]!;
          let hadKill = false;
          const evN = sim.eventN[0]!;
          for (let k = 0; k < evN; k++) {
            const w = k * EVENT_WORDS, ek = sim.events[w]!, ea = sim.events[w + 1]!, eb = sim.events[w + 2]!;
            const ex = sim.eventsF[w + 3]!, ey = sim.eventsF[w + 4]!, ez = sim.eventsF[w + 5]!;
            if (KC_EVENTS.has(ek)) {
              const item: KillcamEvent = { t: curTick, k: ek, a: ea, b: eb, x: r3(ex), y: r3(ey), z: r3(ez) };
              if (ek === EV.SHOT) {
                const idx = tickShots.findIndex((s) => s.player === ea);
                if (idx >= 0) { item.shots = tickShots[idx]!.shots; tickShots.splice(idx, 1); }
              }
              kcEvents.push(item);
            }
            if (ek === EV.RESPAWN) sim.eventsF.fill(0, w + 3, w + 6); // dove rinasce lo sa solo lui, dallo snapshot
            if (ek === EV.DEAD) {
              const killer = eb & 0xff, source = (eb >>> 8) & 0xff, head = ((eb >>> 16) & 1) !== 0;
              if (killer < MAX_PLAYERS && killer !== ea) {
                hadKill = true;
                const kc = clients[killer], vc = clients[ea];
                const killerName = kc?.nome ?? seats[killer]?.nome ?? `Collega ${killer + 1}`;
                const victimName = vc?.nome ?? seats[ea]?.nome ?? `Collega ${ea + 1}`;
                const killerSkin = kc?.skin ?? seats[killer]?.skin ?? 'sandro';
                const killerColor = playerColor(kc?.ruolo ?? seats[killer]?.ruolo ?? squadra[0]!.id, teamOf(killer));
                kcPending = {
                  killer, victim: ea, source, head, killTick: curTick, endTick: curTick + KC_POST,
                  killerName, victimName, killerSkin, killerColor, cast: snapshotCast(),
                };
              }
            }
          }
          if (curTick % 2 === 0 || hadKill) captureFrame(curTick);
          const minTick = curTick - KC_KEEP;
          while (kcFrames.length > 0 && kcFrames[0]!.t < minTick) kcFrames.shift();
          while (kcEvents.length > 0 && kcEvents[0]!.t < minTick) kcEvents.shift();
          if (kcPending && curTick >= kcPending.endTick) freezeKillcam(curTick);
        }

        if (!room.announced && sim.match[M.phase] === PHASE.OVER) room.finish();
        const events = writeEvents(sim);
        sim.eventN[0] = 0;
        if (events) for (const c of clients) if (c && c.ws.readyState === c.ws.OPEN) c.ws.send(events);
        const now = sim.match[M.tick]!, pvp = dmLike && sim.match[M.phase] === PHASE.WAVE;
        if (pvp) visibili.update(now, present);
        if (now % SNAP_EVERY === 0) {
          for (const c of clients) if (c) {
            const hidden = pvp ? (i: number) => (modo !== 'team_deathmatch' || teamOf(i) !== c.squadra) && visibili.hidden(c.id, i, now) : undefined;
            sendFast(c, c.out.subarray(0, writeSnap(c.outView, c.out, sim, c.id, c.ack, present, hidden)));
          }
        }
        const t2 = performance.now();
        return { botMs: spentByBots, simMs: t1 - t0 - spentByBots, netMs: t2 - t1 };
      },
    };
    return room;
  }

  // Solo per le prove automatiche con `bot` o `prova`: stanza già pronta e ad avvio automatico.
  if (bot > 0 || prova) {
    const testRoom = await createRoom('Prova', { modo, autoStart: true, keepEmpty: true, roomBot: bot, roomProva: prova });
    rooms.set(testRoom.id, testRoom);
  }

  const listRooms = (): RoomInfo[] => [...rooms.values()].map((r) => r.info());

  // Simulazione e invio misurati a parte: servono a capire da dove viene un tick lento.
  const simMs = new Float32Array(1200), botMs = new Float32Array(1200), netMs = new Float32Array(1200), tickMs = new Float32Array(1200);
  let tick = 0;
  /** Gli ultimi passi oltre 8 ms: ora, simulazione, invio. */
  const slow: number[][] = [];

  const http = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    if (url === '/stanze') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(listRooms()));
      return;
    }
    // Dice dove sono i giocatori: solo per chi ha il codice, agli altri sembra che non esista.
    if (url === '/stato' && isCodice(req.headers.authorization?.replace(/^Bearer /i, ''))) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(stats()));
      return;
    }
    const file = req.method === 'GET' ? files.get(url) : undefined;
    if (!file) { res.writeHead(404).end(); return; }
    const etag = etags.get(url)!;
    // `includes`: un proxy può aggiungere il prefisso W/ o mandare un elenco.
    const same = req.headers['if-none-match']?.includes(etag) ?? false;
    res.writeHead(same ? 304 : 200, {
      ...(same ? {} : { 'content-type': file[0], 'content-length': file[1].length, ...(packed.has(url) ? { 'content-encoding': 'gzip' } : {}) }),
      'cache-control': 'no-cache',
      etag,
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'",
    }).end(same ? undefined : file[1]);
  });

  // Solo la nostra pagina può aprire il canale: un sito qualunque aperto nel browser no.
  const sameOrigin = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    if (!origin) return true; // non è un browser (prove automatiche)
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  };
  const wss = new WebSocketServer({ server: http, maxPayload: 16 * 1024, verifyClient: ({ req }: { req: IncomingMessage }) => sameOrigin(req) });

  wss.on('connection', (ws, req) => {
    const da = indirizzo(req);
    let me: Client | null = null;
    let myRoom: Room | null = null;
    let joining = false;
    const hello = setTimeout(() => { if (!me && !joining) ws.close(); }, 10_000);
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => { if (me) me.heard = performance.now(); });
    const onMessage = async (data: unknown, isBinary: boolean): Promise<void> => {
      if (me && myRoom && myRoom.clients[me.id] !== me) return; // posto già passato ad altri
      const buf = data as Buffer;
      if (isBinary) { if (me) onBinary(me, buf); return; }
      if (me && ++me.msgs > MAX_MSG_PER_S) return;
      let m: ClientJson;
      try { m = JSON.parse(buf.toString()); } catch { return; }
      if (m === null || typeof m !== 'object') return;

      if (m.t === 'ciao' && !me && !joining) {
        joining = true;
        let room: Room | undefined;
        let created = false;
        const rawNome = testo(m.nome, 16);
        try {
          if (m.crea === true) {
            const tue = [...rooms.values()].filter((r) => r.da === da).length + pending.filter((p) => p === da).length;
            if (tue >= perIndirizzo) { sendJson(ws, { t: 'troppe-stanze', tue }); ws.close(); return; }
            if (rooms.size + pending.length >= MAX_ROOMS) { sendJson(ws, { t: 'troppe-stanze' }); ws.close(); return; }
            pending.push(da);
            const roomNum = ++nextRoomId;
            const cleanRoom = testo(m.nomeStanza, 24);
            const roomName = cleanRoom || (rawNome ? `Stanza di ${rawNome}` : `Stanza ${roomNum}`);
            try {
              room = await createRoom(roomName, { id: String(roomNum), modo: asMode(m.modo), da });
              created = true;
            } finally {
              pending.splice(pending.indexOf(da), 1);
            }
            if (ws.readyState !== ws.OPEN) return;
          } else if (typeof m.stanza === 'string' && m.stanza.length > 0) {
            room = rooms.get(m.stanza);
          }
        } finally {
          joining = false;
        }
        if (ws.readyState !== ws.OPEN) return;
        if (!room) { sendJson(ws, { t: 'stanza-mancante' }); ws.close(); return; }
        if (created) rooms.set(room.id, room);
        if ((room.banned.get(da) ?? 0) > performance.now()) { ws.close(CHEAT); return; }

        const mia = typeof m.chiave === 'string' && m.chiave.length === 32 ? m.chiave : '';
        // Il vecchio collegamento può sembrare ancora vivo: chi ha la chiave lo sostituisce.
        const old = mia ? room.clients.find((c) => c?.chiave === mia) : null;
        if (old) room.drop(old, MOVED);
        const mine = mia ? room.seats.findIndex((s) => s?.chiave === mia) : -1, seat = mine >= 0 ? room.seats[mine]! : null;
        let id = seat ? mine : -1;
        if (id < 0) {
          for (let i = 0; i < room.maxPlayers; i++) if (!room.present(i) && !room.seats[i]) { id = i; break; }
        }
        if (id < 0) { sendJson(ws, { t: 'pieno' }); ws.close(); return; }
        const assignedTeam = seat ? seat.squadra : room.pickTeam(m.squadra);
        if (assignedTeam === -1) { sendJson(ws, { t: 'pieno' }); ws.close(); return; }
        const team: 0 | 1 = assignedTeam;
        const nome = seat?.nome ?? (rawNome || `Collega ${id + 1}`);
        const ruolo = seat?.ruolo ?? (ruoli.has(m.ruolo) ? m.ruolo : squadra[id % squadra.length]!.id);
        const skin = seat?.skin ?? (m.skin && skinIds.has(m.skin) ? m.skin : 'sandro');
        const out = new Uint8Array(SNAP_MAX);
        myRoom = room;
        const joined: Client = {
          id, da, controllo: new Controllo(), nome, ruolo, skin, squadra: team, ws, pc: null, dc: null, chiave: seat?.chiave ?? randomBytes(16).toString('hex'),
          joinedAt: ++joinSeq, heard: performance.now(),
          seqs: new Uint32Array(QUEUE), buttons: new Uint16Array(QUEUE), yaws: new Uint16Array(QUEUE), pitches: new Int16Array(QUEUE), views: new Uint32Array(QUEUE),
          head: 0, len: 0, admin: false, lastQueued: 0, ack: 0, budget: BURST, msgs: 0, out, outView: new DataView(out.buffer),
        };
        me = room.clients[id] = joined;
        room.pickHost();
        if (seat) room.restore(id, seat);
        const yaw = seat ? (room.sim.playersU[id * PLAYER_WORDS + P.yaw]! / 65536) * TAU : undefined;
        const nextPhase = !seat && room.autoStart && room.sim.match[M.phase] === PHASE.IDLE ? PHASE.PAUSE : room.sim.match[M.phase]!;
        sendJson(ws, room.valori()); // prima di tutto: la predizione parte già con quelli giusti
        sendJson(ws, { t: 'benvenuto', id, chiave: joined.chiave, yaw, stanza: room.id, nomeStanza: room.nome, modo: room.modo, host: room.hostId, fase: nextPhase, ...(room.modo === 'team_deathmatch' ? { squadra: joined.squadra } : {}) });
        if (!seat) room.enter(id);
        room.roster();
        if (room.sim.match[M.phase] === PHASE.OVER) room.finish(joined);
        if (m.rtc === true) {
          try { openRtc(room, joined); } catch (e) { console.error('WebRTC non disponibile:', (e as Error).message); closeRtc(joined); }
        }
      } else if (me?.pc && m.t === 'sdp' && m.tipo === 'answer' && typeof m.sdp === 'string') {
        try { me.pc.setRemoteDescription(m.sdp, 'answer'); } catch { closeRtc(me); }
      } else if (me?.pc && m.t === 'ice' && typeof m.c === 'string' && typeof m.mid === 'string') {
        try { me.pc.addRemoteCandidate(m.c, m.mid); } catch { /* candidato inutilizzabile: ne arrivano altri */ }
      } else if (me && myRoom && m.t === 'profilo' && myRoom.sim.match[M.phase] === PHASE.IDLE) {
        const nextName = testo(m.nome, 16) || `Collega ${me.id + 1}`;
        const nextRole = ruoli.has(m.ruolo) ? m.ruolo : me.ruolo;
        const nextSkin = m.skin && skinIds.has(m.skin) ? m.skin : me.skin;
        let nextTeam = me.squadra;
        if (myRoom.modo === 'team_deathmatch' && (m.squadra === 0 || m.squadra === 1) && m.squadra !== me.squadra && myRoom.teamCount(m.squadra) < TEAM_MAX) {
          nextTeam = m.squadra;
        }
        if (nextName !== me.nome || nextRole !== me.ruolo || nextSkin !== me.skin || nextTeam !== me.squadra) {
          me.nome = nextName;
          me.ruolo = nextRole;
          me.skin = nextSkin;
          me.squadra = nextTeam;
          if (myRoom.modo === 'team_deathmatch') myRoom.sim.x.set_team(me.id, me.squadra);
          myRoom.roster();
        }
      } else if (me && myRoom && m.t === 'avvia' && myRoom.sim.match[M.phase] === PHASE.IDLE && me.id === myRoom.hostId) {
        myRoom.begin(false);
      } else if (me && myRoom && m.t === 'esci') {
        const leaving = me, from = myRoom;
        me = null;
        myRoom = null;
        from.leave(leaving);
      } else if (me && myRoom && m.t === 'rigioca' && myRoom.sim.match[M.phase] === PHASE.OVER && me.id === myRoom.hostId) {
        myRoom.begin();
      } else if (me && m.t === 'senza-rtc') {
        closeRtc(me);
      } else if (me && m.t === 'admin') {
        me.admin = isCodice(m.codice);
        sendJson(ws, { t: 'admin', ok: me.admin });
      } else if (me?.admin && myRoom && m.t === 'riavvia' && myRoom.sim.match[M.phase] !== PHASE.IDLE) {
        myRoom.begin(true);
      } else if (me?.admin && myRoom && m.t === 'caccia') {
        const c = myRoom.clients.find((k) => k?.id === m.id);
        if (c && c !== me) myRoom.kick(c);
      } else if (me?.admin && myRoom && m.t === 'valori' && (m.valori === null || typeof m.valori === 'object')) {
        myRoom.tune(m.valori);
      }
    };
    // Un errore nel gestire un messaggio chiude solo chi l'ha mandato: senza questo si spegnerebbe il server, per tutti.
    ws.on('message', (data, isBinary) => {
      onMessage(data, isBinary).catch((e) => { console.error('Messaggio non gestito, collegamento chiuso:', e); ws.terminate(); });
    });
    ws.on('close', () => {
      clearTimeout(hello);
      if (me && myRoom) myRoom.drop(me);
    });
  });

  function step(): void {
    const t0 = performance.now();
    if (tick % TICK_HZ === 0) for (const room of [...rooms.values()]) room.watch(t0);
    let spentBot = 0, spentSim = 0, spentNet = 0;
    for (const room of rooms.values()) {
      const r = room.step();
      spentBot += r.botMs;
      spentSim += r.simMs;
      spentNet += r.netMs;
    }
    tick++;
    const at = tick % tickMs.length;
    botMs[at] = spentBot;
    simMs[at] = spentSim;
    netMs[at] = spentNet;
    const total = spentBot + spentSim + spentNet;
    if (total > 8 && slow.push([Math.round(performance.timeOrigin + t0 + total), +(spentBot + spentSim).toFixed(1), +spentNet.toFixed(1)]) > 32) slow.shift();
    tickMs[at] = spentSim + spentNet; // i bot esistono solo nelle prove
  }

  let next = performance.now();
  let timer: NodeJS.Timeout;
  const loop = () => {
    for (let n = 0; performance.now() >= next && n < 5; n++) { step(); next += STEP_MS; }
    const behind = performance.now() - next;
    if (behind > 250) { // PC sospeso: non si rincorre, ma chi giocava ha continuato e i suoi comandi valgono
      for (const room of rooms.values()) for (const c of room.clients) if (c) c.budget = Math.min(c.budget + Math.round(behind / STEP_MS), QUEUE);
      next = performance.now();
    }
    timer = setTimeout(loop, Math.max(0, next - performance.now()));
  };

  function stats(roomId?: string) {
    const spread = (v: Float32Array) => {
      const s = v.slice(0, Math.min(tick, v.length)).sort();
      const q = (p: number) => Number((s[Math.floor((s.length - 1) * p)] ?? 0).toFixed(3));
      return { p50: q(0.5), p99: q(0.99), max: q(1) };
    };
    const r = roomId ? rooms.get(roomId) : rooms.values().next().value;
    return {
      tick,
      tickMs: spread(tickMs), simMs: spread(simMs), botMs: spread(botMs), invioMs: spread(netMs), lenti: slow,
      stanze: listRooms(),
      ondata: r ? r.sim.match[M.wave]! : 0,
      vivi: r ? r.sim.match[M.alive]! : 0,
      fase: r ? r.sim.match[M.phase]! : PHASE.IDLE,
      attesi: r ? r.seats.filter(Boolean).length : 0,
      giocatori: r ? r.clients.filter((c) => c !== null).map((c) => ({
        id: c.id, trasporto: c.dc ? 'WebRTC' : 'WebSocket', ack: c.ack, coda: c.len,
        x: r.sim.players[c.id * PLAYER_WORDS + P.x]!, z: r.sim.players[c.id * PLAYER_WORDS + P.z]!,
      })) : [],
    };
  }

  await new Promise<void>((ok, ko) => { http.once('error', ko); http.listen(port, '0.0.0.0', ok); });
  loop();

  return {
    stats,
    codice,
    stanze: listRooms,
    /** Solo per le prove: lo stato vero della prima stanza attiva (o di una stanza specifica). */
    get sim(): Sim | undefined { return rooms.values().next().value?.sim; },
    simOf(id: string): Sim | undefined { return rooms.get(id)?.sim; },
    close(): void {
      clearTimeout(timer);
      for (const room of rooms.values()) for (const c of room.clients) if (c) { closeRtc(c); c.ws.terminate(); }
      rooms.clear();
      wss.close();
      http.close();
    },
  };
}
