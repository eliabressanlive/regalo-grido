// Scolpisce i tre Brinati e scrive assets/brinati.bin (forme in tre livelli e schegge), assets/brinati.webp (colore, normali, lucido, luce)
// e crates/sim/src/foe_data.rs (ossa, occhi e luci per il core): dopo averlo lanciato va ricompilato tutto con npm run build.
// Parte dal corpo umano CC0 di MakeHuman (scripts/corpo.ts); panni, brina, luminarie, zampogna e attrezzi nascono qui.
// Uso: node scripts/brinati.ts
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CHROME, Page } from './browser.ts';
import { add, BONE, clamp, cross, len, mix, mix3, mul, norm, restPose, sculptHuman, step, sub, type Body, type Fist, type V3 } from './corpo.ts';
import { bake, cells, count, dice, fbm, join, lighten, noise, pack, piece, placed, Rays, ridged, skyOf, smooth, trim, type Baked, type Piece, type Spot } from './cottura.ts';

const TAU = Math.PI * 2, SIZE = 1024;
/** Livelli di dettaglio: per la cottura, da vicino, a media distanza, da lontano. */
type Level = -1 | 0 | 1 | 2;
type Skin = [number, number, number];
const only = (b: number): Skin => [b, b, 1];
const blend = (a: number, b: number, wa: number): Skin => (wa >= 0.5 ? [a, b, wa] : [b, a, 1 - wa]);
/** Quale valore usare a seconda del livello: cottura e vicino, medio, lontano. */
const by = (l: Level, near: number, mid: number, far: number, fine = near) => (l === -1 ? fine : l === 0 ? near : l === 1 ? mid : far);

// ---- Forme di base ----
interface Sheet {
  nu: number; nv: number; at: (u: number, v: number) => V3; size: [number, number]; st?: (u: number, v: number) => [number, number];
  skin: (p: V3, u: number, v: number) => Skin; mat: string; isle: string; flip?: boolean; back?: boolean; kind?: number; hard?: boolean;
}
/** Una lamina nu × nv: `at` va da u, v in [0, 1] allo spazio. `back` ne aggiunge il rovescio, `hard` lascia gli spigoli vivi. */
function sheet(o: Sheet): Piece {
  const m = piece(), put = (u: number, v: number) => {
    const p = o.at(u, v); m.p.push(...p); m.uv.push(u * o.size[0], v * o.size[1]); m.st.push(...(o.st?.(u, v) ?? [u * o.size[0], v * o.size[1]])); m.skin.push(...o.skin(p, u, v)); m.isle.push(o.isle); m.mat.push(o.mat); m.kind.push(o.kind ?? 0);
  };
  const face = (a: number, b: number, c: number, d: number) => { if (o.flip) m.tri.push(a, c, b, b, c, d); else m.tri.push(a, b, c, b, d, c); };
  if (o.hard) for (let j = 0; j < o.nv; j++) for (let i = 0; i < o.nu; i++) { const k = count(m); for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] as const) put(x / o.nu, y / o.nv); face(k, k + 1, k + 2, k + 3); }
  else {
    for (let j = 0; j <= o.nv; j++) for (let i = 0; i <= o.nu; i++) put(i / o.nu, j / o.nv);
    for (let j = 0; j < o.nv; j++) for (let i = 0; i < o.nu; i++) { const k = j * (o.nu + 1) + i; face(k, k + 1, k + o.nu + 1, k + o.nu + 2); }
  }
  const thin: number[] = [];
  for (let t = 0; t < m.tri.length; t += 3) { // via i triangoli piatti delle punte
    const [a, b, c] = [0, 1, 2].map((k) => m.p.slice(m.tri[t + k]! * 3, m.tri[t + k]! * 3 + 3) as unknown as V3) as [V3, V3, V3];
    if (len(cross(sub(b, a), sub(c, a))) > 1e-9) thin.push(m.tri[t]!, m.tri[t + 1]!, m.tri[t + 2]!);
  }
  m.tri = thin;
  if (o.hard) flat(m); else smooth(m);
  return o.back ? join(m, reverse(m)) : m;
}
const flat = (m: Piece): Piece => smooth(m, Array.from({ length: count(m) }, (_, i) => i >> 2));
/** Il rovescio di una lamina: stessi punti dell'atlante, normale girata. */
function reverse(m: Piece): Piece {
  const tri: number[] = [];
  for (let t = 0; t < m.tri.length; t += 3) tri.push(m.tri[t]!, m.tri[t + 2]!, m.tri[t + 1]!);
  return { ...m, tri, kind: m.kind.map((k) => -(Math.abs(k) + 1)) };
}
/** Tubo che segue un percorso: `ring` dà centro, assi e raggi a ogni passo. */
function tube(o: { sides: number; steps: number; path: (t: number) => V3; radius: (t: number, a: number) => number; up: V3; size: [number, number]; skin: Sheet['skin']; mat: string; isle: string; hard?: boolean; kind?: number; squash?: number }): Piece {
  return sheet({
    nu: o.sides, nv: o.steps, size: o.size, skin: o.skin, mat: o.mat, isle: o.isle, kind: o.kind ?? 0, hard: o.hard ?? false, flip: false,
    at: (u, v) => {
      const a = -u * TAU, c = o.path(v), d = norm(sub(o.path(Math.min(1, v + 0.01)), o.path(Math.max(0, v - 0.01)))), x = norm(cross(d, o.up)), y = cross(x, d), r = o.radius(v, a);
      return add(add(c, x, Math.cos(a) * r), y, Math.sin(a) * r * (o.squash ?? 1));
    },
  });
}

// ---- Il corpo vestito ----
interface Dressed { b: Body; pivots: V3[]; skin: Float32Array; near: number[][]; group: (i: number, ...bones: number[]) => number; eye: V3; mouth: V3; skull: V3; scale: number }
function dress(recipe: Record<string, number>, height: number, hands: { S: Fist; D: Fist }): Dressed {
  const b = sculptHuman(recipe, height), { pivots, skin } = restPose(b, hands), near: Set<number>[] = Array.from({ length: b.p.length / 3 }, () => new Set());
  for (const q of b.quads) q.forEach(([i], k) => { const j = q[(k + 1) % 4]![0]; near[i]!.add(j); near[j]!.add(i); });
  const group = (i: number, ...bones: number[]) => (bones.includes(skin[i * 3]!) ? skin[i * 3 + 2]! : 0) + (skin[i * 3 + 1] !== skin[i * 3] && bones.includes(skin[i * 3 + 1]!) ? 1 - skin[i * 3 + 2]! : 0);
  const e = b.eyes.find((q) => q.c[0] > 0)!.c, scale = height / 1.74, y = e[1] + 0.036 * scale;
  let lo = 9, hi = -9; // il cranio misurato sopra gli occhi: davanti e dietro
  for (let i = 0; i < near.length; i++) if (near[i]!.size && Math.abs(b.p[i * 3]!) < 0.03 && Math.abs(b.p[i * 3 + 1]! - y) < 0.013) { lo = Math.min(lo, b.p[i * 3 + 2]!); hi = Math.max(hi, b.p[i * 3 + 2]!); }
  return { b, pivots, skin, near: near.map((s) => [...s]), group, eye: e, mouth: b.lips, skull: [0, y, (lo + hi) / 2], scale };
}
const at = (d: Dressed, i: number): V3 => [d.b.p[i * 3]!, d.b.p[i * 3 + 1]!, d.b.p[i * 3 + 2]!];
/** Leviga la pelle dove `mask` lo chiede: sotto i panni non si contano né dita né ombelico. */
function melt(d: Dressed, mask: (p: V3, i: number) => number, times: number): void {
  const n = d.near.length, w = Float64Array.from({ length: n }, (_, i) => (d.near[i]!.length ? mask(at(d, i), i) : 0));
  for (let k = 0; k < times; k++) {
    const next = d.b.p.slice();
    for (let i = 0; i < n; i++) { if (w[i]! <= 0) continue; for (let a = 0; a < 3; a++) { let s = 0; for (const j of d.near[i]!) s += d.b.p[j * 3 + a]!; next[i * 3 + a] = mix(d.b.p[i * 3 + a]!, s / d.near[i]!.length, w[i]! * 0.6); } }
    d.b.p.set(next);
  }
}
function normals(d: Dressed): Float64Array {
  const n = new Float64Array(d.b.p.length);
  for (const q of d.b.quads) {
    const [a, b, c, e] = q.map(([i]) => at(d, i)) as [V3, V3, V3, V3], f = cross(sub(c, a), sub(e, b));
    for (const [i] of q) for (let k = 0; k < 3; k++) n[i * 3 + k]! += f[k]!;
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i]! /= l; n[i + 1]! /= l; n[i + 2]! /= l; }
  return n;
}
/** Sposta la superficie verso l'esterno: è così che i panni hanno spessore. */
function swell(d: Dressed, by: (p: V3, i: number, n: V3) => number): void {
  const n = normals(d);
  for (let i = 0; i < d.near.length; i++) { if (!d.near[i]!.length) continue; const v: V3 = [n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!], k = by(at(d, i), i, v); for (let a = 0; a < 3; a++) d.b.p[i * 3 + a]! += v[a]! * k; }
}
/** Da corpo a pezzo da cuocere: taglia le isole delle UV e assegna i materiali. */
function skinOf(d: Dressed, mat: (p: V3, i: number, part: string) => string, hide: (p: V3, part: string) => boolean = () => false): Piece {
  const { b } = d, n = normals(d), parent = new Int32Array(b.uv.length / 2).map((_, i) => i), root = (a: number): number => { while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!; return a; };
  for (const q of b.quads) for (let k = 1; k < 4; k++) parent[root(q[k]![1])] = root(q[0]![1]);
  const islands = new Map<number, number[]>();
  b.quads.forEach((q, k) => { const r = root(q[0]![1]); const l = islands.get(r); if (l) l.push(k); else islands.set(r, [k]); });
  const m = piece();
  for (const list of islands.values()) {
    const c = list.reduce<V3>((a, k) => add(a, at(d, b.quads[k]![0]![0]), 1 / list.length), [0, 0, 0]), side = c[0] < 0 ? 'S' : 'D', big = list.length;
    if (big === 293) continue; // il fondo delle orbite: ci sono gli occhi
    const parts = new Map<string, number[]>();
    for (const k of list) {
      const q = b.quads[k]!, mean = q.reduce<V3>((a, [i]) => add(a, at(d, i), 0.25), [0, 0, 0]), w = (...bones: number[]) => q.reduce((a, [i]) => a + d.group(i, ...bones), 0) / 4;
      const part = b.mouth.has(k) ? 'bocca' : big > 3500 ? (w(4, 5, 6) > 0.5 ? 'braccioS' : w(7, 8, 9) > 0.5 ? 'braccioD' : w(10, 11, 12) > 0.5 ? 'gambaS' : w(13, 14, 15) > 0.5 ? 'gambaD' : 'busto') : big > 3000 ? (mean[2] < d.pivots[2]![2] + 0.036 * d.scale ? 'viso' : 'nuca') : c[1] > 0.4 ? `mano${side}` : `piede${side}`;
      if (hide(mean, part)) continue;
      const l = parts.get(part); if (l) l.push(k); else parts.set(part, [k]);
    }
    for (const [part, quads] of parts) {
      let flatArea = 0, area = 0;
      for (const k of quads) { const q = b.quads[k]!, P = q.map(([i]) => at(d, i)) as [V3, V3, V3, V3], T = q.map(([, t]) => [b.uv[t * 2]!, b.uv[t * 2 + 1]!] as const); area += len(cross(sub(P[2], P[0]), sub(P[3], P[1]))) / 2; flatArea += Math.abs((T[2]![0] - T[0]![0]) * (T[3]![1] - T[1]![1]) - (T[3]![0] - T[1]![0]) * (T[2]![1] - T[0]![1])) / 2; }
      const s = Math.sqrt(area / Math.max(flatArea, 1e-9)), ids = new Map<string, number>();
      for (const k of quads) {
        const v = b.quads[k]!.map(([i, t]) => {
          const key = `${i}/${t}`; let id = ids.get(key);
          if (id === undefined) { ids.set(key, id = count(m)); const p = at(d, i); m.p.push(...p); m.n.push(n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!); m.uv.push(b.uv[t * 2]! * s, b.uv[t * 2 + 1]! * s); m.st.push(0, 0); m.skin.push(d.skin[i * 3]!, d.skin[i * 3 + 1]!, d.skin[i * 3 + 2]!); m.isle.push(part); m.mat.push(mat(p, i, part)); m.kind.push(0); }
          return id;
        }) as [number, number, number, number];
        m.tri.push(v[0], v[1], v[2], v[0], v[2], v[3]);
      }
    }
  }
  return m;
}
/** Calotta dell'occhio, uguale per tutti e due. */
function eyes(d: Dressed, l: Level): Piece {
  return join(...d.b.eyes.map((e) => sheet({
    nu: by(l, 8, 6, 4, 16), nv: by(l, 2, 1, 1, 6), size: [0.02 * d.scale, 0.02 * d.scale], mat: 'occhio', isle: 'occhio', skin: () => only(BONE.testa),
    at: (u, v) => { const a = u * TAU, f = v * 1.25, r = e.r * 0.985; return [e.c[0] + Math.cos(a) * Math.sin(f) * r, e.c[1] + Math.sin(a) * Math.sin(f) * r, e.c[2] - Math.cos(f) * r]; },
  })).map((m) => { for (let i = 0; i < count(m); i++) { const e = d.b.eyes[m.p[i * 3]! < 0 === d.b.eyes[0]!.c[0] < 0 ? 0 : 1]!, x = (m.p[i * 3]! - e.c[0]) / e.r, y = (m.p[i * 3 + 1]! - e.c[1]) / e.r; m.uv[i * 2] = (x + 1) * 0.01 * d.scale; m.uv[i * 2 + 1] = (y + 1) * 0.01 * d.scale; m.st[i * 2] = x; m.st[i * 2 + 1] = y; } return m; }));
}

