// Tutto ciò che si vede tranne l'arma in mano. Il vetro è geometria opaca: sagome e luce
// alle spalle sono calcolate nello shader, quindi niente trasparenze da ordinare.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DynamicDrawUsage, FloatType,
  InstancedBufferAttribute, InstancedMesh, LinearFilter, Matrix3, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, PerspectiveCamera,
  PlaneGeometry, Points, Quaternion, RGBAFormat, Scene, ShaderMaterial, Sphere, SRGBColorSpace, Texture, Vector3, Vector4, WebGLRenderer,
} from 'three';
import { DOOR_H, FLOOR_H, POINT, SILL_H, type GameMap, type Room } from '../sim/mappa.ts';
import { CLOUDS, EYE, MAX_DROPS, MAX_ENEMIES, MAX_GRENADES, MAX_PLAYERS, PANELS, S, ST, type Config, type Sim } from '../sim/sim.ts';
import { Sprites, type Light } from './arma.ts';
import { gunMaterial, type Art, type GunUniforms } from './materia.ts';
import { ROOM, roomMaterial, siteMesh, type Site } from './stanze.ts';
import { BADGE_NAMES, TRAP_NAMES } from './testi.ts';
import { Sightlines } from './vista.ts';

const SIL = 8;
const LAMPS = 6;
const BITS = 320;
const ZONES = 8;
const SIGNALS = 96;
const TRAILS = 20;
const PUFFS = 28;
const lin = (css: string) => new Color(css).toArray() as [number, number, number];

const LIGHT = /* glsl */ `
uniform vec3 uCam, uDir;
uniform vec4 uTree, uAtrio, uFlash, uGift;
uniform float uTime, uTwinkle;
// Neon d'emergenza freddi; il caldo viene solo da albero e luminarie.
const vec3 NEON = vec3(.74, .9, 1.), COLD = vec3(.2, .36, .62), FOG = vec3(.016, .03, .052);
vec3 lamp(vec3 p, vec3 n, vec4 l) {
  vec3 d = l.xyz - p; float q = dot(d, d);
  return NEON * l.w * (dot(n, d) * inversesqrt(q) * .5 + .5) / (1. + q * .075);
}
vec3 common_light(vec3 p, vec3 n) {
  vec3 c = vec3(.05, .072, .11) * (n.y * .35 + .85);
  vec3 d = uTree.xyz - p; float q = dot(d, d);
  float in_atrio = step(uAtrio.x, p.x) * step(p.x, uAtrio.z) * step(uAtrio.y, p.z) * step(p.z, uAtrio.w);
  c += vec3(1., .5, .3) * uTree.w * mix(.12, 1., in_atrio) * (dot(n, d) * inversesqrt(q) * .5 + .5) / (1. + q * .05);
  vec3 t = p - uCam; q = dot(t, t) + .01; float k = inversesqrt(q);
  c += vec3(.8, .9, 1.) * smoothstep(.82, .98, dot(t, uDir) * k) * max(-dot(n, t) * k, 0.) * .9 / (1. + q * .045);
  // Il pacco brilla anche attraverso i vetri, ma non attraverso i solai.
  d = uGift.xyz - p; q = dot(d, d);
  c += vec3(1., .1, .06) * uGift.w * step(abs(d.y), 3.2) * (dot(n, d) * inversesqrt(q + .01) * .4 + .6) / (1. + q * .3);
  d = uFlash.xyz - p; q = dot(d, d);
  return c + vec3(1., .82, .55) * uFlash.w / (1. + q * .35);
}
vec3 finish(vec3 c, vec3 p) {
  vec3 t = p - uCam;
  float q = dot(t, t), k = dot(t, uDir) * inversesqrt(q + 1e-4);
  c = mix(c, FOG, 1. - exp(-q * .0016)) * (.5 + .5 * smoothstep(.62, .93, k)); // ai bordi dello sguardo fa buio
  return c / (1. + .3 * c);
}`;

const BODY_V = /* glsl */ `
varying vec3 vC, vP, vN, vS; varying vec2 vU;
uniform vec4 uLamps[${LAMPS}];
${LIGHT}
void main() {
  vec4 w = instanceMatrix * vec4(position, 1.);
  vec3 n = normalize(mat3(instanceMatrix) * normal);
  vec3 lit = common_light(w.xyz, n);
  for (int i = 0; i < ${LAMPS}; i++) lit += lamp(w.xyz, n, uLamps[i]);
  vC = instanceColor * lit; vS = instanceColor; vP = w.xyz; vN = n; vU = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const BONES = 11;
const FOE_V = /* glsl */ `
precision highp sampler2D;
attribute vec4 nor, tint, skin, aInst;
attribute vec2 uv2;
uniform sampler2D tBones;
uniform vec4 uLamps[${LAMPS}];
uniform float uPosScale, uUvScale;
varying vec3 vP, vN, vLit, vTint;
varying vec2 vU;
varying float vAO, vMat, vHp, vBuff, vSeed;
${LIGHT}
void main() {
  int slot = int(aInst.x + .5);
  int b0 = int(skin.x + .5), b1 = int(skin.y + .5);
  float w0 = skin.z / 255., w1 = 1. - w0;
  vec3 p0 = position * uPosScale;
  vec3 n0 = nor.xyz;
  vec3 wp = vec3(0.);
  vec3 wn = vec3(0.);
  vec4 r0a = texelFetch(tBones, ivec2(b0 * 3, slot), 0);
  vec4 r1a = texelFetch(tBones, ivec2(b0 * 3 + 1, slot), 0);
  vec4 r2a = texelFetch(tBones, ivec2(b0 * 3 + 2, slot), 0);
  vec4 p4 = vec4(p0, 1.);
  wp += w0 * vec3(dot(r0a, p4), dot(r1a, p4), dot(r2a, p4));
  wn += w0 * vec3(dot(r0a.xyz, n0), dot(r1a.xyz, n0), dot(r2a.xyz, n0));
  if (w1 > .004) {
    vec4 r0b = texelFetch(tBones, ivec2(b1 * 3, slot), 0);
    vec4 r1b = texelFetch(tBones, ivec2(b1 * 3 + 1, slot), 0);
    vec4 r2b = texelFetch(tBones, ivec2(b1 * 3 + 2, slot), 0);
    wp += w1 * vec3(dot(r0b, p4), dot(r1b, p4), dot(r2b, p4));
    wn += w1 * vec3(dot(r0b.xyz, n0), dot(r1b.xyz, n0), dot(r2b.xyz, n0));
  }
  vec3 n = normalize(wn + vec3(0., 1e-5, 0.));
  vec3 lit = common_light(wp, n);
  for (int i = 0; i < ${LAMPS}; i++) lit += lamp(wp, n, uLamps[i]);
  vP = wp; vN = n; vLit = lit;
  vTint = tint.rgb; vAO = tint.a; vMat = skin.w;
  vU = uv2 * uUvScale;
  vHp = aInst.y; vBuff = aInst.z; vSeed = aInst.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
}`;

const FOE_F = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tSup, tRel;
uniform vec3 uGain[26];
varying vec3 vP, vN, vLit, vTint;
varying vec2 vU;
varying float vAO, vMat, vHp, vBuff, vSeed;
${LIGHT}
void main() {
  int L = int(vMat + .5);
  vec4 cTex = texture(tSup, vec3(vU, float(L)));
  vec2 rel = texture(tRel, vec3(vU, float(L))).rg * 2. - 1.;
  vec3 albedo = cTex.rgb * cTex.rgb * uGain[L] * (vTint * vTint);
  vec3 n = normalize(vN);
  // Perturbazione normale compatta in spazio schermo (senza tangent attribute)
  vec3 dx = dFdx(vP), dy = dFdy(vP);
  vec2 ux = dFdx(vU), uy = dFdy(vU);
  vec3 px = cross(dy, n), py = cross(n, dx);
  vec3 T = px * ux.x + py * uy.x, B = px * ux.y + py * uy.y;
  float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-10));
  n = normalize(n + (T * rel.x + B * rel.y) * inv * (L == 13 ? .55 : .4));

  float damaged = 1. - vHp;
  vec3 c = albedo * 0.82 * vLit * vAO * (1. - damaged * .28);
  vec3 vd = normalize(uCam - vP);
  float fres = 1. - abs(dot(vd, n));
  // Riflesso freddo ghiacciato su Ice003 (13) e Metal027 (22)
  float spec = (L == 13 ? .55 : L == 22 ? .45 : .14);
  vec3 h = normalize(vd + normalize(vec3(.2, .85, .3)));
  c += vec3(.55, .82, 1.) * pow(max(dot(n, h), 0.), 20.) * spec * (vLit.r + vLit.g + vLit.b + .15) * .35;
  // Rim light Fresnel: ciano ghiaccio di base, ambra pulsante se potenziato dallo Zampognaro
  vec3 rimCol = mix(COLD * 1.55, vec3(1.4, .58, .12) * (.85 + .35 * sin(uTime * 9. + vSeed)), vBuff);
  c += rimCol * fres * fres * (.95 + vBuff * .75);
  gl_FragColor = vec4(finish(c, vP), 1.);
  #include <colorspace_fragment>
}`;

export interface BrinatiArt {
  geometries: BufferGeometry[];
  posScale: number;
  uvScale: number;
}

function drop(this: BufferAttribute): void { this.array = null as never; }

