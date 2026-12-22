// Scarica/legge i modelli CC0 Quaternius delle 5 nuove armi fotovoltaiche (+ razzo) in assets/armi-extra.bin
// e impacchetta i relativi suoni CC0 OpenGameArt/Kenney/rubberduck dentro assets/suoni.bin preservando tutto il resto.
// Uso: node scripts/armi-risorse.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { readClips } from '../packages/client/audio.ts';
import { CHROME, Page } from './browser.ts';

const GLB_DIR = join(tmpdir(), 'armi-dl');
const AUDIO_DIR = join(tmpdir(), 'armi-audio');
const GLB_BASE = 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb/modular_sci_fi_guns_pack/';
const RATE = 44_100;
mkdirSync(GLB_DIR, { recursive: true });
mkdirSync(AUDIO_DIR, { recursive: true });

// ---- 1. Modelli 3D CC0 Quaternius -> assets/armi-extra.bin ----
function ensureGlb(file: string): string {
  const full = join(GLB_DIR, file);
  if (!existsSync(full) || readFileSync(full).length < 100) {
    execFileSync('curl.exe', ['-sL', '--max-time', '30', '-A', 'regalo-grido/1.0', '-o', full, GLB_BASE + file], { stdio: 'inherit' });
  }
  return full;
}

interface GlbData { json: any; bin: Buffer }
function loadGlb(file: string): GlbData {
  const buf = readFileSync(ensureGlb(file));
  const jlen = buf.readUInt32LE(12);
  return { json: JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8')), bin: buf.subarray(28 + jlen) };
}

function readAcc(glb: GlbData, idx: number): { count: number; data: Float32Array } {
  const a = glb.json.accessors[idx];
  const v = glb.json.bufferViews[a.bufferView];
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type as 'VEC3']!;
  const bytes = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType as 5126]!;
  const stride = v.byteStride ?? bytes * size;
  const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) {
    const o = at + i * stride + k * bytes;
    out[i * size + k] = bytes === 4
      ? (a.componentType === 5126 ? glb.bin.readFloatLE(o) : glb.bin.readUInt32LE(o))
      : bytes === 2 ? glb.bin.readUInt16LE(o) : glb.bin[o]!;
  }
  return { count: a.count, data: out };
}

function nodeLocalMat(n: any): Matrix4 {
  if (n.matrix) return new Matrix4().fromArray(n.matrix);
  return new Matrix4().compose(
    new Vector3(...(n.translation ?? [0, 0, 0])),
    new Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
    new Vector3(...(n.scale ?? [1, 1, 1])),
  );
}

// Mappa materiale GLB -> indice (0: Black, 1: Grey, 2: White, 3: Main)
const matIdx = (name = ''): number => {
  const n = name.toLowerCase();
  if (n.includes('black')) return 0;
  if (n.includes('grey') || n.includes('gray')) return 1;
  if (n.includes('white')) return 2;
  return 3;
};

interface Extracted { nome: string; v: number; pos: Float32Array; nor: Float32Array; mat: Uint8Array }

