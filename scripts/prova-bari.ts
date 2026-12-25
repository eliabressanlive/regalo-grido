// Anticheat di base: i trucchi semplici non funzionano o fanno allontanare, e chi gioca onestamente non viene mai toccato.
// Uso: node scripts/prova-bari.ts [regole | rete | browser]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { WebSocket } from 'ws';
import ndc from 'node-datachannel';
import { BTN, M, P, PLAYER_WORDS, Sim, TAU, TICK_HZ } from '../packages/sim/sim.ts';
import { CHEAT, CMD_BYTES, INPUT_HEAD, MSG, PLAYER_BYTES, SnapRing, type GameMode, type ServerJson } from '../packages/proto/proto.ts';
import { loadConfig } from '../packages/server/config.ts';
import { Controllo } from '../packages/server/controllo.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, LAN_IP, Page, sleep } from './browser.ts';

const only = process.argv[2], PORT = 18_190, cfg = loadConfig();
const ok = (s: string) => console.log('OK  ', s);
const run = (part: string) => !only || only === part;

let seed = 1;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(TAU * rnd());
const to16 = (a: number) => Math.round((((a % TAU) + TAU) % TAU) / TAU * 65536) & 0xffff;

/** Una raffica lunga, con il rinculo calcolato frame per frame come nel client. Restituisce dopo quanti colpi è stato allontanato, 0 se mai. */
function burst(k: number, every: number, fps: number, hand: 'ferma' | 'segue' | 'compensa' | 'trema', cheat: boolean, shots: number): number {
  const c = new Controllo(), past: number[] = [], noise = { ferma: 0, segue: 0.004, compensa: 0.001, trema: 0.02 }[hand];
  let pitch = 0, kick = 0, seq = 0, fired = 0, due = 0;
  while (fired < shots) {
    // Il mouse si legge una volta a frame, e un frame può valere più passi o nessuno. Chi compensa reagisce dopo circa 130 ms.
    pitch += gauss() * noise * Math.sqrt(TICK_HZ / fps) - pitch * 0.02;
    if (hand === 'compensa') pitch -= (past.at(-Math.ceil(fps * 0.13)) ?? 0) * 6 / fps;
    for (due += TICK_HZ / fps; due >= 1; due--) {
      const shot = ++seq % every === 0 && fired % 30 < 28; // ogni tanto si ricarica
      if (seq % every === 0) fired++;
      if (c.next(seq, 0, Math.round(Math.min(1.55, pitch + kick) / TAU * 65536), shot ? k : 0, false)) return fired;
      if (shot && !cheat) kick += k;
    }
    kick *= Math.exp(-9 / fps);
    past.push(pitch + kick);
  }
  return 0;
}

/** Colpi a segno dopo uno spostamento della mira. `ms`: quanto dura; 0 è una mira automatica. */
function flicks(ms: number, fps: number, back: boolean, n: number): number {
  const c = new Controllo();
  let seq = 0, yaw = 1;
  for (let i = 0; i < n; i++) {
    const wide = (0.25 + rnd()) * (rnd() < 0.5 ? -1 : 1), from = yaw, start = seq + 40 + Math.floor(rnd() * 20), len = ms / 1000 * TICK_HZ;
    const hitAt = ms ? start + Math.ceil(len) + Math.floor(rnd() * 4) : start;
    for (let k = 0; k < 90; k++) {
      seq++;
      // La mano vista a scatti di un frame, con un piccolo aggiustamento finale.
      const seen = Math.floor(Math.floor(seq * fps / TICK_HZ) * TICK_HZ / fps), u = ms ? Math.max(0, Math.min(1, (seen - start) / len)) : Number(seq >= start);
      const settle = ms ? Math.max(0, Math.min(1, (seen - start - len) / 8)) * wide * 0.06 : 0;
      yaw = back && seq > start ? from : from + wide * u * u * (3 - 2 * u) + settle;
      if (c.next(seq, to16(yaw), 0, seq === hitAt ? 0.02 : 0, seq === hitAt)) return i + 1;
    }
  }
  return 0;
}

