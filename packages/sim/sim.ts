// Caricatore del core WASM, uguale per server e client.
// Gli scostamenti ripetono l'ordine dei campi di `World` in crates/sim/src/lib.rs.

export const MAX_PLAYERS = 4;
export const TICK_HZ = 60;
export const BTN = { FWD: 1, BACK: 2, LEFT: 4, RIGHT: 8, SPRINT: 16 } as const;

const OFF = { buttons: 0, yaw: 4, active: 8, px: 12, pz: 16, vx: 20, vz: 24, stamina: 28, cfg: 32 } as const;
const WORDS = 38;

export interface PlayerConfig {
  camminata: number;
  scatto: number;
  durataScatto: number;
  recuperoScatto: number;
  accelerazione: number;
  raggio: number;
}

interface Exports {
  memory: WebAssembly.Memory;
  world_ptr(): number;
  world_words(): number;
  boxes_ptr(): number;
  boxes_len(): number;
  join(i: number): void;
  leave(i: number): void;
  step_player(i: number): void;
  state_hash(): number;
}

export class Sim {
  readonly buttons: Uint32Array;
  readonly yaw: Uint32Array;
  readonly active: Uint32Array;
  readonly px: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vz: Float32Array;
  readonly stamina: Float32Array;
  /** Volumi della stanza: x1, z1, x2, z2, altezza. */
  readonly boxes: Float32Array;
  readonly #x: Exports;

  private constructor(x: Exports, cfg: PlayerConfig) {
    if (x.world_words() !== WORDS) throw new Error('sim.wasm e sim.ts non sono allineati: ricompila');
    this.#x = x;
    const buf = x.memory.buffer;
    const base = x.world_ptr();
    const u = (o: number) => new Uint32Array(buf, base + o * 4, MAX_PLAYERS);
    const f = (o: number) => new Float32Array(buf, base + o * 4, MAX_PLAYERS);
    this.buttons = u(OFF.buttons);
    this.yaw = u(OFF.yaw);
    this.active = u(OFF.active);
    this.px = f(OFF.px);
    this.pz = f(OFF.pz);
    this.vx = f(OFF.vx);
    this.vz = f(OFF.vz);
    this.stamina = f(OFF.stamina);
    this.boxes = new Float32Array(buf, x.boxes_ptr(), x.boxes_len() * 5);
    new Float32Array(buf, base + OFF.cfg * 4, 6).set([
      cfg.camminata, cfg.scatto, cfg.durataScatto, cfg.recuperoScatto, cfg.accelerazione, cfg.raggio,
    ]);
  }

  static async load(wasm: BufferSource, cfg: PlayerConfig): Promise<Sim> {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    return new Sim(instance.exports as unknown as Exports, cfg);
  }

  join(i: number): void { this.#x.join(i); }
  leave(i: number): void { this.#x.leave(i); }
  step(i: number): void { this.#x.step_player(i); }
  hash(): number { return this.#x.state_hash() >>> 0; }
}

/** Partita finta con comandi pseudo-casuali: Node e browser devono dare la stessa impronta. */
export function replayHash(sim: Sim, steps: number): number {
  let rng = 0x2545f491;
  for (let i = 0; i < MAX_PLAYERS; i++) sim.join(i);
  for (let t = 0; t < steps; t++) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if ((t + i * 7) % 20 === 0) {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
        sim.buttons[i] = rng & 31;
        sim.yaw[i] = rng >>> 16;
      }
      sim.step(i);
    }
  }
  return sim.hash();
}