export async function loadBrinati(): Promise<BrinatiArt> {
  const bin = await fetch('/brinati.bin').then((r) => r.arrayBuffer());
  const head = new DataView(bin).getUint32(0, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, head))) as {
    modelli: { nome: string; v: number; t: number }[];
    posScale: number;
    uvScale: number;
  };
  let at = 4 + head;
  const skip = (bytes: number) => { const from = at; at += bytes + ((4 - (bytes % 4)) % 4); return from; };
  const geometries = info.modelli.map((m) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Int16Array(bin, skip(m.v * 8), m.v * 4), 4, true).onUpload(drop));
    g.setAttribute('nor', new BufferAttribute(new Int8Array(bin, skip(m.v * 4), m.v * 4), 4, true).onUpload(drop));
    g.setAttribute('tint', new BufferAttribute(new Uint8Array(bin, skip(m.v * 4), m.v * 4), 4, true).onUpload(drop));
    g.setAttribute('skin', new BufferAttribute(new Uint8Array(bin, skip(m.v * 4), m.v * 4), 4, false).onUpload(drop));
    g.setAttribute('uv2', new BufferAttribute(new Int16Array(bin, skip(m.v * 4), m.v * 2), 2, false).onUpload(drop));
    g.setIndex(new BufferAttribute(new Uint16Array(bin, skip(m.t * 2), m.t), 1).onUpload(drop));
    g.boundingSphere = new Sphere(new Vector3(), 2);
    return g;
  });
  return { geometries, posScale: info.posScale, uvScale: 1 / info.uvScale };
}

const SKIN_V = /* glsl */ `
precision highp sampler2D;
attribute vec4 nor, tint, skin, aInst;
attribute vec2 uv2;
uniform sampler2D tPBones;
uniform vec4 uLamps[${LAMPS}];
uniform float uSkinPosScale;
varying vec3 vP, vN, vLit, vTint, vRole;
varying vec2 vU;
varying float vAO, vFlag;
${LIGHT}
void main() {
  int slot = int(aInst.x + .5);
  int b0 = int(skin.x + .5), b1 = int(skin.y + .5);
  float w0 = skin.z / 255., w1 = 1. - w0;
  vec3 p0 = position * uSkinPosScale;
  vec3 n0 = nor.xyz;
  vec4 p4 = vec4(p0, 1.);
  vec4 r0a = texelFetch(tPBones, ivec2(b0 * 3, slot), 0);
  vec4 r1a = texelFetch(tPBones, ivec2(b0 * 3 + 1, slot), 0);
  vec4 r2a = texelFetch(tPBones, ivec2(b0 * 3 + 2, slot), 0);
  vec3 wp = w0 * vec3(dot(r0a, p4), dot(r1a, p4), dot(r2a, p4));
  vec3 wn = w0 * vec3(dot(r0a.xyz, n0), dot(r1a.xyz, n0), dot(r2a.xyz, n0));
  if (w1 > .004) {
    vec4 r0b = texelFetch(tPBones, ivec2(b1 * 3, slot), 0);
    vec4 r1b = texelFetch(tPBones, ivec2(b1 * 3 + 1, slot), 0);
    vec4 r2b = texelFetch(tPBones, ivec2(b1 * 3 + 2, slot), 0);
    wp += w1 * vec3(dot(r0b, p4), dot(r1b, p4), dot(r2b, p4));
    wn += w1 * vec3(dot(r0b.xyz, n0), dot(r1b.xyz, n0), dot(r2b.xyz, n0));
  }
  vec3 n = normalize(wn + vec3(0., 1e-5, 0.));
  vec3 lit = common_light(wp, n);
  for (int i = 0; i < ${LAMPS}; i++) lit += lamp(wp, n, uLamps[i]);
  vP = wp; vN = n; vLit = lit;
  vTint = tint.rgb * tint.rgb; vAO = tint.a;
  vRole = aInst.gba;
  vFlag = skin.w;
  vU = uv2;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
}`;

const SKIN_F = /* glsl */ `
uniform sampler2D tSkin;
varying vec3 vP, vN, vLit, vTint, vRole;
varying vec2 vU;
varying float vAO, vFlag;
${LIGHT}
void main() {
  int flag = int(vFlag + .5);
  bool useTex = (flag & 4) != 0;
  bool useRole = (flag & 1) != 0;
  bool shiny = (flag & 2) != 0;
  vec3 base = useTex ? texture2D(tSkin, vU).rgb : vTint;
  if (useRole) base *= vRole * 1.15;
  vec3 n = normalize(vN);
  vec3 c = base * (vLit + vec3(.08, .09, .11)) * vAO;
  vec3 vd = normalize(uCam - vP);
  float fres = 1. - abs(dot(vd, n));
  if (shiny) {
    vec3 h = normalize(vd + normalize(vec3(.25, .85, .35)));
    c += vec3(1., .92, .72) * pow(max(dot(n, h), 0.), 26.) * .65;
  }
  c += mix(COLD, vRole, useRole ? .6 : .15) * fres * fres * .65;
  gl_FragColor = vec4(finish(c, vP), 1.);
  #include <colorspace_fragment>
}`;

export interface SkinArt { geometries: BufferGeometry[]; texture: Texture; posScale: number; ids: string[] }

export async function loadSkins(): Promise<SkinArt> {
  const [bin, bmp] = await Promise.all([
    fetch('/skin.bin').then((r) => r.arrayBuffer()),
    createImageBitmap(await (await fetch('/skin.webp')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }),
  ]);
  const head = new DataView(bin).getUint32(0, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, head))) as {
    modelli: { nome: string; v: number; t: number }[];
    posScale: number;
  };
  let at = 4 + head;
  const skip = (bytes: number) => { const from = at; at += bytes + ((4 - (bytes % 4)) % 4); return from; };
  const geometries = info.modelli.map((m) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Int16Array(bin, skip(m.v * 8), m.v * 4), 4, true).onUpload(drop));
    g.setAttribute('nor', new BufferAttribute(new Int8Array(bin, skip(m.v * 4), m.v * 4), 4, true).onUpload(drop));
    g.setAttribute('tint', new BufferAttribute(new Uint8Array(bin, skip(m.v * 4), m.v * 4), 4, true).onUpload(drop));
    g.setAttribute('skin', new BufferAttribute(new Uint8Array(bin, skip(m.v * 4), m.v * 4), 4, false).onUpload(drop));
    g.setAttribute('uv2', new BufferAttribute(new Int16Array(bin, skip(m.v * 4), m.v * 2), 2, true).onUpload(drop));
    g.setIndex(new BufferAttribute(new Uint16Array(bin, skip(m.t * 2), m.t), 1).onUpload(drop));
    g.boundingSphere = new Sphere(new Vector3(), 2);
    return g;
  });
  const g2d = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true })!;
  g2d.drawImage(bmp, 0, 0);
  const pixels = g2d.getImageData(0, 0, bmp.width, bmp.height).data;
  const w = bmp.width, h = bmp.height;
  bmp.close();
  const texture = new DataTexture(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength), w, h, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  texture.onUpdate = () => { texture.image.data = null as never; };
  return { geometries, texture, posScale: info.posScale, ids: info.modelli.map((m) => m.nome) };
}
const BODY_F = /* glsl */ `
varying vec3 vC, vP, vN, vS; varying vec2 vU;
${LIGHT}
void main() {
  vec3 c = vC;
  #ifdef CELLE
    vec2 g = abs(fract(vU * vec2(10., 2.)) - .5), e = min(vU, 1. - vU) * vec2(9., 1.6);
    float frame = 1. - step(.055, min(e.x, e.y)), line = smoothstep(.45, .48, max(g.x, g.y)), bus = smoothstep(.02, .008, abs(abs(fract(vU.x * 10.) - .5) - .2)) * .5;
    float h = fract(sin(dot(floor(vU * vec2(10., 2.)) + floor(vP.xz * 3.), vec2(12.9, 78.2))) * 43758.5);
    float along = vP.x + vP.z, row = floor(vP.y * 2.6) * 2.3, ice = smoothstep(.62, 1.02, vU.y + .13 * sin(along * 2.1 + row) + .1 * sin(along * 5.3 + row * 3.) + .05 * sin(along * 17. + row));
    c *= mix(mix(.75 + .5 * h, 1.9, max(line * .7, bus)), 1., frame);
    c = mix(c, vC * vec3(11., 7.2, 3.6), frame); // alluminio
    c = mix(c, vC * vec3(15., 10.4, 5.4), ice * .7);
    float k = pow(max(dot(reflect(normalize(vP - uCam), vN), -uDir), 0.), 24.); c += vec3(.8, .9, 1.) * k * .35 * (1. - ice) * (1. - frame);
  #else
    float r = 1. - abs(dot(normalize(uCam - vP), vN));
    c += vS * COLD * r * r * 1.3;
  #endif
  gl_FragColor = vec4(finish(c, vP), 1.);
  #include <colorspace_fragment>
}`;

