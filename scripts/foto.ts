// Fotografa il gioco: serve a controllare a occhio stanze, sagome, armi, schermate e brinati.
// Uso: node scripts/foto.ts <cartella> <stanze|piani|sede|arsenale|sopra|sagome|schermate|armi|squadra|ambienti|punti|brinati> [T1,P6,…] [numero, per lanciarne più d'uno insieme]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../packages/server/server.ts';
import { loadConfig } from '../packages/server/config.ts';
import { buildMap } from '../packages/sim/mappa.ts';
import { LIFE, M, P, PHASE, PLAYER_WORDS, S, ST } from '../packages/sim/sim.ts';
import { CHROME, Page, sleep } from './browser.ts';

const out = process.argv[2] ?? 'dist/foto', what = process.argv[3] ?? 'stanze';
const PORT = 18_050 + ['stanze', 'sagome', 'schermate', 'armi', 'squadra', 'piani', 'sede', 'arsenale', 'sopra', 'ambienti', 'punti', 'brinati'].indexOf(what) * 5 + Number(process.argv[5] ?? 0) * 100;
mkdirSync(out, { recursive: true });
const server = await startServer({ port: PORT, udpPort: PORT + 1, ...(what === 'sagome' || what === 'armi' || what === 'squadra' ? { bot: 3, prova: { ondata: 9 } } : what === 'arsenale' ? { prova: { ondata: 6 } } : what === 'sopra' ? { bot: 3, prova: { ondata: 12, aperta: true, arma: 'mezzogiorno' } } : what === 'brinati' ? { prova: { ondata: 9 } } : {}) });
const page = await new Page().open(CHROME!);
const url = (q: string) => `http://127.0.0.1:${PORT}/?${q}`;
const shot = (name: string) => page.shot(join(out, `${name}.jpg`));
const quiet = 'document.querySelector("#pausa").hidden = true';

