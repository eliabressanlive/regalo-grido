// Da config/mappa.json a tutto ciò che serve: collisioni, ingressi, rastrelliere e pezzi da disegnare.
// Server e client usano questo stesso risultato, quindi non possono avere due mappe diverse.

export interface MapJson {
  scala: number;
  altezza: number;
  stanze: { id: string; nome: string; zona: string; r: number[]; altezza?: number }[];
  passaggi: { tra: string[]; c?: number; l?: number; varco?: boolean; costo?: number }[];
  ingressi: { stanza: string; lato: string; c: number; l: number; porta?: boolean }[];
  arredi: { scrivanie: number[][]; armadi: number[][]; albero: number[] };
  rastrelliere: { arma: string; stanza: string; lato: string; c: number }[];
  partenze: number[][];
}

/** Bit dei volumi. Un volume che non ferma i colpi è un ingresso: blocca solo i giocatori. */
export const BOX = { MOVE: 1, BULLET: 2, PLAYER_ONLY: 4 } as const;
const WALL = 0.14;
const DOOR_W = 1.1;
export const DOOR_H = 2.35;
export const SILL_H = 0.95;

export type Kind = 'vetro' | 'telaio' | 'scrivania' | 'armadio' | 'porta' | 'sbarra' | 'tronco';
export interface Box { x1: number; z1: number; x2: number; z2: number; y1: number; y2: number; flags: number; kind: Kind; rooms: number[] }
export interface Room { id: string; nome: string; zona: string; x1: number; z1: number; x2: number; z2: number; h: number }
/** Varco aperto tra due stanze: ciò attraverso cui si può vedere. */
export interface Portal { a: number; b: number; x1: number; z1: number; x2: number; z2: number }
export interface Opening { room: number; x: number; z: number; nx: number; nz: number; half: number; porta: boolean; active: boolean }
export interface Rack { x: number; z: number; nx: number; nz: number; arma: string; room: number }
export interface Sign { text: string; x: number; y: number; z: number; nx: number; nz: number; size: number }
export interface GameMap {
  rooms: Room[]; boxes: Box[]; portals: Portal[]; openings: Opening[]; racks: Rack[]; signs: Sign[];
  spawns: [number, number][]; tree: [number, number];
}

