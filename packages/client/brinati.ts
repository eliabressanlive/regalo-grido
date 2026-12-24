// I Brinati: carica forme e superfici, sceglie quanto dettaglio serve a ogni distanza, li illumina e, quando cadono, li manda in frantumi.
import { BufferAttribute, DataArrayTexture, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoColorSpace, RGBAFormat, ShaderMaterial, Sphere, Vector3, type IUniform } from 'three';
import { FOE_BONES, MAX_ENEMIES, ST, type Sim } from '../sim/sim.ts';

/** Chi cade resta a video ancora un attimo: quanti insieme, quanto resta di ghiaccio e quanto durano le schegge. */
const DEAD = 6, FREEZE = 0.16, GONE = 1.35;
const ROWS = MAX_ENEMIES + DEAD, ROW = FOE_BONES * 12, KINDS = 3;
/** Distanza massima di ogni livello di dettaglio, a campo visivo normale, e quanti ne possono avere il massimo. */
const NEAR = [5.5, 13, Infinity], MOST = [3, 9, MAX_ENEMIES];

export interface FoeArt { geometries: InstancedBufferGeometry[][]; hide: DataArrayTexture; form: DataArrayTexture; reach: number }

function drop(this: BufferAttribute): void { this.array = null as never; }

export async function loadBrinati(): Promise<FoeArt> {
  const [bin, sheet] = await Promise.all([
    fetch('/brinati.bin').then((r) => r.arrayBuffer()),
    fetch('/brinati.webp').then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
  ]);
  const head = new DataView(bin).getUint32(0, true), at = 4 + head;
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, head))) as { misura: number; lato: number; modelli: { nome: string; livelli: { vertici: number; indici: number; da: number[] }[] }[] };
  const geometries = info.modelli.map((m) => m.livelli.map(({ vertici: n, indici, da }) => {
    const g = new InstancedBufferGeometry(), set = (name: string, a: Int16Array | Uint16Array | Uint8Array, k: number, normalized: boolean) => g.setAttribute(name, new BufferAttribute(a, k, normalized).onUpload(drop));
    set('position', new Int16Array(bin, at + da[0]!, n * 4), 4, true);
    set('uv', new Uint16Array(bin, at + da[1]!, n * 2), 2, true);
    set('skin', new Uint8Array(bin, at + da[2]!, n * 4), 4, false);
    if (da.length > 4) set('cell', new Int16Array(bin, at + da[4]!, n * 4), 4, true);
    g.setIndex(new BufferAttribute(new Uint16Array(bin, at + da[3]!, indici), 1).onUpload(drop));
    g.instanceCount = 0;
    g.boundingSphere = new Sphere(new Vector3(), 3); // le posizioni non restano in memoria: va detto qui
    return g;
  }));

  // Il foglio ha una riga per nemico: colore, normale x, y e z, lucido, luce. In memoria diventano due immagini a strati.
  const S = info.lato, hide = new Uint8Array(S * S * 4 * KINDS), form = new Uint8Array(hide.length);
  const g = new OffscreenCanvas(S * 6, S).getContext('2d', { willReadFrequently: true })!;
  for (let k = 0, o = 0; k < KINDS; k++) {
    g.drawImage(sheet, 0, -k * S);
    const s = g.getImageData(0, 0, S * 6, S).data, col = S * 4;
    for (let y = 0; y < S; y++) for (let x = 0, i = y * S * 24; x < S; x++, i += 4, o += 4) {
      hide[o] = s[i]!; hide[o + 1] = s[i + 1]!; hide[o + 2] = s[i + 2]!; hide[o + 3] = s[i + col * 4]!;
      form[o] = s[i + col]!; form[o + 1] = s[i + col * 2]!; form[o + 2] = s[i + col * 3]!; form[o + 3] = s[i + col * 5]!;
    }
  }
  sheet.close();
  const stack = (d: Uint8Array) => {
    const t = new DataArrayTexture(d as Uint8Array<ArrayBuffer>, S, S, KINDS);
    t.format = RGBAFormat; t.colorSpace = NoColorSpace; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null as never; }; // una volta sulla scheda grafica, la copia non serve più
    return t;
  };
  return { geometries, hide: stack(hide), form: stack(form), reach: info.misura };
}

