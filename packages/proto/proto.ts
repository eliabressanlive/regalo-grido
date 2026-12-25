// Messaggi binari ad alta frequenza. Quelli rari (ingresso, squadra, segnalazione) sono JSON su WebSocket.
import { EVENT_WORDS, GRENADE_WORDS, LIFE, M, MAX_DROPS, MAX_ENEMIES, MAX_GRENADES, MAX_PLAYERS, MAX_WEAPON_DROPS, MODE, P, PLAYER_WORDS, S, ST, WD, WEAPON_DROP_WORDS, type Sim } from '../sim/sim.ts';

export const MSG = { INPUT: 1, PING: 2, SNAP: 3, PONG: 4, EVENTS: 5 } as const;

/** Ogni pacchetto ripete gli ultimi comandi: perderne uno non si nota. */
export const INPUT_REPEAT = 4;
export const CMD_BYTES = 10;
export const INPUT_HEAD = 6;
export const EVENT_BYTES = 12;
export const PLAYER_BYTES = PLAYER_WORDS * 4;
const OTHER_BYTES = 17;
const ENEMY_BYTES = 10;
const GRENADE_BYTES = 8;
const WDROP_BYTES = 10;
const SITE_BYTES = 80;
export const SNAP_MAX = 20 + PLAYER_BYTES + SITE_BYTES + 1 + MAX_PLAYERS * OTHER_BYTES + 33 + 1 + MAX_ENEMIES * ENEMY_BYTES + 1 + MAX_GRENADES * GRENADE_BYTES + 1 + MAX_WEAPON_DROPS * WDROP_BYTES;

// Posizioni in 1/512 di metro (2 mm), da -20 a 108 m: copre la sede e la tormenta intorno.
const q = (v: number) => Math.max(0, Math.min(65535, Math.round((v + 20) * 512)));
const uq = (v: number) => v / 512 - 20;
const angle8 = (a: number) => Math.round((a / (Math.PI * 2)) * 256) & 255;

/** Modalità, con il numero che hanno nel core. */
export const MODE_ID = { brinati: MODE.BRINATI, deathmatch: MODE.DEATHMATCH, team_deathmatch: MODE.TEAM_DEATHMATCH, gun_game: MODE.GUN_GAME } as const;
export type GameMode = keyof typeof MODE_ID;
/** Arriva da fuori (rete, scheda salvata): se non si riconosce, è Brinati. */
export const asMode = (m: unknown): GameMode => (typeof m === 'string' && Object.hasOwn(MODE_ID, m) ? m as GameMode : 'brinati');
/** Giocatori contro giocatori: tutte tranne Brinati. */
export const isDmMode = (m: GameMode): boolean => m !== 'brinati';
export const roomCapacity = (m: GameMode): number => (m === 'brinati' ? 6 : 10);
/** `via`: ha perso la rete, il posto resta suo per un po'. */
export interface RosterEntry { id: number; nome: string; ruolo: string; skin?: string; via?: boolean; squadra?: 0 | 1 }
/** Riepilogo di una stanza attiva, mostrato nel menu principale. */
export interface RoomInfo {
  id: string;
  nome: string;
  modo: GameMode;
  giocatori: number;
  massimo: number;
  fase: 'attesa' | 'partita' | 'fine';
  ondata: number;
  /** Secondi rimasti nelle modalità a tempo (0 in Brinati). */
  tempo: number;
  /** Numero di giocatori in Squadra Rossa e Squadra Blu (solo `team_deathmatch`). */
  squadre?: [number, number];
}
/** Chiusura del WebSocket: il posto è passato a un'altra scheda con la stessa chiave, non bisogna riprovare. */
export const MOVED = 4001;
/** Chiusura del WebSocket: cacciato da un amministratore. */
export const KICKED = 4002;
/** Chiusura del WebSocket: la stanza era ferma da troppo tempo e non esiste più. */
export const EXPIRED = 4003;
/** Chiusura del WebSocket: allontanato dal controllo automatico, e per un po' non rientra in questa stanza. */
export const CHEAT = 4004;
/** Condizione di un compagno nello snapshot. `CROUCH | RUN` indica scivolata. */
export const MATE = { HERE: 1, AIM: 2, RUN: 4, RELOAD: 8, DOWN: 16, HELPING: 32, TEAM_B: 64, CROUCH: 128 } as const;

