// Supporto controller Xbox (wireless Bluetooth / adattatore Xbox / USB) tramite Web Gamepad API:
// polling a zero allocazioni, curva stick, tasto X contestuale, vibrazione dual-rumble,
// mira assistita leggera e navigazione completa dei menu.
import { BTN, LIFE, MAX_ENEMIES, MAX_PLAYERS, P, SAME_FLOOR, ST, TAU, type Sim } from '../sim/sim.ts';

/** Indici standard W3C (controller Xbox One / Series X|S / 360). */
export const GP = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  VIEW: 8,
  MENU: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

export interface GamepadOpt {
  padSens: number;
  padDeadzone: number;
  padInvertY: boolean;
  padRumble: boolean;
  padAimAssist: boolean;
}

export interface GamepadState {
  connected: boolean;
  name: string;
  active: boolean;
  /** Bitmask `BTN.*` attualmente tenuti premuti dal controller (senza mira/accovaccia se in toggle). */
  held: number;
  /** Bitmask `BTN.*` appena premuti in questo frame. */
  pressed: number;
  /** Bitmask `BTN.*` appena rilasciati in questo frame. */
  released: number;
  /** Rotazione visuale in radianti per questo frame. */
  dyaw: number;
  dpitch: number;
  /** Tasto Start/Menu appena premuto. */
  pausePressed: boolean;
  /** Tasto View/Back appena premuto. */
  viewPressed: boolean;
  /** Vero se in questo frame c'è stato un input intenzionale dal controller. */
  anyInput: boolean;
  /** Intensità stick sinistro (0..1) per mira assistita rotazionale. */
  moveMag: number;
  /** Intensità stick destro (0..1) per mira assistita rotazionale. */
  lookMag: number;
}

export interface AimAssistCtx {
  sim: Sim;
  me: number;
  base: number;
  eyeY: number;
  yaw: number;
  pitch: number;
  aim: number;
  isDm: boolean;
  isTdm: boolean;
  myTeam: 0 | 1;
  playerTeams: readonly (0 | 1)[];
  visita: boolean;
}

interface LegacyHapticActuator {
  pulse?: (value: number, duration: number) => Promise<unknown>;
}

interface LegacyGamepadHaptics {
  hapticActuators?: readonly LegacyHapticActuator[];
}

const TRIGGER_ON = 0.28;
const TRIGGER_OFF = 0.18;
const STICK_MOVE_ON = 0.28;
const BASE_YAW_RATE = 3.15;   // rad/s a sensibilità 1.0 a fondo corsa
const BASE_PITCH_RATE = 2.15; // rad/s a sensibilità 1.0 a fondo corsa
const OUTER_BOOST_START = 0.86;
const OUTER_BOOST_MAX = 1.42;

/** Applica zona morta radiale e riscala linearmente in [0, 1]. */
function radialStick(x: number, y: number, deadzone: number): [number, number, number] {
  const mag = Math.hypot(x, y);
  const dz = Math.max(0.05, Math.min(0.45, deadzone));
  if (mag <= dz) return [0, 0, 0];
  const norm = Math.min(1, (mag - dz) / Math.max(0.05, 0.96 - dz));
  const s = norm / mag;
  return [x * s, y * s, norm];
}

/** Curva di risposta console: precisa nei piccoli movimenti, reattiva a fondo corsa. */
function lookCurve(mag: number): number {
  const base = 0.24 * mag + 0.76 * Math.pow(mag, 2.25);
  if (mag <= OUTER_BOOST_START) return base;
  const extra = (mag - OUTER_BOOST_START) / (1 - OUTER_BOOST_START);
  return base * (1 + (OUTER_BOOST_MAX - 1) * extra * extra);
}

function wrapAngle(a: number): number {
  return a - Math.round(a / TAU) * TAU;
}

function readGamepads(): (Gamepad | null)[] {
  try {
    const list = navigator.getGamepads?.();
    if (!list) return [];
    const out: (Gamepad | null)[] = [];
    for (let i = 0; i < list.length; i++) out.push(list[i] ?? null);
    return out;
  } catch {
    return [];
  }
}

