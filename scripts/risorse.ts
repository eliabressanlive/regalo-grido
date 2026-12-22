// Riduce i materiali CC0 scaricati (elenco e indirizzi in ASSETS.md) ai quattro file di assets/.
// Serve solo per rifarli: node scripts/risorse.ts <cartella con i materiali>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHROME, Page } from './browser.ts';
import { bakeHand, POSES } from './mani.ts';

const raw = process.argv[2]!, src = (p: string) => join(raw, p);
mkdirSync('assets', { recursive: true });
const data = (p: string) => `data:image/${p.endsWith('png') ? 'png' : 'jpeg'};base64,${readFileSync(src(p)).toString('base64')}`;
const acg = (n: string) => ({ colore: `${n}/x/${n}_1K-JPG_Color.jpg`, rilievo: `${n}/x/${n}_1K-JPG_NormalGL.jpg`, ruvido: `${n}/x/${n}_1K-JPG_Roughness.jpg` });
const ph = (n: string) => ({ colore: `${n}/Diffuse.jpg`, rilievo: `${n}/nor_gl.jpg`, arm: `${n}/arm.jpg` });
/** Nell'ordine degli strati di `forme.ts`. `gira`: vena da mettere lungo la canna. */
const LAYERS: { colore: string; rilievo: string; ruvido?: string; arm?: string; nudo?: string; gira?: boolean }[] = [
  acg('Metal009'), acg('Metal027'), acg('Metal058A'), { ...acg('PaintedMetal004'), nudo: 'PaintedMetal004/x/PaintedMetal004_1K-JPG_Opacity.jpg' },
  ph('rusty_painted_metal'), { ...ph('black_walnut_veneer_01'), gira: true }, ph('brown_leather'), ph('knitted_fleece'),
];
const SPRITES = ['muzzle_01', 'muzzle_02', 'muzzle_03', 'muzzle_04', 'muzzle_05', 'smoke_01', 'smoke_04', 'smoke_07', 'spark_01', 'spark_06', 'star_06', 'star_08'];
const MP3 = { cartuccia: 'doppietta/x/ShotgunSounds/Shell in Chamber.mp3', cartucce: 'doppietta/x/ShotgunSounds/First Shell.mp3', pompa: 'doppietta/x/ShotgunSounds/Rack.mp3' };

// ---- Immagini: le riduce il browser, che sa leggere JPEG e scrivere WebP ----
const page = await new Page().open(CHROME!, 400, 300), blank = join(tmpdir(), 'regalo-grido-risorse.html');
writeFileSync(blank, '<script>window.prova={}</script>');
await page.load(`file:///${blank.replaceAll('\\', '/')}`);
await page.js(`window.px = async (url, n, turn) => { const i = new Image(); i.src = url; await i.decode(); const c = new OffscreenCanvas(n, n), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; if (turn) { g.translate(0, n); g.rotate(-Math.PI / 2); } g.drawImage(i, 0, 0, n, n); return g.getImageData(0, 0, n, n).data; };
window.N = 512; window.sheet = new OffscreenCanvas(N * 5, N * ${LAYERS.length}); window.sg = sheet.getContext('2d'); window.b64 = async (c, q) => { const b = await c.convertToBlob({ type: 'image/webp', quality: q }), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 30000) s += String.fromCharCode(...u.subarray(i, i + 30000)); return btoa(s); }; 0`);
for (const [k, l] of LAYERS.entries()) {
  // Colonne: colore neutro (media 0,5), normale x, normale y, ruvidità, metallo nudo. In grigio il WebP non impasta i canali.
  await page.js(`(async () => {
    const [c, r, q, m] = await Promise.all([px('${data(l.colore)}', N, ${!!l.gira}), px('${data(l.rilievo)}', N, ${!!l.gira}), px('${data(l.ruvido ?? l.arm!)}', N, ${!!l.gira}), ${l.nudo ? `px('${data(l.nudo)}', N, false)` : 'null'}]);
    const mean = [0, 0, 0]; let w = 0;
    for (let i = 0; i < c.length; i += 4) if (!m || m[i] < 40) { w++; for (let j = 0; j < 3; j++) mean[j] += c[i + j]; }
    const put = (col, f) => { const o = new ImageData(N, N); for (let i = 0; i < o.data.length; i += 4) { const v = f(i); for (let j = 0; j < 3; j++) o.data[i + j] = Array.isArray(v) ? v[j] : v; o.data[i + 3] = 255; } sg.putImageData(o, col * N, ${k} * N); };
    put(0, (i) => m && m[i] > 40 ? [128, 128, 128] : [0, 1, 2].map((j) => c[i + j] * 127.5 / (mean[j] / w)));
    put(1, (i) => ${l.gira ? '255 - r[i + 1]' : 'r[i]'}); put(2, (i) => ${l.gira ? 'r[i]' : 'r[i + 1]'}); put(3, (i) => q[i${l.arm ? ' + 1' : ''}]); put(4, (i) => m ? m[i] : ${l.arm && k === 4 ? 'q[i + 2]' : '0'});
  })()`);
}
writeFileSync('assets/superfici.webp', Buffer.from(await page.js('b64(sheet, 0.86)'), 'base64'));
await page.js(`window.at = new OffscreenCanvas(1024, 768); window.ag = at.getContext('2d'); ag.fillRect(0, 0, 1024, 768); 0`);
for (const [k, s] of SPRITES.entries()) await page.js(`(async () => { const i = new Image(); i.src = '${data(`particelle/x/PNG/${s}.png`)}'; await i.decode(); ag.drawImage(i, ${(k % 4) * 256}, ${Math.floor(k / 4) * 256}, 256, 256); })()`);
writeFileSync('assets/effetti.webp', Buffer.from(await page.js('b64(at, 0.8)'), 'base64'));

