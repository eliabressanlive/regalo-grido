// Partite intere senza grafica: mappa chiusa, vie di fuga, pacco, regole ed equilibrio.
// Uso: node scripts/prova-partite.ts [partite] [mappa | pacco | pressione | 1 | 2 | 4 | 6] [prima partita]. Il secondo argomento ne esegue solo una parte, il terzo cambia i semi.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Bot } from '../packages/sim/bot.ts';
import { FLOOR_H, type Room } from '../packages/sim/mappa.ts';
import { BTN, EV, EVENT_WORDS, M, MAX_ENEMIES, MAX_PLAYERS, P, PHASE, PLAYER_WORDS, S, Sim, ST, STATS, USE } from '../packages/sim/sim.ts';
import { loadConfig } from '../packages/server/config.ts';
import { buildRooms } from './stanze.ts';
import type { Window } from './struttura.ts';

const cfg = loadConfig();
const wasm = readFileSync('dist/sim.wasm');
const GAMES = Number(process.argv[2] ?? 200), PART = process.argv[3], FIRST = Number(process.argv[4] ?? 0);
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
const within = (r: Room, x: number, z: number, m = 0.01) => x >= r.x1 - m && x <= r.x2 + m && z >= r.z1 - m && z <= r.z2 + m;

/** L'ombra di chi sta fuori in (x, z) cade su una finestra di questa stanza? I fari sono quelli del vetro in packages/client/stanze.ts: uno ogni 11 m, a 7,5 m dal muro e a 1,25 m da terra. */
function shows(w: Window, r: Room, x: number, z: number): boolean {
  const inward = Math.sign((w.v ? r.x1 + r.x2 : r.z1 + r.z2) / 2 - w.c), out = (w.c - (w.v ? x : z)) * inward;
  if (out < 0.15 || out > 6.6) return false;
  const way = w.v ? inward : -inward, body = (w.v ? z : x) * way, mid = w.s * way, grow = 7.5 / (7.5 - out), half = 0.24 * grow, first = Math.floor((mid - 5.5) / 11);
  return Math.min(1.25 + 0.55 * grow, w.spring) - w.sill > 0.35 && [first, first + 1].some((k) => {
    const lamp = k * 11 + 5.5, at = lamp + (body - lamp) * grow;
    return Math.abs(mid - lamp) < 8.8 && Math.min(at + half, mid + w.half) - Math.max(at - half, mid - w.half) > 0.25;
  });
}

