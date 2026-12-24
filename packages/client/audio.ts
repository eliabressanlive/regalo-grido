// Suoni sintetizzati all'avvio: nessun file da scaricare e nessun brano esistente.
// Web Audio di base, perché su HTTP in LAN AudioWorklet non c'è.
import type { Sim } from '../sim/sim.ts';

const VOICES = 24;
const HRTF = 6;
/** Voci senza posizione, comprese nelle 24. */
const FLAT = 8;
type Gen = (t: number, noise: () => number) => number;
const TAU = Math.PI * 2;

/** Filtro passa-basso a un polo, con memoria propria. */
const low = (k: number) => { let y = 0; return (x: number) => (y += (x - y) * k); };
const high = (k: number) => { const f = low(k); return (x: number) => x - f(x); };
const env = (t: number, at: number, decay: number) => (t < at ? 0 : Math.exp(-(t - at) / decay));
const ring = (t: number, at: number, hz: number, decay: number) => (t < at ? 0 : Math.sin(TAU * hz * (t - at)) * Math.exp(-(t - at) / decay));

export function recipes(): Record<string, [secs: number, gen: Gen]> {
  const a = low(0.5), b = low(0.09), c = high(0.35), d = low(0.18), g = high(0.5), h = low(0.12), i = low(0.03), j = high(0.6), k = low(0.02), n = low(0.3);
  // Carillon del pacco: dodici battute in tre tempi, scritte per questo gioco. Semitoni sopra il La.
  const tune = [[0, 12], [0.5, 19], [1, 15], [1.5, 14], [2.25, 10], [2.5, 12], [3, 7], [3.75, 8], [4.25, 15], [4.5, 11], [5, 12]] as const;
  const [o, p, q, u, v, w, x, y] = [low(0.35), low(0.06), high(0.45), low(0.14), low(0.4), low(0.07), high(0.2), low(0.02)];
  const shards = Array.from({ length: 40 }, (_, k) => [((k * 53) % 100) / 160, 2400 + ((k * 769) % 5200), 0.01 + ((k * 11) % 7) / 260] as const);
  const saw = (z: number) => (z % 1) - 0.5;
  return {
    abete: [0.55, (t, r) => o(r()) * env(t, 0, 0.03) * 1.1 + Math.sin(TAU * (88 * t + 12 * (1 - Math.exp(-t * 45)))) * env(t, 0, 0.09) * 0.9 + p(r()) * env(t, 0.02, 0.16) * 1.6],
    sonaglio: [0.2, (t, r) => q(r()) * env(t, 0, 0.012) * 0.6 + Math.sin(TAU * (150 * t + 6 * (1 - Math.exp(-t * 70)))) * env(t, 0, 0.03) * 0.7 + (ring(t, 0.004, 3950, 0.04) + ring(t, 0.012, 5230, 0.03)) * 0.2],
    trifase: [0.26, (t, r) => o(r()) * env(t, 0, 0.018) * 0.8 + saw(t * 100) * env(t, 0, 0.04) * 0.5 + Math.sin(TAU * 200 * t) * env(t, 0, 0.05) * 0.5],
    rivettatrice: [0.26, (t, r) => ring(t, 0, 420, 0.025) * 0.8 + ring(t, 0.002, 1270, 0.03) * 0.35 + w(r()) * env(t, 0, 0.03) * 3 + x(r()) * env(t, 0.05, 0.05) * 0.18],
    puntale: [0.5, (t, r) => ring(t, 0, 172, 0.07) * 0.7 + ring(t, 0.004, 344, 0.05) * 0.3 + v(r()) * env(t, 0.01, 0.09) * 0.4 + ring(t, 0.02, 2640, 0.16) * 0.12],
    mezzogiorno: [0.17, (t, r) => (Math.sin(TAU * 330 * t) * 0.25 + Math.sin(TAU * 497 * t) * 0.18 + u(r()) * 0.7) * Math.sin(Math.PI * Math.min(1, t / 0.17))],
    eliolancia: [0.65, (t, r) => p(r()) * env(t, 0, 0.16) * 2.2 + Math.sin(TAU * (62 * t + 18 * (1 - Math.exp(-t * 24)))) * env(t, 0, 0.18) * 1.1 + u(r()) * env(t, 0.02, 0.24) * 1.2],
    fotone: [0.32, (t, r) => Math.sin(TAU * (980 * Math.exp(-t * 7) * t + 180 * t)) * env(t, 0, 0.09) * 0.8 + saw(t * 220) * env(t, 0, 0.06) * 0.45 + q(r()) * env(t, 0, 0.03) * 0.5],
    eliostato: [0.58, (t, r) => o(r()) * env(t, 0, 0.04) * 1.3 + Math.sin(TAU * (110 * t + 28 * (1 - Math.exp(-t * 50)))) * env(t, 0, 0.12) * 1.0 + ring(t, 0.005, 1850, 0.09) * 0.3],
    arco: [0.24, (t, r) => saw(t * 340) * env(t, 0, 0.045) * 0.65 + q(r()) * env(t, 0, 0.05) * 0.9 + ring(t, 0, 2400, 0.03) * 0.4],
    accumulatore: [0.18, (t, r) => o(r()) * env(t, 0, 0.025) * 1.0 + Math.sin(TAU * (165 * t + 12 * (1 - Math.exp(-t * 60)))) * env(t, 0, 0.035) * 0.85 + ring(t, 0.004, 1420, 0.025) * 0.25],
    tagliabete: [0.18, (t, r) => (saw(t * 72) * 0.48 + saw(t * 144.5) * 0.28 + Math.sin(TAU * 216 * t) * 0.16 + o(r()) * 0.55 + q(r()) * 0.28) * Math.sin(Math.PI * Math.min(1, t / 0.18))],
    surriscalda: [0.85, (t, r) => x(r()) * Math.min(1, t * 40) * env(t, 0.02, 0.34) * 1.15 + Math.sin(TAU * (115 * t - 42 * t * t)) * env(t, 0, 0.26) * 0.55 + ring(t, 0, 620, 0.04) * 0.45],
    motore_pronto: [0.24, (t, r) => ring(t, 0, 980, 0.035) * 0.45 + ring(t, 0.06, 1320, 0.07) * 0.35 + j(r()) * env(t, 0, 0.01) * 0.5],
    carillon: [6.2, (t) => tune.reduce((m, [at, n]) => { const hz = 880 * 2 ** ((n - 12) / 12); return m + ring(t, at, hz, 0.5) * 0.16 + ring(t, at, hz * 3.01, 0.12) * 0.05; }, 0)],
    cede: [1.6, (t, r) => w(r()) * (env(t, 0, 0.18) + env(t, 0.28, 0.12) * 0.8 + env(t, 0.55, 0.25)) * 3.4 + ring(t, 0, 96, 0.12) * 0.6 + ring(t, 0.3, 74, 0.16) * 0.6 + q(r()) * env(t, 0.55, 0.12) * 0.25],
    vetro: [1.1, (t, r) => shards.reduce((m, [at, hz, dc]) => m + ring(t, at, hz, dc) * 0.13, 0) + q(r()) * env(t, 0, 0.05) * 0.8 + w(r()) * env(t, 0, 0.08) * 2],
    corrente: [1.3, (t, r) => ring(t, 0, 240, 0.03) * 0.7 + v(r()) * env(t, 0, 0.012) * 0.6 + (Math.sin(TAU * 100 * t) + Math.sin(TAU * 200 * t) * 0.5) * 0.22 * Math.min(1, t * 4) * env(t, 0.3, 0.4)],
    spegni: [0.9, (t, r) => ring(t, 0, 180, 0.04) * 0.7 + v(r()) * env(t, 0, 0.012) * 0.5 + Math.sin(TAU * (100 * t - 40 * t * t)) * env(t, 0, 0.3) * 0.3],
    sirena: [3.6, (t, r) => Math.sin(TAU * (310 * t - (90 / 3.4) * Math.cos(1.7 * Math.PI * t) / Math.PI)) * Math.sin(Math.PI * t / 3.6) * 0.34 + y(r()) * Math.sin(Math.PI * t / 3.6) * 2.4],
    scarica: [1.2, (t, r) => saw(t * 100) * (0.5 + 0.5 * Math.sin(TAU * 13 * t)) * env(t, 0, 0.5) * 0.7 + q(r()) * env(t, 0, 0.3) * 0.4 * (Math.sin(TAU * 31 * t) > 0 ? 1 : 0.2)],
    tapparella: [0.8, (t, r) => (((t * 26) % 1) < 0.2 ? 1 : 0.15) * v(r()) * (t < 0.6 ? 0.7 : 0) + ring(t, 0.6, 88, 0.08) * 0.9],
    timbro: [0.6, (t, r) => ring(t, 0, 140, 0.04) * 0.8 + w(r()) * env(t, 0, 0.03) * 2.4 + ring(t, 0.16, 988, 0.16) * 0.22 + ring(t, 0.26, 1319, 0.2) * 0.2],
    sorpresa: [1.7, (t, r) => [0, 3, 7, 10, 14, 19].reduce((m, n, k) => m + ring(t, 0.15 + k * 0.2, 523 * 2 ** (n / 12), 0.22) * 0.2, 0) + o(r()) * Math.min(1, t) * (t < 1.4 ? 0.12 : 0)],
    fusibile: [0.34, (t, r) => a(r()) * env(t, 0, 0.022) * 0.9 + Math.sin(TAU * (130 * t + 14 * (1 - Math.exp(-t * 60)))) * env(t, 0, 0.05) * 0.8 + c(r()) * env(t, 0.012, 0.09) * 0.22],
    schiaccianoci: [0.7, (t, r) => b(r()) * env(t, 0, 0.09) * 4.2 + Math.sin(TAU * (48 * t + 9 * (1 - Math.exp(-t * 30)))) * env(t, 0, 0.13) + ring(t, 0.03, 620, 0.03) * 0.3 + d(r()) * env(t, 0.03, 0.2) * 0.5],
    monta: [0.4, (t, r) => ring(t, 0, 310, 0.03) * 0.7 + ring(t, 0.13, 350, 0.035) * 0.8 + h(r()) * (env(t, 0, 0.02) + env(t, 0.13, 0.02)) * 1.6 + ring(t, 0.15, 3600, 0.08) * 0.12],
    ferita: [0.5, (t, r) => k(r()) * env(t, 0, 0.08) * 7 + Math.sin(TAU * 62 * t) * env(t, 0, 0.1) * 0.8 + ring(t, 0, 2900, 0.2) * 0.08],
    torcia: [0.22, (t, r) => n(r()) * Math.sin(Math.PI * Math.min(1, t / 0.2)) * 0.5],
    scatto: [0.09, (t, r) => j(r()) * env(t, 0, 0.006) * 0.6 + ring(t, 0.03, 900, 0.012) * 0.4],
    compra: [0.5, (t) => ring(t, 0, 440, 0.1) * 0.3 + ring(t, 0.09, 587, 0.12) * 0.3 + Math.sin(TAU * 100 * t) * env(t, 0, 0.2) * 0.15],
    negato: [0.25, (t) => Math.sign(Math.sin(TAU * 100 * t)) * env(t, 0, 0.06) * 0.22],
    ondata: [2.3, (t, r) => {
      // Jumpscare horror base: slam sub-bass + stridio dissonante + urlo distorto.
      const slam = Math.sin(TAU * (38 * t + 11 * (1 - Math.exp(-t * 36)))) * env(t, 0, 0.24) * 1.15
        + b(r()) * env(t, 0, 0.16) * 3.2;
      const screechEnv = Math.min(1, t * 55) * env(t, 0.015, 0.62);
      const gliss = 1 + 0.08 * Math.sin(t * 28) + 0.12 * Math.min(1, t * 1.4);
      const strings = (saw(t * 622 * gliss) + saw(t * 659 * gliss) + saw(t * 932 * gliss) * 0.85 + saw(t * 1245 * gliss) * 0.6) * 0.26 * screechEnv;
      const screamPitch = 440 + 360 * Math.exp(-t * 2.8) + 55 * Math.sin(TAU * 34 * t);
      const scream = Math.tanh((saw(t * screamPitch) * 1.4 + ring(t, 0.01, 2380, 0.38) * 0.7 + g(r()) * 0.6) * 2.4) * Math.min(1, t * 40) * env(t, 0.02, 0.42) * 0.55;
      const tail = (Math.sin(TAU * 46 * t) + Math.sin(TAU * 49.5 * t)) * 0.22 * Math.sin(Math.PI * Math.min(1, t / 2.3)) * env(t, 0.2, 0.85)
        + ring(t, 0.004, 415, 0.34) * 0.35 + ring(t, 0.008, 622, 0.28) * 0.28;
      const fadeOut = Math.min(1, Math.max(0, (2.3 - t) / 0.28));
      return Math.tanh((slam + strings + scream + tail) * 1.35) * fadeOut;
    }],
    ondata_scare_0: [2.35, (t, r) => {
      // Variante 1: botta viscerale sub-bass + violini stridenti in seconda minore + urlo graffiato.
      const slam = Math.sin(TAU * (34 * t + 14 * (1 - Math.exp(-t * 42)))) * env(t, 0, 0.28) * 1.25
        + b(r()) * env(t, 0, 0.18) * 3.6 + q(r()) * env(t, 0, 0.035) * 1.4;
      const vib = 1 + 0.035 * Math.sin(TAU * 19 * t) + 0.14 * Math.min(1, t * 0.9);
      const strings = (saw(t * 587 * vib) + saw(t * 622 * vib) + saw(t * 831 * vib) * 0.9 + saw(t * 1175 * vib) * 0.7) * 0.28 * Math.min(1, t * 60) * env(t, 0.012, 0.68);
      const shriekHz = 520 + 410 * Math.exp(-t * 3.4) + 70 * Math.sin(TAU * 43 * t);
      const shriek = Math.tanh((saw(t * shriekHz) * 1.6 + Math.sin(TAU * 2640 * t) * 0.55 + j(r()) * 0.75) * 2.8) * Math.min(1, t * 48) * env(t, 0.018, 0.44) * 0.58;
      const metal = (ring(t, 0.003, 392, 0.42) + ring(t, 0.007, 554, 0.34) + ring(t, 0.012, 1660, 0.22)) * 0.28;
      const drone = (Math.sin(TAU * 43 * t) + Math.sin(TAU * 46.2 * t) * 0.8 + i(r()) * 1.5) * 0.22 * env(t, 0.18, 0.95);
      const fadeOut = Math.min(1, Math.max(0, (2.35 - t) / 0.3));
      return Math.tanh((slam + strings + shriek + metal + drone) * 1.35) * fadeOut;
    }],
    ondata_scare_1: [2.45, (t, r) => {
      // Variante 2: colpo metallico spezzato + glissando acuto stile archi horror + ruggito distorto.
      const slam = Math.sin(TAU * (42 * t + 16 * (1 - Math.exp(-t * 38)))) * env(t, 0, 0.25) * 1.2
        + w(r()) * env(t, 0, 0.2) * 3.4 + ring(t, 0, 148, 0.22) * 0.75;
      const rise = 1 + 0.32 * (1 - Math.exp(-t * 2.2)) + 0.025 * Math.sin(TAU * 27 * t);
      const strings = (saw(t * 740 * rise) + saw(t * 784 * rise) + saw(t * 1046 * rise) * 0.85 + saw(t * 1480 * rise) * 0.65) * 0.26 * Math.min(1, t * 50) * env(t, 0.02, 0.72);
      const growlHz = 185 + 290 * Math.exp(-t * 2.2) + 48 * Math.sin(TAU * 29 * t);
      const scream = Math.tanh((saw(t * growlHz) * 1.5 + saw(t * growlHz * 2.97) * 0.9 + g(r()) * 0.9) * 3.1) * Math.min(1, t * 35) * env(t, 0.025, 0.56) * 0.56;
      const sting = (ring(t, 0.005, 1975, 0.26) + ring(t, 0.015, 2093, 0.24) + ring(t, 0.06, 988, 0.35)) * 0.24;
      const sub = (Math.sin(TAU * 39 * t) + Math.sin(TAU * 41.8 * t)) * 0.25 * env(t, 0.22, 0.95);
      const fadeOut = Math.min(1, Math.max(0, (2.45 - t) / 0.32));
      return Math.tanh((slam + strings + scream + sting + sub) * 1.35) * fadeOut;
    }],
    ondata_scare_2: [2.5, (t, r) => {
      // Variante 3: doppio battito/slam ravvicinato + cluster dissonante tagliente + urlo spezzato.
      const slam1 = Math.sin(TAU * (36 * t + 13 * (1 - Math.exp(-t * 45)))) * env(t, 0, 0.22) * 1.2 + b(r()) * env(t, 0, 0.14) * 3.2;
      const slam2 = t < 0.16 ? 0 : (Math.sin(TAU * (31 * (t - 0.16) + 10 * (1 - Math.exp(-(t - 0.16) * 40)))) * env(t, 0.16, 0.26) * 1.05 + b(r()) * env(t, 0.16, 0.16) * 2.6);
      const trem = 0.65 + 0.35 * Math.sin(TAU * 22 * t);
      const strings = (saw(t * 698) + saw(t * 740) + saw(t * 988) * 0.9 + saw(t * 1397) * 0.75) * 0.27 * trem * Math.min(1, t * 65) * env(t, 0.01, 0.78);
      const shriekHz = 610 - 260 * Math.min(1, t * 1.1) + 85 * Math.sin(TAU * 38 * t);
      const shriek = Math.tanh((saw(t * shriekHz) * 1.7 + ring(t, 0.015, 2960, 0.32) * 0.8 + x(r()) * 0.85) * 2.9) * Math.min(1, t * 45) * env(t, 0.02, 0.52) * 0.56;
      const scrape = (ring(t, 0.004, 466, 0.45) + ring(t, 0.165, 659, 0.36) + i(r()) * 1.6 * env(t, 0.16, 0.85)) * 0.25;
      const fadeOut = Math.min(1, Math.max(0, (2.5 - t) / 0.34));
      return Math.tanh((slam1 + slam2 + strings + shriek + scrape) * 1.35) * fadeOut;
    }],
    cade: [1.1, (t, r) => Math.sin(TAU * (150 * t - 52 * t * t)) * env(t, 0, 0.35) * 0.6 + b(r()) * env(t, 0.32, 0.1) * 3 + ring(t, 0.34, 71, 0.16) * 0.7],
    rialza: [0.9, (t, r) => ring(t, 0, 262, 0.16) * 0.3 + ring(t, 0.12, 392, 0.2) * 0.32 + ring(t, 0.26, 659, 0.3) * 0.26 + g(r()) * env(t, 0.26, 0.05) * 0.5 + Math.sin(TAU * 100 * t) * env(t, 0.26, 0.2) * 0.2],
    battito: [0.5, (t) => ring(t, 0, 54, 0.06) * 0.8 + ring(t, 0.19, 47, 0.07) * 0.6],
    sonagli: [0.5, (t) => [0, 0.05, 0.11, 0.19, 0.27].reduce((m, at, k) => m + ring(t, at, 3600 + ((k * 811) % 1900), 0.05) * 0.2 + ring(t, at + 0.012, 5100 + ((k * 577) % 1300), 0.035) * 0.13, 0)],
    aria: [0.5, (t, r) => x(r()) * Math.min(1, t * 60) * env(t, 0.06, 0.13) * 0.5],
    bossolo: [0.55, (t) => [[0, 5200, 1], [0.13, 5900, 0.55], [0.21, 5500, 0.3], [0.26, 6100, 0.18]].reduce((m, [at, hz, v]) => m + (ring(t, at!, hz!, 0.045) * 0.4 + ring(t, at!, hz! * 1.47, 0.025) * 0.2) * v!, 0)],
    respiro: [2.6, (t) => (ring(t, 0, 196, 0.9) + ring(t, 0.5, 147, 1.1)) * 0.28 + ring(t, 0.5, 588, 0.5) * 0.05],
    spoletta: [0.22, (t, r) => ring(t, 0, 2900, 0.022) * 0.6 + ring(t, 0.028, 4300, 0.018) * 0.45 + q(r()) * env(t, 0.04, 0.04) * 0.5 + Math.sin(TAU * 680 * t) * env(t, 0.045, 0.055) * 0.22],
    lancio: [0.24, (t, r) => u(r()) * Math.sin(Math.PI * Math.min(1, t / 0.24)) * 0.85],
    rimbalzo: [0.16, (t, r) => (ring(t, 0, 2150, 0.028) * 0.55 + ring(t, 0, 3420, 0.022) * 0.35 + ring(t, 0, 485, 0.016) * 0.3) + q(r()) * env(t, 0, 0.008) * 0.35],
    esplosione: [2.1, (t, r) => j(r()) * env(t, 0, 0.007) * 0.7 + y(r()) * env(t, 0.06, 0.55) * 5 + b(r()) * env(t, 0, 0.22) * 4.5 + Math.sin(TAU * (52 * t + 24 * (1 - Math.exp(-t * 18)))) * env(t, 0, 0.24) * 1.1 + p(r()) * env(t, 0.04, 0.34) * 2.2 + shards.reduce((m, [at, hz, dc]) => m + ring(t, at * 0.8 + 0.03, hz, dc) * 0.09, 0)],
    drop_spawn: [0.9, (t) => ring(t, 0, 587, 0.28) * 0.28 + ring(t, 0.09, 880, 0.32) * 0.3 + ring(t, 0.18, 1175, 0.38) * 0.32 + ring(t, 0.28, 1760, 0.4) * 0.2],
    drop_morte: [1.1, (t, r) => Math.sin(TAU * (78 * t + 14 * (1 - Math.exp(-t * 28)))) * env(t, 0, 0.28) * 0.9 + ring(t, 0.02, 220, 0.52) * 0.45 + ring(t, 0.02, 311, 0.46) * 0.35 + ring(t, 0.05, 110, 0.6) * 0.5 + q(r()) * env(t, 0, 0.08) * 0.45],
    drop_munizioni: [0.95, (t, r) => h(r()) * env(t, 0, 0.035) * 1.5 + ring(t, 0.03, 392, 0.22) * 0.35 + ring(t, 0.12, 523, 0.26) * 0.38 + ring(t, 0.22, 659, 0.34) * 0.38 + ring(t, 0.32, 1046, 0.42) * 0.28],
    drop_doppi: [1.0, (t) => ring(t, 0, 523, 0.28) * 0.32 + ring(t, 0.08, 659, 0.3) * 0.34 + ring(t, 0.16, 784, 0.36) * 0.36 + ring(t, 0.24, 1046, 0.48) * 0.4 + ring(t, 0.3, 1568, 0.38) * 0.22],
    // SNOCUTRICE: ingranaggi + archi elettrici crescenti (3,5 s), campana pronta, ritiro e armonica laser degli spari potenziati.
    snocutrice_lavora: [3.5, (t, r) => {
      const ramp = Math.min(1, t / 3.2), fade = Math.min(1, t * 8) * Math.min(1, (3.5 - t) * 6);
      const gear = (((t * (11 + ramp * 16)) % 1) < 0.28 ? 1 : 0.2) * v(r()) * 0.45;
      const hum = (Math.sin(TAU * (110 + ramp * 220) * t) * 0.26 + saw((55 + ramp * 110) * t) * 0.22);
      const zap = (Math.sin(TAU * (9 + ramp * 14) * t) > 0.65 ? q(r()) * 0.65 + Math.sin(TAU * (1200 + ramp * 1600) * t) * 0.22 : 0);
      const clank = ring(t, 0.05, 220, 0.08) * 0.55 + ring(t, 1.1, 310, 0.07) * 0.35 + ring(t, 2.2, 420, 0.07) * 0.4 + ring(t, 3.05, 580, 0.1) * 0.45;
      return (gear + hum + zap + clank) * fade;
    }],
    snocutrice_pronta: [1.1, (t, r) => x(r()) * env(t, 0, 0.14) * 0.55 + ring(t, 0.04, 587, 0.36) * 0.3 + ring(t, 0.14, 880, 0.42) * 0.34 + ring(t, 0.24, 1175, 0.48) * 0.36 + ring(t, 0.34, 1760, 0.45) * 0.26],
    snocutrice_ritira: [0.85, (t, r) => j(r()) * env(t, 0, 0.02) * 0.55 + ring(t, 0.02, 440, 0.2) * 0.3 + ring(t, 0.1, 659, 0.26) * 0.32 + ring(t, 0.19, 880, 0.34) * 0.34 + ring(t, 0.28, 1319, 0.36) * 0.24],
    sparo_potenziato: [0.22, (t, r) => Math.sin(TAU * (1420 * Math.exp(-t * 14) * t + 320 * t)) * env(t, 0, 0.065) * 0.58 + ring(t, 0, 1980, 0.032) * 0.28 + q(r()) * env(t, 0, 0.02) * 0.35],
  };
}

