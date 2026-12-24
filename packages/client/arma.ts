// L'arma in mano: dove sta, come rincula, come si ricarica, cosa butta fuori.
// Niente animazioni registrate: molle per ciò che risponde al giocatore, tracce di pose per le ricariche.
import { AdditiveBlending, Color, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, NormalBlending, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, Vector3 } from 'three';
import { P } from '../sim/sim.ts';
import { gunMaterial, type Art, type GunUniforms } from './materia.ts';

type Six = [x: number, y: number, z: number, rx: number, ry: number, rz: number];
/** Righe [t, ...valori]: t da 0 a 1 sulla durata della ricarica, passaggi ammorbiditi. */
type Track = number[][];
interface Reload { gun: Track; left: Track; parts?: Record<number, Track>; cues: [t: number, sound: string, vol: number, rate?: number][]; drop?: number; lift?: number; /** Tempi in cui la sinistra tiene una noce. */ held?: [number, number][] }
interface Style {
  /** Posizione al fianco e in mira (z), quanto resta sotto la linea di mira, dove finisce la canna (z, y). */
  hip: [number, number, number]; aim: number; low: number; tip: [number, number];
  right: Six; left: Six; grip: number;
  /** Colpo: indietro (m/s), in su e di lato (rad/s), rollio; poi rigidità e smorzamento della molla. */
  kick: [back: number, up: number, side: number, roll: number]; spring: [k: number, d: number];
  /** Otturatore: parte 1 che arretra di `travel` in `time` secondi. */
  cycle?: { travel: number; time: number; lock?: boolean };
  flash: { color: string; size: number; jets: number; smoke: number };
  shell?: { form: string; at: [number, number, number]; after?: number };
  reload?: Reload; pivot?: Record<number, [number, number, number]>;
}

const DOWN: Six = [0, -9, 0, 0, 0, 0];
/** Mano sinistra fuori scena, in basso: va a prendere il pezzo nuovo. */
/** La torcia pronta al colpo, quando è l'unica cosa in mano. */
const TORCH_HOLD = [-0.16, 0.0, 0.03, 0.42, -0.36, 1.4, 1];
const POCKET = [-0.16, -0.36, 0.1, 0.5, -0.5, 2.4, 1];
/** Destra: palmo a sinistra attorno a un calcio inclinato di `tilt`. */
const fist = (y: number, z: number, tilt: number, ry = 0.06): Six => [0.002, y, z, -tilt, ry, -Math.PI / 2];
/** Sinistra: palmo in su sotto l'asta. */
const under = (y: number, z: number, ry = -0.75): Six => [0, y, z, 0.42, ry, Math.PI];