const VERT = /* glsl */ `
precision highp sampler2D;
attribute vec4 skin, aInst; // riga delle ossa, vita, potenziato, seme
uniform sampler2D tBones; uniform vec4 uLamps[LAMPADE]; uniform float uReach;
varying vec3 vU; varying vec4 vBase, vNeon, vTree, vView, vP;
#ifdef SCHEGGE
attribute vec4 cell, aFall; // centro e caso della scheggia; spinta x e z, età, quota del pavimento
varying vec2 vIce;
#endif
void main() {
  int row = int(aInst.x + .5), flag = int(skin.w + .5), a = int(skin.x + .5) * 3, b = int(skin.y + .5) * 3, look = flag & 3;
  float w = skin.z / 255.;
  vec4 X = texelFetch(tBones, ivec2(a, row), 0) * w, Y = texelFetch(tBones, ivec2(a + 1, row), 0) * w, Z = texelFetch(tBones, ivec2(a + 2, row), 0) * w;
  if (w < .996) { w = 1. - w; X += texelFetch(tBones, ivec2(b, row), 0) * w; Y += texelFetch(tBones, ivec2(b + 1, row), 0) * w; Z += texelFetch(tBones, ivec2(b + 2, row), 0) * w; }
  vec4 q = vec4(position.xyz * uReach, 1.);
  vec3 p = vec3(dot(X, q), dot(Y, q), dot(Z, q));
  #ifdef SCHEGGE
    // Ogni scheggia parte dal suo posto, vola, ruota e si ferma a terra: niente da ricordare tra un fotogramma e l'altro.
    vec4 m = vec4(cell.xyz * uReach, 1.); vec3 c = vec3(dot(X, m), dot(Y, m), dot(Z, m));
    float r = cell.w, r2 = fract(r * 17.3), r3 = fract(r * 71.7), t = max(aFall.z - ${FREEZE.toFixed(2)}, 0.), ground = aFall.w + .03;
    vec3 out_ = normalize(vec3(c.x - aInst.y, .25, c.z - aInst.z) + vec3(r - .5, 0., r2 - .5) * .7);
    vec3 v = out_ * (1.1 + 2.3 * r3) + vec3(aFall.x, .5 + 2.2 * r2, aFall.y);
    float land = (v.y + sqrt(v.y * v.y + 19.6 * max(c.y - ground, .01))) / 9.8, f = min(t, land), still = 1. - exp(-(t - f) * 6.);
    vec3 c2 = c + v * f + vec3(v.x, 0., v.z) * still * .07; c2.y -= 4.9 * f * f; c2.y = max(c2.y, min(c.y, ground));
    vec3 k = normalize(vec3(r - .5, r2 - .5, r3 - .5) + 1e-3); float g = (4. + 9. * r) * (f + still * .05), sg = sin(g), cg = cos(g);
    float size = smoothstep(${GONE.toFixed(2)}, ${(GONE - 0.45).toFixed(2)}, aFall.z) * mix(1., .82, min(t * 6., 1.));
    #define GIRA(u) ((u) * cg + cross(k, u) * sg + k * dot(k, u) * (1. - cg))
    #define RIGIRA(u) ((u) * cg - cross(k, u) * sg + k * dot(k, u) * (1. - cg))
    p = c2 + GIRA((p - c) * size);
    vIce = vec2(smoothstep(0., ${FREEZE.toFixed(2)}, aFall.z), float((flag >> 6) & 1));
  #else
    #define RIGIRA(u) (u)
  #endif
  // Dalla stanza alla posa di riposo, dove sono scritte le normali: la luce gira al loro posto.
  #define A_RIPOSO(u) (X.xyz * u.x + Y.xyz * u.y + Z.xyz * u.z)
  // La stessa luce delle altre superfici, divisa in ciò che è uguale per tutti e ciò che dipende da dove è rivolto ogni punto.
  vec4 neon = vec4(0., .022, 0., 0.);
  for (int i = 0; i < LAMPADE; i++) {
    vec3 d = uLamps[i].xyz - p; float e = dot(d, d) + 1e-4;
    vec3 dir = d * inversesqrt(e);
    float down = smoothstep(-.12, .56, dir.y);
    neon += vec4(dir, 1.) * uLamps[i].w * (.42 + .78 * down) * .5 / (1. + e * .092);
  }
  vec3 d = uTree.xyz - p; float e = dot(d, d);
  vec4 tree = vec4(d * inversesqrt(e), 1.) * uTree.w * mix(.09, 1.05, step(uAtrio.x, p.x) * step(p.x, uAtrio.z) * step(uAtrio.y, p.z) * step(p.z, uAtrio.w)) * .5 / (1. + e * .055);
  vec3 base = vec3(.028, .042, .068) * .85 * mix(1., 1.45, uMood);
  d = uGift.xyz - p; base += vec3(1., .1, .06) * uGift.w * step(abs(d.y), 3.2) * .7 / (1. + dot(d, d) * .3);
  d = uFlash.xyz - p; base += vec3(1., .82, .55) * uFlash.w / (1. + dot(d, d) * .35);
  vec3 eye = uCam - p; e = dot(eye, eye) + .01;
  float cosA = -dot(eye, uDir) * inversesqrt(e);
  float spot = smoothstep(.72, .88, cosA) * .12 + smoothstep(.86, .965, cosA) * .62 + smoothstep(.955, .997, cosA) * 1.12;
  vBase = vec4(base, spot * 1.1 / (1. + e * .036));
  vec3 s = RIGIRA(neon.xyz); vNeon = vec4(A_RIPOSO(s), neon.w);
  s = RIGIRA(tree.xyz); vTree = vec4(A_RIPOSO(s), tree.w);
  s = RIGIRA(eye); vView = vec4(A_RIPOSO(s), aInst.w);
  vU = vec3(uv, (flag > 127 ? -1. : 1.) * (look != 0 ? 2. : 1.)); // segno: dritto o rovescio; 2: attrezzo in mano
  #ifdef SCHEGGE
    vP = vec4(p, 0.);
  #else
    vP = vec4(p, aInst.z + 2. * floor(aInst.y * 63.)); // vita e potenziamento in un numero solo: non cambiano da un vertice all'altro
  #endif
  gl_Position = look != 0 && look != 1 + int(fract(aInst.w * 7.31) * 2.) ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(p, 1.);
}`;

