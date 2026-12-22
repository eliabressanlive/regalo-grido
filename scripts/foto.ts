// Fotografa il gioco in Chrome nascosto: serve a controllare l'aspetto delle stanze e del branco.
// Uso: node scripts/foto.ts <cartella di destinazione> [visita|partita]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../packages/server/server.ts';

const out = process.argv[2] ?? 'dist/foto';
const mode = process.argv[3] ?? 'tutto';
const PORT = mode === 'visita' ? 18_060 : 18_070;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

const server = await startServer({ port: PORT, udpPort: PORT + 1, bot: 3, prova: { ondata: 9 } });
const dir = mkdtempSync(join(tmpdir(), 'buio-natale-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--headless=new', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
let ws!: WebSocket, next = 1;
const wait = new Map<number, (v: any) => void>();
for (let i = 0; i < 30; i++) {
  await sleep(300);
  try {
    const port = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as any[]).find((t) => t.type === 'page');
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
    break;
  } catch { /* non ancora pronto */ }
}
const errors: string[] = [];
ws.onmessage = (e) => {
  const m = JSON.parse(String(e.data));
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a: any) => a.value ?? a.description).join(' ').slice(0, 1500));
  wait.get(m.id)?.(m.result ?? m.error);
};
const cmd = (method: string, params: object = {}) => new Promise<any>((r) => { wait.set(next, r); ws.send(JSON.stringify({ id: next++, method, params })); });
const js = async (expression: string) => (await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
const shot = async (name: string) => writeFileSync(join(out, `${name}.jpg`), Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64'));
const open = async (query: string) => {
  await cmd('Page.navigate', { url: `http://127.0.0.1:${PORT}/?${query}` });
  for (let i = 0; i < 50 && (await js('typeof prova')) !== 'object'; i++) await sleep(100);
};
await cmd('Page.enable');
await cmd('Runtime.enable');

try {
  if (mode !== 'partita') {
    await open('visita');
    await sleep(400);
    await shot('0-ingresso');
    await js('document.querySelector("#entra").click(); document.querySelector("#pausa").hidden = true');
    for (const [name, room, yaw, dx, dz, pitch] of [
      ['1-atrio', 'T12', Math.PI, 0.2, -5.4, 0.12], ['2-legale', 'T4', 0, 1.5, 3.4, 0], ['3-commerciale-fe', 'T11', 2.4, 2.4, -4.3, 0], ['4-corridoio-est', 'T13', -Math.PI / 2, -6.4, 0, 0],
      ['5-supply', 'T7', 0.6, 2.4, 3.6, 0], ['6-riunioni', 'T18', -0.7, -2.6, 2.8, 0],
    ] as const) {
      await js(`{ const [x, z] = prova.stanza('${room}'); prova.vai(x + ${dx}, z + ${dz}); prova.guarda(${yaw}, ${pitch}); }`);
      await sleep(250);
      await shot(name);
    }
  }
  if (mode !== 'visita') {
    await open('nome=Foto&ruolo=installazione&trasporto=ws');
    await js('document.querySelector("#entra").click()');
    await sleep(600);
    await js('document.querySelector("#pausa").hidden = true; prova.guarda(Math.PI)');
    await js('prova.guida(2)'); // un passo indietro, per vedere tutta la parete
    await sleep(500);
    await js('prova.guida(0)');
    for (let k = 1; k <= 7; k++) { await sleep(900); await shot(`7-sagome-${k}`); }
    await js('prova.guarda(0.35, -0.02)');
    await sleep(1500);
    await shot('7-partita');
    await js('prova.guida(32)');
    await sleep(60);
    await shot('8-sparo');
    await js('prova.guida(64)');
    await sleep(500);
    await shot('9-mira');
    console.log(await js('prova.stato()'));
  }
} finally {
  console.log(errors.length ? `ERRORI:\n${[...new Set(errors)].slice(0, 8).join('\n')}` : 'nessun errore in console');
  ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
  await sleep(700);
  chrome.kill();
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); } catch { /* lo pulisce Windows */ }
  server.close();
  process.exit(0);
}