// ---- Materiali: colori come si vedono a schermo, il core della grafica li eleva al quadrato ----
type Paint = (q: Spot) => void;
const tone = (q: Spot, r: number, g: number, b: number) => { q.r = r; q.g = g; q.b = b; };
const blendTo = (q: Spot, r: number, g: number, b: number, k: number) => { q.r = mix(q.r, r, k); q.g = mix(q.g, g, k); q.b = mix(q.b, b, k); };
/** Solchi lungo le linee di livello di `v`: 0 in piano, 1 nel fondo. */
const groove = (v: number, wide = 0.3) => { const f = Math.abs(v - Math.floor(v) - 0.5) * 2; return clamp((f - 1 + wide) / wide) ** 1.4; };

/** Ciò che resta sotto il gelo: ghiaccio verde e profondo, e sopra una crosta di brina a ventagli che si stacca a placche. */
function frozen(d: Dressed, crust: number): Paint {
  const e = d.eye, m = d.mouth, k = d.scale;
  return (q) => {
    const X = q.x / k, Y = q.y / k, Z = q.z / k, low = fbm(X * 15, Y * 15, Z * 15, 4), c = cells(X * 44 + low, Y * 44, Z * 44 + low), fan = ridged(X * 70, Y * 110, Z * 70, 3);
    const de = Math.hypot((Math.abs(q.x) - e[0]) / 1.15, q.y - e[1], (q.z - e[2]) * 0.8) / k, hole = step(0.027, 0.013, de), slit = step(0.018, 0.006, Math.hypot(q.x / 2.2, (q.y - m[1]) * 1.6) / k) * step(0.02, -0.004, (q.z - m[2]) / k);
    const cover = step(-0.1, 0.12, low + crust + 0.2 * q.ny) * (1 - hole) * (1 - 0.4 * slit), seam = clamp((0.1 - (c.next - c.near)) / 0.1) * (1 - cover), v = 0.85 + 0.6 * low;
    tone(q, 0.16 * v, 0.37 * v, 0.34 * v); blendTo(q, 0.5, 0.84, 0.72, 0.6 * seam); blendTo(q, 0.6 + 0.3 * fan, 0.69 + 0.26 * fan, 0.7 + 0.25 * fan, 0.94 * cover); blendTo(q, 0.03, 0.08, 0.07, Math.max(hole, 0.3 * slit));
    q.h = k * (0.0022 * cover * (0.5 + 0.8 * fan) + 0.0012 * low - 0.0007 * seam - 0.002 * hole);
    q.ice = 0.85 * (1 - cover) * (1 - hole); q.gloss = mix(0.9, 0.22, cover); q.frost = 0.3 * cover; q.glow = 0.55 * seam * step(0.022, 0.04, de);
  };
}
/** Occhi senza pupilla: una luce d'aurora in fondo al ghiaccio. */
const eyePaint: Paint = (q) => { const r = Math.hypot(q.s, q.t), ray = 0.5 + 0.5 * noise(Math.atan2(q.t, q.s) * 5, r * 4, 3), k = step(0.95, 0.15, r); tone(q, mix(0.04, 0.72, k * k) + 0.1 * ray, mix(0.3, 1, k), mix(0.2, 0.7, k) + 0.08 * ray); q.glow = mix(0.74, 1, k); q.gloss = 0.9; q.sky = 1; };
const mouthPaint: Paint = (q) => { tone(q, 0.1, 0.12, 0.17); q.gloss = 0.5; };
interface Hide { r: number; g: number; b: number; grain?: number; frost?: number }
/** Base di stoffe e cuoio gelati: grana, pieghe, crepe. */
function leather(q: Spot, k: number, o: Hide): void {
  const X = q.x / k, Y = q.y / k, Z = q.z / k, g = cells(X * 300, Y * 300, Z * 300), big = fbm(X * 24, Y * 24, Z * 24, 4), crack = clamp((ridged(X * 34, Y * 34, Z * 34, 2) - 0.86) * 7);
  q.h += k * (0.00022 * (o.grain ?? 1) * clamp(g.next - g.near) + 0.0011 * big - 0.0005 * crack);
  const v = 0.86 + 0.5 * big + 0.1 * (g.id - 0.5);
  tone(q, o.r * v, o.g * v, o.b * v); blendTo(q, 0.12, 0.13, 0.16, 0.6 * crack);
  q.gloss = 0.42 + 0.3 * big; q.frost = o.frost ?? 0.62;
}
/** Borchia tonda in (a, b), in metri. */
const stud = (q: Spot, a: number, b: number, r: number, high: number, shine = 0.8) => { const d = Math.hypot(a, b) / r; if (d < 1) { q.h += high * Math.sqrt(1 - d * d); blendTo(q, 0.4, 0.45, 0.52, shine); q.gloss = 0.85; } else if (d < 1.35) blendTo(q, 0.07, 0.08, 0.1, 0.6 * (1.35 - d) / 0.35); };
const wrap = (v: number, step: number) => (v / step - Math.floor(v / step) - 0.5) * step;
/** Spago stretto attorno all'impugnatura. */
const twine: Paint = (q) => { const t = wrap(q.t + q.s * 0.12, 0.0052) / 0.0052; q.h = 0.0011 * Math.sqrt(1 - 4 * t * t * 0.98); const v = 0.75 + 0.4 * noise(q.s * 900, q.t * 200, 1); tone(q, 0.42 * v, 0.4 * v, 0.37 * v); blendTo(q, 0.12, 0.12, 0.13, clamp(Math.abs(t) * 5 - 1.6)); q.frost = 0.7; q.gloss = 0.1; };
/** Ghiaccio di grondaia: verde in profondità, chiaro sugli spigoli, bolle e fratture dentro. */
const icePaint: Paint = (q) => {
  const f = ridged(q.x * 42, q.y * 17, q.z * 42, 3), c = cells(q.x * 60, q.y * 24, q.z * 60), v = 0.5 + 0.5 * fbm(q.x * 30, q.y * 13, q.z * 30, 3);
  q.h = 0.0007 * v; tone(q, mix(0.24, 0.68, v), mix(0.5, 0.9, v), mix(0.48, 0.84, v)); blendTo(q, 0.88, 1, 0.95, clamp((f - 0.82) * 5) * 0.8 + clamp((0.06 - (c.next - c.near)) * 14) * 0.6);
  q.ice = 1; q.gloss = 1; q.glow = 0.34 * clamp((f - 0.72) * 4);
};
/** Penna di brina: bianca, con la costa e le barbe oblique. */
const rimePaint: Paint = (q) => { const c = Math.abs(wrap(q.s, 0.055)), b = groove((q.t + c * 0.9) / 0.0085, 0.45), v = clamp(0.8 + 0.3 * noise(q.s * 90, q.t * 40, 2) - 0.35 * b); tone(q, 0.44 + 0.5 * v, 0.48 + 0.51 * v, 0.48 + 0.49 * v); q.h = -0.001 * b; q.ice = 0.3; q.gloss = 0.35; q.glow = 0.3 * clamp(b - 0.5); };
/** Legno stagionato. */
const woodPaint: Paint = (q) => { const g = noise(q.s * 260, q.t * 7, 2), v = 0.75 + 0.45 * g; tone(q, 0.45 * v, 0.35 * v, 0.26 * v); q.h = 0.0007 * g - 0.0009 * groove(q.s * 40 + noise(q.t * 5, 1, 1), 0.3); q.gloss = 0.25; q.frost = 0.7; };
/** Lamiera graffiata, ruggine nei graffi. */
const metalPaint: Paint = (q) => { const g = noise(q.x * 30, q.y * 30, q.z * 30), s = clamp((ridged(q.s * 60, q.t * 14, 3, 2) - 0.85) * 7), v = 0.85 + 0.3 * g; tone(q, 0.5 * v, 0.54 * v, 0.57 * v); blendTo(q, 0.42, 0.25, 0.14, 0.7 * s); q.h = -0.0004 * s; q.gloss = 0.8 - 0.5 * s; q.frost = 0.55; };
const rubberPaint: Paint = (q) => { const v = 0.8 + 0.3 * noise(q.s * 200, q.t * 200, 1); tone(q, 0.13 * v, 0.135 * v, 0.15 * v); q.h = 0.0008 * Math.sin(q.t * 700); q.gloss = 0.35; q.frost = 0.45; };
/** Maglia a righe: `s` e `t` in metri. */
const knit = (a: V3, b: V3): Paint => (q) => { const c = Math.floor(q.t / 0.06) & 1 ? a : b, v = 0.75 + 0.35 * Math.abs(Math.sin(q.s * 420)) * Math.abs(Math.sin(q.t * 420 + q.s * 210)); tone(q, c[0] * v, c[1] * v, c[2] * v); q.h = 0.0016 * (v - 0.75); q.gloss = 0.08; q.frost = 0.7; };
/** Lente: scura ai bordi, due focolai d'aurora dove c'erano gli occhi, una crepa. `s` e `t` vanno da -1 a 1. */
const lensPaint: Paint = (q) => {
  const x = Math.abs(q.s), spot = Math.exp(-(((x - 0.36) / 0.2) ** 2) - (q.t / 0.55) ** 2), rim = Math.max(step(0.9, 0.95, x), step(0.74, 0.84, Math.abs(q.t))), crack = step(0.045, 0.01, Math.abs(q.t - 0.5 * q.s - 0.25 * noise(q.s * 6, 1, 1))) * (1 - rim);
  tone(q, 0.1 + 0.5 * spot, 0.34 + 0.66 * spot, 0.24 + 0.44 * spot); blendTo(q, 0.85, 1, 0.9, crack); q.glow = 0.72 + 0.28 * Math.max(spot, 0.8 * crack); q.gloss = 1; q.sky = 1;
  if (rim > 0) { blendTo(q, 0.14, 0.14, 0.16, rim); q.h = 0.003 * rim; q.glow *= 1 - rim; q.frost = 0.6 * rim; q.gloss = mix(1, 0.3, rim); }
};

