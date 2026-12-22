// Scarica e impacchetta i suoni gratuiti open-source dei Brinati dentro assets/suoni.bin,
// preservando integralmente spari e ricariche già presenti.
// Uso: node scripts/suoni-brinati.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readClips } from '../packages/client/audio.ts';
import { CHROME, Page } from './browser.ts';

const RATE = 44_100;
const DIR = join(tmpdir(), 'brinati-audio');
mkdirSync(DIR, { recursive: true });

// 1. Leggi assets/suoni.bin esistente e preserva tutte le clip non-nemico.
const ENEMY_KEYS = new Set([
  'passo', 'gemito', 'avviso', 'strappo', 'uccisione', 'corpo', 'testa', 'scricchiolio',
  'folata_verso', 'folata_balzo', 'zampogna_passo', 'zampogna_colpo', 'zampogna_canto',
]);
const existing = readFileSync('assets/suoni.bin');
const parsed = readClips(existing.buffer.slice(existing.byteOffset, existing.byteOffset + existing.byteLength) as ArrayBuffer);
if (parsed.hz !== RATE) throw new Error(`frequenza inattesa in assets/suoni.bin: ${parsed.hz}`);
const bank = new Map<string, Float32Array[]>();
for (const [name, list] of parsed.clips) {
  if (!ENEMY_KEYS.has(name)) bank.set(name, list);
}
console.log(`Preservate ${bank.size} categorie di armi/ricariche da assets/suoni.bin`);

// 2. Assicura la presenza dei file scaricati (in $TEMP/brinati-audio).
const ensureFile = (file: string, url: string, ua = 'Mozilla/5.0') => {
  const full = join(DIR, file);
  if (!existsSync(full) || readFileSync(full).length < 100) {
    execFileSync('curl.exe', ['-sL', '--max-time', '30', '-A', ua, '-o', full, url], { stdio: 'inherit' });
  }
  return full;
};

const src = (rel: string) => join(DIR, rel);

// 3. Decodifica via Chrome OfflineAudioContext (supporta WAV, OGG, MP3).
const page = await new Page().open(CHROME!, 400, 300);
const blank = join(tmpdir(), 'brinati-suoni.html');
writeFileSync(blank, '<script>window.prova={}</script>');
await page.load(`file:///${blank.replaceAll('\\', '/')}`);

const decodeRaw = async (file: string, maxSecs = 8): Promise<Float32Array> => {
  const buf = readFileSync(file);
  const b64 = buf.toString('base64');
  // Decode in browser and extract mono Float32 as Int16 base64
  const outB64 = await page.js(`(async () => {
    const bin = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0));
    const tmp = new OfflineAudioContext(1, ${RATE}, ${RATE});
    const decoded = await tmp.decodeAudioData(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
    const len = Math.min(decoded.length, Math.floor(decoded.sampleRate * ${maxSecs}));
    const targetLen = Math.floor(len * (${RATE} / decoded.sampleRate));
    const off = new OfflineAudioContext(1, targetLen, ${RATE});
    const s = off.createBufferSource();
    s.buffer = decoded;
    s.connect(off.destination);
    s.start(0);
    const rendered = await off.startRendering();
    const d = rendered.getChannelData(0);
    const pcm = new Int16Array(d.length);
    for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-1, Math.min(1, d[i])) * 32767;
    const u = new Uint8Array(pcm.buffer);
    let t = '';
    for (let i = 0; i < u.length; i += 30000) t += String.fromCharCode(...u.subarray(i, i + 30000));
    return btoa(t);
  })()`);
  const raw = Buffer.from(outB64, 'base64');
  const i16 = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
  return Float32Array.from(i16, (v) => v / 32768);
};

interface TrimOpts {
  maxSecs: number;
  startSec?: number;
  pitch?: number;
  peak?: number;
  fadeIn?: number;
  fadeOut?: number;
  drive?: number;
  hp?: number; // rimozione basse frequenze (1 polo)
  lp?: number; // attenuazione alte frequenze (1 polo)
  trimStart?: boolean;
  /** Miscela con una seconda sorgente in coda/strato */
  layer?: Float32Array;
  layerGain?: number;
}

