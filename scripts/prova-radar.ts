// Radar e prezzi nei due Deathmatch, con Chrome ed Edge: si leggono i colori davvero disegnati sul radar.
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { LIFE, P, PLAYER_WORDS, S } from '../packages/sim/sim.ts';
import { FLOOR_H } from '../packages/sim/mappa.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

assert.ok(CHROME && EDGE && LAN_IP, 'servono Chrome, Edge e un IP locale');
const ok = (msg: string) => console.log(`  OK  ${msg}`);
const PORT = 18_160, MID = 168, RING = 150, K = 10; // tela, anello e punti per metro di radar.ts

type Blob = { n: number; u: number; v: number };
type Colours = Record<'nemico' | 'amico' | 'cassa', { dentro: Blob; bordo: Blob }>;
/** Quanti punti di ogni colore, dentro l'anello e sul bordo, e dove stanno in media rispetto al centro. */
const look = (p: Page): Promise<Colours> => p.js(`(() => {
  const t = document.querySelector('#radar-tela'), o = new OffscreenCanvas(t.width, t.height), g = o.getContext('2d');
  g.drawImage(t, 0, 0);
  const d = g.getImageData(0, 0, t.width, t.height).data, out = {};
  for (const [nome, è] of Object.entries({ nemico: (r, g, b) => r > 215 && g < 110 && b < 125, amico: (r, g, b) => r < 130 && g > 215 && b < 185, cassa: (r, g, b) => r > 225 && g > 170 && b < 120 })) {
    const m = { dentro: { n: 0, u: 0, v: 0 }, bordo: { n: 0, u: 0, v: 0 } };
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 110 && è(d[k], d[k + 1], d[k + 2])) {
      const u = (k / 4) % t.width - ${MID}, v = Math.floor(k / 4 / t.width) - ${MID}, w = Math.hypot(u, v) > ${RING} ? m.bordo : m.dentro;
      w.n++; w.u += u; w.v += v;
    }
    for (const w of Object.values(m)) if (w.n) { w.u /= w.n; w.v /= w.n; }
    out[nome] = m;
  }
  return out;
})()`);
const near = (b: Blob, u: number, v: number, what: string) => assert.ok(b.n > 60 && Math.hypot(b.u - u, b.v - v) < 6, `${what}: atteso (${u.toFixed(0)}, ${v.toFixed(0)}), trovato ${JSON.stringify(b)}`);
/** Meno di 12 punti: l'icona della cassa sul bordo tocca appena la linea dei 15 m con un angolo. */
const none = (b: Blob, what: string) => assert.ok(b.n < 12, `${what}: ${JSON.stringify(b)}`);
/** Sul bordo, nella direzione giusta. */
const toward = (b: Blob, u: number, v: number, what: string) => {
  const a = Math.atan2(b.v, b.u) - Math.atan2(v, u);
  assert.ok(b.n > 60 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.08, `${what}: atteso verso (${u.toFixed(0)}, ${v.toFixed(0)}), trovato ${JSON.stringify(b)}`);
};

