// Verifica completa dell'accovacciamento e della scivolata (slide):
// 1) Fisica WASM: velocità ridotta (~55%), bonus precisione/bloom, rialzo con scatto/salto, scivolata da scatto + cooldown + slide-cancel con salto
// 2) Hitbox PvP abbassata in Deathmatch (schiva i colpi a 1,62 m, testa esatta a 1,06 m) e posa 3D / sagoma abbassata
// 3) Comandi (Ctrl sx + C secondario, rimappatura, modalità Hold vs Toggle + cancellazione con Scatto/Salto)
// 4) End-to-end in rete con Chrome + Edge: altezza occhi (1,65 m -> 1,05 m -> ~0,90 m in slide), zero correzioni di predizione, sync MATE.CROUCH, toggle UI e headshot PvP da accovacciato.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import ndc from 'node-datachannel';
import { BTN, EYE, EYE_CROUCH, LIFE, M, MODE, P, PLAYER_BONES, PLAYER_WORDS, Sim } from '../packages/sim/sim.ts';
import { MATE } from '../packages/proto/proto.ts';
import { buildCodeMap, CROUCH_CANCEL_BTNS, defaultBindings, rebindAction, resolveButtons } from '../packages/client/comandi.ts';
import { loadConfig, ROOT } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

const ok = (msg: string) => console.log(`  OK  ${msg}`);

// ============================================================================
// 1. COMANDI: Ctrl sx + C secondario, rimappatura e Hold vs Toggle
// ============================================================================
console.log('1) Comandi e opzione Toggle accovacciamento');
{
  const def = defaultBindings();
  assert.equal(def.accovacciati, 'ControlLeft', 'tasto principale = Ctrl sinistro');
  const map = buildCodeMap(def);
  assert.equal(map.get('ControlLeft'), BTN.CROUCH, 'ControlLeft attiva BTN.CROUCH');
  assert.equal(map.get('KeyC'), BTN.CROUCH, 'KeyC secondario attiva BTN.CROUCH');

  const rebound = rebindAction(def, 'accovacciati', 'KeyX');
  assert.equal(rebound.accovacciati, 'KeyX');
  const map2 = buildCodeMap(rebound);
  assert.equal(map2.get('KeyX'), BTN.CROUCH);
  assert.equal(map2.get('KeyC'), undefined, 'rimappando il principale, il secondario predefinito viene liberato');

  assert.equal(resolveButtons(BTN.CROUCH, 0, false, false, false, false) & BTN.CROUCH, BTN.CROUCH, 'Hold: premuto = accovacciato');
  assert.equal(resolveButtons(0, 0, false, false, false, false) & BTN.CROUCH, 0, 'Hold: rilasciato = in piedi');
  assert.equal(resolveButtons(0, 0, false, false, true, true) & BTN.CROUCH, BTN.CROUCH, 'Toggle attivo = accovacciato anche a tasto rilasciato');
  assert.equal(resolveButtons(BTN.CROUCH, 0, false, false, true, false) & BTN.CROUCH, 0, 'Toggle disattivo ignora held');
  assert.equal((CROUCH_CANCEL_BTNS & (BTN.SPRINT | BTN.JUMP)), BTN.SPRINT | BTN.JUMP, 'Scatto e Salto cancellano il toggle accovacciamento');
  ok('Ctrl sx + C secondario, rimappatura e logica Hold/Toggle');
}