if (run('regole')) {
  const styles = ['ferma', 'segue', 'compensa', 'trema'] as const, rates = [20, 30, 60, 144];
  let honest = 0;
  const found: number[] = [];
  for (const w of cfg.armi) for (const fps of rates) for (const hand of styles) for (let r = 0; r < 6; r++) for (const stance of [1, 0.7 * 0.72]) {
    const every = Math.max(1, Math.round(w.cadenza * TICK_HZ));
    assert.equal(burst(w.rinculo * stance, every, fps, hand, false, 1500), 0, `onesto allontanato: ${w.id}, ${fps} fps, mano ${hand}`);
    honest += 1500;
    if (w.rinculo >= 0.01 && hand !== 'trema') found.push(burst(w.rinculo * stance, every, fps, hand, true, 1500));
  }
  const caught = found.filter((n) => n > 0 && n <= 260).length / found.length;
  console.log(`rinculo: ${honest} colpi onesti senza errori; chi lo toglie è riconosciuto nel ${(caught * 100).toFixed(1)}% dei casi entro 260 colpi`);
  assert.ok(caught > 0.95, 'chi toglie il rinculo va riconosciuto');
  for (const fps of rates) for (const ms of [60, 80, 120, 200]) for (let r = 0; r < 100; r++) assert.equal(flicks(ms, fps, false, 60), 0, `onesto allontanato: scatto di ${ms} ms a ${fps} fps`);
  for (const back of [false, true]) { const n = flicks(0, 60, back, 30); assert.ok(n > 0 && n <= 8, `mira che salta${back ? ' e torna' : ''}: ${n}`); }
  ok('rinculo tolto e mira che salta riconosciuti, giocatori onesti mai');
}

