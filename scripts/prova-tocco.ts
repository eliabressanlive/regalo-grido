// Comandi a dita e schermo da telefono. Chrome si finge un iPhone: più dita insieme, ma niente blocco del mouse, schermo intero
// e rotazione bloccata. Tre telefoni alla volta: i comandi si controllano sul server, gli ingombri sullo schermo.
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import type { GameMode } from '../packages/proto/proto.ts';
import { LIFE, M, P, PANELS, PHASE, PLAYER_WORDS, S, type Sim } from '../packages/sim/sim.ts';
import { loadConfig } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, Page, sleep } from './browser.ts';

assert.ok(CHROME, 'serve Chrome');
const PORT = 18_220, URL = `http://127.0.0.1:${PORT}/`;
/** iPhone SE con le barre di Safari, iPhone 14 a schermo pieno, il più grande dei telefoni, un tablet. */
const SIZES = [[667, 331], [844, 390], [932, 430], [1180, 820]] as const;
const VOICE = { brinati: '#voce-brinati', deathmatch: '#voce-deathmatch', team_deathmatch: '#voce-tdm', gun_game: '#voce-armi' };
const ok = (msg: string) => console.log(`  OK  ${msg}`);

async function until(what: string, test: () => unknown, ms = 4000): Promise<void> {
  for (const end = Date.now() + ms; !(await test());) {
    if (Date.now() > end) throw new Error(`non è successo entro ${ms} ms: ${what}`);
    await sleep(15);
  }
}

class Phone extends Page {
  readonly #fingers = new Map<number, { x: number; y: number }>();
  sim!: Sim;
  me = 0;

  async start(w: number, h: number, safari = true): Promise<this> {
    await this.open(CHROME!, w, h);
    await this.turn(w, h);
    await this.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await this.cmd('Page.addScriptToEvaluateOnNewDocument', {
      source: safari
        ? 'delete Element.prototype.requestPointerLock; delete Document.prototype.exitPointerLock; delete Document.prototype.pointerLockElement; delete Element.prototype.requestFullscreen; delete ScreenOrientation.prototype.lock;'
        // Chrome nascosto rifiuta schermo intero e rotazione: si fa finta che li conceda, come un telefono Android.
        : `{
            const full = (e) => { Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: e }); document.dispatchEvent(new Event('fullscreenchange')); };
            Element.prototype.requestFullscreen = async function () { if (!navigator.userActivation.isActive) throw new TypeError('serve un tocco'); full(this); };
            Document.prototype.exitFullscreen = async () => full(null);
            ScreenOrientation.prototype.lock = async (to) => { if (!document.fullscreenElement) throw new Error('serve lo schermo intero'); window.girato = to; };
          }`,
    });
    return this;
  }
  turn(w: number, h: number): Promise<unknown> {
    return this.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true, screenOrientation: w > h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
  }

