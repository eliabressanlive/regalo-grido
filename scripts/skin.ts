// Genera assets/skin.bin (6 modelli 3D con skinning GPU a 11 ossa) e assets/skin.webp (atlante 1536×1024).
// I riferimenti di proporzione e palette usano i modelli CC0 Quaternius (modular_men / modular_women) scaricati in %TEMP%\skin-dl.
// Uso: node scripts/skin.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Matrix4, Quaternion, SphereGeometry, Vector3,
} from 'three';
import { CHROME, Page } from './browser.ts';

const GLB_DIR = join(tmpdir(), 'skin-dl');
const GLB_BASE = 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/';
mkdirSync(GLB_DIR, { recursive: true });

// Verifica/scarica le basi CC0 Quaternius usate come riferimento di proporzione e scala
for (const rel of ['modular_men/Spacesuit.glb', 'modular_men/Suit.glb', 'modular_men/Casual.glb', 'modular_women/Punk.glb']) {
  const full = join(GLB_DIR, rel.split('/').pop()!);
  if (!existsSync(full) || readFileSync(full).length < 1000) {
    execFileSync('curl.exe', ['-sL', '--max-time', '30', '-o', full, GLB_BASE + rel], { stdio: 'inherit' });
  }
}

function measureHeight(file: string): number {
  const buf = readFileSync(join(GLB_DIR, file));
  const jlen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
  let minY = Infinity, maxY = -Infinity;
  for (const m of j.meshes ?? []) for (const p of m.primitives ?? []) {
    const a = j.accessors?.[p.attributes?.POSITION];
    if (a?.min && a?.max) { minY = Math.min(minY, a.min[1]); maxY = Math.max(maxY, a.max[1]); }
  }
  return Number.isFinite(maxY - minY) ? maxY - minY : 1.76;
}
console.log('Altezze riferimento CC0 Quaternius:', {
  Spacesuit: +measureHeight('Spacesuit.glb').toFixed(2),
  Suit: +measureHeight('Suit.glb').toFixed(2),
  Casual: +measureHeight('Casual.glb').toFixed(2),
  Punk: +measureHeight('Punk.glb').toFixed(2),
});

// Pivot canonici: DEVONO coincidere con PIVOTS_PLAYER in crates/sim/src/anim.rs
type P3 = [number, number, number];
type RGB = [number, number, number];
const PIVOTS: P3[] = [
  [0.0, 0.88, 0.0],   // 0: torso
  [0.0, 1.48, 0.0],   // 1: head
  [-0.23, 1.38, 0.0], // 2: upper arm L
  [-0.25, 1.09, 0.0], // 3: lower arm L
  [0.23, 1.38, 0.0],  // 4: upper arm R
  [0.25, 1.09, 0.0],  // 5: lower arm R
  [-0.10, 0.86, 0.0], // 6: thigh L
  [-0.10, 0.44, 0.0], // 7: shin L
  [0.10, 0.86, 0.0],  // 8: thigh R
  [0.10, 0.44, 0.0],  // 9: shin R
  [0.0, 1.48, 0.0],   // 10: head accessory (cap / fedora / visor / braids)
];

// Ordine skin: 0 sandro, 1 steve, 2 michael, 3 masterchief, 4 mario, 5 jinx
const SKIN_IDS = ['sandro', 'steve', 'michael', 'masterchief', 'mario', 'jinx'] as const;
const ATLAS_W = 768, ATLAS_H = 512; // griglia 3 × 2 di tile 256 × 256 (meno memoria esterna)

// Sub-regioni UV normalizzate dentro il tile 512×512 di ogni skin:
// [0..0.5, 0..0.5] = viso/testa (fronte -Z)
// [0.5..1, 0..0.5] = capelli/casco/accessorio/retro testa
// [0..0.5, 0.5..1] = torso fronte/retro
// [0.5..1, 0.5..1] = braccia/gambe/stivali
type Rect = [u0: number, v0: number, u1: number, v1: number];
const TILE_RECT = {
  face: [0.02, 0.02, 0.48, 0.48] as Rect,
  headTop: [0.52, 0.02, 0.98, 0.48] as Rect,
  torso: [0.02, 0.52, 0.48, 0.98] as Rect,
  limbs: [0.52, 0.52, 0.98, 0.98] as Rect,
};

function mapRect(tileIdx: number, r: Rect, lu: number, lv: number): [number, number] {
  const tx = tileIdx % 3, ty = Math.floor(tileIdx / 3);
  const u = (tx + r[0] + (r[2] - r[0]) * Math.max(0, Math.min(1, lu))) / 3;
  const v = (ty + r[1] + (r[3] - r[1]) * Math.max(0, Math.min(1, lv))) / 2;
  return [u, v];
}

const m4 = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new Matrix4()
    .makeTranslation(x, y, z)
    .multiply(new Matrix4().makeRotationY(ry))
    .multiply(new Matrix4().makeRotationX(rx))
    .multiply(new Matrix4().makeRotationZ(rz))
    .multiply(new Matrix4().makeScale(sx, sy, sz));

interface Vert {
  px: number; py: number; pz: number;
  nx: number; ny: number; nz: number;
  r: number; g: number; b: number; a: number;
  b0: number; b1: number; w0: number; flag: number;
  u: number; v: number;
}

