// Arredi e addobbi composti con il kit: tutti disegni nostri, più gli oggetti CC0 di assets/oggetti.bin.
import type { Box, Room } from '../packages/sim/mappa.ts';
import type { Cell } from './disegni.ts';
import { ball, bar, cone, cyl, droop, K, lathe, pick, plate, range, ring, rnd, Stage, tube, type Look, type P3, type Sup } from './pezzi.ts';

/** Colori delle lucine: rosso, verde, oro, arancio, gelo, bianco caldo, viola, acqua. */
export const HUES: P3[] = [[1, 0.13, 0.08], [0.1, 0.85, 0.22], [1, 0.6, 0.12], [1, 0.42, 0.1], [0.3, 0.62, 1], [1, 0.72, 0.4], [0.72, 0.2, 1], [0.12, 0.9, 0.75]];
export const PARTY = [0, 1, 2, 3];
const RED = '#8f2219', GREEN = '#24553a', GOLD = '#b8923c', CREAM = '#d9d0ba', DARK = '#1a1f24', GREY = '#77828a', STEEL = '#aab3ba', WOOD = '#6b4630';

/** Un punto di una parete: +z locale guarda nella stanza, +x corre lungo il muro. */
export function on(s: Stage, r: Room, side: 'N' | 'S' | 'E' | 'O', c: number, y: number, f: () => void, off = 0.078): void {
  const [x, z, ry] = side === 'N' ? [c, r.z1 + off, 0] : side === 'S' ? [c, r.z2 - off, Math.PI] : side === 'O' ? [r.x1 + off, c, Math.PI / 2] : [r.x2 - off, c, -Math.PI / 2];
  s.at(x, y, z, ry, f);
}

