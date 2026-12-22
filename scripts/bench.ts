// Scena peggiore: quattro giocatori, 32 Brinati vivi, tutta la sede aperta con tre zone accese, 1080p. Fallisce se supera i budget.
// Uso: node scripts/bench.ts [secondi]. Da eseguire da solo: altri programmi pesanti falsano le misure.
import assert from 'node:assert/strict';
import { PerformanceObserver } from 'node:perf_hooks';
import { constants, setPriority } from 'node:os';
import ndc from 'node-datachannel';
import { startServer } from '../packages/server/server.ts';
import { CHROME, LAN_IP, Page, sleep } from './browser.ts';

const SECONDS = Number(process.argv[2] ?? 40);
const PORT = 18_040;
setPriority(constants.priority.PRIORITY_ABOVE_NORMAL); // come packages/server/main.ts
const server = await startServer({ port: PORT, udpPort: PORT + 1, bot: 3, prova: { ondata: 22, aperta: process.argv[3] !== 'partenza' } });
const page = await new Page().open(CHROME!, 1920, 1080);
let failed = false;
const serverGc: number[] = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) serverGc.push(e.duration); }).observe({ entryTypes: ['gc'] });
try {
  const t0 = performance.now();
  await page.load(`http://${LAN_IP}:${PORT}/?nome=Bench&ruolo=it`);
  const loaded = performance.now() - t0;
  await page.js('document.querySelector("#entra").click(); document.querySelector("#pausa").hidden = true');
  console.log(await page.js('prova.ambiente()'));
  for (let i = 0; i < 60 && (await page.js('prova.stato().nemici')) < 32; i++) await sleep(250);
  await sleep(1500);
  await page.cmd('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'v8'], excludedCategories: ['*'] }, transferMode: 'ReportEvents' });
  await page.js('prova.azzera()');
  const epoch = Date.now();
  let low = 1, alive = 0, samples = 0;
  const end = performance.now() + SECONDS * 1000, begun = performance.now();
  // Gira su sé stesso e spara: così passano davanti tutte le viste della zona.
  for (let k = 0; performance.now() < end; k++) {
    await page.js(`prova.guida(${k % 2 ? 32 : 0} | ${[1, 8, 2, 4][Math.floor(k / 4) % 4]}, 0.018)`);
    await sleep(240);
    if (k % 4 === 0) { const s = await page.js('prova.stato()'); low = Math.min(low, s.risoluzione); alive += s.nemici; samples++; }
  }
  const secs = (performance.now() - begun) / 1000;
  const s = await page.js('prova.stato()'), st = server.stats();
  await page.stopTrace();
  // Solo il thread principale della pagina: è lì che una pausa fa saltare un frame.
  const mainTid = page.trace.find((e) => e.name === 'FunctionCall' || e.name === 'FireAnimationFrame')?.tid;
  const gcEvents = page.trace.filter((e) => /^(MinorGC|MajorGC)$/.test(e.name) && e.ph === 'X' && e.tid === mainTid);
  const gc = gcEvents.map((e) => e.dur / 1000).sort((a, b) => b - a);
  // Le pause lunghe, con l'occupazione della memoria: dicono se è un accumulo o un episodio.
  const start = Math.min(...page.trace.filter((e) => e.ts > 0).map((e) => e.ts).slice(0, 1));
  for (const e of gcEvents.filter((e) => e.name === 'MajorGC' || e.dur > 4000)) {
    console.log(`${e.name} a ${((e.ts - start) / 1e6).toFixed(1)} s: ${(e.dur / 1000).toFixed(1)} ms, CPU ${((e.tdur ?? 0) / 1000).toFixed(1)} ms, memoria ${((e.args?.usedHeapSizeBefore ?? 0) / 1048576).toFixed(1)} -> ${((e.args?.usedHeapSizeAfter ?? 0) / 1048576).toFixed(1)} MB`);
  }
  console.log('GC del server:', serverGc.length, 'massima', serverGc.reduce((a, b) => Math.max(a, b), 0).toFixed(2), 'ms');
  const clock = (ms: number) => ((ms - epoch) / 1000).toFixed(2);
  console.log('frame oltre 30 ms (secondo: durata, JavaScript):', s.lenti.map((k: number[]) => `${clock(k[0]!)}: ${k[1]!.toFixed(0)}, ${k[2]!.toFixed(1)}`).join(' | ') || 'nessuno');
  console.log('tick oltre 8 ms (secondo: simulazione, invio):', st.lenti.map((k) => `${clock(k[0]!)}: ${k[1]}, ${k[2]}`).join(' | ') || 'nessuno');
  const n = (v: number, d = 1) => Number(v.toFixed(d));
  console.table({
    'frame p50 / p95 / p99 / max, ms': `${n(s.frame.p50)} / ${n(s.frame.p95)} / ${n(s.frame.p99)} / ${n(s.frame.max)}`,
    'JavaScript p50 / p95 / p99, ms': `${n(s.frame.js50, 2)} / ${n(s.frame.js95, 2)} / ${n(s.frame.js99, 2)}`,
    'risoluzione minima': `${Math.round(low * 100)}%`,
    'Brinati vivi, media': n(alive / samples),
    'chiamate di disegno / triangoli, massimo': `${s.disegno} / ${s.triangoli}`,
    'pause GC: numero, massima ms': `${gc.length}, ${n(gc[0] ?? 0, 2)}`,
    'tick p50 / p99 / max, ms': `${st.tickMs.p50} / ${st.tickMs.p99} / ${st.tickMs.max}`,
    '  di cui simulazione p99 / max': `${st.simMs.p99} / ${st.simMs.max}`,
    '  bot, esclusi dal tick, p99': st.botMs.p99,
    '  di cui invio p99 / max': `${st.invioMs.p99} / ${st.invioMs.max}`,
    'traffico, KB/s': n(s.byte / 1024 / secs),
    'correzioni / peggiore cm': `${s.correzioni} / ${n(s.peggiore * 100, 1)}`,
    'avvio, ms': n(loaded, 0),
  });
  const checks: [string, boolean][] = [
    ['almeno 28 Brinati vivi in media', alive / samples >= 28],
    ['frame p95 entro 16,9 ms (60 Hz)', s.frame.p95 <= 16.95], ['frame p99 entro 20 ms', s.frame.p99 <= 20],
    ['JavaScript p95 entro 5 ms', s.frame.js95 <= 5], ['150 chiamate, 300.000 triangoli', s.disegno <= 150 && s.triangoli <= 300_000],
    ['pause GC entro 4 ms', (gc[0] ?? 0) <= 4], ['tick p99 entro 4 ms', st.tickMs.p99 <= 4], ['traffico entro 40 KB/s', s.byte / 1024 / secs <= 40], ['avvio entro 5 s', loaded <= 5000],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? 'OK  ' : 'NO  '} ${name}`);
  assert.deepEqual(page.errors, []);
  failed = checks.some(([, ok]) => !ok);
} catch (e) { failed = true; console.error('BENCH INTERROTTO:', (e as Error).message); }
await page.close();
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