const FRAG = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tHide, tForm;
varying vec3 vU; varying vec4 vBase, vNeon, vTree, vView, vP;
#ifdef SCHEGGE
varying vec2 vIce;
#endif
const vec3 AURORA = vec3(.28, 1., .58), RICHIAMO = vec3(.72, .34, 1.), VERDE = vec3(.32, .82, .68);
void main() {
  vec3 at = vec3(vU.xy, float(TIPO));
  vec4 hide = texture(tHide, at), form = texture(tForm, at);
  vec3 n = normalize(form.xyz * 2. - 1.) * sign(vU.z), v = normalize(vView.xyz), albedo = hide.rgb * hide.rgb;
  float seed = vView.w, g = hide.a * 255., ice = clamp((g - 126.) / 90., 0., 1.), gloss = mix(clamp(g / 120., 0., 1.), .85, ice);
  #if TIPO == 0
    // Il branco non è vestito in serie: scambiando i canali cambia tinta solo ciò che è colorato, il grigio resta grigio. Pelle fredda e attrezzi no.
    float cloth = smoothstep(.02, .22, (albedo.r - albedo.b) / (albedo.r + .02)) * (1. - ice) * step(abs(vU.z), 1.5);
    vec3 dyed = seed < .4 ? albedo : seed < .7 ? albedo.bgr * vec3(1., .72, .62) : albedo.brg * vec3(1., .52, .62);
    albedo = mix(albedo, mix(vec3(dot(dyed, vec3(.3, .5, .2))), dyed, .82) * .8, cloth);
  #elif TIPO == 1
    albedo = mix(albedo, mix(vec3(dot(albedo, vec3(.3, .5, .2))), albedo, .84) * .8, 1. - ice); // colori da gara, ma stinti dal gelo
  #endif
  #ifdef SCHEGGE
    float hp = .2, buff = 0., frozen = max(vIce.x * .8, vIce.y);
    albedo = mix(albedo, vec3(.13, .26, .33) * (.6 + dot(albedo, vec3(.6))), frozen); ice = max(ice, frozen); gloss = mix(gloss, .8, frozen);
  #else
    float state = floor(vP.w + .5), buff = mod(state, 2.), hp = floor(state * .5) / 63.;
    albedo *= .92 + .16 * vec3(fract(seed * 3.7), fract(seed * 5.1), fract(seed * 5.9)) * (1. - ice); // nessuno è identico al vicino
  #endif
  // La brina si posa su ciò che guarda in alto: spalle, cappucci, falde, punte dei piedi.
  float snow = smoothstep(.18, .92, n.y + (albedo.g - .25) * .35) * (1. - ice) * (abs(vU.z) > 1.5 ? .22 : .78);
  albedo = mix(albedo, vec3(.40, .52, .62), snow); gloss = mix(gloss, .42, snow);
  float nv = dot(n, v), face = max(nv, 0.), rim = 1. - abs(nv); rim *= rim;
  float neon = max(vNeon.w + dot(n, vNeon.xyz), 0.), tree = max(vTree.w + dot(n, vTree.xyz), 0.);
  vec3 light = vBase.rgb + NEON * neon + vec3(1., .48, .26) * tree + vec3(.96, .95, .92) * vBase.w * face;
  vec3 h = normalize(v + normalize(vNeon.xyz + vec3(0., 1e-4, 0.)));
  float shine = (pow(max(dot(n, h), 0.), mix(8., 64., gloss)) * vNeon.w + pow(face, mix(12., 90., gloss)) * vBase.w * .8) * gloss * gloss;
  // Il ghiaccio lascia passare la luce: più chiaro ai bordi e mai del tutto spento.
  vec3 c = mix(albedo * light, albedo * (light * .75 + dot(light, vec3(.12))) + VERDE * (.02 + .25 * rim), ice);
  c += vec3(.62, .84, 1.) * shine * mix(.35, 1., ice);
  c += COLD * rim * mix(.42, .35, ice) * (.75 + .5 * n.y);
  // Occhi sempre accesi; vene e crepe si illuminano quando lo Zampognaro li chiama o quando stanno per cedere.
  float eyes = smoothstep(.70, .84, form.a), veins = form.a * (1. - eyes);
  float call = buff * (.75 + .35 * sin(uTime * 9. + seed * 6.3)), hurt = 1. - hp;
  c += mix(AURORA, RICHIAMO, min(call, 1.) * .6) * eyes * (1.1 + .6 * call);
  c += veins * (RICHIAMO * call * 1.8 + AURORA * hurt * hurt * .9);
  c += RICHIAMO * rim * call * .4;
  #ifdef SCHEGGE
    c += vec3(.35, .75, .85) * rim * rim * frozen * .55; // spigoli chiari, centro scuro: ghiaccio, non carta
    c += AURORA * (veins * 3. + (1. - vIce.x) * 1.6) * vIce.x; // un lampo dentro le crepe mentre si congela
  #endif
  gl_FragColor = vec4(finish(c, vP.xyz), 1.);
  #include <colorspace_fragment>
}`;

/** Manda alla scheda grafica solo i numeri usati, riusando sempre lo stesso intervallo. */
class Strip {
  readonly at: InstancedBufferAttribute;
  readonly data: Float32Array;
  readonly #range = { start: 0, count: 0 };
  constructor(g: InstancedBufferGeometry, name: string, rows: number) {
    this.data = new Float32Array(rows * 4);
    g.setAttribute(name, this.at = new InstancedBufferAttribute(this.data, 4).setUsage(DynamicDrawUsage));
  }
  send(rows: number): void {
    this.#range.start = 0; this.#range.count = rows * 4; // chi disegna unisce gli intervalli modificandoli
    this.at.updateRanges.length = 0; this.at.updateRanges.push(this.#range);
    this.at.needsUpdate = true;
  }
}
interface Batch { mesh: Mesh; geometry: InstancedBufferGeometry; inst: Strip; n: number }

export class Herd {
  /** Tre livelli per tipo, dal più ricco al più semplice, poi le schegge dei tre tipi. */
  readonly #lods: Batch[] = [];
  readonly #shards: (Batch & { fall: Strip })[] = [];
  readonly #bones = new Float32Array(ROWS * ROW);
  readonly #tBones: DataTexture;
  readonly #sim: Sim;
  readonly #push: number;
  readonly #order = new Uint8Array(MAX_ENEMIES);
  readonly #dist = new Float32Array(MAX_ENEMIES);
  /** Chi c'era nel fotogramma prima: 0 nessuno, altrimenti generazione e tipo. */
  readonly #was = new Int32Array(MAX_ENEMIES);
  /** Dove stavano i suoi piedi. */
  readonly #at = new Float32Array(MAX_ENEMIES * 3);
  /** Per ogni caduto: età, tipo, x, y e z dei piedi, spinta x e z, seme. */
  readonly #fallen = new Float32Array(DEAD * 8);
  #next = 0;
  /** Per quanto ancora chi sparisce non si rompe. */
  #quiet = 0;
  /** Il corpo congelato va in pezzi: qui si aggiungono polvere e brina. */
  onBreak: (x: number, y: number, z: number, kind: number) => void = () => {};

  constructor(sim: Sim, art: FoeArt, uniforms: Record<string, IUniform>, light: string, lamps: number, calm: boolean) {
    this.#sim = sim;
    this.#push = calm ? 0.4 : 1;
    this.#tBones = new DataTexture(this.#bones, FOE_BONES * 3, ROWS, RGBAFormat, FloatType);
    this.#tBones.minFilter = this.#tBones.magFilter = NearestFilter;
    this.#fallen.fill(9);
    const u = { ...uniforms, tBones: { value: this.#tBones }, tHide: { value: art.hide }, tForm: { value: art.form }, uReach: { value: art.reach } };
    art.geometries.forEach((levels, kind) => levels.forEach((geometry, level) => {
      const broken = level === levels.length - 1, defines = { TIPO: kind, LAMPADE: lamps, ...(broken ? { SCHEGGE: 1 } : {}) };
      const mesh = new Mesh(geometry, new ShaderMaterial({ vertexShader: light + VERT, fragmentShader: light + FRAG, uniforms: u, defines }));
      mesh.frustumCulled = false; mesh.visible = false;
      // Davanti a tutto ciò che è vicino: coprono la stanza prima che venga colorata. I lontani dopo i muri, che spesso li nascondono.
      mesh.renderOrder = level < 2 ? -2000 + level : 0;
      const batch = { mesh, geometry, inst: new Strip(geometry, 'aInst', broken ? DEAD : MAX_ENEMIES), n: 0 };
      if (broken) this.#shards.push({ ...batch, fall: new Strip(geometry, 'aFall', DEAD) }); else this.#lods.push(batch);
    }));
  }
  get meshes(): Mesh[] { return [...this.#lods, ...this.#shards].map((b) => b.mesh); }

  /** Una partita nuova: chi c'era sparisce senza rompersi, anche se per un attimo arrivano ancora le posizioni di prima. */
  clear(): void { this.#was.fill(0); this.#fallen.fill(9); this.#quiet = 0.6; }

  #shatter(e: number, was: number, x: number, z: number): void {
    const ex = this.#at[e * 3]!, ez = this.#at[e * 3 + 2]!, d = Math.hypot(ex - x, ez - z) || 1, k = 1.5 * this.#push;
    if (d > 32) return;
    const i = this.#next = (this.#next + 1) % DEAD, o = i * 8, f = this.#fallen;
    f[o] = 0; f[o + 1] = was & 3; f[o + 2] = ex; f[o + 3] = this.#at[e * 3 + 1]!; f[o + 4] = ez; f[o + 5] = ((ex - x) / d) * k; f[o + 6] = ((ez - z) / d) * k; f[o + 7] = seed(e, was >> 3);
    this.#bones.copyWithin((MAX_ENEMIES + i) * ROW, e * ROW, (e + 1) * ROW);
  }

  /** Sceglie chi si vede e con quanto dettaglio. `zoom` è quanto il mirino avvicina. */
  update(x: number, y: number, z: number, dir: Vector3, zoom: number, dt: number): void {
    const v = this.#sim.view, order = this.#order, dist = this.#dist, was = this.#was;
    for (const b of this.#lods) b.n = 0;
    for (const b of this.#shards) b.n = 0;
    let seen = 0;
    this.#quiet -= dt;
    for (let e = 0; e < MAX_ENEMIES; e++) {
      const now = v.state[e] === ST.FREE ? 0 : 4 + (v.gen[e]! << 3) + Math.min(2, v.kind[e]!);
      if (was[e] && was[e] !== now && this.#quiet <= 0) this.#shatter(e, was[e]!, x, z); // qui ci sono ancora le ossa dell'ultimo fotogramma
      was[e] = now;
      if (!now) continue;
      this.#at[e * 3] = v.x[e]!; this.#at[e * 3 + 1] = v.y[e]!; this.#at[e * 3 + 2] = v.z[e]!;
      const dx = v.x[e]! - x, dy = v.y[e]! + 1 - y, dz = v.z[e]! - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 34 * 34) continue; // oltre la nebbia
      if (d2 > 2.6 * 2.6) { // dietro chi guarda, con un margine per attrezzi e braccia
        const ahead = dx * dir.x + dy * dir.y + dz * dir.z;
        if (ahead < -1.6 || (d2 > 4.5 * 4.5 && ahead < Math.sqrt(d2) * 0.12 - 0.6)) continue;
      }
      // In ordine dal più vicino.
      let k = seen++;
      for (; k > 0 && dist[order[k - 1]!]! > d2; k--) order[k] = order[k - 1]!;
      order[k] = e; dist[e] = d2;
    }
    this.#fill(seen, zoom);
    let any = seen > 0;
    for (let i = 0; i < DEAD; i++) {
      const o = i * 8, f = this.#fallen, before = f[o]!;
      if (before > GONE) continue;
      const age = f[o] = before + dt, b = this.#shards[f[o + 1]!]!, k = b.n++ * 4, a = b.inst.data, c = b.fall.data;
      if (before < FREEZE && age >= FREEZE) this.onBreak(f[o + 2]!, f[o + 3]!, f[o + 4]!, f[o + 1]!);
      a[k] = MAX_ENEMIES + i; a[k + 1] = f[o + 2]!; a[k + 2] = f[o + 4]!; a[k + 3] = f[o + 7]!;
      c[k] = f[o + 5]!; c[k + 1] = f[o + 6]!; c[k + 2] = age; c[k + 3] = f[o + 3]!;
      any = true;
    }
    for (const b of this.#lods) this.#show(b);
    for (const b of this.#shards) { this.#show(b); if (b.n) b.fall.send(b.n); }
    this.#bones.set(this.#sim.anim.boneMats); // anche se non si vede nessuno: chi cade alle spalle deve rompersi dove sta
    if (any) this.#tBones.needsUpdate = true;
  }

  #fill(seen: number, zoom: number): void {
    const v = this.#sim.view;
    for (let q = 0, level = 0, left = MOST[0]!; q < seen; q++) {
      const e = this.#order[q]!, d = Math.sqrt(this.#dist[e]!) * zoom;
      while (d > NEAR[level]! || left === 0) left = MOST[++level]!;
      left--;
      const b = this.#lods[Math.min(2, v.kind[e]!) * 3 + level]!, k = b.n++ * 4, a = b.inst.data;
      a[k] = e; a[k + 1] = v.hp[e]!; a[k + 2] = v.buff[e] ? 1 : 0; a[k + 3] = seed(e, v.gen[e]!);
    }
  }
  #show(b: Batch): void {
    b.mesh.visible = b.n > 0;
    b.geometry.instanceCount = b.n;
    if (b.n) b.inst.send(b.n);
  }

  /** Tutto pronto prima di giocare: uno per tipo e per livello, fuori vista. */
  warm(): void {
    for (const b of this.#lods) { b.n = 1; this.#show(b); }
    for (const b of this.#shards) { b.n = 1; this.#show(b); b.fall.send(1); }
    this.#tBones.needsUpdate = true;
  }
}
/** Numero tra 0 e 1 che resta lo stesso finché il nemico vive. */
const seed = (e: number, gen: number) => { const s = Math.sin(e * 12.9898 + (gen & 255) * 78.233) * 43758.5453; return s - Math.floor(s); };