// ============================================================================
// 2. CORE WASM: accovacciamento, scivolata, precisione, hitbox PvP e posa 3D
// ============================================================================
console.log('2) Fisica WASM: accovacciamento, scivolata, precisione, hitbox PvP e animazione 3D');
{
  const cfg = loadConfig();
  const wasm = readFileSync(path(ROOT, 'dist', 'sim.wasm'));
  const sim = await Sim.load(wasm, cfg);
  sim.match[M.authority] = 1;
  sim.x.set_mode(MODE.DEATHMATCH);
  sim.x.join(0);
  sim.x.join(1);
  sim.x.start_match(77);

  const b0 = 0, b1 = PLAYER_WORDS;
  const step = (bA = 0, bB = 0, yawA = 0, pitchA = 0) => {
    const view = sim.match[M.tick]! * 16;
    sim.command(0, bA, yawA, pitchA, view);
    sim.command(1, bB, 0, 0, view);
    sim.x.step_player(0);
    sim.x.step_player(1);
    sim.x.tick();
  };
  const place = (slot: number, x: number, z: number) => {
    const b = slot * PLAYER_WORDS;
    sim.players[b + P.x] = x;
    sim.players[b + P.z] = z;
    sim.players[b + P.y] = 0;
    sim.players[b + P.vx] = 0;
    sim.players[b + P.vz] = 0;
    sim.players[b + P.vy] = 0;
    sim.players[b + P.stamina] = 1;
    sim.players[b + P.crouch] = 0;
    sim.players[b + P.slideT] = 0;
    sim.players[b + P.slideCd] = 0;
    sim.playersU[b + P.floor] = 0;
    sim.playersU[b + P.air] = 0;
    sim.playersU[b + P.alive] = LIFE.UP;
  };

  // Area ampia libera nell'Atrio (x = 24..34, z = 12..19)
  place(0, 29, 18);
  place(1, 33, 18);

  // a) Velocità camminata normale vs accovacciato (~55%)
  for (let t = 0; t < 35; t++) step(BTN.FWD);
  const walkSpd = Math.hypot(sim.players[b0 + P.vx]!, sim.players[b0 + P.vz]!);
  assert.ok(Math.abs(walkSpd - cfg.gioco.giocatore.camminata) < 0.25, `velocità in piedi ~4.2 m/s: ${walkSpd}`);

  place(0, 29, 18);
  for (let t = 0; t < 35; t++) step(BTN.FWD | BTN.CROUCH);
  const crouchSpd = Math.hypot(sim.players[b0 + P.vx]!, sim.players[b0 + P.vz]!);
  const expectedCrouch = cfg.gioco.giocatore.camminata * cfg.gioco.giocatore.velocitaAccovacciato;
  assert.ok(sim.players[b0 + P.crouch]! > 0.99, `crouch=1: ${sim.players[b0 + P.crouch]}`);
  assert.ok(Math.abs(crouchSpd - expectedCrouch) < 0.2, `velocità accovacciato ~${expectedCrouch.toFixed(2)} m/s: ${crouchSpd.toFixed(2)}`);
  ok(`velocità in piedi ${walkSpd.toFixed(2)} m/s -> accovacciato ${crouchSpd.toFixed(2)} m/s (${(crouchSpd / walkSpd * 100).toFixed(0)}%)`);

  // b) Bonus precisione/bloom da accovacciato
  sim.playersU[b0 + P.slot] = 0;
  sim.playersU[b0 + P.weapon] = 4; // Sonaglio (ha bloom > 0)
  sim.playersU[b0 + P.mag] = 32;
  sim.players[b0 + P.crouch] = 0;
  sim.players[b0 + P.bloom] = 0;
  sim.players[b0 + P.cooldown] = 0;
  sim.playersU[b0 + P.prev] = 0;
  step(BTN.FIRE);
  const bloomStand = sim.players[b0 + P.bloom]!;

  sim.players[b0 + P.crouch] = 1;
  sim.players[b0 + P.bloom] = 0;
  sim.players[b0 + P.cooldown] = 0;
  sim.playersU[b0 + P.prev] = BTN.CROUCH;
  step(BTN.FIRE | BTN.CROUCH);
  const bloomCrouch = sim.players[b0 + P.bloom]!;
  assert.ok(bloomStand > 0 && bloomCrouch < bloomStand * 0.78, `bloom accovacciato (${bloomCrouch.toFixed(4)}) < in piedi (${bloomStand.toFixed(4)})`);
  ok(`bonus precisione/bloom confermato (${bloomCrouch.toFixed(4)} vs ${bloomStand.toFixed(4)}, ${(bloomCrouch / bloomStand * 100).toFixed(0)}%)`);

  // c) Scatto da accovacciato rialza automaticamente; accovacciarsi durante lo scatto attiva la scivolata
  place(0, 29, 18);
  for (let t = 0; t < 20; t++) step(BTN.CROUCH);
  assert.ok(sim.players[b0 + P.crouch]! > 0.95);
  for (let t = 0; t < 35; t++) step(BTN.FWD | BTN.SPRINT);
  assert.ok(sim.players[b0 + P.crouch]! < 0.05 && sim.playersU[b0 + P.running] === 1, 'scattare da accovacciato rialza');
  const stamBeforeSlide = sim.players[b0 + P.stamina]!;

  // Adesso sta scattando verso -Z: premiamo CROUCH -> parte la scivolata!
  place(0, 29, 19);
  sim.players[b0 + P.vz] = -cfg.gioco.giocatore.scatto;
  sim.playersU[b0 + P.running] = 1;
  sim.playersU[b0 + P.prev] = BTN.FWD | BTN.SPRINT;
  step(BTN.FWD | BTN.SPRINT | BTN.CROUCH);
  assert.ok(sim.players[b0 + P.slideT]! > 0.4, `scivolata avviata: slideT=${sim.players[b0 + P.slideT]}`);
  assert.ok(sim.players[b0 + P.stamina]! < stamBeforeSlide, 'scivolata consuma fiato');
  let peakSlideSpd = 0;
  for (let t = 0; t < 10; t++) {
    step(BTN.FWD | BTN.CROUCH);
    peakSlideSpd = Math.max(peakSlideSpd, Math.hypot(sim.players[b0 + P.vx]!, sim.players[b0 + P.vz]!));
  }
  assert.ok(peakSlideSpd > cfg.gioco.giocatore.scatto * 1.05, `picco scivolata (${peakSlideSpd.toFixed(2)}) > scatto (${cfg.gioco.giocatore.scatto})`);
  // Slide-cancel con salto
  step(BTN.JUMP);
  assert.equal(sim.players[b0 + P.slideT], 0, 'salto interrompe la scivolata');
  assert.equal(sim.playersU[b0 + P.air], 1, 'salto stacca da terra');
  ok(`scivolata da scatto (picco ${peakSlideSpd.toFixed(2)} m/s) e slide-cancel con salto`);

  // d) Hitbox PvP abbassata in Deathmatch (testa a 1,62 m mancata da accovacciato, testa a 1,06 m colpita!)
  place(0, 29, 17);
  place(1, 29, 14);
  sim.playersU[b0 + P.weapon] = 3; // Abete (preciso, 0 spread in mira)
  sim.playersU[b0 + P.mag] = 8;
  sim.players[b0 + P.aim] = 1;
  // Prima 1 è in piedi: sparo orizzontale da 0 (occhi a 1,65 m, bersaglio testa a 1,62 m) -> headshot!
  for (let t = 0; t < 4; t++) step(BTN.AIM, 0);
  sim.players[b0 + P.cooldown] = 0;
  sim.playersU[b0 + P.prev] = BTN.AIM;
  step(BTN.AIM | BTN.FIRE, 0, 0, 0);
  assert.equal(sim.shotsU[3], 3, `in piedi: colpo orizzontale a 1,65 m è headshot (kind=${sim.shotsU[3]})`);

  // Ora 1 si accovaccia completamente: stesso colpo orizzontale da 0 in piedi (y=1,65 m) passa SOPRA la testa di 1!
  place(1, 29, 14);
  for (let t = 0; t < 25; t++) step(BTN.AIM, BTN.CROUCH);
  assert.ok(sim.players[b1 + P.crouch]! > 0.99);
  sim.players[b0 + P.cooldown] = 0;
  sim.playersU[b0 + P.prev] = BTN.AIM;
  step(BTN.AIM | BTN.FIRE, BTN.CROUCH, 0, 0);
  assert.ok(sim.shotsU[3]! < 2, `accovacciato: colpo a 1,65 m passa sopra la testa (kind=${sim.shotsU[3]})`);

  // Adesso anche 0 si accovaccia (occhi a 1,05 m): sparo orizzontale colpisce 1 accovacciato ESATTAMENTE in testa (head_y = 1,06 m)!
  for (let t = 0; t < 25; t++) step(BTN.AIM | BTN.CROUCH, BTN.CROUCH);
  assert.ok(sim.players[b0 + P.crouch]! > 0.99);
  sim.players[b0 + P.cooldown] = 0;
  sim.playersU[b0 + P.prev] = BTN.AIM | BTN.CROUCH;
  step(BTN.AIM | BTN.CROUCH | BTN.FIRE, BTN.CROUCH, 0, 0);
  assert.equal(sim.shotsU[3], 3, `entrambi accovacciati (occhi 1,05 m): colpo orizzontale è headshot (kind=${sim.shotsU[3]})`);
  ok('hitbox PvP abbassata coerente con occhi a 1,05 m (schiva colpi alti, headshot a 1,06 m)');

  // e) Animazione 3D (bone testa abbassato con MATE.CROUCH e ancora più basso in scivolata MATE.CROUCH | MATE.RUN)
  const an = sim.anim;
  an.pshow[1] = 1;
  an.px[1] = 29; an.py[1] = 0; an.pz[1] = 14; an.pyaw[1] = 0; an.ppitch[1] = 0; an.pweapon[1] = 3;
  const headY = () => {
    const o = (1 * PLAYER_BONES + 2) * 12; // osso 2 = testa (pivot [0, 1.49, 0])
    return an.pboneMats[o + 4]! * 0 + an.pboneMats[o + 5]! * 1.49 + an.pboneMats[o + 6]! * 0 + an.pboneMats[o + 7]!;
  };
  an.pflags[1] = MATE.HERE;
  for (let k = 0; k < 40; k++) sim.x.animate(1 / 60, 29, 0, 18);
  const hStand = headY();
  an.pflags[1] = MATE.HERE | MATE.CROUCH;
  for (let k = 0; k < 40; k++) sim.x.animate(1 / 60, 29, 0, 18);
  const hCrouch = headY();
  an.pflags[1] = MATE.HERE | MATE.CROUCH | MATE.RUN;
  for (let k = 0; k < 40; k++) sim.x.animate(1 / 60, 29, 0, 18);
  const hSlide = headY();
  assert.ok(hStand - hCrouch > 0.35 && hStand - hCrouch < 0.65, `testa 3D abbassata da accovacciato: ${hStand.toFixed(2)} -> ${hCrouch.toFixed(2)} m`);
  assert.ok(hSlide < hCrouch - 0.08, `testa 3D ancora più bassa in scivolata: ${hSlide.toFixed(2)} < ${hCrouch.toFixed(2)} m`);
  ok(`posa 3D skin abbassata (testa ${hStand.toFixed(2)} -> ${hCrouch.toFixed(2)} -> ${hSlide.toFixed(2)} m in scivolata)`);
}