export interface KillcamEvent {
  t: number;
  k: number;
  a: number;
  b: number;
  x: number;
  y: number;
  z: number;
  /** Punti d'impatto [x, y, z, kind, ...] per le scie dei colpi in slow motion. */
  shots?: number[];
}
export interface KillcamFrame {
  t: number;
  /** Giocatori presenti: [id, x, y, z, yaw, pitch, flags, weapon, alive] × N. */
  p: number[];
  /** Granate/razzi in volo: [id, kind, x, y, z, fuse] × M. */
  g?: number[];
}
export interface KillcamClip {
  killer: number;
  victim: number;
  killerName: string;
  victimName: string;
  killerSkin: string;
  killerColor: string;
  source: number;
  head: boolean;
  killT: number;
  endT: number;
  cast: { id: number; nome: string; skin: string; colore: string }[];
  frames: KillcamFrame[];
  events: KillcamEvent[];
}

export interface Summary {
  modo: GameMode;
  ondata: number;
  durata?: number;
  vincitore?: number;
  squadraVincitrice?: 0 | 1;
  squadre?: [number, number];
  killcam?: KillcamClip;
  righe: {
    id: number; nome: string; uccisioni: number; teste: number; colpi: number; centri: number;
    pannelli: number; rialzi: number; spesi: number; morti?: number; punti?: number; squadra?: 0 | 1;
  }[];
}

export type ServerJson =
  /** `chiave` fa ritrovare il proprio posto; `yaw` c'è solo per chi rientra; `fase` è 0 in sala d'attesa. */
  | { t: 'benvenuto'; id: number; chiave: string; yaw?: number; stanza: string; nomeStanza: string; modo: GameMode; host: number; fase: number; squadra?: 0 | 1 }
  | { t: 'squadra'; giocatori: RosterEntry[]; host: number }
  | { t: 'pieno' }
  | { t: 'stanza-mancante' }
  /** `tue`: il limite raggiunto è quello di stanze aperte dallo stesso indirizzo, e quante sono. */
  | { t: 'troppe-stanze'; tue?: number }
  | ({ t: 'fine' } & Summary)
  /** Comincia una partita; `riavvio`: l'ha voluto un amministratore; `motivo`: prima volta con entrambe le squadre in campo. */
  | { t: 'via'; riavvio?: boolean; motivo?: 'squadre' }
  | { t: 'admin'; ok: boolean }
  /** Tutti i valori modificabili, con quello che vale adesso: vedi sim/valori.ts. */
  | { t: 'valori'; valori: Record<string, number> }
  | { t: 'sdp'; sdp: string; tipo: string }
  | { t: 'ice'; c: string; mid: string };

export type ClientJson =
  | { t: 'ciao'; nome: string; ruolo: string; skin?: string; rtc: boolean; chiave?: string; stanza?: string; crea?: boolean; nomeStanza?: string; modo?: GameMode; squadra?: 0 | 1 }
  | { t: 'profilo'; nome: string; ruolo: string; skin?: string; squadra?: 0 | 1 }
  | { t: 'avvia' }
  | { t: 'esci' }
  | { t: 'rigioca' }
  | { t: 'admin'; codice: string }
  /** Questi tre valgono solo per chi ha dato il codice giusto. */
  | { t: 'riavvia' }
  | { t: 'caccia'; id: number }
  /** `null`: tutto come nei file di configurazione. */
  | { t: 'valori'; valori: Record<string, number> | null }
  | { t: 'sdp'; sdp: string; tipo: string }
  | { t: 'ice'; c: string; mid: string }
  | { t: 'senza-rtc' };

/** Campi della sede che stanno in un byte, con quante unità per secondo (0: valore intero). */
const SITE8 = [
  ...[S.zones, S.lit, S.grid, S.storm, S.giftState, S.giftBy, S.giftW, S.inverter, S.doublePts, S.snocState, S.snocBy, S.snocW, S.snocSlot].map((w) => [w, 0] as const),
  [S.giftT, 20] as const, [S.instaT, 4] as const, [S.snocT, 16] as const,
  ...[0, 1, 2].flatMap((k) => [[S.trapT + k, 4], [S.trapWait + k, 2]] as const), ...[0, 1, 2, 3, 4, 5, 6].map((k) => [S.switchT + k, 4] as const),
];