export function monitor(s: Stage, x: number, y: number, z: number, ry: number, cell?: Cell, big = 1): void {
  s.at(x, y, z, ry, () => {
    s.box(0.22, 0.014, 0.17, 0, 0, 0, 'vernice', DARK, { r: 0.006 }).box(0.045, 0.16, 0.03, 0, 0.01, -0.03, 'vernice', DARK, { r: 0.006 }).box(0.56 * big, 0.35 * big, 0.032, 0, 0.13, 0, 'vernice', DARK, { r: 0.01, f: 0.5 });
    if (cell) s.card(cell, 0.52 * big, 0.31 * big, 0, 0.13 + 0.175 * big, 0.0175, { k: K.acceso, e: 1.5 }); else s.add(bar(0.52 * big, 0.31 * big, 0.002), 'lucido', '#06090c', 0, 0.13 + 0.175 * big, 0.0172, { o: 0 });
  });
}
/** Sedia girevole nera: razze, sedile imbottito, schienale di rete tesa in un telaio curvo. */
export function officeChair(s: Stage, x: number, z: number, ry: number, c = '#1b1e21', lean = 0): void {
  s.at(x, 0, z, ry, () => {
    for (const k of range(5)) s.at(0, 0.075, 0, (k / 5) * Math.PI * 2 + 0.3, () => s.add(bar(0.3, 0.032, 0.045), 'liscio', DARK, 0.16, 0.016, 0, { o: 0.4, rz: -0.07 }).add(cyl(0.028, 0.028, 0.045, 6), 'liscio', '#0d0f11', 0.3, -0.046, 0, { rx: Math.PI / 2, o: 0.3 }));
    s.add(cyl(0.026, 0.036, 0.34, 7, true), 'satinato', '#3a4046', 0, 0.26, 0, { o: 0.4 }).box(0.49, 0.075, 0.47, 0, 0.43, 0, 'tessuto', c, { r: 0.034, f: 0.2 });
    s.at(0, 0.58, -0.24, 0, () => { for (const [y, z0, t] of [[0.02, 0.0, -0.1], [0.24, -0.012, 0.08]] as const) s.box(0.45 - y * 0.14, 0.27, 0.026, 0, y, z0, 'tessuto', c, { r: 0.012, rx: t }); s.add(bar(0.05, 0.34, 0.035), 'liscio', DARK, 0, 0.02, -0.035, { o: 0.3 }).add(bar(0.36, 0.055, 0.03), 'liscio', DARK, 0, 0.15, 0.02, { o: 0 }); }, 1, { rx: -0.12 - lean });
    for (const k of [-1, 1]) s.add(bar(0.06, 0.028, 0.25), 'liscio', DARK, k * 0.27, 0.675, 0.0, { o: 0.3 }).add(bar(0.03, 0.2, 0.05), 'liscio', DARK, k * 0.27, 0.565, -0.03, { o: 0.3 });
  });
}
export function laptop(s: Stage, x: number, y: number, z: number, ry: number, cell?: Cell): void {
  s.at(x, y, z, ry, () => { s.add(bar(0.33, 0.016, 0.23), 'satinato', '#2a2e32', 0, 0.008, 0).card('tastiera', 0.28, 0.1, 0, 0.0172, -0.03, { rx: -Math.PI / 2 }); s.at(0, 0.016, -0.115, 0, () => { s.add(bar(0.33, 0.21, 0.008), 'satinato', '#1b1e21', 0, 0.105, 0); if (cell) s.card(cell, 0.31, 0.19, 0, 0.107, 0.0052, { k: K.acceso, e: 1.3 }); else s.add(bar(0.31, 0.19, 0.001), 'lucido', '#06090c', 0, 0.107, 0.0047, { o: 0 }); }, 1, { rx: -0.3 }); });
}
/** Borraccia d'acciaio laccato. */
export const bottle = (s: Stage, x: number, y: number, z: number, c = pick(['#1c4c94', '#b03a1e', '#24282c', '#c9ccca'])): void => { s.add(lathe([[0, 0.002], [0.033, 0.002], [0.036, 0.01], [0.036, 0.165], [0.021, 0.2], [0.021, 0.21]], 9), 'satinato', c, x, y, z, { o: 0.4 }).add(cyl(0.023, 0.023, 0.03, 8), 'liscio', DARK, x, y + 0.222, z, { o: 0 }); };
export const postits = (s: Stage, x: number, y: number, z: number, ry: number, n: number): void => { s.at(x, y, z, ry, () => { for (let k = 0; k < n; k++) s.add(bar(0.066, 0.066, 0.0012), 'liscio', pick(['#ef8a2a', '#37b5c9', '#e8cf3e']), -0.25 + rnd(-0.02, 0.02) + (k % 2) * 0.075, 0.42 - (k >> 1) * 0.08, 0.021 + k * 0.0006, { rz: rnd(-0.12, 0.12), o: 0 }); }); };
/** Zaino nero appoggiato per terra. */
export const backpack = (s: Stage, x: number, z: number, ry: number): void => { s.at(x, 0, z, ry, () => { s.box(0.3, 0.42, 0.17, 0, 0, 0, 'tessuto', '#15171a', { r: 0.06 }).box(0.24, 0.2, 0.07, 0, 0.04, 0.1, 'tessuto', '#1b1e22', { r: 0.03 }).add(ring(0.04, 0.008, 8, 4), 'liscio', DARK, 0, 0.43, -0.03, { o: 0 }); }, 1, { rx: -0.13 }); };
/** Sportina di tela verde acido. */
export const tote = (s: Stage, x: number, z: number, ry: number, c = '#58b324'): void => { s.at(x, 0, z, ry, () => { s.box(0.38, 0.34, 0.13, 0, 0, 0, 'tessuto', c, { r: 0.012 }); for (const k of [-1, 1]) s.add(ring(0.08, 0.008, 8, 4, Math.PI), 'tessuto', c, 0, 0.33, k * 0.05, { o: 0 }); }); };
/** Cassettiera bianca su ruote: tre cassetti. */
export const drawers = (s: Stage, x: number, z: number, ry: number): void => { s.at(x, 0, z, ry, () => { s.add(bar(0.36, 0.05, 0.42), 'liscio', '#15181a', 0, 0.025, 0, { o: 0.6 }).add(bar(0.42, 0.52, 0.52), 'liscio', '#d3d2cc', 0, 0.31, 0); for (const k of range(3)) s.add(bar(0.405, 0.162, 0.012), 'liscio', '#dedcd6', 0, 0.137 + k * 0.17, 0.264, { o: 0 }).add(bar(0.13, 0.012, 0.016), 'satinato', GREY, 0, 0.176 + k * 0.17, 0.276, { o: 0 }); }); };
/** Stampante da ufficio, nera, alta un metro. */
export const copier = (s: Stage, x: number, z: number, ry: number): void => { s.at(x, 0, z, ry, () => { s.box(0.6, 0.62, 0.58, 0, 0.04, 0, 'satinato', '#1d2023', { r: 0.02 }).box(0.62, 0.1, 0.6, 0, 0.82, -0.01, 'satinato', '#24282b', { r: 0.02 }).box(0.6, 0.18, 0.12, 0, 0.65, -0.23, 'satinato', '#1d2023', { r: 0.01 }).box(0.62, 0.09, 0.56, 0, 0.93, -0.03, 'satinato', '#2b2f33', { r: 0.03 }); for (const k of range(3)) s.add(bar(0.54, 0.165, 0.012), 'liscio', '#16181a', 0, 0.15 + k * 0.19, 0.294, { o: 0 }).add(bar(0.2, 0.014, 0.016), 'liscio', '#4a5055', 0, 0.21 + k * 0.19, 0.302, { o: 0 }); s.add(bar(0.42, 0.006, 0.26), 'liscio', '#c9ccca', 0, 0.68, 0.06, { o: 0 }).add(bar(0.22, 0.012, 0.14), 'liscio', '#0b0d0f', 0.18, 0.945, 0.27, { rx: 0.35, o: 0 }).add(bar(0.03, 0.004, 0.02), 'liscio', '#35ff7a', 0.25, 0.955, 0.3, { rx: 0.35, k: K.acceso, e: 1.6, o: 0 }); papers(s, 0.02, 1.021, -0.02, 2, 0.06); }); };
/** Carrello portapacchi rosso, appoggiato al muro. */
export const handTruck = (s: Stage, x: number, z: number, ry: number): void => { s.at(x, 0, z, ry, () => { const c = '#a3281c'; for (const k of [-1, 1]) s.add(cyl(0.014, 0.014, 1.15, 7, true), 'satinato', c, k * 0.17, 0.68, 0, { o: 0.2 }).add(cyl(0.105, 0.105, 0.055, 12), 'liscio', '#15171a', k * 0.24, 0.105, -0.05, { rz: Math.PI / 2 }).add(cyl(0.045, 0.045, 0.06, 8), 'liscio', '#b9bdbb', k * 0.24, 0.105, -0.05, { rz: Math.PI / 2, o: 0 }); for (const y of [0.32, 0.62, 0.92, 1.24]) s.add(cyl(0.011, 0.011, 0.34, 6, true), 'satinato', c, 0, y, 0, { rz: Math.PI / 2, o: 0 }); s.add(bar(0.36, 0.012, 0.2), 'satinato', c, 0, 0.05, 0.11, { o: 0.3 }).add(cyl(0.012, 0.012, 0.44, 6), 'acciaio', GREY, 0, 0.105, -0.05, { rz: Math.PI / 2, o: 0 }); }, 1, { rx: -0.16 }); };
/** Due cestini grigi per la raccolta, col sacco nero e l'etichetta gialla. */
export const bins = (s: Stage, x: number, z: number, ry: number): void => { s.at(x, 0, z, ry, () => { for (const k of [-1, 1]) s.box(0.31, 0.56, 0.27, k * 0.18, 0, 0, 'satinato', '#8d9599', { r: 0.02 }).box(0.325, 0.07, 0.285, k * 0.18, 0.52, 0, 'lucido', '#101214', { r: 0.02, o: 0 }).add(bar(0.12, 0.085, 0.004), 'liscio', k > 0 ? '#e6c52a' : '#3f8fd0', k * 0.18, 0.4, 0.138, { o: 0 }); }); };
/** Mobile basso bianco ad ante, con le manigliette. Il retro sta a z = 0. */
export const cupboard = (s: Stage, w: number, h: number, d = 0.44): void => { s.box(w, h - 0.05, d, 0, 0.05, d / 2, 'liscio', '#d3d2cc', { r: 0.006 }).add(bar(w - 0.06, 0.05, d - 0.06), 'liscio', '#2a2d30', 0, 0.025, d / 2, { o: 0 }); const n = Math.max(2, Math.round(w / 0.45)); for (const k of range(n)) s.add(bar(w / n - 0.012, h - 0.1, 0.012), 'liscio', '#dedcd6', -w / 2 + ((k + 0.5) * w) / n, 0.05 + (h - 0.05) / 2, d + 0.006, { o: 0 }).add(bar(0.012, 0.09, 0.02), 'satinato', GREY, -w / 2 + ((k + (k % 2 ? 0.12 : 0.88)) * w) / n, h - 0.18, d + 0.02, { o: 0 }); };

