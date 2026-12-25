// Il capannone: tetto di legno a tre navate, muri intonacati con le finestre ad arco, vetrate aperte in alto, colonne e lampade a campana.
import { DOOR_H, FLOOR_H, GLASS_H, POINT, RAFTER, roofY, SILL_H, type Box, type GameMap, type Pareti, type Room } from '../packages/sim/mappa.ts';
import { bar, cyl, K, lathe, pick, quads, range, rnd, seeded, Stage, type P3, type Quad } from './pezzi.ts';

export type Rect = [number, number, number, number];
/** Ciò che serve a chi disegna le pareti. */
export interface Site {
  map: GameMap; stages: Stage[]; OUT: number;
  shell(i: number, f: (s: Stage) => void, back?: number | null): void;
  /** Le due facce di qualcosa su una linea di muro: +z verso l'interno, `loc` porta una coordinata della mappa in x locale. */
  sides(v: boolean, c: number, s: number, y: number, f: (s: Stage, room: number, back: number, loc: (w: number) => number) => void, out?: boolean): void;
}

export const INTONACO = '#c2bfb9', FASCIA = '#85837f', ALLUMINIO = '#aeb5b8', FERRO = '#2a3137', /** tavole delle pareti di legno, e ciò che le incornicia */ LARICE = '#b5875a', MORDENTE = '#6e4a30';
const TRAVE = '#33271f', TAVOLE = '#5b4537', COLMO = '#6d513d', BIANCO = '#e4e2dd', BLU = '#1f6fb0', ZINCO = '#8f989d';
/** Altezza della fascia scura alla base dei muri. */
const BAND = 1.2;
/** Faccia dell'intonaco e delle vetrate rispetto alla linea del muro. */
export const FACE = 0.07;
/** Profondità dei travetti. */
const DEEP = 0.17;

const floorOf = (y: number) => (y > FLOOR_H - 0.3 ? 1 : 0);
/** Rettangolo in piedi che guarda verso +z, da un x all'altro. */
const rect = (p: number, q: number, y1: number, y2: number, z: number): Quad => { const [a, b] = p < q ? [p, q] : [q, p]; return [[a, y1, z], [b, y1, z], [b, y2, z], [a, y2, z]]; };
const lineOf = (b: Box): { v: boolean; c: number; a: number; z: number } => { const v = b.x2 - b.x1 < b.z2 - b.z1; return v ? { v, c: (b.x1 + b.x2) / 2, a: b.z1, z: b.z2 } : { v, c: (b.z1 + b.z2) / 2, a: b.x1, z: b.x2 }; };
/** Sopra questa quota ciò che sta in una stanza si vede anche dalle altre, oltre le vetrate. Una stanza chiusa non si vede mai. */
export const openFrom = (map: GameMap, i: number): number => { const r = map.rooms[i]; return !r?.tall || r.pareti ? Infinity : r.over >= 0 ? -Infinity : r.y + GLASS_H; };
/** Di cosa è fatta la faccia di una parete piena: come vuole la stanza che ci guarda, o quella dietro se lei non è chiusa. */
export const skinOf = (map: GameMap, room: number, back: number): Pareti | undefined => map.rooms[room]?.pareti ?? map.rooms[back]?.pareti;
/** Quota del soffitto sopra un punto di una stanza: solaio o tetto. */
export const ceilingAt = (map: GameMap, i: number, z: number): number => (map.rooms[i]!.tall ? roofY(map.roof, z) : FLOOR_H - 0.15);

