import { BTN, EV, EYE, MAX_ENEMIES, MAX_PLAYERS, P, PANELS, PHASE, PLAYER_WORDS, replayHash, Sim, ST, TAU, TICK_HZ, USE_RANGE, type Config } from '../sim/sim.ts';
import { CMD_BYTES, INPUT_HEAD, INPUT_REPEAT, MSG, PLAYER_BYTES, readEvents, SnapRing, type RosterEntry } from '../proto/proto.ts';
import { Hands } from './arma.ts';
import { Sound } from './audio.ts';
import { Hud } from './hud.ts';
import { Net } from './net.ts';
import { View } from './scene.ts';

const STEP = 1000 / TICK_HZ;
/** Nemici e compagni mostrati con 4 tick (66 ms) di ritardo, tra due posizioni note. */
const DELAY_TICKS = 4;
const HIST = 256;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const visita = params.has('visita');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const [wasm, config] = await Promise.all([
  fetch('/sim.wasm').then((r) => r.arrayBuffer()),
  fetch('/config.json').then((r) => r.json()) as Promise<Config & { squadra: { id: string; nome: string; colore: string }[] }>,
]);
const sim = await Sim.load(wasm, config, visita);
const canvas = $<HTMLCanvasElement>('vista');
const view = new View(canvas, sim, config.armi, visita, calm);
const hands = new Hands(config.armi.map((a) => a.id), calm);
const sound = new Sound(sim);
const hud = new Hud();

// ---- Opzioni ----

const opt = { sens: 1, fov: 80, volume: 0.8, ...JSON.parse(localStorage.getItem('buio-natale') ?? '{}') as object };
for (const k of ['sens', 'fov', 'volume'] as const) {
  const el = $<HTMLInputElement>(k), out = el.nextElementSibling as HTMLOutputElement;
  el.value = String(opt[k]);
  const apply = () => {
    opt[k] = Number(el.value);
    out.value = k === 'fov' ? `${opt.fov}°` : k === 'volume' ? `${Math.round(opt.volume * 100)}%` : opt.sens.toFixed(2);
    sound.volume = opt.volume;
    localStorage.setItem('buio-natale', JSON.stringify(opt));
  };
  el.addEventListener('input', apply);
  apply();
}

// Risoluzione dinamica: scende se la GPU non regge, risale solo quando c'è margine da un po'.
let scale = 1;
const resize = () => {
  view.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 1.25) * scale);
  hands.camera.aspect = innerWidth / Math.max(1, innerHeight);
  hands.camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();
view.warm(hands);

// ---- Ingresso ----

const role = $<HTMLSelectElement>('ruolo');
for (const r of config.squadra) role.add(new Option(r.nome, r.id));
$<HTMLInputElement>('nome').value = params.get('nome') ?? '';
if (params.has('ruolo')) role.value = params.get('ruolo')!;
if (visita) {
  $('intro').textContent = 'Tutte le porte sono aperte e non c\'è nessun nemico: serve a riconoscere le stanze.';
  for (const id of ['campo-nome', 'campo-ruolo', 'link-visita']) $(id).hidden = true;
  $('entra').textContent = 'Inizia la visita';
}

let net: Net | null = null;
let me = -1;
let base = 0; // dove comincia il mio giocatore nella memoria del core
const names: string[] = [];

function start(id: number): void {
  me = id;
  base = me * PLAYER_WORDS;
  sim.x.join(me);
  $('ingresso').hidden = true;
  $('gioco').hidden = false;
  if (document.pointerLockElement !== canvas) $('pausa').hidden = false;
}

$<HTMLFormElement>('ingresso').addEventListener('submit', (e) => {
  e.preventDefault();
  sound.start();
  if (net || me >= 0) return;
  if (visita) { start(0); hud.show('ondata', false); hud.show('arma', false); return; }
  $('messaggio').textContent = 'Collegamento…';
  net = new Net(`ws://${location.host}`);
  net.onJson = (m) => {
    if (m.t === 'benvenuto') start(m.id);
    else if (m.t === 'squadra') roster(m.giocatori);
    else if (m.t === 'fine') { document.exitPointerLock(); hud.show('pausa', false); hud.summary(m, me); }
    else if (m.t === 'via') { hud.show('fine', false); $('pausa').hidden = document.pointerLockElement === canvas; }
    else if (m.t === 'pieno') { $('messaggio').textContent = 'La squadra è al completo: siete già in quattro.'; net = null; }
  };
  net.onBinary = onBinary;
  net.onClose = () => { if (me >= 0) hud.note('Il server si è spento. Ricarica la pagina quando torna.', 1e9); else $('messaggio').textContent = 'Il server non risponde.'; };
  net.hello($<HTMLInputElement>('nome').value, role.value, params.get('trasporto') !== 'ws');
});
$('rigioca').addEventListener('click', () => { net?.json({ t: 'rigioca' }); void lock(); });

