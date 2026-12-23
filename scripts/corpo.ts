// Il corpo da cui nascono i Brinati: base e deformazioni di MakeHuman (CC0), rimesse in posa e pesate qui.
// Metri, piedi a quota 0, fronte verso -Z: la sinistra di chi si guarda è a -X, come nelle ossa del core.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const COMMIT = 'a8bc2d54ff0ac92e78ff71431b1023eda42bf482';
const FROM = `https://raw.githubusercontent.com/makehumancommunity/makehuman/${COMMIT}/makehuman/data/`;
const DIR = join(tmpdir(), 'brinati-mh');

export type V3 = [number, number, number];
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const step = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Rotazione 3×3 per righe. */
export type Rot = [V3, V3, V3];
export const turn = (m: Rot, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
export const times = (a: Rot, b: Rot): Rot => { const c = [0, 1, 2].map((i) => [b[0][i]!, b[1][i]!, b[2][i]!] as V3); return a.map((r) => c.map((k) => dot(r, k)) as V3) as Rot; };
export const about = (axis: V3, a: number): Rot => {
  const [x, y, z] = norm(axis), c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
};
/** La rotazione che porta la base (a, b) sulla base (a2, b2): `a` esatto, `b` per quanto possibile. */
export function carry(a: V3, b: V3, a2: V3, b2: V3): Rot {
  const base = (u: V3, v: V3): Rot => { const x = norm(u), z = norm(cross(x, v)); return [x, cross(z, x), z]; };
  const p = base(a, b), q = base(a2, b2);
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => q[0][i]! * p[0][j]! + q[1][i]! * p[1][j]! + q[2][i]! * p[2][j]!) as V3) as Rot;
}

export function fetchData(rel: string): string {
  mkdirSync(DIR, { recursive: true });
  const file = join(DIR, rel.replaceAll('/', '_'));
  if (!existsSync(file) || statSync(file).size < 200) execFileSync('curl.exe', ['-sfL', '--max-time', '60', '-o', file, FROM + rel], { stdio: 'inherit' });
  return readFileSync(file, 'utf8');
}

interface Base { v: Float64Array; uv: Float64Array; quads: Record<string, [number, number][][]>; joints: Record<string, number[]> }
let base: Base | undefined;
function loadBase(): Base {
  if (base) return base;
  const v: number[] = [], uv: number[] = [], quads: Base['quads'] = {}, joints: Base['joints'] = {};
  let g = '';
  for (const l of fetchData('3dobjs/base.obj').split('\n')) {
    if (l.startsWith('v ')) v.push(...l.slice(2).trim().split(/\s+/).map(Number));
    else if (l.startsWith('vt ')) uv.push(...l.slice(3).trim().split(/\s+/).slice(0, 2).map(Number));
    else if (l.startsWith('g ')) g = l.slice(2).trim();
    else if (l.startsWith('f ')) {
      const c = l.slice(2).trim().split(/\s+/).map((q) => q.split('/').map((n) => Number(n) - 1) as [number, number]);
      if (g.startsWith('joint-')) (joints[g.slice(6)] ??= []).push(...c.map(([i]) => i)); else (quads[g] ??= []).push(c);
    }
  }
  return base = { v: new Float64Array(v), uv: new Float64Array(uv), quads, joints };
}

/** Il corpo: vertici saldati per posizione, UV per spigolo. `lips` è il punto dove le labbra si toccano. */
export interface Body { p: Float64Array; quads: [number, number][][]; uv: Float64Array; mouth: Set<number>; lips: V3; joints: Record<string, V3>; eyes: { c: V3; r: number }[] }

