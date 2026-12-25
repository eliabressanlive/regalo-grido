// Tutto ciò che si vede tranne l'arma in mano. Il vetro è geometria opaca: sagome e luce
// alle spalle sono calcolate nello shader, quindi niente trasparenze da ordinare.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DynamicDrawUsage, FloatType,
  InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, PerspectiveCamera,
  PlaneGeometry, Points, Quaternion, RGBAFormat, Scene, ShaderMaterial, Sphere, SRGBColorSpace, Texture, Vector3, Vector4, WebGLRenderer,
} from 'three';
import { energia } from '../sim/energia.ts';
import { Blasts } from './esplosione.ts';
import { DOOR_H, FLOOR_H, POINT, SILL_H, type GameMap, type Point, type Room } from '../sim/mappa.ts';
import { EYE, isDmModeId, M, MAX_DROPS, MAX_GRENADES, MAX_PLAYERS, MAX_WEAPON_DROPS, MODE, PANELS, PLAYER_BONES, S, TORCH, WD, WEAPON_DROP_WORDS, type Config, type Sim } from '../sim/sim.ts';
import { Sprites, type Light } from './arma.ts';
import { Herd, type FoeArt } from './brinati.ts';
import { gunMaterial, type Art, type GunUniforms } from './materia.ts';
import { ROOM, roomMaterial, siteMesh, type Site } from './stanze.ts';
import { BADGE_COLORS, BADGE_NAMES, TRAP_NAMES } from './testi.ts';
import { Sightlines } from './vista.ts';

const SIL = 12;
const LAMPS = 6;
const BITS = 320;
const ZONES = 8;
const SIGNALS = 96;
const TRAILS = 64;
const PUFFS = 40;
const lin = (css: string) => new Color(css).toArray() as [number, number, number];

const LIGHT = /* glsl */ `
uniform vec3 uCam, uDir;
uniform vec4 uTree, uAtrio, uFlash, uGift;
uniform float uTime, uTwinkle, uMood;
// Neon d'emergenza freddi e direzionali; atmosfera più cupa e contrastata, torcia più incisiva.
const vec3 NEON = vec3(.72, .88, 1.), COLD = vec3(.16, .30, .54), FOG = vec3(.009, .017, .031);
vec3 lamp(vec3 p, vec3 n, vec4 l) {
  vec3 d = l.xyz - p; float q = dot(d, d) + 1e-4;
  vec3 dir = d * inversesqrt(q);
  float down = smoothstep(-.12, .56, dir.y);
  return NEON * l.w * (.42 + .78 * down) * (dot(n, dir) * .58 + .42) / (1. + q * .092);
}
vec3 common_light(vec3 p, vec3 n) {
  float amb = mix(1., 1.45, uMood);
  vec3 c = vec3(.028, .042, .068) * amb * (n.y * .35 + .85);
  vec3 d = uTree.xyz - p; float q = dot(d, d);
  float in_atrio = step(uAtrio.x, p.x) * step(p.x, uAtrio.z) * step(uAtrio.y, p.z) * step(p.z, uAtrio.w);
  c += vec3(1., .48, .26) * uTree.w * mix(.09, 1.05, in_atrio) * (dot(n, d) * inversesqrt(q) * .5 + .5) / (1. + q * .055);
  vec3 t = p - uCam; q = dot(t, t) + .01; float k = inversesqrt(q);
  float cosA = dot(t, uDir) * k;
  float spot = smoothstep(.72, .88, cosA) * .12 + smoothstep(.86, .965, cosA) * .62 + smoothstep(.955, .997, cosA) * 1.12;
  c += vec3(.96, .95, .92) * spot * max(-dot(n, t) * k, 0.) * 1.05 / (1. + q * .036);
  // Il pacco brilla anche attraverso i vetri, ma non attraverso i solai.
  d = uGift.xyz - p; q = dot(d, d);
  c += vec3(1., .1, .06) * uGift.w * step(abs(d.y), 3.2) * (dot(n, d) * inversesqrt(q + .01) * .4 + .6) / (1. + q * .3);
  d = uFlash.xyz - p; q = dot(d, d);
  return c + vec3(1., .82, .55) * uFlash.w / (1. + q * .35);
}
vec3 finish(vec3 c, vec3 p) {
  vec3 t = p - uCam;
  float q = dot(t, t), k = dot(t, uDir) * inversesqrt(q + 1e-4);
  float edgeMin = mix(.44, .54, uMood);
  c = mix(c, FOG, 1. - exp(-q * mix(.0021, .0016, uMood))) * (edgeMin + (1. - edgeMin) * smoothstep(.58, .92, k)); // ai bordi dello sguardo fa più buio
  return c / (1. + .28 * c);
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

/** Ossa delle skin dei giocatori (0..11 corpo, 12 matrice arma). */
const BONES = PLAYER_BONES;
function drop(this: BufferAttribute): void { this.array = null as never; }

const LABEL_W = 512, LABEL_H = 96;
const LABEL_V = /* glsl */ `
uniform vec3 uAnchor;
uniform float uAspect;
varying vec2 vU;
void main() {
  vec4 v = viewMatrix * vec4(uAnchor, 1.);
  float dist = max(-v.z, 0.35);
  float h = clamp(dist * 0.068, 0.21, 0.82);
  v.xy += vec2(position.x * h * uAspect, position.y * h + h * 0.26);
  vU = uv;
  gl_Position = projectionMatrix * v;
}`;
const LABEL_F = /* glsl */ `
uniform sampler2D tLabel;
varying vec2 vU;
void main() {
  vec4 c = texture2D(tLabel, vU);
  if (c.a < 0.02) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}`;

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
  bool isSkin = (flag & 8) != 0;
  vec3 base = useTex ? texture2D(tSkin, vU).rgb : vTint;
  if (useRole) base *= vRole * 1.18;
  vec3 n = normalize(vN);
  vec3 hemi = mix(vec3(.045, .055, .078), vec3(.14, .165, .205), n.y * .5 + .5);
  vec3 keyDir = normalize(vec3(.25, .85, .35));
  float wrap = isSkin ? max(dot(n, keyDir) * .55 + .45, 0.) * .12 : 0.;
  vec3 c = base * (vLit + hemi + vec3(wrap * 1.15, wrap * .95, wrap * .85)) * vAO;
  vec3 vd = normalize(uCam - vP);
  float nv = max(dot(vd, n), 0.);
  float fres = 1. - nv;
  if (shiny) {
    vec3 h = normalize(vd + keyDir);
    float spec = pow(max(dot(n, h), 0.), 36.) * .85 + pow(max(dot(n, h), 0.), 8.) * .18;
    c += mix(vec3(1., .95, .82), base * 1.35 + vec3(.35), .45) * spec * vAO;
    c += mix(COLD, vec3(.85, .92, 1.), .4) * fres * fres * .55;
  } else {
    vec3 h = normalize(vd + keyDir);
    float sheen = pow(max(dot(n, h), 0.), isSkin ? 14. : 7.) * (isSkin ? .14 : .08);
    c += base * sheen * vAO;
    c += mix(COLD, vRole, useRole ? .42 : .12) * fres * fres * (isSkin ? .22 : .42);
  }
  gl_FragColor = vec4(finish(c, vP), 1.);
  #include <colorspace_fragment>
}`;