function writeSite(v: DataView, o: number, sim: Sim): number {
  const u = sim.site, f = sim.siteF;
  v.setUint32(o, u[S.gates]!, true);
  v.setUint16(o + 4, u[S.paid]!, true);
  v.setUint16(o + 6, u[S.due]!, true);
  v.setUint8(o + 8, u[S.gift]! & 255);
  o += 9;
  for (const [w, per] of SITE8) v.setUint8(o++, Math.min(255, per ? Math.ceil(f[w]! * per) : u[w]!));
  const dnAt = o++;
  let dn = 0;
  for (let k = 0; k < MAX_DROPS; k++) {
    const d = S.drops + k * 5, ttl = f[d + 3]!;
    if (ttl <= 0) continue;
    v.setUint8(o, f[d + 4]! & 3);
    v.setUint16(o + 1, q(f[d]!), true);
    v.setUint16(o + 3, q(f[d + 2]!), true);
    v.setUint8(o + 5, Math.max(0, Math.min(255, Math.floor(f[d + 1]! * 30 + 0.5))));
    v.setUint8(o + 6, Math.max(1, Math.min(255, Math.ceil(ttl * 8))));
    o += 7;
    dn++;
  }
  v.setUint8(dnAt, dn);
  return o;
}

function readSite(v: DataView, o: number, sim: Sim): number {
  const u = sim.site, f = sim.siteF, gift = v.getUint8(o + 8);
  const gates = v.getUint32(o, true);
  u[S.paid] = v.getUint16(o + 4, true);
  u[S.due] = v.getUint16(o + 6, true);
  o += 9;
  for (let k = 0; k < SITE8.length; k++) {
    const w = SITE8[k]![0], per = SITE8[k]![1], b = v.getUint8(o++);
    if (per) f[w] = b / per; else u[w] = b;
  }
  f.fill(0, S.drops, S.drops + MAX_DROPS * 5);
  const dn = v.getUint8(o++);
  for (let k = 0; k < dn; k++, o += 7) {
    const d = S.drops + k * 5;
    f[d + 4] = v.getUint8(o);
    f[d] = uq(v.getUint16(o + 1, true));
    f[d + 2] = uq(v.getUint16(o + 3, true));
    f[d + 1] = v.getUint8(o + 5) / 30;
    f[d + 3] = v.getUint8(o + 6) / 8;
  }
  // Varchi e pacco spostano volumi, le zone accendono gli ingressi: ci pensa il core, a stato copiato.
  sim.x.sync_site(gates, gift === 255 ? 0xffffffff : gift);
  return o;
}