/** Le deformazioni si sommano: nome del file senza estensione → peso. `{l,r}` vale per tutti e due i lati. */
export function sculptHuman(recipe: Record<string, number>, height: number): Body {
  const b = loadBase(), v = b.v.slice();
  for (const [name, w] of Object.entries(recipe)) for (const rel of name.includes('*') ? ['l', 'r'].map((s) => name.replace('*', s)) : [name]) {
    for (const l of fetchData(`targets/${rel}.target`).split('\n')) {
      if (!l || l.startsWith('#')) continue;
      const [i, x, y, z] = l.trim().split(/\s+/).map(Number) as [number, number, number, number];
      v[i * 3]! += x * w; v[i * 3 + 1]! += y * w; v[i * 3 + 2]! += z * w;
    }
  }
  const quads = b.quads.body!, used = new Set(quads.flatMap((q) => q.map(([i]) => i)));
  let lo = Infinity, hi = -Infinity;
  for (const i of used) { lo = Math.min(lo, v[i * 3 + 1]!); hi = Math.max(hi, v[i * 3 + 1]!); }
  const s = height / (hi - lo), at = (i: number): V3 => [-v[i * 3]! * s, (v[i * 3 + 1]! - lo) * s, -v[i * 3 + 2]! * s];
  const mean = (list: number[]): V3 => mul(list.reduce<V3>((a, i) => add(a, at(i)), [0, 0, 0]), 1 / list.length);
  // MakeHuman chiama «l» la sinistra del corpo: girato di mezzo giro finisce a -X, dove la vuole il core.
  const joints = Object.fromEntries(Object.entries(b.joints).map(([k, list]) => [k, mean(list)]));
  const eyes = ['helper-l-eye', 'helper-r-eye'].map((g) => {
    const list = [...new Set(b.quads[g]!.flatMap((q) => q.map(([i]) => i)))], c = mean(list);
    return { c, r: Math.max(...list.map((i) => Math.abs(at(i)[1] - c[1]))) };
  });
  const p = new Float64Array(v.length);
  for (let i = 0; i < v.length / 3; i++) p.set(at(i), i * 3);
  // L'interno della bocca è un'isola a parte nelle UV: serve a scurirlo e a toglierlo da lontano.
  const mouth = new Set<number>();
  quads.forEach((q, k) => { if (q.every(([i, t]) => b.uv[t * 2]! > 0.757 && b.uv[t * 2 + 1]! < 0.137 && b.v[i * 3 + 1]! > 5)) mouth.add(k); });
  const inside = new Set([...mouth].flatMap((k) => quads[k]!.map(([i]) => i))), rim = new Set(quads.flatMap((q, k) => (mouth.has(k) ? [] : q.map(([i]) => i).filter((i) => inside.has(i)))));
  const lips: V3 = [0, mean([...rim])[1], Math.min(...[...rim].map((i) => at(i)[2]))];
  return { p, quads, uv: b.uv, mouth, lips, joints, eyes };
}

// ---- Ossa del core: stesso ordine di `crates/sim/src/anim.rs` ----
export const BONE = {
  bacino: 0, petto: 1, testa: 2, mandibola: 3, braccioS: 4, avambraccioS: 5, manoS: 6, braccioD: 7, avambraccioD: 8, manoD: 9,
  cosciaS: 10, gambaS: 11, piedeS: 12, cosciaD: 13, gambaD: 14, piedeD: 15, arma: 16, sciarpa: 17, faldaS: 18, faldaD: 19, faldaDietro: 20,
} as const;
export const BONES = 21;

/** Quanto si chiudono le dita (nocca, mezzo, punta) e il pollice, in radianti. */
export interface Fist { dita: [number, number, number][]; pollice: [number, number, number]; apri: number }