export const STYLES: Record<string, Style> = {
  fusibile: {
    hip: [0.112, -0.094, -0.345], aim: -0.07, low: 0.002, tip: [-0.215, -0.031], right: fist(-0.142, 0.032, 0.3), left: [-0.014, -0.15, 0.02, 0.1, -0.32, 1.85], grip: 1,
    kick: [1.5, 9, 1.6, 3], spring: [330, 21], cycle: { travel: 0.03, time: 0.085, lock: true }, flash: { color: '#ffb861', size: 0.1, jets: 2, smoke: 1 }, shell: { form: 'x-fusibile', at: [0.016, -0.02, -0.02] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.02, 0.02, 0.03, 0.42, 0.22, -0.5], [0.5, -0.025, 0.012, 0.035, 0.38, 0.25, -0.46], [0.585, -0.02, 0.04, 0.03, 0.5, 0.2, -0.42], [0.68, -0.015, 0.02, 0.02, 0.3, 0.1, -0.2], [0.8, 0, 0, 0.012, 0.12, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, -0.014, -0.15, 0.02, 0.1, -0.32, 1.85, 1], [0.14, -0.05, -0.24, 0.06, 0.4, -0.3, 1.9, 1], [0.28, ...POCKET], [0.42, -0.03, -0.32, 0.09, 0.5, -0.2, 2.5, 1], [0.56, -0.008, -0.222, 0.058, 0.3, -0.2, 2.6, 1], [0.64, -0.008, -0.222, 0.058, 0.3, -0.2, 2.6, 1], [0.8, -0.014, -0.15, 0.02, 0.1, -0.32, 1.85, 1], [1, -0.014, -0.15, 0.02, 0.1, -0.32, 1.85, 1]],
      parts: { 2: [[0, 0, 0, 0, 0, 0, 0], [0.13, 0, 0, 0, 0, 0, 0], [0.3, 0, -0.34, 0.1, 0.5, 0, 0], [0.301, ...DOWN], [0.41, ...DOWN], [0.42, -0.02, -0.12, 0.04, 0, 0, 0], [0.56, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.12, 'mag-fuori', 0.6], [0.54, 'mag-dentro', 0.75], [0.74, 'carrello', 0.7]], drop: 0.76,
    },
  },
  schiaccianoci: {
    hip: [0.13, -0.115, -0.3], aim: 0.02, low: 0.012, tip: [-0.525, -0.034], right: [0.004, -0.112, 0.1, -0.35, 0.12, -1.75], left: under(-0.092, -0.24), grip: 0.25,
    kick: [3.6, 15, 3, 7], spring: [190, 15.5], flash: { color: '#ffa24a', size: 0.2, jets: 4, smoke: 3 }, pivot: { 2: [0, -0.082, -0.1], 1: [0, -0.012, 0.0] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.03, -0.02, 0.02, 0.12, 0.25, -0.28], [0.22, -0.05, -0.02, 0, 0.3, 0.3, -0.3], [0.42, -0.05, -0.03, 0.01, 0.26, 0.32, -0.3], [0.5, -0.05, -0.02, 0.01, 0.3, 0.32, -0.3], [0.62, -0.05, -0.03, 0.01, 0.26, 0.32, -0.3], [0.74, -0.03, -0.03, 0, 0.12, 0.2, -0.2], [0.8, -0.02, 0.01, 0.01, 0.2, 0.1, -0.05], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.092, -0.24, 0.42, -0.75, Math.PI, 0.25], [0.22, -0.01, -0.21, -0.2, 0.42, -0.75, Math.PI, 0.25], [0.32, ...POCKET], [0.42, -0.05, -0.02, 0.02, 0.3, -0.5, 2.2, 1], [0.48, -0.03, -0.035, -0.045, 0.2, -0.45, 2.2, 1], [0.54, -0.05, 0, 0.03, 0.3, -0.5, 2.2, 1], [0.6, -0.012, -0.035, -0.045, 0.2, -0.45, 2.2, 1], [0.68, -0.03, -0.1, -0.1, 0.4, -0.7, 2.9, 0.6], [0.75, -0.01, -0.15, -0.22, 0.42, -0.75, Math.PI, 0.25], [0.8, 0, -0.092, -0.24, 0.42, -0.75, Math.PI, 0.25], [1, 0, -0.092, -0.24, 0.42, -0.75, Math.PI, 0.25]],
      parts: { 1: [[0, 0, 0, 0, 0, 0, 0], [0.1, 0, 0, 0, 0.55, 0, 0], [0.7, 0, 0, 0, 0.5, 0, 0], [0.8, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], 2: [[0, 0, 0, 0, 0, 0, 0], [0.1, 0, 0, 0, 0, 0, 0], [0.2, 0, 0, 0, -0.62, 0, 0], [0.24, 0, 0, 0, -0.56, 0, 0], [0.7, 0, 0, 0, -0.58, 0, 0], [0.785, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.08, 'leva', 0.6, 1.2], [0.17, 'canne-apri', 0.75], [0.46, 'cartuccia', 0.8], [0.58, 'cartuccia', 0.8, 1.08], [0.76, 'canne-chiudi', 0.95]], drop: 0.78, lift: 0.35, held: [[0.3, 0.475], [0.51, 0.595]],
    },
    shell: { form: 'x-noce', at: [0, -0.02, -0.08], after: 0.21 },
  },
  abete: {
    hip: [0.125, -0.11, -0.27], aim: 0.06, low: 0.002, tip: [-0.695, -0.03], right: fist(-0.122, 0.1, 0.42), left: under(-0.079, -0.3), grip: 0.1,
    kick: [2.6, 10, 1.6, 3.4], spring: [240, 18], cycle: { travel: 0.055, time: 0.14 }, flash: { color: '#ffc070', size: 0.13, jets: 3, smoke: 2 }, shell: { form: 'x-ottone', at: [0.024, -0.022, -0.05] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.03, 0.0, 0.03, 0.3, 0.12, 0.3], [0.5, -0.035, -0.005, 0.03, 0.26, 0.14, 0.3], [0.56, -0.035, -0.03, 0.03, 0.2, 0.14, 0.26], [0.7, -0.02, -0.01, 0.02, 0.18, 0.08, 0.2], [0.8, -0.01, 0.005, 0.03, 0.2, 0, 0.05], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.079, -0.3, 0.42, -0.75, Math.PI, 0.1], [0.16, -0.04, -0.2, -0.16, 0.4, -0.6, 2.8, 1], [0.27, ...POCKET], [0.4, -0.05, 0.03, -0.02, 0.9, -0.6, 1.2, 1], [0.54, -0.015, 0.012, -0.05, 0.9, -0.6, 1.0, 1], [0.6, -0.03, 0.03, -0.04, 0.9, -0.6, 1.0, 1], [0.76, 0, -0.1, -0.28, 0.42, -0.75, Math.PI, 0.3], [0.86, 0, -0.079, -0.3, 0.42, -0.75, Math.PI, 0.1], [1, 0, -0.079, -0.3, 0.42, -0.75, Math.PI, 0.1]],
      parts: { 1: [[0, 0, 0, 0, 0, 0, 0], [0.06, 0, 0, 0, 0, 0, 0], [0.12, 0, 0, 0.06, 0, 0, 0], [0.72, 0, 0, 0.06, 0, 0, 0], [0.76, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], 2: [[0, ...DOWN], [0.36, ...DOWN], [0.4, -0.02, 0.09, 0.02, 0.2, 0, 0], [0.5, 0, 0.05, 0, 0, 0, 0], [0.56, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.07, 'otturatore', 0.55, 1.1], [0.48, 'fucile-dentro', 0.8], [0.72, 'otturatore', 0.75]], drop: 0.76,
    },
  },
  sonaglio: {
    hip: [0.125, -0.105, -0.31], aim: 0.02, low: 0.002, tip: [-0.41, -0.042], right: fist(-0.126, 0.045, 0.24), left: under(-0.075, -0.31), grip: 0.45,
    kick: [1.15, 4.2, 2.4, 2.6], spring: [420, 25], cycle: { travel: 0.045, time: 0.07 }, flash: { color: '#ffc46a', size: 0.095, jets: 3, smoke: 1 }, shell: { form: 'x-ottone', at: [0.024, -0.03, -0.08] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.04, 0.02, 0.02, 0.32, 0.24, -0.42], [0.5, -0.045, 0.012, 0.02, 0.28, 0.26, -0.4], [0.58, -0.04, 0.045, 0.02, 0.4, 0.22, -0.36], [0.7, -0.03, 0.01, 0.02, 0.2, 0.12, 0.12], [0.8, -0.02, 0.005, 0.035, 0.16, 0.04, 0.16], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.075, -0.31, 0.42, -0.75, Math.PI, 0.45], [0.12, -0.05, -0.155, -0.14, 0.35, -0.65, 2.5, 0.6], [0.28, ...POCKET], [0.42, -0.06, -0.28, -0.1, 0.4, -0.6, 2.5, 0.6], [0.55, -0.045, -0.155, -0.14, 0.35, -0.65, 2.5, 0.6], [0.62, -0.045, -0.155, -0.14, 0.35, -0.65, 2.5, 0.6], [0.82, 0, -0.075, -0.31, 0.42, -0.75, Math.PI, 0.45], [1, 0, -0.075, -0.31, 0.42, -0.75, Math.PI, 0.45]],
      parts: { 1: [[0, 0, 0, 0, 0, 0, 0], [0.7, 0, 0, 0, 0, 0, 0], [0.76, 0, 0, 0.05, 0, 0, 0], [0.8, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], 2: [[0, 0, 0, 0, 0, 0, 0], [0.12, 0, 0, 0, 0, 0, 0], [0.28, -0.12, -0.3, 0.16, 0.4, 0, 0.5], [0.281, ...DOWN], [0.4, ...DOWN], [0.42, -0.02, -0.13, 0.04, 0.3, 0, 0], [0.55, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.1, 'fucile-fuori', 0.65, 1.15], [0.16, 'sonagli', 0.5], [0.53, 'mag-dentro', 0.8, 0.9], [0.55, 'sonagli', 0.45, 1.1], [0.74, 'carrello', 0.75, 1.1]], drop: 0.78,
    },
  },
  trifase: {
    hip: [0.125, -0.105, -0.3], aim: 0.03, low: 0.002, tip: [-0.555, -0.045], right: fist(-0.138, 0.042, 0.26), left: under(-0.088, -0.29), grip: 0,
    kick: [1.7, 5.6, 1.4, 2.4], spring: [300, 21], cycle: { travel: 0.034, time: 0.07 }, flash: { color: '#9fdcff', size: 0.12, jets: 3, smoke: 1 }, shell: { form: 'x-ottone', at: [0.03, -0.034, -0.06] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.04, 0.015, 0.02, 0.3, 0.2, -0.42], [0.5, -0.045, 0.01, 0.02, 0.27, 0.22, -0.4], [0.575, -0.04, 0.045, 0.02, 0.4, 0.2, -0.36], [0.7, -0.02, 0.01, 0.02, 0.2, 0.1, 0.1], [0.82, -0.02, 0.0, 0.035, 0.16, 0.02, 0.16], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.088, -0.29, 0.42, -0.75, Math.PI, 0], [0.12, -0.02, -0.18, -0.115, 0.4, -0.5, 2.5, 1], [0.27, ...POCKET], [0.42, -0.03, -0.31, -0.06, 0.4, -0.4, 2.5, 1], [0.55, -0.012, -0.185, -0.115, 0.4, -0.5, 2.5, 1], [0.62, -0.012, -0.185, -0.115, 0.4, -0.5, 2.5, 1], [0.84, 0, -0.088, -0.29, 0.42, -0.75, Math.PI, 0], [1, 0, -0.088, -0.29, 0.42, -0.75, Math.PI, 0]],
      parts: { 1: [[0, 0, 0, 0, 0, 0, 0], [0.7, 0, 0, 0, 0, 0, 0], [0.77, 0, 0, 0.045, 0, 0, 0], [0.8, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], 2: [[0, 0, 0, 0, 0, 0, 0], [0.11, 0, 0, 0, 0, 0, 0], [0.27, 0.01, -0.4, 0.1, 0.5, 0, 0.2], [0.271, ...DOWN], [0.4, ...DOWN], [0.42, -0.02, -0.13, 0.05, 0.25, 0, 0], [0.55, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.1, 'fucile-fuori', 0.7], [0.53, 'fucile-dentro', 0.85], [0.74, 'otturatore', 0.75, 1.1]], drop: 0.78,
    },
  },
  rivettatrice: {
    hip: [0.135, -0.105, -0.31], aim: 0.01, low: 0.002, tip: [-0.475, -0.052], right: fist(-0.17, 0.018, 0.12), left: under(-0.128, -0.19, -0.7), grip: 0,
    kick: [2.1, 4.4, 1.2, 1.8], spring: [360, 19], cycle: { travel: 0.036, time: 0.12 }, flash: { color: '#d6e8f0', size: 0.075, jets: 2, smoke: 3 }, shell: { form: 'x-rivetto', at: [0.04, -0.05, -0.2] }, pivot: { 2: [-0.068, -0.08, -0.09] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.1, 0.03, 0.02, 0.02, 0.18, -0.35, 0.3], [0.52, 0.035, 0.01, 0.02, 0.15, -0.38, 0.32], [0.58, 0.05, 0.012, 0.02, 0.15, -0.42, 0.34], [0.72, 0.02, 0, 0.02, 0.1, -0.1, 0.1], [0.8, 0.01, 0.0, 0.05, 0.14, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.128, -0.19, 0.42, -0.7, Math.PI, 0], [0.12, -0.12, -0.09, -0.08, 0.2, -0.75, 1.5, 1], [0.27, ...POCKET], [0.4, -0.22, -0.12, -0.02, 0.2, -0.8, 1.5, 1], [0.56, -0.118, -0.085, -0.08, 0.2, -0.75, 1.5, 1], [0.64, -0.13, -0.085, -0.08, 0.2, -0.75, 1.5, 1], [0.76, 0, -0.1, -0.3, 0.42, -0.7, Math.PI, 0.4], [0.82, 0, -0.1, -0.26, 0.42, -0.7, Math.PI, 0.4], [0.92, 0, -0.128, -0.19, 0.42, -0.7, Math.PI, 0], [1, 0, -0.128, -0.19, 0.42, -0.7, Math.PI, 0]],
      parts: { 1: [[0, 0, 0, 0, 0, 0, 0], [0.76, 0, 0, 0, 0, 0, 0], [0.81, 0, 0, 0.045, 0, 0, 0], [0.86, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], 2: [[0, 0, 0, 0, 0, 0, 0], [0.12, 0, 0, 0, 0, 0, 0], [0.26, -0.18, -0.3, 0.12, 2.4, 0.4, 0], [0.261, ...DOWN], [0.38, ...DOWN], [0.4, -0.11, -0.03, 0.05, -2, 0, 0], [0.56, 0, 0, 0, 0.6, 0, 0], [0.66, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.1, 'incastro', 0.6], [0.54, 'incastro', 0.8, 0.8], [0.58, 'nastro', 0.5], [0.78, 'leva', 0.8, 0.8], [0.84, 'aria', 0.4]], drop: 0.8,
    },
  },
  puntale: {
    hip: [0.12, -0.115, -0.29], aim: 0.03, low: 0.004, tip: [-0.52, -0.03], right: fist(-0.136, 0.092, 0.4), left: under(-0.079, -0.24), grip: 0.2,
    kick: [1.4, 3.6, 1, 2.6], spring: [170, 13], flash: { color: '#ffe9a0', size: 0, jets: 0, smoke: 0 }, pivot: { 1: [0, -0.034, -0.328] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.03, 0, 0.04, 0.45, 0.15, 0.12], [0.36, -0.03, -0.03, 0.07, 0.5, 0.15, 0.12], [0.46, -0.03, -0.01, 0.03, 0.34, 0.18, 0.2], [0.72, -0.035, -0.012, 0.03, 0.3, 0.2, 0.22], [0.8, -0.02, 0, 0.02, 0.2, 0.1, 0.1], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.079, -0.24, 0.42, -0.75, Math.PI, 0.2], [0.12, -0.015, -0.02, -0.33, 0.6, -0.4, 0.5, 1], [0.34, -0.015, -0.01, -0.13, 0.6, -0.4, 0.5, 1], [0.44, ...POCKET], [0.58, -0.02, 0.05, -0.3, 0.8, -0.6, 0.9, 1], [0.7, -0.012, 0.0, -0.27, 0.7, -0.6, 0.9, 1], [0.76, -0.03, 0.02, -0.26, 0.7, -0.6, 0.9, 1], [0.9, 0, -0.079, -0.24, 0.42, -0.75, Math.PI, 0.2], [1, 0, -0.079, -0.24, 0.42, -0.75, Math.PI, 0.2]],
      parts: { 2: [[0, ...DOWN], [0.52, ...DOWN], [0.56, 0, 0.09, -0.06, 0.2, 0, 0], [0.7, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.12, 'nastro', 0.6, 0.8], [0.34, 'incastro', 0.85, 0.9], [0.69, 'scatto', 0.8]], drop: 0.72,
    },
  },
  mezzogiorno: {
    hip: [0.13, -0.115, -0.34], aim: 0, low: 0.03, tip: [-0.335, -0.07], right: fist(-0.166, 0.034, 0.22), left: under(-0.148, -0.19, -0.6), grip: 0.3,
    kick: [0.22, 0.7, 0.9, 0.6], spring: [260, 16], flash: { color: '#ffc46a', size: 0.12, jets: 0, smoke: 0 }, pivot: { 1: [-0.036, -0.034, 0], 2: [0.036, -0.034, 0] },
  },
  eliolancia: {
    hip: [0.155, -0.125, -0.34], aim: -0.05, low: 0.088, tip: [-0.56, -0.042], right: fist(-0.145, 0.04, 0.24), left: under(-0.118, -0.25, -0.65), grip: 0.2,
    kick: [4.2, 17, 2.4, 5.2], spring: [155, 13.5], flash: { color: '#ff8828', size: 0.26, jets: 4, smoke: 4 },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.16, -0.03, 0.01, 0.04, 0.42, 0.22, -0.26], [0.64, -0.035, 0.01, 0.04, 0.36, 0.24, -0.24], [0.76, -0.015, 0.02, 0.02, 0.18, 0.1, -0.08], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.118, -0.25, 0.42, -0.65, Math.PI, 0.2], [0.26, ...POCKET], [0.54, -0.01, -0.06, -0.44, 0.5, -0.3, 2.1, 0.9], [0.72, -0.01, -0.08, -0.36, 0.45, -0.4, 2.3, 0.6], [1, 0, -0.118, -0.25, 0.42, -0.65, Math.PI, 0.2]],
      parts: { 2: [[0, ...DOWN], [0.46, ...DOWN], [0.52, 0, 0, -0.22, 0, 0, 0], [0.72, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.14, 'leva', 0.7, 0.75], [0.58, 'fucile-dentro', 0.85, 0.82], [0.78, 'canne-chiudi', 0.85, 0.85]], drop: 0.78,
    },
  },
  fotone: {
    hip: [0.118, -0.095, -0.34], aim: -0.06, low: 0.004, tip: [-0.24, -0.032], right: fist(-0.144, 0.03, 0.28), left: [-0.014, -0.15, 0.02, 0.1, -0.32, 1.85], grip: 1,
    kick: [1.9, 10.5, 1.8, 3.2], spring: [300, 19.5], cycle: { travel: 0.026, time: 0.11 }, flash: { color: '#38ff7a', size: 0.15, jets: 3, smoke: 1 },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.16, -0.02, 0.02, 0.03, 0.4, 0.22, -0.46], [0.56, -0.02, 0.02, 0.03, 0.36, 0.22, -0.44], [0.72, -0.01, 0.01, 0.02, 0.2, 0.08, -0.18], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, -0.014, -0.15, 0.02, 0.1, -0.32, 1.85, 1], [0.28, ...POCKET], [0.56, -0.008, -0.22, 0.05, 0.3, -0.2, 2.5, 1], [0.8, -0.014, -0.15, 0.02, 0.1, -0.32, 1.85, 1], [1, -0.014, -0.15, 0.02, 0.1, -0.32, 1.85, 1]],
      parts: { 2: [[0, 0, 0, 0, 0, 0, 0], [0.14, 0, 0, 0, 0, 0, 0], [0.3, 0, -0.3, 0.08, 0.4, 0, 0], [0.301, ...DOWN], [0.42, ...DOWN], [0.56, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.14, 'mag-fuori', 0.65, 1.15], [0.55, 'mag-dentro', 0.8, 1.12], [0.76, 'scatto', 0.75, 1.25]], drop: 0.74,
    },
  },
  eliostato: {
    hip: [0.128, -0.11, -0.29], aim: 0.05, low: 0.028, tip: [-0.67, -0.035], right: fist(-0.132, 0.085, 0.34), left: under(-0.085, -0.28, -0.7), grip: 0.15,
    kick: [3.2, 13.5, 1.4, 3.8], spring: [210, 16], flash: { color: '#ffe690', size: 0.18, jets: 3, smoke: 2 },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.03, 0, 0.03, 0.3, 0.16, 0.25], [0.55, -0.03, -0.01, 0.03, 0.26, 0.18, 0.22], [0.76, -0.015, 0, 0.02, 0.14, 0.06, 0.1], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.085, -0.28, 0.42, -0.7, Math.PI, 0.15], [0.28, ...POCKET], [0.56, -0.02, -0.16, -0.14, 0.4, -0.5, 2.5, 0.9], [0.82, 0, -0.085, -0.28, 0.42, -0.7, Math.PI, 0.15], [1, 0, -0.085, -0.28, 0.42, -0.7, Math.PI, 0.15]],
      parts: { 2: [[0, 0, 0, 0, 0, 0, 0], [0.14, 0, 0, 0, 0, 0, 0], [0.28, 0, -0.34, 0.08, 0.3, 0, 0], [0.281, ...DOWN], [0.42, ...DOWN], [0.56, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.12, 'fucile-fuori', 0.7, 0.85], [0.54, 'fucile-dentro', 0.85, 0.85], [0.78, 'otturatore', 0.8, 0.92]], drop: 0.78,
    },
  },
  arco: {
    hip: [0.125, -0.105, -0.3], aim: 0.02, low: 0.032, tip: [-0.5, -0.036], right: fist(-0.14, 0.04, 0.25), left: under(-0.095, -0.27, -0.72), grip: 0.15,
    kick: [1.35, 4.8, 1.5, 2.5], spring: [310, 21], cycle: { travel: 0.028, time: 0.09 }, flash: { color: '#40e0ff', size: 0.14, jets: 4, smoke: 1 },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.03, 0.015, 0.02, 0.32, 0.2, -0.38], [0.56, -0.035, 0.015, 0.02, 0.28, 0.22, -0.35], [0.78, -0.015, 0, 0.02, 0.14, 0.06, 0.08], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.095, -0.27, 0.42, -0.72, Math.PI, 0.15], [0.28, ...POCKET], [0.56, -0.01, -0.18, -0.14, 0.4, -0.5, 2.4, 0.9], [0.82, 0, -0.095, -0.27, 0.42, -0.72, Math.PI, 0.15], [1, 0, -0.095, -0.27, 0.42, -0.72, Math.PI, 0.15]],
      parts: { 2: [[0, 0, 0, 0, 0, 0, 0], [0.14, 0, 0, 0, 0, 0, 0], [0.28, 0, -0.35, 0.08, 0.4, 0, 0], [0.281, ...DOWN], [0.42, ...DOWN], [0.56, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.12, 'fucile-fuori', 0.65, 1.15], [0.54, 'incastro', 0.85, 1.1], [0.78, 'scatto', 0.75, 1.25]], drop: 0.78,
    },
  },
  accumulatore: {
    hip: [0.14, -0.12, -0.32], aim: 0.01, low: 0.044, tip: [-0.585, -0.042], right: fist(-0.15, 0.05, 0.22), left: under(-0.125, -0.24, -0.65), grip: 0.2,
    kick: [1.55, 3.6, 1.6, 2.1], spring: [360, 20], flash: { color: '#ffb840', size: 0.13, jets: 3, smoke: 2 }, pivot: { 1: [0, -0.042, -0.4] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.12, 0.03, 0.02, 0.02, 0.18, -0.32, 0.26], [0.58, 0.035, 0.01, 0.02, 0.15, -0.34, 0.28], [0.8, 0.01, 0, 0.03, 0.1, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, 0, -0.125, -0.24, 0.42, -0.65, Math.PI, 0.2], [0.28, ...POCKET], [0.58, -0.08, -0.12, -0.12, 0.3, -0.65, 1.8, 0.9], [0.84, 0, -0.125, -0.24, 0.42, -0.65, Math.PI, 0.2], [1, 0, -0.125, -0.24, 0.42, -0.65, Math.PI, 0.2]],
      parts: { 2: [[0, 0, 0, 0, 0, 0, 0], [0.14, 0, 0, 0, 0, 0, 0], [0.28, -0.14, -0.32, 0.1, 1.2, 0.3, 0], [0.281, ...DOWN], [0.42, ...DOWN], [0.58, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.12, 'incastro', 0.7, 0.78], [0.56, 'incastro', 0.85, 0.72], [0.8, 'leva', 0.8, 0.85]], drop: 0.8,
    },
  },
  tagliabete: {
    hip: [0.195, -0.125, -0.35], aim: -0.075, low: 0.092, tip: [-0.75, -0.062], right: [0.026, -0.135, 0.095, -0.14, 0.06, -Math.PI / 2], left: [-0.086, -0.03, -0.1, 0.12, -0.45, 1.55], grip: 0.9,
    kick: [0.35, 0.9, 1.2, 0.9], spring: [380, 22], flash: { color: '#ff9640', size: 0, jets: 0, smoke: 1 }, pivot: { 2: [-0.03, -0.114, 0.006] },
    reload: {
      gun: [[0, 0, 0, 0, 0, 0, 0], [0.14, 0.02, 0.02, 0.02, 0.16, -0.34, 0.34], [0.54, 0.025, 0.015, 0.02, 0.14, -0.36, 0.36], [0.68, 0.012, 0.02, 0.02, 0.12, -0.18, 0.2], [0.8, 0.005, 0.03, 0.03, 0.22, -0.06, 0.08], [1, 0, 0, 0, 0, 0, 0]],
      left: [[0, -0.086, -0.03, -0.1, 0.12, -0.45, 1.55, 0.9], [0.14, -0.082, -0.12, 0.01, 0.2, -0.7, 1.5, 1], [0.28, ...POCKET], [0.42, -0.15, -0.17, 0.03, 0.2, -0.75, 1.5, 1], [0.56, -0.08, -0.12, 0.01, 0.2, -0.7, 1.5, 1], [0.68, -0.075, -0.07, -0.018, 0.18, -0.58, 1.5, 1], [0.78, -0.125, -0.045, 0.025, 0.22, -0.48, 1.5, 1], [0.9, -0.086, -0.03, -0.1, 0.12, -0.45, 1.55, 0.9], [1, -0.086, -0.03, -0.1, 0.12, -0.45, 1.55, 0.9]],
      parts: { 2: [[0, 0, 0, 0, 0, 0, 0], [0.14, 0, 0, 0, 0, 0, 0], [0.28, -0.14, -0.28, 0.08, 0.8, 0.2, 0], [0.281, ...DOWN], [0.4, ...DOWN], [0.42, -0.09, -0.08, 0.04, 0.2, 0, 0], [0.56, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]] },
      cues: [[0.12, 'incastro', 0.6, 0.82], [0.54, 'incastro', 0.82, 0.96], [0.75, 'tagliabete', 0.65, 0.9]], drop: 0.78,
    },
  },
};