  /** Posa un dito o lo trascina. Per il browser gli altri restano dove sono. */
  async touch(id: number, x: number, y: number): Promise<void> {
    const type = this.#fingers.has(id) ? 'touchMove' : 'touchStart';
    this.#fingers.set(id, { x, y });
    await this.cmd('Input.dispatchTouchEvent', { type, touchPoints: [...this.#fingers].map(([k, p]) => ({ id: k, ...p })) });
  }
  async lift(id: number): Promise<void> {
    const at = this.#fingers.get(id)!;
    this.#fingers.delete(id);
    await this.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id, ...at }] });
  }
  /** Centro e larghezza. */
  box(sel: string): Promise<{ x: number; y: number; w: number }> {
    return this.js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; })()`);
  }
  /** Il centro di un elemento, che deve stare tutto nello schermo e non avere niente davanti: qui non si scorre mai. */
  async at(sel: string): Promise<{ x: number; y: number; w: number }> {
    const r = await this.js(`(() => {
      const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      return { x, y, w: r.width, dentro: r.width > 0 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, davanti: hit && !e.contains(hit) ? hit.id || hit.className || hit.tagName : '' };
    })()`);
    assert.ok(r.dentro && !r.davanti, `${sel} non si può toccare: ${JSON.stringify(r)}`);
    return r;
  }
  async tap(sel: string, ms = 50): Promise<void> {
    const { x, y } = await this.at(sel);
    await this.touch(9, x, y);
    await sleep(ms);
    await this.lift(9);
  }
  /** Se si vede: anche un antenato nascosto conta. */
  shown(sel: string): Promise<boolean> { return this.js(`document.querySelector(${JSON.stringify(sel)}).checkVisibility({ visibilityProperty: true })`); }

  /** Dal menu alla sala d'attesa, solo con le dita. */
  async create(modo: GameMode): Promise<string> {
    await this.tap(VOICE[modo]);
    await until('si apre il pannello delle stanze', () => this.shown('#apri-crea-stanza'));
    await this.tap('#apri-crea-stanza');
    await this.tap('#conferma-crea-stanza');
    await until('sala d\'attesa', () => this.shown('#avvia-partita'));
    return this.js('prova.stato().stanza');
  }
  async play(stanza: string): Promise<void> {
    await this.tap('#avvia-partita');
    await until('comincia la partita', async () => (await this.js('prova.stato().id')) >= 0 && this.shown('#gioco'));
    this.sim = server.simOf(stanza)!;
    this.me = await this.js('prova.stato().id');
  }

  /** Stato del giocatore sul server. */
  f(k: keyof typeof P, who = this.me): number { return this.sim.players[who * PLAYER_WORDS + P[k]]!; }
  u(k: keyof typeof P, who = this.me): number { return this.sim.playersU[who * PLAYER_WORDS + P[k]]!; }
  setF(k: keyof typeof P, v: number, who = this.me): void { this.sim.players[who * PLAYER_WORDS + P[k]] = v; }
  setU(k: keyof typeof P, v: number, who = this.me): void { this.sim.playersU[who * PLAYER_WORDS + P[k]] = v; }
  put(x: number, z: number, floor = 0, who = this.me): void {
    this.setF('x', x, who); this.setF('z', z, who); this.setU('floor', floor, who); this.setF('y', this.sim.x.ground(x, z, floor), who);
    for (const k of ['vx', 'vz', 'vy', 'slideCd', 'slideT', 'crouch'] as const) this.setF(k, 0, who);
    this.setF('stamina', 1, who);
  }
  /** Davanti a qualcosa di appoggiato al muro, guardandolo. */
  async face(q: { x: number; z: number; nx: number; nz: number; floor?: number }, far: number): Promise<void> {
    this.put(q.x + q.nx * far, q.z + q.nz * far, q.floor ?? 0);
    await this.js(`prova.guarda(${Math.atan2(q.nx, q.nz)}, 0)`);
  }

  /** Indicatori e pulsanti non si coprono e non escono dallo schermo, a nessuna misura. */
  async layout(when: string, sizes: readonly (readonly [number, number])[] = SIZES): Promise<void> {
    for (const [w, h] of sizes) {
      await this.turn(w, h);
      await sleep(260);
      const bad = await this.js(`(() => {
        const all = ['#radar', '#ondata', '#stanza', '#batteria', '#arma', '#azione', '#terra', '#dm-respawn', '#bonus', '#dm-timer', '#tdm-barra', '#dm-classifica', '#dm-feed', '#leva', ...[...document.querySelectorAll('#tocco [data-btn]')].map((e) => '#' + e.id)]
          .flatMap((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return e.checkVisibility() && r.width > 1 && r.height > 1 ? [{ s, e, l: r.left, t: r.top, r: r.right, b: r.bottom, tondo: s === '#leva' || s.startsWith('#t-') }] : []; });
        const out = all.filter((a) => a.l < -1 || a.t < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1).map((a) => a.s + ' esce dallo schermo');
        for (const s of ['#dm-classifica', '#arma', '#azione']) { const a = all.find((k) => k.s === s); if (a && a.e.scrollWidth > a.e.clientWidth + 1) out.push(s + ' trabocca'); }
        all.forEach((a, i) => { for (const b of all.slice(i + 1)) {
          if (Math.min(a.r, b.r) - Math.max(a.l, b.l) <= 1 || Math.min(a.b, b.b) - Math.max(a.t, b.t) <= 1) continue;
          if (a.tondo && b.tondo && Math.hypot(a.l + a.r - b.l - b.r, a.t + a.b - b.t - b.b) >= a.r - a.l + b.r - b.l - 2) continue; // cerchi vicini: si sfiorano solo gli angoli dei riquadri
          out.push(a.s + ' sopra ' + b.s);
        } });
        return out;
      })()`);
      assert.deepEqual(bad, [], `${when} a ${w}×${h}`);
    }
    await this.turn(...(sizes[0] as [number, number]));
    await sleep(150);
  }
}

const server = await startServer({ port: PORT, udpPort: PORT + 1, perIndirizzo: 9 }); // tutti i telefoni sono questo PC
const phones: Phone[] = [], friends: WebSocket[] = [];
const open = async (w: number, h: number, safari = true) => {
  const p = new Phone();
  phones.push(p);
  return p.start(w, h, safari);
};
/** Colleghi veri per il server, senza schermo: riempiono classifica ed elenchi. */
const friend = (stanza: string, nome: string, squadra: 0 | 1) => new Promise<number>((done, ko) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  friends.push(ws);
  ws.on('open', () => ws.send(JSON.stringify({ t: 'ciao', nome, ruolo: 'it', skin: 'sandro', rtc: false, stanza, squadra })));
  ws.on('message', (d, bin) => { if (!bin) { const m = JSON.parse(d.toString()); if (m.t === 'benvenuto') done(m.id); } });
  setTimeout(() => ko(new Error(`${nome} non entra`)), 6000).unref();
});
const NAMES = ['Bartolomeo Rossi', 'Mariangela Verdi', 'Anna', 'Massimiliano B', 'Luca', 'Federica', 'Gianmarco', 'Ettore', 'Zoe'];
const crowd = (stanza: string, n: number) => Promise.all(NAMES.slice(0, n).map((nome, i) => friend(stanza, nome, ((i + 1) % 2) as 0 | 1)));

/** Tutti contro tutti: ogni comando, dal telefono dritto alla partita successiva. */
async function comandi(): Promise<void> {
  const p = await open(390, 844);
  await p.load(`${URL}?trasporto=ws&nome=Dita`);
  await p.tap(VOICE.deathmatch);
  await until('il pannello copre il menu', () => p.shown('#chiudi-pannello'));
  await p.tap('#chiudi-pannello');
  await until('si torna alle modalità', async () => !(await p.shown('#pannello-brinati')));
  const stanza = await p.create('deathmatch'), others = await crowd(stanza, 9);
  await p.turn(390, 664); // con le barre di Safari
  await sleep(200);
  await p.play(stanza);
  assert.ok(await p.shown('#ruota'), 'col telefono dritto si chiede di girarlo');
  await p.turn(844, 390);
  await until('girato, si gioca', async () => !(await p.shown('#ruota')) && (await p.shown('#tocco')) && !(await p.shown('#pausa')));
  assert.equal(await p.js('prova.stato().inputMode'), 'tocco');
  assert.equal(await p.js('document.querySelector("#fov").value'), '60', 'campo visivo da telefono');
  ok('dal menu alla partita con le sole dita, a telefono dritto e girato, senza blocco del mouse');

  const { sim } = p, lever = await p.box('#leva'), fire = await p.at('#t-spara'), r = lever.w / 2;
  for (const i of others) { sim.players[i * PLAYER_WORDS + P.hp] = 1e6; p.put(29, 40, 0, i); }
  p.setF('safe', 0); p.setF('hp', 1e6);
  const home = async () => { p.put(29, 19.2); await p.js('prova.vai(29, 19.2); prova.guarda(0, 0)'); await sleep(220); };

  await home();
  p.setU('weapon', 4); p.setU('mag', 32); // Sonaglio, automatica
  await p.touch(1, lever.x, lever.y);
  await p.touch(1, lever.x, lever.y - r * 0.75);
  await until('cammina in avanti', () => p.f('vz') < -1.5);
  assert.equal(p.u('running'), 0, 'dentro il cerchio non scatta');
  await p.touch(2, fire.x, fire.y);
  await until('spara camminando', () => p.u('mag') < 32 && p.f('vz') < -1);
  await p.touch(2, fire.x + 10, fire.y);
  await p.touch(2, fire.x + 50, fire.y);
  await until('gira sparando e camminando', () => Math.abs(p.u('yaw') / 65536) > 0.02 && Math.abs(p.u('yaw') / 65536) < 0.98);
  await p.lift(2);
  const mag = p.u('mag');
  await sleep(200);
  assert.ok(p.u('mag') >= mag - 1 && p.f('vz') < -1, 'alzato un dito smette di sparare, l\'altro cammina ancora');
  await p.lift(1);
  await until('alzata la leva si ferma', () => Math.hypot(p.f('vx'), p.f('vz')) < 0.05);
  const far = await p.js('prova.stato()');
  assert.ok(Math.hypot(far.x - p.f('x'), far.z - p.f('z')) < 0.05, 'telefono e server sono nello stesso punto');
  ok('due dita insieme: cammina, gira e spara, uguale sul server');

  await home();
  await p.touch(1, lever.x, lever.y);
  await p.touch(1, lever.x, lever.y - r * 1.25);
  await until('oltre il cerchio scatta', () => p.u('running') === 1);
  p.setF('slideCd', 9); // ancora non si può scivolare: come quando manca lo slancio
  await sleep(120);
  await p.tap('#t-giu');
  await sleep(400);
  assert.ok(p.f('slideT') <= 0 && p.u('running') === 1 && !(await p.js('document.querySelector("#t-giu").classList.contains("attivo")')), 'se non si scivola, Giù non resta acceso e si continua a correre');
  p.put(29, 19.2);
  await until('di corsa', () => -p.f('vz') > loadConfig().gioco.giocatore.scatto! * 0.95);
  await p.tap('#t-giu');
  await until('Giù in scatto scivola', () => p.f('slideT') > 0);
  await until('finita la scivolata si rialza e corre', () => p.f('slideT') <= 0 && p.u('running') === 1 && p.f('crouch') < 0.5);
  await p.lift(1);
  ok('scatto spingendo la leva oltre il cerchio, scivolata, e di nuovo in piedi');

  await home();
  await p.tap('#t-mira');
  await until('Mira resta attiva', () => p.f('aim') > 0.95);
  await p.tap('#t-mira');
  await until('Mira si toglie', () => p.f('aim') < 0.05);
  await p.tap('#t-giu');
  await until('Giù resta attivo', () => p.f('crouch') > 0.95);
  await p.tap('#t-giu');
  await until('Giù si toglie', () => p.f('crouch') < 0.05);
  await p.tap('#t-salta');
  await until('Salta', () => p.u('air') === 1);
  await until('atterra', () => p.u('air') === 0);
  p.setU('mag', 5); p.setU('reserve', 90);
  await p.tap('#t-ricarica');
  await until('Ricarica', () => p.u('mag') === 32);
  p.sim.playersU[p.me * PLAYER_WORDS + P.weapon + 1] = 1;
  await p.tap('#t-arma');
  await until('Arma', () => p.u('slot') === 1);
  await sleep(700);
  await p.tap('#t-torcia');
  await until('Torcia', () => p.f('melee') > 0);
  await until('torcia riposta', () => p.f('melee') <= 0);
  p.setU('grenades', 3);
  const ball = await p.at('#t-granata');
  await p.touch(3, ball.x, ball.y);
  await until('Pallina: la miccia brucia finché si tiene', () => p.f('cook') > 0.2);
  await p.lift(3);
  await until('Pallina: lasciando si lancia', () => p.u('grenades') === 2 && p.f('cook') <= 0);
  ok('Mira e Giù restano attivi, Salta, Ricarica, Arma, Torcia e Pallina');

  await p.face(sim.map.racks[sim.weaponIds.indexOf(3)]!, 0.7);
  p.setU('kwh', 9000);
  await until('compare la scritta', async () => (await p.shown('#azione')) && (await p.js('document.querySelector("#azione-testo").textContent')).startsWith('Tocca'));
  for (const [i, id] of [p.me, ...others].entries()) p.setU('score', 2400 - i * 137, id);
  await p.layout('comprando, in dieci', [[844, 390], ...SIZES]);
  await p.tap('#azione');
  await until('toccata la scritta, compra', () => p.u('kwh') < 9000);
  ok('si compra toccando la scritta; niente si copre, dal telefono più piccolo al tablet');

  // Tre eliminazioni, poi due caricatori lunghi a scatti: i controlli automatici del server non devono scambiare un dito per un trucco.
  const [tx, tz] = sim.map.tree;
  p.put(tx - 2, tz + 4);
  await p.js('prova.guarda(0, 0)');
  p.setU('slot', 0); p.setU('weapon', 4); p.setU('mag', 250);
  await sleep(500);
  for (const i of others.slice(0, 3)) {
    p.put(tx - 2, tz + 1, 0, i);
    p.setF('hp', 1, i); p.setF('safe', 0, i);
    await sleep(120);
    await p.js('prova.guarda(0, 0)');
    await p.tap('#t-spara', 90);
    await until('eliminato', () => p.u('alive', i) !== LIFE.UP);
  }
  await p.layout('dopo tre eliminazioni', [[844, 390], [667, 331]]);
  const target = others[4]!;
  p.put(tx - 2, tz + 1, 0, target);
  p.setF('safe', 0, target);
  p.setU('mag', 250);
  await p.js('prova.guarda(0, 0)');
  await p.touch(2, fire.x, fire.y);
  for (let k = 0; p.u('mag') > 115; k++) {
    for (const x of [0, 35, 80, 80, 35, 0]) await p.touch(2, fire.x + (k % 2 ? x : -x), fire.y);
    await sleep(150);
    if (k > 120) throw new Error(`non spara: ${p.u('mag')} colpi`);
  }
  await p.lift(2);
  await sleep(300);
  assert.ok((await p.js('prova.stato().id')) >= 0 && !(await p.shown('#perso')), 'nessuna espulsione dopo 135 colpi a scatti');
  ok('135 colpi trascinando a scatti e tre eliminazioni: nessuna espulsione');

  await p.tap('#t-pausa');
  await until('pausa', async () => (await p.shown('#pausa')) && !(await p.shown('#tocco')));
  await p.tap('#apri-misure');
  assert.ok(await p.shown('#misure'), 'le misure si aprono senza tastiera');
  await p.tap('#apri-misure');
  await p.tap('#apri-console');
  await p.js(`(() => { const i = document.querySelector('#admin-codice'); i.value = ${JSON.stringify(server.codice)}; i.form.requestSubmit(); })()`);
  await until('la console si apre', () => p.shown('#admin-comandi'));
  await p.tap('#admin-chiudi');
  await until('dalla console si torna a giocare', () => p.shown('#tocco'));
  sim.matchF[M.timer] = 0.3;
  await until('ultima uccisione', () => p.shown('#kc-salta'), 8000);
  await p.tap('#kc-salta');
  await until('classifica finale', () => p.shown('#rigioca'));
  await p.tap('#rigioca');
  await until('altra partita, subito con le dita', async () => (await p.shown('#tocco')) && sim.matchF[M.timer]! > 290, 8000);
  await p.tap('#t-pausa');
  await p.tap('#pausa-menu');
  await until('di nuovo nel menu', () => p.shown('#menu-principale'));
  assert.deepEqual(await p.js('[visualViewport.scale, scrollX, scrollY]'), [1, 0, 0], 'la pagina non si è ingrandita né spostata');
  ok('pausa, misure, replay finale, altra partita e ritorno al menu');
}

/** Brinati sul telefono più piccolo: tener premuta la scritta. */
async function brinati(): Promise<void> {
  const p = await open(...SIZES[0]);
  await p.load(`${URL}?trasporto=ws`);
  for (const sel of [...Object.values(VOICE), '#menu-visita a']) await p.at(sel);
  ok('menu a 667×331: quattro modalità e visita senza scorrere');
  const stanza = await p.create('brinati');
  const [mate] = await crowd(stanza, 5);
  await p.play(stanza);
  const { sim } = p;
  sim.match[M.phase] = PHASE.PAUSE;
  sim.matchF[M.timer] = 1e6;
  sim.x.open_everything();

  const i = sim.map.openings.findIndex((o) => !o.sky && Math.abs(o.half) > 0.6), o = sim.map.openings[i]!;
  sim.panels[i] = 1;
  await p.face(o, 0.9);
  await until('scritta per riparare', async () => (await p.js('document.querySelector("#azione-testo").textContent')) === 'Tieni premuto qui per riparare');
  const hold = await p.at('#azione');
  await p.touch(1, hold.x, hold.y);
  await until('tenendo la scritta ripara', () => sim.panels[i]! >= 3, 8000);
  await p.lift(1);
  const now = sim.panels[i]!;
  await sleep(400);
  assert.ok(now < PANELS && sim.panels[i] === now, 'alzato il dito smette');

  await p.layout('riparando');
  p.put(p.f('x') + 0.6, p.f('z'), p.u('floor'), mate);
  const fall = (who: number) => { p.setU('alive', LIFE.DOWN, who); p.setF('down', 25, who); p.setF('hp', 0, who); };
  fall(mate!);
  await until('scritta per rialzare', async () => (await p.js('document.querySelector("#azione-testo").textContent')).startsWith('Tieni premuto qui per rialzare Bartolomeo'));
  await p.layout('accanto a un collega a terra');
  const help = await p.at('#azione');
  await p.touch(1, help.x, help.y);
  await until('rialzato', () => p.u('alive', mate) === LIFE.UP, 9000);
  await p.lift(1);
  ok('tenendo premuta la scritta si ripara e si rialza un collega');

  p.setU('badges', 0b10101); p.setU('kwh', 12_340); p.setU('grenades', 4);
  sim.siteF[S.instaT] = 25;
  fall(p.me);
  await until('a terra', () => p.shown('#terra'));
  await p.layout('a terra, con badge e bonus');
  sim.x.jump_to_wave(3); // tra due ondate non si può perdere
  for (const who of [p.me, ...Array.from({ length: 6 }, (_, k) => k)]) { fall(who); p.setF('down', 0.1, who); }
  await until('fine partita', () => p.shown('#rigioca'), 8000);
  await p.at('#rigioca');
  await p.at('#fine-menu');
  ok('a terra e a fine partita niente si copre, e per rigiocare non si scorre');
}

/** Squadre piene, gioco delle armi e visita; poi Android, che lo schermo intero ce l'ha. */
async function altre(): Promise<void> {
  const p = await open(...SIZES[0], false);
  await p.cmd('Page.navigate', { url: `${URL}?trasporto=ws` });
  await until('mentre scarica i pulsanti sono spenti e il menu dice perché', () => p.js('/^(Scarico|Preparo)/.test(document.querySelector("#carica").textContent) && document.querySelector("#voce-brinati").disabled').catch(() => false));
  await until('il gioco è pronto', () => p.js('typeof prova === "object"').catch(() => false), 8000);
  assert.ok(await p.shown('#menu-visita') && !(await p.shown('#carica')), 'pronto: al posto della scritta torna la visita');
  const [mb, said] = await p.js('[performance.getEntriesByType("resource").reduce((n, e) => n + e.encodedBodySize, 0) / 1e6, Number(document.querySelector("#carica").dataset.mb)]');
  assert.ok(Math.abs(mb - said) < 1.5, `si scaricano ${mb.toFixed(1)} MB e il menu dice ${said}: aggiorna data-mb in index.html e il README`);
  ok('al primo avvio il menu dice che sta scaricando e quanto manca');
  const stanza = await p.create('team_deathmatch');
  await crowd(stanza, 9);
  await sleep(200);
  await p.at('#avvia-partita');
  await p.play(stanza);
  await until('Android: schermo intero e rotazione bloccata', async () => (await p.js('window.girato')) === 'landscape' && (await p.js('document.fullscreenElement !== null')));
  await p.layout('a squadre, in dieci');
  await p.js('document.exitFullscreen()');
  await until('uscire dallo schermo intero mette in pausa', () => p.shown('#pausa'));
  await p.at('#riprendi');
  await p.tap('#pausa-menu');
  await until('menu', () => p.shown('#menu-principale'));
  ok('squadre piene, schermo intero e rotazione bloccata dove il telefono li concede');

  const armi = await p.create('gun_game');
  await p.play(armi);
  assert.ok(!(await p.shown('#t-arma')) && !(await p.shown('#t-granata')) && await p.shown('#t-torcia'), 'gioco delle armi: niente Arma né Pallina');
  await p.layout('gioco delle armi');
  await p.load(`${URL}?visita&trasporto=ws`);
  await p.tap('#entra-visita');
  await until('visita', () => p.shown('#tocco'));
  assert.ok(!(await p.shown('#t-spara')) && await p.shown('#t-salta'), 'in visita si cammina e basta');
  const lever = await p.box('#leva'), from = await p.js('prova.stato()');
  await p.touch(1, lever.x, lever.y);
  await p.touch(1, lever.x, lever.y - lever.w * 0.4);
  await until('in visita cammina', async () => { const s = await p.js('prova.stato()'); return Math.hypot(s.x - from.x, s.z - from.z) > 0.4; });
  await p.lift(1);
  ok('gioco delle armi e visita della sede, con i soli pulsanti che servono');
}

let failed = false;
await Promise.all([comandi, brinati, altre].map(async (part, k) => {
  try { await part(); } catch (err) {
    failed = true;
    console.error(`FALLITO (${part.name})`, err);
    await phones.find((_, i) => i === k)?.shot(`dist/tocco-${part.name}.jpg`).catch(() => {});
  }
}));
for (const p of phones) if (p.errors.length) { failed = true; console.error('errori nella pagina:', [...new Set(p.errors)].slice(0, 5)); }
for (const ws of friends) ws.terminate();
await Promise.all(phones.map((p) => p.close()));
server.close();
ndc.cleanup();
console.log(failed ? '\nFALLITA' : '\nTutto a posto.');
process.exit(failed ? 1 : 0);