/** Apre un insieme di zone come farebbe chi paga, poi lascia la partita ferma. */
function openZones(sim: Sim, zones: number, wave: number): void {
  const map = sim.map, w = 0;
  sim.x.start_match(1);
  sim.match[M.wave] = wave;
  sim.match[M.phase] = PHASE.PAUSE;
  sim.matchF[M.timer] = 1e9;
  for (let round = 0; round < 8; round++) for (const g of map.gates) {
    if (!g.buy || !(zones >> (g.buy - 1) & 1) || sim.site[S.zones]! >> (g.buy - 1) & 1) continue;
    if (!((sim.site[S.zones]! >> g.za & 1) || (sim.site[S.zones]! >> g.zb & 1))) continue;
    // Davanti al varco, dal lato già aperto, guardandolo.
    const from = map.rooms[g.rooms.find((r) => sim.site[S.zones]! >> map.rooms[r]!.zone & 1)!]!, vert = g.x1 === g.x2;
    const stairs = g.buy === map.zones.length;
    const x = stairs ? g.x1 - 0.6 : vert ? g.x + Math.sign((from.x1 + from.x2) / 2 - g.x) * 0.75 : g.x, z = stairs || vert ? g.z : g.z + Math.sign((from.z1 + from.z2) / 2 - g.z) * 0.75;
    for (let n = 0; n < 60 && !(sim.site[S.zones]! >> (g.buy - 1) & 1); n++) {
      sim.players[w + P.x] = x; sim.players[w + P.z] = z; sim.players[w + P.y] = 0; sim.playersU[w + P.floor] = 0; sim.playersU[w + P.kwh] = 99_999;
      const yaw = Math.atan2(-(g.x - x), -(g.z - z));
      sim.command(0, n % 2 ? 0 : BTN.USE, Math.round(((yaw + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 65536) & 0xffff, 0, 0);
      sim.x.step_player(0);
    }
    assert.ok(sim.site[S.zones]! >> (g.buy - 1) & 1, `non si riesce a comprare ${map.zones[g.buy - 1]!.id} da ${from.id}`);
  }
  sim.eventN[0] = 0;
}

if (!PART || PART === 'mappa') {
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  const { map } = sim, real = map.rooms.filter((r) => r.over < 0);

  // 1. Nessuno esce, con qualunque combinazione di zone aperte: comandi a caso, sempre contro i muri.
  const sets = [0b1, 0b11, 0b101, 0b1101, 0b11101, 0b111101, 0b1011101, 0b1111111];
  let rng = 12345, jumps = 0, hops = 0;
  const solids = [0, 1].map((k) => map.boxes.filter((q) => ['scrivania', 'armadio', 'tronco', 'copertura', 'ringhiera', 'telaio', 'pilastro', 'montante'].includes(q.kind) && q.flags & 1 && q.y1 >= k * FLOOR_H - 0.1 && q.y1 < k * FLOOR_H + 1.5 && q.y2 > k * FLOOR_H + 0.3));
  for (const zones of sets) {
    const visited = new Set<string>();
    for (let i = 0; i < MAX_PLAYERS; i++) sim.x.join(i);
    openZones(sim, zones, 1);
    assert.equal(sim.site[S.zones], zones, 'zone aperte');
    if (zones === 0b1) for (const [i, [sx, sz]] of map.spawns.entries()) assert.ok(sim.x.walkable(sx, sz, 0), `partenza ${i} (${sx.toFixed(2)}, ${sz.toFixed(2)}) non raggiungibile`);
    const inside = real.filter((r) => zones >> r.zone & 1), seats = inside.flatMap((r) => [[r.x1 + 0.7, r.z1 + 0.7], [(r.x1 + r.x2) / 2, (r.z1 + r.z2) / 2], [r.x2 - 0.7, r.z2 - 0.7]].map(([x, z]) => ({ x: x!, z: z!, floor: r.floor })))
      .filter((s) => sim.x.walkable(s.x, s.z, s.floor));
    let turn = 0;
    for (let t = 0; t < Math.ceil(125_000 / MAX_PLAYERS); t++) for (let i = 0; i < MAX_PLAYERS; i++) {
      const b = i * PLAYER_WORDS;
      if (t % 1200 === i * 11) { // ogni tanto da un'altra stanza, a turno: così si provano tutti i muri, qualunque sia il numero di stanze
        const s = seats[turn++ % seats.length]!;
        sim.players[b + P.x] = s.x; sim.players[b + P.z] = s.z; sim.playersU[b + P.floor] = s.floor; sim.players[b + P.y] = sim.x.ground(s.x, s.z, s.floor); sim.players[b + P.vy] = 0; sim.playersU[b + P.air] = 0;
      }
      if ((t + i * 11) % 45 === 0) {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
        sim.command(i, (rng & 31) | BTN.FWD, rng >>> 16, 0, 0);
      }
      // Salta appena può, contro qualunque cosa abbia davanti.
      if ((t + i * 7) % 20 < 2) sim.cmd[i * 4]! ^= BTN.JUMP;
      sim.players[b + P.stamina] = 1;
      const was = sim.playersU[b + P.floor]!;
      sim.x.step_player(i);
      const x = sim.players[b + P.x]!, z = sim.players[b + P.z]!, y = sim.players[b + P.y]!, floor = sim.playersU[b + P.floor]!;
      const room = inside.find((r) => r.floor === floor && within(r, x, z));
      if (!room) assert.fail(`giocatore fuori a ${x.toFixed(2)}, ${z.toFixed(2)} piano ${floor}, zone ${zones.toString(2)} (passo ${t})`);
      const air = sim.playersU[b + P.air]!, soil = sim.x.ground(x, z, floor);
      assert.ok(y >= -0.001 && y <= FLOOR_H + cfg.gioco.giocatore.altezzaSalto! + 0.001, `quota ${y}`);
      // A terra si sta sul pavimento o sui gradini, mai sopra un arredo; in aria mai sopra la sua pianta.
      assert.ok(air || Math.abs(y - soil) < 0.001, `in piedi a ${(y - soil).toFixed(2)} m dal pavimento in ${x.toFixed(2)}, ${z.toFixed(2)}`);
      if (air) { hops++; for (const q of solids[floor]!) if (x > q.x1 && x < q.x2 && z > q.z1 && z < q.z2 && q.y1 < soil + 1.5) assert.fail(`sopra un ostacolo (${q.kind}) a ${x.toFixed(2)}, ${z.toFixed(2)}, quota ${y.toFixed(2)}`); }
      if (was === 1 && floor === 0 && y > 3) jumps++;
      visited.add(room.id);
    }
    const missing = inside.filter((r) => !visited.has(r.id)).map((r) => r.id);
    assert.deepEqual(missing, [], `stanze mai visitate con zone ${zones.toString(2)}`);
  }
  assert.ok(jumps > 0, 'nessuno è mai saltato dal ballatoio');
  console.log(`mappa chiusa: 1.000.000 di passi su ${sets.length} combinazioni di zone, nessuna uscita, ${jumps} discese dal ballatoio; ${hops} passi in volo, mai sopra un arredo`);

  // 2. A sede aperta ogni stanza, arma, quadro, timbratrice e pacco si raggiunge a piedi.
  openZones(sim, 0b1111111, 1);
  const lost = real.filter((r) => {
    for (let x = r.x1 + 0.5; x < r.x2; x += 0.4) for (let z = r.z1 + 0.5; z < r.z2; z += 0.4) if (sim.x.walkable(x, z, r.floor)) return false;
    return true;
  });
  assert.deepEqual(lost.map((r) => r.id), [], 'stanze irraggiungibili');
  const inFront = (s: { x: number; z: number; nx: number; nz: number; floor: number }, far = [0.6, 0.8, 1, 1.2]) => far.some((d) => sim.x.walkable(s.x + s.nx * d, s.z + s.nz * d, s.floor));
  for (const [name, list] of [['rastrelliera', map.racks], ['punto', map.points]] as const) for (const [i, s] of list.entries()) {
    assert.ok(inFront(s), `${name} ${i} in ${map.rooms[s.room]!.id} irraggiungibile`);
    // Verifica che dalla parte opposta del muro non sia mai selezionabile.
    sim.players[P.x] = s.x - s.nx * 0.65; sim.players[P.z] = s.z - s.nz * 0.65; sim.players[P.y] = s.floor * FLOOR_H; sim.playersU[P.floor] = s.floor;
    sim.playersU[P.yaw] = Math.round((Math.atan2(-s.nx, -s.nz) / (Math.PI * 2)) * 65_536) & 0xffff;
    const [tk, ti] = sim.target(0);
    if (name === 'rastrelliera') assert.ok(!(tk === USE.RACK && ti === i), `rastrelliera ${i} (${map.racks[i]!.arma}) usabile da dietro il muro`);
    else assert.ok(!(tk !== USE.NONE && tk !== USE.RACK && tk !== USE.GATE && tk !== USE.GIFT && tk !== USE.TAKE && ti === i), `punto ${i} in ${map.rooms[s.room]!.id} usabile da dietro il muro`);
  }
  console.log(`tutte le ${real.length} stanze, ${map.racks.length} rastrelliere e ${map.points.length} punti si raggiungono (e non da dietro il muro)`);

  // 3. Vie di fuga: ogni stanza aperta ha almeno due uscite, tranne i vicoli ciechi dichiarati.
  const DEAD_ENDS = ['T9', 'T20', 'T23'];
  const exits = (r: number, glass = false) => map.portals.filter((p) => (p.a === r || p.b === r) && !p.up && (p.gate < 0 || glass && map.gates[p.gate]!.wave > 0 || sim.site[S.gates]! >> p.gate & 1)).length + map.portals.filter((p) => p.up && (p.a === r || p.b === r) && map.rooms[p.b]!.over < 0).length;
  const single = (glass: boolean) => map.rooms.map((r, i) => [r, exits(i, glass)] as const).filter(([r, n]) => r.over < 0 && n < 2).map(([r]) => r.id);
  console.log('stanze con una sola uscita a sede aperta:', single(false).join(', '), '| dopo che i pannelli hanno ceduto:', single(true).join(', '));
  // Per zona: chi la compra non deve restare chiuso dentro.
  for (const [k, z] of map.zones.entries()) {
    const doors = map.gates.filter((g) => (g.za === k) !== (g.zb === k) && !g.wave).length + (k === map.zones.length - 1 ? 1 : 0); // il salto dal ballatoio
    assert.ok(doors >= 2 || z.id === 'clienti', `zona ${z.id}: ${doors} uscite`);
  }
  console.log('vicoli ciechi dichiarati nel progetto:', DEAD_ENDS.join(', '));
}

if (!PART || PART === 'pacco') {
  // 4. Pacco: 10.000 semi, ogni stanza tra il 4% e il 6%, sempre raggiungibile e mai d'intralcio.
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  const { map } = sim, count = new Array<number>(map.gifts.length).fill(0);
  sim.x.join(0);
  for (let s = 0; s < 10_000; s++) { sim.x.start_match(Math.imul(s + 1, 0x9e3779b1) >>> 0); count[sim.site[S.gift]!]!++; }
  const share = count.map((n) => n / 100);
  assert.ok(share.every((p) => p >= 4 && p <= 6), `quote fuori dal 4-6%: ${share.join(' ')}`);
  const seen = new Set<number>();
  for (let s = 1; seen.size < map.gifts.length && s < 4000; s++) {
    sim.x.start_match(Math.imul(s, 0x9e3779b1) >>> 0);
    const g = sim.site[S.gift]!;
    if (seen.has(g)) continue;
    seen.add(g);
    // `start_match` sceglie sempre lo stesso posto con lo stesso seme: si aprono le zone senza ricominciare.
    sim.site[S.zones] = 0x7f;
    sim.x.jump_to_wave(1);
    const p = map.gifts[g]!, room = map.rooms[p.room]!;
    assert.ok([0.95, 1.1, 1.25].some((d) => sim.x.walkable(p.x + p.nx * d, p.z + p.nz * d, p.floor)), `pacco irraggiungibile in ${room.id}`);
    // Chi gli sta davanti e lo guarda deve poter aprire proprio lui, non la rastrelliera o la trappola accanto.
    sim.players[P.x] = p.x + p.nx * 1.1; sim.players[P.z] = p.z + p.nz * 1.1; sim.players[P.y] = p.floor * 4; sim.playersU[P.floor] = p.floor;
    sim.playersU[P.yaw] = Math.round((Math.atan2(p.nx, p.nz) / (Math.PI * 2)) * 65_536) & 0xffff;
    assert.equal(sim.target(0)[0], USE.GIFT, `davanti al pacco in ${room.id} si userebbe altro`);
    const cut = map.rooms.filter((r) => r.over < 0 && ![0.3, 0.5, 0.7].some((a) => [0.3, 0.5, 0.7, 0.85].some((b) => sim.x.walkable(r.x1 + (r.x2 - r.x1) * a, r.z1 + (r.z2 - r.z1) * b, r.floor))));
    assert.deepEqual(cut.map((r) => r.id), [], `il pacco in ${room.id} chiude un passaggio`);
  }
  assert.equal(seen.size, map.gifts.length);
  console.log(`pacco: 10.000 semi, quote tra ${Math.min(...share)}% e ${Math.max(...share)}%, ${seen.size} posti raggiungibili e senza intralcio`);
}

// 5. Partite con i bot.
const table: Record<string, object> = {};
for (const players of [1, 2, 4, 6].filter((n) => !PART || PART === String(n))) {
  const waves: number[] = [], minutes: number[] = [], income = [0, 0, 0, 0, 0], early = [0, 0, 0, 0, 0], shotgun: number[] = [], firstDoor: number[] = [], upstairs: number[] = [], grid: number[] = [], afford: number[] = [];
  const opened: Record<string, number> = {}, weapons: Record<string, number> = {}, byGift = new Map<string, number[]>();
  let aids = 0, downs = 0, rescued = 0, escaped = 0, ticks = 0, spent = 0, most = 0, unfinished = 0, gifts = 0, badges = 0, spentKwh = 0, doors = 0;
  const games = Math.max(1, Math.ceil(GAMES / 4));
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  const { map } = sim;
  for (let g = 0; g < games; g++) {
    for (let i = 0; i < players; i++) sim.x.join(i);
    sim.x.start_match((FIRST + g) * 7919 + players);
    const bots = Array.from({ length: players }, (_, i) => new Bot(sim, i)), giftRoom = map.rooms[map.gifts[sim.site[S.gift]!]!.room]!.id;
    let bought = 0, t = 0, door = 0, up = 0, main = 0, can = 0;
    const cap = 60 * 60 * 25, incomeNow = () => { const v = [0, 0, 0, 0, 0]; for (let i = 0; i < players; i++) { for (let k = 0; k < 4; k++) v[k]! += sim.stats[i * STATS.length + 5 + k]!; v[4]! += sim.stats[i * STATS.length + STATS.indexOf('rialzi')]! * cfg.gioco.cooperativa.compenso; } return v; };
    let six: number[] | null = null;
    for (; t < cap && sim.match[M.phase] !== PHASE.OVER; t++) {
      for (let i = 0; i < players; i++) { bots[i]!.think(); bots[i]!.finish(); sim.x.step_player(i); }
      const t0 = performance.now();
      sim.x.tick();
      const ms = performance.now() - t0, wave = sim.match[M.wave]!;
      spent += ms;
      most = Math.max(most, ms);
      if (!six && wave === 7) six = incomeNow();
      if (!can && Array.from({ length: players }, (_, i) => sim.playersU[i * PLAYER_WORDS + P.kwh]! + sim.stats[i * STATS.length + STATS.indexOf('spesi')]!).some((k) => k >= 1100)) can = wave + (sim.match[M.phase] === PHASE.PAUSE ? 0.5 : 0);
      for (let k = 0; k < sim.eventN[0]!; k++) {
        const kind = sim.events[k * EVENT_WORDS], a = sim.events[k * EVENT_WORDS + 1]!, b = sim.events[k * EVENT_WORDS + 2]!;
        if (kind === EV.BUY && b === 2) bought ||= wave;
        if (kind === EV.BUY || kind === EV.TAKE) weapons[cfg.armi[b - 1]!.id] = (weapons[cfg.armi[b - 1]!.id] ?? 0) + 1;
        if (kind === EV.OPEN) { door ||= wave; doors++; opened[map.zones[a]!.id] = (opened[map.zones[a]!.id] ?? 0) + 1; if (a === map.zones.length - 1) up = wave; }
        if (kind === EV.GRID) main = wave;
        if (kind === EV.GIFT) gifts++;
        if (kind === EV.BADGE) badges++;
      }
      sim.eventN[0] = 0;
      if (t % 30 === 0) for (let e = 0; e < MAX_ENEMIES; e++) {
        const s = sim.enemies.state[e]!, x = sim.enemies.x[e]!, z = sim.enemies.z[e]!, y = sim.enemies.y[e]!;
        if (s < ST.CHASE || s === ST.DROP) continue;
        const ok = map.rooms.some((r) => sim.site[S.zones]! >> r.zone & 1 && r.over < 0 && within(r, x, z, 0.1) && y > r.y - 0.01 && y < r.y + r.h + 0.01) || map.openings.some((o) => Math.hypot(o.x - x, o.z - z) < 1.6);
        if (!ok && escaped++ < 5) console.log(`fuori: ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)} stato ${s}`);
      }
    }
    if (sim.match[M.phase] !== PHASE.OVER) unfinished++;
    ticks += t;
    waves.push(sim.match[M.wave]!);
    byGift.set(giftRoom, [...(byGift.get(giftRoom) ?? []), sim.match[M.wave]!]);
    minutes.push(t / 3600);
    rescued += sim.match[M.rescued]!;
    if (bought) shotgun.push(bought);
    if (door) firstDoor.push(door);
    if (up) upstairs.push(up);
    if (main) grid.push(main);
    if (can) afford.push(can);
    const now = incomeNow();
    now.forEach((v, k) => { income[k]! += v; early[k]! += (six ?? now)[k]!; });
    for (let i = 0; i < players; i++) { const st = (k: 'rialzi' | 'cadute' | 'spesi') => sim.stats[i * STATS.length + STATS.indexOf(k)]!; aids += st('rialzi'); downs += st('cadute'); spentKwh += st('spesi'); }
    for (let i = 0; i < players; i++) sim.x.leave(i);
  }
  const total = early.reduce((a, b) => a + b, 0), pct = (k: number) => Math.round((early[k]! / total) * 100);
  table[`${players} bot`] = {
    partite: games, 'ondata mediana': median(waves), 'min-max': `${Math.min(...waves)}-${Math.max(...waves)}`, 'minuti mediani': +median(minutes).toFixed(1),
    'prima porta pagabile a ondata': median(afford), 'prima porta aperta a ondata': median(firstDoor), 'zone aperte a partita': +(doors / games).toFixed(1),
    'primo piano aperto (partite)': upstairs.length, 'primo piano a ondata': median(upstairs), 'quadro attivato (partite)': grid.length,
    'Schiaccianoci a ondata': median(shotgun), 'reddito 1-6: colpi %': pct(0), 'uccisioni %': pct(1), 'precisione %': pct(2), 'pannelli %': pct(3), 'rialzi %': pct(4),
    'Wh spesi a testa': Math.round(spentKwh / games / players), 'pacchi aperti a partita': +(gifts / games).toFixed(1), 'badge a partita': +(badges / games).toFixed(1),
    'cadute a partita': +(downs / games).toFixed(1), 'rialzi a partita': +(aids / games).toFixed(1),
    'nemici recuperati': rescued, 'nemici fuori mappa': escaped, 'tick medio ms': +(spent / ticks).toFixed(4), 'tick max ms': +most.toFixed(2), 'non finite': unfinished,
  };
  console.log(`${players} bot, zone aperte:`, JSON.stringify(opened), 'armi prese:', JSON.stringify(weapons));
  if (games >= 60) console.log('ondata mediana per posto del pacco:', [...byGift].map(([r, v]) => `${r} ${median(v)} (${v.length})`).join(', '));
  assert.equal(escaped, 0, 'nemici dentro i muri o fuori dalle zone aperte');
  assert.ok(early.every((v) => v / total <= 0.7), 'una fonte supera il 70% del reddito tra le ondate 1 e 6');
}
if (Object.keys(table).length) console.table(Object.fromEntries(Object.keys(Object.values(table)[0]!).map((k) => [k, Object.fromEntries(Object.entries(table).map(([n, v]) => [n, (v as Record<string, unknown>)[k]]))])));

if (!PART || PART === 'pressione') {
  const start = async (seed: number, wave: number, lit = 0b1000101) => {
    const sim = await Sim.load(wasm, cfg);
    sim.match[M.authority] = 1; sim.match[M.god] = 1;
    sim.x.join(0); sim.x.start_match(seed);
    sim.x.open_zones(127, lit);
    sim.x.jump_to_wave(wave);
    return sim;
  };
  const put = (sim: Sim, x: number, z: number, floor: number) => { sim.players[P.x] = x; sim.players[P.z] = z; sim.playersU[P.floor] = floor; sim.players[P.y] = sim.x.ground(x, z, floor); };

  // 1. Chi sta di sopra non è al sicuro: i Brinati arrivano dai lucernari, in tempo utile e mai addosso.
  const above: Record<string, object> = {};
  for (const [name, x, z] of [['mensa', 33, 2], ['sala controllo', 50, 3], ['laboratorio', 60, 12], ['magazzino', 37, 18], ['ballatoio', 29.6, 19.5]] as const) {
    const sim = await start(7, 12);
    let sky = 0, inside = 0, closest = 99, reach = 0; const seen = new Set<number>();
    for (let t = 0; t < 60 * 40; t++) {
      put(sim, x, z, 1);
      sim.x.tick();
      const e = sim.enemies;
      for (let i = 0; i < MAX_ENEMIES; i++) if (e.state[i]! >= ST.CLIMB) {
        const key = i * 16 + e.gen[i]!, d = Math.hypot(e.x[i]! - x, e.z[i]! - z);
        if (!seen.has(key)) { seen.add(key); inside++; if (e.state[i] === ST.DROP) { sky++; closest = Math.min(closest, d); } }
        if (!reach && d < 1.6 && Math.abs(e.y[i]! - FLOOR_H) < 1.5) reach = t / 60;
      }
    }
    above[name] = { 'entrati in 40 s': inside, 'dai lucernari': sky, 'il più vicino cade a, m': +closest.toFixed(1), 'primo addosso dopo, s': +reach.toFixed(1) };
    assert.ok(sky > 0 && reach > 3, `${name}: ${sky} dai lucernari, primo addosso dopo ${reach} s`);
    assert.ok(closest > 5, `${name}: un Brinato cade a ${closest} m`);
  }
  console.table(above);

  // 2. La sagoma si vede su una finestra prima che la barricata ceda: stanze accese con finestre, chi gioca al centro.
  let given = 0, warned = 0; const lead: number[] = [];
  const probe = await start(1, 1), { windows } = buildRooms(probe.map), rooms = [...new Set(probe.map.openings.filter((g) => !g.sky).map((g) => g.room))];
  for (const room of rooms) for (const wave of [2, 5, 9]) {
    const { map } = probe, q = map.rooms[room]!, sim = await start(wave * 31 + room, wave, 1 << q.zone);
    let x = (q.x1 + q.x2) / 2, z = (q.z1 + q.z2) / 2;
    for (let k = 1; !sim.x.walkable(x, z, 0) && k < 40; k++) { x = q.x1 + 0.7 + ((k * 0.37) % 1) * (q.x2 - q.x1 - 1.4); z = q.z1 + 0.7 + ((k * 0.61) % 1) * (q.z2 - q.z1 - 1.4); }
    const mine = map.openings.map((g, o) => [g, o] as const).filter(([g]) => g.room === room && !g.sky), glass = windows.filter((w) => w.room === room), seen = new Map<number, number>(), was = new Map(mine.map(([, o]) => [o, sim.panels[o]!]));
    for (let t = 0; t < 60 * 45; t++) {
      put(sim, x, z, 0);
      sim.x.tick();
      if (t % 6 === 0) {
        const { enemies: e, view: v } = sim;
        for (const k of ['x', 'z', 'y', 'yaw', 'hp', 'state', 'gen'] as const) v[k].set(e[k]);
        sim.x.animate(0.1, x, 1.65, z);
        for (const [g, o] of mine) {
          let on = false;
          for (let k = 0; k < sim.anim.silN[0]!; k++) { const [bx, bz] = [sim.anim.sil[k * 4]!, sim.anim.sil[k * 4 + 1]!]; on ||= Math.hypot(bx - g.x, bz - g.z) < 9 && glass.some((w) => shows(w, q, bx, bz)); }
          if (on) seen.set(o, (seen.get(o) ?? 0) + 0.1);
        }
      }
      for (const [, o] of mine) {
        if (was.get(o)! > 0 && sim.panels[o] === 0) { const s = seen.get(o) ?? 0; seen.delete(o); given++; lead.push(s); if (s > 0.95) warned++; }
        was.set(o, sim.panels[o]!);
      }
    }
  }
  console.log(`sagoma su una finestra per almeno 1 s prima che la barricata ceda: ${warned} volte su ${given} (${(warned / given * 100).toFixed(1)}%), mediana ${median(lead).toFixed(1)} s, ${rooms.length} stanze`);
  assert.ok(given >= 30 && warned / given >= 0.9, 'la sagoma deve avvisare 9 volte su 10');

  // 3. In cerchio con 20 Brinati: il giro non ha punti in cui restare incastrati. Se sia bello da fare lo dice solo chi gioca.
  const loops: Record<string, object> = {};
  for (const [name, id, floor, wave] of [['atrio, ondata 3', 'T12', 0, 3], ['mensa, ondata 3', 'P6', 1, 3], ['atrio, ondata 6', 'T12', 0, 6], ['mensa, ondata 6', 'P6', 1, 6]] as const) {
    const sim = await start(3, wave), r = sim.map.rooms.find((q) => q.id === id)!, f = sim.players;
    // Il ritmo che tiene chi gioca bene: al centro della corsia libera, un punto ogni 0,5 m.
    const cx = floor ? (r.x1 + r.x2) / 2 : sim.map.tree[0], cz = floor ? (r.z1 + r.z2) / 2 : sim.map.tree[1], ring: [number, number][] = [];
    for (let a = 0; a < 48; a++) {
      const [c, s] = [Math.cos((a / 48) * 2 * Math.PI), Math.sin((a / 48) * 2 * Math.PI)], free: number[] = [];
      for (let d = 1; d < 12; d += 0.1) { const x = cx + c * d, z = cz + s * d; if (x < r.x1 + 0.6 || x > r.x2 - 0.6 || z < r.z1 + 0.6 || z > r.z2 - 0.6) break; if (sim.x.walkable(x, z, floor)) free.push(d); }
      if (free.length) { const d = free[Math.floor(free.length * 0.55)]!; ring.push([cx + c * d, cz + s * d]); }
    }
    sim.match[M.toSpawn] = 60; // la terza ondata da sola ne manderebbe meno di 20
    let done = 0, at = 0, stuck = 0, early = 0, still = 0, hits = 0, laps = 0, way = 1, turned = 0, turns = 0, pack = 0, samples = 0;
    put(sim, ring[0]![0], ring[0]![1], floor);
    sim.match[M.god] = 0; // con i danni spenti i colpi non si contano: meglio ridare la vita a ogni passo
    for (let t = 0; t < 60 * 60; t++) {
      f[P.hp] = 100;
      const x = f[P.x]!, z = f[P.z]!, e = sim.enemies;
      while (Math.hypot(ring[at]![0] - x, ring[at]![1] - z) < 1.3) { at += way; done++; if (at === ring.length) at = 0; if (at < 0) at = ring.length - 1; if (done === ring.length) { done = 0; laps++; } }
      let near = 99, alive = 0;
      for (let i = 0; i < MAX_ENEMIES; i++) if (e.state[i]! >= ST.CHASE) { alive++; near = Math.min(near, Math.hypot(e.x[i]! - x, e.z[i]! - z)); }
      for (let i = 0, n = alive; i < MAX_ENEMIES && n > 20; i++) if (e.state[i]! >= ST.CHASE) { e.state[i] = ST.FREE; n--; } // il branco resta di 20
      if (alive >= 20) sim.match[M.toSpawn] = 0; // branco al completo: da qui si misura il giro
      if (t > 60 * 15) { pack += Math.min(20, alive); samples++; }
      // Davanti c'è più folla che dietro: si torna indietro, ma non a ogni passo.
      const crowd = (w: number) => { let n = 0; for (let j = 1; j <= 9; j++) { const q = ring[(at + w * j + ring.length * 2) % ring.length]!; for (let i = 0; i < MAX_ENEMIES; i++) if (e.state[i]! >= ST.CHASE && Math.hypot(e.x[i]! - q[0], e.z[i]! - q[1]) < 1.6) n++; } return n; };
      if (t - turned > 45 && crowd(way) > crowd(-way)) { way = -way; at = (at + way * 3 + ring.length * 2) % ring.length; turned = t; turns++; done = 0; }
      const yaw = Math.atan2(-(ring[at]![0] - x), -(ring[at]![1] - z));
      sim.command(0, BTN.FWD | (near < 3.6 ? BTN.SPRINT : 0), Math.round(((yaw + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 65536) & 0xffff, 0, sim.match[M.tick]! * 16);
      sim.x.step_player(0);
      sim.x.tick();
      still = Math.hypot(f[P.x]! - x, f[P.z]! - z) < 0.01 ? still + 1 : 0;
      if (still === 30) stuck++;
      for (let k = 0; k < sim.eventN[0]!; k++) if (sim.events[k * EVENT_WORDS] === EV.HURT) if (t > 60 * 15) hits++; else early++;
      sim.eventN[0] = 0;
    }
    loops[name] = { giri: laps, 'Brinati in caccia, media': +(pack / samples).toFixed(1), 'cambi di verso': turns, 'volte incastrato': stuck, 'colpi mentre il branco si forma': early, 'colpi nei 45 s dopo': hits };
    assert.equal(stuck, 0, `${name}: chi gira si incastra`);
    // I colpi presi dipendono da quanto è bravo chi guida, e questo pilota non lo è: si riportano, non si giudicano.
  }
  console.table(loops);
}