/** Senza un clic vero il gioco resta in pausa: il menu coprirebbe la foto. */
const photo = async (file: string) => { await c.js('document.querySelector("#pausa").hidden = true'); await sleep(50); await c.shot(file); };
/** Edge entra nella stanza di Chrome solo quando la vede in elenco: `enter`, se arriva prima, ne crea una sua. */
const join = async (at: string, voce: string) => {
  await e.load(at);
  await e.js(`document.querySelector('#voce-${voce}').click()`);
  for (const id of ['#stanze-lista button', '#entra-partita:not([hidden])']) {
    for (let i = 0; i < 100 && !(await e.js(`!!document.querySelector('${id}')`)); i++) await sleep(50);
    await e.js(`document.querySelector('${id}').click()`);
  }
  for (let i = 0; i < 100 && !(await e.js('prova.stato().id >= 0 && !prova.stato().perso')); i++) await sleep(50);
};
const srvs = await Promise.all([0, 1, 2].map((k) => startServer({ port: PORT + k * 2, udpPort: PORT + k * 2 + 1 })));
const url = (k: number, q: string) => `http://${LAN_IP}:${PORT + k * 2}/?${q}`;
const c = new Page(), e = new Page();
let failed = false;
try {
  await Promise.all([c.open(CHROME), e.open(EDGE)]);

  console.log('1) Deathmatch a squadre: amico, avversario, cassa e prezzi');
  await c.enter(url(0, 'nome=Rosso1'), { crea: true, nomeStanza: 'Radar', modo: 'team_deathmatch' });
  const sim = srvs[0]!.sim!, u = sim.playersU, { racks, gifts, tree } = sim.map;
  const stanza = srvs[0]!.stanze()[0]!.id;
  const mate = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const mateId = await new Promise<number>((done, ko) => {
    mate.on('open', () => mate.send(JSON.stringify({ t: 'ciao', nome: 'Rosso2', ruolo: 'it', skin: 'sandro', rtc: false, stanza, squadra: 0 })));
    mate.on('message', (d, bin) => { if (!bin) { const m = JSON.parse(d.toString()); if (m.t === 'benvenuto') done(m.id); } });
    setTimeout(() => ko(new Error('l\'amico non entra')), 5000).unref();
  });
  await join(url(0, 'nome=Blu1'), 'tdm');
  await sleep(600);
  const [a, b] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);
  assert.deepEqual([a.squadra, b.squadra], [0, 1], 'Chrome in Rossa, Edge in Blu');

  const put = (s: typeof sim, id: number, x: number, z: number) => {
    const o = id * PLAYER_WORDS;
    s.players[o + P.x] = x; s.players[o + P.z] = z; s.players[o + P.y] = 0; s.playersU[o + P.floor] = 0;
    s.playersU[o + P.weapon] = 3; s.playersU[o + P.weapon + 1] = 1; s.playersU[o + P.mag] = 8; s.playersU[o + P.slot] = 0;
  };
  /** Un colpo solo, dalla parte opposta a chi guarda. */
  const fireAway = async (p: Page, dx: number, dz: number) => {
    await p.js(`prova.guarda(${Math.atan2(-dx, -dz)}, 0)`);
    await sleep(120);
    await p.js('prova.guida(32)');
    await sleep(120);
    await p.js('prova.guida(-1)');
    await sleep(180);
  };
  const [ax, az] = [tree[0] - 2, tree[1] + 4];
  const at = (arma: string) => { const r = racks.find((q) => q.arma === arma)!; return [r.x + r.nx * 0.9, r.z + r.nz * 0.9] as const; };
  const close = at('schiaccianoci'), far = at('rivettatrice');
  // La cassa lontana sta a est, l'avversario lontano a ovest: sul bordo non si coprono.
  const here = gifts.findIndex((g) => g.floor === 0 && Math.hypot(g.x - ax, g.z - az) < 14), away = gifts.findIndex((g) => g.floor === 0 && g.x > ax + 25);

  put(sim, a.id, ax, az);
  put(sim, mateId, ax, az - 3);
  put(sim, b.id, ...close);
  sim.site[S.gift] = here;
  await c.js('prova.guarda(0)');
  await sleep(500);
  let r = await look(c);
  near(r.amico.dentro, 0, -3 * K, 'l\'amico davanti sta in alto');
  none(r.nemico.dentro, 'chi non spara non si vede');
  none(r.nemico.bordo, 'chi non spara non dà la direzione');
  const g = gifts[here]!;
  near(r.cassa.dentro, (g.x + g.nx * 0.4 - ax) * K, (g.z + g.nz * 0.4 - az) * K, 'la cassa vicina');
  ok('amico verde e cassa al loro posto, l\'avversario che non spara non compare');

  await c.js('prova.guarda(Math.PI / 2)');
  await sleep(150);
  near((await look(c)).amico.dentro, 3 * K, 0, 'girandosi a sinistra l\'amico passa a destra');
  await c.js('prova.guarda(0)');
  ok('il radar gira con lo sguardo');

  const [radar, feed, bar] = await c.js('["#radar", "#dm-feed", "#tdm-barra"].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; })');
  assert.ok(radar.x < 40 && radar.y < 40, 'il radar sta in alto a sinistra');
  assert.ok(feed.y >= radar.b && bar.x >= radar.r, `il radar non copre uccisioni e punteggio: ${JSON.stringify({ radar, feed, bar })}`);
  ok('in alto a sinistra, con le uccisioni sotto e il punteggio di fianco');

  await fireAway(e, close[0] - ax, close[1] - az);
  r = await look(c);
  near(r.nemico.dentro, (close[0] - ax) * K, (close[1] - az) * K, 'l\'avversario che spara entro 15 m');
  none(r.nemico.bordo, 'entro 15 m non c\'è la direzione');
  await photo('dist/radar-vicino.jpg');
  await sleep(2200);
  none((await look(c)).nemico.dentro, 'smesso di sparare, il segno svanisce');
  ok('avversario che spara entro 15 m: punto rosso dov\'era, che svanisce');

  put(sim, b.id, ...far);
  sim.site[S.gift] = away;
  await sleep(300);
  await fireAway(e, far[0] - ax, far[1] - az);
  r = await look(c);
  none(r.nemico.dentro, 'oltre 15 m nessun punto');
  toward(r.nemico.bordo, far[0] - ax, far[1] - az, 'direzione dell\'avversario lontano');
  const w = gifts[away]!;
  none(r.cassa.dentro, 'la cassa lontana non sta dentro');
  toward(r.cassa.bordo, w.x + w.nx * 0.4 - ax, w.z + w.nz * 0.4 - az, 'direzione della cassa lontana');
  await photo('dist/radar-lontano.jpg');
  ok('oltre 15 m: solo la direzione, rossa per chi spara e dorata per la cassa');

  put(sim, a.id, ...close);
  u[a.id * PLAYER_WORDS + P.kwh] = 250;
  await sleep(300);
  assert.match(await c.js('document.querySelector("#azione-testo").textContent'), /Schiaccianoci, 250 Wh$/, 'prezzo a schermo dimezzato');
  await photo('dist/radar-prezzo.jpg');
  await c.js('prova.guida(256)');
  await sleep(250);
  await c.js('prova.guida(-1)');
  assert.deepEqual([u[a.id * PLAYER_WORDS + P.kwh], u[a.id * PLAYER_WORDS + P.weapon]], [0, 2], 'il server incassa 250 Wh e dà lo Schiaccianoci');
  ok('lo Schiaccianoci costa 250 Wh a schermo e sul server');
  mate.close();

  console.log('2) Deathmatch tutti contro tutti: nessun amico');
  await c.enter(url(1, 'nome=Alfa'), { crea: true, nomeStanza: 'Tutti', modo: 'deathmatch' });
  await join(url(1, 'nome=Beta'), 'deathmatch');
  const dm = srvs[1]!.sim!, ids = await Promise.all([c.js('prova.stato().id'), e.js('prova.stato().id')]) as [number, number];
  put(dm, ids[0], ax, az);
  put(dm, ids[1], ...close);
  await c.js('prova.guarda(0)');
  await sleep(500);
  r = await look(c);
  none(r.amico.dentro, 'nessun verde');
  none(r.nemico.dentro, 'nessun rosso senza spari');
  await fireAway(e, close[0] - ax, close[1] - az);
  near((await look(c)).nemico.dentro, (close[0] - ax) * K, (close[1] - az) * K, 'chi spara è rosso');
  ok('nessun verde; chi spara è rosso');

  console.log('3) Brinati: compagni e cassa, prezzi di prima');
  await c.enter(url(2, 'nome=Uno'), { crea: true, nomeStanza: 'Brina', modo: 'brinati' });
  await join(url(2, 'nome=Due'), 'brinati');
  const br = srvs[2]!.sim!, who = await Promise.all([c.js('prova.stato().id'), e.js('prova.stato().id')]) as [number, number];
  await sleep(500);
  for (const [k, dz] of [[0, 0], [1, -3]] as const) { const o = who[k] * PLAYER_WORDS; br.players[o + P.x] = ax; br.players[o + P.z] = az + dz; }
  await c.js('prova.guarda(0)');
  await sleep(500);
  assert.equal(br.playersU[who[1] * PLAYER_WORDS + P.alive], LIFE.UP);
  r = await look(c);
  near(r.amico.dentro, 0, -3 * K, 'il compagno');
  assert.ok(r.cassa.dentro.n + r.cassa.bordo.n > 60, 'la cassa si vede');
  const rack = racks.find((q) => q.arma === 'schiaccianoci')!, o = who[0] * PLAYER_WORDS;
  br.players[o + P.x] = rack.x + rack.nx * 0.9; br.players[o + P.z] = rack.z + rack.nz * 0.9; br.players[o + P.y] = rack.floor * FLOOR_H;
  await sleep(300);
  assert.match(await c.js('document.querySelector("#azione-testo").textContent'), /Schiaccianoci, 500 Wh$/, 'in Brinati il prezzo non cambia');
  await photo('dist/radar-brinati.jpg');
  ok('compagno verde, cassa visibile, Schiaccianoci ancora a 500 Wh');

  const { js50, js95 } = await c.js('prova.stato().frame');
  console.log(`  JavaScript per frame, radar compreso: mediana ${js50} ms, p95 ${js95} ms`);
  assert.deepEqual([...c.errors, ...e.errors], [], 'nessun errore in console');
  console.log('PROVA RADAR SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA RADAR FALLITA:', (err as Error).message);
  await c.shot('dist/radar-fallita.jpg').catch(() => {});
}
await Promise.all([c.close(), e.close()]);
for (const s of srvs) s.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
