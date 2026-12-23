// Cottura dei Brinati: rumori, impaginazione delle UV, ombre raccolte, colore e normali di ogni punto dell'atlante.
// @ts-expect-error senza dichiarazioni di tipo
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { add, clamp, cross, norm, step, sub, type V3 } from './corpo.ts';

// ---- Rumori ----
const PERM = new Uint8Array(512);
{
  const q = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255, s = 1234567; i > 0; i--) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const j = (s >>> 8) % (i + 1); [q[i], q[j]] = [q[j]!, q[i]!]; }
  for (let i = 0; i < 512; i++) PERM[i] = q[i & 255]!;
}
/** Numeri a caso ripetibili. */
export function dice(seed: number): () => number { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const slope = (h: number, x: number, y: number, z: number) => { const g = h & 15, u = g < 8 ? x : y, v = g < 4 ? y : g === 12 || g === 14 ? x : z; return (g & 1 ? -u : u) + (g & 2 ? -v : v); };
/** Rumore di Perlin, circa tra -1 e 1. */
export function noise(x: number, y: number, z: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), a = X & 255, b = Y & 255, c = Z & 255;
  x -= X; y -= Y; z -= Z;
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10);
  const A = PERM[a]! + b, AA = PERM[A & 255]! + c, AB = PERM[(A + 1) & 255]! + c, B = PERM[(a + 1) & 255]! + b, BA = PERM[B & 255]! + c, BB = PERM[(B + 1) & 255]! + c;
  const x1 = slope(PERM[AA & 511]!, x, y, z), x2 = slope(PERM[BA & 511]!, x - 1, y, z), x3 = slope(PERM[AB & 511]!, x, y - 1, z), x4 = slope(PERM[BB & 511]!, x - 1, y - 1, z);
  const x5 = slope(PERM[(AA + 1) & 511]!, x, y, z - 1), x6 = slope(PERM[(BA + 1) & 511]!, x - 1, y, z - 1), x7 = slope(PERM[(AB + 1) & 511]!, x, y - 1, z - 1), x8 = slope(PERM[(BB + 1) & 511]!, x - 1, y - 1, z - 1);
  const y1 = x1 + (x2 - x1) * u, y2 = x3 + (x4 - x3) * u, y3 = x5 + (x6 - x5) * u, y4 = x7 + (x8 - x7) * u, z1 = y1 + (y2 - y1) * v, z2 = y3 + (y4 - y3) * v;
  return z1 + (z2 - z1) * w;
}
export function fbm(x: number, y: number, z: number, oct = 4): number { let s = 0, a = 0.5; for (; oct > 0; oct--) { s += a * noise(x, y, z); a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 + 5.7; z = z * 2.03 + 9.2; } return s; }
/** Creste dove il rumore passa per zero: 1 sulla linea, verso 0 lontano. */
export function ridged(x: number, y: number, z: number, oct = 3): number { let s = 0, a = 0.5, n = 0; for (; oct > 0; oct--) { const r = 1 - Math.abs(noise(x, y, z)) * 1.6; s += a * r * r; n += a; a *= 0.5; x = x * 2.1 + 3.3; y = y * 2.1 + 7.9; z = z * 2.1 + 1.7; } return clamp(s / n); }
const cell = { near: 0, next: 0, id: 0 };
/** Celle di Worley: distanza dal seme più vicino, dal secondo, e un numero a caso per cella. L'oggetto è riusato. */
export function cells(x: number, y: number, z: number): typeof cell {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  let near = 9, next = 9, id = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const h = PERM[(PERM[(PERM[(X + i) & 255]! + Y + j) & 255]! + Z + k) & 255]!, h2 = PERM[h + 37]!, h3 = PERM[h + 91]!;
    const dx = X + i + h / 255 - x, dy = Y + j + h2 / 255 - y, dz = Z + k + h3 / 255 - z, d = dx * dx + dy * dy + dz * dz;
    if (d < near) { next = near; near = d; id = PERM[h + 151]! / 255; } else if (d < next) next = d;
  }
  cell.near = Math.sqrt(near); cell.next = Math.sqrt(next); cell.id = id;
  return cell;
}

