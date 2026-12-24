// Le coperture riparano davvero? Spari veri nel core contro chi sta dietro a ogni barricata: accovacciato non si colpisce,
// in piedi dietro le basse sì (e può rispondere), dietro le alte no. Poi: ci si passa accanto, e quanto riparo danno alle zone aperte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, ROOT } from '../packages/server/config.ts';
import { BOX, FLOOR_H, type Box } from '../packages/sim/mappa.ts';
import { BTN, EYE, EYE_CROUCH, LIFE, M, MODE, P, PLAYER_WORDS, Sim } from '../packages/sim/sim.ts';

const cfg = loadConfig(), sim = await Sim.load(readFileSync(join(ROOT, 'dist', 'sim.wasm')), cfg), { map } = sim, R = cfg.gioco.giocatore.raggio!;
const covers = map.boxes.filter((b) => b.kind === 'copertura'), high = (b: Box) => b.y2 - b.y1, where = (b: Box) => `${b.che} in ${map.rooms[b.rooms[0]!]!.id}`;
assert.ok(covers.length >= 20, `solo ${covers.length} coperture`);

// 1. Misure: chi si accovaccia ha la testa a 1,27 m, chi sta in piedi ha gli occhi a 1,65 m. E accanto si passa in due, o non si passa affatto.
for (const b of covers) {
  const r = map.rooms[b.rooms[0]!]!, h = high(b), alongZ = b.z2 - b.z1 > b.x2 - b.x1;
  assert.ok((h >= 1.3 && h <= 1.45) || h >= 1.9, `${where(b)}: alta ${h.toFixed(2)} m, né bassa né alta`);
  const gaps = alongZ ? [b.z1 - r.z1, r.z2 - b.z2] : [b.x1 - r.x1, r.x2 - b.x2];
  for (const g of gaps) assert.ok(g < 0.12 || g > 4 * R - 0.1, `${where(b)}: un passaggio di ${g.toFixed(2)} m, troppo stretto`);
  assert.ok(gaps.reduce((a, g) => a + (g > 0.12 ? g : 0), 0) >= 2.2, `${where(b)}: chiude la stanza`);
}

