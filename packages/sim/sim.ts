// Caricatore del core WASM, uguale per server, client e prove.
import { buildMap, type GameMap, type MapJson } from './mappa.ts';

export const MAX_PLAYERS = 10;
export const TEAM_MAX = 5;
export const TEAM_NAMES = ['Squadra Rossa', 'Squadra Blu'] as const;
export const TEAM_SHORT = ['Rossa', 'Blu'] as const;
export const TEAM_COLORS = ['#e84855', '#3b9eff'] as const;
export const MAX_ENEMIES = 64;
/** Ossa di un Brinato: le stesse di scripts/brinati.ts e crates/sim/src/foe_data.rs. */
export const FOE_BONES = 21;
/** Ossa di un giocatore (0..11 corpo, 12 matrice mondo arma): le stesse di anim.rs e skin.ts. */
export const PLAYER_BONES = 13;
export const MAX_GRENADES = 8;
export const GRENADE_WORDS = 13;
export const TICK_HZ = 60;
export const EYE = 1.65;
export const EYE_CROUCH = 1.05;
export const EYE_SLIDE = 0.90;
export const EYE_DOWN = 0.6;
export const LIFE = { DEAD: 0, UP: 1, DOWN: 2 } as const;
export const PANELS = 5;
export const USE_RANGE = 1.7;
export const TAU = Math.PI * 2;
export const BTN = {
  FWD: 1, BACK: 2, LEFT: 4, RIGHT: 8, SPRINT: 16, FIRE: 32, AIM: 64, RELOAD: 128, USE: 256, MELEE: 512, SWAP: 1024, JUMP: 2048, GRENADE: 4096, CROUCH: 8192,
} as const;
export const PHASE = { IDLE: 0, PAUSE: 1, WAVE: 2, OVER: 3 } as const;
export const MODE = { BRINATI: 0, DEATHMATCH: 1, TEAM_DEATHMATCH: 2, GUN_GAME: 3 } as const;
/** Giocatori contro giocatori: tutte tranne Brinati. */
export const isDmModeId = (m: number) => m !== MODE.BRINATI;
export const ST = { FREE: 0, OUTSIDE: 1, TEAR: 2, CLIMB: 3, CHASE: 4, WINDUP: 5, RECOVER: 6, DROP: 7, LUNGE: 8, CHANT: 9 } as const;
export const KIND = { BRINATO: 0, FOLATA: 1, ZAMPOGNARO: 2 } as const;
export const EV = {
  SHOT: 1, HIT: 2, HURT: 3, TORN: 4, FIXED: 5, WAVE: 6, CLEAR: 7, DEAD: 8, OVER: 9, WINDUP: 10, BUY: 11, MELEE: 12, DENY: 13, DOWN: 14, UP: 15,
  OPEN: 16, PAID: 17, GLASS: 18, POWER: 19, GRID: 20, STORM: 21, GIFT: 22, TAKE: 23, BADGE: 24, TRAP: 25, SKY: 27, REFUSE: 28, CHANT: 29,
  THROW: 30, BOUNCE: 31, BOOM: 32, INVERTER: 33, DROP_SPAWN: 34, DROP_TAKE: 35,
  SNOC_START: 36, SNOC_READY: 37, SNOC_TAKE: 38, OVERHEAT: 39, RESPAWN: 40, WEAPON_DROP: 41, WEAPON_TAKE: 42, LADDER: 43,
} as const;
export const MAX_DROPS = 4;
export const MAX_WEAPON_DROPS = 16;
export const WEAPON_DROP_WORDS = 9;
/** Posti della scala nel core: `MAX_WEAPONS`. */
const MAX_LADDER = 16;
/** Navate del tetto nel core. */
const MAX_NAVES = 4;
/** La torcia come causa di un'uccisione e come ultimo posto della scala: `player::TORCH`. */
export const TORCH = 20;
export const WD = { x: 0, y: 1, z: 2, ttl: 3, floor: 4, weapon: 5, upgraded: 6, mag: 7, reserve: 8 } as const;
export const DROP = { NONE: 0, INSTA: 1, AMMO: 2, DOUBLE: 3 } as const;
/** Cosa si può usare: `what` in site.rs. */
export const USE = { NONE: 0, RACK: 1, GATE: 2, MAIN: 3, SWITCH: 4, BADGE: 5, TRAP: 6, GIFT: 8, TAKE: 9, GRENADE: 10, INVERTER: 11, SNOC: 12, SNOC_TAKE: 13, WEAPON_DROP: 14 } as const;
export const REFUSED = [
  '', 'Qui non c\'è corrente', 'Non è ancora pronto', 'Hai già tre badge',
  'Prima va attivato il quadro generale, al primo piano', 'Prima avvia l\'Inverter FV nell\'Ala ovest (sala Prodotto)',
  'SNOCUTRICE occupata', 'Arma già potenziata', 'Nessuna arma in mano',
] as const;
/** Oltre questa differenza di quota si è su due piani diversi. */
export const SAME_FLOOR = 1.5;

