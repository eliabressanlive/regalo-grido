// Costruisce i 3 modelli ibridi dei Brinati (corpi low-poly anatomici chiusi al 100% + mesh CC0 Quaternius intatte
// ShoulderPads.glb / Crystal1.glb / Crystal3.glb + artigli/cavi/zampogna procedurali) in assets/brinati.bin.
// Uso: node scripts/brinati.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DodecahedronGeometry,
  Float32BufferAttribute, LatheGeometry, Matrix3, Matrix4, Quaternion, SphereGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';

const GLB_DIR = join(tmpdir(), 'brinati-glb');
const BASE_URL = 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/';
mkdirSync(GLB_DIR, { recursive: true });

// Layer in stanze-0/1.webp (SUPS in scripts/pezzi.ts / packages/client/stanze.ts):
// 13: Ice003, 15: Fabric028, 16: pine_bark, 17: snow_02, 22: Metal027
const MAT = { ice: 13, cloth: 15, wood: 16, snow: 17, metal: 22 } as const;

type RGB = [number, number, number];
type P3 = [number, number, number];

function ensureGlb(rel: string): string {
  const name = rel.split('/').pop()!;
  const full = join(GLB_DIR, name);
  if (!existsSync(full) || readFileSync(full).length < 100) {
    execFileSync('curl.exe', ['-sL', '--max-time', '30', '-A', 'regalo-grido/1.0', '-o', full, BASE_URL + rel], { stdio: 'inherit' });
  }
  return full;
}

interface GlbData { json: any; bin: Buffer }
function loadGlb(rel: string): GlbData {
  const buf = readFileSync(ensureGlb(rel));
  const jlen = buf.readUInt32LE(12);
  return { json: JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8')), bin: buf.subarray(28 + jlen) };
}

function readAcc(glb: GlbData, idx: number): { count: number; data: Float32Array } {
  const a = glb.json.accessors[idx];
  const v = glb.json.bufferViews[a.bufferView];
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type as 'VEC3']!;
  const bytes = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType as 5126]!;
  const stride = v.byteStride ?? bytes * size;
  const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) {
    const o = at + i * stride + k * bytes;
    out[i * size + k] = bytes === 4
      ? (a.componentType === 5126 ? glb.bin.readFloatLE(o) : glb.bin.readUInt32LE(o))
      : bytes === 2 ? glb.bin.readUInt16LE(o) : glb.bin[o]!;
  }
  return { count: a.count, data: out };
}

function nodeLocalMat(n: any): Matrix4 {
  if (n.matrix) return new Matrix4().fromArray(n.matrix);
  return new Matrix4().compose(
    new Vector3(...(n.translation ?? [0, 0, 0])),
    new Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
    new Vector3(...(n.scale ?? [1, 1, 1])),
  );
}

/** Estrae una mesh statica CC0 Quaternius intatta (non decimata!), centrata e scalata a max dim = targetSize. */
function extractStaticGlb(rel: string, targetSize: number): BufferGeometry {
  const glb = loadGlb(rel);
  const nodes: any[] = glb.json.nodes;
  const parents = new Map<number, number>();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c: number) => parents.set(c, i)));
  const cache: (Matrix4 | undefined)[] = new Array(nodes.length);
  const world = (i: number): Matrix4 => cache[i] ??= parents.has(i) ? world(parents.get(i)!).clone().multiply(nodeLocalMat(nodes[i])) : nodeLocalMat(nodes[i]);

  const pos: number[] = [], nor: number[] = [];
  const v = new Vector3(), k = new Vector3();
  for (let ni = 0; ni < nodes.length; ni++) {
    const node = nodes[ni];
    if (node.mesh === undefined) continue;
    const wm = world(ni);
    const nm = new Matrix3().getNormalMatrix(wm);
    for (const p of glb.json.meshes[node.mesh].primitives) {
      const pa = readAcc(glb, p.attributes.POSITION);
      const na = readAcc(glb, p.attributes.NORMAL);
      const ia = readAcc(glb, p.indices);
      for (let i = 0; i < ia.count; i++) {
        const vi = Math.round(ia.data[i]!);
        v.set(pa.data[vi * 3]!, pa.data[vi * 3 + 1]!, pa.data[vi * 3 + 2]!).applyMatrix4(wm);
        k.set(na.data[vi * 3]!, na.data[vi * 3 + 1]!, na.data[vi * 3 + 2]!).applyMatrix3(nm).normalize();
        pos.push(v.x, v.y, v.z);
        nor.push(k.x, k.y, k.z);
      }
    }
  }
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) {
    min[c] = Math.min(min[c]!, pos[i + c]!);
    max[c] = Math.max(max[c]!, pos[i + c]!);
  }
  const span = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) || 1;
  const s = targetSize / span;
  const mid = [(min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) pos[i + c] = (pos[i + c]! - mid[c]!) * s;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return g;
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
  b0: number; b1: number; w0: number; mat: number;
}

