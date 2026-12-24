// Le barricate dei colleghi: mobili d'ufficio messi di traverso durante l'assedio e legati col nastro dei pacchi.
// Le basse (1,32 m) nascondono chi si accovaccia e lasciano sparare chi si alza: hanno tutte orpello rosso e lucine ambra sul bordo.
// Le alte (1,95 m) coprono anche in piedi e non hanno quel segno. Posti e misure stanno in config/mappa.json, «coperture».
import { BufferAttribute, BufferGeometry } from 'three';
import type { Box } from '../packages/sim/mappa.ts';
import { carton, CREAM, DARK, GOLD, GREEN, GREY, hat, mug, pallet, papers, RED, STEEL } from './arredi.ts';
import { K, pick, range, rnd, seeded, type Stage } from './pezzi.ts';

/** Disegna in coordinate del mobile: x lungo il lato lungo, z di traverso, y dal pavimento. Davanti è z+. */
type Draw = (s: Stage, w: number, d: number, h: number) => void;
const AMBER = 2;

/** Il segno delle coperture basse. */
function edge(s: Stage, w: number, h: number, z = 0): void {
  s.garland([[-w / 2 + 0.03, h - 0.01, z], [-w / 4, h + 0.005, z + 0.015], [w / 4, h + 0.005, z - 0.015], [w / 2 - 0.03, h - 0.01, z]], { cell: 'orpello', h: 0.15 });
  for (const m of [-1, 1]) for (const k of range(Math.round(w / 0.24))) s.bulb(-w / 2 + 0.12 + k * 0.24, h + 0.03 - (k % 2) * 0.015, z + m * 0.055, AMBER, 0.036);
}
/** Nastro dei pacchi stretto attorno al mobile, col fiocco davanti. */
function strap(s: Stage, w: number, d: number, y: number, bow = 0): void {
  s.box(w + 0.03, 0.075, d + 0.03, 0, y, 0, 'damasco', RED, { r: 0.004, o: 0 });
  for (const k of [-1, 1]) s.box(0.17, 0.1, 0.03, bow + k * 0.1, y - 0.01, d / 2 + 0.028, 'damasco', '#a8291e', { r: 0.012, o: 0, rz: k * 0.35 });
  s.box(0.06, 0.07, 0.045, bow, y, d / 2 + 0.03, 'damasco', RED, { r: 0.012, o: 0 });
}
/** Un sacco pieno e afflosciato: ellissoide squadrato. */
function sack(w: number, h: number, d: number, n = 12, rings = 6): BufferGeometry {
  const bend = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e, pos = [0, -h / 2, 0, 0, h / 2, 0], idx: number[] = [], sag = rnd(0, 6);
  for (const r of range(rings - 1)) for (const k of range(n)) {
    const v = ((r + 1) / rings - 0.5) * Math.PI, u = (k / n) * Math.PI * 2, R = bend(Math.cos(v), 0.42), wave = 1 + 0.025 * Math.sin(u * 3 + sag + r);
    pos.push(bend(Math.cos(u), 0.5) * R * (w / 2) * wave, bend(Math.sin(v), 0.62) * (h / 2), bend(Math.sin(u), 0.5) * R * (d / 2) * wave);
  }
  const at = (r: number, k: number) => 2 + r * n + (k % n);
  for (const k of range(n)) { idx.push(0, at(0, k), at(0, k + 1), 1, at(rings - 2, k + 1), at(rings - 2, k)); for (const r of range(rings - 2)) idx.push(at(r, k), at(r + 1, k), at(r + 1, k + 1), at(r, k), at(r + 1, k + 1), at(r, k + 1)); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const gift = (s: Stage, w: number, h: number, d: number, x: number, y: number, z: number, c: string, n: string, ry = 0): void => s.at(x, y, z, ry, () => {
  s.box(w, h, d, 0, 0, 0, 'velluto', c, { r: 0.008 }).box(w + 0.012, h + 0.008, 0.07, 0, 0, 0, 'damasco', n, { r: 0, o: 0 }).box(0.07, h + 0.01, d + 0.012, 0, 0, 0, 'damasco', n, { r: 0, o: 0 });
});

export const COVERS: Record<string, Draw> = {
  /** Schedari affiancati, uno per verso: fronte e retro hanno cassetti. */
  schedari(s, w, d, h) {
    const n = Math.max(2, Math.round(w / 0.5)), u = w / n;
    for (const k of range(n)) s.at(-w / 2 + (k + 0.5) * u, 0, 0, k % 2 ? Math.PI : 0, () => {
      const c = ['#93a497', '#aba18a', '#8c9dab'][k % 3]!, open = k % 3;
      s.box(u - 0.008, h - 0.02, d - 0.02, 0, 0, 0, 'vernice', c, { r: 0.012, f: 0.3 });
      for (const m of range(3)) {
        const y = 0.07 + m * ((h - 0.12) / 3), H = (h - 0.12) / 3 - 0.02, out = m === open ? 0.1 : 0;
        if (out) s.box(u - 0.07, H - 0.06, out + 0.02, 0, y + 0.02, d / 2 + out / 2 - 0.02, 'vernice', DARK, { r: 0, o: 0 }).box(u - 0.14, 0.05, 0.07, 0, y + H - 0.05, d / 2 + 0.035, 'cartone', CREAM, { r: 0, o: 0 });
        s.box(u - 0.05, H, 0.022, 0, y, d / 2 + out - 0.004, 'vernice', c, { r: 0.006, o: 0, f: 0.2 }).box(0.15, 0.022, 0.026, 0, y + H * 0.56, d / 2 + out + 0.018, 'metallo', STEEL, { r: 0, o: 0 }).card('etichetta', 0.1, 0.07, 0, y + H * 0.8, d / 2 + out + 0.009);
      }
      s.box(u - 0.06, h - 0.14, 0.006, 0, 0.07, -d / 2 + 0.008, 'vernice', '#6f7c84', { r: 0, o: 0 });
    });
    strap(s, w, d, h * 0.6, u * 0.4);
    papers(s, -w * 0.28, h - 0.018, 0.06, 3, 0.05); mug(s, w * 0.3, h - 0.02, -0.08);
    edge(s, w, h);
  },
  /** Tavolo da riunione ribaltato: il piano fa da scudo, dietro ci sono gambe e scatoloni. */
  tavolo(s, w, d, h) {
    const z = d / 2 - 0.035;
    s.box(w, h - 0.02, 0.055, 0, 0, z, 'noce', '#6b4630', { r: 0.014, f: 0.25, t: true }).box(w - 0.3, 0.09, 0.05, 0, h * 0.5, z - 0.05, 'acciaio', GREY, { r: 0.008 });
    for (const k of [-1, 1]) {
      for (const y of [0.1, h - 0.2]) s.box(0.065, 0.065, d - 0.1, k * (w / 2 - 0.12), y, -0.03, 'acciaio', '#59636b', { r: 0.01 });
      s.box(0.05, h - 0.2, 0.05, k * (w / 2 - 0.12), 0.1, -d / 2 + 0.06, 'acciaio', '#59636b', { r: 0.01 });
    }
    const n = Math.max(2, Math.round((w - 0.3) / 0.56)), u = (w - 0.3) / n, D = d - 0.16;
    for (const k of range(n)) { let y = 0; for (const m of range(3)) { const H = (h - 0.14) / 3 - rnd(0, 0.012); carton(s, u - 0.03, H, D - 0.02 * m, -(w - 0.3) / 2 + (k + 0.5) * u, y, -0.045, rnd(-0.03, 0.03), m === 1); y += H; } }
    s.card('graffi', 0.62, 0.7, w * 0.2, h * 0.52, z + 0.031, { rz: 0.2 }).card('mani', 0.42, 0.42, -w * 0.26, h * 0.62, z + 0.031, { rz: -0.3 });
    s.lights([[-w / 2 + 0.05, h - 0.1, z + 0.04], [-w / 5, h * 0.52, z + 0.045], [w / 6, h * 0.72, z + 0.045], [w / 2 - 0.05, h * 0.3, z + 0.04]], [AMBER, 5], 0.24);
    edge(s, w, h, z);
  },
  /** Banco dell'accoglienza: legno, piano chiaro, auguri davanti e scaffale dietro. */
  banco(s, w, d, h) {
    s.box(w - 0.08, h - 0.07, d - 0.1, 0, 0, 0, 'noce', '#54361f', { r: 0.02, t: true }).box(w, 0.1, d - 0.02, 0, 0, 0, 'vernice', DARK, { r: 0.012 }).box(w, 0.055, d, 0, h - 0.07, 0, 'laminato', '#b7a78a', { r: 0.014, cut: 0.2, f: 0.2 });
    const n = Math.round((w - 0.2) / 0.2) + 1; for (const k of range(n)) s.box(0.035, h - 0.24, 0.02, -w / 2 + 0.1 + (k * (w - 0.2)) / (n - 1), 0.12, d / 2 - 0.045, 'noce', '#6b4630', { r: 0, o: 0 });
    s.box(w - 0.24, 0.3, 0.022, 0, h * 0.5, d / 2 - 0.03, 'vernice', '#17382a', { r: 0.008, o: 0 }).card('buonefeste', Math.min(1.36, w - 0.32), 0.215, 0, h * 0.5 + 0.15, d / 2 - 0.017);
    for (const k of [-1, 1]) for (const m of [0, 1]) s.box(w / 2 - 0.14, 0.46, 0.012, k * (w / 4 - 0.03), 0.16 + m * 0.53, -d / 2 + 0.05, 'liscio', '#0d0b09', { r: 0, o: 0 }).card('faldoni', w / 2 - 0.2, 0.34, k * (w / 4 - 0.03), 0.34 + m * 0.53, -d / 2 + 0.042, { ry: Math.PI, part: m ? [0, 0, 0.8, 1] : [0.2, 0, 1, 1] });
    papers(s, w * 0.22, h - 0.014, 0.1, 3, 0.05); mug(s, -w * 0.3, h - 0.015, -0.1);
    s.box(0.1, 0.018, 0.1, -w * 0.05, h - 0.015, 0.14, 'noce', DARK, { r: 0 }).box(0.07, 0.035, 0.07, -w * 0.05, h, 0.14, 'metallo', GOLD, { r: 0.02, o: 0 });
    edge(s, w, h - 0.02, d / 2 - 0.03);
  },
  /** Fioriera lunga con la siepe d'abete, dell'atrio. */
  fioriera(s, w, d, h) {
    s.box(w, 0.48, d, 0, 0, 0, 'cementoliso', '#7b7f80', { r: 0.03, f: 0.3 }).box(w + 0.02, 0.07, d + 0.02, 0, 0.44, 0, 'noce', '#6b4630', { r: 0.014 });
    s.box(w - 0.14, h - 0.58, d - 0.2, 0, 0.48, 0, 'tessuto', '#15291c', { r: 0.06 });
    const n = Math.round(w / 0.3);
    for (const m of [-1, 1]) for (const row of range(3)) for (const k of range(n)) s.card('ramo', 0.52, 0.34, -w / 2 + 0.16 + ((k + (row % 2) * 0.5) * (w - 0.3)) / n, 0.64 + row * 0.23, m * (d / 2 - 0.07), { ry: m < 0 ? Math.PI : 0, rz: Math.PI / 2 + rnd(-0.55, 0.55), rx: m * 0.05, c: row === 2 ? '#d8e0dc' : '#a9bcae' });
    for (const k of [-1, 1]) for (const row of range(2)) s.card('ramo', 0.5, 0.4, k * (w / 2 - 0.06), 0.68 + row * 0.3, 0, { ry: k * Math.PI / 2, rz: Math.PI / 2 + rnd(-0.4, 0.4), c: '#b8c8bc' });
    for (const z of [-0.18, 0, 0.18]) s.garland([[-w / 2 + 0.08, h - 0.12, z], [0, h - 0.1, z], [w / 2 - 0.08, h - 0.12, z]], { h: 0.3 });
    for (const k of range(9)) s.bauble(-w / 2 + 0.25 + (k * (w - 0.5)) / 8, 0.68 + (k % 3) * 0.17, (k % 2 ? 1 : -1) * (d / 2 - 0.02), 0.045, pick([RED, GOLD, '#b0b8bd']));
    edge(s, w, h);
  },
  /** Fotocopiatrice con le risme accanto. */
  copiatrice(s, w, d, h) {
    const a = Math.min(0.95, w * 0.62), x = -w / 2 + a / 2, b = w - a, X = w / 2 - b / 2;
    s.at(x, 0, 0, 0, () => {
      s.box(a - 0.02, h - 0.24, d - 0.02, 0, 0.05, 0, 'vernice', '#a3a8a6', { r: 0.03, f: 0.25 }).box(a - 0.1, 0.06, d - 0.1, 0, 0, 0, 'vernice', DARK, { r: 0 }).box(a - 0.06, 0.15, d - 0.06, 0, h - 0.18, 0, 'vernice', '#50595e', { r: 0.03, f: 0.3 });
      for (const m of [-1, 1]) s.at(0, 0, 0, m < 0 ? Math.PI : 0, () => {
        for (const k of range(3)) s.box(a - 0.14, 0.2, 0.018, 0, 0.1 + k * 0.225, d / 2 - 0.004, 'vernice', '#8d9392', { r: 0.006, o: 0 }).box(0.22, 0.022, 0.02, 0, 0.24 + k * 0.225, d / 2 + 0.01, 'vernice', DARK, { r: 0, o: 0 });
        s.box(a - 0.2, 0.17, 0.02, 0, 0.83, d / 2 - 0.006, 'liscio', '#0b0e10', { r: 0, o: 0 }).box(0.34, 0.012, 0.09, 0, 0.86, d / 2 + 0.03, 'cartone', CREAM, { r: 0, o: 0, rx: 0.3 });
      });
      s.box(0.22, 0.012, 0.13, a * 0.24, h - 0.034, d / 2 - 0.12, 'liscio', '#4fe08a', { r: 0.003, k: K.acceso, e: 0.9 });
    });
    let y = 0; for (const m of range(4)) { const H = (h - 0.05) / 4; carton(s, b - 0.04 - (m % 2) * 0.03, H, d - 0.06 - (m % 2) * 0.05, X, y, 0, rnd(-0.03, 0.03), m % 2 === 0); y += H; }
    papers(s, X, h - 0.045, 0, 3, 0.08);
    strap(s, w, d, h * 0.47, w * 0.32);
    edge(s, w, h);
  },
  /** Sacchi della posta di Natale, impilati come sacchi di sabbia. */
  sacchi(s, w, d, h) {
    const rows = 5, H = h / rows;
    for (const row of range(rows)) {
      const n = Math.max(2, Math.round(w / 0.52)) + (row % 2), u = w / (n - (row % 2) * 0.35);
      for (const k of range(n)) {
        const L = row % 2 && (k === 0 || k === n - 1) ? u * 0.82 : u, x = Math.max(-w / 2 + L / 2, Math.min(w / 2 - L / 2, -w / 2 + (k + 0.5) * (w / n)));
        const red = (row * 2 + k) % 3 === 0;
        s.add(sack(L + 0.03, H + 0.07, d + rnd(0, 0.04)), 'tessuto', red ? '#8a2a20' : pick(['#8f7a58', '#7f6b4b', '#a08a66']), x, (row + 0.5) * H, rnd(-0.012, 0.012), { f: 0.15, ry: rnd(-0.04, 0.04), rz: rnd(-0.035, 0.035) });
        if ((row + k) % 2) s.box(L * 0.3, 0.012, 0.02, x + rnd(-0.03, 0.03), (row + 0.62) * H, (k % 2 ? 1 : -1) * (d / 2 - 0.004), 'damasco', red ? CREAM : RED, { r: 0, o: 0, rz: rnd(-0.1, 0.1) });
      }
    }
    for (const [cell, x, y, z] of [['lettera1', -0.24, 0.56, 1], ['lettera2', 0.3, 0.86, 1], ['lettera3', 0.1, 0.6, -1]] as const) s.card(cell, 0.2, 0.27, x * w, y * h, z * (d / 2 + 0.006), { ry: z < 0 ? Math.PI : 0, rz: x });
    edge(s, w, h);
  },
  /** Due distributori schiena contro schiena, ancora accesi. */
  distributore(s, w, d, h) {
    s.box(w, h - 0.05, d, 0, 0.05, 0, 'vernice', '#7a1d14', { r: 0.03, f: 0.2 }).box(w - 0.1, 0.06, d - 0.1, 0, 0, 0, 'vernice', DARK, { r: 0 });
    for (const m of [-1, 1]) {
      s.card('distributore', w - 0.06, h - 0.14, 0, h / 2 + 0.03, m * (d / 2 + 0.006), { ry: m < 0 ? Math.PI : 0, k: K.acceso, e: m > 0 ? 0.95 : 0.55 });
      for (const k of range(5)) s.box(0.008, 0.03, d * 0.5, m * (w / 2 + 0.003), 0.3 + k * 0.07, 0, 'liscio', DARK, { r: 0, o: 0 });
      s.card('spegni', 0.56, 0.21, m * (w / 2 + 0.006), 1.45, 0, { ry: (m * Math.PI) / 2, rz: 0.08 });
    }
    s.snow(w - 0.06, 0.08, d - 0.08, 0, h - 0.01, 0).icicles(-w / 2 + 0.04, d / 2 + 0.01, w / 2 - 0.04, d / 2 + 0.01, h, 8, 0.2);
  },
  /** Armadietti trascinati fuori dal guardaroba, due file schiena contro schiena. */
  armadietti(s, w, d, h) {
    const n = Math.round(w / 0.4), u = w / n;
    s.box(w, h, d, 0, 0, 0, 'vernice', '#5a666e', { r: 0.012, f: 0.2 });
    for (const m of [-1, 1]) for (const k of range(n)) s.card('armadietto', u - 0.02, h - 0.1, -w / 2 + (k + 0.5) * u, h / 2, m * (d / 2 + 0.006), { ry: m < 0 ? Math.PI : 0, c: (k + m) % 3 ? '#ffffff' : '#cfdcd8' });
    strap(s, w, d, h * 0.42, -u); strap(s, w, d, h * 0.72, u * 0.6);
    carton(s, 0.42, 0.26, 0.34, -w * 0.22, h, 0, 0.2); hat(s, w * 0.26, h, 0, 1, 0.1, 1.2);
  },
  /** I regali del personale, mai consegnati: un bancale intero. */
  regali(s, w, d, h) {
    pallet(s, w, d, 0, 0, 0);
    const C = [RED, GREEN, '#2f4a6a', '#8a6a34', '#6e2a4a'], N = ['#c9ad68', '#c9ad68', '#d8dcdc', RED, '#c9ad68'], H = (h - 0.13) / 3;
    let q = 0; const put = (a: number, y: number, c: number, x: number, z: number, H0 = H) => { gift(s, a, H0 - 0.004, c, x, y, z, C[q % 5]!, N[q % 5]!, rnd(-0.05, 0.05)); q++; };
    const a = w / 2, c = d / 2;
    for (const i of [-1, 1]) for (const k of [-1, 1]) put(a - 0.05, 0.13, c - 0.05, (i * a) / 2, (k * c) / 2);
    put(a - 0.06, 0.13 + H, d - 0.12, -a / 2, 0); for (const k of [-1, 1]) put(a - 0.07, 0.13 + H, c - 0.07, a / 2, (k * c) / 2);
    for (const k of [-1, 1]) put(w - 0.16, 0.13 + H * 2, c - 0.08, 0, (k * c) / 2);
    s.gift(0.36, 0.22, 0.32, -0.12, h, 0.05, { carta: 1, ry: 0.4 });
    s.lights([[-w / 2, h, d / 2 + 0.01], [-w * 0.1, h * 0.62, d / 2 + 0.02], [w * 0.2, h * 0.8, d / 2 + 0.02], [w / 2, h * 0.35, d / 2 + 0.01]], [0, 1, 5], 0.24);
  },
};

/** Disegna una copertura nella sua stanza. Il seme è suo: aggiungerne una non rimescola gli arredi delle altre stanze. */
export function drawCover(s: Stage, b: Box): void {
  const f = COVERS[b.che ?? '']; if (!f) throw new Error(`copertura sconosciuta: ${b.che}`);
  const w = b.x2 - b.x1, d = b.z2 - b.z1, turned = d > w;
  seeded(Math.round(b.x1 * 1000) * 7919 + Math.round(b.z1 * 1000), () =>
    s.at((b.x1 + b.x2) / 2, 0, (b.z1 + b.z2) / 2, (turned ? Math.PI / 2 : 0) + (b.gira ? Math.PI : 0), () => f(s, Math.max(w, d), Math.min(w, d), b.y2 - b.y1)));
}
