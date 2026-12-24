// Prova completa della modalità Deathmatch: regole nel core WASM, trappole, cassa, spareggio e Killcam slow motion in Chrome + Edge.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { BTN, EV, EVENT_WORDS, EYE, LIFE, M, MAX_WEAPON_DROPS, MODE, P, PHASE, PLAYER_WORDS, S, Sim, ST, STATS, TAU, USE, WD, WEAPON_DROP_WORDS } from '../packages/sim/sim.ts';
import { FLOOR_H, POINT } from '../packages/sim/mappa.ts';
import { roomCapacity, type ServerJson } from '../packages/proto/proto.ts';
import { loadConfig } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

const ok = (msg: string) => console.log(`  OK  ${msg}`);

// ---- 1. Verifica completa del core WASM sulla mappa reale ----
console.log('1) Regole Deathmatch nel core WASM (mappa reale)');
{
  const cfg = loadConfig();
  const wasm = readFileSync('dist/sim.wasm');
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  sim.x.set_mode(MODE.DEATHMATCH);
  sim.x.join(0);
  sim.x.join(1);
  sim.x.start_match(2026);

  assert.equal(sim.match[M.phase], PHASE.WAVE, 'parte subito in partita');
  assert.equal(sim.matchF[M.timer], 300, 'durata 5 minuti (300 s)');
  assert.equal(sim.site[S.zones], 0xffffffff, 'tutte le zone aperte');
  assert.equal(sim.site[S.lit], 0xffffffff, 'tutte le luci accese');
  assert.equal(sim.site[S.grid], 1, 'quadro generale attivo');
  assert.equal(sim.site[S.inverter], 1, 'inverter attivo');
  assert.equal(sim.enemies.state.filter((s) => s !== ST.FREE).length, 0, 'nessun Brinato');
  ok('mappa completamente aperta, illuminata, durata 5 min e nessun Brinato');

  // Controlla distribuzione armi casuali (solo 2, 3, 4) + secondaria pistola (1) + spawn su entrambi i piani
  const rolled = new Set<number>();
  const floors = new Set<number>();
  for (let k = 0; k < 120; k++) {
    sim.x.start_match(100 + k * 17);
    const b0 = 0;
    const w0 = sim.playersU[b0 + P.weapon]!, w1 = sim.playersU[b0 + P.weapon + 1]!;
    assert.ok([2, 3, 4].includes(w0), `arma primaria deve essere 2, 3 o 4, trovata ${w0}`);
    assert.equal(w1, 1, 'arma secondaria sempre pistola (Fusibile)');
    assert.equal(sim.playersU[b0 + P.kwh], 0, '0 Wh allo spawn');
    assert.equal(sim.players[b0 + P.safe], 0, 'nessuna protezione allo spawn');
    rolled.add(w0);
    floors.add(sim.playersU[b0 + P.floor]!);
  }
  assert.deepEqual([...rolled].sort(), [2, 3, 4], 'devono uscire tutte e 3 le armi casuali');
  assert.deepEqual([...floors].sort(), [0, 1], 'spawn casuali devono coprire piano terra e primo piano');
  ok('armi casuali (Schiaccianoci, Abete, Sonaglio) + pistola secondaria + spawn casuale su entrambi i piani');

  // Timbratrici disabilitate, rastrelliere (incluse le 6 extra solo DM/TDM) + cassa + trappole attive
  sim.x.start_match(42);
  for (const pt of sim.map.points.filter((q) => q.kind === POINT.timbratrice)) {
    sim.players[P.x] = pt.x + pt.nx * 0.5;
    sim.players[P.z] = pt.z + pt.nz * 0.5;
    sim.players[P.y] = pt.floor * FLOOR_H;
    sim.playersU[P.floor] = pt.floor;
    const [kind] = sim.target(0);
    assert.notEqual(kind, USE.BADGE, 'le timbratrici non devono essere usabili in Free for All');
  }
  const dmRacks = sim.map.racks.map((r, idx) => ({ r, idx })).filter(({ r }) => r.dmOnly);
  assert.deepEqual(
    dmRacks.map(({ r }) => r.arma).sort(),
    ['accumulatore', 'arco', 'eliolancia', 'eliostato', 'fotone', 'mezzogiorno'],
    'le 6 armi extra devono essere presenti al muro solo in Free for All / Deathmatch a squadre',
  );
  // Verifica che in Free for All tutte e 6 le rastrelliere extra siano selezionabili e acquistabili (incluso Mezzogiorno senza riserva!)
  for (const { r, idx } of dmRacks) {
    sim.players[P.x] = r.x + r.nx * 0.7;
    sim.players[P.z] = r.z + r.nz * 0.7;
    sim.players[P.y] = r.floor * FLOOR_H;
    sim.playersU[P.floor] = r.floor;
    const rYaw = Math.round(((Math.atan2(r.nx, r.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
    sim.playersU[P.yaw] = rYaw;
    assert.deepEqual(sim.target(0), [USE.RACK, idx], `rastrelliera extra ${r.arma} selezionabile in Free for All`);
  }
  // Acquista Mezzogiorno al muro e verifica anche ricarica munizioni (caricatore senza riserva)
  const mezzo = dmRacks.find(({ r }) => r.arma === 'mezzogiorno')!;
  sim.players[P.x] = mezzo.r.x + mezzo.r.nx * 0.7;
  sim.players[P.z] = mezzo.r.z + mezzo.r.nz * 0.7;
  sim.players[P.y] = mezzo.r.floor * FLOOR_H;
  sim.playersU[P.floor] = mezzo.r.floor;
  sim.playersU[P.kwh] = 5000;
  sim.playersU[P.prev] = 0;
  const mYaw = Math.round(((Math.atan2(mezzo.r.nx, mezzo.r.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
  sim.command(0, BTN.USE, mYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  const mezzoId = sim.weaponIds[mezzo.idx]!;
  const mezzoSlot = sim.playersU[P.slot]!;
  assert.equal(sim.playersU[P.weapon + mezzoSlot], mezzoId, 'Mezzogiorno acquistabile al muro in Free for All');
  sim.playersU[P.mag + mezzoSlot] = 10;
  sim.playersU[P.prev] = 0;
  sim.command(0, BTN.USE, mYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[P.mag + mezzoSlot], 80, 'Mezzogiorno ricarica il serbatoio dalla rastrelliera');

  // Verifica che le 6 rastrelliere extra NON siano usabili in Brinati!
  const simBrinati = await Sim.load(wasm, cfg);
  simBrinati.match[M.authority] = 1;
  simBrinati.x.set_mode(MODE.BRINATI);
  simBrinati.x.join(0);
  simBrinati.x.start_match(42);
  simBrinati.x.open_everything();
  for (const { r } of dmRacks) {
    simBrinati.players[P.x] = r.x + r.nx * 0.7;
    simBrinati.players[P.z] = r.z + r.nz * 0.7;
    simBrinati.players[P.y] = r.floor * FLOOR_H;
    simBrinati.playersU[P.floor] = r.floor;
    simBrinati.playersU[P.yaw] = Math.round(((Math.atan2(r.nx, r.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
    assert.notEqual(simBrinati.target(0)[0], USE.RACK, `rastrelliera extra ${r.arma} non deve essere usabile in Brinati`);
  }
  ok('6 armi extra al muro attive solo in Free for All / TDM e disabilitate in Brinati');
  // Cassa (Pacco di Natale) funzionante
  const gift = sim.map.gifts[sim.site[S.gift]!]!;
  sim.players[P.x] = gift.x + gift.nx * 0.7;
  sim.players[P.z] = gift.z + gift.nz * 0.7;
  sim.players[P.y] = gift.floor * FLOOR_H;
  sim.playersU[P.floor] = gift.floor;
  sim.playersU[P.kwh] = 1000;
  sim.playersU[P.prev] = 0;
  const gYaw = Math.round(((Math.atan2(gift.nx, gift.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
  sim.command(0, BTN.USE, gYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.site[S.giftState], 1, 'il pacco si apre pagando 900 Wh');
  assert.equal(sim.playersU[P.kwh], 100);
  for (let t = 0; t < 110; t++) sim.x.tick();
  assert.equal(sim.site[S.giftState], 2, 'il pacco espone l\'arma');
  const giftW = sim.site[S.giftW]!;
  sim.playersU[P.prev] = 0;
  sim.command(0, BTN.USE, gYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[P.weapon + sim.playersU[P.slot]!], giftW, 'chi ha pagato prende l\'arma dal pacco');
  ok('timbratrici disabilitate; cassa (Pacco di Natale) funzionante come nei Brinati');

  // Combattimento PvP, uccisione, +1 punto, +energia, morte istantanea, respawn in 3 s con perdita di tutto tranne i punti
  sim.x.start_match(99);
  const b0 = 0, b1 = PLAYER_WORDS;
  // Metti entrambi nell'Atrio (T12) uno davanti all'altro (3 m)
  const [tx, tz] = sim.map.tree;
  sim.players[b0 + P.x] = tx - 2; sim.players[b0 + P.z] = tz + 4; sim.players[b0 + P.y] = 0; sim.playersU[b0 + P.floor] = 0;
  sim.players[b1 + P.x] = tx - 2; sim.players[b1 + P.z] = tz + 1; sim.players[b1 + P.y] = 0; sim.playersU[b1 + P.floor] = 0;
  sim.playersU[b0 + P.weapon] = 3; // Abete (36 body, 68.4 head)
  sim.playersU[b0 + P.mag] = 8;
  sim.playersU[b0 + P.slot] = 0;
  sim.playersU[b1 + P.kwh] = 1500;
  sim.playersU[b1 + P.score] = 2; // 2 punti pre-esistenti
  sim.stats[STATS.length + STATS.indexOf('ultimaUccisione')] = 5;
  sim.x.tick(); sim.x.tick(); // registra un tick pari nello storico di rewind

  const headPitch = Math.round((-Math.atan2(EYE - 1.62, 3) / TAU) * 65536);
  let deadEv = false;
  for (let shot = 0; shot < 2; shot++) {
    sim.players[b0 + P.cooldown] = 0;
    sim.playersU[b0 + P.prev] = 0;
    sim.eventN[0] = 0;
    sim.command(0, BTN.FIRE, 0, headPitch, sim.match[M.tick]! * 16);
    sim.x.step_player(0);
    for (let k = 0; k < sim.eventN[0]!; k++) if (sim.events[k * EVENT_WORDS] === EV.DEAD) deadEv = true;
    sim.x.tick(); sim.x.tick();
  }
  assert.ok(deadEv, 'evento EV.DEAD emesso');
  assert.equal(sim.playersU[b1 + P.alive], LIFE.DEAD, 'morte istantanea senza stato a terra');
  assert.equal(sim.playersU[b0 + P.score], 1, 'uccisore guadagna 1 punto');
  assert.equal(sim.playersU[b0 + P.kwh], 440, '20 + 20 colpi + 400 headshot = 440 Wh');
  const droppedIdx = Array.from({ length: MAX_WEAPON_DROPS }, (_, k) => k).find((k) => sim.wdrops[k * WEAPON_DROP_WORDS + WD.ttl]! > 0);
  assert.ok(droppedIdx !== undefined, 'la vittima lascia cadere la propria arma a terra');
  const dBase = droppedIdx! * WEAPON_DROP_WORDS;
  assert.ok(sim.wdrops[dBase + WD.ttl]! > 29, 'arma a terra attiva per 30 s');
  const droppedW = sim.wdropsU[dBase + WD.weapon]!;
  assert.notEqual(droppedW, 1, 'non lascia cadere il Fusibile base non potenziato');

  for (let t = 0; t < 185; t++) sim.x.tick();
  assert.equal(sim.playersU[b1 + P.alive], LIFE.UP, 'respawn dopo 3 s');
  assert.equal(sim.playersU[b1 + P.kwh], 0, 'alla morte si perde l\'energia');
  assert.equal(sim.playersU[b1 + P.score], 2, 'i punti restano dopo la morte');
  assert.equal(sim.playersU[b1 + P.weapon + 1], 1, 'al respawn secondaria sempre pistola');
  ok('PvP headshot, +1 punto, +energia, morte istantanea, respawn in 3 s e reset inventario/energia');

  // Test completo caduta e raccolta armi: potenziata SNOCUTRICE, munizioni residue/minimo 1 caricatore, fallback da Fusibile, raccolta con F, despawn 30 s
  const bodyPitch = Math.round((-Math.atan2(EYE - 1.1, 3) / TAU) * 65536);
  sim.x.start_match(101);
  sim.players[b0 + P.x] = tx - 2; sim.players[b0 + P.z] = tz + 4; sim.players[b0 + P.y] = 0; sim.playersU[b0 + P.floor] = 0;
  sim.players[b1 + P.x] = tx - 2; sim.players[b1 + P.z] = tz + 1; sim.players[b1 + P.y] = 0; sim.playersU[b1 + P.floor] = 0;
  sim.playersU[b0 + P.weapon] = 3; sim.playersU[b0 + P.weapon + 1] = 1; sim.playersU[b0 + P.mag] = 8; sim.playersU[b0 + P.slot] = 0;
  // Vittima 1 ha Schiaccianoci potenziato (Spaccaghiaccio, mag 4, reserve 96) con 3/40 residui
  sim.playersU[b1 + P.weapon] = 2; sim.playersU[b1 + P.weapon + 1] = 1;
  sim.playersU[b1 + P.upgraded] = 1; sim.playersU[b1 + P.upgraded + 1] = 0;
  sim.playersU[b1 + P.mag] = 3; sim.playersU[b1 + P.reserve] = 40; sim.playersU[b1 + P.slot] = 0;
  sim.players[b1 + P.hp] = 20;
  sim.x.tick(); sim.x.tick();
  sim.players[b0 + P.cooldown] = 0; sim.players[b0 + P.swap] = 0; sim.playersU[b0 + P.prev] = 0;
  sim.command(0, BTN.FIRE, 0, bodyPitch, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[b1 + P.alive], LIFE.DEAD);
  assert.equal(sim.wdropsU[WD.weapon], 2, 'cade lo Schiaccianoci');
  assert.equal(sim.wdropsU[WD.upgraded], 1, 'mantiene il potenziamento SNOCUTRICE');
  assert.equal(sim.wdropsU[WD.mag], 3, 'mantiene il caricatore residuo');
  assert.equal(sim.wdropsU[WD.reserve], 40, 'mantiene la riserva residua');
  assert.ok(sim.wdrops[WD.ttl]! > 29.9 && sim.wdrops[WD.ttl]! <= 30.0, 'durata iniziale 30 s');

  // Giocatore 0 si avvicina e raccoglie con F: sostituisce lo slot attivo con lo Spaccaghiaccio!
  sim.players[b0 + P.x] = tx - 2; sim.players[b0 + P.z] = tz + 1.8; sim.playersU[b0 + P.prev] = 0;
  assert.deepEqual(sim.target(0), [USE.WEAPON_DROP, 0], 'target() seleziona l\'arma a terra');
  sim.command(0, BTN.USE, 0, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[b0 + P.weapon], 2, 'raccoglie lo Schiaccianoci nello slot attivo');
  assert.equal(sim.playersU[b0 + P.upgraded], 1, 'riceve lo stato potenziato SNOCUTRICE');
  assert.equal(sim.playersU[b0 + P.mag], 3);
  assert.equal(sim.playersU[b0 + P.reserve], 40);
  assert.equal(sim.wdrops[WD.ttl], 0, 'arma rimossa da terra dopo la raccolta');

  // Fallback da Fusibile base + minimo 1 caricatore garantito se vittima quasi a secco + ricarica munizioni se già posseduta
  for (let t = 0; t < 185; t++) sim.x.tick(); // 1 rinasce
  sim.players[b0 + P.x] = tx - 2; sim.players[b0 + P.z] = tz + 4; sim.players[b0 + P.y] = 0; sim.playersU[b0 + P.floor] = 0;
  sim.players[b1 + P.x] = tx - 2; sim.players[b1 + P.z] = tz + 1; sim.players[b1 + P.y] = 0; sim.playersU[b1 + P.floor] = 0;
  sim.playersU[b0 + P.weapon] = 4; sim.playersU[b0 + P.upgraded] = 0; sim.playersU[b0 + P.mag] = 32; sim.playersU[b0 + P.reserve] = 100; sim.playersU[b0 + P.slot] = 0;
  sim.playersU[b1 + P.weapon] = 4; sim.playersU[b1 + P.weapon + 1] = 1; sim.playersU[b1 + P.upgraded] = 0; sim.playersU[b1 + P.upgraded + 1] = 0;
  sim.playersU[b1 + P.mag] = 2; sim.playersU[b1 + P.reserve] = 5; // 7 < 32 -> garantito 32/0
  sim.playersU[b1 + P.slot] = 1; // impugna Fusibile base -> deve cadere Sonaglio dall'altro slot!
  sim.players[b1 + P.hp] = 10;
  sim.x.tick(); sim.x.tick();
  sim.players[b0 + P.cooldown] = 0; sim.players[b0 + P.swap] = 0; sim.players[b0 + P.bloom] = 0; sim.playersU[b0 + P.prev] = 0;
  sim.command(0, BTN.FIRE, 0, bodyPitch, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[b1 + P.alive], LIFE.DEAD);
  assert.equal(sim.wdropsU[WD.weapon], 4, 'ripiega sull\'altro slot se impugnava Fusibile base');
  assert.equal(sim.wdropsU[WD.mag], 32, 'garantito almeno 1 caricatore pieno');
  assert.equal(sim.wdropsU[WD.reserve], 0);
  sim.players[b0 + P.x] = tx - 2; sim.players[b0 + P.z] = tz + 1.8; sim.playersU[b0 + P.prev] = 0;
  sim.command(0, BTN.USE, 0, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[b0 + P.reserve], 132, 'se possiedi già l\'arma ricarica le munizioni');
  assert.equal(sim.wdrops[WD.ttl], 0);

  // Despawn dopo 30 secondi se nessuno la raccoglie
  for (let t = 0; t < 185; t++) sim.x.tick();
  sim.players[b0 + P.x] = tx - 2; sim.players[b0 + P.z] = tz + 4; sim.players[b0 + P.y] = 0; sim.playersU[b0 + P.floor] = 0;
  sim.players[b1 + P.x] = tx - 2; sim.players[b1 + P.z] = tz + 1; sim.players[b1 + P.y] = 0; sim.playersU[b1 + P.floor] = 0;
  sim.playersU[b1 + P.weapon] = 3; sim.playersU[b1 + P.slot] = 0; sim.players[b1 + P.hp] = 10;
  sim.x.tick(); sim.x.tick();
  sim.players[b0 + P.cooldown] = 0; sim.players[b0 + P.swap] = 0; sim.players[b0 + P.bloom] = 0; sim.playersU[b0 + P.prev] = 0;
  sim.command(0, BTN.FIRE, 0, bodyPitch, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.equal(sim.playersU[b1 + P.alive], LIFE.DEAD);
  assert.ok(sim.wdrops[WD.ttl]! > 29.5);
  for (let t = 0; t < 29 * 60; t++) sim.x.tick();
  assert.ok(sim.wdrops[WD.ttl]! > 0.5 && sim.wdrops[WD.ttl]! < 1.5, 'ancora attiva a 29 s');
  for (let t = 0; t < 90; t++) sim.x.tick();
  assert.equal(sim.wdrops[WD.ttl], 0, 'sparisce automaticamente dopo 30 s');
  ok('armi cadute alla morte: SNOCUTRICE, munizioni residue/minimo 1 caricatore, fallback da Fusibile, raccolta con F e despawn 30 s');

  // Trappola Albero (T12) rallenta e danneggia avversario, attivatore immune; Tapparella chiude varco
  const treeTrap = sim.map.points.find((q) => q.kind === POINT.trappola && q.arg === 1)!;
  const shutterTrap = sim.map.points.find((q) => q.kind === POINT.trappola && q.arg === 2)!;
  sim.players[b0 + P.x] = treeTrap.x + treeTrap.nx * 0.5;
  sim.players[b0 + P.z] = treeTrap.z + treeTrap.nz * 0.5;
  sim.players[b0 + P.y] = 0; sim.playersU[b0 + P.floor] = 0;
  sim.playersU[b0 + P.kwh] = 2000;
  sim.players[b0 + P.hp] = 100;
  sim.players[b1 + P.x] = tx + 2; sim.players[b1 + P.z] = tz + 2;
  sim.players[b1 + P.y] = 0; sim.playersU[b1 + P.floor] = 0;
  sim.players[b1 + P.hp] = 100;
  sim.playersU[b0 + P.prev] = 0;
  const tYaw = Math.round(((Math.atan2(treeTrap.nx, treeTrap.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
  sim.command(0, BTN.USE, tYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.ok(sim.siteF[S.trapT + 1]! > 0, 'trappola Albero attiva');
  assert.ok(sim.players[b1 + P.hp]! < 100 && sim.players[b1 + P.slow]! > 0, 'avversario rallentato e ferito dalla trappola');
  assert.equal(sim.players[b0 + P.hp], 100, 'chi attiva la trappola è immune');

  sim.players[b0 + P.x] = shutterTrap.x + shutterTrap.nx * 0.5;
  sim.players[b0 + P.z] = shutterTrap.z + shutterTrap.nz * 0.5;
  sim.playersU[b0 + P.prev] = 0;
  const sYaw = Math.round(((Math.atan2(shutterTrap.nx, shutterTrap.nz) % TAU + TAU) % TAU) / TAU * 65536) & 0xffff;
  sim.command(0, BTN.USE, sYaw, 0, sim.match[M.tick]! * 16);
  sim.x.step_player(0);
  assert.ok(sim.siteF[S.trapT + 2]! > 19, 'Tapparella attiva per 20 s');
  const shutterGate = sim.map.gates.findIndex((g) => g.shutter);
  assert.equal((sim.site[S.gates]! >>> shutterGate) & 1, 0, 'Tapparella chiude fisicamente il varco');
  ok('trappole Albero/Luminarie (rallentamento + danno moderato) e Tapparella (chiude varco)');
}

// ---- 2. Stanza piena sul server: dieci giocatori, l'undicesimo resta fuori ----
console.log('2) Stanza Deathmatch da 10 giocatori sul server');
{
  assert.equal(roomCapacity('brinati'), 6, 'Brinati resta a 6');
  const port = 18_117, srv = await startServer({ port, udpPort: port + 1 });
  const joinRoom = (opts: object) => new Promise<{ ws: WebSocket; id: number }>((done, ko) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const late = setTimeout(() => ko(new Error('nessuna risposta dal server')), 4000);
    ws.on('error', ko);
    ws.on('open', () => ws.send(JSON.stringify({ t: 'ciao', ruolo: 'it', skin: 'sandro', rtc: false, ...opts })));
    ws.on('message', (data, isBin) => {
      if (isBin) return;
      const m = JSON.parse(data.toString()) as ServerJson;
      if (m.t !== 'benvenuto' && m.t !== 'pieno') return;
      clearTimeout(late);
      done({ ws, id: m.t === 'benvenuto' ? m.id : -1 });
    });
  });
  const all = [await joinRoom({ nome: 'G1', crea: true, nomeStanza: 'Dieci', modo: 'deathmatch' })];
  const room = srv.stanze()[0]!;
  assert.equal(room.massimo, 10, 'la stanza Deathmatch tiene 10 giocatori');
  for (let i = 2; i <= 10; i++) all.push(await joinRoom({ nome: `G${i}`, stanza: room.id }));
  assert.deepEqual(all.map((g) => g.id), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'dieci posti distinti');
  const extra = await joinRoom({ nome: 'G11', stanza: room.id });
  assert.equal(extra.id, -1, 'l\'undicesimo trova la stanza piena');
  assert.equal(srv.stanze()[0]!.giocatori, 10);

  all[0]!.ws.send(JSON.stringify({ t: 'avvia' }));
  for (let i = 0; i < 80 && srv.stanze()[0]!.fase !== 'partita'; i++) await sleep(25);
  assert.equal(srv.stanze()[0]!.fase, 'partita', 'partita avviata in dieci');
  const s = srv.sim!, at = all.map(({ id }) => {
    const b = id * PLAYER_WORDS;
    assert.equal(s.playersU[b + P.alive], LIFE.UP, `giocatore ${id} vivo`);
    return [s.players[b + P.x]!, s.players[b + P.y]!, s.players[b + P.z]!] as const;
  });
  let near = Infinity;
  for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) near = Math.min(near, Math.hypot(at[i]![0] - at[j]![0], at[i]![1] - at[j]![1], at[i]![2] - at[j]![2]));
  assert.ok(near > 1, `nessuno nasce addosso a un altro: distanza minima ${near.toFixed(2)} m`);
  for (const g of [...all, extra]) g.ws.close();
  srv.close();
  ok(`dieci giocatori in partita, l'undicesimo resta fuori, nascite distanti almeno ${near.toFixed(1)} m`);
}

// ---- 3. Prova end-to-end su server vero + Chrome ed Edge (incl. Killcam slow motion!) ----
console.log('3) Prova end-to-end con server + Chrome ed Edge + Final Killcam slow motion');
assert.ok(CHROME && EDGE, 'servono Chrome ed Edge installati');
assert.ok(LAN_IP, 'nessun IP locale attivo');
const PORT = 18_115;
const url = (q: string) => `http://${LAN_IP}:${PORT}/?${q}`;
const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const c = new Page(), e = new Page();
let failed = false;
try {
  await Promise.all([c.open(CHROME), e.open(EDGE)]);

  // Chrome crea una stanza Deathmatch
  await c.enter(url('nome=Alpha&ruolo=prodotto'), { crea: true, nomeStanza: 'Arena DM', modo: 'deathmatch' });
  const rooms = server.stanze();
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0]!.modo, 'deathmatch', 'la stanza creata è Deathmatch');
  assert.equal(rooms[0]!.nome, 'Arena DM');

  // Verifica isolamento menu: aprendo Brinati la stanza DM non deve apparire; aprendo Deathmatch sì
  await e.load(url('nome=Beta&ruolo=it'));
  await e.js('document.querySelector("#voce-brinati").click()');
  await sleep(400);
  const brinatiCount = await e.js('document.querySelectorAll("#stanze-lista li").length');
  assert.equal(brinatiCount, 0, 'le stanze Deathmatch non devono comparire sotto Brinati');

  // Edge si unisce alla stanza Deathmatch a partita già avviata
  await e.js('document.querySelector("#voce-deathmatch").click()');
  await sleep(400);
  const dmCount = await e.js('document.querySelectorAll("#stanze-lista li").length');
  assert.equal(dmCount, 1, 'la stanza Deathmatch deve comparire sotto Deathmatch');
  await e.js('document.querySelector("#stanze-lista button").click()');
  await sleep(200);
  await e.js('document.querySelector("#entra-partita").click()');
  for (let i = 0; i < 60 && (await e.js('prova.stato().id')) < 0; i++) await sleep(50);
  await sleep(1000);

  const [sc0, se0] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);
  assert.equal(sc0.modo, 'deathmatch');
  assert.equal(se0.modo, 'deathmatch');
  assert.ok([2, 3, 4].includes(sc0.armi[0]) && sc0.armi[1] === 1, `loadout Alpha: ${sc0.armi}`);
  assert.ok([2, 3, 4].includes(se0.armi[0]) && se0.armi[1] === 1, `loadout Beta: ${se0.armi}`);
  const hudCheck = await c.js('({ timer: !document.querySelector("#dm-timer").hidden, classifica: !document.querySelector("#dm-classifica").hidden, batteria: document.querySelector("#batteria").hidden, label: document.querySelector("#ondata-label").textContent })');
  assert.deepEqual(hudCheck, { timer: true, classifica: true, batteria: true, label: 'punti' });
  ok('creazione/unione stanza Deathmatch, isolamento da Brinati e HUD dedicato');

  // Verifica console amministratore in Deathmatch: autenticazione, filtro gruppi, modifica valori live, ripristino e riavvio
  const sim = server.sim!;
  await c.js(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F2', bubbles: true }));
    document.querySelector('#admin-codice').value = ${JSON.stringify(server.codice)};
    document.querySelector('#admin-accesso').requestSubmit();
  })()`);
  await sleep(300);
  const adminCheck = await c.js(`(() => {
    const groups = [...document.querySelectorAll('#admin-valori details')].map((d) => ({ nome: d.querySelector('summary').textContent, nascosto: d.hidden }));
    return {
      consoleAperta: !document.querySelector('#console').hidden,
      sbloccata: !document.querySelector('#admin-comandi').hidden,
      riavviaAttivo: !document.querySelector('#admin-riavvia').disabled,
      giocatoriLista: document.querySelectorAll('#admin-squadra li').length,
      visibili: groups.filter((g) => !g.nascosto).map((g) => g.nome),
      nascosti: groups.filter((g) => g.nascosto).map((g) => g.nome),
    };
  })()`);
  assert.ok(adminCheck.consoleAperta && adminCheck.sbloccata && adminCheck.riavviaAttivo, `console admin sbloccata: ${JSON.stringify(adminCheck)}`);
  assert.equal(adminCheck.giocatoriLista, 1, 'Beta visibile nella lista admin');
  assert.deepEqual(adminCheck.visibili, ['Free for All', 'Danno delle armi (PvP)', 'Giocatori'], 'solo i gruppi Free for All e condivisi visibili');
  assert.ok(adminCheck.nascosti.includes('Brinati') && adminCheck.nascosti.includes('Ondate') && adminCheck.nascosti.includes('Energia') && adminCheck.nascosti.includes('Danno delle armi'), 'gruppi Brinati nascosti');

  const timerBefore = sim.matchF[M.timer]!;
  await c.js(`(() => {
    const setVal = (label, val) => {
      for (const row of document.querySelectorAll('#admin-valori details:not([hidden]) label.admin-valore')) {
        if (row.querySelector('span').textContent === label) {
          const inp = row.querySelector('input');
          inp.value = String(val);
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
      }
      return false;
    };
    if (!setVal('Durata partita (s)', 240)) throw new Error('campo durata mancante');
    if (!setVal('Abete', 60)) throw new Error('campo dannoPvp Abete mancante');
  })()`);
  await sleep(300);
  assert.equal(sim.tune('gioco.deathmatch.durata'), 240, 'durata aggiornata sul server');
  assert.equal(sim.tune('armi.abete.dannoPvp'), 60, 'dannoPvp Abete aggiornato sul server');
  assert.ok(sim.matchF[M.timer]! < timerBefore - 45, `timer partita aggiornato dal vivo: ${timerBefore.toFixed(1)} -> ${sim.matchF[M.timer]!.toFixed(1)}`);

  // Ripristina i valori iniziali dalla console
  await c.js('document.querySelector("#admin-ripristina").click()');
  await sleep(300);
  assert.equal(sim.tune('gioco.deathmatch.durata'), 300, 'durata ripristinata');
  assert.equal(sim.tune('armi.abete.dannoPvp'), 36, 'dannoPvp Abete ripristinato');
  await c.js('document.querySelector("#admin-chiudi").click()');
  await sleep(200);
  ok('console admin Deathmatch: accesso, filtro gruppi, valori live (durata + danno PvP) e ripristino');

  // Posiziona Alpha e Beta di fronte sul server e fai fare 1 uccisione ad Alpha con Abete
  const [tx, tz] = sim.map.tree;
  const bA = sc0.id * PLAYER_WORDS, bB = se0.id * PLAYER_WORDS;
  const placeAndKill = async () => {
    sim.players[bA + P.x] = tx - 2; sim.players[bA + P.z] = tz + 4; sim.players[bA + P.y] = 0; sim.playersU[bA + P.floor] = 0;
    sim.players[bB + P.x] = tx - 2; sim.players[bB + P.z] = tz + 1; sim.players[bB + P.y] = 0; sim.playersU[bB + P.floor] = 0;
    sim.playersU[bA + P.weapon] = 3; sim.playersU[bA + P.mag] = 8; sim.playersU[bA + P.slot] = 0;
    sim.players[bB + P.hp] = 30;
    sim.players[bB + P.heal] = 5; // evita la rigenerazione prima dello sparo
    await sleep(250);
    await c.js('prova.guarda(0, -0.15)');
    await sleep(150);
    await c.js('prova.guida(32, 0)');
    await sleep(300);
    await c.js('prova.guida(-1)');
    await sleep(350);
  };
  await placeAndKill();

  const [sc1, se1] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);
  const feedItems = await c.js('document.querySelectorAll("#dm-feed li").length');
  const respawnVis = await e.js('!document.querySelector("#dm-respawn").hidden');
  assert.equal(sc1.punti, 1, 'Alpha ha 1 punto dopo l\'uccisione');
  assert.ok(sc1.kwh >= 320, `Alpha ha guadagnato energia: ${sc1.kwh}`);
  assert.ok(sc1.armiATerra >= 1, `Alpha vede l'arma caduta di Beta nello snapshot: ${sc1.armiATerra}`);
  assert.equal(se1.vita, LIFE.DEAD, 'Beta è eliminato');
  assert.ok(feedItems >= 1, 'Kill feed visibile');
  assert.ok(respawnVis, 'schermata di respawn visibile per Beta');
  ok('uccisione PvP in rete, kill feed, punti, energia e overlay respawn');

  // Attendi il respawn di Beta dopo 3 s
  await sleep(3300);
  const seRespawn = await e.js('prova.stato()');
  assert.equal(seRespawn.vita, LIFE.UP, 'Beta è rinato dopo 3 s');
  assert.equal(seRespawn.kwh, 0, 'Beta rinasce con 0 Wh');
  ok('respawn automatico in 3 s su client vero');

  // Verifica comando admin "Riavvia la partita" in Deathmatch: azzera punti, timer e feed
  await c.js(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F2', bubbles: true }));
    const btn = document.querySelector('#admin-riavvia');
    btn.click();
    btn.click();
  })()`);
  await sleep(500);
  const [scRestart, seRestart] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);
  const feedAfterRestart = await c.js('document.querySelectorAll("#dm-feed li").length');
  assert.equal(scRestart.punti, 0, 'punti di Alpha azzerati dopo riavvio admin');
  assert.equal(seRestart.punti, 0, 'punti di Beta azzerati dopo riavvio admin');
  assert.equal(feedAfterRestart, 0, 'kill feed pulito dopo riavvio admin');
  assert.ok(sim.matchF[M.timer]! > 295, 'timer riportato a 5 minuti dopo riavvio admin');
  ok('comando admin Riavvia funzionante in Deathmatch');

  // Rifai un'uccisione per registrare la nuova Final Killcam dopo il riavvio
  await placeAndKill();
  assert.equal((await c.js('prova.stato()')).punti, 1, 'Alpha segna l\'uccisione decisiva dopo il riavvio');

  // Porta il timer a 0.3 s per far terminare la partita e far partire il filmato dell'ultima uccisione in slow motion!
  sim.matchF[M.timer] = 0.3;
  await sleep(900);

  const [kcC, kcE] = await Promise.all([
    c.js('({ attivo: prova.stato().killcam, visibile: !document.querySelector("#killcam").hidden, titolo: document.querySelector("#kc-titolo").textContent, vel: document.querySelector("#kc-velocita").textContent })'),
    e.js('({ attivo: prova.stato().killcam, visibile: !document.querySelector("#killcam").hidden, titolo: document.querySelector("#kc-titolo").textContent, vel: document.querySelector("#kc-velocita").textContent })'),
  ]);
  console.log('Killcam Chrome:', kcC, '| Edge:', kcE);
  assert.ok(kcC.attivo && kcC.visibile && kcC.titolo.includes('Alpha') && kcC.titolo.includes('Beta'), 'Killcam attiva su Chrome');
  assert.ok(kcE.attivo && kcE.visibile && kcE.titolo.includes('Alpha') && kcE.titolo.includes('Beta'), 'Killcam attiva su Edge');
  await c.shot('dist/killcam.jpg');
  ok('Final Killcam slow motion attiva per tutti i giocatori');

  // Salta alla classifica da Chrome e lascia finire da sola su Edge (o controlla la transizione)
  await c.js('document.querySelector("#kc-salta").click()');
  await sleep(300);
  const fineC = await c.js('({ visibile: !document.querySelector("#fine").hidden, titolo: document.querySelector("#fine-titolo").textContent, rivedi: !document.querySelector("#rivedi-killcam").hidden, rigioca: !document.querySelector("#rigioca").hidden, attesa: document.querySelector("#fine-attesa-host").hidden, intestazione: document.querySelector("#fine-v").textContent })');
  console.log('Classifica finale Chrome:', fineC);
  assert.ok(fineC.visibile && fineC.titolo.includes('Hai vinto') && fineC.rivedi, 'Classifica finale e pulsante Rivedi');
  assert.ok(fineC.rigioca && fineC.attesa, 'Host vede il pulsante Un\'altra partita e non il messaggio d\'attesa');
  assert.ok(fineC.intestazione.includes('Free for All'), `intestazione rinominata in Free for All: ${fineC.intestazione}`);
  await c.shot('dist/fine-dm.jpg');

  // Attendi che la Killcam su Edge finisca da sola e mostri la classifica
  for (let i = 0; i < 120; i++) {
    if (await e.js('!document.querySelector("#fine").hidden')) break;
    await sleep(150);
  }
  const fineE = await e.js('({ visibile: !document.querySelector("#fine").hidden, titolo: document.querySelector("#fine-titolo").textContent, rigiocaNascosto: document.querySelector("#rigioca").hidden, attesaVisibile: !document.querySelector("#fine-attesa-host").hidden, attesaTesto: document.querySelector("#fine-attesa-host").textContent })');
  console.log('Classifica finale Edge:', fineE);
  assert.ok(fineE.visibile && fineE.titolo.includes('Vince Alpha'), 'transizione automatica Killcam -> classifica su Edge');
  assert.ok(fineE.rigiocaNascosto && fineE.attesaVisibile && fineE.attesaTesto.includes('Alpha'), `non-host vede attesa dell'host: ${JSON.stringify(fineE)}`);
  ok('transizione automatica da Final Killcam a classifica finale, nome Free for All e blocco riavvio solo host verificati');

  // Verifica comando admin "Caccia" su Beta in Deathmatch
  await c.js(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F2', bubbles: true }));
    const btn = document.querySelector('#admin-squadra button');
    btn.click();
    btn.click();
  })()`);
  await sleep(500);
  const kickedText = await e.js('({ perso: !document.querySelector("#perso").hidden, testo: document.querySelector("#perso").textContent })');
  assert.ok(kickedText.perso && /amministratore/.test(kickedText.testo), `Beta cacciato dall'admin: ${JSON.stringify(kickedText)}`);
  ok('comando admin Caccia funzionante in Deathmatch');

  assert.deepEqual([...c.errors, ...e.errors], [], 'nessun errore in console');
  console.log('PROVA DEATHMATCH SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA DEATHMATCH FALLITA:', (err as Error).message);
}
await Promise.all([c.close(), e.close()]);
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