// ---- Gelo e cose addosso ----
/** Ghiaccioli: ognuno pende dritto dalla sua radice, com'è gelato. */
function icicles(l: Level, roots: V3[], long: number | ((i: number) => number), wide: number, isle: string, bone: number, white = false): Piece {
  const roll = dice(roots.length * 7 + isle.length), out: Piece[] = [], fat = by(l, 1, 1.4, 2);
  roots.forEach((p, i) => {
    const far = (typeof long === 'number' ? long : long(i)) * (0.45 + 0.85 * roll()), w = wide * (0.7 + 0.6 * roll()), thin = (t: number) => w * fat * (1 - t) ** 0.8 + 0.0004;
    if (i % by(l, 1, 2, 4)) return;
    out.push(shard(add(p, [0, 0.008, 0]), add(p, [white ? -0.55 * p[0] : 0, -far, white ? -0.018 : 0]), [1, 0, 0], thin, thin, l, `ghiacciolo.${isle}${i}`, () => only(bone), 0, [2, 1, 1], i + 1, white && i % 3 ? 'brina' : 'ghiaccio'));
  });
  return join(...out);
}
interface Rime { spots: [number, number, number][]; z: number; wind: V3; seed: number; skin: (p: V3) => Skin; each: number }
/** Galaverna: penne di brina cresciute sottovento mentre il corpo stava fermo nella bufera. `spots`: direzione, quota, lunghezza. */
function rime(d: Dressed, body: Rays, l: Level, o: Rime): Piece {
  const roll = dice(o.seed), k = d.scale, out: Piece[] = [], keep = by(l, o.each, Math.ceil(o.each / 2), 1), fat = by(l, 1, 1.5, 2.2);
  o.spots.forEach(([a, y, long], i) => {
    for (let j = 0; j < o.each; j++) {
      const A = a + (roll() - 0.5) * 0.55, Y = y * k + (roll() - 0.5) * 0.06 * k, far = long * k * (0.55 + 0.7 * roll()), tx = roll() - 0.5, ty = roll() - 0.5;
      if (j >= keep || (l === 2 && i % 2)) continue;
      const S = Math.sin(A), C = -Math.cos(A), h = body.cast(S * 0.5, Y, o.z + C * 0.5, -S, 0, -C, 0.5);
      if (h === Infinity) continue;
      const r = 0.5 - h - 0.008 * k, p: V3 = [S * r, Y, o.z + C * r], go = norm(add(add([S, 0.3, C], o.wind), [tx * 0.7, ty * 0.6, 0]));
      out.push(shard(p, add(p, go, far), [0, 1, 0], (t) => k * fat * 0.0115 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.78 * t)) + 0.0004, (t) => k * 0.0045 * (1 - t) + 0.0004, l, `brina.${o.seed}.${i}.${j}`, () => o.skin(p), 0, [2, 1, 1], i * 3 + j + 1, 'brina'));
    }
  });
  return join(...out);
}
/** Cappuccio rigido di gelo: aperto sul viso, gonfio sull'orlo, a punta dietro. `v` scende dalla cima al collo. */
const hoodAt = (d: Dressed) => (u: number, v: number): V3 => {
  const k = d.scale, C = d.skull, foot = d.pivots[2]![1] - 0.105 * k, el = mix(1.5, -1.25, v), open = 0.86 * Math.sqrt(clamp(1 - ((el + 0.12) / 0.86) ** 2)), a = open + u * (TAU - 2 * open), c = Math.cos(a), s = Math.sin(a);
  const edge = Math.exp(-((Math.min(u, 1 - u) / 0.07) ** 2)) * step(0.95, 0.6, el), behind = step(0.1, -0.9, c), r = 1 / Math.hypot((Math.cos(el) * s) / 0.108, Math.sin(el) / (el > 0 ? 0.12 : 0.185), (Math.cos(el) * c) / 0.128);
  const R = (r + 0.05 * behind * Math.exp(-(((el - 0.62) / 0.42) ** 2)) + 0.062 * step(-0.45, -1.1, el)) * k;
  return [s * Math.cos(el) * R, Math.max(C[1] + Math.sin(el) * R, foot), C[2] + 0.012 * k - c * Math.cos(el) * R - 0.024 * k * edge];
};
function hood(d: Dressed, l: Level, mat: string): Piece {
  const k = d.scale, foot = d.pivots[2]![1] - 0.105 * k;
  return sheet({ nu: by(l, 14, 8, 6, 64), nv: by(l, 8, 5, 3, 32), size: [0.62 * k, 0.4 * k], mat, isle: 'cappuccio', back: l < 2, st: (u, v) => [u * 0.62, v * 0.4], at: hoodAt(d), skin: (p) => blend(BONE.testa, BONE.petto, step(foot + 0.01 * k, foot + 0.07 * k, p[1])) });
}
/** Profilo del cappellaccio, dalla cima alla tesa: raggio e quota. */
const HAT = [[0, 0.152], [0.05, 0.146], [0.083, 0.118], [0.094, 0.055], [0.102, 0.006], [0.15, -0.002], [0.205, -0.022]] as const;
const hatAt = (d: Dressed) => (u: number, v: number): V3 => {
  const f = clamp(v) * (HAT.length - 1), i = Math.min(HAT.length - 2, Math.floor(f)), a = u * TAU, r = mix(HAT[i]![0], HAT[i + 1]![0], f - i), y = mix(HAT[i]![1], HAT[i + 1]![1], f - i), wide = step(0.1, 0.205, r);
  return [Math.sin(a) * r * d.scale, d.skull[1] + (0.038 + y + wide * (0.024 * Math.sin(a * 2 + 0.7) + 0.012 * Math.sin(a * 3))) * d.scale, d.skull[2] + 0.004 - Math.cos(a) * r * 1.08 * d.scale];
};
const hat = (d: Dressed, l: Level): Piece => sheet({ nu: by(l, 14, 9, 6, 56), nv: by(l, 6, 6, 3, 30), size: [0.9 * d.scale, 0.36 * d.scale], mat: 'feltro', isle: 'cappello', back: l < 2, st: (u, v) => [u, v], at: hatAt(d), skin: () => only(BONE.testa) });
/** Maschera da sci incrinata: dietro la lente si vede solo l'aurora. */
function goggles(d: Dressed, l: Level): Piece {
  const k = d.scale, y0 = d.eye[1] + 0.003 * k, z0 = d.skull[2], r = (a: number) => 1 / Math.hypot(Math.sin(a) / 0.08, Math.cos(a) / (Math.cos(a) > 0 ? 0.112 : 0.1)), on = (a: number, y: number, out: number): V3 => [Math.sin(a) * (r(a) + out) * k, y0 + y * k, z0 - Math.cos(a) * (r(a) + out) * k], skin = () => only(BONE.testa);
  return join(
    sheet({ nu: by(l, 8, 5, 3, 40), nv: by(l, 4, 2, 2, 16), size: [0.2 * k, 0.066 * k], mat: 'lente', isle: 'lente', skin, st: (u, v) => [u * 2 - 1, v * 2 - 1], at: (u, v) => on((u - 0.5) * 2.1, (0.5 - v) * 0.066, 0.004 + 0.016 * Math.sqrt(clamp(1 - (v * 2 - 1) ** 2)) * step(0, 0.08, Math.min(u, 1 - u))) }),
    sheet({ nu: by(l, 8, 5, 4, 40), nv: 1, size: [0.34 * k, 0.026 * k], mat: 'gomma', isle: 'elastico', skin, at: (u, v) => on(1.05 + u * (TAU - 2.1), (0.5 - v) * 0.026, 0.006) }),
  );
}
/** Sciarpa: un giro al collo e due code che il vento si porta dietro. */
function scarf(d: Dressed, trunk: Rays, l: Level, long: [number, number]): Piece {
  const k = d.scale, N = d.pivots[2]!, y = N[1] - 0.05 * k, z = N[2] + 0.004 * k;
  return join(
    tube({ sides: by(l, 6, 4, 3, 16), steps: by(l, 12, 7, 5, 48), path: (t) => { const a = Math.PI + t * TAU * 1.04; return [Math.sin(a) * 0.08 * k, y + (0.012 * Math.cos(a) + 0.008 * Math.sin(2 * a)) * k, z - Math.cos(a) * 0.086 * k]; }, radius: () => 0.028 * k, squash: 1.4, up: [0, 1, 0], size: [0.19 * k, 0.55 * k], mat: 'sciarpa', isle: 'sciarpa', skin: () => only(BONE.petto) }),
    ...long.map((far, i) => sheet({
      nu: 1, nv: by(l, 7, 4, 2, 24), size: [0.1 * k, far * k], mat: 'sciarpa', isle: `coda${i}`, back: true,
      at: (u, v) => { const Y = y - far * k * v, x = (i ? 0.035 : -0.04) * k + (0.5 - u) * 0.095 * k + 0.02 * k * Math.sin(v * 5 + i * 2) * v, h = trunk.cast(x, Math.min(Y, N[1] - 0.07 * k), z + 0.5, 0, 0, -1, 0.6); return [x, Y, (h === Infinity ? z + 0.1 * k : z + 0.5 - h) + (0.02 + 0.012 * i + 0.05 * v) * k]; },
      skin: (_, _u, v) => blend(BONE.petto, BONE.sciarpa, step(0.45, 0.02, v)),
    })),
  );
}
interface Wire { a: number; turns: number; y: [number, number]; z: number; out: number }
/** Il filo della luminaria: gira attorno al busto scendendo. */
const wireAt = (d: Dressed, body: Rays, o: Wire, more = 0) => (t: number): V3 => { const a = o.a + t * o.turns * TAU, y = (mix(o.y[0], o.y[1], t) + 0.014 * Math.sin(a * 2.3)) * d.scale, r = girth(body, y, o.z, a) + (o.out + more) * d.scale; return [Math.sin(a) * r, y, o.z - Math.cos(a) * r]; };
/** Le sette lampadine lungo il filo: sono la barra della vita, si spengono dall'ultima alla prima. */
const BULBS = [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95];
function wire(d: Dressed, body: Rays, l: Level, o: Wire): Piece {
  const k = d.scale, path = wireAt(d, body, o), out = wireAt(d, body, o, 0.03), end = path(1), trunk = (p: V3) => blend(BONE.petto, BONE.bacino, step(0.98 * k, 1.12 * k, p[1])), thick = 0.0046 * k * by(l, 1, 1.4, 2);
  return join(
    tube({ sides: by(l, 3, 3, 3, 6), steps: by(l, 40, 20, 10, 160), path, radius: () => thick, up: [0, 1, 0], size: [0.03 * k, 2.4 * k], skin: trunk, mat: 'gomma', isle: 'filo' }),
    tube({ sides: 3, steps: by(l, 5, 3, 1, 20), path: (t) => add(end, [0.03 * k * Math.sin(t * 5), -0.36 * k * t, (end[2] < 0 ? -0.03 : 0.03) * k * t]), radius: () => thick, up: [1, 0, 0], size: [0.03 * k, 0.4 * k], skin: () => only(end[2] > 0 ? BONE.faldaDietro : end[0] < 0 ? BONE.faldaS : BONE.faldaD), mat: 'gomma', isle: 'capo' }),
    ...(l < 2 ? BULBS.map((t, i) => { const p = path(t); return shard(p, out(t), [0, 1, 0], (v) => k * (0.008 + 0.009 * Math.sin(v * 2.6)), (v) => k * (0.008 + 0.009 * Math.sin(v * 2.6)), l, `lampadina${i}`, () => trunk(p), 0, [2, 1, 1], i + 1); }) : []),
  );
}
/** Zampogna: otre sotto il braccio sinistro, ceppo, quattro canne a campana e il soffietto verso la bocca. */
function bagpipe(d: Dressed, l: Level): Piece {
  const k = d.scale, V = (x: number, y: number, z: number): V3 => [x * k, y * k, z * k], skin = () => only(BONE.petto), c = V(-0.19, 1.11, -0.13), ceppo = V(-0.045, 1, -0.25);
  const pipe = (a: V3, b: V3, r: number, bell: number, isle: string) => tube({ sides: by(l, 6, 4, 3, 12), steps: by(l, 4, 2, 1, 20), path: (t) => mix3(a, b, t), radius: (t) => r * k * (1 + bell * step(0.78, 1, t) + 0.25 * step(0.06, 0, t)), up: [1, 0, 0], size: [0.07 * k, len(sub(a, b))], skin, mat: 'canna', isle });
  const bag = sheet({ nu: by(l, 9, 6, 4, 28), nv: by(l, 6, 4, 2, 20), size: [0.6 * k, 0.34 * k], mat: 'otre', isle: 'otre', skin, at: (u, v) => { const a = u * TAU, f = v * Math.PI, r = Math.sin(f) * (1 + 0.1 * Math.sin(a * 2 + 1)); return [c[0] - Math.cos(a) * r * 0.095 * k, c[1] + Math.cos(f) * 0.155 * k, c[2] - Math.sin(a) * r * 0.11 * k]; } });
  return join(bag, pipe(add(c, V(0.05, -0.05, -0.05)), ceppo, 0.03, 0.1, 'ceppo'), pipe(ceppo, V(-0.2, 0.7, -0.44), 0.014, 1.5, 'canna1'), pipe(ceppo, V(-0.1, 0.56, -0.42), 0.0165, 1.7, 'canna2'), pipe(ceppo, V(0.02, 0.6, -0.4), 0.015, 1.6, 'canna3'), pipe(ceppo, V(0.1, 0.76, -0.4), 0.0125, 1.5, 'canna4'), pipe(add(c, V(0.05, 0.13, 0)), V(-0.03, 1.42, -0.2), 0.0095, 0.2, 'soffietto'));
}

