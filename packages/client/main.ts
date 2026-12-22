import { BTN, MAX_PLAYERS, replayHash, Sim, TICK_HZ, type PlayerConfig } from '../sim/sim.ts';
import { INPUT_BYTES, INPUT_REPEAT, MSG, SNAP_HEAD, SNAP_PLAYER, type RosterEntry } from '../proto/proto.ts';
import { Net } from './net.ts';
import { View } from './scene.ts';

const STEP = 1000 / TICK_HZ;
const TAU = Math.PI * 2;
/** Compagni mostrati con 4 tick (66 ms) di ritardo, tra due posizioni note. */
const DELAY_TICKS = 4;
const HIST = 256;
const RING = 32;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);

const [wasm, config] = await Promise.all([
  fetch('/sim.wasm').then((r) => r.arrayBuffer()),
  fetch('/config.json').then((r) => r.json()) as Promise<{ giocatore: PlayerConfig; squadra: { id: string; nome: string; colore: string }[] }>,
]);
const sim = await Sim.load(wasm, config.giocatore);
const canvas = $<HTMLCanvasElement>('vista');
const view = new View(canvas, sim.boxes);
const resize = () => view.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 1.5));
addEventListener('resize', resize);
resize();

// ---- Ingresso ----

const role = $<HTMLSelectElement>('ruolo');
for (const r of config.squadra) role.add(new Option(r.nome, r.id));
$<HTMLInputElement>('nome').value = params.get('nome') ?? '';
if (params.has('ruolo')) role.value = params.get('ruolo')!;

let net: Net | null = null;
let me = -1;

$<HTMLFormElement>('ingresso').addEventListener('submit', (e) => {
  e.preventDefault();
  if (net) return;
  $('messaggio').textContent = 'Collegamento…';
  net = new Net(`ws://${location.host}`);
  net.onJson = (m) => {
    if (m.t === 'benvenuto') {
      me = m.id;
      sim.join(me);
      $('ingresso').hidden = true;
      $('invito').hidden = false;
    } else if (m.t === 'squadra') {
      showRoster(m.giocatori);
    } else if (m.t === 'pieno') {
      $('messaggio').textContent = 'La squadra è al completo: siete già in quattro.';
      net = null;
    }
  };
  net.onBinary = onBinary;
  net.onClose = () => {
    if (me < 0) return;
    $('invito').hidden = false;
    $('invito').textContent = 'Il server si è spento. Ricarica la pagina quando torna.';
  };
  net.hello($<HTMLInputElement>('nome').value, role.value, params.get('trasporto') !== 'ws');
});

function showRoster(list: RosterEntry[]): void {
  const ul = $('squadra');
  ul.replaceChildren();
  for (const g of list) {
    const r = config.squadra.find((s) => s.id === g.ruolo);
    view.color(g.id, r?.colore ?? '#ffffff');
    const li = document.createElement('li');
    li.style.setProperty('--colore', r?.colore ?? '#fff');
    li.textContent = `${g.nome} · ${r?.nome ?? ''}${g.id === me ? ' (tu)' : ''}`; // testo, mai HTML
    ul.append(li);
  }
}

// ---- Comandi ----

const KEYS: Record<string, number> = {
  KeyW: BTN.FWD, ArrowUp: BTN.FWD, KeyS: BTN.BACK, ArrowDown: BTN.BACK,
  KeyA: BTN.LEFT, ArrowLeft: BTN.LEFT, KeyD: BTN.RIGHT, ArrowRight: BTN.RIGHT,
  ShiftLeft: BTN.SPRINT, ShiftRight: BTN.SPRINT,
};
let buttons = 0;
let yaw = 0;
let pitch = 0;
let auto: { buttons: number; spin: number } | null = null;
let rawMouse = 'non provato';

