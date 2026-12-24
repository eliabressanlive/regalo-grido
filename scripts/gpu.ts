// Quanto lavora la scheda grafica in ogni stanza, a 1080p. Da eseguire da solo.
// Uso: node scripts/gpu.ts [T12,T17,…]
import { startServer } from '../packages/server/server.ts';
import { loadConfig } from '../packages/server/config.ts';
import { buildMap } from '../packages/sim/mappa.ts';
import { CHROME, Page, sleep } from './browser.ts';

const only = process.argv[2]?.split(','), PORT = 18_700;
const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const page = await new Page().open(CHROME!, 1920, 1080);
await page.enter(`http://127.0.0.1:${PORT}/?visita`);
await page.js('document.querySelector("#pausa").hidden = true');
const ok = await page.js(`(() => {
  const gl = document.querySelector('canvas').getContext('webgl2'), x = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!x) return false;
  const raf = requestAnimationFrame.bind(window), wait = []; window.gpu = [];
  window.requestAnimationFrame = (f) => raf((t) => {
    while (wait.length && gl.getQueryParameter(wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = wait.shift(); gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
    const q = gl.createQuery(); gl.beginQuery(x.TIME_ELAPSED_EXT, q); f(t); gl.endQuery(x.TIME_ELAPSED_EXT); wait.push(q);
  });
  return true;
})()`);
if (!ok) console.log('questo browser non misura la scheda grafica');
await page.js('prova.guarda(0.6, 0)'); await sleep(2500); // la scheda sale di frequenza solo dopo un po'
const rows: { stanza: string; ms: number; triangoli: number }[] = [];
for (const r of buildMap(loadConfig().mappa).rooms) {
  if (!ok || r.over >= 0 || (only && !only.includes(r.id))) continue;
  const cx = (r.x1 + r.x2) / 2, cz = (r.z1 + r.z2) / 2;
  for (const [x, z] of [[r.x1 + 0.9, r.z2 - 0.9], [r.x2 - 0.9, r.z1 + 0.9]] as const) {
    await page.js(`prova.vai(${x}, ${z}, ${r.floor}); prova.guarda(${Math.atan2(x - cx, z - cz)}, -0.05);`);
    await sleep(250);
    await page.js('gpu.length = 0; prova.azzera()');
    await sleep(450);
    const s = await page.js('({ g: gpu.toSorted((a, b) => a - b), t: prova.stato().triangoli })');
    rows.push({ stanza: r.id, ms: +(s.g[s.g.length >> 1] ?? NaN).toFixed(2), triangoli: s.t });
  }
}
rows.sort((a, b) => b.ms - a.ms);
const all = rows.map((r) => r.ms);
console.log(`media ${(all.reduce((a, b) => a + b, 0) / all.length).toFixed(2)} ms, peggiori: ${rows.slice(0, 9).map((r) => `${r.stanza} ${r.ms} (${(r.triangoli / 1000).toFixed(0)}k)`).join(', ')}`);
await page.close(); server.close(); process.exit();
