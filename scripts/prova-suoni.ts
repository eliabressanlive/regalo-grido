// I suoni, sintetizzati e registrati, devono essere numeri validi, udibili e senza saturare.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STYLES } from '../packages/client/arma.ts';
import { ambientRecipes, BLEND, mixShot, readClips, recipes, render } from '../packages/client/audio.ts';

const RATE = 48_000;
let seed = 1;
const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
const table: Record<string, object> = {};
for (const [name, [secs, gen]] of Object.entries({ ...recipes(), ...ambientRecipes() })) {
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
  if (name.startsWith('amb_')) assert.ok(end < 0.03, `${name}: coda ambientale tagliata (${end})`);
}
console.table(table);

// Le registrazioni: valide, udibili, senza saturare, e che partono subito (uno sparo in ritardo si sente come lentezza).
const file = readFileSync('assets/suoni.bin'), { hz, clips } = readClips(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), bank: Record<string, object> = {};
for (const [name, list] of clips) list.forEach((c, k) => {
  let peak = 0, sum = 0, end = 0;
  for (const v of c) { assert.ok(Number.isFinite(v), name); peak = Math.max(peak, Math.abs(v)); sum += v * v; }
  for (let i = c.length - 441; i < c.length; i++) end = Math.max(end, Math.abs(c[i]!));
  const start = (c.findIndex((v) => Math.abs(v) > peak * 0.2) / hz) * 1000;
  bank[`${name} ${k + 1}`] = { secondi: +(c.length / hz).toFixed(2), picco: +peak.toFixed(2), volume: +Math.sqrt(sum / c.length).toFixed(3), 'attacco ms': +start.toFixed(1), 'coda tagliata': +end.toFixed(3) };
  assert.ok(peak > 0.1 && peak <= 1, `${name}: picco ${peak}`);
  assert.ok(end < 0.03, `${name}: tagliato di netto (${end})`);
  if (name in BLEND) assert.ok(start < 12, `${name}: parte dopo ${start} ms`);
});
console.table(bank);
const known = new Set([...Object.keys(recipes()), ...clips.keys()]);
for (const [id, st] of Object.entries(STYLES)) { assert.ok(known.has(id), `manca lo sparo di ${id}`); for (const [, cue] of st.reload?.cues ?? []) assert.ok(known.has(cue), `${id}: suono ${cue} inesistente`); }
for (const n of ['vuoto', 'bossolo', ...Object.keys(BLEND)]) assert.ok(known.has(n), n);
for (const n of ['eliolancia', 'fotone', 'eliostato', 'arco', 'accumulatore']) assert.ok(clips.has(n), `manca registrazione arma cassa: ${n}`);
for (const s of ['sandro', 'steve', 'michael', 'masterchief', 'mario', 'jinx']) {
  assert.ok(clips.has(`ferita_${s}`), `manca suono ferita_${s}`);
  assert.ok(clips.has(`cade_${s}`), `manca suono cade_${s}`);
}
for (const n of ['passo', 'gemito', 'avviso', 'strappo', 'uccisione', 'corpo', 'testa', 'scricchiolio', 'folata_verso', 'folata_balzo', 'zampogna_passo', 'zampogna_colpo', 'zampogna_canto']) assert.ok(clips.has(n), `manca registrazione open-source: ${n}`);

// Gli spari come si sentono davvero: devono avere più corpo dei passi e dei gemiti che coprono.
const shots: Record<string, object> = {}, own = recipes();
for (const name of Object.keys(BLEND)) {
  const [secs, gen] = own[name]!, base = new Float32Array(Math.ceil(secs * RATE));
  render(gen, RATE, noise, base);
  const rms = clips.get(name)!.map((c) => { const out = new Float32Array(c.length); mixShot(c, base, BLEND[name]!, RATE / hz, out); let e = 0; const n = Math.round(hz * 0.15); for (let i = 0; i < n; i++) { assert.ok(Math.abs(out[i]!) <= 0.96); e += out[i]! ** 2; } return +Math.sqrt(e / n).toFixed(3); });
  shots[name] = { 'corpo nei primi 150 ms': rms.join('  ') };
  assert.ok(Math.min(...rms) > 0.2, `${name}: sottile (${rms})`);
}
console.table(shots);