/** Effetti di sottofondo casuali e inquietanti: separati dai suoni di gioco per non alterare mostri, armi e oggetti. */
export function ambientRecipes(): Record<string, [secs: number, gen: Gen]> {
  const [f1, f2, f3, f4, f5, f6, f7] = [low(0.032), low(0.008), low(0.14), high(0.42), low(0.025), low(0.018), low(0.045)];
  const [f8, f9] = [low(0.01), high(0.55)];
  const creaks = [[0.08, 128, 540], [0.54, 114, 625], [1.12, 136, 480], [1.68, 108, 690]] as const;
  const drips = [[0.06, 0.9, 780], [0.56, 0.52, 860], [1.06, 0.28, 720]] as const;
  const cracks = [[0.04, 2450, 0.65], [0.19, 3680, 0.8], [0.27, 4520, 0.55], [0.64, 2940, 0.72], [0.71, 4120, 0.45], [1.14, 3310, 0.38]] as const;
  const fade = (t: number, secs: number, tail = 0.22) => Math.min(1, t * 24) * Math.min(1, Math.max(0, (secs - t) / tail));
  return {
    // Ululato di vento gelido che sibila tra gli infissi della sede.
    amb_folata: [3.8, (t, r) => {
      const a = Math.sin(Math.PI * Math.min(1, t / 3.8)) ** 1.4;
      const ph = 268 * t + 44 * Math.sin(0.9 * t) + 16 * Math.sin(2.2 * t);
      const air = f1(r()) - f2(r());
      return (air * 1.45 + Math.sin(TAU * ph) * 0.2 + Math.sin(TAU * ph * 1.498) * 0.1) * a;
    }],
    // Scricchiolio sinistro di travi e strutture sotto il peso della neve.
    amb_scricchiolio: [2.5, (t, r) => {
      const fr = f3(r());
      let s = 0;
      for (const [at, lo, hi] of creaks) {
        if (t < at) continue;
        const dt = t - at;
        s += Math.sin(TAU * (lo * dt + 14 * Math.sin(dt * 32))) * Math.exp(-dt / 0.16) * 0.42
          + ring(t, at + 0.025, hi, 0.11) * 0.28 + ring(t, at + 0.055, hi * 1.62, 0.065) * 0.16
          + fr * Math.exp(-dt / 0.09) * 0.36;
      }
      return s * fade(t, 2.5);
    }],
    // Ronzio e sfarfallio distante di un neon mezzo guasto.
    amb_neon: [2.2, (t, r) => {
      const w = Math.sin(Math.PI * Math.min(1, t / 2.2)) ** 0.75;
      const fl = (Math.sin(TAU * 7.4 * t) > -0.22 ? 1 : 0.08) * (Math.sin(TAU * 19.7 * t + 1.1) > -0.42 ? 1 : 0.12);
      const buzz = (Math.sin(TAU * 100 * t) * 0.42 + Math.sin(TAU * 200 * t) * 0.26 + Math.sin(TAU * 300 * t) * 0.14) * fl;
      const arc = f4(r()) * (env(t, 0.32, 0.024) * 0.55 + env(t, 1.08, 0.018) * 0.48 + env(t, 1.56, 0.015) * 0.35);
      return (buzz + arc) * w * fade(t, 2.2, 0.18);
    }],
    // Goccia gelida con eco vuota nei corridoi.
    amb_goccia: [1.8, (t) => {
      let s = 0;
      for (const [at, amp, hz] of drips) {
        if (t < at) continue;
        const dt = t - at;
        s += Math.sin(TAU * (hz * dt + 280 * dt * dt)) * Math.exp(-dt / 0.045) * amp * 0.62
          + ring(t, at, hz * 0.54, 0.24) * amp * 0.24;
      }
      return s * fade(t, 1.8, 0.2);
    }],
    // Tonfo sordo lontano: una porta che sbatte o una tubatura al piano di sopra.
    amb_colpo: [2.1, (t, r) => {
      const dt = Math.max(0, t - 0.03);
      const hit = t < 0.03 ? 0 : Math.sin(TAU * (52 * dt + 14 * (1 - Math.exp(-dt * 22)))) * Math.exp(-dt / 0.22) * 0.78 + f5(r()) * Math.exp(-dt / 0.16) * 2.4;
      const echo = t < 0.44 ? 0 : Math.sin(TAU * 46 * (t - 0.44)) * Math.exp(-(t - 0.44) / 0.24) * 0.34 + f6(r()) * Math.exp(-(t - 0.44) / 0.19) * 1.1;
      return (hit + echo) * fade(t, 2.1, 0.24);
    }],
    // Schiocchi del ghiaccio sulle vetrate per il gelo improvviso.
    amb_vetro: [2.0, (t, r) => {
      let s = f9(r()) * (env(t, 0.19, 0.012) * 0.35 + env(t, 0.64, 0.01) * 0.28);
      for (const [at, hz, amp] of cracks) {
        s += (ring(t, at, hz, 0.055) * 0.45 + ring(t, at, hz * 1.37, 0.032) * 0.24) * amp;
      }
      s += ring(t, 0.27, 1380, 0.34) * 0.16;
      return s * fade(t, 2.0, 0.2);
    }],
    // Corrente spettrale nei condotti: battimenti dissonanti che svaniscono nel buio.
    amb_lamento: [4.0, (t, r) => {
      const a = Math.sin(Math.PI * Math.min(1, t / 4.0)) ** 1.65;
      const p1 = 164 * t + 7 * Math.sin(1.15 * t);
      const p2 = 232 * t - 8.5 * Math.sin(0.85 * t);
      const p3 = 82 * t + 2.5 * Math.sin(0.65 * t);
      const breath = f7(r()) - f8(r());
      return (Math.sin(TAU * p1) * 0.3 + Math.sin(TAU * p2) * 0.23 + Math.sin(TAU * p3) * 0.2 + breath * 0.85) * a;
    }],
  };
}

