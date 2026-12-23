// Chrome ed Edge veri con la rete peggiorata apposta: resta giocabile con 80 ms e il 3% di perdita?
// Uso: node scripts/prova-latenza.ts [ritardo ms] [jitter ms] [perdita %] [ws]
import { constants, setPriority } from 'node:os';
import assert from 'node:assert/strict';
import ndc from 'node-datachannel';
import { LIFE, MAX_PLAYERS, P, PLAYER_WORDS } from '../packages/sim/sim.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

setPriority(constants.priority.PRIORITY_ABOVE_NORMAL);
const [delay, jitter, loss] = [80, 10, 3].map((d, k) => Number(process.argv[2 + k] ?? d)) as [number, number, number];
const ws = process.argv[5] === 'ws';
const PORT = 18_140 + (delay % 7) * 4 + (ws ? 2 : 0);
const server = await startServer({ port: PORT, udpPort: PORT + 1, bot: 2, prova: { ondata: 7 } });
const sim = server.sim!;
const c = new Page(), e = new Page();
let failed = false;
try {
  await Promise.all([c.open(CHROME!), e.open(EDGE!)]);
  const q = `ritardo=${delay}&jitter=${jitter}&perdita=${loss}${ws ? '&trasporto=ws' : ''}`;
  await Promise.all([c.enter(`http://${LAN_IP}:${PORT}/?nome=Chrome&ruolo=it&${q}`), e.enter(`http://${LAN_IP}:${PORT}/?nome=Edge&ruolo=support&${q}`)]);
  const hide = 'document.querySelector("#pausa").hidden = true';
  await Promise.all([c.js(hide), e.js(hide)]);
  // Chi entra per secondo a ondata avviata aspetterebbe la prossima: qui servono tutti e due in piedi.
  for (let i = 0; i < MAX_PLAYERS; i++) sim.playersU[i * PLAYER_WORDS + P.alive] = LIFE.UP;
  await sleep(7000); // il tempo che i Brinati entrino

  // Uno mira e spara, l'altro corre e curva: colpi e movimento sono le due cose che soffrono.
  await Promise.all([c.js('prova.mira(); prova.azzera()'), e.js('prova.guida(17, 0.03); prova.azzera()')]);
  await sleep(20_000);
  const [sc, se] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);

  // Edge cade accanto a Chrome, che lo rialza con la stessa rete.
  const F = (i: number, k: number) => i * PLAYER_WORDS + k;
  sim.players[F(se.id, P.x)] = sim.players[F(sc.id, P.x)]! + 0.9;
  sim.players[F(se.id, P.z)] = sim.players[F(sc.id, P.z)]!;
  sim.playersU[F(se.id, P.alive)] = LIFE.DOWN;
  sim.players[F(se.id, P.down)] = 30;
  await c.js('prova.guida(256)');
  const t0 = performance.now();
  let up = 0;
  while (!up && performance.now() - t0 < 8000) { await sleep(20); if ((await e.js('prova.stato().vita')) === LIFE.UP) { if (performance.now() - t0 > 1000) up = performance.now() - t0; } }
  await c.js('prova.guida(0)');

  // La rete cade davvero e il gioco rientra da solo.
  await e.js('prova.guida(0)');
  await sleep(700); // fermo: così lo spostamento dopo il rientro deve essere zero
  const before = await e.js('prova.stato()');
  const cut = performance.now();
  await e.js('prova.stacca()');
  let back = 0;
  while (!back && performance.now() - cut < 10_000) { await sleep(50); const s = await e.js('prova.stato()'); if (!s.perso && s.got > 0 && performance.now() - cut > 600) back = performance.now() - cut; }
  const after = await e.js('prova.stato()');

  const row = (s: any) => ({
    trasporto: s.trasporto, 'nota WebRTC': s.notaRtc || '-', 'latenza ms': +s.rtt.toFixed(0), 'persi %': +((s.missed / (s.got + s.missed)) * 100).toFixed(1),
    'frame p95': s.frame.p95, 'js p95': s.frame.js95, correzioni: s.correzioni, 'peggiore cm': +(s.peggiore * 100).toFixed(1),
    'mostrati dopo ms': +(s.ritardoTick * 1000 / 60).toFixed(0), 'in ritardo %': +((s.inRitardo / s.frame.n) * 100).toFixed(2), 'colpi visti': s.visti, confermati: s.confermati,
  });
  console.table({ 'Chrome (spara)': row(sc), 'Edge (corre)': row(se) });
  const agree = sc.confermati / Math.max(1, sc.visti);
  console.log(`rete simulata: ${delay} ms andata e ritorno, jitter ${jitter}, perdita ${loss}%${ws ? ', solo WebSocket' : ''}`);
  console.log(`colpi visti e confermati: ${(agree * 100).toFixed(1)}%`);
  console.log(`rialzo: ${(up / 1000).toFixed(2)} s; rientro dopo la caduta: ${(back / 1000).toFixed(2)} s, stesso posto: ${after.id === before.id}, spostato di ${Math.hypot(after.x - before.x, after.z - before.z).toFixed(2)} m`);

  assert.ok(sc.visti > 15, 'troppo pochi colpi per giudicare');
  // I limiti di M2 valgono a 80 ms con WebRTC. Oltre, o con il solo ripiego, si misura soltanto.
  const m2 = delay <= 80 && !ws;
  if (!m2) console.log('fuori dal requisito di M2: colpi, correzioni e ritardi sono solo riportati');
  assert.ok(!m2 || agree > 0.9 && agree < 1.1, 'i colpi visti devono contare');
  assert.ok(!m2 || Math.max(sc.peggiore, se.peggiore) < 0.15, 'correzioni visibili');
  assert.ok(!m2 || Math.max(sc.inRitardo / sc.frame.n, se.inRitardo / se.frame.n) < 0.03, 'nemici a scatti');
  assert.ok(up > 3300 && up < 4600 + delay * 2, `rialzo in ${up} ms`);
  assert.ok(back > 0 && back < 5000 && after.id === before.id, 'il rientro deve funzionare');
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 0.5, 'chi rientra deve ritrovarsi dov\'era');
  assert.deepEqual([...c.errors, ...e.errors], [], 'errori in console');
  console.log('PROVA DI LATENZA SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA DI LATENZA FALLITA:', (err as Error).message, [...c.errors, ...e.errors].slice(0, 3));
}
await Promise.all([c.close(), e.close()]);
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