class Sculpt {
  verts: Vert[] = [];
  idx: number[] = [];

  add(raw: BufferGeometry, b0: number, mat: number, rgb: RGB, ao = 1, xform?: Matrix4, b1 = b0, w0 = 255): void {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (xform) g.applyMatrix4(xform);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const start = this.verts.length;
    for (let i = 0; i < pos.count; i++) {
      this.verts.push({
        px: pos.getX(i), py: pos.getY(i), pz: pos.getZ(i),
        nx: nor.getX(i), ny: nor.getY(i), nz: nor.getZ(i),
        r: rgb[0], g: rgb[1], b: rgb[2], a: ao,
        b0, b1, w0, mat,
      });
    }
    for (let i = 0; i < pos.count; i++) this.idx.push(start + i);
  }

  /** Segmento anatomico tra `a` e `b` (tipicamente verticale lungo -Y) con sfera giunto opzionale. */
  limb(a: P3, b: P3, rTop: number, rBot: number, segs: number, bone: number, mat: number, rgb: RGB, ao = 1, sz = 1.0): void {
    const va = new Vector3(...a), vb = new Vector3(...b);
    const len = va.distanceTo(vb);
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    const dir = vb.clone().sub(va).normalize();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), dir);
    const xform = new Matrix4().compose(mid, q, new Vector3(1, 1, sz));
    this.add(new CylinderGeometry(rTop, rBot, len, segs, 1, false), bone, mat, rgb, ao, xform);
  }

  /** Sfera anatomica al giunto (copre eventuali pieghe). */
  joint(p: P3, rx: number, ry: number, rz: number, bone: number, mat: number, rgb: RGB, ao = 1, wSeg = 5, hSeg = 3, b1 = bone, w0 = 255): void {
    this.add(new SphereGeometry(1, wSeg, hSeg), bone, mat, rgb, ao, m4(p[0], p[1], p[2], 0, 0, 0, rx, ry, rz), b1, w0);
  }

  /** Torso tornito da un profilo [raggio, y] schiacciato su Z per forma naturale. */
  torsoProfile(profile: [number, number][], yBase: number, sz: number, segs: number, bone: number, mat: number, rgb: RGB, ao = 1): void {
    const pts = profile.map(([r, y]) => new Vector2(Math.max(0.001, r), y));
    this.add(new LatheGeometry(pts, segs), bone, mat, rgb, ao, m4(0, yBase, 0, 0, 0, 0, 1, 1, sz));
  }

  /** Stivale solido con pianta piatta a y = 0. */
  boot(x: number, ankleY: number, w: number, h: number, len: number, bone: number, mat: number, rgb: RGB): void {
    this.add(new BoxGeometry(w, h, len), bone, mat, rgb, 0.84, m4(x, h / 2, -len * 0.22));
    // Punta rastremata
    this.add(new BoxGeometry(w * 0.86, h * 0.68, len * 0.35), bone, mat, rgb, 0.88, m4(x, h * 0.34, -len * 0.66));
    // Gambale che si unisce allo stinco
    if (ankleY > h) {
      this.limb([x, ankleY, 0], [x, h * 0.65, 0], w * 0.44, w * 0.48, 6, bone, mat, rgb, 0.86);
    }
  }

  claws(bone: number, hand: P3, count: number, len: number, width: number, rgb: RGB): void {
    const cone = new ConeGeometry(width, len, 4);
    for (let i = 0; i < count; i++) {
      const dx = (i - (count - 1) / 2) * width * 1.9;
      this.add(cone, bone, MAT.ice, rgb, 1.0, m4(hand[0] + dx, hand[1] - len * 0.42, hand[2] - 0.015, Math.PI * 0.92, 0, dx * 2.0));
    }
  }

  garland(bone: number, y0: number, y1: number, rx: number, rz: number, turns: number, rgb: RGB): void {
    const pts: Vector3[] = [];
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const a = f * Math.PI * 2 * turns;
      pts.push(new Vector3(Math.cos(a) * rx, y0 + (y1 - y0) * f, Math.sin(a) * rz));
    }
    this.add(new TubeGeometry(new CatmullRomCurve3(pts), 10, 0.011, 3, false), bone, MAT.metal, rgb, 0.85);
  }
}

