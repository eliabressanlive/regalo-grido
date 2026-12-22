// Messaggi binari ad alta frequenza. Quelli rari (ingresso, squadra, segnalazione) sono JSON su WebSocket.
import { EVENT_WORDS, LIFE, M, MAX_ENEMIES, MAX_PLAYERS, P, PLAYER_WORDS, ST, type Sim } from '../sim/sim.ts';

export const MSG = { INPUT: 1, PING: 2, SNAP: 3, PONG: 4, EVENTS: 5 } as const;

/** Ogni pacchetto ripete gli ultimi comandi: perderne uno non si nota. */
export const INPUT_REPEAT = 4;
export const CMD_BYTES = 10;
export const INPUT_HEAD = 6;
export const EVENT_BYTES = 12;
export const PLAYER_BYTES = PLAYER_WORDS * 4;
const OTHER_BYTES = 13;
const ENEMY_BYTES = 8;
export const SNAP_MAX = 16 + PLAYER_BYTES + 1 + MAX_PLAYERS * OTHER_BYTES + 33 + 1 + MAX_ENEMIES * ENEMY_BYTES;

// Posizioni in 1/512 di metro (2 mm), da -20 a 108 m: copre la sede e la tormenta intorno.
const q = (v: number) => Math.max(0, Math.min(65535, Math.round((v + 20) * 512)));
const uq = (v: number) => v / 512 - 20;
const angle8 = (a: number) => Math.round((a / (Math.PI * 2)) * 256) & 255;

/** `via`: ha perso la rete, il posto resta suo per un po'. */
export interface RosterEntry { id: number; nome: string; ruolo: string; via?: boolean }
/** Chiusura del WebSocket: il posto è passato a un'altra scheda con la stessa chiave, non bisogna riprovare. */
export const MOVED = 4001;
/** Condizione di un compagno nello snapshot. */
export const MATE = { HERE: 1, AIM: 2, RUN: 4, RELOAD: 8, DOWN: 16, HELPING: 32 } as const;
export interface Summary { ondata: number; righe: { id: number; nome: string; uccisioni: number; teste: number; colpi: number; centri: number; pannelli: number; rialzi: number; spesi: number }[] }

export type ServerJson =
  /** `chiave` fa ritrovare il proprio posto; `yaw` c'è solo per chi rientra. */
  | { t: 'benvenuto'; id: number; chiave: string; yaw?: number }
  | { t: 'squadra'; giocatori: RosterEntry[] }
  | { t: 'pieno' }
  | ({ t: 'fine' } & Summary)
  | { t: 'via' }
  | { t: 'sdp'; sdp: string; tipo: string }
  | { t: 'ice'; c: string; mid: string };

export type ClientJson =
  | { t: 'ciao'; nome: string; ruolo: string; rtc: boolean; chiave?: string }
  | { t: 'rigioca' }
  | { t: 'sdp'; sdp: string; tipo: string }
  | { t: 'ice'; c: string; mid: string }
  | { t: 'senza-rtc' };

/** Scrive lo snapshot per un giocatore. Restituisce i byte usati. */
export function writeSnap(v: DataView, bytes: Uint8Array, sim: Sim, me: number, ack: number, present: (i: number) => boolean): number {
  const m = sim.match;
  v.setUint8(0, MSG.SNAP);
  v.setUint32(1, m[M.tick]!, true);
  v.setUint32(5, ack, true);
  v.setUint8(9, m[M.phase]!);
  v.setUint8(10, Math.min(255, m[M.wave]!));
  v.setUint16(11, Math.min(65535, Math.max(0, sim.matchF[M.timer]! * 100)), true);
  v.setUint16(13, Math.min(65535, m[M.toSpawn]! + m[M.alive]!), true);
  bytes.set(sim.playerBytes[me]!, 15);
  let o = 15 + PLAYER_BYTES;
  const others = o++;
  let n = 0;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (i === me || !present(i)) continue;
    const b = i * PLAYER_WORDS, f = sim.players, u = sim.playersU, slot = u[b + P.slot]!;
    v.setUint8(o, i);
    v.setUint16(o + 1, q(f[b + P.x]!), true);
    v.setUint16(o + 3, q(f[b + P.z]!), true);
    v.setUint16(o + 5, u[b + P.yaw]!, true);
    v.setInt8(o + 7, (u[b + P.pitch]! | 0) >> 8);
    const life = u[b + P.alive]!;
    v.setUint8(o + 8, (life ? MATE.HERE : 0) | (f[b + P.aim]! > 0.5 ? MATE.AIM : 0) | (u[b + P.running]! ? MATE.RUN : 0) | (f[b + P.reload]! > 0 ? MATE.RELOAD : 0)
      | (life === LIFE.DOWN ? MATE.DOWN : 0) | (u[b + P.helping]! ? MATE.HELPING : 0));
    v.setUint8(o + 9, u[b + P.weapon + slot]!);
    v.setUint8(o + 10, Math.ceil(life === LIFE.DOWN ? f[b + P.down]! : f[b + P.hp]!)); // a terra: secondi rimasti
    v.setUint16(o + 11, Math.min(65535, u[b + P.kwh]!), true);
    o += OTHER_BYTES;
    n++;
  }
  v.setUint8(others, n);
  v.setUint8(o++, sim.panels.length);
  for (let k = 0; k < sim.panels.length; k++) v.setUint8(o++, sim.panels[k]!);
  const count = o++;
  const e = sim.enemies;
  n = 0;
  for (let k = 0; k < MAX_ENEMIES; k++) {
    if (e.state[k] === ST.FREE) continue;
    v.setUint8(o, k);
    v.setUint16(o + 1, q(e.x[k]!), true);
    v.setUint16(o + 3, q(e.z[k]!), true);
    v.setUint8(o + 5, angle8(e.yaw[k]!));
    v.setUint8(o + 6, e.state[k]! | (e.gen[k]! << 4));
    v.setUint8(o + 7, Math.max(1, Math.ceil((e.hp[k]! / e.max[k]!) * 255)));
    o += ENEMY_BYTES;
    n++;
  }
  v.setUint8(count, n);
  return o;
}

