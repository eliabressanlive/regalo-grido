// Impacchetta i 12 suoni unici (ferita_<skin>, cade_<skin>) per le 6 skin giocabili dentro assets/suoni.bin
// preservando tutte le 38 categorie esistenti (armi, nemici, ambiente).
// Fonti CC0 OpenGameArt: HaelDB yelling sounds, AuraVoice female hurt grunts, rubberduck 75 CC0 breaking/falling/hit SFX, Kenney Digital SFX.
// Uso: node scripts/suoni-skin.ts
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readClips } from '../packages/client/audio.ts';
import { CHROME, Page } from './browser.ts';

const RATE = 44_100;
const SKIN_AUDIO = join(tmpdir(), 'skin-audio');
const ARMI_AUDIO = join(tmpdir(), 'armi-audio');

const SKIN_IDS = ['sandro', 'steve', 'michael', 'masterchief', 'mario', 'jinx'] as const;
const NEW_KEYS = new Set(SKIN_IDS.flatMap((id) => [`ferita_${id}`, `cade_${id}`]));

function findFile(root: string, name: string): string {
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.name === name) return full;
    }
  }
  throw new Error(`file audio non trovato: ${name} in ${root}`);
}

const existing = readFileSync('assets/suoni.bin');
const parsed = readClips(existing.buffer.slice(existing.byteOffset, existing.byteOffset + existing.byteLength) as ArrayBuffer);
if (parsed.hz !== RATE) throw new Error(`frequenza inattesa: ${parsed.hz}`);
const bank = new Map<string, Float32Array[]>();
for (const [name, list] of parsed.clips) {
  if (!NEW_KEYS.has(name)) bank.set(name, list);
}
console.log(`Preservate ${bank.size} categorie esistenti in assets/suoni.bin`);

if (!existsSync(join(SKIN_AUDIO, 'female_hurt.ogg'))) {
  execFileSync('curl.exe', ['-sL', '--max-time', '30', '-o', join(SKIN_AUDIO, 'female_hurt.ogg'), 'https://opengameart.org/sites/default/files/female_hurt_grunts_groans_1.ogg'], { stdio: 'inherit' });
}

const page = await new Page().open(CHROME!, 400, 300);
const blank = join(tmpdir(), 'skin-suoni.html');
writeFileSync(blank, '<script>window.prova={}</script>');
await page.load(`file:///${blank.replaceAll('\\', '/')}`);