/** Taglia silenzio, ricampiona (pitch), filtra leggermente, sfuma e normalizza. */
function processClip(input: Float32Array, o: TrimOpts): Float32Array {
  const pitch = o.pitch ?? 1;
  let from = Math.floor((o.startSec ?? 0) * RATE);
  if (o.trimStart !== false && o.startSec === undefined) {
    let p = 0;
    for (let i = 0; i < input.length; i++) p = Math.max(p, Math.abs(input[i]!));
    const idx = input.findIndex((v) => Math.abs(v) > p * 0.08);
    from = Math.max(0, (idx >= 0 ? idx : 0) - Math.floor(RATE * 0.003));
  }
  const avail = Math.max(1, Math.floor((input.length - from) / pitch));
  const len = Math.min(avail, Math.floor(o.maxSecs * RATE));
  const out = new Float32Array(len);
  let lpY = 0, hpY = 0;
  for (let i = 0; i < len; i++) {
    const pos = from + i * pitch;
    const k = Math.floor(pos);
    const f = pos - k;
    let v = (input[k] ?? 0) * (1 - f) + (input[k + 1] ?? 0) * f;
    if (o.layer) v += (o.layer[i] ?? 0) * (o.layerGain ?? 0.5);
    if (o.hp) { hpY += (v - hpY) * o.hp; v -= hpY; }
    if (o.lp) { lpY += (v - lpY) * o.lp; v = lpY; }
    out[i] = v;
  }
  // Normalizzazione + leggera saturazione + inviluppo pulito
  let max = 1e-6;
  for (let i = 0; i < len; i++) max = Math.max(max, Math.abs(out[i]!));
  const drive = o.drive ?? 1;
  const fi = Math.max(1, Math.floor((o.fadeIn ?? 0.002) * RATE));
  const fo = Math.max(1, Math.floor((o.fadeOut ?? 0.032) * RATE));
  let top = 1e-6;
  for (let i = 0; i < len; i++) {
    let v = out[i]! / max;
    if (drive > 1) v = Math.tanh(v * drive) / Math.tanh(drive);
    const tail = Math.min(1, (len - 1 - i) / fo);
    const env = Math.min(1, i / fi) * tail * tail;
    out[i] = v * env;
    top = Math.max(top, Math.abs(out[i]!));
  }
  const targetPeak = o.peak ?? 0.92;
  for (let i = 0; i < len; i++) out[i] = (out[i]! * targetPeak) / top;
  return out;
}

const cache = new Map<string, Promise<Float32Array>>();
const load = (rel: string, maxSecs = 8) => {
  const full = rel.startsWith('http') ? ensureFile(rel.split('/').pop()!, rel) : src(rel);
  const key = `${full}:${maxSecs}`;
  if (!cache.has(key)) cache.set(key, decodeRaw(full, maxSecs));
  return cache.get(key)!;
};

// Se presente massive_horn.wav (da OGA CC-BY Kat), usiamolo come base profonda per la zampogna.
const hornPath = src('massive_horn.wav');
const hasHorn = existsSync(hornPath) && readFileSync(hornPath).length > 10_000;
console.log('massive_horn.wav disponibile:', hasHorn);

// Estrazione zampogna_canto: prendi un estratto da zampogna.ogg (CC-BY-SA) se disponibile, o da massive_horn.wav / monster roar stratificato.
// Per evitare di passare 36MB base64 a Chrome, se zampogna.ogg è presente estraiamo solo i primi 1.5MB o usiamo massive_horn.wav + drone.
const zampCanto: Float32Array[] = [];
if (hasHorn) {
  const horn = await load('massive_horn.wav', 5);
  const m1 = await load('creatures/monster_02.ogg', 3);
  const m2 = await load('creatures/howl.ogg', 3);
  zampCanto.push(
    processClip(horn, { maxSecs: 1.9, pitch: 0.92, fadeIn: 0.08, fadeOut: 0.35, drive: 1.8, layer: m1, layerGain: 0.35 }),
    processClip(horn, { maxSecs: 1.8, startSec: 0.35, pitch: 0.80, fadeIn: 0.08, fadeOut: 0.32, drive: 2.0, layer: m2, layerGain: 0.25 }),
    processClip(horn, { maxSecs: 2.0, startSec: 0.15, pitch: 1.04, fadeIn: 0.06, fadeOut: 0.38, drive: 1.7 }),
  );
} else {
  // Fallback pulito con registrazioni OGA CC0 (howl + monster + troll sovrapposti e abbassati)
  const howl = await load('creatures/howl.ogg', 3);
  const tr1 = await load('creatures/troll_01.ogg', 3);
  const tr2 = await load('creatures/troll_02.ogg', 3);
  const al1 = await load('creatures/alien_03.ogg', 3);
  zampCanto.push(
    processClip(howl, { maxSecs: 1.8, pitch: 0.56, fadeIn: 0.12, fadeOut: 0.35, drive: 2.2, lp: 0.18, layer: tr1, layerGain: 0.45 }),
    processClip(tr2, { maxSecs: 1.7, pitch: 0.52, fadeIn: 0.12, fadeOut: 0.32, drive: 2.1, lp: 0.16, layer: al1, layerGain: 0.35 }),
  );
}