class Sculpt {
  verts: Vert[] = [];
  idx: number[] = [];
  tile: number;
  constructor(tile: number) { this.tile = tile; }

  /** Aggiunge geometria. `flag`: 0 normale, 1 tintabile con colore ruolo (Sandro), 2 metallico/lucido (visiera/guanto/fibbie). */
  add(raw: BufferGeometry, b0: number, rgb: RGB, xform: Matrix4, rect?: Rect, flag = 0, ao = 1, b1 = b0, w0 = 255): void {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    g.applyMatrix4(xform);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const start = this.verts.length;
    for (let i = 0; i < pos.count; i++) {
      let u = 0, v = 0;
      if (rect && uv) {
        [u, v] = mapRect(this.tile, rect, uv.getX(i), 1 - uv.getY(i));
      } else {
        // fallback pixel neutro dentro tile (usa colore vertice `rgb`)
        [u, v] = [0, 0];
      }
      this.verts.push({
        px: pos.getX(i), py: pos.getY(i), pz: pos.getZ(i),
        nx: nor.getX(i), ny: nor.getY(i), nz: nor.getZ(i),
        r: rgb[0], g: rgb[1], b: rgb[2], a: ao,
        b0, b1, w0, flag: rect ? (flag | 4) : flag, // bit 4 = campiona `tSkin`
        u, v,
      });
    }
    for (let i = 0; i < pos.count; i++) this.idx.push(start + i);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, b0: number, rgb: RGB, rect?: Rect, flag = 0, rx = 0, ry = 0, rz = 0, ao = 1): void {
    this.add(new BoxGeometry(w, h, d), b0, rgb, m4(x, y, z, rx, ry, rz), rect, flag, ao);
  }

  /** Blocco con UV solo sul lato frontale (-Z) per volti/pettorine super nitidi. */
  faceBox(w: number, h: number, d: number, x: number, y: number, z: number, b0: number, rgb: RGB, faceRect: Rect, otherRect?: Rect, flag = 0): void {
    const g = new BoxGeometry(w, h, d).toNonIndexed();
    g.applyMatrix4(m4(x, y, z));
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv');
    const start = this.verts.length;
    for (let i = 0; i < pos.count; i++) {
      const nz = nor.getZ(i);
      const isFront = nz < -0.5;
      const r = isFront ? faceRect : otherRect;
      const [u, v] = r ? mapRect(this.tile, r, isFront ? 1 - uv.getX(i) : uv.getX(i), 1 - uv.getY(i)) : [0, 0];
      this.verts.push({
        px: pos.getX(i), py: pos.getY(i), pz: pos.getZ(i),
        nx: nor.getX(i), ny: nor.getY(i), nz: nor.getZ(i),
        r: rgb[0], g: rgb[1], b: rgb[2], a: 1,
        b0, b1: b0, w0: 255, flag: r ? (flag | 4) : flag, u, v,
      });
    }
    for (let i = 0; i < pos.count; i++) this.idx.push(start + i);
  }

  limb(a: P3, b: P3, rTop: number, rBot: number, segs: number, bone: number, rgb: RGB, flag = 0, rect?: Rect, sz = 1.0): void {
    const va = new Vector3(...a), vb = new Vector3(...b);
    const len = va.distanceTo(vb);
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    const dir = vb.clone().sub(va).normalize();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), dir);
    this.add(new CylinderGeometry(rTop, rBot, len, segs, 1, false), bone, rgb, new Matrix4().compose(mid, q, new Vector3(1, 1, sz)), rect, flag);
  }

  ball(p: P3, rx: number, ry: number, rz: number, bone: number, rgb: RGB, wSeg = 8, hSeg = 6, flag = 0, rect?: Rect): void {
    this.add(new SphereGeometry(1, wSeg, hSeg), bone, rgb, m4(p[0], p[1], p[2], 0, 0, 0, rx, ry, rz), rect, flag);
  }
}

