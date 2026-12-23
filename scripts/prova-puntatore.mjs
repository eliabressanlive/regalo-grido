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
  const dir = mkdtempSync(join(tmpdir(), 'regalo-grido-'));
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
        if (await js('typeof prova') === 'object') break;
      } catch (e) { if (i > 12) throw new Error('collegamento fallito: ' + (e?.message ?? e?.type ?? e)); }
    }
    await js(`(() => {
      document.querySelector('#voce-brinati').click();
    })()`);
    await sleep(350);
    await js(`(() => {
      const b = document.querySelector('#stanze-lista button:not(:disabled)');
      if (b) { b.click(); return; }
      document.querySelector('#apri-crea-stanza').click();
      document.querySelector('#conferma-crea-stanza').click();
    })()`);
    await cmd('Page.bringToFront');
    // Si clicca solo quando il giocatore è entrato e il pulsante è davvero sotto il puntatore.
    let pronto;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      await js('if (!document.querySelector("#entra-partita").hidden) document.querySelector("#entra-partita").click(); else if (prova.stato().attesa && !document.querySelector("#avvia-partita").hidden) document.querySelector("#avvia-partita").click();');
      pronto = await js('(() => { const r = document.querySelector("#riprendi").getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { id: prova.stato().id, sotto: e?.id || e?.tagName, largo: r.width, finestra: innerWidth + "x" + innerHeight }; })()');
      if (pronto.id >= 0 && pronto.sotto === 'riprendi') break;
    }
    console.log(name, 'prima del clic', JSON.stringify(pronto));
    for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, ...(await js('(() => { const r = document.querySelector("#riprendi").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()')), button: 'left', clickCount: 1 });
    await sleep(700);
    const esito = await js('({ bloccato: document.pointerLockElement?.id ?? null, come: prova.stato().puntatore, focus: document.hasFocus(), visibile: document.visibilityState, trasporto: prova.stato().trasporto })');
    ok &&= esito.bloccato === 'vista';
    console.log(name, esito);
    await js('document.exitPointerLock()');
  } catch (e) { ok = false; console.log(name, 'ERRORE', e.message); }
  try { ws?.send(JSON.stringify({ id: 9999, method: 'Browser.close' })); } catch {}
  await sleep(700);
}
process.exit(ok ? 0 : 1);
