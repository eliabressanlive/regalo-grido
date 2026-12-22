// I suoni sintetizzati devono essere numeri validi, udibili e senza saturare.
import assert from 'node:assert/strict';
import { recipes, render } from '../packages/client/audio.ts';

const RATE = 48_000;
let seed = 1;
const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
const table: Record<string, object> = {};
for (const [name, [secs, gen]] of Object.entries(recipes())) {
  let peak = 0, sum = 0, end = 0;
  const n = Math.ceil(secs * RATE), data = new Float32Array(n);
  render(gen, RATE, noise, data);
  for (let i = 0; i < n; i++) {
    const v = data[i]!;
    assert.ok(Number.isFinite(v), `${name}: valore non valido`);
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
    if (i > n - 480) end = Math.max(end, Math.abs(v));
  }
  table[name] = { secondi: secs, picco: +peak.toFixed(2), volume: +Math.sqrt(sum / n).toFixed(3), 'coda tagliata': +end.toFixed(3) };
  assert.ok(peak > 0.1 && peak <= 0.96, `${name}: picco ${peak}`);
}
console.table(table);
