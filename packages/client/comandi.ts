// Configurazione comandi (tastiera, mouse e rotella) e stato toggle mira.
import { BTN } from '../sim/sim.ts';

export type ActionId =
  | 'avanti' | 'indietro' | 'sinistra' | 'destra'
  | 'scatto' | 'salta' | 'accovacciati' | 'spara' | 'mira'
  | 'usa' | 'ricarica' | 'torcia' | 'cambia' | 'granata';

export interface ActionDef {
  id: ActionId;
  label: string;
  btn: number;
  def: string;
  /** Chiave secondaria attiva solo se l'azione usa il predefinito e nessun'altra azione la occupa. */
  alt?: string;
}

export const ACTIONS: readonly ActionDef[] = [
  { id: 'avanti', label: 'Avanti', btn: BTN.FWD, def: 'KeyW', alt: 'ArrowUp' },
  { id: 'indietro', label: 'Indietro', btn: BTN.BACK, def: 'KeyS', alt: 'ArrowDown' },
  { id: 'sinistra', label: 'Sinistra', btn: BTN.LEFT, def: 'KeyA', alt: 'ArrowLeft' },
  { id: 'destra', label: 'Destra', btn: BTN.RIGHT, def: 'KeyD', alt: 'ArrowRight' },
  { id: 'scatto', label: 'Scatto', btn: BTN.SPRINT, def: 'ShiftLeft', alt: 'ShiftRight' },
  { id: 'salta', label: 'Salta', btn: BTN.JUMP, def: 'Space' },
  { id: 'accovacciati', label: 'Accovacciati / Scivola', btn: BTN.CROUCH, def: 'ControlLeft', alt: 'KeyC' },
  { id: 'spara', label: 'Spara', btn: BTN.FIRE, def: 'Mouse0' },
  { id: 'mira', label: 'Mira', btn: BTN.AIM, def: 'Mouse2' },
  { id: 'usa', label: 'Usa / Ripara / Rialza', btn: BTN.USE, def: 'KeyF' },
  { id: 'ricarica', label: 'Ricarica', btn: BTN.RELOAD, def: 'KeyR' },
  { id: 'torcia', label: 'Colpo di torcia', btn: BTN.MELEE, def: 'KeyV' },
  { id: 'cambia', label: 'Cambia arma', btn: BTN.SWAP, def: 'KeyQ' },
  { id: 'granata', label: 'Pallina esplosiva', btn: BTN.GRENADE, def: 'KeyG' },
];

export type Bindings = Record<ActionId, string>;

export const RESERVED_CODES = new Set(['Escape', 'F2', 'F3']);
export const AIM_CANCEL_BTNS = BTN.SPRINT | BTN.RELOAD | BTN.SWAP | BTN.MELEE | BTN.GRENADE;
export const CROUCH_CANCEL_BTNS = BTN.SPRINT | BTN.JUMP;

export function defaultBindings(): Bindings {
  const out = {} as Bindings;
  for (const a of ACTIONS) out[a.id] = a.def;
  return out;
}

export function sanitizeBindings(raw: unknown): Bindings {
  const out = defaultBindings();
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  const used = new Set<string>();
  const locked = new Set<ActionId>();
  for (const a of ACTIONS) {
    const val = src[a.id];
    if (typeof val === 'string' && val.length > 0 && !RESERVED_CODES.has(val) && !used.has(val)) {
      out[a.id] = val;
      used.add(val);
      locked.add(a.id);
    }
  }
  // Evita collisioni tra chiavi salvate e predefiniti rimasti scoperti.
  for (const a of ACTIONS) {
    if (locked.has(a.id)) continue;
    if (!used.has(a.def)) {
      out[a.id] = a.def;
      used.add(a.def);
    } else if (a.alt && !used.has(a.alt)) {
      out[a.id] = a.alt;
      used.add(a.alt);
    } else {
      const free = ACTIONS.find((k) => !used.has(k.def))?.def ?? a.def;
      out[a.id] = free;
      used.add(free);
    }
  }
  return out;
}

export function rebindAction(bindings: Bindings, action: ActionId, code: string): Bindings {
  if (!code || RESERVED_CODES.has(code)) return bindings;
  const next = { ...bindings };
  const prev = next[action];
  if (prev === code) return next;
  const other = ACTIONS.find((a) => a.id !== action && next[a.id] === code);
  next[action] = code;
  if (other) next[other.id] = prev;
  return next;
}

export function buildCodeMap(bindings: Bindings): Map<string, number> {
  const map = new Map<string, number>();
  for (const a of ACTIONS) map.set(bindings[a.id], a.btn);
  for (const a of ACTIONS) {
    if (a.alt && bindings[a.id] === a.def && !map.has(a.alt)) map.set(a.alt, a.btn);
  }
  return map;
}

export function wheelAction(codeMap: Map<string, number>, deltaY: number): number {
  const code = deltaY < 0 ? 'WheelUp' : 'WheelDown';
  return codeMap.get(code) ?? BTN.SWAP;
}

export function mouseCode(button: number): string {
  return `Mouse${button}`;
}

export function keyLabel(code: string): string {
  switch (code) {
    case 'Mouse0': return 'Mouse SX';
    case 'Mouse1': return 'Mouse Centro';
    case 'Mouse2': return 'Mouse DX';
    case 'Mouse3': return 'Mouse 4';
    case 'Mouse4': return 'Mouse 5';
    case 'WheelUp': return 'Rotella ↑';
    case 'WheelDown': return 'Rotella ↓';
    case 'Space': return 'Spazio';
    case 'ShiftLeft': return 'Maiusc sx';
    case 'ShiftRight': return 'Maiusc dx';
    case 'ControlLeft': return 'Ctrl sx';
    case 'ControlRight': return 'Ctrl dx';
    case 'AltLeft': return 'Alt';
    case 'AltRight': return 'AltGr';
    case 'Tab': return 'Tab';
    case 'CapsLock': return 'Bloc Maiusc';
    case 'Enter': return 'Invio';
    case 'Backspace': return 'Backspace';
    case 'ArrowUp': return '↑';
    case 'ArrowDown': return '↓';
    case 'ArrowLeft': return '←';
    case 'ArrowRight': return '→';
    case 'Minus': return '-';
    case 'Equal': return '=';
    case 'BracketLeft': return '[';
    case 'BracketRight': return ']';
    case 'Semicolon': return ';';
    case 'Quote': return "'";
    case 'Comma': return ',';
    case 'Period': return '.';
    case 'Slash': return '/';
    case 'Backslash': return '\\';
    case 'Backquote': return '`';
  }
  if (code.startsWith('Mouse')) {
    const n = Number(code.slice(5));
    return Number.isFinite(n) ? `Mouse ${n + 1}` : code;
  }
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export function shortKeyLabel(code: string): string {
  if (code === 'ShiftLeft') return 'Maiusc';
  if (code === 'ControlLeft') return 'Ctrl';
  return keyLabel(code);
}

export function resolveButtons(held: number, tapped: number, aimToggle: boolean, aimToggled: boolean, crouchToggle = false, crouchToggled = false): number {
  let out = held | tapped;
  if (aimToggle) out = (out & ~BTN.AIM) | (aimToggled ? BTN.AIM : 0);
  if (crouchToggle) out = (out & ~BTN.CROUCH) | (crouchToggled ? BTN.CROUCH : 0);
  return out;
}