// ---- Pezzi ----
/** Una superficie: vertici già separati lungo i tagli delle UV. Le UV sono in metri, ogni isola ha il suo posto nell'atlante. */
export interface Piece {
  p: number[]; n: number[]; uv: number[]; st: number[]; skin: number[]; tri: number[];
  /** Isola e materiale di ogni vertice. */
  isle: string[]; mat: string[];
  /** Variante: 0 sempre, altrimenti compare solo in una parte del branco. Segno: -1 è il rovescio di una lamina. */
  kind: number[];
}
export const piece = (): Piece => ({ p: [], n: [], uv: [], st: [], skin: [], tri: [], isle: [], mat: [], kind: [] });
export const count = (m: Piece) => m.p.length / 3;
export function join(...list: Piece[]): Piece {
  const o = piece();
  for (const m of list) {
    const at = count(o);
    for (const k of ['p', 'n', 'uv', 'st', 'skin', 'kind'] as const) for (const v of m[k]) o[k].push(v);
    for (const v of m.isle) o.isle.push(v);
    for (const v of m.mat) o.mat.push(v);
    for (const v of m.tri) o.tri.push(v + at);
  }
  return o;
}
/** Normali morbide: `weld` dice quali vertici sono lo stesso punto. */
export function smooth(m: Piece, weld?: ArrayLike<number>): Piece {
  const key = weld ?? (() => { const ids = new Map<string, number>(); return Array.from({ length: count(m) }, (_, i) => { const k = `${m.p[i * 3]!.toFixed(5)},${m.p[i * 3 + 1]!.toFixed(5)},${m.p[i * 3 + 2]!.toFixed(5)},${m.kind[i]! < 0}`; let v = ids.get(k); if (v === undefined) ids.set(k, v = ids.size); return v; }); })();
  const sum = new Map<number, V3>(), at = (i: number): V3 => [m.p[i * 3]!, m.p[i * 3 + 1]!, m.p[i * 3 + 2]!];
  for (let t = 0; t < m.tri.length; t += 3) {
    const [a, b, c] = [m.tri[t]!, m.tri[t + 1]!, m.tri[t + 2]!], n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
    for (const i of [a, b, c]) { const s = sum.get(key[i]!); if (s) { s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; } else sum.set(key[i]!, [...n]); }
  }
  m.n = new Array(m.p.length).fill(0);
  for (let i = 0; i < count(m); i++) { const n = norm(sum.get(key[i]!) ?? [0, 1, 0]); m.n[i * 3] = n[0]; m.n[i * 3 + 1] = n[1]; m.n[i * 3 + 2] = n[2]; }
  return m;
}

