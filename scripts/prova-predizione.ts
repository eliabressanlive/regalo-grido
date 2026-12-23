// Chrome ed Edge veri nell'atrio mentre i Brinati entrano dal portone: il client deve prevedere dove lo mette il server.
// Uso: node scripts/prova-predizione.ts [giri, di 30 s l'uno]
import assert from 'node:assert/strict';
import ndc from 'node-datachannel';
import { LIFE } from '../packages/sim/sim.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, EDGE, LAN_IP, Page, sleep } from './browser.ts';

const rounds = Number(process.argv[2] ?? 2), SECS = 26, MOST = 0.02;
assert.ok(CHROME && EDGE && LAN_IP, 'servono Chrome, Edge e un IP locale');
const c = new Page(), e = new Page();
/** Annota lo stato a ogni frame: ora, correzioni, peggiore, x, z, vita. */
const NOTE = `(() => {
  const note = window.note = [], t0 = performance.now();
  const f = () => { const s = prova.stato(); note.push([performance.now() - t0, s.correzioni, s.peggiore, s.x, s.z, s.vita]); requestAnimationFrame(f); };
  f();
})()`;
const rows: Record<string, unknown>[] = [];
let failed = false;
try {
  await Promise.all([c.open(CHROME), e.open(EDGE)]);
  for (let r = 0; r < rounds; r++) {
    const port = 18_200 + r * 2, server = await startServer({ port, udpPort: port + 1 });
    try {
      const url = (q: string) => `http://${LAN_IP}:${port}/?${q}`;
      await c.enter(url('nome=Chrome&ruolo=operation'), { crea: true });
      await e.enter(url('nome=Edge&ruolo=it'));
      await Promise.all([c.js(`prova.guida(1, 0.02); prova.azzera(); ${NOTE}`), e.js(`prova.guida(9, -0.03); prova.azzera(); ${NOTE}`)]);
      await sleep(SECS * 1000);
      for (const [nome, p] of [['Chrome', c], ['Edge', e]] as const) {
        const note: number[][] = await p.js('note'), last = note.at(-1)!;
        for (let k = 1; k < note.length; k++) {
          const [t, n, worst, x, z, vita] = note[k] as [number, number, number, number, number, number];
          if (n > note[k - 1]![1]!) console.log(`  giro ${r + 1} ${nome}, ${(t / 1000).toFixed(1)} s: correzione, peggiore ${(worst * 100).toFixed(1)} cm, x ${x.toFixed(1)} z ${z.toFixed(1)}, vita ${vita}`);
        }
        const falls = note.filter((v, k) => k > 0 && v[5] === LIFE.DOWN && note[k - 1]![5] === LIFE.UP).length;
        rows.push({ giro: r + 1, browser: nome, frame: note.length, cadute: falls, correzioni: last[1], 'peggiore cm': +(last[2]! * 100).toFixed(2) });
        assert.ok(note.length > SECS * 30, `${nome}: solo ${note.length} frame`);
        failed ||= last[2]! > MOST;
      }
    } finally { server.close(); }
  }
  assert.deepEqual([...c.errors, ...e.errors], [], 'errori in console');
} catch (err) {
  failed = true;
  console.error((err as Error).message);
}
console.table(rows);
console.log(failed ? 'PROVA DI PREDIZIONE FALLITA' : 'PROVA DI PREDIZIONE SUPERATA');
await Promise.all([c.close(), e.close()]);
ndc.cleanup();
process.exit(failed ? 1 : 0);