try {
  if (what === 'punti') { // inquadrature a scelta: nome:x,z,piano,direzione,inclinazione;…
    await page.enter(url('visita'));
    await page.js(quiet);
    for (const q of process.argv[4]!.split(';')) {
      const [name, at] = q.split(':') as [string, string], [x, z, floor, yaw, pitch] = at.split(',');
      await page.js(`prova.vai(${x}, ${z}, ${floor}); prova.guarda(${yaw}, ${pitch});`);
      await sleep(400);
      await shot(name);
    }
  } else if (what === 'ambienti') { // ogni stanza da due angoli opposti, a luci accese
    await page.enter(url('visita'));
    await page.js(quiet);
    const only = process.argv[4]?.split(','), map = buildMap(loadConfig().mappa);
    for (const r of map.rooms) {
      if (r.over >= 0 || (only && !only.includes(r.id))) continue;
      const cx = (r.x1 + r.x2) / 2, cz = (r.z1 + r.z2) / 2;
      const free = [0.6, 1, 1.5, 2].flatMap((e) => [[r.x1 + e, r.z2 - e], [r.x2 - e, r.z1 + e], [r.x1 + e, r.z1 + e], [r.x2 - e, r.z2 - e]] as [number, number][])
        .filter(([x, z]) => x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2 && !map.boxes.some((b) => b.flags & 1 && b.kind !== 'pacco' && b.y1 < r.y + 1.7 && b.y2 > r.y + 0.3 && x > b.x1 - 0.45 && x < b.x2 + 0.45 && z > b.z1 - 0.45 && z < b.z2 + 0.45));
      const [first] = free, far = free.toSorted((p, q) => Math.hypot(q[0] - first![0], q[1] - first![1]) - Math.hypot(p[0] - first![0], p[1] - first![1]))[0];
      for (const [k, [x, z]] of [['a', first!], ['b', far!]] as const) {
        await page.js(`prova.vai(${x}, ${z}, ${r.floor}); prova.guarda(${Math.atan2(x - cx, z - cz)}, -0.06);`);
        await sleep(150);
        await page.js('prova.azzera()');
        await sleep(250);
        await shot(`${r.id}-${k}`);
      }
      console.log(r.id, await page.js('`${prova.stato().disegno} disegni, ${prova.stato().triangoli} triangoli`'));
    }
  } else if (what === 'stanze') {
    await page.enter(url('visita'));
    await page.js(quiet);
    for (const [name, room, yaw, dx, dz, pitch] of [
      ['atrio', 'T12', Math.PI, 0.2, -5.4, 0.12], ['legale', 'T4', 0, 1.5, 3.4, 0], ['commerciale-fe', 'T11', 2.4, 2.4, -4.3, 0], ['corridoio-est', 'T13', -Math.PI / 2, -6.4, 0, 0],
      ['supply', 'T7', 0.6, 2.4, 4.2, 0], ['riunioni', 'T18', -0.7, -2.6, 2.8, 0], ['ristoro', 'T15', Math.PI, 0, -3.2, 0], ['clienti', 'T21', 2.2, 2.6, -2, 0],
    ] as const) {
      await page.js(`{ const [x, z] = prova.stanza('${room}'); prova.vai(x + ${dx}, z + ${dz}); prova.guarda(${yaw}, ${pitch}); }`);
      await sleep(200);
      await shot(name);
    }
  } else if (what === 'sopra') { // il primo piano con i Brinati: lucernari, scala, ballatoio
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(400);
    await page.js(quiet);
    const sim = server.sim!, w = (await page.js('prova.stato().id')) * PLAYER_WORDS;
    const go = (x: number, z: number, floor: number) => { sim.players[w + P.x] = x; sim.players[w + P.z] = z; sim.playersU[w + P.floor] = floor; sim.players[w + P.y] = sim.x.ground(x, z, floor); };
    go(33, 2, 1);
    await page.js('prova.guarda(-1.9, 0.05); prova.guida(1024)'); await sleep(100); await page.js('prova.guida(0)'); // impugna l'arma di prova
    for (let k = 1; k <= 4; k++) { await sleep(2600); await shot(`sopra-${k}`); }
    await page.js('prova.guida(32)'); await sleep(500); await shot('sole'); await page.js('prova.guida(0)');
    go(60.4, 18.4, 1); await page.js('prova.guarda(-1.6, -0.35)'); await sleep(5000); await shot('sopra-scala');
    go(29.6, 19.5, 1); await page.js('prova.guarda(0.9, -0.3)'); await sleep(5000); await shot('sopra-ballatoio');
  } else if (what === 'piani') {
    await page.enter(url('visita'));
    await page.js(quiet);
    for (const [name, x, z, floor, yaw, pitch] of [
      ['atrio-in-su', 25.6, 19.8, 0, 0, 0.55], ['ballatoio', 29.6, 19.5, 1, 0.9, -0.25], ['ballatoio-nord', 24.2, 9.6, 1, -2.6, -0.3], ['scala-da-sotto', 60.4, 19.4, 0, -Math.PI / 2 + 0.25, 0.15],
      ['scala-da-sopra', 60.7, 18.2, 1, -Math.PI / 2 - 0.1, -0.35], ['sala-controllo', 53.2, 6, 1, 0, 0], ['mensa', 32, 8.6, 1, -0.9, -0.1], ['magazzino', 32.6, 22, 1, -0.8, 0],
      ['laboratorio', 59.4, 15.9, 1, -0.8, 0], ['passerella', 57, 20, 1, 0.5, -0.3], ['atrio-est', 50.6, 20, 0, -0.5, 0.25], ['corridoio-sopra', 32.6, 13.1, 1, -Math.PI / 2, 0],
    ] as const) {
      await page.js(`prova.vai(${x}, ${z}, ${floor}); prova.guarda(${yaw}, ${pitch});`);
      await sleep(900);
      await shot(name);
    }
    console.log(await page.js('({ disegno: prova.stato().disegno, triangoli: prova.stato().triangoli })'));
  } else if (what === 'sede' || what === 'arsenale') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(400);
    await page.js(quiet);
    const sim = server.sim!, id = await page.js('prova.stato().id'), w = id * PLAYER_WORDS;
    sim.match[M.god] = 1;
    const go = async (x: number, z: number, floor: number, yaw: number, pitch = 0) => {
      sim.players[w + P.x] = x; sim.players[w + P.z] = z; sim.playersU[w + P.floor] = floor; sim.players[w + P.y] = sim.x.ground(x, z, floor); sim.playersU[w + P.kwh] = 6000;
      await page.js(`prova.guarda(${yaw}, ${pitch})`);
      await sleep(700);
    };
    const use = async () => { await page.js('prova.guida(256)'); await sleep(120); await page.js('prova.guida(0)'); await sleep(250); };
    if (what === 'arsenale') {
      for (const [k, a] of sim.weapons.entries()) {
        sim.playersU.set([k + 1, 0, a.caricatore, 0, a.riserva, 0, 0], w + P.weapon);
        await go(29, 19.5, 0, 0.6);
        await shot(`arma-${a.id}`);
        await page.js('prova.guida(64)'); await sleep(500); await shot(`mira-${a.id}`); await page.js('prova.guida(0)'); await sleep(200);
      }
    } else {
      sim.match[M.phase] = PHASE.PAUSE; sim.matchF[M.timer] = 1e6;
      await go(28.6, 12, 0, -Math.PI / 2); await shot('varco-est');
      await go(21.6, 9.7, 0, Math.PI / 2); await shot('varco-ovest');
      sim.site[S.zones] = 0b11111; sim.x.jump_to_wave(1); sim.match[M.phase] = PHASE.PAUSE; sim.matchF[M.timer] = 1e6;
      await go(36, 12.1, 0, -Math.PI / 2); await shot('corridoio-al-buio');
      await go(60.8, 19.8, 0, -Math.PI / 2 - 0.1); await shot('scala-sbarrata');
      await go(50.2, 18.1, 0, Math.PI / 2 - 0.1); await shot('timbratrice');
      sim.site[S.zones] = 127; sim.site[S.lit] = 0b1000101; sim.x.jump_to_wave(1); sim.match[M.phase] = PHASE.PAUSE; sim.matchF[M.timer] = 1e6;
      await go(53, -1.1, 1, 0); await shot('quadro-generale');
      await use(); await shot('quadro-attivo');
      const g = sim.map.gifts[sim.site[S.gift]!]!;
      console.log('pacco in', sim.map.rooms[g.room]!.id);
      await go(g.x + g.nx * 2.4, g.z + g.nz * 2.4, g.floor, Math.atan2(g.nx, g.nz), -0.2); await shot('pacco-chiuso');
      await go(g.x + g.nx * 1.2, g.z + g.nz * 1.2, g.floor, Math.atan2(g.nx, g.nz), -0.25); await use(); await sleep(1700); await shot('pacco-aperto');
      const e = sim.map.extinguishers[0]!;
      await go(e.x + e.nx * 1.5, e.z + e.nz * 1.5, e.floor, Math.atan2(e.nx, e.nz), -0.2); await shot('estintore');
      const t = sim.map.points.find((q) => q.kind === 4 && q.arg === 1)!;
      await go(t.x + t.nx * 1, t.z + t.nz * 1, t.floor, Math.atan2(t.nx, t.nz)); await shot('trappola'); await use(); await go(25.6, 19.8, 0, 0, 0.1); await shot('scarica');
      sim.site[S.lit] = 0b1000011; const c = sim.map.points.find((q) => q.kind === 4 && q.arg === 0)!;
      await go(c.x + c.nx, c.z + c.nz, 0, Math.atan2(c.nx, c.nz)); await use(); await go(5.6, 8.8, 0, -Math.PI / 2, 0); await shot('luminarie');
    }
  } else if (what === 'brinati') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(500);
    await page.js(quiet);
    const sim = server.sim!, id = await page.js('prova.stato().id'), w = id * PLAYER_WORDS;
    sim.match[M.god] = 1;
    // IDLE congela i nemici nelle esatte posizioni/pose durante gli scatti.
    sim.match[M.phase] = PHASE.IDLE;
    sim.matchF[M.timer] = 1e6;
    const atrio = sim.map.rooms.find((r) => r.id === 'T12')!;
    const cx = (atrio.x1 + atrio.x2) / 2, cz = (atrio.z1 + atrio.z2) / 2;
    const placePlayer = async (px: number, pz: number, yaw: number, pitch = -0.05) => {
      sim.players[w + P.x] = px; sim.players[w + P.z] = pz; sim.players[w + P.y] = 0; sim.playersU[w + P.floor] = 0;
      await page.js(`prova.guarda(${yaw}, ${pitch})`);
      await sleep(350);
    };
    const setEnemy = (e: number, kind: number, x: number, z: number, yaw: number, state: number, buff = 0) => {
      sim.enemies.state[e] = state;
      sim.enemies.kind[e] = kind;
      sim.enemies.gen[e] = (sim.enemies.gen[e]! + 1) & 15;
      sim.enemies.x[e] = x; sim.enemies.z[e] = z; sim.enemies.y[e] = 0;
      sim.enemies.yaw[e] = yaw;
      sim.enemies.hp[e] = 100; sim.enemies.max[e] = 100;
      sim.enemies.buff[e] = buff;
    };
    // Zona libera nell'Atrio, tra l'albero e la vetrata sud (sempre dentro le mura!)
    const rowZ = cz + 2.55;
    for (let e = 0; e < 32; e++) sim.enemies.state[e] = ST.FREE;
    setEnemy(0, 0, cx - 1.25, rowZ, Math.PI, ST.CHASE, 0);
    setEnemy(1, 1, cx, rowZ, Math.PI, ST.CHASE, 0);
    setEnemy(2, 2, cx + 1.3, rowZ, Math.PI, ST.CHASE, 0);
    await placePlayer(cx, rowZ + 2.95, 0, -0.05);
    await shot('brinati-fronte');
    // Vista 3/4 destra (rimane dentro T12)
    await placePlayer(cx + 2.2, rowZ + 2.55, Math.atan2(2.2, 2.55), -0.05);
    await shot('brinati-3q');
    // Vista profilo
    await placePlayer(cx - 2.6, rowZ + 0.15, -Math.PI / 2, -0.05);
    await shot('brinati-profilo');
    // Vista in azione: Brinato WINDUP, Folata LUNGE, Zampognaro CHANT con buff agli altri
    setEnemy(0, 0, cx - 1.25, rowZ, Math.PI, ST.WINDUP, 1);
    setEnemy(1, 1, cx, rowZ - 0.35, Math.PI, ST.LUNGE, 1);
    setEnemy(2, 2, cx + 1.3, rowZ, Math.PI, ST.CHANT, 0);
    await placePlayer(cx, rowZ + 2.95, 0, -0.05);
    await sleep(1500); // chi c'era prima è andato in schegge: si aspetta che spariscano
    await shot('brinati-azione');
    // Primo piano Zampognaro frontale
    await placePlayer(cx + 1.3, rowZ + 2.3, 0, 0.02);
    await shot('zampognaro-closeup');
    for (let e = 0; e < 3; e++) sim.enemies.state[e] = ST.FREE;
    await sleep(420);
    await shot('brinati-schegge');
  } else if (what === 'sagome') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(400);
    const sim = server.sim!, w = (await page.js('prova.stato().id')) * PLAYER_WORDS, o = sim.map.openings.filter((q) => !q.sky && sim.map.rooms[q.room]!.id === (process.argv[4] ?? 'T4'))[0]!;
    sim.match[M.god] = 1;
    sim.players[w + P.x] = o.x + o.nx * 3.4 + o.nz * 1.2; sim.players[w + P.z] = o.z + o.nz * 3.4 + o.nx * 1.2;
    await page.js(`${quiet}; prova.guarda(${Math.atan2(o.nx * 3.4 + o.nz * 1.2, o.nz * 3.4 + o.nx * 1.2)})`);
    for (let k = 1; k <= 8; k++) { await sleep(1500); await shot(`sagome-${k}`); }
  } else if (what === 'squadra') {
    await page.enter(url('nome=Foto&trasporto=ws'));
    await sleep(500);
    const sim = server.sim!, id = await page.js('prova.stato().id'), F = (i: number, k: number) => i * PLAYER_WORDS + k;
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
    await page.load(url('nome=Foto&ruolo=trigenera&trasporto=ws'));
    await sleep(300);
    await shot('sidebar');
    await page.js('document.querySelector("#voce-brinati").click()');
    await sleep(300);
    await shot('brinati');
    await page.js('document.querySelector("#apri-crea-stanza").click()');
    await sleep(200);
    await shot('crea');
    await page.js('document.querySelector("#conferma-crea-stanza").click()');
    await sleep(400);
    await shot('attesa');
    await page.js('document.querySelector("#avvia-partita").click()');
    await sleep(500);
    await shot('pausa');
    // Davanti alla rastrelliera dell'arma che si ha già in mano.
    const sim = server.sim!, rack = sim.map.racks[sim.weaponIds.indexOf(1)]!, w = (await page.js('prova.stato().id')) * PLAYER_WORDS;
    await page.js(quiet);
    sim.players[w + P.x] = rack.x + rack.nx * 0.9; sim.players[w + P.z] = rack.z + rack.nz * 0.9;
    await page.js(`prova.guarda(${Math.atan2(rack.nx, rack.nz)}, -0.05)`);
    await sleep(400);
    // Con le munizioni al completo non c'è nulla da comprare: prima si spara e si ricarica.
    await page.js('prova.guida(0)');
    await sleep(500);
    await page.js('prova.guida(32)');
    await sleep(100);
    await page.js('prova.guida(128)');
    await sleep(2500);
    await page.js('prova.guida(0)');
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