function buildSandro(): Sculpt {
  const s = new Sculpt(0);
  const skin: RGB = [0.87, 0.69, 0.56], hair: RGB = [0.22, 0.16, 0.12], jeans: RGB = [0.16, 0.22, 0.30], boot: RGB = [0.12, 0.11, 0.10], white: RGB = [0.92, 0.92, 0.92], dark: RGB = [0.15, 0.2, 0.24];
  // Torso (flag 1 = maglione tintabile per ruolo)
  s.faceBox(0.38, 0.50, 0.23, 0, 1.18, 0, 0, [0.85, 0.85, 0.85], TILE_RECT.torso, undefined, 1);
  s.box(0.36, 0.10, 0.22, 0, 0.90, 0, 0, jeans);
  s.box(0.39, 0.04, 0.24, 0, 0.95, 0, 0, dark); // cintura
  // Testa + barba + capelli
  s.faceBox(0.21, 0.24, 0.21, 0, 1.60, 0, 1, skin, TILE_RECT.face);
  s.box(0.23, 0.08, 0.23, 0, 1.71, 0.01, 10, hair);
  s.box(0.22, 0.16, 0.07, 0, 1.62, 0.10, 10, hair);
  s.box(0.05, 0.04, 0.04, 0, 1.59, -0.11, 1, [0.83, 0.63, 0.50]); // naso
  s.box(0.11, 0.06, 0.02, 0.09, 1.24, -0.12, 0, white); // badge aziendale
  // Braccia (manica tintabile flag 1)
  for (const [side, ub, lb] of [[-1, 2, 3], [1, 4, 5]] as const) {
    s.limb([side * 0.23, 1.38, 0], [side * 0.25, 1.09, 0], 0.072, 0.062, 6, ub, [0.85, 0.85, 0.85], 1);
    s.limb([side * 0.25, 1.09, 0], [side * 0.26, 0.86, 0], 0.060, 0.048, 6, lb, [0.85, 0.85, 0.85], 1);
    s.ball([side * 0.26, 0.82, 0], 0.048, 0.055, 0.045, lb, skin, 6, 4);
  }
  // Gambe + scarponi
  for (const [side, tb, sb] of [[-1, 6, 7], [1, 8, 9]] as const) {
    s.limb([side * 0.10, 0.86, 0], [side * 0.10, 0.44, 0], 0.088, 0.072, 6, tb, jeans);
    s.limb([side * 0.10, 0.44, 0], [side * 0.10, 0.10, 0], 0.070, 0.058, 6, sb, jeans);
    s.box(0.13, 0.10, 0.24, side * 0.10, 0.05, -0.05, sb, boot);
  }
  return s;
}

function buildSteve(): Sculpt {
  // Iconico Minecraft Steve: proporzioni rigorosamente cubiche e nitide!
  const s = new Sculpt(1);
  const skin: RGB = [0.76, 0.56, 0.42], hair: RGB = [0.24, 0.15, 0.08], cyan: RGB = [0.06, 0.68, 0.72], pants: RGB = [0.22, 0.24, 0.68], shoe: RGB = [0.36, 0.36, 0.38];
  // Torso cubico + UV petto
  s.faceBox(0.42, 0.58, 0.22, 0, 1.15, 0, 0, cyan, TILE_RECT.torso);
  // Testa cubica 0.38m con faccia pixel-art HD
  s.faceBox(0.36, 0.36, 0.36, 0, 1.66, 0, 1, skin, TILE_RECT.face);
  s.box(0.37, 0.11, 0.37, 0, 1.80, 0.005, 10, hair);
  s.box(0.37, 0.24, 0.12, 0, 1.66, 0.13, 10, hair);
  // Braccia cubiche (manica turchese corta + avambraccio pelle)
  for (const [side, ub, lb] of [[-1, 2, 3], [1, 4, 5]] as const) {
    s.box(0.18, 0.28, 0.18, side * 0.30, 1.30, 0, ub, cyan);
    s.box(0.175, 0.30, 0.175, side * 0.30, 1.01, 0, lb, skin);
  }
  // Gambe cubiche (jeans blu + scarpe grigie)
  for (const [side, tb, sb] of [[-1, 6, 7], [1, 8, 9]] as const) {
    s.box(0.195, 0.42, 0.20, side * 0.105, 0.65, 0, tb, pants);
    s.box(0.19, 0.34, 0.195, side * 0.105, 0.27, 0, sb, pants);
    s.box(0.195, 0.10, 0.21, side * 0.105, 0.05, -0.005, sb, shoe);
  }
  return s;
}

function buildMichael(): Sculpt {
  // Michael Jackson: fedora bianco/nero, giacca Thriller/Billie Jean rossa-nera con bordi oro, guanto bianco singolo (mano dx), calzini bianchi e mocassini neri!
  const s = new Sculpt(2);
  const skin: RGB = [0.76, 0.56, 0.44], red: RGB = [0.78, 0.09, 0.13], black: RGB = [0.06, 0.06, 0.08], white: RGB = [0.95, 0.96, 0.98], gold: RGB = [0.92, 0.74, 0.25];
  // Torso slim + giacca ikon con fascia V
  s.faceBox(0.35, 0.50, 0.20, 0, 1.18, 0, 0, red, TILE_RECT.torso);
  s.box(0.36, 0.10, 0.21, 0, 0.90, 0, 0, black); // vita / cintura
  s.box(0.12, 0.05, 0.03, 0, 0.94, -0.11, 0, gold, undefined, 2); // fibbia oro
  // Testa + occhiali scuri + riccioli neri
  s.faceBox(0.195, 0.23, 0.20, 0, 1.60, 0, 1, skin, TILE_RECT.face);
  s.box(0.21, 0.18, 0.10, 0, 1.60, 0.08, 10, black); // capelli lunghi dietro
  // Fedora iconico inclinato
  s.add(new CylinderGeometry(0.20, 0.21, 0.022, 10), 10, black, m4(0, 1.72, -0.01, -0.12, 0, 0.08));
  s.add(new CylinderGeometry(0.11, 0.125, 0.10, 10), 10, black, m4(0, 1.77, -0.01, -0.12, 0, 0.08));
  s.add(new CylinderGeometry(0.122, 0.126, 0.022, 10), 10, white, m4(0, 1.735, -0.01, -0.12, 0, 0.08)); // nastro bianco
  // Braccia (giacca rossa + guanto bianco scintillante SOLO sulla destra!)
  for (const [side, ub, lb] of [[-1, 2, 3], [1, 4, 5]] as const) {
    s.limb([side * 0.21, 1.38, 0], [side * 0.23, 1.09, 0], 0.062, 0.052, 6, ub, red);
    s.limb([side * 0.23, 1.09, 0], [side * 0.24, 0.86, 0], 0.050, 0.042, 6, lb, black);
    s.ball([side * 0.24, 0.81, 0], 0.046, 0.055, 0.044, lb, side === 1 ? white : skin, 6, 4, side === 1 ? 2 : 0);
  }
  // Gambe: pantaloni neri corti, calzini BIANCHI brillanti e mocassini neri!
  for (const [side, tb, sb] of [[-1, 6, 7], [1, 8, 9]] as const) {
    s.limb([side * 0.09, 0.86, 0], [side * 0.09, 0.44, 0], 0.075, 0.062, 6, tb, black);
    s.limb([side * 0.09, 0.44, 0], [side * 0.09, 0.19, 0], 0.060, 0.048, 6, sb, black);
    s.limb([side * 0.09, 0.19, 0], [side * 0.09, 0.08, 0], 0.048, 0.045, 6, sb, white); // calzino bianco
    s.box(0.11, 0.08, 0.23, side * 0.09, 0.04, -0.05, sb, black, undefined, 2); // mocassino lucido
  }
  return s;
}

