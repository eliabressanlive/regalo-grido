import { BTN, DROP, EV, EYE, EYE_CROUCH, EYE_DOWN, EYE_SLIDE, LIFE, MAX_ENEMIES, MAX_GRENADES, MAX_PLAYERS, MAX_WEAPON_DROPS, P, PANELS, PHASE, PLAYER_WORDS, REFUSED, replayHash, S, SAME_FLOOR, Sim, ST, TAU, TEAM_COLORS, TEAM_MAX, TEAM_NAMES, TEAM_SHORT, TICK_HZ, TORCH, USE, USE_RANGE, WD, WEAPON_DROP_WORDS, type Config } from '../sim/sim.ts';
import { energia } from '../sim/energia.ts';
import { FLOOR_H } from '../sim/mappa.ts';
import { asMode, CHEAT, CMD_BYTES, EXPIRED, INPUT_HEAD, INPUT_REPEAT, isDmMode, KICKED, MATE, MODE_ID, MOVED, MSG, PLAYER_BYTES, readEvents, roomCapacity, SnapRing, type GameMode, type KillcamClip, type RoomInfo, type RosterEntry, type Summary } from '../proto/proto.ts';
import { Hands } from './arma.ts';
import { Sound } from './audio.ts';
import {
  ACTIONS, AIM_CANCEL_BTNS, buildCodeMap, CROUCH_CANCEL_BTNS, defaultBindings, keyLabel, mouseCode,
  rebindAction, resolveButtons, sanitizeBindings, shortKeyLabel, wheelAction,
  type ActionId, type Bindings,
} from './comandi.ts';
import { Console } from './console.ts';
import { computeAimAssist, GamepadManager, MenuNavigator, type AimAssistCtx, type GamepadOpt } from './gamepad.ts';
import { Hud } from './hud.ts';
import { loadArt } from './materia.ts';
import { Music } from './musica.ts';
import { Net } from './net.ts';
import { Radar } from './radar.ts';
import { loadBrinati } from './brinati.ts';
import { loadSkins, View } from './scene.ts';
import { loadSite } from './stanze.ts';
import { BADGE_COLORS, BADGE_NAMES, BADGE_WHAT, TRAP_NAMES } from './testi.ts';
import { Tocco } from './tocco.ts';

/** Lo decide scripts/pagina.ts: vero solo in client-prove.js, quello delle prove automatiche. */
declare const PROVE: boolean;

const STEP = 1000 / TICK_HZ;
/** Nemici e compagni mostrati con 4 tick (66 ms) di ritardo, tra due posizioni note. */
const DELAY_TICKS = 4;
/** Il server riavvolge al massimo 12 tick: oltre, i colpi visti non conterebbero più. */
const REWIND_TICKS = 12;
const HIST = 256;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const visita = params.has('visita');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Un telefono, girato o dritto: indicatori raccolti e campo visivo più stretto, con le dita come con il controller. */
const small = matchMedia('(max-height: 500px), (max-width: 500px)');

/** Al primo avvio c'è molto da scaricare, e intanto i pulsanti del menu sono spenti: la scritta dice perché e quanto manca. */
const loading = $('carica');
let loadedMB = 0;
const progress = new PerformanceObserver((l) => {
  for (const e of l.getEntries()) loadedMB += (e as PerformanceResourceTiming).encodedBodySize / 1e6;
  loading.textContent = `Scarico il gioco: ${Math.round(loadedMB)} di ${loading.dataset.mb} MB`;
  loading.style.setProperty('--fatto', `${loadedMB / Number(loading.dataset.mb) * 100}%`);
});
progress.observe({ type: 'resource', buffered: true });
let [wasm, config, art, clips, site, brinati, skinsArt] = await Promise.all([
  fetch('/sim.wasm').then((r) => r.arrayBuffer()) as Promise<ArrayBuffer | null>,
  fetch('/config.json').then((r) => r.json()) as Promise<Config & {
    squadra: { id: string; nome: string; colore: string }[];
    skin: { id: string; nome: string; ruolo: string; nota: string; colore: string }[];
  }>,
  loadArt() as Promise<Awaited<ReturnType<typeof loadArt>> | null>,
  fetch('/suoni.bin').then((r) => r.arrayBuffer()) as Promise<ArrayBuffer | null>,
  loadSite() as Promise<Awaited<ReturnType<typeof loadSite>> | null>,
  loadBrinati() as Promise<Awaited<ReturnType<typeof loadBrinati>> | null>,
  loadSkins() as Promise<Awaited<ReturnType<typeof loadSkins>> | null>,
]).catch((err) => {
  loading.textContent = 'Il gioco non si è scaricato. Controlla la rete e ricarica la pagina.';
  throw err;
}).finally(() => progress.disconnect());
loading.textContent = 'Preparo la sede…';
const [sim] = await Promise.all([Sim.load(wasm!, config, visita), new Promise((r) => setTimeout(r, 50))]); // il tempo di mostrare la scritta
const canvas = $<HTMLCanvasElement>('vista');
const view = new View(canvas, sim, config, calm, art!, site!, brinati!, skinsArt!);
const hands = new Hands(config.armi.map((a) => a.id), calm, art!);
if (visita) sim.x.sync_site(sim.site[S.gates]!, 0xffffffff); // il pacco va trovato giocando
const sound = new Sound(sim, clips!);
art = clips = site = brinati = skinsArt = null;
hands.onCue = (name, vol, rate) => sound.flat(name, vol, rate);
const hud = new Hud(), radar = new Radar($<HTMLCanvasElement>('radar-tela'), sim);
let roomMode: GameMode = 'brinati';
const isDm = () => isDmMode(roomMode);
const isTdm = () => roomMode === 'team_deathmatch';
const isGun = () => roomMode === 'gun_game';
/** Nome di ciò che ha eliminato qualcuno: un'arma, la torcia, una pallina o una trappola. */
const sourceName = (src: number): string => {
  if (src >= 1 && src <= config.armi.length) return config.armi[src - 1]!.nome;
  if (src === TORCH) return 'Torcia';
  if (src === 21) return 'Pallina esplosiva';
  if (src === 22) return TRAP_NAMES[0]!;
  if (src === 23) return TRAP_NAMES[1]!;
  return 'Eliminazione';
};
/** Nomi delle armi del Gioco delle armi, dalla prima all'ultima. */
const scala = sim.scala.map(sourceName);
/** Dalla mia parte: in Brinati tutti, a squadre la mia, in Free for All e nel Gioco delle armi nessuno. */
const isAlly = (i: number) => !isDm() || (isTdm() && playerTeams[i] === myTeam);
const TEAM_LABEL_COLORS = ['#ff8e97', '#7ec6ff'] as const;
const MODE_LABEL: Record<GameMode, string> = { brinati: 'Brinati', deathmatch: 'Free for All', team_deathmatch: 'Deathmatch a squadre', gun_game: 'Gioco delle armi' };
const modeLabel = (m: GameMode) => MODE_LABEL[m];
/** Voce del menu di ogni modalità. */
const MODE_BTN: Record<GameMode, string> = { brinati: 'voce-brinati', deathmatch: 'voce-deathmatch', team_deathmatch: 'voce-tdm', gun_game: 'voce-armi' };
const MODES = Object.keys(MODE_BTN) as GameMode[];

// ---- Opzioni ----

/** `fovTelefono`: campo visivo sugli schermi piccoli, a parte. `musica`: volume della musica, indipendente dal volume degli effetti di gioco. */
interface ClientOpt extends GamepadOpt { sens: number; fov: number; fovTelefono: number; volume: number; musica: number; musicaAttiva: boolean; aimToggle: boolean; crouchToggle: boolean; keys: Bindings }
const rawOpt = (() => { try { return JSON.parse(localStorage.getItem('regalo-grido') ?? '{}') as Record<string, unknown>; } catch { return {}; } })();
const opt: ClientOpt = {
  sens: typeof rawOpt.sens === 'number' ? rawOpt.sens : 1,
  fov: typeof rawOpt.fov === 'number' ? rawOpt.fov : 80,
  fovTelefono: typeof rawOpt.fovTelefono === 'number' ? rawOpt.fovTelefono : 60,
  volume: typeof rawOpt.volume === 'number' ? rawOpt.volume : 0.8,
  musica: typeof rawOpt.musica === 'number' ? rawOpt.musica : 0.4,
  musicaAttiva: rawOpt.musicaAttiva !== false,
  aimToggle: Boolean(rawOpt.aimToggle),
  crouchToggle: Boolean(rawOpt.crouchToggle),
  keys: sanitizeBindings(rawOpt.keys),
  padSens: typeof rawOpt.padSens === 'number' ? rawOpt.padSens : 1,
  padDeadzone: typeof rawOpt.padDeadzone === 'number' ? rawOpt.padDeadzone : 0.15,
  padInvertY: Boolean(rawOpt.padInvertY),
  padRumble: typeof rawOpt.padRumble === 'boolean' ? rawOpt.padRumble : true,
  padAimAssist: typeof rawOpt.padAimAssist === 'boolean' ? rawOpt.padAimAssist : true,
};
const saveOpt = () => localStorage.setItem('regalo-grido', JSON.stringify(opt));
let codeMap = buildCodeMap(opt.keys);
let inputMode: 'kbm' | 'gamepad' | 'tocco' = 'kbm';
/** Con le dita si tocca la scritta stessa (`#azione`). */
const useKey = () => (inputMode === 'gamepad' ? 'X' : inputMode === 'tocco' ? 'qui' : shortKeyLabel(opt.keys.usa));
/** Più stretto è, più i nemici si vedono grandi. */
const baseFov = () => (small.matches ? opt.fovTelefono : opt.fov);
/** Quanti gradi toglie la mira: sul telefono in proporzione, o l'ottica ingrandirebbe troppo. */
const zoomed = (deg: number) => (small.matches ? (deg * opt.fovTelefono) / 80 : deg);

const music = new Music($('musica-slot'), (text) => { $('musica-nota').textContent = text; });
const syncMusic = () => music.set(opt.musicaAttiva, opt.musica);

for (const k of ['sens', 'fov', 'volume', 'musica'] as const) {
  const el = $<HTMLInputElement>(k), out = el.nextElementSibling as HTMLOutputElement;
  const key = () => (k === 'fov' && small.matches ? 'fovTelefono' : k);
  const apply = () => {
    const v = opt[key()] = Number(el.value);
    out.value = k === 'fov' ? `${v}°` : k === 'sens' ? v.toFixed(2) : `${Math.round(v * 100)}%`;
    if (k === 'volume') sound.volume = v;
    else if (k === 'musica') syncMusic();
    saveOpt();
  };
  const load = () => {
    if (k === 'fov') el.min = small.matches ? '50' : '70';
    el.value = String(opt[key()]);
    apply();
  };
  el.addEventListener('input', apply);
  if (k === 'fov') small.addEventListener('change', load);
  load();
}

const musicOn = $<HTMLInputElement>('musica-attiva');
const syncMusicUi = () => { musicOn.checked = opt.musicaAttiva; $('musica-stato').textContent = opt.musicaAttiva ? 'Attiva' : 'Spenta'; };
musicOn.addEventListener('change', () => { opt.musicaAttiva = musicOn.checked; syncMusicUi(); syncMusic(); saveOpt(); });
syncMusicUi();

let listening: ActionId | null = null;
let aimToggled = false;
let crouchToggled = false;
/** Con le dita mira e accovacciata restano finché non si ritoccano: il pollice serve anche a girare la visuale. */
const aimStays = () => opt.aimToggle || inputMode === 'tocco';
const crouchStays = () => opt.crouchToggle || inputMode === 'tocco';
const toggleInput = $<HTMLInputElement>('mira-toggle');
const toggleOut = $('mira-toggle-stato');
const crouchToggleInput = $<HTMLInputElement>('accovaccia-toggle');
const crouchToggleOut = $('accovaccia-toggle-stato');
const syncAimToggleUi = () => {
  toggleInput.checked = opt.aimToggle;
  toggleOut.textContent = opt.aimToggle ? 'Attivo' : 'Tieni premuto';
  crouchToggleInput.checked = opt.crouchToggle;
  crouchToggleOut.textContent = opt.crouchToggle ? 'Attivo' : 'Tieni premuto';
};
toggleInput.addEventListener('change', () => {
  opt.aimToggle = toggleInput.checked;
  aimToggled = false;
  syncAimToggleUi();
  renderSummary();
  saveOpt();
});
crouchToggleInput.addEventListener('change', () => {
  opt.crouchToggle = crouchToggleInput.checked;
  crouchToggled = false;
  syncAimToggleUi();
  renderSummary();
  saveOpt();
});

const renderSummary = () => {
  const k = opt.keys, gun = isGun();
  const torch = `colpo di torcia: chi lo subisce torna all'arma prima${sim.scala.at(-1) === TORCH ? '. È anche l\'ultima arma' : ''}`;
  const rows: [string, string][] = inputMode === 'gamepad'
    ? [
      ['LS, L3, A', 'muoviti, scatta, salta'],
      ['B', opt.crouchToggle ? 'accovacciati (toggle) · in scatto: scivola' : 'accovacciati · in scatto: scivola'],
      ['RT, LT, RS', opt.aimToggle ? 'spara, mira (toggle), visuale' : 'spara, mira, visuale'],
      ...(gun ? [['X', 'ricarica'], ['R3', torch]] as [string, string][] : [
        ['X / LB', isDm() ? 'compra armi e munizioni, attiva trappole, apri il pacco (X contestuale)' : 'usa / ripara / rialza un collega (X contestuale o LB dedicato)'],
        ['X, R3, Y, RB', 'ricarica, colpo di torcia, cambia arma, pallina esplosiva (tieni per la miccia)'],
      ] as [string, string][]),
      ['Start, View', 'pausa / riprendi, misure'],
    ]
    : inputMode === 'tocco'
    ? [
      ['A sinistra', 'trascina per muoverti; in avanti oltre il cerchio: scatta'],
      ['A destra', 'trascina per girare la visuale, anche tenendo Spara, Mira o Pallina'],
      ['Mira, Giù', 'un tocco per attivare, uno per togliere · Giù in scatto: scivola'],
      ...(gun ? [['Torcia', torch]] as [string, string][] : [
        ['Scritte', isDm() ? 'tocca quella che compare per comprare armi e munizioni, attivare trappole, aprire il pacco' : 'tocca quella che compare per comprare, aprire, accendere; tienila premuta per riparare o rialzare un collega'],
        ['Pallina', 'tieni premuto per far bruciare la miccia, lascia per lanciare'],
      ] as [string, string][]),
    ]
    : [
      [`${[k.avanti, k.sinistra, k.indietro, k.destra].map(shortKeyLabel).join(' ')}, ${shortKeyLabel(k.scatto)}, ${shortKeyLabel(k.salta)}`, 'muoviti, scatta, salta'],
      [shortKeyLabel(k.accovacciati), opt.crouchToggle ? 'accovacciati (toggle) · in scatto: scivola' : 'accovacciati · in scatto: scivola'],
      [`${shortKeyLabel(k.spara)}, ${shortKeyLabel(k.mira)}`, opt.aimToggle ? 'spara, mira (toggle)' : 'spara, mira'],
      ...(gun ? [[shortKeyLabel(k.ricarica), 'ricarica'], [shortKeyLabel(k.torcia), torch]] as [string, string][] : [
        [shortKeyLabel(k.usa), isDm() ? 'compra armi e munizioni alle pareti, attiva trappole, apri il pacco' : 'tieni premuto per riparare o rialzare un collega, premi per comprare, aprire, accendere'],
        [[k.ricarica, k.torcia, k.cambia, k.granata].map(shortKeyLabel).join(', '), 'ricarica, colpo di torcia, cambia arma, pallina esplosiva (tieni per la miccia)'],
      ] as [string, string][]),
      ['Esc, F2, F3', 'pausa, console amministratore, misure'],
    ];
  $('riepilogo-comandi').replaceChildren(...rows.flatMap(([key, desc]) => {
    const dt = document.createElement('dt'); dt.textContent = key;
    const dd = document.createElement('dd'); dd.textContent = desc;
    return [dt, dd];
  }));
};

const renderControlsList = () => {
  $('comandi-lista').replaceChildren(...ACTIONS.map((a) => {
    const row = document.createElement('div');
    row.className = 'comando-riga';
    const span = document.createElement('span');
    span.textContent = a.label;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = listening === a.id ? 'tasto-btn ascolta' : 'tasto-btn';
    btn.textContent = listening === a.id ? 'Premi un tasto…' : keyLabel(opt.keys[a.id]);
    btn.addEventListener('click', () => {
      listening = listening === a.id ? null : a.id;
      $('comandi-nota').textContent = listening ? 'Premi tastiera, mouse o rotella · Esc annulla' : 'Clicca un comando per cambiarlo';
      renderControlsList();
    });
    row.append(span, btn);
    return row;
  }));
};

const applyRebind = (code: string) => {
  if (!listening) return;
  if (code === 'F2' || code === 'F3') { $('comandi-nota').textContent = 'F2 e F3 sono riservati a console e misure'; return; }
  opt.keys = rebindAction(opt.keys, listening, code);
  codeMap = buildCodeMap(opt.keys);
  listening = null;
  $('comandi-nota').textContent = 'Comando salvato';
  saveOpt();
  renderControlsList();
  renderSummary();
};

$('ripristina-comandi').addEventListener('click', () => {
  listening = null;
  opt.keys = defaultBindings();
  opt.aimToggle = false;
  opt.crouchToggle = false;
  aimToggled = false;
  crouchToggled = false;
  codeMap = buildCodeMap(opt.keys);
  $('comandi-nota').textContent = 'Comandi predefiniti ripristinati';
  saveOpt();
  syncAimToggleUi();
  renderControlsList();
  renderSummary();
});
syncAimToggleUi();
renderControlsList();
renderSummary();

// ---- Opzioni controller Xbox / joystick ----

const padSensInput = $<HTMLInputElement>('pad-sens');
const padDeadzoneInput = $<HTMLInputElement>('pad-deadzone');
const padInvertInput = $<HTMLInputElement>('pad-invert-y');
const padRumbleInput = $<HTMLInputElement>('pad-rumble');
const padAssistInput = $<HTMLInputElement>('pad-assist');

const syncPadUi = () => {
  padSensInput.value = String(opt.padSens);
  (padSensInput.nextElementSibling as HTMLOutputElement).value = opt.padSens.toFixed(2);
  padDeadzoneInput.value = String(opt.padDeadzone);
  (padDeadzoneInput.nextElementSibling as HTMLOutputElement).value = `${Math.round(opt.padDeadzone * 100)}%`;
  padInvertInput.checked = opt.padInvertY;
  $('pad-invert-y-stato').textContent = opt.padInvertY ? 'Invertito' : 'Normale';
  padRumbleInput.checked = opt.padRumble;
  $('pad-rumble-stato').textContent = opt.padRumble ? 'Attiva' : 'Spenta';
  padAssistInput.checked = opt.padAimAssist;
  $('pad-assist-stato').textContent = opt.padAimAssist ? 'Attiva' : 'Spenta';
};
padSensInput.addEventListener('input', () => { opt.padSens = Number(padSensInput.value); syncPadUi(); saveOpt(); });
padDeadzoneInput.addEventListener('input', () => { opt.padDeadzone = Number(padDeadzoneInput.value); syncPadUi(); saveOpt(); });
padInvertInput.addEventListener('change', () => { opt.padInvertY = padInvertInput.checked; syncPadUi(); saveOpt(); });
padRumbleInput.addEventListener('change', () => { opt.padRumble = padRumbleInput.checked; syncPadUi(); saveOpt(); });
padAssistInput.addEventListener('change', () => { opt.padAimAssist = padAssistInput.checked; syncPadUi(); saveOpt(); });
$('ripristina-pad').addEventListener('click', () => {
  opt.padSens = 1;
  opt.padDeadzone = 0.15;
  opt.padInvertY = false;
  opt.padRumble = true;
  opt.padAimAssist = true;
  syncPadUi();
  $('pad-nota').textContent = 'Impostazioni controller ripristinate';
  saveOpt();
});
syncPadUi();

/** Si gioca senza bloccare il mouse: con il controller o con le dita. */
let mouseless = false;
/** L'ultimo gesto è di un dito: i finti clic e movimenti del mouse che il browser aggiunge dopo un tocco non contano. */
let fingers = false;
const tocco = new Tocco($('gioco'), pauseGame);
const syncScreen = () => document.body.classList.toggle('compatto', small.matches || inputMode === 'tocco');
small.addEventListener('change', syncScreen);
syncScreen();
let padButtons = 0;
let padSuppressBtns = 0;
let wasLocked = false;
const menuNav = new MenuNavigator();
const padManager = new GamepadManager((connected, name) => {
  const menuPill = $('menu-pad-stato');
  menuPill.hidden = !connected;
  menuPill.classList.toggle('connesso', connected);
  $('menu-pad-testo').textContent = connected ? `${name} connesso` : '';
  const pausaPill = $('pausa-pad-stato');
  pausaPill.classList.toggle('connesso', connected);
  $('pausa-pad-testo').textContent = connected ? `${name} connesso` : 'Nessun controller rilevato · premi un tasto sul pad';
  if (connected) {
    if (me >= 0 && $('fine').hidden) hud.note(`${name} connesso`, 2.5);
  } else {
    padButtons = 0;
    padSuppressBtns = 0;
    menuNav.clearFocus();
    if (me >= 0 && inputMode === 'gamepad' && $('pausa').hidden && $('fine').hidden && $('console').hidden && !kc.active) {
      pauseGame();
      hud.note('Controller disconnesso', 3);
    }
  }
});

