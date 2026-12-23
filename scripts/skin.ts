// Genera assets/skin.bin (6 modelli 3D con anatomia scolpita e skinning GPU a 12 ossa corpo + osso 12 arma)
// e assets/skin.webp (atlante 1536×1024, 512×512 per skin).
// Uso: node scripts/skin.ts
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Matrix4, SphereGeometry,
} from 'three';
import { CHROME, Page } from './browser.ts';

// Pivot canonici: DEVONO coincidere con PIVOTS_PLAYER in crates/sim/src/anim.rs
type P3 = [number, number, number];
type RGB = [number, number, number];
const BONE = {
  pelvis: 0,
  chest: 1,
  head: 2,
  uArmL: 3,
  lArmL: 4,
  uArmR: 5,
  lArmR: 6,
  thighL: 7,
  shinL: 8,
  thighR: 9,
  shinR: 10,
  acc: 11,
} as const;

const PIVOTS: P3[] = [
  [0.0, 0.90, 0.0],   // 0: pelvis
  [0.0, 1.12, 0.0],   // 1: chest
  [0.0, 1.49, 0.0],   // 2: head
  [-0.21, 1.40, 0.0], // 3: upper arm L
  [-0.21, 1.12, 0.0], // 4: forearm L
  [0.21, 1.40, 0.0],  // 5: upper arm R
  [0.21, 1.12, 0.0],  // 6: forearm R
  [-0.10, 0.88, 0.0], // 7: thigh L
  [-0.10, 0.46, 0.0], // 8: shin L
  [0.10, 0.88, 0.0],  // 9: thigh R
  [0.10, 0.46, 0.0],  // 10: shin R
  [0.0, 1.49, 0.0],   // 11: head accessory
  [0.0, 0.0, 0.0],    // 12: weapon mount
];

// Flag materiale (corrispondono a SKIN_F in packages/client/scene.ts)
const F_ROLE = 1;
const F_SHINY = 2;
const F_TEX = 4;
const F_SKIN = 8;

const SKIN_IDS = ['sandro', 'steve', 'michael', 'masterchief', 'mario', 'jinx'] as const;
const ATLAS_W = 1536, ATLAS_H = 1024; // 3 × 2 tile da 512 × 512

// Sub-regioni UV normalizzate dentro il tile 512×512 di ogni skin:
type Rect = [u0: number, v0: number, u1: number, v1: number];
const TILE_RECT = {
  face: [0.015, 0.015, 0.485, 0.485] as Rect,
  headTop: [0.515, 0.015, 0.985, 0.485] as Rect,
  torso: [0.015, 0.515, 0.485, 0.985] as Rect,
  limbs: [0.515, 0.515, 0.985, 0.985] as Rect,
};

function mapRect(tileIdx: number, r: Rect, lu: number, lv: number): [number, number] {
  const tx = tileIdx % 3, ty = Math.floor(tileIdx / 3);
  const u = (tx + r[0] + (r[2] - r[0]) * Math.max(0, Math.min(1, lu))) / 3;
  const v = (ty + r[1] + (r[3] - r[1]) * Math.max(0, Math.min(1, lv))) / 2;
  return [u, v];
}

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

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

interface Ring {
  y: number;
  cx?: number;
  cz?: number;
  rx: number;
  rz: number;
  /** Modulazione radiale opzionale per anatomia (petto, spalle, polpaccio). `a=0` è fronte `-Z`, `+π/2` è `+X`. */
  shape?: (a: number) => [dx: number, dy: number, dz: number];
  ao?: number;
  rgb?: RGB;
  flag?: number;
  b0?: number;
  b1?: number;
  w0?: number;
}

type WeightTriple = [b0: number, b1: number, w0: number];

class Sculpt {
  verts: Vert[] = [];
  idx: number[] = [];
  tile: number;
  constructor(tile: number) { this.tile = tile; }