// ---- Abiti ----
/** Anelli dello stivale: quota, avanti (-Z) dalla caviglia, mezza larghezza, davanti, dietro, inclinazione del piano in gradi. */
const BOOT: number[][] = [[0.462, 0.012, 0.064, 0.06, 0.066, 0], [0.4, 0.008, 0.061, 0.056, 0.067, 0], [0.32, 0.004, 0.057, 0.051, 0.064, 0], [0.22, 0.002, 0.046, 0.045, 0.05, 0], [0.135, 0.004, 0.042, 0.045, 0.047, 6], [0.082, 0.014, 0.041, 0.06, 0.074, 42], [0.052, 0.072, 0.043, 0.044, 0.052, 74], [0.037, 0.135, 0.049, 0.033, 0.037, 90], [0.031, 0.185, 0.046, 0.027, 0.031, 91], [0.027, 0.222, 0.035, 0.02, 0.026, 92], [0.024, 0.24, 0.003, 0.003, 0.003, 94]];
function boot(d: Dressed, l: Level, side: 'S' | 'D', mat: string, fat = 1): Piece {
  const k = d.scale, K = d.pivots[BONE[`gamba${side}`]]!, A = d.pivots[BONE[`piede${side}`]]!, shin = BONE[`gamba${side}`], foot = BONE[`piede${side}`];
  const ring = (t: number): number[] => { const f = clamp(t) * (BOOT.length - 1), i = Math.min(BOOT.length - 2, Math.floor(f)), g = (n: number) => BOOT[Math.min(BOOT.length - 1, Math.max(0, n))]!, x = f - i; return BOOT[0]!.map((_, c) => { const [a, b, e, h] = [g(i - 1)[c]!, g(i)[c]!, g(i + 1)[c]!, g(i + 2)[c]!]; return b + 0.5 * x * (e - a + x * (2 * a - 5 * b + 4 * e - h + x * (3 * (b - e) + h - a))); }); };
  return sheet({
    nu: by(l, 9, 6, 4, 28), nv: by(l, 10, 5, 3, 50), size: [0.3 * k, 0.66 * k], mat, isle: `stivale${side}`, st: (u, v) => [u, v],
    at: (u, v) => {
      const [y, z, w, f, b, tilt] = ring(v) as [number, number, number, number, number, number], a = u * TAU, c = Math.cos(a), s = Math.sin(a), T = (tilt * Math.PI) / 180, r = c > 0 ? f : b;
      const up = (c * r * Math.sin(T)) * fat, ahead = (c * r * Math.cos(T)) * fat, X = mix(A[0], K[0], clamp((y * k - A[1]) / (K[1] - A[1]))), Z = mix(A[2], K[2], clamp((y * k - A[1]) / (K[1] - A[1])));
      return [X + s * w * k * fat, Math.max(0.002, (y + up) * k), Z - (z + ahead) * k];
    },
    skin: (_, u, v) => blend(foot, shin, step(0.36, 0.56, v + 0.03 * Math.cos(u * TAU))),
  });
}
/** Raggio del corpo attorno all'asse verticale, alla quota `y` e nella direzione `a` (0 davanti, verso destra). */
const girth = (r: Rays, y: number, z: number, a: number, max = 0.4) => { const d = r.cast(0, y, z, Math.sin(a), 0, -Math.cos(a), max, true); return d === Infinity ? 0.1 : d; };
interface Skirt { top: number; hem: number; flare: (a: number) => number; gap: [number, number]; rag: number; nu: [number, number, number]; mat: string }
/** Falda a pannelli, aperta davanti: ogni lato segue la sua gamba, il dietro è libero. */
function skirt(d: Dressed, body: Rays, l: Level, o: Skirt): Piece {
  const z = d.pivots[0]![2], k = d.scale, R = Array.from({ length: 73 }, (_, i) => girth(body, o.top, z, (i / 72) * TAU)), ring = (a: number) => { const f = ((a / TAU + 1) % 1) * 72, i = Math.floor(f); return mix(R[i]!, R[(i + 1) % 73]!, f - i); };
  return sheet({
    nu: by(l, o.nu[0], o.nu[1], o.nu[2], 72), nv: by(l, 4, 2, 1, 16), size: [1.1 * k, o.top - o.hem], mat: o.mat, isle: 'falda', back: l < 2,
    st: (u, v) => [u * 1.1, v * (o.top - o.hem) / k],
    at: (u, v) => {
      const cut = mix(o.gap[0], o.gap[1], v), a = cut + u * (TAU - 2 * cut), fold = (Math.sin(a * 9 + 0.6) * 0.6 + Math.sin(a * 17 + 2) * 0.4) * 0.011 * k * v, r = ring(a) + 0.012 * k + o.flare(a) * k * (0.35 * v + 0.65 * v * v) + fold;
      const rag = o.rag * k * (0.6 * noise(a * 5, 3, 1) + 0.6 * noise(a * 13, 8, 2)) * step(0.75, 1, v);
      return [Math.sin(a) * r, mix(o.top, o.hem, v) + rag, z - Math.cos(a) * r];
    },
    skin: (_, u) => { const a = u * TAU, s = a < Math.PI ? BONE.faldaD : BONE.faldaS, back = step(0.9, 2.2, a < Math.PI ? a : TAU - a); return blend(BONE.faldaDietro, s, back); },
  });
}
/** Fascia chiusa attorno al corpo: cintura, colletto, bracciali. `rim` sporge dal corpo. */
function band(body: Rays, l: Level, o: { y: [number, number]; z: number; out: number; thick: number; nu: [number, number, number]; mat: string; isle: string; skin: Sheet['skin']; tilt?: (a: number) => number }): Piece {
  const lo = o.y[0], hi = o.y[1], high = hi - lo;
  return sheet({
    nu: by(l, o.nu[0], o.nu[1], o.nu[2], 64), nv: by(l, 3, 1, 1, 3), size: [0.95, high + 0.02], mat: o.mat, isle: o.isle, skin: o.skin,
    st: (u, v) => [u * 0.95, (v - 0.5) * (high + 0.02)],
    at: (u, v) => { const a = u * TAU, y0 = o.tilt?.(a) ?? 0, r = girth(body, (lo + hi) / 2 + y0, o.z, a) + o.out, w = v < 0.2 ? [hi, r - o.thick] : v < 0.5 ? [hi, r] : v < 0.8 ? [lo, r] : [lo, r - o.thick]; return by(l, 0, 1, 1) ? [Math.sin(a) * r, (v < 0.5 ? hi : lo) + y0, o.z - Math.cos(a) * r] : [Math.sin(a) * (w[1] as number), (w[0] as number) + y0, o.z - Math.cos(a) * (w[1] as number)]; },
  });
}
interface Yoke { neck: [number, number]; y: (a: number) => number; reach: (a: number) => number; low: (a: number) => number; puff: number; mat: string; nu: [number, number, number]; nv: [number, number, number] }
/** Mantella corta: parte dal collo e scende su spalle e petto. */
function yoke(d: Dressed, shoulders: Rays, l: Level, o: Yoke): Piece {
  const k = d.scale, z0 = d.pivots[2]![2] + 0.012 * k, nu = by(l, ...o.nu, 96), nv = by(l, ...o.nv, 20);
  const at = (a: number, v: number): V3 => {
    const w = Math.min(v / 0.9, 1), r = mix(mix(o.neck[0], o.neck[1], Math.sin(a) ** 2), o.reach(a), w ** 0.9), x = Math.sin(a) * r, z = z0 - Math.cos(a) * r * 0.94, y = mix(o.y(a), o.low(a), w ** 1.25) + o.puff * k * Math.sin(w * Math.PI) * 0.6;
    const over = shoulders.cast(x, y + 0.2, z, 0, -1, 0, 0.4), lift = over < 1 ? clamp(0.2 - over + 0.03 * k, 0, 0.2) * step(0.06, 0.3, w) : 0, p: V3 = [x, y + lift, z];
    return v > 0.9 ? [p[0] * 0.985, p[1] - 0.02 * k * ((v - 0.9) / 0.1), mix(p[2], z0, 0.012)] : p; // il labbro piega in giù: dà spessore
  };
  const arc = [0]; // lunghezza del bordo, per una trama che non si schiaccia agli angoli
  for (let i = 1; i <= 96; i++) arc.push(arc[i - 1]! + len(sub(at((i / 96) * TAU, 0.62), at(((i - 1) / 96) * TAU, 0.62))));
  return sheet({
    nu, nv, size: [arc[96]!, 0.24 * k], mat: o.mat, isle: 'spalle', back: l < 2,
    st: (u, v) => { const i = Math.min(95, Math.floor(u * 96)); return [mix(arc[i]!, arc[i + 1]!, u * 96 - i) / k, v * 0.24]; },
    at: (u, v) => at(u * TAU, v),
    skin: (p) => { const s = p[0] < 0 ? BONE.braccioS : BONE.braccioD, w = 0.36 * step(0.13 * k, 0.29 * k, Math.abs(p[0])); return [BONE.petto, s, 1 - w]; },
  });
}
/** Lama o scheggia di ghiaccio: sezione a losanga irregolare lungo un asse. */
function shard(from: V3, to: V3, side: V3, wide: (t: number) => number, thick: (t: number) => number, l: Level, isle: string, skin: Sheet['skin'], kind = 0, steps: [number, number, number] = [6, 3, 1], seed = 1, mat = 'ghiaccio'): Piece {
  const d = norm(sub(to, from)), x = norm(cross(cross(d, side), d)), y = cross(d, x), L = len(sub(to, from));
  return sheet({
    nu: by(l, 4, 4, 4), nv: by(l, ...steps, steps[0]), size: [0.11, L], mat, isle, hard: true, kind, skin,
    at: (u, v) => { const q = Math.round(u * 4) % 4, chip = v > 0 && v < 1 ? 1 + 0.22 * noise(v * 9 + seed, q * 3.1, seed * 1.7) : 1, a = [[1, 0], [0, 1], [-1, 0], [0, -1]][q]!; return add(add(add(from, d, v * L), x, a[0]! * wide(v) * chip), y, a[1]! * thick(v) * chip); },
  });
}