function setInputMode(mode: typeof inputMode): void {
  if (inputMode === mode) return;
  if (mode === 'tocco' || inputMode === 'tocco') aimToggled = crouchToggled = false;
  inputMode = mode;
  if (mode !== 'gamepad') menuNav.clearFocus();
  document.body.classList.toggle('tocco', mode === 'tocco');
  syncScreen();
  renderSummary();
}

function rumble(ms: number, weak: number, strong: number): void {
  if (inputMode === 'gamepad') padManager.rumble(ms, weak, strong, opt.padRumble, calm);
}

const isPlaying = () => me >= 0 && !kc.active && $('fine').hidden && $('console').hidden && $('pausa').hidden === true;

const noMouse = () => inputMode === 'tocco' || (inputMode === 'gamepad' && padManager.connected);
const unlock = () => { if (locked()) document.exitPointerLock(); }; // su iPhone il blocco del mouse non esiste
/** Con le dita no: aprirebbe la tastiera sopra mezza schermata. */
const focusField = (id: string) => { if (inputMode !== 'tocco') $(id).focus(); };

/**
 * Su Android il gioco va a schermo intero e ci resta in orizzontale. Safari non lo permette alle pagine:
 * lì si gioca nella finestra com'è, e a chi tiene il telefono dritto si dice di girarlo.
 */
async function landscape(): Promise<void> {
  const o = screen.orientation as (ScreenOrientation & { lock?: (to: string) => Promise<void> }) | undefined;
  if (document.fullscreenElement || !o?.lock || !matchMedia('(pointer: coarse)').matches || navigator.userActivation?.isActive === false) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await o.lock('landscape');
  } catch { /* si gioca nella finestra com'è */ }
}

/** A ogni clic o tocco che porta in partita: i browser concedono suoni e schermo intero solo da lì. */
function begin(): void {
  sound.start();
  if (inputMode !== 'tocco') return;
  void landscape();
  scrollTo(0, 0); // la tastiera a schermo può lasciare la pagina spostata
  navigator.wakeLock?.request('screen').catch(() => {}); // aspettando i colleghi lo schermo non si deve spegnere
}

function resumeGame(): void {
  begin();
  if (me < 0 || !$('fine').hidden || !$('console').hidden || kc.active) return;
  mouseless = true;
  padSuppressBtns = BTN.JUMP | BTN.CROUCH | BTN.USE | BTN.RELOAD | BTN.FIRE | BTN.AIM;
  tapped = 0;
  menuNav.clearFocus();
  $('pausa').hidden = true;
  $('pausa-titolo').textContent = 'In pausa';
  $('riprendi').textContent = 'Riprendi';
}

function pauseGame(): void {
  if (me < 0 || !$('fine').hidden || !$('console').hidden || kc.active) return;
  mouseless = false;
  buttons = padButtons = tapped = 0;
  aimToggled = false;
  crouchToggled = false;
  unlock();
  $('pausa').hidden = false;
  $('pausa-titolo').textContent = 'In pausa';
  $('riprendi').textContent = 'Riprendi';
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

// ---- Menu laterale, pannello Brinati e stanza unificata ----

const role = $<HTMLSelectElement>('ruolo');
for (const r of config.squadra) role.add(new Option(r.nome, r.id));
const syncRoleColor = () => {
  const c = config.squadra.find((s) => s.id === role.value)?.colore ?? '#ffb454';
  $('campo-ruolo').style.setProperty('--ruolo-colore', c);
};
let selectedSkin = params.get('skin') && config.skin.some((s) => s.id === params.get('skin')) ? params.get('skin')! : 'sandro';
const skinGrid = $('skin-grid');
const renderSkins = () => {
  skinGrid.replaceChildren(...config.skin.map((sk) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'skin-card';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(sk.id === selectedSkin));
    b.title = sk.nota;
    b.style.setProperty('--skin-colore', sk.colore);
    const title = document.createElement('strong');
    title.textContent = sk.nome;
    const sub = document.createElement('small');
    sub.textContent = sk.ruolo;
    b.append(title, sub);
    b.addEventListener('click', () => { selectedSkin = sk.id; renderSkins(); sendProfileNow(); });
    return b;
  }));
};
renderSkins();
$<HTMLInputElement>('nome').value = params.get('nome') ?? '';
if (params.has('ruolo') && config.squadra.some((s) => s.id === params.get('ruolo'))) role.value = params.get('ruolo')!;
syncRoleColor();

/** Rete peggiore del vero, per le prove: ?ritardo=80&jitter=10&perdita=3 (ms, ms, %). */
const bad = PROVE && (params.has('ritardo') || params.has('perdita'))
  ? { ritardo: Number(params.get('ritardo') ?? 0), jitter: Number(params.get('jitter') ?? 0), perdita: Number(params.get('perdita') ?? 0) / 100 } : null;
/** Resta nella scheda: ricaricando la pagina si ritrova il proprio posto nella stessa stanza. */
const SEAT = 'regalo-grido-posto';
interface SavedSeat { chiave: string; stanza: string; nomeStanza: string; modo?: GameMode; nome: string; ruolo: string; skin?: string; squadra?: 0 | 1 }
let seat: SavedSeat | null = (() => {
  try {
    const s = JSON.parse(sessionStorage.getItem(SEAT) ?? 'null') as Partial<SavedSeat> | null;
    const m = asMode(s?.modo);
    return s && typeof s.chiave === 'string' && typeof s.stanza === 'string' && typeof s.nome === 'string' && typeof s.ruolo === 'string'
      ? { chiave: s.chiave, stanza: s.stanza, nomeStanza: s.nomeStanza ?? 'Stanza', modo: m, nome: s.nome, ruolo: s.ruolo, skin: s.skin, squadra: s.squadra === 1 ? 1 : 0 } : null;
  } catch { return null; }
})();
if (seat && !visita) {
  $<HTMLInputElement>('nome').value ||= seat.nome;
  if (!params.has('ruolo') && config.squadra.some((s) => s.id === seat!.ruolo)) role.value = seat.ruolo;
  if (!params.has('skin') && seat.skin && config.skin.some((s) => s.id === seat!.skin)) { selectedSkin = seat.skin; renderSkins(); }
  syncRoleColor();
}

type ConnectTarget = { crea: true; nomeStanza: string; modo: GameMode } | { crea: false; id: string; nome: string };
let panelMode: GameMode | null = null;
let pendingJoin: RoomInfo | null = null;
let roomId = '';
let roomName = '';
let roomHost = -1;
let waitingId = -1;
let inAttesa = false;
let lastRoster: RosterEntry[] = [];
let reconnectTimer = 0;
let profileTimer = 0;
let pollTimer = 0;
let roomsCache = '';
let roomsList: RoomInfo[] = [];

const fmtClock = (secs: number) => {
  const s = Math.max(0, Math.ceil(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
let net: Net | null = null;
const admin = new Console(config, (id) => sim.tune(id), (m) => net?.json(m), () => showConsole(false));
/** Aperta sopra la partita (o la sala d'attesa), che non si ferma: chi la usa intanto è fermo. */
function showConsole(on: boolean): void {
  if (visita || (on && me < 0 && !inAttesa)) return;
  $('console').hidden = !on;
  if (on) {
    mouseless = false;
    padButtons = 0;
    unlock();
    $('pausa').hidden = true;
    admin.mode(roomMode, me >= 0);
    focusField($('admin-accesso').hidden ? 'admin-chiudi' : 'admin-codice');
  } else if (me >= 0 && $('fine').hidden && !kc.active) {
    if (noMouse()) resumeGame();
    else { $('pausa').hidden = false; void lock(); }
  }
}
$('apri-console').addEventListener('click', () => showConsole(true));
function toggleStats(): void {
  const off = $('misure').hidden = !$('misure').hidden;
  $('apri-misure').textContent = off ? 'Misure (F3)' : 'Nascondi misure (F3)';
}
$('apri-misure').addEventListener('click', toggleStats);
let lostAt = 0; // quando è caduto il collegamento, 0 se c'è
let me = -1;
let base = 0; // dove comincia il mio giocatore nella memoria del core
const names: string[] = [];
const playerSkins: string[] = Array(MAX_PLAYERS).fill('sandro');
const playerColors: string[] = Array(MAX_PLAYERS).fill('#ffb454');
const playerTeams: (0 | 1)[] = Array(MAX_PLAYERS).fill(0);
let myTeam: 0 | 1 = 0;
let pendingTeam: 0 | 1 = 0;
const away: boolean[] = [];
const mateName = (i: number) => names[i] ?? 'Un collega';
let lastKillerId = -1;
let lastKillerName = '';
let lastKillerWeapon = '';
let lastSummary: Summary | null = null;

function stopPolling(): void {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
}

function sendProfileNow(teamOverride?: 0 | 1): void {
  if (profileTimer) { clearTimeout(profileTimer); profileTimer = 0; }
  if (!inAttesa || !net) return;
  const typed = $<HTMLInputElement>('nome').value;
  const sq = isTdm() ? (teamOverride ?? myTeam) : undefined;
  net.json({ t: 'profilo', nome: typed, ruolo: role.value, skin: selectedSkin, ...(sq !== undefined ? { squadra: sq } : {}) });
  if (seat) {
    seat.nome = typed.trim() || lastRoster.find((g) => g.id === waitingId)?.nome || `Collega ${waitingId + 1}`;
    seat.ruolo = role.value;
    seat.skin = selectedSkin;
    if (sq !== undefined) seat.squadra = sq;
  }
}

function scheduleProfile(): void {
  if (!inAttesa || !net) return;
  if (profileTimer) clearTimeout(profileTimer);
  profileTimer = window.setTimeout(() => sendProfileNow(), 150);
}

role.addEventListener('change', () => { syncRoleColor(); sendProfileNow(); });
$<HTMLInputElement>('nome').addEventListener('input', scheduleProfile);
$<HTMLInputElement>('nome').addEventListener('change', () => sendProfileNow());
$<HTMLInputElement>('nome').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && pendingJoin && !net) { e.preventDefault(); joinOngoingMatch(); }
});

function renderTeamPicker(c0: number, c1: number, chosen: 0 | 1): void {
  $('tdm-cnt-rossa').textContent = `${c0}/${TEAM_MAX}`;
  $('tdm-cnt-blu').textContent = `${c1}/${TEAM_MAX}`;
  const b0 = $<HTMLButtonElement>('tdm-btn-rossa'), b1 = $<HTMLButtonElement>('tdm-btn-blu');
  b0.classList.toggle('attiva', chosen === 0);
  b1.classList.toggle('attiva', chosen === 1);
  b0.disabled = chosen !== 0 && c0 >= TEAM_MAX;
  b1.disabled = chosen !== 1 && c1 >= TEAM_MAX;
}

function pickTeamClick(target: 0 | 1): void {
  if (inAttesa && isTdm()) {
    sendProfileNow(target);
  } else if (pendingJoin && pendingJoin.modo === 'team_deathmatch') {
    const [c0, c1] = pendingJoin.squadre ?? [0, 0];
    if ((target === 0 ? c0 : c1) >= TEAM_MAX) return;
    pendingTeam = target;
    renderTeamPicker(c0, c1, pendingTeam);
  }
}
$('tdm-btn-rossa').addEventListener('click', () => pickTeamClick(0));
$('tdm-btn-blu').addEventListener('click', () => pickTeamClick(1));

function setModePanel(mode: GameMode | null): void {
  panelMode = mode;
  $('pannello-brinati').hidden = mode === null;
  for (const m of MODES) {
    $(MODE_BTN[m]).classList.toggle('attiva', mode === m);
    $(MODE_BTN[m]).setAttribute('aria-expanded', String(mode === m));
  }
  if (mode !== null) {
    $('modo-titolo').textContent = modeLabel(mode);
    $('modo-kicker').textContent = mode === 'team_deathmatch'
      ? 'Squadra Rossa vs Blu · 5 min · max 5v5'
      : mode === 'deathmatch'
        ? `Tutti contro tutti · 5 min · 1–${roomCapacity(mode)} giocatori`
        : mode === 'gun_game'
          ? `Una scala di ${scala.length} armi · max 10 min · 1–${roomCapacity(mode)} giocatori`
          : `Modalità cooperativa · 1–${roomCapacity(mode)} giocatori`;
    $('crea-kicker').textContent = `Modalità ${modeLabel(mode)}`;
    $('pannello-brinati').setAttribute('aria-label', `Stanze ${modeLabel(mode)}`);
    $('brinati-messaggio').textContent = '';
    renderRooms();
    roomsCache = '';
    void refreshRooms();
  } else {
    closeCreateModal();
    $('brinati-messaggio').textContent = '';
  }
}

function openCreateModal(): void {
  if (net || me >= 0 || inAttesa || !panelMode) return;
  $('brinati-messaggio').textContent = '';
  $('crea-messaggio').textContent = '';
  $<HTMLInputElement>('nome-stanza').value = '';
  $('crea-stanza-velo').hidden = false;
  $('crea-stanza-modale').hidden = false;
  focusField('nome-stanza');
}

function closeCreateModal(): void {
  $('crea-stanza-velo').hidden = true;
  $('crea-stanza-modale').hidden = true;
  $('crea-messaggio').textContent = '';
}

function syncSeatBanner(): void {
  if (!seat) { $('rientro-box').hidden = true; return; }
  if (roomsCache === '') return; // aspetta il primo elenco dal server prima di giudicare
  const found = roomsList.find((r) => r.id === seat!.stanza);
  if (!found) {
    seat = null;
    sessionStorage.removeItem(SEAT);
    $('rientro-box').hidden = true;
    return;
  }
  $('rientro-testo').textContent = `Posto riservato in «${found.nome}» come ${seat.nome}`;
  $('rientro-box').hidden = false;
}

function openOngoingRoom(r: RoomInfo): void {
  pendingJoin = r;
  stopPolling();
  closeCreateModal();
  $('menu-principale').hidden = true;
  $('pannello-brinati').hidden = true;
  $('attesa-messaggio').textContent = '';
  const dm = isDmMode(r.modo), tdm = r.modo === 'team_deathmatch';
  $('attesa-kicker').textContent = `${r.fase === 'fine' ? 'Fine partita' : 'Partita in corso'} · ${modeLabel(r.modo)}`;
  $('attesa-nome').textContent = r.nome;
  $('attesa-conteggio').textContent = `${r.giocatori} / ${r.massimo}`;
  $('attesa-lista-etichetta').textContent = tdm ? 'Scegli squadra' : dm ? 'Giocatori' : 'Squadra';
  $('squadra-stato').textContent = r.fase === 'fine' ? 'Riepilogo' : dm ? fmtClock(r.tempo) : r.ondata > 0 ? `Ondata ${r.ondata}` : 'In avvio';
  $('tdm-scelta').hidden = !tdm;
  if (tdm) {
    const [c0, c1] = r.squadre ?? [0, 0];
    pendingTeam = (c0 <= c1 && c0 < TEAM_MAX) ? 0 : (c1 < TEAM_MAX ? 1 : 0);
    renderTeamPicker(c0, c1, pendingTeam);
  }
  $('attesa-squadra').replaceChildren();
  $('attesa-nota').textContent = r.fase === 'fine'
    ? 'La partita è appena terminata. Scegli nome, reparto e personaggio per unirti alla prossima.'
    : tdm
      ? 'Scegli la tua squadra'
      : dm
        ? r.modo === 'gun_game'
          ? 'Il Gioco delle armi è già avviato. Scegli nome, reparto e personaggio per entrare subito dalla prima arma.'
          : 'Il Free for All è già avviato. Scegli nome, reparto e personaggio per entrare subito da 0 punti.'
        : 'La partita è già avviata. Scegli nome, reparto e personaggio per entrare subito.';
  $('avvia-partita').hidden = true;
  $('entra-partita').hidden = false;
  $('sala-attesa').hidden = false;
  focusField('nome');
}

function renderRooms(): void {
  const mode = panelMode ?? 'brinati';
  const filtered = roomsList.filter((r) => (r.modo ?? 'brinati') === mode);
  $('stanze-conteggio').textContent = String(filtered.length);
  $('stanze-vuote').textContent = mode === 'team_deathmatch'
    ? 'Nessuna stanza Deathmatch a squadre attiva al momento. Creane una nuova per sfidarvi in squadra.'
    : mode === 'deathmatch'
      ? 'Nessuna stanza Free for All attiva al momento. Creane una nuova per sfidare gli altri.'
      : mode === 'gun_game'
        ? 'Nessuna stanza Gioco delle armi attiva al momento. Creane una nuova: vince chi completa la scala.'
        : 'Nessuna stanza attiva al momento. Creane una nuova per iniziare.';
  $('stanze-vuote').hidden = filtered.length > 0;
  $('stanze-lista').replaceChildren(...filtered.map((r) => {
    const li = document.createElement('li');
    li.className = 'stanza-riga';
    const info = document.createElement('div');
    info.className = 'stanza-info';
    const title = document.createElement('strong');
    title.textContent = r.nome;
    const meta = document.createElement('small');
    meta.className = r.fase;
    const status = r.fase === 'attesa'
      ? 'In attesa'
      : r.fase === 'fine'
        ? 'Fine partita'
        : isDmMode(r.modo)
          ? `In corso · ${fmtClock(r.tempo)}`
          : r.ondata > 0 ? `Ondata ${r.ondata}` : 'In avvio';
    const teamTag = r.modo === 'team_deathmatch' && r.squadre ? ` · R ${r.squadre[0]}/5 vs B ${r.squadre[1]}/5` : '';
    meta.textContent = `${r.giocatori}/${r.massimo} giocatori${teamTag} · ${status}`;
    info.append(title, meta);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-secondario';
    btn.dataset.stanza = r.id;
    const full = r.giocatori >= r.massimo;
    btn.disabled = full;
    btn.textContent = full ? 'Piena' : 'Unisciti';
    if (!full) btn.addEventListener('click', () => {
      if (net || me >= 0 || inAttesa) return;
      if (r.fase === 'attesa') {
        begin();
        seat = null;
        sessionStorage.removeItem(SEAT);
        $('brinati-messaggio').textContent = 'Ingresso nella stanza…';
        connect({ crea: false, id: r.id, nome: r.nome }, { nome: $<HTMLInputElement>('nome').value, ruolo: role.value, skin: selectedSkin });
      } else {
        openOngoingRoom(r);
      }
    });
    li.append(info, btn);
    return li;
  }));
}

