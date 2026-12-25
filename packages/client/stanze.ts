// La sede ferma: carica dist/stanze.bin e i fogli delle superfici, e la disegna con un solo programma di luce.
// Neon, luce d'accento, torcia, albero, riflessi della stanza, ombre di contatto, neve e brina: tutto calcolato, nessuna luce di Three.js.
import { BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture, DoubleSide, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoColorSpace, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, ShaderMaterial, Sphere, SRGBColorSpace, Texture, Vector3, type IUniform, type PixelFormat } from 'three';
import { GROUND, RAFTER } from '../sim/mappa.ts';

const SIZE = 512, SUPS = 26, PAGES = 27;
/** Numeri per stanza in `rooms`, nell'ordine scritto da scripts/stanze.ts. */
export const ROOM = 24;

interface MeshInfo { nome: string; n: number; t: number; /** indici da disegnare da lontano e da molto lontano */ far: [number, number]; c: [number, number, number]; size: number; /** metà dell'ingombro */ half: [number, number, number]; cut: boolean }
export interface Site {
  meshes: { info: MeshInfo; geometry: BufferGeometry }[]; bulbs: Float32Array; hues: [number, number, number][]; rooms: Float32Array; count: number;
  textures: Record<'tNoise' | 'tRoom' | 'tGround' | 'tSup' | 'tRel' | 'tObj' | 'tCut', IUniform>; gain: Float32Array;
}

const image = async (url: string, alpha: 'none' | 'premultiply' = 'none') => createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: alpha });

export async function loadSite(): Promise<Site> {
  const [bin, s0, s1, ob, cut] = await Promise.all([fetch('/stanze.bin').then((r) => r.arrayBuffer()), image('/stanze-0.webp'), image('/stanze-1.webp'), image('/oggetti.webp'), image('/ritagli.webp', 'premultiply')]);
  const head = new DataView(bin).getUint32(0, true), info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, head))) as { meshes: MeshInfo[]; bulbs: number; rooms: number; ground: number; hues: [number, number, number][] };
  let at = 4 + head;
  const skip = (bytes: number) => { const from = at; at += bytes + ((4 - (bytes % 4)) % 4); return from; };
  const meshes = info.meshes.map((m) => {
    const g = new BufferGeometry(), set = (name: string, a: Int16Array | Int8Array | Uint8Array, k: number, normalized: boolean) => g.setAttribute(name, new BufferAttribute(a, k, normalized).onUpload(drop));
    set('position', new Int16Array(bin, skip(m.n * 8), m.n * 4), 4, true);
    set('nor', new Int8Array(bin, skip(m.n * 4), m.n * 4), 4, true);
    set('tint', new Uint8Array(bin, skip(m.n * 4), m.n * 4), 4, true);
    set('kind', new Uint8Array(bin, skip(m.n * 4), m.n * 4), 4, false);
    set('uv', new Int16Array(bin, skip(m.n * 4), m.n * 2), 2, true);
    g.setIndex(new BufferAttribute(m.n > 65535 ? new Uint32Array(bin, skip(m.t * 4), m.t) : new Uint16Array(bin, skip(m.t * 2), m.t), 1).onUpload(drop));
    g.boundingSphere = new Sphere(new Vector3(), Math.hypot(...m.half) / m.size); // le posizioni stanno tra -1 e 1
    return { info: m, geometry: g };
  });
  const bulbs = new Float32Array(bin.slice(at, at + info.bulbs * 4)); skip(info.bulbs * 4);
  const rooms = new Float32Array(bin.slice(at, at + info.rooms * ROOM * 4)); skip(info.rooms * ROOM * 4);
  const G = info.ground, rgb = new Uint8Array(bin, at, G * G * 3), soil = new Uint8Array(G * G * 4);
  for (let i = 0, o = 0; o < soil.length; i += 3, o += 4) { soil[o] = rgb[i]!; soil[o + 1] = rgb[i + 1]!; soil[o + 2] = rgb[i + 2]!; soil[o + 3] = 255; }

  // I fogli hanno una riga per strato: colore, poi normale x, normale y e ruvidità in grigio.
  const col = new Uint8Array(SIZE * SIZE * SUPS * 4), rel = new Uint8Array(SIZE * SIZE * SUPS * 2), obj = new Uint8Array(SIZE * SIZE * PAGES * 4), gain = new Float32Array(SUPS * 3);
  const strip = (sheet: ImageBitmap, cols: number) => { const g = new OffscreenCanvas(SIZE * cols, SIZE).getContext('2d', { willReadFrequently: true })!; return (row: number) => { g.drawImage(sheet, 0, -row * SIZE); return g.getImageData(0, 0, SIZE * cols, SIZE).data; }; };
  const halves = [strip(s0, 4), strip(s1, 4)], pages = strip(ob, 2);
  for (let k = 0; k < SUPS; k++) {
    const s = halves[k < 13 ? 0 : 1]!(k % 13), sum = [0, 0, 0];
    let o = k * SIZE * SIZE * 4, p = k * SIZE * SIZE * 2;
    for (let y = 0; y < SIZE; y++) for (let x = 0, i = y * SIZE * 16; x < SIZE; x++, i += 4, o += 4, p += 2) {
      col[o] = s[i]!; col[o + 1] = s[i + 1]!; col[o + 2] = s[i + 2]!; col[o + 3] = s[i + SIZE * 12]!;
      rel[p] = s[i + SIZE * 4]!; rel[p + 1] = s[i + SIZE * 8]!;
      if ((x & 7) === 3) for (let c = 0; c < 3; c++) sum[c]! += (s[i + c]! / 255) ** 2;
    }
    for (let c = 0; c < 3; c++) gain[k * 3 + c] = (SIZE * SIZE) / 8 / Math.max(sum[c]!, 1);
  }
  for (let k = 0; k < PAGES; k++) {
    const s = pages(k);
    let o = k * SIZE * SIZE * 4;
    for (let y = 0; y < SIZE; y++) for (let x = 0, i = y * SIZE * 8; x < SIZE; x++, i += 4, o += 4) { obj[o] = s[i]!; obj[o + 1] = s[i + 1]!; obj[o + 2] = s[i + 2]!; obj[o + 3] = s[i + SIZE * 4]!; }
  }
  for (const b of [s0, s1, ob]) b.close();
  const stack = (d: Uint8Array, n: number, format: PixelFormat) => {
    const t = new DataArrayTexture(d as Uint8Array<ArrayBuffer>, SIZE, SIZE, n);
    t.format = format; t.colorSpace = NoColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.unpackAlignment = 1; t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null as never; };
    return t;
  };
  const tRoom = new DataTexture(rooms, ROOM / 4, info.rooms, RGBAFormat, FloatType);
  tRoom.minFilter = tRoom.magFilter = NearestFilter; tRoom.needsUpdate = true;
  const tGround = new DataTexture(soil, G, G, RGBAFormat);
  tGround.minFilter = tGround.magFilter = LinearFilter; tGround.needsUpdate = true;
  const tCut = new Texture(cut);
  tCut.colorSpace = SRGBColorSpace; tCut.flipY = false; tCut.generateMipmaps = true; tCut.minFilter = LinearMipmapLinearFilter; tCut.anisotropy = 2; tCut.needsUpdate = true;
  const tNoise = new DataTexture(new Uint8Array(65536).map((_, i) => { const x = Math.sin(i * 12.9898 + (i >> 8) * 78.233) * 43758.5453; return (x - Math.floor(x)) * 256; }), 256, 256, RedFormat);
  tNoise.wrapS = tNoise.wrapT = RepeatWrapping; tNoise.minFilter = tNoise.magFilter = LinearFilter; tNoise.unpackAlignment = 1; tNoise.needsUpdate = true;
  const v = (value: unknown) => ({ value });
  return { meshes, bulbs, hues: info.hues, rooms, count: info.rooms, gain, textures: { tNoise: v(tNoise), tRoom: v(tRoom), tGround: v(tGround), tSup: v(stack(col, SUPS, RGBAFormat)), tRel: v(stack(rel, SUPS, RGFormat)), tObj: v(stack(obj, PAGES, RGBAFormat)), tCut: v(tCut) } };
}
/** Una volta sulla scheda grafica, la copia in memoria non serve più. */
function drop(this: BufferAttribute): void { this.array = null as never; }

