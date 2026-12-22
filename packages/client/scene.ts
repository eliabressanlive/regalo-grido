// Tutto ciò che si vede tranne l'arma in mano. Il vetro è geometria opaca: sagome e luce
// alle spalle sono calcolate nello shader, quindi niente trasparenze da ordinare.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute,
  InstancedMesh, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Points, Quaternion, Scene,
  ShaderMaterial, SRGBColorSpace, Vector3, Vector4, WebGLRenderer,
} from 'three';
import { DOOR_H, SILL_H, type Box, type GameMap } from '../sim/mappa.ts';
import { EYE, PANELS, type Sim, type WeaponCfg } from '../sim/sim.ts';
import { weaponGeometry } from './arma.ts';

const SIL = 8;
const LAMPS = 6;
const BITS = 320;
const lin = (css: string) => new Color(css).toArray() as [number, number, number];

const LIGHT = /* glsl */ `
uniform vec3 uCam, uDir;
uniform vec4 uTree, uAtrio, uFlash;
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
  d = uFlash.xyz - p; q = dot(d, d);
  return c + vec3(1., .82, .55) * uFlash.w / (1. + q * .35);
}
vec3 finish(vec3 c, vec3 p) {
  vec3 t = p - uCam;
  c = mix(c, FOG, 1. - exp(-dot(t, t) * .0016));
  return c / (1. + .3 * c);
}`;