async function refreshRooms(): Promise<void> {
  if (visita || $('menu-principale').hidden) return;
  try {
    const res = await fetch('/stanze', { cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    if (text !== roomsCache) {
      roomsCache = text;
      roomsList = JSON.parse(text) as RoomInfo[];
      renderRooms();
    }
    syncSeatBanner();
  } catch { /* server temporaneamente non raggiungibile */ }
}

function showMainMenu(msg = '', openPanel: GameMode | null = null): void {
  if (visita) return;
  closeCreateModal();
  for (const id of ['sala-attesa', 'visita-scheda', 'pausa', 'fine', 'console', 'gioco', 'killcam']) $(id).hidden = true;
  $('menu-principale').hidden = false;
  $('attesa-messaggio').textContent = '';
  setModePanel(openPanel);
  if (openPanel) {
    $('brinati-messaggio').textContent = msg;
    $('menu-messaggio').textContent = '';
  } else {
    $('menu-messaggio').textContent = msg;
    $('brinati-messaggio').textContent = '';
  }
  roomsCache = '';
  stopPolling();
  void refreshRooms();
  pollTimer = window.setInterval(() => void refreshRooms(), 2000);
}

function renderWaitingRoom(): void {
  const dm = isDm(), tdm = isTdm(), cap = roomCapacity(roomMode);
  $('attesa-kicker').textContent = `Sala d'attesa · ${modeLabel(roomMode)}`;
  $('attesa-nome').textContent = roomName;
  $('attesa-conteggio').textContent = `${lastRoster.length} / ${cap}`;
  $('attesa-lista-etichetta').textContent = tdm ? 'Squadra' : dm ? 'Giocatori' : 'Squadra';
  $('squadra-stato').textContent = 'In attesa';
  $('tdm-scelta').hidden = !tdm;
  const makeRow = (g: RosterEntry) => {
    const r = config.squadra.find((s) => s.id === g.ruolo);
    const sk = config.skin.find((s) => s.id === (g.skin ?? 'sandro'));
    const li = document.createElement('li');
    li.className = 'attesa-giocatore';
    const left = document.createElement('div');
    left.className = 'attesa-giocatore-sx';
    const dot = document.createElement('span');
    dot.className = 'attesa-dot';
    dot.style.setProperty('--colore', tdm ? TEAM_COLORS[g.squadra ?? 0]! : (r?.colore ?? '#ffb454'));
    const txt = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = `${g.nome}${g.id === waitingId ? ' (tu)' : ''}`;
    const sub = document.createElement('small');
    sub.textContent = `${sk?.nome ?? 'Sandro'} · ${r?.nome ?? ''}`;
    txt.append(name, sub);
    left.append(dot, txt);
    li.append(left);
    if (g.id === roomHost) {
      const badge = document.createElement('span');
      badge.className = 'host-pill';
      badge.textContent = 'Host';
      li.append(badge);
    }
    return li;
  };
  if (tdm) {
    const t0 = lastRoster.filter((g) => (g.squadra ?? 0) === 0);
    const t1 = lastRoster.filter((g) => g.squadra === 1);
    renderTeamPicker(t0.length, t1.length, myTeam);
    const items: HTMLElement[] = [];
    for (const [idx, list] of [[0, t0], [1, t1]] as const) {
      const hd = document.createElement('li');
      hd.className = 'tdm-gruppo-titolo';
      hd.style.setProperty('--tc', TEAM_COLORS[idx]!);
      hd.textContent = `${TEAM_NAMES[idx]} · ${list.length}/${TEAM_MAX}`;
      items.push(hd, ...list.map(makeRow));
    }
    $('attesa-squadra').replaceChildren(...items);
  } else {
    $('attesa-squadra').replaceChildren(...lastRoster.map(makeRow));
  }
  const isHost = waitingId >= 0 && waitingId === roomHost;
  $('avvia-partita').hidden = !isHost;
  $('entra-partita').hidden = true;
  const hostEntry = lastRoster.find((g) => g.id === roomHost);
  $('attesa-nota').textContent = isHost
    ? (tdm ? '' : '')
    : hostEntry ? `In attesa di ${hostEntry.nome}…` : 'In attesa dell\'avvio della partita…';
}

function start(id: number, look?: number): void {
  me = id;
  base = me * PLAYER_WORDS;
  stopKillcam(false);
  lastSummary = null;
  lastKillerId = -1;
  lastKillerName = '';
  lastKillerWeapon = '';
  dmBoardKey = '';
  sim.x.set_mode(MODE_ID[roomMode]);
  for (let i = 0; i < MAX_PLAYERS; i++) sim.playersU[i * PLAYER_WORDS + P.alive] = LIFE.DEAD;
  if (isTdm()) sim.x.set_team(me, myTeam);
  sim.x.join(me);
  // Collegamento nuovo: comandi, snapshot e orologio ripartono da zero.
  seq = lastTick = clockOffset = ring.len = ring.ack = gap = 0;
  delay = DELAY_TICKS;
  lastHeard = performance.now();
  easeX = easeZ = 0;
  view.refresh();
  fallen.fill(-1);
  sim.view.state.fill(ST.FREE);
  sim.pview.alive.fill(LIFE.DEAD);
  sim.pview.crouch.fill(0);
  if (look !== undefined) { yaw = look; pitch = 0; }
  lostAt = 0;
  aimToggled = false;
  crouchToggled = false;
  pendingJoin = null;
  stopPolling();
  closeCreateModal();
  hud.show('perso', false);
  const dm = isDm(), tdm = isTdm();
  renderSummary();
  hud.text('ondata-label', isGun() ? 'arma' : dm ? 'punti' : 'ondata');
  hud.show('granate', !isGun());
  hands.soloTorcia = isGun();
  hud.show('dm-timer', dm && !tdm && !visita);
  hud.show('tdm-barra', tdm && !visita);
  hud.show('dm-feed', dm && !visita);
  hud.show('dm-classifica', dm && !visita);
  for (const id of ['menu-principale', 'pannello-brinati', 'sala-attesa', 'visita-scheda']) $(id).hidden = true;
  $('gioco').hidden = false;
  $('tocco').dataset.modo = visita ? 'visita' : roomMode;
  if ($('fine').hidden && $('console').hidden) {
    if (noMouse()) {
      resumeGame();
    } else if (document.pointerLockElement !== canvas) {
      mouseless = false;
      $('pausa').hidden = false;
    }
  }
  music.play();
}

function leaveRoom(msg = '', openPanel: GameMode | null = null): void {
  if (visita) { location.href = location.pathname; return; }
  music.stop();
  stopKillcam(false);
  lastSummary = null;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = 0; }
  if (profileTimer) { clearTimeout(profileTimer); profileTimer = 0; }
  if (net) { net.close(true); net = null; }
  seat = null;
  sessionStorage.removeItem(SEAT);
  unlock();
  mouseless = false;
  padButtons = 0;
  padSuppressBtns = 0;
  padManager.resetInput();
  me = -1;
  base = 0;
  inAttesa = false;
  waitingId = -1;
  roomId = '';
  roomName = '';
  roomMode = 'brinati';
  roomHost = -1;
  lastRoster = [];
  pendingJoin = null;
  lostAt = 0;
  lastKillerId = -1;
  lastKillerName = '';
  lastKillerWeapon = '';
  dmBoardKey = '';
  buttons = tapped = 0;
  aimToggled = false;
  kick = turnX = turnY = landed = 0;
  trigger = false;
  seq = lastTick = clockOffset = ring.len = ring.ack = gap = 0;
  delay = DELAY_TICKS;
  easeX = easeZ = 0;
  prevX = prevY = prevZ = 0;
  yaw = Math.PI;
  pitch = 0;
  names.length = 0;
  away.length = 0;
  playerSkins.fill('sandro');
  playerColors.fill('#ffb454');
  playerTeams.fill(0);
  myTeam = pendingTeam = 0;
  fallen.fill(-1);
  roomNow = litNow = -1;
  stormNow = false;
  gShown = -1;
  gCookShown = false;
  bonusKey = '';
  badgeKey = '';
  upShown = false;
  heatHot = heatLock = false;
  $('badge').replaceChildren();
  $('nome-arma').classList.remove('potenziata');
  $('calore').classList.remove('caldo', 'blocco');
  for (let i = 0; i < MAX_PLAYERS; i++) { sim.x.leave(i); calls[i]!.hidden = true; calls[i]!.classList.remove('aiuto'); view.name(i, ''); view.setMateUpgraded(i, false); }
  sim.x.set_mode(MODE_ID.brinati);
  sim.x.start_match(1);
  sim.x.leave(0);
  sim.view.state.fill(ST.FREE);
  sim.pview.alive.fill(LIFE.DEAD);
  sim.anim.pshow.fill(0);
  sim.anim.pweapon.fill(0);
  sim.anim.pflags.fill(0);
  view.setGrenades(0, gOut);
  view.roll = 0;
  view.camera.fov = baseFov();
  view.camera.updateProjectionMatrix();
  view.refresh();
  hud.reset();
  $('pausa-titolo').textContent = 'Clicca per giocare';
  $('riprendi').textContent = 'Gioca';
  showMainMenu(msg, openPanel);
}

function showConnectError(msg: string): void {
  if (!$('crea-stanza-modale').hidden) $('crea-messaggio').textContent = msg;
  else if (!$('sala-attesa').hidden && pendingJoin) $('attesa-messaggio').textContent = msg;
  else showMainMenu(msg, panelMode);
}

interface ConnectProfile { nome: string; ruolo: string; skin: string; chiave?: string; squadra?: 0 | 1 }
function connect(target: ConnectTarget, profile: ConnectProfile): void {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = 0; }
  const n = net = new Net(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`, bad);
  n.onJson = (m) => {
    if (net !== n) return;
    if (m.t === 'benvenuto') {
      roomId = m.stanza;
      roomName = m.nomeStanza;
      roomMode = asMode(m.modo);
      roomHost = m.host;
      myTeam = m.squadra === 1 ? 1 : 0;
      pendingJoin = null;
      seat = { chiave: m.chiave, stanza: m.stanza, nomeStanza: m.nomeStanza, modo: roomMode, nome: profile.nome.trim() || `Collega ${m.id + 1}`, ruolo: profile.ruolo, skin: profile.skin, squadra: myTeam };
      $('brinati-messaggio').textContent = '';
      $('menu-messaggio').textContent = '';
      $('attesa-messaggio').textContent = '';
      if (m.fase === PHASE.IDLE) {
        inAttesa = true;
        waitingId = m.id;
        stopPolling();
        closeCreateModal();
        $('menu-principale').hidden = true;
        $('pannello-brinati').hidden = true;
        $('sala-attesa').hidden = false;
        admin.mode(roomMode, false);
        admin.welcome();
        renderWaitingRoom();
        focusField('nome');
      } else {
        inAttesa = false;
        waitingId = -1;
        sessionStorage.setItem(SEAT, JSON.stringify(seat));
        if (m.yaw === undefined) hud.show('fine', false); // posto nuovo: il riepilogo di prima non c'entra più
        start(m.id, m.yaw);
        admin.mode(roomMode, true);
        admin.welcome();
        if (m.yaw !== undefined) hud.note(isDm() ? 'Di nuovo in arena' : 'Di nuovo con la squadra');
      }
    } else if (m.t === 'squadra') {
      roomHost = m.host;
      lastRoster = m.giocatori;
      const mine = m.giocatori.find((g) => g.id === (me >= 0 ? me : waitingId));
      if (mine) {
        if (mine.squadra === 0 || mine.squadra === 1) myTeam = mine.squadra;
        if (seat) { seat.nome = mine.nome; seat.ruolo = mine.ruolo; seat.skin = mine.skin; if (mine.squadra !== undefined) seat.squadra = mine.squadra; }
      }
      roster(m.giocatori);
      if (me >= 0 || inAttesa) admin.roster(m.giocatori, me >= 0 ? me : waitingId);
      if (inAttesa) renderWaitingRoom();
      if (!$('fine').hidden) syncFineHost();
    } else if (m.t === 'admin') admin.answer(m.ok);
    else if (m.t === 'valori') { for (const [id, v] of Object.entries(m.valori)) sim.tune(id, v); admin.values(m.valori); }
    else if (m.t === 'fine') {
      mouseless = false;
      padButtons = 0;
      unlock();
      hud.show('pausa', false);
      lastSummary = m;
      if (isDmMode(m.modo) && m.killcam) startKillcam(m.killcam, m);
      else openSummary(m);
    } else if (m.t === 'via') {
      stopKillcam(false);
      lastSummary = null;
      lastKillerId = -1;
      lastKillerName = '';
      lastKillerWeapon = '';
      dmBoardKey = '';
      $('dm-feed').replaceChildren();
      if (inAttesa) {
        inAttesa = false;
        if (seat) {
          const mine = lastRoster.find((g) => g.id === waitingId);
          seat.nome = mine?.nome || $<HTMLInputElement>('nome').value.trim() || seat.nome;
          seat.ruolo = role.value;
          seat.skin = selectedSkin;
          if (isTdm()) seat.squadra = myTeam;
          sessionStorage.setItem(SEAT, JSON.stringify(seat));
        }
        $('sala-attesa').hidden = true;
        start(waitingId);
        waitingId = -1;
        admin.mode(roomMode, true);
        roster(lastRoster);
        admin.roster(lastRoster, me);
      } else {
        easeX = easeZ = 0;
        view.refresh();
        hud.show('fine', false);
        if (noMouse() && $('console').hidden) {
          resumeGame();
        } else {
          $('pausa').hidden = document.pointerLockElement === canvas || !$('console').hidden;
        }
        if (m.riavvio) hud.note('Un amministratore ha riavviato la partita', 4);
        else if (m.motivo === 'squadre') hud.note('Entrambe le squadre sono in campo: la partita riparte!', 4);
      }
    } else if (m.t === 'pieno') {
      n.onClose = () => {};
      net = null;
      if (me >= 0) hud.text('perso', 'Il tuo posto è stato preso: la stanza è al completo.');
      else showConnectError('La stanza (o la squadra scelta) è al completo.');
    } else if (m.t === 'stanza-mancante') {
      n.onClose = () => {};
      net = null;
      seat = null;
      sessionStorage.removeItem(SEAT);
      if (me >= 0 || inAttesa) leaveRoom('La stanza non esiste più.', roomMode);
      else showConnectError('Questa stanza non esiste più.');
    } else if (m.t === 'troppe-stanze') {
      n.onClose = () => {};
      net = null;
      showConnectError(m.tue ? `Dalla tua rete ci sono già ${m.tue} stanze aperte: entra in una di quelle o aspetta che si chiuda.` : 'Troppe stanze aperte al momento.');
    }
  };
  n.onBinary = (v) => { if (net === n) onBinary(v); };
  n.onClose = (code) => {
    if (net !== n) return;
    net = null;
    if (code === EXPIRED) { leaveRoom('La stanza era ferma da troppo tempo ed è stata chiusa.', roomMode); return; }
    if (code === CHEAT) { leaveRoom('Allontanato dalla stanza: il gioco ha rilevato comandi non regolari. Potrai rientrarci tra 10 minuti.', roomMode); return; }
    if (inAttesa) { leaveRoom('Collegamento perso con la sala d\'attesa.', roomMode); return; }
    if (me < 0) { showConnectError('Il server non risponde.'); return; }
    lostAt ||= performance.now();
    $('console').hidden = true;
    buttons = 0;
    hud.text('perso', code === MOVED ? 'Stai giocando in un\'altra scheda: questa si ferma.' : code === KICKED ? 'Un amministratore ti ha tolto dalla partita. Per rientrare ricarica la pagina.' : 'Collegamento perso. Provo a rientrare…');
    hud.show('perso', true);
    if (code === KICKED) { seat = null; sessionStorage.removeItem(SEAT); }
    if (code === MOVED || code === KICKED) { music.stop(); unlock(); return; }
    reconnectTimer = window.setTimeout(() => connect(
      { crea: false, id: roomId, nome: roomName },
      { nome: seat?.nome || profile.nome, ruolo: seat?.ruolo || profile.ruolo, skin: seat?.skin || profile.skin, chiave: seat?.chiave },
    ), 1000);
  };
  const roomOpts = target.crea
    ? { crea: true, nomeStanza: target.nomeStanza, modo: target.modo }
    : { stanza: target.id, chiave: profile.chiave, ...(profile.squadra !== undefined ? { squadra: profile.squadra } : {}) };
  n.hello(profile.nome, profile.ruolo, profile.skin, params.get('trasporto') !== 'ws', roomOpts);
}

function joinOngoingMatch(): void {
  if (!pendingJoin || net || me >= 0 || inAttesa) return;
  begin();
  $('attesa-messaggio').textContent = 'Collegamento…';
  seat = null;
  sessionStorage.removeItem(SEAT);
  const sq = pendingJoin.modo === 'team_deathmatch' ? pendingTeam : undefined;
  connect({ crea: false, id: pendingJoin.id, nome: pendingJoin.nome }, { nome: $<HTMLInputElement>('nome').value, ruolo: role.value, skin: selectedSkin, ...(sq !== undefined ? { squadra: sq } : {}) });
}

$('voce-brinati').addEventListener('click', () => {
  if (net || me >= 0 || inAttesa) return;
  setModePanel(panelMode === 'brinati' ? null : 'brinati');
});
for (const m of MODES) if (m !== 'brinati') $(MODE_BTN[m]).addEventListener('click', () => {
  if (net || me >= 0 || inAttesa) return;
  setModePanel(panelMode === m ? null : m);
});
$('chiudi-pannello').addEventListener('click', () => { if (!net) setModePanel(null); });
$('apri-crea-stanza').addEventListener('click', openCreateModal);
$('annulla-crea-stanza').addEventListener('click', closeCreateModal);
$('crea-stanza-velo').addEventListener('click', closeCreateModal);
$<HTMLFormElement>('crea-stanza-modale').addEventListener('submit', (e) => {
  e.preventDefault();
  begin();
  if (net || me >= 0 || inAttesa) return;
  $('crea-messaggio').textContent = 'Creazione stanza…';
  seat = null;
  sessionStorage.removeItem(SEAT);
  connect({ crea: true, nomeStanza: $<HTMLInputElement>('nome-stanza').value.trim(), modo: panelMode ?? 'brinati' }, { nome: $<HTMLInputElement>('nome').value, ruolo: role.value, skin: selectedSkin });
});
$('rientra-stanza').addEventListener('click', () => {
  begin();
  if (!seat || net || me >= 0 || inAttesa) return;
  $('menu-messaggio').textContent = 'Riconnessione…';
  connect(
    { crea: false, id: seat.stanza, nome: seat.nomeStanza },
    { nome: seat.nome, ruolo: seat.ruolo, skin: seat.skin ?? 'sandro', chiave: seat.chiave },
  );
});
$('avvia-partita').addEventListener('click', () => {
  begin();
  if (!inAttesa || waitingId !== roomHost) return;
  sendProfileNow();
  net?.json({ t: 'avvia' });
});
$('entra-partita').addEventListener('click', joinOngoingMatch);
$('esci-attesa').addEventListener('click', () => leaveRoom('', null));
$('pausa-menu').addEventListener('click', () => leaveRoom('', null));
$('fine-menu').addEventListener('click', () => leaveRoom('', null));
$('kc-salta').addEventListener('click', () => stopKillcam(true));
$('rivedi-killcam').addEventListener('click', () => {
  if (lastSummary?.killcam) {
    hud.show('fine', false);
    startKillcam(lastSummary.killcam, lastSummary);
  }
});
$<HTMLFormElement>('visita-scheda').addEventListener('submit', (e) => {
  e.preventDefault();
  begin();
  if (me >= 0) return;
  start(0);
  hud.show('ondata', false);
  hud.show('arma', false);
});
function syncFineHost(): void {
  const isHost = me >= 0 && me === roomHost;
  $('rigioca').hidden = !isHost;
  const wait = $('fine-attesa-host');
  wait.hidden = isHost;
  if (!isHost) {
    const hostEntry = lastRoster.find((g) => g.id === roomHost);
    wait.textContent = hostEntry
      ? `In attesa che ${hostEntry.nome} faccia ripartire la partita…`
      : 'In attesa che l\'host faccia ripartire la partita…';
  }
}

function openSummary(s: Summary): void {
  hud.summary(s, me, scala);
  syncFineHost();
}

$('rigioca').addEventListener('click', (e) => {
  if (me < 0 || me !== roomHost) return;
  net?.json({ t: 'rigioca' });
  if (inputMode === 'tocco' || (inputMode === 'gamepad' && e.detail === 0)) {
    begin();
    mouseless = true;
  } else {
    void lock();
  }
});

if (visita) {
  $('menu-principale').hidden = true;
  $('visita-scheda').hidden = false;
} else {
  for (const m of MODES) $<HTMLButtonElement>(MODE_BTN[m]).disabled = false;
  loading.hidden = true;
  $('menu-visita').hidden = false;
  showMainMenu('', null);
}

function roster(list: RosterEntry[]): void {
  const selfId = me >= 0 ? me : waitingId;
  const tdm = isTdm();
  const mineEntry = list.find((g) => g.id === selfId);
  if (mineEntry && (mineEntry.squadra === 0 || mineEntry.squadra === 1)) myTeam = mineEntry.squadra;
  names.length = 0; // chi è uscito non ha più la sua riga
  const present = new Set(list.map((g) => g.id));
  for (let i = 0; i < MAX_PLAYERS; i++) if (!present.has(i)) view.name(i, '');
  $('pausa-squadra-box').hidden = visita || list.length === 0;
  $('pausa-squadra-conteggio').textContent = `${list.length} / ${roomCapacity(roomMode)}`;
  $('pausa-squadra').replaceChildren(...list.map((g) => {
    const r = config.squadra.find((s) => s.id === g.ruolo);
    const sk = g.skin ?? 'sandro';
    const skDef = config.skin.find((s) => s.id === sk);
    const tm: 0 | 1 = g.squadra === 1 ? 1 : 0;
    const col = tdm ? TEAM_COLORS[tm]! : (r?.colore ?? '#ffb454');
    names[g.id] = g.nome;
    playerSkins[g.id] = sk;
    playerColors[g.id] = col;
    playerTeams[g.id] = tm;
    sim.x.set_team(g.id, tm);
    view.color(g.id, col);
    view.skin(g.id, sk);
    view.name(g.id, g.nome, tdm ? TEAM_LABEL_COLORS[tm]! : '#f4f8fc', tdm && tm === myTeam && g.id !== selfId);
    if (g.id === selfId) {
      hands.color(col);
      hands.skin(sk);
    }
    const li = document.createElement('li');
    li.className = 'attesa-giocatore';
    const left = document.createElement('div');
    left.className = 'attesa-giocatore-sx';
    const dot = document.createElement('span');
    dot.className = 'attesa-dot';
    dot.style.setProperty('--colore', col);
    const txt = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${g.nome}${g.id === selfId ? ' (tu)' : ''}`;
    const sub = document.createElement('small');
    sub.textContent = tdm ? `${TEAM_SHORT[tm]} · ${skDef?.nome ?? 'Sandro'}` : `${skDef?.nome ?? 'Sandro'} · ${r?.nome ?? ''}`;
    txt.append(title, sub);
    left.append(dot, txt);
    const stato = document.createElement('span');
    stato.className = 'stato-giocatore';
    stato.id = `stato-${g.id}`;
    hud.forget(stato.id);
    away[g.id] = g.via === true;
    li.append(left, stato);
    return li;
  }));
}

// ---- Comandi ----

let buttons = 0;
let tapped = 0; // premuto e rilasciato tra due passi: vale comunque
let yaw = visita ? 0 : Math.PI, pitch = 0;
let turnX = 0, turnY = 0, kick = 0;
let auto: { buttons: number; spin: number; mira?: boolean } | null = null;
let rawMouse = 'non provato';
const press = (b: number) => { buttons |= b; tapped |= b; };
const onActionDown = (btn: number, repeat: boolean) => {
  if (opt.aimToggle && btn === BTN.AIM) {
    if (!repeat) aimToggled = !aimToggled;
    return;
  }
  if (opt.crouchToggle && btn === BTN.CROUCH) {
    if (!repeat) crouchToggled = !crouchToggled;
    return;
  }
  if (opt.aimToggle && (btn & AIM_CANCEL_BTNS)) aimToggled = false;
  if (opt.crouchToggle && (btn & CROUCH_CANCEL_BTNS)) crouchToggled = false;
  if (!repeat) press(btn);
};
const onActionUp = (btn: number) => {
  if (opt.aimToggle && btn === BTN.AIM) return;
  if (opt.crouchToggle && btn === BTN.CROUCH) return;
  buttons &= ~btn;
};

