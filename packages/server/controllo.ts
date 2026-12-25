// Anticheat di base: trucchi che un client vero non può produrre. Nel dubbio non dice niente: cacciare chi è bravo è peggio.
import { MAX_PLAYERS, P, PLAYER_WORDS, TAU, TICK_HZ, type Sim } from '../sim/sim.ts';

const RAD = TAU / 65536;
/** Quanto rinculo resta dopo un tick: come `kick` nel client. */
const FADE = Math.exp(-9 / TICK_HZ);
/** Colpi per giudizio. Ne servono due di fila uguali. */
const SHOTS = 60;
/** Mira che salta: di quanto in un tick, quanto deve restare ferma prima e dopo, per quanti tick. Quante volte, se torna indietro o se resta lì. */
const SNAP = 12 / 360 * TAU, STILL = 1.5 / 360 * TAU, QUIET = 12, RETURNS = 3, SNAPS = 6;

const turn = (a: number, b: number) => (((b - a) << 16) >> 16) * RAD;

/** Segue i comandi di un giocatore. `next` restituisce il motivo quando è certo. */
export class Controllo {
  #seq = 0;
  #yaw = 0;
  #pitch = 0;
  /** Il rinculo che il client dovrebbe avere addosso, e quello appena aggiunto dallo sparo. */
  #kick = 0;
  #added = 0;
  #n = 0;
  #sum = 0;
  #squares = 0;
  #strikes = 0;
  /** Da quanti tick lo sguardo è fermo. */
  #still = 0;
  /** Salto da giudicare: ampiezza, tick passati, movimento dopo. */
  #jump = 0;
  #after = 0;
  #moved = 0;
  #snaps = 0;
  #returns = 0;

  /** `rinculo`: quanto lo sparo di questo comando alza la mira, 0 se non ha sparato. `hit`: ha colpito un avversario. */
  next(seq: number, yaw: number, pitch: number, rinculo: number, hit: boolean): 'rinculo' | 'mira' | null {
    const follows = seq === this.#seq + 1, dy = turn(this.#yaw, yaw), dp = (pitch - this.#pitch) * RAD;
    if (!follows) this.#still = this.#jump = 0;
    const verdict = (follows && this.#recoil(dp, pitch)) || (follows && this.#aim(dy, hit)) || null;
    this.#kick = (this.#kick + this.#added) * (follows ? FADE : 0);
    this.#added = rinculo;
    this.#seq = seq;
    this.#yaw = yaw;
    this.#pitch = pitch;
    return verdict;
  }

  /** Dopo ogni sparo la mira sale. Chi compensa con il mouse lo fa nel tempo, non nello stesso tick, ogni volta, di quanto basta. */
  #recoil(dp: number, pitch: number): 'rinculo' | null {
    if (this.#added <= 0 || Math.abs(pitch * RAD) > 1.4) return null;
    const due = this.#added * FADE - this.#kick * (1 - FADE);
    if (due < this.#added * 0.3) return null;
    const share = Math.max(-3, Math.min(3, dp / due));
    this.#sum += share;
    this.#squares += share * share;
    if (++this.#n < SHOTS) return null;
    const mean = this.#sum / SHOTS, error = Math.sqrt(Math.max(0, this.#squares / SHOTS - mean * mean) / SHOTS);
    this.#n = this.#sum = this.#squares = 0;
    this.#strikes = mean + 3 * error < 0.35 ? this.#strikes + 1 : 0;
    return this.#strikes >= 2 ? 'rinculo' : null;
  }

  /**
   * Un salto di mira in un solo tick, proprio su chi viene colpito. Se torna subito dov'era non può averlo fatto una mano.
   * Se resta immobile, prima e dopo, forse sì: con pochi frame al secondo capita. Lì ogni colpo a segno muovendo la mira toglie un sospetto.
   */
  #aim(dy: number, hit: boolean): 'mira' | null {
    if (this.#jump !== 0) {
      this.#after++;
      if (this.#after === 1 && Math.abs(this.#jump + dy) < STILL) { this.#jump = 0; this.#returns++; }
      else if ((this.#moved += Math.abs(dy)) > STILL) this.#jump = 0;
      else if (this.#after >= QUIET) { this.#jump = 0; this.#snaps++; }
    }
    if (hit) {
      if (Math.abs(dy) > SNAP) { this.#jump = dy; this.#after = 0; this.#moved = this.#still >= QUIET ? 0 : Infinity; }
      else if (this.#still < QUIET) this.#snaps = Math.max(0, this.#snaps - 1);
    }
    this.#still = Math.abs(dy) < STILL / QUIET ? this.#still + 1 : 0;
    return this.#returns >= RETURNS || this.#snaps >= SNAPS ? 'mira' : null;
  }
}

/** Entro questa distanza un avversario si sa sempre dov'è: se ne vede l'ombra sui vetri. */
const NEAR = 12;
/** Tick in cui resta visibile dopo l'ultima volta. */
const HOLD = 30;
/** Ogni coppia si ricontrolla una volta ogni tanti tick. */
const TURNS = 4;

/** Chi può vedere chi, tra avversari. Agli altri la posizione non si manda, o basterebbe leggere la rete per vedere attraverso i muri. */
export class Visibili {
  readonly #sim: Sim;
  readonly #last = new Int32Array(MAX_PLAYERS * MAX_PLAYERS).fill(-HOLD);
  #turn = 0;
  constructor(sim: Sim) { this.#sim = sim; }

  /** Un quarto delle coppie, a ogni tick. */
  update(tick: number, present: (i: number) => boolean): void {
    const u = this.#sim.playersU, turn = this.#turn++ % TURNS;
    let pair = 0;
    for (let a = 0; a < MAX_PLAYERS; a++) for (let b = a + 1; b < MAX_PLAYERS; b++) {
      if (pair++ % TURNS !== turn || !present(a) || !present(b)) continue;
      const upA = u[a * PLAYER_WORDS + P.alive] !== 0, upB = u[b * PLAYER_WORDS + P.alive] !== 0;
      if (upA && upB) { if (this.#sees(a, b)) this.#last[a * MAX_PLAYERS + b] = this.#last[b * MAX_PLAYERS + a] = tick; continue; }
      // Chi è a terra guarda ancora chi vedeva: la telecamera segue chi l'ha eliminato.
      if (!upA && !this.hidden(a, b, tick)) this.#last[a * MAX_PLAYERS + b] = tick;
      if (!upB && !this.hidden(b, a, tick)) this.#last[b * MAX_PLAYERS + a] = tick;
    }
  }

  hidden(me: number, i: number, tick: number): boolean {
    const ago = tick - this.#last[me * MAX_PLAYERS + i]!;
    return ago > HOLD || ago < 0; // sotto zero: è ripartita la partita
  }

  #sees(a: number, b: number): boolean {
    const f = this.#sim.players, p = a * PLAYER_WORDS, q = b * PLAYER_WORDS;
    return Math.hypot(f[p + P.x]! - f[q + P.x]!, f[p + P.y]! - f[q + P.y]!, f[p + P.z]! - f[q + P.z]!) < NEAR || this.#sim.x.could_see(a, b) !== 0;
  }
}
