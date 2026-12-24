// Prova completa del Gioco delle armi: scala nel core WASM, regole della stanza sul server, menu, HUD, killcam e classifica in Chrome + Edge.
// Senza argomenti fa tutto; con `nucleo`, `server` o `browser` solo quella parte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { BTN, EYE, LIFE, M, MAX_WEAPON_DROPS, MODE, P, PHASE, PLAYER_WORDS, S, Sim, TAU, TORCH, USE, WD, WEAPON_DROP_WORDS } from '../packages/sim/sim.ts';
import { type ServerJson } from '../packages/proto/proto.ts';
import { loadConfig } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

const ok = (msg: string) => console.log(`  OK  ${msg}`);
const parti = process.argv.slice(2), fa = (p: string) => parti.length === 0 || parti.includes(p);
const cfg = loadConfig(), N = cfg.scala.length;
const nomi = cfg.scala.map((id) => cfg.armi.find((a) => a.id === id)?.nome ?? 'Torcia');
/** Piedi del giocatore nell'Atrio, in vista dell'altro. */
const place = (sim: Sim, id: number, x: number, z: number) => {
  const b = id * PLAYER_WORDS;
  sim.players[b + P.x] = x; sim.players[b + P.z] = z; sim.players[b + P.y] = 0; sim.playersU[b + P.floor] = 0;
  sim.players[b + P.vx] = sim.players[b + P.vz] = 0;
};
const pitchAt = (dist: number) => Math.round((-Math.atan2(EYE - 1.1, dist) / TAU) * 65536);
const waitFor = async (why: string, fn: () => boolean | Promise<boolean>, ms = 5000) => {
  const t0 = Date.now();
  while (!(await fn())) {
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${why}`);
    await sleep(25);
  }
};

if (fa('nucleo')) {
  console.log('1) La scala nel core WASM, sparando davvero con ogni arma');
  const sim = await Sim.load(readFileSync('dist/sim.wasm'), cfg);
  sim.match[M.authority] = 1;
  sim.x.set_mode(MODE.GUN_GAME);
  sim.x.join(0);
  sim.x.join(1);
  sim.x.start_match(2026);
  const B = PLAYER_WORDS, U = sim.playersU, F = sim.players;
  assert.deepEqual([new Set(cfg.scala).size, N, cfg.scala.at(-1)], [N, cfg.armi.length + 1, 'torcia'], 'la scala passa una volta sola da tutte le armi e finisce con la torcia');
  assert.equal(sim.match[M.phase], PHASE.WAVE);
  assert.equal(sim.matchF[M.timer], cfg.gioco.deathmatch.durataArmi);
  assert.equal(sim.site[S.lit], 0xffffffff, 'luce ovunque: le armi solari si ricaricano');
  for (const b of [0, B]) {
    assert.deepEqual([U[b + P.weapon], U[b + P.weapon + 1], U[b + P.grenades], U[b + P.kwh], U[b + P.score]], [sim.scala[0], 0, 0, 0, 0], 'si parte con la prima arma e basta');
  }
  // Niente da usare, da nessuna parte della mappa.
  for (const q of sim.map.points) {
    F[P.x] = q.x + q.nx * 0.5; F[P.z] = q.z + q.nz * 0.5; U[P.floor] = q.floor; U[P.kwh] = 9000;
    assert.equal(sim.target(0)[0], USE.NONE);
  }
  U[P.kwh] = 0;
  ok('si parte pari, senza palline, energia né acquisti');

  const [tx, tz] = sim.map.tree;
  const revive = () => { U[B + P.alive] = LIFE.UP; F[B + P.hp] = 100; };
  const times: string[] = [];
  for (let k = 0; k < N; k++) {
    const w = cfg.armi[sim.scala[k]! - 1] ?? { nome: 'Torcia', gittata: 0, razzo: 0, automatica: 0, caricatore: 0 }, torcia = sim.scala[k] === TORCH;
    const dist = torcia ? 1.2 : w.gittata < 5 ? 1.6 : w.razzo > 0 ? 7 : 3;
    assert.equal(U[P.weapon + U[P.slot]!], torcia ? 0 : sim.scala[k], `al posto ${k + 1} si ha ${w.nome}`);
    assert.equal(U[P.mag + U[P.slot]!], w.caricatore, `${w.nome} arriva carica`);
    revive();
    place(sim, 1, tx - 2, tz + 0.5);
    let t = 0;
    for (; t < 60 * 12 && U[P.score] === k; t++) {
      place(sim, 0, tx - 2, tz + 0.5 + dist);
      place(sim, 1, tx - 2, tz + 0.5);
      F[P.hp] = 100;
      // Le armi a colpo singolo vogliono il grilletto rilasciato ogni volta.
      const fire = t > 3 && (w.automatica || t % 2 === 0) ? BTN.FIRE : 0;
      sim.command(0, fire, 0, pitchAt(dist), sim.match[M.tick]! * 16);
      sim.x.step_player(0);
      sim.x.tick();
    }
    assert.equal(U[P.score], k + 1, `${w.nome}: un'uccisione fa salire di un posto`);
    assert.equal(U[B + P.alive], LIFE.DEAD);
    times.push(`${w.nome} ${(t / 60).toFixed(1)} s`);
    assert.ok(Array.from({ length: MAX_WEAPON_DROPS }, (_, d) => sim.wdrops[d * WEAPON_DROP_WORDS + WD.ttl]!).every((s) => s <= 0), 'nessuna arma a terra');
    assert.equal(U[P.kwh], 0, 'nessuna energia');
  }
  ok(`${N} posti, ${N} uccisioni: ${times.join(', ')}`);

  assert.equal(sim.match[M.phase], PHASE.WAVE, 'un attimo per la killcam');
  let hold = 0;
  for (; hold < 120 && sim.match[M.phase] === PHASE.WAVE; hold++) sim.x.tick();
  assert.equal(sim.match[M.phase], PHASE.OVER);
  assert.ok(hold >= 40 && hold <= 60, `la partita si chiude in ${hold} tick`);
  ok('completata la scala la partita finisce');

  // La torcia: chi la dà resta dov'è, chi la prende scende e rinasce con l'arma prima.
  sim.x.start_match(7);
  assert.equal(U[P.score], 0, 'partita nuova, scala da capo');
  U[B + P.score] = 5;
  for (let t = 0; t < 60 * 6 && U[B + P.alive] === LIFE.UP; t++) {
    place(sim, 0, tx - 2, tz + 1.7);
    place(sim, 1, tx - 2, tz + 0.5);
    sim.command(0, t > 3 && t % 2 === 0 ? BTN.MELEE : 0, 0, 0, sim.match[M.tick]! * 16);
    sim.x.step_player(0);
    sim.x.tick();
  }
  assert.equal(U[B + P.alive], LIFE.DEAD, 'la torcia elimina');
  assert.deepEqual([U[P.score], U[B + P.score]], [0, 4]);
  for (let t = 0; t < 60 * 5 && U[B + P.alive] !== LIFE.UP; t++) sim.x.tick();
  assert.equal(U[B + P.weapon], sim.scala[4]);
  ok('la torcia fa scendere chi la subisce, che rinasce con l\'arma prima');

  // Le altre modalità restano com'erano.
  sim.x.set_mode(MODE.DEATHMATCH);
  sim.x.start_match(8);
  assert.equal(sim.matchF[M.timer], cfg.gioco.deathmatch.durata);
  assert.ok(U[P.weapon + 1] === 1 && U[P.weapon] !== 0, 'in Free for All due armi come prima');
  ok('Free for All invariato');
}