  /** Aggiunge una BufferGeometry generica con pesi ossei opzionali per vertice. */
  add(
    raw: BufferGeometry,
    b0: number,
    rgb: RGB,
    xform: Matrix4,
    rect?: Rect,
    flag = 0,
    ao = 1,
    b1 = b0,
    w0 = 255,
    weightFn?: (p: P3) => WeightTriple,
  ): void {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    g.applyMatrix4(xform);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const start = this.verts.length;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      let u = 0, v = 0;
      if (rect && uv) [u, v] = mapRect(this.tile, rect, uv.getX(i), 1 - uv.getY(i));
      const [wb0, wb1, ww0] = weightFn ? weightFn([px, py, pz]) : [b0, b1, w0];
      this.verts.push({
        px, py, pz,
        nx: nor.getX(i), ny: nor.getY(i), nz: nor.getZ(i),
        r: rgb[0], g: rgb[1], b: rgb[2], a: ao,
        b0: wb0, b1: wb1, w0: ww0, flag: rect ? (flag | F_TEX) : flag,
        u, v,
      });
    }
    for (let i = 0; i < pos.count; i++) this.idx.push(start + i);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, b0: number, rgb: RGB, rect?: Rect, flag = 0, rx = 0, ry = 0, rz = 0, ao = 1): void {
    this.add(new BoxGeometry(w, h, d), b0, rgb, m4(x, y, z, rx, ry, rz), rect, flag, ao);
  }

  /** Blocco con UV dritti sul lato frontale (-Z): +X (sinistra di chi guarda) -> u=0, -X -> u=1. */
  faceBox(w: number, h: number, d: number, x: number, y: number, z: number, b0: number, rgb: RGB, faceRect: Rect, otherRect?: Rect, flag = 0, ao = 1, rx = 0, ry = 0, rz = 0): void {
    const g = new BoxGeometry(w, h, d).toNonIndexed();
    g.applyMatrix4(m4(x, y, z, rx, ry, rz));
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv');
    const start = this.verts.length;
    for (let i = 0; i < pos.count; i++) {
      const nz = nor.getZ(i);
      const isFront = nz < -0.5;
      const r = isFront ? faceRect : otherRect;
      const [u, v] = r ? mapRect(this.tile, r, uv.getX(i), 1 - uv.getY(i)) : [0, 0];
      this.verts.push({
        px: pos.getX(i), py: pos.getY(i), pz: pos.getZ(i),
        nx: nor.getX(i), ny: nor.getY(i), nz: nor.getZ(i),
        r: rgb[0], g: rgb[1], b: rgb[2], a: ao,
        b0, b1: b0, w0: 255, flag: r ? (flag | F_TEX) : flag, u, v,
      });
    }
    for (let i = 0; i < pos.count; i++) this.idx.push(start + i);
  }

  ball(p: P3, rx: number, ry: number, rz: number, bone: number, rgb: RGB, wSeg = 12, hSeg = 8, flag = 0, rect?: Rect, ao = 1): void {
    this.add(new SphereGeometry(1, wSeg, hSeg), bone, rgb, m4(p[0], p[1], p[2], 0, 0, 0, rx, ry, rz), rect, flag, ao);
  }

  /**
   * Tubo anatomico multi-anello con normali morbide, pesatura doppia lungo le giunture e mappatura UV frontale opzionale.
   * Angolo `a = 0` è il fronte `-Z`, `+π/2` è `+X` (destra personaggio), `π` è `+Z` (schiena).
   */
  loft(
    rings: Ring[],
    segs: number,
    defaultRgb: RGB,
    opts: {
      defaultFlag?: number;
      weightFn: (p: P3, ringIdx: number) => WeightTriple;
      capBottom?: boolean;
      capTop?: boolean;
      frontTex?: { rect: Rect; yMin: number; yMax: number; arcCos?: number; flag?: number; onlyFront?: boolean };
      cylTex?: { rect: Rect; yMin: number; yMax: number; flag?: number };
    },
  ): void {
    const nR = rings.length;
    const pts: P3[][] = [];
    for (let r = 0; r < nR; r++) {
      const rg = rings[r]!;
      const cx = rg.cx ?? 0, cz = rg.cz ?? 0;
      const row: P3[] = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        let x = cx + Math.sin(a) * rg.rx;
        let y = rg.y;
        let z = cz - Math.cos(a) * rg.rz;
        if (rg.shape) {
          const [dx, dy, dz] = rg.shape(a);
          x += dx; y += dy; z += dz;
        }
        row.push([x, y, z]);
      }
      pts.push(row);
    }

    // Calcolo normali morbide per anello/segmento (con chiusura periodica s=0 / s=segs).
    const nors: P3[][] = [];
    for (let r = 0; r < nR; r++) {
      const row: P3[] = [];
      const rPrev = Math.max(0, r - 1), rNext = Math.min(nR - 1, r + 1);
      for (let s = 0; s <= segs; s++) {
        const sPrev = (s - 1 + segs) % segs;
        const sNext = (s + 1) % segs;
        const pL = pts[r]![sPrev]!, pR = pts[r]![sNext]!;
        const pD = pts[rPrev]![s]!, pU = pts[rNext]![s]!;
        const ta: P3 = [pR[0] - pL[0], pR[1] - pL[1], pR[2] - pL[2]];
        const ty: P3 = [pU[0] - pD[0], pU[1] - pD[1], pU[2] - pD[2]];
        // ty × ta punta verso l'esterno
        let nx = ty[1] * ta[2] - ty[2] * ta[1];
        let ny = ty[2] * ta[0] - ty[0] * ta[2];
        let nz = ty[0] * ta[1] - ty[1] * ta[0];
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        row.push([nx, ny, nz]);
      }
      nors.push(row);
    }

    const fTex = opts.frontTex;
    const cTex = opts.cylTex;
    const cache = new Map<string, number>();
    const emitVert = (r: number, s: number, flag: number, texMode: 'none' | 'front' | 'cyl'): number => {
      const key = `${r}:${s}:${flag}:${texMode}`;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const rg = rings[r]!;
      const p = pts[r]![s]!, n = nors[r]![s]!;
      const a = (s / segs) * Math.PI * 2;
      const rgb = rg.rgb ?? defaultRgb;
      const ao = rg.ao ?? 1;
      const [b0, b1, w0] = rg.b0 !== undefined ? [rg.b0, rg.b1 ?? rg.b0, rg.w0 ?? 255] : opts.weightFn(p, r);
      let u = 0, v = 0;
      if (texMode === 'front' && fTex) {
        const arcCos = fTex.arcCos ?? 0.25;
        const halfAng = Math.acos(clamp(arcCos, -0.95, 0.95));
        let ang = a;
        if (ang > Math.PI) ang -= Math.PI * 2;
        const lu = clamp(0.5 - ang / (2 * halfAng));
        const lv = clamp(1 - (p[1] - fTex.yMin) / Math.max(1e-4, fTex.yMax - fTex.yMin));
        [u, v] = mapRect(this.tile, fTex.rect, lu, lv);
      } else if (texMode === 'cyl' && cTex) {
        const lu = s / segs;
        const lv = clamp(1 - (p[1] - cTex.yMin) / Math.max(1e-4, cTex.yMax - cTex.yMin));
        [u, v] = mapRect(this.tile, cTex.rect, lu, lv);
      }
      const id = this.verts.length;
      this.verts.push({ px: p[0], py: p[1], pz: p[2], nx: n[0], ny: n[1], nz: n[2], r: rgb[0], g: rgb[1], b: rgb[2], a: ao, b0, b1, w0, flag, u, v });
      cache.set(key, id);
      return id;
    };

    // Ogni quad ha flag uniforme sui 4 vertici (niente interpolazione di bitmask né UV strisciate lungo i bordi).
    for (let r = 0; r < nR - 1; r++) {
      const rg0 = rings[r]!, rg1 = rings[r + 1]!;
      const baseFlag = rg0.flag ?? opts.defaultFlag ?? 0;
      const yMid = (rg0.y + rg1.y) * 0.5;
      for (let s = 0; s < segs; s++) {
        const aMid = ((s + 0.5) / segs) * Math.PI * 2;
        let texMode: 'none' | 'front' | 'cyl' = 'none';
        let qFlag = baseFlag;
        if (fTex && yMid >= fTex.yMin && yMid <= fTex.yMax && Math.cos(aMid) > (fTex.arcCos ?? 0.25)) {
          texMode = 'front';
          qFlag = (fTex.flag ?? baseFlag) | F_TEX;
        } else if (cTex && yMid >= cTex.yMin && yMid <= cTex.yMax) {
          texMode = 'cyl';
          qFlag = (cTex.flag ?? baseFlag) | F_TEX;
        }
        const i0 = emitVert(r, s, qFlag, texMode);
        const i1 = emitVert(r, s + 1, qFlag, texMode);
        const i2 = emitVert(r + 1, s, qFlag, texMode);
        const i3 = emitVert(r + 1, s + 1, qFlag, texMode);
        this.idx.push(i0, i2, i1, i1, i2, i3);
      }
    }
    if (opts.capBottom) {
      const rg = rings[0]!;
      const cFlag = rg.flag ?? opts.defaultFlag ?? 0;
      const cIdx = this.verts.length;
      const cp: P3 = [rg.cx ?? 0, rg.y, rg.cz ?? 0];
      const [b0, b1, w0] = rg.b0 !== undefined ? [rg.b0, rg.b1 ?? rg.b0, rg.w0 ?? 255] : opts.weightFn(cp, 0);
      const rgb = rg.rgb ?? defaultRgb;
      this.verts.push({ px: cp[0], py: cp[1], pz: cp[2], nx: 0, ny: -1, nz: 0, r: rgb[0], g: rgb[1], b: rgb[2], a: (rg.ao ?? 1) * 0.85, b0, b1, w0, flag: cFlag, u: 0, v: 0 });
      for (let s = 0; s < segs; s++) {
        const v0 = emitVert(0, s, cFlag, 'none');
        const v1 = emitVert(0, s + 1, cFlag, 'none');
        this.idx.push(cIdx, v0, v1);
      }
    }
    if (opts.capTop) {
      const rg = rings[nR - 1]!;
      const cFlag = rg.flag ?? opts.defaultFlag ?? 0;
      const cIdx = this.verts.length;
      const cp: P3 = [rg.cx ?? 0, rg.y, rg.cz ?? 0];
      const [b0, b1, w0] = rg.b0 !== undefined ? [rg.b0, rg.b1 ?? rg.b0, rg.w0 ?? 255] : opts.weightFn(cp, nR - 1);
      const rgb = rg.rgb ?? defaultRgb;
      this.verts.push({ px: cp[0], py: cp[1], pz: cp[2], nx: 0, ny: 1, nz: 0, r: rgb[0], g: rgb[1], b: rgb[2], a: rg.ao ?? 1, b0, b1, w0, flag: cFlag, u: 0, v: 0 });
      for (let s = 0; s < segs; s++) {
        const v0 = emitVert(nR - 1, s, cFlag, 'none');
        const v1 = emitVert(nR - 1, s + 1, cFlag, 'none');
        this.idx.push(cIdx, v1, v0);
      }
    }
  }

  /** Testa anatomica scolpita con collo, mascella, zigomi, cranio, orecchie e naso 3D + UV viso nitido. */
  sculptHead(opts: {
    yBase?: number;
    scale?: [number, number, number];
    skinRgb: RGB;
    neckRgb?: RGB;
    jawTaper?: number;
    noseSize?: [number, number, number];
    ears?: boolean;
    faceArc?: number;
  }): number {
    const y0 = opts.yBase ?? 1.47;
    const [sx, sy, sz] = opts.scale ?? [1, 1, 1];
    const jt = opts.jawTaper ?? 0.80;
    const skin = opts.skinRgb;
    const neckRgb = opts.neckRgb ?? mixRgb(skin, [0.55, 0.38, 0.30], 0.16);
    const yHead = (dy: number) => y0 + dy * sy;

    // Collo integrato (blenda fluidamente tra petto 1 e testa 2)
    this.loft([
      { y: yHead(-0.025), rx: 0.068 * sx, rz: 0.066 * sz, cz: 0.006, ao: 0.78, rgb: neckRgb },
      { y: yHead(0.015), rx: 0.056 * sx, rz: 0.056 * sz, cz: 0.004, ao: 0.84, rgb: neckRgb },
      { y: yHead(0.055), rx: 0.058 * sx, rz: 0.058 * sz, cz: 0.002, ao: 0.90, rgb: skin },
    ], 12, skin, {
      defaultFlag: F_SKIN,
      weightFn: (p) => {
        const w = Math.round(smoothstep(yHead(-0.015), yHead(0.045), p[1]) * 255);
        return [BONE.head, BONE.chest, w];
      },
    });

    // Cranio + mascella scolpita (16 segmenti radiali × 11 anelli)
    const headRings: Ring[] = [
      { y: yHead(0.032), rx: 0.044 * sx * jt, rz: 0.058 * sz, cz: -0.014 * sz, ao: 0.72 },
      { y: yHead(0.054), rx: 0.068 * sx * jt, rz: 0.088 * sz, cz: -0.008 * sz, ao: 0.84 },
      {
        y: yHead(0.088), rx: 0.084 * sx, rz: 0.100 * sz, cz: -0.004 * sz, ao: 0.95,
        shape: (a) => [0, 0, Math.cos(a) > 0 ? -0.006 * sz * Math.pow(Math.cos(a), 3) : 0.004 * sz * Math.cos(a)],
      },
      {
        y: yHead(0.128), rx: 0.095 * sx, rz: 0.108 * sz, cz: 0.0, ao: 1.0,
        // Zigomi leggeri e lieve incavo orbite
        shape: (a) => {
          const front = Math.max(0, Math.cos(a));
          const cheek = Math.exp(-Math.pow((Math.abs(Math.sin(a)) - 0.52) / 0.25, 2)) * front;
          return [0, 0, -0.006 * sz * cheek];
        },
      },
      {
        y: yHead(0.166), rx: 0.097 * sx, rz: 0.112 * sz, cz: 0.004 * sz, ao: 1.0,
        // Arcata sopracciliare
        shape: (a) => [0, 0, Math.cos(a) > 0.3 ? -0.005 * sz * Math.cos(a) : 0],
      },
      { y: yHead(0.205), rx: 0.096 * sx, rz: 0.114 * sz, cz: 0.008 * sz, ao: 1.0 },
      { y: yHead(0.240), rx: 0.086 * sx, rz: 0.104 * sz, cz: 0.010 * sz, ao: 0.98 },
      { y: yHead(0.268), rx: 0.064 * sx, rz: 0.078 * sz, cz: 0.008 * sz, ao: 0.96 },
      { y: yHead(0.285), rx: 0.032 * sx, rz: 0.040 * sz, cz: 0.004 * sz, ao: 0.95 },
    ];
    this.loft(headRings, 16, skin, {
      defaultFlag: F_SKIN,
      weightFn: () => [BONE.head, BONE.head, 255],
      capBottom: true,
      capTop: true,
      frontTex: { rect: TILE_RECT.face, yMin: yHead(0.042), yMax: yHead(0.228), arcCos: opts.faceArc ?? 0.34, flag: F_SKIN },
    });

    // Naso 3D discreto e anatomico
    const [nw, nh, nd] = opts.noseSize ?? [0.015, 0.022, 0.017];
    this.ball([0, yHead(0.122), -0.104 * sz - nd * 0.2], nw * sx, nh * sy, nd * sz, BONE.head, mixRgb(skin, [0.82, 0.54, 0.44], 0.14), 8, 6, F_SKIN, undefined, 0.96);

    // Orecchie 3D
    if (opts.ears !== false) {
      for (const side of [-1, 1] as const) {
        this.ball([side * 0.095 * sx, yHead(0.138), 0.006 * sz], 0.014 * sx, 0.028 * sy, 0.018 * sz, BONE.head, mixRgb(skin, [0.7, 0.45, 0.38], 0.18), 8, 6, F_SKIN, undefined, 0.88);
      }
    }
    return yHead(0.288);
  }

  /** Braccio anatomico continuo spalla -> gomito -> polso + mano scolpita pronta a impugnare l'arma. */
  sculptArm(
    side: -1 | 1,
    opts: {
      upperRgb: RGB;
      lowerRgb: RGB;
      cuffRgb?: RGB;
      handRgb: RGB;
      rShoulder?: number;
      rBicep?: number;
      rElbow?: number;
      rForearm?: number;
      rWrist?: number;
      upperFlag?: number;
      lowerFlag?: number;
      handFlag?: number;
      upperTex?: Rect;
      lowerTex?: Rect;
      handScale?: number;
    },
  ): void {
    const ub = side < 0 ? BONE.uArmL : BONE.uArmR;
    const lb = side < 0 ? BONE.lArmL : BONE.lArmR;
    const xArm = side * 0.21;
    const rS = opts.rShoulder ?? 0.072;
    const rB = opts.rBicep ?? 0.060;
    const rE = opts.rElbow ?? 0.050;
    const rF = opts.rForearm ?? 0.052;
    const rW = opts.rWrist ?? 0.039;
    const uFlag = opts.upperFlag ?? 0;
    const lFlag = opts.lowerFlag ?? 0;
    const hFlag = opts.handFlag ?? F_SKIN;

    // Deltoide (cap spalla morbido che raccorda col petto)
    this.ball([side * 0.198, 1.395, 0.002], rS * 1.06, rS * 1.04, rS * 1.02, ub, opts.upperRgb, 12, 8, uFlag, undefined, 0.96);

    // Tubo continuo spalla -> bicipite -> gomito (blended!) -> avambraccio -> polso
    const rings: Ring[] = [
      { y: 0.875, cx: xArm, rx: rW, rz: rW * 0.92, rgb: opts.cuffRgb ?? opts.lowerRgb, flag: lFlag, ao: 0.92 },
      { y: 0.935, cx: xArm, rx: rW * 1.12, rz: rW * 1.06, rgb: opts.lowerRgb, flag: lFlag, ao: 0.95 },
      { y: 1.025, cx: xArm, rx: rF, rz: rF * 0.96, rgb: opts.lowerRgb, flag: lFlag, ao: 0.98 },
      { y: 1.100, cx: xArm, rx: rE * 1.02, rz: rE * 1.04, rgb: opts.lowerRgb, flag: lFlag, ao: 0.92 },
      { y: 1.145, cx: xArm, rx: rE * 1.04, rz: rE * 1.05, rgb: opts.upperRgb, flag: uFlag, ao: 0.92 },
      { y: 1.245, cx: xArm, rx: rB, rz: rB * 1.04, rgb: opts.upperRgb, flag: uFlag, ao: 0.98 },
      { y: 1.355, cx: xArm - side * 0.006, rx: rS * 0.96, rz: rS * 0.98, rgb: opts.upperRgb, flag: uFlag, ao: 0.96 },
      { y: 1.415, cx: xArm - side * 0.016, rx: rS * 0.72, rz: rS * 0.78, rgb: opts.upperRgb, flag: uFlag, ao: 0.88 },
    ];
    this.loft(rings, 12, opts.upperRgb, {
      capBottom: true,
      capTop: true,
      weightFn: (p) => {
        if (p[1] > 1.365) {
          const w = Math.round(smoothstep(1.42, 1.365, p[1]) * 255);
          return [ub, BONE.chest, Math.max(150, w)];
        }
        // Transizione morbida al gomito (y = 1.12) per evitare spaccature durante la piega IK
        const w = Math.round(smoothstep(1.075, 1.165, p[1]) * 255);
        return [ub, lb, w];
      },
      cylTex: opts.upperTex ? { rect: opts.upperTex, yMin: 1.14, yMax: 1.42, flag: uFlag } : undefined,
    });

    // Mano scolpita centrata su H_rest = [±0.21, 0.83, 0] (palmo interno verso il corpo, pollice verso -Z)
    const hs = opts.handScale ?? 1.0;
    // Palmo
    this.add(new SphereGeometry(1, 10, 8), lb, opts.handRgb, m4(xArm, 0.842, -0.004, 0, 0, 0, 0.028 * hs, 0.044 * hs, 0.040 * hs), undefined, hFlag, 0.95);
    // Dita leggermente chiuse in presa (curvate verso l'interno del palmo `-side * X`)
    this.add(new SphereGeometry(1, 10, 7), lb, opts.handRgb, m4(xArm - side * 0.012 * hs, 0.806, -0.008, 0, 0, side * 0.25, 0.026 * hs, 0.036 * hs, 0.036 * hs), undefined, hFlag, 0.88);
    // Pollice sul lato frontale (-Z)
    this.add(new SphereGeometry(1, 8, 6), lb, opts.handRgb, m4(xArm - side * 0.014 * hs, 0.834, -0.036 * hs, 0.45, 0, side * 0.2, 0.015 * hs, 0.028 * hs, 0.016 * hs), undefined, hFlag, 0.92);
  }

  /** Gamba anatomica continua anca -> coscia -> ginocchio (blended!) -> polpaccio -> caviglia + scarpone scolpito. */
  sculptLeg(
    side: -1 | 1,
    opts: {
      thighRgb: RGB;
      shinRgb: RGB;
      sockRgb?: RGB;
      bootRgb: RGB;
      soleRgb?: RGB;
      rHip?: number;
      rThigh?: number;
      rKnee?: number;
      rCalf?: number;
      rAnkle?: number;
      thighFlag?: number;
      shinFlag?: number;
      bootFlag?: number;
      bootHeight?: number;
      cylTex?: Rect;
    },
  ): void {
    const tb = side < 0 ? BONE.thighL : BONE.thighR;
    const sb = side < 0 ? BONE.shinL : BONE.shinR;
    const xLeg = side * 0.102;
    const rH = opts.rHip ?? 0.094;
    const rT = opts.rThigh ?? 0.086;
    const rK = opts.rKnee ?? 0.068;
    const rC = opts.rCalf ?? 0.066;
    const rA = opts.rAnkle ?? 0.048;
    const tFlag = opts.thighFlag ?? 0;
    const sFlag = opts.shinFlag ?? tFlag;
    const bFlag = opts.bootFlag ?? 0;
    const bH = opts.bootHeight ?? 0.145;

    const rings: Ring[] = [
      { y: Math.max(0.09, bH - 0.02), cx: xLeg, rx: rA, rz: rA * 1.04, rgb: opts.sockRgb ?? opts.shinRgb, flag: sFlag, ao: 0.86 },
      { y: 0.205, cx: xLeg, rx: rA * 1.08, rz: rA * 1.12, cz: 0.004, rgb: opts.sockRgb ?? opts.shinRgb, flag: sFlag, ao: 0.92 },
      // Cucitura netta calzino / orlo pantaloni (evita sfumature sfocate)
      ...(opts.sockRgb ? [{ y: 0.212, cx: xLeg, rx: rA * 1.15, rz: rA * 1.18, cz: 0.004, rgb: opts.shinRgb, flag: sFlag, ao: 0.88 }] : []),
      { y: 0.32, cx: xLeg, rx: rC, rz: rC * 1.08, cz: 0.010, rgb: opts.shinRgb, flag: sFlag, ao: 0.96 }, // polpaccio
      { y: 0.45, cx: xLeg, rx: rK, rz: rK * 1.06, cz: -0.004, rgb: opts.shinRgb, flag: sFlag, ao: 0.94 }, // ginocchio
      { y: 0.56, cx: xLeg, rx: rT * 0.92, rz: rT * 0.96, cz: -0.002, rgb: opts.thighRgb, flag: tFlag, ao: 0.97 },
      { y: 0.72, cx: xLeg, rx: rT, rz: rT * 1.04, cz: 0.002, rgb: opts.thighRgb, flag: tFlag, ao: 0.98 },
      { y: 0.88, cx: xLeg, rx: rH, rz: rH * 1.05, cz: 0.006, rgb: opts.thighRgb, flag: tFlag, ao: 0.88 },
    ];
    this.loft(rings, 12, opts.thighRgb, {
      capTop: true,
      weightFn: (p) => {
        if (p[1] > 0.82) {
          const w = Math.round(smoothstep(0.90, 0.81, p[1]) * 255);
          return [tb, BONE.pelvis, Math.max(130, w)];
        }
        const w = Math.round(smoothstep(0.405, 0.515, p[1]) * 255);
        return [tb, sb, w];
      },
      cylTex: opts.cylTex ? { rect: opts.cylTex, yMin: bH, yMax: 0.88, flag: sFlag } : undefined,
    });

    // Scarpone / scarpa scolpita (suola + tomaia arrotondata + gambale)
    const sole = opts.soleRgb ?? [0.07, 0.07, 0.08];
    const bootW = Math.max(0.056, rA * 1.24);
    this.loft([
      { y: 0.0, cx: xLeg, cz: -0.048, rx: bootW * 1.04, rz: 0.126, rgb: sole, ao: 0.75 },
      { y: 0.026, cx: xLeg, cz: -0.048, rx: bootW * 1.06, rz: 0.128, rgb: sole, ao: 0.84 },
      { y: 0.042, cx: xLeg, cz: -0.044, rx: bootW * 1.02, rz: 0.122, rgb: opts.bootRgb, flag: bFlag, ao: 0.95 },
      { y: 0.082, cx: xLeg, cz: -0.026, rx: bootW * 0.94, rz: 0.098, rgb: opts.bootRgb, flag: bFlag, ao: 0.98 },
      { y: bH, cx: xLeg, cz: 0.002, rx: rA * 1.14, rz: rA * 1.18, rgb: opts.bootRgb, flag: bFlag, ao: 0.94 },
    ], 12, opts.bootRgb, {
      capBottom: true,
      capTop: true,
      weightFn: () => [sb, sb, 255],
    });
  }
}

