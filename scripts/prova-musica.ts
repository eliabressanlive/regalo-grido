// La musica in tutte le modalità, dall'IP locale come la sente un collega. Serve Internet: il brano arriva da YouTube.
import assert from 'node:assert/strict';
import { startServer } from '../packages/server/server.ts';
import { BRANO, videoId } from '../packages/client/musica.ts';
import { CHROME, LAN_IP, Page, sleep } from './browser.ts';

for (const [text, id] of [
  ['https://youtu.be/WlZhZKaXvN0?si=Ro9GoVx4vBrGNbBA', BRANO], ['https://www.youtube.com/watch?v=WlZhZKaXvN0&t=3s', BRANO], ['music.youtube.com/watch?v=WlZhZKaXvN0', BRANO],
  ['https://www.youtube.com/shorts/WlZhZKaXvN0', BRANO], [' WlZhZKaXvN0 ', BRANO],
  ['', null], ['una canzone', null], ['https://example.com/watch?v=WlZhZKaXvN0', null], ['https://youtube.com.example.com/watch?v=WlZhZKaXvN0', null], ['https://youtu.be/"><script>', null],
] as const) assert.equal(videoId(text), id, text);

const PORT = 18_130, OTHER = 'jNQXAC9IVRw'; // il primo video di YouTube, 19 secondi
assert.ok(CHROME && LAN_IP, 'servono Chrome e un IP locale');
const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const page = new Page(), arena = new Page(), alone = new Page();
page.musica = arena.musica = alone.musica = true;
/** Rete aziendale chiusa: YouTube non si raggiunge, il riquadro sparisce e si gioca lo stesso. */
const offline = async () => {
  await alone.open(CHROME!, 1280, 720, ['--host-resolver-rules=MAP *.youtube-nocookie.com ~NOTFOUND']);
  await alone.enter(`http://${LAN_IP}:${PORT}/?nome=Isolato`, { crea: true });
  assert.ok(await alone.js('!!document.querySelector("#musica-riquadro")'), 'prima ci prova');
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
/** Entra in una stanza nuova di quella modalità: la musica deve partire da sola, in vista. */
const mode = async (p: Page, modo: 'brinati' | 'deathmatch' | 'team_deathmatch') => {
  await p.enter(`http://${LAN_IP}:${PORT}/?nome=Musica`, { crea: true, modo });
  await until(modo, plays(BRANO, 32), p); // 80% generale × 40% musica
  const box = await p.js('(() => { const r = document.querySelector("#musica-riquadro").getBoundingClientRect(); return [r.width, r.height, r.left >= 0 && r.bottom <= innerHeight]; })()');
  assert.deepEqual(box, [200, 200, true], 'YouTube vuole il riquadro in vista e di almeno 200×200');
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
  await put('musica', '0.75', 'input');
  await until('volume musica', plays(BRANO, 60));
  await put('volume', '0.4', 'input');
  await until('volume generale', plays(BRANO, 30));
  console.log('  OK  volume della musica e volume generale');
  await put('musica-brano', 'non è un link', 'change');
  assert.match(await page.js('document.querySelector("#musica-nota").textContent'), /non è il link/);
  assert.equal(await page.js('prova.musica().id'), BRANO, 'un link sbagliato non cambia il brano');
  await put('musica-brano', `https://youtu.be/${OTHER}`, 'change');
  await until('altro brano', plays(OTHER, 30));
  console.log('  OK  altro brano:', await page.js('document.querySelector("#musica-nota").textContent'));
  await put('musica-attiva', false, 'change');
  assert.equal(await page.js('document.querySelector("#musica-riquadro")'), null, 'da spenta il riquadro sparisce');
  await page.enter(`http://${LAN_IP}:${PORT}/?nome=Musica`, { crea: true });
  assert.equal(await page.js('prova.musica().id'), '', 'spenta resta spenta anche ricaricando');
  await put('musica-attiva', true, 'change');
  await until('riaccesa con il brano scelto', plays(OTHER, 30));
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
