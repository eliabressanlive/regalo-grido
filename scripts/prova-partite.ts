// Partite intere senza grafica: mappa chiusa, regole ed equilibrio.
// Uso: node scripts/prova-partite.ts [partite] [mappa | 1 | 2 | 4]. Il secondo argomento ne esegue solo una parte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Bot } from '../packages/sim/bot.ts';
import { BTN, EV, EVENT_WORDS, M, MAX_ENEMIES, P, PHASE, PLAYER_WORDS, Sim, ST, STATS } from '../packages/sim/sim.ts';
import { loadConfig } from '../packages/server/config.ts';

const cfg = loadConfig();
const wasm = readFileSync('dist/sim.wasm');
const GAMES = Number(process.argv[2] ?? 200), PART = process.argv[3];
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

// 1. Nessuno esce: comandi a caso, sempre contro i muri, per un milione di passi.
if (!PART || PART === 'mappa') {
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  const inside = sim.map.rooms.filter((r) => r.zona === 'partenza');
  let rng = 12345;
  const visited = new Set<string>();
  for (let i = 0; i < 4; i++) sim.x.join(i);
  for (let t = 0; t < 250_000; t++) {
    for (let i = 0; i < 4; i++) {
      if ((t + i * 11) % 45 === 0) {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
        sim.command(i, (rng & 31) | BTN.FWD, rng >>> 16, 0, 0);
      }
      sim.x.step_player(i);
      const x = sim.players[i * PLAYER_WORDS + P.x]!, z = sim.players[i * PLAYER_WORDS + P.z]!;
      const room = inside.find((r) => x >= r.x1 - 0.01 && x <= r.x2 + 0.01 && z >= r.z1 - 0.01 && z <= r.z2 + 0.01);
      if (!room) assert.fail(`giocatore fuori dalla zona di partenza a ${x.toFixed(2)}, ${z.toFixed(2)} (passo ${t})`);
      visited.add(room.id);
    }
  }
  assert.equal(visited.size, inside.length, `stanze visitate: ${[...visited]}`);
  console.log(`mappa chiusa: 1.000.000 di passi, nessuna uscita; visitate ${[...visited].join(', ')}`);
}

// 2. Con le porte aperte ogni stanza si raggiunge a piedi: la piantina è percorribile.
if (!PART || PART === 'mappa') {
  const sim = await Sim.load(wasm, cfg, true);
  const lost = sim.map.rooms.filter((r) => {
    for (let x = r.x1 + 0.5; x < r.x2; x += 0.4) for (let z = r.z1 + 0.5; z < r.z2; z += 0.4) if (sim.x.walkable(x, z)) return false;
    return true;
  });
  assert.deepEqual(lost.map((r) => r.id), [], 'stanze irraggiungibili');
  console.log(`visita: tutte le ${sim.map.rooms.length} stanze raggiungibili`);
}

// 3. Partite con i bot.
const table: Record<string, object> = {};
for (const players of [1, 2, 4].filter((n) => !PART || PART === String(n))) {
  const waves: number[] = [], minutes: number[] = [], income = [0, 0, 0, 0], shotgun: number[] = [];
  let aids = 0, downs = 0, rescued = 0, escaped = 0, ticks = 0, spent = 0, most = 0, unfinished = 0;
  const games = Math.ceil(GAMES / 3);
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  for (let g = 0; g < games; g++) {
    for (let i = 0; i < players; i++) sim.x.join(i);
    sim.x.start_match(g * 7919 + players);
    const bots = Array.from({ length: players }, (_, i) => new Bot(sim, i));
    let bought = 0, t = 0;
    for (; t < 60 * 60 * 25 && sim.match[M.phase] !== PHASE.OVER; t++) {
      for (let i = 0; i < players; i++) { bots[i]!.think(); bots[i]!.finish(); sim.x.step_player(i); }
      const t0 = performance.now();
      sim.x.tick();
      const ms = performance.now() - t0;
      spent += ms;
      most = Math.max(most, ms);
      for (let k = 0; k < sim.eventN[0]!; k++) if (sim.events[k * EVENT_WORDS] === EV.BUY && sim.events[k * EVENT_WORDS + 2] === 2) bought ||= sim.match[M.wave]!;
      sim.eventN[0] = 0;
      if (t % 30 === 0) for (let e = 0; e < MAX_ENEMIES; e++) {
        const s = sim.enemies.state[e]!, x = sim.enemies.x[e]!, z = sim.enemies.z[e]!;
        if (s >= ST.CHASE && !sim.map.rooms.some((r) => r.zona === 'partenza' && x > r.x1 - 0.1 && x < r.x2 + 0.1 && z > r.z1 - 0.1 && z < r.z2 + 0.1)) {
          const near = sim.map.openings.some((o) => Math.hypot(o.x - x, o.z - z) < 1.6);
          if (!near) escaped++;
        }
      }
    }
    if (sim.match[M.phase] !== PHASE.OVER) unfinished++;
    ticks += t;
    waves.push(sim.match[M.wave]!);
    minutes.push(t / 3600);
    rescued += sim.match[M.rescued]!;
    if (bought) shotgun.push(bought);
    for (let i = 0; i < players; i++) for (let k = 0; k < 4; k++) income[k]! += sim.stats[i * STATS.length + 5 + k]!;
    for (let i = 0; i < players; i++) { aids += sim.stats[i * STATS.length + STATS.indexOf('rialzi')]!; downs += sim.stats[i * STATS.length + STATS.indexOf('cadute')]!; }
    for (let i = 0; i < players; i++) sim.x.leave(i);
  }
  const total = income.reduce((a, b) => a + b, 0);
  table[`${players} bot`] = {
    partite: games, 'ondata mediana': median(waves), 'min-max': `${Math.min(...waves)}-${Math.max(...waves)}`, 'minuti mediani': +median(minutes).toFixed(1),
    'Schiaccianoci a ondata': median(shotgun), 'colpi %': Math.round((income[0]! / total) * 100), 'uccisioni %': Math.round((income[1]! / total) * 100),
    'precisione %': Math.round((income[2]! / total) * 100), 'pannelli %': Math.round((income[3]! / total) * 100),
    'cadute a partita': +(downs / games).toFixed(1), 'rialzi a partita': +(aids / games).toFixed(1),
    'nemici recuperati': rescued, 'nemici fuori mappa': escaped, 'tick medio ms': +(spent / ticks).toFixed(4), 'tick max ms': +most.toFixed(2), 'non finite': unfinished,
  };
  assert.equal(escaped, 0, 'nemici dentro i muri o fuori dalla zona');
}
if (PART !== 'mappa') console.table(Object.fromEntries(Object.keys(Object.values(table)[0]!).map((k) => [k, Object.fromEntries(Object.entries(table).map(([n, v]) => [n, (v as Record<string, unknown>)[k]]))])));
