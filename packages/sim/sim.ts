// Caricatore del core WASM, uguale per server, client e prove.
import { buildMap, type GameMap, type MapJson } from './mappa.ts';

export const MAX_PLAYERS = 4;
export const MAX_ENEMIES = 32;
export const TICK_HZ = 60;
export const EYE = 1.65;
export const EYE_DOWN = 0.6;
export const LIFE = { DEAD: 0, UP: 1, DOWN: 2 } as const;
export const PANELS = 5;
export const USE_RANGE = 1.7;
export const TAU = Math.PI * 2;
export const BTN = {
  FWD: 1, BACK: 2, LEFT: 4, RIGHT: 8, SPRINT: 16, FIRE: 32, AIM: 64, RELOAD: 128, USE: 256, MELEE: 512, SWAP: 1024,
} as const;
export const PHASE = { IDLE: 0, PAUSE: 1, WAVE: 2, OVER: 3 } as const;
export const ST = { FREE: 0, OUTSIDE: 1, TEAR: 2, CLIMB: 3, CHASE: 4, WINDUP: 5, RECOVER: 6 } as const;
export const EV = {
  SHOT: 1, HIT: 2, HURT: 3, TORN: 4, FIXED: 5, WAVE: 6, CLEAR: 7, DEAD: 8, OVER: 9, WINDUP: 10, BUY: 11, MELEE: 12, DENY: 13, DOWN: 14, UP: 15,
} as const;

/** Stesso ordine di `offset` in crates/sim/src/lib.rs. L'ultimo è la dimensione totale. */
const FIELDS = [
  'cfg', 'weapons', 'mapN', 'boxes', 'open', 'racks', 'spawn', 'cmd', 'players', 'joined', 'stats',
  'ex', 'ez', 'eyaw', 'ehp', 'emax', 'estate', 'egen', 'vx', 'vz', 'vyaw', 'vhp', 'vstate', 'vgen',
  'panels', 'match', 'shots', 'shotN', 'events', 'eventN', 'mats', 'colors', 'parts', 'lightMats', 'lightColors', 'lights',
  'sil', 'silN', 'px', 'pz', 'pyaw', 'ppitch', 'pshow', 'pcolor', 'blocked', 'field', 'size',
] as const;
type Field = (typeof FIELDS)[number];

/** Parole da 32 bit di `Player`, nell'ordine di lib.rs. */
export const P = {
  x: 0, z: 1, vx: 2, vz: 3, stamina: 4, aim: 5, hp: 6, heal: 7, cooldown: 8, reload: 9, swap: 10, melee: 11, bloom: 12,
  fix: 13, runOut: 14, queued: 15, alive: 16, running: 17, slot: 18, weapon: 19, mag: 21, reserve: 23, kwh: 25,
  prev: 26, shots: 27, fixed: 28, yaw: 29, pitch: 30,
  down: 31, help: 32, helpT: 33, safe: 34, helping: 35, lives: 36, auto: 37,
} as const;
export const PLAYER_WORDS = 38;
export const M = { tick: 0, phase: 1, wave: 2, timer: 3, toSpawn: 4, alive: 5, authority: 10, god: 11, rescued: 12 } as const;
export const STATS = ['uccisioni', 'teste', 'colpi', 'centri', 'pannelli', 'kColpi', 'kUccisioni', 'kTeste', 'kPannelli', 'ferite', 'rialzi', 'cadute', 'spesi'] as const;
export const EVENT_WORDS = 6;

const CFG = {
  giocatore: ['camminata', 'scatto', 'durataScatto', 'recuperoScatto', 'accelerazione', 'raggio', 'tempoMira', 'velocitaInMira',
    'daScattoASparo', 'vita', 'attesaCura', 'curaAlSecondo', 'dannoTorcia', 'tempoTorcia', 'portataTorcia'],
  ondate: ['base', 'perOndata', 'perGiocatore', 'vitaIniziale', 'vitaPerOndata', 'ondateLineari', 'crescitaVita', 'pausa',
    'primaPausa', 'intervallo', 'caloIntervallo', 'intervalloMinimo', 'attesaUltimo'],
  nemici: ['lento', 'passo', 'corsa', 'danno', 'anticipo', 'recupero', 'portata', 'tempoPannello', 'tempoScavalco'],
  economia: ['iniziale', 'colpo', 'uccisione', 'precisione', 'pannello', 'pannelloMassimo', 'tempoPannello'],
  cooperativa: ['tempoATerra', 'tempoRialzo', 'vitaRialzo', 'protezione', 'rialziDaSolo', 'attesaDaSolo', 'compenso'],
} as const;
const WEAPON = ['danno', 'testa', 'pallettoni', 'dispersione', 'dispersioneMira', 'apertura', 'cadenza', 'caricatore', 'riserva',
  'ricarica', 'automatica', 'gittata', 'spinta', 'costo', 'costoMunizioni', 'rinculo'] as const;