function roster(list: RosterEntry[]): void {
  $('squadra').replaceChildren(...list.map((g) => {
    const r = config.squadra.find((s) => s.id === g.ruolo);
    names[g.id] = g.nome;
    view.color(g.id, r?.colore ?? '#ffffff');
    const li = document.createElement('li');
    li.style.setProperty('--colore', r?.colore ?? '#fff');
    li.textContent = `${g.nome} · ${r?.nome ?? ''}${g.id === me ? ' (tu)' : ''}`; // testo, mai HTML
    return li;
  }));
}

// ---- Comandi ----

const KEYS: Record<string, number> = {
  KeyW: BTN.FWD, ArrowUp: BTN.FWD, KeyS: BTN.BACK, ArrowDown: BTN.BACK, KeyA: BTN.LEFT, ArrowLeft: BTN.LEFT, KeyD: BTN.RIGHT, ArrowRight: BTN.RIGHT,
  ShiftLeft: BTN.SPRINT, ShiftRight: BTN.SPRINT, KeyR: BTN.RELOAD, KeyF: BTN.USE, KeyV: BTN.MELEE, KeyQ: BTN.SWAP,
};
let buttons = 0;
let tapped = 0; // premuto e rilasciato tra due passi: vale comunque
let yaw = visita ? 0 : Math.PI, pitch = 0;
let turnX = 0, turnY = 0, kick = 0;
let auto: { buttons: number; spin: number } | null = null;
let rawMouse = 'non provato';
const press = (b: number) => { buttons |= b; tapped |= b; };

addEventListener('keydown', (e) => {
  if (e.code === 'F3') { e.preventDefault(); $('misure').hidden = !$('misure').hidden; return; }
  if (me < 0 || !KEYS[e.code] || (e.target as HTMLElement).matches?.('input,select')) return;
  if (!e.repeat) press(KEYS[e.code]!);
  e.preventDefault();
});
addEventListener('keyup', (e) => { if (KEYS[e.code]) buttons &= ~KEYS[e.code]!; });
addEventListener('blur', () => { buttons = 0; });
addEventListener('contextmenu', (e) => e.preventDefault());
const locked = () => document.pointerLockElement === canvas;
addEventListener('mousedown', (e) => { if (locked()) press(e.button === 0 ? BTN.FIRE : e.button === 2 ? BTN.AIM : 0); });
addEventListener('mouseup', (e) => { buttons &= ~(e.button === 0 ? BTN.FIRE : e.button === 2 ? BTN.AIM : 0); });
addEventListener('wheel', () => { if (locked()) tapped |= BTN.SWAP; }, { passive: true });
addEventListener('mousemove', (e) => {
  if (!locked()) return;
  const k = 0.0022 * opt.sens * (1 - 0.35 * (me >= 0 ? sim.players[base + P.aim]! : 0));
  yaw -= e.movementX * k;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * k));
  turnX -= e.movementX * k;
  turnY += e.movementY * k;
});
async function lock(): Promise<void> {
  sound.start();
  if (me < 0 || locked()) return;
  try {
    await canvas.requestPointerLock({ unadjustedMovement: true });
    rawMouse = 'mouse grezzo';
  } catch {
    try { await canvas.requestPointerLock(); rawMouse = 'mouse di sistema'; }
    catch (err) { rawMouse = `rifiutato: ${(err as Error).name}`; }
  }
}
canvas.addEventListener('click', () => void lock());
$('riprendi').addEventListener('click', () => void lock());
document.addEventListener('pointerlockchange', () => {
  if (!locked()) buttons = 0;
  if (me >= 0 && $('fine').hidden) $('pausa').hidden = locked();
  $('pausa-titolo').textContent = 'In pausa';
  $('riprendi').textContent = 'Riprendi';
});

// ---- Predizione ----

