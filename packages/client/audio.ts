// Suoni sintetizzati all'avvio: nessun file da scaricare e nessun brano esistente.
// Web Audio di base, perché su HTTP in LAN AudioWorklet non c'è.
import type { Sim } from '../sim/sim.ts';

const VOICES = 24;
const HRTF = 6;
type Gen = (t: number, noise: () => number) => number;
const TAU = Math.PI * 2;

/** Filtro passa-basso a un polo, con memoria propria. */
const low = (k: number) => { let y = 0; return (x: number) => (y += (x - y) * k); };
const high = (k: number) => { const f = low(k); return (x: number) => x - f(x); };
const env = (t: number, at: number, decay: number) => (t < at ? 0 : Math.exp(-(t - at) / decay));
const ring = (t: number, at: number, hz: number, decay: number) => (t < at ? 0 : Math.sin(TAU * hz * (t - at)) * Math.exp(-(t - at) / decay));

function recipes(): Record<string, [secs: number, gen: Gen]> {
  const a = low(0.5), b = low(0.09), c = high(0.35), d = low(0.18), e = low(0.05), g = high(0.5), h = low(0.12), i = low(0.03), j = high(0.6), k = low(0.02), l = low(0.25), m = high(0.3), n = low(0.3);
  const grains = Array.from({ length: 26 }, (_, q) => [((q * 37) % 100) / 340, 1700 + ((q * 911) % 4200), 0.012 + ((q * 13) % 9) / 300] as const);
  const bells = Array.from({ length: 34 }, (_, q) => [0.25 + q * 0.085 + ((q * 7) % 5) / 90, 3300 + ((q * 577) % 2100)] as const);
  return {
    fusibile: [0.34, (t, r) => a(r()) * env(t, 0, 0.022) * 0.9 + Math.sin(TAU * (130 * t + 14 * (1 - Math.exp(-t * 60)))) * env(t, 0, 0.05) * 0.8 + c(r()) * env(t, 0.012, 0.09) * 0.22],
    schiaccianoci: [0.7, (t, r) => b(r()) * env(t, 0, 0.09) * 4.2 + Math.sin(TAU * (48 * t + 9 * (1 - Math.exp(-t * 30)))) * env(t, 0, 0.13) + ring(t, 0.03, 620, 0.03) * 0.3 + d(r()) * env(t, 0.03, 0.2) * 0.5],
    corpo: [0.12, (t, r) => g(r()) * env(t, 0, 0.012) * 0.7 + ring(t, 0, 1350, 0.02) * 0.4 + h(r()) * env(t, 0, 0.03) * 1.2],
    testa: [0.5, (t) => ring(t, 0, 2140, 0.09) * 0.45 + ring(t, 0, 3180, 0.07) * 0.35 + ring(t, 0.004, 4730, 0.05) * 0.25],
    uccisione: [0.55, (t, r) => grains.reduce((s, [at, hz, dc]) => s + ring(t, at, hz, dc) * 0.17, 0) + e(r()) * env(t, 0, 0.07) * 2.4],
    strappo: [0.45, (t, r) => (((t * 87) % 1) - 0.5) * env(t, 0, 0.07) * 0.6 + d(r()) * (env(t, 0, 0.05) + env(t, 0.09, 0.08)) * 1.3],
    monta: [0.4, (t, r) => ring(t, 0, 310, 0.03) * 0.7 + ring(t, 0.13, 350, 0.035) * 0.8 + h(r()) * (env(t, 0, 0.02) + env(t, 0.13, 0.02)) * 1.6 + ring(t, 0.15, 3600, 0.08) * 0.12],
    passo: [0.16, (t, r) => l(r()) * (env(t, 0, 0.025) + env(t, 0.045, 0.03) * 0.8) * 0.8],
    gemito: [1.3, (t, r) => { const v = Math.sin(Math.PI * Math.min(1, t / 1.3)); return i(r()) * v * 4.5 + Math.sin(TAU * 74 * t + Math.sin(TAU * 5 * t) * 1.6) * v * 0.3 + (((t * 71) % 1) - 0.5) * v * 0.18; }],
    avviso: [0.42, (t, r) => m(r()) * Math.min(1, t / 0.32) ** 2 * (t > 0.34 ? env(t, 0.34, 0.02) : 1) * 0.5 + Math.sin(TAU * (190 * t + 260 * t * t)) * Math.min(1, t / 0.3) * (t > 0.34 ? env(t, 0.34, 0.03) : 1) * 0.3],
    ferita: [0.5, (t, r) => k(r()) * env(t, 0, 0.08) * 7 + Math.sin(TAU * 62 * t) * env(t, 0, 0.1) * 0.8 + ring(t, 0, 2900, 0.2) * 0.08],
    torcia: [0.22, (t, r) => n(r()) * Math.sin(Math.PI * Math.min(1, t / 0.2)) * 0.5],
    scatto: [0.09, (t, r) => j(r()) * env(t, 0, 0.006) * 0.6 + ring(t, 0.03, 900, 0.012) * 0.4],
    compra: [0.5, (t) => ring(t, 0, 440, 0.1) * 0.3 + ring(t, 0.09, 587, 0.12) * 0.3 + Math.sin(TAU * 100 * t) * env(t, 0, 0.2) * 0.15],
    negato: [0.25, (t) => Math.sign(Math.sin(TAU * 100 * t)) * env(t, 0, 0.06) * 0.22],
    ondata: [4, (t, r) => bells.reduce((s, [at, hz]) => s + ring(t, at, hz, 0.045) * 0.09, 0) * Math.min(1, t) + (Math.sin(TAU * 100 * t) + Math.sin(TAU * 200 * t) * 0.6 + Math.sin(TAU * 300 * t) * 0.3) * 0.12 * Math.sin(Math.PI * t / 4) ** 2 + i(r()) * Math.sin(Math.PI * t / 4) * 1.2],
    respiro: [2.6, (t) => (ring(t, 0, 196, 0.9) + ring(t, 0.5, 147, 1.1)) * 0.28 + ring(t, 0.5, 588, 0.5) * 0.05],
  };
}

