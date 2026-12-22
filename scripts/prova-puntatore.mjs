// Blocco del mouse in Chrome ed Edge veri, a gioco acceso. Apre due finestre per qualche secondo.
// Uso: node scripts/prova-puntatore.mjs http://<IP-locale>:8080
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base = process.argv[2] ?? 'http://127.0.0.1:8080';
let ok = true;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [name, exe] of [['Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'], ['Edge', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']]) {
  const dir = mkdtempSync(join(tmpdir(), 'buio-natale-'));
  spawn(exe, ['--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--window-size=1280,720', `${base}/?nome=${name}&ruolo=it`], { stdio: 'ignore' });
  let ws, port; const wait = new Map(); let id = 1;
  const cmd = (method, params = {}) => new Promise((ok, ko) => { const i = id++; wait.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => ko(new Error(method + ' muto')), 4000); });
  const js = async (expression) => (await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
  try {
    for (let i = 0; ; i++) {
      await sleep(700);
      try {
        port = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0];
        const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })).json()).find((x) => x.type === 'page' && x.url.startsWith(base));
        ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; setTimeout(ko, 1000); });
        ws.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result ?? m.error); };
        if (await js('typeof m0') === 'object') break;
      } catch (e) { if (i > 12) throw new Error('collegamento fallito: ' + (e?.message ?? e?.type ?? e)); }
    }
    await js('document.querySelector("#ingresso button").click()');
    await sleep(1500);
    await cmd('Page.bringToFront');
    await sleep(500);
    for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x: 600, y: 300, button: 'left', clickCount: 1 });
    await sleep(700);
    const esito = await js('({ bloccato: document.pointerLockElement?.id ?? null, come: m0.stato().puntatore, focus: document.hasFocus(), visibile: document.visibilityState, trasporto: m0.stato().trasporto })');
    ok &&= esito.bloccato === 'vista';
    console.log(name, esito);
    await js('document.exitPointerLock()');
  } catch (e) { ok = false; console.log(name, 'ERRORE', e.message); }
  try { ws?.send(JSON.stringify({ id: 9999, method: 'Browser.close' })); } catch {}
  await sleep(700);
}
process.exit(ok ? 0 : 1);