/** Scrive lo snapshot per un giocatore. Restituisce i byte usati. `hidden`: di chi si mandano solo squadra e punti, come se fosse fuori. */
export function writeSnap(v: DataView, bytes: Uint8Array, sim: Sim, me: number, ack: number, present: (i: number) => boolean, hidden?: (i: number) => boolean): number {
  const m = sim.match;
  v.setUint8(0, MSG.SNAP);
  v.setUint32(1, m[M.tick]!, true);
  v.setUint32(5, ack, true);
  v.setUint8(9, m[M.phase]!);
  v.setUint8(10, Math.min(255, m[M.wave]!));
  v.setUint16(11, Math.min(65535, Math.max(0, sim.matchF[M.timer]! * 100)), true);
  v.setUint16(13, Math.min(65535, m[M.toSpawn]! + m[M.alive]!), true);
  v.setUint16(15, Math.min(65535, m[M.teamScore]!), true);
  v.setUint16(17, Math.min(65535, m[M.teamScore + 1]!), true);
  bytes.set(sim.playerBytes[me]!, 19);
  let o = writeSite(v, 19 + PLAYER_BYTES, sim);
  const others = o++;
  let n = 0;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (i === me || !present(i)) continue;
    const b = i * PLAYER_WORDS, f = sim.players, u = sim.playersU, slot = u[b + P.slot]!;
    v.setUint8(o, i);
    if (hidden?.(i)) {
      bytes.fill(0, o + 1, o + OTHER_BYTES);
      v.setUint8(o + 8, u[b + P.team]! ? MATE.TEAM_B : 0);
      v.setUint16(o + 15, Math.min(65535, u[b + P.score]!), true);
      o += OTHER_BYTES;
      n++;
      continue;
    }
    v.setUint16(o + 1, q(f[b + P.x]!), true);
    v.setUint16(o + 3, q(f[b + P.z]!), true);
    v.setUint16(o + 5, u[b + P.yaw]!, true);
    v.setInt8(o + 7, (u[b + P.pitch]! | 0) >> 8);
    const life = u[b + P.alive]!;
    const sliding = f[b + P.slideT]! > 0;
    const crouched = sliding || f[b + P.crouch]! > 0.35;
    v.setUint8(o + 8, (life ? MATE.HERE : 0) | (f[b + P.aim]! > 0.5 ? MATE.AIM : 0) | ((u[b + P.running]! || sliding) ? MATE.RUN : 0) | (f[b + P.reload]! > 0 ? MATE.RELOAD : 0)
      | (life === LIFE.DOWN ? MATE.DOWN : 0) | (u[b + P.helping]! ? MATE.HELPING : 0) | (u[b + P.team]! ? MATE.TEAM_B : 0) | (crouched ? MATE.CROUCH : 0));
    v.setUint8(o + 9, (u[b + P.weapon + slot]! & 0x7f) | (u[b + P.upgraded + slot]! ? 0x80 : 0));
    v.setUint8(o + 10, Math.min(255, Math.ceil(life === LIFE.DOWN ? f[b + P.down]! : f[b + P.hp]!))); // a terra: secondi rimasti
    v.setUint16(o + 11, Math.min(65535, u[b + P.kwh]!), true);
    v.setUint16(o + 13, q(f[b + P.y]!), true);
    v.setUint16(o + 15, Math.min(65535, u[b + P.score]!), true);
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
    v.setUint8(o + 8, Math.floor(e.y[k]! * 30 + 0.5)); // come `remember` nel core
    v.setUint8(o + 9, (e.kind[k]! & 3) | (e.buff[k]! > 0 ? 4 : 0));
    o += ENEMY_BYTES;
    n++;
  }
  v.setUint8(count, n);
  const gCount = o++;
  n = 0;
  for (let k = 0; k < MAX_GRENADES; k++) {
    const go = k * GRENADE_WORDS, fuse = sim.grenades[go + 6]!;
    if (fuse <= 0) continue;
    const gKind = sim.grenadesU[go + 10]! & 1;
    v.setUint8(o, (sim.grenadesU[go + 8]! & 0x7f) | (gKind << 7));
    v.setUint16(o + 1, q(sim.grenades[go]!), true);
    v.setUint16(o + 3, q(sim.grenades[go + 1]!), true);
    v.setUint16(o + 5, q(sim.grenades[go + 2]!), true);
    v.setUint8(o + 7, Math.min(255, Math.ceil(fuse * 50)));
    o += GRENADE_BYTES;
    n++;
  }
  v.setUint8(gCount, n);
  const wCount = o++;
  n = 0;
  for (let k = 0; k < MAX_WEAPON_DROPS; k++) {
    const wo = k * WEAPON_DROP_WORDS, ttl = sim.wdrops[wo + WD.ttl]!;
    if (ttl <= 0) continue;
    const wid = sim.wdropsU[wo + WD.weapon]! & 0x3f;
    if (wid === 0) continue;
    const fl = sim.wdropsU[wo + WD.floor]! & 1;
    const up = sim.wdropsU[wo + WD.upgraded]! ? 1 : 0;
    v.setUint8(o, wid | (fl << 6) | (up << 7));
    v.setUint16(o + 1, q(sim.wdrops[wo + WD.x]!), true);
    v.setUint16(o + 3, q(sim.wdrops[wo + WD.z]!), true);
    v.setUint8(o + 5, Math.max(0, Math.min(255, Math.floor(sim.wdrops[wo + WD.y]! * 30 + 0.5))));
    v.setUint8(o + 6, Math.max(1, Math.min(255, Math.ceil(ttl * 8))));
    v.setUint8(o + 7, Math.min(255, sim.wdropsU[wo + WD.mag]!));
    v.setUint16(o + 8, Math.min(65535, sim.wdropsU[wo + WD.reserve]!), true);
    o += WDROP_BYTES;
    n++;
  }
  v.setUint8(wCount, n);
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
  readonly pY = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly pYaw = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly pPitch = new Float32Array(SnapRing.SIZE * MAX_PLAYERS);
  readonly eState = new Uint8Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eGen = new Uint8Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eKind = new Uint8Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eBuff = new Uint8Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eX = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eZ = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eY = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eYaw = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly eHp = new Float32Array(SnapRing.SIZE * MAX_ENEMIES);
  readonly gCount = new Uint8Array(SnapRing.SIZE);
  readonly gId = new Uint8Array(SnapRing.SIZE * MAX_GRENADES);
  readonly gKind = new Uint8Array(SnapRing.SIZE * MAX_GRENADES);
  readonly gX = new Float32Array(SnapRing.SIZE * MAX_GRENADES);
  readonly gY = new Float32Array(SnapRing.SIZE * MAX_GRENADES);
  readonly gZ = new Float32Array(SnapRing.SIZE * MAX_GRENADES);
  readonly gFuse = new Float32Array(SnapRing.SIZE * MAX_GRENADES);
  readonly mates = { flags: new Uint8Array(MAX_PLAYERS), hp: new Uint8Array(MAX_PLAYERS), kwh: new Uint16Array(MAX_PLAYERS), weapon: new Uint8Array(MAX_PLAYERS), score: new Uint16Array(MAX_PLAYERS) };
  len = 0;
  ack = 0;
  phase = 0;
  wave = 0;
  timer = 0;
  left = 0;
  teamScore: [number, number] = [0, 0];

  /** Legge uno snapshot; copia il proprio stato in `own`, sede e pannelli nel core. */
  read(v: DataView, own: Uint8Array, sim: Sim): void {
    const s = this.len++ % SnapRing.SIZE;
    this.tick[s] = v.getUint32(1, true);
    this.ack = v.getUint32(5, true);
    this.phase = v.getUint8(9);
    this.wave = v.getUint8(10);
    this.timer = v.getUint16(11, true) / 100;
    this.left = v.getUint16(13, true);
    this.teamScore[0] = v.getUint16(15, true);
    this.teamScore[1] = v.getUint16(17, true);
    for (let k = 0; k < PLAYER_BYTES; k++) own[k] = v.getUint8(19 + k);
    let o = readSite(v, 19 + PLAYER_BYTES, sim);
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
      this.pY[at] = uq(v.getUint16(o + 13, true));
      this.mates.score[i] = v.getUint16(o + 15, true);
    }
    const np = v.getUint8(o++);
    for (let k = 0; k < np; k++) sim.panels[k] = v.getUint8(o++);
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
      this.eY[at] = v.getUint8(o + 8) / 30;
      const kb = v.getUint8(o + 9);
      this.eKind[at] = kb & 3;
      this.eBuff[at] = (kb >>> 2) & 1;
    }
    const gn = o < v.byteLength ? v.getUint8(o++) : 0;
    this.gCount[s] = gn;
    for (let k = 0; k < gn; k++, o += GRENADE_BYTES) {
      const at = s * MAX_GRENADES + k;
      const rawId = v.getUint8(o);
      this.gId[at] = rawId & 0x7f;
      this.gKind[at] = rawId >>> 7;
      this.gX[at] = uq(v.getUint16(o + 1, true));
      this.gY[at] = uq(v.getUint16(o + 3, true));
      this.gZ[at] = uq(v.getUint16(o + 5, true));
      this.gFuse[at] = v.getUint8(o + 7) / 50;
    }
    sim.wdropsU.fill(0);
    const wn = o < v.byteLength ? v.getUint8(o++) : 0;
    for (let k = 0; k < wn && k < MAX_WEAPON_DROPS; k++, o += WDROP_BYTES) {
      const wo = k * WEAPON_DROP_WORDS, meta = v.getUint8(o);
      sim.wdrops[wo + WD.x] = uq(v.getUint16(o + 1, true));
      sim.wdrops[wo + WD.z] = uq(v.getUint16(o + 3, true));
      sim.wdrops[wo + WD.y] = v.getUint8(o + 5) / 30;
      sim.wdrops[wo + WD.ttl] = v.getUint8(o + 6) / 8;
      sim.wdropsU[wo + WD.floor] = (meta >>> 6) & 1;
      sim.wdropsU[wo + WD.weapon] = meta & 0x3f;
      sim.wdropsU[wo + WD.upgraded] = meta >>> 7;
      sim.wdropsU[wo + WD.mag] = v.getUint8(o + 7);
      sim.wdropsU[wo + WD.reserve] = v.getUint16(o + 8, true);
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