/** Stesso ordine di `offset` in crates/sim/src/lib.rs. L'ultimo è la dimensione totale. */
const FIELDS = [
  'cfg', 'weapons', 'mapN', 'boxes', 'open', 'racks', 'spawn', 'cmd', 'players', 'joined', 'stats',
  'ex', 'ez', 'eyaw', 'ehp', 'emax', 'estate', 'egen', 'vx', 'vz', 'vyaw', 'vhp', 'vstate', 'vgen',
  'panels', 'match', 'shots', 'shotN', 'events', 'eventN', 'mats', 'colors', 'parts', 'lightMats', 'lightColors', 'lights',
  'sil', 'silN', 'px', 'pz', 'pyaw', 'ppitch', 'pshow', 'pcolor', 'blocked', 'field',
  'rooms', 'gates', 'points', 'gifts', 'zoneCost', 'stairs', 'hole', 'jump', 'site', 'ey', 'vy', 'py', 'silY', 'eslow',
  'ekind', 'ebuff', 'vkind', 'vbuff', 'boneMats', 'grenades', 'pboneMats', 'pweapon', 'pflags', 'weaponsUp',
  'pvx', 'pvy', 'pvz', 'pvyaw', 'pvalive', 'pvcrouch', 'pthrow', 'wdrops', 'ladder', 'roof', 'size',
] as const;
type Field = (typeof FIELDS)[number];

/** Parole da 32 bit di `Player`, nell'ordine di lib.rs. */
export const P = {
  x: 0, z: 1, vx: 2, vz: 3, stamina: 4, aim: 5, hp: 6, heal: 7, cooldown: 8, reload: 9, swap: 10, melee: 11, bloom: 12,
  fix: 13, runOut: 14, queued: 15, alive: 16, running: 17, slot: 18, weapon: 19, mag: 21, reserve: 23, kwh: 25,
  prev: 26, shots: 27, fixed: 28, yaw: 29, pitch: 30,
  down: 31, help: 32, helpT: 33, safe: 34, helping: 35, lives: 36, auto: 37,
  y: 38, vy: 39, floor: 40, burst: 41, charge: 42, badges: 43, air: 46, grenades: 47, cook: 48, throwT: 49, lifeAt: 50,
  upgraded: 51, heat: 53, overheated: 54, slow: 55, respawn: 56, score: 57, team: 58,
  crouch: 59, slideT: 60, slideCd: 61, slideX: 62, slideZ: 63,
} as const;
export const PLAYER_WORDS = 64;
/** Parole di `Site`: lo stato della sede. */
export const S = {
  zones: 0, lit: 1, gates: 2, paid: 3, due: 4, grid: 5, storm: 6, stormT: 7, gift: 8, giftState: 9, giftT: 10, giftBy: 11, giftW: 12,
  trapT: 13, trapWait: 16, switchT: 19, litAt: 27, inverter: 35,
  instaT: 36, doublePts: 37, dropsWave: 38, drops: 39,
  snocState: 59, snocT: 60, snocBy: 61, snocW: 62, snocSlot: 63,
} as const;
export const SITE_WORDS = 64;
export const M = { tick: 0, phase: 1, wave: 2, timer: 3, toSpawn: 4, alive: 5, authority: 10, god: 11, rescued: 12, mode: 13, teamScore: 14, teamLastKill: 16 } as const;
export const STATS = ['uccisioni', 'teste', 'colpi', 'centri', 'pannelli', 'kColpi', 'kUccisioni', 'kTeste', 'kPannelli', 'ferite', 'rialzi', 'cadute', 'spesi', 'ultimaUccisione'] as const;
export const EVENT_WORDS = 6;