const pf = sim.players, pu = sim.playersU;
const histB = new Uint16Array(HIST), histYaw = new Uint16Array(HIST), histPitch = new Int16Array(HIST), histView = new Uint32Array(HIST);
/** Nemici visti a ogni comando: ripetendolo si devono urtare quelli, non quelli di adesso. Il posto in più conserva il presente. */
const seen = Array.from({ length: HIST + 1 }, () => ({ x: new Float32Array(MAX_ENEMIES), z: new Float32Array(MAX_ENEMIES), state: new Uint32Array(MAX_ENEMIES) }));
function keepSeen(k: number): void { const s = seen[k]!, v = sim.view; s.x.set(v.x); s.z.set(v.z); s.state.set(v.state); }
function showSeen(k: number): void { const s = seen[k]!, v = sim.view; v.x.set(s.x); v.z.set(s.z); v.state.set(s.state); }
const packet = new Uint8Array(INPUT_HEAD + INPUT_REPEAT * CMD_BYTES);
const packetView = new DataView(packet.buffer);
const own = new Uint8Array(PLAYER_BYTES);
let seq = 0;
let prevX = 0, prevZ = 0;       // posizione al passo precedente, per disegnare tra due passi
let easeX = 0, easeZ = 0;       // correzione residua, assorbita in pochi frame
let corrections = 0, worstCorrection = 0;
let shownTick = 0;              // istante mostrato, in tick del server
let myStep = 0;

function stepLocal(): void {
  seq++;
  if (auto) yaw += auto.spin;
  const h = seq % HIST;
  histB[h] = auto ? auto.buttons : buttons | tapped;
  tapped = 0;
  histYaw[h] = Math.round(((yaw % TAU) + TAU) % TAU / TAU * 65536) & 0xffff;
  histPitch[h] = Math.round(Math.min(1.55, pitch + kick) / TAU * 65536);
  histView[h] = Math.max(0, Math.round(shownTick * 16));
  keepSeen(h);
  prevX = pf[base + P.x]!;
  prevZ = pf[base + P.z]!;
  const shots = pu[base + P.shots]!, reload = pf[base + P.reload]!, swap = pf[base + P.swap]!, melee = pf[base + P.melee]!;
  sim.command(me, histB[h]!, histYaw[h]!, histPitch[h]!, histView[h]!);
  sim.x.step_player(me);
  if (pu[base + P.shots]! > shots) onMyShot();
  if (reload === 0 && pf[base + P.reload]! > 0) { sound.flat('scatto', 0.6, 0.8); }
  if (reload > 0 && pf[base + P.reload] === 0) sound.flat('scatto', 0.8, 1.2);
  if (swap === 0 && pf[base + P.swap]! > 0) sound.flat('scatto', 0.5, 0.6);
  if (melee === 0 && pf[base + P.melee]! > 0) sound.flat('torcia', 0.7);
  myStep += Math.hypot(pf[base + P.x]! - prevX, pf[base + P.z]! - prevZ);
  if (myStep > 1.9) { myStep = 0; sound.flat('passo', 0.22, 0.9 + Math.random() * 0.2); }
  if (!net) return;

  const n = Math.min(INPUT_REPEAT, seq);
  packet[0] = MSG.INPUT;
  packetView.setUint32(1, seq, true);
  packet[5] = n;
  for (let k = 0; k < n; k++) {
    const s = (seq - n + 1 + k) % HIST, o = INPUT_HEAD + k * CMD_BYTES;
    packetView.setUint16(o, histB[s]!, true);
    packetView.setUint16(o + 2, histYaw[s]!, true);
    packetView.setInt16(o + 4, histPitch[s]!, true);
    packetView.setUint32(o + 6, histView[s]!, true);
  }
  net.send(n === INPUT_REPEAT ? packet : packet.slice(0, INPUT_HEAD + n * CMD_BYTES));
}

/** Nello stesso frame del clic: vampata, rinculo, suono e impatto, senza attendere il server. */
function onMyShot(): void {
  const w = config.armi[pu[base + P.weapon + pu[base + P.slot]!]! - 1]!;
  const x = pf[base + P.x]!, z = pf[base + P.z]!;
  kick += w.rinculo * (1 - 0.3 * pf[base + P.aim]!);
  hands.fired(w.rinculo);
  sound.flat(w.id, 0.75, 0.97 + Math.random() * 0.06);
  view.flash(x - Math.sin(yaw) * 0.8, EYE, z - Math.cos(yaw) * 0.8, calm ? 0.5 : 1.3);
  let best = 0;
  for (let k = 0; k < sim.shotN[0]!; k++) {
    const o = k * 5, kind = sim.shotsU[o + 3]!, sx = sim.shots[o]!, sy = sim.shots[o + 1]!, sz = sim.shots[o + 2]!;
    best = Math.max(best, kind);
    if (kind === 1) view.burst(sx, sy, sz, sim.shotN[0]! > 1 ? 2 : 5, 2.2, 0.016, 0.7, 0.8, 0.9, 0.5);
    else if (kind >= 2) view.burst(sx, sy, sz, sim.shotN[0]! > 1 ? 2 : 6, 3, 0.022, 0.75, 0.92, 1, 0.6);
  }
  if (best >= 2) { hud.hit(best === 3 ? 'testa' : 'corpo'); sound.flat(best === 3 ? 'testa' : 'corpo', best === 3 ? 0.4 : 0.5); }
}