/** Valori della traccia all'istante `t`. */
function sample(tr: Track, t: number, out: Float32Array): void {
  let i = 0;
  while (i < tr.length - 2 && t >= tr[i + 1]![0]!) i++;
  const a = tr[i]!, b = tr[i + 1]!, q = Math.min(1, Math.max(0, (t - a[0]!) / Math.max(1e-5, b[0]! - a[0]!))), hop = a[2]! < -5 || b[2]! < -5, f = hop ? (q < 1 ? 0 : 1) : q * q * (3 - 2 * q); // da nascosto a visibile di scatto, mai attraversando lo schermo
  for (let k = 1; k < a.length; k++) out[k - 1] = a[k]! + (b[k]! - a[k]!) * f;
}

/** Mano sinistra con la pallina, in secondi da quando si preme: la prende in basso, la mostra, strappa l'anello, la tiene pronta dietro. */
const COOK: Track = [
  [0, -0.16, -0.36, 0.1, 0.5, -0.5, 2.4, 1], [0.17, -0.1, 0.0, -0.08, 0.45, -0.25, 1.55, 1], [0.27, -0.075, 0.02, -0.1, 0.35, 0.0, 1.45, 1], [0.34, -0.15, 0.05, -0.05, 0.6, -0.45, 1.85, 1],
  [0.6, -0.17, 0.1, -0.02, 0.42, -0.2, 1.75, 1], [1.1, -0.19, 0.14, 0.04, 0.62, -0.18, 1.8, 1], [9, -0.19, 0.14, 0.04, 0.62, -0.18, 1.8, 1],
];
/** Lancio, da 0 a 1: carica dietro la spalla, frustata in avanti con le dita che si aprono, il braccio prosegue e torna all'arma. */
const TOSS: Track = [
  [0, -0.2, 0.17, 0.1, 0.95, -0.25, 1.75, 1], [0.13, -0.19, 0.2, 0.09, 1.05, -0.28, 1.7, 1], [0.32, -0.07, 0.08, -0.34, 0.42, -0.22, 1.5, 0.1], [0.5, -0.02, -0.1, -0.37, 0.62, -0.26, 1.3, 0], [0.72, -0.03, -0.34, -0.24, 0.75, -0.3, 1.6, 0.4], [1, -0.02, -0.36, -0.1, 0.6, -0.4, 2.2, 0.5],
];
/** Momento del lancio in cui la pallina lascia la mano. */
const LET_GO = 0.27;