// ---- Raggi ----
/** Albero di scatole sui triangoli, per ombre e appoggi. */
export class Rays {
  readonly #box: Float64Array; readonly #kid: Int32Array; readonly #tri: Float64Array; readonly #order: Uint32Array;
  #n = 0;
  constructor(p: ArrayLike<number>, tri: ArrayLike<number>) {
    const n = tri.length / 3, T = this.#tri = new Float64Array(n * 9), c = new Float64Array(n * 3);
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const v = p[tri[t * 3 + k]! * 3 + a]!; T[t * 9 + k * 3 + a] = v; c[t * 3 + a]! += v / 3; }
    this.#order = Uint32Array.from({ length: n }, (_, i) => i);
    this.#box = new Float64Array(n * 12 + 12); this.#kid = new Int32Array(n * 4 + 4);
    const build = (lo: number, hi: number): number => {
      const id = this.#n++, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], cb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = lo; i < hi; i++) { const t = this.#order[i]!; for (let a = 0; a < 3; a++) { for (let k = 0; k < 3; k++) { const v = T[t * 9 + k * 3 + a]!; if (v < b[a]!) b[a] = v; if (v > b[a + 3]!) b[a + 3] = v; } const q = c[t * 3 + a]!; if (q < cb[a]!) cb[a] = q; if (q > cb[a + 3]!) cb[a + 3] = q; } }
      this.#box.set(b, id * 6);
      if (hi - lo <= 4) { this.#kid[id * 2] = -lo - 1; this.#kid[id * 2 + 1] = hi; return id; }
      const e = [0, 1, 2].map((a) => cb[a + 3]! - cb[a]!), ax = e[0]! > e[1]! && e[0]! > e[2]! ? 0 : e[1]! > e[2]! ? 1 : 2;
      const part = this.#order.subarray(lo, hi).slice().sort((x, y) => c[x * 3 + ax]! - c[y * 3 + ax]!);
      this.#order.set(part, lo);
      const mid = (lo + hi) >> 1;
      this.#kid[id * 2] = build(lo, mid); this.#kid[id * 2 + 1] = build(mid, hi);
      return id;
    };
    if (n) build(0, n);
  }
  readonly #stack = new Int32Array(64);
  /** Distanza del primo triangolo colpito, o Infinity. Con `last` cerca invece l'ultimo entro `max`. */
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max = Infinity, last = false): number {
    if (!this.#n) return Infinity;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12), B = this.#box, T = this.#tri, S = this.#stack;
    let best = max, far = -1, sp = 0;
    S[sp++] = 0;
    while (sp) {
      const id = S[--sp]!, o = id * 6;
      const x1 = (B[o]! - ox) * ix, x2 = (B[o + 3]! - ox) * ix, y1 = (B[o + 1]! - oy) * iy, y2 = (B[o + 4]! - oy) * iy, z1 = (B[o + 2]! - oz) * iz, z2 = (B[o + 5]! - oz) * iz;
      const lo = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2), 0), hi = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2), best);
      if (lo > hi) continue;
      const k = this.#kid[id * 2]!;
      if (k >= 0) { S[sp++] = k; S[sp++] = this.#kid[id * 2 + 1]!; continue; }
      for (let i = -k - 1; i < this.#kid[id * 2 + 1]!; i++) {
        const t = this.#order[i]! * 9, ax = T[t]!, ay = T[t + 1]!, az = T[t + 2]!;
        const e1x = T[t + 3]! - ax, e1y = T[t + 4]! - ay, e1z = T[t + 5]! - az, e2x = T[t + 6]! - ax, e2y = T[t + 7]! - ay, e2z = T[t + 8]! - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-14 && det < 1e-14) continue;
        const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d <= 1e-6 || d >= best) continue;
        if (last) far = Math.max(far, d); else best = d;
      }
    }
    return last ? (far < 0 ? Infinity : far) : best < max ? best : Infinity;
  }
}

/** Quanto cielo vede ogni vertice, da 0 a 1: ombre raccolte entro mezzo metro. */
export function skyOf(m: Piece, blockers: Rays, rays = 32, reach = 0.4): Float32Array {
  const out = new Float32Array(count(m)), dirs = new Float64Array(rays * 3), seen = new Map<string, number>(); // chi sta nello stesso punto ha la stessa ombra
  for (let i = 0; i < rays; i++) { const y = 1 - (i + 0.5) / rays, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.set([r * Math.cos(a), y, r * Math.sin(a)], i * 3); }
  for (let i = 0; i < out.length; i++) {
    const s = m.kind[i]! < 0 ? -1 : 1, n: V3 = [m.n[i * 3]! * s, m.n[i * 3 + 1]! * s, m.n[i * 3 + 2]! * s], t = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), b = cross(n, t);
    const key = `${Math.round(m.p[i * 3]! * 2e4)},${Math.round(m.p[i * 3 + 1]! * 2e4)},${Math.round(m.p[i * 3 + 2]! * 2e4)},${Math.round(n[0] * 8)},${Math.round(n[1] * 8)},${Math.round(n[2] * 8)}`, twin = seen.get(key);
    if (twin !== undefined) { out[i] = out[twin]!; continue; }
    seen.set(key, i);
    const ox = m.p[i * 3]! + n[0] * 0.003, oy = m.p[i * 3 + 1]! + n[1] * 0.003, oz = m.p[i * 3 + 2]! + n[2] * 0.003;
    let free = 0, all = 0;
    for (let k = 0; k < dirs.length; k += 3) {
      const p = dirs[k]!, w = dirs[k + 1]!, q = dirs[k + 2]!, x = t[0] * p + n[0] * w + b[0] * q, y = t[1] * p + n[1] * w + b[1] * q, z = t[2] * p + n[2] * w + b[2] * q;
      const h = blockers.cast(ox, oy, oz, x, y, z, reach);
      all += w; free += w * (h === Infinity ? 1 : (h / reach) ** 0.8 * 0.8);
    }
    out[i] = free / all;
  }
  return out;
}