addEventListener('keydown', (e) => {
  if (!listening) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'Escape') {
    listening = null;
    $('comandi-nota').textContent = 'Modifica annullata';
    renderControlsList();
    return;
  }
  applyRebind(e.code);
}, true);
addEventListener('mousedown', (e) => {
  if (!listening) return;
  e.preventDefault();
  e.stopPropagation();
  applyRebind(mouseCode(e.button));
}, true);
addEventListener('wheel', (e) => {
  if (!listening || e.deltaY === 0) return;
  e.preventDefault();
  e.stopPropagation();
  applyRebind(e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
}, { capture: true, passive: false });
addEventListener('auxclick', (e) => {
  if (locked() || listening) e.preventDefault();
}, true);

for (const type of ['pointerdown', 'pointermove'] as const) addEventListener(type, (e) => {
  fingers = e.pointerType === 'touch';
  if (fingers && type === 'pointerdown') setInputMode('tocco');
}, { capture: true, passive: true });
// Chi entra in una partita avviata da altri non ha toccato niente: lo schermo intero si chiede al primo dito che si alza.
$('gioco').addEventListener('touchend', () => { if (tocco.on) void landscape(); }, { passive: true });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && tocco.on) pauseGame(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && tocco.on) pauseGame(); });

addEventListener('keydown', (e) => {
  if (listening) return;
  // La tastiera a schermo serve solo a scrivere il nome.
  if (inputMode !== 'tocco' || !(e.target as HTMLElement).matches?.('input')) setInputMode('kbm');
  if (e.code === 'F2') { e.preventDefault(); showConsole($('console').hidden === true); return; }
  if (e.code === 'Escape' && !$('console').hidden) { e.preventDefault(); showConsole(false); return; }
  if (e.code === 'Escape' && kc.active) { e.preventDefault(); stopKillcam(true); return; }
  if (e.code === 'Escape' && me >= 0 && mouseless && !locked() && $('pausa').hidden && $('fine').hidden) { e.preventDefault(); pauseGame(); return; }
  if (e.code === 'Escape' && !$('crea-stanza-modale').hidden && !net) { e.preventDefault(); closeCreateModal(); return; }
  if (e.code === 'Escape' && !visita && !$('pannello-brinati').hidden && $('crea-stanza-modale').hidden && !net) { e.preventDefault(); setModePanel(null); return; }
  if (e.code === 'F3') { e.preventDefault(); toggleStats(); return; }
  const btn = codeMap.get(e.code);
  // In pausa la barra spaziatrice deve ancora premere i pulsanti.
  if (me < 0 || !btn || (e.target as HTMLElement).matches?.(locked() ? 'input,select' : 'input,select,button')) return;
  if (!e.repeat) onActionDown(btn, false);
  e.preventDefault();
});
addEventListener('keyup', (e) => {
  const btn = codeMap.get(e.code);
  if (btn) onActionUp(btn);
});
addEventListener('blur', () => { buttons = padButtons = 0; aimToggled = false; crouchToggled = false; tocco.reset(); });
addEventListener('contextmenu', (e) => e.preventDefault());
const locked = () => document.pointerLockElement === canvas;
addEventListener('mousedown', (e) => {
  if (e.isTrusted && !fingers) setInputMode('kbm');
  if (!locked()) return;
  const btn = codeMap.get(mouseCode(e.button));
  if (btn) { onActionDown(btn, false); e.preventDefault(); }
});
addEventListener('mouseup', (e) => {
  const btn = codeMap.get(mouseCode(e.button));
  if (btn) onActionUp(btn);
});
addEventListener('wheel', (e) => {
  if (!locked() || listening || e.deltaY === 0) return;
  const btn = wheelAction(codeMap, e.deltaY);
  if (opt.aimToggle && btn === BTN.AIM) aimToggled = !aimToggled;
  else if (opt.crouchToggle && btn === BTN.CROUCH) crouchToggled = !crouchToggled;
  else {
    if (opt.aimToggle && (btn & AIM_CANCEL_BTNS)) aimToggled = false;
    if (opt.crouchToggle && (btn & CROUCH_CANCEL_BTNS)) crouchToggled = false;
    tapped |= btn;
  }
}, { passive: true });
addEventListener('mousemove', (e) => {
  if (fingers) return;
  if (!locked()) {
    if (Math.abs(e.movementX) > 4 || Math.abs(e.movementY) > 4) setInputMode('kbm');
    return;
  }
  setInputMode('kbm');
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
canvas.addEventListener('click', () => { if (fingers) return; setInputMode('kbm'); void lock(); });
$('riprendi').addEventListener('click', (e) => {
  if (inputMode === 'tocco' || (inputMode === 'gamepad' && e.detail === 0)) {
    resumeGame();
  } else {
    setInputMode('kbm');
    void lock();
  }
});
document.addEventListener('pointerlockchange', () => {
  const nowLocked = locked();
  if (nowLocked) {
    mouseless = false;
  } else {
    buttons = 0;
    aimToggled = false;
    crouchToggled = false;
    if (wasLocked) mouseless = false;
  }
  wasLocked = nowLocked;
  if (me >= 0) {
    if ($('fine').hidden && !kc.active && !mouseless) $('pausa').hidden = nowLocked || !$('console').hidden;
    $('pausa-titolo').textContent = 'In pausa';
    $('riprendi').textContent = 'Riprendi';
  }
});

// ---- Predizione ----

const pf = sim.players, pu = sim.playersU;
const histB = new Uint16Array(HIST), histYaw = new Uint16Array(HIST), histPitch = new Int16Array(HIST), histView = new Uint32Array(HIST);
/** Nemici e giocatori visti a ogni comando: ripetendolo si devono urtare/colpire quelli, non quelli di adesso. Il posto in più conserva il presente. */
const seen = Array.from({ length: HIST + 1 }, () => ({
  x: new Float32Array(MAX_ENEMIES), y: new Float32Array(MAX_ENEMIES), z: new Float32Array(MAX_ENEMIES), yaw: new Float32Array(MAX_ENEMIES), state: new Uint32Array(MAX_ENEMIES), kind: new Uint32Array(MAX_ENEMIES),
  px: new Float32Array(MAX_PLAYERS), py: new Float32Array(MAX_PLAYERS), pz: new Float32Array(MAX_PLAYERS), pyaw: new Float32Array(MAX_PLAYERS), palive: new Uint32Array(MAX_PLAYERS), pcrouch: new Float32Array(MAX_PLAYERS),
}));
function keepSeen(k: number): void {
  const s = seen[k]!, v = sim.view, pv = sim.pview;
  s.x.set(v.x); s.y.set(v.y); s.z.set(v.z); s.yaw.set(v.yaw); s.state.set(v.state); s.kind.set(v.kind);
  s.px.set(pv.x); s.py.set(pv.y); s.pz.set(pv.z); s.pyaw.set(pv.yaw); s.palive.set(pv.alive); s.pcrouch.set(pv.crouch);
}
function showSeen(k: number): void {
  const s = seen[k]!, v = sim.view, pv = sim.pview;
  v.x.set(s.x); v.y.set(s.y); v.z.set(s.z); v.yaw.set(s.yaw); v.state.set(s.state); v.kind.set(s.kind);
  pv.x.set(s.px); pv.y.set(s.py); pv.z.set(s.pz); pv.yaw.set(s.pyaw); pv.alive.set(s.palive); pv.crouch.set(s.pcrouch);
}
const packet = new Uint8Array(INPUT_HEAD + INPUT_REPEAT * CMD_BYTES);
const packetView = new DataView(packet.buffer);
const own = new Uint8Array(PLAYER_BYTES);
let seq = 0;
let prevX = 0, prevY = 0, prevZ = 0;       // posizione al passo precedente, per disegnare tra due passi
let easeX = 0, easeZ = 0;       // correzione residua, assorbita in pochi frame
let corrections = 0, worstCorrection = 0;
let hitsSeen = 0, hitsTrue = 0, lastHitSfx = 0; // colpi a segno visti qui e confermati dal server
let late = 0;                   // frame senza uno snapshot abbastanza recente
let shownTick = 0;              // istante mostrato, in tick del server
let myStep = 0;
let trigger = false;
let landed = 0;                 // molleggio delle ginocchia dopo un salto, da 1 a 0

const eyeOffset = (alive: number, crouch: number, slideT: number) =>
  alive === LIFE.DOWN ? EYE_DOWN : EYE - (EYE - EYE_CROUCH) * crouch - (slideT > 0 ? (EYE_CROUCH - EYE_SLIDE) * Math.min(1, slideT / 0.22) : 0);

function stepLocal(): void {
  seq++;
  if (PROVE && auto) { yaw += auto.spin; if (auto.mira) takeAim(); }
  if (aimStays() && aimToggled && (
    pu[base + P.alive] !== LIFE.UP ||
    pf[base + P.reload]! > 0 ||
    pf[base + P.swap]! > 0 ||
    pf[base + P.melee]! > 0 ||
    pf[base + P.cook]! > 0 ||
    pf[base + P.helping]! > 0
  )) aimToggled = false;
  if (crouchStays() && crouchToggled && (pu[base + P.alive] !== LIFE.UP || pu[base + P.helping]! > 0)) crouchToggled = false;
  const h = seq % HIST;
  histB[h] = PROVE && auto ? auto.buttons : resolveButtons(buttons | padButtons, tapped, aimStays(), aimToggled, crouchStays(), crouchToggled);
  tapped = 0;
  histYaw[h] = Math.round(((yaw % TAU) + TAU) % TAU / TAU * 65536) & 0xffff;
  histPitch[h] = Math.round(Math.min(1.55, pitch + kick) / TAU * 65536);
  histView[h] = Math.max(0, Math.round(shownTick * 16));
  keepSeen(h);
  prevX = pf[base + P.x]!;
  prevY = pf[base + P.y]!;
  prevZ = pf[base + P.z]!;
  const shots = pu[base + P.shots]!, reload = pf[base + P.reload]!, swap = pf[base + P.swap]!, melee = pf[base + P.melee]!, air = pu[base + P.air]!;
  const cook = pf[base + P.cook]!, throwT = pf[base + P.throwT]!, overheated = pf[base + P.overheated]!, slideBefore = pf[base + P.slideT]!, ranBefore = pu[base + P.running]!;
  sim.command(me, histB[h]!, histYaw[h]!, histPitch[h]!, histView[h]!);
  sim.x.step_player(me);
  if (aimStays() && aimToggled && (
    pu[base + P.alive] !== LIFE.UP ||
    pf[base + P.reload]! > 0 ||
    pf[base + P.swap]! > 0 ||
    pf[base + P.melee]! > 0 ||
    pf[base + P.cook]! > 0 ||
    pf[base + P.helping]! > 0
  )) aimToggled = false;
  if (crouchStays() && crouchToggled && (pu[base + P.alive] !== LIFE.UP || pu[base + P.helping]! > 0 || pu[base + P.air]! > 0)) crouchToggled = false;
  // Con la leva in fondo «Giù» serve solo a scivolare: alla fine, o se manca lo slancio, si corre in piedi. Da tastiera basta lasciare il tasto.
  if (inputMode === 'tocco' && pf[base + P.slideT]! <= 0 && (slideBefore > 0 ? padButtons & BTN.SPRINT : ranBefore)) crouchToggled = false;
  if (slideBefore <= 0 && pf[base + P.slideT]! > 0) {
    sound.flat('aria', 0.34, 0.72);
    sound.flat('passo', 0.35, 0.58);
    rumble(110, 0.25, 0.28);
  }
  if (pu[base + P.shots]! > shots) onMyShot();
  const overNow = pf[base + P.overheated]!;
  if (overheated === 0 && overNow > 0) {
    sound.flat('surriscalda', 0.85);
    rumble(220, 0.65, 0.42);
    hud.note('Tagliabete surriscaldata!', 2.2);
    const sx = pf[base + P.x]! - Math.sin(yaw) * 0.65, sy = pf[base + P.y]! + eyeOffset(pu[base + P.alive]!, pf[base + P.crouch]!, pf[base + P.slideT]!) - 0.15, sz = pf[base + P.z]! - Math.cos(yaw) * 0.65;
    view.puff(sx, sy, sz, 0.55, 0.8, 0.85, 0.92, 0.5, 0.85);
    view.burst(sx, sy, sz, 8, 2.4, 0.02, 1.8, 0.7, 0.2, 0.45);
  } else if (overheated > 0 && overNow === 0) {
    sound.flat('motore_pronto', 0.55);
  }
  const cookNow = pf[base + P.cook]!, throwNow = pf[base + P.throwT]!;
  if (cook === 0 && cookNow > 0) sound.flat('spoletta', 0.65);
  else if (cookNow > 0) {
    const step = cookNow < 1.0 ? 0.2 : 0.5;
    if (Math.floor(cookNow / step) !== Math.floor(cook / step)) sound.flat('scatto', cookNow < 1.0 ? 0.35 : 0.2, cookNow < 1.0 ? 1.5 : 1.15);
  } else if (cook > 0.05 && throwNow > throwT) sound.flat('lancio', 0.65);
  // Grilletto a vuoto: niente nel caricatore e niente di riserva, oppure motosega surriscaldata.
  const pulled = (histB[h]! & BTN.FIRE) !== 0;
  const activeSlot = pu[base + P.slot]!, activeWid = pu[base + P.weapon + activeSlot]!;
  const activeW = sim.weaponCfg(activeWid, pu[base + P.upgraded + activeSlot]!);
  if (pulled && !trigger && activeW?.surriscalda && overNow > 0) sound.flat('aria', 0.45, 1.25);
  else if (pulled && !trigger && activeWid > 0 && pu[base + P.mag + activeSlot] === 0 && reload === 0 && pf[base + P.reload] === 0) sound.flat('vuoto', 0.7);
  trigger = pulled;
  if (swap === 0 && pf[base + P.swap]! > 0) sound.flat('scatto', 0.5, 0.6);
  if (melee === 0 && pf[base + P.melee]! > 0) sound.flat('torcia', 0.7);
  myStep += Math.hypot(pf[base + P.x]! - prevX, pf[base + P.z]! - prevZ);
  const flying = pu[base + P.air]!, slidingNow = pf[base + P.slideT]! > 0, crouchedNow = pf[base + P.crouch]! > 0.5;
  if (!air && flying && pf[base + P.vy]! > 0) sound.flat('passo', 0.3, 0.7);
  if (air && !flying) { sound.flat('passo', 0.4, 0.6); rumble(55, 0.16, 0.24); myStep = 0; if (!calm) landed = 1; }
  if (flying || slidingNow) myStep = 0;
  if (myStep > (crouchedNow ? 1.55 : 1.9)) { myStep = 0; sound.flat('passo', crouchedNow ? 0.11 : 0.22, (crouchedNow ? 0.8 : 0.9) + Math.random() * 0.2); }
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

/** Per le prove: punta al petto del Brinato visibile più vicino, dov'è sullo schermo, e spara a colpi singoli. */
function takeAim(): void {
  const x = pf[base + P.x]!, y = pf[base + P.y]!, z = pf[base + P.z]!, v = sim.view;
  let best = 14, who = -1;
  for (let e = 0; e < MAX_ENEMIES; e++) {
    const d = Math.hypot(v.x[e]! - x, v.z[e]! - z);
    if (v.state[e]! >= ST.CHASE && d < best && sim.x.sight(x, y, z, v.x[e]!, v.y[e]!, v.z[e]!)) { best = d; who = e; }
  }
  auto!.buttons = 0;
  if (who < 0) return;
  yaw = Math.atan2(-(v.x[who]! - x), -(v.z[who]! - z));
  pitch = Math.atan2(v.y[who]! + 1.15 - y - EYE, best) - kick;
  if (seq % 16 === 0) auto!.buttons = BTN.FIRE;
  if (pu[base + P.mag]! < 2) auto!.buttons = BTN.RELOAD;
}

/** Colore della scia; il Mezzogiorno non ne ha, è già un fascio. */
const TRAIL: Record<string, [number, number, number] | undefined> = {
  fusibile: [0.9, 0.55, 0.2], schiaccianoci: [0.5, 0.32, 0.14], abete: [1, 0.7, 0.35], sonaglio: [0.75, 0.5, 0.2], trifase: [0.35, 0.7, 1], rivettatrice: [0.5, 0.55, 0.6], puntale: [1, 0.8, 0.3],
  eliolancia: [1, 0.55, 0.15], fotone: [0.22, 1.0, 0.48], eliostato: [1, 0.9, 0.5], arco: [0.25, 0.88, 1.0], accumulatore: [1, 0.72, 0.25],
};

/** Nello stesso frame del clic: vampata, rinculo, suono e impatto, senza attendere il server. */
function onMyShot(): void {
  const slot = pu[base + P.slot]!, wid = pu[base + P.weapon + slot]!, up = pu[base + P.upgraded + slot]! > 0;
  const w = sim.weaponCfg(wid, up ? 1 : 0)!;
  const x = pf[base + P.x]!, z = pf[base + P.z]!;
  kick += w.rinculo * (1 - 0.3 * pf[base + P.aim]!) * (1 - 0.28 * pf[base + P.crouch]!);
  const aim = pf[base + P.aim]!, left = pu[base + P.mag + slot]!, saw = w.id === 'tagliabete', vetro = w.id === 'puntale' || w.id === 'mezzogiorno' || saw;
  hands.fired(wid - 1, aim, up);
  if (saw) rumble(90, 0.34, 0.24);
  else if (w.razzo > 0 || w.pallettoni > 1 || w.rinculo >= 0.045) rumble(120, 0.56, 0.72);
  else rumble(65, Math.min(0.62, 0.22 + w.rinculo * 7), Math.min(0.52, 0.14 + w.rinculo * 6));
  const sawRate = saw ? (up ? 0.98 : 0.92) + pf[base + P.heat]! * 0.26 + Math.random() * 0.05 : (up ? 1.08 : 0.97) + Math.random() * 0.06;
  sound.flat(w.id, saw ? 0.72 : 0.85, sawRate);
  if (up) sound.flat('sparo_potenziato', saw ? 0.2 : 0.45, 0.96 + Math.random() * 0.09);
  if (!vetro && left <= w.caricatore * 0.25) sound.flat('vuoto', 0.3, 1.3); // il caricatore suona vuoto prima di esserlo
  if (!vetro && w.id !== 'schiaccianoci') sound.flat('bossolo', 0.16, 0.9 + Math.random() * 0.3, 0.38 + Math.random() * 0.12);
  const eyeY = pf[base + P.y]! + eyeOffset(pu[base + P.alive]!, pf[base + P.crouch]!, pf[base + P.slideT]!);
  if (!saw) view.flash(x - Math.sin(yaw) * 0.8, eyeY, z - Math.cos(yaw) * 0.8, calm ? 0.5 : up ? 1.7 : 1.3);
  // La scia parte dalla canna che si vede, non dall'occhio.
  const side = 0.11 * (1 - aim), cy = Math.cos(yaw), sy0 = Math.sin(yaw), cp = Math.cos(pitch);
  const mx = x + cy * side - sy0 * cp * 0.75, my = eyeY - 0.05 - 0.05 * (1 - aim) + Math.sin(pitch) * 0.75, mz = z - sy0 * side - cy * cp * 0.75;
  const trail = saw ? undefined : up ? ([0.32, 0.92, 1.15] as [number, number, number]) : TRAIL[w.id];
  if (w.cono > 0 && !saw) {
    // Fascio conico del Mezzogiorno: più ampio e lungo quando potenziato a Solstizio Zenitale.
    const rays = up ? 5 : 2, fx = -sy0 * cp, fy = Math.sin(pitch), fz = -cy * cp;
    for (let j = 0; j < rays; j++) {
      const a = (j / Math.max(1, rays - 1) - 0.5) * w.cono * 1.4, dist = w.gittata * (0.45 + 0.35 * Math.random());
      const rx = fx + cy * a, rz = fz - sy0 * a;
      view.trace(mx, my, mz, mx + rx * dist, my + fy * dist, mz + rz * dist, up ? 0.38 : 1.0, up ? 0.95 : 0.76, up ? 1.15 : 0.28, up ? 0.11 : 0.07);
    }
  }
  let best = 0;
  let lastArc: [number, number, number] = [mx, my, mz];
  for (let k = 0; k < sim.shotN[0]!; k++) {
    const o = k * 5, kind = sim.shotsU[o + 3]!, sx = sim.shots[o]!, sy = sim.shots[o + 1]!, sz = sim.shots[o + 2]!;
    best = Math.max(best, kind);
    if (trail && k < 12) {
      if (w.catena > 0 && k > 0 && (w.id === 'arco' || kind >= 2)) view.trace(lastArc[0], lastArc[1], lastArc[2], sx, sy, sz, up ? 0.78 : 0.25, up ? 0.55 : 0.92, 1.25, up ? 0.16 : 0.12);
      else view.trace(mx, my, mz, sx, sy, sz, trail[0], trail[1], trail[2], w.id === 'puntale' || w.id === 'eliostato' ? 0.18 : up || w.id === 'fotone' ? 0.12 : 0.06);
      lastArc = [sx, sy, sz];
    }
    if (w.esplosione > 0 && w.razzo === 0 && k === 0 && kind > 0) {
      const sc = Math.max(0.75, w.esplosione / 2);
      view.puff(sx, sy, sz, 0.75 * sc, up ? 0.45 : 0.25, up ? 0.92 : 1.0, up ? 1.0 : 0.52, 0.68, 0.5);
      view.burst(sx, sy, sz, Math.min(22, Math.round(10 * sc)), 3.8 * Math.min(1.5, sc), 0.032, up ? 1.3 : 0.3, up ? 0.85 : 1.6, up ? 1.8 : 0.65, 0.6);
    } else if (kind === 1 && k < 4 && w.cono === 0) view.puff(sx, sy, sz, 0.34, 0.5, 0.56, 0.62, 0.42, 0.8);
    else if (kind >= 2 && k < 3) view.puff(sx, sy, sz, kind === 3 ? 0.42 : 0.3, up ? 0.9 : 0.72, up ? 0.85 : 0.88, 1, 0.5, 0.45);
    if (kind === 1) view.burst(sx, sy, sz, saw ? 6 : sim.shotN[0]! > 1 ? 2 : 5, saw ? 3.4 : 2.2, saw ? 0.02 : 0.016, saw ? (up ? 0.5 : 1.9) : up ? 0.45 : 0.7, saw ? (up ? 1.65 : 1.15) : up ? 0.95 : 0.8, saw ? (up ? 1.9 : 0.35) : 1.0, saw ? 0.38 : 0.5);
    else if (kind >= 2) {
      view.burst(sx, sy, sz, saw ? 5 : sim.shotN[0]! > 1 ? 2 : 6, saw ? 3.6 : 3, 0.022, up ? 1.4 : 0.75, up ? 0.85 : 0.92, 1.0, 0.6);
      if (saw) view.burst(sx, sy, sz, 4, 3.2, 0.018, up ? 0.45 : 1.9, up ? 1.6 : 1.05, up ? 1.9 : 0.32, 0.35);
    }
  }
  if (best >= 2) hitsSeen++;
  if (best >= 2) {
    hud.hit(best === 3 ? 'testa' : 'corpo');
    sound.flat(best === 3 ? 'testa' : 'corpo', best === 3 ? 0.4 : 0.5);
    rumble(best === 3 ? 70 : 45, best === 3 ? 0.48 : 0.26, best === 3 ? 0.22 : 0.1);
    lastHitSfx = performance.now();
  }
}

// ---- Dal server ----

const ring = new SnapRing();
let lastTick = 0;
/** Ritardo con cui si mostrano gli altri: cresce se gli snapshot arrivano a singhiozzo, poi torna al minimo. */
let delay = DELAY_TICKS;
let gap = 0; // attesa peggiore recente tra uno snapshot e il successivo, in tick
let lastHeard = 0;
let clockOffset = 0;            // tick del server meno orologio locale
let got = 0, missed = 0, bytes = 0, rtt = 0;
/** Generazione dei nemici già caduti: spariscono subito, senza aspettare i 66 ms di ritardo. */
const fallen = new Int8Array(MAX_ENEMIES).fill(-1);

function onBinary(v: DataView): void {
  const type = v.getUint8(0);
  bytes += v.byteLength;
  lastHeard = performance.now();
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
  if (lastTick > 0) {
    missed += (tick - lastTick) / 2 - 1;
    const waited = performance.now() / STEP + clockOffset - lastTick;
    gap = Math.max(gap - 0.03, waited < 30 ? waited : 0); // oltre mezzo secondo non è la rete, è la scheda sospesa
  }
  got++;
  lastTick = tick;
  const target = tick - performance.now() / STEP;
  clockOffset = Math.abs(target - clockOffset) > 15 ? target : clockOffset + (target - clockOffset) * 0.1;
  ring.read(v, own, sim);
  // I compagni nel core servono a una cosa sola: sapere chi è a terra e dove, per rialzarlo.
  const s = (ring.len - 1) % SnapRing.SIZE;
  for (let i = 0; i < MAX_PLAYERS; i++) if (i !== me) {
    const at = s * MAX_PLAYERS + i, b = i * PLAYER_WORDS;
    pu[b + P.alive] = ring.pHas[at]!;
    pf[b + P.x] = ring.pX[at]!;
    pf[b + P.y] = ring.pY[at]!;
    pf[b + P.z] = ring.pZ[at]!;
    pu[b + P.floor] = ring.pY[at]! > FLOOR_H - 0.1 ? 1 : 0;
    pu[b + P.team] = (ring.mates.flags[i]! & MATE.TEAM_B) ? 1 : 0;
  }
  reconcile(ring.ack);
}

/** Riparte dallo stato del server e ripete i comandi che non ha ancora elaborato. */
function reconcile(ack: number): void {
  if (seq - ack >= HIST) seq = ack; // scheda sospesa a lungo: si riparte dal server
  const oldX = pf[base + P.x]!, oldY = pf[base + P.y]!, oldZ = pf[base + P.z]!, hp = pf[base + P.hp]!, wasDead = pu[base + P.alive] === LIFE.DEAD;
  sim.playerBytes[me]!.set(own);
  keepSeen(HIST);
  for (let s = ack + 1; s <= seq; s++) {
    const h = s % HIST;
    showSeen(h);
    sim.command(me, histB[h]!, histYaw[h]!, histPitch[h]!, histView[h]!);
    sim.x.step_player(me);
  }
  showSeen(HIST);
  if ((hp <= 0 || wasDead) && pf[base + P.hp]! > 0 && pu[base + P.alive] === LIFE.UP) {
    prevX = pf[base + P.x]!; prevY = pf[base + P.y]!; prevZ = pf[base + P.z]!; easeX = easeZ = 0;
    return;
  }
  const ex = oldX - pf[base + P.x]!, ez = oldZ - pf[base + P.z]!, err = Math.hypot(ex, ez);
  if (err < 0.001) return;
  corrections++;
  worstCorrection = Math.max(worstCorrection, err);
  prevX -= ex;
  prevY -= oldY - pf[base + P.y]!;
  prevZ -= ez;
  if (err < 1) { easeX += ex; easeZ += ez; }
}

function onEvent(kind: number, a: number, b: number, x: number, y: number, z: number): void {
  const mine = a === me, vary = 0.92 + Math.random() * 0.16;
  switch (kind) {
    case EV.SHOT: {
      const wid = b & 0x7f, up = (b & 0x80) !== 0;
      if (!mine && wid > 0) {
        if (!isAlly(a)) radar.shot(a, x, y - EYE, z);
        const sid = config.armi[wid - 1]!.id;
        sound.at(sid, x, y, z, sid === 'tagliabete' ? 0.52 : 0.6, up ? vary * 1.08 : vary);
        if (up) sound.at('sparo_potenziato', x, y, z, sid === 'tagliabete' ? 0.2 : 0.4, vary);
        if (sid !== 'tagliabete') view.flash(x, y, z, calm ? 0.2 : up ? 0.9 : 0.6);
      }
      break;
    }
    case EV.OVERHEAT:
      if (!mine) {
        sound.at('surriscalda', x, y, z, 0.85, vary);
        view.puff(x, y, z, 0.65, 0.78, 0.84, 0.9, 0.55, 0.9);
      }
      break;
    case EV.HIT: {
      const e = b >>> 24, killed = (b & 2) !== 0, head = (b & 1) !== 0;
      if (mine) { if (!isGun()) hud.gain((b >>> 8) & 0xffff); hitsTrue++; }
      if (isDm()) {
        if (killed) {
          if (mine) { hud.hit('uccisione'); sound.flat('uccisione', 0.65, vary); rumble(110, 0.65, 0.45); }
          else sound.at('uccisione', x, y, z, 0.55, vary);
        } else if (mine) {
          hud.hit(head ? 'testa' : 'corpo');
          if (performance.now() - lastHitSfx > 80) {
            sound.flat(head ? 'testa' : 'corpo', head ? 0.4 : 0.5);
            rumble(head ? 70 : 45, head ? 0.48 : 0.26, head ? 0.22 : 0.1);
            lastHitSfx = performance.now();
          }
        }
        break;
      }
      if (!killed) {
        if (mine) {
          hud.hit(head ? 'testa' : 'corpo');
          if (performance.now() - lastHitSfx > 80) {
            sound.flat(head ? 'testa' : 'corpo', head ? 0.4 : 0.5);
            rumble(head ? 70 : 45, head ? 0.48 : 0.26, head ? 0.22 : 0.1);
            lastHitSfx = performance.now();
          }
        }
        break;
      }
      const ek = sim.view.kind[e]!;
      if (sim.view.state[e]) { fallen[e] = sim.view.gen[e]!; x = sim.view.x[e]!; y = sim.view.y[e]!; z = sim.view.z[e]!; } else y -= 1;
      // Congela e va in frantumi da solo (vedi brinati.ts): ghiaccio, niente sangue.
      if (mine) { hud.hit('uccisione'); sound.flat('uccisione', ek === 2 ? 0.68 : 0.55, ek === 2 ? vary * 0.84 : ek === 1 ? vary * 1.16 : vary); rumble(115, 0.65, 0.48); }
      else sound.at('uccisione', x, y, z, ek === 2 ? 0.75 : 0.6, ek === 2 ? vary * 0.84 : ek === 1 ? vary * 1.16 : vary);
      break;
    }
    case EV.HURT: {
      const clip = `ferita_${playerSkins[a] ?? 'sandro'}`;
      if (mine) { sound.flat(clip, 0.9); rumble(180, 0.55, 0.85); if ($('fine').hidden) hud.hurt(Math.atan2(-(x - pf[base + P.x]!), -(z - pf[base + P.z]!)) - yaw); if (!calm) kick += 0.03; }
      else sound.at(clip, x, y, z, 0.72, vary);
      break;
    }
    case EV.TORN: sound.at('strappo', x, y, z, 1, vary, true); view.burst(x, y, z, 9, 2.6, 0.05, 0.08, 0.14, 0.3, 1.2); break;
    case EV.FIXED: if (b === me) { sound.flat('monta', 0.6, vary); rumble(65, 0.3, 0.18); } else sound.at('monta', x, y, z, 0.7, vary); break;
    case EV.WAVE: {
      if (!isDm()) {
        const variant = (a - 1) % 3;
        const rate = 0.94 + (((a * 37) % 13) / 100) - Math.min(0.08, (a - 1) * 0.006);
        sound.flat(`ondata_scare_${variant}`, 0.95, rate);
        rumble(260, 0.45, 0.75);
        if ($('fine').hidden) hud.waveScare(a);
        if (!calm) kick += 0.036;
      } else {
        sound.flat('ondata', 0.7);
        hud.note(`Ondata ${a}`);
      }
      break;
    }
    case EV.CLEAR: sound.flat('respiro', 0.6); hud.note('Ondata superata. Riparate, comprate, respirate.', 4); break;
    case EV.DOWN: {
      const clip = `cade_${playerSkins[a] ?? 'sandro'}`;
      if (mine) { sound.flat(clip, 0.9); rumble(320, 0.75, 1.0); } else sound.at(clip, x, y, z, 1, vary, true);
      if ($('fine').hidden && !mine) hud.note(`${mateName(a)} è a terra: serve una mano!`, 4);
      break;
    }
    case EV.UP:
      if (mine) sound.flat('rialza', 0.7); else sound.at('rialza', x, y, z, 0.8, vary);
      view.burst(x, y - 0.4, z, b === 255 ? 40 : 18, b === 255 ? 6 : 3.5, 0.03, 1.6, 1.1, 0.4, 0.9);
      hud.note(b === 255 ? 'La batteria tampone ti ha rimesso in piedi' : b === me ? `Hai rialzato ${mateName(a)}` : mine ? `${mateName(b)} ti ha rialzato` : `${mateName(b)} ha rialzato ${mateName(a)}`, 3);
      break;
    case EV.DEAD:
      radar.gone(a);
      if (isDm()) {
        const killer = b & 0xff, src = (b >>> 8) & 0xff, head = ((b >>> 16) & 1) !== 0;
        const clip = `cade_${playerSkins[a] ?? 'sandro'}`;
        if (mine) sound.flat(clip, 0.85); else sound.at(clip, x, y, z, 0.9, vary, true);
        view.burst(x, y, z, calm ? 10 : 22, 4.0, 0.032, 0.95, 0.35, 0.25, 0.95);
        const wName = sourceName(src);
        const killerName = killer < MAX_PLAYERS && killer !== a ? mateName(killer) : null;
        const kCol = isTdm() && killer < MAX_PLAYERS ? TEAM_LABEL_COLORS[playerTeams[killer]!] : undefined;
        const vCol = isTdm() ? TEAM_LABEL_COLORS[playerTeams[a]!] : undefined;
        hud.feed(killerName, wName, mateName(a), head, mine || killer === me, kCol, vCol);
        if (mine) {
          lastKillerId = killer < MAX_PLAYERS && killer !== a ? killer : -1;
          lastKillerName = killerName ?? '';
          lastKillerWeapon = wName;
        }
      } else if ($('fine').hidden) {
        hud.note(mine ? 'Rientri con la prossima ondata' : `${mateName(a)} rientra con la prossima ondata`, 4);
      }
      break;
    case EV.LADDER: {
      const rung = b & 0xff, down = b >>> 8 !== 0, last = scala.length - 1;
      if (mine) {
        if (down) hud.note(`Retrocesso: ${scala[rung]}`, 3);
        else if (rung > last) { sound.flat('sorpresa', 0.8); hud.note('Scala completata!', 4); }
        else { sound.flat('compra', 0.75); hud.note(rung === last ? `Ultima arma: ${scala[rung]}` : `Arma ${rung + 1} di ${scala.length}: ${scala[rung]}`, 2); }
      } else if (!down && rung >= last) {
        sound.flat('avviso', 0.6);
        hud.note(rung > last ? `${mateName(a)} ha completato la scala` : `${mateName(a)} è all'ultima arma!`, 3);
      }
      break;
    }
    case EV.RESPAWN:
      if (mine) {
        kick = 0;
        aimToggled = false;
        sound.flat('rialza', 0.35, 1.15);
      }
      break;
    case EV.WINDUP: {
      const ek = b & 15;
      const clip = ek === 1 ? 'folata_balzo' : ek === 2 ? 'zampogna_colpo' : 'avviso';
      sound.at(clip, x, y, z, ek === 2 ? 1 : 0.9, vary, true);
      break;
    }
    case EV.CHANT:
      sound.at('zampogna_canto', x, y, z, 1, 0.94 + Math.random() * 0.12, true, 38);
      view.burst(x, y, z, 18, 2.8, 0.03, 1.1, 0.5, 1.7, 1.1);
      view.puff(x, y - 0.3, z, 0.9, 0.78, 0.62, 1, 0.35, 1.0);
      break;
    case EV.BUY: if (mine) sound.flat('compra', 0.7); break;
    case EV.MELEE: if (b) { if (mine) { sound.flat('corpo', 0.8, 0.7); hud.hit('corpo'); rumble(95, 0.5, 0.6); } else sound.at('corpo', x, y, z, 0.6, 0.7); } break;
    case EV.DENY: if (mine) { sound.flat('negato', 0.6); hud.note(`Servono ${energia(b)}`, 1.5); } break;
    case EV.REFUSE: if (mine) { sound.flat('negato', 0.6); hud.note(REFUSED[b]!, 2); } break;
    case EV.OPEN:
      sound.at('cede', x, y, z, 1, 1, true); view.burst(x, y, z, 30, 3.5, 0.06, 0.3, 0.26, 0.2, 1.4);
      hud.note(a === sim.map.zones.length - 1 ? 'La scala è libera: si sale' : `${sim.map.zones[a]!.nome}: passaggio aperto`, 3);
      break;
    case EV.PAID: if (mine) sound.flat('compra', 0.7); if (b) hud.note(`Scala: mancano ${energia(b)}`, 2); break;
    case EV.GLASS: // un passaggio si apre da solo: una lastra crepata, o assi inchiodate dove la parete è piena
      if (sim.map.gates[a]!.assi) { sound.at('cede', x, y, z, 1, 1, true); view.burst(x, y, z, 30, 3.5, 0.06, 0.3, 0.26, 0.2, 1.4); hud.note('Le assi inchiodate hanno ceduto', 3); }
      else { sound.at('vetro', x, y, z, 1, vary, true); view.burst(x, y, z, 40, 4, 0.05, 0.6, 0.75, 0.82, 1.5); hud.note('Un pannello di vetro ha ceduto', 3); }
      break;
    case EV.GRID: sound.flat('corrente', 0.8); hud.note(`Quadro generale attivo: la batteria regge ${config.gioco.sede!.zoneAccese} zone`, 5); break;
    case EV.INVERTER: sound.flat('corrente', 0.9); hud.note('Inverter FV attivo · Ala ovest accesa · Attività Ala est sbloccate', 5); break;
    case EV.POWER: sound.at(b & 1 ? 'corrente' : 'spegni', x, y, z, 0.9, 1, true); break;
    case EV.STORM:
      if (a === 0) { sound.flat('sirena', 0.7); hud.note(`Tempesta in arrivo: resteranno accese ${config.gioco.sede!.zoneInTempesta} zone`, 6); }
      else hud.note(a === 1 ? 'Tempesta: la batteria cala' : 'La tempesta è passata', 3);
      break;
    case EV.GIFT: sound.at('sorpresa', x, y, z, 1, 1, true); break;
    case EV.TAKE: { const w = config.armi[b - 1]!.nome; if (mine) { sound.flat('compra', 0.7); hud.note(w, 2); } else { sound.at('compra', x, y, z, 0.7); hud.note(`${mateName(a)} prende: ${w}`, 2); } break; }
    case EV.BADGE: if (mine) { sound.flat('timbro', 0.8); hud.note(`${BADGE_NAMES[b]}: ${BADGE_WHAT[b]}`, 4); } else sound.at('timbro', x, y, z, 0.8); break;
    case EV.TRAP: sound.at(a === 2 ? 'tapparella' : 'scarica', x, y, z, 1, 1, true); hud.note(TRAP_NAMES[a]!, 2); break;
    case EV.SKY: sound.at('scricchiolio', x, FLOOR_H + 3.5, z, 1, vary, true); view.burst(x, FLOOR_H * 2 - 0.3, z, 16, 2, 0.05, 0.6, 0.75, 0.82, 1.6); break;
    case EV.THROW: if (!mine) { sound.at('lancio', x, y, z, 0.7, vary); if (a < MAX_PLAYERS) sim.anim.pthrow[a] = 0.55; } break;
    case EV.BOUNCE: sound.at('rimbalzo', x, y, z, 0.65, 0.9 + Math.random() * 0.25); break;
    case EV.BOOM: {
      const rad = b > 0 ? Math.max(0.8, Math.min(2.0, b / 50)) : 1;
      sound.at('esplosione', x, y, z, 1, (rad > 1.3 ? 0.82 : 0.94) + Math.random() * 0.12, true, 42 * rad);
      view.blast(x, y, z, 5 * rad);
      const dist = Math.hypot(x - pf[base + P.x]!, y - pf[base + P.y]!, z - pf[base + P.z]!);
      if (!calm) {
        if (dist < 10 * rad) kick += (1 - dist / (10 * rad)) * 0.06 * rad;
        if (dist < 14 * rad) shake = Math.max(shake, 1 - dist / (14 * rad));
      }
      if (dist < 14 * rad) {
        const f = Math.max(0.18, 1 - dist / (14 * rad));
        rumble(260 * f, 0.72 * f, 1.0 * f);
      }
      break;
    }
    case EV.DROP_SPAWN:
      sound.at('drop_spawn', x, y, z, 0.9, 1, true);
      view.burst(x, y, z, 16, 2.8, 0.04, 1.8, 1.35, 0.3, 0.9);
      break;
    case EV.DROP_TAKE:
      if (b === DROP.INSTA) {
        sound.flat('drop_morte', 0.9);
        hud.note('MORTE ISTANTANEA · 30 s', 3.5);
        view.burst(x, y, z, 28, 4.2, 0.05, 1.9, 0.32, 0.26, 0.9);
      } else if (b === DROP.AMMO) {
        sound.flat('drop_munizioni', 0.9);
        hud.note('MUNIZIONI AL MASSIMO', 3.5);
        view.burst(x, y, z, 28, 4.2, 0.05, 0.32, 1.8, 0.58, 0.9);
      } else if (b === DROP.DOUBLE) {
        sound.flat('drop_doppi', 0.9);
        hud.note('PUNTI DOPPI ×2 · tutta l\'ondata', 3.5);
        view.burst(x, y, z, 28, 4.2, 0.05, 1.95, 1.4, 0.28, 0.9);
      }
      view.flash(x, y + 0.2, z, calm ? 0.8 : 2.2);
      break;
    case EV.SNOC_START:
      sound.at('snocutrice_lavora', x, y, z, 1, 1, true, 32);
      view.flash(x, y, z, calm ? 0.9 : 2.4);
      view.burst(x, y, z, calm ? 14 : 32, 4.0, 0.032, 0.35, 1.65, 1.9, 0.8);
      if (mine) hud.note(`SNOCUTRICE: potenziamento di ${config.armi[b - 1]!.nome} in corso…`, 3.5);
      break;
    case EV.SNOC_READY: {
      const upName = sim.weaponsUp[b - 1]!.nome;
      sound.at('snocutrice_pronta', x, y, z, 1, 1, true, 36);
      if (mine) sound.flat('snocutrice_pronta', 0.55);
      view.flash(x, y, z, calm ? 1.0 : 3.0);
      view.burst(x, y, z, calm ? 16 : 36, 4.4, 0.036, 1.85, 1.45, 0.35, 0.9);
      if (mine) hud.note(`${upName} pronta! ${inputMode === 'tocco' ? 'Torna a ritirarla' : `Premi ${useKey()} per ritirarla`}`, 4.5);
      break;
    }
    case EV.SNOC_TAKE: {
      const upName = sim.weaponsUp[b - 1]!.nome;
      if (mine) { sound.flat('snocutrice_ritira', 0.85); hud.note(`Arma potenziata: ${upName}!`, 4); }
      else { sound.at('snocutrice_ritira', x, y, z, 0.75); hud.note(`${mateName(a)} potenzia: ${upName}`, 2.5); }
      break;
    }
    case EV.WEAPON_DROP: {
      const up = (b >>> 7) & 1;
      sound.at('rimbalzo', x, y, z, 0.45, up ? 1.35 : 1.15);
      if (up) view.burst(x, y, z, calm ? 6 : 14, 2.4, 0.03, 1.85, 1.4, 0.35, 0.7);
      break;
    }
    case EV.WEAPON_TAKE: {
      const wid = b & 0x7f, up = (b >>> 7) & 1, ammoOnly = (b >>> 8) & 1;
      const wName = sim.weaponCfg(wid, up)?.nome ?? 'arma';
      const sfx = up && !ammoOnly ? 'snocutrice_ritira' : 'compra';
      if (mine) {
        sound.flat(sfx, 0.7);
        hud.note(ammoOnly ? `Munizioni: ${wName}` : up ? `Raccolta: ${wName}!` : `Raccolta: ${wName}`, 2);
      } else {
        sound.at(sfx, x, y, z, 0.6);
      }
      break;
    }
  }
}

const gOut = new Float32Array(MAX_GRENADES * 8);
let gSparkT = 0;
const mixAngle = (a: number, b: number, f: number) => { const d = b - a; return a + (d - Math.round(d / TAU) * TAU) * f; };

/** Mette nemici e compagni dove stavano 66 ms fa, tra i due snapshot vicini a quell'istante. */
function interpolate(now: number): void {
  // Mai oltre quanto il server sa riavvolgere, contando anche il viaggio dei comandi.
  const most = Math.max(DELAY_TICKS, REWIND_TICKS - 1 - rtt / STEP);
  delay += (Math.max(DELAY_TICKS, Math.min(most, gap)) - delay) * 0.03; // piano: il tempo mostrato non deve sobbalzare
  if (now / STEP + clockOffset - delay > lastTick) late++;
  const t = shownTick = Math.min(Math.round((now / STEP + clockOffset - delay) * 16) / 16, lastTick); // arrotondato come nel comando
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
    const y = ring.eY[ia]! + (ring.eY[ib]! - ring.eY[ia]!) * f;
    if (v.state[e]) footsteps(e, ring.eKind[ia]!, Math.hypot(x - v.x[e]!, z - v.z[e]!), x, y, z);
    v.x[e] = x;
    v.y[e] = y;
    v.z[e] = z;
    v.yaw[e] = mixAngle(ring.eYaw[ia]!, ring.eYaw[ib]!, f);
    v.hp[e] = ring.eHp[ib]!;
    v.state[e] = state;
    v.gen[e] = ring.eGen[ia]!;
    v.kind[e] = ring.eKind[ia]!;
    v.buff[e] = ring.eBuff[ib]!;
  }
  for (let i = 0; i < MAX_PLAYERS; i++) {
    let ia = a * MAX_PLAYERS + i, ib = b * MAX_PLAYERS + i;
    if (!ring.pHas[ia]) ia = ib; else if (!ring.pHas[ib]) ib = ia;
    const jumpDist = Math.hypot(ring.pX[ib]! - ring.pX[ia]!, ring.pZ[ib]! - ring.pZ[ia]!);
    if (jumpDist > 4) ia = ib; // evita di scivolare attraverso la mappa al respawn
    an.pshow[i] = i !== me ? ring.pHas[ib]! : 0;
    an.px[i] = ring.pX[ia]! + (ring.pX[ib]! - ring.pX[ia]!) * f;
    an.py[i] = ring.pY[ia]! + (ring.pY[ib]! - ring.pY[ia]!) * f;
    an.pz[i] = ring.pZ[ia]! + (ring.pZ[ib]! - ring.pZ[ia]!) * f;
    an.pyaw[i] = mixAngle(ring.pYaw[ia]!, ring.pYaw[ib]!, f);
    an.ppitch[i] = ring.pPitch[ib]!;
    const rawW = ring.mates.weapon[i]! || (isGun() ? TORCH : 1);
    an.pweapon[i] = rawW & 0x7f;
    view.setMateUpgraded(i, (rawW & 0x80) !== 0);
    an.pflags[i] = ring.mates.flags[i]!;
    sim.pview.x[i] = an.px[i]!;
    sim.pview.y[i] = an.py[i]!;
    sim.pview.z[i] = an.pz[i]!;
    sim.pview.yaw[i] = an.pyaw[i]!;
    sim.pview.alive[i] = ring.pHas[ib] === 1 ? LIFE.UP : LIFE.DEAD;
    sim.pview.crouch[i] = (ring.mates.flags[i]! & MATE.CROUCH) ? 1 : 0;
  }
  const gA = a * MAX_GRENADES, gB = b * MAX_GRENADES, nA = ring.gCount[a]!, nB = ring.gCount[b]!;
  for (let k = 0; k < nB; k++) {
    const ib = gB + k, gid = ring.gId[ib]!, gkind = ring.gKind[ib]!;
    let gx = ring.gX[ib]!, gy = ring.gY[ib]!, gz = ring.gZ[ib]!, gf = ring.gFuse[ib]!;
    let dx = 0, dy = 0, dz = -1;
    for (let j = 0; j < nA; j++) {
      const ia = gA + j;
      if (ring.gId[ia] === gid && ring.gKind[ia] === gkind) {
        dx = gx - ring.gX[ia]!; dy = gy - ring.gY[ia]!; dz = gz - ring.gZ[ia]!;
        gx = ring.gX[ia]! + dx * f;
        gy = ring.gY[ia]! + dy * f;
        gz = ring.gZ[ia]! + dz * f;
        gf = ring.gFuse[ia]! + (gf - ring.gFuse[ia]!) * f;
        break;
      }
    }
    const at = k * 8;
    gOut[at] = gx; gOut[at + 1] = gy; gOut[at + 2] = gz; gOut[at + 3] = gf;
    gOut[at + 4] = gkind; gOut[at + 5] = dx; gOut[at + 6] = dy; gOut[at + 7] = dz;
    if (gkind === 1) {
      view.puff(gx, gy, gz, 0.36, 0.88, 0.68, 0.45, 0.36, 0.28);
      if (now > gSparkT) view.burst(gx, gy, gz, 2, 1.2, 0.025, 1.9, 0.9, 0.25, 0.18);
    } else if (now > gSparkT) { // miccia accesa: scintille e una scia che ne disegna l'arco
      view.burst(gx, gy + 0.07, gz, 1, 1.8, 0.016, 1.9, 0.95, 0.3, 0.3);
      const cam = view.camera.position;
      if (Math.hypot(dx, dy, dz) > 0.06 && Math.hypot(gx - cam.x, gy - cam.y, gz - cam.z) > 3.5) view.trace(gx - dx * 1.6, gy - dy * 1.6, gz - dz * 1.6, gx, gy, gz, 1.3, 0.6, 0.2, 0.24);
    }
  }
  if (now > gSparkT) gSparkT = now + 70;
  view.setGrenades(nB, gOut);
}

// I passi dei Brinati, più il loro respiro/richiamo: servono a sentirli arrivare alle spalle e da lontano.
const walked = new Float32Array(MAX_ENEMIES);
let stepT = 0, groanT = 0;
function footsteps(e: number, ek: number, d: number, x: number, y: number, z: number): void {
  const stepLen = ek === 2 ? 0.95 : ek === 1 ? 0.65 : 0.75;
  if ((walked[e]! += Math.min(d, 0.35)) < stepLen) return;
  if (stepT > 0) return;
  walked[e] = 0;
  const maxD = ek === 2 ? 18 : 14;
  const near = Math.hypot(x - pf[base + P.x]!, (y - pf[base + P.y]!) * 1.5, z - pf[base + P.z]!);
  if (near > maxD) return;
  stepT = 0.045;
  if (ek === 2) sound.at('zampogna_passo', x, y + 0.1, z, 0.85, 0.82 + (e % 4) * 0.05, near < 6, 18);
  else if (ek === 1) sound.at('passo', x, y + 0.1, z, 0.45, 1.22 + (e % 4) * 0.04, near < 4);
  else sound.at('passo', x, y + 0.1, z, 0.55, 0.82 + (e % 5) * 0.05, near < 4);
}
function groans(dt: number): void {
  stepT -= dt;
  if ((groanT -= dt) > 0) return;
  groanT = 0.35 + Math.random() * 0.9;
  const e = Math.floor(Math.random() * MAX_ENEMIES);
  if (!sim.view.state[e]) return;
  const ek = sim.view.kind[e]!, x = sim.view.x[e]!, y = sim.view.y[e]! + 1.5, z = sim.view.z[e]!;
  if (ek === 2) sound.at('zampogna_canto', x, y, z, 0.35, 0.86 + (e % 3) * 0.06, false, 38);
  else if (ek === 1) sound.at('folata_verso', x, y, z, 0.5, 0.92 + (e % 5) * 0.06);
  else sound.at('gemito', x, y, z, 0.6, 0.78 + (e % 7) * 0.06);
}

let tuneT = 0;
/** Il carillon del pacco si sente entro 12 metri: l'interfaccia non dirà mai dov'è. */
function musicBox(dt: number, x: number, y: number, z: number): void {
  if ((tuneT -= dt) > 0) return;
  const g = sim.map.gifts[sim.site[S.gift]!];
  if (!g || visita || sim.site[S.giftState] !== 0 || Math.hypot(g.x - x, (g.floor * FLOOR_H - y) * 1.5, g.z - z) > 12) { tuneT = 0.5; return; }
  tuneT = 6.6;
  sound.at('carillon', g.x + g.nx * 0.4, g.floor * FLOOR_H + 0.6, g.z + g.nz * 0.4, 1, 1, true);
}

// ---- Interfaccia di gioco ----

const SEDE = config.gioco.sede!, BADGE_COST = [0, SEDE.badgeSicurezza!, SEDE.badgeStraordinari!, SEDE.badgeSalute!];
/** Cosa succede premendo F qui e adesso: lo dice il core, che è anche chi lo farà. */
function useText(): string {
  const [kind, k] = sim.target(me), { map, site, siteF } = sim, point = map.points[k], uk = inputMode === 'tocco' ? 'Tocca' : useKey();
  const powered = point !== undefined && (site[S.lit]! >>> map.rooms[point.room]!.zone & 1) !== 0;
  switch (kind) {
    case USE.RACK: {
      const id = sim.weaponIds[k]!, has = pu[base + P.weapon] === id ? 0 : pu[base + P.weapon + 1] === id ? 1 : -1;
      const up = has >= 0 ? pu[base + P.upgraded + has]! : 0;
      const w = sim.weaponCfg(id, up)!;
      const needsAmmo = has >= 0 && (w.riserva === 0 ? pu[base + P.mag + has]! < w.caricatore : pu[base + P.reserve + has]! < w.riserva);
      return has < 0 ? `${uk}: ${w.nome}, ${energia(sim.rackPrice(w, false))}` : needsAmmo ? `${uk}: munizioni${up ? ' potenziate' : ''}, ${energia(sim.rackPrice(w, true))}` : '';
    }
    case USE.GATE: {
      const zone = map.gates[k]!.buy - 1, due = site[S.due]!;
      return zone === map.zones.length - 1 ? `${uk}: versa ${energia(Math.min(SEDE.rata!, due))} per liberare la scala, mancano ${energia(due)}` : `${uk}: apri ${map.zones[zone]!.nome}, ${energia(map.zones[zone]!.costo)}`;
    }
    case USE.INVERTER: return site[S.inverter] ? 'Inverter FV attivo' : `${uk}: avvia Inverter FV (sblocca corrente Ala est)`;
    case USE.MAIN: return site[S.inverter] ? `${uk}: attiva il quadro generale` : 'Quadro generale: prima avvia l\'Inverter FV nell\'Ala ovest (sala Prodotto)';
    case USE.SWITCH: {
      const name = map.zones[point!.arg]!.nome, wait = siteF[S.switchT + point!.arg]!;
      if (point!.arg >= 2 && !site[S.inverter]) return 'Quadro di zona: prima avvia l\'Inverter FV nell\'Ala ovest (sala Prodotto)';
      if (!site[S.grid]) return 'Quadro di zona: prima va attivato il generale, al primo piano';
      return wait > 0 ? `${name}: pronto tra ${Math.ceil(wait)} s` : site[S.lit]! >>> point!.arg & 1 ? `${uk}: spegni ${name}` : `${uk}: accendi ${name}`;
    }
    case USE.BADGE: {
      const b = point!.arg;
      if (pu[base + P.badges] === b || pu[base + P.badges + 1] === b || pu[base + P.badges + 2] === b) return '';
      return powered ? `${uk}: ${BADGE_NAMES[b]}, ${energia(BADGE_COST[b]!)}: ${BADGE_WHAT[b]}` : `${BADGE_NAMES[b]}: qui non c'è corrente`;
    }
    case USE.TRAP: {
      const wait = siteF[S.trapWait + point!.arg]!, name = TRAP_NAMES[point!.arg]!;
      return !powered ? `${name}: qui non c'è corrente` : wait > 0 ? `${name}: pronta tra ${Math.ceil(wait)} s` : `${uk}: ${name}, ${energia(SEDE.trappola!)}`;
    }
    case USE.GRENADE: return pu[base + P.grenades]! < config.gioco.granate.massime ? `${uk}: Palline esplosive (${config.gioco.granate.massime}), ${energia(config.gioco.granate.costo)}` : '';
    case USE.SNOC: {
      if (!powered) return 'SNOCUTRICE: qui non c\'è corrente';
      if (site[S.snocState] === 1) {
        const wn = config.armi[site[S.snocW]! - 1]?.nome ?? 'arma';
        return `SNOCUTRICE: elaborazione di ${wn} (${Math.ceil(siteF[S.snocT]!)} s)…`;
      }
      const slot = pu[base + P.slot]!, wid = pu[base + P.weapon + slot]!, up = pu[base + P.upgraded + slot]!;
      if (!wid) return 'SNOCUTRICE: impugna un\'arma da potenziare';
      if (up) return 'SNOCUTRICE: arma già potenziata';
      return `${uk}: potenzia ${config.armi[wid - 1]!.nome}, ${energia(SEDE.snocutrice!)}`;
    }
    case USE.SNOC_TAKE: {
      const upName = sim.weaponsUp[site[S.snocW]! - 1]!.nome;
      return site[S.snocBy] === me ? `${uk}: ritira ${upName} (${Math.ceil(siteF[S.snocT]!)} s)` : `${upName}: è di ${mateName(site[S.snocBy]!)}`;
    }
    case USE.GIFT: return `${uk}: apri il pacco, ${energia(SEDE.pacco!)}`;
    case USE.TAKE: {
      const arma = config.armi[site[S.giftW]! - 1]!.nome;
      return site[S.giftBy] === me ? `${uk}: prendi ${arma}` : `${arma}: è di ${mateName(site[S.giftBy]!)}`;
    }
    case USE.WEAPON_DROP: {
      const wo = k * WEAPON_DROP_WORDS;
      const wid = sim.wdropsU[wo + WD.weapon]!, up = sim.wdropsU[wo + WD.upgraded]!;
      const mag = sim.wdropsU[wo + WD.mag]!, res = sim.wdropsU[wo + WD.reserve]!;
      const w = sim.weaponCfg(wid, up);
      if (!w) return '';
      const has = pu[base + P.weapon] === wid ? 0 : pu[base + P.weapon + 1] === wid ? 1 : -1;
      const myUp = has >= 0 ? pu[base + P.upgraded + has]! : 0;
      const ammoStr = w.riserva > 0 ? `${mag}/${res}` : `${mag}`;
      if (has >= 0 && myUp >= up) return `${uk}: munizioni ${w.nome} (+${mag + res})`;
      return `${uk}: raccogli ${w.nome}${up ? ' (potenziata)' : ''} · ${ammoStr}`;
    }
  }
  return '';
}

let roomNow = -1, litNow = -1, stormNow = false, gShown = -1, gCookShown = false, bonusKey = '', badgeKey = '', upShown = false, heatHot = false, heatLock = false, dmBoardKey = '';
const gPips = [...$('granate').children] as HTMLElement[];
/** Posto nella scala del Gioco delle armi: l'arma che si ha in mano, sul totale. */
const rungOf = (score: number) => `${Math.min(score + 1, scala.length)}/${scala.length}`;
function refreshHud(): void {
  const x = pf[base + P.x]!, z = pf[base + P.z]!, dm = isDm();
  const floor = pu[base + P.floor]!, r = sim.map.rooms.findIndex((k) => k.floor === floor && x >= k.x1 && x <= k.x2 && z >= k.z1 && z <= k.z2);
  if (r >= 0 && (r !== roomNow || sim.site[S.lit] !== litNow)) {
    roomNow = r;
    litNow = sim.site[S.lit]!;
    hud.text('stanza', `${sim.map.rooms[r]!.nome || 'Corridoio'}${dm || (litNow >>> sim.map.rooms[r]!.zone & 1) ? '' : ' · al buio'}`);
  }
  hud.style('fiato', '--fiato', pf[base + P.stamina]!.toFixed(2));
  if (visita) return;
  const slot = pu[base + P.slot]!, wid = pu[base + P.weapon + slot]!, up = pu[base + P.upgraded + slot]!;
  const w = sim.weaponCfg(wid, up);
  const aim = pf[base + P.aim]!, life = pu[base + P.alive]!, alive = life === LIFE.UP;
  const gun = isGun(), score = pu[base + P.score]!;
  hud.text('numero', gun ? rungOf(score) : dm ? String(score) : ring.wave ? String(ring.wave) : '–');
  hud.text('kwh', !gun ? energia(pu[base + P.kwh]!) : score >= scala.length ? 'Scala completata' : score === scala.length - 1 ? 'Ultima arma' : `Prossima: ${scala[score + 1]}`);
  let hasHealth = false;
  if (dm) {
    const rem = ring.timer;
    if (isTdm()) {
      hud.text('tdm-timer-val', fmtClock(rem));
      const tEl = $('tdm-timer-val');
      tEl.classList.toggle('urgente', rem > 0 && rem <= 15);
      tEl.classList.toggle('poco', rem > 15 && rem <= 60);
      const s0 = $('tdm-score-0'), s1 = $('tdm-score-1');
      s0.querySelector('strong')!.textContent = String(ring.teamScore[0]);
      s1.querySelector('strong')!.textContent = String(ring.teamScore[1]);
      const tmMe = pu[base + P.team]! ? 1 : 0;
      s0.classList.toggle('mia', tmMe === 0);
      s1.classList.toggle('mia', tmMe === 1);
    } else {
      hud.text('dm-timer', fmtClock(rem));
      const tEl = $('dm-timer');
      tEl.classList.toggle('urgente', rem > 0 && rem <= 15);
      tEl.classList.toggle('poco', rem > 15 && rem <= 60);
    }
    const board: { id: number; nome: string; pt: number; col: string }[] = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!names[i]) continue;
      board.push({ id: i, nome: names[i]!, pt: i === me ? pu[base + P.score]! : ring.mates.score[i]!, col: playerColors[i]! });
    }
    board.sort((a, b) => (b.pt - a.pt) || (a.id - b.id));
    const key = board.map((b) => `${b.id}:${b.pt}:${b.nome}`).join('|');
    if (key !== dmBoardKey) {
      dmBoardKey = key;
      $('dm-classifica').replaceChildren(...board.map((b, idx) => {
        const li = document.createElement('li');
        if (b.id === me) li.className = 'io';
        const sx = document.createElement('span');
        sx.className = 'dm-sx';
        const pos = document.createElement('span');
        pos.className = 'dm-pos';
        pos.textContent = `${idx + 1}.`;
        const dot = document.createElement('span');
        dot.className = 'attesa-dot';
        dot.style.setProperty('--colore', b.col);
        const nm = document.createElement('span');
        nm.className = 'dm-nome';
        nm.textContent = b.nome;
        sx.append(pos, dot, nm);
        const pt = document.createElement('span');
        pt.className = 'dm-pt';
        pt.textContent = gun ? rungOf(b.pt) : `${b.pt} pt`;
        li.append(sx, pt);
        return li;
      }));
    }
    if (badgeKey !== '') { badgeKey = ''; $('badge').replaceChildren(); }
    hud.show('batteria', false);
  } else {
    const b0 = pu[base + P.badges]!, b1 = pu[base + P.badges + 1]!, b2 = pu[base + P.badges + 2]!;
    const nextBadgeKey = `${b0}:${b1}:${b2}`;
    if (nextBadgeKey !== badgeKey) {
      badgeKey = nextBadgeKey;
      const chips: HTMLElement[] = [];
      for (const b of [b0, b1, b2]) if (b > 0 && BADGE_NAMES[b]) {
        const el = document.createElement('span');
        el.className = 'badge-chip';
        el.style.setProperty('--bc', BADGE_COLORS[b] ?? '#bfe3c9');
        el.textContent = BADGE_NAMES[b]!;
        chips.push(el);
      }
      $('badge').replaceChildren(...chips);
    }
    hasHealth = b0 === 3 || b1 === 3 || b2 === 3;
    hud.show('batteria', sim.site[S.grid] !== 0);
    if (sim.site[S.grid]) {
      let on = 0;
      for (let k = 0; k < sim.map.zones.length; k++) on += sim.site[S.lit]! >>> k & 1;
      const storm = sim.site[S.storm]! === 2;
      hud.text('batteria', `${storm ? 'Tempesta' : 'Batteria'}: ${on} di ${storm ? SEDE.zoneInTempesta : SEDE.zoneAccese} zone`);
      if (storm !== stormNow) { stormNow = storm; $('batteria').classList.toggle('tempesta', storm); }
    }
  }
  const isUp = Boolean(w && up);
  if (isUp !== upShown) { upShown = isUp; $('nome-arma').classList.toggle('potenziata', isUp); }
  hud.text('nome-arma', w ? w.nome : gun ? 'Torcia' : 'Mani libere');
  hud.text('colpi', w ? String(pu[base + P.mag + slot]) : gun ? '' : '–');
  hud.text('riserva', w ? `/ ${gun ? '∞' : pu[base + P.reserve + slot]}` : '');
  const gN = pu[base + P.grenades]!, gCook = pf[base + P.cook]!;
  if (gN !== gShown || (gCook > 0) !== gCookShown) {
    gShown = gN; gCookShown = gCook > 0;
    for (let k = 0; k < gPips.length; k++) {
      gPips[k]!.classList.toggle('on', k < gN);
      gPips[k]!.classList.toggle('cuoce', gCookShown && k === gN - 1);
    }
  }
  hud.show('miccia', gCook > 0);
  if (gCook > 0) hud.style('miccia', '--miccia', (gCook / config.gioco.granate.miccia).toFixed(2));
  const heat = pf[base + P.heat]!, over = pf[base + P.overheated]!, showHeat = Boolean(w && w.surriscalda > 0 && gCook <= 0);
  hud.show('calore', showHeat);
  if (showHeat) {
    hud.style('calore', '--calore', Math.max(0, Math.min(1, heat)).toFixed(3));
    hud.text('calore-testo', over > 0 ? `SURRISCALDATA · ${over.toFixed(1)}s` : heat > 0.02 ? `CALORE ${Math.round(heat * 100)}%` : 'MOTORE PRONTO');
    const hot = over <= 0 && heat > 0.72, lock = over > 0;
    if (hot !== heatHot) { heatHot = hot; $('calore').classList.toggle('caldo', hot); }
    if (lock !== heatLock) { heatLock = lock; $('calore').classList.toggle('blocco', lock); }
  }
  const insta = sim.siteF[S.instaT]!, dbl = sim.site[S.doublePts] !== 0, slowed = dm && alive && pf[base + P.slow]! > 0.05;
  const instaS = insta > 0 ? Math.ceil(insta) : 0, nextBonus = `${instaS}:${insta < 6 ? 1 : 0}:${dbl ? 1 : 0}:${slowed ? 1 : 0}`;
  if (nextBonus !== bonusKey) {
    bonusKey = nextBonus;
    const pills: HTMLElement[] = [];
    if (slowed) {
      const el = document.createElement('span');
      el.className = 'bonus-pill doppi lampeggia';
      el.textContent = 'SCARICA · RALLENTATO';
      pills.push(el);
    }
    if (!dm && instaS > 0) {
      const el = document.createElement('span');
      el.className = insta < 6 ? 'bonus-pill morte lampeggia' : 'bonus-pill morte';
      el.textContent = `MORTE ISTANTANEA · ${instaS}s`;
      pills.push(el);
    }
    if (!dm && dbl) {
      const el = document.createElement('span');
      el.className = 'bonus-pill doppi';
      el.textContent = 'PUNTI ×2 · ondata';
      pills.push(el);
    }
    $('bonus').replaceChildren(...pills);
  }
  const maxHp = config.gioco.giocatore.vita * (hasHealth ? 2 : 1);
  hud.style('gelo', '--gelo', Math.max(0, 1 - pf[base + P.hp]! / maxHp).toFixed(2));
  const moving = Math.min(1, Math.hypot(pf[base + P.vx]!, pf[base + P.vz]!) / config.gioco.giocatore.camminata);
  const cr = pf[base + P.crouch]!;
  const crouchAcc = 1 - (1 - config.gioco.giocatore.precisioneAccovacciato) * cr;
  const spread = w ? (w.dispersione + (w.dispersioneMira - w.dispersione) * aim) * crouchAcc * (1 + pf[base + P.bloom]! + 0.4 * moving * (1 - aim) * (1 - 0.45 * cr)) : 0.04;
  hud.style('centro', '--apri', `${Math.round(5 + (spread / Math.tan((baseFov() * Math.PI) / 360)) * innerHeight * 0.5)}px`);
  hud.style('centro', '--mirino', life === LIFE.DEAD || !w || (aim > 0.6 && w.id !== 'schiaccianoci' && !w.cono) ? '0' : '1');

  let text = '';
  let done = 0;
  if (dm) {
    if (alive) text = useText();
  } else {
    const broken = floor === 0 && sim.map.openings.some((o, i) => {
      if (o.sky || (sim.site[S.zones]! >>> o.zone & 1) === 0 || sim.panels[i]! >= PANELS) return false;
      const span = Math.max(0, o.half - 0.35), along = Math.max(-span, Math.min(span, (x - o.x) * o.nz - (z - o.z) * o.nx));
      return Math.hypot(o.x + o.nx * 0.5 + o.nz * along - x, o.z + o.nz * 0.5 - o.nx * along - z) < USE_RANGE;
    });
    const helping = pu[base + P.helping]! - 1, near = alive ? fallenNear(x, z) : -1;
    done = pf[base + P.fix]! / (helping >= 0 ? config.gioco.cooperativa.tempoRialzo : config.gioco.economia.tempoPannello);
    if (helping >= 0) text = `Stai rialzando ${mateName(helping)}`;
    else if (near >= 0) { text = `Tieni premuto ${useKey()} per rialzare ${mateName(near)}`; done = 0; }
    else if (alive) text = useText() || (broken ? `Tieni premuto ${useKey()} per riparare` : '');
  }
  hud.show('azione', text !== '');
  if (text) { hud.text('azione-testo', text); hud.style('azione', '--fatto', Math.min(1, done).toFixed(2)); }
  refreshTeam(life);
}