/** Estrae un GLB orientandolo con la canna lungo -Z, scalato a lunghezza `length` metri e centrato in X,Y,Z. */
function extractWeapon(nome: string, file: string, length: number, skipMesh?: string): Extracted {
  const glb = loadGlb(file);
  const nodes: any[] = glb.json.nodes;
  const parents = new Map<number, number>();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c: number) => parents.set(c, i)));
  const cache: (Matrix4 | undefined)[] = new Array(nodes.length);
  const world = (i: number): Matrix4 => cache[i] ??= parents.has(i) ? world(parents.get(i)!).clone().multiply(nodeLocalMat(nodes[i])) : nodeLocalMat(nodes[i]);
  // Ruota +90° attorno a Y: +X (canna nei pack Quaternius) diventa -Z.
  const rot = new Matrix4().makeRotationY(Math.PI / 2);

  const pos: number[] = [], nor: number[] = [], mat: number[] = [];
  const v = new Vector3(), k = new Vector3();
  for (let ni = 0; ni < nodes.length; ni++) {
    const node = nodes[ni];
    if (node.mesh === undefined) continue;
    if (skipMesh && node.name?.toLowerCase().includes(skipMesh)) continue;
    const wm = rot.clone().multiply(world(ni));
    const nm = new Matrix3().getNormalMatrix(wm);
    for (const p of glb.json.meshes[node.mesh].primitives) {
      const mName = glb.json.materials?.[p.material]?.name ?? '';
      const mId = matIdx(mName);
      const pa = readAcc(glb, p.attributes.POSITION);
      const na = readAcc(glb, p.attributes.NORMAL);
      const ia = readAcc(glb, p.indices);
      for (let i = 0; i < ia.count; i++) {
        const vi = Math.round(ia.data[i]!);
        v.set(pa.data[vi * 3]!, pa.data[vi * 3 + 1]!, pa.data[vi * 3 + 2]!).applyMatrix4(wm);
        k.set(na.data[vi * 3]!, na.data[vi * 3 + 1]!, na.data[vi * 3 + 2]!).applyMatrix3(nm).normalize();
        pos.push(v.x, v.y, v.z);
        nor.push(k.x, k.y, k.z);
        mat.push(mId);
      }
    }
  }
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) {
    min[c] = Math.min(min[c]!, pos[i + c]!);
    max[c] = Math.max(max[c]!, pos[i + c]!);
  }
  const spanZ = (max[2]! - min[2]!) || 1;
  const s = length / spanZ;
  const mid = [(min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2];
  const fPos = new Float32Array(pos.length);
  const fNor = new Float32Array(nor.length);
  for (let i = 0; i < pos.length; i += 3) {
    fPos[i] = (pos[i]! - mid[0]!) * s;
    fPos[i + 1] = (pos[i + 1]! - mid[1]!) * s;
    fPos[i + 2] = (pos[i + 2]! - mid[2]!) * s;
    fNor[i] = nor[i]!; fNor[i + 1] = nor[i + 1]!; fNor[i + 2] = nor[i + 2]!;
  }
  return { nome, v: fPos.length / 3, pos: fPos, nor: fNor, mat: new Uint8Array(mat) };
}

const models: Extracted[] = [
  extractWeapon('eliolancia', 'Grenade_1.glb', 0.68),
  extractWeapon('x-razzo', 'Grenade.glb', 0.28),
  extractWeapon('fotone', 'Pistol_2.glb', 0.30),
  extractWeapon('eliostato', 'Sniper_1.glb', 0.90),
  extractWeapon('arco', 'AR_5.glb', 0.62),
  extractWeapon('accumulatore', 'AR_6.glb', 0.68),
];

const parts: Buffer[] = [];
const pushPad = (buf: Buffer) => { parts.push(buf); const pad = (4 - (buf.length % 4)) % 4; if (pad) parts.push(Buffer.alloc(pad)); };
for (const m of models) {
  pushPad(Buffer.from(m.pos.buffer, m.pos.byteOffset, m.pos.byteLength));
  pushPad(Buffer.from(m.nor.buffer, m.nor.byteOffset, m.nor.byteLength));
  pushPad(Buffer.from(m.mat.buffer, m.mat.byteOffset, m.mat.byteLength));
}
const headJson = Buffer.from(JSON.stringify({ modelli: models.map((m) => ({ nome: m.nome, v: m.v })) }));
const padLen = (4 - (headJson.length % 4)) % 4;
const sizeBuf = Buffer.alloc(4);
sizeBuf.writeUInt32LE(headJson.length + padLen);
writeFileSync('assets/armi-extra.bin', Buffer.concat([sizeBuf, headJson, Buffer.alloc(padLen, 32), ...parts]));
console.log('assets/armi-extra.bin scritto:', models.map((m) => `${m.nome}:${m.v / 3}tri`).join(', '));

// ---- 2. Suoni CC0 OpenGameArt/Kenney/rubberduck -> assets/suoni.bin ----
const NEW_KEYS = new Set(['eliolancia', 'fotone', 'eliostato', 'arco', 'accumulatore']);
const existing = readFileSync('assets/suoni.bin');
const parsed = readClips(existing.buffer.slice(existing.byteOffset, existing.byteOffset + existing.byteLength) as ArrayBuffer);
if (parsed.hz !== RATE) throw new Error(`frequenza inattesa: ${parsed.hz}`);
const bank = new Map<string, Float32Array[]>();
for (const [name, list] of parsed.clips) {
  if (!NEW_KEYS.has(name)) bank.set(name, list);
}
console.log(`Preservate ${bank.size} categorie esistenti in assets/suoni.bin`);

const page = await new Page().open(CHROME!, 400, 300);
const blank = join(tmpdir(), 'armi-suoni.html');
writeFileSync(blank, '<script>window.prova={}</script>');
await page.load(`file:///${blank.replaceAll('\\', '/')}`);

