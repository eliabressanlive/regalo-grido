// Decori disegnati dal codice: rami, brina, carte, schermi, scritte. Un foglio solo, assets/ritagli.webp.
// Serve solo per rifarli: node scripts/disegni.ts
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SHEET = 2048, SHEET_H = 3072;
/** x, y, larghezza, altezza nel foglio. */
export const CELLS = {
  ramo: [0, 0, 512, 256], festone: [512, 0, 512, 160], orpello: [512, 160, 512, 96], brina: [1024, 0, 512, 512], crepe: [1536, 0, 512, 512],
  fiocco: [0, 256, 256, 256], fiocco2: [256, 256, 256, 256], mani: [512, 256, 256, 256], graffi: [768, 256, 256, 256],
  macchia: [0, 512, 384, 384], impronte: [384, 512, 192, 384], fondale: [576, 512, 512, 384], videowall: [1088, 512, 576, 384], mappa: [1664, 512, 384, 384],
  calendario: [0, 896, 384, 512], gantt: [384, 896, 512, 288], planimetria: [896, 896, 512, 288], lavagna: [1408, 896, 384, 288], distributore: [1792, 896, 256, 512],
  insegna: [384, 1184, 1024, 160], fame: [384, 1344, 640, 72], coro: [384, 1416, 640, 72], spegni: [1024, 1344, 384, 144],
  quadro1: [1408, 1184, 192, 144], quadro2: [1600, 1184, 192, 144], quadro3: [1408, 1328, 192, 144], codice: [1600, 1328, 192, 144],
  onda: [0, 1408, 192, 144], neve: [192, 1408, 192, 144], faldoni: [0, 1552, 384, 192], server: [1792, 1408, 256, 384], armadietto: [1664, 1472, 128, 320],
  foglio1: [384, 1488, 128, 176], foglio2: [512, 1488, 128, 176], foglio3: [640, 1488, 128, 176], lettera1: [768, 1488, 144, 192], lettera2: [912, 1488, 144, 192], lettera3: [1056, 1488, 144, 192],
  zero: [1200, 1488, 192, 192], pericolo: [1392, 1488, 160, 160], orologio: [1552, 1488, 112, 112], tastiera: [384, 1664, 256, 96], uscita: [1200, 1680, 192, 72], calza: [1392, 1648, 160, 208],
  modulo: [0, 1744, 256, 304], buonefeste: [384, 1760, 704, 112], catena: [384, 1872, 640, 96], casetta: [1088, 1760, 128, 128], casetta2: [1216, 1760, 128, 128], etichetta: [1552, 1600, 112, 80],
  pacco: [1088, 1888, 160, 160], pacco2: [1248, 1888, 160, 160], cruscotto: [1552, 1792, 240, 256], tenda: [1792, 1792, 256, 256], ombra: [256, 1744, 128, 128], elenco: [256, 1872, 128, 176],
  striscia: [1408, 1856, 144, 192], bersaglio: [1552, 1680, 112, 112], targhetta: [384, 1968, 320, 80], nota: [704, 1968, 320, 80],
  sangue1: [0, 2048, 512, 512], sangue2: [512, 2048, 512, 512], sangue_mani: [1024, 2048, 512, 512], sangue_colata: [1536, 2048, 512, 512],
  logo_regalo: [0, 2560, 768, 192], logo_trigenera: [768, 2560, 640, 160], logo_beechair: [1408, 2560, 640, 160], logo_vismondo: [0, 2752, 256, 320],
  ficus: [256, 2752, 320, 320], yucca: [576, 2752, 320, 320], schefflera: [896, 2752, 320, 320], sansevieria: [1216, 2752, 256, 320], schema: [1472, 2720, 512, 352],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type Cell = keyof typeof CELLS;

/** Gira nel browser. Ogni disegno riceve un foglio con l'origine nel suo riquadro. */
function draw(CELLS: Record<string, number[]>, SHEET: number, SHEET_H: number): Promise<string> {
  let seed = 7;
  const R = (a = 0, b = 1) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return a + ((seed / 4294967296) * (b - a)); }, I = (a: number, b: number) => Math.floor(R(a, b + 1)), T = Math.PI * 2;
  const c = new OffscreenCanvas(SHEET, SHEET_H), g = c.getContext('2d')! as OffscreenCanvasRenderingContext2D;
  const cell = (id: string, f: (w: number, h: number) => void) => { const [x, y, w, h] = CELLS[id] as [number, number, number, number]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
  const line = (pts: number[][], color: string, w: number) => { g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x!, y!) : g.moveTo(x!, y!))); g.stroke(); };
  const fill = (color: string, x: number, y: number, w: number, h: number) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const dot = (x: number, y: number, r: number, color: string) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, T); g.fill(); };
  const text = (t: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left', turn = 0) => { g.save(); g.translate(x, y); g.rotate(turn); g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, 0, 0); g.restore(); };
  const paper = (w: number, h: number, color = '#e8e2d2', dirt = 1) => { // carta vecchia: ingiallita ai bordi, qualche piega
    fill(color, 0, 0, w, h);
    const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    v.addColorStop(0, 'rgba(120,90,40,0)'); v.addColorStop(1, `rgba(90,62,24,${0.42 * dirt})`); g.fillStyle = v; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 5 * dirt; k++) line([[R(0, w), R(0, h)], [R(0, w), R(0, h)]], 'rgba(70,50,20,.08)', R(1, 3));
    for (let k = 0; k < 2 * dirt; k++) { const x = R(0, w), y = R(0, h), r = R(w * 0.06, w * 0.16); g.strokeStyle = 'rgba(80,50,20,.14)'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r, R(0, 3), R(3, 7)); g.stroke(); }
  };
  const lines = (x: number, y: number, w: number, n: number, step: number, color: string) => { for (let k = 0; k < n; k++) { let q = x; while (q < x + w * (k === n - 1 ? 0.55 : 0.96)) { const l = R(4, 16); fill(color, q, y + k * step, l, 2); q += l + 3; } } };
  const HAND = '"Segoe Print", "Ink Free", "Comic Sans MS", cursive', SANS = '"Segoe UI", system-ui, sans-serif';

  // ---- Fronde ----
  const needles = (x: number, y: number, ang: number, len: number, dark: number, snow: number, wide = 1) => { // un rametto con gli aghi ai due lati
    const n = Math.floor(len / 1.7), dx = Math.cos(ang), dy = Math.sin(ang);
    line([[x, y], [x + dx * len, y + dy * len]], '#4a3524', 3);
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const t = k / n, a = ang + s * R(0.55, 1.0), l = (1 - t * 0.55) * R(17, 27) * wide, px = x + dx * len * t, py = y + dy * len * t, m = 0.55 + R(0, 0.6) * dark;
      line([[px, py], [px + Math.cos(a) * l, py + Math.sin(a) * l]], `rgb(${26 * m | 0},${66 * m | 0},${42 * m | 0})`, R(1.5, 2.6));
    }
    for (let k = 0; k < n * snow * 1.7; k++) { const t = R() ** 0.7, s = R(-1, 1) ** 3 * 13; dot(x + dx * len * t - dy * s, y + dy * len * t + dx * s, R(0.6, 2.1), `rgba(${200 + R(0, 40) | 0},225,238,${R(0.45, 0.85).toFixed(2)})`); }
  };
  cell('ramo', (w, h) => { // la punta a destra; il gambo entra da sinistra
    for (const back of [1, 0]) for (let k = 9; k >= 0; k--) for (const s of [-1, 1]) { const x = 14 + k * 44 + back * 18, l = (1 - k / 13) * h * 0.44 * (back ? 0.85 : 1); needles(x, h / 2, s * (0.62 + back * 0.25), l * 1.25, back ? 0.7 : 1.35, back ? 0 : 0.5); }
    needles(4, h / 2, 0, w - 34, 1.3, 0.7);
  });
  cell('festone', (w, h) => { for (let k = 0; k < 74; k++) { const x = R(-10, w + 10), up = R() < 0.5 ? -1 : 1; needles(x, h / 2 + R(-9, 9), up * R(0.3, 1.45) + (R() < 0.5 ? Math.PI : 0), R(26, 52), 0.5 + (k / 74) * 0.9, k > 50 ? 0.4 : 0); } });
  cell('orpello', (w, h) => { for (let k = 0; k < 900; k++) { const x = R(0, w), a = R(0, T), l = R(16, 42), m = R(0.35, 1.25); line([[x, h / 2 + R(-6, 6)], [x + Math.cos(a) * l * 0.7, h / 2 + Math.sin(a) * l]], `rgb(${Math.min(255, 205 * m) | 0},${Math.min(255, 38 * m * m) | 0},${30 * m * m | 0})`, R(1, 2.4)); } });
  const fern = (x: number, y: number, ang: number, len: number, w: number, deep: number): void => { // brina a felce
    if (len < 7 || deep > 4) return;
    let px = x, py = y, a = ang; const n = Math.ceil(len / 9);
    for (let k = 0; k < n; k++) { const qx = px + Math.cos(a) * 9, qy = py + Math.sin(a) * 9; line([[px, py], [qx, qy]], `rgba(225,242,250,${0.9 - deep * 0.12})`, Math.max(0.8, w * (1 - k / n))); px = qx; py = qy; a += R(-0.11, 0.11); if (k > 0) for (const s of [-1, 1]) if (R() < 0.8) fern(px, py, a + s * R(0.7, 1.05), len * (1 - k / n) * R(0.32, 0.5), w * 0.6, deep + 1); }
  };
  cell('brina', (w, h) => { // cresce dall'angolo in basso a sinistra
    const v = g.createRadialGradient(0, h, 20, 0, h, w * 0.62); v.addColorStop(0, 'rgba(225,240,248,.96)'); v.addColorStop(0.5, 'rgba(215,234,244,.62)'); v.addColorStop(1, 'rgba(210,230,240,0)'); g.fillStyle = v; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 17; k++) { const t = k / 16; fern(t < 0.5 ? 0 : (t - 0.5) * 2 * w * 0.8, t < 0.5 ? h - (0.5 - t) * 2 * h * 0.8 : h, -Math.PI / 4 + (t - 0.5) * -0.7 + R(-0.2, 0.2), R(170, 330) * (1 - Math.abs(t - 0.5) * 0.7), 5, 0); }
  });
  cell('crepe', (w, h) => {
    const cx = w * 0.48, cy = h * 0.52, rays = 17, ang = Array.from({ length: rays }, (_, k) => (k / rays) * T + R(-0.12, 0.12));
    const tip = ang.map((a) => { const pts = [[cx, cy]]; let x = cx, y = cy, q = a; const L = R(0.6, 1) * w * 0.5; for (let d = 0; d < L; d += 22) { x += Math.cos(q) * 22; y += Math.sin(q) * 22; q += R(-0.17, 0.17); pts.push([x, y]); } return pts; });
    for (const p of tip) { line(p, 'rgba(235,246,252,.95)', 2.6); line(p.map(([x, y]) => [x! + 2, y! + 2]), 'rgba(12,24,34,.7)', 1.6); }
    for (let k = 0; k < rays; k++) for (const r of [2, 4, 6, 9]) { const a = tip[k]![Math.min(r, tip[k]!.length - 1)]!, b = tip[(k + 1) % rays]![Math.min(r + I(-1, 1), tip[(k + 1) % rays]!.length - 1)]!; if (R() < 0.75) line([a, b], 'rgba(220,238,248,.85)', R(1, 2)); }
    dot(cx, cy, 13, 'rgba(240,250,255,.95)'); dot(cx + 1, cy + 1, 6, 'rgba(10,18,26,.95)');
  });
  for (const [id, arms] of [['fiocco', 6], ['fiocco2', 8]] as const) cell(id, (w) => { // fiocco di carta ritagliata
    g.translate(w / 2, w / 2); g.fillStyle = '#e9eef0';
    for (let k = 0; k < arms; k++) { g.save(); g.rotate((k / arms) * T); g.beginPath(); g.moveTo(-13, 0); g.lineTo(-9, -w * 0.4); g.lineTo(0, -w * 0.48); g.lineTo(9, -w * 0.4); g.lineTo(13, 0); g.fill(); for (const [y, l] of [[0.2, 0.15], [0.31, 0.11]]) for (const s of [-1, 1]) { g.save(); g.translate(0, -w * y!); g.rotate(s * 0.95); g.fillRect(-6, -w * l!, 12, w * l!); g.restore(); } g.restore(); }
    dot(0, 0, w * 0.13, '#e9eef0'); g.globalCompositeOperation = 'destination-out'; for (let k = 0; k < arms; k++) { const a = ((k + 0.5) / arms) * T; dot(Math.cos(a) * w * 0.075, Math.sin(a) * w * 0.075, 9, '#000'); }
    for (let k = 0; k < arms; k++) { const a = (k / arms) * T - Math.PI / 2; dot(Math.cos(a) * w * 0.27, Math.sin(a) * w * 0.27, 5, '#000'); }
  });
  cell('mani', (w, h) => { // impronte di mani gelate sul vetro
    const hand = (x: number, y: number, s: number, t: number, a: number) => { g.save(); g.translate(x, y); g.rotate(t); g.scale(s, s); g.fillStyle = `rgba(226,240,248,${a})`; g.beginPath(); g.ellipse(0, 0, 25, 28, 0, 0, T); g.fill(); for (const [q, l] of [[-0.62, 50], [-0.24, 62], [0.08, 64], [0.4, 54], [1.25, 40]]) { g.save(); g.rotate(q!); g.beginPath(); g.ellipse(0, -l! + 8, 7, 21, 0, 0, T); g.fill(); g.restore(); } g.restore(); for (let k = 0; k < 6; k++) line([[x + R(-22, 22) * s, y + 20 * s], [x + R(-26, 26) * s, y + R(50, 105) * s]], `rgba(220,238,246,${a * 0.42})`, R(2, 6)); };
    hand(w * 0.3, h * 0.42, 1, -0.22, 0.85); hand(w * 0.73, h * 0.36, 0.95, 0.3, 0.72);
  });
  cell('graffi', (w, h) => { for (let k = 0; k < 4; k++) { const x = w * (0.2 + k * 0.17), pts = Array.from({ length: 10 }, (_, i) => [x + i * 7 + Math.sin(i * 0.7) * 4, h * 0.07 + (i / 9) * h * (0.7 + (k % 2) * 0.16)]); line(pts, 'rgba(8,14,20,.9)', 9); line(pts.map(([a, b]) => [a! + 5, b!]), 'rgba(228,242,250,.95)', 4); } });
  cell('macchia', (w, h) => { g.translate(w / 2, h / 2); for (let k = 0; k < 34; k++) { const a = R(0, T), d = R(0, w * 0.24), r = R(w * 0.07, w * 0.2), v = g.createRadialGradient(Math.cos(a) * d, Math.sin(a) * d, r * 0.6, Math.cos(a) * d, Math.sin(a) * d, r); v.addColorStop(0, 'rgba(66,48,28,.12)'); v.addColorStop(0.85, 'rgba(58,38,18,.2)'); v.addColorStop(1, 'rgba(58,38,18,0)'); g.fillStyle = v; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, T); g.fill(); } });
  cell('impronte', (w, h) => { for (const [x, y, t] of [[0.32, 0.24, 0.08], [0.7, 0.72, -0.1]]) { g.save(); g.translate(w * x!, h * y!); g.rotate(t!); for (let k = 0; k < 120; k++) { const a = R(0, T), d = Math.sqrt(R()), heel = k % 3 === 0; dot(Math.cos(a) * d * (heel ? 21 : 27), (heel ? 58 : -16) + Math.sin(a) * d * (heel ? 24 : 48), R(2, 6), `rgba(216,234,244,${R(0.3, 0.8)})`); } g.restore(); } });

  // ---- Immagini appese ----
  const night = (w: number, h: number, top: string, low: string) => { const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, top); v.addColorStop(1, low); g.fillStyle = v; g.fillRect(0, 0, w, h); };
  const fir = (x: number, y: number, s: number, color: string) => { g.fillStyle = color; for (let k = 0; k < 5; k++) { const r = s * (0.16 + k * 0.075), t = y - s + k * s * 0.17; g.beginPath(); g.moveTo(x, t); g.lineTo(x + r, t + s * 0.3); g.lineTo(x - r, t + s * 0.3); g.fill(); } fill('#1c130c', x - s * 0.04, y - 4, s * 0.08, s * 0.1); };
  const hill = (w: number, h: number, y: number, amp: number, color: string) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, h); const p = R(0, 6); for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * 0.011 + p) * amp + Math.sin(x * 0.031 + p) * amp * 0.3); g.lineTo(w, h); g.fill(); };
  cell('fondale', (w, h) => { // fondale dipinto per le foto di gruppo, colato
    night(w, h, '#142a52', '#5a7fa8'); dot(w * 0.78, h * 0.22, 32, '#f4ead0'); for (let k = 0; k < 90; k++) dot(R(0, w), R(0, h * 0.6), R(0.8, 2.6), '#fff');
    hill(w, h, h * 0.62, 24, '#8fb0cc'); for (let k = 0; k < 13; k++) fir(R(0, w), h * R(0.66, 0.76), R(50, 105), '#1d3b34'); hill(w, h, h * 0.78, 16, '#dfeaf2');
    for (const [x, s] of [[0.28, 1], [0.58, 0.8]]) { const X = w * x!, Y = h * 0.84; fill('#6b3b24', X, Y - 62 * s!, 92 * s!, 62 * s!); g.fillStyle = '#eef5fa'; g.beginPath(); g.moveTo(X - 13, Y - 58 * s!); g.lineTo(X + 46 * s!, Y - 112 * s!); g.lineTo(X + 105 * s!, Y - 58 * s!); g.fill(); fill('#ffcf6a', X + 15 * s!, Y - 44 * s!, 20 * s!, 20 * s!); fill('#ffcf6a', X + 57 * s!, Y - 44 * s!, 20 * s!, 20 * s!); }
    for (let k = 0; k < 11; k++) { const x = R(0, w), y = R(h * 0.3, h * 0.7); line([[x, y], [x + R(-2, 2), y + R(40, 130)]], ['rgba(20,42,82,.5)', 'rgba(225,235,242,.55)', 'rgba(29,59,52,.5)'][k % 3]!, R(3, 8)); }
  });
  cell('quadro1', (w, h) => { night(w, h, '#e8b37a', '#c9574a'); hill(w, h, h * 0.5, 8, '#6e4a5e'); hill(w, h, h * 0.62, 5, '#e6e4ea'); for (let r = 0; r < 4; r++) for (let k = 0; k < 9 - r; k++) { const y = h * (0.66 + r * 0.08), s = 0.5 + r * 0.2; g.fillStyle = '#1b2c55'; g.beginPath(); g.moveTo(k * 26 * s + r * 7, y); g.lineTo(k * 26 * s + 20 * s + r * 7, y); g.lineTo(k * 26 * s + 15 * s + r * 7, y + 11 * s); g.lineTo(k * 26 * s - 5 * s + r * 7, y + 11 * s); g.fill(); } });
  cell('quadro2', (w, h) => { night(w, h, '#0c1626', '#2f4a66'); dot(w * 0.3, h * 0.26, 15, '#e8e4d0'); hill(w, h, h * 0.7, 6, '#b9cad8'); for (let k = 0; k < 9; k++) fir(R(0, w), h * R(0.74, 0.9), R(34, 66), '#0d1f1c'); });
  cell('quadro3', (w, h) => { fill('#4b2a22', 0, 0, w, h); const v = g.createRadialGradient(w * 0.5, h * 0.45, 5, w * 0.5, h * 0.45, w * 0.6); v.addColorStop(0, '#8a6a4a'); v.addColorStop(1, '#1f120e'); g.fillStyle = v; g.fillRect(0, 0, w, h); g.fillStyle = '#d8d2c4'; g.beginPath(); g.ellipse(w * 0.5, h * 0.78, 52, 12, 0, 0, T); g.fill(); for (const [x, y, r, k] of [[0.42, 0.62, 17, '#a5332a'], [0.56, 0.64, 16, '#b5722a'], [0.5, 0.5, 15, '#7e2a22'], [0.62, 0.68, 11, '#6f7a32']] as const) { dot(w * x, h * y, r, k); dot(w * x - r * 0.3, h * y - r * 0.35, r * 0.22, 'rgba(255,240,220,.7)'); } });

  // ---- Schermi ----
  const scan = (w: number, h: number) => { for (let y = 0; y < h; y += 3) fill('rgba(0,0,0,.28)', 0, y, w, 1); };
  cell('videowall', (w, h) => { // rete vista dall'alto: le luci rimaste disegnano un abete
    fill('#04101c', 0, 0, w, h); for (let k = 0; k <= 12; k++) { fill('rgba(60,130,170,.16)', (k * w) / 12, 0, 1, h); fill('rgba(60,130,170,.16)', 0, (k * h) / 12, w, 1); }
    const nodes: number[][] = []; for (let r = 0; r < 11; r++) for (let k = 0; k <= r; k++) nodes.push([w * 0.5 + (k - r / 2) * 34 + R(-5, 5), 42 + r * 28 + R(-4, 4)]);
    for (const [i, a] of nodes.entries()) for (const b of nodes.slice(i + 1)) if (Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 40) line([a, b], 'rgba(80,190,150,.42)', 1.4);
    for (const [i, [x, y]] of nodes.entries()) { const k = i % 7 === 3 ? '#ff4030' : i % 5 === 2 ? '#ffb040' : '#5effa8'; g.globalAlpha = 0.25; dot(x!, y!, 10, k); g.globalAlpha = 1; dot(x!, y!, 4, k); }
    for (let k = 0; k < 34; k++) dot(R(0, w), R(0, h), 2, 'rgba(255,70,50,.75)'); text('RETE  23:57:08', 14, 20, `600 17px ${SANS}`, '#7fe0c0'); text('ZONE SPENTE 412 / 419', w - 14, h - 18, `600 17px ${SANS}`, '#ff6a50', 'right'); scan(w, h);
  });
  cell('codice', (w, h) => { fill('#03130c', 0, 0, w, h); for (let k = 0; k < 13; k++) { let x = 8 + (k % 4) * 8; while (x < w * R(0.4, 0.95)) { const l = R(5, 26); fill(k === 9 ? '#ff5a40' : '#3fdc8a', x, 8 + k * 10, l, 4); x += l + 5; } } scan(w, h); });
  cell('onda', (w, h) => { fill('#061018', 0, 0, w, h); for (let k = 1; k < 8; k++) { fill('rgba(90,150,180,.22)', (k * w) / 8, 0, 1, h); fill('rgba(90,150,180,.22)', 0, (k * h) / 8, w, 1); } line(Array.from({ length: w }, (_, x) => [x, h / 2 + Math.sin(x * 0.12) * 42 * (x > w * 0.62 ? Math.max(0, 1 - (x - w * 0.62) / 22) : 1)]), '#ffd24a', 3); scan(w, h); });
  cell('neve', (w, h) => { for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const v = 40 + R(0, 170) | 0; fill(`rgb(${v},${v + 6},${v + 14})`, x, y, 2, 2); } g.fillStyle = 'rgba(6,10,16,.5)'; g.beginPath(); g.ellipse(w / 2, h * 0.62, 24, 40, 0, 0, T); g.fill(); dot(w / 2, h * 0.3, 15, 'rgba(6,10,16,.5)'); scan(w, h); });
  cell('cruscotto', (w, h) => { fill('#0a1016', 0, 0, w, h); for (let k = 0; k < 4; k++) { const y = 14 + k * 58; fill('#132230', 12, y, w - 24, 46); fill(['#e8402c', '#4fe08a', '#ffb23c', '#4fb8ff'][k]!, 20, y + 28, (w - 40) * [0.93, 0.2, 0.55, 0.35][k]!, 9); text(['CARICO', 'BATTERIE', 'TETTO', 'GELO'][k]!, 20, y + 14, `600 14px ${SANS}`, '#b8cad4'); } scan(w, h); });

  // ---- Carte e cartelli ----
  cell('mappa', (w, h) => { // impianti segnati a mano; il filo rosso è disegnato in tre dimensioni
    paper(w, h, '#d9d3ba'); for (let k = 0; k < 9; k++) { const p: number[][] = []; const y = h * (0.12 + k * 0.1); for (let x = 0; x <= w; x += 12) p.push([x, y + Math.sin(x * 0.02 + k) * 16]); line(p, k === 5 ? '#5f8fb0' : 'rgba(110,96,60,.45)', k === 5 ? 9 : 1.5); }
    for (let k = 0; k < 12; k++) { g.fillStyle = 'rgba(96,124,80,.35)'; g.beginPath(); g.ellipse(R(0, w), R(0, h), R(18, 48), R(12, 30), R(0, 3), 0, T); g.fill(); } for (let k = 0; k < 15; k++) fill('#8a3a2a', R(20, w - 20), R(20, h - 20), 6, 6);
    g.strokeStyle = '#b5281c'; g.lineWidth = 5; for (const [x, y, r] of [[0.3, 0.34, 36], [0.66, 0.6, 30]]) { g.beginPath(); g.ellipse(w * x!, h * y!, r!, r! * 0.85, 0.3, 0, T * 1.1); g.stroke(); } text('spenti tutti', w * 0.16, h * 0.55, `22px ${HAND}`, '#b5281c'); text('da qui arrivano?', w * 0.42, h * 0.8, `22px ${HAND}`, '#b5281c');
  });
  cell('planimetria', (w, h) => { fill('#173a66', 0, 0, w, h); for (let k = 0; k < 32; k++) { fill('rgba(190,220,250,.12)', k * 16, 0, 1, h); if (k < 18) fill('rgba(190,220,250,.12)', 0, k * 16, w, 1); } g.strokeStyle = '#cfe4fa'; g.lineWidth = 2.4; for (let r = 0; r < 4; r++) for (let k = 0; k < 9; k++) { g.strokeRect(40 + k * 33, 40 + r * 42, 28, 36); line([[40 + k * 33, 40 + r * 42], [68 + k * 33, 76 + r * 42]], 'rgba(207,228,250,.35)', 1); } g.strokeRect(28, 28, 322, 182); line([[28, 226], [350, 226]], '#cfe4fa', 1.5); text('TETTO SUD', 372, 50, `600 20px ${SANS}`, '#cfe4fa'); lines(372, 72, 112, 9, 14, 'rgba(207,228,250,.6)'); text('luci fino a mezzanotte', 40, 252, `19px ${HAND}`, '#ffe08a'); });
  cell('gantt', (w, h) => { paper(w, h, '#eceade', 0.6); text('PIANO DI DICEMBRE', 16, 22, `700 20px ${SANS}`, '#2b3a4a'); for (let k = 0; k < 25; k++) { fill('rgba(40,60,80,.18)', 120 + k * 15.6, 40, 1, h - 52); if (k % 3 === 0) text(String(k + 1), 128 + k * 15.6, 46, `600 11px ${SANS}`, '#51606c', 'center'); } for (let k = 0; k < 9; k++) { fill('#7d8a94', 16, 66 + k * 23, R(50, 92), 6); const s = R(0, 11); fill(['#2f6d45', '#a2342c', '#b8893a', '#2f5d8a'][k % 4]!, 121 + s * 15.6, 62 + k * 23, R(4, 23 - s) * 15.6, 13); } fill('rgba(190,30,20,.85)', 120 + 23 * 15.6, 40, 5, h - 50); text('qui finisce tutto', 340, h - 14, `20px ${HAND}`, '#b5281c'); });
  cell('lavagna', (w, h) => { fill('#e6ebec', 0, 0, w, h); for (let k = 0; k < 40; k++) line([[R(0, w), R(0, h)], [R(0, w), R(0, h)]], 'rgba(90,120,140,.05)', R(6, 18)); const P = `21px ${HAND}`; text('Se si spegne tutto:', 22, 34, P, '#1d3c6a'); text('1. restare in sede', 34, 74, P, '#1d3c6a'); text('2. una stanza accesa alla volta', 34, 110, P, '#1d3c6a'); text('3. niente musica', 34, 146, P, '#1d3c6a'); line([[30, 150], [214, 146]], '#b5281c', 4); text('4. contare i colleghi', 34, 184, P, '#1d3c6a'); text('erano 41', 230, 226, `30px ${HAND}`, '#b5281c'); text('siamo 4', 236, 262, `30px ${HAND}`, '#b5281c'); });
  cell('calendario', (w, h) => { // calendario dell'avvento: la casella 24 è forzata dall'interno
    night(w, h, '#0f2a24', '#1d4a3a'); for (let k = 0; k < 160; k++) dot(R(0, w), R(0, h), R(0.8, 2.4), 'rgba(235,245,250,.7)'); text('24 GIORNI', w / 2, 28, `800 34px ${SANS}`, '#e8d9a8', 'center');
    const order = [7, 19, 2, 14, 11, 5, 22, 9, 16, 1, 12, 20, 4, 17, 8, 23, 13, 3, 21, 10, 6, 18, 15, 24];
    for (const [i, n] of order.entries()) { const x = 16 + (i % 4) * 90, y = 56 + Math.floor(i / 4) * 75, open = n < 24; fill(['#8c2f26', '#c7a24a', '#2f6d45', '#d8d2c0'][i % 4]!, x, y, 82, 67); fill('#120d0a', x + 7, y + 7, 68, 53); if (open) { const v = g.createLinearGradient(x, y, x + 34, y); v.addColorStop(0, 'rgba(230,216,180,.95)'); v.addColorStop(1, 'rgba(120,100,70,.9)'); g.fillStyle = v; g.beginPath(); g.moveTo(x + 7, y + 7); g.lineTo(x + 30, y + 14); g.lineTo(x + 30, y + 66); g.lineTo(x + 7, y + 60); g.fill(); text(String(n), x + 18, y + 36, `800 17px ${SANS}`, '#5a2018', 'center'); } else { for (let k = 0; k < 9; k++) line([[x + 41, y + 33], [x + 41 + R(-54, 54), y + 33 + R(-44, 44)]], '#d9e8f0', R(1.5, 4)); dot(x + 41, y + 33, 17, '#050304'); } }
  });
  for (const [id, n] of [['foglio1', 0], ['foglio2', 1], ['foglio3', 2]] as const) cell(id, (w, h) => { paper(w, h); fill('#3b4b58', 12, 14, w * 0.5, 7); if (n === 1) { for (let k = 0; k < 7; k++) fill(k === 6 ? '#b5281c' : '#4a7a9a', 16 + k * 14, 92 - (7 - k) * 8, 10, (7 - k) * 8 + 4); lines(12, 108, w - 24, 6, 9, 'rgba(50,60,70,.6)'); } else lines(12, 34, w - 24, 14, 9, 'rgba(50,60,70,.6)'); if (n === 2) text('NO', w / 2, h * 0.6, `900 66px ${HAND}`, 'rgba(181,40,28,.85)', 'center', -0.3); });
  for (const [id, n] of [['lettera1', 0], ['lettera2', 1], ['lettera3', 2]] as const) cell(id, (w, h) => { // letterine: a chi arriva, quest'anno?
    paper(w, h, ['#f0e6cf', '#dfe9ec', '#f0dcd2'][n]!); const P = `13px ${HAND}`, words = [['Caro Babbo Natale,', 'quest\'anno vorrei', 'la luce accesa', 'tutta la notte.'], ['Caro Babbo Natale,', 'c\'è qualcuno che', 'canta in giardino.', 'Non sei tu, vero?'], ['Caro Babbo Natale,', 'non venire.', 'Ti seguono.', '']][n]!;
    words.forEach((t, k) => text(t, 9, 20 + k * 21, P, ['#2b4a8a', '#2f6d45', '#8a2a22'][n]!)); if (n === 0) { fir(w * 0.3, h - 14, 62, '#2f6d45'); dot(w * 0.72, h * 0.72, 17, '#ffd050'); } else if (n === 1) { fill('#a2543a', 20, h - 58, 46, 42); fill('#ffd050', 32, h - 46, 14, 14); for (let k = 0; k < 4; k++) { line([[84 + k * 15, h - 16], [84 + k * 15, h - 42]], '#1a2630', 5); dot(84 + k * 15, h - 48, 6, '#1a2630'); dot(84 + k * 15, h - 34, 2.4, '#ff4030'); } } else for (let k = 0; k < 14; k++) line([[R(20, w - 20), h - R(16, 80)], [R(20, w - 20), h - R(16, 80)]], 'rgba(30,30,40,.8)', R(2, 5));
  });
  cell('zero', (w, h) => { fill('#1f5a3c', 0, 0, w, h); fill('#e9eee8', 8, 8, w - 16, h - 16); text('GIORNI SENZA', w / 2, 30, `800 21px ${SANS}`, '#1f5a3c', 'center'); text('INCIDENTI', w / 2, h - 28, `800 24px ${SANS}`, '#1f5a3c', 'center'); fill('#14181c', w * 0.3, 48, w * 0.4, 88); text('0', w / 2, 94, `900 82px ${SANS}`, '#e8402c', 'center'); });
  cell('pericolo', (w, h) => { g.fillStyle = '#14120c'; g.beginPath(); g.moveTo(w / 2, 6); g.lineTo(w - 5, h - 10); g.lineTo(5, h - 10); g.fill(); g.fillStyle = '#e8b92c'; g.beginPath(); g.moveTo(w / 2, 24); g.lineTo(w - 20, h - 19); g.lineTo(20, h - 19); g.fill(); g.fillStyle = '#14120c'; g.beginPath(); for (const [i, [x, y]] of [[0.53, 0.3], [0.37, 0.62], [0.49, 0.62], [0.43, 0.84], [0.64, 0.53], [0.52, 0.53], [0.6, 0.3]].entries()) (i ? g.lineTo(w * x!, h * y!) : g.moveTo(w * x!, h * y!)); g.fill(); });
  cell('orologio', (w) => { dot(w / 2, w / 2, w / 2 - 1, '#23282c'); dot(w / 2, w / 2, w / 2 - 7, '#e6e4da'); for (let k = 0; k < 12; k++) { const a = (k / 12) * T; line([[w / 2 + Math.cos(a) * 38, w / 2 + Math.sin(a) * 38], [w / 2 + Math.cos(a) * 44, w / 2 + Math.sin(a) * 44]], '#20262a', 4); } const at = (a: number, l: number, k: number, c: string) => line([[w / 2, w / 2], [w / 2 + Math.sin(a) * l, w / 2 - Math.cos(a) * l]], c, k); at(-0.03, 25, 6, '#20262a'); at(-0.31, 37, 4, '#20262a'); at(2.2, 38, 2, '#b5281c'); });
  cell('uscita', (w, h) => { fill('#0d7a4a', 0, 0, w, h); fill('#e8f6ee', 4, 4, w - 8, h - 8); fill('#0d7a4a', 7, 7, w - 14, h - 14); text('USCITA', w * 0.57, h / 2 + 1, `800 34px ${SANS}`, '#f0fff6', 'center'); line([[34, 36], [16, 36]], '#f0fff6', 7); line([[24, 24], [13, 36], [24, 48]], '#f0fff6', 7); });
  cell('insegna', (w, h) => { // l'insegna del titolo, segnata dal gelo
    g.font = `900 148px "Arial Black", ${SANS}`; const t = 'REGALO-GRIDO', k = (w - 30) / g.measureText(t).width; g.save(); g.scale(k, 1); g.textBaseline = 'middle'; g.fillStyle = '#7d1f18'; g.fillText(t, 15 / k + 4, h / 2 + 10); g.fillStyle = '#d8372a'; g.fillText(t, 15 / k, h / 2 + 5); g.restore(); g.globalCompositeOperation = 'source-atop'; for (let n = 0; n < 260; n++) dot(R(0, w), R(0, h * 0.42), R(2, 7), `rgba(236,244,248,${R(0.2, 0.9)})`); for (let n = 0; n < 40; n++) line([[R(0, w), R(0, h)], [R(0, w), R(0, h)]], 'rgba(40,12,8,.18)', R(1, 5));
  });
  const scrawl = (id: string, t: string, color: string, size: number) => cell(id, (w, h) => { g.font = `700 ${size}px ${HAND}`; const k = Math.min(1, (w - 24) / g.measureText(t).width); g.scale(k, 1); text(t, 12 / k, h * 0.42, `700 ${size}px ${HAND}`, color); for (let n = 0; n < 12; n++) { const x = R(20, w / k - 20); line([[x, h * 0.5], [x + R(-1, 1), h * R(0.66, 0.98)]], color, R(1.5, 3.5)); } });
  scrawl('fame', 'HANNO FAME DI LUCE', '#b5281c', 50); scrawl('coro', 'NON APRITE AL CORO', '#b5281c', 50); scrawl('spegni', 'SPEGNI', '#a52218', 96);
  cell('buonefeste', (w, h) => { g.fillStyle = '#8c2119'; g.beginPath(); g.moveTo(0, 8); for (let x = 0; x <= w; x += 16) g.lineTo(x, 8 + Math.sin(x * 0.03) * 3); for (let x = w; x >= 0; x -= 14) g.lineTo(x, h - 8 - (Math.round(x / 14) % 2) * 9); g.fill(); text('BUONE FESTE', w / 2, h / 2 - 2, `900 70px ${SANS}`, '#efe3c0', 'center'); g.globalCompositeOperation = 'source-atop'; for (let k = 0; k < 40; k++) line([[R(0, w), 0], [R(0, w), h]], 'rgba(40,10,6,.16)', R(2, 14)); });
  cell('catena', (w, h) => { for (let k = 0; k < 17; k++) { g.strokeStyle = ['#a2342c', '#2f6d45', '#d8cda8'][k % 3]!; g.lineWidth = 11; g.beginPath(); g.ellipse(20 + k * 37.5, h / 2 + (k % 2) * 6 - 3, 24, 33, 0, 0, T); g.stroke(); } });
  cell('calza', (w, h) => { g.beginPath(); g.moveTo(w * 0.3, h * 0.04); g.lineTo(w * 0.82, h * 0.04); g.lineTo(w * 0.8, h * 0.62); g.quadraticCurveTo(w * 0.8, h * 0.96, w * 0.42, h * 0.95); g.quadraticCurveTo(w * 0.05, h * 0.95, w * 0.07, h * 0.78); g.quadraticCurveTo(w * 0.1, h * 0.64, w * 0.3, h * 0.6); g.closePath(); g.fillStyle = '#b5b0a8'; g.fill(); g.save(); g.clip(); for (let y = 0; y < h; y += 4) fill('rgba(0,0,0,.09)', 0, y, w, 2); fill('#f0ebe0', 0, 0, w, h * 0.21); fill('#f0ebe0', 0, h * 0.72, w * 0.3, h * 0.3); for (let k = 0; k < 7; k++) fill('#f0ebe0', w * 0.34 + (k % 4) * 18, h * (0.34 + (k % 2) * 0.12), 9, 9); g.restore(); });
  cell('etichetta', (w, h) => { paper(w, h, '#e8dcc0', 0.5); text('Da: ?', 12, 24, `20px ${HAND}`, '#5a2018'); text('A: te', 12, 54, `20px ${HAND}`, '#5a2018'); });
  cell('elenco', (w, h) => { paper(w, h, '#e6e0cc'); text('Turni di guardia', 10, 18, `700 13px ${SANS}`, '#2b3a4a'); for (let k = 0; k < 8; k++) { fill('#7d8a94', 14, 36 + k * 16, R(40, 70), 4); if (k < 6) line([[10, 38 + k * 16], [90, 37 + k * 16]], '#b5281c', 2.5); } });
  cell('targhetta', (w, h) => { fill('#20262b', 0, 0, w, h); fill('#c9a24a', 5, 5, w - 10, h - 10); fill('#20262b', 8, 8, w - 16, h - 16); text('RIUNIONE IN CORSO', w / 2, h / 2, `700 26px ${SANS}`, '#c9a24a', 'center'); });
  cell('nota', (w, h) => { paper(w, h, '#efe08a', 0.7); text('torno subito  24/12', 14, h / 2, `27px ${HAND}`, '#2b3a4a'); });

  // ---- Fronti di oggetti ----
  cell('server', (w, h) => { fill('#0d1115', 0, 0, w, h); for (let k = 0; k < 16; k++) { const y = 5 + k * 23.6; fill('#1b2229', 7, y, w - 14, 21); fill('#0a0d10', 14, y + 4, 128, 13); for (let q = 0; q < 16; q++) fill('#232c34', 17 + q * 7.7, y + 5, 4, 11); for (let q = 0; q < 6; q++) dot(160 + q * 13, y + 11, 3.2, R() < 0.55 ? '#45ff9a' : R() < 0.5 ? '#ff4a34' : '#1b2a24'); } });
  cell('distributore', (w, h) => { fill('#c8372a', 0, 0, w, h); fill('#fff2d8', 14, 14, w - 28, 46); text('RISTORO', w / 2, 38, `900 32px ${SANS}`, '#a2241a', 'center'); fill('#dff2ff', 16, 72, 166, 366); for (let r = 0; r < 6; r++) { fill('#7d8a94', 16, 128 + r * 60, 166, 6); for (let k = 0; k < 5; k++) if (R() < 0.62) { const c = ['#a2342c', '#e2b04a', '#2f6d45', '#2f5d8a', '#e9e4d8'][I(0, 4)]!; fill(c, 23 + k * 32, 86 + r * 60, 23, 41); fill('rgba(255,255,255,.55)', 26 + k * 32, 92 + r * 60, 17, 7); } } fill('#1b2229', 194, 80, 48, 128); fill('#45ff9a', 200, 88, 36, 15); for (let k = 0; k < 12; k++) fill('#8b969f', 200 + (k % 3) * 13, 114 + Math.floor(k / 3) * 21, 10, 15); fill('#120d0a', 24, 452, 150, 42); });
  cell('armadietto', (w, h) => { fill('#8a969e', 0, 0, w, h); fill('#5b666e', 0, 0, 3, h); fill('#5b666e', w - 3, 0, 3, h); for (const y of [22, h - 50]) for (let k = 0; k < 5; k++) fill('#3a434a', 32, y + k * 7, w - 64, 3); fill('#2b3238', w - 27, h * 0.45, 10, 34); fill('#e8e2d2', 34, 78, 60, 24); for (let k = 0; k < 9; k++) line([[R(0, w), R(0, h)], [R(0, w), R(0, h)]], 'rgba(40,46,50,.25)', 2); });
  cell('faldoni', (w, h) => { let x = 0; while (x < w) { const d = I(18, 30), c = ['#2f6d45', '#27443a', '#8c2f26', '#2f4a6a', '#3a3f44', '#2f6d45'][I(0, 5)]!; fill(c, x, 0, d, h); fill('rgba(255,255,255,.12)', x + 1, 0, 3, h); fill('rgba(0,0,0,.45)', x + d - 2, 0, 2, h); fill('#e6e0cc', x + 4, 22, d - 9, 62); fill('#6b7278', x + 7, 32, 3, 40); dot(x + d / 2, h - 34, Math.min(8, d / 3), '#c3ccd2'); dot(x + d / 2, h - 34, Math.min(5, d / 5), '#0d1115'); x += d; } });
  cell('tastiera', (w, h) => { fill('#1a1f23', 0, 0, w, h); for (let r = 0; r < 5; r++) for (let k = 0; k < 15; k++) if (!(r === 4 && k > 3 && k < 10)) { fill('#333b42', 6 + k * 16.4, 6 + r * 17.4, 14, 14.5); fill('#424c54', 7 + k * 16.4, 6.5 + r * 17.4, 12, 9); } fill('#333b42', 6 + 4 * 16.4, 6 + 4 * 17.4, 97, 14.5); });
  cell('modulo', (w, h) => { fill('#0c1c3e', 0, 0, w, h); for (let r = 0; r < 8; r++) for (let k = 0; k < 6; k++) { const x = 6 + k * 41, y = 6 + r * 36.8; fill(`rgb(${18 + R(0, 7) | 0},${40 + R(0, 12) | 0},${84 + R(0, 18) | 0})`, x, y, 38, 34); fill('rgba(190,206,224,.45)', x + 12, y, 1.5, 34); fill('rgba(190,206,224,.45)', x + 25, y, 1.5, 34); } });
  for (const [id, wall, roof] of [['casetta', '#b9a184', '#ffd070'], ['casetta2', '#a4b0b8', '#ffb050']] as const) cell(id, (w, h) => { fill(wall, 0, 0, w, h); for (let y = 0; y < h; y += 9) fill('rgba(60,40,20,.16)', 0, y, w, 2); for (const [x, y] of [[20, 20], [76, 20], [76, 72]]) { fill('#4b3522', x! - 4, y! - 4, 40, 40); fill(roof, x!, y!, 32, 32); fill('#4b3522', x! + 14, y!, 3, 32); fill('#4b3522', x!, y! + 14, 32, 3); } fill('#5e2a1e', 20, 72, 32, 56); });
  cell('pacco', (w, h) => { fill('#8f2a22', 0, 0, w, h); for (let y = -1; y < 6; y++) for (let x = 0; x < 5; x++) { g.save(); g.translate(18 + x * 34 + (y % 2) * 17, 18 + y * 32); fir(0, 11, 24, '#e0cfa2'); g.restore(); } });
  cell('pacco2', (w, h) => { fill('#24553a', 0, 0, w, h); g.save(); g.rotate(Math.PI / 4); for (let k = -8; k < 12; k++) { fill('#d9cba4', k * 28, -w, 7, w * 3); fill('#8f2a22', k * 28 + 12, -w, 4, w * 3); } g.restore(); });
  cell('tenda', (w, h) => { for (let x = 0; x < w; x++) { const v = 0.5 + 0.35 * Math.sin(x * 0.19) + 0.15 * Math.sin(x * 0.47); fill(`rgb(${40 + v * 96 | 0},${7 + v * 15 | 0},${8 + v * 13 | 0})`, x, 0, 1, h); } });
  cell('ombra', (w) => { const v = g.createRadialGradient(w / 2, w / 2, 4, w / 2, w / 2, w / 2); v.addColorStop(0, 'rgba(0,0,0,.85)'); v.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = v; g.fillRect(0, 0, w, w); });
  cell('striscia', (w, h) => { for (let k = -4; k < 14; k++) { g.fillStyle = k % 2 ? '#14120c' : '#e0b02c'; g.beginPath(); g.moveTo(k * 24, h); g.lineTo(k * 24 + 24, h); g.lineTo(k * 24 + 24 + h * 0.5, 0); g.lineTo(k * 24 + h * 0.5, 0); g.fill(); } });
  cell('bersaglio', (w) => { for (const [r, k] of [[0.49, '#1a1f23'], [0.44, '#d9d2c0'], [0.34, '#8c2f26'], [0.24, '#d9d2c0'], [0.14, '#2f6d45'], [0.06, '#8c2f26']] as const) dot(w / 2, w / 2, w * r, k); });

  // ---- Macchie di sangue per pareti e vetri ----
  const bloodDrop = (x: number, y: number, r: number, a = 0.88) => {
    const v = g.createRadialGradient(x, y, r * 0.15, x, y, r);
    v.addColorStop(0, `rgba(74, 8, 10, ${a})`);
    v.addColorStop(0.65, `rgba(128, 14, 18, ${a * 0.92})`);
    v.addColorStop(1, 'rgba(92, 10, 12, 0)');
    g.fillStyle = v; g.beginPath(); g.arc(x, y, r, 0, T); g.fill();
  };
  cell('sangue1', (w, h) => {
    const cx = w * 0.5, cy = h * 0.44;
    for (let k = 0; k < 22; k++) { const a = R(0, T), d = R(0, 78); bloodDrop(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.85, R(24, 62), R(0.65, 0.95)); }
    for (let k = 0; k < 38; k++) {
      const a = R(0, T), len = R(65, 220), r = R(3, 14);
      const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len;
      line([[cx + Math.cos(a) * 28, cy + Math.sin(a) * 28], [ex, ey]], `rgba(${I(95, 142)}, ${I(8, 16)}, ${I(10, 18)}, ${R(0.45, 0.86)})`, r * 0.9);
      dot(ex, ey, r * 0.85, `rgba(98, 10, 14, ${R(0.7, 0.95)})`);
    }
    for (let k = 0; k < 14; k++) { const x = cx + R(-105, 105), y = cy + R(-10, 45), l = R(70, 230); line([[x, y], [x + R(-5, 5), Math.min(h - 8, y + l)]], `rgba(${I(78, 122)}, 8, 11, ${R(0.62, 0.9)})`, R(4, 12)); dot(x, Math.min(h - 8, y + l), R(5, 10), 'rgba(72, 6, 9, 0.92)'); }
    bloodDrop(cx, cy, 58, 0.92);
  });
  cell('sangue2', (w, h) => {
    for (let k = 0; k < 85; k++) {
      const t = R(), x = w * (0.08 + t * 0.84) + R(-48, 48), y = h * (0.76 - t * 0.56) + R(-65, 65);
      const r = R(3, 28) * (0.5 + 0.8 * Math.sin(t * Math.PI));
      bloodDrop(x, y, r, R(0.55, 0.94));
      if (R() < 0.45) line([[x, y], [x + R(12, 46), y - R(6, 28)]], `rgba(118, 12, 16, ${R(0.45, 0.82)})`, R(2, 7));
      if (R() < 0.25) line([[x, y], [x + R(-3, 3), Math.min(h - 6, y + R(30, 115))]], 'rgba(88, 9, 12, 0.78)', R(2.5, 6));
    }
  });
  cell('sangue_mani', (w, h) => {
    const bHand = (x: number, y: number, s: number, rot: number, smear: number) => {
      g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
      // Strisciata trascinata verso il basso
      for (const [fx, fw] of [[-32, 12], [-12, 14], [10, 14], [30, 11]]) {
        const lg = g.createLinearGradient(0, -10, 0, smear);
        lg.addColorStop(0, 'rgba(118, 12, 16, 0.86)'); lg.addColorStop(1, 'rgba(72, 6, 9, 0)');
        g.fillStyle = lg; g.fillRect(fx! - fw! / 2, -10, fw!, smear);
      }
      g.fillStyle = 'rgba(92, 9, 12, 0.92)';
      g.beginPath(); g.ellipse(0, 0, 36, 40, 0, 0, T); g.fill();
      for (const [q, l] of [[-0.58, 66], [-0.22, 82], [0.1, 84], [0.42, 70], [1.22, 52]]) {
        g.save(); g.rotate(q!); g.beginPath(); g.ellipse(0, -l! + 10, 10, 28, 0, 0, T); g.fill(); g.restore();
      }
      g.restore();
    };
    bHand(w * 0.31, h * 0.34, 1.35, -0.18, 175);
    bHand(w * 0.70, h * 0.50, 1.25, 0.24, 150);
    for (let k = 0; k < 24; k++) bloodDrop(R(50, w - 50), R(80, h - 40), R(4, 16), R(0.55, 0.88));
  });
  cell('sangue_colata', (w, h) => {
    // Bordo superiore sporco di sangue che cola in basso
    for (let k = 0; k < 28; k++) {
      const x = R(18, w - 18), startY = R(0, 48), l = R(90, h - 32), rw = R(6, 22);
      const lg = g.createLinearGradient(x, startY, x, startY + l);
      lg.addColorStop(0, 'rgba(66, 6, 9, 0.96)');
      lg.addColorStop(0.7, 'rgba(116, 12, 16, 0.88)');
      lg.addColorStop(1, 'rgba(84, 8, 12, 0.94)');
      line([[x, startY], [x + R(-4, 4), startY + l * 0.5], [x + R(-6, 6), startY + l]], lg as unknown as string, rw);
      dot(x + R(-6, 6), Math.min(h - 12, startY + l), rw * 0.68, 'rgba(72, 6, 9, 0.96)');
    }
    const topG = g.createLinearGradient(0, 0, 0, 96);
    topG.addColorStop(0, 'rgba(62, 5, 8, 0.96)'); topG.addColorStop(1, 'rgba(98, 10, 13, 0)');
    g.fillStyle = topG; g.fillRect(0, 0, w, 96);
  });

  // ---- Marchi inventati, da incollare sulle vetrate: lettere scure sulla pellicola chiara ----
  const BLACK = '"Segoe UI Black", "Arial Black", "Segoe UI", sans-serif', INK = '#15181a';
  /** Scritta a pezzi colorati, larga in tutto al massimo `max`. */
  const fit = (parts: [string, string][], x: number, y: number, size: number, font: string, max: number) => { g.font = `${size}px ${font}`; const k = Math.min(1, max / g.measureText(parts.map(([t]) => t).join('')).width); let at = 0; g.save(); g.translate(x, y); g.scale(k, 1); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; for (const [t, color] of parts) { g.fillStyle = color; g.fillText(t, at, 0); at += g.measureText(t).width; } g.restore(); };
  cell('logo_regalo', (w, h) => { // sei pacchetti visti dall'alto col nastro in croce, il nome, il motto scritto a mano
    ['#e8622a', '#2f9a72', '#f0b429', '#c02a4a', '#5d4a9e', '#2b7fc2'].forEach((k, i) => { g.save(); g.translate(27 + (i % 3) * 44, h * 0.27 + Math.floor(i / 3) * 44); g.rotate(i % 2 ? 0.08 : -0.08); g.beginPath(); g.roundRect(-18, -18, 36, 36, 9); g.clip(); fill(k, -18, -18, 36, 36); fill('rgba(255,255,255,.9)', -18, -5, 36, 5); fill('rgba(255,255,255,.9)', 1, -18, 5, 36); g.restore(); });
    fit([['REGALO', INK], ['-', '#e8622a'], ['GRIDO', INK]], 152, h * 0.565, 96, BLACK, w - 162); text('condividi la tua corrente', w * 0.56, h * 0.82, `600 40px "Segoe Script", ${HAND}`, INK, 'center', -0.02);
  });
  cell('logo_trigenera', (w, h) => { // calore, freddo e corrente: tre anelli allacciati a trifoglio, ognuno passa sopra il successivo
    const rings = [[62, 103, '#e4572e'], [112, 103, '#2d7fb8'], [87, 60, '#f0a41c']] as const, r = 36;
    const arc = (k: number, a: number, b: number) => { const [x, y, color] = rings[k]!; g.strokeStyle = color; g.beginPath(); g.arc(x, y, r, a, b); g.stroke(); };
    g.lineWidth = 13; g.lineCap = 'butt'; for (const k of [0, 1, 2]) arc(k, 0, T);
    for (const k of [0, 1, 2]) { const [x, y] = rings[k]!, [p, q] = rings[(k + 1) % 3]!, a = Math.atan2(q - y, p - x) + Math.acos(Math.hypot(p - x, q - y) / 2 / r); arc(k, a - 0.3, a + 0.3); }
    fit([['Tri', '#e4572e'], ['genera', INK]], 172, h * 0.66, 84, '"Arial Rounded MT Bold", "Segoe UI Black", sans-serif', w - 180);
  });
  cell('logo_beechair', (w, h) => { // una b che è anche una sedia vista di fianco, col cuscino color miele e le gambe
    const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, '#2bb3ad'); v.addColorStop(1, '#0f5670'); line([[50, 126], [38, 153]], INK, 9); line([[92, 126], [104, 153]], INK, 9); g.lineCap = 'round'; g.lineWidth = 24; g.strokeStyle = v;
    g.beginPath(); g.moveTo(32, 18); g.bezierCurveTo(20, 66, 22, 118, 68, 124); g.bezierCurveTo(122, 126, 128, 64, 84, 62); g.stroke(); g.lineWidth = 13; g.strokeStyle = '#f2ae1c'; g.beginPath(); g.moveTo(56, 92); g.quadraticCurveTo(84, 104, 93, 82); g.stroke();
    fit([['ee', INK], ['-', '#f2ae1c'], ['Chair', INK]], 134, h * 0.86, 118, BLACK, w - 142);
  });
  cell('logo_vismondo', (w, h) => { // un mappamondo aperto in alto: anello, due meridiani, la V e il nome lungo l'arco
    g.lineWidth = 5; g.strokeStyle = 'rgba(60,66,70,.55)'; for (const k of [0.42, 0.78]) { g.beginPath(); g.ellipse(w / 2, h / 2, (w / 2 - 12) * k, h / 2 - 12, 0, -T / 4 + 1.0, T * 0.75 - 1.0); g.stroke(); }
    g.lineWidth = 15; g.strokeStyle = '#cf4a1f'; g.beginPath(); g.ellipse(w / 2, h / 2, w / 2 - 12, h / 2 - 12, 0, -T / 4 + 0.75, T * 0.75 - 0.75); g.stroke();
    g.strokeStyle = '#ef8a1d'; g.lineJoin = 'miter'; g.lineWidth = 29; g.lineCap = 'butt'; g.beginPath(); g.moveTo(w * 0.25, h * 0.27); g.lineTo(w * 0.5, h * 0.8); g.lineTo(w * 0.75, h * 0.27); g.stroke();
    const name = 'VISMONDO'; for (let k = 0; k < name.length; k++) { const a = -T / 4 + (k - (name.length - 1) / 2) * 0.185; text(name[k]!, w / 2 + Math.cos(a) * (w / 2 - 16), h / 2 + Math.sin(a) * (h / 2 - 16), `26px ${BLACK}`, '#3c4246', 'center', a + T / 4); }
  });

  // ---- Piante d'ufficio ----
  /** Foglia: lunga `len` lungo `ang`, larga `wide`; `fat` sposta la pancia verso la punta. */
  const leaf = (x: number, y: number, ang: number, len: number, wide: number, color: string, vein: string, fat = 0.5) => {
    g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = color; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.12, -wide * 0.35, len * fat, -wide * 1.25, len * 0.97, -wide * 0.18); g.quadraticCurveTo(len * 1.02, 0, len * 0.97, wide * 0.18); g.bezierCurveTo(len * fat, wide * 1.25, len * 0.12, wide * 0.35, 0, 0); g.fill();
    g.globalAlpha = 0.55; line([[0, 0], [len * 0.94, 0]], vein, Math.max(1, wide * 0.1)); if (wide > 14) for (let k = 1; k < 6; k++) for (const s of [-1, 1]) line([[len * 0.15 * k, 0], [len * (0.15 * k + 0.13), s * wide * 0.5]], vein, 1.3); g.restore();
  };
  const green = (m: number, r = 44, gg = 72, b = 38) => `rgb(${Math.min(255, r * m) | 0},${Math.min(255, gg * m) | 0},${Math.min(255, b * m) | 0})`;
  cell('ficus', (w, h) => { // un rametto: il gambo entra da sinistra, foglie larghe e lucide
    line([[0, h * 0.5], [w * 0.4, h * 0.47], [w * 0.6, h * 0.43]], '#5a4630', 7);
    for (const [x, y, a, l, m] of [[0.12, 0.5, -1.25, 0.4, 0.7], [0.17, 0.5, 1.2, 0.42, 0.75], [0.29, 0.49, -0.9, 0.44, 0.9], [0.34, 0.48, 1.0, 0.45, 0.85], [0.46, 0.46, -0.6, 0.42, 1.15], [0.5, 0.46, 0.62, 0.41, 1.05], [0.56, 0.44, 0.02, 0.36, 1.35]] as const) leaf(w * x, h * y, a, w * l, w * l * 0.4, green(m), green(m * 1.9), 0.78);
  });
  cell('yucca', (w, h) => { // ciuffo di lame visto di fianco: nasce in basso al centro
    for (let k = 0; k < 34; k++) { const t = (k * 0.618) % 1, a = -T / 4 + (t - 0.5) * 3.5, dx = Math.cos(a), dy = Math.sin(a), l = Math.min(h * (0.6 + 0.36 * Math.cos((t - 0.5) * 2)), (w / 2 - 6) / Math.max(0.01, Math.abs(dx))) * R(0.8, 1), m = 0.6 + (k / 34) * 0.9, sag = Math.abs(dx) * l * 0.2; g.fillStyle = green(m, 52, 78, 44); const x = w / 2, y = h * 0.94, nx = -dy * 6.5, ny = dx * 6.5; g.beginPath(); g.moveTo(x - nx * 0.6, y - ny * 0.6); g.quadraticCurveTo(x + dx * l * 0.5 - nx * 1.3, y + dy * l * 0.55 - ny * 1.3, x + dx * l, y + dy * l + sag); g.quadraticCurveTo(x + dx * l * 0.5 + nx * 1.3, y + dy * l * 0.55 + ny * 1.3, x + nx * 0.6, y + ny * 0.6); g.fill(); }
  });
  cell('schefflera', (w, h) => { // ombrellini di foglioline in cima ai piccioli
    for (const [x, y, s, m] of [[0.24, 0.42, 0.75, 0.7], [0.76, 0.4, 0.8, 0.75], [0.5, 0.24, 0.85, 0.85], [0.34, 0.66, 0.85, 1], [0.7, 0.68, 0.85, 1.05], [0.52, 0.48, 1, 1.3]] as const) { line([[w * 0.5, h], [w * x, h * y]], '#4c5a34', 4); for (let k = 0; k < 8; k++) leaf(w * x, h * y, (k / 8) * T + s * 5, w * 0.19 * s * R(0.85, 1.05), w * 0.05 * s, green(m * R(0.85, 1.15), 50, 84, 42), green(m * 1.9), 0.62); }
  });
  cell('sansevieria', (w, h) => { // lame dritte, bordo chiaro, fasce scure
    for (let k = 0; k < 11; k++) { const x0 = w * (0.36 + (k % 6) * 0.055), x1 = w * (0.08 + ((k * 0.618) % 1) * 0.84), y1 = h * R(0.03, 0.4), b = R(9, 14), m = 0.65 + (k / 11) * 0.7; const blade = (q: number, color: string) => { g.fillStyle = color; g.beginPath(); g.moveTo(x0 - q, h); g.quadraticCurveTo((x0 + x1) / 2 - q * 1.5, h * 0.55, x1, y1); g.quadraticCurveTo((x0 + x1) / 2 + q * 1.5, h * 0.55, x0 + q, h); g.fill(); }; blade(b, green(m, 150, 156, 82)); g.save(); blade(b * 0.7, green(m, 46, 74, 46)); g.clip(); for (let y = y1; y < h; y += R(9, 17)) line([[0, y + R(-4, 4)], [w, y + R(-4, 4)]], green(m * 0.62, 40, 66, 42), R(2, 5)); g.restore(); }
  });
  cell('schema', (w, h) => { // lavagna bianca scritta in rosso
    fill('#eceeec', 0, 0, w, h); for (let k = 0; k < 9; k++) line([[R(0, w), R(0, h)], [R(0, w), R(0, h)]], 'rgba(200,60,50,.07)', R(8, 22));
    const RED = '#b8261e', BLU = '#24487e', f = (n: number) => `600 ${n}px ${HAND}`; text('Prodotto: cosa resta acceso?', 20, 30, f(26), RED); line([[20, 50], [w * 0.8, 47]], RED, 3);
    for (const [k, t] of ['inverter 2 → 6 kWh', 'accumulo: quasi vuoto', 'chi ha preso la scala?', 'NON firmare per Vigili'].entries()) { text(`${k + 1}. ${t}`, 24, 82 + k * 36, f(21), k === 3 ? BLU : RED, 'left', -0.01); if (k < 2) line([[330 + k * 10, 80 + k * 36], [340 + k * 10, 90 + k * 36], [360 + k * 10, 66 + k * 36]], BLU, 4); }
    g.strokeStyle = RED; g.lineWidth = 3; for (const [x, y, t] of [[40, 248, 'tetto'], [190, 248, 'rete'], [340, 248, 'noi']] as const) { g.strokeRect(x, y, 104, 52); text(t, x + 52, y + 27, f(22), RED, 'center'); } for (const x of [148, 298]) { line([[x, 274], [x + 36, 274]], RED, 3); line([[x + 26, 266], [x + 38, 274], [x + 26, 282]], RED, 3); } g.beginPath(); g.ellipse(392, 274, 74, 44, 0.05, 0, T); g.strokeStyle = BLU; g.stroke(); text('contare le teste!', 356, 334, f(20), BLU, 'center', -0.03);
  });

  return c.convertToBlob({ type: 'image/webp', quality: 0.86 }).then(async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 30000) s += String.fromCharCode(...u.subarray(i, i + 30000)); return btoa(s); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { CHROME, Page } = await import('./browser.ts');
  const page = await new Page().open(CHROME!, 1100, 1100), blank = join(tmpdir(), 'regalo-grido-disegni.html');
  writeFileSync(blank, '<meta charset="utf-8"><script>window.prova={}</script><body style="margin:0;background:#345"><img id="i" style="width:1100px">');
  await page.load(`file:///${blank.replaceAll('\\', '/')}`);
  const b64 = await page.js(`window.__name = (f) => f; (${draw.toString()})(${JSON.stringify(CELLS)}, ${SHEET}, ${SHEET_H})`);
  writeFileSync('assets/ritagli.webp', Buffer.from(b64, 'base64'));
  await page.js(`(async () => { const i = document.querySelector('#i'); i.src = 'data:image/webp;base64,${b64}'; await i.decode(); })()`);
  await page.shot('dist/ritagli.jpg');
  console.log('ritagli.webp', (b64.length * 0.75 / 1024).toFixed(0), 'KB', page.errors.join('\n'));
  await page.close();
}
