// L'esplosione di palline e razzi: lampo, palla di fuoco che si spegne in fumo, onda d'urto sul pavimento e bruciatura che resta.
// Serbatoi fissi: nessuna memoria nuova a ogni scoppio, due soli disegni.
import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Texture } from 'three';

const PUFFS = 112, DISKS = 12, BURN_SECS = 14, WAVE_SECS = 0.42;
const LAMPO = 0, FUOCO = 1, FUMO = 2;

/** Quadretti sempre di fronte a chi guarda. `aLook`: età da 0 a 1, riquadro del foglio effetti, rotazione, tipo. */
const PUFF_V = /* glsl */ `
attribute vec4 aAt, aLook; varying vec2 vU; varying float vAge, vKind, vNear;
void main() {
  vU = (vec2(mod(aLook.y, 4.), floor(aLook.y / 4.)) + vec2(uv.x, 1. - uv.y)) * vec2(.25, .3333); vAge = aLook.x; vKind = aLook.w;
  float c = cos(aLook.z), s = sin(aLook.z);
  vec4 v = viewMatrix * vec4(aAt.xyz, 1.);
  vNear = mix(.16, 1., smoothstep(.8, 4., -v.z)); // a un passo dagli occhi il fuoco non deve accecare
  v.xyz *= 1. - min(aAt.w * .3 / max(-v.z, .01), .5); // appena verso chi guarda: il pavimento non lo taglia di netto
  v.xy += mat2(c, s, -s, c) * position.xy * aAt.w;
  gl_Position = projectionMatrix * v;
}`;
/** Colore già moltiplicato: il fuoco si somma, il fumo copre. */
const PUFF_F = /* glsl */ `
varying vec2 vU; varying float vAge, vKind, vNear; uniform sampler2D tMap; uniform float uLight;
void main() {
  float m = texture2D(tMap, vU).r, out1 = 1. - vAge;
  if (vKind < .5) { gl_FragColor = vec4(mix(vec3(1., .72, .34), vec3(1., .97, .88), smoothstep(.2, .8, m)) * m * out1 * out1 * 1.5 * vNear, 0.); return; }
  // Raffreddandosi si spegne dai bordi: bianco, giallo, arancio, rosso.
  float heat = vKind < 1.5 ? m * 1.35 - vAge * 1.15 : m * .5 - vAge * 3.2;
  vec3 fire = vec3(.95, .13, .02) * smoothstep(0., .28, heat) + vec3(.25, .4, .06) * smoothstep(.22, .6, heat) + vec3(.1, .4, .62) * smoothstep(.5, .95, heat);
  float soot = m * (vKind < 1.5 ? smoothstep(.35, .7, vAge) * .5 : smoothstep(.1, .3, vAge) * .62) * out1;
  gl_FragColor = vec4(fire + vec3(.13, .125, .13) * (.3 + uLight) * soot, soot) * vNear;
}`;

/** Dischi stesi a terra. `aLook`: età da 0 a 1, seme, tipo (0 onda, 1 bruciatura), forza. */
const DISK_V = /* glsl */ `
attribute vec4 aAt, aLook; varying vec2 vU; varying vec4 vL;
void main() { vU = position.xy * 2.; vL = aLook; gl_Position = projectionMatrix * viewMatrix * vec4(aAt.x + vU.x * aAt.w, aAt.y, aAt.z + vU.y * aAt.w, 1.); }`;
const DISK_F = /* glsl */ `
varying vec2 vU; varying vec4 vL;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
void main() {
  float d = length(vU), t = vL.x; if (d > 1.) discard;
  if (vL.z < .5) {
    float r = 1. - (1. - t) * (1. - t) * (1. - t), ring = smoothstep(r - .3, r, d) * smoothstep(r + .02, r - .03, d);
    gl_FragColor = vec4(mix(vec3(1., .5, .16), vec3(.6, .78, .95), t) * ring * (1. - t) * (1. - t) * 1.1 * vL.w, 0.); return;
  }
  // Raggi irregolari di fuliggine; per un attimo il bordo resta incandescente.
  vec2 a = vU / max(d, 1e-3); float edge = .34 + .42 * noise(a * 2.6 + vL.y) + .22 * noise(a * 9. + vL.y * 3.), k = smoothstep(edge, edge * .3, d) * (.75 + .25 * noise(vU * 7. + vL.y));
  float ember = smoothstep(.09, 0., t) * smoothstep(.35, .75, noise(vU * 11. - vL.y)) * k, gone = smoothstep(1., .75, t);
  gl_FragColor = vec4(vec3(1., .26, .04) * ember * 1.4 * vL.w, k * .78 * gone);
}`;

const pool = (n: number, vertexShader: string, fragmentShader: string, uniforms: Record<string, { value: unknown }>) => {
  const plane = new PlaneGeometry(1, 1), g = new InstancedBufferGeometry();
  g.index = plane.index; g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv'));
  const at = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute, look = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  g.setAttribute('aAt', at); g.setAttribute('aLook', look);
  g.instanceCount = 0;
  const m = new Mesh(g, new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, premultipliedAlpha: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: 2 }));
  m.frustumCulled = false; m.visible = false;
  return { m, g, at, look };
};