function applyVertexAo(verts: Vert[], height: number): void {
  for (const v of verts) {
    const h = v.py / Math.max(0.1, height);
    let ao = 0.72 + 0.28 * Math.min(1, h * 1.25);
    if (v.b0 === 0 && v.ny < -0.3) ao *= 0.82;
    if ((v.b0 === 2 || v.b0 === 4) && Math.abs(v.px) < 0.2) ao *= 0.88;
    if (v.b0 === 1 && v.ny < -0.35) ao *= 0.82;
    if (v.mat === MAT.ice || v.mat === MAT.snow) ao = Math.min(1, ao * 1.06);
    v.a = Math.max(0.5, Math.min(1, ao * v.a));
  }
}

const crystal1 = extractStaticGlb('rpg_items_pack/Crystal1.glb', 0.34);
const crystal3 = extractStaticGlb('rpg_items_pack/Crystal3.glb', 0.30);
const shoulderPads = extractStaticGlb('single_knight_pack/ShoulderPads.glb', 0.72);

// Convenzione ossa canoniche (11):
// 0 torso, 1 head, 2 upperArmL(-X), 3 lowerArmL(-X), 4 upperArmR(+X), 5 lowerArmR(+X),
// 6 thighL(-X), 7 shinL(-X), 8 thighR(+X), 9 shinR(+X), 10 prop

interface ModelOut { name: string; verts: Vert[]; idx: number[]; pivots: P3[] }
const models: ModelOut[] = [];

