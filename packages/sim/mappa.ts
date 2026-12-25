// Da config/mappa.json a tutto ciò che serve: collisioni, varchi, ingressi, punti d'uso e pezzi da disegnare.
// Server e client usano questo stesso risultato, quindi non possono avere due mappe diverse.

import { energia } from './energia.ts';

/** Un arredo in metri veri: x e z sono il centro, l lungo x, p lungo z, h altezza. `gira`: davanti e dietro scambiati. */
interface Pezzo { stanza: string; che: string; x: number; z: number; l: number; p: number; h: number; gira?: boolean }
/** Pareti piene fino al tetto al posto delle vetrate: tavole di legno oppure intonaco. */
export type Pareti = 'legno' | 'muratura';
export interface MapJson {
  scala: number;
  /** Altezza di ogni piano. */
  altezza: number;
  /** Capannone: ogni navata corre lungo x tra due valori di `navate` (z, prima della scala); dalla gronda, in metri veri, la falda sale di `pendenza` per metro. */
  tetto: { gronda: number; pendenza: number; navate: number[] };
  /** In ordine: la prima è aperta da subito, l'ultima è il piano di sopra e si paga a rate. */
  zone: { id: string; nome: string; costo?: number }[];
  stanze: { id: string; nome: string; zona: string; r: number[]; piano?: number; vuoto?: string; pareti?: Pareti }[];
  /** `alto`: un varco che non prende tutta la parete ma è alto come se la prendesse. */
  passaggi: { tra: string[]; alto?: boolean; c?: number; l?: number; varco?: boolean; sblocca?: string; ondata?: number; tapparella?: boolean; ringhiera?: boolean; salto?: number }[];
  /** `murata`: finestra chiusa per sempre. Si vede dov'era, ma non passa più nessuno e il core non la conosce. */
  ingressi: { murata?: boolean; stanza: string; lato?: string; c?: number; l?: number; porta?: boolean; portone?: boolean; lucernario?: number[] }[];
  scale: { vano: number[]; rampe: { r: number[]; y: number[] }[] };
  salti: { da: number[]; a: number[] }[];
  arredi: { scrivanie: number[][]; armadi: number[][]; albero: number[]; sopra: { scrivanie: number[][]; armadi: number[][] }; altri: Pezzo[]; coperture: Pezzo[] };
  rastrelliere: { arma: string; stanza: string; lato: string; c: number; soloDm?: boolean }[];
  punti: { tipo: string; che?: string; stanza: string; lato: string; c: number }[];
  pacchi: { stanza: string; lato: string; c: number }[];
  partenze: number[][];
}

/** Bit dei volumi. Un volume che non ferma i colpi è un ingresso: blocca solo i giocatori. */
export const BOX = { MOVE: 1, BULLET: 2, PLAYER_ONLY: 4 } as const;
/** I volumi del pacco hanno questo numero più il posto; quelli dei varchi, il numero del varco più uno. */
export const GIFT_TAG = 100;
export const FLOOR_H = 4;
export const RAIL_H = 1.05;
/** Altezza delle vetrate, dal pavimento: sopra sono aperte e si vede il tetto. */
export const GLASS_H = 3;
const WALL = 0.14;
/** Interasse dei travetti: li disegna scripts/stanze.ts, i listelli in mezzo il programma di luce in packages/client/stanze.ts. */
export const RAFTER = 0.62;
/** Lato dei montanti d'alluminio, dei pilastri e delle colonne che reggono la gronda in mezzo al capannone. */
export const POST = 0.14, PILLAR = 0.32, COLUMN = 0.42;
const DOOR_W = 1.1;
export const DOOR_H = 2.35;
export const SILL_H = 0.95;
/** Mappa del suolo, quadrata: punti di lato, punti per metro, metri tra il suo bordo e lo zero della piantina. Il primo piano sta nella metà bassa. */
export const GROUND = { side: 1024, px: 13, off: 5 } as const;

/** Tipi di punto, nell'ordine di `kind` in site.rs. */
export const POINT = { generale: 1, quadro: 2, timbratrice: 3, trappola: 4, granate: 6, inverter: 7, snocutrice: 8 } as const;
export const BADGES = ['sicurezza', 'straordinari', 'salute'] as const;
export const TRAPS = ['luminarie', 'albero', 'tapparella'] as const;