// ---- I tre modelli ----
const CLAW: Fist = { dita: [[0.3, 0.45, 0.3], [0.38, 0.5, 0.3], [0.42, 0.52, 0.32], [0.46, 0.55, 0.35]], pollice: [0.1, 0.15, 0.2], apri: 0.1 };
const GRIP: Fist = { dita: [[1.1, 1.45, 0.8], [1.2, 1.5, 0.85], [1.28, 1.5, 0.85], [1.35, 1.45, 0.85]], pollice: [0.75, 0.5, 0.6], apri: 0 };
/** Mezza chiusa: regge un'asta, preme l'otre o resta aperta. */
const HALF: Fist = { dita: [[0.62, 0.85, 0.5], [0.7, 0.9, 0.5], [0.78, 0.92, 0.52], [0.85, 0.95, 0.55]], pollice: [0.4, 0.35, 0.4], apri: 0.04 };
interface Model { nome: string; parts: (l: Level) => Piece; paint: Record<string, Paint>; density: (isle: string) => number; pivots: V3[]; eyes: Body['eyes']; alto: number; /** Lampadine della luminaria, la barra della vita: si spengono dall'ultima alla prima. */ lamps: V3[] }
const part = (m: Piece, keep: (isle: string, mat: string) => boolean): Piece => trim({ ...m, tri: m.tri.filter((_, t) => { const v = m.tri[t - (t % 3)]!; return keep(m.isle[v]!, m.mat[v]!); }) });
/** Il corpo nei tre livelli: volto e mani pesano di più, ciò che la falda copre pesa meno. */
function lighter(d: Dressed, fine: Piece, budget: [number, number, number], waist: number): (l: Level) => Piece {
  const done = new Map<Level, Piece>([[-1, fine]]), P = d.pivots, k = d.scale, neck = P[2]![1] - 0.075 * k, out = (p: V3) => step(0.17 * k, 0.2 * k, Math.abs(p[0]));
  const warp = (p: V3): V3 => { const h = step(neck - 0.03 * k, neck + 0.05 * k, p[1]), hand = step(0.09, 0.02, (p[1] - P[6]![1]) / k + 0.02) * out(p), hid = step(0.62, 0.72, p[1] / k) * step(1.08, 0.98, p[1] / waist) * (1 - out(p)), f = mix(mix(1, 2.5, h), 1.25, hand) * mix(1, 0.55, hid); return add(mul([0, neck, 0], 1 - f), p, f); };
  return (l) => {
    let b = done.get(l);
    if (!b) { const skin = lighten(part(fine, (n) => n !== 'bocca'), budget[l as 0 | 1 | 2], warp); done.set(l, b = l ? skin : join(skin, lighten(part(fine, (n) => n === 'bocca'), 90))); }
    return b;
  };
}
/** Manico dritto lungo l'asse dell'arma. */
const haft = (g: V3, k: number, l: Level, isle: string, back: number, front: number, r: number, kind = 0, mat = 'legno'): Piece => tube({ sides: by(l, 6, 4, 3, 10), steps: by(l, 2, 1, 1, 12), path: (t) => add(g, [0, 0, mix(back, front, t) * k]), radius: () => r * k, up: [0, 1, 0], size: [TAU * r * k, (back - front) * k], skin: () => only(BONE.arma), mat, isle, kind });
/** Pala da neve: traversa in fondo al manico, lama larga e concava. */
const shovel = (g: V3, k: number, l: Level, kind: number): Piece => join(
  haft(g, k, l, 'manico1', 0.3, -0.56, 0.0135, kind),
  tube({ sides: by(l, 5, 3, 3, 10), steps: 1, path: (t) => add(g, [(t - 0.5) * 0.12 * k, 0, 0.3 * k]), radius: () => 0.0125 * k, up: [0, 1, 0], size: [0.08 * k, 0.12 * k], skin: () => only(BONE.arma), mat: 'gomma', isle: 'traversa', kind }),
  sheet({ nu: by(l, 4, 2, 2, 14), nv: by(l, 3, 2, 1, 14), size: [0.29 * k, 0.35 * k], mat: 'lamiera', isle: 'pala', back: true, kind, skin: () => only(BONE.arma), at: (u, v) => { const x = u * 2 - 1; return add(g, mul([x * 0.14 * (0.86 + 0.14 * step(0, 0.25, v)), 0.045 * x * x - 0.02 + 0.05 * v * v, -0.52 - 0.35 * v], k)); } }),
);
/** Piccozza: becca curva da una parte, paletta dall'altra. */
function pick(g: V3, k: number, l: Level, kind: number): Piece {
  const h = add(g, [0, 0, -0.56 * k]), bone = () => only(BONE.arma), P = (y: number, z: number): V3 => add(h, [0, y * k, z * k]);
  return join(
    haft(g, k, l, 'manico2', 0.16, -0.57, 0.0125, kind),
    shard(P(0.012, 0), P(-0.13, 0.014), [0, 0, 1], (t) => k * mix(0.021, 0.014, t), (t) => k * mix(0.011, 0.007, t), l, 'becca1', bone, kind, [1, 1, 1], 5, 'lamiera'),
    shard(P(-0.125, 0.013), P(-0.24, 0.066), [0, 0, 1], (t) => k * 0.014 * (1 - t) + 0.0004, (t) => k * 0.007 * (1 - t) + 0.0004, l, 'becca2', bone, kind, [1, 1, 1], 6, 'lamiera'),
    shard(P(0, 0), P(0.1, 0.016), [0, 0, 1], (t) => k * mix(0.014, 0.032, t), (t) => k * mix(0.01, 0.003, t), l, 'paletta', bone, kind, [1, 1, 1], 7, 'lamiera'),
  );
}
/** Racchetta da sci: manopola, rotella e in punta un ghiacciolo lungo quanto un braccio. */
const pole = (g: V3, k: number, l: Level): Piece => join(
  haft(g, k, l, 'racchetta', 0.6, -0.86, 0.0095, 0, 'lamiera'), haft(g, k, l, 'manopola', 0.74, 0.57, 0.0165, 0, 'gomma'),
  tube({ sides: 3, steps: by(l, 10, 6, 4, 32), path: (t) => add(g, [Math.sin(t * TAU) * 0.055 * k, Math.cos(t * TAU) * 0.055 * k, -0.74 * k]), radius: () => 0.006 * k, up: [0, 0, 1], size: [0.04 * k, 0.35 * k], skin: () => only(BONE.arma), mat: 'gomma', isle: 'rotella' }),
  shard(add(g, [0, 0, -0.82 * k]), add(g, [0, 0, -1.2 * k]), [0, 1, 0], (t) => 0.021 * k * (1 - t) ** 0.7 + 0.0004, (t) => 0.019 * k * (1 - t) ** 0.7 + 0.0004, l, 'ghiacciolo.punta', () => only(BONE.arma), 0, [4, 2, 1], 6),
);
/** Bastone da pastore: lungo, nodoso, con il ricciolo in cima. */
const crook = (g: V3, k: number, l: Level): Piece => tube({
  sides: by(l, 6, 4, 3, 10), steps: by(l, 16, 9, 6, 72), up: [1, 0, 0], size: [0.1 * k, 2 * k], skin: () => only(BONE.arma), mat: 'legno', isle: 'bastone',
  path: (t) => { if (t < 0.34) return add(g, [0, 0, mix(1.02, -0.62, t / 0.34) * k]); const b = ((t - 0.34) / 0.66) * 4.4; return add(g, [0, (0.092 * Math.cos(b) - 0.092) * k, (-0.62 - 0.092 * Math.sin(b)) * k]); },
  radius: (t) => k * (0.016 + 0.0016 * Math.sin(t * 47)) * (1 - 0.45 * step(0.4, 1, t)),
});