/** Un pezzo della sede, al suo posto. La quota si può spostare con `matrix.elements[13]`. */
export function siteMesh(m: Site['meshes'][number], mat: ShaderMaterial): Mesh {
  const mesh = new Mesh(m.geometry, mat);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeScale(m.info.size, m.info.size, m.info.size).setPosition(...m.info.c);
  mesh.matrixWorldNeedsUpdate = true;
  mesh.frustumCulled = false; // ci pensano i portali
  return mesh;
}

const VERT = (rooms: number) => /* glsl */ `
attribute vec4 nor, tint, kind;
uniform highp sampler2D tRoom; uniform float uPow[${rooms}], uHere;
varying vec3 vP; varying vec4 vN; varying vec4 vT; varying vec2 vU;
flat varying vec4 fL, fLC, fA, fAC, fB, fE, fK;
#ifndef RITAGLIO
varying vec3 vR;
#endif
void main() {
  int room = kind.z > 254.5 ? int(uHere + .5) : int(kind.z + .5);
  float power = uPow[room];
  vP = (modelMatrix * vec4(position, 1.)).xyz; vN = vec4(mat3(modelMatrix) * nor.xyz, nor.w); vT = tint;
  #ifdef RITAGLIO
    vU = uv * 2.;
  #else
    vU = uv * (abs(kind.y - 5.) < .5 ? 2. : 40.);
  #endif
  fL = texelFetch(tRoom, ivec2(0, room), 0); fLC = texelFetch(tRoom, ivec2(1, room), 0); fA = texelFetch(tRoom, ivec2(2, room), 0);
  fAC = texelFetch(tRoom, ivec2(3, room), 0); fB = texelFetch(tRoom, ivec2(4, room), 0); fE = texelFetch(tRoom, ivec2(5, room), 0);
  fL.w *= power; fA.w *= power; fE.w = power;
  fK = vec4(kind.xy, kind.w, uPow[int(kind.w + .5) > ${rooms - 1} ? room : int(kind.w + .5)]);
  #ifndef RITAGLIO
  vR = vec3(0.);
  if (kind.y > 7.5 && kind.y < 9.5) { // sotto un solaio, o sotto il tetto di una stanza chiusa, arriva solo la luce della stanza; altrove quella di tutte le stanze aperte, più debole da lontano e verso il colmo
    float up = vP.y - fL.y;
    if (fE.z < .5) vR = fLC.rgb * fL.w * (vP.y < 4. ? .5 : 1. / (1. + up * up * .07));
    else for (int i = 0; i < ${rooms - 1}; i++) {
      vec4 e = texelFetch(tRoom, ivec2(5, i), 0); if (e.z < .5) continue;
      vec4 b = texelFetch(tRoom, ivec2(4, i), 0), l = texelFetch(tRoom, ivec2(0, i), 0); vec2 d = max(max(b.xy - vP.xz, vP.xz - b.zw), 0.); float h = vP.y - l.y;
      vR += texelFetch(tRoom, ivec2(1, i), 0).rgb * l.w * uPow[i] * exp(-dot(d, d) * .05 - (d.x + d.y) * .16) / (1. + h * h * .07);
    }
  }
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;

const FRAG = (light: string, sil: number) => /* glsl */ `
precision highp sampler2DArray;
varying vec3 vP; varying vec4 vN; varying vec4 vT; varying vec2 vU;
flat varying vec4 fL, fLC, fA, fAC, fB, fE, fK;
#ifndef RITAGLIO
varying vec3 vR;
#endif
uniform highp sampler2D tRoom; uniform sampler2D tGround, tCut, tNoise; uniform sampler2DArray tSup, tRel, tObj; uniform vec3 uGain[${SUPS}];
uniform vec4 uSil[${sil}]; uniform float uSilY[${sil}]; uniform int uSilN;
${light}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return textureLod(tNoise, (i + f + .5) / 256., 0.).r; // il filtro della scheda fa da solo la media dei quattro angoli
}
float seg2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.);
  return length(pa - ba * t);
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0., 1.);
  return mix(b, a, h) - k * h * (1. - h);
}
// Sagoma 2D organica nel piano del Brinato: proporzionata per tipo (0 Brinato, 1 Folata, 2 Zampognaro), gambe animate e braccia piegate.
float bodySdf(vec2 q, float h, int kind, bool wide, float stride) {
  float s = h / 1.85;
  // Leggera asimmetria da congelamento per il Brinato (0) e postura curva per la Folata (1).
  float hunch = kind == 0 ? 0.045 * s : kind == 1 ? -0.025 * s : 0.0;
  float legY = h * (kind == 1 ? 0.49 : 0.47);
  float stepX = stride * 0.13 * s;
  float stance = (kind == 2 ? 0.14 : kind == 1 ? 0.095 : 0.115) * s;
  float legR = (kind == 2 ? 0.092 : kind == 1 ? 0.062 : 0.074) * s;
  // Gambe con ginocchio leggermente spostato per un profilo più naturale.
  vec2 lKnee = vec2(-stance * 0.9 - stepX * 0.55, legY * 0.52);
  vec2 rKnee = vec2(stance * 0.9 + stepX * 0.55, legY * 0.52);
  float d = min(seg2(q, vec2(-stance - stepX, 0.03 * s), lKnee), seg2(q, lKnee, vec2(-stance * 0.55, legY))) - legR;
  d = min(d, min(seg2(q, vec2(stance + stepX, 0.03 * s), rKnee), seg2(q, rKnee, vec2(stance * 0.55, legY))) - legR);
  // Busto/cappotto rastremato verso la vita e più ampio sul torace.
  float shY = h * (kind == 1 ? 0.75 : kind == 2 ? 0.80 : 0.79);
  float tY = clamp((q.y - legY) / max(shY - legY, 0.1), 0., 1.);
  float waistW = (kind == 2 ? 0.24 : kind == 1 ? 0.115 : 0.155) * s;
  float chestW = (kind == 2 ? 0.28 : kind == 1 ? 0.155 : 0.195) * s;
  float torsoR = mix(waistW, chestW, smoothstep(0.1, 0.9, tY));
  vec2 tb = vec2(q.x - hunch * tY, q.y - clamp(q.y, legY * 0.95, shY));
  d = smin(d, length(tb) - torsoR, 0.065 * s);
  // Spalle spioventi organiche + collo (senza barre rettangolari artificiali).
  float shX = chestW * 1.12;
  vec2 shL = vec2(-shX + hunch * 0.6, shY - 0.02 * s);
  vec2 shR = vec2(shX + hunch, shY + (kind == 0 ? 0.035 * s : -0.02 * s));
  d = smin(d, seg2(q, shL, shR) - (kind == 2 ? 0.095 : 0.072) * s, 0.075 * s);
  // Collo e testa leggermente ovale/inclinata.
  float headR = (kind == 2 ? 0.145 : kind == 1 ? 0.105 : 0.122) * s;
  float headY = h - headR * 1.05;
  vec2 headC = vec2(hunch * 1.2 + stride * 0.02 * s, headY);
  d = smin(d, seg2(q, vec2(hunch * 0.8, shY), headC) - 0.062 * s, 0.045 * s);
  vec2 hq = (q - headC) * vec2(1.08, 0.92);
  d = smin(d, length(hq) - headR, 0.04 * s);
  // Zampognaro: mantello/otre gonfio sul fianco sinistro e cappuccio.
  if (kind == 2) {
    d = smin(d, length(q - vec2(-shX * 0.95, h * 0.62)) - 0.16 * s, 0.08 * s);
  }
  // Braccia a due segmenti (spalla -> gomito -> mano), curve e naturali.
  float armR = (kind == 2 ? 0.072 : kind == 1 ? 0.048 : 0.056) * s;
  if (wide) {
    float reachX = (kind == 1 ? 0.46 : kind == 2 ? 0.48 : 0.41) * s;
    float reachY = kind == 2 ? h * 0.95 : h * 0.89;
    vec2 elL = vec2(-shX - 0.14 * s, shY - 0.03 * s);
    vec2 elR = vec2(shX + 0.16 * s, shY + 0.01 * s);
    d = smin(d, min(seg2(q, shL, elL), seg2(q, elL, vec2(-reachX, reachY))) - armR, 0.045 * s);
    d = smin(d, min(seg2(q, shR, elR), seg2(q, elR, vec2(reachX, reachY))) - armR, 0.045 * s);
    if (kind == 2) d = min(d, seg2(q, vec2(reachX * 0.72, h * 0.12), vec2(reachX * 0.98, h * 1.14)) - 0.034 * s);
  } else {
    float swing = stride * 0.085 * s;
    vec2 elL = vec2(-shX - 0.08 * s - swing * 0.4, h * 0.63);
    vec2 elR = vec2(shX + 0.09 * s + swing * 0.4, h * 0.61);
    vec2 hdL = vec2(-shX - 0.04 * s - swing, h * 0.44);
    vec2 hdR = vec2(shX + 0.06 * s + swing, h * 0.42);
    d = smin(d, min(seg2(q, shL, elL), seg2(q, elL, hdL)) - armR, 0.045 * s);
    d = smin(d, min(seg2(q, shR, elR), seg2(q, elR, hdR)) - armR, 0.045 * s);
    if (kind == 2) d = min(d, seg2(q, vec2(hdR.x + 0.05 * s, h * 0.06), vec2(shR.x + 0.22 * s, h * 1.08)) - 0.032 * s);
  }
  return d;
}
// Proiezione prospettica fisica dell'ombra da una sorgente di luce lightPos (raggio lightRad) dietro il vetro p.
// Scala esatta S = dL / (dL - dB), spostamento laterale/verticale reale e penombra proporzionale a lightRad * dB / dL.
float castShadow(vec3 p, vec3 n, vec3 lightPos, float lightRad, float frost) {
  float dL = dot(p.xz - lightPos.xz, n.xz);
  if (dL < 0.35) return 0.;
  vec2 tAxis = vec2(-n.z, n.x);
  float m = 0.;
  for (int i = 0; i < ${sil}; i++) {
    if (i >= uSilN) break;
    vec4 b = uSil[i];
    float dB = dot(p.xz - b.xy, n.xz);
    if (dB < 0.04 || dB >= dL - 0.12) continue;
    float ratio = dB / dL;
    float scaleInv = 1. - ratio;
    vec3 q = p + (lightPos - p) * ratio;
    float u = dot(q.xz - b.xy, tAxis);
    float y = q.y - uSilY[i];
    if (abs(u) > 1.55 || y < -0.35 || y > b.z + 0.65) continue;
    float code = abs(b.w);
    int bKind = int(floor(code * 0.1));
    bool wide = mod(floor(code), 2.) > 0.5;
    float stride = clamp((fract(code) - 0.5) / 0.45, -1., 1.);
    float sdf = bodySdf(vec2(u, y), b.z, bKind, wide, stride);
    float glassDiff = (0.013 + 0.042 * frost) * scaleInv; // netta sul vetro limpido, più morbida sulla pellicola
    float penumbra = lightRad * ratio + glassDiff;
    float fade = smoothstep(dL - 0.12, dL * 0.72, dB) * clamp(scaleInv * 1.35 + 0.35, 0.38, 1.);
    float sh = (1. - smoothstep(-penumbra * 0.40, penumbra, sdf)) * fade;
    m = max(m, sh);
  }
  return m;
}
float ggx(vec3 n, vec3 v, vec3 l, float a) {
  vec3 h = normalize(v + l); float nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(dot(n, v), .08), a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  return min(a2 / (3.14 * d * d) * .25 / mix(nl * nv, 1., a * .5) * nl, 8.);
}
// Il neon è una fila: conta il punto più vicino.
vec3 tubeAt(vec3 p) { return fL.xyz + vec3(clamp(p.x - fL.x, -fLC.w, fLC.w), 0., clamp(p.z - fL.z, -fAC.w, fAC.w)); }
// Le campane pendono a passo regolare, come le mette scripts/struttura.ts: distanza in pianta dalla più vicina.
vec2 bellGap(vec2 at, vec4 b) { vec2 c = (b.zw - b.xy) / max(floor((b.zw - b.xy) / 4.3 + .5), 1.); return (fract((at - b.xy) / c) - .5) * c; }
// La stanza vista di riflesso: vetrate con le lastre e la fascia satinata alle pareti, campane in alto.
// Quota delle campane di una stanza alta. Le stanze chiuse portano anche un segno di come sono le pareti: 100 intonaco, 200 legno.
float bells(float z) { return mod(abs(z), 100.); }
vec3 env(vec3 p, vec3 r, float rough) {
  vec3 lo = vec3(fB.x, fE.x, fB.y), hi = vec3(fB.z, abs(fE.z) > .5 ? max(bells(fE.z) + .2, p.y + .1) : fE.y, fB.w), s = vec3(r.x < 0. ? -1. : 1., r.y < 0. ? -1. : 1., r.z < 0. ? -1. : 1.);
  vec3 t = (mix(lo, hi, step(0., s)) - p) / (s * max(abs(r), 1e-3));
  float m = max(min(t.x, min(t.y, t.z)), 0.); vec3 h = p + r * m, c, g = fLC.rgb * fL.w;
  vec3 mean = g * .13 + vec3(.012, .02, .032);
  if (t.y <= min(t.x, t.z)) {
    vec2 d = bellGap(h.xz, fB); float q = dot(d, d);
    c = r.y > 0. ? g * (.045 + 4.6 * exp(-q / (.035 + rough * 1.2)) / (1. + rough * 7.)) + vec3(.008, .010, .012) : g * .06;
  } else {
    float w = t.x < t.z ? h.z : h.x, y = h.y - fE.x, k = min(abs(fract(w / 1.02) - .5) * 1.02, abs(y - 3.));
    c = fE.z < -50. ? (g * .2 + vec3(.014, .02, .026)) * (.55 + .5 * smoothstep(0., 3., y)) * (fE.z < -150. ? vec3(1., .7, .46) : vec3(1.))
      : (g * .2 + vec3(.02, .032, .044)) * mix(.4, 1., smoothstep(0., .04 + rough * .5, k)) * (.55 + .3 * smoothstep(0., 3., y) + .45 * smoothstep(.8 + rough, .55, abs(y - 1.35)));
    vec3 d = h - fA.xyz; c += fAC.rgb * fA.w * .5 / (.5 + dot(d, d));
  }
  return mix(c, mean, clamp(rough * rough * 1.3, 0., 1.));
}
void main() {
  int L = int(fK.x + .5), kind = int(fK.y + .5);
  vec3 p = vP, G = normalize(vN.xyz), V = normalize(uCam - p), n, base = vT.rgb * vT.rgb * 1.5, glow = vec3(0.);
  float ly = p.y - fE.x, rough = .5, metal = 0., ao = clamp(vN.w, 0., 1.), alpha = 1., wrap = 0., extra = vT.a, sheen = 0., thin = 0.;
  #ifdef RITAGLIO
    vec4 leaf = texture2D(tCut, vU);
    float seen = smoothstep(.3, .75, distance(p, uCam)); // un ramo addosso agli occhi svanisce
    if (leaf.a * seen < .12) discard;
    vec3 k = leaf.rgb / pow(leaf.a, 2.2);
    alpha = leaf.a * seen;
    if (!gl_FrontFacing) G = -G;
    n = G; base *= k; rough = .75; wrap = .45; ao = 1.; // sopra .72 niente riflessi della stanza: su un rametto non si notano, e dentro un abete se ne sovrappongono decine
    if (kind == 3 || kind == 4) { glow = base * extra * 4. * (kind == 4 ? fE.w : 1.); base *= .15; rough = .2; }
  #else
  n = G;
  if (kind == 2 || kind == 4 || kind == 3) {
    glow = base * extra * 4. * (kind == 3 ? 1. : fE.w); base *= .3; rough = .3;
  } else if (kind == 5) {
    vec4 c = texture(tObj, vec3(vU, fK.x));
    base *= c.rgb * c.rgb; rough = max(c.a, .12); metal = smoothstep(.34, .2, c.a) * .7;
  } else if (L < ${SUPS} && kind != 1) {
    vec4 c; vec2 r, ux = dFdx(vU), uy = dFdy(vU); vec3 board = vec3(1.), lean = vec3(0.);
    if (kind == 10) { // tavole in piedi larghe 14,5 cm: ognuna con la sua vena, la sua tinta, un nodo ogni tanto e le giunte dove capita. Tra l'una e l'altra una fuga smussata
      vec3 along = abs(G.x) > .5 ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
      float x = dot(p, along) / .145, bay = floor(x), y = p.y / 2.7 + hash(vec2(bay, 3.)), piece = floor(y), w = fwidth(x) * .145, clear = clamp(1.6 - w / .04, 0., 1.);
      float edge = (.5 - abs(fract(x) - .5)) * .145, joint = (.5 - abs(fract(y) - .5)) * 2.7;
      vec2 knot = vec2(fract(x) * .145, fract(y) * 2.7) - vec2(.03 + .085 * hash(vec2(bay, piece + 23.)), .4 + 1.9 * hash(vec2(piece + 31., bay)));
      board = (.76 + .46 * hash(vec2(bay, piece + 11.))) * mix(vec3(1.06, .97, .86), vec3(.97, 1., 1.03), hash(vec2(piece, bay + 5.)));
      board *= 1. - .55 * step(.55, hash(vec2(bay + 7., piece))) * smoothstep(.018, .004, length(knot * vec2(1., .55)));
      board *= 1. - .76 * clear * max(1. - smoothstep(.0018, .0085 + w, edge), .8 - .8 * smoothstep(.0008, .003 + w, joint)) - .1 * (1. - clear);
      board *= mix(1., .55, (1. - smoothstep(0., .6, ly)) * (.3 + .7 * noise(vec2(bay * 1.7, ly * 3.)))); // il piede ha preso acqua
      lean = along * (fract(x) < .5 ? -.6 : .6) * smoothstep(.0095 + w, .004, edge) * clear;
      vec2 at = vU + vec2(hash(vec2(bay, piece + 2.)), hash(vec2(piece + 17., bay))) * 3.;
      c = textureGrad(tSup, vec3(at, fK.x), ux, uy); r = textureGrad(tRel, vec3(at, fK.x), ux, uy).rg;
    } else { c = texture(tSup, vec3(vU, fK.x)); r = texture(tRel, vec3(vU, fK.x)).rg; }
    vec3 t = c.rgb * c.rgb; bool lucido = L == 25 && kind == 7 && p.y < 3.9; // al piano terra il cemento è lucidato a specchio
    if (kind == 0 || kind > 7) { // della vernice restano i graffi, non le tinte; la neve non ha venature
      t = min(t * uGain[L], vec3(3.));
      float y = dot(t, vec3(.3, .55, .15));
      t = mix(vec3(y), t, L == 21 ? .2 : L == 25 ? .22 : L == 17 || L == 6 ? .3 : kind == 8 || kind == 9 ? .4 : .75); t = mix(vec3(1.), t, L == 21 || L == 6 ? .5 : L == 25 ? .6 : L == 17 ? .3 : 1.);
    } else if (kind == 7) { // trame troppo marcate: si riportano verso la loro media
      vec3 m = 1. / uGain[L]; float y = dot(m, vec3(.3, .55, .15));
      t = mix(m, t, L == 1 ? .42 : L == 6 ? .6 : L == 9 ? .7 : 1.); if (L == 6) t = mix(vec3(dot(t, vec3(.3, .55, .15))), t, .35);
      if (lucido) t = mix(vec3(1.), t * uGain[L], .7) * .84; // cemento chiaro
    }
    if (L == 4) { // aloni d'umido sui pannelli del soffitto
      float dirt = texture(tSup, vec3(p.xz * .31, 20.)).r, h = noise(p.xz * .6 + 7.) * .55 + noise(p.xz * 2.3) * .25 + noise(p.xz * 7.) * .08 + dirt * .2;
      t *= mix(vec3(1.), vec3(.6, .48, .34), smoothstep(.5, .85, h) * .8) * (.86 + .22 * hash(floor(p.xz / .6)));
    }
    if (L == 5 || L == 6 || L == 21 || L == 25) { // usura, umidità da pavimento e varietà tonale su pareti/pilastri
      float wallVar = .90 + .18 * noise(p.xz * .45 + p.y * .22);
      float damp = (1. - smoothstep(0., .58, ly)) * (.35 + .45 * noise(vec2(p.x + p.z, ly * 2.2) * 3.1));
      t *= wallVar * mix(vec3(1.), vec3(.58, .54, .50), damp);
    }
    base *= t * board;
    if (kind == 8) { // tra un travetto e l'altro: tavole, e listelli chiari sfalsati da un campo al successivo
      vec2 q = extra > .5 ? p.zx : p.xz; float bay = floor(q.x / ${RAFTER}), s = q.y / .58 + .5 * mod(bay, 2.) + .2 * hash(vec2(bay, 7.)), f = abs(fract(s) - .5) * .58, w = fwidth(q.y) * .7 + .003;
      base = mix(base * (.72 + .5 * hash(vec2(bay, floor(s)))) * (1. - .45 * smoothstep(.08 + w, .03, f)), vec3(.34, .205, .115) * (.55 + .45 * t), smoothstep(.034 + w, .034 - w, f));
    }
    rough = c.a;
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 px = cross(dy, n), py = cross(n, dx), tx = px * ux.x + py * uy.x, ty = px * ux.y + py * uy.y;
    vec2 m = (r * 2. - 1.) * (L == 0 || L == 1 || L == 15 || L == 18 ? .7 : 1.1);
    n = normalize(n + lean + (tx * m.x + ty * m.y) * inversesqrt(max(max(dot(tx, tx), dot(ty, ty)), 1e-12)));
    if (kind == 10) rough = .74 + .2 * rough; else if (L == 12) { metal = .75; rough = .3 + rough * .35; } else if (L == 22) { metal = .9; rough = .2 + rough * .45; } else if (L == 23) metal = .25;
    else if (kind == 8) rough = .95; else if (L == 25) rough = lucido ? .1 + rough * .38 : kind == 7 ? rough : .8; else if (L == 21) rough = .3 + rough * .45; else if (L == 13) { rough = .08 + rough * .3; thin = 1.; } else if (L == 17) { rough = .8; thin = .5; }
    else if (L == 15 || L == 18 || L == 19 || L < 2) { rough = .95; sheen = L == 18 ? 1. : .35; } else if (L == 24) rough = .25 + rough * .5;
  } else if (L == 41) rough = .1;
  else if (L == 42) { metal = 1.; rough = .24; }
  else if (L == 43) { metal = .3; rough = .4; }
  else rough = .55;
  #endif

  // Ombre negli angoli della stanza: pareti, pavimento, soffitto (più profonde per atmosfera cupa).
  vec4 e = max(vec4(p.x - fB.x, fB.z - p.x, p.z - fB.y, fB.w - p.z), 0.); vec2 fy = max(vec2(p.y - fE.x, fE.y - p.y), 0.);
  vec4 k4 = (.5 + .5 * vec4(-G.x, G.x, -G.z, G.z)) * exp(-e * 3.0); vec2 k2 = (.5 + .5 * vec2(-G.y, G.y)) * exp(-fy * 2.8);
  #ifndef RITAGLIO
  bool roof = kind == 8 || kind == 9;
  #else
  const bool roof = false;
  #endif
  float corner = roof ? 1. : (1. - .52 * max(max(k4.x, k4.y), max(k4.z, k4.w))) * (1. - .50 * max(k2.x, k2.y));

  vec3 lampC = fLC.rgb * fL.w;
  #ifndef RITAGLIO
  if (roof) lampC = vR;
  if (kind == 7) { // pavimento: ombre di contatto, neve, acqua, corpi
    vec3 g = texture2D(tGround, vec2((p.x + ${GROUND.off}.) * ${GROUND.px}., (p.z + ${GROUND.off}.) * ${GROUND.px}. + step(3.9, p.y) * ${GROUND.side / 2}.) / ${GROUND.side}.).rgb;
    float a = noise(p.xz * 1.1), b = noise(p.xz * 5.3), dirt = texture(tSup, vec3(p.xz * .43, 20.)).r;
    base *= L == 25 && p.y < 3.9 ? .86 + .22 * a - .2 * (1. - dirt) * b : .72 + .5 * a - .28 * (1. - dirt) * b;
    if (L == 25 && p.y < 3.9) { vec2 j = abs(fract(p.xz / vec2(4.3, 3.9) + vec2(.13, .41)) - .5) * vec2(4.3, 3.9); base *= 1. - .5 * smoothstep(.005 + fwidth(p.x) + fwidth(p.z), .002, min(j.x, j.y)); } // tagli nel cemento lucidato
    float wet = smoothstep(.45, .7, g.z + (a - .5) * .5 + (b - .5) * .16);
    base *= mix(1., .5, wet); rough = mix(rough, .07, wet * .9); n = normalize(mix(n, G, wet * .85)); sheen *= 1. - wet;
    float snow = smoothstep(.4, .62, g.y + (b - .5) * .3 + (noise(p.xz * 17.) - .5) * .16);
    vec2 at = p.xz / 1.6, ax = dFdx(at), ay = dFdy(at);
    if (snow > .003) {
    vec4 s = textureGrad(tSup, vec3(at, 17.), ax, ay); vec2 sr = textureGrad(tRel, vec3(at, 17.), ax, ay).rg * 2. - 1.;
    base = mix(base, mix(vec3(.56), s.rgb * s.rgb, .35) * vec3(.82, .91, 1.), snow); rough = mix(rough, .8, snow); metal *= 1. - snow; n = normalize(mix(n, vec3(sr.x, 1., sr.y), snow)); thin = max(thin, snow * .5);
    }
    ao *= 1. - g.x * .92;
    for (int i = 0; i < ${sil}; i++) { if (i >= uSilN) break; ao *= 1. - .6 * smoothstep(.55, .1, length(p.xz - uSil[i].xy)) * step(abs(p.y - uSilY[i]), .6); }
  } else if (extra > 0. && kind != 1 && kind < 2 || kind == 5) { // brina e neve sui piani
    float f = extra * smoothstep(.55, .95, G.y) * smoothstep(.3, .62, noise(p.xz * 4.) * .7 + noise(p.xz * 19.) * .4);
    base = mix(base, vec3(.5, .58, .66), f); rough = mix(rough, .85, f); metal *= 1. - f;
  }
  #endif

  // ---- Luce (più cupa, neon e faretti interni direzionali e contrastati, torcia incisiva) ----
  ao *= corner;
  float ambScale = mix(1., 1.45, uMood);
  vec3 dif = vec3(.0075, .0125, .022) * ambScale * (n.y * .35 + .85) + lampC * (roof ? .5 - .3 * n.y : mix(.062, .026, n.y * .5 + .5)) * ambScale, spec = vec3(0.), l, d; float q, nl, w, a = max(rough * rough, .012);
  vec3 f0 = mix(vec3(.04), base, metal);
  #define WRAP(x) max(mix(x, 1., wrap) , 0.)
  if (!roof) {
    d = tubeAt(p) - p; q = dot(d, d) + 1e-4; l = d * inversesqrt(q);
    float neonDown = smoothstep(-.15, .58, l.y);
    w = fL.w * (.36 + .84 * neonDown) / (.78 + q * .19);
    dif += fLC.rgb * w * WRAP(dot(n, l)) * 1.22; spec += fLC.rgb * w * ggx(n, V, l, max(a, .02)) * 2.05;
  }
  if (fA.w > 0. && !roof) {
    d = fA.xyz - p; q = dot(d, d) + .02; l = d * inversesqrt(q);
    w = fA.w * 1.38 / (.30 + q * .56);
    dif += fAC.rgb * w * (WRAP(dot(n, l)) * .92 + .08); spec += fAC.rgb * w * ggx(n, V, l, max(a, .04)) * 1.75;
  }
  d = uTree.xyz - p; q = dot(d, d); l = d * inversesqrt(q);
  float hall = step(uAtrio.x, p.x) * step(p.x, uAtrio.z) * step(uAtrio.y, p.z) * step(p.z, uAtrio.w);
  w = uTree.w * mix(.06, 1.05, hall) / (1. + q * .065);
  if (w > .004) { dif += vec3(1., .66, .43) * w * (WRAP(dot(n, l)) * .75 + .2); spec += vec3(1., .66, .43) * w * ggx(n, V, l, max(a, .07)) * .95; }
  // Torcia: faro frontale direzionale con nucleo caldo-neutro brillante, alone netto e lieve luce periferica.
  d = p - uCam; q = dot(d, d) + .01; w = dot(d, uDir) * inversesqrt(q);
  w = (smoothstep(.72, .88, w) * .12 + smoothstep(.86, .965, w) * .62 + smoothstep(.955, .997, w) * 1.15) / (1. + q * .034);
  if (w > .002) dif += vec3(.96, .95, .92) * w * WRAP(dot(n, V)) * 1.24, spec += vec3(.96, .95, .92) * w * ggx(n, V, V, max(a, .025)) * 1.22;
  d = uGift.xyz - p; q = dot(d, d);
  dif += vec3(1., .1, .06) * uGift.w * step(abs(d.y), 3.2) * (dot(n, d) * inversesqrt(q + .01) * .4 + .6) / (1. + q * .3);
  if (uFlash.w > 0.) {
    d = uFlash.xyz - p; q = dot(d, d) + .01;
    w = uFlash.w / (1. + q * .35); dif += vec3(1., .82, .55) * w * (WRAP(dot(n, d) * inversesqrt(q)) * .7 + .3); spec += vec3(1., .82, .55) * w * ggx(n, V, d * inversesqrt(q), max(a, .08));
  }

  float nv = max(dot(n, V), 0.), rim = 1. - nv;
  vec3 c;
  #ifndef RITAGLIO
  if (kind == 1) { // vetro: pellicola satinata a strisce tra gli uffici, quadretti di ferro e tende a rullo verso fuori. Sempre opaco quanto basta a mostrare solo le sagome
    int o = int(fK.z + .5);
    bool ext = o >= ${'${OUTSIDE}'}, cloth = ext && extra > .5;
    float floorY = ext ? fE.x : 4. * step(3.99, p.y);
    vec2 s = ext ? vU : vec2(abs(G.x) > .5 ? p.z : p.x, p.y - floorY); // verso fuori: metri dal centro della finestra
    float pane = hash(vec2(floor(s.x / 1.02) + 3., floor(p.y * .25) * 7. + (ext ? floor(dot(p.xz, vec2(.9))) : 0.)));
    vec3 crystal = texture(tSup, vec3(s * .62, 13.)).rgb;
    vec2 grime = texture(tRel, vec3(s * .6 + pane, 20.)).rg;
    float smear = grime.r, film = 0., line = 0., frost;
    vec3 glass, back, extLit = vec3(0.);
    if (ext) { // il gelo sale dal davanzale e riempie gli angoli dei quadretti
      vec2 q = abs(fract(vec2(s.x / .36, (s.y - .95) / .44) + .5) - .5) * vec2(.36, .44); float w = (fwidth(s.x) + fwidth(s.y)) * .6;
      line = 1. - smoothstep(.0105, .0105 + w, min(q.x, q.y));
      frost = clamp(smoothstep(.3, .95, exp(-max(s.y - .95, 0.) * 1.5) * .8 + exp(-min(q.x, q.y) * 24.) * .34 + noise(s * vec2(9., 7.)) * .34) * (.6 + crystal.g * .5), 0., 1.);
      glass = mix(vec3(.20, .33, .39), vec3(.58, .70, .77), frost) * (.8 + .3 * smear);
    } else { // strisce orizzontali ogni 5,4 cm: larghe in mezzo alla fascia, sempre più sottili verso i bordi
      float k = abs(s.y - 1.35) / .65, st = abs(fract(s.y / .054) - .5) * 2., w = fwidth(s.y) / .054 * 2., wide = mix(.98, .34, smoothstep(.3, 1., k));
      film = extra > .5 ? .96 : step(k, 1.) * mix(smoothstep(wide + w, wide - w, st), wide, clamp(w - .6, 0., 1.));
      line = 1. - smoothstep(.003, .003 + fwidth(s.x) * 1.2, abs(fract(s.x / 1.02) - .5) * 1.02);
      frost = clamp(film * .92 + .5 * smoothstep(.55, 1., exp(-s.y * 3.4) + noise(s * vec2(9., 7.)) * .35) * crystal.g, 0., 1.);
      glass = mix(vec3(.13, .21, .20), vec3(.66, .80, .77), frost) * (.88 + .18 * smear) * (.92 + .14 * pane);
    }
    // Micro-macchie secche di sangue sui pannelli bassi danneggiati
    float bPatch = smoothstep(.66, .92, noise(s * vec2(2.4, 2.0) + pane * 17.)) * step(.62, hash(vec2(pane, 5.1))) * smoothstep(2.2, .3, s.y) * float(!cloth);
    glass = mix(glass, vec3(.24, .035, .04), bPatch * .62);
    if (ext) {
      // Esterno: notte nevosa più cupa + coppia di fari/proiettori bassi del piazzale (a 7,5 m, h = 1,25 m) che proiettano ombre prospettiche imponenti.
      float skyT = smoothstep(.35, 4.2, s.y), u = dot(p.xz, vec2(-G.z, G.x));
      vec3 sky = mix(vec3(.026, .056, .108), vec3(.010, .024, .058), skyT);
      float pine = step(s.y, 1.25 + .75 * abs(sin(u * 1.45 + 1.2)) + .4 * abs(sin(u * 3.7)));
      float streak = smoothstep(.93, .99, noise(vec2(u * 3.2 - uTime * 1.3, s.y * 4.5 + uTime * .9)));
      vec3 skyBack = mix(sky, vec3(.006, .013, .016), pine * .8) + vec3(.20, .30, .42) * streak * .28;
      vec2 tAxis = vec2(-G.z, G.x), wallBase = dot(p.xz, G.xz) * G.xz;
      float k0 = floor((u - 5.5) / 11.0), shMax = 0.;
      for (int fi = 0; fi < 2; fi++) {
        float uF = (k0 + float(fi)) * 11.0 + 5.5;
        float spanW = smoothstep(10.8, 5.5, abs(u - uF));
        if (spanW <= 0.001) continue;
        vec2 fXZ = wallBase - G.xz * 7.5 + uF * tAxis;
        vec3 fPos = vec3(fXZ.x, floorY + 1.25, fXZ.y);
        vec3 toF = fPos - p;
        float fd2 = dot(toF, toF) + 1e-4;
        vec3 fDir = toF * inversesqrt(fd2);
        float att = spanW / (1. + fd2 * 0.025);
        float beam = pow(max(-dot(G, fDir), 0.), 2.2);
        float wash = att * (0.14 + 0.96 * beam);
        float halo = pow(max(dot(-V, fDir), 0.), mix(22., 5., frost)) * att * 1.05;
        float shF = castShadow(p, G, fPos, 0.21, cloth ? .6 : frost);
        shMax = max(shMax, shF * spanW);
        extLit += vec3(.24, .39, .58) * (wash * 1.48 + halo * float(!cloth)) * (1. - 0.97 * shF);
      }
      back = skyBack * (1. - 0.84 * shMax) + extLit;
    } else {
      // Interno: vera parallasse 3D nella stanza adiacente usando tRoom + ombre prospettiche dal controluce di stanza e dal faretto.
      vec4 bl = texelFetch(tRoom, ivec2(0, o), 0), bc = texelFetch(tRoom, ivec2(1, o), 0), ba = texelFetch(tRoom, ivec2(2, o), 0), be = texelFetch(tRoom, ivec2(3, o), 0);
      vec4 bB = texelFetch(tRoom, ivec2(4, o), 0), bE = texelFetch(tRoom, ivec2(5, o), 0);
      vec3 tr = normalize(-V + vec3(0., (smear - .5) * .01, 0.) - G * .04);
      vec3 lo = vec3(bB.x, bE.x, bB.y), hi = vec3(bB.z, abs(bE.z) > .5 ? max(bells(bE.z) + .2, p.y + .1) : bE.y, bB.w);
      vec3 sg = vec3(tr.x < 0. ? -1. : 1., tr.y < 0. ? -1. : 1., tr.z < 0. ? -1. : 1.);
      vec3 from = p - G * .08, tt = max((mix(lo, hi, step(0., sg)) - from) / (sg * max(abs(tr), 1e-3)), .05), gAdj = bc.rgb * bl.w * fK.w;
      float side = min(tt.x, tt.z);
      vec3 hp = from + tr * side, flat_ = from + tr * tt.y;
      // Pareti in fondo: lastre, fascia satinata, e davanti il profilo scuro di scrivanie e schermi.
      float hw = tt.x < tt.z ? hp.z : hp.x, hy = hp.y - bE.x, cell = floor(hw / .62), desk = .76 + .36 * step(.42, hash(vec2(cell, float(o)))) * step(abs(fract(hw / .62) - .5), .4);
      vec3 seen = (gAdj * .24 + vec3(.010, .015, .022)) * mix(.4, 1., smoothstep(0., .05, min(abs(fract(hw / 1.02) - .5) * 1.02, abs(hy - 3.)))) * (.5 + .3 * smoothstep(0., 3., hy) + .5 * smoothstep(.75, .6, abs(hy - 1.35))) * mix(.3, 1., smoothstep(-.02, .03, hy - desk));
      vec3 ad = hp - ba.xyz;
      seen += be.rgb * ba.w * fK.w * .72 / (.45 + dot(ad, ad));
      vec2 td = bellGap(flat_.xz, bB); // soffitto di legno con le campane, pavimento chiaro
      seen = mix(seen, tr.y > 0. ? gAdj * (vec3(.10, .072, .054) + 3. * exp(-dot(td, td) / .07)) + vec3(.006, .008, .012) : gAdj * (.10 + .26 * exp(-dot(td, td) / 3.)) + vec3(.008, .011, .016), smoothstep(-.2, .2, side - tt.y));
      d = bl.xyz + vec3(clamp(p.x - bl.x, -bc.w, bc.w), 0., clamp(p.z - bl.z, -be.w, be.w)) - p;
      vec3 wash = bc.rgb * bl.w * fK.w * .82 / (1. + dot(d, d) * .07);
      // Il controluce di un ufficio illuminato proviene dal volume/parete opposta (baricentro ~1,80 m sul piano); il faretto usa la sua quota 3D reale.
      vec3 roomBackLight = vec3(bl.x, floorY + 1.80, bl.z);
      float lit = smoothstep(.06, .4, fK.w); // una stanza spenta è cieca
      float shNeon = lit * castShadow(p, G, roomBackLight, 0.28, frost);
      float shAcc = ba.w > 0.05 ? lit * castShadow(p, G, ba.xyz, 0.18, frost) : 0.;
      vec3 accWash = ba.w > 0.05 ? be.rgb * ba.w * fK.w * .60 / (.48 + dot(ba.xyz - p, ba.xyz - p) * .32) : vec3(0.);
      vec3 shadowedSeen = seen * (1. - 0.90 * max(shNeon, shAcc * 0.7));
      vec3 shadowedWash = wash * (1. - 0.96 * shNeon) + accWash * (1. - 0.96 * shAcc);
      shadowedWash = mix(vec3(dot(shadowedWash, vec3(.3, .55, .15))), shadowedWash, .6); // la pellicola sbianca la luce
      back = mix(shadowedSeen * 1.25 + shadowedWash * .26, shadowedWash, frost * .8);
    }
    if (cloth) { // tela chiara: di qua la luce della stanza, in controluce i quadretti e chi sta fuori
      c = vec3(.60, .59, .55) * (.92 + .1 * noise(s * vec2(70., 160.))) * (dif * .85 * corner + extLit * (1. - .5 * line) * .9 + .006);
    } else {
      float opacity = mix(ext ? .24 : .16, .86, frost);
      c = mix(back, glass * (ext ? dif * .15 + back * 1.95 : dif * .34 + back * 1.60) * mix(.55, 1., corner), opacity); // verso fuori conta il controluce: la luce della stanza cancellerebbe le sagome
      c = mix(c, vec3(.20, .024, .028) * (dif + back * .5 + .03), bPatch * .52);
      c = mix(c, ext ? vec3(.022, .028, .033) * (dif * 1.4 + .05) : vec3(.05, .09, .08) * (dif * .8 + back * .4 + .02), line * (ext ? 1. : .8));
      vec3 R = reflect(-V, normalize(G + vec3(0., (smear - .5) * .045, 0.)));
      float fres = (.045 + .54 * pow(1. - max(dot(G, V), 0.), 4.)) * (1. - frost * .55) * (1. - line);
      c += (fres > .06 ? env(p + G * .02, R, .16 + frost * .45) : lampC * .08 + vec3(.007, .012, .022)) * fres + spec * .10;
    }
  } else
  #endif
  {
    vec2 ab = vec2(-1.04, 1.04) * (min(1. - rough, exp2(-9.28 * nv)) * (1. - rough) + .0425 - .0275 * rough) + vec2(1.04 - .572 * rough, -.04 + .022 * rough);
    vec3 fr = f0 * clamp(ab.x, 0., 1.) + clamp(ab.y, 0., 1.), D = base * (1. - metal);
    c = D * dif * ao + spec * f0 * ao * (1. + 3. * (1. - rough));
    if (rough < .72 || metal > .1) c += env(p, reflect(-V, n), rough) * fr * mix(1., ao, .8); else c += (lampC * .13 + .01) * fr * ao;
    c += base * metal * dif * .28 * ao;
    c += base * sheen * rim * rim * rim * dif * 1.6 * ao;
    c += D * thin * (lampC * .1 + dif * .25) * ao; // neve e ghiaccio lasciano passare la luce
  }
  c += glow;
  #ifdef RITAGLIO
    alpha = clamp((alpha - .42) / max(fwidth(alpha), 1e-3) + .5, 0., 1.);
    if (alpha < .02) discard;
  #endif
  gl_FragColor = vec4(finish(c, p), alpha);
  #include <colorspace_fragment>
}`;

/** `light`: le funzioni comuni di scene.ts. `here`: stanza in cui si trova un pezzo che si sposta. */
export function roomMaterial(site: Site, uniforms: Record<string, IUniform>, light: string, sil: number, cut: boolean, here = 0): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERT(site.count), fragmentShader: FRAG(light, sil).replaceAll('${OUTSIDE}', String(site.count - 1)),
    uniforms: { ...uniforms, ...site.textures, uGain: { value: site.gain }, uHere: { value: here } },
    defines: cut ? { RITAGLIO: 1 } : {}, ...(cut ? { side: DoubleSide, alphaToCoverage: true } : {}),
  });
}