// ================= 1. BRINATO (base, 1.76 m) =================
{
  const s = new Sculpt();
  const coat: RGB = [0.24, 0.38, 0.54];
  const frost: RGB = [0.56, 0.74, 0.9];
  const ice: RGB = [0.46, 0.78, 1.02];
  const dark: RGB = [0.14, 0.24, 0.36];
  const bootCol: RGB = [0.18, 0.26, 0.36];

  const pivots: P3[] = [
    [0, 0.90, 0],     // 0 torso
    [0, 1.48, 0],     // 1 head/neck
    [-0.24, 1.38, 0], // 2 upperArmL
    [-0.26, 1.08, 0], // 3 lowerArmL
    [0.24, 1.38, 0],  // 4 upperArmR
    [0.26, 1.08, 0],  // 5 lowerArmR
    [-0.12, 0.88, 0], // 6 thighL
    [-0.12, 0.48, 0], // 7 shinL
    [0.12, 0.88, 0],  // 8 thighR
    [0.12, 0.48, 0],  // 9 shinR
    [-0.22, 1.15, -0.14], // 10 prop (inutilizzato)
  ];

  // Torso robusto con cappotto invernale ghiacciato e falda sui fianchi
  s.torsoProfile([
    [0.001, -0.10], [0.21, -0.09], [0.20, 0.02], [0.175, 0.16], [0.215, 0.36],
    [0.235, 0.52], [0.16, 0.60], [0.09, 0.63], [0.001, 0.64],
  ], 0.86, 0.68, 7, 0, MAT.cloth, coat, 0.96);
  // Bordo innevato sul petto e spalle
  s.joint([0, 1.41, 0.01], 0.24, 0.09, 0.16, 0, MAT.snow, frost, 1.0, 6, 3);
  // Cintura/fasciatura
  s.add(new CylinderGeometry(0.186, 0.19, 0.075, 6), 0, MAT.metal, [0.34, 0.38, 0.44], 0.9, m4(0, 0.96, 0, 0, 0, 0, 1, 1, 0.72));

  // Testa/elmo ghiacciato senza volto + visiera scura incavata + cresta brina
  s.limb([0, 1.44, 0], [0, 1.54, 0], 0.068, 0.08, 5, 1, MAT.ice, dark, 0.82);
  s.add(new DodecahedronGeometry(0.135, 0), 1, MAT.snow, frost, 0.98, m4(0, 1.63, -0.01, 0, 0, 0, 0.95, 1.15, 1.05));
  s.add(new BoxGeometry(0.16, 0.055, 0.05), 1, MAT.metal, [0.08, 0.14, 0.22], 0.7, m4(0, 1.635, -0.125));
  // Cristallo sul capo (CC0 Quaternius intatto)
  s.add(crystal3, 1, MAT.ice, [0.64, 0.9, 1.1], 1.0, m4(0.05, 1.77, 0.03, 0.22, 0.2, -0.28, 0.48, 0.56, 0.48));

  // Braccia (pendono esattamente lungo -Y)
  for (const [side, uB, lB, up, el] of [[-1, 2, 3, pivots[2]!, pivots[3]!], [1, 4, 5, pivots[4]!, pivots[5]!]] as const) {
    const wrist: P3 = [el[0] + side * 0.01, 0.80, -0.01];
    s.joint(up, 0.085, 0.085, 0.08, uB, MAT.snow, frost, 0.95, 5, 3, 0, 190);
    s.limb(up, el, 0.072, 0.062, 5, uB, MAT.cloth, coat, 0.92);
    s.joint(el, 0.064, 0.064, 0.062, lB, MAT.ice, ice, 0.92, 5, 3, uB, 170);
    s.limb(el, wrist, 0.06, 0.048, 5, lB, MAT.ice, ice, 0.94);
    s.joint(wrist, 0.052, 0.062, 0.046, lB, MAT.snow, frost, 0.95, 5, 3);
    s.claws(lB, [wrist[0], wrist[1] - 0.03, wrist[2]], 3, 0.14, 0.016, [0.7, 0.92, 1.14]);
  }

  // Gambe robuste (pendono esattamente lungo -Y fino agli stivali piatti a y = 0)
  for (const [side, tB, sB, hip, knee] of [[-1, 6, 7, pivots[6]!, pivots[7]!], [1, 8, 9, pivots[8]!, pivots[9]!]] as const) {
    const ankle: P3 = [knee[0], 0.10, 0];
    s.joint(hip, 0.095, 0.10, 0.095, tB, MAT.cloth, dark, 0.88, 5, 3, 0, 195);
    s.limb(hip, knee, 0.092, 0.074, 5, tB, MAT.cloth, dark, 0.9);
    s.joint(knee, 0.075, 0.078, 0.076, sB, MAT.snow, frost, 0.92, 5, 3, tB, 165);
    s.limb(knee, ankle, 0.072, 0.058, 5, sB, MAT.cloth, bootCol, 0.9);
    s.boot(side * 0.12, 0.12, 0.125, 0.10, 0.24, sB, MAT.snow, [0.28, 0.4, 0.52]);
  }

  // Cristalli CC0 Quaternius intatti su spalla destra, schiena e avambraccio
  s.add(crystal1, 0, MAT.ice, [0.58, 0.88, 1.08], 1.0, m4(0.22, 1.44, 0.05, 0.3, 0.4, -0.5, 0.82, 1.0, 0.82));
  s.add(crystal3, 0, MAT.ice, [0.54, 0.86, 1.06], 1.0, m4(-0.08, 1.28, 0.16, 0.6, 0.1, 0.22, 0.72, 0.94, 0.72));
  s.add(crystal3, 5, MAT.ice, [0.6, 0.9, 1.08], 1.0, m4(0.32, 0.96, 0.02, 0.2, 0, -0.6, 0.42, 0.52, 0.42));
  s.garland(0, 0.95, 1.38, 0.225, 0.165, 1.35, [0.2, 0.24, 0.28]);

  applyVertexAo(s.verts, 1.76);
  models.push({ name: 'brinato', verts: s.verts, idx: s.idx, pivots });
}