// =========================================================================
// 0. SANDRO — Base Regalgrid (anatomia realistica, maglione natalizio, badge, cintura tattica)
// =========================================================================
function buildSandro(): { s: Sculpt; height: number } {
  const s = new Sculpt(0);
  const skin: RGB = [0.87, 0.68, 0.54];
  const hair: RGB = [0.20, 0.14, 0.10];
  const sweater: RGB = [0.90, 0.90, 0.90]; // tintabile F_ROLE
  const jeans: RGB = [0.15, 0.21, 0.29];
  const belt: RGB = [0.12, 0.10, 0.09];
  const buckle: RGB = [0.76, 0.78, 0.80];
  const boot: RGB = [0.13, 0.11, 0.10];
  const glove: RGB = [0.18, 0.16, 0.15];

  // Bacino (jeans) + Torso anatomico (maglione natalizio lavorato a rombi con collo a girocollo)
  s.loft([
    { y: 0.84, rx: 0.182, rz: 0.118, cz: 0.006, rgb: jeans, ao: 0.84 },
    { y: 0.93, rx: 0.178, rz: 0.116, cz: 0.004, rgb: jeans, ao: 0.90 },
    { y: 0.97, rx: 0.184, rz: 0.122, cz: 0.002, rgb: sweater, flag: F_ROLE, ao: 0.88 }, // bordo inferiore maglione
    { y: 1.07, rx: 0.172, rz: 0.114, cz: 0.0, rgb: sweater, flag: F_ROLE, ao: 0.94 }, // vita
    {
      y: 1.22, rx: 0.194, rz: 0.126, cz: -0.004, rgb: sweater, flag: F_ROLE, ao: 0.99,
      shape: (a) => [0, 0, Math.cos(a) > 0 ? -0.012 * Math.pow(Math.cos(a), 2) : 0.006 * Math.cos(a)], // petto scolpito
    },
    {
      y: 1.35, rx: 0.215, rz: 0.122, cz: -0.002, rgb: sweater, flag: F_ROLE, ao: 1.0,
      shape: (a) => [0, 0, Math.cos(a) > 0 ? -0.010 * Math.pow(Math.cos(a), 2) : 0.008 * Math.cos(a)],
    },
    { y: 1.445, rx: 0.155, rz: 0.095, cz: 0.004, rgb: sweater, flag: F_ROLE, ao: 0.96 }, // trapezio / spalle
    { y: 1.485, rx: 0.084, rz: 0.080, cz: 0.006, rgb: sweater, flag: F_ROLE, ao: 0.90 }, // colletto maglione
  ], 16, sweater, {
    capBottom: true,
    capTop: true,
    weightFn: (p) => {
      const w = Math.round(smoothstep(0.97, 1.15, p[1]) * 255);
      return [BONE.chest, BONE.pelvis, w];
    },
    frontTex: { rect: TILE_RECT.torso, yMin: 0.98, yMax: 1.44, arcCos: 0.30, flag: F_ROLE },
  });

  // Cintura con fibbia metallica + fondina/marsupio laterale + cordino badge aziendale
  s.loft([
    { y: 0.925, rx: 0.186, rz: 0.124, cz: 0.004, rgb: belt, ao: 0.85 },
    { y: 0.962, rx: 0.188, rz: 0.125, cz: 0.004, rgb: belt, ao: 0.92 },
  ], 16, belt, { weightFn: () => [BONE.pelvis, BONE.pelvis, 255] });
  s.box(0.052, 0.040, 0.022, 0, 0.944, -0.122, BONE.pelvis, buckle, undefined, F_SHINY);
  s.box(0.055, 0.09, 0.08, -0.185, 0.92, 0.01, BONE.pelvis, [0.14, 0.15, 0.16], undefined, 0, 0, 0, 0.08, 0.9);
  // Badge Regalgrid appeso sul petto
  s.box(0.068, 0.048, 0.012, 0.082, 1.24, -0.132, BONE.chest, [0.95, 0.96, 0.98], undefined, F_SHINY, -0.08, 0.18, 0);
  s.box(0.056, 0.014, 0.014, 0.082, 1.255, -0.133, BONE.chest, [0.12, 0.48, 0.68], undefined, 0, -0.08, 0.18, 0);

  // Testa scolpita + capelli voluminosi a strati
  const topY = s.sculptHead({ yBase: 1.48, skinRgb: skin });
  // Chioma scolpita (calotta superiore + lati + nuca)
  s.loft([
    { y: 1.56, rx: 0.092, rz: 0.106, cz: 0.014, rgb: hair, ao: 0.84, shape: (a) => Math.cos(a) > 0.25 ? [0, 0, 0.025 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.64, rx: 0.102, rz: 0.118, cz: 0.012, rgb: hair, ao: 0.92, shape: (a) => Math.cos(a) > 0.4 ? [0, 0, 0.022 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.70, rx: 0.104, rz: 0.120, cz: 0.008, rgb: hair, ao: 0.98 },
    { y: 1.755, rx: 0.088, rz: 0.104, cz: 0.006, rgb: hair, ao: 1.0 },
    { y: 1.785, rx: 0.048, rz: 0.058, cz: 0.002, rgb: hair, ao: 1.0 },
  ], 14, hair, { capTop: true, weightFn: () => [BONE.head, BONE.head, 255] });
  s.ball([0.015, 1.755, -0.072], 0.068, 0.032, 0.046, BONE.head, mixRgb(hair, [0.30, 0.22, 0.16], 0.35), 10, 6); // ciuffo frontale

  // Braccia (maglione tintabile + guanti tecnici scuri)
  for (const side of [-1, 1] as const) {
    s.sculptArm(side, {
      upperRgb: sweater,
      lowerRgb: sweater,
      cuffRgb: [0.80, 0.80, 0.80],
      handRgb: glove,
      upperFlag: F_ROLE,
      lowerFlag: F_ROLE,
      handFlag: 0,
    });
  }
  // Gambe (pantaloni tecnici + scarponi invernali)
  for (const side of [-1, 1] as const) {
    s.sculptLeg(side, { thighRgb: jeans, shinRgb: jeans, bootRgb: boot, bootHeight: 0.155 });
  }
  return { s, height: Math.max(topY, 1.79) };
}

// =========================================================================
// 1. STEVE — Minecraft (fedelmente cubico, dettagliato, articolato ai gomiti/ginocchia per IK)
// =========================================================================
function buildSteve(): { s: Sculpt; height: number } {
  const s = new Sculpt(1);
  const skin: RGB = [0.76, 0.56, 0.42];
  const hair: RGB = [0.23, 0.14, 0.08];
  const cyan: RGB = [0.06, 0.68, 0.72];
  const cyanDark: RGB = [0.04, 0.54, 0.58];
  const pants: RGB = [0.22, 0.24, 0.66];
  const shoe: RGB = [0.34, 0.34, 0.36];

  // Bacino cubico + torso cubico con UV petto nitidissimo
  s.box(0.36, 0.14, 0.20, 0, 0.94, 0, BONE.pelvis, pants, undefined, 0, 0, 0, 0, 0.92);
  s.faceBox(0.37, 0.48, 0.21, 0, 1.24, 0, BONE.chest, cyan, TILE_RECT.torso, undefined, 0, 1.0);
  // Piccolo colletto / base testa
  s.box(0.14, 0.06, 0.14, 0, 1.49, 0, BONE.head, skin, undefined, 0, 0, 0, 0, 0.85);

  // Testa cubica iconica 0.33m + strato capelli 3D leggermente rialzato
  s.faceBox(0.33, 0.33, 0.33, 0, 1.665, 0, BONE.head, skin, TILE_RECT.face, undefined, 0, 1.0);
  s.box(0.345, 0.095, 0.345, 0, 1.795, 0.004, BONE.acc, hair, undefined, 0, 0, 0, 0, 0.98);
  s.box(0.345, 0.23, 0.11, 0, 1.665, 0.125, BONE.acc, hair, undefined, 0, 0, 0, 0, 0.94);

  // Braccia cubiche allineate ai pivot IK (±0.21) con spalla turchese e avambraccio/mano pelle
  for (const [side, ub, lb] of [[-1, BONE.uArmL, BONE.lArmL], [1, BONE.uArmR, BONE.lArmR]] as const) {
    const x = side * 0.235;
    s.box(0.14, 0.24, 0.145, x, 1.32, 0, ub, cyan, undefined, 0, 0, 0, 0, 0.98);
    s.box(0.136, 0.06, 0.14, x, 1.17, 0, ub, cyanDark, undefined, 0, 0, 0, 0, 0.92);
    s.box(0.134, 0.29, 0.136, x, 0.99, 0, lb, skin, undefined, 0, 0, 0, 0, 0.96);
    s.box(0.132, 0.08, 0.134, x, 0.83, 0, lb, mixRgb(skin, [0.68, 0.48, 0.34], 0.18), undefined, 0, 0, 0, 0, 0.94);
  }
  // Gambe cubiche + scarpe grigie
  for (const [side, tb, sb] of [[-1, BONE.thighL, BONE.shinL], [1, BONE.thighR, BONE.shinR]] as const) {
    const x = side * 0.098;
    s.box(0.17, 0.43, 0.18, x, 0.67, 0, tb, pants, undefined, 0, 0, 0, 0, 0.95);
    s.box(0.164, 0.36, 0.174, x, 0.28, 0, sb, pants, undefined, 0, 0, 0, 0, 0.94);
    s.box(0.168, 0.10, 0.195, x, 0.05, -0.01, sb, shoe, undefined, 0, 0, 0, 0, 0.90);
  }
  return { s, height: 1.84 };
}

// =========================================================================
// 2. MICHAEL JACKSON — Re del Pop (giacca Thriller scolpita, fedora, occhiali, guanto bianco, calzini bianchi)
// =========================================================================
function buildMichael(): { s: Sculpt; height: number } {
  const s = new Sculpt(2);
  const skin: RGB = [0.76, 0.56, 0.44];
  const red: RGB = [0.76, 0.09, 0.13];
  const black: RGB = [0.06, 0.06, 0.08];
  const white: RGB = [0.96, 0.97, 0.99];
  const gold: RGB = [0.92, 0.74, 0.24];

  // Silhouette slanciata: pantaloni neri + giacca Thriller rossa strutturata con spalline e colletto alto
  s.loft([
    { y: 0.84, rx: 0.164, rz: 0.106, cz: 0.004, rgb: black, ao: 0.85 },
    { y: 0.94, rx: 0.158, rz: 0.102, cz: 0.002, rgb: black, ao: 0.90 },
    { y: 0.98, rx: 0.162, rz: 0.108, cz: 0.0, rgb: red, ao: 0.90 },
    { y: 1.08, rx: 0.152, rz: 0.102, cz: -0.002, rgb: red, ao: 0.96 },
    { y: 1.24, rx: 0.178, rz: 0.114, cz: -0.004, rgb: red, ao: 1.0, shape: (a) => [0, 0, Math.cos(a) > 0 ? -0.009 * Math.pow(Math.cos(a), 2) : 0] },
    { y: 1.38, rx: 0.205, rz: 0.114, cz: -0.002, rgb: red, ao: 1.0 }, // spalle ampie anni '80
    { y: 1.445, rx: 0.150, rz: 0.092, cz: 0.004, rgb: black, ao: 0.94 },
    { y: 1.50, rx: 0.086, rz: 0.084, cz: 0.008, rgb: red, ao: 0.96 }, // colletto alzato Thriller
  ], 16, red, {
    capBottom: true,
    capTop: true,
    weightFn: (p) => {
      const w = Math.round(smoothstep(0.96, 1.14, p[1]) * 255);
      return [BONE.chest, BONE.pelvis, w];
    },
    frontTex: { rect: TILE_RECT.torso, yMin: 0.99, yMax: 1.44, arcCos: 0.28, flag: 0 },
  });

  // Spalline dorate + cintura con fibbia oro lucida
  for (const side of [-1, 1] as const) {
    s.box(0.085, 0.022, 0.052, side * 0.165, 1.432, 0.0, BONE.chest, gold, undefined, F_SHINY, 0, 0, -side * 0.18);
  }
  s.loft([
    { y: 0.922, rx: 0.166, rz: 0.110, cz: 0.002, rgb: black, ao: 0.88 },
    { y: 0.962, rx: 0.168, rz: 0.112, cz: 0.002, rgb: black, ao: 0.94 },
  ], 16, black, { weightFn: () => [BONE.pelvis, BONE.pelvis, 255] });
  s.box(0.068, 0.044, 0.024, 0, 0.942, -0.108, BONE.pelvis, gold, undefined, F_SHINY);

  // Testa scolpita slim + riccioli neri lunghi sul collo + occhiali scuri 3D + Fedora inclinato
  s.sculptHead({ yBase: 1.48, scale: [0.94, 0.99, 0.96], skinRgb: skin, jawTaper: 0.74 });
  // Riccioli neri che incorniciano i lati e la nuca
  s.loft([
    { y: 1.49, rx: 0.085, rz: 0.095, cz: 0.036, rgb: black, ao: 0.80, shape: (a) => Math.cos(a) > 0.15 ? [0, 0, 0.045 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.59, rx: 0.100, rz: 0.112, cz: 0.024, rgb: black, ao: 0.88, shape: (a) => Math.cos(a) > 0.25 ? [0, 0, 0.038 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.69, rx: 0.098, rz: 0.112, cz: 0.012, rgb: black, ao: 0.94 },
  ], 14, black, { capBottom: true, weightFn: () => [BONE.acc, BONE.acc, 255] });
  // Occhiali da sole aviator lucidi 3D (lenti avvolgenti + montatura oro + stanghette)
  for (const side of [-1, 1] as const) {
    s.box(0.048, 0.030, 0.014, side * 0.034, 1.622, -0.102, BONE.head, black, undefined, F_SHINY, 0, -side * 0.18, 0);
    s.box(0.052, 0.005, 0.015, side * 0.034, 1.638, -0.102, BONE.head, gold, undefined, F_SHINY, 0, -side * 0.18, 0);
    s.box(0.006, 0.006, 0.098, side * 0.088, 1.628, -0.048, BONE.head, black, undefined, F_SHINY);
  }
  s.box(0.026, 0.006, 0.012, 0, 1.632, -0.106, BONE.head, gold, undefined, F_SHINY);
  // Fedora iconico inclinato (falda sagomata + cupola + fascia bianca)
  const hatM = m4(0, 1.725, -0.008, -0.13, 0, 0.09);
  s.add(new CylinderGeometry(0.188, 0.196, 0.014, 20), BONE.acc, black, hatM, undefined, 0, 0.92);
  s.add(new CylinderGeometry(0.096, 0.116, 0.102, 18), BONE.acc, black, m4(0, 1.775, -0.008, -0.13, 0, 0.09), undefined, 0, 0.96);
  s.add(new CylinderGeometry(0.112, 0.117, 0.022, 18), BONE.acc, white, m4(0, 1.740, -0.008, -0.13, 0, 0.09), undefined, 0, 1.0);

  // Braccia: manica rossa + avambraccio nero + GUANTO BIANCO SCINTILLANTE solo sulla destra (+1)
  for (const side of [-1, 1] as const) {
    s.sculptArm(side, {
      upperRgb: red,
      lowerRgb: black,
      cuffRgb: side === 1 ? white : black,
      handRgb: side === 1 ? white : skin,
      rShoulder: 0.066,
      rBicep: 0.052,
      rElbow: 0.045,
      rForearm: 0.045,
      rWrist: 0.035,
      handFlag: side === 1 ? F_SHINY : F_SKIN,
    });
  }
  // Gambe slanciate: pantaloni neri corti + calzini BIANCHI + mocassini neri lucidi!
  for (const side of [-1, 1] as const) {
    s.sculptLeg(side, {
      thighRgb: black,
      shinRgb: black,
      sockRgb: white,
      bootRgb: black,
      soleRgb: [0.05, 0.05, 0.06],
      rHip: 0.084,
      rThigh: 0.074,
      rKnee: 0.058,
      rCalf: 0.056,
      rAnkle: 0.042,
      bootFlag: F_SHINY,
      bootHeight: 0.095,
    });
  }
  return { s, height: 1.84 };
}

// =========================================================================
// 3. MASTER CHIEF — Spartan-117 (corazza Mjolnir Mark VI scolpita, casco sfaccettato, visiera oro)
// =========================================================================
function buildMasterChief(): { s: Sculpt; height: number } {
  const s = new Sculpt(3);
  const olive: RGB = [0.27, 0.35, 0.20];
  const lightOlive: RGB = [0.35, 0.44, 0.27];
  const dark: RGB = [0.09, 0.10, 0.10];
  const gold: RGB = [0.96, 0.72, 0.14];

  // Sottotuta techsuit + corazza toracica Mjolnir scolpita + reattore dorsale
  s.loft([
    { y: 0.83, rx: 0.190, rz: 0.132, cz: 0.004, rgb: olive, flag: F_SHINY, ao: 0.86 }, // bacino corazzato
    { y: 0.94, rx: 0.172, rz: 0.118, cz: 0.002, rgb: dark, ao: 0.80 }, // addome flessibile techsuit
    { y: 1.04, rx: 0.176, rz: 0.120, cz: 0.0, rgb: dark, ao: 0.84 },
    {
      y: 1.15, rx: 0.214, rz: 0.148, cz: -0.008, rgb: olive, flag: F_SHINY, ao: 0.96,
      shape: (a) => [0, 0, Math.cos(a) > 0 ? -0.022 * Math.pow(Math.cos(a), 2) : 0.010 * Math.cos(a)],
    },
    {
      y: 1.32, rx: 0.236, rz: 0.156, cz: -0.006, rgb: olive, flag: F_SHINY, ao: 1.0,
      shape: (a) => [0, 0, Math.cos(a) > 0 ? -0.026 * Math.pow(Math.cos(a), 2) : 0.015 * Math.cos(a)],
    },
    { y: 1.435, rx: 0.195, rz: 0.130, cz: 0.002, rgb: lightOlive, flag: F_SHINY, ao: 0.98 }, // placche clavicolari
    { y: 1.485, rx: 0.095, rz: 0.092, cz: 0.004, rgb: dark, ao: 0.82 }, // guarnizione collo
  ], 16, olive, {
    capBottom: true,
    capTop: true,
    weightFn: (p) => {
      const w = Math.round(smoothstep(0.95, 1.12, p[1]) * 255);
      return [BONE.chest, BONE.pelvis, w];
    },
    frontTex: { rect: TILE_RECT.torso, yMin: 1.08, yMax: 1.42, arcCos: 0.34, flag: F_SHINY },
  });

  // Zaino / propulsori dorsali Mjolnir
  s.box(0.28, 0.28, 0.11, 0, 1.29, 0.165, BONE.chest, lightOlive, undefined, F_SHINY, -0.08, 0, 0, 0.96);
  for (const side of [-1, 1] as const) {
    s.box(0.085, 0.18, 0.07, side * 0.085, 1.32, 0.215, BONE.chest, dark, undefined, F_SHINY, -0.14, 0, 0, 0.85);
    // Placche fianchi cintura
    s.box(0.055, 0.085, 0.10, side * 0.195, 0.94, 0.0, BONE.pelvis, lightOlive, undefined, F_SHINY);
  }

  // Casco Mark VI scolpito e sfaccettato + visiera dorata riflettente nitida e sporgente!
  s.loft([
    { y: 1.50, rx: 0.090, rz: 0.106, cz: -0.008, rgb: dark, ao: 0.80 },
    { y: 1.545, rx: 0.112, rz: 0.130, cz: -0.004, rgb: olive, flag: F_SHINY, ao: 0.92 }, // mentoniera
    { y: 1.615, rx: 0.118, rz: 0.132, cz: 0.004, rgb: olive, flag: F_SHINY, ao: 0.98 },
    { y: 1.695, rx: 0.116, rz: 0.136, cz: 0.008, rgb: olive, flag: F_SHINY, ao: 1.0 },
    { y: 1.760, rx: 0.102, rz: 0.126, cz: 0.010, rgb: lightOlive, flag: F_SHINY, ao: 1.0 },
    { y: 1.805, rx: 0.068, rz: 0.090, cz: 0.008, rgb: lightOlive, flag: F_SHINY, ao: 1.0 },
  ], 12, olive, { capBottom: true, capTop: true, weightFn: () => [BONE.head, BONE.head, 255] });
  // Aletta parasole frontale del casco (bordo corazzato sopra la visiera)
  s.box(0.205, 0.038, 0.142, 0, 1.738, -0.068, BONE.acc, lightOlive, undefined, F_SHINY, 0.18, 0, 0, 1.0);
  // Cornice scura interna + visiera DORATA sfaccettata Mjolnir sporgente davanti al casco!
  s.box(0.186, 0.105, 0.050, 0, 1.650, -0.116, BONE.acc, dark, undefined, F_SHINY, -0.08, 0, 0, 0.85);
  // Pannello centrale + due fianchi angolati della visiera oro (zero intersezioni!)
  s.box(0.118, 0.082, 0.026, 0, 1.652, -0.140, BONE.acc, gold, undefined, F_SHINY, -0.12, 0, 0, 1.0);
  for (const side of [-1, 1] as const) {
    s.box(0.056, 0.074, 0.024, side * 0.072, 1.650, -0.126, BONE.acc, gold, undefined, F_SHINY, -0.10, -side * 0.52, 0, 1.0);
  }
  // Respiratore mento e sfoghi laterali
  s.box(0.11, 0.056, 0.048, 0, 1.552, -0.125, BONE.head, dark, undefined, F_SHINY);
  for (const side of [-1, 1] as const) {
    s.box(0.036, 0.046, 0.075, side * 0.112, 1.575, -0.055, BONE.head, dark, undefined, F_SHINY);
  }

  // Braccia corazzate + spallacci Spartan massicci + bracciali blindati
  for (const side of [-1, 1] as const) {
    const ub = side < 0 ? BONE.uArmL : BONE.uArmR;
    const lb = side < 0 ? BONE.lArmL : BONE.lArmR;
    s.sculptArm(side, {
      upperRgb: dark,
      lowerRgb: olive,
      cuffRgb: lightOlive,
      handRgb: dark,
      rShoulder: 0.082,
      rBicep: 0.066,
      rElbow: 0.056,
      rForearm: 0.064,
      rWrist: 0.048,
      lowerFlag: F_SHINY,
      handFlag: F_SHINY,
      handScale: 1.08,
    });
    // Spallaccio Mjolnir sagomato
    s.ball([side * 0.242, 1.385, 0.0], 0.088, 0.098, 0.098, ub, lightOlive, 10, 8, F_SHINY);
    s.box(0.045, 0.11, 0.085, side * 0.268, 1.36, 0.0, ub, olive, undefined, F_SHINY, 0, 0, -side * 0.15);
    // Piastra sul dorso mano
    s.box(0.035, 0.065, 0.065, side * 0.232, 0.84, -0.005, lb, olive, undefined, F_SHINY);
  }
  // Gambe corazzate + ginocchiere scolpite + stivali pesanti Spartan
  for (const side of [-1, 1] as const) {
    const sb = side < 0 ? BONE.shinL : BONE.shinR;
    s.sculptLeg(side, {
      thighRgb: olive,
      shinRgb: olive,
      bootRgb: dark,
      soleRgb: [0.05, 0.06, 0.06],
      rHip: 0.104,
      rThigh: 0.098,
      rKnee: 0.080,
      rCalf: 0.084,
      rAnkle: 0.062,
      thighFlag: F_SHINY,
      shinFlag: F_SHINY,
      bootFlag: F_SHINY,
      bootHeight: 0.165,
    });
    // Ginocchiera sporgente + placca collo del piede
    s.box(0.115, 0.11, 0.062, side * 0.102, 0.46, -0.072, sb, lightOlive, undefined, F_SHINY, 0.12, 0, 0);
    s.box(0.115, 0.062, 0.145, side * 0.102, 0.088, -0.055, sb, olive, undefined, F_SHINY);
  }
  return { s, height: 1.84 };
}

// =========================================================================
// 4. MARIO — Super Idraulico (proporzioni naturali-tarchiate, salopette, baffi 3D, cappello M)
// =========================================================================
function buildMario(): { s: Sculpt; height: number } {
  const s = new Sculpt(4);
  const red: RGB = [0.86, 0.12, 0.10];
  const blue: RGB = [0.10, 0.28, 0.76];
  const skin: RGB = [0.92, 0.72, 0.56];
  const brown: RGB = [0.27, 0.14, 0.06];
  const yellow: RGB = [0.98, 0.82, 0.14];
  const white: RGB = [0.96, 0.96, 0.98];

  // Torso leggermente più robusto/paffuto con cucitura netta tra salopette blu e maglia rossa
  s.loft([
    { y: 0.84, rx: 0.198, rz: 0.142, cz: -0.004, rgb: blue, ao: 0.84 },
    { y: 0.96, rx: 0.208, rz: 0.156, cz: -0.014, rgb: blue, ao: 0.94 }, // pancia caratteristica
    { y: 1.10, rx: 0.210, rz: 0.158, cz: -0.016, rgb: blue, ao: 0.98 },
    { y: 1.245, rx: 0.206, rz: 0.145, cz: -0.008, rgb: blue, ao: 1.0 }, // bordo superiore salopette
    { y: 1.252, rx: 0.202, rz: 0.140, cz: -0.006, rgb: red, ao: 0.92 },  // stacco netto maglia rossa!
    { y: 1.35, rx: 0.212, rz: 0.132, cz: -0.002, rgb: red, ao: 1.0 },
    { y: 1.44, rx: 0.158, rz: 0.102, cz: 0.002, rgb: red, ao: 0.96 },
    { y: 1.48, rx: 0.090, rz: 0.086, cz: 0.004, rgb: red, ao: 0.90 },
  ], 16, blue, {
    capBottom: true,
    capTop: true,
    weightFn: (p) => {
      const w = Math.round(smoothstep(0.96, 1.15, p[1]) * 255);
      return [BONE.chest, BONE.pelvis, w];
    },
    frontTex: { rect: TILE_RECT.torso, yMin: 0.98, yMax: 1.43, arcCos: 0.30, flag: 0 },
  });
  // Bretelle 3D posteriori + bottoni gialli lucidi davanti
  for (const side of [-1, 1] as const) {
    s.ball([side * 0.088, 1.255, -0.146], 0.025, 0.025, 0.014, BONE.chest, yellow, 10, 8, F_SHINY);
    s.box(0.044, 0.20, 0.018, side * 0.092, 1.345, 0.128, BONE.chest, blue, undefined, 0, 0.12, 0, 0, 0.95);
  }

  // Testa espressiva + nasone rotondo + baffone 3D scolpito + basette + cappello rosso con visiera curva e disco M
  s.sculptHead({ yBase: 1.47, scale: [1.05, 0.98, 1.03], skinRgb: skin, jawTaper: 0.88, noseSize: [0.038, 0.032, 0.040] });
  // Baffone 3D scolpito compatto sotto il naso
  for (let k = -2; k <= 2; k++) {
    const t = k / 2;
    s.ball([t * 0.056, 1.548 - Math.abs(t) * 0.010, -0.114 + Math.abs(t) * 0.016], 0.022, 0.019, 0.020, BONE.head, brown, 8, 6);
  }
  // Capelli nuca e basette
  s.loft([
    { y: 1.53, rx: 0.098, rz: 0.110, cz: 0.018, rgb: brown, ao: 0.85, shape: (a) => Math.cos(a) > 0.1 ? [0, 0, 0.04 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.63, rx: 0.112, rz: 0.124, cz: 0.014, rgb: brown, ao: 0.92, shape: (a) => Math.cos(a) > 0.2 ? [0, 0, 0.035 * Math.cos(a)] : [0, 0, 0] },
  ], 14, brown, { weightFn: () => [BONE.acc, BONE.acc, 255] });
  // Cappello rosso scolpito + visiera curva + emblema "M" frontale
  s.loft([
    { y: 1.655, rx: 0.114, rz: 0.126, cz: 0.004, rgb: red, ao: 0.90 },
    { y: 1.715, rx: 0.132, rz: 0.144, cz: 0.002, rgb: red, ao: 0.98 },
    { y: 1.770, rx: 0.122, rz: 0.134, cz: 0.002, rgb: red, ao: 1.0 },
    { y: 1.805, rx: 0.074, rz: 0.084, cz: 0.004, rgb: red, ao: 1.0 },
  ], 16, red, { capTop: true, weightFn: () => [BONE.acc, BONE.acc, 255] });
  // Visiera frontale curva e piena
  s.add(new SphereGeometry(1, 14, 8), BONE.acc, red, m4(0, 1.662, -0.088, 0.14, 0, 0, 0.116, 0.015, 0.086), undefined, 0, 0.94);
  // Disco bianco con "M" (UV dritti su -Z)
  s.faceBox(0.086, 0.086, 0.018, 0, 1.728, -0.135, BONE.acc, white, TILE_RECT.headTop, undefined, 0, 1.0, -0.14, 0, 0);

  // Braccia (maglia rossa + guanti bianchi imbottiti!)
  for (const side of [-1, 1] as const) {
    s.sculptArm(side, {
      upperRgb: red,
      lowerRgb: red,
      cuffRgb: white,
      handRgb: white,
      rShoulder: 0.078,
      rBicep: 0.066,
      rElbow: 0.056,
      rForearm: 0.058,
      rWrist: 0.048,
      handFlag: 0,
      handScale: 1.18,
    });
  }
  // Gambe salopette + scarponi marroni arrotondati
  for (const side of [-1, 1] as const) {
    s.sculptLeg(side, {
      thighRgb: blue,
      shinRgb: blue,
      bootRgb: brown,
      soleRgb: [0.16, 0.09, 0.05],
      rHip: 0.102,
      rThigh: 0.092,
      rKnee: 0.076,
      rCalf: 0.074,
      rAnkle: 0.056,
      bootHeight: 0.14,
    });
  }
  return { s, height: 1.81 };
}

// =========================================================================
// 5. JINX — Arcane (anatomia femminile snella, trecce lunghe ciano, top punk, anfibi)
// =========================================================================
function buildJinx(): { s: Sculpt; height: number } {
  const s = new Sculpt(5);
  const skin: RGB = [0.91, 0.83, 0.81];
  const cyan: RGB = [0.16, 0.68, 0.94];
  const dark: RGB = [0.10, 0.08, 0.14];
  const pink: RGB = [0.92, 0.22, 0.56];
  const purple: RGB = [0.28, 0.14, 0.42];
  const brass: RGB = [0.86, 0.68, 0.26];

  // Torso snello femminile con cuciture nette (pantaloni viola | vita scoperta | crop top nero | spalle)
  s.loft([
    { y: 0.84, rx: 0.166, rz: 0.106, cz: 0.004, rgb: purple, ao: 0.86 },
    { y: 0.96, rx: 0.154, rz: 0.100, cz: 0.002, rgb: purple, ao: 0.92 },
    { y: 0.972, rx: 0.132, rz: 0.088, cz: 0.0, rgb: skin, flag: F_SKIN, ao: 0.88 }, // vita scoperta netta
    { y: 1.155, rx: 0.134, rz: 0.090, cz: -0.002, rgb: skin, flag: F_SKIN, ao: 0.98 },
    { y: 1.164, rx: 0.144, rz: 0.098, cz: -0.004, rgb: dark, ao: 0.92 }, // orlo netto crop top
    {
      y: 1.25, rx: 0.152, rz: 0.108, cz: -0.008, rgb: dark, ao: 0.98,
      shape: (a) => [0, 0, Math.cos(a) > 0.15 ? -0.018 * Math.pow(Math.cos(a), 2) : 0],
    },
    { y: 1.365, rx: 0.162, rz: 0.098, cz: -0.002, rgb: dark, ao: 0.98 },
    { y: 1.375, rx: 0.152, rz: 0.092, cz: 0.0, rgb: skin, flag: F_SKIN, ao: 0.94 }, // spalle scoperte nette
    { y: 1.43, rx: 0.125, rz: 0.078, cz: 0.004, rgb: skin, flag: F_SKIN, ao: 0.95 },
    { y: 1.47, rx: 0.068, rz: 0.066, cz: 0.004, rgb: skin, flag: F_SKIN, ao: 0.90 },
  ], 16, dark, {
    capBottom: true,
    capTop: true,
    weightFn: (p) => {
      const w = Math.round(smoothstep(0.95, 1.13, p[1]) * 255);
      return [BONE.chest, BONE.pelvis, w];
    },
    frontTex: { rect: TILE_RECT.torso, yMin: 1.165, yMax: 1.37, arcCos: 0.30, flag: 0 },
  });

  // Cintura borchiata obliqua con fibbia ottone
  s.loft([
    { y: 0.945, rx: 0.162, rz: 0.106, cz: 0.002, rgb: dark, ao: 0.88 },
    { y: 0.992, rx: 0.160, rz: 0.105, cz: 0.002, rgb: brass, flag: F_SHINY, ao: 0.96 },
  ], 16, brass, { weightFn: () => [BONE.pelvis, BONE.pelvis, 255] });
  s.box(0.055, 0.048, 0.022, 0.03, 0.968, -0.104, BONE.pelvis, brass, undefined, F_SHINY, 0, -0.15, 0.15);

  // Testa femminile scolpita + frangia ciano ribelle + TRECCE LUNGHISSIME ciano con fibbie ottone!
  const topY = s.sculptHead({ yBase: 1.46, scale: [0.90, 0.96, 0.92], skinRgb: skin, jawTaper: 0.72, noseSize: [0.017, 0.024, 0.020] });
  // Chioma ciano + ciuffo laterale
  s.loft([
    { y: 1.56, rx: 0.090, rz: 0.102, cz: 0.012, rgb: cyan, ao: 0.88, shape: (a) => Math.cos(a) > 0.35 ? [0, 0, 0.026 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.65, rx: 0.098, rz: 0.112, cz: 0.008, rgb: cyan, ao: 0.96, shape: (a) => Math.cos(a) > 0.45 ? [0, 0, 0.020 * Math.cos(a)] : [0, 0, 0] },
    { y: 1.71, rx: 0.090, rz: 0.104, cz: 0.006, rgb: cyan, ao: 1.0 },
    { y: 1.755, rx: 0.056, rz: 0.064, cz: 0.004, rgb: cyan, ao: 1.0 },
  ], 14, cyan, { capTop: true, weightFn: () => [BONE.acc, BONE.acc, 255] });
  // Ciuffo ribelle frontale
  s.add(new SphereGeometry(1, 8, 6), BONE.acc, cyan, m4(-0.032, 1.665, -0.095, 0.15, 0.2, 0.35, 0.052, 0.032, 0.028));
  // Due trecce ciano scolpite a nodi lungo la schiena fino alle ginocchia
  for (const side of [-1, 1] as const) {
    const braidRings: Ring[] = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      const y = 1.60 - t * 1.12;
      const cx = side * (0.105 + Math.sin(t * Math.PI * 0.7) * 0.075);
      const cz = 0.085 + t * 0.135;
      const bulge = 1 + 0.18 * Math.sin(k * Math.PI);
      const rad = (0.044 * (1 - t * 0.62)) * bulge;
      braidRings.push({ y, cx, cz, rx: rad, rz: rad * 0.95, rgb: cyan, ao: 0.95 - t * 0.1 });
    }
    s.loft(braidRings.reverse(), 10, cyan, { capBottom: true, capTop: true, weightFn: () => [BONE.acc, BONE.acc, 255] });
    // Fibbia ottone + laccio fucsia su ciascuna treccia
    s.add(new CylinderGeometry(0.044, 0.044, 0.042, 10), BONE.acc, brass, m4(side * 0.165, 1.16, 0.145), undefined, F_SHINY);
    s.add(new CylinderGeometry(0.034, 0.034, 0.036, 10), BONE.acc, pink, m4(side * 0.175, 0.76, 0.185));
  }

  // Braccia snelle: tatuaggio nuvole ciano sulla sinistra + manicotti punk neri + polsini fucsia
  for (const side of [-1, 1] as const) {
    s.sculptArm(side, {
      upperRgb: skin,
      lowerRgb: dark,
      cuffRgb: pink,
      handRgb: skin,
      rShoulder: 0.052,
      rBicep: 0.044,
      rElbow: 0.038,
      rForearm: 0.040,
      rWrist: 0.032,
      upperFlag: F_SKIN,
      lowerFlag: 0,
      handFlag: F_SKIN,
      upperTex: side === -1 ? TILE_RECT.limbs : undefined,
      handScale: 0.90,
    });
  }
  // Gambe snelle asimmetriche viola/righe fucsia + anfibi alti con suola fucsia
  for (const side of [-1, 1] as const) {
    s.sculptLeg(side, {
      thighRgb: side === -1 ? purple : [0.34, 0.12, 0.36],
      shinRgb: side === 1 ? pink : purple,
      bootRgb: dark,
      soleRgb: pink,
      rHip: 0.082,
      rThigh: 0.072,
      rKnee: 0.056,
      rCalf: 0.055,
      rAnkle: 0.042,
      bootHeight: 0.21,
      cylTex: TILE_RECT.limbs,
    });
  }
  return { s, height: Math.max(topY, 1.76) };
}

const builders = [buildSandro, buildSteve, buildMichael, buildMasterChief, buildMario, buildJinx];
const models = builders.map((fn, i) => {
  const { s, height } = fn();
  return { name: SKIN_IDS[i]!, s, height };
});

// ================= IMPACCHETTAMENTO assets/skin.bin =================
const POS_SCALE = 2.2;
const meta: { nome: string; v: number; t: number; alto: number }[] = [];
const chunks: Buffer[] = [];
for (const m of models) {
  const vCount = m.s.verts.length, iCount = m.s.idx.length;
  if (vCount > 65535) throw new Error(`skin ${m.name} supera 65535 vertici (${vCount})`);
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
  meta.push({ nome: m.name, v: vCount, t: iCount, alto: +m.height.toFixed(3) });
  for (const arr of [pos, nor, tint, skin, uv, index]) {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    chunks.push(b);
    const pad = (4 - (b.length % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
  }
  console.log(`skin ${m.name}: ${vCount} vertici, ${Math.round(iCount / 3)} triangoli, alto ${m.height.toFixed(2)}m`);
}
const head = Buffer.from(JSON.stringify({ modelli: meta, posScale: POS_SCALE, pivots: PIVOTS }));
const padH = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length + padH.length);
const outBin = Buffer.concat([size, head, padH, ...chunks]);
writeFileSync('assets/skin.bin', outBin);
console.log(`Scritto assets/skin.bin: ${(outBin.length / 1024).toFixed(1)} KB`);

// ================= ATLANTE assets/skin.webp (1536×1024, 512×512 per skin) =================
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

  // Helper per ombreggiare un volto realistico (guance, orbite, ponte del naso)
  const shadeFace = (t: CanvasRenderingContext2D, base: string, shadow: string, blush: string) => {
    rect(t, base, 0, 0, 256, 256);
    const grad = t.createRadialGradient(128, 126, 20, 128, 130, 150);
    grad.addColorStop(0, 'rgba(255,255,255,0.06)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0)');
    grad.addColorStop(1, shadow);
    rect(t, grad as unknown as string, 0, 0, 256, 256);
    // Guance morbide
    for (const cx of [64, 192]) {
      const b = t.createRadialGradient(cx, 148, 4, cx, 148, 36);
      b.addColorStop(0, blush);
      b.addColorStop(1, 'rgba(0,0,0,0)');
      t.fillStyle = b;
      t.beginPath(); t.arc(cx, 148, 36, 0, Math.PI * 2); t.fill();
    }
  };

  // 0: Sandro (Base Regalgrid)
  tile(0, (t) => {
    shadeFace(t, '#dfa988', 'rgba(85,48,32,0.34)', 'rgba(204,105,86,0.18)');
    // Attaccatura capelli morbida
    const hg = t.createLinearGradient(0, 0, 0, 44);
    hg.addColorStop(0, '#332419'); hg.addColorStop(0.75, '#332419'); hg.addColorStop(1, 'rgba(51,36,25,0)');
    rect(t, hg as unknown as string, 0, 0, 256, 44);
    // Sopracciglia espressive
    t.fillStyle = '#2a1d14';
    t.beginPath(); t.roundRect(68, 88, 38, 9, 4); t.roundRect(150, 88, 38, 9, 4); t.fill();
    // Occhi naturali proporzionati sul volto curvo
    for (const ex of [88, 168]) {
      t.fillStyle = 'rgba(72,44,30,0.28)';
      t.beginPath(); t.ellipse(ex, 114, 19, 11, 0, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#f5f6f8';
      t.beginPath(); t.ellipse(ex, 114, 15, 8.5, 0, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#325166';
      t.beginPath(); t.arc(ex, 114, 7.2, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#0e161d';
      t.beginPath(); t.arc(ex, 114, 3.8, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#ffffff';
      t.beginPath(); t.arc(ex - 2.5, 111.5, 2.2, 0, Math.PI * 2); t.fill();
      t.strokeStyle = '#231710'; t.lineWidth = 2.4;
      t.beginPath(); t.arc(ex, 116, 15, Math.PI * 1.12, Math.PI * 1.88); t.stroke();
    }
    // Ombra naso + barba leggera ben curata + bocca
    t.fillStyle = 'rgba(130,78,54,0.22)';
    t.beginPath(); t.roundRect(117, 118, 22, 38, 10); t.fill();
    const bg = t.createRadialGradient(128, 206, 20, 128, 212, 92);
    bg.addColorStop(0, 'rgba(42,28,18,0.36)'); bg.addColorStop(0.75, 'rgba(42,28,18,0.24)'); bg.addColorStop(1, 'rgba(42,28,18,0)');
    t.fillStyle = bg; t.fillRect(36, 168, 184, 88);
    t.strokeStyle = '#7c3d32'; t.lineWidth = 5; t.lineCap = 'round';
    t.beginPath(); t.moveTo(98, 194); t.quadraticCurveTo(128, 202, 158, 192); t.stroke();

    // Torso: maglione a trama maglia natalizia a rombi (moltiplicato per colore ruolo)
    rect(t, '#c4c4c4', 0, 256, 256, 256);
    // Trama sottile a coste
    t.fillStyle = 'rgba(0,0,0,0.06)';
    for (let x = 0; x < 256; x += 6) t.fillRect(x, 256, 2, 256);
    for (let y = 278; y < 504; y += 64) {
      rect(t, '#efefef', 0, y, 256, 7);
      rect(t, '#9e9e9e', 0, y + 7, 256, 3);
      for (let x = 0; x < 256; x += 48) {
        t.fillStyle = '#ececec';
        t.beginPath(); t.moveTo(x + 24, y + 14); t.lineTo(x + 42, y + 34); t.lineTo(x + 24, y + 54); t.lineTo(x + 6, y + 34); t.closePath(); t.fill();
        t.fillStyle = '#a4a4a4';
        t.beginPath(); t.moveTo(x + 24, y + 25); t.lineTo(x + 32, y + 34); t.lineTo(x + 24, y + 43); t.lineTo(x + 16, y + 34); t.closePath(); t.fill();
      }
    }
    rect(t, '#b8b8b8', 256, 256, 256, 256);
  });

  // 1: Steve (Minecraft pixel-art 8×8 HD nitidissimo!)
  tile(1, (t) => {
    const px = (x0: number, y0: number, grid: string[]) => {
      const s = 32;
      grid.forEach((row, r) => [...row].forEach((ch, c2) => {
        const map: Record<string, string> = {
          H: '#3a2413', h: '#4c301a', S: '#c4926c', s: '#b07e5a', N: '#976547',
          W: '#f4f4f6', E: '#4841a8', M: '#6e3d26', B: '#4e2b17',
          C: '#0eb0bd', c: '#0b939e', D: '#087882',
        };
        rect(t, map[ch] ?? '#000', x0 + c2 * s, y0 + r * s, s + 0.5, s + 0.5);
      }));
    };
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
    rect(t, '#3a2413', 256, 0, 256, 256);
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
    shadeFace(t, '#c79272', 'rgba(72,38,24,0.34)', 'rgba(186,92,78,0.16)');
    rect(t, '#100c0c', 0, 0, 256, 36);
    // Sopracciglia sottili + lenti scure (con riflesso diagonale)
    rect(t, '#151010', 48, 80, 52, 7); rect(t, '#151010', 156, 80, 52, 7);
    rect(t, '#0b0c10', 38, 92, 78, 38); rect(t, '#0b0c10', 140, 92, 78, 38);
    rect(t, '#d8af3e', 114, 102, 28, 6);
    t.strokeStyle = 'rgba(255,255,255,0.42)'; t.lineWidth = 4;
    t.beginPath(); t.moveTo(48, 100); t.lineTo(74, 124); t.moveTo(150, 100); t.lineTo(176, 124); t.stroke();
    // Labbra definite
    t.strokeStyle = '#622726'; t.lineWidth = 6; t.lineCap = 'round';
    t.beginPath(); t.moveTo(96, 194); t.quadraticCurveTo(128, 200, 160, 194); t.stroke();
    // Giacca Thriller rossa in pelle con iconica fascia V nera + cuciture + cerniera oro
    rect(t, '#c61620', 0, 256, 256, 256);
    t.fillStyle = '#111116';
    t.beginPath(); t.moveTo(14, 256); t.lineTo(128, 434); t.lineTo(242, 256); t.lineTo(196, 256); t.lineTo(128, 366); t.lineTo(60, 256); t.closePath(); t.fill();
    rect(t, '#e8bc40', 124, 256, 8, 256);
    t.strokeStyle = '#e8bc40'; t.lineWidth = 3;
    t.beginPath(); t.moveTo(14, 256); t.lineTo(128, 434); t.lineTo(242, 256); t.stroke();
    rect(t, '#101015', 0, 256, 22, 256); rect(t, '#101015', 234, 256, 22, 256);
    rect(t, '#f2f3f6', 256, 256, 256, 256);
  });

  // 3: Master Chief (Spartan-117)
  tile(3, (t) => {
    rect(t, '#465834', 0, 0, 256, 256);
    // Pettorina Mjolnir con pannellature, graffi di battaglia e stencil "117"
    rect(t, '#465834', 0, 256, 256, 256);
    rect(t, '#1c2219', 0, 444, 256, 68);
    // Pannelli sagomati
    t.fillStyle = '#53673e';
    t.beginPath(); t.moveTo(18, 272); t.lineTo(118, 272); t.lineTo(112, 412); t.lineTo(32, 424); t.closePath(); t.fill();
    t.beginPath(); t.moveTo(138, 272); t.lineTo(238, 272); t.lineTo(224, 424); t.lineTo(144, 412); t.closePath(); t.fill();
    t.strokeStyle = '#242d1e'; t.lineWidth = 5;
    t.strokeRect(18, 272, 100, 146); t.strokeRect(138, 272, 100, 146);
    // Stencil bianco "117" ben leggibile sul pettorale alto
    t.fillStyle = 'rgba(232,235,214,0.92)';
    t.font = '900 34px "Arial Black", Impact, sans-serif';
    t.textAlign = 'center';
    t.fillText('117', 176, 330);
    // Graffi metallici
    t.strokeStyle = 'rgba(210,220,210,0.45)'; t.lineWidth = 2;
    t.beginPath(); t.moveTo(42, 310); t.lineTo(86, 336); t.moveTo(58, 378); t.lineTo(94, 366); t.moveTo(156, 294); t.lineTo(210, 314); t.stroke();
    rect(t, '#283220', 256, 256, 256, 256);
  });

  // 4: Mario (cappello M, viso espressivo, salopette cucita)
  tile(4, (t) => {
    shadeFace(t, '#efc29c', 'rgba(120,66,40,0.28)', 'rgba(224,104,88,0.22)');
    // Sopracciglia folte
    t.fillStyle = '#47240f';
    t.beginPath(); t.roundRect(62, 64, 44, 14, 7); t.roundRect(150, 64, 44, 14, 7); t.fill();
    // Occhi azzurri espressivi centrati bene
    for (const ex of [88, 168]) {
      t.fillStyle = '#ffffff';
      t.beginPath(); t.ellipse(ex, 104, 18, 23, 0, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#1b6ce0';
      t.beginPath(); t.ellipse(ex, 107, 11, 15, 0, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#0c0e14';
      t.beginPath(); t.ellipse(ex, 107, 6, 9, 0, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#ffffff';
      t.beginPath(); t.arc(ex - 3.5, 99, 4, 0, Math.PI * 2); t.fill();
    }
    // Baffo scuro sotto il naso + sorriso
    t.fillStyle = '#381a08';
    t.beginPath(); t.roundRect(44, 160, 168, 36, 18); t.fill();
    t.strokeStyle = '#9e3828'; t.lineWidth = 6; t.lineCap = 'round';
    t.beginPath(); t.moveTo(100, 206); t.quadraticCurveTo(128, 220, 156, 206); t.stroke();

    // Emblema "M" rossa su disco bianco (headTop)
    rect(t, '#df1b1b', 256, 0, 256, 256);
    t.fillStyle = '#f8f8fa';
    t.beginPath(); t.arc(384, 128, 110, 0, Math.PI * 2); t.fill();
    t.fillStyle = '#dc1919'; t.font = '900 165px "Arial Black", sans-serif'; t.textAlign = 'center'; t.textBaseline = 'middle';
    t.fillText('M', 384, 138);

    // Torso: salopette blu denim con cuciture gialle e bretelle sopra maglia rossa
    rect(t, '#1744c4', 0, 256, 256, 256);
    rect(t, '#dd1c1c', 0, 256, 256, 66);
    rect(t, '#1744c4', 28, 256, 44, 104); rect(t, '#1744c4', 184, 256, 44, 104);
    t.strokeStyle = 'rgba(255,214,64,0.55)'; t.lineWidth = 3; t.setLineDash([8, 6]);
    t.strokeRect(36, 326, 184, 174);
    t.setLineDash([]);
    t.fillStyle = '#ffd624';
    t.beginPath(); t.arc(50, 344, 16, 0, Math.PI * 2); t.arc(206, 344, 16, 0, Math.PI * 2); t.fill();
    rect(t, '#1236a4', 256, 256, 256, 256);
  });

  // 5: Jinx (Arcane: occhi fucsia luminosi, sorriso malizioso, top X punk, righe e nuvole ciano)
  tile(5, (t) => {
    shadeFace(t, '#edd9d5', 'rgba(92,58,86,0.30)', 'rgba(220,100,150,0.16)');
    rect(t, '#28b0f0', 0, 0, 256, 38);
    // Sopracciglia ciano affilate
    t.strokeStyle = '#1b8ec8'; t.lineWidth = 6; t.lineCap = 'round';
    t.beginPath(); t.moveTo(64, 86); t.lineTo(108, 92); t.moveTo(192, 86); t.lineTo(148, 92); t.stroke();
    // Occhi stile Arcane proporzionati sul volto curvo con iride fucsia
    for (const [ex, tilt] of [[89, 0.08], [167, -0.08]] as const) {
      t.fillStyle = '#110d18';
      t.beginPath(); t.ellipse(ex, 118, 21, 15, tilt, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#f8f5fa';
      t.beginPath(); t.ellipse(ex, 118, 17, 11, tilt, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#ff3692';
      t.beginPath(); t.arc(ex, 119, 9.5, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#180612';
      t.beginPath(); t.arc(ex, 119, 4.5, 0, Math.PI * 2); t.fill();
      t.fillStyle = '#ffffff';
      t.beginPath(); t.arc(ex - 3.2, 115, 3, 0, Math.PI * 2); t.fill();
    }
    // Sorriso sfrontato
    t.strokeStyle = '#9e265a'; t.lineWidth = 6; t.lineCap = 'round';
    t.beginPath(); t.moveTo(92, 188); t.quadraticCurveTo(130, 210, 172, 180); t.stroke();

    // Top punk nero con bretelle a X fucsia e borchia ottone
    rect(t, '#191422', 0, 256, 256, 256);
    t.strokeStyle = '#ff3692'; t.lineWidth = 14;
    t.beginPath(); t.moveTo(18, 268); t.lineTo(238, 492); t.moveTo(238, 268); t.lineTo(18, 492); t.stroke();
    rect(t, '#ddb046', 112, 362, 32, 32);
    // Arti: righe viola/fucsia + nuvole ciano
    rect(t, '#4a2468', 256, 256, 256, 256);
    for (let x = 256; x < 512; x += 34) rect(t, '#e82e82', x, 256, 14, 256);
    t.fillStyle = '#30c4ff';
    for (const [cx, cy] of [[310, 320], [420, 390], [340, 455]] as const) {
      t.beginPath(); t.arc(cx, cy, 20, 0, Math.PI * 2); t.arc(cx + 18, cy - 6, 16, 0, Math.PI * 2); t.arc(cx - 18, cy - 4, 14, 0, Math.PI * 2); t.fill();
    }
  });

  return c.convertToBlob({ type: 'image/webp', quality: 0.92 }).then((b) => new Promise<string>((ok) => {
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