function isXboxLike(gp: Gamepad): boolean {
  return /xbox|xinput|045e|wireless controller|standard/i.test(`${gp.id} ${gp.mapping}`);
}

function cleanPadName(id: string): string {
  const trimmed = id.replace(/\s*\([^)]*Vendor:[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
  if (/xbox/i.test(trimmed)) return 'Controller Xbox';
  return trimmed.length > 28 ? `${trimmed.slice(0, 27)}…` : (trimmed || 'Controller');
}

export class GamepadManager {
  #activeIndex = -1;
  #prevBtn = new Uint8Array(16);
  #ltHeld = false;
  #rtHeld = false;
  #xMode: 0 | 1 | 2 = 0; // 0 = rilasciato, 1 = USE, 2 = RELOAD
  #sprintLatched = false;
  #lastBtns = 0;
  #rumbleUntil = 0;
  #rumbleStrength = 0;
  #connected = false;
  #padName = '';
  #onConnectChange?: (connected: boolean, name: string) => void;

  readonly state: GamepadState = {
    connected: false,
    name: '',
    active: false,
    held: 0,
    pressed: 0,
    released: 0,
    dyaw: 0,
    dpitch: 0,
    pausePressed: false,
    viewPressed: false,
    anyInput: false,
    moveMag: 0,
    lookMag: 0,
  };

  constructor(onConnectChange?: (connected: boolean, name: string) => void) {
    this.#onConnectChange = onConnectChange;
    addEventListener('gamepadconnected', (e) => {
      const gp = (e as GamepadEvent).gamepad;
      if (!gp) return;
      if (this.#activeIndex < 0 || isXboxLike(gp)) this.#activeIndex = gp.index;
      this.#syncConnected(gp);
    });
    addEventListener('gamepaddisconnected', (e) => {
      const gp = (e as GamepadEvent).gamepad;
      if (!gp || gp.index === this.#activeIndex) {
        this.#activeIndex = -1;
        this.resetInput();
      }
      const next = this.#pickGamepad();
      this.#syncConnected(next);
    });
  }

  get connected(): boolean { return this.#connected; }
  get name(): string { return this.#padName; }

  resetInput(): void {
    this.#prevBtn.fill(0);
    this.#ltHeld = false;
    this.#rtHeld = false;
    this.#xMode = 0;
    this.#sprintLatched = false;
    this.#lastBtns = 0;
    this.state.held = 0;
    this.state.pressed = 0;
    this.state.released = 0;
    this.state.dyaw = 0;
    this.state.dpitch = 0;
    this.state.pausePressed = false;
    this.state.viewPressed = false;
    this.state.anyInput = false;
    this.state.moveMag = 0;
    this.state.lookMag = 0;
  }

  #syncConnected(gp: Gamepad | null): void {
    const nextConn = gp !== null;
    const nextName = gp ? cleanPadName(gp.id) : '';
    if (nextConn !== this.#connected || nextName !== this.#padName) {
      this.#connected = nextConn;
      this.#padName = nextName;
      this.state.connected = nextConn;
      this.state.name = nextName;
      this.#onConnectChange?.(nextConn, nextName);
    }
  }

  #pickGamepad(): Gamepad | null {
    const pads = readGamepads();
    // Se un altro pad sta ricevendo pressione attiva, passa automaticamente a quello.
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      for (let i = 0; i < Math.min(16, gp.buttons.length); i++) {
        if (gp.buttons[i]!.pressed || gp.buttons[i]!.value > 0.35) {
          this.#activeIndex = gp.index;
          return gp;
        }
      }
    }
    if (this.#activeIndex >= 0) {
      const current = pads[this.#activeIndex];
      if (current && current.connected) return current;
    }
    let fallback: Gamepad | null = null;
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      if (gp.mapping === 'standard' || isXboxLike(gp)) {
        this.#activeIndex = gp.index;
        return gp;
      }
      fallback ??= gp;
    }
    if (fallback) this.#activeIndex = fallback.index;
    return fallback;
  }

  /** Lettura raw dei pulsanti/assi per la navigazione menu. */
  pollRaw(deadzone: number): {
    gp: Gamepad | null;
    justPressed: Uint8Array;
    down: Uint8Array;
    lx: number;
    ly: number;
    rx: number;
    ry: number;
    anyInput: boolean;
  } {
    const gp = this.#pickGamepad();
    this.#syncConnected(gp);
    const down = new Uint8Array(16);
    const justPressed = new Uint8Array(16);
    if (!gp) {
      this.resetInput();
      return { gp: null, justPressed, down, lx: 0, ly: 0, rx: 0, ry: 0, anyInput: false };
    }
    let anyInput = false;
    for (let i = 0; i < 16; i++) {
      const b = gp.buttons[i];
      let pressed = false;
      if (b) {
        if (i === GP.LT) {
          pressed = this.#ltHeld ? b.value > TRIGGER_OFF : b.value > TRIGGER_ON;
          this.#ltHeld = pressed;
        } else if (i === GP.RT) {
          pressed = this.#rtHeld ? b.value > TRIGGER_OFF : b.value > TRIGGER_ON;
          this.#rtHeld = pressed;
        } else {
          pressed = b.pressed || b.value > 0.5;
        }
      }
      down[i] = pressed ? 1 : 0;
      if (pressed && !this.#prevBtn[i]) justPressed[i] = 1;
      if (pressed) anyInput = true;
      this.#prevBtn[i] = down[i]!;
    }
    const [lx, ly, lMag] = radialStick(gp.axes[0] ?? 0, gp.axes[1] ?? 0, deadzone);
    const [rx, ry, rMag] = radialStick(gp.axes[2] ?? 0, gp.axes[3] ?? 0, deadzone);
    if (lMag > 0.12 || rMag > 0.12) anyInput = true;
    return { gp, justPressed, down, lx, ly, rx, ry, anyInput };
  }

  /**
   * Aggiorna lo stato di gioco del controller per il frame corrente.
   * `canUse`: vero se davanti al giocatore c'è un'interazione/pannello/compagno a terra.
   */
  pollGameplay(
    dt: number,
    opt: GamepadOpt,
    canUse: boolean,
    aimFrac: number,
    scoped: boolean,
    assistCtx: AimAssistCtx | null,
  ): GamepadState {
    const raw = this.pollRaw(opt.padDeadzone);
    const st = this.state;
    st.pausePressed = raw.justPressed[GP.MENU] === 1;
    st.viewPressed = raw.justPressed[GP.VIEW] === 1;
    st.anyInput = raw.anyInput;

    if (!raw.gp) {
      st.held = st.pressed = st.released = 0;
      st.dyaw = st.dpitch = 0;
      st.moveMag = st.lookMag = 0;
      return st;
    }

    const { down, justPressed, lx, ly, rx, ry } = raw;
    const lMag = Math.hypot(lx, ly);
    const rMag = Math.hypot(rx, ry);
    st.moveMag = lMag;
    st.lookMag = rMag;

    let nextBtns = 0;
    // Movimento digitale 8 direzioni dallo stick sinistro (compatibile con il core WASM).
    if (ly < -STICK_MOVE_ON) nextBtns |= BTN.FWD;
    if (ly > STICK_MOVE_ON) nextBtns |= BTN.BACK;
    if (lx < -STICK_MOVE_ON) nextBtns |= BTN.LEFT;
    if (lx > STICK_MOVE_ON) nextBtns |= BTN.RIGHT;

    // Scatto su L3: cliccando L3 mentre si spinge avanti rimane agganciato finché non si smette di avanzare o si spara/mira.
    if (justPressed[GP.L3] && ly < -STICK_MOVE_ON) this.#sprintLatched = true;
    if (ly >= -STICK_MOVE_ON * 0.85 || down[GP.RT] || down[GP.LT] || justPressed[GP.B]) this.#sprintLatched = false;
    if (down[GP.L3] || this.#sprintLatched) nextBtns |= BTN.SPRINT;

    if (down[GP.A]) nextBtns |= BTN.JUMP;
    if (down[GP.B]) nextBtns |= BTN.CROUCH;
    if (down[GP.Y]) nextBtns |= BTN.SWAP;
    if (down[GP.RB]) nextBtns |= BTN.GRENADE;
    if (down[GP.R3]) nextBtns |= BTN.MELEE;
    if (down[GP.LB]) nextBtns |= BTN.USE;
    if (down[GP.LT]) nextBtns |= BTN.AIM;
    if (down[GP.RT]) nextBtns |= BTN.FIRE;

    // X contestuale: se c'è un'azione/riparazione/rialzo disponibile -> USE, altrimenti RELOAD.
    if (down[GP.X]) {
      if (this.#xMode === 0) this.#xMode = canUse ? 1 : 2;
      nextBtns |= this.#xMode === 1 ? BTN.USE : BTN.RELOAD;
    } else {
      this.#xMode = 0;
    }

    st.pressed = nextBtns & ~this.#lastBtns;
    st.released = this.#lastBtns & ~nextBtns;
    st.held = nextBtns;
    this.#lastBtns = nextBtns;

    // Curva visuale stick destro + rallentamento in mira/ottica.
    const aimScale = scoped ? 0.32 : (1 - 0.45 * aimFrac);
    let dyaw = 0;
    let dpitch = 0;
    if (rMag > 0) {
      const shaped = lookCurve(rMag);
      const sx = (rx / rMag) * shaped;
      const sy = (ry / rMag) * shaped;
      dyaw = -sx * BASE_YAW_RATE * opt.padSens * aimScale * dt;
      dpitch = (opt.padInvertY ? sy : -sy) * BASE_PITCH_RATE * opt.padSens * aimScale * dt;
    }

    // Mira assistita leggera (attiva in tutte le modalità quando abilitata e con controller attivo).
    if (opt.padAimAssist && assistCtx && !assistCtx.visita) {
      const aa = computeAimAssist(assistCtx, dt, lMag, rMag, dyaw, dpitch);
      dyaw = aa.dyaw;
      dpitch = aa.dpitch;
    }

    st.dyaw = dyaw;
    st.dpitch = dpitch;
    return st;
  }

  /** Vibrazione dual-rumble sul controller Xbox (rispetta `enabled`, `calm` e priorità). */
  rumble(durationMs: number, weak: number, strong: number, enabled: boolean, calm: boolean): void {
    if (!enabled || calm || durationMs <= 0) return;
    const gp = this.#pickGamepad();
    if (!gp) return;
    const w = Math.max(0, Math.min(1, weak));
    const s = Math.max(0, Math.min(1, strong));
    const strength = Math.max(w * 0.7, s);
    const now = performance.now();
    // Non interrompere una vibrazione forte in corso con una molto più debole.
    if (now < this.#rumbleUntil && strength < this.#rumbleStrength * 0.75) return;
    this.#rumbleUntil = now + durationMs * 0.85;
    this.#rumbleStrength = strength;

    const act = gp.vibrationActuator;
    if (act && typeof act.playEffect === 'function') {
      void act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.round(durationMs),
        weakMagnitude: w,
        strongMagnitude: s,
      }).catch(() => {});
      return;
    }
    const legacy = (gp as unknown as LegacyGamepadHaptics).hapticActuators?.[0];
    if (legacy && typeof legacy.pulse === 'function') {
      void legacy.pulse(Math.min(1, Math.max(w, s)), Math.round(durationMs)).catch(() => {});
    }
  }
}

/**
 * Mira assistita leggera e naturale stile console:
 * 1) Rallentamento (friction) quando il mirino passa vicino a un bersaglio visibile.
 * 2) Leggera attrazione rotazionale solo mentre il giocatore si muove o ruota la visuale.
 * Verifica sempre la linea di vista (`sim.x.sight`) e ignora i compagni di squadra.
 */
export function computeAimAssist(
  ctx: AimAssistCtx,
  dt: number,
  moveMag: number,
  lookMag: number,
  dyaw: number,
  dpitch: number,
): { dyaw: number; dpitch: number } {
  const { sim, me, base, eyeY, yaw, pitch, aim, isDm, isTdm, myTeam, playerTeams } = ctx;
  const px = sim.players[base + P.x]!;
  const py = sim.players[base + P.y]!;
  const pz = sim.players[base + P.z]!;
  if (sim.playersU[base + P.alive] !== LIFE.UP) return { dyaw, dpitch };

  const maxDist = aim > 0.35 ? 36 : 24;
  const slowCone = aim > 0.35 ? 0.125 : 0.095; // ~7.2° ADS, ~5.4° hipfire
  const pullCone = aim > 0.35 ? 0.145 : 0.105; // ~8.3° ADS, ~6.0° hipfire

  let bestScore = Infinity;
  let bestDy = 0;
  let bestDp = 0;
  let bestAng = Infinity;

  const evalTarget = (tx: number, feetY: number, tz: number, aimHeight: number) => {
    const dx = tx - px;
    const dz = tz - pz;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 0.7 || horiz > maxDist) return;
    if (Math.abs(feetY - py) > SAME_FLOOR * 2.5) return;
    const ty = feetY + aimHeight;
    const targetYaw = Math.atan2(-dx, -dz);
    const targetPitch = Math.atan2(ty - eyeY, horiz);
    const dY = wrapAngle(targetYaw - yaw);
    const dP = targetPitch - pitch;
    const ang = Math.hypot(dY, dP);
    if (ang > pullCone) return;
    const score = ang + horiz * 0.0018;
    if (score >= bestScore) return;
    if (!sim.x.sight(px, py, pz, tx, feetY, tz)) return;
    bestScore = score;
    bestDy = dY;
    bestDp = dP;
    bestAng = ang;
  };

  if (isDm) {
    const pv = sim.pview;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (i === me || pv.alive[i] !== LIFE.UP) continue;
      if (isTdm && playerTeams[i] === myTeam) continue;
      const aimH = 1.18 - 0.36 * pv.crouch[i]!;
      evalTarget(pv.x[i]!, pv.y[i]!, pv.z[i]!, aimH);
    }
  } else {
    const v = sim.view;
    for (let e = 0; e < MAX_ENEMIES; e++) {
      if (v.state[e]! < ST.CHASE) continue;
      evalTarget(v.x[e]!, v.y[e]!, v.z[e]!, 1.16);
    }
  }

  if (bestAng === Infinity) return { dyaw, dpitch };

  // 1) Friction: riduce la velocità dello stick sul bersaglio per facilitare la mira fine.
  let outYaw = dyaw;
  let outPitch = dpitch;
  if (bestAng < slowCone) {
    const closeness = 1 - bestAng / slowCone;
    const friction = 1 - (aim > 0.35 ? 0.38 : 0.28) * closeness;
    outYaw *= friction;
    outPitch *= friction;
  }

  // 2) Leggera attrazione rotazionale solo con input attivo (mai mira automatica da fermo).
  const inputActive = moveMag > 0.18 || lookMag > 0.08;
  if (inputActive && bestAng > 0.008) {
    const falloff = 1 - bestAng / pullCone;
    const strength = (aim > 0.35 ? 2.4 : 1.55) * falloff * (lookMag > 0.08 ? 1.0 : 0.72);
    const maxStep = Math.min(bestAng * 0.45, (aim > 0.35 ? 0.85 : 0.55) * dt);
    const pullYaw = Math.max(-maxStep, Math.min(maxStep, bestDy * strength * dt));
    const pullPitch = Math.max(-maxStep * 0.7, Math.min(maxStep * 0.7, bestDp * strength * 0.75 * dt));
    outYaw += pullYaw;
    outPitch += pullPitch;
  }

  return { dyaw: outYaw, dpitch: outPitch };
}

// ---- Navigazione completa dei menu tramite controller ----

type NavDir = 'up' | 'down' | 'left' | 'right';

export interface MenuNavCallbacks {
  onBack: () => void;
  onStart?: () => void;
  onSound?: () => void;
}

const FOCUS_SELECTOR = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), summary';
const REPEAT_INITIAL_MS = 340;
const REPEAT_STEP_MS = 125;

function isVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  let cur: HTMLElement | null = el;
  while (cur) {
    if (cur.hidden) return false;
    const st = getComputedStyle(cur);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    cur = cur.parentElement;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function getActiveMenuRoots(): HTMLElement[] {
  const byId = (id: string) => document.getElementById(id);
  const open = (id: string) => {
    const el = byId(id);
    return el && !el.hidden ? el : null;
  };
  // Priorità dal modale più alto in giù.
  for (const top of ['console', 'crea-stanza-modale', 'fine', 'pausa', 'sala-attesa', 'visita-scheda', 'killcam']) {
    const el = open(top);
    if (el) return [el];
  }
  const main = open('menu-principale');
  const panel = open('pannello-brinati');
  if (main && panel) return [main, panel];
  if (main) return [main];
  return [];
}

function collectFocusables(roots: HTMLElement[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const root of roots) {
    const nodes = root.querySelectorAll<HTMLElement>(FOCUS_SELECTOR);
    for (const el of nodes) {
      // Salta gli elementi dentro un <details> chiuso (eccetto il <summary>).
      const det = el.closest('details');
      if (det && !det.open && el.tagName !== 'SUMMARY') continue;
      if (isVisible(el)) out.push(el);
    }
  }
  return out;
}

function pickSpatial(items: HTMLElement[], current: HTMLElement, dir: NavDir): HTMLElement | null {
  const cr = current.getBoundingClientRect();
  const cx = cr.left + cr.width / 2;
  const cy = cr.top + cr.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    let primary = 0;
    let secondary = 0;
    if (dir === 'up') { if (dy >= -4) continue; primary = -dy; secondary = Math.abs(dx); }
    else if (dir === 'down') { if (dy <= 4) continue; primary = dy; secondary = Math.abs(dx); }
    else if (dir === 'left') { if (dx >= -4) continue; primary = -dx; secondary = Math.abs(dy); }
    else { if (dx <= 4) continue; primary = dx; secondary = Math.abs(dy); }

    // Penalizza fortemente elementi molto fuori asse ma consente di saltare tra sidebar e pannello laterale.
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) return best;
  // Ripiego ciclico su/giù per liste verticali.
  const idx = items.indexOf(current);
  if (idx >= 0 && (dir === 'down' || dir === 'up')) {
    return items[(idx + (dir === 'down' ? 1 : items.length - 1)) % items.length] ?? null;
  }
  return null;
}

export class MenuNavigator {
  #dir: NavDir | null = null;
  #nextRepeat = 0;
  #focused: HTMLElement | null = null;

  clearFocus(): void {
    if (this.#focused) {
      this.#focused.classList.remove('pad-focus');
      this.#focused = null;
    }
    this.#dir = null;
  }

  #setFocus(el: HTMLElement | null): void {
    if (this.#focused && this.#focused !== el) this.#focused.classList.remove('pad-focus');
    this.#focused = el;
    if (!el) return;
    el.classList.add('pad-focus');
    el.focus({ preventScroll: false });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  step(
    now: number,
    raw: { down: Uint8Array; justPressed: Uint8Array; lx: number; ly: number },
    padActive: boolean,
    cb: MenuNavCallbacks,
  ): boolean {
    const roots = getActiveMenuRoots();
    if (roots.length === 0) {
      this.clearFocus();
      return false;
    }

    const items = collectFocusables(roots);
    if (items.length === 0) return false;

    const { down, justPressed, lx, ly } = raw;

    // Direzione corrente da D-Pad o stick sinistro.
    let dir: NavDir | null = null;
    if (down[GP.DPAD_UP] || ly < -0.55) dir = 'up';
    else if (down[GP.DPAD_DOWN] || ly > 0.55) dir = 'down';
    else if (down[GP.DPAD_LEFT] || lx < -0.55) dir = 'left';
    else if (down[GP.DPAD_RIGHT] || lx > 0.55) dir = 'right';

    let movedDir: NavDir | null = null;
    if (dir !== this.#dir) {
      this.#dir = dir;
      if (dir) {
        movedDir = dir;
        this.#nextRepeat = now + REPEAT_INITIAL_MS;
      }
    } else if (dir && now >= this.#nextRepeat) {
      movedDir = dir;
      this.#nextRepeat = now + REPEAT_STEP_MS;
    }

    const active = document.activeElement instanceof HTMLElement && items.includes(document.activeElement)
      ? document.activeElement
      : (this.#focused && items.includes(this.#focused) ? this.#focused : null);

    // Se il controller è attivo e il focus è andato perso (es. cambio schermata), evidenzia il primo elemento.
    const anyNavPress = movedDir !== null || justPressed[GP.A] || justPressed[GP.B] || justPressed[GP.MENU] || justPressed[GP.LB] || justPressed[GP.RB];
    if (!active && (padActive || anyNavPress)) {
      this.#setFocus(items[0]!);
      if (movedDir !== null || justPressed[GP.A]) return true;
    } else if (active && active !== this.#focused && (padActive || anyNavPress)) {
      this.#setFocus(active);
    }

    const current = this.#focused && items.includes(this.#focused) ? this.#focused : null;

    if (justPressed[GP.MENU]) {
      cb.onSound?.();
      if (cb.onStart) cb.onStart();
      else cb.onBack();
      return true;
    }

    if (justPressed[GP.B]) {
      cb.onSound?.();
      cb.onBack();
      return true;
    }

    // LB / RB: salta rapidamente tra pannello sinistro e destro (menu principale) o tra Squadra Rossa e Blu.
    if ((justPressed[GP.LB] || justPressed[GP.RB]) && roots.length === 2) {
      const targetRoot = justPressed[GP.LB] ? roots[0]! : roots[1]!;
      const sub = collectFocusables([targetRoot]);
      if (sub.length > 0) this.#setFocus(sub[0]!);
      return true;
    }

    if (movedDir && current) {
      // Gestione dedicata di slider (<input type="range">) con Sinistra/Destra.
      if (current instanceof HTMLInputElement && current.type === 'range' && (movedDir === 'left' || movedDir === 'right')) {
        const step = Number(current.step) || 0.05;
        const min = Number(current.min);
        const max = Number(current.max);
        const val = Number(current.value) + (movedDir === 'right' ? step : -step);
        const clamped = Math.max(min, Math.min(max, Math.round(val / step) * step));
        current.value = String(Number(clamped.toFixed(4)));
        current.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }
      // Gestione dedicata di <select> con Sinistra/Destra (evita popup nativi bloccanti).
      if (current instanceof HTMLSelectElement && (movedDir === 'left' || movedDir === 'right')) {
        const len = current.options.length;
        if (len > 0) {
          current.selectedIndex = (current.selectedIndex + (movedDir === 'right' ? 1 : len - 1)) % len;
          current.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return true;
      }

      const next = pickSpatial(items, current, movedDir);
      if (next) this.#setFocus(next);
      return true;
    }

    if (justPressed[GP.A] && current) {
      cb.onSound?.();
      if (current instanceof HTMLInputElement && current.type === 'checkbox') {
        current.checked = !current.checked;
        current.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (current instanceof HTMLSelectElement) {
        const len = current.options.length;
        if (len > 0) {
          current.selectedIndex = (current.selectedIndex + 1) % len;
          current.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else if (current instanceof HTMLInputElement && current.type !== 'range') {
        current.focus();
      } else {
        current.click();
      }
      return true;
    }

    return false;
  }
}
