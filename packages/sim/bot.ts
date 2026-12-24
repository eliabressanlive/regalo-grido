// Giocatore automatico per le prove: si difende, ripara, compra, apre la sede e gira in cerchio.
// Non deve essere bravo, deve esercitare tutte le regole allo stesso modo ogni volta.
import { FLOOR_H, POINT, type Spot } from './mappa.ts';
import { BTN, EYE, LIFE, M, MAX_ENEMIES, MAX_PLAYERS, P, PANELS, PHASE, PLAYER_WORDS, S, SAME_FLOOR, ST, TAU, USE, type Sim } from './sim.ts';

const GW = 184, GH = 100, PLAN = GW * GH, CELL = 0.4, ORIGIN = -5;
const plan = (x: number, z: number) => Math.floor((z - ORIGIN) / CELL) * GW + Math.floor((x - ORIGIN) / CELL);
const NEAR = [1, -1, GW, -GW];

/** Strade sui due piani, uguali per tutti i bot della stessa partita. */
class Roads {
  readonly #sim: Sim;
  readonly #stair = new Uint8Array(PLAN).fill(255);
  readonly #jump: [number, number];
  #paths = new Map<number, Uint16Array>();
  #gates = -1;
  constructor(sim: Sim) {
    this.#sim = sim;
    const [x1, z1, x2, z2, mid] = sim.map.stairs, [ax, az, bx, bz] = sim.map.jump;
    for (let c = 0; c < PLAN; c++) {
      const [x, z] = this.center(c);
      if (x > x1 && x < x2 && z > z1 && z < z2) this.#stair[c] = z < mid ? 1 : 0;
    }
    this.#jump = [PLAN + plan(ax, az), plan(bx, bz)];
  }
  center(c: number): [number, number] { return [((c % GW) + 0.5) * CELL + ORIGIN, (Math.floor((c % PLAN) / GW) + 0.5) * CELL + ORIGIN]; }
  cell(x: number, z: number, floor: number): number { return floor * PLAN + plan(x, z); }
  #to(c: number, s: number): number {
    const p = (c + s) % PLAN, st = this.#stair[p]!;
    return st === 255 ? c + s : st * PLAN + p;
  }
  #blocked(c: number): boolean { return c < 0 || c >= PLAN * 2 || this.#sim.blocked[c] !== 0; }

  /** Distanze verso una meta, calcolate una volta sola finché non si apre un varco. */
  field(goal: number): Uint16Array {
    if (this.#gates !== this.#sim.site[S.gates]) { this.#gates = this.#sim.site[S.gates]!; this.#paths.clear(); }
    let f = this.#paths.get(goal);
    if (f) return f;
    f = new Uint16Array(PLAN * 2).fill(65535);
    const queue = [goal];
    f[goal] = 0;
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h]!;
      const add = (n: number) => { if (!this.#blocked(n) && f![n] === 65535) { f![n] = f![c]! + 1; queue.push(n); } };
      for (const s of NEAR) add(this.#to(c, s));
      if (c === this.#jump[1]) add(this.#jump[0]);
    }
    if (this.#paths.size > 80) this.#paths.clear(); // i compagni cadono ovunque
    this.#paths.set(goal, f);
    return f;
  }
  /** La cella libera più vicina a un punto: chi sta rasente a un muro è su una cella bloccata. */
  free(c: number): number {
    if (!this.#blocked(c)) return c;
    for (const s of [...NEAR, GW + 1, GW - 1, 1 - GW, -1 - GW]) if (!this.#blocked(this.#to(c, s))) return this.#to(c, s);
    return c;
  }
  steps(x: number, z: number, floor: number, gx: number, gz: number, gf: number): number {
    return this.field(this.free(this.cell(gx, gz, gf)))[this.free(this.cell(x, z, floor))]!;
  }
  toward(x: number, z: number, floor: number, gx: number, gz: number, gf: number): [number, number] {
    if (floor === gf && Math.hypot(gx - x, gz - z) < 0.5) return [gx - x, gz - z];
    const f = this.field(this.free(this.cell(gx, gz, gf))), c = this.free(this.cell(x, z, floor));
    let best = c;
    for (const s of [...NEAR, GW + 1, GW - 1, 1 - GW, -1 - GW]) {
      if (Math.abs(s) !== 1 && Math.abs(s) !== GW) {
        const row = s > 0 ? GW : -GW;
        if (this.#blocked(this.#to(c, row)) || this.#blocked(this.#to(c, s - row))) continue;
      }
      const n = this.#to(c, s);
      if (f[n]! < f[best]!) best = n;
    }
    const [from, land] = this.#jump;
    if ((c === from || best === from) && f[from] === f[land]! + 1) best = land;
    const [tx, tz] = this.center(best);
    return [tx - x, tz - z];
  }
}
const roads = new WeakMap<Sim, Roads>();

interface Goal { x: number; z: number; floor: number; use?: number }

export class Bot {
  readonly #sim: Sim;
  readonly #i: number;
  readonly #roads: Roads;
  #yaw = 0;
  #t = 0;
  #turn = 1;
  #press = false;
  #plan: Goal | null = null;
  #ring: [number, number][];
  /** Punto usato di recente: non ci si torna subito. */
  #done = new Map<string, number>();

  constructor(sim: Sim, i: number) {
    this.#sim = sim;
    this.#i = i;
    this.#t = i * 17;
    if (!roads.has(sim)) roads.set(sim, new Roads(sim));
    this.#roads = roads.get(sim)!;
    const [x, z] = sim.map.tree;
    this.#ring = Array.from({ length: 8 }, (_, k) => [x + Math.cos((k / 8) * TAU) * 2.1, z + Math.sin((k / 8) * TAU) * 3.4]);
  }

  /** Cosa comprare adesso, se conviene. */
  #shop(x: number, z: number, floor: number): Goal | null {
    const { site, map, playersU: u } = this.#sim, b = this.#i * PLAYER_WORDS, kwh = u[b + P.kwh]!, zones = site[S.zones]!;
    const open = (k: number) => (zones >> k & 1) !== 0, wave = this.#sim.match[M.wave]!;
    const front = (s: Spot, use: number, d = 0.75): Goal => ({ x: s.x + s.nx * d, z: s.z + s.nz * d, floor: s.floor, use });
    const weapons = [u[b + P.weapon]!, u[b + P.weapon + 1]!], slot = u[b + P.slot]!, id = weapons[slot]!, up = u[b + P.upgraded + slot]!;
    const dmMode = this.#sim.match[M.mode]! !== 0;
    const rackUsable = (r: { dmOnly?: boolean }) => !r.dmOnly || dmMode;
    const rack = (arma: number) => map.racks.find((r, idx) => rackUsable(r) && this.#sim.weaponIds[idx] === arma);
    const ammo = u[b + P.mag + slot]! + u[b + P.reserve + slot]!, wc = this.#sim.weaponCfg(id, up);
    const here = id ? rack(id) : undefined;
    // Munizioni prima di tutto; poi un'arma vera; poi si apre la sede a turno con i compagni.
    if (here && wc && wc.costoMunizioni > 0 && ammo < (wc.caricatore + wc.riserva) * 0.3 && kwh >= wc.costoMunizioni && open(map.rooms[here.room]!.zone)) return front(here, USE.RACK);
    if (!weapons[1]) {
      const cheap = map.racks
        .map((r, k) => ({ r, w: this.#sim.weaponIds[k]!, c: this.#sim.weapons[this.#sim.weaponIds[k]! - 1]! }))
        .filter(({ r, w, c }) => rackUsable(r) && c.costo > 0 && !weapons.includes(w) && kwh >= c.costo && open(map.rooms[r.room]!.zone))
        .sort((a, c) => a.c.costo - c.c.costo)[0];
      if (cheap) return front(cheap.r, USE.RACK);
    }
    if (wave >= 2) {
      const zone = map.zones.findIndex((q, k) => !open(k) && map.gates.some((g) => g.buy === k + 1 && (open(g.za) || open(g.zb))) && [2, 3, 4, 6, 1, 5].includes(k) && this.#next() === k && q);
      if (zone > 0) {
        const up = zone === map.zones.length - 1, price = up ? Math.min(this.#sim.rata, site[S.due]!) : map.zones[zone]!.costo;
        const g = map.gates.find((q) => q.buy === zone + 1 && (open(q.za) || open(q.zb)))!;
        if (kwh >= price + (up ? 0 : this.#i * 60)) {
          const from = map.rooms[open(g.za) === (map.rooms[g.rooms[0]]!.zone === g.za) ? g.rooms[0] : g.rooms[1]]!;
          const side = g.x1 === g.x2 ? [Math.sign((from.x1 + from.x2) / 2 - g.x), 0] : [0, Math.sign((from.z1 + from.z2) / 2 - g.z)];
          return up ? { x: g.x1 - 0.8, z: g.z, floor: 0, use: USE.GATE } : { x: g.x + side[0]! * 0.75, z: g.z + side[1]! * 0.75, floor: g.floor, use: USE.GATE };
        }
      }
    }
    if (open(1) && !site[S.inverter]) return front(map.points.find((q) => q.kind === POINT.inverter)!, USE.INVERTER);
    if (open(6) && site[S.inverter] && !site[S.grid]) return front(map.points.find((q) => q.kind === POINT.generale)!, USE.MAIN);
    // Un'arma migliore, un badge acceso, il pacco se è in una zona aperta.
    if (kwh >= 1500 && weapons[1] && site[S.gift]! < map.gifts.length && open(map.rooms[map.gifts[site[S.gift]!]!.room]!.zone) && site[S.giftState] === 0 && this.#ready('pacco', 60 * 50)) return front(map.gifts[site[S.gift]!]!, USE.GIFT);
    for (const [k, r] of map.racks.entries()) {
      if (!rackUsable(r)) continue;
      const w = this.#sim.weaponIds[k]!, c = this.#sim.weapons[w - 1]!;
      if (c.costo > 1000 && !weapons.includes(w) && kwh >= c.costo + 300 && !weapons.some((o) => o > 3) && open(map.rooms[r.room]!.zone)) return front(r, USE.RACK);
    }
    for (const q of map.points) if (q.kind === POINT.timbratrice && kwh >= 2600 && ![0, 1, 2].some((k) => u[b + P.badges + k] === q.arg) && u[b + P.badges + 2] === 0) {
      const zone = map.rooms[q.room]!.zone;
      if (open(zone) && site[S.lit]! >> zone & 1) return front(q, USE.BADGE);
    }
    void x; void z; void floor;
    return null;
  }
  /** Prossima zona da aprire: prima l'Ala ovest (Inverter FV), poi verso la scala e il resto. */
  #next(): number { const z = this.#sim.site[S.zones]!; return [1, 2, 3, 4, 6, 5].find((k) => !(z >> k & 1)) ?? -1; }
  #ready(key: string, wait: number): boolean { return this.#t - (this.#done.get(key) ?? -1e9) > wait; }

  /** Decide e scrive il comando di questo tick. */
  think(): void {
    const sim = this.#sim, { players: f, playersU: u, enemies: e, map } = sim, b = this.#i * PLAYER_WORDS;
    const x = f[b + P.x]!, z = f[b + P.z]!, y = f[b + P.y]!, floor = u[b + P.floor]!;
    this.#t++;
    let buttons = 0, pitch = 0, target = -1, best = 1e9, threat = 1e9, crowd = 0;
    for (let k = 0; k < MAX_ENEMIES; k++) {
      if (e.state[k] === ST.FREE) continue;
      const d = Math.hypot(e.x[k]! - x, e.z[k]! - z), level = Math.abs(e.y[k]! - y) < SAME_FLOOR;
      if (e.state[k]! >= ST.CLIMB && level) { threat = Math.min(threat, d); if (d < 7) crowd++; }
      const score = d + (e.state[k]! >= ST.CLIMB ? 0 : 8);
      if (score < best && d < 16 && sim.x.sight(x, y, z, e.x[k]!, e.y[k]!, e.z[k]!)) { best = score; target = k; }
    }

    const slot = u[b + P.slot]!, ammo = u[b + P.mag + slot]! + u[b + P.reserve + slot]!;
    let go: Goal | null = null;
    // Un compagno a terra viene prima di tutto, se non c'è un Brinato addosso.
    let mate = -1, far = 30;
    for (let k = 0; k < MAX_PLAYERS; k++) {
      const m = k * PLAYER_WORDS;
      if (k === this.#i || u[m + P.alive] !== LIFE.DOWN) continue;
      const d = this.#roads.steps(x, z, floor, f[m + P.x]!, f[m + P.z]!, u[m + P.floor]!) * CELL;
      if (d < far) { far = d; mate = k; }
    }
    const quiet = threat > 7 || sim.match[M.phase] === PHASE.PAUSE;
    if (this.#t % 15 === 0 || !quiet) this.#plan = quiet && mate < 0 ? this.#shop(x, z, floor) : null;
    if (sim.site[S.giftState] === 2 && sim.site[S.giftBy] === this.#i && threat > 4) {
      const g = map.gifts[sim.site[S.gift]!]!;
      if (Math.hypot(g.x - x, g.z - z) < 4) this.#plan = { x: g.x + g.nx * 1.1, z: g.z + g.nz * 1.1, floor: g.floor, use: USE.TAKE };
    }
    if (mate >= 0 && threat > (far < 1.6 ? 1.7 : 3)) {
      const m = mate * PLAYER_WORDS;
      if (Math.hypot(f[m + P.x]! - x, f[m + P.z]! - z) < 1.4 && u[m + P.floor] === floor) { sim.command(this.#i, BTN.USE, this.#angle(), 0, sim.match[M.tick]! * 16); return; }
      go = { x: f[m + P.x]!, z: f[m + P.z]!, floor: u[m + P.floor]! };
    } else if (this.#plan) go = this.#plan;
    if (ammo === 0 && u[b + P.weapon + (1 - slot)] && this.#t % 40 === 0) buttons |= BTN.SWAP;

    let useIt = false;
    if (go?.use && floor === go.floor && Math.hypot(go.x - x, go.z - z) < 1.1) {
      const [kind] = sim.target(this.#i);
      useIt = kind === go.use && this.#t % 12 === 0;
      if (useIt && kind === USE.GIFT) this.#done.set('pacco', this.#t);
    }

    if (threat < (mate >= 0 ? 3 : 4.5)) {
      // Gira in cerchio, allontanandosi dal più vicino: intorno all'albero, o su un anello di stanze.
      if (threat < 1.6 && this.#t % 90 === 0) this.#turn = -this.#turn;
      const loop = this.#loop(x, z, floor);
      let k = 0;
      loop.forEach(([rx, rz], n) => { if (Math.hypot(rx - x, rz - z) < Math.hypot(loop[k]![0] - x, loop[k]![1] - z)) k = n; });
      const [gx, gz] = loop[(k + this.#turn * (loop === this.#ring ? 2 : 1) + loop.length) % loop.length]!;
      go = { x: gx, z: gz, floor };
      if (threat < 1.5 && f[b + P.melee] === 0) buttons |= BTN.MELEE;
      if (crowd > 6) this.#emergency(x, z, floor);
    } else if (!go) {
      let near = 45;
      map.openings.forEach((g, o) => {
        if (g.sky || !(sim.site[S.zones]! >> g.zone & 1) || sim.panels[o]! >= PANELS) return;
        const d = this.#roads.steps(x, z, floor, g.x + g.nx * 0.95, g.z + g.nz * 0.95, 0) * CELL;
        if (d < near) { near = d; go = { x: g.x + g.nx * 0.95, z: g.z + g.nz * 0.95, floor: 0 }; }
      });
      if (near < 1.8) buttons |= BTN.USE;
    }

    // Mira con un errore che cambia piano, e gira a velocità umana.
    let want = this.#yaw;
    if (go?.use && threat > 5 && floor === go.floor && Math.hypot(go.x - x, go.z - z) < 1.2) want = this.#facing(x, z, floor, go);
    else if (target >= 0) {
      const dx = e.x[target]! - x, dz = e.z[target]! - z, d = Math.hypot(dx, dz);
      want = Math.atan2(-dx, -dz) + Math.sin(this.#t * 0.11 + this.#i * 2) * 0.035;
      pitch = Math.atan2(e.y[target]! - y + 1.42 + Math.sin(this.#t * 0.07) * 0.22 - EYE, d);
    } else if (go) want = Math.atan2(-(go.x - x), -(go.z - z));
    let turn = want - this.#yaw;
    turn -= Math.round(turn / TAU) * TAU;
    this.#yaw += Math.max(-0.12, Math.min(0.12, turn));
    const wid = u[b + P.weapon + slot]!;
    if (target >= 0 && Math.abs(turn) < 0.12 && wid) {
      const wc = sim.weaponCfg(wid, u[b + P.upgraded + slot]!)!;
      const td = Math.hypot(e.x[target]! - x, e.z[target]! - z);
      if (td <= wc.gittata && !(wc.surriscalda > 0 && f[b + P.overheated]! > 0)) {
        if (wc.automatica ? this.#t % 40 < 24 : this.#t % 14 < 2) buttons |= BTN.FIRE;
      } else if (u[b + P.weapon + (1 - slot)] && this.#t % 30 === 0) {
        buttons |= BTN.SWAP;
      }
      if (threat > 6 && wc.gittata > 6) buttons |= BTN.AIM;
    }

    if (go) {
      const [dx, dz] = this.#roads.toward(x, z, floor, go.x, go.z, go.floor);
      const s = Math.sin(this.#yaw), c = Math.cos(this.#yaw), fwd = -dx * s - dz * c, right = dx * c - dz * s, l = Math.hypot(dx, dz) || 1;
      if (floor !== go.floor || Math.hypot(go.x - x, go.z - z) > 0.3) {
        if (fwd > l * 0.38) buttons |= BTN.FWD; else if (fwd < -l * 0.38) buttons |= BTN.BACK;
        if (right > l * 0.38) buttons |= BTN.RIGHT; else if (right < -l * 0.38) buttons |= BTN.LEFT;
      }
      if (target < 0) buttons |= BTN.SPRINT;
    }
    sim.command(this.#i, buttons, this.#angle(), Math.round((pitch / TAU) * 65536), sim.match[M.tick]! * 16);
    if (buttons & BTN.USE && this.#t % 2) sim.cmd[this.#i * 4]! &= ~(threat < 4.5 ? BTN.USE : 0);
    this.#press = useIt;
  }

  #angle(): number { return Math.round((((this.#yaw % TAU) + TAU) % TAU / TAU) * 65536) & 0xffff; }
  /** Dove guardare per usare una cosa: verso la parete, non verso il punto in cui ci si ferma. */
  #facing(x: number, z: number, floor: number, go: Goal): number {
    const { map, site } = this.#sim;
    const all: { x: number; z: number; floor: number }[] = go.use === USE.RACK ? map.racks : go.use === USE.GATE ? map.gates : go.use === USE.GIFT || go.use === USE.TAKE ? [map.gifts[site[S.gift]!]!] : map.points;
    let best: { x: number; z: number } = go, far = 3;
    for (const q of all) { const d = Math.hypot(q.x - go.x, q.z - go.z); if (q.floor === floor && d < far) { far = d; best = q; } }
    return Math.atan2(-(best.x - x), -(best.z - z));
  }
  /** Anello su cui scappare: l'albero se si è nell'atrio, altrimenti il giro di stanze più vicino. */
  #loop(x: number, z: number, floor: number): [number, number][] {
    const [tx, tz] = this.#sim.map.tree;
    if (floor === 0 && (Math.hypot(tx - x, tz - z) < 12 || !(this.#sim.site[S.zones]! >> 2 & 1))) return this.#ring;
    return LOOPS[floor === 1 ? 1 : 0]!;
  }
  /** In mezzo alla folla: luminarie o albero, se sono a portata. */
  #emergency(x: number, z: number, floor: number): void {
    for (const q of this.#sim.map.points) if (q.kind === POINT.trappola && q.arg < 2 && q.floor === floor && Math.hypot(q.x - x, q.z - z) < 1.5 && this.#t % 20 === 0) this.#press = true;
  }
  /** Preme «usa» se il pensiero di prima lo ha portato davanti a qualcosa. */
  finish(): void {
    if (this.#press) {
      this.#sim.playersU[this.#i * PLAYER_WORDS + P.prev]! &= ~BTN.USE;
      this.#sim.cmd[this.#i * 4]! |= BTN.USE;
    }
    this.#press = false;
  }
}
/** Giri di stanze, in metri già scalati: est (T12, T13, T14) e primo piano (P3, P6, P8, P9, P7). */
const LOOPS: [number, number][][] = [
  [[27, 12], [34, 12], [38.2, 14.6], [33.4, 20.7], [28, 15.5]],
  [[38, 13.3], [46.2, 8.6], [34.6, 8.6], [29, 9.7], [30.5, 15], [33.3, 17], [41, 17]],
];
void FLOOR_H;
