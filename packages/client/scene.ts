// Tutto ciò che si vede tranne l'arma in mano. Il vetro è geometria opaca: sagome e luce
// alle spalle sono calcolate nello shader, quindi niente trasparenze da ordinare.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute,
  InstancedMesh, LinearFilter, Matrix3, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Points, Quaternion, Scene,
  ShaderMaterial, SRGBColorSpace, Vector3, Vector4, WebGLRenderer,
} from 'three';
import { DOOR_H, FLOOR_H, POINT, SILL_H, type Box, type GameMap, type Room } from '../sim/mappa.ts';
import { CLOUDS, EYE, PANELS, S, type Config, type Sim } from '../sim/sim.ts';
import { Sprites, type Light } from './arma.ts';
import { gunMaterial, type Art, type GunUniforms } from './materia.ts';
import { BADGE_NAMES, TRAP_NAMES } from './testi.ts';
import { Sightlines } from './vista.ts';

const SIL = 8;
const LAMPS = 6;
const BITS = 320;
const ZONES = 8;
const PROPS = 24;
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
  c = mix(c, FOG, 1. - exp(-dot(t, t) * .0016));
  return c / (1. + .3 * c);
}`;

const WORLD_V = /* glsl */ `
attribute vec3 aColor; attribute vec4 aLamp, aBack; attribute float aKind; attribute vec2 aZone;
varying vec3 vP, vN, vC; varying vec4 vL, vB; varying float vK;
uniform float uZone[${ZONES}];
// Quanta corrente arriva: ogni stanza segue la sua zona.
float level(float z) { return z < -.5 ? 1. : mix(.05, 1., uZone[int(z + .5)]); }
void main() {
  vP = (modelMatrix * vec4(position, 1.)).xyz; vN = normal; vC = aColor; vK = aKind;
  vL = vec4(aLamp.xyz, aLamp.w * level(aZone.x)); vB = vec4(aBack.xyz, aBack.w < 0. ? aBack.w : aBack.w * level(aZone.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;

const WORLD_F = /* glsl */ `
varying vec3 vP, vN, vC; varying vec4 vL, vB; varying float vK;
uniform vec4 uSil[${SIL}]; uniform float uSilY[${SIL}]; uniform int uSilN;
${LIGHT}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// Ombra morbida dei corpi dietro il pannello: più sono lontani, più è sfocata.
float shade(vec3 p, vec3 n) {
  float m = 0.;
  for (int i = 0; i < ${SIL}; i++) {
    if (i >= uSilN) break;
    vec4 b = uSil[i];
    vec2 r = p.xz - b.xy;
    float d = r.x * n.x + r.y * n.z;
    if (d < .05 || d > 5.) continue;
    float l = abs(n.x) > .5 ? r.y : r.x, blur = .04 + d * .11;
    float y = p.y - uSilY[i];
    float q = length(vec2(l, y - clamp(y, 0., b.z - .5))) - .21;
    q = min(q, length(vec2(l, y - b.z + .14)) - .12);
    if (b.w > .5) q = min(q, max(abs(abs(l) - .3) - .06, abs(y - b.z + .1) - .36));
    m = max(m, (1. - smoothstep(-blur * .4, blur, q)) * (1. - d * d / 25.));
  }
  return m;
}
void main() {
  vec3 n = vN, c;
  float ly = vP.y - 4. * step(3.99, vP.y); // quota sul proprio piano
  if (vK > 2.5) c = vC;
  else if (vK > 1.5) c = vC * 1.6 * clamp(vL.w * 1.8, .03, 1.);
  else {
    vec3 lit = common_light(vP, n) + lamp(vP, n, vL);
    if (vK > .5) {
      vec2 s = vec2(abs(n.x) > .5 ? vP.z : vP.x, ly);
      vec2 m = abs(vec2(fract(s.x / 1.5 + .5) - .5, s.y - 2.72)) * vec2(1.5, 1.); // distanza dai montanti
      // La brina cresce dai bordi di ogni lastra e dal basso; al centro il vetro è liscio e lattiginoso.
      float rim = exp(-min(m.x, m.y) * 7.) + exp(-s.y * 2.4) * .8;
      float frost = smoothstep(.25, .95, rim * .75 + noise(s * vec2(9., 7.)) * .5 * (.4 + rim) + noise(s * 31.) * .12);
      vec3 glass = mix(vec3(.27, .4, .47), vec3(.62, .74, .8), frost);
      vec3 d = vB.xyz - vP;
      vec3 back = vB.w < 0. ? COLD * -vB.w * (.75 + .5 * noise(s * .5 + uTime * .12)) : NEON * vB.w * .8 / (1. + dot(d, d) * .06);
      float sh = shade(vP, n), v = 1. - abs(dot(normalize(uCam - vP), n));
      c = glass * (lit * (1. - .7 * sh) * .5 + back * 1.5 * (1. - .95 * sh)) + lit * v * v * v * .22;
      c += vec3(1., .5, .2) * exp(-pow(ly - 3.2, 2.) * 5.) * .05 * step(.1, vL.w);
      // Montanti ogni 1,5 m e un traverso: il passo aiuta a leggere le distanze.
      c *= mix(.22, 1., smoothstep(.02, .032, min(m.x, m.y)));
    } else {
      float t = 1.;
      if (n.y > .5 && ly < .01) {
        vec2 g = abs(fract(vP.xz / 1.2) - .5);
        t = (.82 + .3 * noise(vP.xz * 1.3)) * mix(1., .8, step(.485, max(g.x, g.y)));
        for (int i = 0; i < ${SIL}; i++) { if (i >= uSilN) break; t *= 1. - .55 * smoothstep(.55, .1, length(vP.xz - uSil[i].xy)) * step(abs(vP.y - uSilY[i]), .6); }
      } else if (n.y > .5) t = 1. + .7 * smoothstep(.45, .7, noise(vP.xz * 3.)); // brina sui piani
      c = vC * lit * t;
    }
  }
  gl_FragColor = vec4(finish(c, vP), 1.);
  #include <colorspace_fragment>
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
const BODY_F = /* glsl */ `
varying vec3 vC, vP, vN, vS; varying vec2 vU;
${LIGHT}
void main() {
  vec3 c = vC;
  #ifdef CELLE
    vec2 g = abs(fract(vU * vec2(8., 2.)) - .5);
    c *= mix(1., 2.6, step(.45, max(g.x, g.y)));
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
  vC = instanceColor * tw * exp(-dot(p - uCam, p - uCam) * .0009); vU = position.xy * 2.;
  vec4 v = viewMatrix * vec4(p, 1.); v.xy += position.xy * 2. * r; v.z += r * 2.;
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
  bool dentro = (p.x > -.3 && p.x < 61.2 && p.z > -.3 && p.z < 21.6) || (p.x > 38.2 && p.x < 61.2 && p.z < 31.6 && p.z > 0.);
  vec4 v = viewMatrix * vec4(p, 1.);
  vA = dentro ? 0. : clamp(1. + v.z / 15., 0., 1.);
  gl_Position = dentro ? vec4(2., 2., 2., 1.) : projectionMatrix * v;
  gl_PointSize = clamp(26. / -v.z, 1., 7.);
}`;
const SNOW_F = /* glsl */ `varying float vA; void main() { if (length(gl_PointCoord - .5) > .5) discard; gl_FragColor = vec4(vec3(.5, .6, .7) * vA, 1.); }`;

/** Facce di una stanza, raccolte prima di diventare una sola geometria. */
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

class Faces {
  pos: number[] = []; nor: number[] = []; col: number[] = []; lamp: number[] = []; back: number[] = []; kind: number[] = []; zone: number[] = []; idx: number[] = [];
  /** Un rettangolo: angolo, due lati, con la normale data da u × v. */
  quad(o: number[], u: number[], v: number[], n: number[], color: number[], lamp: number[], back: number[], kind: number): void {
    const at = this.pos.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      for (let k = 0; k < 3; k++) this.pos.push(o[k]! + u[k]! * a + v[k]! * b);
      this.nor.push(...n); this.col.push(...color); this.lamp.push(...lamp.slice(0, 4)); this.back.push(...back.slice(0, 4)); this.kind.push(kind); this.zone.push(lamp[4] ?? -1, back[4] ?? -1);
    }
    const flip = (u[1]! * v[2]! - u[2]! * v[1]!) * n[0]! + (u[2]! * v[0]! - u[0]! * v[2]!) * n[1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * n[2]! < 0;
    this.idx.push(...(flip ? [at, at + 2, at + 1, at, at + 3, at + 2] : [at, at + 1, at + 2, at, at + 2, at + 3]));
  }
  mesh(mat: ShaderMaterial): Mesh {
    const g = new BufferGeometry();
    for (const [name, data, size] of [['position', this.pos, 3], ['normal', this.nor, 3], ['aColor', this.col, 3], ['aLamp', this.lamp, 4], ['aBack', this.back, 4], ['aKind', this.kind, 1], ['aZone', this.zone, 2]] as const) {
      g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    }
    g.setIndex(this.idx);
    const m = new Mesh(g, mat);
    m.matrixAutoUpdate = false;
    m.frustumCulled = false; // ci pensano i portali
    return m;
  }
}

const COLORS: Record<Box['kind'], [number, number, number]> = {
  crepa: [0.4, 0.5, 0.58], ringhiera: lin('#8b969f'), ostacolo: lin('#5b4a38'), pacco: lin('#a2342c'),
  vetro: [0.4, 0.5, 0.58], telaio: lin('#59636c'), scrivania: lin('#6f8494'), armadio: lin('#5c6b78'),
  porta: lin('#3f5a6b'), sbarra: lin('#8a6a3a'), tronco: lin('#5a3b2a'),
};

export class View {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(80, 1, 0.05, 70);
  readonly scene = new Scene();
  roomsDrawn = 0;
  readonly #sim: Sim;
  readonly #map: GameMap;
  readonly #rooms: Mesh[] = [];
  readonly #lampOf: Vector4[] = [];
  readonly #u = {
    uCam: { value: new Vector3() }, uDir: { value: new Vector3() }, uTree: { value: new Vector4() }, uAtrio: { value: new Vector4() },
    uFlash: { value: new Vector4() }, uGift: { value: new Vector4() }, uZone: { value: new Float32Array(ZONES) }, uSilY: { value: new Float32Array(SIL) }, uTime: { value: 0 }, uTwinkle: { value: 1 }, uSilN: { value: 0 },
    uSil: { value: Array.from({ length: SIL }, () => new Vector4()) }, uLamps: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
  };
  /** Un pezzo per varco, più le tapparelle: compaiono, cedono e spariscono. */
  readonly #gates: { mesh: Mesh; gate: number; shutter: boolean; glass: boolean; open: number }[] = [];
  readonly #passable: Uint8Array;
  readonly #props: InstancedMesh;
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
  readonly #bodies: InstancedMesh;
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

  constructor(canvas: HTMLCanvasElement, sim: Sim, cfg: Config, calm: boolean, art: Art) {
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
    const world = mat(WORLD_V, WORLD_F);

    // ---- Stanze ----
    const OUT = map.rooms.length;
    const faces = Array.from({ length: OUT + 1 }, () => new Faces());
    const inRoom = (x: number, z: number, y = 1) => { const i = map.rooms.findIndex((r) => x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2 && y > r.y - 0.01 && y < r.y + r.h); return i < 0 ? OUT : i; };
    const voidOver = (i: number) => map.rooms.find((r) => r.over === i);
    map.rooms.forEach((r, i) => {
      const hall = r.over >= 0 ? map.rooms[r.over]! : r, tall = r.over >= 0 || voidOver(i) !== undefined;
      this.#lampOf.push(new Vector4((hall.x1 + hall.x2) / 2, tall ? 5.6 : r.y + r.h - 0.5, (hall.z1 + hall.z2) / 2, tall ? 0.75 : 0.95));
    });
    const lampOf = (i: number) => (i === OUT ? [0, -50, 0, 0, -1] : [...this.#lampOf[i]!.toArray(), map.rooms[i]!.zone]);
    const backOf = (i: number) => (i === OUT ? [0, 0, 0, -0.62, -1] : lampOf(i));

    // Pavimenti e soffitti, con i buchi della scala e degli atri a doppia altezza.
    type Rect = [number, number, number, number];
    const minus = (list: Rect[], h: Rect): Rect[] => list.flatMap(([x1, z1, x2, z2]): Rect[] => {
      const [a, b, c, d] = [Math.max(x1, h[0]), Math.max(z1, h[1]), Math.min(x2, h[2]), Math.min(z2, h[3])];
      if (a >= c || b >= d) return [[x1, z1, x2, z2]];
      return ([[x1, z1, x2, b], [x1, d, x2, z2], [x1, b, a, d], [c, b, x2, d]] as Rect[]).filter((q) => q[2] - q[0] > 0.01 && q[3] - q[1] > 0.01);
    });
    const [sx1, sz1, sx2, sz2, mid, landing] = map.stairs, well: Rect = [sx1, sz1, sx2, sz2];
    map.rooms.forEach((r, i) => {
      const L = lampOf(i), all: Rect[] = [[r.x1, r.z1, r.x2, r.z2]], up = voidOver(i), top = r.floor === 0 ? r.h - 0.15 : r.y + r.h;
      const flat = (rects: Rect[], y: number, ny: number, color: string) => { for (const [x1, z1, x2, z2] of rects) faces[i]!.quad([x1, y, z1], [x2 - x1, 0, 0], [0, 0, z2 - z1], [0, ny, 0], lin(color), L, L, 0); };
      if (r.over < 0) flat(r.floor === 1 ? minus(all, well) : all, r.y, 1, up ? '#56616a' : r.floor === 1 ? '#50565a' : '#4a555f');
      flat(up ? minus(all, [up.x1, up.z1, up.x2, up.z2]) : r.floor === 0 && r.x2 > sx1 && r.z1 < sz2 && r.z2 > sz1 && r.x1 < sx2 ? minus(all, well) : all, top, -1, '#39434c');
      if (!up) {
        const x = (r.x1 + r.x2) / 2, z = (r.z1 + r.z2) / 2, y = top - 0.02;
        const free = map.openings.every((o) => !o.sky || Math.hypot(o.x - x, o.z - z) > 1.6) && !(x > sx1 && z > sz1 && z < sz2);
        if (free) faces[i]!.quad([x - 0.7, y, z - 0.12], [1.4, 0, 0], [0, 0, 0.24], [0, -1, 0], [1, 0.82, 0.58], L, L, 2);
      }
      // Bordo del solaio attorno al vuoto.
      if (r.over >= 0) for (const [x, z, w, d, nx, nz] of [[r.x1, r.z1, 0, r.z2 - r.z1, 1, 0], [r.x2, r.z1, 0, r.z2 - r.z1, -1, 0], [r.x1, r.z1, r.x2 - r.x1, 0, 0, 1], [r.x1, r.z2, r.x2 - r.x1, 0, 0, -1]] as const) {
        faces[i]!.quad([x, FLOOR_H - 0.15, z], [w, 0, d], [0, 0.15, 0], [nx, 0, nz], lin('#6b7680'), L, L, 0);
      }
    });
    { // Scala: dodici gradini per rampa e un pianerottolo.
      const st = inRoom(sx1 + 0.2, mid + 0.4), f = faces[st]!, L = lampOf(st), N = 12, w = (landing - sx1) / N, h = FLOOR_H / 2 / N;
      const tread = lin('#66727c'), riser = lin('#434d56'), edge = lin('#c9a24a');
      for (let k = 0; k < N; k++) {
        const x = sx1 + k * w;
        f.quad([x, h * (k + 0.5), mid], [w, 0, 0], [0, 0, sz2 - mid], [0, 1, 0], tread, L, L, 0);
        f.quad([x, h * (k + 0.5), mid], [0.05, 0, 0], [0, 0, sz2 - mid], [0, 1, 0], edge, L, L, 0);
        f.quad([x, h * (k - 0.5), mid], [0, h, 0], [0, 0, sz2 - mid], [-1, 0, 0], riser, L, L, 0);
        const y = FLOOR_H - h * (k + 0.5);
        f.quad([x, y, sz1], [w, 0, 0], [0, 0, mid - sz1], [0, 1, 0], tread, L, L, 0);
        f.quad([x + w - 0.05, y, sz1], [0.05, 0, 0], [0, 0, mid - sz1], [0, 1, 0], edge, L, L, 0);
        f.quad([x + w, y - h, sz1], [0, h, 0], [0, 0, mid - sz1], [1, 0, 0], riser, L, L, 0);
      }
      f.quad([landing, FLOOR_H / 2, sz1], [sx2 - landing, 0, 0], [0, 0, sz2 - sz1], [0, 1, 0], tread, L, L, 0);
    }
    const [tx0, tz0] = map.tree;
    const box = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: number[], kind: number, room?: number, into?: Faces) => {
      const w = x2 - x1, h = y2 - y1, d = z2 - z1, cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, cy = Math.min((y1 + y2) / 2, y1 + 1.5);
      const side = (o: number[], u: number[], v: number[], n: [number, number, number]) => {
        const front = room ?? inRoom(cx + n[0] * (w / 2 + 0.08), cz + n[2] * (d / 2 + 0.08), cy);
        const behind = room ?? inRoom(cx - n[0] * (w / 2 + 0.08), cz - n[2] * (d / 2 + 0.08), cy);
        const thin = kind === 1 && Math.max(Math.abs(u[0]!), Math.abs(u[2]!)) < 0.2;
        const at = thin && front === OUT ? behind : front;
        (into ?? faces[at]!).quad(o, u, v, n, thin ? COLORS.telaio : color, lampOf(at), backOf(behind), thin || n[1] !== 0 ? 0 : kind);
      };
      if (d > 0.09 || kind !== 1) { side([x1, y1, z1], [0, 0, d], [0, h, 0], [-1, 0, 0]); side([x2, y1, z1], [0, 0, d], [0, h, 0], [1, 0, 0]); }
      if (w > 0.09 || kind !== 1) { side([x1, y1, z1], [w, 0, 0], [0, h, 0], [0, 0, -1]); side([x1, y1, z2], [w, 0, 0], [0, h, 0], [0, 0, 1]); }
      if (Math.abs(y2 / FLOOR_H - Math.round(y2 / FLOOR_H)) > 0.03) side([x1, y2, z1], [w, 0, 0], [0, 0, d], [0, 1, 0]);
      if (y1 % FLOOR_H > 0.05) for (const r of room === undefined ? new Set([inRoom(x1 - 0.05, cz, cy), inRoom(x2 + 0.05, cz, cy), inRoom(cx, z1 - 0.05, cy), inRoom(cx, z2 + 0.05, cy)]) : [room]) {
        if (r !== OUT) (into ?? faces[r]!).quad([x1, y1, z1], [w, 0, 0], [0, 0, d], [0, -1, 0], color, lampOf(r), lampOf(r), 0);
      }
    };
    const gateFaces: Faces[] = map.gates.map(() => new Faces());
    map.boxes.forEach((b, n) => {
      if (b.rooms.length === 0 || b.kind === 'pacco') return; // varco invisibile degli ingressi, solai, pacco
      const room = b.kind === 'scrivania' || b.kind === 'armadio' || b.kind === 'tronco' ? b.rooms[0] : undefined, y = b.y1;
      if (b.tag > 0) this.#gate(b, map.gates[b.tag - 1]!.buy, gateFaces[b.tag - 1]!, box);
      else if (b.kind === 'scrivania') {
        box(b.x1, y + 0.7, b.z1, b.x2, b.y2, b.z2, COLORS.scrivania, 0, room);
        box(b.x1 + 0.12, y, b.z1 + 0.12, b.x2 - 0.12, y + 0.7, b.z2 - 0.12, lin('#39444d'), 0, room);
        this.#deskProps(b, n, map.rooms[room!]!, (...a) => box(...a, 0, room));
      } else if (b.kind === 'ringhiera') {
        // Si vede e si spara attraverso: corrimano, due fili e i montanti.
        const along = b.x2 - b.x1 > b.z2 - b.z1, len = along ? b.x2 - b.x1 : b.z2 - b.z1, posts = Math.max(1, Math.round(len / 1.3));
        const own = inRoom((b.x1 + b.x2) / 2 + (along ? 0 : 0.2), (b.z1 + b.z2) / 2 + (along ? 0.2 : 0), y + 0.5), bar = (s1: number, s2: number, y1: number, y2: number, t: number) => {
          const c = along ? (b.z1 + b.z2) / 2 : (b.x1 + b.x2) / 2;
          if (along) box(b.x1 + s1, y1, c - t, b.x1 + s2, y2, c + t, COLORS.ringhiera, 0, own); else box(c - t, y1, b.z1 + s1, c + t, y2, b.z1 + s2, COLORS.ringhiera, 0, own);
        };
        bar(0, len, b.y2 - 0.06, b.y2, 0.035);
        for (const q of [0.35, 0.68]) bar(0, len, y + q, y + q + 0.025, 0.012);
        for (let k = 0; k <= posts; k++) bar(Math.max(0, (len * k) / posts - 0.025), Math.min(len, (len * k) / posts + 0.025), y, b.y2 - 0.06, 0.025);
      } else box(b.x1, y, b.z1, b.x2, b.y2, b.z2, COLORS[b.kind], b.kind === 'vetro' ? 1 : 0, room);
    });
    for (const r of map.racks) {
      const s = r.nz !== 0 ? [0.75, 0.06] : [0.06, 0.75], y = r.floor * FLOOR_H;
      box(r.x - s[0]!, y + 0.95, r.z - s[1]!, r.x + s[0]!, y + 1.75, r.z + s[1]!, lin('#2a5a48'), 0, r.room);
    }
    // Dispositivi a parete: ognuno ha una sagoma sua, così si riconosce prima di leggere la targa.
    for (const q of map.points) {
      const y = q.floor * FLOOR_H, on = (s1: number, s2: number, y1: number, y2: number, deep: number, color: string) => {
        const [tx, tz] = [Math.abs(q.nz), Math.abs(q.nx)], x1 = q.x + tx * s1 + Math.min(0, q.nx * deep), z1 = q.z + tz * s1 + Math.min(0, q.nz * deep);
        box(x1, y + y1, z1, x1 + tx * (s2 - s1) + Math.abs(q.nx * deep), y + y2, z1 + tz * (s2 - s1) + Math.abs(q.nz * deep), lin(color), 0, q.room);
      };
      if (q.kind === POINT.generale) { on(-0.8, 0.8, 0.1, 2.1, 0.3, '#55636e'); on(-0.72, -0.04, 0.2, 1.95, 0.33, '#3e4a54'); on(0.04, 0.72, 0.2, 1.95, 0.33, '#3e4a54'); on(-0.1, 0.1, 0.95, 1.4, 0.42, '#c23a2c'); }
      else if (q.kind === POINT.quadro) { on(-0.24, 0.24, 1.0, 1.65, 0.1, '#8b969f'); on(-0.17, 0.17, 1.08, 1.4, 0.12, '#1d2830'); on(-0.05, 0.05, 1.18, 1.32, 0.18, '#e2b04a'); }
      else if (q.kind === POINT.timbratrice) { on(-0.3, 0.3, 0, 1.45, 0.3, ['#2f5d8a', '#8a4a2f', '#4a7a46', '#6b4a86'][q.arg - 1]!); on(-0.2, 0.2, 1.0, 1.3, 0.33, '#dfe7ea'); on(-0.14, 0.14, 0.78, 0.84, 0.35, '#101820'); }
      else if (q.kind === POINT.trappola) { on(-0.2, 0.2, 1.05, 1.5, 0.1, '#e2b04a'); on(-0.09, 0.09, 1.18, 1.36, 0.16, '#c2281c'); }
      else { on(-0.09, 0.09, 0.75, 1.25, 0.18, '#c2281c'); on(-0.05, 0.05, 1.25, 1.36, 0.13, '#1a1f24'); on(-0.14, 0.14, 1.42, 1.6, 0.02, '#b8241a'); }
    }
    for (const o of map.openings) if (o.sky) { // lucernario: un riquadro di notte nel soffitto
      const y = map.rooms[o.room]!.y + FLOOR_H, L = lampOf(o.room);
      faces[o.room]!.quad([o.x - 0.7, y - 0.02, o.z - 0.7], [1.4, 0, 0], [0, 0, 1.4], [0, -1, 0], [0.05, 0.1, 0.19], L, L, 3);
      for (const [a, b, c, d] of [[-0.8, -0.8, 0.8, -0.7], [-0.8, 0.7, 0.8, 0.8], [-0.8, -0.7, -0.7, 0.7], [0.7, -0.7, 0.8, 0.7]] as const) box(o.x + a, y - 0.1, o.z + b, o.x + c, y - 0.03, o.z + d, COLORS.telaio, 0, o.room);
    }
    faces[OUT]!.quad([-40, -0.04, -40], [0, 0, 120], [140, 0, 0], [0, 1, 0], lin('#7f95aa'), [0, -50, 0, 0], [0, 0, 0, 0], 0);
    box(tx0 - 0.13, 1.1, tz0 - 0.13, tx0 + 0.13, 2.7, tz0 + 0.13, COLORS.tronco, 0, inRoom(tx0, tz0));
    this.#tree(faces[inRoom(...map.tree)]!, lampOf(inRoom(...map.tree)));
    for (const f of faces) { const m = f.mesh(world); this.#rooms.push(m); this.scene.add(m); }
    map.gates.forEach((g, i) => {
      const add = (f: Faces, shutter: boolean) => { const mesh = f.mesh(world); this.scene.add(mesh); this.#gates.push({ mesh, gate: i, shutter, glass: g.wave > 0, open: 0 }); };
      add(gateFaces[i]!, false);
      if (!g.shutter) return;
      const f = new Faces(), v = g.x1 === g.x2, y = g.floor * FLOOR_H;
      for (let k = 0; k < 9; k++) {
        const t = k % 2 ? 0.05 : 0.07, y1 = y + (k * DOOR_H) / 9, y2 = y + ((k + 1) * DOOR_H) / 9, c = lin(k % 2 ? '#7b8791' : '#98a4ad');
        if (v) box(g.x - t, y1, g.z1, g.x + t, y2, g.z2, c, 0, undefined, f); else box(g.x1, y1, g.z - t, g.x2, y2, g.z + t, c, 0, undefined, f);
      }
      add(f, true);
    });

    const [tx, tz] = map.tree, hall = map.rooms[inRoom(tx, tz)]!;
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
    this.#bodies = instanced(cube, body, a.mats, a.colors); // direttamente la memoria del core
    const glow = { blending: AdditiveBlending, depthWrite: false, transparent: true };
    this.#bulbs = instanced(quad, mat(BULB_V, BULB_F, glow), a.lightMats, a.lightColors);
    this.#bits = instanced(cube, body, new Float32Array(BITS * 16), new Float32Array(BITS * 3));
    this.#props = instanced(cube, body, new Float32Array(PROPS * 16), new Float32Array(PROPS * 3));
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
      this.#planks.instanceColor!.setXYZ(i * PANELS + k, 0.05, 0.1, 0.24);
    }

    // ---- Luminarie ferme: albero, ghirlande, ingressi ----
    const bulbs: number[] = [];
    const HUES = [[1, 0.13, 0.08], [0.1, 0.85, 0.22], [1, 0.6, 0.12], [1, 0.42, 0.1]];
    let zone = 0;
    const bulb = (x: number, y: number, z: number, size = 0.05) => bulbs.push(x, y, z, size, zone);
    for (let k = 0; k < 110; k++) {
      const f = k / 110, y = 2.45 + f * 4.5, r = 1.8 * (1 - f) + 0.1, ang = k * 2.4;
      if (Math.sin(k * 12.9) < -0.2) continue; // acceso a metà
      const [bx, bz] = lean(y);
      bulb(tx + bx + Math.cos(ang) * r, y, tz + bz + Math.sin(ang) * r, 0.06);
    }
    for (const r of map.rooms) {
      if (r.over >= 0) continue;
      const y = r.y + 3.25;
      zone = r.zone;
      for (const [x1, z1, x2, z2] of [[r.x1, r.z1, r.x2, r.z1], [r.x1, r.z2, r.x2, r.z2], [r.x1, r.z1, r.x1, r.z2], [r.x2, r.z1, r.x2, r.z2]] as const) {
        const len = Math.hypot(x2 - x1, z2 - z1), n = Math.floor(len / 0.55), cx = Math.sign((r.x1 + r.x2) / 2 - x1) * 0.2, cz = Math.sign((r.z1 + r.z2) / 2 - z1) * 0.2;
        for (let k = 1; k < n; k++) { const f = k / n; bulb(x1 + (x2 - x1) * f + (x1 === x2 ? cx : 0), y - 0.16 * Math.abs(Math.sin(f * len * 1.05)), z1 + (z2 - z1) * f + (z1 === z2 ? cz : 0), 0.032); }
      }
    }
    const nb = bulbs.length / 5, bm = new Float32Array(nb * 16), bc = new Float32Array(nb * 3);
    for (let i = 0; i < nb; i++) { bm[i * 16] = bulbs[i * 5 + 3]!; bm[i * 16 + 4] = bulbs[i * 5 + 4]!; bm.set([bulbs[i * 5]!, bulbs[i * 5 + 1]!, bulbs[i * 5 + 2]!, 1], i * 16 + 12); bc.set(HUES[i % 4]!, i * 3); }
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
      const text = q.kind === POINT.generale ? 'Quadro generale' : q.kind === POINT.quadro ? `Corrente: ${map.zones[q.arg]!.nome}` : q.kind === POINT.timbratrice ? `${BADGE_NAMES[q.arg]}  ${prices[q.arg]} kWh` : q.kind === POINT.trappola ? `${TRAP_NAMES[q.arg]}  ${e.trappola} kWh` : '';
      if (text) map.signs.push({ text, x: q.x + q.nx * 0.03, y: q.floor * FLOOR_H + (q.kind === POINT.generale ? 2.35 : 1.9), z: q.z + q.nz * 0.03, nx: q.nx, nz: q.nz, size: 0.15 });
    }
    this.scene.add(this.#signMesh = this.#signs());
    this.#trails = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }), TRAILS);
    this.#trails.setColorAt(0, new Color());
    this.#trails.frustumCulled = false;
    this.#clouds = new Sprites(art, PUFFS, false);
    this.scene.add(this.#trails, this.#clouds.mesh);
  }

  /** Cosa chiude un varco. Resta opaco: la stanza dietro non viene disegnata finché è chiuso. */
  #gate(b: Box, buy: number, f: Faces, box: (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: number[], kind: number, room?: number, into?: Faces) => void): void {
    const v = b.x2 - b.x1 < b.z2 - b.z1, c = v ? (b.x1 + b.x2) / 2 : (b.z1 + b.z2) / 2, [a, z] = v ? [b.z1, b.z2] : [b.x1, b.x2], y = b.y1, top = b.y2, L = z - a;
    const slab = (s1: number, s2: number, y1: number, y2: number, t: number, color: number[], kind = 0) => { if (v) box(c - t, y1, s1, c + t, y2, s2, color, kind, undefined, f); else box(s1, y1, c - t, s2, y2, c + t, color, kind, undefined, f); };
    if (b.kind === 'crepa') {
      slab(a, z, y, top, 0.07, COLORS.crepa, 1);
      // Una ragnatela di crepe: dice che prima o poi cederà.
      const cs = a + L * 0.45, cy = y + 1.45, no = [0, 0, 0, 0, -1];
      for (let k = 0; k < 9; k++) for (const side of [-1, 1]) {
        const ang = k * 0.7 + 0.3, len = Math.min(L * 0.42, 0.45 + (k % 3) * 0.25), s2 = Math.cos(ang) * len, y2 = Math.sin(ang) * len, w = 0.012, p = c + side * 0.075;
        const at = (s: number, h: number) => (v ? [p, h, s] : [s, h, p]), d = (s: number, h: number) => (v ? [0, h, s] : [s, h, 0]);
        f.quad(at(cs, cy), d(s2, y2), d(-Math.sin(ang) * w, Math.cos(ang) * w), v ? [side, 0, 0] : [0, 0, side], [0.5, 0.62, 0.7], no, no, 3);
      }
      return;
    }
    if (b.kind === 'porta') {
      slab(a, z, y, top, 0.04, COLORS.porta);
      slab(a + 0.08, z - 0.08, y + 0.12, y + 1.0, 0.05, lin('#4d6b7d'));
      slab(z - 0.24, z - 0.18, y + 0.85, y + 1.35, 0.09, lin('#c3ccd2'));
      slab(a + L / 2 - 0.12, a + L / 2 + 0.12, y + 2.12, y + 2.17, 0.06, [0.9, 0.12, 0.06], 3);
      return;
    }
    if (b.kind === 'ostacolo') { // davanti alla scala: archivi, un tavolo di traverso e i regali di chi era già sceso
      const pile = [[0.05, 0, 0.1, 0.8, 1.35, 0.75, '#5c6b78'], [0.1, 0, 0.8, 0.85, 1.0, 1.7, '#6f8494'], [0, 1.0, 0.7, 0.88, 1.12, 1.75, '#8a6a3a'], [0.12, 1.35, 0.15, 0.7, 2.0, 0.7, '#5c6b78'],
        [0.15, 1.12, 0.95, 0.65, 1.6, 1.5, '#a2342c'], [0.13, 1.12, 1.18, 0.67, 1.62, 1.27, '#e6dcc0'], [0.25, 1.6, 1.0, 0.6, 1.95, 1.4, '#2f6d45'], [0.2, 2.0, 0.25, 0.6, 2.35, 0.6, '#b8893a']] as const;
      for (const [x1, y1, z1, x2, y2, z2, color] of pile) box(b.x1 + x1, y1, b.z1 + (z1 / 1.8) * (b.z2 - b.z1), b.x1 + x2, y2, b.z1 + (z2 / 1.8) * (b.z2 - b.z1), lin(color), 0, undefined, f);
      return;
    }
    slab(a, z, y, top, 0.05, lin('#1c252c'));
    if (buy % 3 === 2) { // bancali
      for (let k = 0; k < 7; k++) slab(a + 0.03, z - 0.03, y + 0.06 + (k * (top - y)) / 7, y + 0.06 + ((k + 0.55) * (top - y)) / 7, 0.17 - (k % 2) * 0.03, lin(k % 3 ? '#8a6a3a' : '#a07c48'));
      for (const q of [0.12, 0.5, 0.88]) slab(a + L * q - 0.06, a + L * q + 0.06, y, top - 0.08, 0.12, lin('#6b5230'));
    } else if (buy % 3 === 0) { // moduli fotovoltaici accatastati in piedi
      for (let k = 0; k < 2; k++) {
        const s1 = a + 0.04 + (k * L) / 2, s2 = a - 0.04 + ((k + 1) * L) / 2;
        slab(s1, s2, y + 0.05, top - 0.1 - k * 0.14, 0.14 + k * 0.03, lin('#b3bec6'));
        for (let row = 0; row < 5; row++) for (let col = 0; col < 3; col++) {
          const w = (s2 - s1 - 0.08) / 3, h = (top - 0.2 - k * 0.14 - y) / 5;
          slab(s1 + 0.05 + col * w, s1 + 0.03 + (col + 1) * w, y + 0.1 + row * h, y + 0.07 + (row + 1) * h, 0.15 + k * 0.03, lin('#142a52'));
        }
      }
    } else { // un secondo abete, caduto di traverso
      for (let k = 0; k < 8; k++) slab(a + 0.02 + (k % 3) * 0.05, z - 0.02 - ((k * 2) % 3) * 0.06, y + (k * (top - y)) / 8, y + ((k + 0.86) * (top - y)) / 8, 0.12 + ((k * 5) % 4) * 0.025, lin(k % 3 ? '#2c5340' : '#56776c'));
      slab(a, z, y + 0.95, y + 1.15, 0.2, COLORS.tronco);
      for (let k = 0; k < 9; k++) { const s1 = a + 0.15 + ((k * 37) % 100) / 100 * (L - 0.35), h = y + 0.25 + (k * (top - y - 0.4)) / 9; slab(s1, s1 + 0.07, h, h + 0.07, 0.215, [[0.9, 0.1, 0.06], [0.95, 0.55, 0.1], [0.1, 0.7, 0.25]][k % 3]!, 3); }
    }
  }

  /** Oggetti sulle scrivanie: uno schermo spento, un regalo mai aperto. Non si toccano. */
  #deskProps(b: Box, n: number, room: Room, box: (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, c: number[]) => void): void {
    const cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2, y = b.y2;
    if (room.id === 'P6') { // la tavolata, apparecchiata e mai cominciata
      const long = b.x2 - b.x1 > b.z2 - b.z1, len = long ? b.x2 - b.x1 : b.z2 - b.z1;
      for (let k = 0; k < Math.floor(len / 0.6); k++) for (const s of [-1, 1]) {
        const t = -len / 2 + 0.3 + k * 0.6, o = s * ((long ? b.z2 - b.z1 : b.x2 - b.x1) / 2 - 0.2), px = cx + (long ? t : o), pz = cz + (long ? o : t);
        box(px - 0.12, y, pz - 0.12, px + 0.12, y + 0.02, pz + 0.12, lin('#e4e9ea'));
        if ((k + s) % 3 === 0) box(px - 0.04, y, pz + 0.15, px + 0.02, y + 0.13, pz + 0.21, lin('#a2342c'));
      }
      box(cx - (long ? len / 2 - 0.1 : 0.05), y, cz - (long ? 0.05 : len / 2 - 0.1), cx + (long ? len / 2 - 0.1 : 0.05), y + 0.012, cz + (long ? 0.05 : len / 2 - 0.1), lin('#2f6d45'));
      return;
    }
    for (const s of [-1, 1]) {
      const z = cz + s * (b.z2 - b.z1) * 0.27, x = cx + s * (b.x2 - b.x1) * 0.12;
      box(x - 0.03, y + 0.1, z - 0.28, x + 0.03, y + 0.46, z + 0.28, lin('#11181e'));
      box(x - 0.1, y, z - 0.09, x + 0.1, y + 0.1, z + 0.09, lin('#28323a'));
    }
    const c = [lin('#a2342c'), lin('#2f6d45'), lin('#b8893a')][n % 3]!, g = 0.13 + (n % 4) * 0.025, x = cx + 0.35 * ((n % 2) * 2 - 1);
    box(x - g, y, cz - g, x + g, y + g * 1.4, cz + g, c);
    box(x - g * 1.03, y, cz - 0.02, x + g * 1.03, y + g * 1.44, cz + 0.02, lin('#e6dcc0'));
  }

  /** Albero dell'atrio: palchi di otto falde, storto verso l'alto. */
  #tree(f: Faces, lamp: number[]): void {
    const [tx, tz] = this.#map.tree;
    for (let k = 0; k < 7; k++) {
      const y0 = 2.35 + k * 0.62, r = 1.95 * (1 - k / 7.6), [ax, az] = lean(y0), [bx, bz] = lean(y0 + 1.1);
      for (let s = 0; s < 8; s++) {
        const a = (s / 8) * Math.PI * 2 + k * 0.4, b = a + Math.PI / 4, m = (a + b) / 2;
        const tip = [tx + bx, y0 + 1.1, tz + bz];
        const p = [tx + ax + Math.cos(a) * r, y0 - (s % 2) * 0.14, tz + az + Math.sin(a) * r], q = [tx + ax + Math.cos(b) * r, y0 - ((s + 1) % 2) * 0.14, tz + az + Math.sin(b) * r];
        const n = [Math.cos(m) * 0.75, 0.66, Math.sin(m) * 0.75], at = f.pos.length / 3;
        for (const v of [p, tip, q]) { f.pos.push(...v); f.nor.push(...n); f.col.push(...lin(s % 3 ? '#2c5340' : '#6d8b86')); f.lamp.push(...lamp.slice(0, 4)); f.back.push(...lamp.slice(0, 4)); f.kind.push(0); f.zone.push(lamp[4]!, lamp[4]!); }
        f.idx.push(at, at + 1, at + 2, at, at + 2, at + 1);
      }
    }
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
  color(i: number, css: string): void { this.#sim.anim.pcolor.set(lin(css), i * 3); }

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
      const y = g.shutter ? g.open * DOOR_H : -(g.open ** 2) * 3.1;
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

    let np = 0, ns = 0;
    const pm = this.#props.instanceMatrix.array as Float32Array, pc = this.#props.instanceColor!.array as Float32Array;
    const cube = (x: number, y: number, z: number, w: number, h: number, d: number, r: number, g: number, b: number) => {
      const o = np * 16;
      pm[o] = w; pm[o + 5] = h; pm[o + 10] = d; pm[o + 12] = x; pm[o + 13] = y; pm[o + 14] = z; pm[o + 15] = 1;
      pc[np * 3] = r; pc[np * 3 + 1] = g; pc[np * 3 + 2] = b;
      np++;
    };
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
      else if (site[S.ext]! >>> k & 1) light(x, y - 0.4, z, 0.022, 0.15, 0.9, 0.35);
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
    const spot = map.gifts[site[S.gift]!];
    if (spot) {
      const state = site[S.giftState]!, y = spot.floor * FLOOR_H, cx = spot.x + spot.nx * 0.33, cz = spot.z + spot.nz * 0.33, wide = spot.nz !== 0;
      const hop = state === 1 && !this.#calm ? Math.abs(Math.sin(t * 19)) * 0.05 : 0, lid = state >= 2 ? 0.42 : hop;
      u.uGift.value.set(cx, y + 0.9, cz, state === 0 ? 0.55 + (this.#calm ? 0 : 0.25 * Math.sin(t * 2.1)) : 1.3);
      if (this.#seen[spot.room]) {
        const put = (s: number, h: number, w: number, tall: number, d: number, r: number, g: number, b: number, back = 0) => cube(cx + (wide ? s : -spot.nx * back), y + h, cz + (wide ? -spot.nz * back : s), wide ? w : d, tall, wide ? d : w, r, g, b);
        put(0, 0.27, 1.06, 0.54, 0.58, 0.4, 0.035, 0.025);
        put(0, 0.27, 0.13, 0.55, 0.6, 0.75, 0.66, 0.45);
        put(0, 0.61 + lid, 1.12, 0.13, 0.64, 0.5, 0.05, 0.035, state >= 2 ? 0.2 : 0);
        put(0, 0.62 + lid, 0.14, 0.14, 0.66, 0.8, 0.7, 0.48, state >= 2 ? 0.2 : 0);
        if (state < 2) { put(-0.13, 0.74 + lid, 0.22, 0.1, 0.12, 0.8, 0.7, 0.48); put(0.13, 0.74 + lid, 0.22, 0.1, 0.12, 0.8, 0.7, 0.48); }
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
    this.#props.count = np;
    this.#signals.count = ns;
    for (const [m, n] of [[this.#props, np], [this.#signals, ns]] as const) { m.visible = n > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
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
    for (let i = 0; i < map.rooms.length; i++) {
      const on = this.#seen[i] === 1;
      this.#rooms[i]!.visible = on;
      if (!on) continue;
      this.roomsDrawn++;
      if (lamps < LAMPS && map.rooms[i]!.over < 0) { const l = u.uLamps.value[lamps++]!.copy(this.#lampOf[i]!); l.w *= 0.05 + 0.95 * u.uZone.value[map.rooms[i]!.zone]!; }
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
    send(this.#bodies, a.parts[0]!);
    send(this.#bulbs, a.lights[0]!);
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
    this.#bodies.count = this.#bulbs.count = this.#bits.count = this.#props.count = this.#signals.count = this.#meter.count = 1;
    for (const o of this.scene.children) o.visible = true;
    this.burst(tx, 1, tz, 1, 0, 0.001, 0, 0, 0, 0.1);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(weapon.scene, weapon.camera);
    this.#bits.count = BITS;
    this.trace(tx, 1, tz, tx, 1, tz + 1, 0, 0, 0, 0.001);
    this.puff(tx, 1, tz, 0.01, 0, 0, 0, 0, 0.001);
    this.draw(tx, EYE, tz + 4, 0, 0, 0, 0.016, weapon);
    weapon.warm(false);
    this.refresh();
  }
}

/** L'albero pende: scostamento dalla base a una certa altezza. */
function lean(y: number): [number, number] { const k = Math.max(0, y - 1) ** 2 * 0.026; return [k, k * 0.4]; }