/** Quanto del nostro suono sintetizzato resta sotto la registrazione: è ciò che dà un carattere a ogni arma. */
export const BLEND: Record<string, [recorded: number, own: number]> = {
  fusibile: [0.8, 0.45], schiaccianoci: [0.9, 0.5], abete: [0.85, 0.4], sonaglio: [0.7, 0.55], trifase: [0.75, 0.5], rivettatrice: [0.5, 0.75],
  eliolancia: [0.85, 0.5], fotone: [0.82, 0.45], eliostato: [0.85, 0.45], arco: [0.78, 0.5], accumulatore: [0.75, 0.5],
};

/** Le registrazioni ritagliate da scripts/risorse.ts: nome e varianti. */
export function readClips(bin: ArrayBuffer): { hz: number; clips: Map<string, Float32Array[]> } {
  const n = new DataView(bin).getUint32(0, true), info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))) as { hz: number; clips: [string, number[]][] };
  let at = 4 + n;
  return { hz: info.hz, clips: new Map(info.clips.map(([name, sizes]) => [name, sizes.map((k) => { const view = (at & 1) === 0 ? new Int16Array(bin, at, k) : new Int16Array(bin.slice(at, at + k * 2)); const a = Float32Array.from(view, (v) => v / 32768); at += k * 2; return a; })])) };
}