/** Client minimo: manda comandi e legge gli snapshot. */
class Guest {
  id = -1; stanza = ''; closed = 0; seq = 0; path = 0;
  ring = new SnapRing(); own = new Uint8Array(PLAYER_BYTES); sim!: Sim; ws!: WebSocket;
  at = { x: 0, z: 0 };
  async open(port: number, wasm: Buffer<ArrayBuffer>, opts: { modo?: GameMode; stanza?: string; squadra?: 0 | 1 }): Promise<this> {
    this.sim = await Sim.load(wasm, cfg);
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`);
    this.ws.on('close', (code) => { this.closed = code; });
    await new Promise<void>((done, ko) => {
      this.ws.on('error', ko);
      this.ws.on('close', () => done());
      this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'ciao', nome: 'Prova', ruolo: 'it', rtc: false, ...(opts.stanza ? {} : { crea: true }), ...opts })));
      this.ws.on('message', (d: Buffer, bin) => {
        if (!bin) { const m = JSON.parse(String(d)) as ServerJson; if (m.t === 'benvenuto') { this.id = m.id; this.stanza = m.stanza; done(); } return; }
        if (d[0] !== MSG.SNAP) return;
        this.ring.read(new DataView(d.buffer, d.byteOffset, d.length), this.own, this.sim);
        const f = new Float32Array(this.own.buffer), x = f[P.x]!, z = f[P.z]!;
        if (this.ring.len > 1) this.path += Math.hypot(x - this.at.x, z - this.at.z);
        this.at = { x, z };
      });
    });
    return this;
  }
  /** Gira in tondo in un metro, lontano dai muri. Otto comandi al massimo per pacchetto, come accetta il server. */
  send(n: number): void {
    while (n > 0) {
      const k = Math.min(8, n), b = Buffer.alloc(INPUT_HEAD + k * CMD_BYTES);
      n -= k;
      b[0] = MSG.INPUT;
      b[5] = k;
      for (let i = 0; i < k; i++) { b.writeUInt16LE(BTN.FWD, INPUT_HEAD + i * CMD_BYTES); b.writeUInt16LE((++this.seq * 1600) & 0xffff, INPUT_HEAD + i * CMD_BYTES + 2); }
      b.writeUInt32LE(this.seq, 1);
      this.ws.send(b);
    }
  }
  /** Come vede l'altro nell'ultimo snapshot. */
  sees(i: number) { const s = (this.ring.len - 1) % SnapRing.SIZE * this.ring.pHas.length / SnapRing.SIZE + i; return { has: this.ring.pHas[s]!, x: this.ring.pX[s]!, z: this.ring.pZ[s]! }; }
}

if (run('rete')) {
  const wasm = readFileSync('dist/sim.wasm');
  delete process.env.PROVE;
  const srv = await startServer({ port: PORT, udpPort: PORT + 1, perIndirizzo: 12 });
  process.env.PROVE = '1';
  const js = Buffer.from(await (await fetch(`http://127.0.0.1:${PORT}/client.js`, { headers: { 'accept-encoding': 'gzip' } })).arrayBuffer());
  const text = (js[0] === 0x1f && js[1] === 0x8b ? gunzipSync(js) : js).toString();
  assert.ok(text.length > 500_000 && !/guida:|impronta:|"ritardo"/.test(text), 'il gioco non deve avere i comandi delle prove');
  ok('la pagina che si gioca non ha i comandi delle prove');

  const map = (await Sim.load(wasm, cfg)).map, room = (id: string) => { const r = map.rooms.find((k) => k.id === id)!; return { x: (r.x1 + r.x2) / 2, z: (r.z1 + r.z2) / 2, floor: r.floor }; };
  const put = (sim: Sim, i: number, to: { x: number; z: number; floor: number }) => {
    const o = i * PLAYER_WORDS;
    sim.players[o + P.x] = to.x; sim.players[o + P.z] = to.z; sim.playersU[o + P.floor] = to.floor; sim.players[o + P.y] = sim.x.ground(to.x, to.z, to.floor);
  };
  // Le due stanze più lontane sullo stesso piano, da cui non ci si vede.
  const low = map.rooms.filter((r) => r.over < 0 && r.floor === 0), far = low.flatMap((a) => low.map((b) => [a, b] as const)).sort(([a, b], [c, d]) => Math.hypot(c.x1 - d.x1, c.z1 - d.z1) - Math.hypot(a.x1 - b.x1, a.z1 - b.z1))[0]!.map((r) => room(r.id)) as [ReturnType<typeof room>, ReturnType<typeof room>];
  for (const [modo, hides] of [['deathmatch', true], ['team_deathmatch', true], ['team_deathmatch', false], ['brinati', false]] as const) {
    const a = await new Guest().open(PORT, wasm, { modo, squadra: 0 }), b = await new Guest().open(PORT, wasm, { stanza: a.stanza, squadra: hides ? 1 : 0 });
    a.ws.send('{"t":"avvia"}');
    await sleep(150);
    const sim = srv.simOf(a.stanza)!;
    sim.match[M.god] = 1;
    put(sim, a.id, far[0]); put(sim, b.id, far[1]);
    sim.playersU[b.id * PLAYER_WORDS + P.score] = 7;
    await sleep(900);
    const there = a.sees(b.id);
    if (hides) assert.deepEqual([there.has, there.x, there.z], [0, -20, -20], `${modo}: la posizione di chi non si vede non deve partire dal server`);
    else assert.ok(there.has === 1 && Math.hypot(there.x - far[1].x, there.z - far[1].z) < 0.1, `${modo}: i compagni si vedono sempre`);
    assert.equal(a.ring.mates.score[b.id], 7, 'il punteggio si vede sempre');
    put(sim, b.id, { ...far[0], x: far[0].x + 1 });
    await sleep(200);
    assert.equal(a.sees(b.id).has, 1, `${modo}: chi arriva vicino si deve vedere subito`);
    a.ws.close(); b.ws.close();
  }
  ok('avversari fuori vista non mandati, compagni e punti sempre');

  // Stacca la rete per due secondi e poi manda tutto insieme.
  const c = await new Guest().open(PORT, wasm, { modo: 'deathmatch' });
  c.ws.send('{"t":"avvia"}');
  await sleep(150);
  const cs = srv.simOf(c.stanza)!, [sx, sz] = map.spawns[0]!;
  cs.match[M.god] = 1;
  put(cs, c.id, { x: sx, z: sz, floor: 0 });
  const steady = async (s: number) => { const t0 = performance.now(), p0 = c.path; for (let n = 0; performance.now() - t0 < s * 1000;) { const due = Math.floor((performance.now() - t0) / 1000 * TICK_HZ); c.send(due - n); n = due; await sleep(8); } return (c.path - p0) / s; };
  await steady(0.7); // la partenza non conta
  const normal = await steady(2);
  await sleep(2000);
  c.send(120);
  const after = await steady(1);
  console.log(`corsa normale ${normal.toFixed(2)} m/s, nel secondo dopo aver staccato la rete ${after.toFixed(2)} m/s, comandi in coda ${srv.stats(c.stanza).giocatori.map((g) => g.coda).join()}`);
  assert.ok(normal > 1 && after < normal * 1.7, 'staccare la rete non deve far correre molto di più');
  await steady(1);
  assert.ok(Math.max(...srv.stats(c.stanza).giocatori.map((g) => g.coda)) <= 4, 'il ritardo non deve restare');
  c.ws.close();
  srv.close();
  ok('staccare la rete e mandare tutto insieme non serve');
}

if (run('browser') && CHROME) {
  // Due Chrome veri nella stessa partita: uno ha tolto il rinculo dalla configurazione che scarica, l'altro no.
  const srv = await startServer({ port: PORT + 4, udpPort: PORT + 5 }), url = `http://${LAN_IP ?? '127.0.0.1'}:${PORT + 4}/`;
  const good = await new Page().open(CHROME, 960, 540), bad = await new Page().open(CHROME, 960, 540);
  try {
    await bad.cmd('Page.addScriptToEvaluateOnNewDocument', { source: "const vera = fetch; window.fetch = async (u, o) => { const r = await vera(u, o); if (!String(u).includes('config.json')) return r; const c = await r.json(); for (const a of c.armi) a.rinculo = 0; return new Response(JSON.stringify(c)); };" });
    await good.enter(`${url}?nome=Onesto&ruolo=it`, { crea: true, modo: 'deathmatch' });
    await bad.enter(`${url}?nome=Baro&ruolo=it`, { modo: 'deathmatch' });
    const stanza = srv.stanze()[0]!.id, sim = srv.simOf(stanza)!, gun = cfg.armi.findIndex((w) => w.id === 'sonaglio') + 1;
    sim.match[M.god] = 1;
    const feed = setInterval(() => { for (const i of [0, 1]) { const o = i * PLAYER_WORDS, s = sim.playersU[o + P.slot]!; sim.playersU[o + P.weapon + s] = gun; if (sim.playersU[o + P.mag + s]! < 12) sim.playersU[o + P.mag + s] = 40; } }, 40);
    // Tutti e due sparano senza fermarsi e muovono la mira.
    for (const p of [good, bad]) await p.js(`(() => { prova.guida(${BTN.FIRE}, 0.002); let y = 0, a = 0; setInterval(() => { a += 0.05; y += 0.02; prova.guarda(y, Math.sin(a) * 0.12); }, 16); })()`);
    const shots = (i: number) => sim.playersU[i * PLAYER_WORDS + P.shots]!, t0 = Date.now(), first = shots(0);
    let atKick = 0;
    while (Date.now() - t0 < 45_000 && (!atKick || shots(0) - first < 400)) { await sleep(100); if (!atKick && srv.stanze()[0]?.giocatori === 1) atKick = Date.now() - t0; }
    clearInterval(feed);
    const told = await bad.js('document.body.innerText');
    console.log(`chi bara allontanato dopo ${(atKick / 1000).toFixed(1)} s; onesto ancora in gioco dopo ${shots(0) - first} colpi`);
    assert.ok(atKick > 0, 'chi toglie il rinculo deve essere allontanato');
    assert.ok(shots(0) - first >= 400 && srv.stanze()[0]?.giocatori === 1 && await good.js('prova.stato().id') === 0, 'chi gioca onestamente resta');
    assert.match(told, /comandi non regolari/i, 'chi è allontanato deve sapere perché');
    // Dallo stesso indirizzo: in questa stanza no, in un'altra sì.
    const host = LAN_IP ?? '127.0.0.1', again = (o: object) => new Promise<number>((done) => { const ws = new WebSocket(`ws://${host}:${PORT + 4}`); ws.on('open', () => ws.send(JSON.stringify({ t: 'ciao', nome: 'Baro', ruolo: 'it', rtc: false, ...o }))); ws.on('close', done); ws.on('message', (d, bin) => { if (!bin && JSON.parse(String(d)).t === 'benvenuto') { done(0); ws.close(); } }); });
    assert.deepEqual([await again({ stanza }), await again({ crea: true, modo: 'deathmatch' })], [CHEAT, 0], 'fuori da quella stanza, non dal gioco');
    assert.deepEqual([...good.errors, ...bad.errors], []);
    ok('rinculo tolto dalla configurazione: allontanato e avvisato, l\'altro continua');
  } finally {
    await Promise.all([good.close(), bad.close()]);
    srv.close();
  }
}
ndc.cleanup();
console.log('PROVA DEI BARI SUPERATA');
process.exit(0);