export class Sound {
  #ctx: AudioContext | null = null;
  #out!: GainNode;
  #buf = new Map<string, AudioBuffer>();
  #voices = 0;
  #hrtf = 0;
  #x = 0;
  #z = 0;
  #volume = 0.8;
  readonly #sim: Sim;
  constructor(sim: Sim) { this.#sim = sim; }

  /** Va chiamato da un clic: prima il browser non lascia suonare. */
  start(): void {
    if (this.#ctx) { void this.#ctx.resume(); return; }
    const ctx = this.#ctx = new AudioContext({ latencyHint: 'interactive' });
    const limit = new DynamicsCompressorNode(ctx, { threshold: -12, ratio: 8, attack: 0.002, release: 0.12 });
    this.#out = new GainNode(ctx, { gain: this.#volume });
    this.#out.connect(limit).connect(ctx.destination);
    let seed = 1;
    const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
    for (const [name, [secs, gen]] of Object.entries(recipes())) {
      const b = ctx.createBuffer(1, Math.ceil(secs * ctx.sampleRate), ctx.sampleRate), data = b.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = gen(i / ctx.sampleRate, noise) * Math.min(1, (data.length - i) / 200);
      this.#buf.set(name, b);
    }
    // Vento della tormenta, in ciclo senza stacco: 4 s con le estremità sfumate l'una nell'altra.
    const len = 4 * ctx.sampleRate, wind = ctx.createBuffer(1, len, ctx.sampleRate), w = wind.getChannelData(0), f = low(0.012);
    for (let i = -8000; i < len; i++) { const v = f(noise()) * (0.7 + 0.3 * Math.sin((i / len) * TAU * 2)); if (i >= 0) w[i] = v * 2.4; }
    for (let i = 0; i < 6000; i++) w[len - 6000 + i] = w[len - 6000 + i]! * (1 - i / 6000) + w[i]! * (i / 6000);
    const src = new AudioBufferSourceNode(ctx, { buffer: wind, loop: true });
    src.connect(new GainNode(ctx, { gain: 0.35 })).connect(this.#out);
    src.start();
  }

  set volume(v: number) { this.#volume = v; if (this.#ctx) this.#out.gain.value = v; }

  listen(x: number, z: number, yaw: number): void {
    this.#x = x;
    this.#z = z;
    const l = this.#ctx?.listener;
    if (!l) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = 1.65; l.positionZ.value = z;
      l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz;
    } else { l.setPosition(x, 1.65, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  /** Suono senza posizione: è mio, o riguarda tutti. */
  flat(name: string, vol = 1, rate = 1): void {
    const ctx = this.#ctx;
    if (!ctx || this.#voices >= VOICES + 4) return;
    this.#go(new AudioBufferSourceNode(ctx, { buffer: this.#buf.get(name)!, playbackRate: rate }), vol, this.#out);
  }

  /** `important`: pericoli e azioni vicine, che passano davanti agli altri. */
  at(name: string, x: number, y: number, z: number, vol = 1, rate = 1, important = false): void {
    const ctx = this.#ctx, d = Math.hypot(x - this.#x, z - this.#z);
    if (!ctx || d > 26 || this.#voices >= (important ? VOICES : VOICES - 8)) return;
    const near = important && this.#hrtf < HRTF;
    const pan = new PannerNode(ctx, { panningModel: near ? 'HRTF' : 'equalpower', distanceModel: 'inverse', refDistance: 2, rolloffFactor: 1.3, positionX: x, positionY: y, positionZ: z });
    let to: AudioNode = pan;
    if (d > 0.5 && !this.#sim.x.sight(this.#x, this.#z, x, z)) { // c'è un vetro in mezzo
      to = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 620 });
      to.connect(pan);
      vol *= 0.7;
    }
    pan.connect(this.#out);
    if (near) this.#hrtf++;
    this.#go(new AudioBufferSourceNode(ctx, { buffer: this.#buf.get(name)!, playbackRate: rate }), vol, to, () => { pan.disconnect(); if (near) this.#hrtf--; });
  }

  #go(src: AudioBufferSourceNode, vol: number, to: AudioNode, done?: () => void): void {
    const g = new GainNode(this.#ctx!, { gain: vol });
    src.connect(g).connect(to);
    this.#voices++;
    src.onended = () => { this.#voices--; g.disconnect(); done?.(); };
    src.start();
  }
}