// Lampadine: quadrati rivolti alla camera, con nucleo e alone. Nessuna luce vera.
const BULB_V = /* glsl */ `
varying vec3 vC; varying vec2 vU; varying float vSoft; uniform float uTime, uTwinkle, uZone[${ZONES}]; uniform vec3 uCam;
void main() {
  vec3 p = instanceMatrix[3].xyz; float r = instanceMatrix[0].x * 3.4;
  vSoft = instanceMatrix[2].x; // 1: sbuffo di polvere, senza nucleo
  float tw = 1.;
  #ifdef FERME
    tw = 1. - uTwinkle * (.35 + .35 * sin(uTime * 1.7 + p.x * 9. + p.z * 7. + p.y * 5.));
    float on = uZone[int(instanceMatrix[1].x + .5)]; // senza corrente la ghirlanda è spenta
    tw *= on; r *= step(.02, on);
  #endif
  #ifdef LETTURA
    tw = .55 * (1. - smoothstep(7., 14., distance(p, uCam))) * step(abs(p.y - uCam.y), 3.2);
    r *= step(.01, tw);
  #endif
  float near = smoothstep(.15, 1.1, distance(p, uCam)); // da vicino un alone non deve coprire la vista
  r *= .3 + .7 * near;
  vC = instanceColor * tw * exp(-dot(p - uCam, p - uCam) * .0009); vU = position.xy * 2.;
  vec4 v = viewMatrix * vec4(p, 1.); v.xy += position.xy * 2. * r;
  v.xyz *= 1. - min((min(r * 2., .05) + max(r - .2, 0.) * 1.4) / max(-v.z, .01), .6); // appena più vicino a chi guarda, nello stesso punto dello schermo; senza attraversare i vetri
  gl_Position = projectionMatrix * v;
}`;
const BULB_F = /* glsl */ `
varying vec3 vC; varying vec2 vU; varying float vSoft;
void main() {
  float d = length(vU); if (d > 1.) discard;
  if (vSoft > .5) { gl_FragColor = vec4(vC * (1. - d) * (1. - d) * (1. + d), 1.); return; } // già in scala di schermo: si somma senza abbagliare
  gl_FragColor = vec4(vC * (smoothstep(.34, .2, d) * 1.5 + .35 * (1. - d) * (1. - d)), 1.);
  #include <colorspace_fragment>
}`;

const SNOW_V = /* glsl */ `
uniform vec3 uCam; uniform float uTime; varying float vA;
void main() {
  vec3 p = position * vec3(28., 9., 28.);
  p += vec3(uTime * 2.6, -uTime * (1.1 + fract(position.x * 91.) * .9), uTime * .7);
  vec3 o = vec3(uCam.x - 14., -.2, uCam.z - 14.);
  p = o + mod(p - o, vec3(28., 9., 28.));
  bool dentro = (p.x > -.3 && p.x < 61.2 && p.z > -.3 && p.z < 21.6) || (p.x > 38.2 && p.x < 61.2 && p.z < 31.6 && p.z > 0.) || (p.x > 21.2 && p.x < 31.9 && p.z > 20.5 && p.z < 24.1);
  vec4 v = viewMatrix * vec4(p, 1.);
  vA = dentro ? 0. : clamp(1. + v.z / 15., 0., 1.);
  gl_Position = dentro ? vec4(2., 2., 2., 1.) : projectionMatrix * v;
  gl_PointSize = clamp(26. / -v.z, 1., 7.);
}`;
const SNOW_F = /* glsl */ `varying float vA; void main() { if (length(gl_PointCoord - .5) > .5) discard; gl_FragColor = vec4(vec3(.5, .6, .7) * vA, 1.); }`;

/** Manda alla scheda grafica solo i primi `count` numeri, riusando sempre lo stesso intervallo. */
const ranges = new WeakMap<InstancedBufferAttribute, { start: number; count: number }>();
function only(at: InstancedBufferAttribute, count: number): void {
  let g = ranges.get(at);
  if (!g) ranges.set(at, g = { start: 0, count });
  g.start = 0; // chi disegna unisce gli intervalli modificandoli
  g.count = count;
  at.updateRanges.length = 0;
  at.updateRanges.push(g);
  at.needsUpdate = true;
}