// ---- Dal server ----

const ring = new SnapRing();
let lastTick = 0;
let clockOffset = 0;            // tick del server meno orologio locale
let got = 0, missed = 0, bytes = 0, rtt = 0;
/** Generazione dei nemici già caduti: spariscono subito, senza aspettare i 66 ms di ritardo. */
const fallen = new Int8Array(MAX_ENEMIES).fill(-1);

function onBinary(v: DataView): void {
  const type = v.getUint8(0);
  bytes += v.byteLength;
  if (type === MSG.PONG) {
    const t = performance.now() - v.getFloat64(1, true);
    rtt = rtt === 0 ? t : rtt + (t - rtt) * 0.2;
    return;
  }
  if (me < 0) return;
  if (type === MSG.EVENTS) { readEvents(v, onEvent); return; }
  if (type !== MSG.SNAP) return;
  const tick = v.getUint32(1, true);
  if (tick <= lastTick) return; // arrivato in ritardo: ne abbiamo già uno più nuovo
  if (lastTick > 0) missed += (tick - lastTick) / 2 - 1;
  got++;
  lastTick = tick;
  const target = tick - performance.now() / STEP;
  clockOffset = Math.abs(target - clockOffset) > 15 ? target : clockOffset + (target - clockOffset) * 0.1;
  ring.read(v, own, sim.panels);
  reconcile(ring.ack);
}

/** Riparte dallo stato del server e ripete i comandi che non ha ancora elaborato. */
function reconcile(ack: number): void {
  if (seq - ack >= HIST) seq = ack; // scheda sospesa a lungo: si riparte dal server
  const oldX = pf[base + P.x]!, oldZ = pf[base + P.z]!, hp = pf[base + P.hp]!;
  sim.playerBytes[me]!.set(own);
  keepSeen(HIST);
  for (let s = ack + 1; s <= seq; s++) {
    const h = s % HIST;
    showSeen(h);
    sim.command(me, histB[h]!, histYaw[h]!, histPitch[h]!, histView[h]!);
    sim.x.step_player(me);
  }
  showSeen(HIST);
  if (hp <= 0 && pf[base + P.hp]! > 0) { prevX = pf[base + P.x]!; prevZ = pf[base + P.z]!; easeX = easeZ = 0; return; }
  const ex = oldX - pf[base + P.x]!, ez = oldZ - pf[base + P.z]!, err = Math.hypot(ex, ez);
  if (err < 0.001) return;
  corrections++;
  worstCorrection = Math.max(worstCorrection, err);
  prevX -= ex;
  prevZ -= ez;
  if (err < 1) { easeX += ex; easeZ += ez; }
}