// ---- Tetto ----
/** `cover`: le stanze da coprire. `attic`: il pezzo di sottotetto che contiene un punto. */
export function drawRoof(map: GameMap, cover: Room[], attic: (x: number, z: number) => Stage): void {
  const { roof } = map, skies = map.openings.filter((o) => o.sky);
  const boards = new Map<Stage, Quad[]>(), beams = new Map<Stage, Quad[]>(), into = (m: Map<Stage, Quad[]>, s: Stage, q: Quad) => { const l = m.get(s); if (l) l.push(q); else m.set(s, [q]); };
  const edges = [...new Set(cover.flatMap((r) => [r.x1, r.x2]).map((n) => n.toFixed(3)))].map(Number).sort((a, b) => a - b);
  /** Tratti di tetto lungo x con le stesse estensioni in z. */
  const runs: { x1: number; x2: number; z: [number, number][] }[] = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const x1 = edges[k]!, x2 = edges[k + 1]!, z: [number, number][] = [];
    for (const r of cover.filter((q) => q.x1 < x1 + 0.01 && q.x2 > x2 - 0.01).sort((p, q) => p.z1 - q.z1)) { const last = z.at(-1); if (last && r.z1 < last[1] + 0.01) last[1] = Math.max(last[1], r.z2); else z.push([r.z1, r.z2]); }
    const last = runs.at(-1); if (last && last.x2 > x1 - 0.01 && String(last.z) === String(z)) last.x2 = x2; else runs.push({ x1, x2, z });
  }
  const at = (z: number) => roofY(roof, z);
  for (const { x1, x2, z: spans } of runs) for (const [from, to] of spans) for (let n = 0; n + 1 < roof.z.length; n++) {
    const g1 = roof.z[n]!, g2 = roof.z[n + 1]!, ridge = (g1 + g2) / 2;
    for (const [p, q] of [[Math.max(from, g1), Math.min(to, ridge)], [Math.max(from, ridge), Math.min(to, g2)]] as const) {
      if (q - p < 0.05) continue;
      const nx = Math.ceil((x2 - x1) / 2.6), nz = Math.ceil((q - p) / 1.8);
      for (const i of range(nx)) for (const j of range(nz)) { // tavole: guardano in giù
        const xa = x1 + ((x2 - x1) * i) / nx, xb = x1 + ((x2 - x1) * (i + 1)) / nx, za = p + ((q - p) * j) / nz, zb = p + ((q - p) * (j + 1)) / nz;
        into(boards, attic((xa + xb) / 2, (za + zb) / 2), [[xa, at(za), za], [xb, at(za), za], [xb, at(zb), zb], [xa, at(zb), zb]]);
      }
      for (let k = Math.ceil((x1 + 0.08) / RAFTER); k * RAFTER < x2 - 0.08; k++) { // travetti, interrotti dai lucernari
        const x = k * RAFTER, sky = skies.find((o) => Math.abs(o.x - x) < 0.9 && o.z > p - 0.9 && o.z < q + 0.9), parts = sky ? [[p, sky.z - 0.86], [sky.z + 0.86, q]] : [[p, q]];
        for (const [a, b] of parts as [number, number][]) if (b - a > 0.1) for (const h of [0, 1]) {
          const za = a + ((b - a) * h) / 2, zb = a + ((b - a) * (h + 1)) / 2, ya = at(za), yb = at(zb), L = x - 0.045, R = x + 0.045, s = attic(x, (za + zb) / 2);
          into(beams, s, [[L, ya - DEEP, za], [R, ya - DEEP, za], [R, yb - DEEP, zb], [L, yb - DEEP, zb]]);
          into(beams, s, [[L, ya - DEEP, za], [L, yb - DEEP, zb], [L, yb, zb], [L, ya, za]]);
          into(beams, s, [[R, yb - DEEP, zb], [R, ya - DEEP, za], [R, ya, za], [R, yb, zb]]);
        }
      }
    }
    const inside = (z: number) => z > from - 0.01 && z < to + 0.01, step = (f: (x: number, len: number) => void) => { const m = Math.max(1, Math.round((x2 - x1) / 4.8)); for (const i of range(m)) f(x1 + ((x2 - x1) * (i + 0.5)) / m, (x2 - x1) / m); };
    if (inside(ridge)) step((x, len) => { // trave di colmo, catena corta e tirante
      const s = attic(x, ridge), y = at(ridge); s.add(bar(len, 0.24, 0.15), 'noce', COLMO, x, y - DEEP - 0.1, ridge, { k: K.trave });
      s.add(bar(0.11, 0.15, 2.7), 'noce', COLMO, x, y - 0.68, ridge, { k: K.trave });
      const a = Math.max(from, g1), b = Math.min(to, g2), ty = roof.eave + 0.16; if (at(a) > ty + 0.2 || at(b) > ty + 0.2) return;
      s.add(bar(0.022, 0.022, b - a), 'liscio', '#14171a', x, ty, (a + b) / 2, { k: K.trave }).add(bar(0.016, y - 0.75 - ty, 0.016), 'liscio', '#14171a', x, (y - 0.75 + ty) / 2, ridge, { k: K.trave });
    });
    if (n > 0 && from < g1 - 0.3 && to > g1 + 0.3) step((x, len) => { // dove due falde si incontrano: trave bianca, un tubo per lato
      const s = attic(x, g1); s.add(bar(len, 0.3, 0.24), 'cementoliso', BIANCO, x, roof.eave - 0.13, g1, { k: K.trave });
      s.add(cyl(0.024, 0.024, len, 6, true), 'liscio', BLU, x, roof.eave - 0.2, g1 + 0.16, { rz: Math.PI / 2, k: K.trave }).add(cyl(0.028, 0.028, len, 6, true), 'acciaio', ZINCO, x, roof.eave - 0.08, g1 - 0.16, { rz: Math.PI / 2, k: K.trave });
    });
  }
  for (const [s, list] of boards) s.add(quads(list), 'noce', TAVOLE, 0, 0, 0, { k: K.tetto });
  for (const [s, list] of beams) s.add(quads(list), 'noce', TRAVE, 0, 0, 0, { k: K.trave, t: true });
}