export class View {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(80, 1, 0.05, 70);
  readonly scene = new Scene();
  roomsDrawn = 0;
  readonly #sim: Sim;
  readonly #map: GameMap;
  readonly #rooms: Mesh[] = [];
  readonly #cuts: (Mesh | null)[] = [];
  /** Quanti indici disegnare di ogni stanza vista da lontano (solidi, ritagli) e da molto lontano. */
  readonly #coarse: Float64Array;
  readonly #lampOf: Vector4[] = [];
  /** Mezza lunghezza della fila di neon, in x e in z, e quanto trema. */
  readonly #tube: Float32Array;
  /** Scatola e coperchio: grandezza, quota e scarto dal centro. */
  readonly #giftBox: Mesh[] = [];
  readonly #giftSize: number[] = [];
  readonly #giftUp: number[] = [];
  readonly #giftAt: number[] = [];
  readonly #giftMat: ShaderMaterial;
  readonly #u = {
    uCam: { value: new Vector3() }, uDir: { value: new Vector3() }, uTree: { value: new Vector4() }, uAtrio: { value: new Vector4() },
    uFlash: { value: new Vector4() }, uGift: { value: new Vector4() }, uZone: { value: new Float32Array(ZONES) }, uSilY: { value: new Float32Array(SIL) }, uPow: { value: new Float32Array(0) }, uTime: { value: 0 }, uTwinkle: { value: 1 }, uSilN: { value: 0 },
    uSil: { value: Array.from({ length: SIL }, () => new Vector4()) }, uLamps: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
  };
  /** Un pezzo per varco, più le tapparelle: compaiono, cedono e spariscono. */
  readonly #gates: { mesh: Mesh; y: number; gate: number; shutter: boolean; glass: boolean; open: number }[] = [];
  readonly #passable: Uint8Array;
  readonly #signals: InstancedMesh;
  readonly #meter: InstancedMesh;
  readonly #rackGuns: { mesh: Mesh; room: number; u: GunUniforms }[] = [];
  /** Rotazione della visuale, condivisa da tutte le armi esposte. */
  readonly #toWorld = { value: new Matrix3() };
  /** Che luce c'è dove si trova chi guarda: la usano le mani. */
  readonly light: Light = { level: 0.7, warm: 0, dir: new Vector3(0, 1, 0) };
  /** Inclinazione della visuale dopo un colpo, in radianti. */
  roll = 0;
  // Scie dei colpi e sbuffi di polvere e brina: serbatoi fissi.
  readonly #trails: InstancedMesh;
  readonly #tr = new Float32Array(TRAILS * 8);
  #trail = 0;
  readonly #clouds: Sprites;
  readonly #cl = new Float32Array(PUFFS * 10);
  #cloud = 0;
  readonly #giftGuns: Mesh[] = [];
  readonly #grenadeMesh: InstancedMesh;
  readonly #rocketMesh: InstancedMesh;
  readonly #dropMeshes: InstancedMesh[];
  readonly #gData = new Float32Array(MAX_GRENADES * 8);
  #gCount = 0;
  readonly #bg = new Float32Array(BITS);
  #signMesh!: Mesh;
  #signGates: { at: number; gate: number; when: boolean }[] = [];
  #signIdx!: Uint16Array;
  #gatesShown = -1;
  #fresh = true;
  /** Badge «Lettura contatori»: le luci dei Brinati vicini si vedono attraverso i muri. */
  reading = false;
  readonly #calm: boolean;
  readonly #trapRooms: Room[];
  readonly #mates: InstancedMesh[] = [];
  readonly #mateAttr: InstancedBufferAttribute[] = [];
  readonly #mateData: Float32Array[] = [];
  readonly #mateSkin = new Uint8Array(MAX_PLAYERS);
  readonly #mCounts = new Int32Array(6);
  readonly #skinIds: string[];
  readonly #tPBones: DataTexture;
  readonly #foes: InstancedMesh[] = [];
  readonly #foeAttr: InstancedBufferAttribute[] = [];
  readonly #foeData: Float32Array[] = [];
  readonly #fCounts = new Int32Array(3);
  readonly #tBones: DataTexture;
  readonly #bulbs: InstancedMesh;
  readonly #planks: InstancedMesh;
  readonly #plankState: Uint8Array;
  readonly #plankMats: Matrix4[] = [];
  readonly #bits: InstancedMesh;
  readonly #bx = new Float32Array(BITS * 3);
  readonly #bv = new Float32Array(BITS * 3);
  readonly #bl = new Float32Array(BITS);
  readonly #bs = new Float32Array(BITS);
  #bit = 0;
  readonly #m = new Matrix4();
  readonly #view: Sightlines;
  readonly #seen: Uint8Array;

  constructor(canvas: HTMLCanvasElement, sim: Sim, cfg: Config, calm: boolean, art: Art, site: Site, brinati: BrinatiArt, skins: SkinArt) {
    this.#sim = sim;
    this.#calm = calm;
    this.#trapRooms = [0, 1].map((a) => sim.map.rooms[sim.map.points.find((p) => p.kind === POINT.trappola && p.arg === a)!.room]!);
    const map = this.#map = sim.map;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(new Color(0.016, 0.03, 0.052));
    this.renderer.info.autoReset = false;
    this.camera.rotation.order = 'YXZ';
    this.#view = new Sightlines(map);
    this.#seen = this.#view.seen;
    this.#passable = new Uint8Array(map.gates.length);
    if (calm) this.#u.uTwinkle.value = 0;

    const mat = (vertexShader: string, fragmentShader: string, extra: object = {}) => new ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.#u, ...extra });

    // ---- Stanze ----
    // La geometria è già pronta (scripts/stanze.ts): un pezzo solido e uno di ritagli per stanza, più varchi e pacco.
    const OUT = map.rooms.length, solid = roomMaterial(site, this.#u, LIGHT, SIL, false), sheet = roomMaterial(site, this.#u, LIGHT, SIL, true);
    this.#giftMat = roomMaterial(site, this.#u, LIGHT, SIL, false);
    this.#u.uPow.value = new Float32Array(site.count).fill(1);
    this.#tube = new Float32Array(site.count * 3); this.#coarse = new Float64Array(site.count * 4).fill(Infinity);
    for (let i = 0; i < OUT; i++) { const r = site.rooms, o = i * ROOM; this.#lampOf.push(new Vector4(r[o]!, r[o + 1]!, r[o + 2]!, r[o + 3]!)); this.#tube.set([r[o + 7]!, r[o + 15]!, r[o + 23]!], i * 3); this.#cuts.push(null); }
    for (const m of site.meshes) {
      const [what, n] = m.info.nome.split(':') as [string, string], i = Number(n), mesh = siteMesh(m, what === 'pacco' || what === 'coperchio' ? this.#giftMat : m.info.cut ? sheet : solid);
      this.scene.add(mesh);
      if (what === 'stanza') { this.#coarse[i * 4 + Number(m.info.cut)] = m.info.far[0]; this.#coarse[i * 4 + 2 + Number(m.info.cut)] = m.info.far[1]; if (m.info.cut) this.#cuts[i] = mesh; else this.#rooms[i] = mesh; }
      else if (what === 'pacco' || what === 'coperchio') { this.#giftBox.push(mesh); this.#giftSize.push(m.info.size); this.#giftUp.push(m.info.c[1]); this.#giftAt.push(m.info.c[0], m.info.c[2]); }
      else this.#gates.push({ mesh, y: m.info.c[1], gate: i, shutter: what === 'tapparella', glass: map.gates[i]!.wave > 0, open: 0 });
    }

    const [tx, tz] = map.tree, hall = map.rooms.find((r) => r.floor === 0 && tx > r.x1 && tx < r.x2 && tz > r.z1 && tz < r.z2)!;
    this.#u.uTree.value.set(tx, 3.4, tz, 1.5);
    this.#u.uAtrio.value.set(hall.x1, hall.z1, hall.x2, hall.z2);

    // ---- Istanze: branco e compagni, luminarie, pannelli, frammenti ----
    const a = sim.anim;
    const instanced = (geo: BufferGeometry, m: ShaderMaterial, mats: Float32Array, colors: Float32Array) => {
      const mesh = new InstancedMesh(geo, m, 0);
      mesh.instanceMatrix = new InstancedBufferAttribute(mats, 16).setUsage(DynamicDrawUsage);
      mesh.instanceColor = new InstancedBufferAttribute(colors, 3).setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    };
    const cube = new BoxGeometry(1, 1, 1), quad = new PlaneGeometry(1, 1);
    const body = mat(BODY_V, BODY_F);
    // Le 6 skin dei giocatori con skinning GPU a 11 ossa da `tPBones` (33 texel × 6 giocatori).
    this.#skinIds = skins.ids;
    this.#tPBones = new DataTexture(a.pboneMats, BONES * 3, MAX_PLAYERS, RGBAFormat, FloatType);
    this.#tPBones.minFilter = this.#tPBones.magFilter = NearestFilter;
    this.#tPBones.generateMipmaps = false;
    const mateMat = new ShaderMaterial({
      vertexShader: SKIN_V,
      fragmentShader: SKIN_F,
      uniforms: {
        ...this.#u,
        tPBones: { value: this.#tPBones },
        tSkin: { value: skins.texture },
        uSkinPosScale: { value: skins.posScale },
      },
    });
    for (let k = 0; k < skins.geometries.length; k++) {
      const geo = skins.geometries[k]!;
      const data = new Float32Array(MAX_PLAYERS * 4);
      const attr = new InstancedBufferAttribute(data, 4).setUsage(DynamicDrawUsage);
      geo.setAttribute('aInst', attr);
      const mesh = new InstancedMesh(geo, mateMat, MAX_PLAYERS);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.scene.add(mesh);
      this.#mates.push(mesh);
      this.#mateAttr.push(attr);
      this.#mateData.push(data);
    }
    // I 3 modelli ibridi dei Brinati con skinning GPU a 11 ossa da `tBones` (33 texel × 32 nemici).
    this.#tBones = new DataTexture(a.boneMats, BONES * 3, MAX_ENEMIES, RGBAFormat, FloatType);
    this.#tBones.minFilter = this.#tBones.magFilter = NearestFilter;
    this.#tBones.generateMipmaps = false;
    const foeMat = new ShaderMaterial({
      vertexShader: FOE_V,
      fragmentShader: FOE_F,
      uniforms: {
        ...this.#u,
        tBones: { value: this.#tBones },
        tSup: site.textures.tSup,
        tRel: site.textures.tRel,
        uGain: { value: site.gain },
        uPosScale: { value: brinati.posScale },
        uUvScale: { value: brinati.uvScale },
      },
    });
    for (let k = 0; k < 3; k++) {
      const geo = brinati.geometries[k]!;
      const data = new Float32Array(MAX_ENEMIES * 4);
      const attr = new InstancedBufferAttribute(data, 4).setUsage(DynamicDrawUsage);
      geo.setAttribute('aInst', attr);
      const mesh = new InstancedMesh(geo, foeMat, MAX_ENEMIES);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.scene.add(mesh);
      this.#foes.push(mesh);
      this.#foeAttr.push(attr);
      this.#foeData.push(data);
    }
    const glow = { blending: AdditiveBlending, depthWrite: false, transparent: true };
    this.#bulbs = instanced(quad, mat(BULB_V, BULB_F, glow), a.lightMats, a.lightColors);
    this.#bits = instanced(cube, body, new Float32Array(BITS * 16), new Float32Array(BITS * 3));
    this.#signals = instanced(quad, this.#bulbs.material as ShaderMaterial, new Float32Array(SIGNALS * 16), new Float32Array(SIGNALS * 3));
    // Le stesse luci dei Brinati, disegnate sopra a tutto: nessun dato in più da spedire.
    this.#meter = new InstancedMesh(quad, mat(BULB_V, BULB_F, { ...glow, depthTest: false, defines: { LETTURA: 1 } }), 0);
    this.#meter.instanceMatrix = this.#bulbs.instanceMatrix;
    this.#meter.instanceColor = this.#bulbs.instanceColor;
    this.#meter.frustumCulled = false;
    this.#meter.renderOrder = 5;
    this.scene.add(this.#meter);
    this.#bits.count = BITS;

    const planks = map.openings.length * PANELS;
    this.#planks = instanced(cube, mat(BODY_V, BODY_F, { defines: { CELLE: 1 } }), new Float32Array(planks * 16), new Float32Array(planks * 3));
    this.#planks.count = planks;
    this.#plankState = new Uint8Array(map.openings.length).fill(255);
    const q = new Quaternion(), up = new Vector3(0, 1, 0), ax = new Vector3(1, 0, 0), q2 = new Quaternion();
    for (const [i, o] of map.openings.entries()) for (let k = 0; k < PANELS; k++) {
      if (o.sky) { this.#plankMats.push(new Matrix4().makeScale(0, 0, 0)); continue; }
      const low = o.porta ? 0.05 : SILL_H, step = (DOOR_H - low) / PANELS, slot = [2, 0, 4, 1, 3][k]!;
      const tilt = Math.sin(i * 5.1 + k * 2.3) * 0.07;
      q.setFromAxisAngle(up, o.nx !== 0 ? Math.PI / 2 : 0).multiply(q2.setFromAxisAngle(ax.set(0, 0, 1), tilt));
      this.#plankMats.push(new Matrix4().compose(
        new Vector3(o.x - o.nx * (0.1 + 0.03 * (slot % 2)), low + step * (slot + 0.5), o.z - o.nz * (0.1 + 0.03 * (slot % 2))), q,
        new Vector3(o.half * 2 + 0.16, step * 0.8, 0.045)));
      this.#planks.instanceColor!.setXYZ(i * PANELS + k, 0.02, 0.034, 0.078);
    }

    // ---- Luminarie ferme: albero, ghirlande, ingressi ----
    const B = site.bulbs, nb = B.length / 6, bm = new Float32Array(nb * 16), bc = new Float32Array(nb * 3);
    for (let i = 0; i < nb; i++) { const o = i * 6; bm[i * 16] = B[o + 3]!; bm[i * 16 + 4] = map.rooms[B[o + 4]!]!.zone; bm.set([B[o]!, B[o + 1]!, B[o + 2]!, 1], i * 16 + 12); bc.set(site.hues[B[o + 5]!]!, i * 3); }
    instanced(quad, mat(BULB_V, BULB_F, { ...glow, defines: { FERME: 1 } }), bm, bc).count = nb;

    // ---- Neve, armi alle rastrelliere, targhe ----
    const flakes = new Float32Array(1400 * 3).map(() => Math.random());
    const snow = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(flakes, 3)), mat(SNOW_V, SNOW_F, glow));
    snow.frustumCulled = false;
    this.scene.add(snow);
    const facing = (s: { nx: number; nz: number }) => Math.atan2(s.nx, s.nz) + Math.PI / 2;
    for (const r of map.racks) {
      const look = gunMaterial(art, {}, { uToWorld: this.#toWorld }), m = new Mesh(art.forms.get(r.arma)!, look), y = r.floor * FLOOR_H;
      m.frustumCulled = false;
      m.position.set(r.x + r.nx * 0.12, y + 1.4, r.z + r.nz * 0.12);
      m.rotation.y = facing(r);
      m.scale.setScalar(1.5);
      this.scene.add(m);
      this.#rackGuns.push({ mesh: m, room: r.room, u: look.uniforms });
      const w = cfg.armi.find((k) => k.id === r.arma)!;
      map.signs.push({ text: `${w.nome}  ${w.costo ? `${w.costo} kWh` : `munizioni ${w.costoMunizioni} kWh`}`, x: r.x + r.nx * 0.08, y: y + 1.95, z: r.z + r.nz * 0.08, nx: r.nx, nz: r.nz, size: 0.17 });
    }
    const shown = gunMaterial(art, {}, { uToWorld: this.#toWorld, uLit: { value: 1 }, uWarm: { value: 0.5 } });
    for (const w of cfg.armi) { const m = new Mesh(art.forms.get(w.id)!, shown); m.frustumCulled = false; m.visible = false; m.scale.setScalar(1.6); this.scene.add(m); this.#giftGuns.push(m); }
    const e = cfg.gioco.sede!, prices = [0, e.badgeSicurezza, e.badgeStraordinari, e.badgeManutentore, e.badgeContatori];
    for (const q of map.points) {
      const text = q.kind === POINT.generale ? 'Quadro generale' : q.kind === POINT.inverter ? 'Inverter FV · Sblocco Ala Est' : q.kind === POINT.quadro ? `Corrente: ${map.zones[q.arg]!.nome}` : q.kind === POINT.timbratrice ? `${BADGE_NAMES[q.arg]}  ${prices[q.arg]} kWh` : q.kind === POINT.trappola ? `${TRAP_NAMES[q.arg]}  ${e.trappola} kWh` : q.kind === POINT.granate ? `Palline  ${cfg.gioco.granate.costo} kWh` : '';
      if (text) map.signs.push({ text, x: q.x + q.nx * 0.03, y: q.floor * FLOOR_H + (q.kind === POINT.generale || q.kind === POINT.inverter ? 2.35 : q.kind === POINT.granate ? 2.02 : 1.9), z: q.z + q.nz * 0.03, nx: q.nx, nz: q.nz, size: 0.15 });
      if (q.kind === POINT.granate) {
        const gLook = gunMaterial(art, {}, { uToWorld: this.#toWorld, uGlow: { value: 1.3 } }), gGeo = art.forms.get('x-granata')!;
        for (const off of [-0.3, -0.1, 0.1, 0.3]) {
          const m = new Mesh(gGeo, gLook);
          m.frustumCulled = false;
          m.position.set(q.x + q.nx * 0.12 + q.nz * off, q.floor * FLOOR_H + 1.335, q.z + q.nz * 0.12 - q.nx * off);
          m.rotation.y = facing(q) + off * 1.2;
          m.scale.setScalar(1.25);
          this.scene.add(m);
          this.#rackGuns.push({ mesh: m, room: q.room, u: gLook.uniforms });
        }
      }
    }
    this.#grenadeMesh = new InstancedMesh(art.forms.get('x-granata')!, gunMaterial(art, { ISTANZE: 1 }, { uToWorld: this.#toWorld, uLit: { value: 0.9 }, uWarm: { value: 0.6 }, uGlow: { value: 1.8 } }), MAX_GRENADES);
    this.#grenadeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.#grenadeMesh.frustumCulled = false;
    this.#grenadeMesh.count = 0;
    this.#grenadeMesh.visible = false;
    this.scene.add(this.#grenadeMesh);
    this.#rocketMesh = new InstancedMesh(art.forms.get('x-razzo')!, gunMaterial(art, { ISTANZE: 1 }, { uToWorld: this.#toWorld, uLit: { value: 1.0 }, uWarm: { value: 0.8 }, uGlow: { value: 2.2 } }), MAX_GRENADES);
    this.#rocketMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.#rocketMesh.frustumCulled = false;
    this.#rocketMesh.count = 0;
    this.#rocketMesh.visible = false;
    this.scene.add(this.#rocketMesh);
    const dropMat = gunMaterial(art, { ISTANZE: 1 }, { uToWorld: this.#toWorld, uLit: { value: 1.0 }, uWarm: { value: 0.8 }, uGlow: { value: 2.3 } });
    this.#dropMeshes = ['d-morte', 'd-munizioni', 'd-doppi'].map((id) => {
      const m = new InstancedMesh(art.forms.get(id)!, dropMat, MAX_DROPS);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.scene.add(this.#signMesh = this.#signs());
    this.#trails = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }), TRAILS);
    this.#trails.setColorAt(0, new Color());
    this.#trails.frustumCulled = false;
    this.#clouds = new Sprites(art, PUFFS, false);
    this.scene.add(this.#trails, this.#clouds.mesh);
  }

  #signs(): Mesh {
    const texts = [...new Set(this.#map.signs.map((s) => s.text))], ROW = 44, W = 1024, H = 2048, ROWS = Math.floor(H / ROW), COL = W / 2;
    if (texts.length > ROWS * 2) throw new Error(`troppe targhe: ${texts.length}`);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.font = '600 28px system-ui, "Segoe UI", sans-serif';
    g.textBaseline = 'middle';
    const wide = texts.map((t, i) => {
      const w = Math.min(COL - 4, g.measureText(t).width + 30), closed = t.includes('kWh'), x = Math.floor(i / ROWS) * COL, y = (i % ROWS) * ROW;
      g.fillStyle = closed ? '#3a2410' : '#14222e';
      g.fillRect(x, y, w, ROW - 2);
      g.fillStyle = closed ? '#ffb454' : '#cfe0ec';
      g.fillText(t, x + 15, y + ROW / 2);
      return w;
    });
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const s of this.#map.signs) {
      if (s.gate !== undefined) this.#signGates.push({ at: idx.length, gate: s.gate, when: s.when! });
      const i = texts.indexOf(s.text), u0 = Math.floor(i / ROWS) * COL, v0 = (i % ROWS) * ROW, h = s.size / 2, w = (wide[i]! / ROW) * h, rx = s.nz, rz = -s.nx, at = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        pos.push(s.x + rx * a * w + s.nx * 0.01, s.y + b * h, s.z + rz * a * w + s.nz * 0.01);
        uv.push((u0 + ((a + 1) / 2) * wide[i]!) / W, 1 - (v0 + ((1 - b) / 2) * (ROW - 2)) / H);
      }
      idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    this.#signIdx = new Uint16Array(idx);
    geo.setIndex(new BufferAttribute(this.#signIdx.slice(), 1));
    const m = new Mesh(geo, new MeshBasicMaterial({ map: tex, color: '#b9c4cc' }));
    m.frustumCulled = false;
    return m;
  }

  /** Frammenti da un serbatoio fisso: i più vecchi lasciano il posto. */
  burst(x: number, y: number, z: number, n: number, speed: number, size: number, r: number, g: number, b: number, life = 0.9): void {
    for (; n > 0; n--) {
      const i = this.#bit = (this.#bit + 1) % BITS, o = i * 3;
      this.#bx[o] = x + (Math.random() - 0.5) * size * 4; this.#bx[o + 1] = y + (Math.random() - 0.5) * size * 8; this.#bx[o + 2] = z + (Math.random() - 0.5) * size * 4;
      this.#bv[o] = (Math.random() - 0.5) * speed; this.#bv[o + 1] = Math.random() * speed * 0.7; this.#bv[o + 2] = (Math.random() - 0.5) * speed;
      this.#bl[i] = life * (0.6 + Math.random() * 0.4);
      this.#bg[i] = y > FLOOR_H - 0.05 ? FLOOR_H + 0.02 : 0.02;
      this.#bs[i] = size * (0.5 + Math.random());
      this.#bits.instanceColor!.setXYZ(i, r, g, b);
    }
    this.#bits.instanceColor!.needsUpdate = true;
  }

  /** Scia luminosa da un punto all'altro: dura pochi centesimi, basta a far leggere la direzione. */
  trace(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, r: number, g: number, b: number, life = 0.07): void {
    const i = this.#trail = (this.#trail + 1) % TRAILS;
    const t = this.#tr, o = i * 8;
    t[o] = x1; t[o + 1] = y1; t[o + 2] = z1; t[o + 3] = x2; t[o + 4] = y2; t[o + 5] = z2; t[o + 6] = t[o + 7] = life;
    this.#trails.instanceColor!.setXYZ(i, r, g, b);
    this.#trails.instanceColor!.needsUpdate = true;
  }

  /** Sbuffo che si allarga e svanisce. */
  puff(x: number, y: number, z: number, size: number, r: number, g: number, b: number, alpha: number, life = 0.7): void {
    const i = this.#cloud = (this.#cloud + 1) % PUFFS;
    const c = this.#cl, o = i * 10;
    c[o] = x; c[o + 1] = y; c[o + 2] = z; c[o + 3] = size * (0.8 + Math.random() * 0.4); c[o + 4] = r; c[o + 5] = g; c[o + 6] = b; c[o + 7] = alpha; c[o + 8] = c[o + 9] = life;
  }

  #updateAir(dt: number): void {
    const m = this.#m, t = this.#tr, c = this.#cl, cam = this.camera.matrixWorld.elements;
    let live = false;
    for (let i = 0; i < TRAILS; i++) {
      const o = i * 8;
      if (t[o + 6]! <= 0) continue;
      live = true;
      t[o + 6]! -= dt;
      const age = 1 - t[o + 6]! / t[o + 7]!, dx = t[o + 3]! - t[o]!, dy = t[o + 4]! - t[o + 1]!, dz = t[o + 5]! - t[o + 2]!, L = Math.hypot(dx, dy, dz) || 1;
      const head = Math.min(1, 0.25 + age * 1.3), tail = Math.max(0, head - Math.min(0.5, 3.2 / L)), w = t[o + 6]! <= 0 ? 0 : 0.0075 * (1 - age * 0.6), mid = (head + tail) / 2, len = w ? (head - tail) * L : 0;
      // Base ortogonale attorno alla direzione: gli assi trasversali sono piccoli, non serve altro.
      const ux = dx / L, uy = dy / L, uz = dz / L, h = Math.hypot(ux, uz) || 1, sx = uz / h, sz = -ux / h;
      m.set(sx * w, uy * sz * w, ux * len, t[o]! + dx * mid, 0, (uz * sx - ux * sz) * w, uy * len, t[o + 1]! + dy * mid, sz * w, -uy * sx * w, uz * len, t[o + 2]! + dz * mid, 0, 0, 0, 1);
      this.#trails.setMatrixAt(i, m);
    }
    this.#trails.visible = live;
    if (live) this.#trails.instanceMatrix.needsUpdate = true;
    live = false;
    for (let i = 0; i < PUFFS; i++) {
      const o = i * 10, left = c[o + 8]!;
      if (left <= 0) { this.#clouds.set(i, m.makeScale(0, 0, 0), 5, 0, 0, 0, 0); continue; }
      live = true;
      c[o + 8] = left - dt;
      const q = left / c[o + 9]!, s = c[o + 3]! * (0.45 + (1 - q * q) * 0.9);
      m.set(cam[0]! * s, cam[4]! * s, cam[8]! * s, c[o]!, cam[1]! * s, cam[5]! * s, cam[9]! * s, c[o + 1]! += dt * 0.12, cam[2]! * s, cam[6]! * s, cam[10]! * s, c[o + 2]!, 0, 0, 0, 1);
      const l = 0.35 + this.light.level * 0.65;
      this.#clouds.set(i, m, 5 + (i % 3), c[o + 4]! * l, c[o + 5]! * l, c[o + 6]! * l, c[o + 7]! * q);
    }
    this.#clouds.mesh.visible = live;
    if (live) this.#clouds.send();
  }

  flash(x: number, y: number, z: number, power: number): void { this.#u.uFlash.value.set(x, y, z, power); }
  setGrenades(count: number, data: Float32Array): void {
    this.#gCount = Math.min(MAX_GRENADES, count);
    if (this.#gCount > 0) this.#gData.set(data.subarray(0, this.#gCount * 8));
  }
  color(i: number, css: string): void { this.#sim.anim.pcolor.set(lin(css), i * 3); }
  skin(i: number, id: string): void {
    const idx = this.#skinIds.indexOf(id);
    this.#mateSkin[i] = idx < 0 ? 0 : idx;
  }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** Varchi, corrente, pacco, trappole: tutto ciò che cambia nella sede, letto dallo stato del core. */
  #updateSite(dt: number): void {
    const site = this.#sim.site, f = this.#sim.siteF, map = this.#map, u = this.#u, t = u.uTime.value, gates = site[S.gates]!;
    for (const g of this.#gates) {
      const q = map.gates[g.gate]!, open = (gates >>> g.gate & 1) !== 0, paid = q.buy > 0 && (site[S.zones]! >>> (q.buy - 1) & 1) !== 0;
      const gone = g.shutter ? open || !paid : open || (q.shutter && paid);
      if (this.#fresh || (gone && g.glass)) g.open = gone ? 1 : 0;
      else g.open = Math.max(0, Math.min(1, g.open + (gone ? dt / 0.7 : -dt / 0.35)));
      const y = g.y + (g.shutter ? g.open * DOOR_H : -(g.open ** 2) * 3.1);
      if (g.mesh.matrix.elements[13] !== y) { g.mesh.matrix.elements[13] = y; g.mesh.matrixWorldNeedsUpdate = true; }
    }
    this.#passable.fill(1);
    for (const g of this.#gates) if (g.open === 0) this.#passable[g.gate] = 0;
    this.#fresh = false;
    if (gates !== this.#gatesShown) {
      this.#gatesShown = gates;
      const index = this.#signMesh.geometry.getIndex()!, to = index.array as Uint16Array;
      to.set(this.#signIdx);
      for (const s of this.#signGates) if ((gates >>> s.gate & 1) !== Number(s.when)) to.fill(0, s.at, s.at + 6);
      index.needsUpdate = true;
    }

    // Corrente: durante l'avviso di tempesta le luci tremano.
    const shake = site[S.storm] === 1 ? (this.#calm ? 0.65 : 0.55 + 0.45 * Math.sin(t * 23) * Math.sin(t * 7.3)) : 1;
    const zone = u.uZone.value, ease = 1 - Math.exp(-dt * 6);
    for (let k = 0; k < map.zones.length; k++) zone[k]! += ((site[S.lit]! >>> k & 1) * shake - zone[k]!) * ease;
    const struck = f[S.trapT + 1]! > 0;
    u.uTree.value.w = 1.5 * zone[0]! + (struck ? (this.#calm ? 2 : 2.5 + 1.5 * Math.sin(t * 40)) : 0) + 0.1;

    let ns = 0;
    const sm = this.#signals.instanceMatrix.array as Float32Array, sc = this.#signals.instanceColor!.array as Float32Array;
    const light = (x: number, y: number, z: number, size: number, r: number, g: number, b: number, soft = 0) => {
      if (ns >= SIGNALS) return;
      const o = ns * 16;
      sm[o] = size; sm[o + 8] = soft; sm[o + 12] = x; sm[o + 13] = y; sm[o + 14] = z; sm[o + 15] = 1;
      sc[ns * 3] = r; sc[ns * 3 + 1] = g; sc[ns * 3 + 2] = b;
      ns++;
    };

    for (let k = 0; k < map.points.length; k++) {
      const q = map.points[k]!;
      if (!this.#seen[q.room]) continue;
      const room = map.rooms[q.room]!, x = q.x + q.nx * 0.2, z = q.z + q.nz * 0.2, y = room.y + 1.72, power = site[S.lit]! >>> room.zone & 1, blink = this.#calm ? 0.8 : 0.55 + 0.45 * Math.sin(t * 5);
      if (q.kind === POINT.generale) { if (site[S.grid]) light(x, y + 0.5, z, 0.026, 0.1, 0.9, 0.3); else light(x, y + 0.5, z, 0.034, blink, blink * 0.5, 0.05); }
      else if (q.kind === POINT.quadro) { if (site[S.lit]! >>> q.arg & 1) light(x, y, z, 0.024, 0.1, 0.9, 0.3); else if (site[S.grid]) light(x, y, z, 0.024, 0.9, 0.12, 0.05); }
      else if (q.kind === POINT.timbratrice) { if (power) light(x, y - 0.18, z, 0.03, 1, 0.62, 0.15); }
      else if (q.kind === POINT.trappola) { if (power && f[S.trapWait + q.arg]! <= 0) light(x, y - 0.12, z, 0.03, blink, 0.08, 0.04); }
      else if (q.kind === POINT.estintore) { if (site[S.ext]! >>> k & 1) light(x, y - 0.4, z, 0.022, 0.15, 0.9, 0.35); }
      else if (q.kind === POINT.granate) light(x, y + 0.04, z, 0.026, 1, 0.68, 0.18);
      else if (q.kind === POINT.inverter) { if (site[S.inverter]) light(x, y + 0.35, z, 0.03, 0.12, 0.95, 0.35); else light(x, y + 0.35, z, 0.038, blink, blink * 0.48, 0.06); }
    }
    const gm = this.#grenadeMesh.instanceMatrix.array as Float32Array;
    const rm = this.#rocketMesh.instanceMatrix.array as Float32Array;
    let gn = 0, rn = 0;
    for (let k = 0; k < this.#gCount; k++) {
      const o = k * 8, gx = this.#gData[o]!, gy = this.#gData[o + 1]!, gz = this.#gData[o + 2]!, fuse = this.#gData[o + 3]!, kind = this.#gData[o + 4]!;
      if (kind > 0.5) {
        const dx = this.#gData[o + 5]!, dy = this.#gData[o + 6]!, dz = this.#gData[o + 7]!;
        const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz) || 1);
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), at = rn * 16;
        rm[at] = cy * 1.15; rm[at + 1] = 0; rm[at + 2] = -sy * 1.15; rm[at + 3] = 0;
        rm[at + 4] = sy * sp * 1.15; rm[at + 5] = cp * 1.15; rm[at + 6] = cy * sp * 1.15; rm[at + 7] = 0;
        rm[at + 8] = sy * cp * 1.15; rm[at + 9] = -sp * 1.15; rm[at + 10] = cy * cp * 1.15; rm[at + 11] = 0;
        rm[at + 12] = gx; rm[at + 13] = gy; rm[at + 14] = gz; rm[at + 15] = 1;
        rn++;
        light(gx, gy, gz, 0.085, 1.5, 0.72, 0.18);
      } else {
        const spin = t * 5.2 + k * 1.7, c = Math.cos(spin) * 1.25, sn = Math.sin(spin) * 1.25, at = gn * 16;
        gm[at] = c; gm[at + 1] = 0; gm[at + 2] = -sn; gm[at + 3] = 0;
        gm[at + 4] = 0; gm[at + 5] = 1.25; gm[at + 6] = 0; gm[at + 7] = 0;
        gm[at + 8] = sn; gm[at + 9] = 0; gm[at + 10] = c; gm[at + 11] = 0;
        gm[at + 12] = gx; gm[at + 13] = gy; gm[at + 14] = gz; gm[at + 15] = 1;
        gn++;
        const pulse = fuse < 1.0 ? 0.6 + 0.4 * Math.sin(t * 32) : 0.75 + 0.25 * Math.sin(t * 10);
        light(gx, gy + 0.07, gz, fuse < 1.0 ? 0.055 : 0.036, 1.2 * pulse, (fuse < 0.7 ? 0.25 : 0.65) * pulse, 0.15 * pulse);
      }
    }
    this.#grenadeMesh.count = gn;
    this.#grenadeMesh.visible = gn > 0;
    if (gn > 0) this.#grenadeMesh.instanceMatrix.needsUpdate = true;
    this.#rocketMesh.count = rn;
    this.#rocketMesh.visible = rn > 0;
    if (rn > 0) this.#rocketMesh.instanceMatrix.needsUpdate = true;
    const dCounts = [0, 0, 0];
    for (let k = 0; k < MAX_DROPS; k++) {
      const d = S.drops + k * 5, ttl = f[d + 3]!, kind = Math.round(f[d + 4]!);
      if (ttl <= 0 || kind < 1 || kind > 3) continue;
      if (ttl < 6.0 && Math.sin(t * (ttl < 2.5 ? 28 : 14)) < 0) continue;
      const dx = f[d]!, dy = f[d + 1]!, dz = f[d + 2]!;
      const hy = dy + 0.88 + Math.sin(t * 3.4 + k * 1.7) * 0.14;
      const a = t * 2.3 + k, ca = Math.cos(a) * 1.85, sa = Math.sin(a) * 1.85;
      const mesh = this.#dropMeshes[kind - 1]!, matArr = mesh.instanceMatrix.array as Float32Array, at = dCounts[kind - 1]!++ * 16;
      matArr[at] = ca; matArr[at + 1] = 0; matArr[at + 2] = -sa; matArr[at + 3] = 0;
      matArr[at + 4] = 0; matArr[at + 5] = 1.85; matArr[at + 6] = 0; matArr[at + 7] = 0;
      matArr[at + 8] = sa; matArr[at + 9] = 0; matArr[at + 10] = ca; matArr[at + 11] = 0;
      matArr[at + 12] = dx; matArr[at + 13] = hy; matArr[at + 14] = dz; matArr[at + 15] = 1;
      if (kind === 1) light(dx, hy, dz, 0.24, 1.8, 0.35, 0.25, 1);
      else if (kind === 2) light(dx, hy, dz, 0.24, 0.35, 1.7, 0.55, 1);
      else light(dx, hy, dz, 0.24, 1.9, 1.35, 0.28, 1);
    }
    for (let k = 0; k < 3; k++) {
      const m = this.#dropMeshes[k]!, c = dCounts[k]!;
      m.count = c;
      m.visible = c > 0;
      if (c > 0) m.instanceMatrix.needsUpdate = true;
    }
    for (let a = 0; a < 2; a++) if (f[S.trapT + a]! > 0) { // la scarica riempie la stanza, da una parete all'altra
      const r = this.#trapRooms[a]!;
      for (let k = 0; k < 40; k++) {
        const g = (k * 0.618) % 1, h = 0.2 + ((k * 7) % 10) / 4, on = this.#calm ? 0.8 : 0.4 + 0.6 * Math.abs(Math.sin(t * 31 + k * 2.1));
        light(r.x1 + (r.x2 - r.x1) * ((k + 0.5) / 40), r.y + h, r.z1 + 0.15 + (r.z2 - r.z1 - 0.3) * g, 0.07, on, on * (0.3 + 0.4 * (k % 3)), k % 3 === 2 ? on : 0.1);
      }
    }
    for (let k = 0; k < CLOUDS; k++) {
      const c = S.clouds + k * 4, left = f[c + 3]!;
      if (left <= 0) continue;
      const a = Math.min(1, left * 0.7) * 0.3;
      for (let n = 0; n < 7; n++) light(f[c]! + Math.cos(n * 2.4 + t * 0.15) * (0.6 + (n % 3) * 0.6), f[c + 2]! * FLOOR_H + 0.6 + (n % 4) * 0.4, f[c + 1]! + Math.sin(n * 2.4 + t * 0.15) * (0.6 + (n % 3) * 0.6), 0.6, a, a * 1.04, a * 1.1, 1);
    }

    // Il pacco: chiuso respira, pagato sobbalza, poi si apre su due armi.
    for (const m of this.#giftGuns) m.visible = false;
    for (const m of this.#giftBox) m.visible = false;
    const spot = map.gifts[site[S.gift]!];
    if (spot) {
      const state = site[S.giftState]!, y = spot.floor * FLOOR_H, cx = spot.x + spot.nx * 0.33, cz = spot.z + spot.nz * 0.33;
      const hop = state === 1 && !this.#calm ? Math.abs(Math.sin(t * 19)) * 0.05 : 0, lid = state >= 2 ? 0.42 : hop;
      u.uGift.value.set(cx, y + 0.9, cz, state === 0 ? 0.55 + (this.#calm ? 0 : 0.25 * Math.sin(t * 2.1)) : 1.3);
      if (this.#seen[spot.room]) {
        // Il coperchio si alza e scivola verso la parete.
        this.#giftMat.uniforms.uHere!.value = spot.room;
        for (const [k, m] of this.#giftBox.entries()) {
          const e = m.matrix.elements, s = this.#giftSize[k]!, back = k && state >= 2 ? 0.2 : 0, tall = this.#giftUp[k]! + (k ? 0.545 + lid : 0);
          e[0] = spot.nz * s; e[2] = -spot.nx * s; e[8] = spot.nx * s; e[10] = spot.nz * s; e[5] = s;
          const ox = this.#giftAt[k * 2]!, oz = this.#giftAt[k * 2 + 1]!;
          e[12] = cx + ox * spot.nz + oz * spot.nx - spot.nx * back; e[13] = y + tall; e[14] = cz - ox * spot.nx + oz * spot.nz - spot.nz * back;
          m.matrixWorldNeedsUpdate = true;
          m.visible = true;
        }
        light(cx, y + 0.95, cz, 0.16, 0.5, 0.05, 0.03);
        if (state >= 2) for (let k = 0; k < 2; k++) {
          const id = site[S.giftW + k]!, m = this.#giftGuns[id - 1], side = k - 0.5;
          if (!m) continue;
          m.visible = true;
          m.position.set(spot.x + spot.nx * 0.36 - spot.nz * side, y + 1.22 + (this.#calm ? 0 : Math.sin(t * 2 + k) * 0.03), spot.z + spot.nz * 0.36 + spot.nx * side);
          m.rotation.y = Math.atan2(spot.nx, spot.nz) + Math.PI / 2;
        }
      }
    } else u.uGift.value.w = 0;
    this.#signals.count = ns;
    this.#signals.visible = ns > 0;
    if (ns) { this.#signals.instanceMatrix.needsUpdate = true; this.#signals.instanceColor!.needsUpdate = true; }
  }

  /** Dopo un salto nel tempo (partita nuova, rientro) i varchi vanno mostrati com'è adesso, senza animarli. */
  refresh(): void { this.#fresh = true; }

  /** `feet`: quota dei piedi, da cui si capisce il piano. */
  draw(x: number, y: number, z: number, feet: number, yaw: number, pitch: number, dt: number, weapon: { scene: Scene; camera: PerspectiveCamera } | null): void {
    const cam = this.camera, u = this.#u, a = this.#sim.anim, map = this.#map;
    cam.position.set(x, y, z);
    cam.rotation.set(pitch, yaw, this.roll);
    u.uCam.value.set(x, y, z);
    u.uDir.value.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    u.uTime.value += dt;
    u.uFlash.value.w *= Math.exp(-dt * 26);

    this.#updateSite(dt);
    let room = map.rooms.length;
    const floor = feet > FLOOR_H - 0.1 ? 1 : 0;
    for (let i = 0; i < map.rooms.length; i++) { const r = map.rooms[i]!; if (r.floor === floor && x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) { room = i; break; } }
    if (room < map.rooms.length) {
      const half = Math.abs(pitch) > 0.7 ? Math.PI : Math.min(Math.PI, Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) / Math.cos(pitch) + 0.12);
      this.#view.look(room, x, z, yaw - half, yaw + half, this.#passable);
    } else this.#seen.fill(0);
    this.roomsDrawn = 0;
    let lamps = 0;
    const power = u.uPow.value, time = u.uTime.value;
    for (let i = 0; i < map.rooms.length; i++) {
      const shaky = this.#calm ? 0 : this.#tube[i * 3 + 2]!, s = Math.sin(time * 1.3 + i * 2.7) * Math.sin(time * 0.47 + i) + Math.sin(time * 31 + i) * 0.22;
      power[i] = (0.05 + 0.95 * u.uZone.value[map.rooms[i]!.zone]!) * (1 - shaky * (s > 0.62 ? 0.75 : s > 0.5 ? 0.3 : 0));
    }
    for (let i = 0; i < map.rooms.length; i++) {
      const on = this.#seen[i] === 1;
      this.#rooms[i]!.visible = on;
      const leaf = this.#cuts[i];
      if (leaf) leaf.visible = on;
      if (!on) continue;
      const q = map.rooms[i]!, away = Math.hypot(Math.max(q.x1 - x, 0, x - q.x2), Math.max(q.z1 - z, 0, z - q.z2)), far = away > 7.5 ? 2 : away > 3.6 ? 0 : -1; // da lontano i dettagli minuti non si vedono: non si disegnano
      this.#rooms[i]!.renderOrder = away - 1000; // prima le vicine: coprono le lontane e la scheda grafica non le colora per niente
      this.#rooms[i]!.geometry.setDrawRange(0, far < 0 ? Infinity : this.#coarse[i * 4 + far]!);
      if (leaf) leaf.geometry.setDrawRange(0, far < 0 ? Infinity : this.#coarse[i * 4 + far + 1]!);
      this.roomsDrawn++;
      if (lamps < LAMPS && map.rooms[i]!.over < 0) { // della fila di neon conta il tratto più vicino a chi guarda
        const l = u.uLamps.value[lamps++]!.copy(this.#lampOf[i]!), hx = this.#tube[i * 3]!, hz = this.#tube[i * 3 + 1]!;
        l.x += Math.max(-hx, Math.min(hx, x - l.x)); l.z += Math.max(-hz, Math.min(hz, z - l.z)); l.w = Math.min(1, l.w * 1.15) * power[i]!;
      }
    }
    for (; lamps < LAMPS; lamps++) u.uLamps.value[lamps]!.set(0, -50, 0, 0);

    for (const g of this.#gates) { const q = map.gates[g.gate]!; g.mesh.visible = g.open < 1 && (this.#seen[q.rooms[0]] === 1 || this.#seen[q.rooms[1]] === 1); }
    for (const g of this.#rackGuns) { g.mesh.visible = this.#seen[g.room] === 1; g.u.uLit.value = this.#levelOf(g.room); }
    cam.updateMatrixWorld();
    this.#toWorld.value.setFromMatrix4(cam.matrixWorld);
    // Luce sulle mani: il neon della stanza e, se si è nell'atrio o vicino, l'albero.
    const L = this.light, T = u.uTree.value, A = u.uAtrio.value, dx = T.x - x, dy = T.y - y, dz = T.z - z, q = dx * dx + dy * dy + dz * dz, k = Math.min(1, dt * 7);
    L.level += ((room < map.rooms.length ? this.#levelOf(room) : 0.35) - L.level) * k;
    L.warm += ((T.w * (x > A.x && x < A.z && z > A.y && z < A.w ? 1 : 0.12) * 1.5) / (1 + q * 0.05) - L.warm) * k;
    L.dir.set(dx, dy, dz).normalize();

    u.uSilN.value = Math.min(SIL, a.silN[0]!);
    for (let i = 0; i < u.uSilN.value; i++) { u.uSil.value[i]!.fromArray(a.sil, i * 4); u.uSilY.value[i] = a.silY[i]!; }

    const send = (m: InstancedMesh, n: number) => {
      m.count = n;
      m.visible = n > 0;
      only(m.instanceMatrix, n * 16);
      only(m.instanceColor!, n * 3);
    };
    send(this.#bulbs, a.lights[0]!);
    // Raggruppa i compagni visibili nelle 6 skin e aggiorna `tPBones`.
    const mCounts = this.#mCounts;
    mCounts.fill(0);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!a.pshow[i]) continue;
      const sk = this.#mateSkin[i]!;
      const at = mCounts[sk]!++ * 4;
      const md = this.#mateData[sk]!;
      md[at] = i;
      md[at + 1] = a.pcolor[i * 3]!;
      md[at + 2] = a.pcolor[i * 3 + 1]!;
      md[at + 3] = a.pcolor[i * 3 + 2]!;
    }
    let anyMate = false;
    for (let k = 0; k < this.#mates.length; k++) {
      const c = mCounts[k]!, m = this.#mates[k]!;
      m.count = c;
      m.visible = c > 0;
      if (c > 0) { anyMate = true; only(this.#mateAttr[k]!, c * 4); }
    }
    if (anyMate) this.#tPBones.needsUpdate = true;
    // Raggruppa i Brinati vivi nei 3 InstancedMesh per categoria e aggiorna `tBones`.
    const v = this.#sim.view;
    const dir = u.uDir.value;
    const counts = this.#fCounts;
    counts.fill(0);
    for (let e = 0; e < MAX_ENEMIES; e++) {
      if (v.state[e] === ST.FREE) continue;
      // Culling rapido dietro la camera / oltre la nebbia senza tagliare nulla di visibile.
      const dx = v.x[e]! - x, dy = v.y[e]! + 1 - y, dz = v.z[e]! - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 34 * 34) continue;
      if (d2 > 2.2 * 2.2) {
        const fwd = dx * dir.x + dy * dir.y + dz * dir.z;
        if (fwd < -1.2 || (d2 > 3.5 * 3.5 && fwd < Math.sqrt(d2) * 0.15)) continue;
      }
      const k = Math.min(2, v.kind[e]!);
      const at = counts[k]!++ * 4;
      const d = this.#foeData[k]!;
      d[at] = e;
      d[at + 1] = v.hp[e]!;
      d[at + 2] = v.buff[e] ? 1 : 0;
      d[at + 3] = e * 1.7 + v.gen[e]! * 0.37;
    }
    let anyFoe = false;
    for (let k = 0; k < 3; k++) {
      const c = counts[k]!, m = this.#foes[k]!;
      m.count = c;
      m.visible = c > 0;
      if (c > 0) { anyFoe = true; only(this.#foeAttr[k]!, c * 4); }
    }
    if (anyFoe) this.#tBones.needsUpdate = true;
    this.#meter.count = a.lights[0]!;
    this.#meter.visible = this.reading && a.lights[0]! > 0;
    this.#updatePlanks();
    this.#updateBits(dt);
    this.#updateAir(dt);

    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    if (weapon) { this.renderer.clearDepth(); this.renderer.render(weapon.scene, weapon.camera); }
  }

  /** Neon di una stanza, da 0,12 (spenta) a circa 1. */
  #levelOf(room: number): number { const r = this.#map.rooms[room]!; return 0.12 + 0.85 * this.#lampOf[room]!.w * this.#u.uZone.value[r.zone]!; }

  #updatePlanks(): void {
    const mats = this.#planks.instanceMatrix;
    for (let i = 0; i < this.#plankState.length; i++) {
      const n = this.#sim.panels[i]!;
      if (n === this.#plankState[i]) continue;
      this.#plankState[i] = n;
      for (let k = 0; k < PANELS; k++) {
        if (k < n) this.#plankMats[i * PANELS + k]!.toArray(mats.array as Float32Array, (i * PANELS + k) * 16);
        else (mats.array as Float32Array).fill(0, (i * PANELS + k) * 16, (i * PANELS + k + 1) * 16);
      }
      mats.needsUpdate = true;
    }
  }

  #updateBits(dt: number): void {
    const m = this.#bits.instanceMatrix.array as Float32Array;
    let live = false;
    for (let i = 0; i < BITS; i++) {
      if (this.#bl[i]! <= 0) continue;
      live = true;
      const o = i * 3, at = i * 16, left = (this.#bl[i]! -= dt), s = left <= 0 ? 0 : this.#bs[i]! * Math.min(1, left * 4);
      const ground = this.#bg[i]!;
      if (this.#bx[o + 1]! > ground) {
        this.#bv[o + 1]! -= 9.8 * dt;
        for (let k = 0; k < 3; k++) this.#bx[o + k]! += this.#bv[o + k]! * dt;
      } else this.#bx[o + 1] = ground;
      const w = left * 9 + i, c = Math.cos(w) * s, n = Math.sin(w) * s;
      m[at] = c; m[at + 2] = -n; m[at + 5] = s; m[at + 8] = n; m[at + 10] = c; m[at + 15] = 1;
      m[at + 12] = this.#bx[o]!; m[at + 13] = this.#bx[o + 1]!; m[at + 14] = this.#bx[o + 2]!;
    }
    this.#bits.visible = live;
    if (live) this.#bits.instanceMatrix.needsUpdate = true;
  }

  /** Tutti gli shader pronti prima di giocare: nessuno scatto al primo sparo. */
  warm(weapon: { scene: Scene; camera: PerspectiveCamera; warm(all: boolean): void }): void {
    weapon.warm(true);
    const [tx, tz] = this.#map.tree;
    this.#bulbs.count = this.#bits.count = this.#signals.count = this.#meter.count = this.#grenadeMesh.count = this.#rocketMesh.count = 1;
    for (const m of this.#dropMeshes) { m.count = 1; m.visible = true; }
    for (const m of this.#foes) { m.count = 1; m.visible = true; }
    for (const m of this.#mates) { m.count = 1; m.visible = true; }
    this.#tBones.needsUpdate = true;
    this.#tPBones.needsUpdate = true;
    for (const o of this.scene.children) o.visible = true;
    this.burst(tx, 1, tz, 1, 0, 0.001, 0, 0, 0, 0.1);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(weapon.scene, weapon.camera);
    this.renderer.render(this.scene, this.camera); // manda subito alla scheda grafica tutte le stanze: niente attese aprendo una porta
    this.#bits.count = BITS;
    this.trace(tx, 1, tz, tx, 1, tz + 1, 0, 0, 0, 0.001);
    this.puff(tx, 1, tz, 0.01, 0, 0, 0, 0, 0.001);
    this.draw(tx, EYE, tz + 4, 0, 0, 0, 0.016, weapon);
    weapon.warm(false);
    this.refresh();
  }
}

