// La sede ferma: carica dist/stanze.bin e i fogli delle superfici, e la disegna con un solo programma di luce.
// Neon, luce d'accento, torcia, albero, riflessi della stanza, ombre di contatto, neve e brina: tutto calcolato, nessuna luce di Three.js.
import { BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture, DoubleSide, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoColorSpace, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, ShaderMaterial, Sphere, SRGBColorSpace, Texture, Vector3, type IUniform, type PixelFormat } from 'three';

const SIZE = 512, SUPS = 26, PAGES = 27;
/** Numeri per stanza in `rooms`, nell'ordine scritto da scripts/stanze.ts. */
export const ROOM = 24;

interface MeshInfo { nome: string; n: number; t: number; /** indici da disegnare da lontano e da molto lontano */ far: [number, number]; c: [number, number, number]; size: number; cut: boolean }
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
    g.boundingSphere = new Sphere(new Vector3(), Math.sqrt(3)); // le posizioni stanno tra -1 e 1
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
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;

const FRAG = (light: string, sil: number) => /* glsl */ `
precision highp sampler2DArray;
varying vec3 vP; varying vec4 vN; varying vec4 vT; varying vec2 vU;
flat varying vec4 fL, fLC, fA, fAC, fB, fE, fK;
uniform highp sampler2D tRoom; uniform sampler2D tGround, tCut, tNoise; uniform sampler2DArray tSup, tRel, tObj; uniform vec3 uGain[${SUPS}];
uniform vec4 uSil[${sil}]; uniform float uSilY[${sil}]; uniform int uSilN;
${light}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return textureLod(tNoise, (i + f + .5) / 256., 0.).r; // il filtro della scheda fa da solo la media dei quattro angoli
}
// Ombra morbida dei corpi dietro il pannello: più sono lontani, più è sfocata.
float shade(vec3 p, vec3 n) {
  float m = 0.;
  for (int i = 0; i < ${sil}; i++) {
    if (i >= uSilN) break;
    vec4 b = uSil[i];
    vec2 r = p.xz - b.xy;
    float d = r.x * n.x + r.y * n.z;
    if (d < .05 || d > 5.) continue;
    float l = abs(n.x) > .5 ? r.y : r.x, blur = .04 + d * .11;
    float y = p.y - uSilY[i];
    float clearBand = smoothstep(.55, 1.05, y) * smoothstep(2.68, 2.25, y);
    blur = mix(blur, blur * .48, clearBand);
    float q = length(vec2(l, y - clamp(y, 0., b.z - .5))) - .21;
    q = min(q, length(vec2(l, y - b.z + .14)) - .12);
    if (b.w > .5) q = min(q, max(abs(abs(l) - .3) - .06, abs(y - b.z + .1) - .36));
    m = max(m, (1. - smoothstep(-blur * .4, blur, q)) * (1. - d * d / 25.));
  }
  return m;
}
float ggx(vec3 n, vec3 v, vec3 l, float a) {
  vec3 h = normalize(v + l); float nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(dot(n, v), .08), a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  return min(a2 / (3.14 * d * d) * .25 / mix(nl * nv, 1., a * .5) * nl, 8.);
}
// Il neon è una fila: conta il punto più vicino.
vec3 tubeAt(vec3 p) { return fL.xyz + vec3(clamp(p.x - fL.x, -fLC.w, fLC.w), 0., clamp(p.z - fL.z, -fAC.w, fAC.w)); }
// La stanza vista di riflesso: vetri con i montanti alle pareti, neon al soffitto.
vec3 env(vec3 p, vec3 r, float rough) {
  vec3 lo = vec3(fB.x, fE.x, fB.y), hi = vec3(fB.z, fE.y, fB.w), s = vec3(r.x < 0. ? -1. : 1., r.y < 0. ? -1. : 1., r.z < 0. ? -1. : 1.);
  vec3 t = (mix(lo, hi, step(0., s)) - p) / (s * max(abs(r), 1e-3));
  float m = max(min(t.x, min(t.y, t.z)), 0.); vec3 h = p + r * m, c, g = fLC.rgb * fL.w;
  vec3 mean = g * .13 + vec3(.012, .02, .032);
  if (t.y <= min(t.x, t.z)) {
    vec3 d = h - tubeAt(h); float q = dot(d.xz, d.xz);
    c = r.y > 0. ? g * (.05 + 2.6 * exp(-q / (.03 + rough * 1.1)) / (1. + rough * 5.)) + vec3(.008, .012, .018) : g * .06;
  } else {
    float w = t.x < t.z ? h.z : h.x, k = min(abs(fract(w / 1.5 + .5) - .5) * 1.5, abs(h.y - (h.y > 4. ? 4. : 0.) - 2.72));
    c = (g * .2 + vec3(.02, .034, .05)) * mix(.3, 1., smoothstep(0., .05 + rough * .5, k)) * (.55 + .45 * smoothstep(lo.y, hi.y, h.y));
    vec3 d = h - fA.xyz; c += fAC.rgb * fA.w * .5 / (.5 + dot(d, d));
  }
  return mix(c, mean, clamp(rough * rough * 1.3, 0., 1.));
}
void main() {
  int L = int(fK.x + .5), kind = int(fK.y + .5);
  vec3 p = vP, G = normalize(vN.xyz), V = normalize(uCam - p), n, base = vT.rgb * vT.rgb * 1.5, glow = vec3(0.);
  float ly = p.y - 4. * step(3.99, p.y), rough = .5, metal = 0., ao = clamp(vN.w, 0., 1.), alpha = 1., wrap = 0., extra = vT.a, sheen = 0., thin = 0.;
  #ifdef RITAGLIO
    vec4 leaf = texture2D(tCut, vU);
    if (leaf.a < .12) discard;
    vec3 k = leaf.rgb / pow(leaf.a, 2.2);
    alpha = leaf.a * smoothstep(.3, .75, distance(p, uCam)); // un ramo addosso agli occhi svanisce
    if (!gl_FrontFacing) G = -G;
    n = G; base *= k; rough = .62; wrap = .45; ao = 1.;
    if (kind == 3 || kind == 4) { glow = base * extra * 4. * (kind == 4 ? fE.w : 1.); base *= .15; rough = .2; }
  #else
  n = G;
  if (kind == 2 || kind == 4 || kind == 3) {
    glow = base * extra * 4. * (kind == 3 ? 1. : fE.w); base *= .3; rough = .3;
  } else if (kind == 5) {
    vec4 c = texture(tObj, vec3(vU, fK.x));
    base *= c.rgb * c.rgb; rough = max(c.a, .12); metal = smoothstep(.34, .2, c.a) * .7;
  } else if (L < ${SUPS} && kind != 1) {
    vec4 c = texture(tSup, vec3(vU, fK.x)); vec2 r = texture(tRel, vec3(vU, fK.x)).rg;
    vec3 t = c.rgb * c.rgb;
    if (kind == 0) { // della vernice restano i graffi, non le tinte; la neve non ha venature
      t = min(t * uGain[L], vec3(3.));
      float y = dot(t, vec3(.3, .55, .15));
      t = mix(vec3(y), t, L == 21 ? .2 : L == 17 || L == 6 ? .3 : .75); t = mix(vec3(1.), t, L == 21 || L == 6 ? .5 : L == 17 ? .3 : 1.);
    } else if (kind == 7) { // trame troppo marcate: si riportano verso la loro media
      vec3 m = 1. / uGain[L]; float y = dot(m, vec3(.3, .55, .15));
      t = mix(m, t, L == 1 ? .42 : L == 6 ? .6 : L == 9 ? .7 : 1.); if (L == 6) t = mix(vec3(dot(t, vec3(.3, .55, .15))), t, .35);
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
    base *= t;
    rough = c.a;
    vec3 dx = dFdx(p), dy = dFdy(p); vec2 ux = dFdx(vU), uy = dFdy(vU);
    vec3 px = cross(dy, n), py = cross(n, dx), tx = px * ux.x + py * uy.x, ty = px * ux.y + py * uy.y;
    vec2 m = (r * 2. - 1.) * (L == 0 || L == 1 || L == 15 || L == 18 ? .7 : 1.1);
    n = normalize(n + (tx * m.x + ty * m.y) * inversesqrt(max(max(dot(tx, tx), dot(ty, ty)), 1e-12)));
    if (L == 12) { metal = .75; rough = .3 + rough * .35; } else if (L == 22) { metal = .9; rough = .2 + rough * .45; } else if (L == 23) metal = .25;
    else if (L == 21) rough = .3 + rough * .45; else if (L == 13) { rough = .08 + rough * .3; thin = 1.; } else if (L == 17) { rough = .8; thin = .5; }
    else if (L == 15 || L == 18 || L == 19 || L < 2) { rough = .95; sheen = L == 18 ? 1. : .35; } else if (L == 24) rough = .25 + rough * .5;
  } else if (L == 41) rough = .1;
  else if (L == 42) { metal = 1.; rough = .24; }
  else rough = .55;
  #endif

  // Ombre negli angoli della stanza: pareti, pavimento, soffitto.
  vec4 e = max(vec4(p.x - fB.x, fB.z - p.x, p.z - fB.y, fB.w - p.z), 0.); vec2 fy = max(vec2(p.y - fE.x, fE.y - p.y), 0.);
  vec4 k4 = (.5 + .5 * vec4(-G.x, G.x, -G.z, G.z)) * exp(-e * 3.2); vec2 k2 = (.5 + .5 * vec2(-G.y, G.y)) * exp(-fy * 3.);
  float corner = (1. - .42 * max(max(k4.x, k4.y), max(k4.z, k4.w))) * (1. - .42 * max(k2.x, k2.y));

  vec3 lampC = fLC.rgb * fL.w;
  #ifndef RITAGLIO
  if (kind == 7) { // pavimento: ombre di contatto, neve, acqua, corpi
    vec3 g = texture2D(tGround, vec2(p.x * 16., p.z * 16. + step(3.9, p.y) * 512.) / 1024.).rgb;
    float a = noise(p.xz * 1.1), b = noise(p.xz * 5.3), dirt = texture(tSup, vec3(p.xz * .43, 20.)).r;
    base *= .72 + .5 * a - .28 * (1. - dirt) * b;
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

  // ---- Luce ----
  ao *= corner;
  vec3 dif = vec3(.013, .021, .036) * (n.y * .35 + .85) + lampC * mix(.105, .045, n.y * .5 + .5), spec = vec3(0.), l, d; float q, nl, w, a = max(rough * rough, .012);
  vec3 f0 = mix(vec3(.04), base, metal);
  #define WRAP(x) max(mix(x, 1., wrap) , 0.)
  d = tubeAt(p) - p; q = dot(d, d); l = d * inversesqrt(q); w = fL.w / (.9 + q * .15);
  dif += fLC.rgb * w * WRAP(dot(n, l)) * 1.25; spec += fLC.rgb * w * ggx(n, V, l, max(a, .02)) * 1.6;
  if (fA.w > 0.) {
    d = fA.xyz - p; q = dot(d, d) + .02; l = d * inversesqrt(q); w = fA.w / (.4 + q * .42);
    dif += fAC.rgb * w * (WRAP(dot(n, l)) * .85 + .15); spec += fAC.rgb * w * ggx(n, V, l, max(a, .05));
  }
  d = uTree.xyz - p; q = dot(d, d); l = d * inversesqrt(q);
  float hall = step(uAtrio.x, p.x) * step(p.x, uAtrio.z) * step(uAtrio.y, p.z) * step(p.z, uAtrio.w);
  w = uTree.w * mix(.08, 1., hall) / (1. + q * .06);
  if (w > .004) { dif += vec3(1., .5, .26) * w * (WRAP(dot(n, l)) * .7 + .25); spec += vec3(1., .5, .26) * w * ggx(n, V, l, max(a, .08)) * .8; }
  // Torcia: cono morbido con un cuore più chiaro.
  d = p - uCam; q = dot(d, d) + .01; w = dot(d, uDir) * inversesqrt(q);
  w = smoothstep(.8, .985, w) * (.75 + .5 * smoothstep(.95, .998, w)) / (1. + q * .045);
  if (w > .002) dif += vec3(.86, .93, 1.) * w * WRAP(dot(n, V)) * .95, spec += vec3(.86, .93, 1.) * w * ggx(n, V, V, max(a, .03)) * .7;
  d = uGift.xyz - p; q = dot(d, d);
  dif += vec3(1., .1, .06) * uGift.w * step(abs(d.y), 3.2) * (dot(n, d) * inversesqrt(q + .01) * .4 + .6) / (1. + q * .3);
  if (uFlash.w > 0.) {
    d = uFlash.xyz - p; q = dot(d, d) + .01;
    w = uFlash.w / (1. + q * .35); dif += vec3(1., .82, .55) * w * (WRAP(dot(n, d) * inversesqrt(q)) * .7 + .3); spec += vec3(1., .82, .55) * w * ggx(n, V, d * inversesqrt(q), max(a, .08));
  }

  float nv = max(dot(n, V), 0.), rim = 1. - nv;
  vec3 c;
  #ifndef RITAGLIO
  if (kind == 1) { // vetro architetturale semi-trasparente: parallasse sulla stanza adiacente, varietà, brina ai bordi e macchie
    vec2 s = vec2(abs(G.x) > .5 ? p.z : p.x, ly);
    vec2 m = abs(vec2(fract(s.x / 1.5 + .5) - .5, s.y - 2.72)) * vec2(1.5, 1.);
    float pane = hash(vec2(floor(s.x / 1.5 + .5), step(2.72, s.y) + floor(p.y * .25) * 7.));
    float clearBand = smoothstep(.52, 1.02, s.y) * smoothstep(2.68, 2.22, s.y);
    float edge = exp(-min(m.x, m.y) * 7.5) + exp(-s.y * 2.6) * .72;
    vec3 crystal = texture(tSup, vec3(s * .62, 13.)).rgb;
    vec2 grime = texture(tRel, vec3(s * .6 + pane, 20.)).rg;
    float smear = grime.r, specks = grime.g;
    float frost = clamp(smoothstep(.24, .95, edge * .78 + noise(s * vec2(9., 7.)) * .42 * (.28 + edge)) * (.68 + crystal.g * .52), 0., 1.);
    frost *= mix(1., .32, clearBand); // centro molto più trasparente!
    // Fascia satinata discreta solo su alcuni pannelli interni per varietà d'ufficio
    int o = int(fK.z + .5);
    float privacy = (o < ${'${OUTSIDE}'}) ? step(.58, hash(vec2(pane, 11.3))) * smoothstep(.07, .01, abs(s.y - 1.38)) * .36 : 0.;
    frost = max(frost, privacy);
    vec3 tintVar = mix(vec3(.22, .38, .44), vec3(.30, .38, .40), pane);
    vec3 glass = mix(tintVar * (.90 + .22 * pane), vec3(.58, .70, .77), frost) * (.82 + .28 * smear) * (.84 + .18 * specks) * (.78 + .26 * hash(vec2(pane, 3.7)));
    glass *= 1. - .20 * smoothstep(.52, .85, noise(vec2(s.x * 6.5, s.y * .45 + pane * 9.))) * smoothstep(3.6, .8, s.y); // colature di condensa
    // Micro-macchie secche di sangue sui pannelli bassi danneggiati
    float bPatch = smoothstep(.66, .92, noise(s * vec2(2.4, 2.0) + pane * 17.)) * step(.62, hash(vec2(pane, 5.1))) * smoothstep(2.2, .3, s.y);
    glass = mix(glass, vec3(.24, .035, .04), bPatch * .62);
    vec3 back;
    if (o >= ${'${OUTSIDE}'}) {
      // Esterno: cielo notturno nevoso, sagome di pini lontani e fiocchi di neve trasversali
      float skyT = smoothstep(.4, 3.2, s.y);
      vec3 sky = mix(vec3(.06, .11, .19), vec3(.02, .045, .10), skyT);
      float pine = step(s.y, .85 + .65 * abs(sin(s.x * 1.45 + 1.2)) + .35 * abs(sin(s.x * 3.7)));
      float streak = smoothstep(.93, .99, noise(vec2(s.x * 3.2 - uTime * 1.3, s.y * 4.5 + uTime * .9)));
      back = mix(sky, vec3(.018, .035, .032), pine * .85) + vec3(.32, .42, .52) * streak * .45;
      back += COLD * .32 * (.75 + .5 * noise(s * .5 + uTime * .12));
    } else {
      // Interno: vera parallasse 3D nella stanza adiacente usando tRoom (0 draw call extra!)
      vec4 bl = texelFetch(tRoom, ivec2(0, o), 0), bc = texelFetch(tRoom, ivec2(1, o), 0), ba = texelFetch(tRoom, ivec2(2, o), 0), be = texelFetch(tRoom, ivec2(3, o), 0);
      vec4 bB = texelFetch(tRoom, ivec2(4, o), 0), bE = texelFetch(tRoom, ivec2(5, o), 0);
      vec3 tr = normalize(-V + vec3(0., (smear - .5) * .035, 0.) - G * .04);
      vec3 lo = vec3(bB.x, bE.x, bB.y), hi = vec3(bB.z, bE.y, bB.w);
      vec3 sg = vec3(tr.x < 0. ? -1. : 1., tr.y < 0. ? -1. : 1., tr.z < 0. ? -1. : 1.);
      vec3 tt = (mix(lo, hi, step(0., sg)) - (p - G * .08)) / (sg * max(abs(tr), 1e-3));
      float mt = max(min(tt.x, min(tt.y, tt.z)), .05);
      vec3 hp = (p - G * .08) + tr * mt;
      vec3 gAdj = bc.rgb * bl.w * fK.w;
      vec3 seen;
      if (tt.y <= min(tt.x, tt.z)) {
        vec3 td = hp - (bl.xyz + vec3(clamp(hp.x - bl.x, -bc.w, bc.w), 0., clamp(hp.z - bl.z, -be.w, be.w)));
        seen = tr.y > 0. ? gAdj * (.08 + 1.8 * exp(-dot(td.xz, td.xz) / .18)) + vec3(.01, .016, .026) : gAdj * .09 + vec3(.012, .016, .022);
      } else {
        float hw = tt.x < tt.z ? hp.z : hp.x;
        float mul = min(abs(fract(hw / 1.5 + .5) - .5) * 1.5, abs(hp.y - (hp.y > 4. ? 4. : 0.) - 2.72));
        seen = (gAdj * .24 + vec3(.016, .026, .040)) * mix(.38, 1., smoothstep(0., .06, mul)) * (.55 + .45 * smoothstep(lo.y, hi.y, hp.y));
        vec3 ad = hp - ba.xyz;
        seen += be.rgb * ba.w * fK.w * .55 / (.6 + dot(ad, ad));
      }
      d = bl.xyz + vec3(clamp(p.x - bl.x, -bc.w, bc.w), 0., clamp(p.z - bl.z, -be.w, be.w)) - p;
      vec3 wash = bc.rgb * bl.w * fK.w * .72 / (1. + dot(d, d) * .07);
      back = mix(seen * 1.15 + wash * .35, wash, frost * .75);
    }
    float sh = shade(p, G);
    float opacity = mix(.28, .86, frost) * (1. - .15 * clearBand);
    c = mix(back * (1. - .92 * sh), glass * (dif * .65 + back * 1.35 * (1. - .95 * sh)) * mix(.6, 1., corner), opacity);
    c = mix(c, vec3(.20, .024, .028) * (dif + back * .5 + .04), bPatch * .52);
    vec3 R = reflect(-V, normalize(G + vec3(0., (smear - .5) * .045, 0.)));
    float fres = (.05 + .62 * pow(1. - max(dot(G, V), 0.), 4.)) * (1. - frost * .55);
    c += (fres > .06 ? env(p + G * .02, R, .16 + frost * .45) : lampC * .12 + vec3(.012, .02, .032)) * fres + spec * .06;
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