const CFG = {
  giocatore: ['camminata', 'scatto', 'durataScatto', 'recuperoScatto', 'accelerazione', 'raggio', 'tempoMira', 'velocitaInMira',
    'daScattoASparo', 'vita', 'attesaCura', 'curaAlSecondo', 'dannoTorcia', 'tempoTorcia', 'portataTorcia', 'altezzaSalto', 'fiatoSalto', 'controlloInAria',
    'velocitaAccovacciato', 'tempoAccovacciato', 'precisioneAccovacciato', 'velocitaScivolata', 'durataScivolata', 'fiatoScivolata'],
  ondate: ['base', 'perOndata', 'perGiocatore', 'vitaIniziale', 'vitaPerOndata', 'ondateLineari', 'crescitaVita', 'pausa',
    'primaPausa', 'intervallo', 'caloIntervallo', 'intervalloMinimo', 'attesaUltimo'],
  nemici: ['lento', 'corsa', 'quotaVeloci', 'ondataVeloci', 'zampognaro', 'ritmo', 'danno', 'anticipo', 'recupero', 'portata', 'tempoPannello', 'tempoScavalco', 'folataOndata', 'zampognaroOndata'],
  economia: ['iniziale', 'colpo', 'uccisione', 'precisione', 'pannello', 'pannelloMassimo', 'tempoPannello'],
  cooperativa: ['tempoATerra', 'tempoRialzo', 'vitaRialzo', 'protezione', 'rialziDaSolo', 'attesaDaSolo', 'compenso'],
  sede: ['rata', 'scalaPerGiocatore', 'pacco', 'tempoPacco', 'attesaPacco', 'zoneAccese', 'zoneInTempesta', 'attesaQuadro', 'ogniTempesta', 'ritardoTempesta',
    'richiamoLuce', 'camminoMassimo', 'trappola', 'attesaTrappola', 'durataLuminarie', 'durataAlbero', 'durataTapparella', 'velocitaRallentato',
    'badgeSicurezza', 'badgeStraordinari', 'badgeSalute', 'rialzoRapido', 'ricaricaRapida', 'snocutrice', 'tempoSnocutrice', 'attesaSnocutrice'],
  granate: ['iniziali', 'massime', 'perOndata', 'costo', 'miccia', 'velocita', 'raggio', 'danno', 'raggioGiocatore', 'dannoGiocatore', 'tempoLancio'],
  deathmatch: ['durata', 'respawn', 'kColpo', 'kUccisione', 'kTesta', 'dannoTorcia', 'dannoGranata', 'raggioGranata', 'dannoTrappola', 'rallentamentoTrappola', 'prezzoArmi', 'durataArmi', 'razzoDiretto'],
} as const;
/** Le stesse voci in fila, com'è fatta `Cfg` nel core. */
const CFG_AT = Object.entries(CFG).flatMap(([part, keys]) => keys.map((k) => `${part}.${k}`));
const WEAPON = ['danno', 'testa', 'pallettoni', 'dispersione', 'dispersioneMira', 'apertura', 'cadenza', 'caricatore', 'riserva',
  'ricarica', 'automatica', 'gittata', 'spinta', 'costo', 'costoMunizioni', 'rinculo',
  'raffica', 'tempoRaffica', 'perfora', 'inchioda', 'cono', 'rallenta', 'solare', 'pacco',
  'esplosione', 'razzo', 'catena', 'raggioCatena', 'surriscalda', 'raffredda', 'frena', 'dannoPvp', 'testaPvp'] as const;

export type WeaponStats = { id: string; nome: string } & Record<(typeof WEAPON)[number], number>;
export type WeaponCfg = WeaponStats & { potenziata?: Partial<Omit<WeaponStats, 'id'>> & { nome: string } };
export type GameCfg = { [S in keyof typeof CFG]: Record<(typeof CFG)[S][number], number> };
/** `scala`: le armi del Gioco delle armi, dalla prima all'ultima. «torcia» è il colpo di torcia. */
export interface Config { gioco: GameCfg; armi: WeaponCfg[]; scala: string[]; mappa: MapJson }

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
  set_mode(m: number): void;
  set_team(i: number, team: number): void;
  step_player(i: number): void;
  tick(): void;
  jump_to_wave(n: number): void;
  animate(dt: number, x: number, y: number, z: number): void;
  walkable(x: number, z: number, floor: number): number;
  /** Quote dei piedi, non degli occhi. */
  sight(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number;
  could_see(a: number, b: number): number;
  open_everything(): void;
  sync_site(gates: number, gift: number): void;
  open_zones(zones: number, lit: number): void;
  use_target(i: number): number;
  ground(x: number, z: number, floor: number): number;
  state_hash(): number;
}

