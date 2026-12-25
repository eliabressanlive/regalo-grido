// Costruisce tutto ciò che nella sede sta fermo: struttura, 34 stanze, varchi, pacco, lucine e mappa del suolo.
// Il risultato è dist/stanze.bin, che il client carica e disegna senza altri calcoli.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Color, Vector3 } from 'three';
import { buildMap, DOOR_H, FLOOR_H, GLASS_H, GROUND, POINT, roofY, SILL_H, type Box, type Gate, type GameMap } from '../packages/sim/mappa.ts';
import { ROOMS } from './ambienti.ts';
import { drawCover } from './coperture.ts';
import { cable, carton, DARK, GOLD, GREEN, GREY, HUES, PARTY, RED, STEEL, wreath } from './arredi.ts';
import type { Cell } from './disegni.ts';
import { ball, bar, Bucket, cone, cyl, droop, K, pick, plate, quads, range, restart, ring, rnd, seeded, shadeStage, Stage, tube, type P3 } from './pezzi.ts';
import { ALLUMINIO, bell, ceilingAt, drawJoists, drawRoof, drawWalls, FACE, FASCIA, FERRO, INTONACO, lattice, MORDENTE, occupancy, openFrom, skinOf, type Rect, type Window } from './struttura.ts';

const lin = (css: string) => new Color(css).toArray() as P3;
/** L'albero pende: scostamento dalla base a una certa altezza. Uguale in packages/client/scene.ts. */
const lean = (y: number): [number, number] => { const k = Math.max(0, y - 1) ** 2 * 0.026; return [k, k * 0.4]; };
const minus = (list: Rect[], h: Rect): Rect[] => list.flatMap(([x1, z1, x2, z2]): Rect[] => {
  const [a, b, c, d] = [Math.max(x1, h[0]), Math.max(z1, h[1]), Math.min(x2, h[2]), Math.min(z2, h[3])];
  if (a >= c || b >= d) return [[x1, z1, x2, z2]];
  return ([[x1, z1, x2, b], [x1, d, x2, z2], [x1, b, a, d], [c, b, x2, d]] as Rect[]).filter((q) => q[2] - q[0] > 0.01 && q[3] - q[1] > 0.01);
});

/** Toglie da `b` i triangoli tutti sopra `from` e li mette nel pezzo di sottotetto che hanno sotto di sé. */
function lift(b: Bucket, from: number, s: Stage, attic: (x: number, z: number) => Stage, cut: boolean): void {
  const keep = new Bucket(), stay = new Map<number, number>(), gone = new Map<Stage, { at: Map<number, number>; own: Map<number, number> }>();
  const copy = (to: Bucket, i: number, own: number) => { to.pos.push(b.pos[i * 3]!, b.pos[i * 3 + 1]!, b.pos[i * 3 + 2]!); for (const k of ['nor', 'tint', 'kind'] as const) to[k].push(b[k][i * 4]!, b[k][i * 4 + 1]!, b[k][i * 4 + 2]!, b[k][i * 4 + 3]!); to.uv.push(b.uv[i * 2]!, b.uv[i * 2 + 1]!); return to.own.push(own) - 1; };
  for (let t = 0; t < b.idx.length; t += 3) {
    const v = [b.idx[t]!, b.idx[t + 1]!, b.idx[t + 2]!], mid = (k: number) => (b.pos[v[0]! * 3 + k]! + b.pos[v[1]! * 3 + k]! + b.pos[v[2]! * 3 + k]!) / 3;
    if (v.some((i) => b.pos[i * 3 + 1]! < from)) { for (const i of v) { let at = stay.get(i); if (at === undefined) stay.set(i, at = copy(keep, i, b.own[i]!)); keep.idx.push(at); } continue; }
    const to = attic(mid(0), mid(2)), q = gone.get(to) ?? { at: new Map<number, number>(), own: new Map<number, number>() }; gone.set(to, q);
    for (const i of v) {
      let at = q.at.get(i);
      if (at === undefined) { const o = b.own[i]!; let own = o < 0 ? o : q.own.get(o); if (own === undefined) q.own.set(o, own = to.volumes.push(s.volumes[o]!) - 1); q.at.set(i, at = copy(cut ? to.cut : to.solid, i, own)); }
      (cut ? to.cut : to.solid).idx.push(at);
    }
  }
  Object.assign(b, keep);
}