const WORLD_V = /* glsl */ `
attribute vec3 aColor; attribute vec4 aLamp, aBack; attribute float aKind;
varying vec3 vP, vN, vC; varying vec4 vL, vB; varying float vK;
void main() { vP = position; vN = normal; vC = aColor; vL = aLamp; vB = aBack; vK = aKind; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

const WORLD_F = /* glsl */ `
varying vec3 vP, vN, vC; varying vec4 vL, vB; varying float vK;
uniform vec4 uSil[${SIL}]; uniform int uSilN;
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
    float q = length(vec2(l, p.y - clamp(p.y, 0., b.z - .5))) - .21;
    q = min(q, length(vec2(l, p.y - b.z + .14)) - .12);
    if (b.w > .5) q = min(q, max(abs(abs(l) - .3) - .06, abs(p.y - b.z + .1) - .36));
    m = max(m, (1. - smoothstep(-blur * .4, blur, q)) * (1. - d * d / 25.));
  }
  return m;
}
void main() {
  vec3 n = vN, c;
  if (vK > 1.5) c = vC * 1.6;
  else {
    vec3 lit = common_light(vP, n) + lamp(vP, n, vL);
    if (vK > .5) {
      vec2 s = vec2(abs(n.x) > .5 ? vP.z : vP.x, vP.y);
      vec2 m = abs(vec2(fract(s.x / 1.5 + .5) - .5, s.y - 2.72)) * vec2(1.5, 1.); // distanza dai montanti
      // La brina cresce dai bordi di ogni lastra e dal basso; al centro il vetro è liscio e lattiginoso.
      float rim = exp(-min(m.x, m.y) * 7.) + exp(-s.y * 2.4) * .8;
      float frost = smoothstep(.25, .95, rim * .75 + noise(s * vec2(9., 7.)) * .5 * (.4 + rim) + noise(s * 31.) * .12);
      vec3 glass = mix(vec3(.27, .4, .47), vec3(.62, .74, .8), frost);
      vec3 d = vB.xyz - vP;
      vec3 back = vB.w < 0. ? COLD * -vB.w * (.75 + .5 * noise(s * .5 + uTime * .12)) : NEON * vB.w * .8 / (1. + dot(d, d) * .06);
      float sh = shade(vP, n), v = 1. - abs(dot(normalize(uCam - vP), n));
      c = glass * (lit * (1. - .7 * sh) * .5 + back * 1.5 * (1. - .95 * sh)) + lit * v * v * v * .22;
      c += vec3(1., .5, .2) * exp(-pow(vP.y - 3.2, 2.) * 5.) * .05 * step(.1, vL.w);
      // Montanti ogni 1,5 m e un traverso: il passo aiuta a leggere le distanze.
      c *= mix(.22, 1., smoothstep(.02, .032, min(m.x, m.y)));
    } else {
      float t = 1.;
      if (n.y > .5 && vP.y < .01) {
        vec2 g = abs(fract(vP.xz / 1.2) - .5);
        t = (.82 + .3 * noise(vP.xz * 1.3)) * mix(1., .8, step(.485, max(g.x, g.y)));
        for (int i = 0; i < ${SIL}; i++) { if (i >= uSilN) break; t *= 1. - .55 * smoothstep(.55, .1, length(vP.xz - uSil[i].xy)); }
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
varying vec3 vC; varying vec2 vU; uniform float uTime, uTwinkle; uniform vec3 uCam;
void main() {
  vec3 p = instanceMatrix[3].xyz; float r = instanceMatrix[0].x * 3.4;
  float tw = 1.;
  #ifdef FERME
    tw = 1. - uTwinkle * (.35 + .35 * sin(uTime * 1.7 + p.x * 9. + p.z * 7. + p.y * 5.));
  #endif
  vC = instanceColor * tw * exp(-dot(p - uCam, p - uCam) * .0009); vU = position.xy * 2.;
  vec4 v = viewMatrix * vec4(p, 1.); v.xy += position.xy * 2. * r; v.z += r * 2.;
  gl_Position = projectionMatrix * v;
}`;
const BULB_F = /* glsl */ `
varying vec3 vC; varying vec2 vU;
void main() {
  float d = length(vU); if (d > 1.) discard;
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
class Faces {
  pos: number[] = []; nor: number[] = []; col: number[] = []; lamp: number[] = []; back: number[] = []; kind: number[] = []; idx: number[] = [];
  /** Un rettangolo: angolo, due lati, con la normale data da u × v. */
  quad(o: number[], u: number[], v: number[], n: number[], color: number[], lamp: number[], back: number[], kind: number): void {
    const at = this.pos.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      for (let k = 0; k < 3; k++) this.pos.push(o[k]! + u[k]! * a + v[k]! * b);
      this.nor.push(...n); this.col.push(...color); this.lamp.push(...lamp); this.back.push(...back); this.kind.push(kind);
    }
    const flip = (u[1]! * v[2]! - u[2]! * v[1]!) * n[0]! + (u[2]! * v[0]! - u[0]! * v[2]!) * n[1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * n[2]! < 0;
    this.idx.push(...(flip ? [at, at + 2, at + 1, at, at + 3, at + 2] : [at, at + 1, at + 2, at, at + 2, at + 3]));
  }
  mesh(mat: ShaderMaterial): Mesh {
    const g = new BufferGeometry();
    for (const [name, data, size] of [['position', this.pos, 3], ['normal', this.nor, 3], ['aColor', this.col, 3], ['aLamp', this.lamp, 4], ['aBack', this.back, 4], ['aKind', this.kind, 1]] as const) {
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
    uFlash: { value: new Vector4() }, uTime: { value: 0 }, uTwinkle: { value: 1 }, uSilN: { value: 0 },
    uSil: { value: Array.from({ length: SIL }, () => new Vector4()) }, uLamps: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
  };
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
  #seen: Uint8Array;

  constructor(canvas: HTMLCanvasElement, sim: Sim, weapons: WeaponCfg[], everythingLit: boolean, calm: boolean) {
    this.#sim = sim;
    const map = this.#map = sim.map;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(new Color(0.016, 0.03, 0.052));
    this.renderer.info.autoReset = false;
    this.camera.rotation.order = 'YXZ';
    this.#seen = new Uint8Array(map.rooms.length);
    if (calm) this.#u.uTwinkle.value = 0;

    const mat = (vertexShader: string, fragmentShader: string, extra: object = {}) => new ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.#u, ...extra });
    const world = mat(WORLD_V, WORLD_F);

    // ---- Stanze ----
    const OUT = map.rooms.length;
    const faces = Array.from({ length: OUT + 1 }, () => new Faces());
    const inRoom = (x: number, z: number) => { const i = map.rooms.findIndex((r) => x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2); return i < 0 ? OUT : i; };
    for (const r of map.rooms) {
      const lit = everythingLit || r.zona === 'partenza';
      const tall = r.h > 5;
      this.#lampOf.push(new Vector4((r.x1 + r.x2) / 2, tall ? 5.4 : r.h - 0.5, (r.z1 + r.z2) / 2, lit ? (tall ? 0.55 : 0.95) : 0.05));
    }
    const lampOf = (i: number) => (i === OUT ? [0, -50, 0, 0] : this.#lampOf[i]!.toArray());
    const backOf = (i: number) => (i === OUT ? [0, 0, 0, -0.62] : this.#lampOf[i]!.toArray());

    map.rooms.forEach((r, i) => {
      const w = r.x2 - r.x1, d = r.z2 - r.z1, L = lampOf(i);
      faces[i]!.quad([r.x1, 0, r.z1], [0, 0, d], [w, 0, 0], [0, 1, 0], lin(r.h > 5 ? '#56616a' : '#4a555f'), L, L, 0);
      faces[i]!.quad([r.x1, r.h, r.z1], [w, 0, 0], [0, 0, d], [0, -1, 0], lin('#39434c'), L, L, 0);
      if (L[3]! > 0.2) {
        const [x, , z] = L as [number, number, number], y = r.h > 5 ? 5.5 : r.h - 0.02;
        faces[i]!.quad([x - 0.7, y, z - 0.12], [1.4, 0, 0], [0, 0, 0.24], [0, -1, 0], [1, 0.82, 0.58], L, L, 2);
      }
    });
    const [tx0, tz0] = map.tree;
    const box = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: number[], kind: number, room?: number) => {
      const w = x2 - x1, h = y2 - y1, d = z2 - z1, cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      const side = (o: number[], u: number[], v: number[], n: [number, number, number]) => {
        const front = room ?? inRoom(cx + n[0] * (w / 2 + 0.08), cz + n[2] * (d / 2 + 0.08));
        const behind = room ?? inRoom(cx - n[0] * (w / 2 + 0.08), cz - n[2] * (d / 2 + 0.08));
        const thin = kind === 1 && Math.max(Math.abs(u[0]!), Math.abs(u[2]!)) < 0.2;
        const at = thin && front === OUT ? behind : front;
        faces[at]!.quad(o, u, v, n, thin ? COLORS.telaio : color, lampOf(at), backOf(behind), thin || n[1] !== 0 ? 0 : kind);
      };
      if (d > 0.09 || kind !== 1) { side([x1, y1, z1], [0, 0, d], [0, h, 0], [-1, 0, 0]); side([x2, y1, z1], [0, 0, d], [0, h, 0], [1, 0, 0]); }
      if (w > 0.09 || kind !== 1) { side([x1, y1, z1], [w, 0, 0], [0, h, 0], [0, 0, -1]); side([x1, y1, z2], [w, 0, 0], [0, h, 0], [0, 0, 1]); }
      if (y2 < 3.9) side([x1, y2, z1], [w, 0, 0], [0, 0, d], [0, 1, 0]);
      if (y1 > 0.05) for (const r of room === undefined ? new Set([inRoom(x1 - 0.05, cz), inRoom(x2 + 0.05, cz), inRoom(cx, z1 - 0.05), inRoom(cx, z2 + 0.05)]) : [room]) {
        if (r !== OUT) faces[r]!.quad([x1, y1, z1], [w, 0, 0], [0, 0, d], [0, -1, 0], color, lampOf(r), lampOf(r), 0);
      }
    };
    map.boxes.forEach((b, n) => {
      if (b.rooms.length === 0) return; // varco invisibile degli ingressi
      const room = b.kind === 'scrivania' || b.kind === 'armadio' || b.kind === 'tronco' ? b.rooms[0] : undefined;
      if (b.kind === 'scrivania') {
        box(b.x1, 0.7, b.z1, b.x2, b.y2, b.z2, COLORS.scrivania, 0, room);
        box(b.x1 + 0.12, 0, b.z1 + 0.12, b.x2 - 0.12, 0.7, b.z2 - 0.12, lin('#39444d'), 0, room);
        this.#deskProps(b, n, (...a) => box(...a, 0, room));
      } else box(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2, COLORS[b.kind], b.kind === 'vetro' ? 1 : 0, room);
    });
    for (const r of map.racks) {
      const s = r.nz !== 0 ? [0.75, 0.06] : [0.06, 0.75];
      box(r.x - s[0]!, 0.95, r.z - s[1]!, r.x + s[0]!, 1.75, r.z + s[1]!, lin('#2a5a48'), 0, r.room);
    }
    faces[OUT]!.quad([-40, -0.04, -40], [0, 0, 120], [140, 0, 0], [0, 1, 0], lin('#7f95aa'), [0, -50, 0, 0], [0, 0, 0, 0], 0);
    box(tx0 - 0.13, 1.1, tz0 - 0.13, tx0 + 0.13, 2.7, tz0 + 0.13, COLORS.tronco, 0, inRoom(tx0, tz0));
    this.#tree(faces[inRoom(...map.tree)]!, lampOf(inRoom(...map.tree)));
    for (const f of faces) { const m = f.mesh(world); this.#rooms.push(m); this.scene.add(m); }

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
    this.#bits.count = BITS;

    const planks = map.openings.length * PANELS;
    this.#planks = instanced(cube, mat(BODY_V, BODY_F, { defines: { CELLE: 1 } }), new Float32Array(planks * 16), new Float32Array(planks * 3));
    this.#planks.count = planks;
    this.#plankState = new Uint8Array(map.openings.length).fill(255);
    const q = new Quaternion(), up = new Vector3(0, 1, 0), ax = new Vector3(1, 0, 0), q2 = new Quaternion();
    for (const [i, o] of map.openings.entries()) for (let k = 0; k < PANELS; k++) {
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
    const bulb = (x: number, y: number, z: number, size = 0.05) => bulbs.push(x, y, z, size);
    for (let k = 0; k < 110; k++) {
      const f = k / 110, y = 2.45 + f * 4.5, r = 1.8 * (1 - f) + 0.1, ang = k * 2.4;
      if (Math.sin(k * 12.9) < -0.2) continue; // acceso a metà
      const [bx, bz] = lean(y);
      bulb(tx + bx + Math.cos(ang) * r, y, tz + bz + Math.sin(ang) * r, 0.06);
    }
    for (const r of map.rooms) if (everythingLit || r.zona === 'partenza') {
      const y = r.h > 5 ? 3.7 : 3.25;
      for (const [x1, z1, x2, z2] of [[r.x1, r.z1, r.x2, r.z1], [r.x1, r.z2, r.x2, r.z2], [r.x1, r.z1, r.x1, r.z2], [r.x2, r.z1, r.x2, r.z2]] as const) {
        const len = Math.hypot(x2 - x1, z2 - z1), n = Math.floor(len / 0.55), cx = Math.sign((r.x1 + r.x2) / 2 - x1) * 0.2, cz = Math.sign((r.z1 + r.z2) / 2 - z1) * 0.2;
        for (let k = 1; k < n; k++) { const f = k / n; bulb(x1 + (x2 - x1) * f + (x1 === x2 ? cx : 0), y - 0.16 * Math.abs(Math.sin(f * len * 1.05)), z1 + (z2 - z1) * f + (z1 === z2 ? cz : 0), 0.032); }
      }
    }
    const nb = bulbs.length / 4, bm = new Float32Array(nb * 16), bc = new Float32Array(nb * 3);
    for (let i = 0; i < nb; i++) { bm[i * 16] = bulbs[i * 4 + 3]!; bm.set([bulbs[i * 4]!, bulbs[i * 4 + 1]!, bulbs[i * 4 + 2]!, 1], i * 16 + 12); bc.set(HUES[i % 4]!, i * 3); }
    instanced(quad, mat(BULB_V, BULB_F, { ...glow, defines: { FERME: 1 } }), bm, bc).count = nb;

    // ---- Neve, armi alle rastrelliere, targhe ----
    const flakes = new Float32Array(1400 * 3).map(() => Math.random());
    const snow = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(flakes, 3)), mat(SNOW_V, SNOW_F, glow));
    snow.frustumCulled = false;
    this.scene.add(snow);
    for (const r of map.racks) {
      const m = new Mesh(weaponGeometry(r.arma), new MeshBasicMaterial({ vertexColors: true }));
      m.position.set(r.x + r.nx * 0.12, 1.4, r.z + r.nz * 0.12);
      m.rotation.y = Math.atan2(r.nx, r.nz) + Math.PI / 2;
      m.scale.setScalar(1.5);
      this.scene.add(m);
      const w = weapons.find((k) => k.id === r.arma)!;
      map.signs.push({ text: `${w.nome}  ${w.costo ? `${w.costo} kWh` : `munizioni ${w.costoMunizioni} kWh`}`, x: r.x + r.nx * 0.08, y: 1.95, z: r.z + r.nz * 0.08, nx: r.nx, nz: r.nz, size: 0.17 });
    }
    this.scene.add(this.#signs());
  }

  /** Oggetti sulle scrivanie: uno schermo spento, un regalo mai aperto. Non si toccano. */
  #deskProps(b: Box, n: number, box: (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, c: number[]) => void): void {
    const cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2, y = b.y2;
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
        for (const v of [p, tip, q]) { f.pos.push(...v); f.nor.push(...n); f.col.push(...lin(s % 3 ? '#2c5340' : '#6d8b86')); f.lamp.push(...lamp); f.back.push(...lamp); f.kind.push(0); }
        f.idx.push(at, at + 1, at + 2, at, at + 2, at + 1);
      }
    }
  }

  #signs(): Mesh {
    const texts = [...new Set(this.#map.signs.map((s) => s.text))], ROW = 64, W = 1024, H = 2048;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.font = '600 42px system-ui, "Segoe UI", sans-serif';
    g.textBaseline = 'middle';
    const wide = texts.map((t, i) => {
      const w = Math.min(W, g.measureText(t).width + 44), closed = t.startsWith('Chiuso');
      g.fillStyle = closed ? '#3a2410' : '#14222e';
      g.fillRect(0, i * ROW, w, ROW);
      g.fillStyle = closed ? '#ffb454' : '#cfe0ec';
      g.fillText(t, 22, i * ROW + ROW / 2 + 2);
      return w;
    });
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const s of this.#map.signs) {
      const i = texts.indexOf(s.text), h = s.size / 2, w = (wide[i]! / ROW) * h, rx = s.nz, rz = -s.nx, at = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        pos.push(s.x + rx * a * w + s.nx * 0.01, s.y + b * h, s.z + rz * a * w + s.nz * 0.01);
        uv.push(((a + 1) / 2) * (wide[i]! / W), 1 - (i * ROW + ((1 - b) / 2) * ROW) / H);
      }
      idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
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
      this.#bs[i] = size * (0.5 + Math.random());
      this.#bits.instanceColor!.setXYZ(i, r, g, b);
    }
    this.#bits.instanceColor!.needsUpdate = true;
  }

  flash(x: number, y: number, z: number, power: number): void { this.#u.uFlash.value.set(x, y, z, power); }
  color(i: number, css: string): void { this.#sim.anim.pcolor.set(lin(css), i * 3); }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** Stanze visibili attraverso i varchi aperti, restringendo ogni volta il cono di vista. */
  #look(room: number, x: number, z: number, from: number, to: number, depth: number): void {
    this.#seen[room] = 1;
    if (depth > 7) return;
    for (const p of this.#map.portals) {
      const next = p.a === room ? p.b : p.b === room ? p.a : -1;
      if (next < 0) continue;
      let a = from, b = to;
      if (Math.abs((p.x1 + p.x2) / 2 - x) > (p.x2 - p.x1) / 2 + 0.5 || Math.abs((p.z1 + p.z2) / 2 - z) > (p.z2 - p.z1) / 2 + 0.5) {
        const mid = (from + to) / 2, rel = (px: number, pz: number) => { const d = Math.atan2(-(px - x), -(pz - z)) - mid; return d - Math.round(d / (Math.PI * 2)) * Math.PI * 2; };
        const q = rel(p.x1, p.z1), r = rel(p.x2, p.z2);
        if (Math.abs(q - r) > Math.PI) { if (to - from < Math.PI) continue; } else {
          a = Math.max(from, mid + Math.min(q, r) - 0.02);
          b = Math.min(to, mid + Math.max(q, r) + 0.02);
          if (a >= b) continue;
        }
      }
      if (depth > 0 && this.#seen[next] && depth > 3) continue;
      this.#look(next, x, z, a, b, depth + 1);
    }
  }

  draw(x: number, y: number, z: number, yaw: number, pitch: number, dt: number, weapon: { scene: Scene; camera: PerspectiveCamera } | null): void {
    const cam = this.camera, u = this.#u, a = this.#sim.anim, map = this.#map;
    cam.position.set(x, y, z);
    cam.rotation.set(pitch, yaw, 0);
    u.uCam.value.set(x, y, z);
    u.uDir.value.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    u.uTime.value += dt;
    u.uFlash.value.w *= Math.exp(-dt * 26);

    let room = map.rooms.length;
    for (let i = 0; i < map.rooms.length; i++) { const r = map.rooms[i]!; if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) { room = i; break; } }
    this.#seen.fill(0);
    if (room < map.rooms.length) {
      const half = Math.abs(pitch) > 0.7 ? Math.PI : Math.min(Math.PI, Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) / Math.cos(pitch) + 0.12);
      this.#look(room, x, z, yaw - half, yaw + half, 0);
    }
    this.roomsDrawn = 0;
    let lamps = 0;
    for (let i = 0; i < map.rooms.length; i++) {
      const on = this.#seen[i] === 1;
      this.#rooms[i]!.visible = on;
      if (!on) continue;
      this.roomsDrawn++;
      if (lamps < LAMPS) u.uLamps.value[lamps++]!.copy(this.#lampOf[i]!);
    }
    for (; lamps < LAMPS; lamps++) u.uLamps.value[lamps]!.set(0, -50, 0, 0);

    u.uSilN.value = Math.min(SIL, a.silN[0]!);
    for (let i = 0; i < u.uSilN.value; i++) u.uSil.value[i]!.fromArray(a.sil, i * 4);

    const send = (m: InstancedMesh, n: number) => {
      m.count = n;
      m.visible = n > 0;
      for (const [at, size] of [[m.instanceMatrix, 16], [m.instanceColor!, 3]] as const) { at.clearUpdateRanges(); at.addUpdateRange(0, n * size); at.needsUpdate = true; }
    };
    send(this.#bodies, a.parts[0]!);
    send(this.#bulbs, a.lights[0]!);
    this.#updatePlanks();
    this.#updateBits(dt);

    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    if (weapon) { this.renderer.clearDepth(); this.renderer.render(weapon.scene, weapon.camera); }
  }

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
      if (this.#bx[o + 1]! > 0.02) {
        this.#bv[o + 1]! -= 9.8 * dt;
        for (let k = 0; k < 3; k++) this.#bx[o + k]! += this.#bv[o + k]! * dt;
      } else this.#bx[o + 1] = 0.02;
      const w = left * 9 + i, c = Math.cos(w) * s, n = Math.sin(w) * s;
      m[at] = c; m[at + 2] = -n; m[at + 5] = s; m[at + 8] = n; m[at + 10] = c; m[at + 15] = 1;
      m[at + 12] = this.#bx[o]!; m[at + 13] = this.#bx[o + 1]!; m[at + 14] = this.#bx[o + 2]!;
    }
    this.#bits.visible = live;
    if (live) this.#bits.instanceMatrix.needsUpdate = true;
  }

  /** Tutti gli shader pronti prima di giocare: nessuno scatto al primo sparo. */
  warm(weapon: { scene: Scene; camera: PerspectiveCamera }): void {
    const [tx, tz] = this.#map.tree;
    this.#bodies.count = this.#bulbs.count = this.#bits.count = 1;
    this.burst(tx, 1, tz, 1, 0, 0.001, 0, 0, 0, 0.1);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(weapon.scene, weapon.camera);
    this.#bits.count = BITS;
    this.draw(tx, EYE, tz + 4, 0, 0, 0.016, weapon);
  }
}

/** L'albero pende: scostamento dalla base a una certa altezza. */
function lean(y: number): [number, number] { const k = Math.max(0, y - 1) ** 2 * 0.026; return [k, k * 0.4]; }
