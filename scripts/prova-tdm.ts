// Prova completa della modalità Deathmatch a squadre (5vs5): core WASM, no fuoco amico, scelta squadra, riavvio automatico 1v1, persistenza punti e Chrome + Edge E2E.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { BTN, EYE, LIFE, M, MAX_PLAYERS, MAX_WEAPON_DROPS, MODE, P, PHASE, PLAYER_WORDS, Sim, TAU, TEAM_MAX, WD, WEAPON_DROP_WORDS } from '../packages/sim/sim.ts';
import { POINT } from '../packages/sim/mappa.ts';
import { type ServerJson } from '../packages/proto/proto.ts';
import { loadConfig } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

const ok = (msg: string) => console.log(`  OK  ${msg}`);

// ---- 1. Core WASM: 5v5, no fuoco amico (armi, granate, trappole), punteggio di squadra e persistenza all'uscita ----
console.log('1) Regole Deathmatch a squadre nel core WASM (5v5)');
{
  const cfg = loadConfig();
  const sim = await Sim.load(readFileSync('dist/sim.wasm'), cfg);
  sim.match[M.authority] = 1;
  sim.x.set_mode(MODE.TEAM_DEATHMATCH);
  assert.equal(MAX_PLAYERS, 10, 'motore supporta 10 giocatori (5v5)');
  for (let i = 0; i < 10; i++) {
    sim.x.set_team(i, i < 5 ? 0 : 1);
    sim.x.join(i);
  }
  sim.x.start_match(777);
  assert.equal(sim.match[M.phase], PHASE.WAVE);
  for (let i = 0; i < 10; i++) {
    assert.equal(sim.playersU[i * PLAYER_WORDS + P.alive], LIFE.UP, `giocatore ${i} vivo`);
    assert.equal(sim.playersU[i * PLAYER_WORDS + P.team], i < 5 ? 0 : 1, `squadra giocatore ${i} preservata`);
  }
  ok('10 giocatori (5 Rossa vs 5 Blu) in partita simultaneamente con squadre preservate');

  // Posiziona slot 0 (Rossa), slot 1 (Rossa alleato) e slot 5 (Blu avversario) nell'Atrio
  const [tx, tz] = sim.map.tree;
  const place = (id: number, x: number, z: number) => {
    const b = id * PLAYER_WORDS;
    sim.players[b + P.x] = x; sim.players[b + P.z] = z; sim.players[b + P.y] = 0; sim.playersU[b + P.floor] = 0;
    sim.players[b + P.hp] = 100; sim.players[b + P.heal] = 5;
  };
  place(0, tx - 2, tz + 4);
  place(1, tx - 2, tz + 2); // compagno in mezzo sulla linea di tiro!
  place(5, tx - 2, tz + 0.5); // avversario dietro al compagno
  sim.playersU[P.weapon] = 3; // Abete
  sim.playersU[P.mag] = 8;
  sim.playersU[P.slot] = 0;
  sim.x.tick(); sim.x.tick();

  // Sparo verso il compagno e l'avversario dietro: il compagno NON subisce danno, l'avversario sì!
  const bodyPitch = Math.round((-Math.atan2(EYE - 1.1, 3.5) / TAU) * 65536);
  sim.players[P.cooldown] = 0; sim.playersU[P.prev] = 0;
  sim.command(0, BTN.FIRE, 0, bodyPitch, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.players[PLAYER_WORDS + P.hp], 100, 'nessun fuoco amico da arma da fuoco');
  assert.ok(sim.players[5 * PLAYER_WORDS + P.hp]! < 100, 'il colpo attraversa il compagno e ferisce l\'avversario');

  // Trappola Albero attivata da slot 0 (Rossa): slot 1 (Rossa) immune, slot 5 (Blu) ferito e rallentato
  const treeTrap = sim.map.points.find((q) => q.kind === POINT.trappola && q.arg === 1)!;
  place(0, treeTrap.x + treeTrap.nx * 0.5, treeTrap.z + treeTrap.nz * 0.5);
  place(1, tx + 1.5, tz + 2);
  place(5, tx + 2.2, tz + 2);
  sim.playersU[P.kwh] = 2000;
  sim.playersU[P.prev] = 0;
  const tYaw = Math.round(((Math.atan2(treeTrap.nx, treeTrap.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
  sim.command(0, BTN.USE, tYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.players[PLAYER_WORDS + P.hp], 100, 'compagno di squadra immune alla trappola');
  assert.equal(sim.players[PLAYER_WORDS + P.slow], 0, 'compagno di squadra non rallentato dalla trappola');
  assert.ok(sim.players[5 * PLAYER_WORDS + P.hp]! < 100 && sim.players[5 * PLAYER_WORDS + P.slow]! > 0, 'avversario ferito e rallentato dalla trappola');
  ok('nessun fuoco amico: armi e trappole ignorano i compagni e colpiscono solo gli avversari');

  // Uccisione e persistenza del punteggio di squadra anche quando l'uccisore lascia la stanza
  place(0, tx - 2, tz + 4);
  place(5, tx - 2, tz + 1);
  sim.players[5 * PLAYER_WORDS + P.hp] = 20;
  sim.x.tick(); sim.x.tick();
  sim.players[P.cooldown] = 0; sim.playersU[P.prev] = 0;
  sim.command(0, BTN.FIRE, 0, Math.round((-Math.atan2(EYE - 1.1, 3) / TAU) * 65536), sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[5 * PLAYER_WORDS + P.alive], LIFE.DEAD);
  assert.ok(Array.from({ length: MAX_WEAPON_DROPS }, (_, k) => sim.wdrops[k * WEAPON_DROP_WORDS + WD.ttl]!).some((t) => t > 29), 'in TDM la vittima lascia cadere la propria arma a terra per 30 s');
  assert.equal(sim.match[M.teamScore], 1, 'Squadra Rossa sale a 1 punto');
  assert.equal(sim.match[M.teamScore + 1], 0, 'Squadra Blu resta a 0');
  sim.x.leave(0); // l'uccisore esce dalla stanza
  assert.equal(sim.match[M.teamScore], 1, 'i punti restano alla Squadra Rossa dopo l\'uscita del giocatore');
  ok('punteggio di squadra persistente anche quando un giocatore esce');
}

// ---- 2. Server WebSocket: max 5v5, scelta squadra, no spostamento host, riavvio automatico al primo 1v1 ----
console.log('2) Regole stanza 5v5, scelta squadra e riavvio automatico sul server');
const PORT_WS = 18_120;
const srvWs = await startServer({ port: PORT_WS, udpPort: PORT_WS + 1 });
{
  class WsBot {
    ws: WebSocket;
    id = -1;
    host = -1;
    squadra: 0 | 1 = 0;
    viaCount = 0;
    lastMotivo = '';
    pieno = false;
    roster: { id: number; nome: string; squadra?: 0 | 1 }[] = [];
    constructor(opts: Record<string, unknown>) {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT_WS}`);
      this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'ciao', ruolo: 'it', skin: 'sandro', rtc: false, ...opts })));
      this.ws.on('message', (data, isBin) => {
        if (isBin) return;
        const m = JSON.parse(data.toString()) as ServerJson;
        if (m.t === 'benvenuto') { this.id = m.id; this.host = m.host; this.squadra = m.squadra ?? 0; }
        else if (m.t === 'squadra') {
          this.host = m.host;
          this.roster = m.giocatori;
          const me = m.giocatori.find((g) => g.id === this.id);
          if (me && me.squadra !== undefined) this.squadra = me.squadra;
        } else if (m.t === 'via') { this.viaCount++; this.lastMotivo = m.motivo ?? ''; }
        else if (m.t === 'pieno') { this.pieno = true; }
      });
    }
    say(m: object) { this.ws.send(JSON.stringify(m)); }
    close() { this.ws.close(); }
  }
  const until = async (why: string, fn: () => boolean, ms = 4000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${why}`);
      await sleep(25);
    }
  };

  // Host crea stanza TDM: parte in attesa, non si avvia da sola
  const host = new WsBot({ nome: 'Host', crea: true, nomeStanza: '5v5 Test', modo: 'team_deathmatch' });
  await until('host in sala attesa', () => host.id >= 0);
  assert.equal(srvWs.stanze()[0]!.massimo, 10);
  assert.equal(srvWs.stanze()[0]!.fase, 'attesa');
  const roomId = srvWs.stanze()[0]!.id;

  // Riempi fino a 10 giocatori (5 Rossa, 5 Blu) e verifica che l'11° venga rifiutato
  const others: WsBot[] = [];
  for (let i = 1; i < 10; i++) {
    const b = new WsBot({ nome: `P${i}`, stanza: roomId });
    others.push(b);
    await until(`P${i} entra`, () => b.id >= 0);
  }
  assert.deepEqual(srvWs.stanze()[0]!.squadre, [TEAM_MAX, TEAM_MAX], 'bilanciamento automatico fino a 5v5');

  // Un giocatore prova a passare nell'altra squadra già piena (5/5): resta nella propria
  host.say({ t: 'profilo', nome: 'Host', ruolo: 'it', skin: 'sandro', squadra: 1 });
  await sleep(150);
  assert.equal(host.squadra, 0, 'non si può superare 5 giocatori in una squadra');

  // 11° giocatore rifiutato con pieno
  const eleventh = new WsBot({ nome: 'P11', stanza: roomId });
  await until('11° rifiutato', () => eleventh.pieno);
  eleventh.close();
  ok('capacità massima 5vs5 (10 giocatori), limite 5 per squadra e rifiuto 11° giocatore');

  // Chiudi i 9 altri giocatori per testare avvio solo (1v0) -> ingresso avversario (riavvio!) -> ingresso 3° (prosegue!)
  for (const b of others) { b.say({ t: 'esci' }); b.close(); }
  await until('solo host rimasto', () => srvWs.stanze()[0]!.giocatori === 1);

  // Host avvia da solo (1v0 su Squadra Rossa)
  host.say({ t: 'avvia' });
  await until('host avviato in 1v0', () => host.viaCount === 1);
  srvWs.sim!.matchF[M.timer] = 200; // simula 100 s trascorsi in solitaria

  // Entra B scegliendo Squadra Blu: ora c'è almeno 1 giocatore per squadra -> LA PARTITA DEVE RIAVVIARSI!
  const b = new WsBot({ nome: 'Blu1', stanza: roomId, squadra: 1 });
  await until('B entra e scatena riavvio', () => b.id >= 0 && host.viaCount === 2);
  assert.equal(host.lastMotivo, 'squadre', 'motivo riavvio = squadre');
  assert.ok(srvWs.sim!.matchF[M.timer]! > 295, 'timer riportato a 5:00 dopo il riavvio automatico');
  ok('avvio libero 1v0 e riavvio automatico appena entra almeno un giocatore per squadra');

  // Entra C su Squadra Blu (1v2): la partita NON deve riavviarsi!
  srvWs.sim!.matchF[M.timer] = 210;
  const cBot = new WsBot({ nome: 'Blu2', stanza: roomId, squadra: 1 });
  await until('C entra senza riavvio', () => cBot.id >= 0 && srvWs.stanze()[0]!.giocatori === 3);
  await sleep(250);
  assert.equal(host.viaCount, 2, 'nessun riavvio all\'ingresso di ulteriori membri');
  assert.ok(srvWs.sim!.matchF[M.timer]! < 215, 'timer prosegue senza reset');
  ok('all\'ingresso di ulteriori giocatori la partita prosegue senza riavvio');

  // Verifica che a fine partita solo l'host possa far ripartire (rigioca)
  srvWs.sim!.matchF[M.timer] = 0.05;
  await until('partita finita', () => srvWs.stanze()[0]!.fase === 'fine');
  b.say({ t: 'rigioca' });
  await sleep(250);
  assert.equal(srvWs.stanze()[0]!.fase, 'fine', 'un non-host non può far ripartire la partita');
  assert.equal(host.viaCount, 2, 'nessun riavvio su rigioca del non-host');
  host.say({ t: 'rigioca' });
  await until('host fa ripartire la partita', () => host.viaCount === 3 && srvWs.stanze()[0]!.fase === 'partita');
  ok('a fine partita solo l\'host può far ripartire la partita (non-host bloccato sul server)');

  host.close(); b.close(); cBot.close();
  srvWs.close();
}

// ---- 3. Prova end-to-end Chrome + Edge: menu TDM, scelta squadra in sala d'attesa, HUD squadre, Killcam e classifica ----
console.log('3) Prova end-to-end Chrome + Edge: Deathmatch a squadre');
assert.ok(CHROME && EDGE && LAN_IP, 'servono Chrome, Edge e IP LAN');
const PORT_E2E = 18_125;
const url = (q: string) => `http://${LAN_IP}:${PORT_E2E}/?${q}`;
const srv = await startServer({ port: PORT_E2E, udpPort: PORT_E2E + 1 });
const c = new Page(), e = new Page();
let failed = false;
try {
  await Promise.all([c.open(CHROME), e.open(EDGE)]);

  // Chrome apre "Deathmatch a squadre" e crea una stanza (resta in sala d'attesa!)
  await c.load(url('nome=Rosso1&ruolo=prodotto'));
  await c.js('document.querySelector("#voce-tdm").click()');
  await sleep(200);
  await c.js('document.querySelector("#apri-crea-stanza").click()');
  await c.js('document.querySelector("#nome-stanza").value = "Sfida Squadre"');
  await c.js('document.querySelector("#conferma-crea-stanza").click()');
  for (let i = 0; i < 60 && !(await c.js('prova.stato().attesa')); i++) await sleep(50);
  assert.equal(await c.js('prova.stato().attesa'), true, 'Chrome è in sala d\'attesa e la partita non parte da sola');

  // Edge entra nella sala d'attesa, cambia squadra in Rossa e poi in Blu liberamente
  await e.load(url('nome=Blu1&ruolo=it'));
  await e.js('document.querySelector("#voce-tdm").click()');
  await sleep(400);
  await e.js('document.querySelector("#stanze-lista button").click()');
  for (let i = 0; i < 60 && !(await e.js('prova.stato().attesa')); i++) await sleep(50);
  assert.equal(await e.js('document.querySelector("#avvia-partita").hidden'), true, 'non-host non vede il pulsante Avvia');
  await e.js('document.querySelector("#tdm-btn-rossa").click()');
  await sleep(250);
  assert.equal(await e.js('document.querySelector("#tdm-cnt-rossa").textContent'), '2/5', 'Edge può passare a Squadra Rossa');
  await e.js('document.querySelector("#tdm-btn-blu").click()');
  await sleep(250);
  assert.equal(await e.js('document.querySelector("#tdm-cnt-blu").textContent'), '1/5', 'Edge può tornare a Squadra Blu');
  ok('sala d\'attesa TDM, cambio squadra libero per il giocatore e nessun avvio automatico');

  // Host avvia la partita
  await c.js('document.querySelector("#avvia-partita").click()');
  for (let i = 0; i < 60 && ((await c.js('prova.stato().id')) < 0 || (await e.js('prova.stato().id')) < 0); i++) await sleep(50);
  await sleep(800);

  const [sc0, se0] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);
  assert.equal(sc0.modo, 'team_deathmatch');
  assert.equal(sc0.squadra, 0);
  assert.equal(se0.squadra, 1);
  const tdmHud = await c.js('({ barra: !document.querySelector("#tdm-barra").hidden, dmTimerNascosto: document.querySelector("#dm-timer").hidden })');
  assert.deepEqual(tdmHud, { barra: true, dmTimerNascosto: true });
  ok('avvio da host e HUD punteggio squadre (Rossa vs Blu)');

  // Console admin funziona anche in TDM (eredita i gruppi Deathmatch)
  await c.js(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F2', bubbles: true }));
    document.querySelector('#admin-codice').value = ${JSON.stringify(srv.codice)};
    document.querySelector('#admin-accesso').requestSubmit();
  })()`);
  await sleep(250);
  const admVis = await c.js('[...document.querySelectorAll("#admin-valori details:not([hidden]) summary")].map((s) => s.textContent)');
  assert.deepEqual(admVis, ['Deathmatch a squadre', 'Danno delle armi (PvP)', 'Giocatori']);
  await c.js('document.querySelector("#admin-chiudi").click()');
  await sleep(200);
  ok('console admin TDM allineata ai gruppi Deathmatch');

  // Rosso1 elimina Blu1: punteggio Rossa -> 1, Blu -> 0
  const sim = srv.sim!;
  const [tx, tz] = sim.map.tree;
  const bA = sc0.id * PLAYER_WORDS, bB = se0.id * PLAYER_WORDS;
  sim.players[bA + P.x] = tx - 2; sim.players[bA + P.z] = tz + 4; sim.players[bA + P.y] = 0; sim.playersU[bA + P.floor] = 0;
  sim.players[bB + P.x] = tx - 2; sim.players[bB + P.z] = tz + 1; sim.players[bB + P.y] = 0; sim.playersU[bB + P.floor] = 0;
  sim.playersU[bA + P.weapon] = 3; sim.playersU[bA + P.mag] = 8; sim.playersU[bA + P.slot] = 0;
  sim.players[bB + P.hp] = 30; sim.players[bB + P.heal] = 5;
  await sleep(250);
  await c.js('prova.guarda(0, -0.15)');
  await sleep(150);
  await c.js('prova.guida(32, 0)');
  await sleep(300);
  await c.js('prova.guida(-1)');
  await sleep(350);

  const sc1 = await c.js('prova.stato()');
  assert.deepEqual(sc1.puntiSquadre, [1, 0], 'Squadra Rossa ha 1 punto in rete');
  ok('uccisione PvP TDM aggiorna punteggio squadra in tempo reale');

  // Fine tempo -> Killcam slow motion -> classifica finale a squadre
  sim.matchF[M.timer] = 0.3;
  await sleep(900);
  const kcActive = await c.js('prova.stato().killcam && !document.querySelector("#killcam").hidden');
  assert.ok(kcActive, 'Final Killcam attiva anche in Deathmatch a squadre');
  await c.js('document.querySelector("#kc-salta").click()');
  await sleep(300);
  const fineTdm = await c.js('({ titolo: document.querySelector("#fine-titolo").textContent, scontro: !document.querySelector("#fine-tdm-scontro").hidden, griglia: !document.querySelector("#fine-tdm-griglia").hidden, squadreBox: document.querySelectorAll("#fine-tdm-griglia .fine-tdm-box").length, rigioca: !document.querySelector("#rigioca").hidden })');
  assert.ok(fineTdm.titolo.includes('Squadra Rossa') && fineTdm.titolo.includes('1 – 0'), `titolo classifica TDM: ${fineTdm.titolo}`);
  assert.ok(fineTdm.scontro && fineTdm.griglia && fineTdm.squadreBox === 2 && fineTdm.rigioca, `layout classifica TDM migliorato: ${JSON.stringify(fineTdm)}`);
  await c.shot('dist/fine-tdm.jpg');
  ok('Final Killcam e classifica finale TDM verificate');

  assert.deepEqual([...c.errors, ...e.errors], [], 'nessun errore in console');
  console.log('PROVA DEATHMATCH A SQUADRE SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA DEATHMATCH A SQUADRE FALLITA:', (err as Error).message);
}
await Promise.all([c.close(), e.close()]);
srv.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