/** Ultimi snapshot, a dimensione fissa: leggerne uno non alloca nulla. */
export class SnapRing {
  static readonly SIZE = 16;
  readonly tick = new Uint32Array(SnapRing.SIZE);
  /** 0 assente, 1 in piedi, 2 a terra. */
  readonly pHas = new Uint8Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly pX = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly pZ = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly pYaw = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly pPitch = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly eState = new Uint8Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eGen = new Uint8Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eX = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eZ = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eYaw = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eHp = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly mates = { flags: new Uint8Array(MAX_PLAYERS), hp: new Uint8Array(MAX_PLAYERS), kwh: new Uint16Array(MAX_PLAYERS), weapon: new Uint8Array(MAX_PLAYERS) };
  len = 0;
  ack = 0;
  phase = 0;
  wave = 0;
  timer = 0;
  left = 0;

  /** Legge uno snapshot; copia il proprio stato in `own` e i pannelli in `panels`. */
  read(v: DataView, own: Uint8Array, panels: Uint32Array): void {
    const s = this.len++ % SnapRing.SIZE;
    this.tick[s] = v.getUint32(1, true);
    this.ack = v.getUint32(5, true);
    this.phase = v.getUint8(9);
    this.wave = v.getUint8(10);
    this.timer = v.getUint16(11, true) / 100;
    this.left = v.getUint16(13, true);
    for (let k = 0; k < PLAYER_BYTES; k++) own[k] = v.getUint8(15 + k);
    let o = 15 + PLAYER_BYTES;
    this.pHas.fill(0, s * MAX_PLAYERS, (s + 1) * MAX_PLAYERS);
    this.mates.flags.fill(0);
    for (let n = v.getUint8(o++); n > 0; n--, o += OTHER_BYTES) {
      const i = v.getUint8(o), at = s * MAX_PLAYERS + i;
      this.pX[at] = uq(v.getUint16(o + 1, true));
      this.pZ[at] = uq(v.getUint16(o + 3, true));
      this.pYaw[at] = (v.getUint16(o + 5, true) / 65536) * Math.PI * 2;
      this.pPitch[at] = (v.getInt8(o + 7) / 256) * Math.PI * 2;
      const flags = this.mates.flags[i] = v.getUint8(o + 8);
      this.pHas[at] = flags & MATE.DOWN ? 2 : flags & MATE.HERE;
      this.mates.weapon[i] = v.getUint8(o + 9);
      this.mates.hp[i] = v.getUint8(o + 10);
      this.mates.kwh[i] = v.getUint16(o + 11, true);
    }
    const np = v.getUint8(o++);
    for (let k = 0; k < np; k++) panels[k] = v.getUint8(o++);
    this.eState.fill(0, s * MAX_ENEMIES, (s + 1) * MAX_ENEMIES);
    for (let n = v.getUint8(o++); n > 0; n--, o += ENEMY_BYTES) {
      const at = s * MAX_ENEMIES + v.getUint8(o);
      this.eX[at] = uq(v.getUint16(o + 1, true));
      this.eZ[at] = uq(v.getUint16(o + 3, true));
      this.eYaw[at] = (v.getUint8(o + 5) / 256) * Math.PI * 2;
      const sg = v.getUint8(o + 6);
      this.eState[at] = sg & 15;
      this.eGen[at] = sg >> 4;
      this.eHp[at] = v.getUint8(o + 7) / 255;
    }
  }
}

export function writeEvents(sim: Sim): Buffer | null {
  const n = Math.min(255, sim.eventN[0]!);
  if (n === 0) return null;
  const b = Buffer.allocUnsafe(2 + n * EVENT_BYTES);
  b[0] = MSG.EVENTS;
  b[1] = n;
  for (let k = 0; k < n; k++) {
    const w = k * EVENT_WORDS, o = 2 + k * EVENT_BYTES;
    b[o] = sim.events[w]!;
    b[o + 1] = sim.events[w + 1]!;
    b.writeUInt32LE(sim.events[w + 2]!, o + 2);
    b.writeUInt16LE(q(sim.eventsF[w + 3]!), o + 6);
    b.writeUInt16LE(q(sim.eventsF[w + 4]!), o + 8);
    b.writeUInt16LE(q(sim.eventsF[w + 5]!), o + 10);
  }
  return b;
}

export function readEvents(v: DataView, on: (kind: number, a: number, b: number, x: number, y: number, z: number) => void): void {
  for (let k = 0, o = 2; k < v.getUint8(1); k++, o += EVENT_BYTES) {
    on(v.getUint8(o), v.getUint8(o + 1), v.getUint32(o + 2, true), uq(v.getUint16(o + 6, true)), uq(v.getUint16(o + 8, true)), uq(v.getUint16(o + 10, true)));
  }
}