function buildMasterChief(): Sculpt {
  // Master Chief (Spartan-117): corazza Mjolnir verde oliva segmentata, spallacci larghi, casco angoloso, visiera dorata riflettente!
  const s = new Sculpt(3);
  const olive: RGB = [0.27, 0.34, 0.20], dark: RGB = [0.10, 0.11, 0.10], gold: RGB = [0.95, 0.72, 0.16], lightOlive: RGB = [0.34, 0.42, 0.26];
  // Torso blindato massiccio + pettorina con "117"
  s.faceBox(0.45, 0.42, 0.29, 0, 1.24, 0, 0, olive, TILE_RECT.torso, undefined, 2);
  s.box(0.32, 0.16, 0.22, 0, 0.96, 0, 0, dark); // addome flessibile
  s.box(0.38, 0.11, 0.26, 0, 0.87, 0, 0, olive); // bacino corazzato
  s.box(0.34, 0.30, 0.12, 0, 1.27, 0.17, 0, lightOlive, undefined, 2); // zaino / reattore dorsale
  // Casco Mjolnir Mark VI angoloso + visiera dorata lucida
  s.box(0.24, 0.25, 0.26, 0, 1.62, 0.01, 1, olive, undefined, 2);
  s.box(0.20, 0.08, 0.06, 0, 1.74, -0.02, 10, lightOlive, undefined, 2); // visiera superiore/aletta
  s.box(0.19, 0.11, 0.05, 0, 1.63, -0.118, 10, gold, undefined, 2); // visiera ORO riflettente!
  s.box(0.14, 0.07, 0.05, 0, 1.53, -0.12, 1, dark); // respiratore mento
  s.box(0.26, 0.07, 0.18, 0, 1.56, 0.0, 1, dark);
  // Braccia + spallacci massicci
  for (const [side, ub, lb] of [[-1, 2, 3], [1, 4, 5]] as const) {
    s.box(0.16, 0.15, 0.19, side * 0.28, 1.38, 0, ub, lightOlive, undefined, 2); // spallaccio Spartan
    s.limb([side * 0.26, 1.35, 0], [side * 0.28, 1.09, 0], 0.074, 0.064, 6, ub, dark);
    s.limb([side * 0.28, 1.09, 0], [side * 0.29, 0.86, 0], 0.072, 0.060, 6, lb, olive, 2); // bracciale corazzato
    s.box(0.09, 0.09, 0.10, side * 0.29, 0.82, 0, lb, dark);
  }
  // Gambe corazzate + ginocchiere + stivali pesanti
  for (const [side, tb, sb] of [[-1, 6, 7], [1, 8, 9]] as const) {
    s.limb([side * 0.12, 0.86, 0], [side * 0.12, 0.44, 0], 0.102, 0.088, 6, tb, olive, 2);
    s.box(0.12, 0.11, 0.08, side * 0.12, 0.44, -0.07, sb, lightOlive, undefined, 2); // ginocchiera
    s.limb([side * 0.12, 0.44, 0], [side * 0.12, 0.11, 0], 0.090, 0.078, 6, sb, olive, 2);
    s.box(0.16, 0.12, 0.28, side * 0.12, 0.06, -0.06, sb, dark);
    s.box(0.14, 0.07, 0.20, side * 0.12, 0.09, -0.05, sb, olive, undefined, 2);
  }
  return s;
}