export class Sim {
  readonly map: GameMap;
  readonly weapons: WeaponCfg[];
  readonly weaponsUp: WeaponStats[];
  readonly rata: number;
  /** Numero dell'arma di ogni rastrelliera. */
  readonly weaponIds: number[];
  /** Numeri delle armi del Gioco delle armi, dalla prima all'ultima, compresa `TORCH`. */
  readonly scala: number[];
  readonly x: Exports;
  readonly #cfg: Config;
  readonly #values: Float32Array;
  readonly #arms: Float32Array;
  readonly #armsUp: Float32Array;
  readonly #base: number;
  readonly #off: Record<Field, number>;

  readonly cmd: Uint32Array;
  readonly cmdPitch: Int32Array;
  /** `players` e `playersU` sono la stessa memoria, letta come decimali o come interi. */
  readonly players: Float32Array;
  readonly playersU: Uint32Array;
  readonly playerBytes: Uint8Array[];
  readonly stats: Uint32Array;
  readonly enemies: { x: Float32Array; z: Float32Array; yaw: Float32Array; hp: Float32Array; max: Float32Array; state: Uint32Array; gen: Uint32Array; y: Float32Array; slow: Float32Array; kind: Uint32Array; buff: Float32Array };
  readonly view: { y: Float32Array; x: Float32Array; z: Float32Array; yaw: Float32Array; hp: Float32Array; state: Uint32Array; gen: Uint32Array; kind: Uint32Array; buff: Uint32Array };
  readonly pview: { x: Float32Array; y: Float32Array; z: Float32Array; yaw: Float32Array; alive: Uint32Array; crouch: Float32Array };
  readonly panels: Uint32Array;
  /** Stato della sede, letto come interi o come decimali. */
  readonly site: Uint32Array;
  readonly siteF: Float32Array;
  readonly match: Uint32Array;
  readonly matchF: Float32Array;
  readonly shots: Float32Array;
  readonly shotsU: Uint32Array;
  readonly shotN: Uint32Array;
  readonly events: Uint32Array;
  readonly eventsF: Float32Array;
  readonly eventN: Uint32Array;
  readonly grenades: Float32Array;
  readonly grenadesU: Uint32Array;
  readonly wdrops: Float32Array;
  readonly wdropsU: Uint32Array;
  readonly blocked: Uint8Array;
  readonly anim: {
    mats: Float32Array; colors: Float32Array; parts: Uint32Array; lightMats: Float32Array; lightColors: Float32Array; lights: Uint32Array;
    boneMats: Float32Array; pboneMats: Float32Array;
    /** Secondi che restano al gesto del lancio di ogni compagno. */
    pthrow: Float32Array;
    sil: Float32Array; silN: Uint32Array; px: Float32Array; pz: Float32Array; pyaw: Float32Array; ppitch: Float32Array; pshow: Uint32Array; pcolor: Float32Array;
    pweapon: Uint32Array; pflags: Uint32Array;
    py: Float32Array; silY: Float32Array;
  };

