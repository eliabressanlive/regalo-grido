// Fotografa il gioco: serve a controllare a occhio stanze, sagome, armi e schermate.
// Uso: node scripts/foto.ts <cartella> <stanze|sagome|schermate|armi|squadra>
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../packages/server/server.ts';
import { LIFE, P, PLAYER_WORDS } from '../packages/sim/sim.ts';
import { CHROME, Page, sleep } from './browser.ts';

const out = process.argv[2] ?? 'dist/foto', what = process.argv[3] ?? 'stanze';
const PORT = 18_050 + ['stanze', 'sagome', 'schermate', 'armi', 'squadra'].indexOf(what) * 5;
mkdirSync(out, { recursive: true });
const server = await startServer({ port: PORT, udpPort: PORT + 1, ...(what === 'sagome' || what === 'armi' || what === 'squadra' ? { bot: 3, prova: { ondata: 9 } } : {}) });
const page = await new Page().open(CHROME!);
const url = (q: string) => `http://127.0.0.1:${PORT}/?${q}`;
const shot = (name: string) => page.shot(join(out, `${name}.jpg`));
const quiet = 'document.querySelector("#pausa").hidden = true';

try {
  if (what === 'stanze') {
    await page.enter(url('visita'));
    await page.js(quiet);
    for (const [name, room, yaw, dx, dz, pitch] of [
      ['atrio', 'T12', Math.PI, 0.2, -5.4, 0.12], ['legale', 'T4', 0, 1.5, 3.4, 0], ['commerciale-fe', 'T11', 2.4, 2.4, -4.3, 0], ['corridoio-est', 'T13', -Math.PI / 2, -6.4, 0, 0],
      ['supply', 'T7', 0.6, 2.4, 3.6, 0], ['riunioni', 'T18', -0.7, -2.6, 2.8, 0], ['ristoro', 'T15', Math.PI, 0, -3.2, 0], ['clienti', 'T21', 2.2, 2.6, -2, 0],
    ] as const) {
      await page.js(`{ const [x, z] = prova.stanza('${room}'); prova.vai(x + ${dx}, z + ${dz}); prova.guarda(${yaw}, ${pitch}); }`);
      await sleep(200);
      await shot(name);
    }
  } else if (what === 'sagome') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(400);
    await page.js(`${quiet}; prova.guarda(Math.PI); prova.guida(2)`);
    await sleep(500);
    await page.js('prova.guida(0)');
    for (let k = 1; k <= 5; k++) { await sleep(900); await shot(`sagome-${k}`); }
  } else if (what === 'squadra') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(500);
    const { sim } = server, id = await page.js('prova.stato().id'), F = (i: number, k: number) => i * PLAYER_WORDS + k;
    const mate = (id + 1) % 4;
    const down = (i: number, secs: number) => { sim.playersU[F(i, P.alive)] = LIFE.DOWN; sim.players[F(i, P.down)] = secs; sim.players[F(i, P.hp)] = 0; };
    const x = sim.players[F(id, P.x)]!, z = sim.players[F(id, P.z)]!;
    down(mate, 24);
    sim.players[F(mate, P.x)] = x - 1.1; sim.players[F(mate, P.z)] = z - 3.2;
    await page.js(`${quiet}; prova.guarda(0.3, -0.12)`);
    await sleep(400);
    await shot('compagno-a-terra');
    await page.js('prova.guarda(Math.PI, 0)');
    await sleep(300);
    await shot('compagno-alle-spalle');
    sim.players[F(mate, P.x)] = x - 0.7; sim.players[F(mate, P.z)] = z - 1.2;
    await page.js('prova.guarda(0.5, -0.5)');
    await sleep(300);
    await shot('suggerimento-rialzo');
    down(mate, 24);
    sim.players[F(mate, P.x)] = x - 0.7; sim.players[F(mate, P.z)] = z - 1.2;
    await page.js('prova.guida(256)');
    await sleep(1600);
    await shot('sto-rialzando');
    await page.js('prova.guida(0)');
    down(id, 19);
    await sleep(700);
    await shot('io-a-terra');
    server.close(); // il server sparisce
    await sleep(5200);
    await shot('collegamento-perso');
  } else if (what === 'armi') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(400);
    await page.js(`${quiet}; prova.guarda(0.5); prova.guida(1024)`); // cambia arma
    await sleep(900);
    await page.js('prova.guida(0)');
    await shot('schiaccianoci');
    await page.js('prova.guida(32)');
    await sleep(50);
    await shot('sparo');
    await page.js('prova.guida(64)');
    await sleep(600);
    await shot('mira');
    await page.js('prova.guida(128)');
    await sleep(900);
    await shot('ricarica');
    await page.js('prova.guida(0); prova.guarda(Math.PI)');
    await sleep(9000);
    await shot('branco');
  } else {
    await page.load(url('nome=Foto&ruolo=commerciale&trasporto=ws'));
    await shot('ingresso');
    await page.js('document.querySelector("#entra").click()');
    await sleep(500);
    await shot('pausa');
    // Dalla partenza (20.2, 14.6) alla rastrelliera di T11, passando dal pannello rotto a z = 12.
    await page.js(`${quiet}; prova.guarda(0, -0.05); prova.guida(17)`);
    await sleep(620);
    await page.js('prova.guida(0); prova.guarda(Math.PI / 2, -0.05); prova.guida(17)');
    await sleep(1500);
    // Con le munizioni al completo non c'è nulla da comprare: prima si spara e si ricarica.
    await page.js('prova.guida(0)');
    await sleep(500);
    await page.js('prova.guida(32)');
    await sleep(100);
    await page.js('prova.guida(128)');
    await sleep(2500);
    await page.js('prova.guida(0); prova.guarda(Math.PI / 2 + 0.9, -0.1)');
    await sleep(300);
    await shot('azione');
    const prompt = await page.js('document.querySelector("#azione").hidden ? null : document.querySelector("#azione-testo").textContent');
    console.log('suggerimento alla rastrelliera:', prompt);
    if (!prompt) process.exitCode = 1;
    // Si aspetta la sconfitta senza difendersi.
    for (let i = 0; i < 150 && (await page.js('prova.stato().hp')) === 100; i++) await sleep(300);
    await shot('ferito');
    for (let i = 0; i < 100 && (await page.js('document.querySelector("#fine").hidden')); i++) await sleep(300);
    await shot('fine');
    await page.js('document.querySelector("#rigioca").click()');
    await sleep(700);
    console.log('dopo «Un\'altra partita»:', await page.js('({ hp: prova.stato().hp, ondata: prova.stato().ondata, fine: document.querySelector("#fine").hidden })'));
  }
} catch (e) { console.error('ERRORE', (e as Error).message); }
console.log(what, page.errors.length ? `ERRORI:\n${[...new Set(page.errors)].slice(0, 6).join('\n')}` : 'nessun errore in console');
await page.close();
server.close();
process.exit();