function buildMario(): Sculpt {
  // Super Mario: proporzioni tarchiato-eroiche, cappello rosso con logo M, baffone marrone, nasone, salopette blu con bottoni gialli, guanti bianchi!
  const s = new Sculpt(4);
  const red: RGB = [0.88, 0.12, 0.10], blue: RGB = [0.09, 0.26, 0.78], skin: RGB = [0.92, 0.72, 0.56], brown: RGB = [0.28, 0.14, 0.06], yellow: RGB = [0.98, 0.84, 0.14], white: RGB = [0.96, 0.96, 0.98];
  // Torso leggermente più rotondo + salopette blu con bottoni gialli (UV sul petto)
  s.faceBox(0.42, 0.48, 0.29, 0, 1.12, 0, 0, blue, TILE_RECT.torso);
  s.box(0.43, 0.16, 0.27, 0, 1.32, 0, 0, red); // spalle maglia rossa
  s.ball([0, 1.07, -0.04], 0.21, 0.18, 0.17, 0, blue, 8, 5); // pancetta iconica
  s.ball([-0.10, 1.24, -0.145], 0.032, 0.032, 0.02, 0, yellow, 6, 4); // bottone sx
  s.ball([0.10, 1.24, -0.145], 0.032, 0.032, 0.02, 0, yellow, 6, 4); // bottone dx
  // Testa espressiva + nasone + baffone + basette
  s.faceBox(0.25, 0.25, 0.25, 0, 1.56, 0, 1, skin, TILE_RECT.face);
  s.ball([0, 1.54, -0.155], 0.048, 0.040, 0.052, 1, skin, 6, 5); // naso rotondo!
  s.box(0.16, 0.048, 0.05, 0, 1.495, -0.135, 1, brown); // baffone 3D
  s.box(0.26, 0.15, 0.09, 0, 1.56, 0.10, 10, brown); // capelli dietro
  // Cappello rosso con visiera e disco "M" frontale
  s.ball([0, 1.69, 0.01], 0.155, 0.115, 0.165, 10, red, 8, 5);
  s.box(0.24, 0.026, 0.16, 0, 1.655, -0.145, 10, red, undefined, 0, 0.1); // visiera
  s.faceBox(0.10, 0.10, 0.02, 0, 1.71, -0.138, 10, white, TILE_RECT.headTop); // emblema M
  // Braccia (maglia rossa + guanti BIANCHI grandi!)
  for (const [side, ub, lb] of [[-1, 2, 3], [1, 4, 5]] as const) {
    s.limb([side * 0.24, 1.32, 0], [side * 0.26, 1.07, 0], 0.078, 0.068, 6, ub, red);
    s.limb([side * 0.26, 1.07, 0], [side * 0.27, 0.87, 0], 0.066, 0.056, 6, lb, red);
    s.ball([side * 0.27, 0.82, 0], 0.066, 0.066, 0.062, lb, white, 7, 5); // guanto bianco
  }
  // Gambe corte salopette + stivali marroni
  for (const [side, tb, sb] of [[-1, 6, 7], [1, 8, 9]] as const) {
    s.limb([side * 0.11, 0.86, 0], [side * 0.11, 0.44, 0], 0.102, 0.088, 6, tb, blue);
    s.limb([side * 0.11, 0.44, 0], [side * 0.11, 0.11, 0], 0.085, 0.074, 6, sb, blue);
    s.box(0.15, 0.11, 0.26, side * 0.11, 0.055, -0.05, sb, brown);
  }
  return s;
}

function buildJinx(): Sculpt {
  // Jinx (Arcane): pelle chiara, occhi fucsia, top nero, pantaloni viola/righe fucsia, anfibi punk, TWIN BRAIDS lunghissime ciano con fibbie ottone!
  const s = new Sculpt(5);
  const skin: RGB = [0.91, 0.84, 0.82], cyan: RGB = [0.16, 0.68, 0.94], dark: RGB = [0.11, 0.09, 0.14], pink: RGB = [0.92, 0.22, 0.56], purple: RGB = [0.28, 0.14, 0.40], brass: RGB = [0.85, 0.68, 0.28];
  // Torso slim + top corto punk + vita scoperta + cintura ottone
  s.faceBox(0.28, 0.24, 0.17, 0, 1.28, 0, 0, dark, TILE_RECT.torso);
  s.box(0.24, 0.17, 0.15, 0, 1.09, 0, 0, skin); // addome scoperto
  s.box(0.30, 0.12, 0.18, 0, 0.94, 0, 0, purple);
  s.box(0.32, 0.045, 0.20, 0, 0.98, 0, 0, brass, undefined, 2); // cintura borchiata
  // Testa + frangia ciano + OCCHI FUCSIA sull'atlante
  s.faceBox(0.19, 0.22, 0.19, 0, 1.59, 0, 1, skin, TILE_RECT.face);
  s.box(0.215, 0.10, 0.215, 0, 1.68, 0.01, 10, cyan);
  s.box(0.16, 0.08, 0.05, -0.02, 1.65, -0.10, 10, cyan, undefined, 0, 0, 0, 0.15); // ciuffo ribelle
  // TWIN BRAIDS lunghissime ciano che scendono fino al ginocchio!
  for (const side of [-1, 1] as const) {
    s.limb([side * 0.12, 1.60, 0.09], [side * 0.17, 1.22, 0.17], 0.058, 0.048, 6, 10, cyan);
    s.limb([side * 0.17, 1.22, 0.17], [side * 0.19, 0.80, 0.20], 0.048, 0.036, 6, 10, cyan);
    s.limb([side * 0.19, 0.80, 0.20], [side * 0.20, 0.48, 0.22], 0.034, 0.018, 5, 10, cyan);
    s.box(0.085, 0.05, 0.085, side * 0.175, 1.15, 0.175, 10, brass, undefined, 2); // fibbia ottone
    s.box(0.072, 0.045, 0.072, side * 0.192, 0.72, 0.205, 10, pink); // laccio fucsia
  }
  // Braccia snelle + guanti punk senza dita + tatuaggio nuvole ciano
  for (const [side, ub, lb] of [[-1, 2, 3], [1, 4, 5]] as const) {
    s.limb([side * 0.19, 1.37, 0], [side * 0.21, 1.09, 0], 0.046, 0.038, 6, ub, skin, 0, side === -1 ? TILE_RECT.limbs : undefined);
    s.limb([side * 0.21, 1.09, 0], [side * 0.22, 0.86, 0], 0.037, 0.032, 6, lb, dark); // manicotto lungo punk
    s.ball([side * 0.22, 0.82, 0], 0.038, 0.045, 0.036, lb, skin, 6, 4);
    s.box(0.07, 0.035, 0.07, side * 0.22, 0.90, 0, lb, pink);
  }
  // Gambe asimmetriche viola/fucsia + anfibi alti
  for (const [side, tb, sb] of [[-1, 6, 7], [1, 8, 9]] as const) {
    const col: RGB = side === -1 ? purple : [0.35, 0.12, 0.34];
    s.limb([side * 0.085, 0.86, 0], [side * 0.085, 0.44, 0], 0.068, 0.056, 6, tb, col, 0, TILE_RECT.limbs);
    s.limb([side * 0.085, 0.44, 0], [side * 0.085, 0.14, 0], 0.055, 0.046, 6, sb, side === 1 ? pink : purple, 0, TILE_RECT.limbs);
    s.box(0.12, 0.16, 0.24, side * 0.085, 0.08, -0.05, sb, dark); // anfibio alto
    s.box(0.125, 0.035, 0.245, side * 0.085, 0.02, -0.05, sb, pink); // suola fucsia
  }
  return s;
}