export interface SkinArt { geometries: BufferGeometry[]; texture: Texture; posScale: number; ids: string[]; heights: number[] }

export async function loadSkins(): Promise<SkinArt> {
  const [bin, bmp] = await Promise.all([
    fetch('/skin.bin').then((r) => r.arrayBuffer()),
    createImageBitmap(await (await fetch('/skin.webp')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }),
  ]);
  const head = new DataView(bin).getUint32(0, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, head))) as {
    modelli: { nome: string; v: number; t: number; alto?: number }[];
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
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  texture.onUpdate = () => { texture.image.data = null as never; };
  return { geometries, texture, posScale: info.posScale, ids: info.modelli.map((m) => m.nome), heights: info.modelli.map((m) => m.alto ?? 1.80) };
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

/** La neve cade solo fuori: dentro le stanze del piano terra, con un po' di margine, i fiocchi spariscono. */
const SNOW_V = (rooms: Room[]) => /* glsl */ `
uniform vec3 uCam; uniform float uTime; varying float vA;
void main() {
  vec3 p = position * vec3(28., 9., 28.);
  p += vec3(uTime * 2.6, -uTime * (1.1 + fract(position.x * 91.) * .9), uTime * .7);
  vec3 o = vec3(uCam.x - 14., -.2, uCam.z - 14.);
  p = o + mod(p - o, vec3(28., 9., 28.));
  bool dentro = ${rooms.filter((r) => r.floor === 0).map((r) => `(p.x > ${(r.x1 - 0.3).toFixed(2)} && p.x < ${(r.x2 + 0.3).toFixed(2)} && p.z > ${(r.z1 - 0.3).toFixed(2)} && p.z < ${(r.z2 + 0.3).toFixed(2)})`).join(' || ')};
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
  /** Tetto, lampade e alto dei muri: pezzi larghi che si vedono da tutte le stanze senza solaio. */
  readonly #attic: { mesh: Mesh; c: readonly number[]; half: readonly number[]; far: readonly number[] }[] = [];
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
    uFlash: { value: new Vector4() }, uGift: { value: new Vector4() }, uZone: { value: new Float32Array(ZONES) }, uSilY: { value: new Float32Array(SIL) }, uPow: { value: new Float32Array(0) }, uTime: { value: 0 }, uTwinkle: { value: 1 }, uMood: { value: 0 }, uSilN: { value: 0 },
    uSil: { value: Array.from({ length: SIL }, () => new Vector4()) }, uLamps: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
  };
  /** Un pezzo per varco, più le tapparelle: compaiono, cedono e spariscono. */
  readonly #gates: { mesh: Mesh; y: number; gate: number; shutter: boolean; glass: boolean; open: number }[] = [];
  /** Timbratrici dei badge: presenti in Brinati, rimosse in Free for All / Deathmatch a squadre. */
  readonly #badges: { mesh: Mesh; room: number }[] = [];
  /** Rastrelliere extra al muro: visibili solo in Free for All / Deathmatch a squadre. */
  readonly #dmRacks: { mesh: Mesh; room: number }[] = [];
  readonly #passable: Uint8Array;
  readonly #signals: InstancedMesh;
  readonly #rackGuns: { mesh: Mesh; room: number; u: GunUniforms; dmOnly?: boolean }[] = [];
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
  readonly #snocGuns: Mesh[] = [];
  readonly #snocMat: ShaderMaterial & { uniforms: GunUniforms };
  readonly #snocSpot: Point | undefined;
  #snocSparkT = 0;
  readonly #grenadeMesh: InstancedMesh;
  readonly #rocketMesh: InstancedMesh;
  readonly #dropMeshes: InstancedMesh[];
  readonly #wdropMeshes: { mesh: Mesh; wid: number; up: boolean }[] = [];
  readonly #wdropMat: ShaderMaterial & { uniforms: GunUniforms };
  readonly #wdropUpMat: ShaderMaterial & { uniforms: GunUniforms };
  readonly #gData = new Float32Array(MAX_GRENADES * 8);
  #gCount = 0;
  readonly #bg = new Float32Array(BITS);
  #signMesh!: Mesh;
  #signGates: { at: number; gate?: number; when?: boolean; brinatiOnly?: boolean; dmOnly?: boolean; buy?: boolean }[] = [];
  #signIdx!: Uint16Array;
  #gatesShown = -1;
  #modeShown = -1;
  #fresh = true;
  readonly #calm: boolean;
  readonly #trapRooms: Room[];
  readonly #mates: InstancedMesh[] = [];
  readonly #mateAttr: InstancedBufferAttribute[] = [];
  readonly #mateData: Float32Array[] = [];
  readonly #mateSkin = new Uint8Array(MAX_PLAYERS);
  readonly #mateUpgraded = new Uint8Array(MAX_PLAYERS);
  readonly #mCounts = new Int32Array(6);
  readonly #skinIds: string[];
  readonly #skinHeights: number[];
  readonly #tPBones: DataTexture;
  readonly #weaponGeos: BufferGeometry[];
  readonly #torchGeo: BufferGeometry;
  readonly #mateWeapons: { mesh: Mesh; u: GunUniforms; wid: number }[] = [];
  readonly #mateLabels: { mesh: Mesh; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: CanvasTexture; anchor: Vector3; text: string; color: string; through: boolean }[] = [];
  readonly #herd: Herd;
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

  constructor(canvas: HTMLCanvasElement, sim: Sim, cfg: Config, calm: boolean, art: Art, site: Site, brinati: FoeArt, skins: SkinArt) {
    this.#sim = sim;
    this.#calm = calm;
    this.#trapRooms = [0, 1].map((a) => sim.map.rooms[sim.map.points.find((p) => p.kind === POINT.trappola && p.arg === a)!.room]!);
    const map = this.#map = sim.map;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(new Color(0.009, 0.017, 0.031));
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
      else if (what === 'tetto') { mesh.frustumCulled = true; this.#attic.push({ mesh, c: m.info.c, half: m.info.half, far: m.info.far }); }
      else if (what === 'timbratrice') { this.#badges.push({ mesh, room: i }); }
      else if (what === 'rastrelliera-dm') { this.#dmRacks.push({ mesh, room: i }); }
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
    // Le 6 skin dei giocatori con skinning GPU a 13 ossa da `tPBones` (39 texel × 6 giocatori).
    this.#skinIds = skins.ids;
    this.#skinHeights = skins.heights;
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
    this.#herd = new Herd(sim, brinati, this.#u, LIGHT, LAMPS, calm);
    this.scene.add(...this.#herd.meshes);
    this.#herd.onBreak = (x, y, z, kind) => { // schegge minute e brina attorno al corpo che si spacca
      const k = kind === 2 ? 1.25 : 1;
      this.burst(x, y + 1.1 * k, z, calm ? 10 : 24, 4.4, 0.03 * k, 0.6, 0.86, 1.1, 1.3);
      this.puff(x, y + 1.15 * k, z, 1.05 * k, 0.72, 0.87, 1, 0.45, 0.8);
    };
    const glow = { blending: AdditiveBlending, depthWrite: false, transparent: true };
    this.#bulbs = instanced(quad, mat(BULB_V, BULB_F, glow), a.lightMats, a.lightColors);
    this.#bits = instanced(cube, body, new Float32Array(BITS * 16), new Float32Array(BITS * 3));
    this.#signals = instanced(quad, this.#bulbs.material as ShaderMaterial, new Float32Array(SIGNALS * 16), new Float32Array(SIGNALS * 3));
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
    const snow = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(flakes, 3)), mat(SNOW_V(map.rooms), SNOW_F, glow));
    snow.frustumCulled = false;
    this.scene.add(snow);
    const facing = (s: { nx: number; nz: number }) => Math.atan2(s.nx, s.nz) + Math.PI / 2;
    for (const r of map.racks) {
      const look = gunMaterial(art, {}, { uToWorld: this.#toWorld }), m = new Mesh(art.forms.get(r.arma)!, look), y = r.floor * FLOOR_H;
      m.position.set(r.x + r.nx * 0.12, y + 1.4, r.z + r.nz * 0.12);
      m.rotation.y = facing(r);
      m.scale.setScalar(1.5);
      this.scene.add(m);
      this.#rackGuns.push({ mesh: m, room: r.room, u: look.uniforms, ...(r.dmOnly ? { dmOnly: true } : {}) });
      const w = cfg.armi.find((k) => k.id === r.arma)!;
      for (const dm of r.dmOnly ? [true] : [false, true]) {
        const price = energia(sim.rackPrice(w, !w.costo, dm));
        map.signs.push({ text: `${w.nome}  ${w.costo ? price : `munizioni ${price}`}`, x: r.x + r.nx * 0.08, y: y + 1.95, z: r.z + r.nz * 0.08, nx: r.nx, nz: r.nz, size: 0.17, brinatiOnly: !dm, dmOnly: dm, buy: true });
      }
    }
    const shown = gunMaterial(art, {}, { uToWorld: this.#toWorld, uLit: { value: 1 }, uWarm: { value: 0.5 } });
    this.#snocMat = gunMaterial(art, {}, { uToWorld: this.#toWorld, uLit: { value: 1.1 }, uWarm: { value: 0.6 }, uGlow: { value: 1.8 } });
    this.#snocSpot = map.points.find((p) => p.kind === POINT.snocutrice);
    this.#weaponGeos = cfg.armi.map((w) => art.forms.get(w.id)!);
    this.#torchGeo = art.forms.get('x-torcia')!;
    for (const geo of this.#weaponGeos) {
      const m = new Mesh(geo, shown); m.frustumCulled = false; m.visible = false; m.scale.setScalar(1.6); this.scene.add(m); this.#giftGuns.push(m);
      const sm = new Mesh(geo, this.#snocMat); sm.frustumCulled = false; sm.visible = false; sm.scale.setScalar(1.55); this.scene.add(sm); this.#snocGuns.push(sm);
    }
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const look = gunMaterial(art, {}, { uToWorld: this.#toWorld });
      const m = new Mesh(this.#weaponGeos[0]!, look);
      m.matrixAutoUpdate = false;
      m.visible = false;
      this.scene.add(m);
      this.#mateWeapons.push({ mesh: m, u: look.uniforms, wid: 1 });
      const c = document.createElement('canvas');
      c.width = LABEL_W; c.height = LABEL_H;
      const ctx = c.getContext('2d')!;
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      tex.minFilter = LinearMipmapLinearFilter;
      tex.magFilter = LinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 4;
      const anchor = new Vector3();
      const labelMesh = new Mesh(quad, new ShaderMaterial({
        vertexShader: LABEL_V,
        fragmentShader: LABEL_F,
        uniforms: { uAnchor: { value: anchor }, uAspect: { value: LABEL_W / LABEL_H }, tLabel: { value: tex } },
        transparent: true,
        depthTest: true,
        depthWrite: false,
      }));
      labelMesh.frustumCulled = false;
      labelMesh.visible = false;
      labelMesh.renderOrder = 4;
      this.scene.add(labelMesh);
      this.#mateLabels.push({ mesh: labelMesh, canvas: c, ctx, tex, anchor, text: '', color: '#f4f8fc', through: false });
    }
    const e = cfg.gioco.sede!, prices = [0, e.badgeSicurezza, e.badgeStraordinari, e.badgeSalute];
    for (const q of map.points) {
      const text = q.kind === POINT.generale ? 'Quadro generale' : q.kind === POINT.inverter ? 'Inverter FV · Sblocco Ala Est' : q.kind === POINT.quadro ? `Corrente: ${map.zones[q.arg]!.nome}` : q.kind === POINT.timbratrice ? `${BADGE_NAMES[q.arg]}  ${energia(prices[q.arg]!)}` : q.kind === POINT.trappola ? `${TRAP_NAMES[q.arg]}  ${energia(e.trappola!)}` : q.kind === POINT.granate ? `Palline  ${energia(cfg.gioco.granate.costo)}` : q.kind === POINT.snocutrice ? `SNOCUTRICE  ${energia(e.snocutrice!)}` : '';
      const brinatiOnly = q.kind === POINT.timbratrice || q.kind === POINT.generale || q.kind === POINT.quadro || q.kind === POINT.inverter;
      if (text) map.signs.push({ text, x: q.x + q.nx * (q.kind === POINT.snocutrice ? 0.11 : 0.03), y: q.floor * FLOOR_H + (q.kind === POINT.generale || q.kind === POINT.inverter ? 2.35 : q.kind === POINT.snocutrice ? 2.86 : q.kind === POINT.granate ? 2.02 : q.kind === POINT.timbratrice ? 2.02 : 1.9), z: q.z + q.nz * (q.kind === POINT.snocutrice ? 0.11 : 0.03), nx: q.nx, nz: q.nz, size: q.kind === POINT.snocutrice ? 0.24 : q.kind === POINT.timbratrice ? 0.17 : 0.15, ...(brinatiOnly ? { brinatiOnly: true } : { buy: true }) });
      if (q.kind === POINT.granate) {
        const gLook = gunMaterial(art, {}, { uToWorld: this.#toWorld, uGlow: { value: 1.3 } }), gGeo = art.forms.get('x-granata')!;
        for (const off of [-0.3, -0.1, 0.1, 0.3]) {
          const m = new Mesh(gGeo, gLook);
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
    this.#wdropMat = gunMaterial(art, {}, { uToWorld: this.#toWorld, uLit: { value: 1.05 }, uWarm: { value: 0.55 }, uGlow: { value: 1.45 } });
    this.#wdropUpMat = gunMaterial(art, {}, { uToWorld: this.#toWorld, uLit: { value: 1.15 }, uWarm: { value: 0.65 }, uGlow: { value: 2.0 }, uUpgraded: { value: 1 } });
    for (let k = 0; k < MAX_WEAPON_DROPS; k++) {
      const m = new Mesh(this.#weaponGeos[0]!, this.#wdropMat);
      m.frustumCulled = false;
      m.visible = false;
      m.scale.setScalar(1.45);
      this.scene.add(m);
      this.#wdropMeshes.push({ mesh: m, wid: 1, up: false });
    }
    this.scene.add(this.#signMesh = this.#signs());
    this.#trails = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }), TRAILS);
    this.#trails.setColorAt(0, new Color());
    this.#trails.frustumCulled = false;
    this.#clouds = new Sprites(art, PUFFS, false);
    this.#blasts = new Blasts(art.effects, calm);
    this.scene.add(this.#trails, this.#clouds.mesh, this.#blasts.group);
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
      const w = Math.min(COL - 4, g.measureText(t).width + 30), closed = /\d k?Wh$/.test(t), x = Math.floor(i / ROWS) * COL, y = (i % ROWS) * ROW;
      const badgeIdx = BADGE_NAMES.findIndex((bn, k) => k > 0 && t.startsWith(bn));
      const snoc = t.startsWith('SNOCUTRICE');
      g.fillStyle = snoc ? '#241442' : badgeIdx > 0 ? ['#102b52', '#0e3c20', '#4c1116'][badgeIdx - 1]! : closed ? '#3a2410' : '#14222e';
      g.fillRect(x, y, w, ROW - 2);
      if (snoc) { g.fillStyle = '#ffd24c'; g.fillRect(x, y, 6, ROW - 2); g.fillStyle = '#38f0ff'; g.fillRect(x + w - 6, y, 6, ROW - 2); }
      else if (badgeIdx > 0) { g.fillStyle = BADGE_COLORS[badgeIdx]!; g.fillRect(x, y, 6, ROW - 2); }
      g.fillStyle = snoc ? '#ffe57a' : badgeIdx > 0 ? BADGE_COLORS[badgeIdx]! : closed ? '#ffb454' : '#cfe0ec';
      g.fillText(t, x + 15, y + ROW / 2);
      return w;
    });
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const s of this.#map.signs) {
      if (s.gate !== undefined || s.brinatiOnly || s.dmOnly || s.buy) this.#signGates.push({ at: idx.length, gate: s.gate, when: s.when, brinatiOnly: s.brinatiOnly, dmOnly: s.dmOnly, buy: s.buy });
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
    this.#blasts.update(dt, this.light.level);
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

  /** Una luce sola per tutti: un bagliore più debole non spegne quello più forte. `fade`: quanto in fretta cala. */
  flash(x: number, y: number, z: number, power: number, fade = 26): void { if (this.#u.uFlash.value.w > power * 1.5) return; this.#u.uFlash.value.set(x, y, z, power); this.#fade = fade; }

  /** Una pallina o un razzo che scoppia: fuoco, onda, schegge, scie di scintille. */
  blast(x: number, y: number, z: number, radius: number): void {
    const calm = this.#calm, floor = this.#sim.x.ground(x, z, y > FLOOR_H - 0.3 ? 1 : 0);
    this.#blasts.add(x, y, z, floor, radius);
    this.flash(x, y + 0.5, z, calm ? 1.5 : 6, calm ? 12 : 7);
    this.burst(x, y + 0.25, z, calm ? 14 : 40, 9, 0.05, 1.8, 0.8, 0.2, 1.1); // tizzoni
    this.burst(x, y + 0.25, z, calm ? 8 : 26, 7, 0.042, 0.95, 0.14, 0.1, 1.6); // vetro rosso e oro
    this.burst(x, y + 0.25, z, calm ? 4 : 14, 7.5, 0.036, 1.3, 0.95, 0.35, 1.6);
    for (let k = 0; k < (calm ? 6 : 18); k++) {
      const a = Math.random() * 6.283, up = 0.12 + Math.random() * 0.85, side = Math.sqrt(1 - up * up), L = radius * (0.4 + Math.random() * 0.45);
      this.trace(x, y + 0.15, z, x + Math.cos(a) * side * L, y + 0.15 + up * L * 0.75, z + Math.sin(a) * side * L, 1.5, 0.75 + Math.random() * 0.3, 0.25, 0.16 + Math.random() * 0.2);
    }
  }
  setGrenades(count: number, data: Float32Array): void {
    this.#gCount = Math.min(MAX_GRENADES, count);
    if (this.#gCount > 0) this.#gData.set(data.subarray(0, this.#gCount * 8));
  }
  color(i: number, css: string): void { this.#sim.anim.pcolor.set(lin(css), i * 3); }
  skin(i: number, id: string): void {
    const idx = this.#skinIds.indexOf(id);
    this.#mateSkin[i] = idx < 0 ? 0 : idx;
  }
  setMateUpgraded(i: number, upgraded: boolean): void { this.#mateUpgraded[i] = upgraded ? 1 : 0; }
  name(i: number, text: string, color = '#f4f8fc', throughWalls = false): void {
    const L = this.#mateLabels[i];
    if (!L) return;
    if (L.through !== throughWalls) {
      L.through = throughWalls;
      const mat = L.mesh.material as ShaderMaterial;
      mat.depthTest = !throughWalls;
      mat.needsUpdate = true;
      L.mesh.renderOrder = throughWalls ? 6 : 4;
    }
    if (L.text === text && L.color === color) return;
    L.text = text;
    L.color = color;
    const g = L.ctx;
    g.clearRect(0, 0, LABEL_W, LABEL_H);
    if (text) {
      g.font = '700 54px system-ui, "Segoe UI", sans-serif';
      const w = g.measureText(text).width;
      if (w > LABEL_W - 44) g.font = `700 ${Math.max(26, Math.floor(54 * ((LABEL_W - 44) / w)))}px system-ui, "Segoe UI", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 9;
      g.strokeStyle = 'rgba(4, 10, 18, 0.88)';
      g.strokeText(text, LABEL_W / 2, LABEL_H / 2 + 2);
      g.fillStyle = color;
      g.fillText(text, LABEL_W / 2, LABEL_H / 2 + 2);
    }
    L.tex.needsUpdate = true;
  }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  readonly #blasts: Blasts;
  #fade = 26;
  readonly #roll = new Float32Array(MAX_GRENADES);
  readonly #rollAxis = new Vector3(0, 1, 0);
  readonly #rollSize = new Vector3(1.25, 1.25, 1.25);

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
    const curMode = this.#sim.match[M.mode]!, dm = isDmModeId(curMode), gunGame = curMode === MODE.GUN_GAME;
    if (gates !== this.#gatesShown || curMode !== this.#modeShown) {
      this.#gatesShown = gates;
      this.#modeShown = curMode;
      const index = this.#signMesh.geometry.getIndex()!, to = index.array as Uint16Array;
      to.set(this.#signIdx);
      for (const s of this.#signGates) {
        const hideGate = s.gate !== undefined && (gates >>> s.gate & 1) !== Number(s.when);
        const hideMode = (s.brinatiOnly === true && dm) || (s.dmOnly === true && !dm) || (s.buy === true && gunGame);
        if (hideGate || hideMode) to.fill(0, s.at, s.at + 6);
      }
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

    const BADGE_RGB: [number, number, number][] = [[0.2, 0.72, 1.0], [0.2, 1.0, 0.48], [1.0, 0.24, 0.26]];
    for (let k = 0; k < map.points.length && !gunGame; k++) { // nel Gioco delle armi non si usa niente: spie spente
      const q = map.points[k]!;
      if (!this.#seen[q.room]) continue;
      const room = map.rooms[q.room]!, x = q.x + q.nx * 0.2, z = q.z + q.nz * 0.2, y = room.y + 1.72, power = site[S.lit]! >>> room.zone & 1, blink = this.#calm ? 0.8 : 0.55 + 0.45 * Math.sin(t * 5);
      if (q.kind === POINT.generale) { if (!dm) { if (site[S.grid]) light(x, y + 0.5, z, 0.026, 0.1, 0.9, 0.3); else light(x, y + 0.5, z, 0.034, blink, blink * 0.5, 0.05); } }
      else if (q.kind === POINT.quadro) { if (!dm) { if (site[S.lit]! >>> q.arg & 1) light(x, y, z, 0.024, 0.1, 0.9, 0.3); else if (site[S.grid]) light(x, y, z, 0.024, 0.9, 0.12, 0.05); } }
      else if (q.kind === POINT.timbratrice) {
        if (!dm) {
          const rgb = BADGE_RGB[q.arg - 1] ?? [1, 0.62, 0.15];
          const pulse = this.#calm ? 0.95 : 0.78 + 0.22 * Math.sin(t * 3.2 + q.arg * 2);
          if (power) {
            light(q.x + q.nx * 0.28, room.y + 1.78, q.z + q.nz * 0.28, 0.14, rgb[0] * pulse, rgb[1] * pulse, rgb[2] * pulse, 1);
            light(q.x + q.nx * 0.3, room.y + 1.58, q.z + q.nz * 0.3, 0.044, rgb[0], rgb[1], rgb[2]);
            light(q.x + q.nx * 0.32, room.y + 1.19, q.z + q.nz * 0.32, 0.034, rgb[0] * 0.85, rgb[1] * 0.85, rgb[2] * 0.85);
          } else {
            light(q.x + q.nx * 0.3, room.y + 1.76, q.z + q.nz * 0.3, 0.024, rgb[0] * 0.25 * blink, rgb[1] * 0.25 * blink, rgb[2] * 0.25 * blink);
          }
        }
      }
      else if (q.kind === POINT.snocutrice) {
        const st = site[S.snocState]!, sx = q.x + q.nx * 0.34, sz = q.z + q.nz * 0.34;
        const p1 = this.#calm ? 0.9 : 0.65 + 0.35 * Math.sin(t * (st === 1 ? 26 : 3.8));
        const p2 = this.#calm ? 0.9 : 0.65 + 0.35 * Math.cos(t * (st === 1 ? 31 : 4.4));
        if (power) {
          light(q.x + q.nx * 0.18 + q.nz * 0.42, room.y + 2.56, q.z + q.nz * 0.18 - q.nx * 0.42, st === 1 ? 0.12 : 0.065, 0.22 * p1, 0.94 * p1, 1.0 * p1);
          light(q.x + q.nx * 0.18 - q.nz * 0.42, room.y + 2.56, q.z + q.nz * 0.18 + q.nx * 0.42, st === 1 ? 0.12 : 0.065, 0.82 * p2, 0.34 * p2, 1.0 * p2);
          light(sx, room.y + 1.25, sz, st === 1 ? 0.26 : st === 2 ? 0.22 : 0.12, st === 2 ? 1.0 : 0.35 * p1, st === 2 ? 0.86 : 0.9 * p2, st === 2 ? 0.35 : 1.0, 1);
        } else {
          light(sx, room.y + 1.82, sz, 0.032, 0.55 * blink, 0.25 * blink, 0.75 * blink);
        }
      }
      else if (q.kind === POINT.trappola) { if (power && f[S.trapWait + q.arg]! <= 0) light(x, y - 0.12, z, 0.03, blink, 0.08, 0.04); }
      else if (q.kind === POINT.granate) light(x, y + 0.04, z, 0.026, 1, 0.68, 0.18);
      else if (q.kind === POINT.inverter) { if (!dm) { if (site[S.inverter]) light(x, y + 0.35, z, 0.03, 0.12, 0.95, 0.35); else light(x, y + 0.35, z, 0.038, blink, blink * 0.48, 0.06); } }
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
        // Rotola nel verso in cui va, tanto più in fretta quanto più corre.
        const dx = this.#gData[o + 5]!, dz = this.#gData[o + 7]!, run = Math.hypot(dx, dz), at = gn * 16, m = this.#m;
        this.#roll[k] = this.#roll[k]! + dt * Math.min(16, 1 + run * 38);
        if (run > 0.004) this.#rollAxis.set(dz / run, 0, -dx / run); else this.#rollAxis.set(0, 1, 0);
        m.makeRotationAxis(this.#rollAxis, this.#roll[k]!).scale(this.#rollSize).setPosition(gx, gy, gz).toArray(gm, at);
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
    this.#wdropUpMat.uniforms.uTime.value = t;
    const wdf = this.#sim.wdrops, wdu = this.#sim.wdropsU;
    for (let k = 0; k < MAX_WEAPON_DROPS; k++) {
      const slot = this.#wdropMeshes[k]!, wo = k * WEAPON_DROP_WORDS;
      const ttl = wdf[wo + WD.ttl]!, wid = wdu[wo + WD.weapon]!, up = wdu[wo + WD.upgraded]! !== 0;
      if (ttl <= 0 || wid < 1 || wid > this.#weaponGeos.length) {
        slot.mesh.visible = false;
        continue;
      }
      const dx = wdf[wo + WD.x]!, dy = wdf[wo + WD.y]!, dz = wdf[wo + WD.z]!;
      const phase = dx * 1.3 + dz * 0.9;
      if (ttl < 5.0 && Math.sin(t * (ttl < 2.0 ? (this.#calm ? 10 : 28) : (this.#calm ? 6 : 14)) + phase) < 0) {
        slot.mesh.visible = false;
        continue;
      }
      if (slot.wid !== wid) {
        slot.mesh.geometry = this.#weaponGeos[wid - 1]!;
        slot.wid = wid;
      }
      if (slot.up !== up) {
        slot.mesh.material = up ? this.#wdropUpMat : this.#wdropMat;
        slot.up = up;
      }
      const hy = dy + 0.62 + (this.#calm ? 0 : Math.sin(t * 2.8 + phase) * 0.08);
      slot.mesh.position.set(dx, hy, dz);
      slot.mesh.rotation.set(0.1, this.#calm ? phase : t * 1.35 + phase, 0.14);
      slot.mesh.visible = true;
      if (up) {
        const pulse = this.#calm ? 0.5 : 0.5 + 0.5 * Math.sin(t * 4.5 + phase);
        light(dx, hy, dz, 0.22, 1.85 - pulse * 1.35, 1.35 + pulse * 0.35, 0.35 + pulse * 1.55, 1);
      } else {
        light(dx, hy, dz, 0.16, 0.85, 1.2, 1.45, 1);
      }
    }
    for (let a = 0; a < 2; a++) if (f[S.trapT + a]! > 0) { // la scarica riempie la stanza, da una parete all'altra
      const r = this.#trapRooms[a]!;
      for (let k = 0; k < 40; k++) {
        const g = (k * 0.618) % 1, h = 0.2 + ((k * 7) % 10) / 4, on = this.#calm ? 0.8 : 0.4 + 0.6 * Math.abs(Math.sin(t * 31 + k * 2.1));
        light(r.x1 + (r.x2 - r.x1) * ((k + 0.5) / 40), r.y + h, r.z1 + 0.15 + (r.z2 - r.z1 - 0.3) * g, 0.07, on, on * (0.3 + 0.4 * (k % 3)), k % 3 === 2 ? on : 0.1);
      }
    }

    // Il pacco: chiuso respira, pagato sobbalza, poi si apre sull'arma di chi ha pagato.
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
        const gun = state >= 2 ? this.#giftGuns[site[S.giftW]! - 1] : undefined;
        if (gun) {
          gun.visible = true;
          gun.position.set(spot.x + spot.nx * 0.36, y + 1.22 + (this.#calm ? 0 : Math.sin(t * 2) * 0.03), spot.z + spot.nz * 0.36);
          gun.rotation.y = Math.atan2(spot.nx, spot.nz) + Math.PI / 2;
        }
      }
    } else u.uGift.value.w = 0;
    // SNOCUTRICE: elaborazione con scintille e restituzione dell'arma scintillante e viva.
    for (const m of this.#snocGuns) m.visible = false;
    this.#snocMat.uniforms.uTime.value = t;
    const snoc = this.#snocSpot, snocState = site[S.snocState]!, snocW = site[S.snocW]!;
    if (snoc && snocState > 0 && snocW >= 1 && snocW <= this.#snocGuns.length && this.#seen[snoc.room]) {
      const gun = this.#snocGuns[snocW - 1]!, sy = snoc.floor * FLOOR_H;
      const baseYaw = Math.atan2(snoc.nx, snoc.nz) + Math.PI / 2;
      // Centra le armi lunghe nella camera di forgiatura (la canna punta verso -z locale).
      const centerOff = 0.2;
      if (snocState === 1) {
        const prog = Math.max(0, Math.min(1, 1 - f[S.snocT]! / 3.5));
        this.#snocMat.uniforms.uUpgraded.value = prog > 0.35 ? 1 : 0;
        const depth = 0.2 + Math.sin(prog * Math.PI) * 0.05;
        const jitter = this.#calm ? 0 : Math.sin(t * 58) * 0.012;
        gun.position.set(snoc.x + snoc.nx * depth + snoc.nz * (centerOff + jitter), sy + 1.24 + (this.#calm ? 0 : Math.cos(t * 43) * 0.015), snoc.z + snoc.nz * depth - snoc.nx * (centerOff + jitter));
        gun.rotation.set(0, baseYaw + (this.#calm ? 0 : Math.sin(t * 14) * 0.22), 0);
        gun.visible = true;
        if ((this.#snocSparkT -= dt) <= 0) {
          this.#snocSparkT = this.#calm ? 0.16 : 0.055;
          const sx = snoc.x + snoc.nx * 0.34, sz = snoc.z + snoc.nz * 0.34;
          const col = (Math.floor(t * 15) % 3);
          const [r, g, b] = col === 0 ? [1.8, 1.35, 0.25] : col === 1 ? [0.25, 1.7, 1.9] : [1.4, 0.45, 1.9];
          this.burst(sx, sy + 1.26, sz, this.#calm ? 3 : 7, 3.6, 0.024, r, g, b, 0.52);
          if (!this.#calm && Math.random() < 0.3) this.puff(sx, sy + 1.26, sz, 0.42, 0.55, 0.9, 1.0, 0.38, 0.45);
        }
      } else {
        this.#snocMat.uniforms.uUpgraded.value = 1;
        const bob = this.#calm ? 0 : Math.sin(t * 3.2) * 0.035;
        gun.position.set(snoc.x + snoc.nx * 0.42 + snoc.nz * centerOff, sy + 1.3 + bob, snoc.z + snoc.nz * 0.42 - snoc.nx * centerOff);
        gun.rotation.set(0, baseYaw + (this.#calm ? 0 : Math.sin(t * 1.4) * 0.14), 0);
        gun.visible = true;
        if ((this.#snocSparkT -= dt) <= 0) {
          this.#snocSparkT = this.#calm ? 0.35 : 0.16;
          this.burst(snoc.x + snoc.nx * 0.42, sy + 1.32, snoc.z + snoc.nz * 0.42, 2, 1.5, 0.018, 1.6, 1.35, 0.35, 0.45);
        }
      }
    }
    this.#signals.count = ns;
    this.#signals.visible = ns > 0;
    if (ns) { this.#signals.instanceMatrix.needsUpdate = true; this.#signals.instanceColor!.needsUpdate = true; }
  }

  /** Dopo un salto nel tempo (partita nuova, rientro) i varchi vanno mostrati com'è adesso, senza animarli. */
  refresh(): void { this.#fresh = true; this.#herd.clear(); }

  /** `feet`: quota dei piedi, da cui si capisce il piano. */
  draw(x: number, y: number, z: number, feet: number, yaw: number, pitch: number, dt: number, weapon: { scene: Scene; camera: PerspectiveCamera } | null): void {
    const cam = this.camera, u = this.#u, a = this.#sim.anim, map = this.#map;
    cam.position.set(x, y, z);
    cam.rotation.set(pitch, yaw, this.roll);
    u.uCam.value.set(x, y, z);
    u.uDir.value.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    u.uTime.value += dt;
    u.uFlash.value.w *= Math.exp(-dt * this.#fade);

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
    let open = false;
    for (let i = 0; i < map.rooms.length; i++) {
      const on = this.#seen[i] === 1, solid = this.#rooms[i], leaf = this.#cuts[i];
      if (on && map.rooms[i]!.tall && !map.rooms[i]!.pareti) open = true; // una stanza chiusa ha il suo tetto
      if (solid) solid.visible = on;
      if (leaf) leaf.visible = on;
      if (!on || !solid) continue; // i vuoti stanno tutti nel tetto
      const q = map.rooms[i]!, away = Math.hypot(Math.max(q.x1 - x, 0, x - q.x2), Math.max(q.z1 - z, 0, z - q.z2)), far = away > 7 ? 2 : away > 3 ? 0 : -1; // da lontano i dettagli minuti non si vedono: non si disegnano
      solid.renderOrder = away - 1000; // prima le vicine: coprono le lontane e la scheda grafica non le colora per niente
      solid.geometry.setDrawRange(0, far < 0 ? Infinity : this.#coarse[i * 4 + far]!);
      if (leaf) leaf.geometry.setDrawRange(0, far < 0 ? Infinity : this.#coarse[i * 4 + far + 1]!);
      this.roomsDrawn++;
      if (lamps < LAMPS && map.rooms[i]!.over < 0) { // della fila di neon conta il tratto più vicino a chi guarda
        const l = u.uLamps.value[lamps++]!.copy(this.#lampOf[i]!), hx = this.#tube[i * 3]!, hz = this.#tube[i * 3 + 1]!;
        l.x += Math.max(-hx, Math.min(hx, x - l.x)); l.z += Math.max(-hz, Math.min(hz, z - l.z)); l.w = Math.min(1, l.w * 1.15) * power[i]!;
      }
    }
    for (; lamps < LAMPS; lamps++) u.uLamps.value[lamps]!.set(0, -50, 0, 0);
    for (const q of this.#attic) { // dopo le stanze, che ne coprono buona parte
      q.mesh.visible = open; if (!open) continue;
      const away = Math.hypot(Math.max(Math.abs(q.c[0]! - x) - q.half[0]!, 0), Math.max(Math.abs(q.c[2]! - z) - q.half[2]!, 0));
      q.mesh.renderOrder = away - 500;
      q.mesh.geometry.setDrawRange(0, away > 9 ? q.far[1]! : away > 3 ? q.far[0]! : Infinity);
    }

    const dm = isDmModeId(this.#sim.match[M.mode]!), shops = this.#sim.match[M.mode] !== MODE.GUN_GAME;
    u.uMood.value = dm ? 1 : 0;
    for (const g of this.#gates) { const q = map.gates[g.gate]!; g.mesh.visible = g.open < 1 && (this.#seen[q.rooms[0]] === 1 || this.#seen[q.rooms[1]] === 1); }
    for (const b of this.#badges) { b.mesh.visible = !dm && this.#seen[b.room] === 1; }
    for (const r of this.#dmRacks) { r.mesh.visible = dm && shops && this.#seen[r.room] === 1; }
    for (const g of this.#rackGuns) { g.mesh.visible = shops && (!g.dmOnly || dm) && this.#seen[g.room] === 1; g.u.uLit.value = this.#levelOf(g.room); }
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
    // Raggruppa i compagni visibili nelle 6 skin, aggiorna `tPBones`, armi in mano ed etichette nome 3D.
    const mCounts = this.#mCounts;
    mCounts.fill(0);
    const pb = a.pboneMats;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const show = a.pshow[i]!;
      const mw = this.#mateWeapons[i]!;
      const ml = this.#mateLabels[i]!;
      if (!show) {
        mw.mesh.visible = false;
        ml.mesh.visible = false;
        continue;
      }
      const sk = this.#mateSkin[i]!;
      const at = mCounts[sk]!++ * 4;
      const md = this.#mateData[sk]!;
      md[at] = i;
      md[at + 1] = a.pcolor[i * 3]!;
      md[at + 2] = a.pcolor[i * 3 + 1]!;
      md[at + 3] = a.pcolor[i * 3 + 2]!;

      const mx = a.px[i]!, my = a.py[i]!, mz = a.pz[i]!;
      const mFloor = my > FLOOR_H - 0.1 ? 1 : 0;
      let mRoom = map.rooms.length;
      for (let r = 0; r < map.rooms.length; r++) {
        const rm = map.rooms[r]!;
        if (rm.floor === mFloor && mx >= rm.x1 && mx <= rm.x2 && mz >= rm.z1 && mz <= rm.z2) { mRoom = r; break; }
      }

      // Arma 3D impugnata dal compagno (matrice mondo nell'osso 12).
      const wid = a.pweapon[i]! || 1;
      const geo = wid === TORCH ? this.#torchGeo : this.#weaponGeos[wid - 1];
      if (geo) {
        if (mw.wid !== wid) { mw.mesh.geometry = geo; mw.wid = wid; }
        const o = (i * BONES + 12) * 12;
        mw.mesh.matrix.set(
          pb[o]!, pb[o + 1]!, pb[o + 2]!, pb[o + 3]!,
          pb[o + 4]!, pb[o + 5]!, pb[o + 6]!, pb[o + 7]!,
          pb[o + 8]!, pb[o + 9]!, pb[o + 10]!, pb[o + 11]!,
          0, 0, 0, 1,
        );
        mw.mesh.matrixWorldNeedsUpdate = true;
        mw.u.uLit.value = mRoom < map.rooms.length ? this.#levelOf(mRoom) : 0.35;
        mw.u.uUpgraded.value = this.#mateUpgraded[i]!;
        mw.u.uTime.value = time;
        const tdx = T.x - mx, tdy = T.y - (my + 1.3), tdz = T.z - mz, tq = tdx * tdx + tdy * tdy + tdz * tdz;
        mw.u.uWarm.value = (T.w * (mx > A.x && mx < A.z && mz > A.y && mz < A.w ? 1 : 0.12) * 1.5) / (1 + tq * 0.05);
        mw.u.uWarmDir.value.set(tdx, tdy, tdz).normalize();
        mw.mesh.visible = true;
      } else {
        mw.mesh.visible = false;
      }

      // Etichetta nome fissa sopra il compagno (si abbassa da accovacciato): visibile anche attraverso i muri per gli alleati TDM.
      if (show === 1 && ml.text !== '') {
        const inView = ml.through || mRoom === map.rooms.length || this.#seen[mRoom] === 1 || this.#sim.x.sight(x, feet, z, mx, my, mz) !== 0;
        ml.mesh.visible = inView;
        const cDrop = (a.pflags[i]! & 128) !== 0 ? 0.52 : 0;
        if (inView) ml.anchor.set(mx, my + (this.#skinHeights[sk] ?? 1.80) - cDrop + 0.14, mz);
      } else {
        ml.mesh.visible = false;
      }
    }
    let anyMate = false;
    for (let k = 0; k < this.#mates.length; k++) {
      const c = mCounts[k]!, m = this.#mates[k]!;
      m.count = c;
      m.visible = c > 0;
      if (c > 0) { anyMate = true; only(this.#mateAttr[k]!, c * 4); }
    }
    if (anyMate) this.#tPBones.needsUpdate = true;
    this.#herd.update(x, y, z, u.uDir.value, Math.tan((cam.fov * Math.PI) / 360) / 0.839, dt);
    this.#updatePlanks();
    this.#updateBits(dt);
    this.#updateAir(dt);

    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    if (weapon) { this.renderer.clearDepth(); this.renderer.render(weapon.scene, weapon.camera); }
  }

  /** Neon di una stanza, da 0,08 (spenta) a circa 0,96. */
  #levelOf(room: number): number { const r = this.#map.rooms[room]!; return 0.08 + 0.88 * this.#lampOf[room]!.w * this.#u.uZone.value[r.zone]!; }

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
    this.#bulbs.count = this.#bits.count = this.#signals.count = this.#grenadeMesh.count = this.#rocketMesh.count = 1;
    for (const m of this.#dropMeshes) { m.count = 1; m.visible = true; }
    this.#herd.warm();
    for (const m of this.#mates) { m.count = 1; m.visible = true; }
    if (this.#mateWeapons[0]) this.#mateWeapons[0].mesh.visible = true;
    if (this.#mateLabels[0]) this.#mateLabels[0].mesh.visible = true;
    this.#tPBones.needsUpdate = true;
    this.#blasts.warm(true);
    for (const o of this.scene.children) o.visible = true;
    this.burst(tx, 1, tz, 1, 0, 0.001, 0, 0, 0, 0.1);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(weapon.scene, weapon.camera);
    const far = [...this.#attic, ...this.#rackGuns, ...this.#mateWeapons]; for (const q of far) q.mesh.frustumCulled = false;
    this.renderer.render(this.scene, this.camera); // manda subito alla scheda grafica tutte le stanze: niente attese aprendo una porta
    for (const q of far) q.mesh.frustumCulled = true;
    this.#bits.count = BITS;
    this.trace(tx, 1, tz, tx, 1, tz + 1, 0, 0, 0, 0.001);
    this.puff(tx, 1, tz, 0.01, 0, 0, 0, 0, 0.001);
    this.draw(tx, EYE, tz + 4, 0, 0, 0, 0.016, weapon);
    weapon.warm(false);
    this.#blasts.warm(false);
    this.refresh();
  }
}