const decodeRaw = async (file: string, maxSecs = 4): Promise<Float32Array> => {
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

interface TrimOpts {
  maxSecs: number;
  pitch?: number;
  drive?: number;
  hp?: number;
  lp?: number;
  fadeOut?: number;
  peak?: number;
  layer?: Float32Array;
  layerPitch?: number;
  layerGain?: number;
}

function processClip(input: Float32Array, o: TrimOpts): Float32Array {
  const pitch = o.pitch ?? 1;
  let maxAbs = 1e-6;
  for (let i = 0; i < input.length; i++) maxAbs = Math.max(maxAbs, Math.abs(input[i]!));
  // Attacco immediato (< 12 ms per test:suoni): taglia eventuale silenzio iniziale
  const idx = input.findIndex((v) => Math.abs(v) > maxAbs * 0.14);
  const from = Math.max(0, (idx >= 0 ? idx : 0) - Math.floor(RATE * 0.001));
  const avail = Math.max(1, Math.floor((input.length - from) / pitch));
  const len = Math.min(avail, Math.floor(o.maxSecs * RATE));
  const out = new Float32Array(len);
  let lpY = 0, hpY = 0;
  const lPitch = o.layerPitch ?? 1;
  const lGain = o.layerGain ?? 0.5;
  for (let i = 0; i < len; i++) {
    const pos = from + i * pitch;
    const k = Math.floor(pos);
    const f = pos - k;
    let v = (input[k] ?? 0) * (1 - f) + (input[k + 1] ?? 0) * f;
    if (o.layer) {
      const lp = i * lPitch;
      const lk = Math.floor(lp);
      const lf = lp - lk;
      v += ((o.layer[lk] ?? 0) * (1 - lf) + (o.layer[lk + 1] ?? 0) * lf) * lGain;
    }
    if (o.hp) { hpY += (v - hpY) * o.hp; v -= hpY; }
    if (o.lp) { lpY += (v - lpY) * o.lp; v = lpY; }
    out[i] = v;
  }
  let top = 1e-6;
  for (let i = 0; i < len; i++) top = Math.max(top, Math.abs(out[i]!));
  const drive = o.drive ?? 1.4;
  const fo = Math.max(1, Math.floor((o.fadeOut ?? 0.08) * RATE));
  let top2 = 1e-6;
  for (let i = 0; i < len; i++) {
    let v = out[i]! / top;
    v = Math.tanh(v * drive) / Math.tanh(drive);
    const tail = Math.min(1, (len - 1 - i) / fo);
    out[i] = v * tail * tail;
    top2 = Math.max(top2, Math.abs(out[i]!));
  }
  const target = o.peak ?? 0.94;
  for (let i = 0; i < len; i++) out[i] = (out[i]! * target) / top2;
  return out;
}

const kDir = 'kenney_digital';
const rDir = 'rubberduck_100';
const kd = async (f: string) => {
  const direct = join(AUDIO_DIR, f);
  const sub = join(AUDIO_DIR, kDir, f);
  const nested = join(AUDIO_DIR, kDir, 'Audio', f);
  return decodeRaw(existsSync(direct) ? direct : existsSync(sub) ? sub : nested, 3);
};
const rd = async (f: string) => {
  const sub = join(AUDIO_DIR, rDir, f);
  const nested = join(AUDIO_DIR, rDir, '100-CC0-SFX', f);
  return decodeRaw(existsSync(sub) ? sub : nested, 3);
};

const expOgg = await rd('explosion.ogg');
const expWav = await decodeRaw(join(AUDIO_DIR, 'explosion.wav'), 3);
const shot01 = await rd('shot_01.ogg');
const shot02 = await rd('shot_02.ogg');
const slam01 = await rd('slam_01.ogg');
const hit01 = await rd('hit_01.ogg');
const hit02 = await rd('hit_02.ogg');
const metal01 = await rd('metal_01.ogg');
const laser2 = await decodeRaw(join(AUDIO_DIR, 'laser2.wav'), 2);
const laser8 = await decodeRaw(join(AUDIO_DIR, 'laser8.wav'), 2);
const kLaser1 = await kd('laser1.mp3');
const kLaser4 = await kd('laser4.mp3');
const kLaser7 = await kd('laser7.mp3');
const kZap1 = await kd('zap1.mp3');
const kZap2 = await kd('zap2.mp3');
const kTrash2 = await kd('spaceTrash2.mp3');
const kPhaser1 = await kd('phaserDown1.mp3');

const weaponBank: Record<string, Float32Array[]> = {
  // Lanciarazzi FV: tonfo esplosivo + sfiato propulsore energetico
  eliolancia: [
    processClip(expOgg, { maxSecs: 0.72, pitch: 0.85, drive: 2.2, lp: 0.35, layer: slam01, layerPitch: 0.7, layerGain: 0.65 }),
    processClip(expWav, { maxSecs: 0.72, pitch: 0.92, drive: 2.0, lp: 0.38, layer: kTrash2, layerPitch: 0.55, layerGain: 0.4 }),
    processClip(shot01, { maxSecs: 0.68, pitch: 0.58, drive: 2.4, lp: 0.3, layer: expOgg, layerPitch: 0.8, layerGain: 0.75 }),
  ],
  // Pistola gamma: impulso laser acuto + eco plasma
  fotone: [
    processClip(laser2, { maxSecs: 0.34, pitch: 1.08, drive: 1.9, layer: kLaser4, layerPitch: 0.92, layerGain: 0.55 }),
    processClip(laser8, { maxSecs: 0.34, pitch: 0.96, drive: 2.0, layer: kPhaser1, layerPitch: 1.15, layerGain: 0.45 }),
    processClip(kLaser7, { maxSecs: 0.32, pitch: 0.88, drive: 2.1, layer: shot02, layerPitch: 1.35, layerGain: 0.5 }),
  ],
  // Fucile da cecchino solare: frustata supersonica + condensatore scaricato
  eliostato: [
    processClip(shot01, { maxSecs: 0.6, pitch: 0.72, drive: 2.4, layer: metal01, layerPitch: 0.9, layerGain: 0.4 }),
    processClip(shot02, { maxSecs: 0.6, pitch: 0.78, drive: 2.3, layer: expWav, layerPitch: 1.1, layerGain: 0.55 }),
    processClip(slam01, { maxSecs: 0.58, pitch: 1.05, drive: 2.2, layer: laser2, layerPitch: 0.7, layerGain: 0.45 }),
  ],
  // Fucile ad arco voltaico: scarica elettrica nitida
  arco: [
    processClip(kZap1, { maxSecs: 0.28, pitch: 1.1, drive: 2.1, layer: hit01, layerPitch: 1.4, layerGain: 0.4 }),
    processClip(kZap2, { maxSecs: 0.28, pitch: 0.95, drive: 2.2, layer: kLaser1, layerPitch: 1.25, layerGain: 0.45 }),
    processClip(kLaser4, { maxSecs: 0.26, pitch: 1.3, drive: 2.3, layer: kZap1, layerPitch: 0.9, layerGain: 0.5 }),
  ],
  // Mitragliatrice rotante BESS: colpo rapido meccanico-energetico
  accumulatore: [
    processClip(hit02, { maxSecs: 0.22, pitch: 1.2, drive: 2.2, layer: kLaser1, layerPitch: 1.4, layerGain: 0.45 }),
    processClip(hit01, { maxSecs: 0.22, pitch: 1.1, drive: 2.2, layer: shot02, layerPitch: 1.5, layerGain: 0.45 }),
    processClip(metal01, { maxSecs: 0.22, pitch: 1.35, drive: 2.1, layer: kZap2, layerPitch: 1.2, layerGain: 0.4 }),
  ],
};

for (const [k, v] of Object.entries(weaponBank)) bank.set(k, v);

// Scrive assets/suoni.bin
const clipsMeta: [string, number[]][] = [];
const pcmParts: Buffer[] = [];
for (const [name, list] of bank) {
  clipsMeta.push([name, list.map((a) => a.length)]);
  for (const a of list) {
    const i16 = new Int16Array(a.length);
    for (let i = 0; i < a.length; i++) i16[i] = Math.max(-32768, Math.min(32767, Math.round(a[i]! * 32767)));
    pcmParts.push(Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength));
  }
}
const sHead = Buffer.from(JSON.stringify({ hz: RATE, clips: clipsMeta }));
const sSize = Buffer.alloc(4);
sSize.writeUInt32LE(sHead.length);
writeFileSync('assets/suoni.bin', Buffer.concat([sSize, sHead, ...pcmParts]));
console.log('assets/suoni.bin aggiornato:', bank.size, 'categorie');
await page.close();