const builders = [buildSandro, buildSteve, buildMichael, buildMasterChief, buildMario, buildJinx];
const models = builders.map((fn, i) => ({ name: SKIN_IDS[i]!, s: fn() }));

// ================= IMPACCHETTAMENTO assets/skin.bin =================
const POS_SCALE = 2.2;
const meta: { nome: string; v: number; t: number }[] = [];
const chunks: Buffer[] = [];
for (const m of models) {
  const vCount = m.s.verts.length, iCount = m.s.idx.length;
  const pos = new Int16Array(vCount * 4);
  const nor = new Int8Array(vCount * 4);
  const tint = new Uint8Array(vCount * 4);
  const skin = new Uint8Array(vCount * 4);
  const uv = new Int16Array(vCount * 2);
  const index = new Uint16Array(m.s.idx);
  for (let i = 0; i < vCount; i++) {
    const v = m.s.verts[i]!;
    const q = (val: number) => Math.max(-32767, Math.min(32767, Math.round((val / POS_SCALE) * 32767)));
    pos[i * 4] = q(v.px); pos[i * 4 + 1] = q(v.py); pos[i * 4 + 2] = q(v.pz); pos[i * 4 + 3] = 32767;
    const nq = (val: number) => Math.max(-127, Math.min(127, Math.round(val * 127)));
    nor[i * 4] = nq(v.nx); nor[i * 4 + 1] = nq(v.ny); nor[i * 4 + 2] = nq(v.nz); nor[i * 4 + 3] = 0;
    const cq = (val: number) => Math.max(0, Math.min(255, Math.round(val * 255)));
    tint[i * 4] = cq(v.r); tint[i * 4 + 1] = cq(v.g); tint[i * 4 + 2] = cq(v.b); tint[i * 4 + 3] = cq(v.a);
    skin[i * 4] = v.b0; skin[i * 4 + 1] = v.b1; skin[i * 4 + 2] = v.w0; skin[i * 4 + 3] = v.flag;
    uv[i * 2] = Math.max(0, Math.min(32767, Math.round(v.u * 32767)));
    uv[i * 2 + 1] = Math.max(0, Math.min(32767, Math.round(v.v * 32767)));
  }
  meta.push({ nome: m.name, v: vCount, t: iCount });
  for (const arr of [pos, nor, tint, skin, uv, index]) {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    chunks.push(b);
    const pad = (4 - (b.length % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
  }
  console.log(`skin ${m.name}: ${vCount} vertici, ${iCount / 3} triangoli`);
}
const head = Buffer.from(JSON.stringify({ modelli: meta, posScale: POS_SCALE, pivots: PIVOTS }));
const padH = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length + padH.length);
const outBin = Buffer.concat([size, head, padH, ...chunks]);
writeFileSync('assets/skin.bin', outBin);
console.log(`Scritto assets/skin.bin: ${(outBin.length / 1024).toFixed(1)} KB`);

// ================= ATLANTE assets/skin.webp (1536×1024) =================
function drawAtlas(W: number, H: number): Promise<string> {
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d')!;
  g.scale(W / 1536, H / 1024);
  const tile = (i: number, fn: (t: CanvasRenderingContext2D) => void) => {
    const ox = (i % 3) * 512, oy = Math.floor(i / 3) * 512;
    g.save(); g.beginPath(); g.rect(ox, oy, 512, 512); g.clip(); g.translate(ox, oy);
    fn(g as unknown as CanvasRenderingContext2D);
    g.restore();
  };
  const rect = (c2: CanvasRenderingContext2D, col: string, x: number, y: number, w: number, h: number) => { c2.fillStyle = col; c2.fillRect(x, y, w, h); };

  // 0: Sandro (Base Regalgrid)
  tile(0, (t) => {
    // Face
    rect(t, '#deb08e', 0, 0, 256, 256);
    rect(t, '#38291e', 0, 0, 256, 48); // hair line
    rect(t, '#2b2018', 54, 92, 42, 12); rect(t, '#2b2018', 160, 92, 42, 12); // brows
    rect(t, '#fff', 58, 110, 34, 20); rect(t, '#fff', 164, 110, 34, 20);
    rect(t, '#2a3c4a', 70, 112, 16, 16); rect(t, '#2a3c4a', 176, 112, 16, 16);
    rect(t, '#c99272', 114, 128, 28, 42); // nose shading
    rect(t, 'rgba(42,28,18,0.45)', 36, 182, 184, 74); // light stubble
    rect(t, '#7d3a30', 96, 198, 64, 10); // calm smirk
    // Torso: maglione natalizio tecnico a rombi (viene moltiplicato per il colore ruolo!)
    rect(t, '#b8b8b8', 0, 256, 256, 256);
    for (let y = 276; y < 500; y += 64) {
      rect(t, '#f2f2f2', 0, y, 256, 8);
      for (let x = 0; x < 256; x += 64) {
        t.fillStyle = '#e8e8e8'; t.beginPath(); t.moveTo(x + 32, y + 14); t.lineTo(x + 56, y + 34); t.lineTo(x + 32, y + 54); t.lineTo(x + 8, y + 34); t.fill();
      }
    }
    rect(t, '#fff', 150, 310, 62, 40); rect(t, '#1f6e8c', 156, 316, 50, 12); // badge
    // Limbs neutro
    rect(t, '#b8b8b8', 256, 256, 256, 256);
  });

  // 1: Steve (Minecraft pixel-art 8×8 nitidissimo!)
  tile(1, (t) => {
    const px = (x0: number, y0: number, grid: string[]) => {
      const s = 32;
      grid.forEach((row, r) => [...row].forEach((ch, c2) => {
        const map: Record<string, string> = {
          H: '#3c2614', h: '#4a2f1a', S: '#c2906b', s: '#b07e5b', N: '#9a684a',
          W: '#f4f4f4', E: '#4a43a8', M: '#6e3f28', B: '#4e2b17',
          C: '#0eb0bd', c: '#0b939e', D: '#087882',
        };
        rect(t, map[ch] ?? '#000', x0 + c2 * s, y0 + r * s, s + 0.5, s + 0.5);
      }));
    };
    // Face 8×8
    px(0, 0, [
      'HHHHHHHH',
      'HhhhhhhH',
      'HSSSSSSH',
      'SSSSSSSS',
      'SWESSEWS',
      'SSSNNSSS',
      'SSBBBBSS',
      'SSBMMBSS',
    ]);
    // Hair back
    rect(t, '#3c2614', 256, 0, 256, 256);
    // Torso cyan tunic with V-neck
    px(0, 256, [
      'CCSSSSCC',
      'CCCssCCC',
      'CCCCCCCC',
      'CcCCCCcC',
      'CCCCCCCC',
      'CCCCCCCC',
      'cCCccCCc',
      'CCCCCCCC',
    ]);
    rect(t, '#383dad', 256, 256, 256, 256);
  });

  // 2: Michael Jackson (Billie Jean / Thriller)
  tile(2, (t) => {
    // Face
    rect(t, '#c48f70', 0, 0, 256, 256);
    rect(t, '#120e0e', 0, 0, 256, 36);
    // Classic dark shades
    rect(t, '#0b0c10', 34, 86, 82, 38); rect(t, '#0b0c10', 140, 86, 82, 38); rect(t, '#d4aa3c', 114, 96, 28, 6);
    t.strokeStyle = 'rgba(255,255,255,0.45)'; t.lineWidth = 4; t.beginPath(); t.moveTo(46, 94); t.lineTo(74, 118); t.moveTo(152, 94); t.lineTo(180, 118); t.stroke();
    rect(t, '#a87458', 116, 128, 24, 34);
    rect(t, '#5e2422', 94, 194, 68, 12);
    // Torso: red Thriller leather jacket with iconic black V-stripe + gold trim
    rect(t, '#c81620', 0, 256, 256, 256);
    t.fillStyle = '#0f0f12';
    t.beginPath(); t.moveTo(20, 256); t.lineTo(128, 430); t.lineTo(236, 256); t.lineTo(192, 256); t.lineTo(128, 360); t.lineTo(64, 256); t.closePath(); t.fill();
    rect(t, '#e8bc40', 123, 256, 10, 256);
    rect(t, '#0f0f12', 0, 256, 24, 256); rect(t, '#0f0f12', 232, 256, 24, 256);
    rect(t, '#f0f0f4', 256, 256, 256, 256);
  });

  // 3: Master Chief (Spartan-117)
  tile(3, (t) => {
    rect(t, '#455733', 0, 0, 256, 256);
    rect(t, '#1a1e18', 24, 150, 208, 86);
    // Torso: Mjolnir chestplate + stencil "117"
    rect(t, '#465834', 0, 256, 256, 256);
    rect(t, '#20261d', 0, 444, 256, 68); // ab gap
    t.strokeStyle = '#60764a'; t.lineWidth = 8; t.strokeRect(24, 276, 208, 150);
    t.fillStyle = '#e6e8d4'; t.font = '900 48px "Arial Black", sans-serif'; t.textAlign = 'center'; t.fillText('117', 166, 344);
    rect(t, '#5a6e42', 36, 290, 74, 46);
    rect(t, '#2a3422', 256, 256, 256, 256);
  });

  // 4: Mario (M-cap + face + mustache + blue overalls)
  tile(4, (t) => {
    // Face
    rect(t, '#ebc098', 0, 0, 256, 256);
    rect(t, '#4a2610', 48, 66, 48, 16); rect(t, '#4a2610', 160, 66, 48, 16); // thick brows
    rect(t, '#fff', 56, 86, 40, 46); rect(t, '#fff', 160, 86, 40, 46);
    rect(t, '#1c6ce0', 68, 96, 22, 30); rect(t, '#1c6ce0', 166, 96, 22, 30);
    rect(t, '#0c0c10', 74, 102, 12, 18); rect(t, '#0c0c10', 172, 102, 12, 18);
    // Iconic mustache painted too
    t.fillStyle = '#3b1c0a';
    t.beginPath(); t.roundRect(42, 162, 172, 42, 20); t.fill();
    rect(t, '#9e3828', 102, 206, 52, 14);
    // Cap emblem "M" (headTop)
    rect(t, '#f7f7f9', 256, 0, 256, 256);
    t.fillStyle = '#e01b1b'; t.font = '900 180px "Arial Black", sans-serif'; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillText('M', 384, 134);
    // Torso: blue overalls over red shirt + straps + yellow buttons
    rect(t, '#1542c8', 0, 256, 256, 256);
    rect(t, '#e01f1f', 0, 256, 256, 62);
    rect(t, '#1542c8', 22, 256, 44, 96); rect(t, '#1542c8', 190, 256, 44, 96);
    t.fillStyle = '#ffd624';
    t.beginPath(); t.arc(44, 344, 18, 0, Math.PI * 2); t.arc(212, 344, 18, 0, Math.PI * 2); t.fill();
    rect(t, '#1134a6', 256, 256, 256, 256);
  });

  // 5: Jinx (Arcane: pink eyes, smirk, punk top, striped pants & cyan tattoo!)
  tile(5, (t) => {
    // Face
    rect(t, '#ebd8d4', 0, 0, 256, 256);
    rect(t, '#28b0f0', 0, 0, 256, 44); // cyan fringe
    t.fillStyle = '#0e0b14';
    t.beginPath(); t.ellipse(76, 114, 28, 22, 0.08, 0, Math.PI * 2); t.ellipse(180, 114, 28, 22, -0.08, 0, Math.PI * 2); t.fill();
    t.fillStyle = '#ff3690';
    t.beginPath(); t.arc(78, 116, 16, 0, Math.PI * 2); t.arc(178, 116, 16, 0, Math.PI * 2); t.fill();
    t.fillStyle = '#fff';
    t.beginPath(); t.arc(72, 110, 5, 0, Math.PI * 2); t.arc(172, 110, 5, 0, Math.PI * 2); t.fill();
    t.strokeStyle = '#9e265a'; t.lineWidth = 7; t.beginPath(); t.moveTo(92, 188); t.quadraticCurveTo(128, 214, 174, 182); t.stroke(); // manic smirk
    // Torso: dark punk crop top with X straps + pink accents
    rect(t, '#1b1622', 0, 256, 256, 256);
    t.strokeStyle = '#ff3690'; t.lineWidth = 14;
    t.beginPath(); t.moveTo(20, 266); t.lineTo(236, 490); t.moveTo(236, 266); t.lineTo(20, 490); t.stroke();
    rect(t, '#d9aa44', 112, 360, 32, 32);
    // Limbs: pink/purple stripes + cyan clouds
    rect(t, '#4a2468', 256, 256, 256, 256);
    for (let x = 256; x < 512; x += 38) rect(t, '#ff3690', x, 256, 16, 256);
  });

  return c.convertToBlob({ type: 'image/webp', quality: 0.9 }).then((b) => new Promise<string>((ok) => {
    const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(b);
  }));
}

const page = await new Page().open(CHROME!, 400, 300);
const blank = join(tmpdir(), 'skin-atlas.html');
writeFileSync(blank, '<script>window.prova={}</script>');
await page.load(`file:///${blank.replaceAll('\\', '/')}`);
const dataUrl = await page.js(`(${drawAtlas.toString()})(${ATLAS_W},${ATLAS_H})`);
await page.close();
const webp = Buffer.from(dataUrl.split(',')[1]!, 'base64');
writeFileSync('assets/skin.webp', webp);
console.log(`Scritto assets/skin.webp: ${(webp.length / 1024).toFixed(1)} KB`);