addEventListener('keydown', (e) => {
  if (e.code === 'F3') { e.preventDefault(); $('misure').hidden = !$('misure').hidden; return; }
  if (me >= 0 && KEYS[e.code]) { buttons |= KEYS[e.code]!; e.preventDefault(); }
});
addEventListener('keyup', (e) => { if (KEYS[e.code]) buttons &= ~KEYS[e.code]!; });
addEventListener('blur', () => { buttons = 0; });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});
canvas.addEventListener('click', async () => {
  if (me < 0 || document.pointerLockElement) return;
  try {
    await canvas.requestPointerLock({ unadjustedMovement: true });
    rawMouse = 'mouse grezzo';
  } catch {
    try { await canvas.requestPointerLock(); rawMouse = 'mouse di sistema'; }
    catch (err) { rawMouse = `rifiutato: ${(err as Error).name}`; }
  }
});
document.addEventListener('pointerlockchange', () => { $('invito').hidden = document.pointerLockElement === canvas; });

// ---- Predizione ----

const histButtons = new Uint8Array(HIST);
const histYaw = new Uint16Array(HIST);
const packet = new Uint8Array(INPUT_BYTES);
const packetView = new DataView(packet.buffer);
let seq = 0;
let prevX = 0, prevZ = 0;       // posizione al passo precedente, per disegnare tra due passi
let easeX = 0, easeZ = 0;       // correzione residua, assorbita in pochi frame
let corrections = 0;
let worstCorrection = 0;

function stepLocal(): void {
  seq++;
  if (auto) yaw += auto.spin;
  const h = seq % HIST;
  histButtons[h] = auto ? auto.buttons : buttons;
  histYaw[h] = Math.round(((yaw % TAU) + TAU) % TAU / TAU * 65536) & 0xffff;
  prevX = sim.px[me]!;
  prevZ = sim.pz[me]!;
  sim.buttons[me] = histButtons[h]!;
  sim.yaw[me] = histYaw[h]!;
  sim.step(me);

  const n = Math.min(INPUT_REPEAT, seq);
  packet[0] = MSG.INPUT;
  packetView.setUint32(1, seq, true);
  packet[5] = n;
  for (let k = 0; k < n; k++) {
    const s = (seq - n + 1 + k) % HIST;
    packet[6 + k * 3] = histButtons[s]!;
    packetView.setUint16(7 + k * 3, histYaw[s]!, true);
  }
  net!.send(n === INPUT_REPEAT ? packet : packet.slice(0, 6 + n * 3));
}

// ---- Snapshot ----

const ringTick = new Uint32Array(RING);
const ringHas = new Uint8Array(RING * MAX_PLAYERS);
const ringX = new Float32Array(RING * MAX_PLAYERS);
const ringZ = new Float32Array(RING * MAX_PLAYERS);
const ringYaw = new Float32Array(RING * MAX_PLAYERS);
let ringLen = 0;
let lastTick = 0;
let clockOffset = 0;            // tick del server meno orologio locale
let got = 0, missed = 0;
let rtt = 0;

function onBinary(v: DataView): void {
  const type = v.getUint8(0);
  if (type === MSG.PONG) {
    const t = performance.now() - v.getFloat64(1, true);
    rtt = rtt === 0 ? t : rtt + (t - rtt) * 0.2;
    return;
  }
  if (type !== MSG.SNAP || me < 0) return;
  const tick = v.getUint32(1, true);
  if (tick <= lastTick) return; // arrivato in ritardo: ne abbiamo già uno più nuovo
  if (lastTick > 0) missed += (tick - lastTick) / 2 - 1;
  got++;
  lastTick = tick;
  const target = tick - performance.now() / STEP;
  clockOffset = Math.abs(target - clockOffset) > 15 ? target : clockOffset + (target - clockOffset) * 0.1;

  const slot = ringLen++ % RING;
  ringTick[slot] = tick;
  ringHas.fill(0, slot * MAX_PLAYERS, (slot + 1) * MAX_PLAYERS);
  const n = v.getUint8(9);
  for (let k = 0, o = SNAP_HEAD; k < n; k++, o += SNAP_PLAYER) {
    const id = v.getUint8(o);
    if (id === me) { reconcile(v, o, v.getUint32(5, true)); continue; }
    const at = slot * MAX_PLAYERS + id;
    ringHas[at] = 1;
    ringX[at] = v.getFloat32(o + 1, true);
    ringZ[at] = v.getFloat32(o + 5, true);
    ringYaw[at] = v.getUint16(o + 21, true) / 65536 * TAU;
  }
}

