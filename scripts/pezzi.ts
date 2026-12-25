// Il kit delle stanze: solidi smussati, oggetti, festoni, carte, neve e ombre di contatto.
// Lavora quando si costruisce il gioco: al browser arrivano solo vertici pronti.
import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Matrix3, Matrix4, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELLS, SHEET, SHEET_H, type Cell } from './disegni.ts';

/** Strati di stanze-*.webp, nell'ordine di scripts/risorse-stanze.ts. */
export const SUP = {
  moquette: 0, tappeto: 1, terrazzo: 2, bagno: 3, pannelli: 4, cemento: 5, cementorotto: 6, piastrelle: 7, spina: 8, linoleum: 9, gomma: 10, laminato: 11, bugnato: 12, ghiaccio: 13, cartone: 14, tessuto: 15,
  corteccia: 16, neve: 17, velluto: 18, damasco: 19, sporco: 20, vernice: 21, acciaio: 22, ruggine: 23, noce: 24, cementoliso: 25, liscio: 40, lucido: 41, metallo: 42, /** alluminio e lamiera laccata, senza trama */ satinato: 43,
} as const;
export type Sup = keyof typeof SUP;
/** Lato in metri di una ripetizione della trama. */
const TILE = [1.3, 1.5, 0.95, 1.3, 1.2, 2.4, 2.6, 1.7, 1.5, 1.3, 1.2, 1.9, 0.8, 1.7, 0.9, 0.5, 0.6, 1.6, 0.5, 0.45, 1.6, 0.8, 0.5, 1, 0.8, 3];
/** Come si disegna una faccia: vedi il programma in packages/client/stanze.ts. */
export const K = { dipinto: 0, vetro: 1, neon: 2, sempre: 3, acceso: 4, oggetto: 5, naturale: 6, suolo: 7, /** tavole del soffitto con i listelli */ tetto: 8, /** legno e lampade sotto il tetto, dove arriva la luce di tutte le stanze aperte */ trave: 9, /** parete di tavole in piedi, con `t` */ tavole: 10 } as const;
export type P3 = [number, number, number];
/** Quattro angoli in senso antiorario per chi guarda la faccia. */
export type Quad = [P3, P3, P3, P3];
type Turn = { rx?: number; ry?: number; rz?: number };
/** `k`: come si disegna; `e`: luce emessa; `f`: brina sopra; `t`: vena girata; `o`: quanto ombreggia i vicini. */
export type Look = Turn & { k?: number; e?: number; f?: number; t?: boolean; o?: number; /** poggia contro un muro alle spalle (z−): da dietro non si vede mai */ muro?: boolean; /** coordinate della geometria, in metri, al posto della trama */ uv?: boolean };

let seed = 20261224;
export const rnd = (a = 0, b = 1): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return a + (seed / 4294967296) * (b - a); };
/** Disegna `f` con un seme suo, poi riprende da dov'era. */
export const seeded = (n: number, f: () => void): void => { const was = seed; seed = n >>> 0; f(); seed = was; };
/** Da qui il caso riparte da un numero fisso: chi cambia ciò che viene prima non sposta ciò che viene dopo. */
export const restart = (n: number): void => { seed = n >>> 0; };
export const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd(0, list.length - 1e-6))]!;
export const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

export class Bucket {
  pos: number[] = []; nor: number[] = []; tint: number[] = []; uv: number[] = []; kind: number[] = []; idx: number[] = []; own: number[] = [];
  vert(p: Vector3, n: Vector3, tint: number[], u: number, v: number, kind: number[], own = -1): number {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z, 1); this.tint.push(...tint); this.uv.push(u, v); this.kind.push(...kind); this.own.push(own);
    return this.own.length - 1;
  }
}