// ============================================================================
// 3. END-TO-END IN RETE: Chrome + Edge (occhio, slide, toggle UI, sync PvP)
// ============================================================================
assert.ok(CHROME && EDGE && LAN_IP, 'servono Chrome, Edge e un IP locale attivo');
console.log('3) Prova end-to-end Chrome + Edge: accovacciamento, scivolata, toggle UI e PvP in rete');

const PORT = 18_142;
const url = (q: string) => `http://${LAN_IP}:${PORT}/?${q}`;
const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const a = new Page();
const b = new Page();
let failed = false;

try {
  await Promise.all([a.open(CHROME), b.open(EDGE)]);
  await a.enter(url('nome=Alfa&ruolo=prodotto&trasporto=ws'), { crea: true, nomeStanza: 'Prova Crouch', modo: 'deathmatch' });
  await b.enter(url('nome=Beta&ruolo=it&trasporto=ws'), { crea: false, nomeStanza: 'Prova Crouch', modo: 'deathmatch' });
  await sleep(600);

  const infoA = await a.js('(() => { const s = prova.stato(); return { id: s.id, stanza: s.stanza }; })()');
  const infoB = await b.js('(() => { const s = prova.stato(); return { id: s.id, stanza: s.stanza }; })()');
  const sim = server.simOf(infoA.stanza)!;
  const pA = infoA.id * PLAYER_WORDS, pB = infoB.id * PLAYER_WORDS;

  const placeBoth = async (ax: number, az: number, bx: number, bz: number) => {
    sim.players[pA + P.x] = ax; sim.players[pA + P.z] = az; sim.players[pA + P.y] = 0; sim.playersU[pA + P.floor] = 0; sim.playersU[pA + P.alive] = LIFE.UP; sim.players[pA + P.stamina] = 1; sim.players[pA + P.hp] = 100; sim.players[pA + P.slideCd] = 0;
    sim.players[pB + P.x] = bx; sim.players[pB + P.z] = bz; sim.players[pB + P.y] = 0; sim.playersU[pB + P.floor] = 0; sim.playersU[pB + P.alive] = LIFE.UP; sim.players[pB + P.stamina] = 1; sim.players[pB + P.hp] = 100;
    await Promise.all([
      a.js(`prova.vai(${ax}, ${az}, 0); prova.guarda(0, 0);`),
      b.js(`prova.vai(${bx}, ${bz}, 0); prova.guarda(${Math.PI}, 0);`),
    ]);
    await sleep(250);
  };

  // a) Hold accovacciamento su Chrome: occhi scendono da ~1,65 m a ~1,05 m con 0 correzioni di rete
  await placeBoth(29, 18.5, 29, 14.5);
  await a.js('prova.azzera();');
  const stUp = await a.js('prova.stato()');
  assert.ok(Math.abs(stUp.occhio - EYE) < 0.06, `occhi in piedi ~1,65 m: ${stUp.occhio}`);

  await a.js(`prova.guida(${BTN.CROUCH});`);
  await sleep(380);
  const stCrouch = await a.js('prova.stato()');
  assert.ok(stCrouch.accovacciato > 0.95, `accovacciato su client: ${stCrouch.accovacciato}`);
  assert.ok(Math.abs(stCrouch.occhio - EYE_CROUCH) < 0.06, `occhi accovacciato ~1,05 m: ${stCrouch.occhio}`);
  assert.equal(stCrouch.correzioni, 0, `nessuna correzione di predizione accovacciandosi (${stCrouch.correzioni})`);
  ok(`camera abbassata fluidamente (${stUp.occhio.toFixed(2)} m -> ${stCrouch.occhio.toFixed(2)} m) con 0 correzioni di rete`);

  // b) Scivolata su Chrome (scatto avanti -> CROUCH) con 0 correzioni di predizione
  await placeBoth(29, 19.2, 24, 15);
  await a.js(`prova.azzera(); prova.guida(${BTN.FWD | BTN.SPRINT});`);
  await sleep(360);
  await a.js(`prova.guida(${BTN.FWD | BTN.SPRINT | BTN.CROUCH});`);
  await sleep(160);
  const stSlide = await a.js('prova.stato()');
  assert.ok(stSlide.scivolata > 0.15, `scivolata attiva su Chrome: ${stSlide.scivolata}`);
  assert.ok(stSlide.occhio < EYE_CROUCH - 0.05, `occhi ancora più bassi in scivolata: ${stSlide.occhio}`);
  assert.equal(stSlide.correzioni, 0, `nessuna correzione di predizione durante la scivolata (${stSlide.correzioni})`);
  await a.js('prova.guida(-1);');
  await sleep(500);
  ok(`scivolata in rete verificata (occhio ${stSlide.occhio.toFixed(2)} m, 0 correzioni)`);

  // c) Opzione UI "Accovacciamento a toggle" nel menu pausa + tasto C + cancellazione con Spazio
  await a.js(`(() => {
    const chk = document.getElementById('accovaccia-toggle');
    chk.checked = true;
    chk.dispatchEvent(new Event('change'));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyC', bubbles: true }));
  })()`);
  await sleep(350);
  const stToggleOn = await a.js('prova.stato()');
  assert.ok(stToggleOn.accovacciato > 0.95, `toggle con C resta accovacciato dopo keyup (${stToggleOn.accovacciato})`);
  await a.js(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true }));
  })()`);
  await sleep(500);
  const stToggleOff = await a.js('prova.stato()');
  assert.ok(stToggleOff.accovacciato < 0.05, `Spazio rialza e annulla il toggle accovacciamento (${stToggleOff.accovacciato})`);
  ok('opzione UI Accovacciamento a toggle (tasto C + rialzo automatico con Spazio)');

  // d) PvP in rete: Beta accovacciato schiva colpo di Alfa in piedi a 1,65 m, poi Alfa si accovaccia e fa headshot!
  await placeBoth(29, 17.5, 29, 14.5);
  sim.playersU[pA + P.slot] = 0; sim.playersU[pA + P.weapon] = 3; sim.playersU[pA + P.mag] = 8;
  await b.js(`prova.guida(${BTN.CROUCH});`);
  await a.js(`prova.guida(${BTN.AIM});`);
  await sleep(420);
  // Alfa spara dritto orizzontale da in piedi (1,65 m) -> deve passare SOPRA Beta accovacciato!
  await a.js(`prova.guida(${BTN.AIM | BTN.FIRE});`);
  await sleep(100);
  await a.js(`prova.guida(${BTN.AIM});`);
  await sleep(220);
  assert.equal(sim.players[pB + P.hp], 100, `Beta accovacciato schiva il tiro orizzontale alto (hp=${sim.players[pB + P.hp]})`);

  // Ora Alfa si accovaccia (1,05 m) e spara orizzontale -> colpisce Beta accovacciato in testa!
  await a.js(`prova.guida(${BTN.AIM | BTN.CROUCH});`);
  await sleep(360);
  await a.js(`prova.guida(${BTN.AIM | BTN.CROUCH | BTN.FIRE});`);
  await sleep(100);
  await a.js(`prova.guida(${BTN.AIM | BTN.CROUCH});`);
  await sleep(220);
  assert.ok(sim.players[pB + P.hp]! < 50, `Alfa accovacciato colpisce Beta accovacciato in testa (hp=${sim.players[pB + P.hp]})`);
  await Promise.all([a.js('prova.guida(-1);'), b.js('prova.guida(-1);')]);
  ok('PvP in rete: schivata colpi alti da accovacciato e headshot coerente a 1,05 m');

  assert.deepEqual(a.errors, [], 'nessun errore console Chrome');
  assert.deepEqual(b.errors, [], 'nessun errore console Edge');
  console.log('PROVA ACCOVACCIAMENTO E SCIVOLATA SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA ACCOVACCIAMENTO FALLITA:', (err as Error).message);
}
await Promise.all([a.close(), b.close()]);
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