/** Riparte dallo stato del server e ripete i comandi che non ha ancora elaborato. */
function reconcile(v: DataView, o: number, ack: number): void {
  if (seq - ack >= HIST) seq = ack; // scheda sospesa a lungo: si riparte dal server
  const oldX = sim.px[me]!, oldZ = sim.pz[me]!;
  sim.px[me] = v.getFloat32(o + 1, true);
  sim.pz[me] = v.getFloat32(o + 5, true);
  sim.vx[me] = v.getFloat32(o + 9, true);
  sim.vz[me] = v.getFloat32(o + 13, true);
  sim.stamina[me] = v.getFloat32(o + 17, true);
  for (let s = ack + 1; s <= seq; s++) {
    sim.buttons[me] = histButtons[s % HIST]!;
    sim.yaw[me] = histYaw[s % HIST]!;
    sim.step(me);
  }
  const ex = oldX - sim.px[me]!, ez = oldZ - sim.pz[me]!;
  const err = Math.hypot(ex, ez);
  if (err === 0) return;
  corrections++;
  worstCorrection = Math.max(worstCorrection, err);
  prevX -= ex;
  prevZ -= ez;
  if (err < 1) { easeX += ex; easeZ += ez; }
}

function placeOthers(now: number): void {
  const t = now / STEP + clockOffset - DELAY_TICKS;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (i === me) continue;
    let a = -1, b = -1; // ultimo prima di t, primo dopo
    for (let k = 1; k <= Math.min(ringLen, RING); k++) {
      const s = (ringLen - k) % RING;
      if (!ringHas[s * MAX_PLAYERS + i]) break;
      if (ringTick[s]! > t) b = s; else { a = s; break; }
    }
    if (a < 0) a = b;
    if (b < 0) b = a;
    if (a < 0) { view.hide(i); continue; }
    const pa = a * MAX_PLAYERS + i, pb = b * MAX_PLAYERS + i;
    const span = ringTick[b]! - ringTick[a]!;
    const f = span > 0 ? (t - ringTick[a]!) / span : 0;
    let dy = ringYaw[pb]! - ringYaw[pa]!;
    if (dy > Math.PI) dy -= TAU; else if (dy < -Math.PI) dy += TAU;
    shownX[i] = ringX[pa]! + (ringX[pb]! - ringX[pa]!) * f;
    shownZ[i] = ringZ[pa]! + (ringZ[pb]! - ringZ[pa]!) * f;
    view.place(i, shownX[i]!, shownZ[i]!, ringYaw[pa]! + dy * f);
  }
}
const shownX = new Float32Array(MAX_PLAYERS);
const shownZ = new Float32Array(MAX_PLAYERS);

// ---- Ciclo principale ----

const FRAMES = 600;
const frameMs = new Float32Array(FRAMES);
const jsMs = new Float32Array(FRAMES);
const sorted = new Float32Array(FRAMES);
let frames = 0;
let last = performance.now();
let acc = 0;
let nextPanel = 0;
let nextPing = 0;
const ping = new DataView(new ArrayBuffer(9));
ping.setUint8(0, MSG.PING);
const pingBytes = new Uint8Array(ping.buffer);