// ---- Impaginazione ----
export interface Place { x: number; y: number; turn: number; scale: number; w: number; h: number; u: number; v: number }
/** Sistema le isole nell'atlante senza sovrapporle: prima le grandi, dove c'è posto, provando i quattro versi. */
export function pack(m: Piece, size: number, density: (isle: string) => number): Map<string, Place> {
  const names = [...new Set(m.isle)], boxes = new Map(names.map((k) => [k, [1e9, 1e9, -1e9, -1e9]]));
  for (let i = 0; i < count(m); i++) { const b = boxes.get(m.isle[i]!)!, u = m.uv[i * 2]!, v = m.uv[i * 2 + 1]!; b[0] = Math.min(b[0]!, u); b[1] = Math.min(b[1]!, v); b[2] = Math.max(b[2]!, u); b[3] = Math.max(b[3]!, v); }
  const tris = new Map<string, number[]>(names.map((k) => [k, []]));
  for (let t = 0; t < m.tri.length; t += 3) tris.get(m.isle[m.tri[t]!]!)!.push(t);
  const C = 4, G = Math.ceil(size / C), W = Math.ceil(G / 32);
  const attempt = (scale: number): Map<string, Place> | undefined => {
    const full = Array.from({ length: G }, () => new Uint32Array(W + 1)), out = new Map<string, Place>();
    const shapes = names.map((k) => {
      const [u0, v0, u1, v1] = boxes.get(k)! as [number, number, number, number], s = scale * density(k), w = Math.ceil(((u1 - u0) * s + 7) / C) + 1, h = Math.ceil(((v1 - v0) * s + 7) / C) + 1, grid = new Uint8Array(w * h);
      for (const t of tris.get(k)!) {
        const q = [0, 1, 2].map((j) => { const i = m.tri[t + j]!; return [((m.uv[i * 2]! - u0) * s + 3.5) / C, ((m.uv[i * 2 + 1]! - v0) * s + 3.5) / C] as const; });
        const xs = q.map((a) => a[0]), ys = q.map((a) => a[1]), R = 0.9; // margine: niente colori del vicino nelle riduzioni
        for (let y = Math.max(0, Math.floor(Math.min(...ys) - R)); y <= Math.min(h - 1, Math.max(...ys) + R); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs) - R)); x <= Math.min(w - 1, Math.max(...xs) + R); x++) {
          if (grid[y * w + x]) continue;
          let out2 = false; const cx = x + 0.5, cy = y + 0.5, area = (q[1]![0] - q[0]![0]) * (q[2]![1] - q[0]![1]) - (q[2]![0] - q[0]![0]) * (q[1]![1] - q[0]![1]);
          for (let j = 0; j < 3 && !out2; j++) { const a = q[j]!, b = q[(j + 1) % 3]!, ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1; out2 = ((ex * (cy - a[1]) - ey * (cx - a[0])) / l) * Math.sign(area || 1) < -R - 0.72; }
          if (!out2) grid[y * w + x] = 1;
        }
      }
      return { k, w, h, grid, area: grid.reduce((a, b) => a + b, 0) };
    }).sort((a, b) => Math.max(b.w, b.h) * 0.5 + Math.sqrt(b.area) - Math.max(a.w, a.h) * 0.5 - Math.sqrt(a.area));
    for (const s of shapes) {
      let best: { x: number; y: number; turn: number; rows: Uint32Array[]; w: number; h: number } | undefined;
      for (let turn = 0; turn < 4; turn++) {
        const w = turn & 1 ? s.h : s.w, h = turn & 1 ? s.w : s.h;
        if (w > G || h > G) continue;
        const rows = Array.from({ length: h }, (_, y) => { const r = new Uint32Array(W + 1); for (let x = 0; x < w; x++) { const [a, b] = turn === 0 ? [x, y] : turn === 1 ? [y, s.h - 1 - x] : turn === 2 ? [s.w - 1 - x, s.h - 1 - y] : [s.w - 1 - y, x]; if (s.grid[b * s.w + a]) r[x >> 5]! |= 1 << (x & 31); } return r; });
        const words = (w + 31) >> 5;
        scan: for (let y = 0; y + h <= G; y++) {
          if (best && y + h >= best.y + best.h) break;
          for (let x = 0; x + w <= G; x++) {
            const q = x >> 5, r = x & 31;
            let free = true;
            for (let j = 0; j < h && free; j++) { const a = rows[j]!, f = full[y + j]!; for (let i = 0; i < words; i++) { const bits = a[i]!; if (!bits) continue; if (f[q + i]! & (bits << r) || (r && f[q + i + 1]! & (bits >>> (32 - r)))) { free = false; break; } } }
            if (free) { best = { x, y, turn, rows, w, h }; break scan; }
          }
        }
      }
      if (!best) return undefined;
      for (let j = 0; j < best.h; j++) for (let i = 0; i < W; i++) { const bits = best.rows[j]![i]!, q = (best.x >> 5) + i, r = best.x & 31; if (!bits) continue; full[best.y + j]![q]! |= bits << r; if (r && q + 1 <= W) full[best.y + j]![q + 1]! |= bits >>> (32 - r); }
      const b = boxes.get(s.k)!;
      out.set(s.k, { x: best.x * C, y: best.y * C, turn: best.turn, scale: scale * density(s.k), w: s.w * C, h: s.h * C, u: b[0]!, v: b[1]! });
    }
    return out;
  };
  let lo = 0, hi = 4000, found: Map<string, Place> | undefined;
  for (let k = 0, s = 520; k < 9; k++) { const r = attempt(s); if (r) { lo = s; found = r; } else hi = s; s = hi === 4000 ? s * 1.4 : (lo + hi) / 2; }
  if (!found) throw new Error('le isole non stanno nell\'atlante');
  return found;
}
/** Da UV in metri a punti dell'atlante. */
export function placed(m: Piece, where: Map<string, Place>): Float64Array {
  const out = new Float64Array(m.uv.length);
  for (let i = 0; i < count(m); i++) {
    const q = where.get(m.isle[i]!);
    if (!q) throw new Error(`isola senza posto: ${m.isle[i]}`);
    const a = (m.uv[i * 2]! - q.u) * q.scale + 3.5, b = (m.uv[i * 2 + 1]! - q.v) * q.scale + 3.5, [x, y] = q.turn === 0 ? [a, b] : q.turn === 1 ? [q.h - b, a] : q.turn === 2 ? [q.w - a, q.h - b] : [b, q.w - a];
    out[i * 2] = q.x + x; out[i * 2 + 1] = q.y + y;
  }
  return out;
}

