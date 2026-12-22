// Quali stanze si vedono da un punto, passando per porte e varchi aperti.
// Gira a ogni frame: usa solo tabelle numeriche fisse, così non lascia nulla da raccogliere alla memoria.
import type { GameMap } from '../sim/mappa.ts';

const FULL = Math.PI * 2, STEPS = 512, DEPTH = 8;

export class Sightlines {
  /** 1 se la stanza si vede. */
  readonly seen: Uint8Array;
  readonly #from: Float64Array;
  readonly #to: Float64Array;
  /** Passaggi attraversati per arrivarci con quel cono. */
  readonly #depth: Uint8Array;
  /** Passaggi di ogni stanza: da `first[r]` a `first[r + 1]`. */
  readonly #first: Uint16Array;
  readonly #next: Uint16Array;
  readonly #gate: Int16Array;
  readonly #up: Uint8Array;
  readonly #line: Float64Array;
  /** Coni ancora da seguire: stanza e profondità, inizio e fine. */
  readonly #todo = new Uint16Array(STEPS * 2);
  readonly #cone = new Float64Array(STEPS * 2);

  constructor(map: GameMap) {
    const n = map.rooms.length;
    this.seen = new Uint8Array(n);
    this.#from = new Float64Array(n);
    this.#to = new Float64Array(n);
    this.#depth = new Uint8Array(n);
    const ways = map.rooms.map((_, r) => map.portals.filter((p) => p.a === r || p.b === r)), flat = ways.flatMap((w, r) => w.map((p) => ({ p, next: p.a === r ? p.b : p.a })));
    this.#first = new Uint16Array(n + 1);
    ways.forEach((w, r) => { this.#first[r + 1] = this.#first[r]! + w.length; });
    this.#next = Uint16Array.from(flat, (w) => w.next);
    this.#gate = Int16Array.from(flat, (w) => w.p.gate);
    this.#up = Uint8Array.from(flat, (w) => Number(!!w.p.up));
    this.#line = Float64Array.from(flat.flatMap(({ p }) => [p.x1, p.z1, p.x2, p.z2]));
  }

  /** Riempie `seen` guardando da (x, z) nella stanza `room`, tra gli angoli `from` e `to`. */
  look(room: number, x: number, z: number, from: number, to: number, passable: Uint8Array): void {
    const { seen } = this, F = this.#from, T = this.#to, D = this.#depth, todo = this.#todo, cone = this.#cone, line = this.#line;
    seen.fill(0);
    let n = 1;
    todo[0] = room; todo[1] = 0; cone[0] = from; cone[1] = to;
    while (n > 0) {
      n--;
      const r = todo[n * 2]!, depth = todo[n * 2 + 1]!, lo = cone[n * 2]!, hi = cone[n * 2 + 1]!;
      // Già vista con un cono almeno altrettanto largo e senza fare più strada: non c'è altro da scoprire.
      if (seen[r]) {
        if (lo >= F[r]! && hi <= T[r]! && D[r]! <= depth) continue;
        if (hi - lo >= T[r]! - F[r]!) { F[r] = lo; T[r] = hi; D[r] = depth; }
      } else { seen[r] = 1; F[r] = lo; T[r] = hi; D[r] = depth; }
      if (depth > DEPTH) continue;
      const mid = (lo + hi) / 2;
      for (let k = this.#first[r]!, end = this.#first[r + 1]!; k < end; k++) {
        const gate = this.#gate[k]!;
        if (gate >= 0 && !passable[gate]) continue;
        const x1 = line[k * 4]!, z1 = line[k * 4 + 1]!, x2 = line[k * 4 + 2]!, z2 = line[k * 4 + 3]!;
        let a = lo, b = hi;
        if (x < x1 - 0.5 || x > x2 + 0.5 || z < z1 - 0.5 || z > z2 + 0.5) {
          // Un varco è una linea; tra due piani è un rettangolo, e contano tutti e quattro gli angoli.
          // Da fuori copre sempre meno di mezzo giro: gli angoli si misurano dal primo, così non si spezza mai alle spalle.
          const first = Math.atan2(x - x1, z - z1);
          let low = 0, high = 0;
          for (let c = 1; c < (this.#up[k] ? 4 : 2); c++) {
            let d = Math.atan2(x - (c === 2 ? x1 : x2), z - (c === 3 ? z1 : z2)) - first;
            d -= Math.round(d / FULL) * FULL;
            if (d < low) low = d;
            if (d > high) high = d;
          }
          let turn = first + (low + high) / 2 - mid;
          turn = first - Math.round(turn / FULL) * FULL;
          low += turn - 0.02;
          high += turn + 0.02;
          // Un cono largo può toccarlo da tutti e due i lati: allora si tiene intero.
          if (low + FULL >= hi && high - FULL <= lo) {
            a = Math.max(lo, low);
            b = Math.min(hi, high);
            if (a >= b) continue;
          }
        }
        if (n >= STEPS) { seen.fill(1); return; } // non deve succedere: nel dubbio si disegna tutto
        todo[n * 2] = this.#next[k]!; todo[n * 2 + 1] = depth + 1; cone[n * 2] = a; cone[n * 2 + 1] = b;
        n++;
      }
    }
  }
}