export type WeaponCfg = { id: string; nome: string } & Record<(typeof WEAPON)[number], number>;
export type GameCfg = { [S in keyof typeof CFG]: Record<(typeof CFG)[S][number], number> };
export interface Config { gioco: GameCfg; armi: WeaponCfg[]; mappa: MapJson }

interface Exports {
  memory: WebAssembly.Memory;
  world_ptr(): number;
  offset(f: number): number;
  map_ready(): void;
  join(i: number): void;
  leave(i: number): void;
  away(i: number): void;
  back(i: number): void;
  start_match(seed: number): void;
  step_player(i: number): void;
  tick(): void;
  jump_to_wave(n: number): void;
  animate(dt: number, x: number, z: number): void;
  walkable(x: number, z: number): number;
  sight(ax: number, az: number, bx: number, bz: number): number;
  state_hash(): number;
}

export class Sim {
  readonly map: GameMap;
  readonly x: Exports;
  readonly #base: number;
  readonly #off: Record<Field, number>;

  readonly cmd: Uint32Array;
  readonly cmdPitch: Int32Array;
  /** `players` e `playersU` sono la stessa memoria, letta come decimali o come interi. */
  readonly players: Float32Array;
  readonly playersU: Uint32Array;
  readonly playerBytes: Uint8Array[];
  readonly stats: Uint32Array;
  readonly enemies: { x: Float32Array; z: Float32Array; yaw: Float32Array; hp: Float32Array; max: Float32Array; state: Uint32Array; gen: Uint32Array };
  readonly view: { x: Float32Array; z: Float32Array; yaw: Float32Array; hp: Float32Array; state: Uint32Array; gen: Uint32Array };
  readonly panels: Uint32Array;
  readonly match: Uint32Array;
  readonly matchF: Float32Array;
  readonly shots: Float32Array;
  readonly shotsU: Uint32Array;
  readonly shotN: Uint32Array;
  readonly events: Uint32Array;
  readonly eventsF: Float32Array;
  readonly eventN: Uint32Array;
  readonly blocked: Uint8Array;
  readonly anim: {
    mats: Float32Array; colors: Float32Array; parts: Uint32Array; lightMats: Float32Array; lightColors: Float32Array; lights: Uint32Array;
    sil: Float32Array; silN: Uint32Array; px: Float32Array; pz: Float32Array; pyaw: Float32Array; ppitch: Float32Array; pshow: Uint32Array; pcolor: Float32Array;
  };

