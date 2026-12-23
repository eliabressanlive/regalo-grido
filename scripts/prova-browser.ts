// Chrome ed Edge veri nella stessa partita, dall'IP locale. Il blocco del mouse richiede
// una finestra visibile: vedi prova-puntatore.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ndc from 'node-datachannel';
import { replayHash, Sim } from '../packages/sim/sim.ts';
import { loadConfig } from '../packages/server/config.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

const PORT = 18_090;
assert.ok(CHROME && EDGE, 'servono Chrome ed Edge installati');
assert.ok(LAN_IP, 'nessun IP locale attivo');
const url = (q: string) => `http://${LAN_IP}:${PORT}/?${q}`;
const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const c = new Page(), e = new Page();
let failed = false;
try {
  await Promise.all([c.open(CHROME), e.open(EDGE)]);
  await c.enter(url('nome=Chrome&ruolo=operation'), { crea: true, nomeStanza: 'Test LAN' });
  await e.enter(url('nome=Edge&ruolo=it'));
  await sleep(1500);
  assert.equal((await c.js('prova.ambiente()')).contestoSicuro, false, 'la prova deve girare su un\'origine non sicura');

  const before = await c.js('prova.stato()');
  await c.key('KeyW', 'w', 87, 700);
  const after = await c.js('prova.stato()');
  const walked = Math.hypot(after.x - before.x, after.z - before.z);

  // La barra spaziatrice, premuta davvero: si sale, si torna a terra e il server è d'accordo.
  await c.js('prova.guida(-1); prova.azzera()');
  const hop = await c.js(`(async () => {
    const key = (t) => dispatchEvent(new KeyboardEvent(t, { code: 'Space', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    let top = 0;
    for (let k = 0; k < 60; k++) { await new Promise((r) => setTimeout(r, 16)); top = Math.max(top, prova.stato().y); }
    key('keyup');
    const s = prova.stato();
    return { altezza: +top.toFixed(2), poi: s.y, inAria: s.inAria, correzioni: s.correzioni };
  })()`);
  console.log('salto:', hop);
  assert.ok(hop.altezza > 0.45 && hop.altezza <= 0.56 && hop.poi === 0 && hop.inAria === 0 && hop.correzioni === 0, 'il salto deve partire una volta sola e coincidere col server');

  await Promise.all([c.js('prova.guida(1, 0.02); prova.azzera()'), e.js('prova.guida(9, -0.03); prova.azzera()')]);
  await sleep(7000);
  await c.js('prova.guida(32, 0)'); // un colpo solo: l'arma non è automatica
  await sleep(600);
  const [sc, se] = await Promise.all([c.js('prova.stato()'), e.js('prova.stato()')]);
  const row = (s: any) => ({ trasporto: s.trasporto, 'frame p95': +s.frame.p95.toFixed(1), 'js p95': +s.frame.js95.toFixed(2), rtt: +s.rtt.toFixed(1), persi: s.missed, correzioni: s.correzioni, 'peggiore cm': +(s.peggiore * 100).toFixed(2), compagni: s.compagni, ondata: s.ondata, colpi: s.colpi });
  console.table({ Chrome: row(sc), Edge: row(se) });
  console.log('0,7 s di W:', walked.toFixed(2), 'm');

  const cfg = loadConfig(), N = 20_000;
  const prints = [replayHash(await Sim.load(readFileSync('dist/sim.wasm'), cfg), N), ...await Promise.all([c, e].map((p) => p.js(`prova.impronta(${N})`)))];
  console.log('impronte Node, Chrome, Edge dopo una partita simulata:', prints);

  // Pagina ricaricata: stesso posto dal banner «Rientra» nel menu principale. Poi la scheda duplicata, che ha la stessa chiave: la prima deve fermarsi.
  const was = await e.js('prova.stato()');
  await e.load(url('')); // senza nome nell'indirizzo: deve ricordarselo la scheda
  for (let i = 0; i < 60 && await e.js('document.querySelector("#rientro-box").hidden'); i++) await sleep(50);
  const word = await e.js('document.querySelector("#rientra-stanza").textContent + " " + document.querySelector("#rientro-testo").textContent');
  await e.js('document.querySelector("#rientra-stanza").click()');
  await sleep(1500);
  const again = await e.js('prova.stato()');
  const key = JSON.parse(await e.js('sessionStorage.getItem("regalo-grido-posto")'));
  const twin = new WebSocket(url('').replace('http', 'ws').replace(/\/\?.*/, ''));
  await new Promise((ok) => { twin.onopen = ok; });
  twin.send(JSON.stringify({ t: 'ciao', nome: '', ruolo: 'it', rtc: false, stanza: key.stanza, chiave: key.chiave }));
  await sleep(2500); // più del secondo dopo cui riproverebbe
  const stopped = await e.js('({ perso: prova.stato().perso, testo: document.querySelector("#perso").textContent })');
  const twinOpen = twin.readyState === WebSocket.OPEN;
  if (twinOpen) twin.send(JSON.stringify({ t: 'esci' }));
  twin.close();
  console.log('ricaricata:', { banner: word, posto: [was.id, again.id], perso: again.perso }, 'scheda doppia:', stopped.testo);

  // WebRTC che non si apre mai: dopo 3 s si deve giocare lo stesso.
  await e.cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'RTCPeerConnection.prototype.setRemoteDescription = () => new Promise(() => {});' });
  await e.enter(url('nome=Bloccato&ruolo=support'));
  await sleep(3600);
  await e.js('prova.azzera()');
  await sleep(1500);
  const fb = await e.js('prova.stato()');
  console.log('con WebRTC bloccato:', { trasporto: fb.trasporto, nota: fb.notaRtc, snapshot: fb.got });

  // Torna al menu principale dalla pausa: chi esce lascia la stanza, quando escono tutti la stanza sparisce.
  await c.js('document.querySelector("#pausa-menu").click()');
  await e.js('document.querySelector("#pausa-menu").click()');
  await sleep(500);
  const menuBack = await c.js('({ visibile: !document.querySelector("#menu-principale").hidden, brinatiChiuso: document.querySelector("#pannello-brinati").hidden, deathmatchDisabilitato: document.querySelector("#voce-deathmatch").disabled, giocoNascosto: document.querySelector("#gioco").hidden, id: prova.stato().id })');
  const leftRooms = server.stanze().length;

  for (const s of [sc, se]) {
    assert.equal(s.trasporto, 'WebRTC');
    assert.equal(s.compagni, 1, 'ogni browser deve vedere l\'altro');
    assert.ok(s.peggiore < 0.02, 'correzioni visibili nella predizione');
  }
  assert.equal(sc.colpi, 9, 'tenere premuto spara una volta sola');
  assert.ok(walked > 2 && walked < 3.4, `W per 0,7 s: ${walked} m`);
  assert.ok(word.startsWith('Rientra ') && word.includes('Edge') && word.includes('Test LAN'), `banner rientro: ${word}`);
  assert.ok(again.id === was.id && !again.perso, 'ricaricando si deve ritrovare il posto');
  assert.ok(twinOpen && stopped.perso && /altra scheda/.test(stopped.testo), 'due schede con la stessa chiave non devono contendersi il posto');
  assert.equal(new Set(prints).size, 1, 'Node e browser devono coincidere');
  assert.equal(fb.trasporto, 'WebSocket');
  assert.ok(fb.got > 35, 'dopo il ripiego gli snapshot devono continuare');
  assert.deepEqual(menuBack, { visibile: true, brinatiChiuso: true, deathmatchDisabilitato: true, giocoNascosto: true, id: -1 }, 'uscita al menu principale laterale');
  assert.equal(leftRooms, 0, 'la stanza deve chiudersi quando escono tutti');
  assert.deepEqual([...c.errors, ...e.errors], [], 'errori in console');
  console.log('PROVA NEI BROWSER SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA NEI BROWSER FALLITA:', (err as Error).message);
}
await Promise.all([c.close(), e.close()]);
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