const srvs: Awaited<ReturnType<typeof startServer>>[] = [];
const pages: Page[] = [];
let failed = false;
try {
  if (fa('server')) {
    console.log('2) Regole della stanza sul server');
    const PORT = 18_170, srv = await startServer({ port: PORT, udpPort: PORT + 1 });
    srvs.push(srv);
    class Bot {
      id = -1;
      attesa = false;
      pieno = false;
      modo = '';
      fine: Extract<ServerJson, { t: 'fine' }> | null = null;
      ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
      constructor(opts: object) {
        this.ws.on('open', () => this.say({ t: 'ciao', ruolo: 'it', skin: 'sandro', rtc: false, ...opts }));
        this.ws.on('message', (data, bin) => {
          if (bin) return;
          const m = JSON.parse(data.toString()) as ServerJson;
          if (m.t === 'benvenuto') { this.id = m.id; this.modo = m.modo; }
          else if (m.t === 'pieno') this.pieno = true;
          else if (m.t === 'fine') this.fine = m;
        });
      }
      say(m: object) { this.ws.send(JSON.stringify(m)); }
    }
    const host = new Bot({ nome: 'Host', crea: true, nomeStanza: 'Scala', modo: 'gun_game' });
    await waitFor('stanza creata', () => host.id >= 0);
    const room = () => srv.stanze()[0]!;
    assert.deepEqual([host.modo, room().modo, room().massimo, room().fase], ['gun_game', 'gun_game', 10, 'attesa']);
    const altri: Bot[] = [];
    for (let i = 1; i < 10; i++) {
      altri.push(new Bot({ nome: `P${i}`, stanza: room().id }));
      await waitFor(`P${i} entra`, () => altri[i - 1]!.id >= 0);
    }
    const extra = new Bot({ nome: 'P11', stanza: room().id });
    await waitFor('l\'undicesimo resta fuori', () => extra.pieno);
    altri.pop()!.say({ t: 'esci' });
    await waitFor('uno esce', () => room().giocatori === 9);
    host.say({ t: 'avvia' });
    await waitFor('partita avviata', () => room().fase === 'partita');
    assert.ok(room().tempo > 595 && room().tempo <= 600, `10 minuti: ${room().tempo}`);
    ok('stanza a sé, fino a 10 giocatori, 10 minuti');

    const sim = srv.sim!, late = new Bot({ nome: 'Tardi', stanza: room().id });
    sim.playersU[host.id * PLAYER_WORDS + P.score] = 6;
    await waitFor('ingresso a partita iniziata', () => late.id >= 0 && sim.playersU[late.id * PLAYER_WORDS + P.alive] === LIFE.UP);
    assert.deepEqual([sim.playersU[late.id * PLAYER_WORDS + P.score], sim.playersU[late.id * PLAYER_WORDS + P.weapon]], [0, sim.scala[0]]);
    assert.equal(sim.playersU[host.id * PLAYER_WORDS + P.score], 6, 'chi è già dentro tiene il suo posto');
    ok('chi entra dopo parte dalla prima arma');

    sim.matchF[M.timer] = 0.05;
    await waitFor('tempo scaduto', () => host.fine !== null);
    assert.deepEqual([host.fine!.modo, host.fine!.vincitore, host.fine!.durata, host.fine!.righe[0]!.id, host.fine!.righe[0]!.punti], ['gun_game', host.id, 600, host.id, 6]);
    ok('allo scadere vince chi è più avanti nella scala');

    const strano = new Bot({ nome: 'X', crea: true, nomeStanza: 'Boh', modo: 'toString' });
    await waitFor('seconda stanza', () => strano.id >= 0);
    assert.equal(strano.modo, 'brinati', 'una modalità sconosciuta diventa Brinati');
    ok('modalità sconosciuta respinta');
    for (const b of [host, late, extra, strano, ...altri]) b.ws.close();
  }

  if (fa('browser')) {
    console.log('3) Chrome + Edge: menu, HUD, scala, torcia, killcam e classifica');
    assert.ok(CHROME && EDGE && LAN_IP, 'servono Chrome, Edge e IP LAN');
    const PORT = 18_175, srv = await startServer({ port: PORT, udpPort: PORT + 1 });
    srvs.push(srv);
    const url = (q: string) => `http://${LAN_IP}:${PORT}/?${q}`;
    const c = new Page(), e = new Page();
    pages.push(c, e);
    await Promise.all([c.open(CHROME), e.open(EDGE)]);

    await c.load(url('nome=Ada&ruolo=prodotto'));
    await c.js('document.querySelector("#voce-armi").click()');
    await sleep(500);
    const menu = await c.js(`({
      titolo: document.querySelector('#modo-titolo').textContent, kicker: document.querySelector('#modo-kicker').textContent,
      attive: [...document.querySelectorAll('.voce-modo.attiva')].map((b) => b.id),
      dentro: [...document.querySelectorAll('.voce-modo')].every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }),
    })`);
    assert.deepEqual([menu.titolo, menu.attive, menu.dentro], ['Gioco delle armi', ['voce-armi'], true], JSON.stringify(menu));
    assert.ok(menu.kicker.includes(`${N} armi`), menu.kicker);
    await c.shot('dist/armi-menu.jpg');
    ok('voce propria nel menu, le quattro modalità stanno nella schermata');

    await c.enter(url('nome=Ada&ruolo=prodotto'), { crea: true, nomeStanza: 'Scala', modo: 'gun_game' });
    await e.enter(url('nome=Bice&ruolo=it'), { modo: 'gun_game' });
    await sleep(800);
    const a = await c.js('prova.stato()'), b = await e.js('prova.stato()');
    assert.deepEqual([a.modo, b.modo, a.stanza], ['gun_game', 'gun_game', b.stanza]);
    const hudOf = (p: Page) => p.js(`(() => {
      const t = (id) => document.querySelector(id).textContent;
      return { label: t('#ondata-label'), numero: t('#numero'), prossima: t('#kwh'), arma: t('#nome-arma'), riserva: t('#riserva'), palline: !document.querySelector('#granate').hidden, tempo: !document.querySelector('#dm-timer').hidden };
    })()`);
    assert.deepEqual(await hudOf(c), { label: 'arma', numero: `1/${N}`, prossima: `Prossima: ${nomi[1]}`, arma: nomi[0], riserva: '/ ∞', palline: false, tempo: true });
    ok('HUD con posto nella scala, prossima arma e riserva infinita');

    await c.js(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F2', bubbles: true }));
      document.querySelector('#admin-codice').value = ${JSON.stringify(srv.codice)};
      document.querySelector('#admin-accesso').requestSubmit();
    })()`);
    await sleep(300);
    assert.deepEqual(await c.js('[...document.querySelectorAll("#admin-valori details:not([hidden]) summary")].map((s) => s.textContent)'), ['Gioco delle armi', 'Danno delle armi (PvP)', 'Giocatori']);
    await c.js('document.querySelector("#admin-chiudi").click()');
    ok('console amministratore con i valori della modalità');

    const sim = srv.sim!, U = sim.playersU, F = sim.players, [tx, tz] = sim.map.tree;
    const bA = a.id * PLAYER_WORDS, bB = b.id * PLAYER_WORDS;
    /** Ada davanti a Bice, che ha la vita indicata. */
    const face = async (dist: number, hp: number) => {
      await waitFor('entrambi in piedi', () => U[bA + P.alive] === LIFE.UP && U[bB + P.alive] === LIFE.UP, 8000);
      place(sim, a.id, tx - 2, tz + 0.5 + dist);
      place(sim, b.id, tx - 2, tz + 0.5);
      F[bB + P.hp] = hp; F[bB + P.heal] = 5;
      await c.js(`prova.guarda(0, ${-Math.atan2(EYE - 1.1, dist)})`);
      await sleep(350);
    };
    const press = async (btn: number, done: () => boolean) => {
      await c.js(`prova.guida(${btn}, 0)`);
      await waitFor('il colpo va a segno', done);
      await c.js('prova.guida(-1)');
    };

    await face(3, 15);
    await press(BTN.FIRE, () => U[bA + P.score] === 1);
    await sleep(300);
    const h1 = await hudOf(c);
    assert.deepEqual([h1.numero, h1.arma, h1.prossima], [`2/${N}`, nomi[1], `Prossima: ${nomi[2]}`]);
    assert.equal(await e.js('document.querySelector("#dm-classifica li .dm-pt").textContent'), `2/${N}`, 'Edge vede Ada in testa');
    await c.js('document.querySelector("#pausa").hidden = true'); // senza mouse vero la pausa resta aperta e copre l'HUD
    await sleep(200);
    await c.shot('dist/armi-hud.jpg');
    ok('un\'uccisione porta l\'arma dopo in mano, anche sullo schermo dell\'altro');

    U[bB + P.score] = 4;
    await face(1.2, 15);
    await press(BTN.MELEE, () => U[bB + P.score] === 3);
    await waitFor('avviso di chi scende', () => e.js(`document.querySelector('#annuncio').textContent === ${JSON.stringify(`Retrocesso: ${nomi[3]}`)}`), 2000);
    ok('la torcia fa scendere e lo si legge sullo schermo');

    // Penultima arma, Tagliabete: con la sua uccisione si resta con la sola torcia.
    await waitFor('Bice rinasce', () => U[bB + P.alive] === LIFE.UP, 8000);
    U[bA + P.score] = N - 2; U[bA + P.weapon] = sim.scala[N - 2]!; U[bA + P.mag] = 100; U[bA + P.slot] = 0;
    await face(1.6, 40);
    assert.equal((await hudOf(c)).prossima, 'Prossima: Torcia');
    await press(BTN.FIRE, () => U[bA + P.score] === N - 1);
    await face(1.4, 100);
    const h2 = await hudOf(c);
    assert.deepEqual([h2.numero, h2.arma, h2.prossima, h2.riserva], [`${N}/${N}`, 'Torcia', 'Ultima arma', '']);
    await e.js(`(() => { document.querySelector('#pausa').hidden = true; prova.guarda(Math.PI, 0); })()`);
    await sleep(300);
    await Promise.all([c.shot('dist/armi-torcia.jpg'), e.shot('dist/armi-torcia-altro.jpg')]);
    ok('dopo il Tagliabete resta solo la torcia');

    // Uccisione decisiva con la torcia, data con il grilletto; poi killcam e classifica.
    F[bB + P.hp] = 40; F[bB + P.heal] = 5;
    await press(BTN.FIRE, () => U[bA + P.score] === N);
    await waitFor('killcam finale', () => c.js('prova.stato().killcam && !document.querySelector("#killcam").hidden'));
    for (let i = 0; i < 60; i++) { // a metà del colpo di torcia
      if (await c.js('document.querySelector("#centro").dataset.colpo === "uccisione"')) break;
      await sleep(40);
    }
    await c.shot('dist/armi-killcam.jpg');
    await Promise.all([c, e].map((p) => p.js('document.querySelector("#kc-salta").click()')));
    await sleep(400);
    const fine = (p: Page) => p.js(`({
      titolo: document.querySelector('#fine-titolo').textContent, badge: document.querySelector('#fine-badge').textContent,
      testa: [...document.querySelectorAll('#fine-testa th')].map((t) => t.textContent),
      righe: [...document.querySelectorAll('#fine-tabella-wrap tbody tr')].map((r) => [...r.children].map((t) => t.textContent)),
      largo: document.querySelector('#fine-tabella-wrap').scrollWidth <= document.querySelector('#fine-tabella-wrap').clientWidth + 1,
    })`);
    const fc = await fine(c), fe = await fine(e);
    assert.equal(fc.titolo, 'Hai completato la scala!');
    assert.equal(fe.titolo, 'Ada ha completato la scala!');
    assert.ok(fc.badge.includes('Gioco delle armi') && fc.testa.includes('Arma') && fc.testa.includes('Uccisioni'), JSON.stringify(fc));
    const righe = JSON.stringify(fc.righe);
    assert.ok(righe.includes('Scala completa') && righe.includes(`4/${N} · ${nomi[3]}`) && fc.largo, JSON.stringify(fc));
    await c.shot('dist/armi-fine.jpg');
    ok('killcam finale e classifica con l\'arma raggiunta da ognuno');

    await c.js('document.querySelector("#rigioca").click()');
    await waitFor('partita nuova', async () => (await hudOf(c)).numero === `1/${N}` && U[bA + P.score] === 0);
    ok('l\'host fa ripartire: scala da capo');
    assert.deepEqual([...c.errors, ...e.errors], [], 'nessun errore in console');
  }
  console.log('PROVA GIOCO DELLE ARMI SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA GIOCO DELLE ARMI FALLITA:', (err as Error).stack);
}
await Promise.all(pages.map((p) => p.close()));
for (const s of srvs) s.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