  private constructor(x: Exports, cfg: Config, visita: boolean) {
    this.x = x;
    this.#base = x.world_ptr();
    this.#off = Object.fromEntries(FIELDS.map((f, i) => [f, x.offset(i)])) as Record<Field, number>;
    const o = this.#off;
    if (x.offset(FIELDS.length) !== 0xffffffff && x.offset(FIELDS.length) !== -1) throw new Error('sim.wasm e sim.ts non sono allineati');
    if (o.joined - o.players !== PLAYER_WORDS * 4 * MAX_PLAYERS) throw new Error('Player: sim.wasm e sim.ts non sono allineati');

    const f = (k: Field, n: number) => new Float32Array(x.memory.buffer, this.#base + o[k], n);
    const u = (k: Field, n: number) => new Uint32Array(x.memory.buffer, this.#base + o[k], n);

    // Configurazione.
    const values = (Object.keys(CFG) as (keyof typeof CFG)[]).flatMap((s) => CFG[s].map((k) => number((cfg.gioco[s] as Record<string, number>)[k], `${s}.${k}`)));
    if (values.length * 4 !== o.weapons - o.cfg) throw new Error('Cfg: sim.wasm e sim.ts non sono allineati');
    f('cfg', values.length).set(values);
    const weapons = f('weapons', WEAPON.length * 9);
    cfg.armi.forEach((a, i) => WEAPON.forEach((k, j) => { weapons[(i + 1) * WEAPON.length + j] = number(a[k], `${a.id}.${k}`); }));

    // Mappa.
    const map = this.map = buildMap(cfg.mappa, visita);
    if (map.boxes.length > 512 || map.openings.length > 32 || map.racks.length > 8) throw new Error('mappa troppo grande per il core');
    const boxes = f('boxes', map.boxes.length * 7), flags = u('boxes', map.boxes.length * 7);
    map.boxes.forEach((b, i) => { boxes.set([b.x1, b.z1, b.x2, b.z2, b.y1, b.y2], i * 7); flags[i * 7 + 6] = b.flags; });
    const open = f('open', map.openings.length * 6), openU = u('open', map.openings.length * 6);
    map.openings.forEach((g, i) => { open.set([g.x, g.z, g.nx, g.nz, g.half], i * 6); openU[i * 6 + 5] = Number(g.active); });
    const racks = f('racks', map.racks.length * 3), racksU = u('racks', map.racks.length * 3);
    map.racks.forEach((r, i) => {
      racks.set([r.x, r.z], i * 3);
      racksU[i * 3 + 2] = cfg.armi.findIndex((a) => a.id === r.arma) + 1;
      if (!racksU[i * 3 + 2]) throw new Error(`arma sconosciuta: ${r.arma}`);
    });
    f('spawn', 8).set(map.spawns.flat());
    u('mapN', 4).set([map.boxes.length, map.boxes.filter((b) => b.flags & 1).length, map.openings.length, map.racks.length]);
    x.map_ready();

    this.cmd = u('cmd', MAX_PLAYERS * 4);
    this.cmdPitch = new Int32Array(x.memory.buffer, this.#base + o.cmd, MAX_PLAYERS * 4);
    this.players = f('players', MAX_PLAYERS * PLAYER_WORDS);
    this.playersU = u('players', MAX_PLAYERS * PLAYER_WORDS);
    this.playerBytes = Array.from({ length: MAX_PLAYERS }, (_, i) => new Uint8Array(x.memory.buffer, this.#base + o.players + i * PLAYER_WORDS * 4, PLAYER_WORDS * 4));
    this.stats = u('stats', MAX_PLAYERS * STATS.length);
    this.enemies = { x: f('ex', MAX_ENEMIES), z: f('ez', MAX_ENEMIES), yaw: f('eyaw', MAX_ENEMIES), hp: f('ehp', MAX_ENEMIES), max: f('emax', MAX_ENEMIES), state: u('estate', MAX_ENEMIES), gen: u('egen', MAX_ENEMIES) };
    this.view = { x: f('vx', MAX_ENEMIES), z: f('vz', MAX_ENEMIES), yaw: f('vyaw', MAX_ENEMIES), hp: f('vhp', MAX_ENEMIES), state: u('vstate', MAX_ENEMIES), gen: u('vgen', MAX_ENEMIES) };
    this.panels = u('panels', map.openings.length);
    this.match = u('match', 13);
    this.matchF = f('match', 13);
    this.shots = f('shots', 16 * 5);
    this.shotsU = u('shots', 16 * 5);
    this.shotN = u('shotN', 1);
    this.events = u('events', 256 * EVENT_WORDS);
    this.eventsF = f('events', 256 * EVENT_WORDS);
    this.eventN = u('eventN', 1);
    this.blocked = new Uint8Array(x.memory.buffer, this.#base + o.blocked, 160 * 84);
    const bodies = MAX_ENEMIES + MAX_PLAYERS;
    this.anim = {
      mats: f('mats', bodies * 11 * 16), colors: f('colors', bodies * 11 * 3), parts: u('parts', 1),
      lightMats: f('lightMats', MAX_ENEMIES * 9 * 16), lightColors: f('lightColors', MAX_ENEMIES * 9 * 3), lights: u('lights', 1),
      sil: f('sil', 12 * 4), silN: u('silN', 1), px: f('px', 4), pz: f('pz', 4), pyaw: f('pyaw', 4), ppitch: f('ppitch', 4), pshow: u('pshow', 4), pcolor: f('pcolor', 12),
    };
  }

  static async load(wasm: BufferSource, cfg: Config, visita = false): Promise<Sim> {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Sim(instance.exports as unknown as Exports, cfg, visita);
  }

  /** Scrive un comando. `yaw` e `pitch` sono già interi, `view` è l'istante mostrato (tick × 16). */
  command(i: number, buttons: number, yaw: number, pitch: number, view: number): void {
    this.cmd[i * 4] = buttons;
    this.cmd[i * 4 + 1] = yaw;
    this.cmdPitch[i * 4 + 2] = pitch;
    this.cmd[i * 4 + 3] = view;
  }
  hash(): number { return this.x.state_hash() >>> 0; }
}

function number(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`config: manca il numero ${name}`);
  return v;
}

/** Partita finta con comandi pseudo-casuali: Node e browser devono dare la stessa impronta. */
export function replayHash(sim: Sim, steps: number): number {
  let rng = 0x2545f491;
  sim.match[M.authority] = 1;
  for (let i = 0; i < MAX_PLAYERS; i++) sim.x.join(i);
  sim.x.start_match(99);
  for (let t = 0; t < steps; t++) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if ((t + i * 7) % 20 === 0) {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
        sim.command(i, rng & 0x7ff, rng >>> 16, ((rng >>> 8) & 4095) - 2048, sim.match[M.tick]! * 16);
      }
      sim.x.step_player(i);
    }
    sim.x.tick();
    sim.eventN[0] = 0;
    if (sim.match[M.phase] === PHASE.OVER) sim.x.start_match(t);
  }
  return sim.hash();
}