// ================= 2. FOLATA (snello/predatorio, 1.60 m) =================
{
  const s = new Sculpt();
  const bodyIce: RGB = [0.46, 0.78, 1.06];
  const frost: RGB = [0.72, 0.92, 1.12];
  const deepIce: RGB = [0.22, 0.46, 0.72];

  const pivots: P3[] = [
    [0, 0.82, 0],     // 0 torso
    [0, 1.34, -0.04], // 1 head/neck (protesa in avanti)
    [-0.19, 1.26, 0], // 2 upperArmL
    [-0.21, 0.98, 0], // 3 lowerArmL
    [0.19, 1.26, 0],  // 4 upperArmR
    [0.21, 0.98, 0],  // 5 lowerArmR
    [-0.09, 0.80, 0], // 6 thighL
    [-0.09, 0.44, 0], // 7 shinL
    [0.09, 0.80, 0],  // 8 thighR
    [0.09, 0.44, 0],  // 9 shinR
    [-0.20, 1.05, -0.14], // 10 prop
  ];

  // Torso scarno e affusolato (vita stretta, petto a cuneo)
  s.torsoProfile([
    [0.001, -0.08], [0.135, -0.07], [0.115, 0.08], [0.11, 0.20], [0.165, 0.36],
    [0.18, 0.46], [0.125, 0.54], [0.065, 0.58], [0.001, 0.59],
  ], 0.78, 0.72, 6, 0, MAT.ice, bodyIce, 1.0);

  // Testa affilata e sporgente con visiera sottile
  s.limb([0, 1.30, -0.02], [0, 1.40, -0.05], 0.05, 0.062, 5, 1, MAT.ice, deepIce, 0.85);
  s.add(new DodecahedronGeometry(0.115, 0), 1, MAT.snow, frost, 1.0, m4(0, 1.47, -0.07, 0.28, 0, 0, 0.82, 1.12, 1.28));
  s.add(new BoxGeometry(0.12, 0.042, 0.04), 1, MAT.metal, [0.08, 0.16, 0.26], 0.72, m4(0, 1.48, -0.18));
  // Spine dorsali/nuca CC0 Quaternius rivolte all'indietro
  s.add(crystal3, 1, MAT.snow, [0.76, 0.96, 1.16], 1.0, m4(0, 1.54, 0.06, 1.18, 0, 0, 0.4, 0.82, 0.4));
  s.add(crystal3, 0, MAT.ice, [0.7, 0.96, 1.16], 1.0, m4(0, 1.20, 0.14, 1.05, 0, 0, 0.48, 1.12, 0.48));
  s.add(crystal3, 0, MAT.ice, [0.64, 0.92, 1.14], 1.0, m4(-0.08, 1.04, 0.12, 1.15, 0.15, 0.28, 0.38, 0.9, 0.38));
  s.add(crystal3, 0, MAT.ice, [0.64, 0.92, 1.14], 1.0, m4(0.08, 1.04, 0.12, 1.15, -0.15, -0.28, 0.38, 0.9, 0.38));

  // Braccia snelle ma con avambracci lunghi e lame cristalline
  for (const [side, uB, lB, up, el] of [[-1, 2, 3, pivots[2]!, pivots[3]!], [1, 4, 5, pivots[4]!, pivots[5]!]] as const) {
    const wrist: P3 = [el[0] + side * 0.01, 0.66, -0.02];
    s.joint(up, 0.062, 0.062, 0.06, uB, MAT.snow, frost, 0.96, 5, 3, 0, 190);
    s.limb(up, el, 0.05, 0.044, 5, uB, MAT.ice, deepIce, 0.95);
    s.joint(el, 0.05, 0.05, 0.05, lB, MAT.snow, frost, 0.95, 5, 3, uB, 165);
    s.limb(el, wrist, 0.046, 0.038, 5, lB, MAT.ice, bodyIce, 0.98);
    // Spina sul gomito rivolta indietro
    s.add(crystal3, lB, MAT.ice, [0.7, 0.95, 1.15], 1.0, m4(el[0] + side * 0.02, el[1] + 0.03, el[2] + 0.08, 1.25, 0, -side * 0.25, 0.24, 0.46, 0.24));
    // Lame/artigli lunghi
    s.claws(lB, wrist, 3, 0.24, 0.019, [0.76, 0.96, 1.2]);
  }

  // Gambe agili e affusolate
  for (const [side, tB, sB, hip, knee] of [[-1, 6, 7, pivots[6]!, pivots[7]!], [1, 8, 9, pivots[8]!, pivots[9]!]] as const) {
    const ankle: P3 = [knee[0], 0.08, 0];
    s.joint(hip, 0.072, 0.076, 0.072, tB, MAT.ice, deepIce, 0.9, 5, 3, 0, 195);
    s.limb(hip, knee, 0.068, 0.05, 5, tB, MAT.ice, deepIce, 0.94);
    s.joint(knee, 0.052, 0.056, 0.052, sB, MAT.snow, frost, 0.96, 5, 3, tB, 165);
    s.limb(knee, ankle, 0.05, 0.038, 5, sB, MAT.ice, bodyIce, 0.96);
    s.boot(side * 0.09, 0.10, 0.095, 0.08, 0.20, sB, MAT.snow, frost);
  }

  s.garland(0, 0.86, 1.24, 0.165, 0.135, 1.15, [0.22, 0.3, 0.4]);

  applyVertexAo(s.verts, 1.60);
  models.push({ name: 'folata', verts: s.verts, idx: s.idx, pivots });
}