// 2. Spari veri. L'abete in mira non ha dispersione: ogni colpo va dove si punta.
sim.match[M.authority] = 1; sim.x.set_mode(MODE.DEATHMATCH); sim.x.join(0); sim.x.join(1); sim.x.start_match(77);
const F = sim.players, U = sim.playersU, W = PLAYER_WORDS, turn = Math.PI * 2;
const put = (i: number, x: number, z: number, floor: number, crouch: number) => {
  const o = i * W;
  F[o + P.x] = x; F[o + P.z] = z; F[o + P.y] = floor * FLOOR_H; U[o + P.floor] = floor; U[o + P.alive] = LIFE.UP; F[o + P.hp] = 100; F[o + P.crouch] = crouch;
  for (const k of [P.vx, P.vz, P.vy, P.bloom, P.cooldown, P.reload, P.swap, P.safe, P.slideT]) F[o + k] = 0;
  U[o + P.air] = 0;
};
/** Il giocatore 0 spara a un punto; dice che cosa ha colpito: 0 niente, 1 muro, 2 corpo, 3 testa. */
const fire = (from: [number, number], to: [number, number], floor: number, y: number, side: number, shooter: number, target: number): number => {
  put(0, ...from, floor, shooter); put(1, ...to, floor, target);
  const dx = to[0] - from[0], dz = to[1] - from[1], d = Math.hypot(dx, dz), tx = dx - (dz / d) * side, tz = dz + (dx / d) * side;
  const yaw = Math.round(((Math.atan2(-tx, -tz) + turn) % turn) / turn * 65_536) & 0xffff, pitch = Math.round((Math.atan2(y - (shooter ? EYE_CROUCH : EYE), Math.hypot(tx, tz)) / turn) * 65_536);
  U.set([3, 0, 8], P.weapon); U[P.slot] = 0; U[P.prev] = BTN.AIM; F[P.aim] = 1;
  const view = sim.match[M.tick]! * 16;
  sim.command(1, target ? BTN.CROUCH : 0, 0, 0, view); sim.command(0, BTN.AIM | (shooter ? BTN.CROUCH : 0), yaw, pitch, view); for (let k = 0; k < 3; k++) sim.x.tick(); // chi spara vede il bersaglio dov'era un attimo fa
  put(0, ...from, floor, shooter); put(1, ...to, floor, target); U[P.prev] = BTN.AIM; F[P.aim] = 1;
  sim.command(0, BTN.AIM | BTN.FIRE | (shooter ? BTN.CROUCH : 0), yaw, pitch, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  sim.eventN[0] = 0;
  return sim.shotsU[3]!;
};
const free = (x: number, z: number, floor: number, room: number, but?: Box) => {
  const r = map.rooms[room]!; if (x < r.x1 + R || x > r.x2 - R || z < r.z1 + R || z > r.z2 - R) return false;
  return !map.boxes.some((b) => b !== but && b.flags & BOX.MOVE && b.y1 < floor * FLOOR_H + 1.5 && b.y2 > floor * FLOOR_H + 0.3 && x > b.x1 - R && x < b.x2 + R && z > b.z1 - R && z < b.z2 + R);
};
let shots = 0, seats = 0;
for (const b of covers) {
  const room = b.rooms[0]!, floor = map.rooms[room]!.floor, alongZ = b.z2 - b.z1 > b.x2 - b.x1, half = (alongZ ? b.x2 - b.x1 : b.z2 - b.z1) / 2, low = high(b) < 1.5, cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2;
  let sides = 0;
  for (const s of [-1, 1]) {
    const spot = (d: number): [number, number] => (alongZ ? [cx + s * d, cz] : [cx, cz + s * d]), hide = spot(-(half + R + 0.05));
    if (!free(...hide, floor, room)) continue;
    let tried = 0;
    for (const d of [2.5, 5, 9]) {
      const gun = spot(half + d); if (!free(...gun, floor, room)) continue;
      const open = fire(gun, hide, floor, 1.62, 0, 0, 0); shots++;
      if (low) { if (open !== 3) continue; } // qualcos'altro in mezzo: da qui non si prova
      else assert.ok(open < 2, `${where(b)}: chi sta in piedi dietro si colpisce da ${d} m`);
      if (low) { assert.equal(fire(hide, gun, floor, 1.62, 0, 0, 0), 3, `${where(b)}: da dietro, in piedi, non si riesce a rispondere a ${d} m`); shots++; }
      for (const crouched of [0, 1]) for (const y of [0.25, 0.6, 0.9, 1.06, 1.2]) for (const side of [-0.2, 0, 0.2]) {
        const hit = fire(gun, hide, floor, y, side, crouched, 1); shots++;
        assert.ok(hit < 2, `${where(b)}: chi è accovacciato si colpisce da ${d} m a ${y} m d'altezza`);
      }
      tried++;
    }
    if (tried) sides++;
  }
  assert.ok(sides, `${where(b)}: nessun lato provato`);
  seats += sides;
}
console.log(`  OK  ${covers.length} coperture (${covers.filter((b) => high(b) < 1.5).length} basse), ${seats} lati, ${shots} spari: accovacciati non si viene colpiti, dalle basse ci si alza e si risponde`);

// 3. Quanto riparo c'è: da punti a caso di una zona, quante volte un altro giocatore nella stessa zona vede chi si accovaccia (con e senza barricate).
const solid = map.boxes.filter((b) => b.flags & BOX.BULLET), bare = solid.filter((b) => b.kind !== 'copertura');
const blocked = (list: Box[], o: number[], t: number[]) => list.some((b) => {
  let near = 0, far = 1;
  for (const [k, lo, hi] of [[0, b.x1, b.x2], [1, b.y1, b.y2], [2, b.z1, b.z2]] as const) { const v = t[k]! - o[k]!; if (Math.abs(v) < 1e-9) { if (o[k]! < lo || o[k]! > hi) return false; continue; } const p = (lo - o[k]!) / v, q = (hi - o[k]!) / v; near = Math.max(near, Math.min(p, q)); far = Math.min(far, Math.max(p, q)); }
  return near <= far;
});
let seed = 5; const rnd = () => (seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0) / 4_294_967_296;
for (const id of [...new Set(covers.map((b) => map.rooms[b.rooms[0]!]!.id))]) {
  const i = map.rooms.findIndex((r) => r.id === id), r = map.rooms[i]!, seat = (): number[] => { for (;;) { const x = r.x1 + rnd() * (r.x2 - r.x1), z = r.z1 + rnd() * (r.z2 - r.z1); if (free(x, z, r.floor, i)) return [x, z]; } };
  /** Il riparo migliore entro due metri: è lì che ci si butta sotto tiro. */
  const N = 400; let before = 0, after = 0;
  for (let n = 0; n < N; n++) {
    const me = seat(); let foe = seat(); while (Math.hypot(foe[0]! - me[0]!, foe[1]! - me[1]!) < 4) foe = seat();
    const near = [me]; for (let k = 0; k < 24; k++) { const a = rnd() * turn, d = 2 * Math.sqrt(rnd()), x = me[0]! + Math.cos(a) * d, z = me[1]! + Math.sin(a) * d; if (free(x, z, r.floor, i)) near.push([x, z]); }
    const safe = (list: Box[]) => near.some(([x, z]) => [[1.2, 0], [0.7, -0.25], [0.7, 0.25]].every(([y, s]) => { const dx = x! - foe[0]!, dz = z! - foe[1]!, d = Math.hypot(dx, dz); return blocked(list, [foe[0]!, r.y + EYE, foe[1]!], [x! - (dz / d) * s!, r.y + y!, z! + (dx / d) * s!]); }));
    before += Number(safe(bare)); after += Number(safe(solid));
  }
  console.log(`  ${r.nome || id}: un riparo a meno di 2 m ${Math.round((before / N) * 100)}% → ${Math.round((after / N) * 100)}% delle volte`);
  assert.ok(after > before, `${id}: le coperture non riparano`);
}