// ---- Cottura ----
/** Un punto della superficie: in ingresso dove si trova, in uscita com'è fatto. */
export interface Spot {
  x: number; y: number; z: number; nx: number; ny: number; nz: number; s: number; t: number; sky: number;
  /** Rilievo in metri. */ h: number; r: number; g: number; b: number;
  /** Lucido 0-1, ghiaccio 0-1, luce propria 0-1 (sotto 0,7 sono vene che si accendono solo a comando), brina 0-1. */
  gloss: number; ice: number; glow: number; frost: number;
  /** Isola a cui appartiene. */
  isle: string;
}
export interface Baked { size: number; color: Uint8Array; normal: Uint8Array; gloss: Uint8Array; glow: Uint8Array }
export function bake(m: Piece, uv: Float64Array, sky: Float32Array, size: number, paint: Record<string, (q: Spot) => void>): Baked {
  const N = size * size, owner = new Int32Array(N).fill(-1), inside = new Float32Array(N).fill(-2.6), ba = new Float32Array(N), bb = new Float32Array(N);
  for (let t = 0; t < m.tri.length; t += 3) {
    const [i, j, k] = [m.tri[t]!, m.tri[t + 1]!, m.tri[t + 2]!], x1 = uv[i * 2]!, y1 = uv[i * 2 + 1]!, x2 = uv[j * 2]!, y2 = uv[j * 2 + 1]!, x3 = uv[k * 2]!, y3 = uv[k * 2 + 1]!;
    const D = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(D) < 1e-7) continue;
    const l1 = Math.abs(D) / (Math.hypot(x3 - x2, y3 - y2) || 1), l2 = Math.abs(D) / (Math.hypot(x3 - x1, y3 - y1) || 1), l3 = Math.abs(D) / (Math.hypot(x2 - x1, y2 - y1) || 1);
    for (let y = Math.max(0, Math.floor(Math.min(y1, y2, y3) - 3)); y <= Math.min(size - 1, Math.max(y1, y2, y3) + 3); y++) for (let x = Math.max(0, Math.floor(Math.min(x1, x2, x3) - 3)); x <= Math.min(size - 1, Math.max(x1, x2, x3) + 3); x++) {
      const px = x + 0.5, py = y + 0.5, b = ((px - x1) * (y3 - y1) - (x3 - x1) * (py - y1)) / D, c = ((x2 - x1) * (py - y1) - (px - x1) * (y2 - y1)) / D, a = 1 - b - c;
      const d = Math.min(a * l1, b * l2, c * l3), o = y * size + x;
      if (d > inside[o]!) { inside[o] = d; owner[o] = t; ba[o] = b; bb[o] = c; }
    }
  }
  const h = new Float32Array(N), col = new Float32Array(N * 3), frost = new Float32Array(N), light = new Float32Array(N), nrm = new Float32Array(N * 3), pos = new Float32Array(N * 3);
  const out: Baked = { size, color: new Uint8Array(N * 3), normal: new Uint8Array(N * 3), gloss: new Uint8Array(N), glow: new Uint8Array(N) };
  const q: Spot = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, s: 0, t: 0, sky: 0, h: 0, r: 0, g: 0, b: 0, gloss: 0, ice: 0, glow: 0, frost: 0, isle: '' };
  for (let o = 0; o < N; o++) {
    const t = owner[o]!;
    if (t < 0) continue;
    const i = m.tri[t]!, j = m.tri[t + 1]!, k = m.tri[t + 2]!, b = ba[o]!, c = bb[o]!, a = 1 - b - c, P = m.p, V = m.n;
    q.x = P[i * 3]! * a + P[j * 3]! * b + P[k * 3]! * c; q.y = P[i * 3 + 1]! * a + P[j * 3 + 1]! * b + P[k * 3 + 1]! * c; q.z = P[i * 3 + 2]! * a + P[j * 3 + 2]! * b + P[k * 3 + 2]! * c;
    q.nx = V[i * 3]! * a + V[j * 3]! * b + V[k * 3]! * c; q.ny = V[i * 3 + 1]! * a + V[j * 3 + 1]! * b + V[k * 3 + 1]! * c; q.nz = V[i * 3 + 2]! * a + V[j * 3 + 2]! * b + V[k * 3 + 2]! * c;
    const l = 1 / (Math.hypot(q.nx, q.ny, q.nz) || 1); q.nx *= l; q.ny *= l; q.nz *= l;
    q.s = m.st[i * 2]! * a + m.st[j * 2]! * b + m.st[k * 2]! * c; q.t = m.st[i * 2 + 1]! * a + m.st[j * 2 + 1]! * b + m.st[k * 2 + 1]! * c;
    q.sky = clamp(sky[i]! * a + sky[j]! * b + sky[k]! * c);
    q.h = q.gloss = q.ice = q.glow = q.frost = 0; q.r = q.g = q.b = 0.5; q.isle = m.isle[i]!;
    paint[m.mat[i]!]!(q);
    h[o] = q.h; frost[o] = q.frost; light[o] = q.sky;
    col[o * 3] = q.r; col[o * 3 + 1] = q.g; col[o * 3 + 2] = q.b;
    nrm[o * 3] = q.nx; nrm[o * 3 + 1] = q.ny; nrm[o * 3 + 2] = q.nz; pos[o * 3] = q.x; pos[o * 3 + 1] = q.y; pos[o * 3 + 2] = q.z;
    // Un canale solo per lucido (metà bassa) e ghiaccio (metà alta).
    out.gloss[o] = Math.round(q.ice > 0.02 ? 128 + clamp(q.ice) * 127 : clamp(q.gloss) * 120);
    out.glow[o] = Math.round(clamp(q.glow) * 255);
  }
  // Normali: il rilievo inclina quella liscia, poi brina e sporco secondo la forma.
  const near = (o: number, d: number) => { const n = o + d; return n >= 0 && n < N && owner[n]! >= 0 && Math.abs(pos[n * 3]! - pos[o * 3]!) + Math.abs(pos[n * 3 + 1]! - pos[o * 3 + 1]!) + Math.abs(pos[n * 3 + 2]! - pos[o * 3 + 2]!) < 0.02 ? n : -1; };
  for (let o = 0; o < N; o++) {
    if (owner[o]! < 0) continue;
    const xa = near(o, -1), xb = near(o, 1), ya = near(o, -size), yb = near(o, size), nx = nrm[o * 3]!, ny = nrm[o * 3 + 1]!, nz = nrm[o * 3 + 2]!;
    let gx = 0, gy = 0, gz = 0;
    if ((xa >= 0 || xb >= 0) && (ya >= 0 || yb >= 0)) {
      const a = xa >= 0 ? xa : o, b = xb >= 0 ? xb : o, c = ya >= 0 ? ya : o, d = yb >= 0 ? yb : o, wu = a !== o && b !== o ? 0.5 : 1, wv = c !== o && d !== o ? 0.5 : 1;
      const ux = (pos[b * 3]! - pos[a * 3]!) * wu, uy = (pos[b * 3 + 1]! - pos[a * 3 + 1]!) * wu, uz = (pos[b * 3 + 2]! - pos[a * 3 + 2]!) * wu, vx = (pos[d * 3]! - pos[c * 3]!) * wv, vy = (pos[d * 3 + 1]! - pos[c * 3 + 1]!) * wv, vz = (pos[d * 3 + 2]! - pos[c * 3 + 2]!) * wv;
      const hu = (h[b]! - h[a]!) * wu, hv = (h[d]! - h[c]!) * wv, E = ux * ux + uy * uy + uz * uz, F = ux * vx + uy * vy + uz * vz, G = vx * vx + vy * vy + vz * vz, det = E * G - F * F;
      if (det > 1e-16) { const A = (G * hu - F * hv) / det, B = (E * hv - F * hu) / det; gx = A * ux + B * vx; gy = A * uy + B * vy; gz = A * uz + B * vz; const g = Math.hypot(gx, gy, gz); if (g > 2.2) { gx *= 2.2 / g; gy *= 2.2 / g; gz *= 2.2 / g; } }
    }
    const x = nx - gx, y = ny - gy, z = nz - gz, l = 1 / Math.hypot(x, y, z);
    out.normal[o * 3] = Math.round((x * l * 0.5 + 0.5) * 255); out.normal[o * 3 + 1] = Math.round((y * l * 0.5 + 0.5) * 255); out.normal[o * 3 + 2] = Math.round((z * l * 0.5 + 0.5) * 255);
    let sum = 0, n = 0;
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2], [2, -2], [-2, 2]] as const) { const k = near(o, dy * size + dx); if (k >= 0) { sum += h[k]!; n++; } }
    const raised = n ? clamp((h[o]! - sum / n) / 0.0016, -1, 1) : 0, sk = light[o]!; // sporgenze e solchi
    const f = clamp(frost[o]! * step(0.12, 0.85, 0.42 * y * l + 0.42 * raised + 0.36 + 0.5 * fbm(pos[o * 3]! * 21, pos[o * 3 + 1]! * 21, pos[o * 3 + 2]! * 21, 4)));
    const shade = (0.3 + 0.7 * sk ** 1.15) * (1 + 0.42 * Math.min(0, raised) + 0.1 * Math.max(0, raised));
    const F: V3 = [0.7, 0.78, 0.86];
    for (let k = 0; k < 3; k++) out.color[o * 3 + k] = Math.round(clamp((col[o * 3 + k]! * (1 - f) + F[k]! * f) * shade) * 255);
  }
  // Fuori dalle isole si allarga il colore del bordo: le riduzioni non pescano nero.
  let edge: number[] = [];
  const done = new Uint8Array(N);
  for (let o = 0; o < N; o++) if (owner[o]! >= 0) { done[o] = 1; }
  for (let o = 0; o < N; o++) if (done[o] && (!done[o - 1] || !done[o + 1] || !done[o - size] || !done[o + size])) edge.push(o);
  while (edge.length) {
    const next: number[] = [];
    for (const o of edge) for (const d of [-1, 1, -size, size]) {
      const n = o + d;
      if (n < 0 || n >= N || done[n] || (d === -1 && o % size === 0) || (d === 1 && n % size === 0)) continue;
      done[n] = 1; next.push(n);
      for (let k = 0; k < 3; k++) { out.color[n * 3 + k] = out.color[o * 3 + k]!; out.normal[n * 3 + k] = out.normal[o * 3 + k]!; }
      out.gloss[n] = out.gloss[o]!; out.glow[n] = out.glow[o]! > 178 ? 0 : out.glow[o]!;
    }
    edge = next;
  }
  return out;
}