/** Sotto un solaio: travetti di legno sul lato corto e tavole con i listelli. */
export function drawJoists(s: Stage, [x1, z1, x2, z2]: Rect, top: number, skip?: Rect): void {
  const w = x2 - x1, d = z2 - z1, alongX = w < d, list: Quad[] = [], D = 0.2; if (w < 0.1 || d < 0.1) return;
  s.add(quads([[[x1, top, z1], [x2, top, z1], [x2, top, z2], [x1, top, z2]]]), 'noce', TAVOLE, 0, 0, 0, { k: K.tetto, f: alongX ? 1 : 0 });
  const [a, b, p, q] = alongX ? [z1, z2, x1, x2] : [x1, x2, z1, z2];
  for (let k = Math.ceil((a + 0.05) / RAFTER); k * RAFTER < b - 0.05; k++) {
    const c = k * RAFTER, L = c - 0.045, R = c + 0.045, P = (u: number, y: number, t: number): P3 => (alongX ? [t, y, u] : [u, y, t]); if (skip && c > (alongX ? skip[1] : skip[0]) && c < (alongX ? skip[3] : skip[2])) continue;
    const [l, r] = alongX ? [R, L] : [L, R]; // girati di un quarto, i versi si scambiano
    list.push([P(l, top - D, p), P(r, top - D, p), P(r, top - D, q), P(l, top - D, q)], [P(l, top - D, p), P(l, top - D, q), P(l, top, q), P(l, top, p)], [P(r, top - D, q), P(r, top - D, p), P(r, top, p), P(r, top, q)]);
  }
  if (list.length) s.add(quads(list), 'noce', TRAVE, 0, 0, 0, { k: K.trave, t: true });
}

// ---- Lampade ----
/** Passo delle campane: lo stesso numero nel programma di luce, che le riflette sul pavimento. */
const LATTICE = 4.3;
export const lattice = ([x1, z1, x2, z2]: Rect): [number, number][] => { const nx = Math.max(1, Math.round((x2 - x1) / LATTICE)), nz = Math.max(1, Math.round((z2 - z1) / LATTICE)); return range(nx * nz).map((k) => [x1 + ((x2 - x1) * ((k % nx) + 0.5)) / nx, z1 + ((z2 - z1) * (Math.floor(k / nx) + 0.5)) / nz]); };
/** Lampada a campana: portalampada, campana d'alluminio, disco acceso. Pende da `top`; `y` è il bordo. */
export function bell(s: Stage, x: number, y: number, z: number, top: number, R: number, broken = false): void {
  s.add(cyl(0.007, 0.007, top - y - R * 1.3, 4, true), 'liscio', '#15181a', x, (top + y + R * 1.3) / 2, z, { k: K.trave });
  s.at(x, y, z, broken ? rnd(0, 6) : 0, () => {
    s.add(cyl(R * 0.27, R * 0.33, R * 0.56, 9), 'satinato', '#8b9396', 0, R * 1.0, 0, { k: K.trave });
    s.add(lathe([[R * 0.33, R * 0.74], [R * 0.52, R * 0.66], [R * 0.86, R * 0.26], [R, 0], [R * 0.95, 0], [R * 0.8, R * 0.2]], 14), 'satinato', '#c4c8c6', 0, 0, 0, { k: K.trave });
    s.add(lathe([[R * 0.9, R * 0.12], [R * 0.55, R * 0.05], [0, R * 0.03]], 14), 'liscio', '#fff2dc', 0, 0, 0, { k: K.neon, e: broken ? 1.3 : 3.4 });
  }, 1, broken ? { rz: 0.34 } : {});
}

// ---- Muri, finestre, vetrate ----
/** Una finestra sul muro `c`, centrata in `s`. `above`: sta sopra un ingresso. */
export interface Window { v: boolean; c: number; s: number; half: number; sill: number; spring: number; rise: number; room: number; above: boolean }
/** Bordo superiore di una finestra: arco ribassato. */
const arch = (w: Window, s: number) => w.spring + w.rise * (1 - ((s - w.s) / w.half) ** 2);

/** Dice se una striscia di parete è occupata da un arredo, da un quadro o da un dispositivo. `from`: quanti volumi e ritagli di ogni stanza c'erano prima degli arredi. `leaves`: contano anche le foglie, che davanti a una finestra invece stanno bene. */
export function occupancy({ map, stages }: Pick<Site, 'map' | 'stages'>, from: [number, number][]): (room: number, v: boolean, c: number, s1: number, s2: number, y1: number, y2: number, deep?: number, leaves?: boolean) => boolean {
  const wide = (kind: number) => (kind === POINT.generale ? 0.9 : kind === POINT.snocutrice ? 0.75 : kind === POINT.granate || kind === POINT.inverter ? 0.6 : 0.4);
  const fixed = [...map.racks.map((q) => ({ ...q, half: 0.9 })), ...map.points.map((q) => ({ ...q, half: wide(q.kind) })), ...map.extinguishers.map((q) => ({ ...q, half: 0.3 }))];
  return (room, v, c, s1, s2, y1, y2, deep = 0.32, leaves = true) => {
    const st = stages[room]!, [n, m] = from[room]!, a = v ? 2 : 0, d = v ? 0 : 2;
    return [...st.volumes.slice(n), ...st.cards.slice(m).filter((p) => leaves || !p[6])].some((p) => Math.min(Math.abs(p[d]! - c), Math.abs(p[d + 3]! - c)) < deep && p[a + 3]! > s1 && p[a]! < s2 && p[4]! > y1 && p[1]! < y2)
      || fixed.some((q) => q.room === room && (v ? q.nx !== 0 && Math.abs(q.x - c) < 0.2 : q.nz !== 0 && Math.abs(q.z - c) < 0.2) && (v ? q.z : q.x) + q.half > s1 && (v ? q.z : q.x) - q.half < s2);
  };
}