// ---- Piante ----
/** Ficus alto in un vaso nero a coste, sul carrellino di legno. */
export function ficus(s: Stage, x: number, z: number, h = 2.4, ry = 0): void {
  s.at(x, 0, z, ry, () => {
    s.add(cyl(0.25, 0.25, 0.035, 14), 'noce', '#9a7348', 0, 0.075, 0); for (const k of range(4)) s.add(bar(0.05, 0.055, 0.05), 'liscio', DARK, Math.cos(k * 1.57 + 0.8) * 0.17, 0.028, Math.sin(k * 1.57 + 0.8) * 0.17, { o: 0 });
    s.add(lathe([[0.17, 0.093], [0.2, 0.12], [0.232, 0.34], [0.255, 0.345], [0.26, 0.41], [0.235, 0.41], [0.228, 0.36], [0, 0.36]], 18), 'liscio', '#17191b', 0, 0, 0).add(cyl(0.225, 0.225, 0.01, 12), 'cementorotto', '#2a1d14', 0, 0.365, 0, { o: 0 });
    const stems = [[0.05, 0.04, 1, 0.1], [-0.07, 0.02, 0.8, -0.16], [0.01, -0.07, 0.62, 0.05]] as const;
    for (const [i, [a, b, q, lean]] of stems.entries()) { const H = (h - 0.36) * q, at = (t: number): P3 => [a + lean * t * t + Math.sin(t * 5 + i) * 0.025, 0.36 + H * t, b + lean * 0.7 * t * t]; s.add(tube([at(0), at(0.35), at(0.7), at(0.98)], 0.014, 5, 2), 'corteccia', '#6a5238', 0, 0, 0, { o: 0.2 }); const n = Math.round(H / 0.115); for (const k of range(n)) { const t = 0.16 + (0.86 * k) / n, [X, Y, Z] = at(t), L = 0.46 * (1 - t * 0.28) * rnd(0.88, 1.12); s.at(X, Y, Z, k * 2.4 + i, () => s.card('ficus', L, L, L * 0.46, 0, 0, { rx: rnd(-1.25, -0.55) * (k % 2 ? 1 : -1), c: pick(['#ffffff', '#dfe8da', '#c9d6c4']) }), 1, { rz: 0.28 + t * 0.55 + rnd(-0.12, 0.12) }); } }
  });
}
/** Yucca in un vaso di coccio, sul bancalino a doghe. */
export function yucca(s: Stage, x: number, z: number, h = 1.9, ry = 0): void {
  s.at(x, 0, z, ry, () => {
    for (const k of range(4)) s.add(bar(0.44, 0.022, 0.08), 'noce', '#a07a4e', 0, 0.07, -0.165 + k * 0.11); for (const k of [-1, 1]) s.add(bar(0.05, 0.058, 0.4), 'noce', '#7f5f3a', k * 0.16, 0.03, 0, { o: 0 });
    s.add(lathe([[0.13, 0.083], [0.19, 0.33], [0.215, 0.33], [0.215, 0.39], [0.19, 0.39], [0.185, 0.35], [0, 0.35]], 16), 'cementoliso', '#a4552f', 0, 0, 0).add(cyl(0.182, 0.182, 0.01, 12), 'cementorotto', '#2a1d14', 0, 0.355, 0, { o: 0 });
    for (const [a, b, q, sz] of [[0.04, 0.03, 1, 0.82], [-0.07, -0.02, 0.66, 0.72], [0.03, -0.08, 0.42, 0.62]] as const) { const H = (h - 0.35 - sz * 0.7) * q; s.add(cyl(0.026, 0.034, H, 7, true), 'corteccia', '#7d6a50', a, 0.35 + H / 2, b, { o: 0.2 }); for (const k of range(4)) s.at(a, 0.33 + H, b, k * 0.79 + q * 3, () => s.card('yucca', sz, sz * 0.94, 0, sz * 0.4, 0, { rx: (k % 2 ? 1 : -1) * 0.16 }), 1); }
  });
}
/** Schefflera in un vaso cubico bianco. */
export const schefflera = (s: Stage, x: number, y: number, z: number, k = 1): void => { s.at(x, y, z, rnd(0, 3), () => { s.box(0.19, 0.17, 0.19, 0, 0, 0, 'lucido', '#d6d6d0', { r: 0.01 }).add(bar(0.165, 0.006, 0.165), 'cementorotto', '#2a1d14', 0, 0.169, 0, { o: 0 }); for (const q of range(3)) s.card('schefflera', 0.56, 0.56, 0, 0.42, 0, { ry: q * 1.05, rx: (q - 1) * 0.12 }); }, k); };
/** Sansevieria in un vaso bianco tondo. */
export const sansevieria = (s: Stage, x: number, y: number, z: number, k = 1): void => { s.at(x, y, z, rnd(0, 3), () => { s.add(lathe([[0.08, 0], [0.11, 0.19], [0.1, 0.19], [0.095, 0.165], [0, 0.165]], 14), 'lucido', '#d6d6d0', 0, 0, 0); for (const q of range(3)) s.card('sansevieria', 0.36, 0.5, 0, 0.4, 0, { ry: q * 1.05 }); }, k); };
/** Torre dell'aria: armadio di lamiera chiara, griglia in basso, sei bocche tonde in cima. Il retro sta a z = 0. */
export function airTower(s: Stage, w: number, d: number, h: number): void {
  const L = '#c3beb1', A = '#a9b0b3', head = h - 1.25, F = d - 0.045; // F: faccia dei pannelli
  s.add(bar(w - 0.05, h - 0.04, d - 0.05), 'satinato', L, 0, h / 2, d / 2 - 0.02);
  for (const a of [-1, 1]) for (const z of [0.03, d - 0.03]) s.add(bar(0.055, h, 0.055), 'satinato', A, a * (w / 2 - 0.0275), h / 2, z, { o: 0 });
  for (const y of [0.03, 1.12, 2.1, 3.02, head, h - 0.03]) s.add(bar(w, 0.05, 0.05), 'satinato', A, 0, y, d - 0.025, { o: 0 }).add(bar(0.05, 0.05, d), 'satinato', A, w / 2 - 0.025, y, d / 2, { o: 0 }).add(bar(0.05, 0.05, d), 'satinato', A, -w / 2 + 0.025, y, d / 2, { o: 0 });
  for (const y of [1.62, 2.55, 3.45]) for (const k of [-1, 1]) s.add(cyl(0.018, 0.018, 0.02, 6), 'satinato', '#30363a', k * (w / 2 - 0.12), y, F, { rx: Math.PI / 2, o: 0 });
  s.add(bar(w * 0.68, 0.74, 0.01), 'liscio', '#0b0d0f', 0, 0.58, d - 0.038, { o: 0 }); for (const k of range(9)) s.add(bar(w * 0.68, 0.034, 0.03), 'satinato', '#8b9296', 0, 0.25 + k * 0.082, d - 0.022, { rx: 0.6, o: 0 }); for (const k of [-1, 1]) s.add(bar(0.035, 0.78, 0.035), 'satinato', A, k * w * 0.35, 0.58, d - 0.018, { o: 0 });
  for (const row of range(3)) for (const k of [-1, 1]) s.add(lathe([[0.185, 0], [0.19, 0.05], [0.165, 0.075], [0.12, 0.03], [0.07, 0.01]], 14), 'satinato', '#d2d2cc', k * w * 0.235, head + 0.24 + row * 0.39, d - 0.03, { rx: Math.PI / 2, o: 0 }).add(cyl(0.085, 0.085, 0.012, 12), 'liscio', '#0b0d0f', k * w * 0.235, head + 0.24 + row * 0.39, d - 0.016, { rx: Math.PI / 2, o: 0 });
  s.card('elenco', 0.24, 0.33, -0.05, 1.62, F + 0.004).add(bar(0.13, 0.17, 0.05), 'satinato', '#5f676c', w * 0.3, 1.45, F + 0.025, { o: 0 }); s.add(cyl(0.011, 0.011, 0.02, 6), 'liscio', '#ff3a24', w * 0.3, 1.49, F + 0.05, { rx: Math.PI / 2, k: K.acceso, e: 2, o: 0 });
}
/** Berretto rosso col pompon, un po' afflosciato. */
export function hat(s: Stage, x: number, y: number, z: number, ry = 0, tilt = 0.2, k = 1): void {
  s.at(x, y, z, ry, () => s.add(ring(0.098, 0.026, 13, 6), 'tessuto', CREAM, 0, 0.012, 0, { rx: Math.PI / 2, o: 0.3 }).add(lathe([[0.1, 0.01], [0.092, 0.07], [0.066, 0.14], [0.03, 0.2]], 11), 'velluto', RED, 0, 0, 0, { o: 0.3 }).add(tube([[0, 0.185, 0], [0.03, 0.23, 0], [0.09, 0.22, 0], [0.13, 0.15, 0]], 0.03, 7, 2), 'velluto', RED, 0, 0, 0, { o: 0 }).add(ball(0.035, 8), 'tessuto', CREAM, 0.135, 0.13, 0, { o: 0 }), k, { rz: tilt });
}
export function mug(s: Stage, x: number, y: number, z: number, c = pick([RED, GREEN, CREAM, '#2f4a6a'])): void { s.add(lathe([[0, 0.004], [0.036, 0.004], [0.04, 0.012], [0.04, 0.095], [0.035, 0.095], [0.034, 0.06], [0, 0.06]], 11), 'lucido', c, x, y, z, { o: 0.4 }).add(ring(0.026, 0.006, 9, 5), 'lucido', c, x + 0.05, y + 0.05, z, { o: 0 }); }
export function papers(s: Stage, x: number, y: number, z: number, n = 3, spread = 0.12): void { for (let k = 0; k < n; k++) s.card(pick(['foglio1', 'foglio2', 'foglio3'] as const), 0.21, 0.29, x + rnd(-spread, spread), y + 0.003 + k * 0.0018, z + rnd(-spread, spread), { rx: -Math.PI / 2, ry: rnd(-1.5, 1.5) }); }
export function binders(s: Stage, w: number, x: number, y: number, z: number, h = 0.3): void { const a = rnd(0, Math.max(0, 1 - w / 1.2)); s.box(w, h, 0.24, x, y, z, 'vernice', '#26302c', { r: 0.004 }).card('faldoni', w - 0.005, h - 0.005, x, y + h / 2, z + 0.123, { part: [a, 0, Math.min(1, a + w / 1.2), 1] }); }
export function carton(s: Stage, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, label = true): void { s.at(x, y, z, ry, () => { s.box(w, h, d, 0, 0, 0, 'cartone', '#8f6f4a', { r: 0.008, f: 0.5 }).box(w + 0.004, 0.003, 0.055, 0, h - 0.001, 0, 'lucido', '#a58a5c', { r: 0, o: 0 }).box(0.055, h * 0.3, 0.003, 0, h * 0.7, d / 2, 'lucido', '#a58a5c', { r: 0, o: 0 }); if (label) s.card('etichetta', 0.14, 0.1, w * 0.22, h * 0.4, d / 2 + 0.004); }); }
export function pallet(s: Stage, w: number, d: number, x: number, y: number, z: number, ry = 0): void { s.at(x, y, z, ry, () => { for (const k of range(6)) s.box(w, 0.02, d / 7.6, 0, 0.115, -d / 2 + (d / 12) * (1 + 2 * k), 'noce', '#8a6a44', { r: 0.004, o: 0.5 }); for (const k of [-1, 0, 1]) s.box(0.09, 0.1, d, (k * (w - 0.1)) / 2, 0.012, 0, 'noce', '#77593a', { r: 0.004, o: 0.6 }); }); }
export function shelves(s: Stage, w: number, h: number, d: number, n: number, color = '#54606a', sup: Sup = 'vernice'): void {
  for (const a of [-1, 1]) for (const b of [-1, 1]) s.box(0.045, h, 0.045, a * (w / 2 - 0.0225), 0, b * (d / 2 - 0.0225), sup, color, { r: 0.006, o: 0.4 });
  for (const k of range(n)) s.box(w - 0.01, 0.03, d - 0.01, 0, 0.12 + (k * (h - 0.17)) / (n - 1), 0, sup, color, { r: 0.006, cut: 0.3, f: 0.6 });
}
/** Stella piena a cinque punte, spessa. */
export const star = (r: number, d: number, n = 5, inner = 0.42) => plate(range(n * 2).map((k) => { const a = Math.PI / 2 + (k * Math.PI) / n, q = k % 2 ? r * inner : r; return [Math.cos(a) * q, Math.sin(a) * q]; }), d, Math.min(0.02, d * 0.3));
export function wreath(s: Stage, x: number, y: number, z: number, r: number, hues?: number[]): void {
  s.at(x, y, z, 0, () => { s.garland(range(9).map((k): P3 => { const a = (k / 8) * Math.PI * 2 + 0.4; return [Math.cos(a) * r, Math.sin(a) * r, 0.05]; }), { h: r * 0.75, ...(hues ? { hues, every: 0.22 } : {}) }); for (const k of [-1, 1]) s.add(ring(r * 0.2, r * 0.055, 9, 5), 'velluto', RED, k * r * 0.2, -r, 0.12, { rz: k * 0.4, o: 0 }); for (const k of [-1, 1]) s.box(r * 0.1, r * 0.55, 0.012, k * r * 0.1, -r * 1.6, 0.11, 'velluto', RED, { r: 0.004, rz: k * 0.18, o: 0 }); });
}
/** Abete: palchi di rami a scheda, più fitti verso la punta. Pende di `lean`. */
export function fir(s: Stage, h: number, r: number, o: { base?: number; lean?: (y: number) => [number, number]; dense?: number; c?: string; trunk?: boolean } = {}): void {
  const base = o.base ?? h * 0.12, lean = o.lean ?? (() => [0, 0] as [number, number]), tiers = Math.round((h - base) / (0.3 * Math.max(0.5, r / 1.4)) * (o.dense ?? 1));
  if (o.trunk !== false) for (const [a, b, q] of [[0, 0.5, 1], [0.48, 0.78, 0.68], [0.76, 1, 0.36]] as const) s.add(tube(range(4).map((k): P3 => { const y = h * (a + ((b - a) * k) / 3), [i, j] = lean(y); return [i, y, j]; }), Math.max(0.012, r * 0.055 * q), 7, 2), 'corteccia', '#4a3426', 0, 0, 0, { o: 0.4 });
  for (let k = 0; k < tiers; k++) {
    const t = k / tiers, y = base + (h - base) * t ** 0.8, len = r * (1 - t) ** 0.85 + 0.09 + r * 0.05, n = Math.max(4, Math.round(5 + len * 4.2)), [lx, lz] = lean(y);
    for (let q = 0; q < n; q++) {
      const a = (q / n) * Math.PI * 2 + k * 1.9 + rnd(-0.2, 0.2), L = len * rnd(0.84, 1.1);
      s.at(lx, y + rnd(-0.05, 0.05), lz, a, () => { for (const roll of [-1.25, -2.05]) s.card('ramo', L, L * 0.62, L / 2, 0, 0, { rx: roll, c: o.c ?? (rnd() < 0.25 ? '#c4d2cc' : '#d8e0dc') }); }, 1, { rz: -0.3 - rnd(0, 0.16) + t * 0.5 });
    }
  }
}
/** Cappotto appeso: spalle, pieghe, orlo. Da lontano sembra qualcuno. */
export function coat(s: Stage, x: number, y: number, z: number, ry: number, c: string, h = 1.15, topped = true): void {
  s.at(x, y, z, ry, () => {
    const p: [number, number][] = [[0.02, 0], [0.07, -0.02], [0.17, -0.08], [0.2, -0.16], [0.19, -0.4], [0.21, -0.75], [0.25, -h], [0.23, -h - 0.01]], g = lathe(p, 16, 1.3), a = g.getAttribute('position');
    for (let i = 0; i < a.count; i++) { const X = a.getX(i), Y = a.getY(i), Z = a.getZ(i), q = Math.atan2(Z, X), fold = 1 + 0.13 * Math.sin(q * 6 + x * 9) * Math.min(1, -Y); a.setXYZ(i, X * 1.12 * fold, Y, Z * 0.62 * fold); }
    g.computeVertexNormals();
    s.add(g, 'tessuto', c, 0, 0, 0, { f: 0.3 });
    for (const k of [-1, 1]) s.add(tube([[k * 0.18, -0.08, 0], [k * 0.25, -0.3, 0.02], [k * 0.26, -0.55, 0.03], [k * 0.25, -0.7, 0.05]], 0.052, 8, 2), 'tessuto', c, 0, 0, 0, { o: 0.4 });
    s.box(0.018, h * 0.8, 0.012, 0, -h * 0.92, 0.135, 'acciaio', GREY, { r: 0.004, o: 0 });
    if (topped) hat(s, 0, 0.03, 0, rnd(0, 6), 0.3);
  });
}
export function books(s: Stage, x: number, y: number, z: number, n: number, ry = 0): void { let h = 0; for (let k = 0; k < n; k++) { const t = rnd(0.03, 0.07); s.box(rnd(0.24, 0.31), t, rnd(0.18, 0.23), x + rnd(-0.02, 0.02), y + h, z + rnd(-0.02, 0.02), 'tessuto', pick([RED, GREEN, '#2f4a6a', '#3a3f44', '#7a5a36']), { r: 0.006, ry: ry + rnd(-0.3, 0.3) }); h += t; } }
/** Tappeto: bordo scuro, filo d'oro, campo a fiorami. Aderente al pavimento. */
export function rug(s: Stage, w: number, d: number, x: number, z: number, c: string, edge = '#2a1210', y = 0): void { s.box(w, 0.012, d, x, y + 0.001, z, 'tappeto', edge, { r: 0.003, o: 0 }).box(w - 0.24, 0.004, d - 0.24, x, y + 0.012, z, 'velluto', '#8a6a34', { r: 0, o: 0 }).box(w - 0.29, 0.004, d - 0.29, x, y + 0.0135, z, 'damasco', c, { r: 0, o: 0 }); }
export const cable = (s: Stage, pts: P3[], c = DARK, r = 0.011): void => { s.add(tube(pts, r, 5, 3), 'liscio', c, 0, 0, 0, { o: 0.2 }); };
/** Appeso con un filo: sta a `len` metri sotto `top`, ma il filo sale fino al soffitto vero. */
export const hang = (s: Stage, x: number, top: number, z: number, len: number, f: () => void): void => { const up = s.ceil?.(x, z) ?? top, L = up - top + len; s.add(cyl(0.0035, 0.0035, L, 4, true), 'liscio', '#c8d0d4', x, up - L / 2, z, { o: 0 }); s.at(x, top - len, z, rnd(0, 6), f); };
export const flakes = (s: Stage, x1: number, z1: number, x2: number, z2: number, top: number, n: number, min = 0.3, max = 1): void => { for (let k = 0; k < n; k++) { const r = rnd(0.13, 0.26); hang(s, rnd(x1, x2), top, rnd(z1, z2), rnd(min, max), () => s.card(k % 2 ? 'fiocco' : 'fiocco2', r * 2, r * 2, 0, -r, 0)); } };
export const pinned = (s: Stage, cells: readonly Cell[], n: number, w: number, h: number, size: number): void => { for (let k = 0; k < n; k++) { const c = cells[k % cells.length]!, q = c.startsWith('lettera') ? 0.75 : 0.72; s.card(c, size * q, size, -w / 2 + ((k % Math.ceil(n / 2)) + 0.5) * (w / Math.ceil(n / 2)) + rnd(-0.04, 0.04), (k < n / 2 ? h / 4 : -h / 4) + rnd(-0.04, 0.04), 0.004 + k * 0.0006, { rz: rnd(-0.14, 0.14) }); } };