const decodeRaw = async (file: string, maxSecs = 12): Promise<Float32Array> => {
  const b64 = readFileSync(file).toString('base64');
  const outB64 = await page.js(`(async () => {
    const bin = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0));
    const tmp = new OfflineAudioContext(1, ${RATE}, ${RATE});
    const decoded = await tmp.decodeAudioData(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
    const len = Math.min(decoded.length, Math.floor(decoded.sampleRate * ${maxSecs}));
    const targetLen = Math.max(1, Math.floor(len * (${RATE} / decoded.sampleRate)));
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

interface Opts { maxSecs: number; start?: number; pitch?: number; drive?: number; fadeOut?: number; peak?: number; layer?: Float32Array; layerGain?: number; layerDelay?: number }
function shape(raw: Float32Array, o: Opts): Float32Array {
  const from = Math.floor((o.start ?? 0) * RATE);
  const src0 = from > 0 ? raw.subarray(from) : raw;
  const pitch = o.pitch ?? 1;
  // trova inizio effettivo (sopra soglia)
  let pk0 = 0;
  for (let i = 0; i < Math.min(src0.length, RATE * 2); i++) pk0 = Math.max(pk0, Math.abs(src0[i]!));
  const thr = Math.max(0.015, pk0 * 0.08);
  let onset = 0;
  while (onset < src0.length - 100 && Math.abs(src0[onset]!) < thr) onset++;
  onset = Math.max(0, onset - Math.floor(RATE * 0.008));
  const avail = Math.max(1, src0.length - onset);
  const n = Math.max(Math.floor(RATE * 0.14), Math.min(Math.floor(o.maxSecs * RATE), Math.floor(avail / pitch)));
  const out = new Float32Array(n);
  const delay = Math.floor((o.layerDelay ?? 0) * RATE);
  const lg = o.layerGain ?? 0.5;
  for (let i = 0; i < n; i++) {
    const pos = onset + i * pitch;
    const i0 = Math.min(src0.length - 1, Math.floor(pos));
    const i1 = Math.min(src0.length - 1, i0 + 1);
    const f = pos - i0;
    let v = src0[i0]! * (1 - f) + src0[i1]! * f;
    if (o.layer && i >= delay && i - delay < o.layer.length) v += o.layer[i - delay]! * lg;
    out[i] = v;
  }
  const drive = o.drive ?? 1.2;
  const fade = Math.min(n, Math.floor((o.fadeOut ?? 0.14) * RATE));
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    let v = Math.tanh(out[i]! * drive) / Math.tanh(drive);
    if (i < 120) v *= i / 120;
    if (i > n - fade) { const k = (n - i) / fade; v *= k * k; }
    out[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  const target = o.peak ?? 0.88;
  for (let i = 0; i < n; i++) out[i] = Math.max(-0.98, Math.min(0.98, out[i]! * (target / peak)));
  return out;
}

/** Sintetizza un breve tono retro/scudo (da sovrapporre alle riprese CC0). */
function synth(secs: number, fn: (t: number) => number): Float32Array {
  const n = Math.floor(secs * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / RATE);
  return out;
}

const yell = (n: string) => findFile(join(SKIN_AUDIO, 'yelling'), n);
const bfh = (n: string) => findFile(join(SKIN_AUDIO, 'bfh'), n);
const kd = (n: string) => findFile(join(ARMI_AUDIO, 'kenney_digital'), n);

const [
  g1, g4, g5,
  y1, y4, y6, y21,
  whit1, wbrk1,
  fall1, fall3,
  mhit1, mfall1,
  ghit1, gbrk1,
  kHighDown, kJump1,
  femRaw,
] = await Promise.all([
  decodeRaw(yell('3grunt1.wav'), 1.5),
  decodeRaw(yell('3grunt4.wav'), 1.5),
  decodeRaw(yell('3grunt5.wav'), 1.5),
  decodeRaw(yell('yell1.wav'), 2.0),
  decodeRaw(yell('1yell4.wav'), 2.0),
  decodeRaw(yell('yell6.wav'), 2.0),
  decodeRaw(yell('2yell1.wav'), 1.5),
  decodeRaw(bfh('bfh1_wood_hit_01.ogg'), 1.0),
  decodeRaw(bfh('bfh1_wood_breaking_01.ogg'), 1.5),
  decodeRaw(bfh('bfh1_falling_01.ogg'), 1.5),
  decodeRaw(bfh('bfh1_falling_03.ogg'), 1.5),
  decodeRaw(bfh('bfh1_metal_hit_01.ogg'), 1.0),
  decodeRaw(bfh('bfh1_metal_falling_01.ogg'), 1.5),
  decodeRaw(bfh('bfh1_glass_hit_01.ogg'), 1.0),
  decodeRaw(bfh('bfh1_glass_breaking_01.ogg'), 1.5),
  decodeRaw(kd('highDown.mp3'), 1.0),
  decodeRaw(kd('phaseJump1.mp3'), 0.8),
  decodeRaw(join(SKIN_AUDIO, 'female_hurt.ogg'), 16.0),
]);
await page.close();

// Estrae segmenti vocali distinti da female_hurt.ogg (Jinx)
function findFemSegments(raw: Float32Array): number[] {
  const starts: number[] = [];
  const win = Math.floor(RATE * 0.05);
  let silent = true;
  for (let i = 0; i < raw.length - win; i += win) {
    let e = 0;
    for (let k = 0; k < win; k++) e += raw[i + k]! ** 2;
    const rms = Math.sqrt(e / win);
    if (silent && rms > 0.05) { starts.push(i / RATE); silent = false; }
    else if (!silent && rms < 0.015) silent = true;
  }
  return starts;
}
const femSegs = findFemSegments(femRaw);
console.log('Segmenti vocali femminili trovati:', femSegs.length, femSegs.slice(0, 8).map((v) => +v.toFixed(2)));
const femAt = (idx: number) => femSegs[idx % Math.max(1, femSegs.length)] ?? 0;

// Layer unici per Master Chief (shield alarm) e Mario (retro drop)
const shieldCrack = synth(0.45, (t) => Math.sin(2 * Math.PI * (1200 - t * 900) * t) * Math.exp(-t * 9) * 0.55);
const shieldDown = synth(0.85, (t) => {
  const beep = ((t * 5) % 1) < 0.45 ? 1 : 0.1;
  return (Math.sin(2 * Math.PI * 920 * t) * 0.35 + Math.sin(2 * Math.PI * 460 * t) * 0.25) * beep * Math.exp(-t * 2.2);
});
const marioTumble = synth(0.85, (t) => {
  const notes = [587, 523, 440, 349, 294, 220];
  const k = Math.min(notes.length - 1, Math.floor(t / 0.11));
  const lt = t - k * 0.11;
  return Math.sin(2 * Math.PI * notes[k]! * t) * Math.exp(-lt * 10) * 0.55;
});

// 12 categorie uniche (1 variante compatta ciascuna: main.ts applica già variazione di pitch)
bank.set('ferita_sandro', [shape(g1, { maxSecs: 0.36, pitch: 1.0, drive: 1.5, layer: fall1, layerGain: 0.22 })]);
bank.set('cade_sandro', [shape(y1, { maxSecs: 0.78, pitch: 0.94, drive: 1.8, layer: fall1, layerGain: 0.55, layerDelay: 0.14 })]);

bank.set('ferita_steve', [shape(whit1, { maxSecs: 0.30, pitch: 1.08, drive: 2.2, layer: g4, layerGain: 0.45 })]);
bank.set('cade_steve', [shape(wbrk1, { maxSecs: 0.70, pitch: 0.92, drive: 2.1, layer: fall3, layerGain: 0.5, layerDelay: 0.06 })]);

bank.set('ferita_michael', [shape(y21, { maxSecs: 0.34, pitch: 1.48, drive: 1.6, layer: kHighDown, layerGain: 0.16 })]);
bank.set('cade_michael', [shape(y4, { maxSecs: 0.78, pitch: 1.42, drive: 1.7, layer: kHighDown, layerGain: 0.35, layerDelay: 0.10 })]);

bank.set('ferita_masterchief', [shape(mhit1, { maxSecs: 0.36, pitch: 0.92, drive: 1.9, layer: shieldCrack, layerGain: 0.65 })]);
bank.set('cade_masterchief', [shape(mfall1, { maxSecs: 0.78, pitch: 0.82, drive: 2.0, layer: shieldDown, layerGain: 0.72, layerDelay: 0.05 })]);

bank.set('ferita_mario', [shape(g5, { maxSecs: 0.32, pitch: 1.36, drive: 1.6, layer: kJump1, layerGain: 0.3 })]);
bank.set('cade_mario', [shape(y6, { maxSecs: 0.76, pitch: 1.32, drive: 1.6, layer: marioTumble, layerGain: 0.62, layerDelay: 0.06 })]);

bank.set('ferita_jinx', [shape(femRaw, { start: femAt(0), maxSecs: 0.36, pitch: 1.14, drive: 1.7, layer: ghit1, layerGain: 0.22 })]);
bank.set('cade_jinx', [shape(femRaw, { start: femAt(2), maxSecs: 0.78, pitch: 1.08, drive: 1.9, layer: gbrk1, layerGain: 0.45, layerDelay: 0.06 })]);

// Impacchetta suoni.bin nello stesso formato di readClips
const entries = [...bank.entries()];
const headerObj = { hz: RATE, clips: entries.map(([name, list]) => [name, list.map((a) => a.length)]) };
const headBuf0 = Buffer.from(JSON.stringify(headerObj));
const headPad = (4 - (headBuf0.length % 4)) % 4;
const headBuf = headPad ? Buffer.concat([headBuf0, Buffer.alloc(headPad, 32)]) : headBuf0;
const sizeBuf = Buffer.alloc(4);
sizeBuf.writeUInt32LE(headBuf.length, 0);
const pcmChunks: Buffer[] = [];
for (const [, list] of entries) for (const arr of list) {
  const i16 = new Int16Array(arr.length);
  for (let i = 0; i < arr.length; i++) i16[i] = Math.max(-32767, Math.min(32767, Math.round(arr[i]! * 32767)));
  pcmChunks.push(Buffer.from(i16.buffer));
}
const out = Buffer.concat([sizeBuf, headBuf, ...pcmChunks]);
writeFileSync('assets/suoni.bin', out);
console.log(`Scritto assets/suoni.bin: ${entries.length} categorie, ${(out.length / 1024).toFixed(1)} KB`);