/** Le finestre vanno dove la parete è rimasta libera, e sono il risultato: `from` è quello di `occupancy`. */
export function drawWalls(site: Site, from: [number, number][]): Window[] {
  const { map, OUT, sides } = site, { roof } = map, taken = occupancy(site, from);
  const breaks = roof.z.flatMap((z, i) => (i ? [z, (z + roof.z[i - 1]!) / 2] : [z]));
  const faces = (v: boolean, c: number, s: number, fl: number, f: (s: Stage, room: number, loc: (w: number) => number, back: number) => void, out = false) => sides(v, c, s, fl * FLOOR_H, (st, room, back, loc) => st.at(0, -fl * FLOOR_H, 0, 0, () => f(st, room, loc, back)), out); // qui le quote sono quelle della mappa

  // Dove stanno le finestre: sopra ogni ingresso e, a passo regolare, nei tratti di muro liberi.
  const windows: Window[] = [], blind = new Set(['T19', 'P1']);
  const shape = (i: number) => { const r = map.rooms[i]!; return r.over >= 0 || r.floor ? { y: r.y, sill: 0.62, spring: 2.2, rise: 0.32 } : r.tall ? { y: 0, sill: SILL_H, spring: 3.75, rise: 0.42 } : { y: 0, sill: SILL_H, spring: 3.0, rise: 0.34 }; };
  for (const o of map.openings) if (!o.sky) {
    const v = o.nx !== 0, q = shape(o.room);
    windows.push({ v, c: v ? o.x : o.z, s: v ? o.z : o.x, half: o.half - (o.portone ? 0.34 : 0.045), sill: o.portone ? 3.06 : o.porta ? DOOR_H + 0.08 : DOOR_H, spring: o.portone ? 3.42 : o.porta ? 2.86 : q.spring, rise: o.portone ? 0.36 : o.porta ? 0.3 : q.rise, room: o.room, above: true });
  }
  for (const b of map.boxes) {
    const i = b.rooms[0]!, r = map.rooms[i]; if (b.kind !== 'muro' || !r || blind.has(r.id) || b.y1 > r.y + 0.1) continue;
    const { v, c, a, z } = lineOf(b), q = shape(i), free = z - a - 0.44, n = free < 1.3 ? 0 : Math.max(1, Math.floor((free + 0.8) / 2.95)), most = free / n / 2;
    for (const k of range(n)) {
      const s0 = a + 0.22 + (free * (k + 0.5)) / n; // larga due metri; se non ci sta, o se un arredo la copre, più stretta e un po' più in là
      const spot = [1, 0.82, 0.65].map((h) => Math.min(h, most)).flatMap((half) => [0, 0.3, -0.3, 0.6, -0.6].map((d) => ({ s: s0 + d, half }))).find(({ s, half }) => Math.abs(s - s0) <= Math.max(0, most - half - 0.1) + 0.001 && !taken(i, v, c, s - half - 0.1, s + half + 0.1, q.y + q.sill + 0.42, q.y + q.spring + q.rise + 0.1, 0.32, false));
      if (spot) windows.push({ v, c, ...spot, sill: q.y + q.sill, spring: q.y + q.spring, rise: q.rise, room: i, above: false });
    }
  }

  for (const b of map.boxes) {
    if (b.tag > 0 || b.rooms.length === 0) continue;
    // Il caso di ogni parete viene da dove sta: chi ne aggiunge o ne chiude una non cambia le tende delle altre.
    seeded(Math.imul(Math.round(b.x1 * 200), 73856093) ^ Math.imul(Math.round(b.z1 * 200), 19349663) ^ Math.imul(Math.round(b.y1 * 200), 83492791), () => {
      if (b.kind === 'muro' || b.kind === 'parete') wall(b); else if (b.kind === 'vetro') partition(b); else if (b.kind === 'pilastro' || b.kind === 'montante') post(b);
    });
  }

  /** Il perimetro e le pareti attorno a una stanza chiusa. Ogni faccia è della stanza che ci guarda. */
  function wall(b: Box): void {
    const { v, c, a, z } = lineOf(b), mine = windows.filter((w) => w.v === v && Math.abs(w.c - c) < 0.01 && w.s > a && w.s < z && w.spring > b.y1 && w.spring < b.y2);
    faces(v, c, (a + z) / 2, floorOf(b.y1), (s, room, loc, back) => {
      if (room === OUT) { s.add(quads([rect(loc(a), loc(z), b.y1, b.y2, FACE)]), 'cementorotto', '#5c6266', 0, 0, 0); return; }
      const r = map.rooms[room]!, wood = skinOf(map, room, back) === 'legno', y0 = r.over >= 0 ? 0 : r.y, cut = r.tall && !r.pareti ? r.y + GLASS_H : Infinity;
      const top = (s: number) => Math.min(b.y2, r.tall ? roofY(roof, v ? s : c) : FLOOR_H - 0.15), low: Quad[] = [], high: Quad[] = [];
      const strip = (list: Quad[], s1: number, s2: number, lo: (s: number) => number, hi: (s: number) => number, zz = FACE) => {
        const [p, q] = loc(s1) < loc(s2) ? [s1, s2] : [s2, s1], [l1, h1, l2, h2] = [lo(p), hi(p), lo(q), hi(q)]; if (h1 - l1 < 0.002 && h2 - l2 < 0.002) return;
        list.push([[loc(p), Math.min(l1, h1), zz], [loc(q), Math.min(l2, h2), zz], [loc(q), h2, zz], [loc(p), h1, zz]]);
      };
      const band = !wood && r.over < 0, layers = [b.y1, ...(y0 + BAND > b.y1 + 0.01 && band ? [y0 + BAND] : []), ...(cut > b.y1 + 0.01 && cut < Infinity ? [cut] : []), Infinity];
      const marks = [...new Set([a, z, ...(v ? breaks.filter((q) => q > a && q < z) : []), ...mine.flatMap((w) => range(9).map((k) => w.s + w.half * (k / 4 - 1)))])].sort((p, q) => p - q);
      for (let k = 0; k + 1 < marks.length; k++) {
        const s1 = marks[k]!, s2 = marks[k + 1]!, m = (s1 + s2) / 2, w = mine.find((q) => Math.abs(m - q.s) < q.half);
        for (let q = 0; q + 1 < layers.length; q++) {
          const ya = layers[q]!, yb = layers[q + 1]!, list = band && ya < y0 + BAND - 0.01 ? low : high, hi = (t: number) => Math.max(ya, Math.min(yb, top(t)));
          if (!w) { strip(list, s1, s2, () => ya, hi); continue; }
          if (w.sill > ya) strip(list, s1, s2, () => ya, (t) => Math.min(hi(t), w.sill));
          strip(list, s1, s2, (t) => Math.max(ya, Math.min(yb, arch(w, t))), hi);
        }
      }
      if (low.length) s.add(quads(low), 'cementoliso', FASCIA, 0, 0, 0);
      if (high.length) if (wood) s.add(quads(high), 'noce', LARICE, 0, 0, 0, { k: K.tavole, t: true }); else s.add(quads(high), 'cementoliso', INTONACO, 0, 0, 0);
      // La cornice corre sotto il tetto, davanti ai pilastri, e sotto di lei i tubi: zincati e uno blu. Sotto un solaio restano i tubi.
      const y = r.floor ? r.y + 2.84 : r.tall ? 5.5 : 3.7;
      if (wood) { // listelli: zoccolo, uno all'altezza delle vetrate, uno al posto della cornice. Le finestre li interrompono
        const trim = (at: number, h: number, d: number, least = 0.05) => { if (at < b.y1 - 0.01 || at + h > b.y2 + 0.01) return; let p = a; for (const w of [...mine.filter((q) => q.sill - 0.1 < at + h && q.spring + q.rise + 0.1 > at).sort((m, n) => m.s - n.s), null]) { const q = w ? w.s - w.half - 0.09 : z; if (q - p > least) s.add(bar(q - p, h, d), 'noce', MORDENTE, loc((p + q) / 2), at + h / 2, FACE + d / 2, { muro: true }); if (w) p = w.s + w.half + 0.09; } };
        if (r.over < 0) trim(r.y, 0.12, 0.022); if (r.tall && !r.floor) trim(GLASS_H - 0.09, 0.09, 0.05, 0.6); trim(y - 0.055, 0.11, 0.07);
      }
      if (wood || b.y1 > y - 0.3 || b.y2 < y) { for (const w of mine) glazing(s, w, loc, cut); return; }
      if (r.tall) s.add(bar(z - a, 0.11, 0.13), 'cementoliso', INTONACO, 0, y, FACE + 0.06);
      s.add(cyl(0.026, 0.026, z - a, 6, true), 'acciaio', ZINCO, 0, y - 0.13, FACE + 0.13, { rz: Math.PI / 2 }).add(cyl(0.02, 0.02, z - a, 6, true), 'liscio', BLU, 0, y - 0.205, FACE + 0.13, { rz: Math.PI / 2 });
      for (const w of mine) glazing(s, w, loc, cut);
    }, true);
  }

  /** Telaio di ferro, vetri a quadretti e tenda a rullo. */
  function glazing(s: Stage, w: Window, loc: (w: number) => number, cut: number): void {
    const X = loc(w.s), H = w.half, q0 = map.rooms[w.room]!, y0 = q0.over >= 0 ? 0 : q0.y, [frame, tint] = q0.pareti === 'legno' ? ['noce', MORDENTE] as const : ['cementoliso', '#a8a39a'] as const, rim: Quad[] = [], ring: Quad[] = [], pane: Quad[] = [], uv: [number, number][][] = [];
    const parts = (y1: number, y2: number): [number, number][] => (cut > y1 && cut < y2 ? [[y1, cut], [cut, y2]] : [[y1, y2]]);
    const up = (x: number) => w.spring + w.rise * (1 - (x / H) ** 2), xs = range(9).map((k) => H * (k / 4 - 1));
    for (const k of [-1, 1]) for (const [p, q] of parts(w.sill, w.spring)) { rim.push(k < 0 ? [[-H, p, FACE], [-H, p, -0.06], [-H, q, -0.06], [-H, q, FACE]] : [[H, p, -0.06], [H, p, FACE], [H, q, FACE], [H, q, -0.06]]); s.add(bar(0.055, q - p, 0.06), 'vernice', FERRO, X + k * (H - 0.028), (p + q) / 2, -0.02); }
    if (!w.above) rim.push([[-H, w.sill, FACE], [H, w.sill, FACE], [H, w.sill, -0.06], [-H, w.sill, -0.06]]);
    for (let k = 0; k < 8; k++) {
      const [p, q] = [xs[k]!, xs[k + 1]!];
      rim.push([[p, up(p), -0.06], [q, up(q), -0.06], [q, up(q), FACE], [p, up(p), FACE]]); ring.push([[p, up(p) - 0.07, 0.01], [q, up(q) - 0.07, 0.01], [q, up(q), 0.01], [p, up(p), 0.01]]);
      for (const [y1, y2] of cut > w.sill && cut < w.spring ? [[w.sill, cut], [cut, Infinity]] : [[w.sill, Infinity]]) { const A = Math.min(y2!, up(p)), B = Math.min(y2!, up(q)); pane.push([[p, y1!, -0.045], [q, y1!, -0.045], [q, B, -0.045], [p, A, -0.045]]); uv.push([[p, y1! - y0], [q, y1! - y0], [q, B - y0], [p, A - y0]]); }
    }
    s.at(X, 0, 0, 0, () => { s.add(quads(rim), frame, tint, 0, 0, 0).add(quads(ring), 'vernice', FERRO, 0, 0, 0).add(quads(pane, uv), 'liscio', '#ffffff', 0, 0, 0, { k: K.vetro, uv: true }); });
    const tall = w.spring + w.rise - w.sill, cross = w.sill + tall * 0.7;
    s.add(bar(H * 2, 0.07, 0.07), 'vernice', FERRO, X, w.sill + 0.035, -0.015); if (tall > 1.2) s.add(bar(H * 2, 0.07, 0.06), 'vernice', FERRO, X, cross, -0.02);
    for (const [x, t] of [[0, 0.075], [-H * 0.62, 0.045], [H * 0.62, 0.045]] as const) if (x === 0 || tall > 1.2) for (const [p, q] of parts(w.sill, x ? cross : up(x) - 0.02)) s.add(bar(t, q - p, 0.055), 'vernice', FERRO, X + x, (p + q) / 2, -0.022);
    if (!w.above) s.add(bar(H * 2 + 0.16, 0.05, 0.16), frame, tint, X, w.sill - 0.025, FACE + 0.03);
    if (tall < 1.2 || rnd() < 0.22) return; // qualche tenda manca
    const y2 = w.spring + w.rise + 0.16, y1 = Math.max(w.above ? DOOR_H + 0.35 : w.sill + 0.2, y2 - rnd(0.35, 0.95) * (w.above ? 1 : pick([1, 1, 1.9]))), W = H + 0.09;
    s.add(cyl(0.035, 0.035, W * 2 + 0.04, 7, true), 'satinato', '#c9ccca', X, y2, FACE + 0.06, { rz: Math.PI / 2 }).add(bar(W * 2, 0.026, 0.02), 'satinato', '#b4b8b6', X, y1, FACE + 0.055);
    const cloth: Quad[] = [], on: [number, number][][] = []; for (const [p, q] of parts(y1, y2)) { cloth.push([[-W, p, FACE + 0.055], [W, p, FACE + 0.055], [W, q, FACE + 0.055], [-W, q, FACE + 0.055]]); on.push([[-W, p - y0], [W, p - y0], [W, q - y0], [-W, q - y0]]); }
    s.at(X, 0, 0, 0, () => s.add(quads(cloth, on), 'liscio', '#ffffff', 0, 0, 0, { k: K.vetro, uv: true, f: 1 }));
  }

  /** Vetrata: lastre dal pavimento, binario d'alluminio in alto e in basso. Sotto un solaio la chiude una fascia intonacata. */
  function partition(b: Box): void {
    const { v, c, a, z } = lineOf(b), fl = floorOf(b.y1), y0 = fl * FLOOR_H, len = z - a, shut = fl === 1 && b.y2 > y0 + GLASS_H + 0.02 && b.y1 < y0 + 0.1, base = b.y1 - y0;
    faces(v, c, (a + z) / 2, fl, (s, room, loc) => {
      if (room === OUT) return;
      const tall = map.rooms[room]!.tall, roofed = tall ? FLOOR_H : FLOOR_H - 0.15, X = 0, rail = (y: number, h: number, d: number, color = ALLUMINIO) => s.add(bar(len, h, d), 'satinato', color, X, y + h / 2, d / 2, { muro: true });
      if (base > GLASS_H - 0.05) { if (fl || b.y2 < FLOOR_H - 0.01) rail(b.y1, b.y2 - b.y1, 0.09, '#9da5a9'); else s.add(quads([rect(-len / 2, len / 2, b.y1, roofed, 0.05)]), 'cementoliso', INTONACO, 0, 0, 0); return; }
      const top = (t: number) => (shut ? roofY(roof, v ? t : c) : y0 + GLASS_H), marks = [a, z, ...(shut && v ? breaks.filter((q) => q > a && q < z) : [])].sort((p, q) => p - q), list: Quad[] = [];
      for (let k = 0; k + 1 < marks.length; k++) { const [p, q] = loc(marks[k]!) < loc(marks[k + 1]!) ? [marks[k]!, marks[k + 1]!] : [marks[k + 1]!, marks[k]!]; list.push([[loc(p), b.y1, 0.022], [loc(q), b.y1, 0.022], [loc(q), top(q), 0.022], [loc(p), top(p), 0.022]]); }
      s.add(quads(list), 'liscio', '#ffffff', 0, 0, 0, { k: K.vetro, f: shut ? 1 : 0 });
      if (base < 0.1) rail(b.y1, 0.085, 0.05, '#9da5a9');
      if (shut) { for (const y of [y0 + 1.5, y0 + GLASS_H]) rail(y - 0.04, 0.08, 0.06); for (const k of range(Math.max(1, Math.round(len / 2.1)) - 1)) { const t = a + (len * (k + 1)) / Math.max(1, Math.round(len / 2.1)); s.add(bar(0.06, top(t) - b.y1, 0.07), 'satinato', ALLUMINIO, loc(t), (top(t) + b.y1) / 2, 0.035, { muro: true }); } return; }
      rail(y0 + GLASS_H - 0.16, 0.07, 0.05).add(bar(len, 0.09, 0.075), 'satinato', ALLUMINIO, X, y0 + GLASS_H - 0.045, 0.0375, { muro: true });
      if (b.y2 > y0 + GLASS_H + 0.02) s.add(quads([rect(-len / 2, len / 2, GLASS_H, roofed, 0.05)]), 'cementoliso', INTONACO, 0, 0, 0);
    });
  }

  /** Colonne e pilastri bianchi con la fascia grigia, di legno in una stanza di legno, montanti d'alluminio. Ogni stanza vede il suo quarto. */
  function post(b: Box): void {
    const x = (b.x1 + b.x2) / 2, z = (b.z1 + b.z2) / 2, half = (b.x2 - b.x1) / 2, fl = floorOf(b.y1), y0 = fl * FLOOR_H, slim = b.kind === 'montante', column = half > 0.2;
    const R = slim && map.boxes.some((q) => q.kind === 'parete' && q.x1 < b.x2 && q.x2 > b.x1 && q.z1 < b.z2 && q.z2 > b.z1 && q.y1 < b.y2 && q.y2 > b.y1) ? half + 0.006 : half; // un montante è spesso quanto una parete piena: accanto sporge di un soffio
    const roomAt = (px: number, pz: number) => { const at = (f: number) => map.rooms.findIndex((r) => r.floor === f && px > r.x1 && px < r.x2 && pz > r.z1 && pz < r.z2), i = at(fl); if (i >= 0) return i; const j = fl ? at(0) : -1; return j >= 0 && map.rooms[j]!.tall ? j : OUT; };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const i = roomAt(x + sx * R * 0.5, z + sz * R * 0.5); if (i === OUT) continue;
      const r = map.rooms[i]!, wood = r.pareti === 'legno', own = r.floor === fl && r.over < 0 && !wood, cut = r.tall && !r.pareti ? (r.over >= 0 ? b.y1 : r.y + GLASS_H) : Infinity, end = Math.min(b.y2, r.tall ? Infinity : FLOOR_H - 0.15);
      const face = (R1: number, y1: number, y2: number): Quad[] => { const X = x + sx * R1, Z = z + sz * R1, [z1, z2] = sz > 0 ? [z, Z] : [Z, z], [x1, x2] = sx > 0 ? [x, X] : [X, x]; return [sx > 0 ? [[X, y1, z2], [X, y1, z1], [X, y2, z1], [X, y2, z2]] : [[X, y1, z1], [X, y1, z2], [X, y2, z2], [X, y2, z1]], sz > 0 ? [[x1, y1, Z], [x2, y1, Z], [x2, y2, Z], [x1, y2, Z]] : [[x2, y1, Z], [x1, y1, Z], [x1, y2, Z], [x2, y2, Z]]]; };
      site.shell(i, (s) => {
        if (slim) { const ys = [b.y1, ...(cut > b.y1 && cut < end ? [cut] : []), end]; s.add(quads(ys.slice(1).flatMap((y, k) => face(R, ys[k]!, y))), 'satinato', ALLUMINIO, 0, 0, 0); return; }
        const ys = [b.y1, ...(own ? [y0 + BAND] : []), ...(cut > b.y1 && cut < end ? [cut] : []), end];
        ys.slice(1).forEach((y, k) => { if (y - ys[k]! > 0.01) if (wood) s.add(quads(face(R, ys[k]!, y)), 'noce', MORDENTE, 0, 0, 0, { t: true }); else s.add(quads(face(R, ys[k]!, y)), 'cementoliso', own && k === 0 ? FASCIA : column ? BIANCO : INTONACO, 0, 0, 0); });
        if (own && column) s.add(quads(face(R + 0.025, b.y1, b.y1 + 0.1)), 'cementoliso', '#6c6b68', 0, 0, 0);
      });
    }
    // Lungo una colonna scende un tubo con la sua scatola; ogni tanto una lampada d'emergenza.
    if (!column || fl) return;
    const i = roomAt(x + R * 0.5, z + R * 0.5), r = map.rooms[i]; if (!r || i === OUT) return;
    site.shell(i, (s) => { const y2 = r.tall ? GLASS_H : FLOOR_H - 0.15; s.add(cyl(0.014, 0.014, y2 - 1.45, 6, true), 'acciaio', ZINCO, x + 0.11, (y2 + 1.45) / 2, z + R + 0.02).box(0.09, 0.13, 0.05, x + 0.11, 1.34, z + R + 0.02, 'satinato', '#d3d5d2', { r: 0.008 }).box(0.034, 0.05, 0.012, x + 0.11, 1.37, z + R + 0.05, 'vernice', pick(['#1f6fb0', '#a2241a']), { r: 0.004 }); });
    if (r.tall) site.shell(i, (s) => { // sopra le vetrate: il tubo prosegue, un grappolo di valvole e la lampada d'emergenza
      s.add(cyl(0.014, 0.014, roof.eave - GLASS_H - 0.3, 6, true), 'acciaio', ZINCO, x + 0.11, (roof.eave - 0.3 + GLASS_H) / 2, z + R + 0.02).add(cyl(0.02, 0.02, roof.eave - GLASS_H - 0.3, 6, true), 'liscio', BLU, x - 0.12, (roof.eave - 0.3 + GLASS_H) / 2, z + R + 0.025);
      for (const k of range(3)) s.add(cyl(0.024, 0.024, 0.09, 7), 'acciaio', '#7d868b', x - 0.12, GLASS_H + 0.16 + k * 0.13, z + R + 0.06, { rx: Math.PI / 2 }).add(bar(0.1, 0.014, 0.014), 'liscio', k % 2 ? '#a2241a' : BLU, x - 0.1, GLASS_H + 0.16 + k * 0.13, z + R + 0.11);
      s.box(0.17, 0.4, 0.06, x + 0.02, GLASS_H + 0.72, z + R + 0.03, 'satinato', '#d9dbd8', { r: 0.012 }).add(bar(0.115, 0.32, 0.012), 'liscio', '#e6ece6', x + 0.02, GLASS_H + 0.92, z + R + 0.064, { k: K.neon, e: 0.5 });
    });
  }

  // ---- Porte dei bagni: un'anta di tavole scorrevole, parcheggiata accanto al varco dalla parte di chi arriva ----
  for (const p of map.portals) {
    const inside = [p.a, p.b].findIndex((i) => map.rooms[i]!.pareti === 'legno'); if (p.up || p.gate >= 0 || inside < 0) continue;
    const v = p.x1 === p.x2, c = v ? p.x1 : p.z1, [a, z] = v ? [p.z1, p.z2] : [p.x1, p.x2], w = z - a, outside = inside ? p.a : p.b;
    const spot = [a - w - 0.02, z + 0.02].find((q) => map.boxes.some((b) => { const l = lineOf(b); return b.kind === 'parete' && b.y1 < 0.05 && l.v === v && Math.abs(l.c - c) < 0.01 && l.a < q && l.z > q + w; }) && !taken(outside, v, c, q - 0.05, q + w + 0.05, 0.2, 2.4, 0.3)); if (spot === undefined) continue;
    sides(v, c, (a + z) / 2, 0, (s, room, _back, loc) => {
      if (room !== outside) return;
      const X = loc(spot + w / 2), near = -Math.sign(X), H = DOOR_H - 0.03, Z = 0.125, W = w - 0.22, D = H * 0.5 - 0.195, L = Math.hypot(W, D); s.shell = false; // conta come arredo: dietro non ci va niente
      s.add(quads([rect(X - w / 2, X + w / 2, 0.03, H, Z)]), 'noce', '#9a6f48', 0, 0, 0, { k: K.tavole, t: true });
      for (const k of [-1, 1]) s.box(0.11, H - 0.03, 0.036, X + k * (w / 2 - 0.055), 0.03, Z, 'noce', MORDENTE, { r: 0.005, t: true });
      for (const y of [0.03, H * 0.5 - 0.055, H - 0.11]) s.box(W, 0.11, 0.03, X, y, Z, 'noce', MORDENTE, { r: 0.005 });
      for (const k of [0, 1]) s.add(bar(L, 0.09, 0.02), 'noce', MORDENTE, X, 0.14 + D / 2 + k * (H * 0.5 - 0.015), Z + 0.002, { rz: (k ? 1 : -1) * Math.atan2(D, W) });
      // Binario, carrelli e maniglia di ferro.
      s.box(w * 2 + 0.16, 0.055, 0.02, X + (near * w) / 2, H + 0.075, Z + 0.012, 'vernice', FERRO, { r: 0 }); for (const k of [-1, 1]) s.box(0.05, 0.3, 0.014, X + k * (w / 2 - 0.2), H - 0.16, Z + 0.028, 'vernice', FERRO, { r: 0.003 }).add(cyl(0.045, 0.045, 0.02, 12), 'vernice', FERRO, X + k * (w / 2 - 0.2), H + 0.145, Z + 0.024, { rx: Math.PI / 2 });
      s.add(cyl(0.013, 0.013, 0.34, 8), 'vernice', FERRO, X + near * (w / 2 - 0.055), 1.1, Z + 0.06); for (const k of [-1, 1]) s.box(0.02, 0.02, 0.05, X + near * (w / 2 - 0.055), 1.09 + k * 0.14, Z + 0.035, 'vernice', FERRO, { r: 0 });
      s.shell = true;
    });
  }
  return windows;
}