// ---- Solidi ----
/** Scatola smussata: 44 triangoli, le facce piane restano piane e gli spigoli prendono luce. */
export function bevel(w: number, h: number, d: number, r = 0.012, cut = 0): BufferGeometry {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  const half = [w / 2, h / 2, d / 2], inn = half.map((v) => v - r), pos: number[] = [], nor: number[] = [], idx: number[] = [], id = new Map<string, number>();
  const v = (s: number[], k: number) => { const key = s.join() + k; let i = id.get(key); if (i === undefined) { id.set(key, i = pos.length / 3); for (let a = 0; a < 3; a++) { pos.push(s[a]! * (a === k ? half[a]! : inn[a]!)); nor.push(a === k ? s[a]! : 0); } } return i; };
  const tri = (a: number, b: number, c: number) => { const q = (i: number) => new Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), A = q(a), n = q(b).sub(A).cross(q(c).sub(A)), m = q(a).add(q(b)).add(q(c)); if (n.dot(m) < 0) idx.push(a, c, b); else idx.push(a, b, c); };
  const S = [-1, 1];
  for (let k = 0; k < 3; k++) { const [a, b] = [(k + 1) % 3, (k + 2) % 3]; for (const s of S) {
    if (cut && k === 1 && s === 1) { // piano d'appoggio suddiviso: le ombre degli oggetti hanno dove cadere
      const nx = Math.max(1, Math.round((inn[0]! * 2) / cut)), nz = Math.max(1, Math.round((inn[2]! * 2) / cut)), at = pos.length / 3;
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { pos.push(-inn[0]! + (2 * inn[0]! * i) / nx, half[1]!, -inn[2]! + (2 * inn[2]! * j) / nz); nor.push(0, 1, 0); }
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const q = at + i * (nz + 1) + j; tri(q, q + 1, q + nz + 2); tri(q, q + nz + 2, q + nz + 1); }
      continue;
    }
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => { const t = [0, 0, 0]; t[k] = s; t[a] = p!; t[b] = q!; return v(t, k); }); tri(c[0]!, c[1]!, c[2]!); tri(c[0]!, c[2]!, c[3]!);
  } }
  for (let k = 0; k < 3; k++) { const [a, b] = [(k + 1) % 3, (k + 2) % 3]; for (const p of S) for (const q of S) { const e = S.map((s) => { const t = [0, 0, 0]; t[k] = s; t[a] = p; t[b] = q; return [v(t, a), v(t, b)]; }); tri(e[0]![0]!, e[0]![1]!, e[1]![1]!); tri(e[0]![0]!, e[1]![1]!, e[1]![0]!); } }
  for (const x of S) for (const y of S) for (const z of S) tri(v([x, y, z], 0), v([x, y, z], 1), v([x, y, z], 2));
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); g.setIndex(idx);
  return g;
}
/** Barra a spigolo vivo, 12 triangoli: per ciò che è sottile o lontano. */
export const bar = (w: number, h: number, d: number): BufferGeometry => new BoxGeometry(w, h, d);
/** Facce piane sciolte: ogni quadrilatero ha i suoi vertici. */
export function quads(list: readonly Quad[], uv?: readonly [number, number][][]): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], a = new Vector3(), b = new Vector3(), n = new Vector3();
  list.forEach((q, i) => { n.set(0, 0, 0); for (const k of [0, 2]) n.add(a.set(...q[(k + 1) % 4]!).sub(b.set(...q[k]!)).cross(new Vector3(...q[(k + 2) % 4]!).sub(b))); n.normalize(); for (const p of q) { pos.push(...p); nor.push(n.x, n.y, n.z); } idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); if (uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(uv.flat(2)), 2)); g.setIndex(idx);
  return g;
}
export const cyl = (r1: number, r2: number, h: number, n = 14, open = false): BufferGeometry => (open ? new CylinderGeometry(r1, r2, h, n, 1, true) : toCreasedNormals(new CylinderGeometry(r1, r2, h, n), 0.8));
/** Solido tornito attorno alla verticale: coppie [raggio, quota]. */
export const lathe = (p: [number, number][], n = 16, crease = 0.7): BufferGeometry => toCreasedNormals(new LatheGeometry(p.map(([r, y]) => new Vector2(Math.max(r, 1e-4), y)), n), crease);
export const ball = (r: number, n = 14): BufferGeometry => new SphereGeometry(r, n, Math.max(6, Math.round(n * 0.7)));
export const cone = (r: number, h: number, n = 6): BufferGeometry => new ConeGeometry(r, h, n, 1, true);
export const ring = (r: number, t: number, n = 20, m = 8, arc = Math.PI * 2): BufferGeometry => new TorusGeometry(r, t, m, n, arc);
export const tube = (pts: P3[], r: number, n = 6, per = 4): BufferGeometry => new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), Math.max(2, (pts.length - 1) * per), r, n, false);
/** Sagoma piana [x, y] estrusa in profondità, con bordo smussato. */
export function plate(pts: [number, number][], d: number, b = 0.006): BufferGeometry {
  const g = new ExtrudeGeometry(new Shape(pts.map(([x, y]) => new Vector2(x, y))), { depth: Math.max(0.001, d - b * 2), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 1 });
  return toCreasedNormals(g.translate(0, 0, -(d - b * 2) / 2), 0.6);
}
/** Mucchio di neve: una cupola irregolare. */
export function heap(w: number, h: number, d: number, n = 14): BufferGeometry {
  const rings = n > 16 ? 7 : 4, pos = [0, h, 0], idx: number[] = [], a = rnd(0, 9), b = rnd(0, 9), c = rnd(0, 9);
  for (let r = 1; r <= rings; r++) for (let k = 0; k < n; k++) {
    const q = r / rings, t = (k / n) * Math.PI * 2, edge = 1 + 0.13 * Math.sin(t * 2 + a) + 0.09 * Math.sin(t * 5 + b) + 0.05 * Math.sin(t * 9 + c), bump = 1 + 0.2 * Math.sin(q * 7 + t * 2 + b) * q + 0.12 * Math.sin(t * 6 + q * 9 + c) * q;
    pos.push(Math.cos(t) * q * edge * (w / 2) * 1.12, r === rings ? -0.006 : h * (1 - q * q) ** 1.5 * bump, Math.sin(t) * q * edge * (d / 2) * 1.12); // ai bordi muore piano nel pavimento
  }
  for (let k = 0; k < n; k++) idx.push(0, 1 + ((k + 1) % n), 1 + k);
  for (let r = 0; r < rings - 1; r++) for (let k = 0; k < n; k++) { const p = 1 + r * n + k, q = 1 + r * n + ((k + 1) % n); idx.push(p, q, q + n, p, q + n, p + n); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Punti di un filo appeso tra due estremi. */
export const droop = (a: P3, b: P3, sag: number, n = 8): P3[] => range(n + 1).map((i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; });

// ---- Oggetti già pronti ----
interface Model { v: number; t: number; pelle: number[]; parti: number[]; pos: Float32Array; nor: Float32Array; uv: Float32Array; idx: Uint32Array; size: P3 }
const models = new Map<string, Model>();
{
  const b = readFileSync('assets/oggetti.bin'), head = b.readUInt32LE(0), info = JSON.parse(b.toString('utf8', 4, 4 + head)) as { id: string; v: number; t: number; pelle: number[]; parti: number[] }[];
  let at = b.byteOffset + 4 + head;
  const take = (n: number) => { const a = b.buffer.slice(at, at + n * 4); at += n * 4; return a; };
  for (const m of info) {
    const pos = new Float32Array(take(m.v * 3)), nor = new Float32Array(take(m.v * 3)), uv = new Float32Array(take(m.v * 2)), idx = new Uint32Array(take(m.t * 3)), size: P3 = [0, 0, 0];
    for (let i = 0; i < pos.length; i++) size[i % 3] = Math.max(size[i % 3]!, (i % 3 === 1 ? 1 : 2) * pos[i]!);
    models.set(m.id, { ...m, pos, nor, uv, idx, size });
  }
}

const lin = new Map<string, number[]>();
/** Colore → byte: radice quadrata, con margine fino a 1,5. */
const enc = (css: string, a: number): number[] => { let c = lin.get(css); if (!c) lin.set(css, c = new Color(css).toArray().map((v) => Math.round(Math.sqrt(Math.min(1, v / 1.5)) * 255))); return [...c, Math.round(Math.max(0, Math.min(1, a)) * 255)]; };
const ONE = '#ffffff';

/** Un ambiente in costruzione. `who`: a quale stanza appartiene una faccia (serve a muri e varchi). */
const LEAVES = new Set<Cell>(['ficus', 'yucca', 'schefflera', 'sansevieria']);
export class Stage {
  readonly solid: Bucket; readonly cut: Bucket; readonly bulbs: number[]; readonly volumes: number[][];
  /** Ingombro dei ritagli appesi o posati: serve solo ai controlli, non fa ombra. */
  /** Ingombro di ogni ritaglio; il settimo numero è 1 se sono foglie. */
  readonly cards: number[][] = [];
  readonly #m = [new Matrix4()];
  who: ((p: Vector3, n: Vector3) => { solid: Bucket; room: number; back: number } | null) | null = null;
  room: number;
  /** Stanza alle spalle di un vetro. */
  back: number | null = null;
  /** Struttura dell'edificio: niente ombre per vertice, ci pensano il programma e la mappa del suolo. */
  shell = false;
  /** Quota del soffitto sopra un punto, nelle coordinate in cui si arreda: dove arrivano i fili di ciò che pende. */
  ceil: ((x: number, z: number) => number) | null = null;
  constructor(room: number, share?: Stage) { this.room = room; this.solid = share?.solid ?? new Bucket(); this.cut = share?.cut ?? new Bucket(); this.bulbs = share?.bulbs ?? []; this.volumes = share?.volumes ?? []; }

  /** Disegna `f` spostato e girato attorno alla verticale. */
  at(x: number, y: number, z: number, ry: number, f: () => void, s = 1, tilt: Turn = {}): void {
    this.#m.push(this.#m.at(-1)!.clone().multiply(new Matrix4().makeTranslation(x, y, z)).multiply(new Matrix4().makeRotationY(ry)).multiply(new Matrix4().makeRotationX(tilt.rx ?? 0)).multiply(new Matrix4().makeRotationZ(tilt.rz ?? 0)).multiply(new Matrix4().makeScale(s, s, s)));
    f();
    this.#m.pop();
  }
  #local(x: number, y: number, z: number, o: Turn): Matrix4 { return this.#m.at(-1)!.clone().multiply(new Matrix4().makeTranslation(x, y, z)).multiply(new Matrix4().makeRotationY(o.ry ?? 0)).multiply(new Matrix4().makeRotationX(o.rx ?? 0)).multiply(new Matrix4().makeRotationZ(o.rz ?? 0)); }
  #volume(lo: Vector3, hi: Vector3, o: number): number { if (this.shell) return -2; return this.volumes.push([lo.x, lo.y, lo.z, hi.x, hi.y, hi.z, o]) - 1; }

  add(g: BufferGeometry, sup: Sup, color: string, x: number, y: number, z: number, o: Look = {}): this {
    const m = this.#local(x, y, z, o), nm = new Matrix3().getNormalMatrix(m), L = SUP[sup], tile = TILE[L] ?? 1, kind = o.k ?? K.dipinto, tint = enc(color, kind === K.acceso || kind === K.sempre || kind === K.neon ? (o.e ?? 1) / 4 : (o.f ?? 0));
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), U = o.uv ? g.getAttribute('uv') : null, I = g.index, n = I ? I.count : P.count, seen = new Map<number, number>(), sa = rnd(0, 7), sb = rnd(0, 7);
    const p = [0, 1, 2].map(() => new Vector3()), q = new Vector3(), e = new Vector3(), w = new Vector3(), lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9);
    for (let i = 0; i < P.count; i++) { q.fromBufferAttribute(P, i).applyMatrix4(m); lo.min(q); hi.max(q); }
    g.computeBoundingBox(); // chi è disegnato lontano dall'origine riparte da trame vicine a zero
    const mid = g.boundingBox!.getCenter(new Vector3()).toArray().map((v) => Math.round(v / tile) * tile);
    const own = this.#volume(lo, hi, o.o ?? (kind === K.acceso || kind === K.sempre ? 0 : 1));
    for (let t = 0; t < n; t += 3) {
      const v = [0, 1, 2].map((k) => (I ? I.getX(t + k) : t + k));
      v.forEach((i, k) => p[k]!.fromBufferAttribute(P, i));
      e.copy(p[1]!).sub(p[0]!).cross(w.copy(p[2]!).sub(p[0]!)); if (e.lengthSq() < 1e-16) continue; e.normalize(); if (o.muro && e.z < -0.3) continue;
      const a = [Math.abs(e.x), Math.abs(e.y), Math.abs(e.z)], axis = a[0]! >= a[1]! && a[0]! >= a[2]! ? 0 : a[1]! >= a[2]! ? 1 : 2;
      let to = this.solid, room = this.room, back = this.back ?? this.room;
      if (this.who) { const f = this.who(q.copy(p[0]!).add(p[1]!).add(p[2]!).divideScalar(3).applyMatrix4(m), w.copy(e).applyMatrix3(nm).normalize()); if (!f) continue; to = f.solid; room = f.room; back = f.back; }
      for (let k = 0; k < 3; k++) {
        const key = v[k]! * 3 + axis + (this.who ? room * 1e7 : 0);
        let at = seen.get(key);
        if (at === undefined) {
          const c = p[k]!, [cx, cy, cz] = [c.x - mid[0]!, c.y - mid[1]!, c.z - mid[2]!], uv = axis === 0 ? [cz, cy] : axis === 1 ? [cx, cz] : [cx, cy]; if (o.t) uv.reverse();
          q.fromBufferAttribute(N, v[k]!).applyMatrix3(nm).normalize();
          seen.set(key, at = to.vert(c.clone().applyMatrix4(m), q, tint, U ? U.getX(v[k]!) : uv[0]! / tile + sa, U ? U.getY(v[k]!) : uv[1]! / tile + sb, [L, kind, room, back], own));
        }
        to.idx.push(at);
      }
    }
    return this;
  }
  /** Scatola smussata, appoggiata a `y`, centrata in x e z. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, sup: Sup, color: string, o: Look & { r?: number; cut?: number } = {}): this { return this.add(o.r === 0 ? bar(w, h, d) : bevel(w, h, d, o.r, o.cut), sup, color, x, y + h / 2, z, o); }
  /** Un oggetto di assets/oggetti.bin, appoggiato a `y`. */
  put(id: string, x: number, y: number, z: number, ry = 0, s = 1, o: Look & { c?: string } = {}): this {
    const g = models.get(id); if (!g) throw new Error(`oggetto sconosciuto: ${id}`);
    const m = this.#local(x, y, z, { ...o, ry }).multiply(new Matrix4().makeScale(s, s, s)), nm = new Matrix3().getNormalMatrix(m), tint = enc(o.c ?? ONE, o.f ?? 0), q = new Vector3(), n = new Vector3(), lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9), base = this.solid.own.length;
    const page = new Uint8Array(g.v); g.parti.forEach((end, k) => { for (let i = k ? g.parti[k - 1]! : 0; i < end; i++) page[g.idx[i]!] = g.pelle[k]!; });
    for (let i = 0; i < g.v; i++) { q.fromArray(g.pos, i * 3).applyMatrix4(m); n.fromArray(g.nor, i * 3).applyMatrix3(nm).normalize(); lo.min(q); hi.max(q); this.solid.vert(q, n, tint, g.uv[i * 2]!, g.uv[i * 2 + 1]!, [page[i]!, K.oggetto, this.room, this.room], this.shell ? -2 : this.volumes.length); }
    for (const i of g.idx) this.solid.idx.push(base + i);
    this.#volume(lo, hi, o.o ?? 0.55);
    return this;
  }
  size(id: string): P3 { return models.get(id)!.size; }

  /** Un ritaglio del foglio: centro, larghezza, altezza; guarda verso +z locale. `bow`: quanto si incurva in avanti. */
  card(cell: Cell, w: number, h: number, x: number, y: number, z: number, o: Look & { c?: string; bow?: number; part?: [number, number, number, number]; flip?: boolean } = {}): this {
    const m = this.#local(x, y, z, o), nm = new Matrix3().getNormalMatrix(m), [cx, cy, cw, ch] = CELLS[cell], [u0, v0, u1, v1] = o.part ?? [0, 0, 1, 1], kind = o.k ?? K.dipinto, tint = enc(o.c ?? ONE, kind === K.dipinto ? 0 : (o.e ?? 1) / 4), n = o.bow ? 4 : 1, at = this.cut.own.length, q0 = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = 0; i <= n; i++) for (const b of [0, 1]) {
      const t = i / n, s = t * 2 - 1, u = o.flip ? 1 - t : t, z1 = o.bow ? o.bow * (1 - s * s) : 0;
      const N = new Vector3(o.bow ? (2 * o.bow * s) / (w / 2) : 0, 0, 1).applyMatrix3(nm).normalize();
      this.cut.vert(new Vector3((s * w) / 2, (b - 0.5) * h, z1).applyMatrix4(m), N, tint, (cx + 1 + (u0 + (u1 - u0) * u) * (cw - 2)) / SHEET, (cy + 1 + (v1 - (v1 - v0) * b) * (ch - 2)) / SHEET_H, [0, kind, this.room, this.room]);
    }
    if (!this.shell) { this.cut.pos.slice(at * 3).forEach((p, i) => { q0[i % 3] = Math.min(q0[i % 3]!, p); q0[(i % 3) + 3] = Math.max(q0[(i % 3) + 3]!, p); }); this.cards.push([...q0, LEAVES.has(cell) ? 1 : 0]); }
    for (let i = 0; i < n; i++) { const q = at + i * 2; this.cut.idx.push(q, q + 2, q + 3, q, q + 3, q + 1); }
    return this;
  }
  bulb(x: number, y: number, z: number, hue: number, size = 0.034): void { const v = new Vector3(x, y, z).applyMatrix4(this.#m.at(-1)!); this.bulbs.push(v.x, v.y, v.z, size, this.room, hue); }

  // ---- Decori ricorrenti ----
  /** Festone lungo una linea di punti: due nastri d'aghi incrociati, più le lucine. */
  garland(pts: P3[], o: { cell?: 'festone' | 'orpello'; h?: number; hues?: number[]; every?: number } = {}): this {
    const c = new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), len = c.getLength(), n = Math.max(1, Math.round(len / 0.46)), h = o.h ?? 0.24;
    for (let i = 0; i < n; i++) {
      const a = c.getPointAt(i / n), b = c.getPointAt((i + 1) / n), d = b.clone().sub(a), mid = a.clone().add(b).multiplyScalar(0.5), L = d.length(), flat = Math.hypot(d.x, d.z), ry = Math.atan2(-d.z, d.x), up = Math.atan2(d.y, flat);
      for (const s of [0.75, -0.75]) this.at(mid.x, mid.y, mid.z, ry, () => this.card(o.cell ?? 'festone', L * 1.12, h, 0, 0, 0, { rx: s, flip: i % 2 === 1 }), 1, { rz: up });
    }
    if (o.hues) for (let s = 0.12; s < len; s += o.every ?? 0.3) { const p = c.getPointAt(s / len); this.bulb(p.x + rnd(-0.04, 0.04), p.y + rnd(-0.05, 0.03), p.z + rnd(-0.04, 0.04), pick(o.hues)); }
    return this;
  }
  /** Filo di lucine nude. */
  lights(pts: P3[], hues: number[], every = 0.42, size = 0.032): this {
    this.add(tube(pts, 0.006, 3, 2), 'liscio', '#0d1310', 0, 0, 0, { o: 0 });
    const c = new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), len = c.getLength();
    for (let s = every / 2; s < len; s += every) { const p = c.getPointAt(s / len); this.bulb(p.x, p.y - 0.03, p.z, pick(hues), size); }
    return this;
  }
  icicles(x1: number, z1: number, x2: number, z2: number, y: number, n: number, long = 0.4): this { for (let k = 0; k < n; k++) { const t = (k + rnd()) / n, h = rnd(0.25, 1) ** 1.6 * long + 0.05; this.add(cone(0.012 + h * 0.045, h, 5), 'ghiaccio', '#a9cbdc', x1 + (x2 - x1) * t, y - h / 2, z1 + (z2 - z1) * t, { rx: Math.PI, o: 0 }); } return this; }
  snow(w: number, h: number, d: number, x: number, y: number, z: number, o: Look = {}): this { return this.add(heap(w, h, d, Math.max(w, d) > 0.8 ? 26 : 14), 'neve', '#cfdde8', x, y, z, { o: 0.4, ...o }); }
  bauble(x: number, y: number, z: number, r: number, color: string): this { this.add(ball(r, r > 0.2 ? 24 : 12), 'metallo', color, x, y, z, { o: 0.5 }); return this.add(cyl(r * 0.18, r * 0.18, r * 0.2, 8), 'metallo', '#b8923c', x, y + r * 1.06, z, { o: 0 }); }
  /** Pacco regalo con carta, nastro e fiocco. */
  gift(w: number, h: number, d: number, x: number, y: number, z: number, o: { ry?: number; c?: string; n?: string; carta?: 0 | 1 | 2 } = {}): this {
    this.at(x, y, z, o.ry ?? 0, () => {
      const ribbon = o.n ?? '#c9ad68', t = Math.min(w, d) * 0.13;
      this.box(w, h, d, 0, 0, 0, 'velluto', o.c ?? '#8a2620', { r: 0.006 });
      if (o.carta) { const cell = o.carta === 1 ? 'pacco' : 'pacco2', e = 0.004; this.card(cell, w, h, 0, h / 2, d / 2 + e); this.card(cell, w, h, 0, h / 2, -d / 2 - e, { ry: Math.PI }); this.card(cell, d, h, w / 2 + e, h / 2, 0, { ry: Math.PI / 2 }); this.card(cell, d, h, -w / 2 - e, h / 2, 0, { ry: -Math.PI / 2 }); this.card(cell, w, d, 0, h + e, 0, { rx: -Math.PI / 2 }); }
      this.box(w + 0.014, h + 0.012, t, 0, 0, 0, 'damasco', ribbon, { r: 0.003, o: 0 }).box(t, h + 0.013, d + 0.014, 0, 0, 0, 'damasco', ribbon, { r: 0.003, o: 0 });
      for (const s of [-1, 1]) this.add(ring(t * 0.95, t * 0.24, 9, 5), 'damasco', ribbon, s * t * 0.95, h + t * 0.75, 0, { ry: 0.5 * s, o: 0 });
      this.add(ball(t * 0.42, 7), 'damasco', ribbon, 0, h + t * 0.42, 0, { o: 0 });
    });
    return this;
  }
  candle(x: number, y: number, z: number, h: number, color = '#b9b09a', lit = true): this {
    this.add(cyl(0.021, 0.024, h, 9), 'liscio', color, x, y + h / 2, z, { o: 0.3 }).add(cyl(0.042, 0.03, 0.018, 9), 'metallo', '#a8823a', x, y + 0.009, z, { o: 0.3 });
    if (lit) { this.add(new SphereGeometry(0.012, 7, 6).scale(1, 2.4, 1), 'liscio', '#ffb648', x, y + h + 0.032, z, { k: K.sempre, e: 2.4 }); this.bulb(x, y + h + 0.035, z, 5, 0.055); }
    return this;
  }
  /** Quadro con cornice. */
  frame(cell: Cell, w: number, h: number, x: number, y: number, z: number, o: Turn & { c?: string; sup?: Sup } = {}): this {
    this.at(x, y, z, o.ry ?? 0, () => { const t = 0.045, c = o.c ?? '#4a3020', s = o.sup ?? 'noce'; for (const k of [-1, 1]) this.box(w + t * 2, t, 0.035, 0, (k * (h + t)) / 2 - t / 2, 0.018, s, c, { r: 0.008 }).box(t, h, 0.035, (k * (w + t)) / 2, -h / 2, 0.018, s, c, { r: 0.008, t: true }); this.card(cell, w, h, 0, 0, 0.012); }, 1, { rz: o.rz ?? 0 });
    return this;
  }
}

