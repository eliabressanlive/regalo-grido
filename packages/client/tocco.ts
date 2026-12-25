// Comandi a schermo per chi gioca con le dita: leva a sinistra, visuale a destra, pulsanti sotto il pollice.
// Ne escono gli stessi tasti di tastiera e controller: core e server non sanno con che cosa si gioca.
import { BTN } from '../sim/sim.ts';

/** Quota di schermo, da sinistra, dove un dito prende la leva. */
const LEVER_SIDE = 0.42;
/** In raggi della leva: fin qui è ferma; spinta in avanti oltre `RUN` scatta, e smette sotto `WALK`; oltre `REACH` la base segue il dito. */
const DEAD = 0.16, RUN = 1, WALK = 0.8, REACH = 1.35;
/** Otto direzioni larghe uguali: seno di mezzo spicchio, 22,5°. */
const SLICE = 0.383;
/** Di quanti punti può scivolare un dito su un pulsante prima di girare la visuale: premendo, il polpastrello si allarga. */
const SLACK = 6;

interface Finger {
  /** Tasti che tiene premuti. */
  btn: number;
  /** Pulsante su cui si è posato. */
  el: HTMLElement | null;
  lever: boolean;
  /** Della leva il centro, degli altri l'ultima posizione. */
  x: number;
  y: number;
  slack: number;
}

export class Tocco {
  /** Tasti tenuti adesso. */
  held = 0;
  /** Tasti premuti e trascinamento della visuale, in punti dello schermo, dall'ultimo `next`. */
  pressed = 0;
  dx = 0;
  dy = 0;
  /** Quanto è spinta la leva, da 0 a 1. */
  move = 0;
  #on = false;
  #radius = 1;
  /** Centro della leva a riposo. */
  #homeX = 0;
  #homeY = 0;
  readonly #fingers = new Map<number, Finger>();
  readonly #lever = document.getElementById('leva')!;
  readonly #knob = this.#lever.firstElementChild as HTMLElement;
  readonly #onPause: () => void;

  /** `surface` contiene i pulsanti (`data-btn`: un nome di `BTN`, o PAUSA) e riceve tutti i tocchi. */
  constructor(surface: HTMLElement, onPause: () => void) {
    this.#onPause = onPause;
    const listen = (type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel', each: (t: Touch) => void) => surface.addEventListener(type, (e) => {
      if (!this.#on) return;
      e.preventDefault(); // niente zoom, scorrimento, menu della pressione lunga né finti clic del mouse
      for (const t of Array.from(e.changedTouches)) each(t);
      let held = 0;
      for (const f of this.#fingers.values()) held |= f.btn;
      this.pressed |= held & ~this.held;
      this.held = held;
    }, { passive: false });
    listen('touchstart', (t) => this.#down(t));
    listen('touchmove', (t) => this.#drag(t));
    listen('touchend', (t) => this.#up(t.identifier));
    listen('touchcancel', (t) => this.#up(t.identifier));
  }

  /** Acceso solo mentre si gioca con le dita: spento, i tocchi vanno ai menu. */
  get on(): boolean { return this.#on; }
  set on(on: boolean) {
    if (on === this.#on) return;
    this.#on = on;
    this.reset();
  }

  /** Il fotogramma ha letto: i prossimi tocchi contano da qui. */
  next(): void { this.pressed = this.dx = this.dy = 0; }

  reset(): void {
    for (const id of [...this.#fingers.keys()]) this.#up(id);
    this.held = 0;
    this.next();
  }

  #down(t: Touch): void {
    const el = (t.target as Element).closest<HTMLElement>('[data-btn]'), name = el?.dataset.btn;
    if (name === 'PAUSA') { this.#onPause(); return; }
    let lever = !el && t.clientX < innerWidth * LEVER_SIDE;
    for (const f of this.#fingers.values()) if (f.lever) lever = false; // un secondo dito a sinistra gira la visuale
    this.#fingers.set(t.identifier, { btn: name ? BTN[name as keyof typeof BTN] : 0, el, lever, x: t.clientX, y: t.clientY, slack: el ? SLACK : 0 });
    el?.classList.add('premuto');
    if (!lever) return;
    const b = this.#lever.getBoundingClientRect();
    this.#radius = b.width / 2;
    this.#homeX = b.left + this.#radius;
    this.#homeY = b.top + this.#radius;
    this.#place(t.clientX, t.clientY);
  }

  #drag(t: Touch): void {
    const f = this.#fingers.get(t.identifier);
    if (!f) return;
    let x = t.clientX - f.x, y = t.clientY - f.y;
    if (f.lever) { this.#push(f, x, y); return; }
    if (f.slack > 0) {
      if (Math.hypot(x, y) <= f.slack) return;
      f.slack = x = y = 0;
    }
    f.x = t.clientX;
    f.y = t.clientY;
    this.dx += x;
    this.dy += y;
  }

  #up(id: number): void {
    const f = this.#fingers.get(id);
    if (!f) return;
    this.#fingers.delete(id);
    f.el?.classList.remove('premuto');
    if (!f.lever) return;
    this.move = 0;
    this.#lever.classList.remove('corsa');
    this.#lever.style.transform = this.#knob.style.transform = '';
  }

  /** La leva nasce dove si posa il dito: non serve guardarla per trovarla. */
  #place(x: number, y: number): void { this.#lever.style.transform = `translate(${x - this.#homeX}px, ${y - this.#homeY}px)`; }

  #push(f: Finger, x: number, y: number): void {
    const r = this.#radius, far = Math.hypot(x, y) / r;
    if (far > REACH) { // la base segue il dito: per tornare indietro non si rifà tutta la strada
      const over = 1 - REACH / far;
      f.x += x * over;
      f.y += y * over;
      x -= x * over;
      y -= y * over;
      this.#place(f.x, f.y);
    }
    const u = x / r, v = y / r, d = Math.min(far, REACH);
    let btn = 0;
    if (d > DEAD) {
      if (v < -SLICE * d) btn |= BTN.FWD; else if (v > SLICE * d) btn |= BTN.BACK;
      if (u < -SLICE * d) btn |= BTN.LEFT; else if (u > SLICE * d) btn |= BTN.RIGHT;
      if (v < -(f.btn & BTN.SPRINT ? WALK : RUN)) btn |= BTN.SPRINT;
    }
    f.btn = btn;
    this.move = d > DEAD ? Math.min(1, d) : 0;
    this.#lever.classList.toggle('corsa', (btn & BTN.SPRINT) !== 0);
    const short = Math.min(1, 0.66 / Math.max(d, 0.01)); // il pomello resta dentro il cerchio
    this.#knob.style.transform = `translate(${x * short}px, ${y * short}px)`;
  }
}