// ================= 3. ZAMPOGNARO (colosso con zampogna, 2.05 m) =================
{
  const s = new Sculpt();
  const coat: RGB = [0.16, 0.24, 0.34];
  const snow: RGB = [0.58, 0.72, 0.86];
  const ice: RGB = [0.38, 0.62, 0.82];
  const wood: RGB = [0.42, 0.28, 0.18];
  const brass: RGB = [0.78, 0.56, 0.24];
  const bag: RGB = [0.38, 0.24, 0.18];

  const pivots: P3[] = [
    [0, 1.02, 0],     // 0 torso
    [0, 1.72, 0],     // 1 head/neck
    [-0.31, 1.60, 0], // 2 upperArmL
    [-0.34, 1.24, 0], // 3 lowerArmL
    [0.31, 1.60, 0],  // 4 upperArmR
    [0.34, 1.24, 0],  // 5 lowerArmR
    [-0.16, 0.98, 0], // 6 thighL
    [-0.16, 0.54, 0], // 7 shinL
    [0.16, 0.98, 0],  // 8 thighR
    [0.16, 0.54, 0],  // 9 shinR
    [-0.22, 1.28, -0.22], // 10 prop (zampogna sul lato sinistro anteriore)
  ];

  // Torso massiccio + mantello/cappa larga + cintura spessa
  s.torsoProfile([
    [0.001, -0.14], [0.27, -0.12], [0.255, 0.04], [0.245, 0.22], [0.295, 0.44],
    [0.315, 0.62], [0.22, 0.70], [0.12, 0.74], [0.001, 0.75],
  ], 0.98, 0.76, 8, 0, MAT.cloth, coat, 0.96);
  s.add(new CylinderGeometry(0.255, 0.265, 0.10, 7), 0, MAT.metal, [0.46, 0.36, 0.2], 0.92, m4(0, 1.08, 0, 0, 0, 0, 1, 1, 0.78));

  // Spallacci CC0 Quaternius INTATTI (96 tri!) appoggiati sulle spalle larghe
  s.add(shoulderPads, 0, MAT.snow, snow, 0.98, m4(0, 1.62, 0.01, 0, 0, 0, 1.2, 1.25, 1.2));
  // Grandi cristalli CC0 Quaternius sulle spalle
  s.add(crystal3, 0, MAT.ice, [0.58, 0.84, 1.04], 1.0, m4(0.38, 1.72, 0.05, 0.18, 0.3, -0.5, 0.85, 1.12, 0.85));
  s.add(crystal3, 0, MAT.ice, [0.58, 0.84, 1.04], 1.0, m4(-0.38, 1.72, 0.06, 0.15, -0.3, 0.55, 0.74, 0.94, 0.74));

  // Testa massiccia con elmo ghiacciato + visiera ambra/scura + corona di cristalli CC0
  s.limb([0, 1.68, 0], [0, 1.80, 0], 0.09, 0.105, 5, 1, MAT.cloth, coat, 0.82);
  s.add(new DodecahedronGeometry(0.155, 0), 1, MAT.snow, snow, 0.98, m4(0, 1.88, -0.01, 0, 0, 0, 0.98, 1.12, 1.05));
  s.add(new BoxGeometry(0.185, 0.065, 0.055), 1, MAT.metal, [0.16, 0.12, 0.08], 0.72, m4(0, 1.89, -0.145));
  s.add(crystal1, 1, MAT.ice, [0.84, 0.62, 0.3], 1.0, m4(0, 2.04, 0.02, 0.1, 0.2, 0, 0.65, 0.8, 0.65));

  // Braccia possenti (pendono lungo -Y); la destra ha un guanto corazzato pesante con artigli
  for (const [side, uB, lB, up, el] of [[-1, 2, 3, pivots[2]!, pivots[3]!], [1, 4, 5, pivots[4]!, pivots[5]!]] as const) {
    const wrist: P3 = [el[0] + side * 0.02, 0.90, -0.01];
    s.joint(up, 0.11, 0.11, 0.105, uB, MAT.snow, snow, 0.95, 5, 3, 0, 190);
    s.limb(up, el, 0.095, 0.082, 5, uB, MAT.cloth, coat, 0.92);
    s.joint(el, 0.082, 0.082, 0.08, lB, MAT.ice, ice, 0.92, 5, 3, uB, 170);
    s.limb(el, wrist, 0.082, 0.068, 5, lB, MAT.cloth, coat, 0.92);
    if (side === 1) {
      s.add(new BoxGeometry(0.16, 0.18, 0.16), lB, MAT.snow, snow, 0.96, m4(wrist[0], wrist[1] - 0.04, wrist[2] - 0.01));
      s.claws(lB, [wrist[0], wrist[1] - 0.11, wrist[2]], 3, 0.16, 0.022, [0.74, 0.92, 1.12]);
    } else {
      s.joint(wrist, 0.07, 0.075, 0.062, lB, MAT.snow, snow, 0.95, 5, 3);
    }
  }

  // Gambe pesanti (stivali larghi e piatti a y = 0)
  for (const [side, tB, sB, hip, knee] of [[-1, 6, 7, pivots[6]!, pivots[7]!], [1, 8, 9, pivots[8]!, pivots[9]!]] as const) {
    const ankle: P3 = [knee[0], 0.12, 0];
    s.joint(hip, 0.125, 0.13, 0.125, tB, MAT.cloth, coat, 0.88, 5, 3, 0, 195);
    s.limb(hip, knee, 0.122, 0.098, 5, tB, MAT.cloth, coat, 0.9);
    s.joint(knee, 0.10, 0.10, 0.10, sB, MAT.snow, snow, 0.92, 5, 3, tB, 165);
    s.limb(knee, ankle, 0.095, 0.078, 5, sB, MAT.cloth, [0.14, 0.2, 0.28], 0.9);
    s.boot(side * 0.16, 0.14, 0.165, 0.12, 0.30, sB, MAT.snow, [0.24, 0.34, 0.44]);
  }

  // Zampogna ghiacciata (bone 10): otre rigonfio + fascia neve + 3 canne bordone + ghiere ottone + canna melodica + cristallo
  const [px, py, pz] = pivots[10]!;
  s.add(new SphereGeometry(0.19, 7, 4), 10, MAT.cloth, bag, 0.94, m4(px, py, pz, 0.15, 0.25, -0.2, 1.15, 0.88, 0.82));
  s.add(new SphereGeometry(0.19, 6, 3), 10, MAT.snow, snow, 1.0, m4(px - 0.02, py + 0.06, pz - 0.01, 0.15, 0.25, -0.2, 0.96, 0.46, 0.78));
  const pipes: [number, number, number, number, number, number][] = [
    [-0.14, 0.56, 0.24, -0.18, 0.82, 0.026],
    [-0.24, 0.46, 0.22, -0.34, 0.66, 0.022],
    [-0.04, 0.40, 0.26, -0.02, 0.54, 0.02],
  ];
  for (const [dx, dy, dz, rx, len, rad] of pipes) {
    const cx = px + dx * 0.5, cy = py + dy, cz = pz + dz;
    const tiltZ = -dx * 1.15;
    s.add(new CylinderGeometry(rad * 1.25, rad * 0.85, len, 6), 10, MAT.wood, wood, 0.95, m4(cx, cy, cz, rx, 0, tiltZ));
    s.add(new CylinderGeometry(rad * 1.48, rad * 1.38, 0.06, 6), 10, MAT.metal, brass, 1.0, m4(cx - Math.sin(tiltZ) * (len * 0.42), cy + Math.cos(tiltZ) * (len * 0.42), cz + Math.sin(rx) * (len * 0.42), rx, 0, tiltZ));
  }
  s.add(new CylinderGeometry(0.016, 0.03, 0.42, 6), 10, MAT.wood, wood, 0.95, m4(px + 0.16, py + 0.05, pz - 0.18, 1.12, 0.35, -0.25));
  s.add(crystal3, 10, MAT.ice, [0.68, 0.88, 1.08], 1.0, m4(px - 0.12, py + 0.48, pz + 0.14, 0.3, 0.2, 0.4, 0.4, 0.5, 0.4));

  s.garland(0, 1.12, 1.66, 0.31, 0.24, 1.5, [0.3, 0.24, 0.16]);

  applyVertexAo(s.verts, 2.05);
  models.push({ name: 'zampognaro', verts: s.verts, idx: s.idx, pivots });
}