function onEvent(kind: number, a: number, b: number, x: number, y: number, z: number): void {
  const mine = a === me, vary = 0.92 + Math.random() * 0.16;
  switch (kind) {
    case EV.SHOT:
      if (!mine) { sound.at(config.armi[b - 1]!.id, x, y, z, 0.6, vary); view.flash(x, y, z, calm ? 0.2 : 0.6); }
      break;
    case EV.HIT: {
      const e = b >>> 24, killed = (b & 2) !== 0;
      if (mine) hud.gain((b >>> 8) & 0xffff);
      if (!killed) break;
      if (sim.view.state[e]) { fallen[e] = sim.view.gen[e]!; x = sim.view.x[e]!; z = sim.view.z[e]!; }
      // Si frantuma: ghiaccio e lampadine, niente sangue.
      view.burst(x, 1, z, 26, 4.2, 0.07, 0.6, 0.78, 0.88, 1.6);
      view.burst(x, 1.2, z, 5, 4, 0.03, 1.8, 0.7, 0.2, 1.4);
      if (mine) { hud.hit('uccisione'); sound.flat('uccisione', 0.55, vary); } else sound.at('uccisione', x, y, z, 0.6, vary);
      break;
    }
    case EV.HURT:
      if (mine) { sound.flat('ferita', 0.9); if ($('fine').hidden) hud.hurt(Math.atan2(-(x - pf[base + P.x]!), -(z - pf[base + P.z]!)) - yaw); if (!calm) kick += 0.03; }
      else sound.at('ferita', x, y, z, 0.6);
      break;
    case EV.TORN: sound.at('strappo', x, y, z, 1, vary, true); view.burst(x, y, z, 9, 2.6, 0.05, 0.08, 0.14, 0.3, 1.2); break;
    case EV.FIXED: if (b === me) { sound.flat('monta', 0.6, vary); } else sound.at('monta', x, y, z, 0.7, vary); break;
    case EV.WAVE: sound.flat('ondata', 0.7); hud.note(`Ondata ${a}`); break;
    case EV.CLEAR: sound.flat('respiro', 0.6); hud.note('Ondata superata. Riparate, comprate, respirate.', 4); break;
    case EV.DEAD: if ($('fine').hidden) hud.note(mine ? 'Sei caduto. Rientri con la prossima ondata.' : `${names[a] ?? 'Un collega'} è caduto`, 4); break;
    case EV.WINDUP: sound.at('avviso', x, y, z, 0.9, vary, true); break;
    case EV.BUY: if (mine) sound.flat('compra', 0.7); break;
    case EV.MELEE: if (b) { if (mine) { sound.flat('corpo', 0.8, 0.7); hud.hit('corpo'); } else sound.at('corpo', x, y, z, 0.6, 0.7); } break;
    case EV.DENY: if (mine) { sound.flat('negato', 0.6); hud.note(`Servono ${b} kWh`, 1.5); } break;
  }
}

const mixAngle = (a: number, b: number, f: number) => { const d = b - a; return a + (d - Math.round(d / TAU) * TAU) * f; };

/** Mette nemici e compagni dove stavano 66 ms fa, tra i due snapshot vicini a quell'istante. */
function interpolate(now: number): void {
  const t = shownTick = Math.min(Math.round((now / STEP + clockOffset - DELAY_TICKS) * 16) / 16, lastTick); // arrotondato come nel comando
  let a = -1, b = -1; // ultimo prima di t, primo dopo
  for (let k = 1; k <= Math.min(ring.len, SnapRing.SIZE); k++) {
    const s = (ring.len - k) % SnapRing.SIZE;
    if (ring.tick[s]! > t) b = s; else { a = s; break; }
  }
  if (a < 0) a = b;
  if (b < 0) b = a;
  if (a < 0) return;
  const span = ring.tick[b]! - ring.tick[a]!, f = span > 0 ? (t - ring.tick[a]!) / span : 0;
  const v = sim.view, an = sim.anim;
  for (let e = 0; e < MAX_ENEMIES; e++) {
    let ia = a * MAX_ENEMIES + e, ib = b * MAX_ENEMIES + e;
    if (!ring.eState[ia]) ia = ib; // appena comparso
    else if (!ring.eState[ib] || ring.eGen[ia] !== ring.eGen[ib]) ib = ia;
    const state = ring.eState[ia]!;
    if (!state || fallen[e] === ring.eGen[ia]) { v.state[e] = ST.FREE; if (!state) fallen[e] = -1; continue; }
    fallen[e] = -1;
    const x = ring.eX[ia]! + (ring.eX[ib]! - ring.eX[ia]!) * f, z = ring.eZ[ia]! + (ring.eZ[ib]! - ring.eZ[ia]!) * f;
    if (v.state[e]) footsteps(e, Math.hypot(x - v.x[e]!, z - v.z[e]!), x, z);
    v.x[e] = x;
    v.z[e] = z;
    v.yaw[e] = mixAngle(ring.eYaw[ia]!, ring.eYaw[ib]!, f);
    v.hp[e] = ring.eHp[ib]!;
    v.state[e] = state;
    v.gen[e] = ring.eGen[ia]!;
  }
  for (let i = 0; i < MAX_PLAYERS; i++) {
    let ia = a * MAX_PLAYERS + i, ib = b * MAX_PLAYERS + i;
    if (!ring.pHas[ia]) ia = ib; else if (!ring.pHas[ib]) ib = ia;
    an.pshow[i] = i !== me && ring.pHas[ia] ? 1 : 0;
    an.px[i] = ring.pX[ia]! + (ring.pX[ib]! - ring.pX[ia]!) * f;
    an.pz[i] = ring.pZ[ia]! + (ring.pZ[ib]! - ring.pZ[ia]!) * f;
    an.pyaw[i] = mixAngle(ring.pYaw[ia]!, ring.pYaw[ib]!, f);
    an.ppitch[i] = ring.pPitch[ib]!;
  }
}