function fallenNear(x: number, z: number): number {
  let best = USE_RANGE, who = -1;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const b = i * PLAYER_WORDS, d = Math.hypot(pf[b + P.x]! - x, pf[b + P.z]! - z);
    if (i !== me && pu[b + P.alive] === LIFE.DOWN && d < best && Math.abs(pf[b + P.y]! - pf[base + P.y]!) < SAME_FLOOR) { best = d; who = i; }
  }
  return who;
}

let beat = 0;
const STATUS = Array.from({ length: MAX_PLAYERS }, (_, i) => `stato-${i}`), CALL = Array.from({ length: MAX_PLAYERS }, (_, i) => `soccorso-${i}`); // pronti: niente stringhe nuove a ogni frame
/** Chi è a terra, io compreso: quanto resta, chi aiuta, dove andare. */
function refreshTeam(life: number): void {
  const dm = isDm();
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (!names[i]) continue;
    if (dm) {
      const pt = i === me ? pu[base + P.score]! : ring.mates.score[i]!;
      hud.text(STATUS[i]!, away[i] ? 'scollegato' : isGun() ? `arma ${rungOf(pt)}` : `${pt} pt`);
    } else {
      const fl = ring.mates.flags[i]!;
      hud.text(STATUS[i]!, away[i] ? 'scollegato' : i === me ? (life === LIFE.DOWN ? 'a terra' : life ? '' : 'fuori') : fl & MATE.DOWN ? 'a terra' : fl & MATE.HERE ? '' : 'fuori');
    }
  }
  if (dm) {
    hud.show('terra', false);
    const dead = life === LIFE.DEAD && ring.phase !== PHASE.OVER;
    hud.show('dm-respawn', dead);
    if (dead) {
      const rem = pf[base + P.respawn]!;
      const total = Math.max(0.5, config.gioco.deathmatch.respawn);
      hud.text('dm-respawn-titolo', lastKillerName ? `Eliminato da ${lastKillerName}` : 'Eliminato');
      hud.text('dm-respawn-testo', `${lastKillerWeapon ? `${lastKillerWeapon} · ` : ''}Respawn tra ${Math.max(1, Math.ceil(rem))} s…`);
      hud.style('dm-respawn', '--respawn', Math.max(0, Math.min(1, rem / total)).toFixed(3));
    }
    return;
  }
  hud.show('dm-respawn', false);
  hud.show('terra', life === LIFE.DOWN);
  if (life !== LIFE.DOWN) return;
  const c = config.gioco.cooperativa, left = pf[base + P.down]!, help = pf[base + P.help]!, alone = pu[base + P.auto] === 1;
  let by = -1;
  for (let i = 0; i < MAX_PLAYERS; i++) if (i !== me && ring.mates.flags[i]! & MATE.HELPING && Math.hypot(pf[i * PLAYER_WORDS + P.x]! - pf[base + P.x]!, pf[i * PLAYER_WORDS + P.z]! - pf[base + P.z]!) < USE_RANGE + 0.5) by = i;
  hud.text('terra-titolo', help > 0 ? `${mateName(by)} ti sta rialzando` : alone ? `Ti rialzi tra ${Math.ceil(left)} s` : `A terra: ${Math.ceil(left)} s`);
  hud.text('terra-testo', alone ? `Batteria tampone: ${pu[base + P.lives] ? 'ne resta un\'altra' : 'è l\'ultima'}` : 'Puoi ancora sparare');
  hud.style('terra', '--resta', (help > 0 ? help : left / (alone ? c.attesaDaSolo : c.tempoATerra)).toFixed(3));
  $('terra').classList.toggle('aiuto', help > 0 || alone);
  if (performance.now() > beat) { beat = performance.now() + (alone || left > 10 ? 1100 : 650); sound.flat('battito', 0.7); }
}