/** Molla smorzata, a passi brevi: lo stesso rinculo a 30, 60 o 144 immagini al secondo. */
class Spring {
  x = 0; v = 0;
  step(dt: number, k: number, d: number, to = 0): void {
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += ((to - this.x) * k - this.v * d) * h; this.x += this.v * h; }
  }
}
const lim = (v: number) => Math.max(-0.075, Math.min(0.075, v));
const ease = (t: number) => t * t * (3 - 2 * t);
const PUFFS = 10, SHELLS = 12;

const SPRITE_V = /* glsl */ `
attribute vec4 aCell; attribute vec4 aLook; varying vec2 vU; varying vec4 vL;
void main() { vU = (aCell.xy + vec2(uv.x, 1. - uv.y)) * vec2(.25, .3333); vL = aLook; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`;
const SPRITE_F = /* glsl */ `
varying vec2 vU; varying vec4 vL; uniform sampler2D tMap; uniform float uAdd;
void main() {
  float a = texture2D(tMap, vU).r;
  // Vampata: il cuore è quasi bianco, i bordi prendono il colore dell'arma. Fumo: grigio che si dirada.
  if (uAdd > .5) gl_FragColor = vec4(mix(vL.rgb, vec3(1., .97, .9), smoothstep(.45, 1., a)) * a * vL.a, 1.);
  else gl_FragColor = vec4(vL.rgb, a * vL.a);
  #include <colorspace_fragment>
}`;