export interface DeskStyle { top?: Sup; c?: string; legs?: string; schermi?: Cell[]; sedie?: string | null; divisorio?: string | null; ingombro?: number; posti?: number }
/** Scrivania vera al posto del blocco: piano, gambe, cassettiere, schermi, sedie infilate sotto. */
export function desk(s: Stage, b: Box, o: DeskStyle = {}): { cx: number; cz: number; long: 'x' | 'z'; len: number; wide: number } {
  const w = b.x2 - b.x1, d = b.z2 - b.z1, alongZ = d > w, len = alongZ ? d : w, wide = alongZ ? w : d, cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2;
  s.at(cx, 0, cz, alongZ ? Math.PI / 2 : 0, () => { // qui il lato lungo è x
    const legs = o.legs ?? pick(['#d6d6d1', '#959ca0']), posts = Math.max(2, Math.round(len / 1.9) + 1), sides = wide > 1.5 ? [-1, 1] : [1];
    s.box(len, 0.03, wide, 0, 0.73, 0, o.top ?? 'liscio', o.c ?? '#dcdad4', { r: 0.006, cut: 0.24, f: 0.06 });
    for (const k of range(posts)) { // piede a T, una colonna per lato
      const x = -len / 2 + 0.16 + ((len - 0.32) * k) / (posts - 1); s.add(bar(0.055, 0.045, wide - 0.14), 'satinato', legs, x, 0.7075, 0, { o: 0.3 }).add(bar(0.075, 0.028, wide - 0.1), 'satinato', legs, x, 0.014, 0, { o: 0.4 });
      for (const q of sides) s.add(bar(0.075, 0.66, 0.045), 'satinato', legs, x, 0.355, sides.length > 1 ? q * wide * 0.27 : 0.04, { o: 0.5 });
    }
    const n = o.posti ?? Math.max(1, Math.floor(len / 1.55));
    s.add(bar(len - 0.34, 0.07, sides.length > 1 ? 0.3 : 0.12), 'satinato', '#7e868a', 0, 0.64, sides.length > 1 ? 0 : -wide * 0.3, { o: 0.4 });
    if (sides.length > 1 && o.divisorio) s.box(len - 0.3, 0.36, 0.035, 0, 0.76, 0, 'tessuto', o.divisorio, { r: 0.012, f: 0.8 });
    for (const q of sides) for (const k of range(n)) {
      const x = -len / 2 + ((k + 0.5) * len) / n, z = q * (wide > 1.5 ? wide * 0.19 : -wide * 0.22), out = q * wide * 0.5, screen = o.schermi ? pick(o.schermi) : undefined;
      const turn = q < 0 ? Math.PI : 0, pair = len / n > 1.5 && rnd() < 0.45;
      if (o.schermi === undefined || rnd() < 0.86) { const mx = x + rnd(-0.08, 0.08) - (pair ? 0.3 : 0), a = turn + rnd(-0.3, 0.3); monitor(s, mx, 0.76, z, a, screen && rnd() < 0.5 ? screen : undefined); if (pair) monitor(s, mx + 0.6, 0.76, z, turn + rnd(-0.12, 0.3) * -q); if (rnd() < 0.4) postits(s, mx, 0.76, z, a, 1 + Math.floor(rnd(0, 4))); }
      s.at(x + rnd(-0.05, 0.05), 0.76, out - q * 0.22, turn, () => { s.add(bar(0.42, 0.016, 0.14), 'liscio', DARK, 0, 0.008, 0).card('tastiera', 0.4, 0.13, 0, 0.0175, 0, { rx: -Math.PI / 2 }).box(0.06, 0.028, 0.1, 0.3, 0, 0.01, 'lucido', DARK, { r: 0.012 }); });
      if (!pair && len / n > 1.3 && rnd() < 0.4) laptop(s, x + (rnd() < 0.5 ? -0.52 : 0.55), 0.76, out - q * 0.34, turn + rnd(-0.4, 0.4), screen && rnd() < 0.3 ? screen : undefined);
      if (rnd() < 0.5) bottle(s, x + rnd(0.36, 0.5) * pick([-1, 1]), 0.76, out - q * rnd(0.3, 0.46));
      if (rnd() < (o.ingombro ?? 0.7)) papers(s, x + rnd(0.32, 0.5) * pick([-1, 1]), 0.76, out - q * 0.3, 3, 0.06);
      if (rnd() < 0.55) mug(s, x - 0.42, 0.76, out - q * 0.16); if (rnd() < 0.14) sansevieria(s, x + 0.62, 0.76, z, 0.55); else if (rnd() < 0.12) schefflera(s, x - 0.62, 0.76, z, 0.6);
      drawers(s, x + 0.46, out - q * 0.34, turn);
      if (o.sedie !== null) officeChair(s, x - 0.12 + rnd(-0.1, 0.1), out + q * rnd(-0.06, 0.12), (q < 0 ? 0 : Math.PI) + rnd(-0.7, 0.7), o.sedie ?? undefined);
    }
  });
  return { cx, cz, long: alongZ ? 'z' : 'x', len, wide };
}
/** Sull'asse lungo di una scrivania: `t` da −1 a 1, `q` di traverso. */
export const spotOn = (d: ReturnType<typeof desk>, t: number, q = 0): [number, number] => (d.long === 'z' ? [d.cx + (q * d.wide) / 2, d.cz + (t * d.len) / 2] : [d.cx + (t * d.len) / 2, d.cz + (q * d.wide) / 2]);
export { RED, GREEN, GOLD, CREAM, DARK, GREY, STEEL, WOOD };
export type { Look };
export { cone, droop };
