// La musica in tutte le modalità, dall'IP locale come la sente un collega. Serve Internet: il brano arriva da YouTube.
import assert from 'node:assert/strict';
import { startServer } from '../packages/server/server.ts';
import { BRANO } from '../packages/client/musica.ts';
import { CHROME, LAN_IP, Page, sleep } from './browser.ts';

const PORT = 18_130;
assert.ok(CHROME && LAN_IP, 'servono Chrome e un IP locale');
// Apre fino a cinque stanze dallo stesso PC: oltre il limite di chi gioca.
const server = await startServer({ port: PORT, udpPort: PORT + 1, perIndirizzo: 12 });
const page = new Page(), arena = new Page(), alone = new Page();
page.musica = arena.musica = alone.musica = true;
/** Rete aziendale chiusa: YouTube non si raggiunge, il riquadro sparisce e si gioca lo stesso. */
const offline = async () => {
  await alone.open(CHROME!, 1280, 720, ['--host-resolver-rules=MAP *.youtube-nocookie.com ~NOTFOUND']);
  await alone.enter(`http://${LAN_IP}:${PORT}/?nome=Isolato`, { crea: true });
  assert.ok(await alone.js('!!document.querySelector("#pausa #musica-riquadro")'), 'prima ci prova dentro al menu di pausa');
  await sleep(11_000);
  const s = await alone.js('({ riquadro: !!document.querySelector("#musica-riquadro"), nota: document.querySelector("#musica-nota").textContent, perso: prova.stato().perso })');
  assert.deepEqual(s, { riquadro: false, nota: 'YouTube non risponde: niente musica. Il gioco continua.', perso: false });
  assert.deepEqual(alone.errors, []);
  console.log('  OK  senza Internet:', s.nota);
};
const until = async (what: string, test: string, p = page) => {
  for (let i = 0; i < 75; i++) { if (await p.js(test)) return; await sleep(200); }
  throw new Error(`${what}: ${JSON.stringify(await p.js('({ ...prova.musica(), nota: document.querySelector("#musica-nota").textContent })'))}`);
};
const put = (id: string, value: string | boolean, event: string) => page.js(`(() => { const e = document.querySelector('#${id}'); e.${typeof value === 'boolean' ? 'checked' : 'value'} = ${JSON.stringify(value)}; e.dispatchEvent(new Event('${event}')); })()`);
const plays = (id: string, volume: number) => `(({ id, suona, muta, volume, secondi }) => id === '${id}' && suona && !muta && volume === ${volume} && secondi > 0.5)(prova.musica())`;
/** Entra in una stanza nuova di quella modalità: la musica deve partire da sola, visibile solo nel menu di pausa. */
const mode = async (p: Page, modo: 'brinati' | 'deathmatch' | 'team_deathmatch') => {
  await p.enter(`http://${LAN_IP}:${PORT}/?nome=Musica`, { crea: true, modo });
  await until(modo, plays(BRANO, 40), p); // 40% musica, indipendente dagli effetti
  const box = await p.js(`(() => {
    const f = document.querySelector("#musica-riquadro");
    const pausa = document.querySelector("#pausa");
    const r = f.getBoundingClientRect();
    return {
      inPausa: pausa.contains(f),
      visibile: getComputedStyle(f).visibility === 'visible',
      larghezza: Math.round(r.width),
      altezza: Math.round(r.height),
      nienteBranoInput: !document.querySelector("#musica-brano"),
    };
  })()`);
  assert.equal(box.inPausa, true, 'il riquadro deve stare dentro il menu di pausa');
  assert.equal(box.visibile, true, 'in pausa il riquadro deve essere visibile');
  assert.ok(box.larghezza >= 200 && box.altezza >= 200, `riquadro almeno 200×200 (trovato ${box.larghezza}×${box.altezza})`);
  assert.equal(box.nienteBranoInput, true, 'non deve esserci il campo link brano');
  console.log(`  OK  ${modo}:`, await p.js('document.querySelector("#musica-nota").textContent'));
  if (process.argv[2]) await p.shot(`${process.argv[2]}/musica-${modo}.jpg`);
};
const arenas = async () => {
  await arena.open(CHROME!);
  await mode(arena, 'deathmatch');
  await mode(arena, 'team_deathmatch');
  assert.deepEqual(arena.errors, []);
};
const settings = async () => {
  await page.open(CHROME!);
  await mode(page, 'brinati');
  // Chiudendo la pausa il riquadro sparisce dalla vista ma la musica continua in sottofondo.
  const t0 = await page.js('prova.musica().secondi');
  await page.js('document.querySelector("#pausa").hidden = true');
  const hiddenState = await page.js('getComputedStyle(document.querySelector("#musica-riquadro")).visibility');
  assert.equal(hiddenState, 'hidden', 'in partita il riquadro non deve essere visibile');
  await until('continua in sottofondo a pausa chiusa', `(({ suona, muta, secondi }) => suona && !muta && secondi > ${Number(t0) + 0.6})(prova.musica())`);
  console.log('  OK  nascosta in partita, continua in sottofondo');
  await page.js('document.querySelector("#pausa").hidden = false');

  // Volume musica indipendente dal volume degli effetti di gioco.
  await put('musica', '0.75', 'input');
  await until('volume musica', plays(BRANO, 75));
  await put('volume', '0.2', 'input');
  await sleep(600);
  await until('volume musica indipendente dagli effetti', plays(BRANO, 75));
  console.log('  OK  volume musica indipendente dal volume effetti');

  // Spegnimento, persistenza al ricaricamento, riaccensione e stop al ritorno al menu.
  await put('musica-attiva', false, 'change');
  assert.equal(await page.js('document.querySelector("#musica-riquadro")'), null, 'da spenta il riquadro sparisce');
  await page.enter(`http://${LAN_IP}:${PORT}/?nome=Musica`, { crea: true });
  assert.equal(await page.js('prova.musica().id'), '', 'spenta resta spenta anche ricaricando');
  await put('musica-attiva', true, 'change');
  await until('riaccesa', plays(BRANO, 75));
  await page.js('document.querySelector("#pausa-menu").click()');
  assert.equal(await page.js('document.querySelector("#musica-riquadro")'), null, 'nel menu la musica si ferma');
  console.log('  OK  spenta, ricaricata, riaccesa, uscita dalla partita');
  assert.deepEqual(page.errors, []);
};
// Due browser per volta: tre che partono insieme non rispondono in tempo.
const failed = (await Promise.allSettled([settings(), offline().finally(() => alone.close()).then(arenas)])).filter((r) => r.status === 'rejected');
for (const r of failed) console.error('MUSICA:', (r.reason as Error).message);
await Promise.all([page.close(), arena.close()]);
server.close();
console.log(failed.length ? 'FALLITA' : 'musica a posto');
process.exit(failed.length ? 1 : 0);