// ---- Stoffe ----
const dim = (q: Spot, f: number) => { q.r *= f; q.g *= f; q.b *= f; };
/** Strappi da cui esce il ghiaccio: `t` decide quanti. */
function torn(q: Spot, k: number, t: number): void {
  const hole = step(t, t + 0.05, fbm((q.x / k) * 8 + 4, (q.y / k) * 6, (q.z / k) * 8, 3)); if (hole <= 0) return;
  const c = cells((q.x / k) * 40, (q.y / k) * 40, (q.z / k) * 40), seam = clamp((0.1 - (c.next - c.near)) / 0.1);
  blendTo(q, 0.17, 0.4, 0.36, hole); blendTo(q, 0.5, 0.86, 0.72, 0.6 * seam * hole); q.ice = hole; q.gloss = mix(q.gloss, 0.9, hole); q.glow = 0.55 * seam * hole; q.h -= 0.005 * k * hole; q.frost = mix(q.frost, 0.2, hole);
}
/** Piumino indurito: tubolari orizzontali con le cuciture arricciate. */
const quilt = (k: number, h: V3, high: number, t: number): Paint => (q) => {
  const X = q.x / k, Y = q.y / k, Z = q.z / k, v = (Y + 0.006 * noise(X * 9, Y * 9, Z * 9)) / high, f = v - Math.floor(v) - 0.5, seam = step(0.43, 0.5, Math.abs(f));
  leather(q, k, { r: h[0], g: h[1], b: h[2], grain: 0.3, frost: 0.55 }); q.h += k * (0.009 * (1 - 4 * f * f) + 0.0026 * noise(X * 60, Y * 8, Z * 60) * (0.35 + 0.65 * seam)); blendTo(q, h[0] * 0.3, h[1] * 0.3, h[2] * 0.3, 0.5 * seam); q.gloss = 0.4; torn(q, k, t);
};
/** Tela pesante a pieghe. */
const canvas = (k: number, h: V3, t = 9): Paint => (q) => { leather(q, k, { r: h[0], g: h[1], b: h[2], grain: 0.5, frost: 0.35 }); q.h += 0.0034 * k * ridged((q.x / k) * 20, (q.y / k) * 42, (q.z / k) * 20, 2); q.gloss = 0.2; torn(q, k, t); };
/** Vello di pecora: riccioli fitti, sporchi in fondo. */
const fleece = (k: number, h: V3): Paint => (q) => {
  const c = cells((q.x / k) * 58, (q.y / k) * 58, (q.z / k) * 58), curl = Math.sin(c.near * 26 + c.id * 6.3), v = 0.8 + 0.3 * noise((q.x / k) * 12, (q.y / k) * 12, (q.z / k) * 12) + 0.12 * curl;
  tone(q, h[0] * v, h[1] * v, h[2] * v); blendTo(q, 0.2, 0.17, 0.14, 0.75 * step(0.45, 0.85, c.near)); q.h = k * (0.008 * (1 - clamp(c.near)) + 0.0012 * curl); q.gloss = 0.08; q.frost = 0.75;
};
/** Suola e bordo dello stivale: sotto, gomma scura. */
const sole = (q: Spot, k: number, high: number) => { if (q.y < high * k || q.ny < -0.6) { tone(q, 0.1, 0.1, 0.115); q.h += 0.003 * k; q.gloss = 0.3; q.frost = 0.3; } };
const around = (s: number) => (s - Math.round(s)) * TAU;

// ---- Chi sono ----
interface Kit { d: Dressed; k: number; trunk: Rays; dressed: Rays; shoulders: Rays; grip: V3; waist: number }
interface Folk {
  nome: string; alto: number; mani: { S: Fist; D: Fist }; body: [number, number, number]; recipe: Record<string, number>; waist: number;
  /** Quanto il gelo cancella i lineamenti, da 0 a 1. */
  veil: number;
  /** Quanto i panni gonfiano petto, braccia e gambe, in metri. */
  puff: V3;
  boots: [string, number]; wire: Omit<Wire, 'z'>; masked?: boolean; gear: (o: Kit, l: Level) => Piece[]; paint: (d: Dressed) => Record<string, Paint>;
}
/** Una persona rimasta fuori nella bufera: corpo, panni, scarpe, luminaria attorcigliata e ciò che portava con sé. */
function folk(o: Folk): Model {
  const d = dress(o.recipe, o.alto, o.mani), k = d.scale, P = d.pivots, A = P[BONE.braccioS]!, neckY = P[2]![1] - 0.075 * k, waist = o.waist * k;
  const chest = (i: number, y: number) => d.group(i, 0, 1) * step(neckY + 0.01 * k, neckY - 0.02 * k, y), cloth = (p: V3, i: number) => clamp(chest(i, p[1]) + d.group(i, 4, 5, 7, 8, 10, 11, 12, 13, 14, 15));
  melt(d, (p, i) => o.veil * d.group(i, 2, 3) * step(0.016 * k, 0.034 * k, Math.hypot(Math.abs(p[0]) - d.eye[0], p[1] - d.eye[1])), 24);
  swell(d, (p, i) => 0.006 * k * o.veil * d.group(i, 2, 3) * step(0.045 * k, 0.015 * k, Math.hypot(p[0] * 0.8, p[1] - d.mouth[1])) * step(0.02 * k, -0.01 * k, p[2] - d.mouth[2])); // la bocca è sigillata
  melt(d, cloth, 14); melt(d, (p, i) => cloth(p, i) * d.group(i, 1) * step(0.12 * k, 0.05 * k, Math.abs(p[0])) * step(0.02 * k, -0.03 * k, p[2]), 60);
  swell(d, (p, i) => { const folds = 0.0035 * noise((p[0] / k) * 26, (p[1] / k) * 60, (p[2] / k) * 26); return k * (chest(i, p[1]) * o.puff[0] + d.group(i, 4, 5, 7, 8) * (o.puff[1] + folds) + d.group(i, 10, 11, 13, 14) * (o.puff[2] + folds)); });
  const fine = skinOf(d, (_, i, n) => (n === 'bocca' ? 'bocca' : n === 'busto' ? (d.group(i, 2) > 0.3 ? 'pelle' : 'giacca') : n.startsWith('braccio') ? 'manica' : n.startsWith('gamba') ? 'calzoni' : 'pelle'), (p, n) => n.startsWith('piede') || (n.startsWith('gamba') && p[1] < 0.42 * k));
  const trunkMesh = part(fine, (n) => !/^(braccio|mano)/.test(n)), trunk = new Rays(trunkMesh.p, trunkMesh.tri), topMesh = part(fine, (n) => /^(busto|braccio)/.test(n)), throat = (v: number) => Math.abs(topMesh.p[v * 3]!) < 0.075 * k && topMesh.p[v * 3 + 1]! > A[1] + 0.03 * k && topMesh.p[v * 3 + 2]! < P[2]![2] + 0.02 * k, shoulders = new Rays(topMesh.p, topMesh.tri.filter((_, t) => !throat(topMesh.tri[t - (t % 3)]!)));
  const grip = add(P[BONE.manoD]!, mul([-0.022, -0.088, -0.012], k)), dressed = new Rays(fine.p, fine.tri), body = lighter(d, fine, o.body, waist), kit: Kit = { d, k, trunk, dressed, shoulders, grip, waist }, line: Wire = { ...o.wire, z: P[1]![2] };
  P[BONE.arma] = grip; P[BONE.sciarpa] = [0, P[2]![1] - 0.04 * k, 0.05 * k]; P[BONE.faldaS] = [-0.1 * k, waist, -0.02 * k]; P[BONE.faldaD] = [0.1 * k, waist, -0.02 * k]; P[BONE.faldaDietro] = [0, waist, 0.05 * k];
  return {
    nome: o.nome, pivots: P, eyes: d.b.eyes, alto: o.alto, lamps: BULBS.map((t) => wireAt(d, trunk, line, 0.022)(t)),
    density: (n) => (n === 'viso' ? 0.95 : n === 'nuca' ? 0.45 : n.startsWith('mano') ? 0.6 : n === 'occhio' ? 1.6 : n === 'bocca' ? 0.2 : n === 'lente' ? 1.3 : /^(filo|capo)/.test(n) ? 0.2 : /^(brina|ghiacciolo|becca|paletta|lampadina)/.test(n) ? 0.4 : /^(cappuccio|spalle|sciarpa|coda|cappello|otre|pala)/.test(n) ? 0.55 : n.startsWith('gamba') ? 0.35 : 0.5),
    parts: (l) => join(body(l), ...(o.masked ? [] : [eyes(d, l)]), boot(d, l, 'S', o.boots[0], o.boots[1]), boot(d, l, 'D', o.boots[0], o.boots[1]), wire(d, trunk, l, line), ...o.gear(kit, l)),
    paint: { pelle: frozen(d, 0.06), bocca: mouthPaint, occhio: eyePaint, ghiaccio: icePaint, brina: rimePaint, legno: woodPaint, lamiera: metalPaint, gomma: rubberPaint, spago: twine, lente: lensPaint, ...o.paint(d) },
  };
}
const THIN = { 'macrodetails/caucasian-male-old': 1, 'macrodetails/universal-male-old-averagemuscle-minweight': 0.75, 'macrodetails/proportions/male-old-averagemuscle-minweight-idealproportions': 0.7, 'stomach/stomach-pregnant-decr': 0.7, 'torso/torso-muscle-pectoral-decr': 1 };

/** La massa: chi è rimasto fuori con il piumino addosso. Il vento gli ha fatto crescere la galaverna sulla schiena, sempre dallo stesso lato. */
const brinato = () => folk({
  nome: 'brinato', alto: 1.74, mani: { S: CLAW, D: GRIP }, body: [2100, 680, 210], waist: 1, veil: 0.8, puff: [0.034, 0.024, 0.016], boots: ['doposci', 1.24], wire: { a: 0.4, turns: 2.4, y: [1.3, 1.05], out: 0.006 },
  recipe: { ...THIN, 'measure/measure-upperarm-length-incr': 0.55, 'measure/measure-lowerarm-length-incr': 0.55, 'hip/hip-scale-horiz-decr': 0.4 },
  gear: ({ d, k, trunk, dressed, grip, waist }, l) => {
    const cap = hood(d, -1, 'giacca'), at = hoodAt(d), z = d.skull[2] + 0.012 * k;
    return [
      hood(d, l, 'giacca'), icicles(l, Array.from({ length: 11 }, (_, i) => at(i & 1 ? 0.02 : 0.98, mix(0.29, 0.43, i / 10))), 0.05 * k, 0.0058 * k, 'orlo', BONE.testa),
      skirt(d, trunk, l, { top: waist + 0.01 * k, hem: 0.8 * k, flare: () => 0.018, gap: [0.02, 0.05], rag: 0.006, nu: [18, 9, 6], mat: 'giacca' }),
      rime(d, dressed, l, { spots: [[-1.2, 1.38, 0.13], [-1.7, 1.33, 0.16], [-2.2, 1.38, 0.19], [-2.7, 1.3, 0.18], [3.1, 1.38, 0.16], [-1.95, 1.2, 0.13], [-2.5, 1.16, 0.14], [2.6, 1.31, 0.1]], z: d.pivots[1]![2], wind: [-0.5, 0.1, 1], seed: 3, each: 4, skin: (p) => only(p[0] < -0.165 * k ? BONE.braccioS : BONE.petto) }),
      rime(d, new Rays(cap.p, cap.tri), l, { spots: [[2.6, 1.7, 0.12], [-2.4, 1.72, 0.16], [3.14, 1.64, 0.16], [-1.9, 1.66, 0.13], [-2.8, 1.58, 0.13], [-1.5, 1.73, 0.1]], z, wind: [-0.5, 0.2, 1], seed: 4, each: 4, skin: () => only(BONE.testa) }),
      shovel(grip, k, l, 1), pick(grip, k, l, 2),
    ];
  },
  paint: (d) => { const k = d.scale; return {
    giacca: quilt(k, [0.66, 0.47, 0.13], 0.078, 0.27), manica: quilt(k, [0.66, 0.47, 0.13], 0.066, 0.3), calzoni: canvas(k, [0.2, 0.22, 0.27], 0.3),
    doposci: (q) => { leather(q, k, { r: 0.3, g: 0.3, b: 0.33, grain: 0.4, frost: 0.6 }); const y = q.t * 0.66, b = wrap(y, 0.07) / 0.07, a = around(q.s); q.h += 0.0055 * k * (1 - 4 * b * b); blendTo(q, 0.08, 0.08, 0.1, 0.7 * step(0.38, 0.5, Math.abs(b))); if (Math.abs(a) < 0.5 && q.t < 0.66) { const z = Math.abs(wrap(y + 0.05 * Math.abs(a), 0.036)); if (z < 0.005) { q.h += 0.003 * k; tone(q, 0.62, 0.55, 0.3); } } sole(q, k, 0.03); },
  }; },
});

