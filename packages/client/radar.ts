// Radar in alto a sinistra: gira con lo sguardo, tiene 15 metri. Gli avversari si vedono solo quando sparano.
import { BOX, FLOOR_H } from '../sim/mappa.ts';
import { MAX_PLAYERS, S, SAME_FLOOR, TAU, type Sim } from '../sim/sim.ts';

/** Metri dal centro all'anello: oltre, di un avversario resta solo la direzione. */
const RANGE = 15;
/** Quanto resta a schermo uno sparo, in ms. */
const SHOT_MS = 1800;
/** Lato della tela in punti; tra l'anello e il bordo stanno le direzioni. Gli anelli in index.html seguono questi numeri. */
const SIZE = 336, MID = SIZE / 2, RING = 150, RIM = 158;
const ENEMY = '#ff3b4a', FRIEND = '#4dff88', GIFT = '#ffcf4a';

export class Radar {
  readonly #g: CanvasRenderingContext2D;
  readonly #sim: Sim;
  /** Pareti e armadi di ogni piano, in metri. */
  readonly #walls = [new Path2D(), new Path2D()];
  /** Ultimo sparo di ogni avversario: x, piedi, z, istante. */
  readonly #shots = new Float64Array(MAX_PLAYERS * 4).fill(-1e9);
  // Punto in esame, rispetto a chi guarda: a destra, in basso (in punti della tela) e dislivello.
  #u = 0;
  #v = 0;
  #dy = 0;

  constructor(canvas: HTMLCanvasElement, sim: Sim) {
    canvas.width = canvas.height = SIZE;
    this.#g = canvas.getContext('2d')!;
    this.#sim = sim;
    for (const b of sim.map.boxes) {
      if (b.tag || !(b.flags & BOX.MOVE)) continue; // varchi e posti del pacco cambiano: non sono pareti
      for (const floor of [0, 1]) if (b.y1 <= floor * FLOOR_H + 1 && b.y2 >= floor * FLOOR_H + 1.8) this.#walls[floor]!.rect(b.x1, b.z1, b.x2 - b.x1, b.z2 - b.z1);
    }
  }

  /** Un avversario ha sparato da qui (`y` ai piedi): resta segnato lì, non dove va dopo. */
  shot(i: number, x: number, y: number, z: number): void {
    const o = i * 4;
    this.#shots[o] = x; this.#shots[o + 1] = y; this.#shots[o + 2] = z; this.#shots[o + 3] = performance.now();
  }
  gone(i: number): void { this.#shots[i * 4 + 3] = -1e9; }

  /** `yaw`: dove guarda chi sta al centro. `ally`: chi è dalla sua parte. */
  draw(x: number, y: number, z: number, yaw: number, ally: (i: number) => boolean): void {
    const g = this.#g, { anim, map, site } = this.#sim, now = performance.now(), c = Math.cos(yaw), s = Math.sin(yaw), k = RING / RANGE;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);
    g.save();
    g.beginPath();
    g.arc(MID, MID, RING, 0, TAU);
    g.clip();
    g.setTransform(c * k, s * k, -s * k, c * k, MID - (c * x - s * z) * k, MID - (s * x + c * z) * k);
    g.fillStyle = '#9fcdec70';
    g.fill(this.#walls[y > FLOOR_H / 2 ? 1 : 0]!);
    g.restore();

    const gift = map.gifts[site[S.gift]!];
    if (gift) {
      this.#at(gift.x + gift.nx * 0.4 - x, gift.floor * FLOOR_H - y, gift.z + gift.nz * 0.4 - z, c, s);
      const d = Math.hypot(this.#u, this.#v), far = d > RING, r = far ? 7 : 11, q = far ? RIM / d : 1, px = MID + this.#u * q, py = MID + this.#v * q;
      g.fillStyle = GIFT;
      g.fillRect(px - r, py - r, r * 2, r * 2);
      if (!far) {
        if (Math.abs(this.#dy) > SAME_FLOOR) this.#arrow(px, py + Math.sign(-this.#dy) * (r + 9), 7);
        g.fillStyle = '#8c1d18'; // il nastro: sul bordo l'icona è troppo piccola per vederlo
        g.fillRect(px - 2, py - r, 4, r * 2);
        g.fillRect(px - r, py - 2, r * 2, 4);
      }
    }

    g.fillStyle = FRIEND;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!anim.pshow[i] || !ally(i)) continue;
      this.#at(anim.px[i]! - x, anim.py[i]! - y, anim.pz[i]! - z, c, s);
      if (Math.hypot(this.#u, this.#v) <= RING) this.#dot();
    }

    g.fillStyle = g.strokeStyle = ENEMY;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const o = i * 4, age = (now - this.#shots[o + 3]!) / SHOT_MS;
      if (age >= 1) continue;
      this.#at(this.#shots[o]! - x, this.#shots[o + 1]! - y, this.#shots[o + 2]! - z, c, s);
      g.globalAlpha = Math.min(1, (1 - age) * 2);
      g.beginPath();
      if (Math.hypot(this.#u, this.#v) > RING) {
        const a = Math.atan2(this.#v, this.#u);
        g.lineWidth = 14;
        g.arc(MID, MID, RIM, a - 0.17, a + 0.17);
      } else {
        this.#dot();
        g.beginPath();
        g.lineWidth = 3;
        g.arc(MID + this.#u, MID + this.#v, 11 + age * 20, 0, TAU); // l'onda dello sparo: si distingue anche senza il colore
      }
      g.stroke();
    }
    g.globalAlpha = 1;

    g.fillStyle = '#f3f9ff';
    g.beginPath();
    g.moveTo(MID, MID - 12); g.lineTo(MID + 8, MID + 9); g.lineTo(MID, MID + 4); g.lineTo(MID - 8, MID + 9);
    g.fill();
  }

  #at(dx: number, dy: number, dz: number, c: number, s: number): void {
    this.#u = (dx * c - dz * s) * (RING / RANGE);
    this.#v = (dx * s + dz * c) * (RING / RANGE);
    this.#dy = dy;
  }
  /** Tondo sullo stesso piano, freccia in su o in giù se è di sopra o di sotto. */
  #dot(): void {
    const g = this.#g, x = MID + this.#u, y = MID + this.#v;
    if (Math.abs(this.#dy) > SAME_FLOOR) { this.#arrow(x, y, 11); return; }
    g.beginPath();
    g.arc(x, y, 9, 0, TAU);
    g.fill();
  }
  #arrow(x: number, y: number, r: number): void {
    const g = this.#g, up = this.#dy > 0 ? -1 : 1;
    g.beginPath();
    g.moveTo(x, y + r * up); g.lineTo(x + r, y - r * 0.7 * up); g.lineTo(x - r, y - r * 0.7 * up);
    g.fill();
  }
}