// ================= IMPACCHETTAMENTO assets/brinati.bin =================
const metaModels: { nome: string; v: number; t: number; pivots: P3[] }[] = [];
const chunks: Buffer[] = [];
const POS_SCALE = 2.5;
const UV_TILE = 0.45;

for (const m of models) {
  const vCount = m.verts.length;
  const iCount = m.idx.length;
  const pos = new Int16Array(vCount * 4);
  const nor = new Int8Array(vCount * 4);
  const tint = new Uint8Array(vCount * 4);
  const skin = new Uint8Array(vCount * 4);
  const uv = new Int16Array(vCount * 2);
  const index = new Uint16Array(m.idx);

  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const v = m.verts[i]!;
    minX = Math.min(minX, v.px); maxX = Math.max(maxX, v.px);
    minY = Math.min(minY, v.py); maxY = Math.max(maxY, v.py);
    minZ = Math.min(minZ, v.pz); maxZ = Math.max(maxZ, v.pz);
    const q = (val: number) => Math.max(-32767, Math.min(32767, Math.round((val / POS_SCALE) * 32767)));
    pos[i * 4] = q(v.px); pos[i * 4 + 1] = q(v.py); pos[i * 4 + 2] = q(v.pz); pos[i * 4 + 3] = 32767;
    const nq = (val: number) => Math.max(-127, Math.min(127, Math.round(val * 127)));
    nor[i * 4] = nq(v.nx); nor[i * 4 + 1] = nq(v.ny); nor[i * 4 + 2] = nq(v.nz); nor[i * 4 + 3] = 0;
    const cq = (val: number) => Math.max(0, Math.min(255, Math.round(val * 255)));
    tint[i * 4] = cq(v.r); tint[i * 4 + 1] = cq(v.g); tint[i * 4 + 2] = cq(v.b); tint[i * 4 + 3] = cq(v.a);
    skin[i * 4] = v.b0; skin[i * 4 + 1] = v.b1; skin[i * 4 + 2] = v.w0; skin[i * 4 + 3] = v.mat;
    const ax = Math.abs(v.nx), ay = Math.abs(v.ny), az = Math.abs(v.nz);
    const u = (ax >= ay && ax >= az ? v.pz : v.px) / UV_TILE;
    const w = (ay >= ax && ay >= az ? v.pz : v.py) / UV_TILE;
    uv[i * 2] = Math.max(-32767, Math.min(32767, Math.round(u * 4096)));
    uv[i * 2 + 1] = Math.max(-32767, Math.min(32767, Math.round(w * 4096)));
  }

  metaModels.push({ nome: m.name, v: vCount, t: iCount, pivots: m.pivots });
  for (const arr of [pos, nor, tint, skin, uv, index]) {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    chunks.push(b);
    const pad = (4 - (b.length % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
  }
  console.log(`${m.name}: ${vCount} vertici, ${iCount / 3} triangoli, bbox x[${minX.toFixed(2)},${maxX.toFixed(2)}] y[${minY.toFixed(2)},${maxY.toFixed(2)}] z[${minZ.toFixed(2)},${maxZ.toFixed(2)}]`);
  console.log(`  PIVOTS_${m.name.toUpperCase()}:`, JSON.stringify(m.pivots));
}

const head = Buffer.from(JSON.stringify({ modelli: metaModels, posScale: POS_SCALE, uvScale: 4096 }));
const padH = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length + padH.length);
const out = Buffer.concat([size, head, padH, ...chunks]);
writeFileSync('assets/brinati.bin', out);
console.log(`Scritto assets/brinati.bin: ${(out.length / 1024).toFixed(1)} KB`);