/** Magra e veloce: una discesa mai finita. La brina le è cresciuta all'indietro, come i capelli di chi corre. */
const folata = () => folk({
  nome: 'folata', alto: 1.72, mani: { S: HALF, D: GRIP }, body: [2300, 800, 300], waist: 0.985, veil: 0.9, puff: [0.007, 0.006, 0.006], boots: ['scarpone', 1.14], wire: { a: 2.2, turns: 1.7, y: [1.3, 1.04], out: 0.005 }, masked: true,
  recipe: {
    'macrodetails/caucasian-male-old': 1, 'macrodetails/universal-male-old-minmuscle-minweight': 1, 'macrodetails/proportions/male-old-minmuscle-minweight-idealproportions': 0.5, 'macrodetails/height/male-old-minmuscle-minweight-maxheight': 0.35, 'torso/torso-muscle-pectoral-decr': 1, 'stomach/stomach-pregnant-decr': 0.6,
    'measure/measure-upperarm-length-incr': 0.8, 'measure/measure-lowerarm-length-incr': 0.8, 'armslegs/*-hand-fingers-length-incr': 0.6, 'armslegs/*-hand-fingers-diameter-decr': 0.7, 'hip/hip-scale-horiz-decr': 0.6,
  },
  gear: ({ d, k, trunk, dressed, grip }, l) => [
    goggles(d, l), scarf(d, trunk, l, [0.62, 0.48]), pole(grip, k, l),
    rime(d, dressed, l, { spots: [[0.45, 1.7, 0.2], [-0.45, 1.7, 0.2], [1.1, 1.69, 0.22], [-1.1, 1.69, 0.22], [1.9, 1.66, 0.24], [-1.9, 1.66, 0.24], [2.6, 1.61, 0.22], [-2.6, 1.61, 0.22], [3.14, 1.68, 0.27]], z: d.skull[2], wind: [0, 0.35, 1.7], seed: 6, each: 4, skin: () => only(BONE.testa) }),
  ],
  paint: (d) => {
    const k = d.scale, suit = (t: number): Paint => (q) => { // righe da gara di traverso
      const Y = q.y / k, v = Y + 0.55 * Math.abs(q.x / k), band = (c: number, w: number) => step(w + 0.003, w - 0.003, Math.abs(v - c)); leather(q, k, { r: 0.6, g: 0.15, b: 0.36, grain: 0.3, frost: 0.4 });
      blendTo(q, 0.74, 0.76, 0.76, Math.max(band(1.31, 0.02), band(0.72, 0.016))); blendTo(q, 0.8, 0.66, 0.18, Math.max(band(1.255, 0.012), band(0.68, 0.01))); blendTo(q, 0.12, 0.12, 0.15, band(1.06, 0.05)); q.h += 0.0024 * k * ridged((q.x / k) * 24, Y * 34, (q.z / k) * 24, 2); torn(q, k, t);
    };
    return {
      giacca: suit(0.2), manica: suit(0.22), calzoni: suit(0.22), sciarpa: knit([0.2, 0.44, 0.3], [0.66, 0.63, 0.55]),
      scarpone: (q) => { leather(q, k, { r: 0.62, g: 0.62, b: 0.62, grain: 0.2, frost: 0.5 }); const y = q.t * 0.66, a = around(q.s); q.h -= 0.002 * k * groove(y / 0.082, 0.14); q.gloss = 0.6; if (Math.abs(a) < 0.75) { const b = wrap(y + 0.02, 0.082); if (Math.abs(b) < 0.009) { q.h += 0.003 * k; tone(q, 0.2, 0.2, 0.23); stud(q, a * 0.05 * k, b * k, 0.008 * k, 0.003 * k); } } sole(q, k, 0.024); },
    };
  },
});

/** Il pastore che scendeva a suonare la novena. Suona ancora: chi lo sente corre. */
const zampognaro = () => folk({
  nome: 'zampognaro', alto: 2.02, mani: { S: HALF, D: GRIP }, body: [2200, 700, 220], waist: 1, veil: 0.75, puff: [0.036, 0.018, 0.016], boots: ['cioce', 1.02], wire: { a: -0.6, turns: 1.5, y: [1.27, 1.06], out: 0.01 },
  recipe: { ...THIN, 'macrodetails/universal-male-old-averagemuscle-minweight': 0.35, 'measure/measure-upperarm-length-incr': 0.5, 'measure/measure-lowerarm-length-incr': 0.5, 'measure/measure-shoulder-dist-incr': 0.5, 'torso/torso-vshape-incr': 0.3 },
  gear: ({ d, k, trunk, shoulders, grip, waist }, l) => {
    const A = d.pivots[BONE.braccioS]!, m = d.mouth, side = (a: number) => Math.abs(Math.sin(a)), brim = hatAt(d);
    return [
      hat(d, l), icicles(l, Array.from({ length: 14 }, (_, i) => brim((i + 0.3 * Math.sin(i * 5)) / 14, 0.985)), 0.075 * k, 0.0062 * k, 'tesa', BONE.testa),
      icicles(l, Array.from({ length: 30 }, (_, i) => { const a = ((i % 15) / 14 - 0.5) * 2.5, r = i < 15 ? 1 : 0.7; return [Math.sin(a) * 0.054 * k * r, m[1] - (0.004 + 0.02 * Math.cos(a) + (i < 15 ? 0 : 0.008)) * k, m[2] + (0.06 - 0.056 * Math.cos(a) * r) * k] as V3; }), (i) => (0.05 + 0.17 * Math.max(0, Math.cos(((i % 15) / 14 - 0.5) * 2.5)) ** 1.5) * k, 0.0066 * k, 'barba', BONE.mandibola, true),
      yoke(d, shoulders, l, { neck: [0.066, 0.066], y: (a) => A[1] + k * mix(0.092, 0.074, Math.max(0, Math.cos(a))), reach: (a) => ((side(a) / (Math.abs(A[0]) + 0.078 * k)) ** 4 + (Math.abs(Math.cos(a)) / (k * (Math.cos(a) > 0 ? 0.165 : 0.19))) ** 4) ** (-1 / 4), low: (a) => A[1] - k * mix(0.12, 0.045, step(0.5, 0.95, side(a))), puff: 0.012, mat: 'mantella', nu: [26, 15, 8], nv: [5, 3, 2] }),
      skirt(d, trunk, l, { top: waist - 0.015 * k, hem: 0.68 * k, flare: (a) => 0.04 + 0.02 * side(a), gap: [-0.1, 0.1], rag: 0.05, nu: [20, 10, 6], mat: 'giacca' }),
      band(trunk, l, { y: [waist - 0.034 * k, waist + 0.034 * k], z: d.pivots[0]![2], out: 0.012 * k, thick: 0.02 * k, nu: [20, 10, 6], mat: 'corda', isle: 'cintura', skin: () => only(BONE.bacino) }),
      bagpipe(d, l), crook(grip, k, l),
    ];
  },
  paint: (d) => { const k = d.scale; return {
    giacca: fleece(k, [0.7, 0.64, 0.54]), manica: canvas(k, [0.5, 0.45, 0.38], 0.26), calzoni: canvas(k, [0.27, 0.21, 0.17], 0.3),
    mantella: (q) => { canvas(k, [0.3, 0.12, 0.13])(q); q.h += 0.0006 * k * Math.sin(q.s * 1500) * Math.sin(q.t * 1500); if (q.t > 0.19) { blendTo(q, 0.6, 0.54, 0.4, step(0.19, 0.196, q.t) * step(0.225, 0.219, q.t)); q.h += 0.0015 * k; } q.frost = 0.7; },
    feltro: (q) => { leather(q, k, { r: 0.24, g: 0.2, b: 0.17, grain: 0.7, frost: 0.85 }); if (q.t > 0.56 && q.t < 0.66) { tone(q, 0.42, 0.12, 0.11); q.h += 0.002 * k; } q.gloss = 0.08; },
    corda: (q) => { leather(q, k, { r: 0.47, g: 0.41, b: 0.31, frost: 0.5 }); const b = wrap(q.t, 0.0185) / 0.0185, t = wrap(q.s + q.t * 0.7, 0.012) / 0.012; q.h += k * (0.0044 * Math.sqrt(Math.max(0, 1 - 4 * b * b)) + 0.0014 * (1 - 4 * t * t)); blendTo(q, 0.12, 0.1, 0.08, 0.8 * step(0.34, 0.5, Math.abs(b))); },
    cioce: (q) => { // panno chiaro fino al ginocchio, legacci incrociati, suola di cuoio
      leather(q, k, { r: 0.58, g: 0.54, b: 0.47, grain: 0.4, frost: 0.4 }); const a = around(q.s), y = q.t * 0.66, leg = step(0.72, 0.66, q.t), x = Math.min(Math.abs(wrap(y + 0.03 * a, 0.09)), Math.abs(wrap(y - 0.03 * a, 0.09)));
      if (x < 0.008) { q.h += 0.003 * k * leg; blendTo(q, 0.22, 0.14, 0.09, leg); } if (q.t > 0.7) { leather(q, k, { r: 0.3, g: 0.2, b: 0.13, frost: 0.4 }); q.h += 0.003 * k; } sole(q, k, 0.014);
    },
    otre: (q) => { leather(q, k, { r: 0.6, g: 0.5, b: 0.38, frost: 0.6 }); q.h += 0.005 * k * fbm((q.x / k) * 26, (q.y / k) * 12, (q.z / k) * 26, 3); const w = wrap(q.s, 0.12 * k); if (Math.abs(w) < 0.004 * k) { q.h -= 0.002 * k; dim(q, 0.45); } torn(q, k, 0.24); },
    canna: (q) => { woodPaint(q); dim(q, 0.85); if (groove(q.t / (0.075 * k), 0.16) > 0.1) { tone(q, 0.62, 0.58, 0.46); q.h += 0.002 * k; q.gloss = 0.7; } },
  }; },
});

export const MODELS: Record<string, () => Model> = { brinato, folata, zampognaro };
export interface Built { model: Model; levels: Piece[]; uv: Float64Array[]; art: Baked }
/** Costruisce un modello: le forme dei tre livelli e il suo atlante. */
export function make(name: string, size = SIZE, levels: Level[] = [0, 1, 2], rays = 32): Built {
  const model = MODELS[name]!(), whole = model.parts(-1), fine = trim({ ...whole, tri: whole.tri.filter((_, t) => whole.kind[whole.tri[t - (t % 3)]!]! >= 0) }), where = pack(fine, size, model.density), sky = skyOf(fine, new Rays(fine.p, fine.tri), rays);
  const art = bake(fine, placed(fine, where), sky, size, model.paint), list = levels.map((l) => model.parts(l));
  return { model, levels: list, uv: list.map((m) => placed(m, where).map((v) => v / size)), art };
}