/** `muro`: perimetro intonacato. `parete`: piena, attorno a una stanza chiusa. `pilastro` e `montante`: agli incroci delle pareti. */
export type Kind = 'vetro' | 'muro' | 'parete' | 'pilastro' | 'montante' | 'telaio' | 'scrivania' | 'armadio' | 'copertura' | 'porta' | 'sbarra' | 'tronco' | 'crepa' | 'ringhiera' | 'ostacolo' | 'pacco' | 'snocutrice' | 'murata';
export interface Box { x1: number; z1: number; x2: number; z2: number; y1: number; y2: number; flags: number; kind: Kind; rooms: number[]; tag: number;
  /** Quale arredo è, per chi lo disegna. */
  che?: string; gira?: boolean }
/** `over`: vuoto a doppia altezza sopra la stanza con quell'indice. `tall`: niente solaio sopra, si vede il tetto. `pareti`: è chiusa fino in cima, da fuori non si vede dentro. */
export interface Room { id: string; nome: string; zone: number; floor: number; x1: number; z1: number; x2: number; z2: number; y: number; h: number; over: number; tall: boolean; pareti?: Pareti }
/** Tetto a capanna: `z` sono le gronde, dalla prima all'ultima. */
export interface Roof { eave: number; slope: number; z: number[] }
/** Quota del tetto a una certa z. */
export function roofY(r: Roof, z: number): number {
  let i = r.z.length - 2;
  while (i > 0 && z < r.z[i]!) i--;
  return r.eave + r.slope * Math.max(0, Math.min(z - r.z[i]!, r.z[i + 1]! - z));
}
/** Varco tra due stanze: ciò attraverso cui si può vedere. `gate`: solo se è aperto. `up`: collega due piani. */
export interface Portal { a: number; b: number; x1: number; z1: number; x2: number; z2: number; gate: number; up: boolean }
export interface Opening { room: number; x: number; z: number; nx: number; nz: number; half: number; porta: boolean; portone: boolean; sky: boolean; zone: number }
export interface Gate { x1: number; z1: number; x2: number; z2: number; floor: number; za: number; zb: number; wave: number; buy: number; shutter: boolean; rooms: [number, number]; x: number; z: number;
  /** Il pannello che cede è di assi inchiodate: sta in una parete piena, non in una vetrata. */
  assi?: boolean }
/** Qualcosa appeso a una parete. `n` verso la stanza. */
export interface Spot { x: number; z: number; nx: number; nz: number; room: number; floor: number }
export interface Rack extends Spot { arma: string; dmOnly?: boolean }
export interface Point extends Spot { kind: number; arg: number }
/** `when`: con un varco, la targa si vede solo se è chiuso (false) o aperto (true). `brinatiOnly`: nascosta in Free for All / TDM. `dmOnly`: solo in Free for All / TDM. `buy`: qualcosa che si compra, nascosta nel Gioco delle armi. */
export interface Sign { text: string; x: number; y: number; z: number; nx: number; nz: number; size: number; gate?: number; when?: boolean; brinatiOnly?: boolean; dmOnly?: boolean; buy?: boolean }
export interface GameMap {
  rooms: Room[]; boxes: Box[]; portals: Portal[]; openings: Opening[]; gates: Gate[]; racks: Rack[]; points: Point[]; gifts: Spot[]; signs: Sign[];
  /** Solo scenografia: appesi alla parete, non si usano e il core non li conosce. */
  extinguishers: Spot[];
  zones: { id: string; nome: string; costo: number }[];
  spawns: [number, number][]; tree: [number, number];
  /** x1, z1, x2, z2, linea tra le due rampe, inizio del pianerottolo. */
  stairs: [number, number, number, number, number, number];
  hole: [number, number, number, number]; jump: [number, number, number, number];
  roof: Roof;
}