export class Blasts {
  readonly group = new Group();
  readonly #puffs; readonly #disks;
  /** Per ogni sbuffo: posizione, velocità, grandezza, quanto cresce, durata, età, rotazione, tipo, riquadro. */
  readonly #p = new Float32Array(PUFFS * 13); #pn = 0;
  /** Per ogni disco: posizione, raggio, durata, età, seme, tipo. */
  readonly #d = new Float32Array(DISKS * 8); #dn = 0;
  readonly #light = { value: 1 };
  readonly #calm: boolean;

  constructor(effects: Texture, calm: boolean) {
    this.#calm = calm;
    this.#puffs = pool(PUFFS, PUFF_V, PUFF_F, { tMap: { value: effects }, uLight: this.#light });
    this.#disks = pool(DISKS, DISK_V, DISK_F, {});
    this.#disks.m.renderOrder = 1; this.#puffs.m.renderOrder = 4;
    this.group.add(this.#disks.m, this.#puffs.m);
  }

  #puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, kind: number, cell: number): void {
    this.#p.set([x, y, z, vx, vy, vz, size, grow, life, 0, Math.random() * 6.28, kind, cell], (this.#pn++ % PUFFS) * 13);
  }

  /** `floor`: quota del pavimento sotto lo scoppio. In aria non c'è onda né bruciatura. */
  add(x: number, y: number, z: number, floor: number, radius: number): void {
    const n = this.#calm ? 0.5 : 1, R = Math.random, cy = Math.max(y, floor + 0.35);
    if (!this.#calm) this.#puff(x, cy + 0.2, z, 0, 0, 0, radius * 0.62, 0.6, 0.13, LAMPO, 10);
    for (let i = 0; i < 15 * n; i++) {
      const a = R() * 6.283, up = R(), v = 3.5 + R() * 6, side = Math.sqrt(1 - up * up) * v;
      this.#puff(x, cy, z, Math.cos(a) * side, up * v * 0.8, Math.sin(a) * side, 0.55 + R() * 0.5, 1.5 + R(), 0.42 + R() * 0.38, FUOCO, 5 + (i % 3));
    }
    for (let i = 0; i < 9 * n; i++) {
      const a = R() * 6.283, v = 1.2 + R() * 2.4;
      this.#puff(x, cy + R() * 0.3, z, Math.cos(a) * v, 0.8 + R() * 1.4, Math.sin(a) * v, 0.8 + R() * 0.4, 1.2 + R() * 0.8, 1.3 + R() * 1.1, FUMO, 5 + (i % 3));
    }
    if (y - floor > 1) return;
    const at = floor + 0.015 + (this.#dn % 5) * 0.002; // due bruciature vicine non lampeggiano una sull'altra
    this.#d.set([x, at, z, 1.15 + R() * 0.35, BURN_SECS, 0, R() * 50, 1], (this.#dn++ % DISKS) * 8);
    if (!this.#calm) this.#d.set([x, at + 0.03, z, radius * 0.95, WAVE_SECS, 0, 0, 0], (this.#dn++ % DISKS) * 8);
  }

  update(dt: number, light: number): void {
    this.#light.value = light;
    const p = this.#p, d = this.#d;
    let n = 0;
    for (let i = 0; i < PUFFS; i++) {
      const o = i * 13;
      if (p[o + 8]! <= 0) continue;
      const age = (p[o + 9]! += dt) / p[o + 8]!;
      if (age >= 1) { p[o + 8] = 0; continue; }
      // L'aria frena subito, poi il caldo sale.
      const drag = Math.exp(-dt * 6), kind = p[o + 11]!;
      p[o + 3]! *= drag; p[o + 4]! = p[o + 4]! * drag + (kind === LAMPO ? 0 : dt * (kind === FUMO ? 3.6 : 5)); p[o + 5]! *= drag;
      p[o]! += p[o + 3]! * dt; p[o + 1]! += p[o + 4]! * dt; p[o + 2]! += p[o + 5]! * dt;
      p[o + 10]! += dt * (i % 2 ? 0.5 : -0.5);
      this.#puffs.at.setXYZW(n, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 6]! * (1 + p[o + 7]! * (1 - (1 - age) ** 3)));
      this.#puffs.look.setXYZW(n++, age, p[o + 12]!, p[o + 10]!, kind);
    }
    let k = 0;
    for (let i = 0; i < DISKS; i++) {
      const o = i * 8;
      if (d[o + 4]! <= 0) continue;
      const age = (d[o + 5]! += dt) / d[o + 4]!;
      if (age >= 1) { d[o + 4] = 0; continue; }
      this.#disks.at.setXYZW(k, d[o]!, d[o + 1]!, d[o + 2]!, d[o + 3]!);
      this.#disks.look.setXYZW(k++, age, d[o + 6]!, d[o + 7]!, 1);
    }
    for (const [q, c] of [[this.#puffs, n], [this.#disks, k]] as const) {
      q.m.visible = c > 0; q.g.instanceCount = c;
      if (c) q.at.needsUpdate = q.look.needsUpdate = true;
    }
  }

  /** Per preparare gli shader prima di giocare. */
  warm(on: boolean): void { for (const q of [this.#puffs, this.#disks]) { q.m.visible = on; q.g.instanceCount = on ? 1 : 0; } }
}