  private constructor(x: Exports, cfg: Config, visita: boolean) {
    this.x = x;
    this.#cfg = cfg;
    this.#base = x.world_ptr();
    this.#off = Object.fromEntries(FIELDS.map((f, i) => [f, x.offset(i)])) as Record<Field, number>;
    const o = this.#off;
    if (x.offset(FIELDS.length) !== 0xffffffff && x.offset(FIELDS.length) !== -1) throw new Error('sim.wasm e sim.ts non sono allineati');
    if (o.match - o.site !== SITE_WORDS * 4) throw new Error('Site: sim.wasm e sim.ts non sono allineati');
    if (o.joined - o.players !== PLAYER_WORDS * 4 * MAX_PLAYERS) throw new Error('Player: sim.wasm e sim.ts non sono allineati');

    const f = (k: Field, n: number) => new Float32Array(x.memory.buffer, this.#base + o[k], n);
    const u = (k: Field, n: number) => new Uint32Array(x.memory.buffer, this.#base + o[k], n);

    // Configurazione.
    const values = (Object.keys(CFG) as (keyof typeof CFG)[]).flatMap((s) => CFG[s].map((k) => number((cfg.gioco[s] as Record<string, number>)[k], `${s}.${k}`)));
    if (values.length * 4 !== o.weapons - o.cfg) throw new Error('Cfg: sim.wasm e sim.ts non sono allineati');
    this.#values = f('cfg', values.length);
    this.#values.set(values);
    const weapons = this.#arms = f('weapons', WEAPON.length * 16);
    const weaponsUp = this.#armsUp = f('weaponsUp', WEAPON.length * 16);
    this.weaponsUp = cfg.armi.map((a) => ({ ...a, ...(a.potenziata ?? {}) }));
    cfg.armi.forEach((a, i) => {
      const up = this.weaponsUp[i]!;
      WEAPON.forEach((k, j) => {
        weapons[(i + 1) * WEAPON.length + j] = number(a[k], `${a.id}.${k}`);
        weaponsUp[(i + 1) * WEAPON.length + j] = number(up[k], `${a.id}.potenziata.${k}`);
      });
    });

    if (cfg.scala.length < 1 || cfg.scala.length > MAX_LADDER) throw new Error(`scala.json: servono da 1 a ${MAX_LADDER} armi`);
    this.scala = cfg.scala.map((id) => (id === 'torcia' ? TORCH : weaponId(cfg, id)));
    u('ladder', MAX_LADDER).set(this.scala);

    // Mappa.
    const map = this.map = buildMap(cfg.mappa), lived = map.rooms.filter((r) => r.over < 0);
    for (const [name, n, most] of [['volumi', map.boxes.length, 768], ['ingressi', map.openings.length, 32], ['rastrelliere', map.racks.length, 16], ['stanze', lived.length, 40],
      ['varchi', map.gates.length, 32], ['punti', map.points.length, 32], ['pacchi', map.gifts.length, 20], ['zone', map.zones.length, 8]] as const) {
      if (n > most) throw new Error(`mappa.json: ${n} ${name}, il core ne tiene ${most}`);
    }
    /** Righe di decimali seguiti da interi, com'è fatta ogni struttura del core. */
    const table = (k: Field, rows: { f: number[]; u: number[] }[]) => {
      const w = rows[0]!.f.length + rows[0]!.u.length, a = f(k, rows.length * w), b = u(k, rows.length * w);
      rows.forEach((r, i) => { a.set(r.f, i * w); b.set(r.u, i * w + r.f.length); });
    };
    table('boxes', map.boxes.map((b) => ({ f: [b.x1, b.z1, b.x2, b.z2, b.y1, b.y2], u: [b.flags, b.flags, b.tag] })));
    table('open', map.openings.map((g) => ({ f: [g.x, g.z, g.nx, g.nz, g.half], u: [0, g.zone, Number(g.sky), Number(g.portone)] })));
    table('racks', map.racks.map((r) => ({ f: [r.x, r.z, r.nx, r.nz], u: [r.floor, weaponId(cfg, r.arma), Number(!!r.dmOnly)] })));
    table('rooms', lived.map((r) => ({ f: [r.x1, r.z1, r.x2, r.z2], u: [r.floor, r.zone] })));
    table('gates', map.gates.map((g) => ({ f: [g.x1, g.z1, g.x2, g.z2], u: [g.floor, g.za, g.zb, g.wave, g.buy, Number(g.shutter)] })));
    table('points', map.points.map((q) => ({ f: [q.x, q.z, q.nx, q.nz], u: [q.floor, q.kind, q.arg, q.room] })));
    table('gifts', map.gifts.map((g) => ({ f: [g.x, g.z, g.nx, g.nz], u: [g.floor, map.rooms[g.room]!.zone] })));
    f('zoneCost', map.zones.length).set(map.zones.map((z) => z.costo));
    f('stairs', 6).set(map.stairs);
    f('hole', 4).set(map.hole);
    f('jump', 4).set(map.jump);
    if (map.roof.z.length > MAX_NAVES + 1) throw new Error(`mappa.json: il core tiene ${MAX_NAVES} navate`);
    f('roof', MAX_NAVES * 4).set(map.roof.z.slice(1).flatMap((z, i) => [map.roof.z[i]!, z, map.roof.eave, map.roof.slope]));
    if (map.spawns.length < 6) throw new Error('mappa.json: servono almeno 6 partenze');
    const spawns = Array.from({ length: MAX_PLAYERS }, (_, i) => map.spawns[i % map.spawns.length]!);
    f('spawn', MAX_PLAYERS * 2).set(spawns.flat());
    u('mapN', 8).set([map.boxes.length, map.boxes.filter((b) => b.flags & 1).length, map.openings.length, map.racks.length, lived.length, map.gates.length, map.points.length, map.gifts.length]);
    this.weapons = cfg.armi;
    this.rata = cfg.gioco.sede.rata;
    this.weaponIds = map.racks.map((r) => weaponId(cfg, r.arma));
    x.map_ready();
    if (visita) x.open_everything();

    this.cmd = u('cmd', MAX_PLAYERS * 4);
    this.cmdPitch = new Int32Array(x.memory.buffer, this.#base + o.cmd, MAX_PLAYERS * 4);
    this.players = f('players', MAX_PLAYERS * PLAYER_WORDS);
    this.playersU = u('players', MAX_PLAYERS * PLAYER_WORDS);
    this.playerBytes = Array.from({ length: MAX_PLAYERS }, (_, i) => new Uint8Array(x.memory.buffer, this.#base + o.players + i * PLAYER_WORDS * 4, PLAYER_WORDS * 4));
    this.stats = u('stats', MAX_PLAYERS * STATS.length);
    this.enemies = { x: f('ex', MAX_ENEMIES), z: f('ez', MAX_ENEMIES), yaw: f('eyaw', MAX_ENEMIES), hp: f('ehp', MAX_ENEMIES), max: f('emax', MAX_ENEMIES), state: u('estate', MAX_ENEMIES), gen: u('egen', MAX_ENEMIES), y: f('ey', MAX_ENEMIES), slow: f('eslow', MAX_ENEMIES), kind: u('ekind', MAX_ENEMIES), buff: f('ebuff', MAX_ENEMIES) };
    this.view = { y: f('vy', MAX_ENEMIES), x: f('vx', MAX_ENEMIES), z: f('vz', MAX_ENEMIES), yaw: f('vyaw', MAX_ENEMIES), hp: f('vhp', MAX_ENEMIES), state: u('vstate', MAX_ENEMIES), gen: u('vgen', MAX_ENEMIES), kind: u('vkind', MAX_ENEMIES), buff: u('vbuff', MAX_ENEMIES) };
    this.pview = { x: f('pvx', MAX_PLAYERS), y: f('pvy', MAX_PLAYERS), z: f('pvz', MAX_PLAYERS), yaw: f('pvyaw', MAX_PLAYERS), alive: u('pvalive', MAX_PLAYERS), crouch: f('pvcrouch', MAX_PLAYERS) };
    this.panels = u('panels', map.openings.length);
    this.site = u('site', SITE_WORDS);
    this.siteF = f('site', SITE_WORDS);
    this.match = u('match', 18);
    this.matchF = f('match', 18);
    this.shots = f('shots', 16 * 5);
    this.shotsU = u('shots', 16 * 5);
    this.shotN = u('shotN', 1);
    this.events = u('events', 256 * EVENT_WORDS);
    this.eventsF = f('events', 256 * EVENT_WORDS);
    this.eventN = u('eventN', 1);
    this.grenades = f('grenades', MAX_GRENADES * GRENADE_WORDS);
    this.grenadesU = u('grenades', MAX_GRENADES * GRENADE_WORDS);
    this.wdrops = f('wdrops', MAX_WEAPON_DROPS * WEAPON_DROP_WORDS);
    this.wdropsU = u('wdrops', MAX_WEAPON_DROPS * WEAPON_DROP_WORDS);
    this.blocked = new Uint8Array(x.memory.buffer, this.#base + o.blocked, 184 * 100 * 2);
    const bodies = MAX_ENEMIES + MAX_PLAYERS;
    this.anim = {
      mats: f('mats', bodies * 11 * 16), colors: f('colors', bodies * 11 * 3), parts: u('parts', 1),
      lightMats: f('lightMats', MAX_ENEMIES * 9 * 16), lightColors: f('lightColors', MAX_ENEMIES * 9 * 3), lights: u('lights', 1),
      boneMats: f('boneMats', MAX_ENEMIES * FOE_BONES * 12), pboneMats: f('pboneMats', MAX_PLAYERS * PLAYER_BONES * 12), pthrow: f('pthrow', MAX_PLAYERS),
      sil: f('sil', 12 * 4), silN: u('silN', 1), px: f('px', MAX_PLAYERS), pz: f('pz', MAX_PLAYERS), pyaw: f('pyaw', MAX_PLAYERS), ppitch: f('ppitch', MAX_PLAYERS), pshow: u('pshow', MAX_PLAYERS), pcolor: f('pcolor', MAX_PLAYERS * 3),
      pweapon: u('pweapon', MAX_PLAYERS), pflags: u('pflags', MAX_PLAYERS),
      py: f('py', MAX_PLAYERS), silY: f('silY', 12),
    };
  }

  static async load(wasm: BufferSource, cfg: Config, visita = false): Promise<Sim> {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Sim(instance.exports as unknown as Exports, cfg, visita);
  }

  /**
   * Un valore di gioco: `gioco.<parte>.<nome>` o `armi.<arma>.<nome>`. Con `v` lo cambia, nel core e nella configurazione.
   * Server e client devono cambiarlo tutti e due, o la predizione sbaglia.
   */
  tune(id: string, v?: number): number {
    const [where, part, key] = id.split('.') as [string, string, string];
    const arm = where === 'armi' ? this.weapons.findIndex((w) => w.id === part) : -1;
    const from = (arm >= 0 ? this.weapons[arm] : where === 'gioco' ? this.#cfg.gioco[part as keyof GameCfg] : undefined) as Record<string, number> | undefined;
    if (typeof from?.[key] !== 'number') throw new Error(`valore sconosciuto: ${id}`);
    if (v !== undefined) {
      const old = from[key];
      from[key] = v;
      if (arm >= 0) {
        const j = WEAPON.indexOf(key as (typeof WEAPON)[number]);
        this.#arms[(arm + 1) * WEAPON.length + j] = v;
        if ((key === 'danno' || key === 'dannoPvp') && old > 0) {
          const up = this.weaponsUp[arm]!;
          up[key] = Math.round(up[key] * (v / old));
          this.#armsUp[(arm + 1) * WEAPON.length + j] = up[key];
        }
      } else this.#values[CFG_AT.indexOf(`${part}.${key}`)] = v;
    }
    return from[key];
  }

  /** Caratteristiche dell'arma `id` (1..N), normale o potenziata dalla SNOCUTRICE. */
  weaponCfg(id: number, upgraded: number): WeaponStats | undefined {
    if (id < 1 || id > this.weapons.length) return undefined;
    return upgraded ? this.weaponsUp[id - 1] : this.weapons[id - 1];
  }

  /** Quanto si paga un'arma alla rastrelliera, o le sue munizioni: nei due Deathmatch meno che in Brinati. */
  rackPrice(w: WeaponStats, ammo: boolean, dm = isDmModeId(this.match[M.mode]!)): number {
    const full = ammo ? w.costoMunizioni : w.costo;
    return dm ? Math.round(full * this.#cfg.gioco.deathmatch.prezzoArmi) : full;
  }

  /** Scrive un comando. `yaw` e `pitch` sono già interi, `view` è l'istante mostrato (tick × 16). */
  command(i: number, buttons: number, yaw: number, pitch: number, view: number): void {
    this.cmd[i * 4] = buttons;
    this.cmd[i * 4 + 1] = yaw;
    this.cmdPitch[i * 4 + 2] = pitch;
    this.cmd[i * 4 + 3] = view;
  }
  /** Cosa userebbe un giocatore premendo «usa»: tipo (`USE`) e indice. */
  target(i: number): [kind: number, index: number] { const t = this.x.use_target(i); return [t >>> 16, t & 0xffff]; }
  hash(): number { return this.x.state_hash() >>> 0; }
}

function weaponId(cfg: Config, id: string): number {
  const i = cfg.armi.findIndex((a) => a.id === id);
  if (i < 0) throw new Error(`arma sconosciuta: ${id}`);
  return i + 1;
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
        sim.command(i, rng & 0x3fff, rng >>> 16, ((rng >>> 8) & 4095) - 2048, sim.match[M.tick]! * 16);
      }
      sim.x.step_player(i);
    }
    sim.x.tick();
    sim.eventN[0] = 0;
    if (sim.match[M.phase] === PHASE.OVER) sim.x.start_match(t);
  }
  return sim.hash();
}