/** Mette le braccia lungo i fianchi, chiude le mani e assegna a ogni vertice due ossa. */
export function restPose(b: Body, hands: { S: Fist; D: Fist }, spread = 0.13): { pivots: V3[]; skin: Float32Array } {
  const n = b.p.length / 3, P = (i: number): V3 => [b.p[i * 3]!, b.p[i * 3 + 1]!, b.p[i * 3 + 2]!], J = b.joints;
  const near: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (const q of b.quads) q.forEach(([i], k) => { const j = q[(k + 1) % q.length]![0]; near[i]!.add(j); near[j]!.add(i); });
  const used = [...new Set(b.quads.flatMap((q) => q.map(([i]) => i)))];
  const weight = Array.from({ length: BONES }, () => new Float64Array(n));
  const pivots: V3[] = Array.from({ length: BONES }, () => [0, 0, 0]);

  for (const [side, tag, s] of [['S', 'l', -1], ['D', 'r', 1]] as const) {
    const arm = BONE[`braccio${side}`], fore = BONE[`avambraccio${side}`], hand = BONE[`mano${side}`];
    const S = J[`${tag}-shoulder`]!, E = J[`${tag}-elbow`]!, W = J[`${tag}-hand`]!, knuckle = J[`${tag}-finger-3-1`]!;
    const u = norm(sub(E, S)), f = norm(sub(W, E)), h = norm(sub(knuckle, W));
    // Il braccio si raccoglie partendo dalla mano: così il fianco, che è alla stessa quota, resta al busto.
    const seed = used.reduce((a, i) => (len(sub(P(i), knuckle)) < len(sub(P(a), knuckle)) ? i : a), used[0]!), inArm = new Set([seed]), todo = [seed];
    const off = (p: V3) => { const d = sub(p, S), t = dot(d, u); return len(sub(d, mul(u, t))); };
    while (todo.length) for (const j of near[todo.pop()!]!) {
      const p = P(j), t = dot(sub(p, S), u);
      if (inArm.has(j) || t < -0.055 || (t < 0.13 && off(p) > 0.105)) continue;
      inArm.add(j); todo.push(j);
    }
    const w = new Map<number, [number, number, number]>();
    for (const i of inArm) {
      const p = P(i), a = step(-0.055, 0.06, dot(sub(p, S), u)), e = step(-0.04, 0.04, dot(sub(p, E), norm(add(u, f)))) * step(0.1, 0.16, dot(sub(p, S), u)), k = step(-0.022, 0.03, dot(sub(p, W), norm(add(f, h)))) * step(0.16, 0.2, dot(sub(p, E), f));
      w.set(i, [a, e, k]);
    }
    // Nuova posa: braccio quasi verticale, gomito appena piegato, palmo verso la coscia.
    const down: V3 = norm([s * Math.sin(spread), -Math.cos(spread), 0.02]), down2: V3 = norm([s * Math.sin(spread * 0.6), -1, -0.12]), down3: V3 = norm([s * 0.02, -1, -0.1]);
    const across = norm(sub(J[`${tag}-finger-2-1`]!, J[`${tag}-finger-5-1`]!)), fwd: V3 = [0, 0, -1];
    const bend = norm(cross(cross(u, f), u)); // da che parte piega il gomito
    const R1 = carry(u, bend, down, fwd), R3 = carry(h, across, down3, fwd), R2 = carry(f, norm(mix3(turn(times(transpose(R1), I), bend), across, 0.5)), down2, fwd);
    const E2 = add(S, turn(R1, sub(E, S))), W2 = add(E2, turn(R2, sub(W, E)));
    // Le dita si chiudono prima, nella mano ancora aperta.
    const fist = hands[side], palm = norm(mul(cross(across, h), s)), bent = new Map<number, V3>(), moved: Record<string, V3> = {};
    for (const i of inArm) if (w.get(i)![2] > 0.5) bent.set(i, P(i));
    for (let k = 1; k <= 5; k++) {
      const j = [1, 2, 3, 4].map((q) => J[`${tag}-finger-${k}-${q}`]!);
      const mine = [...bent.keys()].filter((i) => { // il dito più vicino, oltre la nocca
        const p = P(i), d = (q: number) => { const a = J[`${tag}-finger-${q}-1`]!, z = J[`${tag}-finger-${q}-4`]!, x = sub(z, a), t = clamp(dot(sub(p, a), x) / dot(x, x), -0.15, 1.1); return len(sub(p, add(a, x, t))); };
        const me = d(k); return [1, 2, 3, 4, 5].every((q) => q === k || d(q) >= me) && dot(sub(p, j[0]!), norm(sub(j[3]!, j[0]!))) > -0.014;
      });
      const curl = k === 1 ? fist.pollice : fist.dita[k - 2]!, joints = j.map((q) => [...q] as V3);
      for (let q = 0; q < 3; q++) {
        const o = joints[q]!, along = norm(sub(joints[q + 1]!, o)), before = q ? norm(sub(o, joints[q - 1]!)) : along;
        const hinge = k === 1 ? (q === 0 ? norm(mix3(h, along, 0.3)) : norm(cross(along, norm(add(mul(palm, 0.35), across, -1))))) : norm(cross(along, palm));
        const open = k > 1 && q === 0 ? about(palm, s * fist.apri * (k - 3.5)) : undefined, R = about(hinge, (k === 1 && q === 0 ? s : 1) * curl[q]!);
        const go = (p: V3, t: number): V3 => { const d = sub(p, o), r = turn(open ? times(R, open) : R, d); return add(o, mix3(d, r, t)); };
        const cut = norm(add(along, before));
        for (const i of mine) { const p = bent.get(i)!, t = step(-0.007, 0.007, dot(sub(p, o), cut)); if (t > 0) bent.set(i, go(p, t)); }
        for (let z = q + 1; z < 4; z++) joints[z] = go(joints[z]!, 1);
      }
      j.forEach((_, q) => { moved[`${tag}-finger-${k}-${q + 1}`] = add(W2, turn(R3, sub(joints[q]!, W))); });
    }
    Object.assign(J, moved); // solo adesso: ogni dito si riconosce dalla mano ancora aperta
    for (const i of inArm) {
      const p = bent.get(i) ?? P(i), [a, e, k] = w.get(i)!;
      const p1 = add(S, turn(R1, sub(p, S))), p2 = add(E2, turn(R2, sub(p, E))), p3 = add(W2, turn(R3, sub(p, W)));
      b.p.set(mix3(p, mix3(p1, mix3(p2, p3, k), e), a), i * 3);
      weight[arm]![i] = a * (1 - e); weight[fore]![i] = a * e * (1 - k); weight[hand]![i] = a * e * k;
    }
    J[`${tag}-elbow`] = pivots[fore] = E2; J[`${tag}-hand`] = pivots[hand] = W2; pivots[arm] = S;
  }

  const hipY = J['l-upper-leg']![1], waist = J['spine-3']![1], neck = J.neck!, head = J.head!, jaw: V3 = [0, mix(J.mouth![1], head[1], 0.62), mix(J.mouth![2], head[2], 0.8)];
  // Labbro di sopra o di sotto? Si toccano: lo dice la strada più corta sulla pelle, dal mento o da sotto il naso.
  const lip = b.lips, half = new Int8Array(n), front = (dy: number) => used.reduce((a, i) => (len(sub(P(i), add(lip, [0, dy, 0]))) < len(sub(P(a), add(lip, [0, dy, 0]))) ? i : a), used[0]!);
  for (let queue = [front(-0.022), front(0.014)], first = true; queue.length; first = false) { if (first) { half[queue[0]!] = -1; half[queue[1]!] = 1; } const next: number[] = []; for (const i of queue) for (const j of near[i]!) if (!half[j]) { half[j] = half[i]!; next.push(j); } queue = next; }
  for (const i of used) {
    const [x, y, z] = P(i), armed = [4, 5, 6, 7, 8, 9].reduce((a, k) => a + weight[k]![i]!, 0), rest = 1 - armed;
    if (rest <= 0) continue;
    const tag = x < 0 ? 'l' : 'r', H = J[`${tag}-upper-leg`]!, K = J[`${tag}-knee`]!, A = J[`${tag}-ankle`]!, [thigh, shin, foot] = x < 0 ? [10, 11, 12] : [13, 14, 15];
    const leg = step(-0.07, 0.085, H[1] - y + 0.42 * (Math.abs(x) - Math.abs(H[0]))), knee = step(-0.045, 0.045, K[1] - y), ankle = step(-0.03, 0.03, A[1] - 0.012 - y + 0.35 * (A[2] - z));
    const chest = step(waist - 0.1, waist + 0.1, y), top = step(-0.04, 0.03, y - mix(neck[1], head[1], 0.55) - 0.62 * (z - neck[2]));
    const back = z - lip[2], part = 0.008 * half[i]! * step(0.034, 0.012, Math.abs(x)) * step(0.02, 0.008, Math.abs(y - lip[1])), soft = mix(0.003, 0.024, step(0.005, 0.055, back));
    const chin = top > 0.5 ? step(soft, -soft, y + part - lip[1] - 0.42 * back) * step(jaw[2] + 0.02, jaw[2] - 0.02, z) : 0;
    weight[0]![i] = rest * (1 - leg) * (1 - chest);
    weight[1]![i] = rest * (1 - leg) * chest * (1 - top);
    weight[2]![i] = rest * chest * top * (1 - chin);
    weight[3]![i] = rest * chest * top * chin;
    weight[thigh]![i] = rest * leg * (1 - knee); weight[shin]![i] = rest * leg * knee * (1 - ankle); weight[foot]![i] = rest * leg * knee * ankle;
  }
  pivots[0] = [0, hipY, J.pelvis![2]]; pivots[1] = [0, waist, J['spine-3']![2]]; pivots[2] = mix3(neck, head, 0.45); pivots[3] = jaw;
  for (const [k, tag] of [[10, 'l'], [13, 'r']] as const) { pivots[k] = J[`${tag}-upper-leg`]!; pivots[k + 1] = J[`${tag}-knee`]!; pivots[k + 2] = J[`${tag}-ankle`]!; }
  // Due ossa a testa bastano: si tengono le più pesanti.
  const skin = new Float32Array(n * 3);
  for (const i of used) {
    let a = 0, c = 0;
    for (let k = 1; k < BONES; k++) if (weight[k]![i]! > weight[a]![i]!) a = k;
    c = a === 0 ? 1 : 0;
    for (let k = 0; k < BONES; k++) if (k !== a && weight[k]![i]! > weight[c]![i]!) c = k;
    const wa = weight[a]![i]!, wc = weight[c]![i]!;
    skin.set(wa > 0 ? [a, c, wa / (wa + wc)] : [0, 0, 1], i * 3);
  }
  return { pivots, skin };
}
const I: Rot = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const transpose = (m: Rot): Rot => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
