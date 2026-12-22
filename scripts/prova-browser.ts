// Prova di M0 in Chrome ed Edge veri, dall'IP locale (mai localhost), con profili temporanei.
// Le finestre restano nascoste. Il blocco del mouse richiede una finestra visibile: vedi prova-puntatore.ts.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import ndc from 'node-datachannel';
import { replayHash, Sim } from '../packages/sim/sim.ts';
import { startServer } from '../packages/server/server.ts';

const PORT = 18_090;
const UDP = 18_091;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const find = (...paths: string[]) => paths.find((p) => existsSync(p));
const pf = process.env.ProgramFiles ?? '';
const pf86 = process.env['ProgramFiles(x86)'] ?? '';
const chrome = find(join(pf, 'Google/Chrome/Application/chrome.exe'), join(pf86, 'Google/Chrome/Application/chrome.exe'));
const edge = find(join(pf86, 'Microsoft/Edge/Application/msedge.exe'), join(pf, 'Microsoft/Edge/Application/msedge.exe'));
const ip = Object.entries(networkInterfaces())
  .filter(([n]) => !/vethernet|wsl|hyper-v|virtual|vpn/i.test(n))
  .flatMap(([, a]) => a ?? []).find((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address;
assert.ok(chrome && edge, 'servono Chrome ed Edge installati');
assert.ok(ip, 'nessun IP locale attivo');

class Page {
  readonly dir = mkdtempSync(join(tmpdir(), 'buio-natale-'));
  proc!: ChildProcess;
  #ws!: WebSocket;
  #next = 1;
  #wait = new Map<number, (v: any) => void>();

  async open(exe: string): Promise<this> {
    this.proc = spawn(exe, [
      '--remote-debugging-port=0', `--user-data-dir=${this.dir}`, '--no-first-run', '--no-default-browser-check',
      '--window-size=1280,720', '--headless=new', 'about:blank',
    ], { stdio: 'ignore' });
    // Edge con finestra visibile si riavvia da solo e cambia porta: si riprova finché risponde quello giusto.
    const file = join(this.dir, 'DevToolsActivePort');
    const deadline = Date.now() + 15_000;
    for (;;) {
      await sleep(400);
      try {
        const port = readFileSync(file, 'utf8').split('\n')[0];
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json() as { type: string; webSocketDebuggerUrl: string }[];
        const ws = new WebSocket(list.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
        await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; ws.onclose = ko; setTimeout(ko, 1500); });
        await sleep(800);
        if (ws.readyState !== WebSocket.OPEN) continue;
        this.#ws = ws;
        break;
      } catch { if (Date.now() > deadline) throw new Error(`${exe} non risponde`); }
    }
    this.#ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); this.#wait.get(m.id)?.(m.result ?? m.error); this.#wait.delete(m.id); };
    await this.cmd('Page.enable');
    return this;
  }
  cmd(method: string, params: object = {}): Promise<any> {
    const id = this.#next++;
    return new Promise((r, ko) => {
      this.#wait.set(id, r);
      this.#ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => ko(new Error(`${method}: nessuna risposta in 20 s`)), 20_000).unref();
    });
  }
  async js(expression: string): Promise<any> {
    const r = await this.cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  async enter(query: string): Promise<void> {
    await this.cmd('Page.navigate', { url: `http://${ip}:${PORT}/?${query}` });
    for (let i = 0; i < 60 && !(await this.js('typeof m0 === "object"').catch(() => false)); i++) await sleep(100);
    await this.js('document.querySelector("#ingresso button").click()');
  }
  async close(): Promise<void> {
    const gone = new Promise((r) => this.proc.once('exit', r));
    if (this.#ws) this.#ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
    await Promise.race([gone, sleep(3000).then(() => this.proc.kill())]);
    await sleep(300);
    try { rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* lo pulisce Windows */ }
  }
}

const server = await startServer({ port: PORT, udpPort: UDP });
const pages: Page[] = [];
let failed = false;
try {
  const c = new Page(), e = new Page();
  pages.push(c, e);
  await Promise.all([c.open(chrome), e.open(edge)]);
  await Promise.all([c.enter('nome=Chrome&ruolo=installazione'), e.enter('nome=Edge&ruolo=it')]);
  await sleep(3500);

  const env = await c.js('m0.ambiente()');
  console.log('ambiente (Chrome):', env);
  assert.equal(env.contestoSicuro, false, 'la prova deve girare su un\'origine non sicura');

  // Tastiera vera: W per un secondo.
  const before = await c.js('m0.stato()');
  const key = { code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 };
  await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
  await sleep(1000);
  await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  const after = await c.js('m0.stato()');
  const walked = Math.hypot(after.x - before.x, after.z - before.z);

  await Promise.all([c.js('m0.guida(17, 0.02); m0.azzera()'), e.js('m0.guida(9, -0.03); m0.azzera()')]);
  await sleep(10_000);
  const [sc, se] = await Promise.all([c.js('m0.stato()'), e.js('m0.stato()')]);
  const row = (s: any) => ({ trasporto: s.trasporto, p50: +s.frame.p50.toFixed(1), p95: +s.frame.p95.toFixed(1), p99: +s.frame.p99.toFixed(1), js95: +s.frame.js95.toFixed(2), rtt: +s.rtt.toFixed(1), persi: s.missed, correzioni: s.correzioni, 'peggiore cm': +(s.peggiore * 100).toFixed(2), vede: s.altri.length });
  console.table({ Chrome: row(sc), Edge: row(se) });
  console.log('un secondo di W:', walked.toFixed(2), 'm; server:', server.stats().tickMs);

  const cfg = JSON.parse(readFileSync('config/gioco.json', 'utf8')).giocatore;
  const prints = [replayHash(await Sim.load(readFileSync('dist/sim.wasm'), cfg), 100_000), await c.js('m0.impronta(100000)'), await e.js('m0.impronta(100000)')];
  console.log('impronte Node, Chrome, Edge:', prints);

  // WebRTC che non si apre mai: dopo 3 s si deve giocare lo stesso.
  await e.cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'RTCPeerConnection.prototype.setRemoteDescription = () => new Promise(() => {});' });
  await e.enter('nome=Bloccato&ruolo=supply');
  await sleep(4000);
  await e.js('m0.guida(1, 0.02); m0.azzera()');
  await sleep(1500);
  const fb = await e.js('m0.stato()');
  console.log('con WebRTC bloccato:', { trasporto: fb.trasporto, nota: fb.notaRtc, snapshot: fb.got, correzioni: fb.correzioni });

  for (const s of [sc, se]) {
    assert.equal(s.trasporto, 'WebRTC');
    assert.equal(s.altri.length, 1, 'ogni browser deve vedere l\'altro');
    assert.ok(s.peggiore < 0.02, 'correzioni visibili nella predizione');
  }
  assert.ok(walked > 3 && walked < 4.5, `W per un secondo: ${walked} m`);
  assert.equal(new Set(prints).size, 1, 'Node e browser devono coincidere');
  assert.equal(fb.trasporto, 'WebSocket');
  assert.ok(fb.got > 35, 'dopo il ripiego gli snapshot devono continuare');
  console.log('PROVA NEI BROWSER SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA NEI BROWSER FALLITA:', (err as Error).message);
} finally {
  await Promise.all(pages.map((p) => p.close()));
  server.close();
  ndc.cleanup();
  process.exit(failed ? 1 : 0);
}