function quantile(src: Float32Array, p: number): number {
  const n = Math.min(frames, FRAMES);
  if (n === 0) return 0;
  sorted.fill(Infinity);
  for (let i = 0; i < n; i++) sorted[i] = src[i]!;
  sorted.sort();
  return sorted[Math.floor((n - 1) * p)]!;
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  const dt = now - last;
  last = now;
  if (me >= 0) {
    acc = Math.min(acc + dt, STEP * 5);
    while (acc >= STEP) { stepLocal(); acc -= STEP; }
    const f = acc / STEP;
    const fade = Math.exp(-dt / 60);
    easeX *= fade;
    easeZ *= fade;
    placeOthers(now);
    view.draw(prevX + (sim.px[me]! - prevX) * f + easeX, prevZ + (sim.pz[me]! - prevZ) * f + easeZ, yaw, pitch);
    if (now > nextPing) { nextPing = now + 500; ping.setFloat64(1, performance.now(), true); net!.send(pingBytes); }
  } else {
    view.draw(0, 6.5, Math.sin(now / 9000) * 0.5, -0.05);
  }
  frameMs[frames % FRAMES] = dt;
  jsMs[frames % FRAMES] = performance.now() - t0;
  frames++;
  if (now > nextPanel) { nextPanel = now + 500; if (!$('misure').hidden) $('misure').textContent = panel(); }
}

function panel(): string {
  const loss = got + missed > 0 ? (missed / (got + missed)) * 100 : 0;
  return [
    `frame   p50 ${quantile(frameMs, 0.5).toFixed(1)}  p95 ${quantile(frameMs, 0.95).toFixed(1)}  p99 ${quantile(frameMs, 0.99).toFixed(1)} ms`,
    `JS      p95 ${quantile(jsMs, 0.95).toFixed(2)} ms`,
    `disegno ${view.renderer.info.render.calls} chiamate, ${view.renderer.info.render.triangles} triangoli`,
    `rete    ${net ? net.kind : '–'}${net?.rtcNote ? ` (WebRTC: ${net.rtcNote})` : ''}`,
    `latenza ${rtt.toFixed(1)} ms, persi ${loss.toFixed(1)}%`,
    `correzioni ${corrections}, massima ${(worstCorrection * 100).toFixed(1)} cm`,
    `puntatore ${rawMouse}`,
  ].join('\n');
}

requestAnimationFrame(frame);

// ---- Verifiche di M0 ----

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
Object.assign(window, {
  m0: {
    ambiente: () => ({
      origine: location.origin,
      contestoSicuro: isSecureContext,
      isolato: crossOriginIsolated,
      webgpu: 'gpu' in navigator,
      sharedArrayBuffer: 'SharedArrayBuffer' in window,
      audioWorklet: 'audioWorklet' in BaseAudioContext.prototype,
      webTransport: 'WebTransport' in window,
      webrtc: 'RTCPeerConnection' in window,
      wasmSimd: WebAssembly.validate(SIMD_PROBE),
      gpu: (() => {
        const gl = view.renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      })(),
    }),
    stato: () => ({
      id: me, seq, x: sim.px[me], z: sim.pz[me], trasporto: net?.kind, notaRtc: net?.rtcNote, rtt, got, missed,
      correzioni: corrections, peggiore: worstCorrection, puntatore: rawMouse,
      altri: [...ringHas.subarray(((ringLen - 1) % RING) * MAX_PLAYERS).subarray(0, MAX_PLAYERS)]
        .flatMap((has, i) => (has ? [{ id: i, x: shownX[i], z: shownZ[i] }] : [])),
      frame: { n: frames, p50: quantile(frameMs, 0.5), p95: quantile(frameMs, 0.95), p99: quantile(frameMs, 0.99), js95: quantile(jsMs, 0.95) },
      disegno: view.renderer.info.render.calls,
    }),
    guida: (b: number, spin = 0) => { auto = b < 0 ? null : { buttons: b, spin }; },
    azzera: () => { frames = 0; corrections = 0; worstCorrection = 0; got = 0; missed = 0; },
    impronta: async (n: number) => replayHash(await Sim.load(wasm, config.giocatore), n),
  },
});