export function buildRooms(map: GameMap, log = false): { bytes: Buffer; report: string[]; windows: Window[] } {
  const OUT = map.rooms.length, report: string[] = [], [sx1, sz1, sx2, sz2, mid, landing] = map.stairs, well: Rect = [sx1, sz1, sx2, sz2];
  const stages = range(OUT + 1).map((i) => new Stage(i)), below = map.rooms.findIndex((r) => r.id === 'T19'), above = map.rooms.findIndex((r) => r.id === 'P1');
  const inRoom = (x: number, z: number, floor: number) => { const i = map.rooms.findIndex((r) => r.floor === floor && x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2); return i < 0 ? OUT : i; };
  /** Come sopra, ma al primo piano, dove non c'è pavimento, vale l'ufficio di sotto aperto fino al tetto. */
  const roomAt = (x: number, z: number, floor: number) => { const i = inRoom(x, z, floor); if (i !== OUT || !floor) return i; const j = inRoom(x, z, 0); return j !== OUT && map.rooms[j]!.tall ? j : OUT; };
  const voidOver = (i: number) => map.rooms.find((r) => r.over === i), styleOf = (i: number) => ROOMS[map.rooms[i]!.id]!, floorOf = (y: number) => (y > FLOOR_H - 0.3 ? 1 : 0);
  const shell = (i: number, f: (s: Stage) => void, back: number | null = null) => { const s = stages[i]!; s.shell = true; s.back = back; f(s); s.shell = false; s.back = null; };
  /** Le due facce di qualcosa che sta su una linea di muro: per ognuna, la sua stanza e +z verso l'interno. `loc`: da coordinata della mappa a x locale. */
  const sides = (v: boolean, c: number, s: number, y: number, f: (st: Stage, room: number, back: number, loc: (w: number) => number) => void, out = false) => {
    for (const k of [-1, 1]) {
      const fl = floorOf(y), room = v ? roomAt(c + k * 0.1, s, fl) : roomAt(s, c + k * 0.1, fl), back = v ? roomAt(c - k * 0.1, s, fl) : roomAt(s, c - k * 0.1, fl), turn = v ? -k : k;
      if (room === OUT && !out) continue;
      shell(room, (st) => st.at(v ? c : s, y, v ? s : c, v ? (k > 0 ? Math.PI / 2 : -Math.PI / 2) : k > 0 ? 0 : Math.PI, () => f(st, room, back, (w) => (w - s) * turn)), back);
    }
  };

  // ---- Pavimenti, solai, lampade ----
  const lamps = map.rooms.map((r, i) => {
    const hall = r.over >= 0 ? map.rooms[r.over]! : r, atrium = r.over >= 0 || voidOver(i) !== undefined, w = hall.x2 - hall.x1, d = hall.z2 - hall.z1, long = Math.max(w, d), run = atrium ? 1.5 : Math.max(0, long / 2 - 1.7);
    // `y`: bordo delle campane. Nelle stanze alte pendono più in su, e la loro luce è più forte. `open`: 1 se illumina il tetto di tutti, −1 se la sua luce resta dentro.
    return { x: (hall.x1 + hall.x2) / 2, z: (hall.z1 + hall.z2) / 2, y: atrium ? 5.55 : !r.tall ? 3.1 : r.floor ? r.y + 2.75 : 5.3, hx: w >= d ? run : 0, hz: w >= d ? 0 : run, open: r.pareti ? -1 : r.tall ? 1 : atrium ? -1 : 0, gain: r.tall && !r.floor ? 1.5 : 1, size: atrium ? 0.36 : !r.tall ? 0.2 : r.floor ? 0.25 : 0.31 };
  });
  map.rooms.forEach((r, i) => {
    const st = styleOf(i), up = voidOver(i), top = ceilingAt(map, i, (r.z1 + r.z2) / 2), all: Rect[] = [[r.x1, r.z1, r.x2, r.z2]], over = r.over >= 0, L = lamps[i]!;
    const slabs = r.tall ? [] : up ? minus(all, [up.x1, up.z1, up.x2, up.z2]) : i === below ? minus(all, well) : all;
    shell(i, (s) => {
      if (!over) for (const [x1, z1, x2, z2] of r.floor === 1 ? minus(all, well) : all) s.add(quads([[[x1, r.y, z2], [x2, r.y, z2], [x2, r.y, z1], [x1, r.y, z1]]]), st.suolo, st.tinta ?? '#ffffff', 0, 0, 0, { k: K.suolo });
      for (const q of slabs) drawJoists(s, q, top);
      if (over) { // bordo del solaio attorno al vuoto
        const wide = r.x2 - r.x1, deep = r.z2 - r.z1, cx = (r.x1 + r.x2) / 2, cz = (r.z1 + r.z2) / 2; for (const [x, z, L, ry] of [[r.x1, cz, deep, Math.PI / 2], [r.x2, cz, deep, -Math.PI / 2], [cx, r.z1, wide, 0], [cx, r.z2, wide, Math.PI]] as const) s.at(x, FLOOR_H - 0.17, z, ry, () => s.box(L, 0.17, 0.02, 0, 0, 0.01, 'cementoliso', INTONACO, { r: 0 }).box(L, 0.035, 0.05, 0, 0.0, 0.025, 'satinato', ALLUMINIO, { r: 0 }).box(L, 0.035, 0.05, 0, 0.14, 0.025, 'satinato', ALLUMINIO, { r: 0 }));
      }
      // Campane a passo regolare: dal tetto, o dai travetti del solaio. Quelle che tremano pendono storte.
      let k = 0;
      for (const [x, z] of (r.tall ? all : slabs).filter((q) => q[2] - q[0] > 1.2 && q[3] - q[1] > 1.2).flatMap(lattice)) {
        if (map.openings.some((o) => o.sky && o.room === i && Math.hypot(o.x - x, o.z - z) < 1.3) || (i === below && x > sx1 - 0.5) || (over && Math.hypot(map.tree[0] - x, map.tree[1] - z) < 2.3)) continue;
        const low = !r.tall && L.y > 4; // sotto i ballatoi dell'atrio
        bell(s, x, low ? 3.1 : L.y, z, r.tall ? ceilingAt(map, i, z) - 0.1 : top - 0.1, low ? 0.2 : L.size, (st.tremola ?? 0) > 0.5 && k++ % 2 === 0);
      }
    });
  });

  // ---- Tetto: lo si vede da più stanze insieme, sopra le vetrate. Sta in pochi pezzi larghi, una fila per navata. Quello di una stanza chiusa è solo suo ----
  const PARTS = 5, west = Math.min(...map.rooms.map((r) => r.x1)), east = Math.max(...map.rooms.map((r) => r.x2)), attics = range(PARTS * (map.roof.z.length - 1)).map(() => new Stage(0));
  const attic = (x: number, z: number) => { let n = map.roof.z.length - 2; while (n > 0 && z < map.roof.z[n]!) n--; return attics[n * PARTS + Math.max(0, Math.min(PARTS - 1, Math.floor(((x - west) / (east - west)) * PARTS)))]!; };
  for (const s of attics) s.shell = true;
  drawRoof(map, map.rooms.filter((r) => r.tall && !r.pareti), (x, z) => { const s = attic(x, z), i = roomAt(x, z, 1); if (i !== OUT) s.room = i; return s; });
  map.rooms.forEach((r, i) => { if (r.tall && r.pareti) shell(i, (s) => drawRoof(map, [r], () => s)); });
  restart(2726756557);

  // ---- Finestre murate, ringhiere, vano scala. Muri e vetrate vengono dopo gli arredi ----
  for (const b of map.boxes) {
    if (b.tag > 0 || b.rooms.length === 0) continue;
    const v = b.x2 - b.x1 < b.z2 - b.z1, c = v ? (b.x1 + b.x2) / 2 : (b.z1 + b.z2) / 2, [a, z] = v ? [b.z1, b.z2] : [b.x1, b.x2], len = z - a, h = b.y2 - b.y1, m0 = (a + z) / 2, y = b.y1, base = y - FLOOR_H * floorOf(y);
    if (b.kind === 'pilastro' && base < 0.1) { // un giro di festone su qualche pilastro
      const x = (b.x1 + b.x2) / 2, z0 = (b.z1 + b.z2) / 2, R = (b.x2 - b.x1) / 2, fl = floorOf(y);
      for (const i of new Set([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([p, q]) => inRoom(x + p! * 0.08, z0 + q! * 0.08, fl)))) if (i !== OUT && map.rooms[i]!.over < 0) {
        const r = map.rooms[i]!, ox = x < (r.x1 + r.x2) / 2 ? 1 : -1, oz = z0 < (r.z1 + r.z2) / 2 ? 1 : -1; if (styleOf(i).lucine && rnd() < 0.3) shell(i, (s) => s.garland(range(7).map((k): P3 => { const t = k / 6, w = k % 2; return [x + ox * (w ? R + 0.05 : 0.03), y + 0.4 + t * 2.3, z0 + oz * (w ? 0.03 : R + 0.05)]; }), { hues: styleOf(i).lucine!, h: 0.2, every: 0.34 }));
      }
    } else if (b.kind === 'murata') { // finestra chiusa per sempre: il telaio è rimasto, dentro ci sono blocchi di cemento e due putrelle
      sides(v, c, m0, y, (s, room) => {
        if (room === OUT) { s.box(len, h, 0.1, 0, 0, 0, 'cementorotto', '#5f656a', { r: 0 }); return; }
        for (const k of [-1, 1]) s.box(0.09, h, 0.24, k * (len / 2 - 0.045), 0, 0, 'vernice', FERRO, { r: 0.018 }); s.box(len, 0.09, 0.24, 0, h - 0.09, 0, 'vernice', FERRO, { r: 0.018 });
        const W = len - 0.18, H = h - 0.09, n = Math.round(H / 0.23), bh = H / n; s.box(W, H, 0.05, 0, 0, 0.05, 'cemento', '#4a5056', { r: 0 });
        for (const k of range(n)) for (let q = -W / 2 - (k % 2 ? 0.23 : 0); q < W / 2 - 0.02; q += 0.46) { const a = Math.max(q, -W / 2), e = Math.min(q + 0.46, W / 2); if (e - a > 0.04) s.box(e - a - 0.016, bh - 0.016, 0.05, (a + e) / 2, k * bh + 0.008, 0.088 + rnd(-0.007, 0.007), 'cementorotto', pick(['#767c80', '#6c7276', '#80868a']), { r: 0.006 }); }
        for (const q of [0.72, 1.62]) { s.box(len + 0.1, 0.13, 0.05, 0, q, 0.145, 'ruggine', '#6a4a3a', { r: 0.01 }); for (const k of [-1, 1]) s.add(cyl(0.022, 0.022, 0.02, 6), 'acciaio', STEEL, k * (len / 2 - 0.045), q + 0.065, 0.178, { rx: Math.PI / 2 }); }
        s.card('striscia', len - 0.3, 0.08, 0, 1.685, 0.173); s.snow(len * 0.9, 0.08, 0.3, 0, 0, 0.2);
      }, true);
    } else if (b.kind === 'ringhiera') {
      const gap = 0.2, own = [inRoom(v ? c + gap : m0, v ? m0 : c + gap, 1), inRoom(v ? c - gap : m0, v ? m0 : c - gap, 1)].find((i) => i !== OUT && map.rooms[i]!.over < 0) ?? above, n = Math.max(1, Math.round(len / 1.25));
      shell(own, (s) => s.at(v ? c : m0, y, v ? m0 : c, v ? Math.PI / 2 : 0, () => {
        s.add(cyl(0.032, 0.032, len, 12), 'noce', '#5a3d2a', 0, 1.02, 0, { rz: Math.PI / 2 }).box(len, 0.02, 0.05, 0, 0.965, 0, 'satinato', ALLUMINIO, { r: 0.005 }); for (const q of [0.2, 0.4, 0.6, 0.8]) s.add(cyl(0.008, 0.008, len, 6, true), 'acciaio', STEEL, 0, q, 0, { rz: Math.PI / 2 });
        for (const k of range(n + 1)) { const X = Math.max(-len / 2 + 0.03, Math.min(len / 2 - 0.03, -len / 2 + (len * k) / n)); s.box(0.03, 0.97, 0.055, X, 0, 0, 'satinato', ALLUMINIO, { r: 0.008 }).box(0.1, 0.014, 0.1, X, 0, 0, 'acciaio', GREY, { r: 0.004 }); }
        for (const q of range(Math.round(len * 2))) if (rnd() < 0.5) s.add(cone(0.012, rnd(0.06, 0.24), 5), 'ghiaccio', '#a9cbdc', -len / 2 + 0.1 + (q / (len * 2)) * (len - 0.2), 0.9, 0, { rx: Math.PI });
      }));
    } else if (b.kind === 'telaio' && b.rooms.includes(below)) { // vano scala: il muro tra le rampe e il fianco chiuso
      shell(below, (s) => s.box(b.x2 - b.x1, h, b.z2 - b.z1, (b.x1 + b.x2) / 2, y, (b.z1 + b.z2) / 2, 'cementoliso', INTONACO, { r: 0.02 }));
      if (b.rooms.includes(above)) shell(above, (s) => s.box(b.x2 - b.x1 + 0.06, 0.05, b.z2 - b.z1 + 0.06, (b.x1 + b.x2) / 2, b.y2, (b.z1 + b.z2) / 2, 'noce', '#5a3d2a', { r: 0.014 }));
    }
  }

  // ---- Macchie di sangue deterministiche su vetri, muri e corridoi ----
  const BLOOD_CELLS = ['sangue1', 'sangue2', 'sangue_mani', 'sangue_colata'] as const;
  const avoidBlood = [...map.racks, ...map.points, ...map.extinguishers].map((q) => [q.x, q.z, q.floor] as const);
  const nearAvoid = (x: number, z: number, fl: number) => avoidBlood.some(([ax, az, af]) => af === fl && Math.hypot(ax - x, az - z) < 1.15);
  let bloodCount = 0;
  const stains: { v: boolean; c: number; s: number; y: number; sz: number; cell: (typeof BLOOD_CELLS)[number]; rz: number; muro: boolean }[] = []; // si dipingono dopo gli arredi, dove la parete è rimasta libera
  const hotRooms = new Set(['T12', 'T8', 'T8b', 'T13', 'T17', 'T1', 'T10', 'P3', 'P1', 'T18', 'T19', 'T25']);
  for (const b of map.boxes) {
    if (bloodCount >= 66 || b.tag > 0 || !['vetro', 'muro', 'parete'].includes(b.kind) || b.rooms.length === 0) continue;
    const v = b.x2 - b.x1 < b.z2 - b.z1, c = v ? (b.x1 + b.x2) / 2 : (b.z1 + b.z2) / 2, [a, z] = v ? [b.z1, b.z2] : [b.x1, b.x2], len = z - a, h = b.y2 - b.y1, fl = floorOf(b.y1);
    if (len < 1.35 || h < 1.5) continue;
    const base = b.y1 - FLOOR_H * fl;
    if (base > 1.2 || map.rooms[b.rooms[0]!]!.over >= 0) continue; // salta i sopraluce alti
    const roomA = map.rooms[b.rooms[0]!];
    const chance = roomA && hotRooms.has(roomA.id) ? 0.62 : 0.34;
    if (rnd() > chance) continue;
    const sPos = a + 0.55 + rnd(0, Math.max(0.1, len - 1.1));
    const wx = v ? c : sPos, wz = v ? sPos : c;
    if (nearAvoid(wx, wz, fl)) continue;
    const cell = pick(BLOOD_CELLS);
    const sz = cell === 'sangue_colata' ? rnd(0.85, 1.35) : rnd(0.62, 1.15);
    const wy = cell === 'sangue_colata' ? 2.7 - sz * 0.45 : rnd(0.85, 1.85);
    stains.push({ v, c, s: sPos, y: FLOOR_H * fl + wy, sz, cell, rz: cell === 'sangue_colata' ? 0 : rnd(-0.22, 0.22), muro: b.kind !== 'vetro' });
  }

  // ---- Porte e aperture ----
  for (const p of map.portals) {
    if (p.up) continue;
    const v = p.x1 === p.x2, c = v ? p.x1 : p.z1, [a, z] = v ? [p.z1, p.z2] : [p.x1, p.x2], r = map.rooms[p.a]!, len = z - a;
    if (map.boxes.some((b) => b.kind === 'ringhiera' && floorOf(b.y1) === r.floor && (v ? Math.abs((b.x1 + b.x2) / 2 - c) < 0.05 && b.z1 >= a - 0.1 && b.z2 <= z + 0.1 : Math.abs((b.z1 + b.z2) / 2 - c) < 0.05 && b.x1 >= a - 0.1 && b.x2 <= z + 0.1))) continue;
    const lintel = map.boxes.find((b) => (b.kind === 'vetro' || b.kind === 'parete') && b.y1 > r.y + 2 && (v ? Math.abs((b.x1 + b.x2) / 2 - c) < 0.05 && Math.abs(b.z1 - a) < 0.05 : Math.abs((b.z1 + b.z2) / 2 - c) < 0.05 && Math.abs(b.x1 - a) < 0.05) && floorOf(b.y1) === r.floor), top = (lintel?.y1 ?? r.y + GLASS_H) - r.y;
    sides(v, c, (a + z) / 2, r.y, (s, room, back) => {
      if (lintel?.kind === 'parete') { // in una parete piena: cornice di legno, o telaio di ferro nell'intonaco
        const wood = skinOf(map, room, back) === 'legno', [sup, color, w, d] = wood ? ['noce', MORDENTE, 0.13, 0.1] as const : ['vernice', FERRO, 0.08, 0.1] as const, X = len / 2 + w / 2 - 0.05;
        for (const k of [-1, 1]) s.box(w, top, d, k * X, 0, d / 2, sup, color, { r: 0.008, t: true }); s.box(len + (w - 0.05) * 2 + (wood ? 0.08 : 0), w, d + 0.012, 0, top - 0.05, (d + 0.012) / 2, sup, color, { r: 0.008 }).box(len, 0.01, 0.08, 0, 0, 0.04, 'acciaio', GREY, { r: 0 });
        return;
      }
      for (const k of [-1, 1]) s.box(0.06, top, 0.08, k * (len / 2 - 0.03), 0, 0.04, 'satinato', ALLUMINIO, { r: 0.012 }); s.box(len, 0.07, 0.08, 0, top - 0.07, 0.04, 'satinato', ALLUMINIO, { r: 0.012 }).box(len - 0.12, 0.01, 0.07, 0, 0, 0.035, 'acciaio', GREY, { r: 0 }); });
  }
  for (const o of map.openings) {
    const r = map.rooms[o.room]!, st = stages[o.room]!, w = o.half * 2;
    if (o.sky) { // lucernario sfondato nella falda: cielo, vetri rotti, ghiaccioli, neve sotto
      const y = roofY(map.roof, o.z), tilt = Math.atan((roofY(map.roof, o.z - 0.1) - roofY(map.roof, o.z + 0.1)) / 0.2); shell(o.room, (s) => s.at(o.x, y, o.z, 0, () => { s.add(bar(1.4, 0.004, 1.4), 'liscio', '#1c3a66', 0, -0.012, 0, { k: K.sempre, e: 0.6 }); for (const k of [-1, 1]) s.box(1.72, 0.18, 0.14, 0, -0.18, k * 0.79, 'noce', '#5a4030', { r: 0.02 }).box(0.14, 0.18, 1.44, k * 0.79, -0.18, 0, 'noce', '#5a4030', { r: 0.02 }); s.box(1.44, 0.03, 0.03, 0.05, -0.06, 0.1, 'vernice', '#4b545b', { r: 0.006, rz: -0.12 }); for (const k of range(9)) { const q = k % 4, t = rnd(-0.6, 0.6), L = rnd(0.12, 0.42); s.at(q < 2 ? (q ? 0.7 : -0.7) : t, -0.03, q < 2 ? t : q === 2 ? 0.7 : -0.7, q < 2 ? (q ? Math.PI : 0) : q === 2 ? Math.PI / 2 : -Math.PI / 2, () => s.add(plate([[0, -0.12], [L, rnd(-0.08, 0.08)], [0, 0.13]], 0.006, 0), 'lucido', '#8fb0bf', 0, 0, 0, { rx: Math.PI / 2 })); } }, 1, { rx: tilt }));
      shell(o.room, (s) => s.icicles(o.x - 0.75, o.z - 0.76, o.x + 0.75, o.z - 0.76, roofY(map.roof, o.z - 0.76) - 0.2, 9, 0.7).icicles(o.x - 0.75, o.z + 0.76, o.x + 0.75, o.z + 0.76, roofY(map.roof, o.z + 0.76) - 0.2, 9, 0.5));
      st.snow(1.5, 0.16, 1.3, o.x + 0.1, r.y, o.z); continue;
    }
    st.at(o.x, r.y, o.z, o.nx ? (o.nx > 0 ? Math.PI / 2 : -Math.PI / 2) : o.nz > 0 ? 0 : Math.PI, () => shell(o.room, (s) => {
      if (o.portone) {
        // Portone principale d'ingresso: telaio di ferro, sopraluce ad arco con l'insegna, luci d'emergenza, soglia a strisce e due battenti a vetri spalancati verso l'esterno.
        for (const k of [-1, 1]) {
          s.box(0.22, 3.0, 0.34, k * (o.half - 0.11), 0, 0, 'vernice', FERRO, { r: 0.02 });
          s.box(0.06, DOOR_H, 0.36, k * (o.half - 0.24), 0, 0, 'acciaio', STEEL, { r: 0.01 });
          // Segnalatori rossi d'emergenza sui montanti
          s.box(0.12, 0.24, 0.08, k * (o.half - 0.11), DOOR_H + 0.12, 0.18, 'vernice', '#14181b', { r: 0.01 });
          s.box(0.07, 0.14, 0.04, k * (o.half - 0.11), DOOR_H + 0.17, 0.22, 'liscio', '#ff2818', { r: 0.004, k: K.sempre, e: 2.2 });
          // Battente forzato e spalancato verso l'esterno (fuori dalla collisione del giocatore!): tre vetri per quattro sopra un pannello pieno
          const leafW = o.half - 0.22;
          s.at(k * (o.half - 0.14), 0.02, -0.18, -k * 1.18, () => {
            s.box(leafW, 0.62, 0.06, -k * (leafW / 2), 0, 0, 'vernice', FERRO, { r: 0.012 }).box(leafW - 0.06, DOOR_H - 0.72, 0.02, -k * (leafW / 2), 0.6, 0, 'lucido', '#284252', { r: 0 });
            for (const q of range(4)) s.box(q % 3 ? 0.035 : 0.08, DOOR_H - 0.68, 0.06, -k * (0.04 + ((leafW - 0.08) * q) / 3), 0.6, 0, 'vernice', FERRO, { r: 0 });
            for (const q of range(5)) s.box(leafW, q % 4 ? 0.035 : 0.08, 0.06, -k * (leafW / 2), 0.6 + ((DOOR_H - 0.76) * q) / 4, 0, 'vernice', FERRO, { r: 0 });
            // Maniglione antipanico orizzontale
            s.box(leafW - 0.32, 0.045, 0.065, -k * (leafW / 2), 1.02, 0.065, 'acciaio', '#d0d8de', { r: 0.008 });
            s.card('sangue_mani', 0.62, 0.62, -k * (leafW * 0.45), 1.32, 0.052, { rz: k * 0.12 });
          });
        }
        // Architrave massiccio e insegna superiore
        s.box(w + 0.1, 0.24, 0.36, 0, DOOR_H - 0.06, 0, 'vernice', FERRO, { r: 0.02 });
        s.box(w - 0.3, 0.42, 0.16, 0, DOOR_H + 0.18, 0.08, 'vernice', '#161c22', { r: 0.014 });
        s.card('insegna', Math.min(w - 0.5, 2.8), 0.38, 0, DOOR_H + 0.39, 0.175);
        // Soglia antinfortunistica giallo/nera e batti-piede
        s.box(w - 0.18, 0.022, 0.52, 0, 0, 0.14, 'acciaio', GREY, { r: 0.004 });
        s.card('striscia', w - 0.22, 0.28, 0, 0.032, 0.42, { rx: -Math.PI / 2 });
        s.icicles(-o.half + 0.2, 0.16, o.half - 0.2, 0.16, DOOR_H - 0.06, 16, 0.42);
        return;
      }
      const low = o.porta ? 0 : SILL_H, H = DOOR_H - low; for (const k of [-1, 1]) s.box(0.09, H, 0.24, k * (o.half - 0.045), low, 0, 'vernice', FERRO, { r: 0.018 }); s.box(w, 0.09, 0.24, 0, DOOR_H - 0.09, 0, 'vernice', FERRO, { r: 0.018 });
      if (!o.porta) { s.box(w, SILL_H - 0.05, 0.16, 0, 0, 0, 'cementoliso', FASCIA, { r: 0 }).box(w + 0.1, 0.05, 0.34, 0, SILL_H - 0.05, 0.02, 'cementoliso', '#a8a39a', { r: 0.014 }).snow(w * 0.96, 0.13, 0.36, 0, SILL_H - 0.01, -0.04); for (const k of range(10)) { const side = k % 3, L = rnd(0.1, 0.38); s.at(side === 2 ? rnd(-0.7, 0.7) : (side ? 1 : -1) * (o.half - 0.09), side === 2 ? DOOR_H - 0.09 : low + rnd(0.15, H - 0.2), -0.02, 0, () => s.add(plate([[-0.1, 0], [rnd(-0.05, 0.05), L], [0.11, 0]], 0.006, 0), 'lucido', '#93b4c2', 0, 0, 0, { rz: side === 2 ? Math.PI : side ? Math.PI / 2 : -Math.PI / 2 })); } } else s.box(w - 0.1, 0.014, 0.24, 0, 0, 0, 'acciaio', GREY, { r: 0.004 });
      s.icicles(-o.half + 0.1, 0.1, o.half - 0.1, 0.1, DOOR_H - 0.09, 11, 0.34);
    }));
    st.at(o.x, r.y, o.z, o.nx ? (o.nx > 0 ? Math.PI / 2 : -Math.PI / 2) : o.nz > 0 ? 0 : Math.PI, () => { st.snow(w * 1.1, o.porta ? 0.1 : 0.17, 0.95, 0.1, 0, 0.36); st.garland(droop([-o.half - 0.15, DOOR_H + 0.05, 0.14], [o.half + 0.15, DOOR_H + 0.05, 0.14], 0.12), { hues: styleOf(o.room).lucine ?? [0, 5], h: 0.22, every: 0.26 }); });
  }

  // ---- Scala ----
  shell(below, (s) => {
    const N = 12, w = (landing - sx1) / N, h = FLOOR_H / 2 / N, d1 = sz2 - mid, d2 = mid - sz1;
    for (const k of range(N)) for (const [y, zc, d, face] of [[h * (k + 0.5), (mid + sz2) / 2, d1, -1], [FLOOR_H - h * (k + 0.5), (sz1 + mid) / 2, d2, 1]] as const) {
      const x = sx1 + (k + 0.5) * w; s.box(w + 0.03, 0.04, d, x, y - 0.04, zc, 'bugnato', '#767f85', { r: 0.008 }).box(0.035, 0.044, d, x + face * (w / 2 - 0.004), y - 0.042, zc, 'vernice', '#b08a2c', { r: 0.008 }).box(0.012, h, d, x + face * (w / 2 - 0.02), y - h, zc, 'vernice', '#343c42', { r: 0 });
      if ((k * 7) % 5 < 2) s.snow(rnd(0.16, 0.24), 0.05, rnd(0.4, 1), x, y, zc + rnd(-0.4, 0.4));
    }
    s.box(sx2 - landing + 0.03, 0.06, sz2 - sz1, (landing + sx2) / 2, FLOOR_H / 2 - 0.06, (sz1 + sz2) / 2, 'bugnato', '#767f85', { r: 0.01 });
    for (const [y1, y2, z] of [[0.95, 2.95, sz2 - 0.12], [4.95, 2.95, sz1 + 0.12]] as const) { s.add(tube([[sx1 + 0.05, y1, z], [landing, y2, z]], 0.024, 8, 1), 'noce', '#5a3d2a', 0, 0, 0); for (const k of range(4)) { const t = (k + 0.4) / 4; s.add(cyl(0.012, 0.012, 0.12, 6), 'acciaio', GREY, sx1 + (landing - sx1) * t, y1 + (y2 - y1) * t - 0.02, z + (z > mid ? 0.05 : -0.05), { rx: Math.PI / 2 }); } }
  });
  stages[below]!.garland(range(9).map((k): P3 => [sx1 + 0.1 + ((landing - sx1) * k) / 8, 1.02 + (2 * k) / 8 - (k % 2) * 0.1, sz2 - 0.14]), { hues: [4, 5] });

  // ---- Lucine attorno alla stanza ----
  map.rooms.forEach((r, i) => {
    const hues = styleOf(i).lucine; if (r.over >= 0 || !hues) return;
    const y = r.y + 2.86, s = stages[i]!, e = 0.16; // sotto il bordo delle vetrate
    for (const [x1, z1, x2, z2] of [[r.x1 + e, r.z1 + e, r.x2 - e, r.z1 + e], [r.x1 + e, r.z2 - e, r.x2 - e, r.z2 - e], [r.x1 + e, r.z1 + e, r.x1 + e, r.z2 - e], [r.x2 - e, r.z1 + e, r.x2 - e, r.z2 - e]] as const) {
      const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 2.3)); if (rnd() < 0.16) continue; // qualche lato è caduto
      for (const k of range(n)) { const t = k / n, u = (k + 1) / n; s.lights(droop([x1 + (x2 - x1) * t, y + rnd(-0.05, 0.05), z1 + (z2 - z1) * t], [x1 + (x2 - x1) * u, y + rnd(-0.05, 0.05), z1 + (z2 - z1) * u], rnd(0.12, 0.34), 5), hues, 0.36, 0.031); }
    }
  });

  // ---- Le stanze ----
  const bare = stages.map((s): [number, number] => [s.volumes.length, s.cards.length]);
  map.rooms.forEach((r, i) => {
    const s = stages[i]!, mine = map.boxes.filter((b) => b.rooms[0] === i && b.rooms.length === 1), top = r.floor === 0 ? FLOOR_H - 0.15 : 3.6;
    s.ceil = (_x, z) => (r.floor === 0 && voidOver(i) && z > map.hole[1] ? roofY(map.roof, z) : ceilingAt(map, i, z)) - r.y - 0.1;
    s.at(0, r.y, 0, 0, () => styleOf(i).arreda({
      s, r, map, top, lean, desks: mine.filter((b) => b.kind === 'scrivania'), cabinets: mine.filter((b) => b.kind === 'armadio'),
      new: (che) => { const b = mine.find((q) => q.che === che); if (!b) throw new Error(`${r.id}: manca l'arredo ${che}`); return b; },
    }));
    s.at(0, r.y, 0, 0, () => { for (const b of mine) if (b.kind === 'copertura') drawCover(s, b); });
  });

  // ---- Insegne sulle vetrate: in cima alla fascia satinata, dritte per chi sta fuori e al rovescio per chi sta dentro ----
  const taken = occupancy({ map, stages }, bare), named = (id: string) => map.rooms.findIndex((r) => r.id === id);
  for (const [outside, inside, at, cell, w] of [
    ['T12', 'T4', 26.95, 'logo_regalo', 1.9], ['T12', 'T14', 20.4, 'logo_beechair', 1.8], ['T12', 'T11', 19.4, 'logo_trigenera', 1.8], ['T13', 'T14', 35.2, 'logo_beechair', 1.7],
    ['T8', 'T11', 15.6, 'logo_trigenera', 1.7], ['T8', 'T10', 8.15, 'logo_vismondo', 0.76], ['T9', 'T10', 14.2, 'logo_vismondo', 0.76], ['T8', 'T1', 7.72, 'logo_regalo', 1.4], ['T8', 'T2', 7.46, 'logo_regalo', 1.6], ['T8', 'T3', 14.1, 'logo_regalo', 1.3],
    ['T13', 'T5', 35.4, 'logo_regalo', 1.7], ['T13', 'T6', 44.4, 'logo_regalo', 1.7], ['T17', 'T7', 50.7, 'logo_regalo', 1.7], ['P3', 'P6', 36.4, 'logo_regalo', 1.7], ['P3', 'P7', 37.2, 'logo_regalo', 1.7],
  ] as [string, string, number, Cell, number][]) {
    const o = named(outside), n = named(inside), a = map.rooms[o]!, b = map.rooms[n]!, v = Math.min(Math.abs(a.x1 - b.x2), Math.abs(a.x2 - b.x1)) < 0.01, c = v ? (Math.abs(a.x1 - b.x2) < 0.01 ? a.x1 : a.x2) : Math.abs(a.z1 - b.z2) < 0.01 ? a.z1 : a.z2;
    const h = cell === 'logo_vismondo' ? w * 1.25 : w / 4, y = a.y + (a.floor ? 1.15 : 1.64), blocked = (room: number, s: number) => taken(room, v, c, s - w / 2, s + w / 2, y - h / 2, y + h / 2, 0.45);
    const pane = (s: number) => map.boxes.some((q) => q.kind === 'vetro' && Math.abs(q.y1 - a.y) < 0.05 && Math.abs((v ? q.x1 + q.x2 : q.z1 + q.z2) / 2 - c) < 0.01 && (v ? q.z1 : q.x1) < s - w / 2 - 0.1 && (v ? q.z2 : q.x2) > s + w / 2 + 0.1);
    const s = range(13).map((k) => at + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.3).find((q) => pane(q) && !blocked(o, q)); if (s === undefined) { report.push(`${outside}|${inside}: nessun posto per l'insegna`); continue; }
    if (log) console.log(`insegna ${cell} ${outside}|${inside} a ${s.toFixed(2)} (voluta ${at})${blocked(n, s) ? ', dentro coperta' : ''}`);
    sides(v, c, s, a.y, (st, room) => { if (room !== o && blocked(n, s)) return; st.shell = false; st.card(cell, w, h, 0, y - a.y, 0.034, room === o ? {} : { flip: true, c: '#a9b0b0' }); st.shell = true; });
  }
  const windows = drawWalls({ map, stages, OUT, shell, sides }, bare);
  restart(737999278);

  for (const q of stains) sides(q.v, q.c, q.s, q.y, (s, room) => {
    const st = stages[room], [a, b] = q.v ? [2, 0] : [0, 2], R = q.sz * 0.42; if (!st || bloodCount >= 66) return;
    if ([...st.volumes, ...st.cards].some((p) => Math.min(Math.abs(p[b]! - q.c), Math.abs(p[b + 3]! - q.c)) < 0.2 && p[a + 3]! > q.s - R && p[a]! < q.s + R && p[4]! > q.y - R && p[1]! < q.y + R)) return;
    s.card(q.cell, q.sz * 0.94, q.sz * 0.94, 0, 0, q.muro ? FACE + 0.004 : 0.032, { rz: q.rz, part: [0.03, 0.03, 0.97, 0.97] }); bloodCount++; // senza il bordo: da lontano ci finiva una riga dei disegni accanto
  });
  const placed = stages.map((s) => s.volumes.length); // da qui in poi: roba appesa apposta alle pareti
  // ---- Rastrelliere e dispositivi ----
  type Spot = { x: number; z: number; nx: number; nz: number; room: number; floor: number };
  /** Fin dove sale un tubo lungo la parete dietro a un dispositivo: i tubi sotto la cornice se è un muro, il binario se è una vetrata. */
  const climb = (q: Spot): number => { const r = map.rooms[q.room]!, v = q.nx !== 0, c = v ? (q.nx > 0 ? r.x1 : r.x2) : q.nz > 0 ? r.z1 : r.z2, t = v ? q.z : q.x; return !map.boxes.some((b) => (b.kind === 'muro' || b.kind === 'parete') && b.y1 < r.y + 2 && b.y2 > r.y + 2 && Math.abs((v ? b.x1 + b.x2 : b.z1 + b.z2) / 2 - c) < 0.01 && (v ? b.z1 : b.x1) < t && (v ? b.z2 : b.x2) > t) ? GLASS_H - 0.09 : r.floor ? 2.64 : r.tall ? 5.3 : 3.5; };
  const wall = (q: Spot, f: (s: Stage) => void) => { const s = stages[q.room]!; s.at(q.x - q.nx * 0.02, q.floor * FLOOR_H, q.z - q.nz * 0.02, Math.atan2(q.nx, q.nz), () => f(s)); };
  const drawRack = (s: Stage) => {
    s.box(1.56, 0.86, 0.045, 0, 0.92, 0.0225, 'vernice', '#23483a', { r: 0.014 }); for (const k of [-1, 1]) s.box(1.62, 0.05, 0.07, 0, 0.895 + (k > 0 ? 0.86 : 0), 0.035, 'noce', '#4a3020', { r: 0.012 }).box(0.05, 0.9, 0.07, k * 0.795, 0.9, 0.035, 'noce', '#4a3020', { r: 0.012, t: true }).box(0.05, 0.05, 0.1, k * 0.34, 1.27, 0.08, 'acciaio', STEEL, { r: 0.01 });
    s.garland(droop([-0.82, 1.84, 0.08], [0.82, 1.84, 0.08], 0.08), { hues: [5, 0], h: 0.17, every: 0.2 });
  };
  const dmRacks: { s: Stage; room: number }[] = [];
  for (const r of map.racks) {
    if (r.dmOnly) {
      const s = new Stage(r.room);
      s.at(r.x - r.nx * 0.02, r.floor * FLOOR_H, r.z - r.nz * 0.02, Math.atan2(r.nx, r.nz), () => drawRack(s));
      shadeStage(s, r.floor * FLOOR_H);
      dmRacks.push({ s, room: r.room });
    } else {
      wall(r, drawRack);
    }
  }
  for (const q of map.extinguishers) wall(q, (s) => { s.put('korean_fire_extinguisher_01', 0, 0.62, 0.17, Math.PI, 1).box(0.26, 0.24, 0.012, 0, 1.4, 0.008, 'vernice', '#a2241a', { r: 0.004 }).box(0.05, 0.14, 0.006, 0, 1.45, 0.016, 'liscio', '#d8dcdc', { r: 0 }).box(0.2, 0.03, 0.12, 0, 0.6, 0.08, 'acciaio', GREY, { r: 0.006 }); });
  const badges: { s: Stage; room: number }[] = [];
  for (const q of map.points) {
    if (q.kind === POINT.timbratrice) {
      const s = new Stage(q.room);
      s.at(q.x - q.nx * 0.02, q.floor * FLOOR_H, q.z - q.nz * 0.02, Math.atan2(q.nx, q.nz), () => {
        // Stesso modello per tutti i timbratori, colori vividi e fasce luminose che identificano ciascun badge (Blu, Verde, Rosso).
        const body = ['#1668d4', '#179444', '#cc1f26'][q.arg - 1]!;
        const glow = ['#38b8ff', '#34ff7a', '#ff4248'][q.arg - 1]!;
        const dark = ['#0b2548', '#0a331a', '#420b0f'][q.arg - 1]!;
        s.box(0.68, 0.08, 0.34, 0, 0, 0.17, 'acciaio', '#3d464d', { r: 0.012 })
          .box(0.64, 1.44, 0.28, 0, 0.08, 0.15, 'vernice', body, { r: 0.05 })
          .box(0.56, 0.38, 0.032, 0, 1.0, 0.292, 'vernice', dark, { r: 0.014 })
          .box(0.46, 0.32, 0.024, 0, 1.03, 0.304, 'lucido', '#0d1318', { r: 0.01 })
          .card('cruscotto', 0.38, 0.26, 0, 1.19, 0.32, { k: K.acceso, e: 1.35 })
          .box(0.36, 0.06, 0.06, 0, 0.8, 0.305, 'acciaio', STEEL, { r: 0.012 })
          .box(0.28, 0.014, 0.032, 0, 0.825, 0.332, 'liscio', '#040506', { r: 0 })
          .box(0.48, 0.14, 0.02, 0, 0.56, 0.292, 'vernice', dark, { r: 0.006 })
          .card('targhetta', 0.42, 0.1, 0, 0.63, 0.306);
        for (const k of [-1, 1]) {
          s.box(0.032, 1.32, 0.04, k * 0.315, 0.14, 0.275, 'liscio', glow, { r: 0.008, k: K.acceso, e: 2.0 });
        }
        s.box(0.54, 0.035, 0.03, 0, 0.94, 0.295, 'liscio', glow, { r: 0.008, k: K.acceso, e: 1.9 });
        s.box(0.6, 0.18, 0.26, 0, 1.52, 0.15, 'vernice', dark, { r: 0.025 })
          .box(0.5, 0.11, 0.04, 0, 1.555, 0.275, 'liscio', glow, { r: 0.016, k: K.acceso, e: 2.3 })
          .add(cyl(0.075, 0.09, 0.12, 14), 'liscio', glow, 0, 1.76, 0.16, { k: K.acceso, e: 2.4 });
        s.at(0.36, 1.66, 0.18, 0.3, () => s.card('fiocco2', 0.22, 0.22, 0, 0, 0));
      });
      shadeStage(s, q.floor * FLOOR_H);
      badges.push({ s, room: q.room });
      continue;
    }
    const C = climb(q);
    wall(q, (s) => {
    if (q.kind === POINT.generale) { s.box(1.66, 2.1, 0.3, 0, 0.05, 0.15, 'vernice', '#4a575f', { r: 0.02 }); for (const k of [-1, 1]) { s.box(0.74, 1.86, 0.03, k * 0.39, 0.16, 0.31, 'vernice', '#56646d', { r: 0.012 }); for (const m of range(5)) s.box(0.5, 0.012, 0.02, k * 0.39, 0.3 + m * 0.045, 0.325, 'vernice', '#39444b', { r: 0.004, o: 0 }); s.box(0.03, 0.18, 0.04, k * 0.1, 1.0, 0.335, 'acciaio', STEEL, { r: 0.008 }); } s.card('pericolo', 0.34, 0.34, -0.42, 1.62, 0.33).card('cruscotto', 0.4, 0.42, 0.42, 1.55, 0.33, { k: K.acceso, e: 1.1 }).box(0.16, 0.34, 0.1, 0, 0.98, 0.36, 'vernice', '#a2241a', { r: 0.02 }).box(0.05, 0.3, 0.05, 0, 1.12, 0.43, 'acciaio', STEEL, { r: 0.015, rx: 0.5 }); for (const k of range(4)) s.add(cyl(0.035, 0.035, C - 2.13, 9, true), 'acciaio', GREY, -0.6 + k * 0.4, (C + 2.13) / 2, 0.12); }
    else if (q.kind === POINT.quadro) { s.box(0.48, 0.65, 0.1, 0, 1, 0.05, 'vernice', '#8a949a', { r: 0.016 }).box(0.34, 0.3, 0.02, 0, 1.2, 0.105, 'lucido', '#141c22', { r: 0.006 }); for (const k of range(4)) s.box(0.05, 0.11, 0.03, -0.12 + k * 0.08, 1.26, 0.12, 'vernice', '#c8ced1', { r: 0.006 }); s.add(cyl(0.045, 0.05, 0.05, 14), 'vernice', '#c79a35', 0, 1.09, 0.12, { rx: Math.PI / 2 }).add(cyl(0.02, 0.02, C - 1.64, 8, true), 'acciaio', GREY, 0.12, (C + 1.64) / 2, 0.05); }
    else if (q.kind === POINT.snocutrice) {
      // SNOCUTRICE: forgia elettro-fotovoltaica in stile Pack-a-Punch al fondo del corridoio del primo piano.
      s.box(1.34, 0.12, 0.36, 0, 0, 0.18, 'acciaio', '#3c454e', { r: 0.016 })
        .box(1.28, 0.84, 0.33, 0, 0.12, 0.175, 'vernice', '#1d243b', { r: 0.025 })
        .box(1.18, 0.54, 0.03, 0, 0.24, 0.34, 'vernice', '#273152', { r: 0.012 })
        .card('striscia', 1.14, 0.11, 0, 0.2, 0.36, {})
        .card('pericolo', 0.26, 0.26, -0.4, 0.54, 0.36)
        .card('cruscotto', 0.38, 0.28, 0.34, 0.55, 0.36, { k: K.acceso, e: 1.4 });
      // Colonne laterali corazzate con barre energetiche oro/ciano/viola.
      for (const k of [-1, 1]) {
        s.box(0.22, 0.96, 0.32, k * 0.53, 0.96, 0.17, 'vernice', '#232c48', { r: 0.02 })
          .box(0.25, 0.05, 0.35, k * 0.53, 0.96, 0.18, 'metallo', GOLD, { r: 0.01 })
          .box(0.25, 0.05, 0.35, k * 0.53, 1.56, 0.18, 'metallo', GOLD, { r: 0.01 })
          .box(0.045, 0.84, 0.045, k * 0.62, 1.02, 0.31, 'liscio', k < 0 ? '#30e8ff' : '#c858ff', { r: 0.01, k: K.acceso, e: 2.3 })
          .add(cyl(0.03, 0.03, 0.82, 10), 'liscio', '#ffd04a', k * 0.45, 1.44, 0.3, { k: K.acceso, e: 2.1 });
      }
      // Camera di forgiatura / fessura inserimento arma al centro (y = 0.96..1.58).
      s.box(0.86, 0.62, 0.1, 0, 0.96, 0.06, 'liscio', '#070a14', { r: 0 })
        .box(0.76, 0.46, 0.025, 0, 1.04, 0.115, 'liscio', '#2ae8ff', { r: 0.008, k: K.acceso, e: 1.7 })
        .box(0.88, 0.06, 0.32, 0, 0.96, 0.19, 'acciaio', STEEL, { r: 0.012 });
      for (const z of [0.16, 0.24, 0.32]) s.add(cyl(0.016, 0.016, 0.78, 8), 'metallo', GOLD, 0, 1.03, z, { rz: Math.PI / 2 });
      // Calotta superiore, insegna luminosa e bobine di Tesla con tubi fino al soffitto.
      s.box(1.36, 0.44, 0.35, 0, 1.6, 0.185, 'vernice', '#1b2038', { r: 0.03 })
        .box(1.24, 0.055, 0.37, 0, 1.58, 0.195, 'metallo', GOLD, { r: 0.012 })
        .box(1.24, 0.055, 0.37, 0, 2.02, 0.195, 'metallo', GOLD, { r: 0.012 })
        .box(0.92, 0.22, 0.04, 0, 1.72, 0.355, 'liscio', '#ffd24c', { r: 0.015, k: K.acceso, e: 2.2 })
        .box(0.84, 0.14, 0.03, 0, 1.76, 0.37, 'liscio', '#221436', { r: 0.008 })
        .card('insegna', 0.8, 0.12, 0, 1.83, 0.388, { k: K.acceso, e: 1.8 });
      for (const k of [-1, 1]) {
        const X = k * 0.42;
        s.add(cyl(0.06, 0.08, 0.44, 12), 'acciaio', '#5c6672', X, 2.28, 0.18);
        for (const y of [2.16, 2.26, 2.36]) s.add(ring(0.11, 0.02, 16, 6), 'metallo', GOLD, X, y, 0.18, { rx: Math.PI / 2 });
        s.add(ball(0.085, 12), 'liscio', k < 0 ? '#38f0ff' : '#cc66ff', X, 2.54, 0.18, { k: K.acceso, e: 2.7 });
        s.add(cyl(0.028, 0.028, C - 2.05, 8, true), 'acciaio', GREY, X, (C + 2.05) / 2, 0.05);
      }
      s.garland(droop([-0.68, 2.08, 0.37], [0.68, 2.08, 0.37], 0.12), { hues: PARTY, h: 0.16, every: 0.22 });
    }
    else if (q.kind === POINT.trappola) { s.box(0.42, 0.5, 0.1, 0, 1.03, 0.05, 'vernice', '#b8923c', { r: 0.02 }).card('striscia', 0.4, 0.07, 0, 1.47, 0.103).card('pericolo', 0.16, 0.16, 0, 1.12, 0.103).box(0.12, 0.05, 0.05, 0, 1.24, 0.12, 'acciaio', GREY, { r: 0.01 }).box(0.035, 0.2, 0.035, 0, 1.24, 0.17, 'vernice', '#a2241a', { r: 0.012, rx: 0.35 }).add(ball(0.035, 10), 'lucido', '#a2241a', 0, 1.42, 0.21); cable(s, [[0.1, 1.5, 0.05], [0.14, 2.3, 0.04], [0.1, C, 0.05]], DARK, 0.014); }
    else if (q.kind === POINT.granate) {
      s.box(0.96, 0.68, 0.04, 0, 1.14, 0.02, 'vernice', '#23483a', { r: 0.012 });
      for (const k of [-1, 1]) s.box(1.0, 0.045, 0.06, 0, k < 0 ? 1.11 : 1.81, 0.03, 'noce', '#4a3020', { r: 0.01 }).box(0.045, 0.72, 0.06, k * 0.48, 1.12, 0.03, 'noce', '#4a3020', { r: 0.01, t: true });
      s.box(0.94, 0.032, 0.2, 0, 1.24, 0.11, 'noce', '#4a3020', { r: 0.008 }).card('striscia', 0.86, 0.07, 0, 1.72, 0.044);
      s.garland(droop([-0.5, 1.88, 0.08], [0.5, 1.88, 0.08], 0.06), { hues: [5, 0], h: 0.15, every: 0.2 });
    }
    else if (q.kind === POINT.inverter) {
      s.box(0.96, 1.68, 0.26, 0, 0.2, 0.13, 'vernice', '#1d5668', { r: 0.025 });
      s.box(0.84, 0.56, 0.03, 0, 1.24, 0.265, 'vernice', '#e0a92b', { r: 0.012 });
      s.card('cruscotto', 0.36, 0.36, 0.18, 1.52, 0.285, { k: K.acceso, e: 1.3 });
      s.card('pericolo', 0.28, 0.28, -0.22, 1.52, 0.285);
      s.card('modulo', 0.78, 0.62, 0, 0.62, 0.265);
      for (const k of range(6)) s.box(0.03, 0.18, 0.05, -0.35 + k * 0.14, 1.02, 0.26, 'acciaio', STEEL, { r: 0.006 });
      for (const k of [-0.28, 0.28]) s.add(cyl(0.028, 0.028, C - 1.86, 8, true), 'acciaio', GREY, k, (C + 1.86) / 2, 0.1);
      cable(s, [[0.28, 1.88, 0.1], [0.34, 2.55, 0.08], [0.28, C, 0.1]], '#c94324', 0.016);
      cable(s, [[-0.28, 1.88, 0.1], [-0.34, 2.55, 0.08], [-0.28, C, 0.1]], '#2b78a8', 0.016);
    }
  });
  }

  // ---- Varchi ----
  const gates = map.gates.map((g) => {
    const s = new Stage(g.rooms[0]), v = g.x1 === g.x2, side = (room: number, f: () => void) => { s.room = room; f(); };
    const across = (x: number, z: number) => (v ? x - g.x : z - g.z), [neg, pos] = g.rooms;
    const box = map.boxes.find((b) => b.tag > 0 && map.gates[b.tag - 1] === g && b.kind !== 'pacco')!;
    if (box.kind !== 'ostacolo') s.who = (p, n) => { const k = across(p.x + n.x * 0.15, p.z + n.z * 0.15) > 0; return { solid: s.solid, room: k ? pos : neg, back: k ? neg : pos }; }; else s.room = below;
    s.at(box.kind === 'ostacolo' ? (box.x1 + box.x2) / 2 : g.x, box.y1, box.kind === 'ostacolo' ? (box.z1 + box.z2) / 2 : g.z, v ? Math.PI / 2 : 0, () => gate(s, g, box, side, v));
    s.who = null;
    // Le lucine di un varco se ne vanno con lui: sono piccole sfere accese, non luci fisse.
    for (let k = 0; k < s.bulbs.length; k += 6) { s.room = g.rooms[0]; s.add(ball(0.02, 6), 'liscio', `#${new Color(...HUES[s.bulbs[k + 5]!]!).getHexString()}`, s.bulbs[k]!, s.bulbs[k + 1]!, s.bulbs[k + 2]!, { k: K.sempre, e: 2 }); }
    return s;
  });
  function gate(s: Stage, g: Gate, b: Box, side: (room: number, f: () => void) => void, v: boolean): void {
    const L = v ? b.z2 - b.z1 : b.x2 - b.x1, H = b.y2 - b.y1, both = (f: (k: number) => void) => { for (const k of [1, -1]) side(k > 0 ? g.rooms[1] : g.rooms[0], () => s.at(0, 0, 0, k > 0 ? 0 : Math.PI, () => f(k))); };
    if (g.assi) { // assi inchiodate alla svelta sul passaggio, da tutte e due le parti: reggono finché reggono
      s.add(bar(L, H, 0.06), 'cementoliso', '#0d0f10', 0, H / 2, 0);
      seeded(1225, () => both((k) => {
        for (const q of [-1, 1]) s.box(0.1, H - 0.02, 0.05, q * (L / 2 - 0.05), 0, 0.075, 'noce', '#6a4c30', { r: 0.006, t: true });
        for (const m of range(9)) { const y = 0.03 + m * 0.253 + rnd(0, 0.02), tilt = rnd(-0.035, 0.035); s.box(L - rnd(0, 0.05), rnd(0.17, 0.215), 0.026, rnd(-0.01, 0.01), y, 0.113, 'noce', pick(['#8a6a46', '#7a5c3c', '#9a7a52', '#6f5438']), { r: 0.005, rz: tilt }); for (const q of [-1, 1]) s.add(bar(0.016, 0.016, 0.008), 'acciaio', STEEL, q * (L / 2 - 0.05), y + 0.09 + q * tilt * L * 0.5, 0.129, { muro: true }); }
        for (const [y, tilt] of [[1.62, 0.42], [0.7, -0.36]] as const) s.box(L * 1.02, 0.15, 0.028, 0, y, 0.141, 'noce', '#a08058', { r: 0.005, rz: tilt * k });
        s.card('mani', 0.42, 0.42, 0.22 * k, 1.36, 0.158).card('graffi', 0.5, 0.56, -0.24 * k, 1.0, 0.158);
      })); return;
    }
    if (b.kind === 'crepa') { s.add(bar(L, H, 0.05), 'liscio', '#ffffff', 0, H / 2, 0, { k: K.vetro }); both((k) => { s.card('crepe', 1.35, 1.35, -0.1 * k, 1.45, 0.03).card('crepe', 0.8, 0.8, 0.25 * k, 0.8, 0.032, { rz: 1.2 }).card('mani', 0.42, 0.42, 0.3 * k, 1.5, 0.034); }); return; }
    if (b.kind === 'porta') { // anta scorrevole chiusa: lastra di vetro, telaio d'alluminio, maniglione verticale
      s.add(bar(L - 0.08, H - 0.12, 0.03), 'liscio', '#ffffff', 0, H / 2, 0, { k: K.vetro });
      for (const k of [-1, 1]) s.box(0.05, H - 0.02, 0.055, k * (L / 2 - 0.035), 0.005, 0, 'satinato', ALLUMINIO, { r: 0.008, t: true }); s.box(L - 0.02, 0.09, 0.055, 0, 0.005, 0, 'satinato', ALLUMINIO, { r: 0.008 }).box(L - 0.02, 0.07, 0.055, 0, H - 0.085, 0, 'satinato', ALLUMINIO, { r: 0.008 });
      both(() => { s.add(cyl(0.015, 0.015, 1.05, 10), 'acciaio', STEEL, L / 2 - 0.17, 1.12, 0.085); for (const q of [-1, 1]) s.box(0.024, 0.024, 0.075, L / 2 - 0.17, 1.11 + q * 0.36, 0.05, 'acciaio', STEEL, { r: 0.006 }); s.box(0.34, 0.05, 0.03, 0, 2.2, 0.03, 'vernice', DARK, { r: 0.008 }).box(0.24, 0.016, 0.012, 0, 2.217, 0.046, 'liscio', '#ff2a14', { r: 0.002, k: K.sempre, e: 1.6 }); wreath(s, 0, 1.55, 0.03, 0.26); s.snow(L * 0.9, 0.06, 0.16, 0, 0, 0.08); });
      return;
    }
    if (b.kind === 'ostacolo') { // archivi, un tavolo di traverso e i regali di chi era già sceso
      s.box(0.5, 1.32, 0.62, -0.12, 0, -0.55, 'vernice', '#56646d', { r: 0.014 }).box(0.5, 1.32, 0.62, -0.05, 0, 0.12, 'vernice', '#4c5a52', { r: 0.014, ry: 0.12 }); for (const [z, y] of [[-0.55, 0], [0.12, 0]] as const) for (const k of range(4)) s.box(0.02, 0.29, 0.56, -0.375 + (z > 0 ? 0.06 : 0), y + 0.04 + k * 0.32, z, 'vernice', '#66747d', { r: 0.006 }).box(0.02, 0.02, 0.16, -0.39 + (z > 0 ? 0.06 : 0), y + 0.22 + k * 0.32, z, 'acciaio', STEEL, { r: 0.004 });
      s.box(0.05, 1.5, b.z2 - b.z1 - 0.1, -0.36, 0.95, 0.12, 'noce', '#6b4a30', { r: 0.014, rx: 0.12, rz: -0.12 }).box(0.62, 0.7, 0.6, 0.02, 0, 0.62, 'cartone', '#8a6a44', { r: 0.012 }).box(0.8, 2.5, b.z2 - b.z1 - 0.06, 0.16, 0, 0, 'liscio', '#0a0c0e', { r: 0.02 }); for (const k of [-1, 1]) s.box(0.05, 0.05, 0.6, -0.3, 1.5 + k * 0.5, 0.1, 'noce', '#5a3d2a', { r: 0.01, rx: 0.12 });
      s.gift(0.46, 0.36, 0.46, -0.16, 1.32, -0.55, { c: RED, carta: 1, ry: 0.2 }).gift(0.36, 0.3, 0.36, -0.16, 1.7, -0.52, { c: GREEN, ry: 0.6 }); carton(s, 0.5, 0.34, 0.5, 0, 2.0, 0.3, 0.3); s.put('SchoolChair_01', -0.2, 1.32, 0.35, 2.2, 0.9, { rz: 0.5 }); s.garland([[-0.4, 2.3, -0.8], [-0.45, 1.8, -0.2], [-0.4, 1.2, 0.3], [-0.42, 0.7, 0.8]], { hues: PARTY }); s.snow(0.5, 0.1, 1.5, -0.2, 0, 0); return;
    }
    s.box(L, H, 0.1, 0, 0, 0, 'cementoliso', '#14191d', { r: 0 });
    if (g.buy % 3 === 2) both((k) => { // bancali in piedi, inchiodati di traverso
      for (const q of [-0.42, 0, 0.42]) s.box(0.1, H - 0.1, 0.08, q * (L - 0.2), 0.02, 0.09, 'noce', '#5c4630', { r: 0.008, t: true }); for (const m of range(9)) { const y = 0.05 + (m * (H - 0.16)) / 9; if (m === 5 && k > 0) continue; s.box(L - 0.06, ((H - 0.16) / 9) * 0.72, 0.024, rnd(-0.015, 0.015), y, 0.142, 'noce', m % 3 ? '#80623f' : '#927248', { r: 0.006, rz: rnd(-0.012, 0.012) }); } s.box(L * 1.02, 0.15, 0.03, 0, H * 0.52, 0.17, 'noce', '#9a7a4c', { r: 0.006, rz: 0.32 }); for (const m of [-1, 1]) for (const q of [-0.4, 0.4]) s.add(cyl(0.008, 0.008, 0.02, 6), 'acciaio', STEEL, q * L, H * 0.56 + q * L * 0.32 + m * 0.03, 0.19, { rx: Math.PI / 2 }); s.card('nota', 0.5, 0.125, -0.2, 1.35, 0.19, { rz: -0.08 }); s.garland(droop([-L / 2 + 0.05, H - 0.15, 0.19], [L / 2 - 0.05, H - 0.4, 0.19], 0.3), { hues: PARTY });
    });
    else if (g.buy % 3 === 0) both((k) => { // moduli fotovoltaici accatastati
      const n = Math.max(1, Math.round(L / 1.05)), w = L / n; for (const m of range(n)) s.at(-L / 2 + (m + 0.5) * w, 0.02, 0.1, 0, () => { const h = H - 0.14 - ((m + (k > 0 ? 1 : 0)) % 2) * 0.13; s.box(w - 0.03, h, 0.04, 0, 0, 0.02, 'acciaio', '#a4aeb4', { r: 0.008 }).card('modulo', w - 0.09, h - 0.06, 0, h / 2, 0.042); if ((m + k) % 2 === 0) s.card('crepe', w * 0.7, w * 0.7, 0.05, h * 0.6, 0.044); s.snow(w - 0.05, 0.05, 0.08, 0, h, 0.02); }, 1, { rz: ((m % 2) - 0.5) * 0.035 }); cable(s, droop([-L / 2, 1.5, 0.17], [L / 2, 1.35, 0.17], 0.12), '#b09a68', 0.014); s.snow(L * 0.9, 0.12, 0.3, 0, 0, 0.2); });
    else both((k) => { // un secondo abete, caduto di traverso
      s.at(-L / 2 + 0.05, 0.35, 0.12, 0, () => { s.add(tube([[-0.05, -0.05, 0], [L * 0.5, 0.5, 0.02], [L, 1.05, 0]], 0.07, 8), 'corteccia', '#4a3426', 0, 0, 0); }); for (const m of range(34)) { const t = rnd(), y = 0.1 + rnd(0, H - 0.3), len = rnd(0.5, 0.95); s.at(-L / 2 + 0.12 + t * (L - 0.24), y, 0.1 + rnd(0, 0.09), 0, () => s.card('ramo', len, len * 0.6, 0, 0, 0, { rz: rnd(-1.1, 1.1) + (m % 2 ? Math.PI : 0), rx: rnd(-0.35, 0.35), c: rnd() < 0.3 ? '#b8c6c0' : '#d8e0dc' })); } for (const m of range(11)) { const X = rnd(-L / 2 + 0.15, L / 2 - 0.15), y = rnd(0.25, H - 0.25); if (m % 2) s.bauble(X, y, 0.24, rnd(0.05, 0.08), pick([RED, GOLD, '#b0b8bd'])); else s.box(0.05, 0.05, 0.05, X, y, 0.23, 'liscio', pick(['#ff2a14', '#ffa020', '#20d050']), { r: 0.02, k: K.sempre, e: 1.6 }); } s.snow(L * 0.95, 0.12, 0.3, 0, 0, 0.2); void k;
    });
  }
  const shutters = map.gates.map((g) => {
    if (!g.shutter) return null;
    const s = new Stage(g.rooms[0]), v = g.x1 === g.x2, L = v ? g.z2 - g.z1 : g.x2 - g.x1, [neg, pos] = g.rooms; s.who = (p, n) => { const k = (v ? p.x + n.x * 0.1 - g.x : p.z + n.z * 0.1 - g.z) > 0; return { solid: s.solid, room: k ? pos : neg, back: k ? neg : pos }; };
    s.at(g.x, g.floor * FLOOR_H, g.z, v ? Math.PI / 2 : 0, () => { for (const k of range(19)) s.box(L - 0.02, DOOR_H / 19 - 0.006, 0.05, 0, (k * DOOR_H) / 19, 0, 'acciaio', k % 5 === 2 ? '#7c868c' : '#8c969c', { r: 0.018 }); s.box(L, 0.07, 0.08, 0, 0, 0, 'vernice', '#b08a2c', { r: 0.014 }).box(L - 0.02, DOOR_H, 0.016, 0, 0, 0, 'liscio', '#15191c', { r: 0 }); });
    s.who = null; return s;
  });

  // ---- Il pacco: centrato, davanti verso +z. La stanza la decide il client. ----
  const gift = new Stage(255), lid = new Stage(255), PAPER = '#7a140e', RIB = '#c9a24a';
  gift.box(1.06, 0.54, 0.58, 0, 0, 0, 'damasco', PAPER, { r: 0.014 }).box(0.15, 0.545, 0.6, 0, 0, 0, 'velluto', RIB, { r: 0.006 }).box(1.075, 0.545, 0.13, 0, 0, 0, 'velluto', RIB, { r: 0.006 }).snow(1.5, 0.07, 1.0, 0, 0, 0);
  lid.box(1.12, 0.13, 0.64, 0, 0, 0, 'damasco', PAPER, { r: 0.016 }).box(0.155, 0.137, 0.655, 0, 0, 0, 'velluto', RIB, { r: 0.006 }).box(1.135, 0.137, 0.135, 0, 0, 0, 'velluto', RIB, { r: 0.006 }); for (const k of [-1, 1]) { lid.add(ring(0.11, 0.03, 16, 6), 'velluto', RIB, k * 0.12, 0.2, 0, { ry: k * 0.45, rz: k * 0.35 }); lid.box(0.09, 0.012, 0.26, k * 0.14, 0.135, 0.12, 'velluto', RIB, { r: 0.004, ry: k * 0.6 }); } lid.add(ball(0.045, 10), 'velluto', RIB, 0, 0.17, 0).snow(0.5, 0.04, 0.3, -0.3, 0.13, 0.05);

  // ---- Fuori: neve e abeti neri, si intravedono dalle finestre rotte ----
  shell(OUT, (s) => {
    for (const x of [-5, 65]) for (const z of [-10, 50]) s.add(bar(70, 0.02, 60), 'neve', '#5f7488', x, -0.05, z, { k: K.naturale });
    for (const k of range(60)) { const a = (k / 60) * 6.283, q = 1 + rnd(0, 0.35), x = 30 + Math.cos(a) * 38 * q, z = 16 + Math.sin(a) * 24 * q, h = rnd(4, 9), wide = (h * 0.8) / 3.4 + 0.2;
      if (Math.min(...map.rooms.map((r) => Math.hypot(Math.max(r.x1 - x, 0, x - r.x2), Math.max(r.z1 - z, 0, z - r.z2)))) < wide + 1.5) continue; // mai contro le pareti, tanto meno dentro
      for (const m of range(4)) s.add(cone((h * 0.2 * (4 - m)) / 3.4 + 0.2, h * 0.36, 7), m % 2 ? 'neve' : 'tessuto', m % 2 ? '#4a5a68' : '#0d1a16', x, h * (0.22 + m * 0.21), z); }
  });

  // ---- Ombre di contatto ----
  map.rooms.forEach((r, i) => shadeStage(stages[i]!, r.y)); gates.forEach((s, i) => shadeStage(s, map.gates[i]!.floor * FLOOR_H)); shadeStage(gift, 0); shadeStage(lid, -9);

  // ---- Mappa del suolo: piano terra sopra e primo piano sotto ----
  const { side: G, px: PX, off: OFF } = GROUND, ground = new Uint8Array(G * G * 3);
  const h2 = (x: number, y: number) => { const q = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return q - Math.floor(q); };
  const noise = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g); return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - w) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * w; };
  map.rooms.forEach((r, i) => {
    if (r.over >= 0) return;
    if (Math.min(r.x1, r.z1) < -OFF || (r.x2 + OFF) * PX + 1 > G || (r.z2 + OFF) * PX + 1 > G / 2) throw new Error(`${r.id}: fuori dalla mappa del suolo`);
    const st = styleOf(i), near = stages[i]!.volumes.filter((v) => v[6]! > 0 && v[1]! - r.y < 0.75 && v[4]! - r.y > 0.03), ways = map.openings.filter((o) => o.room === i), R = 0.55;
    for (let pz = Math.floor((r.z1 + OFF) * PX); pz < (r.z2 + OFF) * PX + 1; pz++) for (let px = Math.floor((r.x1 + OFF) * PX); px < (r.x2 + OFF) * PX + 1; px++) {
      const x = (px + 0.5) / PX - OFF, z = (pz + 0.5) / PX - OFF; let occ = 0, snow = (st.neve ?? 0) * 0.62 * noise(x * 0.8 + i, z * 0.8), wet = (st.bagnato ?? 0.12) * (0.35 + 0.9 * noise(x * 0.55 + 9, z * 0.55 + i));
      for (const v of near) { const dx = Math.max(v[0]! - x, 0, x - v[3]!), dz = Math.max(v[2]! - z, 0, z - v[5]!); if (dx > R || dz > R) continue; const gap = Math.max(0, v[1]! - r.y), d = Math.hypot(dx, dz) + gap * 0.35, q = Math.max(0, 1 - d / R); occ += q * q * v[6]! * (1 - gap / 0.8) * Math.min(1, 0.3 + (v[4]! - v[1]!) * 1.2) * (gap > 0.4 ? 0.5 : 1); }
      for (const o of ways) { const dx = x - o.x, dz = z - o.z, along = Math.abs(o.nx ? dz : dx), deep = Math.abs(o.nx ? dx : dz), q = o.sky ? Math.hypot(dx, dz) / 1.5 : Math.hypot(Math.max(0, along - o.half * 0.8) / 0.9, deep / 1.7); snow += Math.max(0, 1 - q) * 1.15; wet += Math.max(0, 1 - q * 0.55) * 0.7; }
      const at = (px + (pz + (r.floor * G) / 2) * G) * 3, q = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 51) * 5;
      ground[at] = Math.max(ground[at]!, q(1 - 1 / (1 + occ * 1.5))); ground[at + 1] = Math.max(ground[at + 1]!, q(snow)); ground[at + 2] = Math.max(ground[at + 2]!, q(wet));
    }
  });

  // ---- Controlli: niente ostacoli invisibili, niente oggetti dove si passa, si compra o nasce il pacco ----
  for (const b of map.boxes) {
    if (!['scrivania', 'armadio', 'tronco', 'copertura'].includes(b.kind)) continue;
    const i = b.rooms[0]!, q = [1e9, 1e9, -1e9, -1e9]; for (const v of stages[i]!.volumes) { const x = (v[0]! + v[3]!) / 2, z = (v[2]! + v[5]!) / 2; if (x > b.x1 && x < b.x2 && z > b.z1 && z < b.z2 && v[1]! < b.y2) { q[0] = Math.min(q[0]!, v[0]!); q[1] = Math.min(q[1]!, v[2]!); q[2] = Math.max(q[2]!, v[3]!); q[3] = Math.max(q[3]!, v[5]!); } }
    if ((q[2]! - q[0]!) * (q[3]! - q[1]!) < 0.6 * (b.x2 - b.x1) * (b.z2 - b.z1) || q[2]! < q[0]!) report.push(`${map.rooms[i]!.id}: ostacolo invisibile ${b.che ?? b.kind} ${b.x1.toFixed(1)},${b.z1.toFixed(1)}`);
  }
  const clear: { room: number; what: string; r: Rect; y: number }[] = [
    ...map.boxes.filter((b) => b.kind === 'pacco').map((b) => ({ room: b.rooms[0]!, what: 'pacco', r: [b.x1, b.z1, b.x2, b.z2] as Rect, y: 0.7 })),
    { room: map.rooms.findIndex((r) => r.id === 'P9'), what: 'salto', r: [map.jump[0], map.jump[1], map.jump[0] + 1, map.jump[1] + 0.6], y: 1.9 },
    ...map.portals.filter((p) => !p.up && map.rooms[p.a]!.over < 0 && map.rooms[p.b]!.over < 0).flatMap((p) => [p.a, p.b].map((room) => ({ room, what: 'varco', r: [Math.min(p.x1, p.x2) - (p.x1 === p.x2 ? 0.7 : -0.1), Math.min(p.z1, p.z2) - (p.z1 === p.z2 ? 0.7 : -0.1), Math.max(p.x1, p.x2) + (p.x1 === p.x2 ? 0.7 : -0.1), Math.max(p.z1, p.z2) + (p.z1 === p.z2 ? 0.7 : -0.1)] as Rect, y: 1.9 }))),
    ...[...map.racks, ...map.points, ...map.extinguishers].map((q) => ({ room: q.room, what: 'punto', r: [q.x + Math.min(0.35 * q.nx, 0.6 * q.nx) - Math.abs(q.nz) * 0.4, q.z + Math.min(0.35 * q.nz, 0.6 * q.nz) - Math.abs(q.nx) * 0.4, q.x + Math.max(0.35 * q.nx, 0.6 * q.nx) + Math.abs(q.nz) * 0.4, q.z + Math.max(0.35 * q.nz, 0.6 * q.nz) + Math.abs(q.nx) * 0.4] as Rect, y: 1.7 })),
  ];
  const outside = stages[OUT]!.solid.pos, entered = new Set<string>();
  for (let i = 0; i < outside.length; i += 3) { const [x, y, z] = [outside[i]!, outside[i + 1]!, outside[i + 2]!]; if (y > 0.6) for (const r of map.rooms) if (r.over < 0 && x > r.x1 + 0.3 && x < r.x2 - 0.3 && z > r.z1 + 0.3 && z < r.z2 - 0.3 && y < r.y + FLOOR_H && y > r.y) entered.add(r.id); }
  for (const id of entered) report.push(`${id}: qualcosa di fuori è entrato`);
  for (const c of clear) for (const v of stages[c.room]!.volumes.slice(0, placed[c.room])) { const fy = map.rooms[c.room]!.y; if (v[6]! > 0.4 && v[3]! > c.r[0] + 0.04 && v[0]! < c.r[2] - 0.04 && v[5]! > c.r[1] + 0.04 && v[2]! < c.r[3] - 0.04 && v[4]! - fy > 0.06 && v[1]! - fy < c.y) report.push(`${map.rooms[c.room]!.id}: qualcosa davanti a ${c.what} (${c.r.map((n) => n.toFixed(1))}) → ${v.slice(0, 6).map((n) => n.toFixed(2))}`); }

  // ---- Controlli: niente sospeso nel vuoto, niente quadri davanti alle aperture o dietro ai pilastri, niente fuori dalla propria stanza ----
  const walls = map.boxes.filter((b) => b.tag === 0 && b.rooms.length > 0 && ['vetro', 'muro', 'parete', 'murata', 'pilastro', 'montante', 'telaio', 'ringhiera'].includes(b.kind)), post = (b: Box) => b.kind === 'pilastro' || b.kind === 'montante';
  /** Quanta parete piena c'è dietro un rettangolo su una linea di muro, da 0 a 1, e se un pilastro lo copre. */
  const backing = (v: boolean, c: number, a1: number, a2: number, y1: number, y2: number): [number, boolean] => {
    let ok = 0; for (let i = 0; i < 7; i++) for (let k = 0; k < 3; k++) { const t = a1 + ((a2 - a1) * (i + 0.5)) / 7, y = y1 + ((y2 - y1) * (k + 0.5)) / 3; if (walls.some((b) => b.kind !== 'ringhiera' && y > b.y1 && y < b.y2 && (v ? c > b.x1 - 0.01 && c < b.x2 + 0.01 && t > b.z1 && t < b.z2 : c > b.z1 - 0.01 && c < b.z2 + 0.01 && t > b.x1 && t < b.x2))) ok++; }
    return [ok / 21, walls.some((b) => post(b) && (y1 + y2) / 2 > b.y1 && (y1 + y2) / 2 < b.y2 && (v ? c > b.x1 && c < b.x2 && Math.min(a2, b.z2) - Math.max(a1, b.z1) > 0.05 : c > b.z1 && c < b.z2 && Math.min(a2, b.x2) - Math.max(a1, b.x1) > 0.05))];
  };
  map.rooms.forEach((r, i) => {
    if (r.over >= 0) return;
    const s = stages[i]!, roof = (p: number[]) => (voidOver(i) ? roofY(map.roof, (p[2]! + p[5]!) / 2) : ceilingAt(map, i, (p[2]! + p[5]!) / 2)), all = [...s.volumes, ...s.cards], where = (p: number[]) => [0, 1, 2].map((k) => ((p[k]! + p[k + 3]!) / 2).toFixed(1)).join(', ');
    const apart = (p: number[], q: number[]) => Math.max(p[0]! - q[3]!, q[0]! - p[3]!, p[1]! - q[4]!, q[1]! - p[4]!, p[2]! - q[5]!, q[2]! - p[5]!), up = all.map((_, k) => k), root = (k: number): number => { while (up[k] !== k) k = up[k] = up[up[k]!]!; return k; };
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) if (apart(all[a]!, all[b]!) < 0.035) up[root(a)] = root(b);
    const near = walls.filter((b) => b.rooms.some((q) => q === i || map.rooms[q]!.over === i)).map((b) => [b.x1, b.y1, b.z1, b.x2, b.y2, b.z2]), stood = new Set<number>(), held = new Set<number>();
    all.forEach((p, k) => { if (p[1]! < r.y + 0.05 || p[4]! > roof(p) - 0.24) stood.add(root(k)); else if (near.some((w) => apart(p, w) < 0.05)) held.add(root(k)); });
    for (const g of new Set(all.map((_, k) => root(k)))) if (!stood.has(g) && !held.has(g)) report.push(`${r.id}: sospeso nel vuoto a ${where(all[g]!)}`);
    all.forEach((p, k) => {
      const x = (p[0]! + p[3]!) / 2, z = (p[2]! + p[5]!) / 2; if (x < r.x1 || x > r.x2 || z < r.z1 || z > r.z2) report.push(`${r.id}: fuori dalla stanza a ${where(p)}`);
      if (k < s.volumes.length || stood.has(root(k)) || p[1]! < r.y + 0.12) return;
      for (const [v, c, d] of [[true, r.x1, p[0]! - r.x1], [true, r.x2, r.x2 - p[3]!], [false, r.z1, p[2]! - r.z1], [false, r.z2, r.z2 - p[5]!]] as const) if (d > 0 && d < 0.13 && (v ? p[3]! - p[0]! : p[5]! - p[2]!) < 0.1) {
        const [full, hidden] = v ? backing(v, c, p[2]!, p[5]!, p[1]!, p[4]!) : backing(v, c, p[0]!, p[3]!, p[1]!, p[4]!);
        if (d < FACE && walls.some((b) => (b.kind === 'muro' || b.kind === 'parete') && Math.abs((v ? b.x1 + b.x2 : b.z1 + b.z2) / 2 - c) < 0.02 && (p[1]! + p[4]!) / 2 < b.y2 && (p[1]! + p[4]!) / 2 > b.y1 && (v ? z > b.z1 && z < b.z2 : x > b.x1 && x < b.x2))) report.push(`${r.id}: dentro l'intonaco a ${where(p)}`);
        else if (full < 0.7) report.push(`${r.id}: appeso davanti a un'apertura a ${where(p)}`); else if (hidden) report.push(`${r.id}: coperto da un pilastro a ${where(p)}`);
      }
    });
  });
  for (const p of map.portals) { // dove si passa non dev'esserci disegnato niente: né muri né lastre
    const v = p.x1 === p.x2, y = map.rooms[p.a]!.y, c = v ? p.x1 : p.z1, m = v ? (p.z1 + p.z2) / 2 : (p.x1 + p.x2) / 2; if (p.up || map.boxes.some((b) => b.kind === 'ringhiera' && Math.abs(b.y1 - y) < 0.1 && (v ? Math.abs((b.x1 + b.x2) / 2 - c) < 0.05 && b.z1 < m && b.z2 > m : Math.abs((b.z1 + b.z2) / 2 - c) < 0.05 && b.x1 < m && b.x2 > m))) continue;
    const lo = v ? [c - 0.1, y + 0.2, p.z1 + 0.2] : [p.x1 + 0.2, y + 0.2, c - 0.1], hi = v ? [c + 0.1, y + 2.1, p.z2 - 0.2] : [p.x2 - 0.2, y + 2.1, c + 0.1];
    for (const i of [p.a, p.b]) { const { pos, idx } = stages[i]!.solid; for (let t = 0; t < idx.length; t += 3) if ([0, 1, 2].every((k) => { const q = [0, 1, 2].map((n) => pos[idx[t + n]! * 3 + k]!); return Math.min(...q) < hi[k]! && Math.max(...q) > lo[k]!; })) { report.push(`${map.rooms[p.a]!.id}|${map.rooms[p.b]!.id}: varco tappato a ${pos.slice(idx[t]! * 3, idx[t]! * 3 + 3).map((n) => n.toFixed(1)).join(', ')}`); break; } }
  }
  for (const [q, half, y1, y2, what] of [...map.racks.map((q) => [q, 0.8, 0.9, 1.8, 'rastrelliera'] as const), ...map.points.map((q) => [q, q.kind === POINT.generale ? 0.83 : q.kind === POINT.snocutrice ? 0.68 : q.kind === POINT.granate ? 0.5 : q.kind === POINT.inverter ? 0.48 : q.kind === POINT.timbratrice ? 0.34 : 0.21, 0.7, 1.7, 'dispositivo'] as const), ...map.extinguishers.map((q) => [q, 0.21, 0.7, 1.7, 'estintore'] as const)]) {
    const r = map.rooms[q.room]!, v = q.nx !== 0, m = v ? q.z : q.x, [full, hidden] = backing(v, v ? (q.nx > 0 ? r.x1 : r.x2) : q.nz > 0 ? r.z1 : r.z2, m - half, m + half, r.y + y1, r.y + y2); if (full < 0.95 || hidden) report.push(`${r.id}: ${what} ${hidden ? 'dentro un pilastro' : 'senza parete'} a ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`);
  }

  // ---- Ciò che in una stanza aperta sta sopra le vetrate si vede anche dalle altre: passa al sottotetto ----
  stages.forEach((s, i) => { const from = openFrom(map, i); if (from < Infinity) for (const cut of [false, true]) lift(cut ? s.cut : s.solid, from - 0.02, s, (x, z) => attic(x, z), cut); });

  // ---- Scrittura ----
  const parts: Buffer[] = [], meshes: object[] = []; let at = 0;
  const put = (a: ArrayBufferView) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4; parts.push(b, Buffer.alloc(pad)); at += b.length + pad; };
  let fine = 0, medium = 0;
  const pack = (nome: string, b: Bucket, cut: boolean, volumes: number[][] = []) => {
    const n = b.own.length; if (!n) return;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; b.pos.forEach((p, i) => { lo[i % 3] = Math.min(lo[i % 3]!, p); hi[i % 3] = Math.max(hi[i % 3]!, p); });
    const c = lo.map((l, i) => (l + hi[i]!) / 2), size = Math.max(...lo.map((l, i) => (hi[i]! - l) / 2), 0.01);
    // Prima le cose grandi, in fondo i dettagli minuti: da lontano il client si ferma a `far`.
    const big: number[] = [], mid: number[] = [], small: number[] = [], P = (i: number, k: number) => b.pos[i * 3 + k]!;
    const A = new Vector3(), B = new Vector3(), D = new Vector3(), thin = (i: number, j: number, k: number) => { // gli smussi della struttura: strisce larghe un centimetro
      A.fromArray(b.pos, i * 3); B.fromArray(b.pos, j * 3).sub(A); D.fromArray(b.pos, k * 3).sub(A); const long = Math.max(B.length(), D.length(), B.distanceTo(D)); return B.cross(D).length() / long < 0.03;
    };
    for (let t = 0; t < b.idx.length; t += 3) {
      const [i, j, k] = [b.idx[t]!, b.idx[t + 1]!, b.idx[t + 2]!], V = volumes[b.own[i]!];
      const reach = V ? Math.max(V[3]! - V[0]!, V[4]! - V[1]!, V[5]! - V[2]!) : cut ? Math.max(Math.hypot(P(i, 0) - P(j, 0), P(i, 1) - P(j, 1), P(i, 2) - P(j, 2)), Math.hypot(P(k, 0) - P(j, 0), P(k, 1) - P(j, 1), P(k, 2) - P(j, 2))) : thin(i, j, k) ? 0.5 : 9;
      (reach < 0.22 ? small : reach < 0.65 ? mid : big).push(i, j, k);
    }
    b.idx = [...big, ...mid, ...small];
    const pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), tint = new Uint8Array(b.tint), kind = new Uint8Array(b.kind), uv = new Int16Array(n * 2), idx = n > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { pos[i * 4 + k] = Math.round(((b.pos[i * 3 + k]! - c[k]!) / size) * 32767); nor[i * 4 + k] = Math.round(b.nor[i * 4 + k]! * 127); } nor[i * 4 + 3] = Math.round(b.nor[i * 4 + 3]! * 127); const m = cut || b.kind[i * 4 + 1] === K.oggetto ? 2 : 40; for (let k = 0; k < 2; k++) { const q = b.uv[i * 2 + k]! / m; if (Math.abs(q) > 1) throw new Error(`${nome}: trama fuori scala ${b.uv[i * 2 + k]}`); uv[i * 2 + k] = Math.round(q * 32767); } }
    meshes.push({ nome, n, t: b.idx.length, far: [big.length + mid.length, big.length], c, size, half: lo.map((l, i) => (hi[i]! - l) / 2), cut }); fine += small.length / 3; medium += mid.length / 3; for (const a of [pos, nor, tint, kind, uv, idx]) put(a);
  };
  stages.forEach((s, i) => { pack(`stanza:${i}`, s.solid, false, s.volumes); pack(`stanza:${i}`, s.cut, true); });
  attics.forEach((s, i) => { pack(`tetto:${i}`, s.solid, false, s.volumes); pack(`tetto:${i}`, s.cut, true); });
  badges.forEach(({ s, room }) => { pack(`timbratrice:${room}`, s.solid, false); pack(`timbratrice:${room}`, s.cut, true); });
  dmRacks.forEach(({ s, room }) => { pack(`rastrelliera-dm:${room}`, s.solid, false); pack(`rastrelliera-dm:${room}`, s.cut, true); });
  gates.forEach((s, i) => { pack(`varco:${i}`, s.solid, false); pack(`varco:${i}`, s.cut, true); }); shutters.forEach((s, i) => { if (s) pack(`tapparella:${i}`, s.solid, false); });
  pack('pacco', gift.solid, false); pack('coperchio', lid.solid, false);
  const bulbs = new Float32Array(stages.flatMap((s) => s.bulbs));
  const rooms = new Float32Array((OUT + 1) * 24); map.rooms.forEach((r, i) => { const st = styleOf(i), L = lamps[i]!, a = st.accento; rooms.set([L.x, L.y, L.z, (st.forza ?? 0.85) * L.gain, ...lin(st.luce), L.hx, ...(a ? [a[0], a[1] + r.y, a[2], a[3], ...lin(a[4])] : [0, -50, 0, 0, 0, 0, 0]), L.hz, r.x1, r.z1, r.x2, r.z2, r.over >= 0 ? 0 : r.y, L.open ? Math.max(...range(9).map((k) => roofY(map.roof, r.z1 + ((r.z2 - r.z1) * k) / 8))) : FLOOR_H - 0.15, L.open * (L.y + (r.pareti ? (r.pareti === 'legno' ? 200 : 100) : 0)), st.tremola ?? 0], i * 24); });
  rooms.set([0, -50, 0, 0, 0, 0, 0, 0, 0, -50, 0, 0, 0, 0, 0, 0, -40, -40, 100, 80, 0, 30, 0, 0], OUT * 24);
  put(bulbs); put(rooms); put(ground);
  const head = Buffer.from(JSON.stringify({ meshes, bulbs: bulbs.length, rooms: OUT + 1, ground: G, hues: HUES })), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), size = Buffer.alloc(4); size.writeUInt32LE(head.length + pad.length);
  const bytes = Buffer.concat([size, head, pad, ...parts]);
  if (log) { attics.forEach((s, i) => { if (s.solid.idx.length) console.log(`tetto ${i} solidi ${s.solid.idx.length / 3}  ritagli ${s.cut.idx.length / 3}`); }); stages.forEach((s, i) => console.log(`${(map.rooms[i]?.id ?? 'fuori').padEnd(5)} solidi ${String(s.solid.idx.length / 3).padStart(6)}  ritagli ${String(s.cut.idx.length / 3).padStart(5)}  lucine ${s.bulbs.length / 6}`)); gates.forEach((s, i) => console.log(`varco ${i} ${s.solid.idx.length / 3} + ${s.cut.idx.length / 3}`)); console.log(`totale ${(bytes.length / 1e6).toFixed(1)} MB, compresso ${(gzipSync(bytes, { level: 6 }).length / 1e6).toFixed(1)} MB`); }
  if (log) console.log(`dettagli minuti ${fine}, medi ${medium} triangoli`);
  return { bytes, report, windows };
}

if (import.meta.main) { // da solo: scrive il file e stampa quanto pesa ogni stanza
  const { bytes, report } = buildRooms(buildMap(JSON.parse(readFileSync('config/mappa.json', 'utf8'))), true);
  writeFileSync('dist/stanze.bin', bytes);
  for (const r of report) console.log('ATTENZIONE', r);
}