// 4. Costruisci tutte le 13 categorie di suoni dei Brinati (solo registrazioni open-source).
const monsterPack = (n: number) => `monster_sfx_pack_2/monster_sfx_pack_2/monster-${n}.wav`;
const zombiePack = (n: number) => `zombies/zombies/zombie-${n}.wav`;
const step = (f: string) => `footsteps/footsteps/${f}`;
const ice = (f: string) => `ice/IceShatters/${f}`;
const brk = (f: string) => `breaking/${f}`;
const cr = (f: string) => `creatures/${f}`;

// Carica una clip e falla passare da processClip
const grab = async (rel: string, o: TrimOpts) => processClip(await load(rel, Math.max(4, o.maxSecs + 2)), o);

const enemyBank: Record<string, Float32Array[]> = {
  // Passi Brinati e Folata (Leather/Cloth footsteps CC0/OGA-BY HaelDB)
  passo: [
    await grab(step('step_lth1.ogg'), { maxSecs: 0.22, pitch: 0.96, peak: 0.88, fadeOut: 0.03 }),
    await grab(step('step_lth2.ogg'), { maxSecs: 0.22, pitch: 0.92, peak: 0.88, fadeOut: 0.03 }),
    await grab(step('step_lth33.ogg'), { maxSecs: 0.22, pitch: 1.0, peak: 0.88, fadeOut: 0.03 }),
    await grab(step('step_lth4.ogg'), { maxSecs: 0.22, pitch: 0.94, peak: 0.88, fadeOut: 0.03 }),
  ],
  // Passi pesanti Zampognaro (rock/wood hit profondi, rubberduck CC0)
  zampogna_passo: [
    await grab(brk('bfh1_rock_hit_01.ogg'), { maxSecs: 0.25, pitch: 0.68, lp: 0.22, peak: 0.92, fadeOut: 0.04 }),
    await grab(brk('bfh1_hit_05.ogg'), { maxSecs: 0.25, pitch: 0.72, lp: 0.22, peak: 0.92, fadeOut: 0.04 }),
    await grab(brk('bfh1_wood_hit_02.ogg'), { maxSecs: 0.25, pitch: 0.65, lp: 0.2, peak: 0.92, fadeOut: 0.04 }),
  ],
  // Gemiti Brinato base (Zombies Sound Pack, artisticdude CC0)
  gemito: [
    await grab(zombiePack(1), { maxSecs: 0.85, pitch: 0.92, drive: 1.3, peak: 0.88, fadeOut: 0.05 }),
    await grab(zombiePack(3), { maxSecs: 0.8, pitch: 0.86, drive: 1.3, peak: 0.88, fadeOut: 0.05 }),
    await grab(zombiePack(6), { maxSecs: 0.8, pitch: 0.95, drive: 1.25, peak: 0.88, fadeOut: 0.05 }),
    await grab(zombiePack(9), { maxSecs: 0.9, pitch: 0.84, drive: 1.35, peak: 0.88, fadeOut: 0.05 }),
  ],
  // Avviso attacco Brinato (Monster SFX 2, Ogrebane CC0)
  avviso: [
    await grab(monsterPack(2), { maxSecs: 0.52, pitch: 0.95, drive: 1.4, peak: 0.92, fadeOut: 0.04 }),
    await grab(monsterPack(6), { maxSecs: 0.52, pitch: 0.9, drive: 1.4, peak: 0.92, fadeOut: 0.04 }),
    await grab(monsterPack(8), { maxSecs: 0.48, pitch: 0.98, drive: 1.4, peak: 0.92, fadeOut: 0.04 }),
  ],
  // Verso Folata (acuto/sibilante, 80 CC0 Creature SFX rubberduck)
  folata_verso: [
    await grab(cr('alien_05.ogg'), { maxSecs: 0.55, pitch: 1.22, hp: 0.02, peak: 0.88, fadeOut: 0.05 }),
    await grab(cr('hurt_04.ogg'), { maxSecs: 0.48, pitch: 1.3, hp: 0.02, peak: 0.88, fadeOut: 0.04 }),
    await grab(cr('spit_02.ogg'), { maxSecs: 0.45, pitch: 1.15, hp: 0.02, peak: 0.88, fadeOut: 0.04 }),
  ],
  // Balzo/attacco Folata (urlo acuto, 80 CC0 Creature SFX rubberduck)
  folata_balzo: [
    await grab(cr('scream_01.ogg'), { maxSecs: 0.55, pitch: 1.28, drive: 1.4, peak: 0.92, fadeOut: 0.05 }),
    await grab(cr('scream_02.ogg'), { maxSecs: 0.55, pitch: 1.18, drive: 1.4, peak: 0.92, fadeOut: 0.05 }),
    await grab(cr('roar_03.ogg'), { maxSecs: 0.5, pitch: 1.35, drive: 1.35, peak: 0.92, fadeOut: 0.05 }),
  ],
  // Attacco pesante Zampognaro (ringhio profondo, Monster SFX 2 Ogrebane + Creature troll)
  zampogna_colpo: [
    await grab(monsterPack(4), { maxSecs: 0.72, pitch: 0.68, drive: 1.6, peak: 0.94, fadeOut: 0.06 }),
    await grab(cr('troll_03.ogg'), { maxSecs: 0.72, pitch: 0.72, drive: 1.6, peak: 0.94, fadeOut: 0.06 }),
  ],
  // Canto/richiamo Zampognaro (udibile da lontano)
  zampogna_canto: zampCanto,
  // Frantumazione ghiaccio uccisione (Ice breaking/shattering, IgnasD CC0)
  uccisione: [
    await grab(ice('LedasLuzta.ogg'), { maxSecs: 0.65, pitch: 1.0, peak: 0.92, fadeOut: 0.04 }),
    await grab(ice('LedasLuzta33.ogg'), { maxSecs: 0.72, pitch: 0.96, peak: 0.92, fadeOut: 0.04 }),
    await grab(ice('LedasLuzta4.ogg'), { maxSecs: 0.7, pitch: 1.04, peak: 0.92, fadeOut: 0.04 }),
  ],
  // Colpo sul corpo di ghiaccio (crepa breve, Ice breaking/shattering CC0)
  corpo: [
    await grab(ice('LedasLuzta2.ogg'), { maxSecs: 0.16, pitch: 1.25, peak: 0.9, fadeOut: 0.025 }),
    await grab(ice('LedasLuzta.ogg'), { maxSecs: 0.15, pitch: 1.4, peak: 0.9, fadeOut: 0.025 }),
    await grab(ice('LedasLuzta5.ogg'), { maxSecs: 0.16, pitch: 1.32, peak: 0.9, fadeOut: 0.025 }),
  ],
  // Colpo alla testa (cristallino vetro/ghiaccio, Glass Break Till Behrend CC0 + rubberduck glass)
  testa: [
    await grab('glass_breaking.wav', { maxSecs: 0.36, pitch: 1.35, hp: 0.04, peak: 0.92, fadeOut: 0.04 }),
    await grab(brk('bfh1_glass_hit_01.ogg'), { maxSecs: 0.32, pitch: 1.18, hp: 0.03, peak: 0.92, fadeOut: 0.04 }),
    await grab(brk('bfh1_glass_hit_02.ogg'), { maxSecs: 0.32, pitch: 1.25, hp: 0.03, peak: 0.92, fadeOut: 0.04 }),
  ],
  // Scricchiolio lucernario (Ice breaking/shattering CC0)
  scricchiolio: [
    await grab(ice('LedasLuzta5.ogg'), { maxSecs: 0.85, pitch: 0.78, peak: 0.9, fadeOut: 0.06 }),
    await grab(ice('LedasLuzta4.ogg'), { maxSecs: 0.85, pitch: 0.85, peak: 0.9, fadeOut: 0.06 }),
  ],
  // Strappo pannello barricata (75 CC0 breaking/falling/hit SFX, rubberduck CC0)
  strappo: [
    await grab(brk('bfh1_wood_breaking_01.ogg'), { maxSecs: 0.48, pitch: 0.95, peak: 0.92, fadeOut: 0.04 }),
    await grab(brk('bfh1_wood_breaking_02.ogg'), { maxSecs: 0.48, pitch: 0.9, peak: 0.92, fadeOut: 0.04 }),
    await grab(brk('bfh1_wood_breaking_03.ogg'), { maxSecs: 0.48, pitch: 1.0, peak: 0.92, fadeOut: 0.04 }),
  ],
};

await page.close();

for (const [k, v] of Object.entries(enemyBank)) bank.set(k, v);

const clips = [...bank.entries()].map(([nome, v]) => [nome, v.map((s) => s.length)] as const);
const all = [...bank.values()].flat();
const head = Buffer.from(JSON.stringify({ hz: RATE, clips }));
const pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
const pcm = Buffer.concat(all.map((s) => {
  const b = Buffer.alloc(s.length * 2);
  for (let i = 0; i < s.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s[i]!)) * 32767), i * 2);
  return b;
}));
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length + pad.length);
const total = Buffer.concat([size, head, pad, pcm]);
writeFileSync('assets/suoni.bin', total);
console.log(`Scritto assets/suoni.bin: ${(total.length / 1024).toFixed(1)} KB (${clips.length} categorie, ${all.length} clip)`);
console.table(Object.fromEntries(Object.entries(enemyBank).map(([n, v]) => [n, { varianti: v.length, durataS: +(v[0]!.length / RATE).toFixed(2) }])));