// ---- Suoni: ritagli brevi, mono, 44,1 kHz ----
const RATE = 44_100;
function wav(file: string): { rate: number; m: Float32Array } {
  const b = readFileSync(file);
  let o = 12, ch = 1, rate = RATE, bits = 16, d = b;
  while (o + 8 <= b.length) {
    const id = b.toString('latin1', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); rate = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === 'data') { d = b.subarray(o + 8, Math.min(b.length, o + 8 + n)); break; }
    o += 8 + n + (n & 1);
  }
  const w = bits / 8, m = new Float32Array(Math.floor(d.length / w / ch));
  for (let i = 0; i < m.length; i++) { let s = 0; for (let c = 0; c < ch; c++) { const p = (i * ch + c) * w; s += bits === 24 ? d.readIntLE(p, 3) / 8388608 : d.readInt16LE(p) / 32768; } m[i] = s / ch; }
  return { rate, m };
}
interface Cut { from: { rate: number; m: Float32Array }; at: number; secs: number; pitch?: number; tail?: number; drive?: number; peak?: number }
/** Ricampiona mediando, toglie il rimbombo sotto i 45 Hz, sfuma la coda e addensa. */
function cut({ from, at, secs, pitch = 1, tail = 0.2, drive = 1, peak = 0.95 }: Cut): Float32Array {
  const out = new Float32Array(Math.round(secs * RATE)), step = (from.rate / RATE) * pitch, first = Math.max(0, (at - 0.005) * from.rate), wide = Math.max(1, Math.round(step));
  let low = 0, max = 0;
  for (let i = 0; i < out.length; i++) {
    const p = first + i * step, k = Math.floor(p), f = p - k;
    let v = 0;
    for (let j = 0; j < wide; j++) v += (from.m[k + j] ?? 0) * (1 - f) + (from.m[k + j + 1] ?? 0) * f;
    v /= wide;
    low += (v - low) * 0.0064;
    out[i] = v - low;
    max = Math.max(max, Math.abs(out[i]!));
  }
  let top = 0;
  for (let i = 0; i < out.length; i++) { const t = i / RATE, left = (out.length - i) / RATE; out[i] = Math.tanh((out[i]! / max) * drive) * Math.min(1, t / 0.0008) * Math.exp(-Math.max(0, t - 0.03) / tail) * Math.min(1, left / 0.03); top = Math.max(top, Math.abs(out[i]!)); }
  return out.map((v) => (v * peak) / top);
}
const L = 'spari/x/Prepared SFX Library', load = new Map<string, { rate: number; m: Float32Array }>();
const rec = (p: string) => { let r = load.get(p); if (!r) load.set(p, r = wav(src(p))); return r; };
const shots = (file: string, times: number[], o: Omit<Cut, 'from' | 'at'>) => times.map((at) => cut({ from: rec(`${L}/${file}`), at, ...o }));
const click = (file: string, at: number, secs: number, o: Partial<Cut> = {}) => [cut({ from: rec(`ricariche/${file}`), at, secs, tail: 0.12, ...o })];
const decoded = async (p: string) => { const b = Buffer.from(await page.js(`(async () => { const a = new OfflineAudioContext(1, 44100, 44100), u = Uint8Array.from(atob('${readFileSync(src(p)).toString('base64')}'), (c) => c.charCodeAt(0)), d = (await a.decodeAudioData(u.buffer)).getChannelData(0), s = new Int16Array(d.length); for (let i = 0; i < d.length; i++) s[i] = Math.max(-1, Math.min(1, d[i])) * 32767; const v = new Uint8Array(s.buffer); let t = ''; for (let i = 0; i < v.length; i += 30000) t += String.fromCharCode(...v.subarray(i, i + 30000)); return btoa(t); })()`), 'base64'); return { rate: RATE, m: new Float32Array(new Int16Array(b.buffer, b.byteOffset, b.length / 2)).map((v) => v / 32768) }; };
const shell = await decoded(MP3.cartuccia), pump = await decoded(MP3.pompa), start = (s: { rate: number; m: Float32Array }) => { let p = 0; for (const v of s.m) p = Math.max(p, Math.abs(v)); return s.m.findIndex((v) => Math.abs(v) > p * 0.25) / s.rate; };
const bank: Record<string, Float32Array[]> = {
  fusibile: shots('Walther PPQ/X_39P.wav', [1.407, 6.444, 10.66], { secs: 0.62, tail: 0.13, drive: 2.2 }),
  schiaccianoci: [...shots('Nova/O_21P.wav', [0.431, 3.465], { secs: 1, tail: 0.24, drive: 2.8, pitch: 0.86 }), ...shots('Mossberg/N_30P.wav', [4.961], { secs: 1, tail: 0.24, drive: 2.8, pitch: 0.86 })],
  abete: [...shots('Marlin 336/I_22P.wav', [0.74, 7.004], { secs: 0.9, tail: 0.2, drive: 2.4 }), ...shots('Arisaka/E_25P.wav', [0.524], { secs: 0.9, tail: 0.2, drive: 2.4 })],
  sonaglio: shots('Carl Gustav M45/G_31P.wav', [0.31, 3.501, 6.728], { secs: 0.42, tail: 0.075, drive: 2.2, pitch: 1.08 }),
  trifase: [...shots('AR-15/D_32P.wav', [0.704, 5.647], { secs: 0.55, tail: 0.1, drive: 2.4, pitch: 0.94 }), ...shots('Savage 10 .300 Blackout/T_27P.wav', [0.951], { secs: 0.55, tail: 0.1, drive: 2.4 })],
  rivettatrice: shots('Ruger Mark III/R_35P.wav', [0.481, 4.483], { secs: 0.4, tail: 0.06, drive: 2, pitch: 0.7 }),
  'mag-fuori': click('reload.wav', 0.11, 0.3), 'mag-dentro': click('reload.wav', 0.607, 0.32), carrello: click('reload.wav', 1.041, 0.42, { tail: 0.2 }),
  'fucile-fuori': click('assaultriflereload1_0.wav', 0.271, 0.4), 'fucile-dentro': click('gunreload1.wav', 0.154, 0.36), otturatore: click('assaultriflereload1_0.wav', 1.046, 0.42, { tail: 0.2 }),
  'canne-apri': click('gunreload1.wav', 1.292, 0.28, { pitch: 0.8 }), 'canne-chiudi': click('shotguncock_0.wav', 0.055, 0.36, { pitch: 0.85, tail: 0.18 }), cartuccia: [cut({ from: shell, at: start(shell), secs: 0.3, tail: 0.14 })], leva: [cut({ from: pump, at: start(pump), secs: 0.4, tail: 0.2 })],
  vuoto: click('equipment_clicks3.wav', 2.186, 0.16, { tail: 0.05 }), scatto: click('equipment_clicks3.wav', 0.886, 0.2, { tail: 0.06 }), incastro: click('equipment_clicks3.wav', 3.733, 0.28), nastro: click('equipment_clicks3.wav', 6.408, 0.5, { tail: 0.3 }),
};
await page.close();
const clips = Object.entries(bank).map(([nome, v]) => [nome, v.map((s) => s.length)] as const), all = Object.values(bank).flat();
const head = Buffer.from(JSON.stringify({ hz: RATE, clips })), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
const pcm = Buffer.concat(all.map((s) => { const b = Buffer.alloc(s.length * 2); s.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2)); return b; }));
const size = Buffer.alloc(4); size.writeUInt32LE(head.length + pad.length);
writeFileSync('assets/suoni.bin', Buffer.concat([size, head, pad, pcm]));

// ---- Mani ----
const fbx = src('mani1/x/FPS ARMS RIG 1.fbx');
const hands = await Promise.all([bakeHand(fbx, 'R', [POSES.grilletto, POSES.premuto]), bakeHand(fbx, 'L', [POSES.sostegno, POSES.presa])]);
const q = (a: Float32Array, k: number) => Buffer.from(Int16Array.from(a, (v) => Math.round(v * k)).buffer);
const meta = Buffer.alloc(16); hands.forEach((h, k) => { meta.writeUInt32LE(h.rest.length / 3, k * 8); meta.writeUInt32LE(h.index.length, k * 8 + 4); });
// Decimi di millimetro nelle posizioni: sotto la soglia di ciò che si vede.
writeFileSync('assets/mani.bin', Buffer.concat([meta, ...hands.flatMap((h) => [...h.position.map((p) => q(p, 65536)), ...h.normal.map((n) => q(n, 32767)), q(h.rest, 65536), Buffer.from(h.index.buffer)])]));
console.table(Object.fromEntries(clips.map(([n, v]) => [n, { varianti: v.length, secondi: +(v[0]! / RATE).toFixed(2) }])));