/** `visita`: tutte le porte aperte, per girare l'ufficio senza nemici. */
export function buildMap(j: MapJson, visita = false): GameMap {
  const k = j.scala;
  const rooms: Room[] = j.stanze.map((s) => ({
    id: s.id, nome: s.nome, zona: s.zona, h: s.altezza ?? j.altezza,
    x1: s.r[0]! * k, z1: s.r[1]! * k, x2: s.r[2]! * k, z2: s.r[3]! * k,
  }));
  const at = (id: string) => {
    const i = rooms.findIndex((r) => r.id === id);
    if (i < 0) throw new Error(`mappa.json: stanza sconosciuta ${id}`);
    return i;
  };
  const open = (zona: string) => visita || zona === 'partenza';
  const map: GameMap = {
    rooms, boxes: [], portals: [], openings: [], racks: [], signs: [],
    spawns: j.partenze.map(([x, z]) => [x! * k, z! * k]), tree: [j.arredi.albero[0]! * k, j.arredi.albero[1]! * k],
  };
  const SOLID = BOX.MOVE | BOX.BULLET;

  // Un muro sta su una linea: `v` = verticale nella piantina (x costante). `s` corre lungo il muro.
  const put = (v: boolean, c: number, s1: number, s2: number, y1: number, y2: number, flags: number, kind: Kind, rs: number[], t = WALL) => {
    if (s2 - s1 < 0.02) return;
    const [a, b] = [c - t / 2, c + t / 2];
    map.boxes.push(v
      ? { x1: a, z1: s1, x2: b, z2: s2, y1, y2, flags, kind, rooms: rs }
      : { x1: s1, z1: a, x2: s2, z2: b, y1, y2, flags, kind, rooms: rs });
  };

  const passages = j.passaggi.map((p) => ({ ...p, a: at(p.tra[0]!), b: at(p.tra[1]!), used: false }));
  const ways = j.ingressi.map((w) => ({ ...w, r: at(w.stanza), used: false }));

  for (const v of [true, false]) {
    const lo = (r: Room) => (v ? r.x1 : r.z1), hi = (r: Room) => (v ? r.x2 : r.z2);
    const s1 = (r: Room) => (v ? r.z1 : r.x1), s2 = (r: Room) => (v ? r.z2 : r.x2);
    const lines = [...new Set(rooms.flatMap((r) => [lo(r), hi(r)]).map((n) => n.toFixed(3)))].map(Number);
    for (const c of lines) {
      const on = (n: number) => Math.abs(n - c) < 0.002;
      const touching = rooms.filter((r) => on(lo(r)) || on(hi(r)));
      const cuts = [...new Set(touching.flatMap((r) => [s1(r), s2(r)]).map((n) => n.toFixed(3)))].map(Number).sort((a, b) => a - b);
      let run: { from: number; to: number; before: number; after: number } | null = null;
      const flush = () => { if (run) wall(v, c, run.from, run.to, run.before, run.after); run = null; };
      for (let i = 0; i + 1 < cuts.length; i++) {
        const mid = (cuts[i]! + cuts[i + 1]!) / 2;
        const covers = (r: Room) => s1(r) < mid && s2(r) > mid;
        const before = rooms.findIndex((r) => on(hi(r)) && covers(r));
        const after = rooms.findIndex((r) => on(lo(r)) && covers(r));
        const r = run as { from: number; to: number; before: number; after: number } | null;
        if (r && r.before === before && r.after === after) { r.to = cuts[i + 1]!; continue; }
        flush();
        if (before >= 0 || after >= 0) run = { from: cuts[i]!, to: cuts[i + 1]!, before, after };
      }
      flush();
    }
  }

  function wall(v: boolean, c: number, from: number, to: number, before: number, after: number): void {
    const rs = [before, after].filter((i) => i >= 0);
    const h = Math.max(...rs.map((i) => rooms[i]!.h));
    const holes: { a: number; b: number; make(a: number, b: number): void }[] = [];

    for (const p of passages) {
      if (!((p.a === before && p.b === after) || (p.a === after && p.b === before))) continue;
      const full = p.c === undefined;
      const mid = full ? (from + to) / 2 : p.c! * k;
      const half = full ? (to - from) / 2 - 0.05 : ((p.l ?? DOOR_W) * k) / 2;
      if (mid < from || mid > to) continue;
      p.used = true;
      const isOpen = open(rooms[p.a]!.zona) && open(rooms[p.b]!.zona);
      holes.push({ a: Math.max(from, mid - half), b: Math.min(to, mid + half), make: (a, b) => {
        put(v, c, a, b, p.varco && full ? 3 : DOOR_H, h, BOX.BULLET, 'vetro', rs);
        if (isOpen) map.portals.push(v ? { a: before, b: after, x1: c, z1: a, x2: c, z2: b } : { a: before, b: after, x1: a, z1: c, x2: b, z2: c });
        else put(v, c, a, b, 0, p.varco && full ? 3 : DOOR_H, SOLID, p.costo ? 'sbarra' : 'porta', rs, p.costo ? 0.4 : 0.08);
        for (const [me, other, side] of [[before, after, -1], [after, before, 1]] as const) {
          const text = p.costo && !visita ? `Chiuso: ${rooms[other]!.nome}` : rooms[other]!.nome;
          if (text && rooms[me]!) sign(v, c + side * (p.costo && !isOpen ? 0.22 : WALL / 2 + 0.01), (a + b) / 2, p.varco && full ? (isOpen ? 3.3 : 1.9) : DOOR_H + 0.3, side, text, 0.3);
        }
      } });
    }
    for (const w of ways) {
      const outside = before < 0 ? after : after < 0 ? before : -1;
      if (w.r !== outside) continue;
      const side = v ? (after < 0 ? 'E' : 'O') : (after < 0 ? 'S' : 'N');
      const mid = w.c * k, half = (w.l * k) / 2;
      if (w.lato !== side || mid < from || mid > to) continue;
      w.used = true;
      holes.push({ a: mid - half, b: mid + half, make: (a, b) => {
        put(v, c, a, b, DOOR_H, h, SOLID & ~BOX.MOVE, 'vetro', rs);
        if (!w.porta) put(v, c, a, b, 0, SILL_H, SOLID, 'telaio', rs, 0.22);
        // Nessuno esce: il varco è chiuso ai giocatori anche senza pannelli.
        put(v, c, a, b, w.porta ? 0 : SILL_H, DOOR_H, BOX.MOVE | BOX.PLAYER_ONLY, 'telaio', []);
        const n = after < 0 ? -1 : 1; // verso l'interno
        map.openings.push({ room: outside, x: v ? c : mid, z: v ? mid : c, nx: v ? n : 0, nz: v ? 0 : n, half, porta: !!w.porta, active: rooms[outside]!.zona === 'partenza' });
      } });
    }

    holes.sort((p, q) => p.a - q.a);
    let s = from;
    for (const hole of holes) {
      put(v, c, s, hole.a, 0, h, SOLID, 'vetro', rs);
      hole.make(hole.a, hole.b);
      s = hole.b;
    }
    put(v, c, s, to, 0, h, SOLID, 'vetro', rs);
    // Pilastri di cemento agli estremi, come nella piantina.
    for (const e of [from, to]) put(v, c, e - 0.16, e + 0.16, 0, h, SOLID, 'telaio', rs, 0.32);
  }

  function sign(v: boolean, c: number, s: number, y: number, side: number, text: string, size: number): void {
    map.signs.push({ text, x: v ? c : s, z: v ? s : c, y, nx: v ? side : 0, nz: v ? 0 : side, size });
  }

  for (const p of passages) if (!p.used) throw new Error(`mappa.json: passaggio fuori posto ${p.tra.join('-')}`);
  for (const w of ways) if (!w.used) throw new Error(`mappa.json: ingresso fuori posto ${w.stanza} ${w.lato} ${w.c}`);

  // Arredi: il centro segue la scala, la misura no. Così resta spazio per muoversi in due.
  const inRoom = (x: number, z: number) => rooms.findIndex((r) => x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2);
  const furniture = (list: number[][], h: number, kind: Kind, grow: number) => {
    for (const [x1, z1, x2, z2] of list as [number, number, number, number][]) {
      const cx = ((x1 + x2) / 2) * k, cz = ((z1 + z2) / 2) * k;
      if (inRoom(cx, cz) < 0) throw new Error(`mappa.json: arredo fuori dalle stanze ${[x1, z1, x2, z2]}`);
      const w = ((x2 - x1) / 2) * grow, d = ((z2 - z1) / 2) * grow;
      map.boxes.push({ x1: cx - w, z1: cz - d, x2: cx + w, z2: cz + d, y1: 0, y2: h, flags: SOLID, kind, rooms: [inRoom(cx, cz)] });
    }
  };
  furniture(j.arredi.scrivanie, 0.76, 'scrivania', 1);
  furniture(j.arredi.armadi, 2.1, 'armadio', 1);
  const [tx, tz] = map.tree;
  map.boxes.push({ x1: tx - 0.75, z1: tz - 0.75, x2: tx + 0.75, z2: tz + 0.75, y1: 0, y2: 1.1, flags: SOLID, kind: 'tronco', rooms: [inRoom(tx, tz)] });

  for (const r of j.rastrelliere) {
    const i = at(r.stanza), room = rooms[i]!, off = WALL / 2 + 0.02;
    const [x, z, nx, nz] = r.lato === 'O' ? [room.x1 + off, r.c * k, 1, 0] : r.lato === 'E' ? [room.x2 - off, r.c * k, -1, 0]
      : r.lato === 'N' ? [r.c * k, room.z1 + off, 0, 1] : [r.c * k, room.z2 - off, 0, -1];
    map.racks.push({ x: x!, z: z!, nx: nx!, nz: nz!, arma: r.arma, room: i });
  }
  // Prima i volumi che fermano chi cammina: il core scorre solo quelli.
  map.boxes.sort((a, b) => (b.flags & BOX.MOVE) - (a.flags & BOX.MOVE));
  return map;
}