/** Sparo: ripresa vera più il nostro suono, poi una saturazione morbida che dà corpo senza alzare il picco. `step`: campioni nostri per ogni campione della ripresa. */
export function mixShot(clip: Float32Array, own: Float32Array, [a, k]: [number, number], step: number, out: Float32Array): void {
  let peak = 1e-6;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i] = clip[i]! * a + (own[Math.floor(i * step)] ?? 0) * k));
  for (let i = 0; i < out.length; i++) out[i] = (Math.tanh((out[i]! / peak) * 2.6) / Math.tanh(2.6)) * 0.95;
}

/** Calcola un suono e lo tiene sotto la saturazione. */
export function render(gen: Gen, rate: number, noise: () => number, out: Float32Array): void {
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i] = gen(i / rate, noise) * Math.min(1, (out.length - i) / 200)));
  if (peak > 0.95) for (let i = 0; i < out.length; i++) out[i]! *= 0.95 / peak;
}

/** Catena fissa, riusata: a ogni suono si crea solo la sorgente, che il browser vuole usa e getta. */
interface Voice { gain: GainNode; muffle: BiquadFilterNode; pan: PannerNode | null; busy: boolean; hrtf: boolean }

export class Sound {
  #ctx: AudioContext | null = null;
  #out!: GainNode;
  #buf = new Map<string, AudioBuffer[]>();
  #ambBuf: [string, AudioBuffer][] = [];
  #ambBus: GainNode | null = null;
  #ambTimer: ReturnType<typeof setTimeout> | null = null;
  #lastAmb = -1;
  #last = new Map<string, number>();
  /** Riverbero del capannone, solo per gli spari. */
  #hall!: ConvolverNode;
  #clips: ArrayBuffer | null;
  #placed: Voice[] = [];
  #plain: Voice[] = [];
  #x = 0;
  #z = 0;
  /** Quota dei piedi di chi ascolta. */
  #y = 0;
  #volume = 0.8;
  readonly #sim: Sim;
  constructor(sim: Sim, clips: ArrayBuffer) { this.#sim = sim; this.#clips = clips; }

  /** Va chiamato da un clic: prima il browser non lascia suonare. */
  start(): void {
    if (this.#ctx) { void this.#ctx.resume(); return; }
    const ctx = this.#ctx = new AudioContext({ latencyHint: 'interactive' });
    const limit = new DynamicsCompressorNode(ctx, { threshold: -12, ratio: 8, attack: 0.002, release: 0.12 });
    this.#out = new GainNode(ctx, { gain: this.#volume });
    this.#out.connect(limit).connect(ctx.destination);
    const voice = (hrtf: boolean, placed: boolean): Voice => {
      const gain = new GainNode(ctx), muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20_000 });
      const pan = placed ? new PannerNode(ctx, { panningModel: hrtf ? 'HRTF' : 'equalpower', distanceModel: 'inverse', refDistance: 2, rolloffFactor: 1.3 }) : null;
      gain.connect(muffle);
      if (pan) muffle.connect(pan).connect(this.#out); else muffle.connect(this.#out);
      return { gain, muffle, pan, busy: false, hrtf };
    };
    this.#placed = Array.from({ length: VOICES - FLAT }, (_, i) => voice(i < HRTF, true));
    this.#plain = Array.from({ length: FLAT }, () => voice(false, false));
    let seed = 1;
    const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
    for (const [name, [secs, gen]] of Object.entries(recipes())) {
      const b = ctx.createBuffer(1, Math.ceil(secs * ctx.sampleRate), ctx.sampleRate);
      render(gen, ctx.sampleRate, noise, b.getChannelData(0));
      this.#buf.set(name, [b]);
    }
    const { hz, clips } = readClips(this.#clips!);
    this.#clips = null;
    for (const [name, list] of clips) {
      const own = BLEND[name] && this.#buf.get(name)![0]!.getChannelData(0);
      this.#buf.set(name, list.map((clip) => {
        const b = ctx.createBuffer(1, clip.length, hz), out = b.getChannelData(0);
        if (own) mixShot(clip, own, BLEND[name]!, ctx.sampleRate / hz, out); else out.set(clip);
        return b;
      }));
    }
    // Vetro, cemento e soffitto alto: eco fitta e scura, meno di un secondo.
    const tail = ctx.createBuffer(2, Math.round(ctx.sampleRate * 0.9), ctx.sampleRate);
    for (const c of [0, 1]) { const d = tail.getChannelData(c), soft = low(0.32); for (let i = 0; i < d.length; i++) { const t = i / ctx.sampleRate; d[i] = soft(noise()) * Math.exp(-t / 0.19) * (t < 0.012 ? 0 : 1); } }
    this.#hall = new ConvolverNode(ctx, { buffer: tail });
    this.#hall.connect(new GainNode(ctx, { gain: 0.32 })).connect(this.#out);
    // Vento della tormenta, in ciclo senza stacco: 4 s con le estremità sfumate l'una nell'altra, modulato da raffiche lente.
    const len = 4 * ctx.sampleRate, wind = ctx.createBuffer(1, len, ctx.sampleRate), w = wind.getChannelData(0), f = low(0.012);
    for (let i = -8000; i < len; i++) { const v = f(noise()) * (0.7 + 0.3 * Math.sin((i / len) * TAU * 2)); if (i >= 0) w[i] = v * 2.4; }
    for (let i = 0; i < 6000; i++) w[len - 6000 + i] = w[len - 6000 + i]! * (1 - i / 6000) + w[i]! * (i / 6000);
    const windGain = new GainNode(ctx, { gain: 0.29 });
    const windLfo = new OscillatorNode(ctx, { type: 'sine', frequency: 0.09 });
    windLfo.connect(new GainNode(ctx, { gain: 0.08 })).connect(windGain.gain);
    const src = new AudioBufferSourceNode(ctx, { buffer: wind, loop: true });
    src.connect(windGain).connect(this.#out);
    src.start();
    windLfo.start();

    // Tappeto grave e freddo della sede buia: leggerissimo brusio strutturale modulato lentamente.
    const dLen = 6 * ctx.sampleRate, drone = ctx.createBuffer(1, dLen, ctx.sampleRate), dd = drone.getChannelData(0), df = low(0.005);
    for (let i = -8000; i < dLen; i++) {
      const t = i / ctx.sampleRate;
      const v = df(noise()) * 1.7 + Math.sin(TAU * 54 * t) * 0.16 + Math.sin(TAU * 81 * t) * 0.07;
      if (i >= 0) dd[i] = v;
    }
    for (let i = 0; i < 8000; i++) dd[dLen - 8000 + i] = dd[dLen - 8000 + i]! * (1 - i / 8000) + dd[i]! * (i / 8000);
    const droneGain = new GainNode(ctx, { gain: 0.11 });
    const droneLfo = new OscillatorNode(ctx, { type: 'sine', frequency: 0.055 });
    droneLfo.connect(new GainNode(ctx, { gain: 0.045 })).connect(droneGain.gain);
    const droneSrc = new AudioBufferSourceNode(ctx, { buffer: drone, loop: true });
    droneSrc.connect(droneGain).connect(this.#out);
    droneSrc.start();
    droneLfo.start();

    // Effetti ambientali spettrali e casuali su bus dedicato (non sottraggono voci ai suoni di gioco).
    this.#ambBus = new GainNode(ctx, { gain: 0.85 });
    this.#ambBus.connect(this.#out);
    this.#ambBuf = Object.entries(ambientRecipes()).map(([name, [secs, gen]]) => {
      const b = ctx.createBuffer(1, Math.ceil(secs * ctx.sampleRate), ctx.sampleRate);
      render(gen, ctx.sampleRate, noise, b.getChannelData(0));
      return [name, b];
    });
    this.#scheduleAmbient(2500 + Math.random() * 3500);
  }

  #scheduleAmbient(ms: number): void {
    if (this.#ambTimer !== null) clearTimeout(this.#ambTimer);
    this.#ambTimer = setTimeout(() => {
      this.#ambTimer = null;
      this.#playAmbient();
      // Ogni tanto una coppia ravvicinata di rumori lontani aumenta la tensione.
      const again = Math.random() < 0.18 ? 1600 + Math.random() * 2000 : 4200 + Math.random() * 8200;
      this.#scheduleAmbient(again);
    }, ms);
  }

  #playAmbient(): void {
    const ctx = this.#ctx;
    if (!ctx || ctx.state !== 'running' || !this.#ambBus || !this.#ambBuf.length) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const n = this.#ambBuf.length;
    const idx = n < 2 ? 0 : ((this.#lastAmb < 0 ? Math.floor(Math.random() * n) : this.#lastAmb + 1 + Math.floor(Math.random() * (n - 1))) % n);
    this.#lastAmb = idx;
    const [, buf] = this.#ambBuf[idx]!;
    const src = new AudioBufferSourceNode(ctx, { buffer: buf, playbackRate: 0.82 + Math.random() * 0.34 });
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1100 + Math.random() * 4200 });
    const gain = new GainNode(ctx, { gain: 0.14 + Math.random() * 0.18 });
    const wet = new GainNode(ctx, { gain: 0.25 + Math.random() * 0.4 });
    src.connect(filter).connect(gain);
    if (typeof StereoPannerNode !== 'undefined') {
      const pan = new StereoPannerNode(ctx, { pan: (Math.random() * 2 - 1) * 0.85 });
      gain.connect(pan).connect(this.#ambBus);
    } else {
      gain.connect(this.#ambBus);
    }
    gain.connect(wet).connect(this.#hall);
    src.onended = () => { src.disconnect(); filter.disconnect(); gain.disconnect(); wet.disconnect(); };
    src.start();
  }

  set volume(v: number) { this.#volume = v; if (this.#ctx) this.#out.gain.value = v; }

  listen(x: number, y: number, z: number, yaw: number): void {
    this.#y = y;
    this.#x = x;
    this.#z = z;
    const l = this.#ctx?.listener;
    if (!l) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = y + 1.65; l.positionZ.value = z;
      l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz;
    } else { l.setPosition(x, y + 1.65, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  /** Suono senza posizione: è mio, o riguarda tutti. */
  flat(name: string, vol = 1, rate = 1, delay = 0): void {
    for (const v of this.#plain) if (!v.busy) { this.#go(v, name, vol, rate, delay); return; }
  }

  /** `important`: pericoli vicini. Hanno le voci HRTF e quattro posti che gli altri non possono occupare. */
  at(name: string, x: number, y: number, z: number, vol = 1, rate = 1, important = false, maxDist = 26): void {
    const feet = y > 3.9 ? 4 : 0, d = Math.hypot(x - this.#x, (feet - this.#y) * 1.5, z - this.#z);
    if (!this.#ctx || d > maxDist) return;
    let pick: Voice | null = null;
    for (let i = important ? 0 : HRTF; i < this.#placed.length - (important ? 0 : 4); i++) if (!this.#placed[i]!.busy) { pick = this.#placed[i]!; break; }
    if (!pick) return;
    const pan = pick.pan!;
    pan.positionX.value = x; pan.positionY.value = y; pan.positionZ.value = z;
    const muffled = d > 0.5 && !this.#sim.x.sight(this.#x, this.#y, this.#z, x, feet, z); // c'è un vetro o un solaio in mezzo
    pick.muffle.frequency.value = muffled ? 620 : 20_000;
    this.#go(pick, name, muffled ? vol * 0.7 : vol, rate);
  }

  #go(v: Voice, name: string, vol: number, rate: number, delay = 0): void {
    // Mai due volte di fila la stessa ripresa.
    const list = this.#buf.get(name)!, k = list.length < 2 ? 0 : ((this.#last.get(name) ?? 0) + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    if (list.length > 1) this.#last.set(name, k);
    const src = new AudioBufferSourceNode(this.#ctx!, { buffer: list[k]!, playbackRate: rate });
    v.gain.gain.value = vol;
    v.busy = true;
    src.onended = () => { v.busy = false; src.disconnect(); };
    src.connect(v.gain);
    if (v.pan === null && (name in BLEND || name.startsWith('ondata'))) v.gain.connect(this.#hall); else if (v.pan === null) try { v.gain.disconnect(this.#hall); } catch { /* non era collegato */ }
    src.start(delay ? this.#ctx!.currentTime + delay : 0);
  }
}
