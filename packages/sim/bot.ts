// Giocatore automatico per le prove: si difende, ripara, compra e gira intorno all'albero.
// Non deve essere bravo, deve esercitare tutte le regole allo stesso modo ogni volta.
import { BTN, EYE, LIFE, M, MAX_ENEMIES, MAX_PLAYERS, P, PANELS, PLAYER_WORDS, ST, TAU, type Sim } from './sim.ts';

const GW = 160, GH = 84, CELL = 0.4, ORIGIN = -1;
const cell = (x: number, z: number) => Math.floor((z - ORIGIN) / CELL) * GW + Math.floor((x - ORIGIN) / CELL);

export class Bot {
  readonly #sim: Sim;
  readonly #i: number;
  #yaw = 0;
  #t = 0;
  #turn = 1;
  #paths = new Map<number, Uint16Array>();
  #ring: [number, number][];

  constructor(sim: Sim, i: number) {
    this.#sim = sim;
    this.#i = i;
    this.#t = i * 17;
    const [x, z] = sim.map.tree;
    this.#ring = Array.from({ length: 8 }, (_, k) => [x + Math.cos((k / 8) * TAU) * 2.3, z + Math.sin((k / 8) * TAU) * 3.4]);
  }

  /** Distanze verso una meta, calcolate una volta sola. */
  #field(goal: number): Uint16Array {
    let f = this.#paths.get(goal);
    if (f) return f;
    f = new Uint16Array(GW * GH).fill(65535);
    const queue = [goal];
    f[goal] = 0;
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h]!;
      for (const s of [1, -1, GW, -GW]) {
        const n = c + s;
        if (n >= 0 && n < f.length && !this.#sim.blocked[n] && f[n] === 65535) { f[n] = f[c]! + 1; queue.push(n); }
      }
    }
    if (this.#paths.size > 64) this.#paths.clear(); // i compagni cadono ovunque
    this.#paths.set(goal, f);
    return f;
  }

  #toward(x: number, z: number, gx: number, gz: number): [number, number] {
    if (Math.hypot(gx - x, gz - z) < 0.5) return [gx - x, gz - z];
    const f = this.#field(cell(gx, gz)), c = cell(x, z);
    let best = c;
    for (const s of [1, -1, GW, -GW, GW + 1, GW - 1, 1 - GW, -1 - GW]) {
      const diagonal = Math.abs(s) !== 1 && Math.abs(s) !== GW;
      if (diagonal && (this.#sim.blocked[c + (s > 0 ? GW : -GW)] || this.#sim.blocked[c + s - (s > 0 ? GW : -GW)])) continue;
      if (f[c + s]! < f[best]!) best = c + s;
    }
    return [((best % GW) + 0.5) * CELL + ORIGIN - x, (Math.floor(best / GW) + 0.5) * CELL + ORIGIN - z];
  }

  /** Decide e scrive il comando di questo tick. */
  think(): void {
    const { players: f, playersU: u, enemies: e, map } = this.#sim;
    const b = this.#i * PLAYER_WORDS;
    const x = f[b + P.x]!, z = f[b + P.z]!;
    this.#t++;
    let buttons = 0, pitch = 0;
    let target = -1, best = 1e9, threat = 1e9;
    for (let k = 0; k < MAX_ENEMIES; k++) {
      if (e.state[k] === ST.FREE) continue;
      const d = Math.hypot(e.x[k]! - x, e.z[k]! - z);
      if (e.state[k]! >= ST.CLIMB) threat = Math.min(threat, d);
      const score = d + (e.state[k]! >= ST.CLIMB ? 0 : 8);
      if (score < best && d < 16 && this.#sim.x.sight(x, z, e.x[k]!, e.z[k]!)) { best = score; target = k; }
    }

    const slot = u[b + P.slot]!;
    const ammo = u[b + P.mag + slot]! + u[b + P.reserve + slot]!;
    const kwh = u[b + P.kwh]!;
    const rack = (arma: string) => map.racks.find((r) => r.arma === arma)!;
    let go: [number, number] | null = null;
    // Un compagno a terra viene prima di tutto, se non c'è un Brinato addosso.
    let mate = -1, far = 30;
    for (let k = 0; k < MAX_PLAYERS; k++) {
      const m = k * PLAYER_WORDS, d = Math.hypot(f[m + P.x]! - x, f[m + P.z]! - z);
      if (k !== this.#i && u[m + P.alive] === LIFE.DOWN && d < far) { far = d; mate = k; }
    }
    if (mate >= 0 && threat > (far < 1.4 ? 1.7 : 3)) {
      if (far < 1.4) { this.#sim.command(this.#i, BTN.USE, Math.round((((this.#yaw % TAU) + TAU) % TAU / TAU) * 65536) & 0xffff, 0, this.#sim.match[M.tick]! * 16); return; }
      go = [f[mate * PLAYER_WORDS + P.x]!, f[mate * PLAYER_WORDS + P.z]!];
    } else if (kwh >= 500 && !u[b + P.weapon + 1] && threat > 7) go = this.#shop(rack('schiaccianoci'), x, z);
    else if (ammo < 25 && kwh >= 150 && u[b + P.weapon + slot] === 1) go = this.#shop(rack('fusibile'), x, z);
    if (ammo === 0 && u[b + P.weapon + (1 - slot)] && this.#t % 40 === 0) buttons |= BTN.SWAP;

    if (threat < (mate >= 0 ? 3 : 4.5)) {
      // Gira intorno all'albero, allontanandosi dal più vicino.
      let k = 0;
      this.#ring.forEach(([rx, rz], n) => { if (Math.hypot(rx - x, rz - z) < Math.hypot(this.#ring[k]![0] - x, this.#ring[k]![1] - z)) k = n; });
      if (threat < 1.6 && this.#t % 90 === 0) this.#turn = -this.#turn;
      go = this.#ring[(k + this.#turn * 2 + 8) % 8]!;
      if (threat < 1.5 && f[b + P.melee] === 0) buttons |= BTN.MELEE;
    } else if (!go) {
      let near = 1e9;
      map.openings.forEach((g, o) => {
        const d = Math.hypot(g.x - x, g.z - z);
        if (g.active && this.#sim.panels[o]! < PANELS && d < near) { near = d; go = [g.x + g.nx * 0.95, g.z + g.nz * 0.95]; }
      });
      if (near < 1.8) buttons |= BTN.USE;
    }

    // Mira con un errore che cambia piano, e gira a velocità umana.
    let want = this.#yaw;
    if (target >= 0) {
      const dx = e.x[target]! - x, dz = e.z[target]! - z, d = Math.hypot(dx, dz);
      const wobble = Math.sin(this.#t * 0.11 + this.#i * 2) * 0.035;
      want = Math.atan2(-dx, -dz) + wobble;
      pitch = Math.atan2(1.42 + Math.sin(this.#t * 0.07) * 0.22 - EYE, d);
    } else if (go) want = Math.atan2(-(go[0] - x), -(go[1] - z));
    let turn = want - this.#yaw;
    turn -= Math.round(turn / TAU) * TAU;
    this.#yaw += Math.max(-0.12, Math.min(0.12, turn));
    if (target >= 0 && Math.abs(turn) < 0.12) {
      if (this.#t % 14 < 2) buttons |= BTN.FIRE;
      if (threat > 6) buttons |= BTN.AIM;
    }

    if (go) {
      const [dx, dz] = this.#toward(x, z, go[0], go[1]);
      const s = Math.sin(this.#yaw), c = Math.cos(this.#yaw);
      const fwd = -dx * s - dz * c, right = dx * c - dz * s, l = Math.hypot(dx, dz) || 1;
      if (Math.hypot(go[0] - x, go[1] - z) > 0.3) {
        if (fwd > l * 0.38) buttons |= BTN.FWD; else if (fwd < -l * 0.38) buttons |= BTN.BACK;
        if (right > l * 0.38) buttons |= BTN.RIGHT; else if (right < -l * 0.38) buttons |= BTN.LEFT;
      }
      if (target < 0) buttons |= BTN.SPRINT;
    }
    const yaw = Math.round((((this.#yaw % TAU) + TAU) % TAU / TAU) * 65536) & 0xffff;
    this.#sim.command(this.#i, buttons, yaw, Math.round((pitch / TAU) * 65536), this.#sim.match[M.tick]! * 16);
    if (buttons & BTN.USE && this.#t % 2) this.#sim.cmd[this.#i * 4]! &= ~(threat < 4.5 ? BTN.USE : 0);
  }

  #shop(r: { x: number; z: number; nx: number; nz: number }, x: number, z: number): [number, number] {
    if (Math.hypot(r.x - x, r.z - z) < 1.5) this.#sim.playersU[this.#i * PLAYER_WORDS + P.prev]! &= ~BTN.USE, this.#buy = true;
    return [r.x + r.nx * 0.8, r.z + r.nz * 0.8];
  }
  #buy = false;
  /** Preme «usa» se il pensiero di prima lo ha portato davanti a una rastrelliera. */
  finish(): void {
    if (this.#buy) this.#sim.cmd[this.#i * 4]! |= BTN.USE;
    this.#buy = false;
  }
}