/** Cartelli sopra i compagni a terra: si vedono anche attraverso i muri e restano ai bordi dello schermo. */
const calls = Array.from({ length: MAX_PLAYERS }, (_, i) => {
  const el = document.createElement('div');
  el.className = 'soccorso';
  el.id = CALL[i]!;
  el.hidden = true;
  $('soccorsi').append(el);
  return el;
});
/** Vero se un compagno (o io stesso) sta attualmente rialzando il giocatore a terra `i`. */
function isBeingRevived(i: number): boolean {
  if (pu[base + P.helping] === i + 1) return true;
  const ib = i * PLAYER_WORDS, ix = pf[ib + P.x]!, iy = pf[ib + P.y]!, iz = pf[ib + P.z]!;
  for (let j = 0; j < MAX_PLAYERS; j++) {
    if (j === i || j === me || !(ring.mates.flags[j]! & MATE.HELPING)) continue;
    const jb = j * PLAYER_WORDS, jx = pf[jb + P.x]!, jy = pf[jb + P.y]!, jz = pf[jb + P.z]!;
    if (Math.abs(jy - iy) >= SAME_FLOOR) continue;
    const d = Math.hypot(jx - ix, jz - iz);
    if (d > USE_RANGE + 0.5) continue;
    let closest = true;
    for (let k = 0; k < MAX_PLAYERS; k++) {
      if (k === i || k === j) continue;
      const kb = k * PLAYER_WORDS;
      if (pu[kb + P.alive] !== LIFE.DOWN || Math.abs(pf[kb + P.y]! - jy) >= SAME_FLOOR) continue;
      if (Math.hypot(jx - pf[kb + P.x]!, jz - pf[kb + P.z]!) < d) { closest = false; break; }
    }
    if (closest) return true;
  }
  return false;
}

