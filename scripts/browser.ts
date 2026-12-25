// Chrome ed Edge veri, nascosti e con profilo temporaneo, comandati dalle prove.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GameMode } from '../packages/proto/proto.ts';

/** I server aperti da qui danno la pagina con i comandi delle prove. */
process.env.PROVE = '1';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const find = (...paths: string[]) => paths.find((p) => existsSync(p));
const pf = process.env.ProgramFiles ?? '', pf86 = process.env['ProgramFiles(x86)'] ?? '';
export const CHROME = find(join(pf, 'Google/Chrome/Application/chrome.exe'), join(pf86, 'Google/Chrome/Application/chrome.exe'));
export const EDGE = find(join(pf86, 'Microsoft/Edge/Application/msedge.exe'), join(pf, 'Microsoft/Edge/Application/msedge.exe'));
/** L'indirizzo che userebbe un collega: mai localhost, che il browser tratta da sito sicuro. */
export const LAN_IP = Object.entries(networkInterfaces())
  .filter(([n]) => !/vethernet|wsl|hyper-v|virtual|vpn/i.test(n))
  .flatMap(([, a]) => a ?? []).find((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address;

export class Page {
  readonly dir = mkdtempSync(join(tmpdir(), 'regalo-grido-'));
  readonly errors: string[] = [];
  readonly trace: any[] = [];
  /** La musica arriva da Internet: nelle prove è spenta, tranne in quella che la controlla. */
  musica = false;
  #proc!: ChildProcess;
  #ws!: WebSocket;
  #next = 1;
  #wait = new Map<number, (v: any) => void>();
  #traced: () => void = () => {};

  async open(exe: string, width = 1280, height = 720, extra: string[] = []): Promise<this> {
    this.#proc = spawn(exe, [
      '--remote-debugging-port=0', `--user-data-dir=${this.dir}`, '--no-first-run', '--no-default-browser-check',
      `--window-size=${width},${height}`, '--headless=new', '--autoplay-policy=no-user-gesture-required', ...extra, 'about:blank',
    ], { stdio: 'ignore' });
    const file = join(this.dir, 'DevToolsActivePort'), deadline = Date.now() + 15_000;
    for (;;) {
      await sleep(300);
      try {
        const port = readFileSync(file, 'utf8').split('\n')[0];
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json() as { type: string; webSocketDebuggerUrl: string }[];
        const ws = new WebSocket(list.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
        await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; ws.onclose = ko; setTimeout(ko, 1500); });
        await sleep(500);
        if (ws.readyState !== WebSocket.OPEN) continue;
        this.#ws = ws;
        break;
      } catch { if (Date.now() > deadline) throw new Error(`${exe} non risponde`); }
    }
    this.#ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) this.errors.push(m.params.args.map((a: any) => a.value ?? a.description).join(' ').slice(0, 800));
      else if (m.method === 'Tracing.dataCollected') this.trace.push(...m.params.value);
      else if (m.method === 'Tracing.tracingComplete') this.#traced();
      this.#wait.get(m.id)?.(m.result ?? m.error);
      this.#wait.delete(m.id);
    };
    await Promise.all([this.cmd('Page.enable'), this.cmd('Runtime.enable')]);
    if (!this.musica) await this.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.getItem('regalo-grido') ?? localStorage.setItem('regalo-grido', '{"musicaAttiva":false}'); } catch { /* pagina vuota */ }` });
    await this.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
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
    return r.result?.value;
  }
  /** Apre il gioco, sceglie la modalità dal menu laterale, crea o sceglie una stanza ed entra in partita. */
  async enter(url: string, opts: { crea?: boolean; nomeStanza?: string; modo?: GameMode } = {}): Promise<void> {
    await this.load(url);
    if (url.includes('visita')) {
      await this.js('document.querySelector("#entra-visita").click()');
    } else {
      const btnId = { brinati: '#voce-brinati', deathmatch: '#voce-deathmatch', team_deathmatch: '#voce-tdm', gun_game: '#voce-armi' }[opts.modo ?? 'brinati'];
      await this.js(`document.querySelector(${JSON.stringify(btnId)}).click()`);
      for (let i = 0; i < 60; i++) { // se sul server c'è già una stanza si aspetta di vederla in elenco: chi arrivava presto ne creava una sua
        if (await this.js(`fetch('/stanze').then((r) => r.json()).then((l) => !l.some((r) => r.modo === ${JSON.stringify(opts.modo ?? 'brinati')}) || document.querySelector('#stanze-lista button') !== null)`)) break;
        await sleep(50);
      }
      const joinedExisting = !opts.crea && await this.js(`(() => {
        const b = document.querySelector('#stanze-lista button:not(:disabled)');
        if (!b) return false;
        b.click();
        return true;
      })()`);
      if (!joinedExisting) {
        await this.js('document.querySelector("#apri-crea-stanza").click()');
        if (opts.nomeStanza) await this.js(`document.querySelector('#nome-stanza').value = ${JSON.stringify(opts.nomeStanza)}`);
        await this.js('document.querySelector("#conferma-crea-stanza").click()');
      }
    }
    // Dentro davvero: in partita, in pre-ingresso (partita già avviata) oppure in sala d'attesa (se host, avvia).
    for (let i = 0; i < 100; i++) {
      const s = await this.js('({ id: prova.stato().id, perso: prova.stato().perso, attesa: prova.stato().attesa, avvia: !document.querySelector("#avvia-partita").hidden, entra: !document.querySelector("#entra-partita").hidden })');
      if (s.id >= 0 && !s.perso) return;
      if (s.entra) await this.js('document.querySelector("#entra-partita").click()');
      else if (s.attesa && s.avvia) await this.js('document.querySelector("#avvia-partita").click()');
      await sleep(50);
    }
    throw new Error('non è entrato in partita entro 5 s');
  }
  async load(url: string): Promise<void> {
    await this.cmd('Page.navigate', { url });
    for (let i = 0; i < 80; i++) {
      if (await this.js('typeof prova === "object"').catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`il gioco non si è avviato: ${this.errors[0] ?? 'nessun errore in console'}`);
  }
  async key(code: string, key: string, vk: number, ms: number): Promise<void> {
    const k = { code, key, windowsVirtualKeyCode: vk };
    await this.cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...k });
    await sleep(ms);
    await this.cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  }
  async shot(file: string): Promise<void> {
    writeFileSync(file, Buffer.from((await this.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64'));
  }
  async stopTrace(): Promise<void> {
    const done = new Promise<void>((r) => { this.#traced = r; });
    await this.cmd('Tracing.end');
    await done;
  }
  async close(): Promise<void> {
    const gone = new Promise((r) => this.#proc.once('exit', r));
    if (this.#ws) this.#ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
    await Promise.race([gone, sleep(3000).then(() => this.#proc.kill())]);
    await sleep(300);
    try { rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* lo pulisce Windows */ }
  }
}