// I passi dei Brinati, più il loro respiro: servono a sentirli arrivare alle spalle.
const walked = new Float32Array(MAX_ENEMIES);
let stepT = 0, groanT = 0;
function footsteps(e: number, d: number, x: number, z: number): void {
  if ((walked[e]! += Math.min(d, 0.3)) < 0.75) return;
  if (stepT > 0) return;
  walked[e] = 0;
  const near = Math.hypot(x - pf[base + P.x]!, z - pf[base + P.z]!);
  if (near > 14) return;
  stepT = 0.045;
  sound.at('passo', x, 0.1, z, 0.55, 0.75 + (e % 5) * 0.06, near < 4);
}
function groans(dt: number): void {
  stepT -= dt;
  if ((groanT -= dt) > 0) return;
  groanT = 0.35 + Math.random() * 0.9;
  const e = Math.floor(Math.random() * MAX_ENEMIES);
  if (sim.view.state[e]) sound.at('gemito', sim.view.x[e]!, 1.5, sim.view.z[e]!, 0.6, 0.75 + (e % 7) * 0.08);
}

// ---- Interfaccia di gioco ----

let roomNow = -1;
function refreshHud(): void {
  const x = pf[base + P.x]!, z = pf[base + P.z]!;
  const r = sim.map.rooms.findIndex((k) => x >= k.x1 && x <= k.x2 && z >= k.z1 && z <= k.z2);
  if (r !== roomNow && r >= 0) { roomNow = r; hud.text('stanza', sim.map.rooms[r]!.nome || 'Corridoio'); }
  hud.style('fiato', '--fiato', pf[base + P.stamina]!.toFixed(2));
  const slot = pu[base + P.slot]!, w = config.armi[pu[base + P.weapon + slot]! - 1];
  if (!w || visita) return;
  const aim = pf[base + P.aim]!, alive = pu[base + P.alive] === 1;
  hud.text('numero', ring.wave ? String(ring.wave) : '–');
  hud.text('kwh', `${pu[base + P.kwh]} kWh`);
  hud.text('nome-arma', w.nome);
  hud.text('colpi', String(pu[base + P.mag + slot]));
  hud.text('riserva', `/ ${pu[base + P.reserve + slot]}`);
  hud.style('gelo', '--gelo', Math.max(0, 1 - pf[base + P.hp]! / config.gioco.giocatore.vita).toFixed(2));
  const moving = Math.min(1, Math.hypot(pf[base + P.vx]!, pf[base + P.vz]!) / config.gioco.giocatore.camminata);
  const spread = (w.dispersione + (w.dispersioneMira - w.dispersione) * aim) * (1 + pf[base + P.bloom]! + 0.4 * moving * (1 - aim));
  hud.style('centro', '--apri', `${Math.round(5 + (spread / Math.tan((opt.fov * Math.PI) / 360)) * innerHeight * 0.5)}px`);
  hud.style('centro', '--mirino', !alive || (aim > 0.6 && w.id === 'fusibile') ? '0' : '1');

  let text = '';
  const rack = sim.map.racks.find((k) => Math.hypot(k.x - x, k.z - z) < USE_RANGE);
  const broken = sim.map.openings.some((o, i) => o.active && sim.panels[i]! < PANELS && Math.hypot(o.x + o.nx * 0.5 - x, o.z + o.nz * 0.5 - z) < USE_RANGE);
  if (alive && rack) {
    const k = config.armi.find((q) => q.id === rack.arma)!, i = config.armi.indexOf(k) + 1;
    const has = pu[base + P.weapon] === i ? 0 : pu[base + P.weapon + 1] === i ? 1 : -1;
    if (has < 0) text = `F: ${k.nome}, ${k.costo} kWh`;
    else if (pu[base + P.reserve + has]! < k.riserva) text = `F: munizioni, ${k.costoMunizioni} kWh`;
  } else if (alive && broken) text = 'Tieni premuto F per riparare';
  hud.show('azione', text !== '');
  if (text) { hud.text('azione-testo', text); hud.style('azione', '--fatto', (pf[base + P.fix]! / config.gioco.economia.tempoPannello).toFixed(2)); }
}

// ---- Ciclo principale ----