/** Quadretti con un riquadro del foglio effetti ciascuno, in un solo disegno. */
export class Sprites {
  readonly mesh: InstancedMesh;
  readonly cell: InstancedBufferAttribute;
  readonly look: InstancedBufferAttribute;
  constructor(art: Art, n: number, add: boolean) {
    const g = new PlaneGeometry(1, 1);
    this.cell = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.look = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aCell', this.cell);
    g.setAttribute('aLook', this.look);
    this.mesh = new InstancedMesh(g, new ShaderMaterial({ vertexShader: SPRITE_V, fragmentShader: SPRITE_F, uniforms: { tMap: { value: art.effects }, uAdd: { value: add ? 1 : 0 } }, transparent: true, depthWrite: false, blending: add ? AdditiveBlending : NormalBlending }), n);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }
  set(i: number, m: Matrix4, cell: number, r: number, g: number, b: number, a: number): void {
    m.toArray(this.mesh.instanceMatrix.array as Float32Array, i * 16);
    this.cell.setXY(i, cell % 4, Math.floor(cell / 4));
    this.look.setXYZW(i, r, g, b, a);
  }
  send(): void { this.mesh.instanceMatrix.needsUpdate = this.cell.needsUpdate = this.look.needsUpdate = true; }
}

/** Luce dove si trova chi gioca, misurata dalla scena. */
export interface Light { level: number; warm: number; dir: Vector3 }