/** Ombre di contatto: ogni vertice guarda i volumi vicini; il pavimento è scuro sotto e attorno agli oggetti. */
export function shadeStage(s: Stage, floorY: number): void {
  const b = s.solid, R = 0.42;
  for (let i = 0; i < b.own.length; i++) {
    if (b.kind[i * 4 + 1] === K.vetro || b.own[i] === -2) continue;
    const x = b.pos[i * 3]!, y = b.pos[i * 3 + 1]!, z = b.pos[i * 3 + 2]!, nx = b.nor[i * 4]!, ny = b.nor[i * 4 + 1]!, nz = b.nor[i * 4 + 2]!;
    let occ = 0;
    for (let k = 0; k < s.volumes.length; k++) {
      const v = s.volumes[k]!;
      if (k === b.own[i] || !v[6] || x < v[0]! - R || x > v[3]! + R || y < v[1]! - R || y > v[4]! + R || z < v[2]! - R || z > v[5]! + R) continue;
      const dx = Math.max(v[0]! - x, 0, x - v[3]!) * (x < v[0]! ? 1 : -1), dy = Math.max(v[1]! - y, 0, y - v[4]!) * (y < v[1]! ? 1 : -1), dz = Math.max(v[2]! - z, 0, z - v[5]!) * (z < v[2]! ? 1 : -1), d = Math.hypot(dx, dy, dz), size = Math.min(1, 0.25 + Math.max(v[3]! - v[0]!, v[4]! - v[1]!, v[5]! - v[2]!) * 1.6);
      const face = d < 0.004 ? 0.55 : Math.max(0, (dx * nx + dy * ny + dz * nz) / d) * 0.8 + 0.12;
      occ += face * (1 - d / R) ** 2 * size * v[6]!;
    }
    let ao = 1 / (1 + occ * 1.25);
    if (ny < 0.5) { const h = Math.max(0, y - floorY); ao *= 1 - (0.5 - ny * 0.3) * Math.max(0, 1 - h / 0.6) ** 2; }
    b.nor[i * 4 + 3] = Math.max(0.12, Math.min(1, ao));
  }
}