const FRAMES = 3600;
const frameMs = new Float32Array(FRAMES), jsMs = new Float32Array(FRAMES), sorted = new Float32Array(FRAMES);
let frames = 0, maxLive = 0, maxCalls = 0, maxTris = 0;
let last = performance.now(), acc = 0, nextPanel = 0, nextPing = 0;
let slowT = 0, fastT = 0, ceiling = 1;
const ping = new DataView(new ArrayBuffer(9));
ping.setUint8(0, MSG.PING);
const pingBytes = new Uint8Array(ping.buffer);

/** Tutta la sessione, a passi di 0,1 ms fino a 200 ms. */
const allFrames = new Uint32Array(2001), allJs = new Uint32Array(2001);
let longest = 0;
/** Ora, durata e JavaScript dei frame oltre 30 ms: gli ultimi 32. */
const slow = new Float64Array(96);
let slowN = 0;
const tally = (h: Uint32Array, ms: number) => { h[Math.min(2000, Math.round(ms * 10))]!++; };
function overall(h: Uint32Array, p: number): number {
  let left = Math.max(1, Math.ceil(frames * p));
  for (let k = 0; k < h.length; k++) if ((left -= h[k]!) <= 0) return k / 10;
  return 0;
}

function quantile(src: Float32Array, p: number): number {
  const n = Math.min(frames, FRAMES);
  if (n === 0) return 0;
  sorted.fill(Infinity);
  for (let i = 0; i < n; i++) sorted[i] = src[i]!;
  sorted.sort();
  return sorted[Math.floor((n - 1) * p)]!;
}

function adapt(dt: number, js: number): void {
  if (document.hidden || dt > 200) return;
  // Lento per colpa della GPU, non del JavaScript.
  slowT = dt > 18.5 && js < 9 ? slowT + dt : Math.max(0, slowT - dt * 0.5);
  fastT = dt < 17.5 ? fastT + dt : 0;
  if (slowT > 500 && scale > 0.6) { ceiling = scale; scale = Math.max(0.6, scale - 0.1); slowT = fastT = 0; resize(); }
  else if (fastT > 6000 && scale < 1) { if (scale + 0.1 < ceiling || fastT > 30_000) { scale = Math.min(1, scale + 0.1); fastT = 0; resize(); } }
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const t0 = performance.now(), dt = Math.max(0, now - last), s = Math.min(0.1, dt / 1000);
  last = now;
  if (me >= 0) {
    if (net) interpolate(now);
    acc = Math.min(acc + dt, STEP * 5);
    while (acc >= STEP) { stepLocal(); acc -= STEP; }
    const f = acc / STEP, fade = Math.exp(-dt / 60);
    easeX *= fade;
    easeZ *= fade;
    kick *= Math.exp(-s * 9);
    let x = prevX + (pf[base + P.x]! - prevX) * f + easeX, z = prevZ + (pf[base + P.z]! - prevZ) * f + easeZ, look = yaw, eye = EYE;
    let mine = pu[base + P.alive] === 1;
    if (!mine) {
      // Caduto: si guarda dagli occhi di un compagno, o da terra.
      const mate = sim.anim.pshow.indexOf(1);
      if (mate >= 0) { x = sim.anim.px[mate]!; z = sim.anim.pz[mate]!; look = sim.anim.pyaw[mate]!; sim.anim.pshow[mate] = 0; } else eye = 0.4;
    }
    if (visita) mine = false;
    sim.x.animate(s, x, z);
    const w = config.armi[pu[base + P.weapon + pu[base + P.slot]!]! - 1];
    if (mine && w) hands.update(s, pf, pu, base, w.ricarica, config.gioco.giocatore.tempoTorcia, turnX, turnY, 0.75);
    turnX = turnY = 0;
    const fov = opt.fov - 14 * (mine ? pf[base + P.aim]! : 0);
    if (Math.abs(view.camera.fov - fov) > 0.01) { view.camera.fov = fov; view.camera.updateProjectionMatrix(); }
    view.draw(x, eye, z, look, pitch + kick, s, mine ? hands : null);
    sound.listen(x, z, look);
    groans(s);
    refreshHud();
    hud.tick(s);
    if (net && now > nextPing) { nextPing = now + 500; ping.setFloat64(1, performance.now(), true); net.send(pingBytes); }
  } else {
    const [tx, tz] = sim.map.tree, t = now / 14_000;
    view.draw(tx + Math.sin(t) * 2.9, 1.9, tz + Math.cos(t) * 4.6, t, 0.12, s, null);
  }
  const js = performance.now() - t0;
  frameMs[frames % FRAMES] = dt;
  jsMs[frames % FRAMES] = js;
  frames++;
  tally(allFrames, dt);
  tally(allJs, js);
  longest = Math.max(longest, dt);
  if (dt > 30) { const k = (slowN++ % 32) * 3; slow[k] = performance.timeOrigin + now; slow[k + 1] = dt; slow[k + 2] = js; }
  adapt(dt, js);
  maxLive = Math.max(maxLive, live());
  maxCalls = Math.max(maxCalls, view.renderer.info.render.calls);
  maxTris = Math.max(maxTris, view.renderer.info.render.triangles);
  if (now > nextPanel) { nextPanel = now + 500; if (!$('misure').hidden) $('misure').textContent = panel(); }
}
function live(): number { let n = 0; for (let e = 0; e < MAX_ENEMIES; e++) if (sim.view.state[e]) n++; return n; }