function placeCalls(x: number, z: number): void {
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const b = i * PLAYER_WORDS, on = i !== me && pu[b + P.alive] === LIFE.DOWN;
    hud.show(CALL[i]!, on);
    if (!on) { calls[i]!.classList.remove('aiuto'); continue; }
    const mx = pf[b + P.x]!, my = pf[b + P.y]! + 1.3, mz = pf[b + P.z]!, e = view.camera.matrixWorldInverse.elements, p = view.camera.projectionMatrix.elements;
    const w = -(e[2]! * mx + e[6]! * my + e[10]! * mz + e[14]!);
    let sx = ((e[0]! * mx + e[4]! * my + e[8]! * mz + e[12]!) * p[0]!) / Math.max(0.1, Math.abs(w));
    let sy = ((e[1]! * mx + e[5]! * my + e[9]! * mz + e[13]!) * p[5]!) / Math.max(0.1, Math.abs(w));
    if (w < 0.1) { sx = Math.sign(sx || 1) * 0.88; sy = -0.3; } // alle spalle: di lato, dalla parte giusta
    sx = Math.max(-0.88, Math.min(0.88, sx));
    sy = Math.max(-0.6, Math.min(0.8, sy));
    calls[i]!.classList.toggle('aiuto', isBeingRevived(i));
    hud.text(CALL[i]!, `${mateName(i)} ${ring.mates.hp[i]} s, ${Math.abs(pf[b + P.y]! - pf[base + P.y]!) < SAME_FLOOR ? '' : pf[b + P.y]! > pf[base + P.y]! ? 'di sopra, ' : 'di sotto, '}${Math.round(Math.hypot(mx - x, mz - z))} m`);
    calls[i]!.style.transform = `translate(${((sx + 1) / 2) * innerWidth}px, ${((1 - sy) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
}

// ---- Filmato Ultima Uccisione (Slow Motion Final Killcam) ----

const kc = {
  active: false,
  clip: null as KillcamClip | null,
  summary: null as Summary | null,
  simT: 0,
  evIdx: 0,
  kick: 0,
  fakePf: new Float32Array(PLAYER_WORDS),
  fakePu: new Uint32Array(PLAYER_WORDS),
  victimPos: [0, 0, 0, 0] as [number, number, number, number],
  victimSeen: false,
};

function kcSpeed(simT: number, killT: number): number {
  const d = simT - killT;
  if (d < -48) return 0.68;
  if (d < -12) return 0.25 + ((d + 12) / -36) * 0.43;
  if (d <= 22) return 0.22;
  return 0.38;
}

function startKillcam(clip: KillcamClip, summary: Summary): void {
  kc.active = true;
  kc.clip = clip;
  kc.summary = summary;
  kc.simT = 0;
  kc.evIdx = 0;
  kc.kick = 0;
  kc.victimSeen = false;
  kc.fakePf.fill(0);
  kc.fakePu.fill(0);
  unlock();
  for (const id of ['pausa', 'fine', 'console', 'dm-respawn', 'azione', 'terra', 'annuncio', 'direzione', 'radar']) hud.show(id, false);
  hud.clearWaveScare();
  hud.show('gioco', true);
  $('killcam').hidden = false;
  const wName = sourceName(clip.source);
  $('kc-titolo').textContent = `${clip.killerName}  →  ${clip.victimName}`;
  $('kc-dettaglio').textContent = `${wName}${clip.head ? ' · COLPO ALLA TESTA' : ''}`;
  $('kc-velocita').textContent = '0.68×';
  $('killcam').style.setProperty('--kc-p', '0');
  hands.skin(clip.killerSkin);
  hands.color(clip.killerColor);
  for (let i = 0; i < MAX_PLAYERS; i++) view.name(i, '');
  for (const c of clip.cast) {
    view.skin(c.id, c.skin);
    view.color(c.id, c.colore);
    view.name(c.id, c.nome);
  }
}

function stopKillcam(showSummary: boolean): void {
  if (!kc.active) return;
  const summary = kc.summary;
  kc.active = false;
  kc.clip = null;
  kc.summary = null;
  $('killcam').hidden = true;
  hud.show('ottica', false);
  view.camera.fov = baseFov();
  view.camera.updateProjectionMatrix();
  // Ripristina skin, colori e nomi del roster corrente.
  if (lastRoster.length > 0) roster(lastRoster);
  if (me >= 0) {
    hands.skin(playerSkins[me] ?? selectedSkin);
    hands.color(playerColors[me] ?? '#ffb454');
    hud.show('gioco', true);
  }
  if (showSummary && summary) openSummary(summary);
}

const kcGOut = new Float32Array(MAX_GRENADES * 8);
function stepKillcam(dt: number): void {
  const clip = kc.clip;
  if (!clip || clip.frames.length === 0) { stopKillcam(true); return; }
  const speed = kcSpeed(kc.simT, clip.killT);
  const simDt = dt * speed;
  kc.simT += simDt * TICK_HZ;
  kc.kick *= Math.exp(-simDt * 9);

  // Trova i due frame attorno a `kc.simT`.
  const fs = clip.frames;
  let bi = 0;
  while (bi < fs.length - 1 && fs[bi]!.t < kc.simT) bi++;
  const ai = Math.max(0, bi - 1);
  const fa = fs[ai]!, fb = fs[bi]!;
  const span = fb.t - fa.t;
  const f = span > 0 ? Math.max(0, Math.min(1, (kc.simT - fa.t) / span)) : 0;

  const mapP = (arr: number[]) => {
    const m = new Map<number, number>();
    for (let o = 0; o < arr.length; o += 9) m.set(arr[o]!, o);
    return m;
  };
  const mA = mapP(fa.p), mB = mapP(fb.p);
  const an = sim.anim;
  an.pshow.fill(0);

  let kx = sim.map.tree[0], ky = 0, kz = sim.map.tree[1], kyaw = 0, kpitch = 0, kflags = 0, kwid = 1, kvx = 0, kvz = 0;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const oa = mA.get(i), ob = mB.get(i);
    if (oa === undefined && ob === undefined) continue;
    const pa = oa !== undefined ? fa.p : fb.p, ia = oa ?? ob!;
    const pb = ob !== undefined ? fb.p : fa.p, ib = ob ?? oa!;
    const jump = Math.hypot(pb[ib + 1]! - pa[ia + 1]!, pb[ib + 3]! - pa[ia + 3]!) > 4;
    const tMix = jump ? 1 : f;
    const x = pa[ia + 1]! + (pb[ib + 1]! - pa[ia + 1]!) * tMix;
    const y = pa[ia + 2]! + (pb[ib + 2]! - pa[ia + 2]!) * tMix;
    const z = pa[ia + 3]! + (pb[ib + 3]! - pa[ia + 3]!) * tMix;
    const yawP = mixAngle(pa[ia + 4]!, pb[ib + 4]!, tMix);
    const pitchP = pa[ia + 5]! + (pb[ib + 5]! - pa[ia + 5]!) * tMix;
    const fl = pb[ib + 6]!;
    const wid = pb[ib + 7]! || 1;
    const alive = pb[ib + 8]!;

    if (i === clip.killer) {
      kx = x; ky = y; kz = z; kyaw = yawP; kpitch = pitchP; kflags = fl; kwid = wid;
      const dtSpan = Math.max(1, span) / TICK_HZ;
      kvx = jump ? 0 : (pb[ib + 1]! - pa[ia + 1]!) / dtSpan;
      kvz = jump ? 0 : (pb[ib + 3]! - pa[ia + 3]!) / dtSpan;
      an.pshow[i] = 0;
      continue;
    }
    if (i === clip.victim && alive === LIFE.UP && kc.simT <= clip.killT) {
      kc.victimPos = [x, y, z, yawP];
      kc.victimSeen = true;
    }
    if (i === clip.victim && kc.simT >= clip.killT && kc.victimSeen) {
      // Dopo il colpo finale la vittima resta accasciata a terra al punto della morte per tutto lo slow motion.
      an.pshow[i] = 2;
      an.px[i] = kc.victimPos[0];
      an.py[i] = kc.victimPos[1];
      an.pz[i] = kc.victimPos[2];
      an.pyaw[i] = kc.victimPos[3];
      an.ppitch[i] = 0.25;
      an.pweapon[i] = wid;
      an.pflags[i] = MATE.DOWN;
    } else if (alive === LIFE.UP) {
      an.pshow[i] = 1;
      an.px[i] = x; an.py[i] = y; an.pz[i] = z;
      an.pyaw[i] = yawP; an.ppitch[i] = pitchP;
      an.pweapon[i] = wid; an.pflags[i] = fl;
    }
  }

  // Granate/razzi in volo durante il filmato.
  const gA = fa.g ?? [], gB = fb.g ?? [];
  let gn = 0;
  for (let o = 0; o < gB.length && gn < MAX_GRENADES; o += 6) {
    const gid = gB[o]!, gkind = gB[o + 1]!;
    let gx = gB[o + 2]!, gy = gB[o + 3]!, gz = gB[o + 4]!, gf = gB[o + 5]!;
    let dx = 0, dy = 0, dz = -1;
    for (let j = 0; j < gA.length; j += 6) {
      if (gA[j] === gid && gA[j + 1] === gkind) {
        dx = gx - gA[j + 2]!; dy = gy - gA[j + 3]!; dz = gz - gA[j + 4]!;
        gx = gA[j + 2]! + dx * f; gy = gA[j + 3]! + dy * f; gz = gA[j + 4]! + dz * f;
        gf = gA[j + 5]! + (gf - gA[j + 5]!) * f;
        break;
      }
    }
    const at = gn * 8;
    kcGOut[at] = gx; kcGOut[at + 1] = gy; kcGOut[at + 2] = gz; kcGOut[at + 3] = gf;
    kcGOut[at + 4] = gkind; kcGOut[at + 5] = dx; kcGOut[at + 6] = dy; kcGOut[at + 7] = dz;
    gn++;
  }
  view.setGrenades(gn, kcGOut);

  // Riproduci eventi audio/visivi sincronizzati allo slow motion.
  const rateScale = Math.max(0.45, Math.min(1, speed * 1.45));
  while (kc.evIdx < clip.events.length && clip.events[kc.evIdx]!.t <= kc.simT) {
    const ev = clip.events[kc.evIdx++]!;
    const byKiller = ev.a === clip.killer;
    if (ev.k === EV.SHOT) {
      const wid = ev.b & 0x7f;
      const w = config.armi[wid - 1];
      if (w) {
        if (byKiller) {
          const aimV = (kflags & MATE.AIM) ? 1 : 0;
          kc.kick += w.rinculo * (1 - 0.3 * aimV) * 0.85;
          hands.fired(wid - 1, aimV);
          sound.flat(w.id, 0.8, rateScale);
        } else {
          sound.at(w.id, ev.x, ev.y, ev.z, 0.55, rateScale);
        }
        view.flash(ev.x, ev.y, ev.z, calm ? 0.5 : 1.3);
        const trail = TRAIL[w.id];
        if (ev.shots && trail) {
          const aimV = byKiller && (kflags & MATE.AIM) ? 1 : 0;
          const side = 0.11 * (1 - aimV), cy = Math.cos(kyaw), sy0 = Math.sin(kyaw), cp = Math.cos(kpitch);
          const mx = byKiller ? kx + cy * side - sy0 * cp * 0.75 : ev.x;
          const my = byKiller ? ky + eyeOffset(LIFE.UP, kc.fakePf[P.crouch]!, kc.fakePf[P.slideT]!) - 0.05 - 0.05 * (1 - aimV) + Math.sin(kpitch) * 0.75 : ev.y;
          const mz = byKiller ? kz - sy0 * side - cy * cp * 0.75 : ev.z;
          const life = (w.id === 'puntale' || w.id === 'eliostato' ? 0.22 : 0.1) / Math.max(0.25, speed);
          let lastArc: [number, number, number] = [mx, my, mz];
          for (let k = 0; k < ev.shots.length; k += 4) {
            const sx = ev.shots[k]!, sy = ev.shots[k + 1]!, sz = ev.shots[k + 2]!, sk = ev.shots[k + 3]!;
            if (w.id === 'arco' && k > 0) view.trace(lastArc[0], lastArc[1], lastArc[2], sx, sy, sz, 0.25, 0.92, 1.2, life);
            else view.trace(mx, my, mz, sx, sy, sz, trail[0], trail[1], trail[2], life);
            lastArc = [sx, sy, sz];
            if (sk >= 2) view.burst(sx, sy, sz, 5, 3, 0.024, 1.0, 0.55, 0.35, 0.7);
            else if (sk === 1) view.burst(sx, sy, sz, 3, 2, 0.018, 0.7, 0.8, 0.9, 0.5);
          }
        }
      }
    } else if (ev.k === EV.HIT && byKiller) {
      const killed = (ev.b & 2) !== 0, head = (ev.b & 1) !== 0;
      hud.hit(killed ? 'uccisione' : head ? 'testa' : 'corpo');
      sound.flat(killed ? 'uccisione' : head ? 'testa' : 'corpo', killed ? 0.75 : 0.45, rateScale);
    } else if (ev.k === EV.DEAD) {
      const sk = clip.cast.find((c) => c.id === ev.a)?.skin ?? 'sandro';
      sound.at(`cade_${sk}`, ev.x, ev.y, ev.z, 0.85, rateScale, true);
      view.burst(ev.x, ev.y, ev.z, calm ? 12 : 26, 4.2, 0.034, 1.0, 0.42, 0.28, 1.2);
    } else if (ev.k === EV.BOOM) {
      sound.at('esplosione', ev.x, ev.y, ev.z, 0.95, rateScale, true, 42);
      view.blast(ev.x, ev.y, ev.z, ev.b > 0 ? ev.b / 10 : 5);
    } else if (ev.k === EV.MELEE) {
      if (byKiller) kc.fakePf[P.melee] = config.gioco.giocatore.tempoTorcia;
      sound.flat('torcia', 0.65, rateScale);
    } else if (ev.k === EV.TRAP) {
      sound.at(ev.a === 2 ? 'tapparella' : 'scarica', ev.x, ev.y, ev.z, 0.85, rateScale, true);
    }
  }

  // Aggiorna le mani del killer in prima persona.
  const aimVal = (kflags & MATE.AIM) ? 1 : 0;
  const kCrouch = (kflags & MATE.CROUCH) ? 1 : 0;
  const kSlide = kCrouch && (kflags & MATE.RUN) ? 1 : 0;
  kc.fakePf[P.aim] = kc.fakePf[P.aim]! + (aimVal - kc.fakePf[P.aim]!) * Math.min(1, dt * 10);
  kc.fakePf[P.crouch] = kc.fakePf[P.crouch]! + (kCrouch - kc.fakePf[P.crouch]!) * Math.min(1, dt * 12);
  kc.fakePf[P.slideT] = kSlide ? 0.3 : 0;
  kc.fakePf[P.melee] = Math.max(0, kc.fakePf[P.melee]! - simDt);
  kc.fakePf[P.vx] = kvx;
  kc.fakePf[P.vz] = kvz;
  kc.fakePu[P.alive] = LIFE.UP;
  kc.fakePu[P.running] = (!kCrouch && (kflags & MATE.RUN)) ? 1 : 0;
  kc.fakePu[P.slot] = 0;
  kc.fakePu[P.weapon] = kwid === TORCH ? 0 : kwid;
  const kw = config.armi[kwid - 1];
  if (kw || kwid === TORCH) {
    kc.fakePu[P.mag] = Math.max(1, kw?.caricatore ?? 0);
    hands.update(simDt, kc.fakePf, kc.fakePu, 0, kw, config.gioco.giocatore.tempoTorcia, 0, 0, view.light, view.camera.matrixWorld);
  }
  const scopeOn = kw?.id === 'eliostato' && kc.fakePf[P.aim]! > 0.72;
  hud.show('ottica', scopeOn);
  const fov = baseFov() - zoomed(kw?.id === 'eliostato' ? 44 : 14) * kc.fakePf[P.aim]! + hands.punch * 0.55;
  if (Math.abs(view.camera.fov - fov) > 0.01) { view.camera.fov = fov; view.camera.updateProjectionMatrix(); }
  view.roll = hands.roll;
  sim.x.animate(simDt, kx, ky, kz);
  const kEye = eyeOffset(LIFE.UP, kc.fakePf[P.crouch]!, kc.fakePf[P.slideT]!);
  view.draw(kx, ky + kEye, kz, ky, kyaw, kpitch + kc.kick, simDt, !scopeOn ? hands : null);
  sound.listen(kx, ky, kz, kyaw);
  hud.tick(dt);
  $('kc-velocita').textContent = `${speed.toFixed(2)}×`;
  $('killcam').style.setProperty('--kc-p', Math.max(0, Math.min(1, kc.simT / Math.max(1, clip.endT))).toFixed(3));
  if (kc.simT >= clip.endT + 14) stopKillcam(true);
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

/** Scossone di un'esplosione vicina, da 0 a 1: solo a schermo, la mira non cambia. */
let shake = 0;
let eye = EYE;

function canUseNow(): boolean {
  if (me < 0 || pu[base + P.alive] !== LIFE.UP) return false;
  if (sim.target(me)[0] !== USE.NONE) return true;
  if (isDm()) return false;
  const x = pf[base + P.x]!, z = pf[base + P.z]!;
  if (fallenNear(x, z) >= 0) return true;
  const floor = pu[base + P.floor]!;
  return floor === 0 && sim.map.openings.some((o, i) => {
    if (o.sky || (sim.site[S.zones]! >>> o.zone & 1) === 0 || sim.panels[i]! >= PANELS) return false;
    const span = Math.max(0, o.half - 0.35), along = Math.max(-span, Math.min(span, (x - o.x) * o.nz - (z - o.z) * o.nx));
    return Math.hypot(o.x + o.nx * 0.5 + o.nz * along - x, o.z + o.nz * 0.5 - o.nx * along - z) < USE_RANGE;
  });
}

const scoped = () => {
  const slot = pu[base + P.slot]!;
  return pf[base + P.aim]! > 0.72 && sim.weaponCfg(pu[base + P.weapon + slot]!, pu[base + P.upgraded + slot]!)?.id === 'eliostato';
};
const assistCtx = (): AimAssistCtx => ({ sim, me, base, eyeY: pf[base + P.y]! + eye, yaw, pitch, aim: pf[base + P.aim]!, isDm: isDm(), isTdm: isTdm(), myTeam, playerTeams, visita });

function pollController(now: number, s: number): void {
  const playing = isPlaying();
  const showGuide = !playing && inputMode === 'gamepad' && padManager.connected;
  $('pad-guida').hidden = !showGuide;
  document.body.classList.toggle('pad-gioco', playing && inputMode === 'gamepad');

  if (!playing) {
    padButtons = 0;
    const raw = padManager.pollRaw(opt.padDeadzone);
    if (raw.anyInput) setInputMode('gamepad');
    menuNav.step(now, raw, inputMode === 'gamepad' && padManager.connected, {
      onSound: () => sound.start(),
      onBack: () => {
        if (!$('console').hidden) showConsole(false);
        else if (kc.active) stopKillcam(true);
        else if (!$('crea-stanza-modale').hidden && !net) closeCreateModal();
        else if (!$('pausa').hidden) resumeGame();
        else if (!$('sala-attesa').hidden) leaveRoom('', null);
        else if (!$('pannello-brinati').hidden && !net) setModePanel(null);
        else if (!$('fine').hidden) leaveRoom('', null);
      },
      onStart: () => {
        if (!$('pausa').hidden) resumeGame();
        else if (!$('sala-attesa').hidden && !$('avvia-partita').hidden) $('avvia-partita').click();
        else if (!$('sala-attesa').hidden && !$('entra-partita').hidden) $('entra-partita').click();
        else if (!$('fine').hidden && !$('rigioca').hidden) $('rigioca').click();
        else if (kc.active) stopKillcam(true);
      },
    });
    return;
  }

  menuNav.clearFocus();
  const st = padManager.pollGameplay(
    s,
    opt,
    canUseNow(),
    pf[base + P.aim]!,
    scoped(),
    inputMode === 'gamepad' ? assistCtx() : null,
  );
  if (st.anyInput) setInputMode('gamepad');
  if (st.pausePressed) { pauseGame(); return; }
  if (st.viewPressed) toggleStats();

  // Rilascia la soppressione dei tasti usati per chiudere il menu pausa appena tornano a riposo.
  padSuppressBtns &= st.held;
  drive(st.pressed & ~padSuppressBtns, st.held & ~padSuppressBtns, st.dyaw, st.dpitch);
}

/** Tasti e visuale del controller o delle dita, per il fotogramma corrente. */
function drive(pressed: number, held: number, dyaw: number, dpitch: number): void {
  const stay = (aimStays() ? BTN.AIM : 0) | (crouchStays() ? BTN.CROUCH : 0);
  if (pressed & stay & BTN.AIM) aimToggled = !aimToggled;
  if (pressed & stay & BTN.CROUCH) crouchToggled = !crouchToggled;
  if (stay & BTN.AIM && pressed & AIM_CANCEL_BTNS) aimToggled = false;
  if (stay & BTN.CROUCH && pressed & CROUCH_CANCEL_BTNS) crouchToggled = false;
  tapped |= pressed & ~stay;
  padButtons = held & ~stay;
  if (dyaw === 0 && dpitch === 0) return;
  yaw += dyaw;
  pitch = Math.max(-1.5, Math.min(1.5, pitch + dpitch));
  turnX += dyaw;
  turnY -= dpitch;
}

/** Radianti per punto trascinato, con sensibilità 1: mezzo schermo di telefono è quasi mezzo giro. */
const DRAG = 0.006;
const aimBtn = $('t-mira'), crouchBtn = $('t-giu');
function pollTouch(s: number): void {
  tocco.on = inputMode === 'tocco' && isPlaying();
  hud.show('tocco', tocco.on);
  if (!tocco.on) return;
  const k = DRAG * opt.sens * (scoped() ? 0.32 : 1 - 0.45 * pf[base + P.aim]!);
  let dyaw = -tocco.dx * k, dpitch = -tocco.dy * k * 0.7;
  if (opt.padAimAssist && !visita) ({ dyaw, dpitch } = computeAimAssist(assistCtx(), s, tocco.move, tocco.dx || tocco.dy ? 1 : 0, dyaw, dpitch));
  const may = aimToggled ? ~BTN.SPRINT : ~0; // in mira la leva spinta in fondo non scatta: lo scatto toglierebbe la mira
  drive(tocco.pressed & may, tocco.held & may, dyaw, dpitch);
  tocco.next();
  aimBtn.classList.toggle('attivo', aimToggled);
  crouchBtn.classList.toggle('attivo', crouchToggled);
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const t0 = performance.now(), dt = Math.max(0, now - last), s = Math.min(0.1, dt / 1000);
  last = now;
  pollController(now, s);
  pollTouch(s);
  // Nessuno ha chiuso il collegamento, ma non arriva più niente: si riprova da capo.
  if (me >= 0 && net && !lostAt && now - lastHeard > 4000 && !document.hidden) net.abandon();
  if (kc.active) {
    stepKillcam(s);
  } else if (me >= 0 && (lastTick > 0 || !net)) { // prima del primo snapshot non si sa dove si è
    if (net) interpolate(now);
    acc = Math.min(acc + dt, STEP * 5);
    if (lostAt) acc = 0; // senza server non si va avanti
    while (acc >= STEP) { stepLocal(); acc -= STEP; }
    const f = acc / STEP, fade = Math.exp(-dt / 60);
    easeX *= fade;
    easeZ *= fade;
    kick *= Math.exp(-s * 9);
    let x = prevX + (pf[base + P.x]! - prevX) * f + easeX, z = prevZ + (pf[base + P.z]! - prevZ) * f + easeZ, look = yaw;
    let feet = prevY + (pf[base + P.y]! - prevY) * f;
    let lookPitch = pitch + kick;
    const life = pu[base + P.alive]!;
    const slideT = pf[base + P.slideT]!;
    let mine = life !== LIFE.DEAD, wantEye = eyeOffset(life, pf[base + P.crouch]!, slideT);
    if (!mine) {
      if (isDm()) {
        wantEye = 0.55;
        if (lastKillerId >= 0 && sim.anim.pshow[lastKillerId]! > 0) {
          const dx = sim.anim.px[lastKillerId]! - x, dy = (sim.anim.py[lastKillerId]! + 1.2) - (feet + eye), dz = sim.anim.pz[lastKillerId]! - z;
          look = Math.atan2(-dx, -dz);
          lookPitch = Math.atan2(dy, Math.max(0.2, Math.hypot(dx, dz)));
        }
      } else {
        // Caduto: si guarda dagli occhi di un compagno, o da terra.
        const mate = sim.anim.pshow.findIndex((k) => k > 0);
        if (mate >= 0) { x = sim.anim.px[mate]!; z = sim.anim.pz[mate]!; feet = sim.anim.py[mate]!; look = sim.anim.pyaw[mate]!; sim.anim.pshow[mate] = 0; } else wantEye = 0.4;
      }
    }
    eye += (wantEye - eye) * Math.min(1, s * (mine && life === LIFE.UP ? 16 : 7));
    landed *= Math.exp(-s * 11);
    if (visita) mine = false;
    sim.x.animate(s, x, feet, z);
    const slot = pu[base + P.slot]!, w = sim.weaponCfg(pu[base + P.weapon + slot]!, pu[base + P.upgraded + slot]!);
    if (mine) hands.update(s, pf, pu, base, w, config.gioco.giocatore.tempoTorcia, turnX, turnY, view.light, view.camera.matrixWorld);
    const slideVis = mine && !calm && slideT > 0 ? Math.min(1, slideT / 0.22) : 0;
    shake = Math.max(0, shake - s * 1.9);
    const jolt = shake * shake, wob = (k: number) => Math.sin(now * 0.001 * k) * Math.sin(now * 0.0017 * k + k);
    view.roll = (mine ? hands.roll : 0) + slideVis * 0.055 + jolt * wob(41) * 0.07;
    turnX = turnY = 0;
    const scopeOn = mine && w?.id === 'eliostato' && pf[base + P.aim]! > 0.72;
    hud.show('ottica', scopeOn);
    const fov = baseFov() - zoomed(w?.id === 'eliostato' ? 44 : w?.id === 'tagliabete' ? 5 : 14) * (mine ? pf[base + P.aim]! : 0) + (mine ? hands.punch * 0.55 : 0) + slideVis * 4.5 * (1 - (mine ? pf[base + P.aim]! : 0));
    if (Math.abs(view.camera.fov - fov) > 0.01) { view.camera.fov = fov; view.camera.updateProjectionMatrix(); }
    view.draw(x, feet + eye - landed * 0.07, z, feet, look + jolt * wob(37) * 0.05, lookPitch + jolt * wob(53) * 0.06, s, mine && !scopeOn ? hands : null);
    sound.listen(x, feet, z, look);
    if (!isDm()) groans(s);
    musicBox(s, x, feet, z);
    refreshHud();
    hud.show('radar', !visita);
    if (!visita) radar.draw(x, feet, z, look, isAlly);
    if (!visita && !isDm()) placeCalls(x, z);
    hud.tick(s);
    if (net && now > nextPing) { nextPing = now + 500; ping.setFloat64(1, performance.now(), true); net.send(pingBytes); }
  } else {
    const [tx, tz] = sim.map.tree, t = now / 14_000;
    view.draw(tx + Math.sin(t) * 2.9, 1.9, tz + Math.cos(t) * 4.6, 0, t, 0.12, s, null);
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
    `nemici  ${live()}, puntatore ${rawMouse}${padManager.connected ? `, pad ${padManager.name} (${inputMode})` : ''}`,
  ].join('\n');
}

if (visita) hud.show('fiato', false);
requestAnimationFrame(frame);

// ---- Appigli per le prove automatiche: nel gioco vero non ci sono (vedi scripts/pagina.ts) ----

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
if (PROVE) Object.assign(window, {
  prova: {
    ambiente: () => {
      const gl = view.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        origine: location.origin, contestoSicuro: isSecureContext, webrtc: 'RTCPeerConnection' in window,
        audioWorklet: 'audioWorklet' in BaseAudioContext.prototype, wasmSimd: WebAssembly.validate(SIMD_PROBE),
        gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), schermo: `${canvas.width}x${canvas.height}`,
      };
    },
    musica: () => music.state,
    stato: () => ({
      id: me, stanza: roomId, modo: roomMode, squadra: pu[base + P.team], puntiSquadre: [ring.teamScore[0], ring.teamScore[1]], attesa: inAttesa, host: roomHost, seq, x: pf[base + P.x], y: pf[base + P.y], z: pf[base + P.z], piano: pu[base + P.floor], inAria: pu[base + P.air], accovacciato: pf[base + P.crouch], scivolata: pf[base + P.slideT], occhio: eye, zone: sim.site[S.zones], accese: sim.site[S.lit], hp: pf[base + P.hp], kwh: pu[base + P.kwh], punti: pu[base + P.score], respawn: pf[base + P.respawn], rallentato: pf[base + P.slow], colpi: pu[base + P.mag], arma: pu[base + P.weapon + pu[base + P.slot]!], armi: [pu[base + P.weapon], pu[base + P.weapon + 1]], armiATerra: Array.from({ length: MAX_WEAPON_DROPS }, (_, k) => sim.wdrops[k * WEAPON_DROP_WORDS + WD.ttl]!).filter((v) => v > 0).length,
      fase: Object.keys(PHASE)[ring.phase], ondata: ring.wave, tempo: ring.timer, killcam: kc.active, nemici: live(), nemiciMax: maxLive, trasporto: net?.kind, notaRtc: net?.rtcNote, rtt, got, missed, byte: bytes,
      vita: pu[base + P.alive], terra: pf[base + P.down], aiuto: pf[base + P.help], rialzo: pf[base + P.fix], visti: hitsSeen, confermati: hitsTrue, inRitardo: late, perso: lostAt > 0 || (net !== null && lastTick === 0), ritardoTick: delay,
      correzioni: corrections, peggiore: worstCorrection, puntatore: rawMouse, controller: padManager.connected ? padManager.name : null, inputMode, compagni: [...sim.anim.pshow].filter(Boolean).length, risoluzione: scale,
      frame: { n: frames, p50: overall(allFrames, 0.5), p95: overall(allFrames, 0.95), p99: overall(allFrames, 0.99), max: longest, js50: overall(allJs, 0.5), js95: overall(allJs, 0.95), js99: overall(allJs, 0.99) },
      lenti: Array.from({ length: Math.min(slowN, 32) }, (_, k) => [...slow.subarray(k * 3, k * 3 + 3)]),
      disegno: maxCalls, triangoli: maxTris, stanze: view.roomsDrawn,
      silN: sim.anim.silN[0], sil: Array.from({ length: sim.anim.silN[0]! }, (_, i) => [...sim.anim.sil.subarray(i * 4, i * 4 + 4), sim.anim.silY[i]!]),
    }),
    mira: () => { auto = { buttons: 0, spin: 0, mira: true }; },
    /** Come se cadesse la rete: chiude e lascia fare alla riconnessione. */
    stacca: () => net?.abandon(),
    guida: (b: number, spin = 0) => { auto = b < 0 ? null : { buttons: b, spin }; },
    guarda: (y: number, p = 0) => { yaw = y; pitch = p; },
    vai: (x: number, z: number, floor = 0) => { pf[base + P.x] = prevX = x; pf[base + P.z] = prevZ = z; pu[base + P.floor] = floor; pu[base + P.air] = 0; pf[base + P.vy] = 0; pf[base + P.y] = prevY = sim.x.ground(x, z, floor); },
    stanza: (id: string) => { const r = sim.map.rooms.find((k) => k.id === id)!; return [(r.x1 + r.x2) / 2, (r.z1 + r.z2) / 2, r.floor]; },
    azzera: () => { maxCalls = maxTris = 0; allFrames.fill(0); allJs.fill(0); longest = slowN = hitsSeen = hitsTrue = late = frames = corrections = worstCorrection = got = missed = maxLive = maxCalls = maxTris = bytes = 0; },
    impronta: async (n: number) => replayHash(await Sim.load(wasm!, config), n),
  },
});