// ---- Alleggerimento ----
await MeshoptSimplifier.ready;
/** Riduce una superficie a `target` triangoli. `warp` ingrandisce le zone da rispettare di più. */
export function lighten(m: Piece, target: number, warp: (p: V3) => V3 = (p) => p, weights: { normal: number; uv: number } = { normal: 0.35, uv: 0.4 }): Piece {
  const n = count(m), P = new Float32Array(n * 3), A = new Float32Array(n * 5), isles = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    P.set(warp([m.p[i * 3]!, m.p[i * 3 + 1]!, m.p[i * 3 + 2]!]), i * 3);
    if (!isles.has(m.isle[i]!)) isles.set(m.isle[i]!, isles.size);
    A.set([m.n[i * 3]!, m.n[i * 3 + 1]!, m.n[i * 3 + 2]!, m.uv[i * 2]! + isles.get(m.isle[i]!)! * 3, m.uv[i * 2 + 1]!], i * 5);
  }
  const [index] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(m.tri), P, 3, A, 5, [weights.normal, weights.normal, weights.normal, weights.uv, weights.uv], null, target * 3, 1e9, []) as [Uint32Array, number];
  return trim({ ...m, tri: [...index] });
}
/** Toglie i vertici che nessun triangolo usa. */
export function trim(m: Piece): Piece {
  const o = piece(), id = new Map<number, number>();
  for (const v of m.tri) {
    let k = id.get(v);
    if (k === undefined) {
      id.set(v, k = id.size);
      o.p.push(m.p[v * 3]!, m.p[v * 3 + 1]!, m.p[v * 3 + 2]!); o.n.push(m.n[v * 3]!, m.n[v * 3 + 1]!, m.n[v * 3 + 2]!); o.uv.push(m.uv[v * 2]!, m.uv[v * 2 + 1]!); o.st.push(m.st[v * 2]!, m.st[v * 2 + 1]!);
      o.skin.push(m.skin[v * 3]!, m.skin[v * 3 + 1]!, m.skin[v * 3 + 2]!); o.isle.push(m.isle[v]!); o.mat.push(m.mat[v]!); o.kind.push(m.kind[v]!);
    }
    o.tri.push(k);
  }
  return o;
}
/** Il punto medio di un gruppo di vertici. */
export const middle = (list: V3[]): V3 => { const s = list.reduce<V3>((a, b) => add(a, b), [0, 0, 0]); return [s[0] / list.length, s[1] / list.length, s[2] / list.length]; };