function panel(): string {
  const loss = got + missed > 0 ? (missed / (got + missed)) * 100 : 0;
  return [
    `frame   p50 ${quantile(frameMs, 0.5).toFixed(1)}  p95 ${quantile(frameMs, 0.95).toFixed(1)}  p99 ${quantile(frameMs, 0.99).toFixed(1)} ms`,
    `JS      p95 ${quantile(jsMs, 0.95).toFixed(2)} ms, risoluzione ${Math.round(scale * 100)}%`,
    `disegno ${view.renderer.info.render.calls} chiamate, ${view.renderer.info.render.triangles} triangoli, ${view.roomsDrawn} stanze`,
    `rete    ${net ? net.kind : 'nessuna'}${net?.rtcNote ? ` (WebRTC: ${net.rtcNote})` : ''}`,
    `latenza ${rtt.toFixed(1)} ms, persi ${loss.toFixed(1)}%`,
    `correzioni ${corrections}, massima ${(worstCorrection * 100).toFixed(1)} cm`,
    `nemici  ${live()}, puntatore ${rawMouse}`,
  ].join('\n');
}

if (visita) hud.show('fiato', false);
requestAnimationFrame(frame);

// ---- Appigli per le prove automatiche ----

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
Object.assign(window, {
  prova: {
    ambiente: () => {
      const gl = view.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        origine: location.origin, contestoSicuro: isSecureContext, webrtc: 'RTCPeerConnection' in window,
        audioWorklet: 'audioWorklet' in BaseAudioContext.prototype, wasmSimd: WebAssembly.validate(SIMD_PROBE),
        gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), schermo: `${canvas.width}x${canvas.height}`,
      };
    },
    stato: () => ({
      id: me, seq, x: pf[base + P.x], z: pf[base + P.z], hp: pf[base + P.hp], kwh: pu[base + P.kwh], colpi: pu[base + P.mag], arma: pu[base + P.weapon + pu[base + P.slot]!],
      fase: Object.keys(PHASE)[ring.phase], ondata: ring.wave, nemici: live(), nemiciMax: maxLive, trasporto: net?.kind, notaRtc: net?.rtcNote, rtt, got, missed, byte: bytes,
      correzioni: corrections, peggiore: worstCorrection, puntatore: rawMouse, compagni: [...sim.anim.pshow].filter(Boolean).length, risoluzione: scale,
      frame: { n: frames, p50: overall(allFrames, 0.5), p95: overall(allFrames, 0.95), p99: overall(allFrames, 0.99), max: longest, js50: overall(allJs, 0.5), js95: overall(allJs, 0.95), js99: overall(allJs, 0.99) },
      lenti: Array.from({ length: Math.min(slowN, 32) }, (_, k) => [...slow.subarray(k * 3, k * 3 + 3)]),
      disegno: maxCalls, triangoli: maxTris, stanze: view.roomsDrawn,
    }),
    guida: (b: number, spin = 0) => { auto = b < 0 ? null : { buttons: b, spin }; },
    guarda: (y: number, p = 0) => { yaw = y; pitch = p; },
    vai: (x: number, z: number) => { pf[base + P.x] = prevX = x; pf[base + P.z] = prevZ = z; },
    stanza: (id: string) => { const r = sim.map.rooms.find((k) => k.id === id)!; return [(r.x1 + r.x2) / 2, (r.z1 + r.z2) / 2]; },
    azzera: () => { allFrames.fill(0); allJs.fill(0); longest = slowN = frames = corrections = worstCorrection = got = missed = maxLive = maxCalls = maxTris = bytes = 0; },
    impronta: async (n: number) => replayHash(await Sim.load(wasm, config), n),
  },
});