export function buildMap(j: MapJson): GameMap {
  const k = j.scala;
  if (j.altezza !== FLOOR_H) throw new Error(`mappa.json: il core prevede piani di ${FLOOR_H} m`);
  const zones = j.zone.map((z) => ({ id: z.id, nome: z.nome, costo: z.costo ?? 0 }));
  const zoneAt = (id: string) => { const i = zones.findIndex((z) => z.id === id); if (i < 0) throw new Error(`mappa.json: zona sconosciuta ${id}`); return i; };
  const at = (id: string) => { const i = j.stanze.findIndex((r) => r.id === id); if (i < 0) throw new Error(`mappa.json: stanza sconosciuta ${id}`); return i; };
  const rooms: Room[] = j.stanze.map((s) => ({
    id: s.id, nome: s.nome, zone: zoneAt(s.zona), floor: s.piano ?? 0, y: (s.piano ?? 0) * FLOOR_H, h: FLOOR_H, over: s.vuoto ? at(s.vuoto) : -1, tall: false,
    x1: s.r[0]! * k, z1: s.r[1]! * k, x2: s.r[2]! * k, z2: s.r[3]! * k, ...(s.pareti ? { pareti: s.pareti } : {}),
  }));
  for (const s of j.stanze) if (s.pareti && s.pareti !== 'legno' && s.pareti !== 'muratura') throw new Error(`mappa.json: pareti sconosciute in ${s.id}: ${s.pareti}`);
  for (const r of rooms) r.tall = r.floor === 1 || !rooms.some((u) => u.floor === 1 && u.x1 < r.x2 - 0.05 && u.x2 > r.x1 + 0.05 && u.z1 < r.z2 - 0.05 && u.z2 > r.z1 + 0.05);
  const roof: Roof = { eave: j.tetto.gronda, slope: j.tetto.pendenza, z: j.tetto.navate.map((n) => n * k) };
  if (roof.eave < FLOOR_H + GLASS_H || roof.z.some((z, i) => i && z <= roof.z[i - 1]!) || rooms.some((r) => r.z1 < roof.z[0]! - 0.01 || r.z2 > roof.z.at(-1)! + 0.01)) throw new Error('mappa.json: il tetto non copre la sede');
  if (rooms.some((r, i) => r.over >= 0 && rooms.slice(i).some((q) => q.over < 0))) throw new Error('mappa.json: i vuoti vanno in fondo alle stanze');
  for (const [i, a] of rooms.entries()) for (const b of rooms.slice(i + 1)) if (a.floor === b.floor && Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 0.01 && Math.min(a.z2, b.z2) - Math.max(a.z1, b.z1) > 0.01) throw new Error(`mappa.json: ${a.id} e ${b.id} si sovrappongono`);
  const v0 = j.scale.vano.map((n) => n * k), hole = rooms.find((r) => r.over >= 0 && j.stanze[r.over]!.id === 'T12')!;
  const map: GameMap = {
    rooms, zones, boxes: [], portals: [], openings: [], gates: [], racks: [], points: [], gifts: [], signs: [], extinguishers: [],
    spawns: j.partenze.map(([x, z]) => [x! * k, z! * k]), tree: [j.arredi.albero[0]! * k, j.arredi.albero[1]! * k],
    stairs: [v0[0]!, v0[1]!, v0[2]!, v0[3]!, ((j.scale.rampe[0]!.r[1]! + j.scale.rampe[2]!.r[3]!) / 2) * k, j.scale.rampe[1]!.r[0]! * k],
    hole: [hole.x1, hole.z1, hole.x2, hole.z2],
    jump: [...j.salti[0]!.da, ...j.salti[0]!.a].map((n) => n * k) as [number, number, number, number], roof,
  };
  const SOLID = BOX.MOVE | BOX.BULLET;
  const box = (x1: number, z1: number, x2: number, z2: number, y1: number, y2: number, flags: number, kind: Kind, rs: number[], tag = 0) => {
    if (x2 - x1 > 0.02 && z2 - z1 > 0.02) map.boxes.push({ x1, z1, x2, z2, y1, y2, flags, kind, rooms: rs, tag });
  };
  // Un muro sta su una linea: `v` = verticale nella piantina (x costante). `s` corre lungo il muro.
  const put = (v: boolean, c: number, s1: number, s2: number, y1: number, y2: number, flags: number, kind: Kind, rs: number[], t = WALL, tag = 0) => {
    const [a, b] = [c - t / 2, c + t / 2];
    if (v) box(a, s1, b, s2, y1, y2, flags, kind, rs, tag); else box(s1, a, s2, b, y1, y2, flags, kind, rs, tag);
  };
  const addGate = (g: Omit<Gate, 'x' | 'z'>) => map.gates.push({ ...g, x: (g.x1 + g.x2) / 2, z: (g.z1 + g.z2) / 2 }) - 1;

  const passages = j.passaggi.map((p) => ({ ...p, a: at(p.tra[0]!), b: at(p.tra[1]!), used: false }));
  const ways = j.ingressi.filter((w) => !w.lucernario).map((w) => ({ ...w, c: w.c!, l: w.l!, r: at(w.stanza), used: false }));

  /** Al primo piano, di là dalla parete può esserci un ufficio del piano terra aperto fino al tetto. */
  const hallAt = (x: number, z: number) => rooms.findIndex((r) => r.floor === 0 && r.tall && x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2);
  /** Il punto più alto del tetto sopra un tratto di muro. */
  const roofOver = (v: boolean, c: number, a: number, b: number) => (v ? Math.max(roofY(roof, a), roofY(roof, b), ...roof.z.slice(1).map((z, i) => (z + roof.z[i]!) / 2).filter((z) => z > a && z < b).map((z) => roofY(roof, z))) : roofY(roof, c));
  /** Dove finisce un tratto di parete c'è un sostegno, uno solo per incrocio. */
  const ends = new Map<string, { x: number; z: number; floor: number; rooms: Set<number>; outer: boolean; low: boolean; solid: boolean; top: number }>();

  for (const floor of [0, 1]) for (const v of [true, false]) {
    const here = rooms.filter((r) => r.floor === floor);
    const lo = (r: Room) => (v ? r.x1 : r.z1), hi = (r: Room) => (v ? r.x2 : r.z2);
    const s1 = (r: Room) => (v ? r.z1 : r.x1), s2 = (r: Room) => (v ? r.z2 : r.x2);
    for (const c of [...new Set(here.flatMap((r) => [lo(r), hi(r)]).map((n) => n.toFixed(3)))].map(Number)) {
      const on = (n: number) => Math.abs(n - c) < 0.002;
      const touching = here.filter((r) => on(lo(r)) || on(hi(r)));
      const beside = floor ? rooms.filter((r) => r.floor === 0 && r.tall && (on(lo(r)) || on(hi(r)))) : [];
      const cuts = [...new Set([...touching, ...beside].flatMap((r) => [s1(r), s2(r)]).map((n) => n.toFixed(3)))].map(Number).sort((a, b) => a - b);
      let run: { from: number; to: number; before: number; after: number; hall: number } | null = null;
      const flush = () => { if (run) wall(v, c, run.from, run.to, run.before, run.after, run.hall); run = null; };
      for (let i = 0; i + 1 < cuts.length; i++) {
        const mid = (cuts[i]! + cuts[i + 1]!) / 2;
        const covers = (r: Room) => r.floor === floor && s1(r) < mid && s2(r) > mid;
        const before = rooms.findIndex((r) => covers(r) && on(hi(r)));
        const after = rooms.findIndex((r) => covers(r) && on(lo(r)));
        const side = before < 0 ? c - 0.1 : c + 0.1, hall = floor === 0 || (before < 0) === (after < 0) ? -1 : v ? hallAt(side, mid) : hallAt(mid, side);
        const r = run as { from: number; to: number; before: number; after: number; hall: number } | null;
        if (r && r.before === before && r.after === after && r.hall === hall) { r.to = cuts[i + 1]!; continue; }
        flush();
        if (before >= 0 || after >= 0) run = { from: cuts[i]!, to: cuts[i + 1]!, before, after, hall };
      }
      flush();
    }
  }

  function wall(v: boolean, c: number, from: number, to: number, before: number, after: number, hall: number): void {
    const rs = [before, after].filter((i) => i >= 0), y = rooms[rs[0]!]!.y, floor = rooms[rs[0]!]!.floor, open = rs.every((i) => rooms[i]!.tall);
    // Fuori c'è il muro, fino al tetto o al solaio. Tra due ambienti la vetrata è aperta in alto, salvo sotto un solaio e tra l'atrio e gli uffici accanto: lì sale fino al tetto, o dal ballatoio si sparerebbe negli uffici.
    // Attorno a una stanza chiusa la parete è piena e sale anche lei fino al tetto.
    const outer = rs.length === 1 && hall < 0, solid = !outer && [...rs, hall].some((i) => i >= 0 && rooms[i]!.pareti), shut = solid || (hall >= 0 && rooms[rs[0]!]!.over >= 0), kind: Kind = outer ? 'muro' : solid ? 'parete' : 'vetro';
    const h = outer || shut ? (open ? roofOver(v, c, from, to) : y + FLOOR_H) : y + (open ? GLASS_H : FLOOR_H);
    const line = (a: number, b: number) => (v ? { x1: c, z1: a, x2: c, z2: b } : { x1: a, z1: c, x2: b, z2: c });
    const holes: { a: number; b: number; make(a: number, b: number): void }[] = [];

    for (const p of passages) {
      if (!((p.a === before && p.b === after) || (p.a === after && p.b === before))) continue;
      if (p.ringhiera) {
        // Affaccio sul vuoto: si vede e si spara di sotto. Il salto è un tratto senza ringhiera.
        p.used = true;
        const [g1, g2] = p.salto ? [p.salto * k - (p.l! * k) / 2, p.salto * k + (p.l! * k) / 2] : [to, to];
        put(v, c, from, g1, y, y + RAIL_H, BOX.MOVE, 'ringhiera', rs, 0.08);
        put(v, c, g2, to, y, y + RAIL_H, BOX.MOVE, 'ringhiera', rs, 0.08);
        map.portals.push({ a: before, b: after, ...line(from, to), gate: -1, up: false });
        return;
      }
      const full = p.c === undefined, top = p.varco && (full || p.alto) ? 3 : DOOR_H;
      const mid = full ? (from + to) / 2 : p.c! * k;
      const half = full ? (to - from) / 2 - 0.05 : ((p.l ?? DOOR_W) * k) / 2;
      if (mid < from || mid > to) continue;
      p.used = true;
      holes.push({ a: Math.max(from, mid - half), b: Math.min(to, mid + half), make: (a, b) => {
        if (h - y - top > 0.05) put(v, c, a, b, y + top, h, BOX.BULLET, kind, rs);
        else if (roofOver(v, c, a, b) - h > 0.6) put(v, c, a, b, h, h + 0.5, BOX.BULLET, 'vetro', rs); // la fascia che porta la targa
        const za = rooms[p.a]!.zone, zb = rooms[p.b]!.zone, buy = p.sblocca ? zoneAt(p.sblocca) + 1 : 0;
        const gate = za !== zb || p.ondata || p.tapparella
          ? addGate({ ...line(a, b), floor, za, zb, wave: p.ondata ?? 0, buy, shutter: !!p.tapparella, rooms: [before, after], ...(p.ondata && solid ? { assi: true } : {}) }) : -1;
        map.portals.push({ a: before, b: after, ...line(a, b), gate, up: false });
        if (gate >= 0) {
          const [kind, t] = p.ondata ? ['crepa', WALL] as const : buy ? ['sbarra', 0.4] as const : ['porta', 0.08] as const;
          put(v, c, a, b, y, y + top, SOLID, kind, rs, t, gate + 1);
        }
        for (const [me, other, side] of [[before, after, -1], [after, before, 1]] as const) {
          const beam = h - y - top <= 0.05 && roofOver(v, c, a, b) - h <= 0.6; // sotto la gronda la targa sta sulla trave
          const name = rooms[other]!.nome, high = beam ? h - 0.24 : y + (top > DOOR_H ? 3.25 : DOOR_H + 0.3);
          if (name) sign(v, c + side * (beam ? 0.17 : WALL / 2 + 0.01), (a + b) / 2, high, side, name, 0.3, buy ? gate : undefined, true);
          if (!buy) continue;
          const z = zones[buy - 1]!;
          if (rooms[me]!.zone !== buy - 1) sign(v, c + side * 0.22, (a + b) / 2, y + 1.9, side, `${z.nome}: ${energia(z.costo)}`, 0.3, gate, false);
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
        put(v, c, a, b, y + DOOR_H, h, SOLID & ~BOX.MOVE, 'muro', rs);
        if (w.murata) { put(v, c, a, b, y, y + DOOR_H, SOLID, 'murata', rs, 0.22); return; }
        if (!w.porta) put(v, c, a, b, y, y + SILL_H, SOLID, 'telaio', rs, 0.22);
        // Nessuno esce: il varco è chiuso ai giocatori anche senza pannelli.
        put(v, c, a, b, y + (w.porta ? 0 : SILL_H), y + DOOR_H, BOX.MOVE | BOX.PLAYER_ONLY, 'telaio', []);
        const n = after < 0 ? -1 : 1; // verso l'interno
        map.openings.push({ room: outside, x: v ? c : mid, z: v ? mid : c, nx: v ? n : 0, nz: v ? 0 : n, half, porta: !!w.porta, portone: !!w.portone, sky: false, zone: rooms[outside]!.zone });
      } });
    }

    holes.sort((p, q) => p.a - q.a);
    let s = from;
    for (const hole of holes) {
      put(v, c, s, hole.a, y, h, SOLID, kind, rs);
      hole.make(hole.a, hole.b);
      s = hole.b;
    }
    put(v, c, s, to, y, h, SOLID, kind, rs);
    for (const e of [from, to]) {
      const [x, z] = v ? [c, e] : [e, c], key = `${floor} ${x.toFixed(2)} ${z.toFixed(2)}`, p = ends.get(key) ?? { x, z, floor, rooms: new Set<number>(), outer: false, low: false, solid: true, top: 0 };
      rs.forEach((i) => p.rooms.add(i)); p.outer ||= outer; p.low ||= !open; p.solid &&= solid; p.top = Math.max(p.top, h); ends.set(key, p);
    }
  }
  // Pilastri lungo il perimetro, colonne dove due falde si incontrano o c'è un solaio da reggere; gli altri angoli sono montanti d'alluminio, che tra pareti piene non servono.
  for (const p of ends.values()) {
    const valley = roof.z.slice(1, -1).some((z) => Math.abs(z - p.z) < 0.01), y = p.floor * FLOOR_H, slab = p.floor === 0 && p.low, strong = p.outer || valley || slab; if (p.solid && !strong) continue;
    const half = (valley && !p.outer ? COLUMN : strong ? PILLAR : POST) / 2;
    box(p.x - half, p.z - half, p.x + half, p.z + half, y, slab ? y + FLOOR_H : strong ? roofY(roof, p.z) : p.top, SOLID, strong ? 'pilastro' : 'montante', [...p.rooms]);
  }

  function sign(v: boolean, c: number, s: number, y: number, side: number, text: string, size: number, gate?: number, when?: boolean): void {
    map.signs.push({ text, x: v ? c : s, z: v ? s : c, y, nx: v ? side : 0, nz: v ? 0 : side, size, ...(gate === undefined ? {} : { gate, when }) });
  }

  for (const p of passages) if (!p.used) throw new Error(`mappa.json: passaggio fuori posto ${p.tra.join('-')}`);
  for (const w of ways) if (!w.used) throw new Error(`mappa.json: ingresso fuori posto ${w.stanza} ${w.lato} ${w.c}`);

  // ---- Scala, solai, vuoti ----
  const [sx1, sz1, sx2, sz2, mid, top] = map.stairs, below = at('T19'), above = at('P1'), up = zones.length - 1;
  const half = ((j.scale.rampe[0]!.r[1]! - j.scale.rampe[2]!.r[3]!) / 2) * k;
  box(sx1, mid - half, top, mid + half, 0, FLOOR_H + RAIL_H, SOLID, 'telaio', [below, above]);
  box(sx1 - 0.07, sz1, sx1 + 0.07, mid + half, 0, FLOOR_H - 0.1, SOLID, 'telaio', [below]); // sottoscala chiuso
  box(sx1 - 0.04, mid - half, sx1 + 0.04, sz2, FLOOR_H, FLOOR_H + RAIL_H, BOX.MOVE, 'ringhiera', [above]);
  const block = addGate({ x1: sx1, z1: mid + half, x2: sx1 + 0.9, z2: sz2, floor: 0, za: rooms[below]!.zone, zb: up, wave: 0, buy: up + 1, shutter: false, rooms: [below, above] });
  box(sx1, mid + half, sx1 + 0.9, sz2, 0, 2.6, SOLID, 'ostacolo', [below], block + 1);
  map.portals.push({ a: below, b: above, x1: sx1, z1: sz1, x2: sx2, z2: sz2, gate: -1, up: true });
  rooms.forEach((r, i) => {
    if (r.over >= 0) map.portals.push({ a: r.over, b: i, x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, gate: -1, up: true });
    else if (r.floor === 1) box(r.x1, r.z1, i === above ? sx1 : r.x2, r.z2, FLOOR_H - 0.15, FLOOR_H, BOX.BULLET, 'telaio', []);
  });
  for (const w of j.ingressi) if (w.lucernario) {
    const [x, z] = w.lucernario as [number, number], room = at(w.stanza);
    map.openings.push({ room, x: x * k, z: z * k, nx: 0, nz: 0, half: 0.7, porta: false, portone: false, sky: true, zone: rooms[room]!.zone });
  }

  // ---- Arredi: il centro segue la scala, la misura no. Così resta spazio per muoversi in due. ----
  const inRoom = (x: number, z: number, floor: number) => rooms.findIndex((r) => r.floor === floor && x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2);
  const furniture = (list: number[][], h: number, kind: Kind, floor: number) => {
    for (const [x1, z1, x2, z2] of list as [number, number, number, number][]) {
      const cx = ((x1 + x2) / 2) * k, cz = ((z1 + z2) / 2) * k, room = inRoom(cx, cz, floor), y = floor * FLOOR_H;
      if (room < 0) throw new Error(`mappa.json: arredo fuori dalle stanze ${[x1, z1, x2, z2]}`);
      box(cx - (x2 - x1) / 2, cz - (z2 - z1) / 2, cx + (x2 - x1) / 2, cz + (z2 - z1) / 2, y, y + h, SOLID, kind, [room]);
    }
  };
  furniture(j.arredi.scrivanie, 0.76, 'scrivania', 0);
  furniture(j.arredi.armadi, 2.1, 'armadio', 0);
  furniture(j.arredi.sopra.scrivanie, 0.76, 'scrivania', 1);
  furniture(j.arredi.sopra.armadi, 2.1, 'armadio', 1);
  for (const [kind, list] of [['armadio', j.arredi.altri], ['copertura', j.arredi.coperture]] as const) for (const q of list) {
    const i = at(q.stanza), r = rooms[i]!;
    if (q.x - q.l / 2 < r.x1 || q.x + q.l / 2 > r.x2 || q.z - q.p / 2 < r.z1 || q.z + q.p / 2 > r.z2) throw new Error(`mappa.json: ${q.che} esce da ${q.stanza}`);
    box(q.x - q.l / 2, q.z - q.p / 2, q.x + q.l / 2, q.z + q.p / 2, r.y, r.y + q.h, SOLID, kind, [i]);
    Object.assign(map.boxes.at(-1)!, { che: q.che, ...(q.gira ? { gira: true } : {}) });
  }
  const [tx, tz] = map.tree;
  box(tx - 0.6, tz - 0.6, tx + 0.6, tz + 0.6, 0, 1.1, SOLID, 'tronco', [inRoom(tx, tz, 0)]);

  // ---- Cose appese alle pareti ----
  const spot = (r: { stanza: string; lato: string; c: number }): Spot => {
    const i = at(r.stanza), q = rooms[i]!, off = WALL / 2 + 0.02, c = r.c * k;
    const [x, z, nx, nz] = r.lato === 'O' ? [q.x1 + off, c, 1, 0] : r.lato === 'E' ? [q.x2 - off, c, -1, 0] : r.lato === 'N' ? [c, q.z1 + off, 0, 1] : [c, q.z2 - off, 0, -1];
    return { x: x!, z: z!, nx: nx!, nz: nz!, room: i, floor: q.floor };
  };
  for (const r of j.rastrelliere) map.racks.push({ ...spot(r), arma: r.arma, ...(r.soloDm ? { dmOnly: true } : {}) });
  for (const q of j.punti) {
    if (q.tipo === 'estintore') { map.extinguishers.push(spot(q)); continue; }
    const kind = POINT[q.tipo as keyof typeof POINT];
    const arg = q.tipo === 'quadro' ? zoneAt(q.che!) : q.tipo === 'timbratrice' ? BADGES.indexOf(q.che as 'sicurezza') + 1 : q.tipo === 'trappola' ? TRAPS.indexOf(q.che as 'albero') : 0;
    if (!kind || arg < 0 || (q.tipo === 'timbratrice' && arg === 0)) throw new Error(`mappa.json: punto sconosciuto ${q.tipo} ${q.che}`);
    map.points.push({ ...spot(q), kind, arg });
  }
  j.pacchi.forEach((g, n) => {
    const s = spot(g), y = s.floor * FLOOR_H, cx = s.x + s.nx * 0.33, cz = s.z + s.nz * 0.33, [w, d] = s.nx ? [0.31, 0.55] : [0.55, 0.31];
    map.gifts.push(s);
    box(cx - w!, cz - d!, cx + w!, cz + d!, y, y + 0.7, SOLID, 'pacco', [s.room], GIFT_TAG + n);
  });

  // Prima i volumi che fermano chi cammina: il core scorre solo quelli.
  map.boxes.sort((a, b) => (b.flags & BOX.MOVE) - (a.flags & BOX.MOVE));
  return map;
}