// ---- File del gioco ----
/** Unità delle posizioni: 32767 = 2,6 m. Le UV sono interi su 65535. */
const REACH = 2.6;
interface Packed { nome: string; alto: number; ossa: V3[]; occhi: [number, number, number, number][]; luci: V3[]; livelli: { vertici: number; indici: number; pezzi: Uint8Array[] }[]; art: Baked }
/** Bit dell'ultimo byte della pelle: variante (0 sempre, 1 e 2 solo a una parte del branco), interno di una scheggia, rovescio di una lamina. */
const INNER = 64, REVERSE = 128;
interface Mesh { p: number[]; uv: number[]; skin: number[]; flag: number[]; tri: number[]; /** Solo le schegge: centro e numero a caso. */ cell?: number[] }
/** Posizione (Int16 ×4), UV (Uint16 ×2), ossa, peso e flag (Uint8 ×4), indici (Uint16) ed eventuali celle (Int16 ×4). */
function chunk(m: Mesh): Packed['livelli'][number] {
  const n = m.p.length / 3, short = (v: number) => Math.round((v / REACH) * 32767), pos = new Int16Array(n * 4), uv = new Uint16Array(n * 2), skin = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) pos[i * 4 + a] = short(m.p[i * 3 + a]!);
    for (let a = 0; a < 2; a++) uv[i * 2 + a] = Math.round(clamp(m.uv[i * 2 + a]!) * 65535);
    skin.set([m.skin[i * 3]!, m.skin[i * 3 + 1]!, Math.round(m.skin[i * 3 + 2]! * 255), m.flag[i]!], i * 4);
  }
  return { vertici: n, indici: m.tri.length, pezzi: [pos, uv, skin, new Uint16Array(m.tri), ...(m.cell ? [Int16Array.from(m.cell, (v, i) => (i % 4 === 3 ? Math.round(v * 32767) : short(v)))] : [])].map((a) => new Uint8Array(a.buffer)) };
}
/** Il modello rotto in schegge chiuse: ogni cella tiene il suo pezzo di superficie e lo chiude con facce di ghiaccio verso l'interno. */
function shatter(m: Piece, uv: Float64Array, cells: number): Mesh {
  const at3 = (i: number): V3 => [m.p[i * 3]!, m.p[i * 3 + 1]!, m.p[i * 3 + 2]!], main = (i: number) => m.skin[i * 3 + (m.skin[i * 3 + 2]! >= 0.5 ? 0 : 1)]!, faces: { v: V3; c: V3; n: V3; bone: number; kind: number; cell: number }[] = [];
  for (let t = 0; t < m.tri.length; t += 3) { const v: V3 = [m.tri[t]!, m.tri[t + 1]!, m.tri[t + 2]!], [a, b, c] = v.map(at3) as [V3, V3, V3]; if (m.kind[v[0]]! >= 0) faces.push({ v, c: mul(add(add(a, b), c), 1 / 3), n: cross(sub(b, a), sub(c, a)), bone: main(v[0]), kind: m.kind[v[0]]!, cell: 0 }); }
  const gap = (f: typeof faces[number], g: typeof faces[number]) => len(sub(f.c, g.c)) + (f.bone === g.bone ? 0 : 0.12) + (f.kind === g.kind ? 0 : 9), seeds = [faces[0]!], far = faces.map((f) => gap(f, faces[0]!));
  while (seeds.length < cells) { const k = far.indexOf(Math.max(...far)), s2 = faces[k]!; seeds.push(s2); faces.forEach((f, i) => { const g = gap(f, s2); if (g < far[i]!) { far[i] = g; f.cell = seeds.length - 1; } }); }
  const iceAt = m.isle.findIndex((n) => /^(brina|ghiacciolo)/.test(n)), ice = [uv[iceAt * 2]! * 0.5 + uv[(iceAt + 3) * 2]! * 0.5, uv[iceAt * 2 + 1]! * 0.5 + uv[(iceAt + 3) * 2 + 1]! * 0.5], o: Required<Mesh> = { p: [], uv: [], skin: [], flag: [], tri: [], cell: [] }, roll = dice(4);
  seeds.forEach((seed, id) => {
    const mine = faces.filter((f) => f.cell === id), c = mul(mine.reduce<V3>((a, f) => add(a, f.c), [0, 0, 0]), 1 / mine.length), n = norm(mine.reduce<V3>((a, f) => add(a, f.n), [0, 0, 1e-9])), apex = add(c, n, -0.05), r = roll(), ids = new Map<string, number>();
    const put = (p: V3, u: number, v: number, inner: boolean, key: string) => { let k = ids.get(key); if (k === undefined) { ids.set(key, k = o.p.length / 3); o.p.push(...p); o.uv.push(u, v); o.skin.push(seed.bone, seed.bone, 1); o.flag.push(seed.kind + (inner ? INNER : 0)); o.cell.push(...c, r); } return k; };
    const edges = new Map<string, [number, number]>(), spot = (i: number) => at3(i).map((v) => v.toFixed(4)).join();
    for (const f of mine) { o.tri.push(...f.v.map((i) => put(at3(i), uv[i * 2]!, uv[i * 2 + 1]!, false, `${i}`))); f.v.forEach((a, k) => { const b = f.v[(k + 1) % 3]!, A = spot(a), B = spot(b); if (!edges.delete(`${B}|${A}`)) edges.set(`${A}|${B}`, [a, b]); }); }
    const inside = (i: number) => put(at3(i), ice[0]! + (roll() - 0.5) * 0.02, ice[1]! + (roll() - 0.5) * 0.02, true, `i${spot(i)}`), tip = put(apex, ice[0]!, ice[1]!, true, 'punta');
    for (const [a, b] of edges.values()) o.tri.push(inside(b), inside(a), tip);
  });
  return o;
}
function packed(b: Built): Packed {
  const round = (p: readonly number[]) => p.map((v) => +v.toFixed(4));
  return {
    nome: b.model.nome, alto: b.model.alto, ossa: b.model.pivots.map((p) => round(p) as V3), occhi: b.model.eyes.map((e) => round([...e.c, e.r]) as [number, number, number, number]), luci: b.model.lamps.map((p) => round(p) as V3), art: b.art,
    livelli: [...b.levels.map((m, l) => ({ ...m, uv: [...b.uv[l]!], flag: m.kind.map((k) => (k < 0 ? REVERSE - k - 1 : k)) })), shatter(b.levels[1]!, b.uv[1]!, 46)].map(chunk),
  };
}
if (!isMainThread && workerData?.brinato) parentPort!.postMessage(packed(make(workerData.brinato)));
else if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/brinati.ts')) {
  const names = Object.keys(MODELS), all = await Promise.all(names.map((brinato) => new Promise<Packed>((ok, ko) => new Worker(new URL(import.meta.url), { workerData: { brinato } }).on('message', ok).on('error', ko))));
  let at = 0;
  const chunks: Uint8Array[] = [], modelli = all.map((m) => ({
    nome: m.nome,
    livelli: m.livelli.map((l) => ({ vertici: l.vertici, indici: l.indici, da: l.pezzi.map((b) => { const start = at, pad = (4 - (b.length % 4)) % 4; chunks.push(b, new Uint8Array(pad)); at += b.length + pad; return start; }) })),
  }));
  const text = JSON.stringify({ misura: REACH, lato: SIZE, modelli }), head = Buffer.from(text.padEnd(Math.ceil(Buffer.byteLength(text) / 4) * 4)), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  writeFileSync('assets/brinati.bin', Buffer.concat([size, head, ...chunks]));
  // Un foglio solo: una riga per modello; colore, normale x, y e z, lucido, luce. In grigio il WebP non impasta i canali.
  const page = await new Page().open(CHROME!, 400, 300), N = SIZE;
  await page.js(`window.S = new OffscreenCanvas(${N * 6}, ${N * names.length}); window.g = S.getContext('2d'); window.tile = async (b64, col, row, rgb) => { const a = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), d = new ImageData(${N}, ${N}); for (let i = 0, o = 0; o < d.data.length; o += 4) { d.data[o] = a[i]; d.data[o + 1] = a[rgb ? i + 1 : i]; d.data[o + 2] = a[rgb ? i + 2 : i]; d.data[o + 3] = 255; i += rgb ? 3 : 1; } g.putImageData(d, col * ${N}, row * ${N}); };`);
  for (const [row, { art }] of all.entries()) {
    const plane = (a: number) => Uint8Array.from({ length: N * N }, (_, i) => art.normal[i * 3 + a]!), put = (a: Uint8Array, col: number, rgb = false) => page.js(`tile('${Buffer.from(a).toString('base64')}', ${col}, ${row}, ${rgb})`);
    await put(art.color, 0, true); for (let a = 0; a < 3; a++) await put(plane(a), a + 1);
    await put(art.gloss, 4); await put(art.glow, 5);
  }
  const webp = Buffer.from(await page.js(`S.convertToBlob({ type: 'image/webp', quality: 0.84 }).then(async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 30000) s += String.fromCharCode(...u.subarray(i, i + 30000)); return btoa(s); })`), 'base64');
  writeFileSync('assets/brinati.webp', webp);
  if (page.errors.length) console.log(page.errors.join('\n'));
  await page.close();
  // Il core muove le stesse ossa: le legge da qui.
  const num = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : `${v}`), row = (p: readonly number[]) => `[${p.map(num).join(', ')}]`, table = (list: (readonly number[])[][]) => `[\n${list.map((m) => `    [\n${m.map((p) => `        ${row(p)},\n`).join('')}    ],\n`).join('')}]`;
  writeFileSync('crates/sim/src/foe_data.rs', `//! Ossa, occhi e luci dei Brinati nella posa di riposo: metri, piedi a quota 0, fronte verso -Z.
//! Generato da \`scripts/brinati.ts\` insieme ad \`assets/brinati.bin\`: non modificare a mano.

pub const BONES: usize = ${all[0]!.ossa.length};
/// Bacino, petto, testa, mandibola; braccio, avambraccio e mano sinistri, poi destri; coscia, gamba e piede sinistri, poi destri; arma, sciarpa, falda sinistra, destra e dietro.
pub const PIVOTS: [[[f32; 3]; BONES]; 3] = ${table(all.map((m) => m.ossa))};
/// L'occhio destro: il sinistro è allo specchio.
pub const EYES: [[f32; 3]; 3] = ${`[${all.map((m) => row(m.occhi.find((e) => e[0] > 0)!.slice(0, 3))).join(', ')}]`};
/// Lampadine della luminaria attorno al busto: la barra della vita.
pub const LAMPS: [[[f32; 3]; ${all[0]!.luci.length}]; 3] = ${table(all.map((m) => m.luci))};
`);
  for (const m of all) console.log(m.nome.padEnd(11), m.livelli.map((l) => `${l.indici / 3} triangoli, ${l.vertici} vertici`).join(' | '));
  console.log(`assets/brinati.bin ${((at + head.length) / 1024).toFixed(0)} KB, assets/brinati.webp ${(webp.length / 1024).toFixed(0)} KB`);
}