export class Hands {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 1, 0.02, 5);
  /** Chi suona i pezzi che si muovono. */
  onCue: (name: string, vol: number, rate: number) => void = () => {};
  /** Rollio e colpetto della visuale, solo a schermo: la mira vera non cambia. */
  /** Gioco delle armi: chi non ha un'arma tiene la torcia, all'ultimo posto della scala. */
  soloTorcia = false;
  roll = 0;
  punch = 0;
  readonly #root = new Group();
  readonly #guns: Mesh[];
  readonly #right: Mesh;
  readonly #left: Mesh;
  readonly #torch: Mesh;
  readonly #held: Mesh;
  readonly #grenade: Mesh;
  readonly #gu: GunUniforms;
  readonly #styles: Style[];
  readonly #u: GunUniforms;
  readonly #ru: GunUniforms;
  readonly #lu: GunUniforms;
  readonly #flash: Sprites;
  readonly #puffs: Sprites;
  readonly #shells = new Map<string, InstancedMesh>();
  readonly #still: number;
  // Stato delle molle: rinculo (z, su, lato, rollio), inerzia dello sguardo, appoggio a terra.
  readonly #back = new Spring(); readonly #up = new Spring(); readonly #side = new Spring(); readonly #tilt = new Spring();
  readonly #swayX = new Spring(); readonly #swayY = new Spring(); readonly #drop = new Spring(); readonly #lean = new Spring();
  #since = 9; #flashT = 0; #step = 0; #run = 0; #idle = 0; #heat = 0; #open = 0; #spin = 0; #spinV = 0; #steamT = 0;
  #reloadT = 0; #reloadMax = 1; #lastId = -1; #air = false; #ejected = true; #pull = 0; #seen = 0; #cookVis = 0; #cookT = 0; #cookWas = 0; #tossed = false; #tossP = 1;
  /** Dov'era la sinistra all'inizio del lancio: si parte da lì, anche con un tocco rapido. */
  readonly #from = new Float32Array(8);
  readonly #t = new Float32Array(8); readonly #toss = new Float32Array(8);
  readonly #m = new Matrix4(); readonly #n = new Matrix4(); readonly #e = new Euler(0, 0, 0, 'YXZ'); readonly #q = new Quaternion(); readonly #p = new Vector3(); readonly #s = new Vector3(1, 1, 1);
  readonly #tint = new Color();
  // Fumo e bossoli: serbatoi fissi, niente memoria nuova a ogni colpo.
  readonly #pp = new Float32Array(PUFFS * 8); #pn = 0;
  readonly #sp = new Float32Array(SHELLS * 13); readonly #sf: string[] = Array(SHELLS).fill(''); #sn = 0;

  constructor(ids: string[], calm: boolean, art: Art) {
    this.#styles = ids.map((id) => STYLES[id]!);
    this.#still = calm ? 0.35 : 1;
    const mat = gunMaterial(art), { uToWorld, uLit, uWarm, uWarmDir, uFlash, uFlashC, uTeam, uSkin } = mat.uniforms, light = { uToWorld, uLit, uWarm, uWarmDir, uFlash, uFlashC, uTeam, uSkin };
    this.#u = mat.uniforms;
    this.#guns = ids.map((id) => new Mesh(art.forms.get(id)!, mat));
    const rm = gunMaterial(art, { MANO: 1 }, light), lm = gunMaterial(art, { MANO: 1 }, light);
    this.#ru = rm.uniforms; this.#lu = lm.uniforms;
    this.#right = new Mesh(art.hands[0]!, rm);
    this.#left = new Mesh(art.hands[1]!, lm);
    // Torcia a manovella: illumina e, all'occorrenza, colpisce.
    this.#torch = new Mesh(art.forms.get('x-torcia')!, gunMaterial(art, {}, light));
    this.#held = new Mesh(art.forms.get('x-noce')!, this.#torch.material);
    const gm = gunMaterial(art, {}, light);
    this.#gu = gm.uniforms;
    this.#grenade = new Mesh(art.forms.get('x-granata')!, gm);
    this.#held.matrixAutoUpdate = this.#torch.matrixAutoUpdate = this.#grenade.matrixAutoUpdate = false;
    this.#flash = new Sprites(art, 6, true);
    this.#puffs = new Sprites(art, PUFFS, false);
    const sm = gunMaterial(art, { ISTANZE: 1 }, light);
    for (const f of new Set(this.#styles.flatMap((s) => (s.shell ? [s.shell.form] : [])))) { const m = new InstancedMesh(art.forms.get(f)!, sm, SHELLS); m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(DynamicDrawUsage); this.#shells.set(f, m); this.scene.add(m); }
    for (const m of [...this.#guns, this.#right, this.#left, this.#torch, this.#held, this.#grenade]) { m.frustumCulled = false; this.#root.add(m); }
    this.#root.add(this.#flash.mesh);
    this.#flash.mesh.renderOrder = 3;
    this.#puffs.mesh.renderOrder = 2;
    this.scene.add(this.#root, this.#puffs.mesh);
  }

  /** Il maglione è del colore del ruolo. */
  color(css: string): void { this.#u.uTeam.value.set(css); }
  /** Maniche e guanti in prima persona seguono la skin scelta. */
  skin(id: string): void {
    const idx = ['sandro', 'steve', 'michael', 'masterchief', 'mario', 'jinx'].indexOf(id);
    this.#u.uSkin.value = idx < 0 ? 0 : idx;
  }

  /** Nello stesso frame del clic. */
  fired(id: number, aim: number, upgraded = false): void {
    const s = this.#styles[id]!, k = (1 - 0.5 * aim) * (0.35 + 0.65 * this.#still), r = Math.random() - 0.5;
    this.#back.v += s.kick[0] * k; this.#up.v += s.kick[1] * k * (0.9 + Math.random() * 0.2); this.#side.v += s.kick[2] * k * r * 2; this.#tilt.v += s.kick[3] * k * (r > 0 ? 1 : -1) * (0.6 + Math.random() * 0.4);
    this.roll += r * s.kick[0] * 0.006 * this.#still;
    this.punch = Math.min(3, this.punch + s.kick[0] * 0.5 * this.#still);
    this.#since = 0; this.#pull = 1; this.#heat = Math.min(1, this.#heat + 0.12 + s.kick[0] * 0.05); this.#ejected = false;
    this.#flashT = 0.055;
    const flashColor = upgraded ? (Math.random() < 0.5 ? '#55f0ff' : '#d866ff') : s.flash.color;
    this.#u.uFlashC.value.set(flashColor);
    this.#throwFlash(s, upgraded ? flashColor : undefined, upgraded ? 1.28 : 1);
    this.#root.updateMatrix();
    for (let i = 0; i < s.flash.smoke; i++) {
      const o = (this.#pn++ % PUFFS) * 8, p = this.#p.set((Math.random() - 0.5) * 0.02, s.tip[1] + 0.005, s.tip[0] - 0.02 - i * 0.03).applyMatrix4(this.#root.matrix);
      this.#pp.set([p.x, p.y, p.z, (Math.random() - 0.5) * 0.12, 0.1 + Math.random() * 0.12, -0.25 - Math.random() * 0.4, 0.55 + Math.random() * 0.35, Math.random() * 6.28], o);
    }
  }

  #throwFlash(s: Style, overrideColor?: string, mult = 1): void {
    const { size, jets, color } = s.flash, c = this.#tint.set(overrideColor ?? color), [z, y] = s.tip;
    const sz = size * mult;
    for (let i = 0; i < 6; i++) {
      if (sz === 0 || (i > 1 && i - 2 >= jets)) { this.#flash.set(i, this.#m.makeScale(0, 0, 0), 0, 0, 0, 0, 0); continue; }
      const w = sz * (0.8 + Math.random() * 0.45);
      if (i < 2) { // cuore, di fronte a chi guarda
        this.#e.set(0, 0, Math.random() * 6.28);
        this.#m.compose(this.#p.set(0, y, z - 0.012 - i * 0.01), this.#q.setFromEuler(this.#e), this.#s.setScalar(i ? w * 1.5 : w * 1.9));
        this.#flash.set(i, this.#m, i ? 10 : 5 + Math.floor(Math.random() * 3), c.r, c.g, c.b, i ? 1.1 : 0.9);
      } else { // getti: petali che partono dalla canna e si aprono in avanti
        const a = ((i - 2) / jets) * 6.28 + Math.random() * 0.9, L = w * (1.5 + Math.random() * 0.7);
        this.#n.makeRotationX(-0.85);
        this.#m.makeTranslation(0, L * 0.36, 0).premultiply(this.#n).premultiply(this.#n.makeRotationZ(a)).scale(this.#s.set(w * 1.1, L, 1));
        this.#m.setPosition(this.#m.elements[12]!, this.#m.elements[13]! + y, this.#m.elements[14]! + z);
        this.#flash.set(i, this.#m, Math.floor(Math.random() * 5), c.r, c.g, c.b, 1.2);
      }
    }
    this.#s.setScalar(1);
    this.#flash.send();
  }

  #eject(s: Style, twice: boolean): void {
    if (!s.shell) return;
    this.#root.updateMatrix();
    for (let i = 0; i < (twice ? 2 : 1); i++) {
      const k = this.#sn++ % SHELLS, p = this.#p.set(s.shell.at[0] + (twice ? (i ? 0.02 : -0.02) : 0), s.shell.at[1], s.shell.at[2]).applyMatrix4(this.#root.matrix), v = twice ? [(Math.random() - 0.3) * 0.5, 0.9 + Math.random() * 0.4, 0.7] : [1 + Math.random() * 0.6, 0.9 + Math.random() * 0.5, 0.25 + Math.random() * 0.4];
      this.#sf[k] = s.shell.form;
      this.#sp.set([p.x, p.y, p.z, v[0]!, v[1]!, v[2]!, Math.random() * 6, Math.random() * 6, 0, 14 + Math.random() * 16, (Math.random() - 0.5) * 24, 0.9, 0], k * 13);
    }
  }

  /** `f`/`u`: la memoria dei giocatori; `b`: dove comincia il mio. `world`: rotazione della visuale. */
  update(dt: number, f: Float32Array, u: Uint32Array, b: number, w: { ricarica: number; caricatore: number; cadenza: number } | undefined, meleeSecs: number, turnX: number, turnY: number, light: Light, world: Matrix4): void {
    const aim = ease(f[b + P.aim]!), slot = u[b + P.slot]!, wid = u[b + P.weapon + slot]!, id = wid - 1, hasGun = id >= 0, s = this.#styles[id] ?? this.#styles[0]!;
    const upgraded = hasGun && u[b + P.upgraded + slot]! > 0;
    const wc = w ?? { ricarica: 1, caricatore: 1, cadenza: 0.5 };
    const mag = u[b + P.mag + slot]!, vx = f[b + P.vx]!, vz = f[b + P.vz]!, speed = Math.hypot(vx, vz), air = u[b + P.air]! > 0, still = this.#still, free = 1 - aim, t = this.#t;
    for (let i = 0; i < this.#guns.length; i++) this.#guns[i]!.visible = i === id;
    if (id !== this.#lastId) { this.#lastId = id; this.#since = 9; this.#open = 0; this.#spinV = 0; this.#ejected = true; }
    this.#since += dt; this.#seen += dt;
    this.#u.uUpgraded.value = upgraded ? 1 : 0;
    this.#u.uTime.value = this.#seen;

    // ---- Molle ----
    const [k, d] = s.spring;
    this.#back.step(dt, k, d); this.#up.step(dt, k * 0.8, d * 0.86); this.#side.step(dt, k * 0.7, d * 0.75); this.#tilt.step(dt, k * 0.6, d * 0.62);
    this.#swayX.step(dt, 95, 12.5, lim((turnX * 0.012) / Math.max(dt, 0.004))); this.#swayY.step(dt, 95, 12.5, lim((turnY * 0.012) / Math.max(dt, 0.004)));
    const yawCos = world.elements[0]!, yawSin = world.elements[8]!, strafe = vx * yawCos - vz * yawSin;
    this.#lean.step(dt, 70, 13, Math.max(-1, Math.min(1, strafe / 5)));
    if (this.#air && !air) this.#drop.v -= 1.5 * still;
    if (!this.#air && air) this.#drop.v += 0.55 * still;
    this.#air = air;
    this.#drop.step(dt, 170, 15, air ? 0.012 : 0);
    this.roll *= Math.exp(-dt * 12); this.punch *= Math.exp(-dt * 16);
    this.#pull = Math.max(0, this.#pull - dt * 9); this.#heat = Math.max(0, this.#heat - dt * 0.4); this.#flashT -= dt;

    // ---- Passo, respiro, corsa ----
    if (!air) this.#step += dt * speed * 1.75;
    this.#idle += dt;
    this.#run += ((u[b + P.running]! && !air ? 1 : 0) - this.#run) * Math.min(1, dt * 9);
    const bob = Math.min(1, speed / 4) * still * (free * 0.92 + 0.08) * (1 + this.#run * 0.9), st = this.#step, sway = still * (0.25 + free * 0.75), run = this.#run;
    const swap = f[b + P.swap]! / 0.45, dip = Math.sin(Math.PI * Math.min(1, Math.max(0, swap)));

    // ---- Ricarica ----
    const left = f[b + P.reload]!, was = this.#reloadT;
    if (left > 0 && was === 0) this.#reloadMax = Math.max(left, 0.1); // con «Straordinari» dura meno
    const rt = left > 0 ? Math.max(1e-4, 1 - left / this.#reloadMax) : 0, rel = s.reload, on = rt > 0 && rel !== undefined;
    this.#reloadT = rt;
    if (on) {
      for (let i = 0; i < rel.cues.length; i++) { const c = rel.cues[i]!; if (was < c[0] && rt >= c[0]) this.onCue(c[1], c[2], c[3] ?? 1); }
      if (rel.drop && was < rel.drop && rt >= rel.drop) { this.#back.v -= 0.5; this.#up.v += 1.6; this.#tilt.v += 1.2; }
      if (s.shell?.after && was < s.shell.after && rt >= s.shell.after) this.#eject(s, true);
    }
    // Durante la ricarica l'arma sale verso il centro: è lì che si guarda.
    const lift = on ? ease(Math.min(1, rt / 0.13, (1 - rt) / 0.22)) * (rel.lift ?? 1) : 0;
    if (on) sample(rel.gun, rt, t); else t.fill(0);

    // ---- Radice: fianco → mira, più tutto il resto ----
    const cookLeft = f[b + P.cook]!, throwT = f[b + P.throwT]!;
    this.#cookVis += ((cookLeft > 0 ? 1 : 0) - this.#cookVis) * Math.min(1, dt * 14);
    const cookDip = this.#cookVis * (1 - aim * 0.5);
    this.#cookT = cookLeft > 0 ? this.#cookT + dt : 0;
    if (cookLeft <= 0 && this.#cookWas > 0) this.#tossed = this.#cookWas > 0.05; // scoppiata in mano: niente da lanciare
    this.#cookWas = cookLeft;
    const tp = throwT > 0 && this.#tossed ? 1 - Math.min(1, throwT / 0.45) : 1, swing = tp < 1 ? Math.sin(Math.PI * Math.min(1, tp / 0.8)) * (0.4 + 0.6 * still) : 0;
    if (this.#tossP < LET_GO && tp >= LET_GO) { this.punch = Math.min(3, this.punch + 1.6 * still); this.roll += 0.022 * still; this.#side.v += 1.4 * still; this.#tilt.v -= 2.6 * still; }
    this.#tossP = tp;
    const m = f[b + P.melee]! > 0 ? 1 - f[b + P.melee]! / meleeSecs : 1, jab = m < 1 ? Math.sin(Math.PI * Math.min(1, m / 0.55)) : 0;
    const kick = 1 - aim * 0.35;
    const isSaw = id >= 0 && s === STYLES.tagliabete;
    const sawHeat = isSaw ? f[b + P.heat]! : 0, sawHot = isSaw ? f[b + P.overheated]! : 0;
    const sawActive = isSaw && this.#since < 0.14 && mag > 0 && sawHot <= 0 && !on;
    const sawVib = sawActive ? (0.0028 + sawHeat * 0.0025) * still : (isSaw && mag > 0 && sawHot <= 0 && !on ? 0.00045 * still : 0);
    const vibX = sawVib ? Math.sin(this.#seen * 175) * sawVib : 0;
    const vibY = sawVib ? Math.cos(this.#seen * 215) * sawVib * 0.85 : 0;
    const hotDrop = isSaw && sawHot > 0 ? Math.min(1, sawHot * 1.4) : 0;
    // La motosega si tiene leggermente inclinata verso il centro per esporre barra e denti in movimento.
    const crouch = f[b + P.crouch]!, slide = f[b + P.slideT]! > 0 ? Math.min(1, f[b + P.slideT]! / 0.22) : 0;
    const bobScale = (1 - 0.35 * crouch) * (1 - 0.85 * slide);
    const sawShiftX = isSaw ? 0.085 * aim * (1 - lift) : 0;
    const sawPitch = isSaw ? (0.04 + 0.06 * aim + (sawActive ? 0.04 : 0)) * (1 - lift) : 0;
    const sawYaw = isSaw ? (0.14 + 0.06 * aim) * (1 - lift) : 0;
    const sawRoll = isSaw ? (0.14 + 0.2 * aim) * (1 - lift) : 0;
    this.#root.position.set(
      s.hip[0] * free + sawShiftX - 0.05 * lift + this.#swayX.x * free * 0.9 + Math.cos(st) * 0.0095 * bob * bobScale - this.#lean.x * 0.008 * free - 0.045 * run - 0.014 * crouch * free - 0.025 * slide * free + t[0]! + jab * 0.05 + cookDip * 0.04 + swing * 0.075 + vibX,
      s.hip[1] * free - s.low * aim + 0.062 * lift + this.#swayY.x * free * 0.7 - Math.abs(Math.sin(st)) * 0.0125 * bob * bobScale + Math.sin(this.#idle * 1.5) * 0.0016 * sway + this.#drop.x * (0.5 + free * 0.5) - 0.3 * dip - 0.03 * run - 0.010 * crouch * free - 0.028 * slide * free + t[1]! - jab * 0.06 - cookDip * 0.12 - swing * 0.09 + vibY - hotDrop * 0.04,
      s.hip[2] + s.aim * aim - 0.05 * lift + this.#back.x * kick + t[2]! + 0.05 * run + 0.015 * slide * free + cookDip * 0.03 + swing * 0.05 - (sawActive ? 0.03 : 0),
    );
    this.#root.rotation.set(
      this.#up.x * kick * 0.75 + this.#swayY.x * 0.8 * free + Math.sin(st * 2) * 0.008 * bob * bobScale - 0.9 * dip - 0.3 * run + 0.05 * slide * free + this.#drop.x * 1.4 + t[3]! - cookDip * 0.35 - hotDrop * 0.18 + sawPitch + vibY * 6,
      this.#side.x * kick + this.#swayX.x * 1.3 * (free * 0.8 + 0.2) + 0.03 * free + Math.cos(st) * 0.012 * bob * bobScale + 0.55 * run + 0.06 * slide * free + t[4]! + jab * 0.25 - cookDip * 0.18 - swing * 0.3 + sawYaw,
      this.#tilt.x * kick - this.#swayX.x * 1.1 * free - this.#lean.x * 0.07 * free + Math.sin(this.#idle * 0.9) * 0.004 * sway + Math.cos(st) * 0.014 * bob * bobScale + 0.16 * run + 0.055 * crouch * free + 0.20 * slide * free + 0.5 * dip + t[5]! - swing * 0.28 + hotDrop * 0.26 + sawRoll + vibX * 7,
    );

    // ---- Parti mobili ----
    const parts = this.#u.uPart.value;
    for (let i = 1; i < 5; i++) parts[i]!.identity();
    if (s.cycle) {
      const c = this.#since / s.cycle.time, back = c < 0.3 ? c / 0.3 : c < 1 ? 1 - (c - 0.3) / 0.7 : 0;
      this.#place(1, s, 0, 0, s.cycle.travel * (s.cycle.lock && mag === 0 && c > 0.3 && !(on && rt > 0.75) ? 1 : ease(Math.max(0, back))), 0, 0, 0);
      if (!this.#ejected && c > 0.25) { this.#ejected = true; if (!s.shell?.after) this.#eject(s, false); }
    }
    if (id >= 0 && s === STYLES.puntale) {
      // La corda scatta in avanti e, se ci sono altri dardi, si riarma da sola.
      const c = this.#since / wc.cadenza, cocked = on ? Math.min(1, Math.max(0, (rt - 0.14) / 0.2)) : mag > 0 ? Math.min(1, Math.max(0, (c - 0.35) / 0.4)) : 0, wob = c < 0.3 ? Math.sin(this.#since * 170) * 0.06 * (1 - c / 0.3) : 0;
      parts[1]!.makeTranslation(0, -0.034, -0.328).multiply(this.#m.makeScale(1, 1, Math.max(0.05, ease(cocked)) + wob)).multiply(this.#m.makeTranslation(0, 0.034, 0.328));
      if (!on && (mag === 0 || c < 0.72)) this.#place(2, s, ...DOWN); else if (!on && c < 1) this.#place(2, s, 0, 0.05 * (1 - (c - 0.72) / 0.28), 0, 0, 0, 0);
    }
    if (id >= 0 && s === STYLES.mezzogiorno) {
      // Le celle si aprono a ventaglio mentre spara.
      this.#open += ((this.#since < 0.16 ? 1 : 0.3 + aim * 0.2) - this.#open) * Math.min(1, dt * 12);
      this.#place(1, s, 0, 0, 0, 0, 0, (1 - this.#open) * 1.25); this.#place(2, s, 0, 0, 0, 0, 0, (this.#open - 1) * 1.25);
    }
    if (id >= 0 && s === STYLES.accumulatore) {
      // Fascio di 6 canne rotanti: accelera mentre si spara e decelera per inerzia.
      this.#spinV += ((this.#since < 0.12 ? 22 : 0) - this.#spinV) * Math.min(1, dt * (this.#since < 0.12 ? 18 : 3.2));
      this.#spin = (this.#spin + this.#spinV * dt) % (Math.PI * 2);
      this.#place(1, s, 0, 0, 0, 0, 0, this.#spin);
    }
    if (id >= 0 && s === STYLES.eliolancia && !on && mag === 0) {
      this.#place(2, s, ...DOWN);
    }
    if (isSaw) {
      // Catena della motosega: parte 1 (denti superiori) corre in avanti, parte 4 (inferiori) torna indietro.
      const wantV = sawActive ? 28 : mag > 0 && sawHot <= 0 && !on ? 2.2 : 0;
      this.#spinV += (wantV - this.#spinV) * Math.min(1, dt * (sawActive ? 18 : 5));
      this.#spin = (this.#spin + this.#spinV * dt) % 1;
      const stepZ = this.#spin * 0.032, chatter = sawActive ? Math.sin(this.#seen * 260) * 0.0012 * still : 0;
      this.#place(1, s, 0, chatter, -stepZ, 0, 0, 0);
      this.#place(4, s, 0, -chatter, stepZ, 0, 0, 0);
      // Vapore e fumo dal motore quando la lama è molto calda o surriscaldata.
      if (sawHot > 0 || sawHeat > 0.65) {
        this.#heat = Math.max(this.#heat, sawHot > 0 ? 1 : sawHeat);
        if ((this.#steamT -= dt) <= 0) {
          this.#steamT = sawHot > 0 ? 0.08 : 0.18;
          this.#root.updateMatrix();
          const o = (this.#pn++ % PUFFS) * 8;
          const p = this.#p.set(0.04 + (Math.random() - 0.5) * 0.04, -0.04, -0.16 - Math.random() * 0.25).applyMatrix4(this.#root.matrix);
          this.#pp.set([p.x, p.y, p.z, (Math.random() - 0.5) * 0.14, 0.22 + Math.random() * 0.16, -0.08 - Math.random() * 0.1, 0.55 + Math.random() * 0.3, Math.random() * 6.28], o);
        }
      }
    }
    if (on && rel.parts) for (const key in rel.parts) { const i = Number(key); sample(rel.parts[i]!, rt, t); if (i !== 1 || rt < 0.99) this.#place(i, s, t[0]!, t[1]!, t[2]!, t[3]!, t[4]!, t[5]!); }
    if (this.#pull > 0) parts[3]!.makeTranslation(0, 0, 0.006 * Math.min(1, this.#pull * 1.6));

    // ---- Mani ----
    this.#right.position.set(s.right[0], s.right[1], s.right[2]);
    this.#right.rotation.set(s.right[3], s.right[4], s.right[5], 'YXZ');
    this.#ru.uGrip.value = Math.min(1, this.#pull * 1.6);
    if (on) sample(rel.left, rt, t); else { for (let i = 0; i < 6; i++) t[i] = s.left[i]!; t[6] = s.grip; }
    const torchOnly = !hasGun && this.soloTorcia;
    if (torchOnly) for (let i = 0; i < 7; i++) t[i] = TORCH_HOLD[i]!;
    // Colpo di torcia: la sinistra lascia l'arma e porta la torcia in avanti.
    const strike = m < 0.8, reach = strike ? Math.sin(Math.PI * Math.min(1, m / 0.8)) ** 0.5 : 0;
    const cooking = cookLeft > 0 && !strike, throwing = !cooking && !strike && tp < 1;
    if (strike) { const mix = (i: number, v: number) => { t[i] = t[i]! + (v - t[i]!) * reach; }; mix(0, -0.3 + jab * 0.18); mix(1, 0.02 + jab * 0.05); mix(2, 0.05 - jab * 0.3); mix(3, 0.5 - jab * 0.5); mix(4, -0.5 + jab * 0.35); mix(5, 1.4); mix(6, 1); }
    else if (cooking) {
      const shake = cookLeft < 1.2 ? Math.sin(this.#seen * 46) * (1.2 - cookLeft) * 0.006 * still : 0;
      sample(COOK, this.#cookT, t);
      t[0] = t[0]! + shake; t[1] = t[1]! + shake * 0.6;
      this.#from.set(t);
    } else if (throwing) {
      // Dal punto in cui era la mano alla carica, poi il gesto intero, poi di nuovo sull'arma.
      const end = ease(Math.max(0, (tp - 0.78) / 0.22)), start = 1 - ease(Math.min(1, tp / 0.14)), w = this.#toss;
      sample(TOSS, tp, w);
      for (let i = 0; i < 7; i++) t[i] = (w[i]! + (this.#from[i]! - w[i]!) * start) * (1 - end) + t[i]! * end;
    }
    this.#left.position.set(t[0]!, t[1]!, t[2]!);
    this.#left.rotation.set(t[3]!, t[4]!, t[5]!, 'YXZ');
    this.#lu.uGrip.value = t[6]!;
    // Se l'unica arma è dentro la SNOCUTRICE, nasconde la mano destra e la sinistra (tranne colpo di torcia o granata).
    this.#right.visible = hasGun;
    this.#left.visible = hasGun || strike || cooking || throwing || torchOnly;
    this.#torch.visible = strike || torchOnly;
    if (this.#torch.visible) { this.#left.updateMatrix(); this.#torch.matrix.copy(this.#left.matrix).multiply(this.#m.makeRotationY(Math.PI / 2)); }

    this.#grenade.visible = (cooking && this.#cookT > 0.05) || (throwing && tp < LET_GO);
    if (this.#grenade.visible) {
      this.#left.updateMatrix();
      this.#grenade.matrix.copy(this.#left.matrix).multiply(this.#m.makeTranslation(0.028, 0.028, -0.095));
      const rate = cookLeft < 1 ? 26 : 9;
      this.#gu.uGlow.value = 1.2 + Math.sin(this.#seen * rate) * 0.65 * still + Math.max(0, 1.5 - cookLeft) * 0.7;
    }

    this.#held.visible = false;
    if (on && rel.held && !strike && !cooking) for (const [from, to] of rel.held) if (rt > from && rt < to) { this.#held.visible = true; this.#left.updateMatrix(); this.#held.matrix.copy(this.#left.matrix).multiply(this.#m.makeTranslation(0.03, 0.012, -0.1)); }

    // ---- Luce ----
    const U = this.#u, e = world.elements;
    U.uToWorld.value.set(e[0]!, e[4]!, e[8]!, e[1]!, e[5]!, e[9]!, e[2]!, e[6]!, e[10]!);
    U.uLit.value = light.level; U.uWarm.value = light.warm; U.uWarmDir.value.copy(light.dir);
    this.#root.updateMatrix();
    this.#p.set(0, s.tip[1] + 0.02, s.tip[0]).applyMatrix4(this.#root.matrix);
    U.uFlash.value.set(this.#p.x, this.#p.y, this.#p.z, this.#flashT > 0 && s.flash.size > 0 ? (this.#flashT / 0.05) * (0.5 + 1.1 * still) * 2.4 : 0);
    U.uCharge.value = isSaw ? sawHeat : Math.min(1, mag / Math.max(1, wc.caricatore));
    // Il vetro pulsa piano, dà un guizzo a ogni colpo e sfarfalla quando resta poco. Per la motosega indica il calore della lama.
    if (isSaw) {
      U.uGlow.value = sawHot > 0
        ? (1.7 + 0.75 * Math.sin(this.#seen * 18) * still) * (0.45 + 0.55 * sawHeat)
        : 0.05 + sawHeat * sawHeat * 2.35;
    } else {
      const poor = mag > 0 && mag <= wc.caricatore * 0.25 ? 0.75 + 0.25 * Math.sin(this.#seen * 23) * still : 1;
      U.uGlow.value = (1 + Math.sin(this.#seen * 2.1) * 0.05 + Math.exp(-this.#since * 16) * 1.3 * still) * poor;
    }
    this.#flash.mesh.visible = hasGun && this.#flashT > 0;
    this.#flash.look.needsUpdate = false;

    this.#updatePuffs(dt, light.level);
    this.#updateShells(dt);
  }

  /** Sposta la parte `i` attorno al suo perno. */
  #place(i: number, s: Style, x: number, y: number, z: number, rx: number, ry: number, rz: number): void {
    const c = s.pivot?.[i], m = this.#u.uPart.value[i]!;
    m.makeRotationFromEuler(this.#e.set(rx, ry, rz));
    if (c) { m.multiply(this.#m.makeTranslation(-c[0], -c[1], -c[2])); x += c[0]; y += c[1]; z += c[2]; }
    m.elements[12]! += x; m.elements[13]! += y; m.elements[14]! += z;
  }

  #updatePuffs(dt: number, lit: number): void {
    const p = this.#pp;
    let live = false;
    for (let i = 0; i < PUFFS; i++) {
      const o = i * 8, left = p[o + 6]!;
      if (left <= 0) { this.#puffs.set(i, this.#m.makeScale(0, 0, 0), 5, 0, 0, 0, 0); continue; }
      live = true;
      p[o + 6] = left - dt;
      const slow = Math.exp(-dt * 2.2);
      for (let k = 0; k < 3; k++) { p[o + k]! += p[o + 3 + k]! * dt; p[o + 3 + k]! *= slow; }
      const age = 1 - left / 0.9, size = 0.035 + age * 0.17;
      this.#m.makeRotationZ(p[o + 7]! + age).scale(this.#s.set(size, size, 1)).setPosition(p[o]!, p[o + 1]!, p[o + 2]!);
      const g = (0.16 + lit * 0.34);
      this.#puffs.set(i, this.#m, 5 + (i % 3), g, g * 1.04, g * 1.1, Math.min(1, left * 2.4) * 0.17 * (0.3 + this.#heat * 0.7));
    }
    this.#s.setScalar(1);
    this.#puffs.mesh.visible = live;
    if (live) this.#puffs.send();
  }

  #updateShells(dt: number): void {
    const p = this.#sp;
    for (const m of this.#shells.values()) m.count = 0;
    for (let i = 0; i < SHELLS; i++) {
      const o = i * 13;
      if (p[o + 11]! <= 0) continue;
      p[o + 11]! -= dt;
      p[o + 4]! -= 6.5 * dt;
      for (let k = 0; k < 3; k++) p[o + k]! += p[o + 3 + k]! * dt;
      p[o + 6]! += p[o + 9]! * dt; p[o + 7]! += p[o + 10]! * dt;
      const m = this.#shells.get(this.#sf[i]!)!;
      this.#m.makeRotationFromEuler(this.#e.set(p[o + 6]!, p[o + 7]!, 0)).setPosition(p[o]!, p[o + 1]!, p[o + 2]!).toArray(m.instanceMatrix.array as Float32Array, m.count++ * 16);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  /** Tutto visibile una volta: gli shader si preparano prima di giocare. */
  warm(all: boolean): void {
    for (const m of this.#guns) m.visible = all;
    this.#right.visible = this.#left.visible = true;
    this.#torch.visible = this.#held.visible = this.#grenade.visible = this.#flash.mesh.visible = this.#puffs.mesh.visible = all;
    for (const m of this.#shells.values()) m.count = all ? 1 : 0;
  }
}
