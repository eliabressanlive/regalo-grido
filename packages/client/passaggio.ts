// L'inizio di un'ondata a tutto schermo: brina che cresce dai bordi, sangue che cola, poi tutto si scioglie.
// Il disegno si prepara una volta sola in una tela, all'inizio dell'effetto: dopo, ogni immagine costa una lettura per punto.
import { Camera, Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type WebGLRenderer } from 'three';

export const PASSAGE_SECS = 3.3;
const FULL_V = /* glsl */ `varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy * 2., 0., 1.); }`;

/** r: disegno della brina; g: quando arriva in quel punto; b: schizzi di sangue; a: ondulazione delle colate. */
const BAKE_F = /* glsl */ `
varying vec2 vU; uniform float uSeed, uAspect;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h2(vec2 p) { return vec2(h1(p), h1(p + 41.7)); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
// Felci di brina: ogni cella ha il suo verso, con una nervatura e le barbe a spina di pesce.
vec2 fern(vec2 p) {
  vec2 i = floor(p), f = p - i, cell = i, d = vec2(9.); float best = 9., next = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), v = g + h2(i + g) - f; float l = dot(v, v);
    if (l < best) { next = best; best = l; cell = i + g; d = v; } else next = min(next, l);
  }
  float a = 6.283 * h1(cell + 3.1), c = cos(a), s = sin(a); vec2 q = mat2(c, s, -s, c) * d; float y = abs(q.y);
  float barb = smoothstep(.5, 1., .5 + .5 * sin((q.x + y * 1.35) * 44.)) * exp(-y * 2.6), seam = smoothstep(.1, 0., sqrt(next) - sqrt(best));
  return vec2(max(max(exp(-y * 34.), barb * .72), seam * .55), h1(cell + 8.3));
}
void main() {
  vec2 p = vU * vec2(uAspect, 1.), s = vec2(uSeed * 7.31, uSeed * 3.17), warp = vec2(noise(p * 5. + s), noise(p * 5. + s + 17.)) - .5;
  float e = min(min(p.x, uAspect - p.x), min(p.y, 1. - p.y));
  vec2 big = fern(p * 4.2 + warp * .5 + s), fine = fern(p * 10.5 + warp * .9 + s * 1.7);
  float ice = big.x * .62 + fine.x * .5 + (noise(p * 70.) - .5) * .28;
  float when = e * 1.9 + (noise(p * 3. + s) - .5) * .42 + (big.y - .5) * .2 + (fine.y - .5) * .08 - big.x * .07 + .06;
  float blood = 0.;
  for (int k = 0; k < 8; k++) {
    // Schizzi lungo i bordi: il centro resta libero per giocare.
    float n = float(k); vec2 r = h2(vec2(n, uSeed)), c = k < 4 ? vec2(mod(n, 2.) < .5 ? r.x * .16 : 1. - r.x * .16, r.y) : vec2(r.x, mod(n, 2.) < .5 ? .97 - r.y * .1 : r.y * .1);
    vec2 d = p - c * vec2(uAspect, 1.); float l = length(d), a = atan(d.y, d.x), size = .035 + .1 * h1(vec2(n, uSeed + 5.)) * h1(vec2(n, uSeed + 11.)) + .02 * step(6., n);
    float ray = noise(vec2(a * 7. + n * 9., n)); ray *= ray * ray; float edge = size * (.6 + .5 * noise(vec2(a * 1.6 + n, n * 3.)) + .22 * noise(vec2(a * 5. + n, n * 5.)) + 1.1 * ray * ray);
    blood = max(blood, smoothstep(edge, edge * .45, l));
    vec2 g = p * 26. + s, gi = floor(g), gc = h2(gi) * .5 + .25; float drop = h1(gi + n * 3.) > .6 ? .06 + .2 * h1(gi + 2.) * smoothstep(size * 3.4, size, l) : 0.;
    blood = max(blood, smoothstep(drop, drop * .4, length(g - gi - gc)) * step(l, size * 3.2) * step(.07, drop));
  }
  gl_FragColor = vec4(clamp(vec4(ice, when, blood, noise(p * vec2(34., 5.) + s)), 0., 1.));
}`;

const SHOW_F = /* glsl */ `
varying vec2 vU; uniform sampler2D tMap; uniform float uT, uAspect, uSeed, uCalm;
float h(float n) { return fract(sin(n * 91.345 + uSeed * 1.7) * 47453.5453); }
/** Una fila di colate: corrono, rallentano, e la goccia in punta è più larga. */
float drip(vec2 u, float n, float id, float t, float wob) {
  float c = floor(u.x * n), a = h(c + id), b = h(c * 1.7 + id + 9.), side = abs((c + .5) / (n * uAspect) - .5) * 2.;
  float len = (.07 + .8 * a * a) * mix(.38, 1., smoothstep(.1, .75, side)), y = len * (1. - exp(-t * (.6 + 1.7 * b)));
  float x = fract(u.x * n) - .5 - (b - .5) * .3 + (wob - .5) * .1, tip = u.y - y;
  float w = (mix(.2, .085, smoothstep(0., y + .001, u.y)) + .1 * exp(-tip * tip * 1400.)) * (.55 + .45 * a);
  return smoothstep(w, w * .3, abs(x)) * smoothstep(.012, -.012, tip);
}
void main() {
  vec4 m = texture2D(tMap, vU); vec2 u = vec2(vU.x * uAspect, 1. - vU.y);
  float t = uT, melt = smoothstep(2.35, 3.25, t), grow = .74 * (1. - exp(-t * 3.4)) - melt * .95;
  float ice = smoothstep(-.015, .05, grow - m.g), front = smoothstep(.07, 0., abs(grow - m.g - .02)) * (1. - melt);
  float run = max(t - .05, 0.), th = m.b * smoothstep(.02, .07, t);
  th = max(th, drip(u, 7., 1., run, m.a)); th = max(th, drip(u + .31, 13., 40., run, m.a)); th = max(th, drip(u + .17, 25., 90., run * .8, m.a) * .8);
  th = max(th, smoothstep(.055 * m.a + .03, .0, u.y) * min(1., run * 5.));
  // Il rilievo si ricava dal disegno: basta a dare luci bagnate e cristalli che brillano.
  vec3 l = normalize(vec3(-.35, .6, .7)), nb = normalize(vec3(-dFdx(th), -dFdy(th), .16)), ni = normalize(vec3(-dFdx(m.r), -dFdy(m.r), .22));
  float shineB = pow(max(dot(nb, l), 0.), 18.), shineI = pow(max(dot(ni, l), 0.), 10.);
  float iA = ice * (.1 + .62 * m.r) + front * .3 * ice, bA = smoothstep(.12, .5, th) * .84 * (1. - melt);
  vec3 iC = mix(vec3(.5, .7, .9), vec3(.94, .985, 1.), m.r) * (.78 + .4 * shineI) + front * .2;
  vec3 bC = mix(vec3(.17, .0, .008), vec3(.47, .008, .018), smoothstep(.2, 1., th)) + vec3(1., .62, .6) * shineB * .34;
  bC = mix(bC, iC * vec3(.86, .3, .33), ice * m.r * .42); // il sangue gela sotto la brina
  float power = uCalm > .5 ? .6 * smoothstep(0., .5, t) : 1.; iA *= power; bA *= power;
  vec3 c = bC * bA + iC * iA * (1. - bA); float a = bA + iA * (1. - bA);
  // Il colpo: un solo lampo rosso, più forte ai bordi.
  float hit = uCalm > .5 ? 0. : exp(-t * 7.) * (.22 + .5 * smoothstep(.2, .75, length(vU - .5)));
  gl_FragColor = vec4(mix(c, vec3(.5, 0., .015), hit), mix(a, 1., hit * .8));
}`;

export class Passage {
  readonly #cam = new Camera();
  readonly #bake; readonly #show;
  readonly #map = new WebGLRenderTarget(1536, 864, { depthBuffer: false });
  readonly #size = new Vector2();
  /** Secondi dall'inizio; negativo: spento. */
  #t = -1;
  #dirty = false;

  constructor(calm: boolean) {
    const full = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, blend: boolean) => {
      const mat = new ShaderMaterial({ vertexShader: FULL_V, fragmentShader, uniforms, depthTest: false, depthWrite: false, transparent: blend, premultipliedAlpha: true }), mesh = new Mesh(new PlaneGeometry(1, 1), mat), scene = new Scene();
      mesh.frustumCulled = false; scene.add(mesh);
      return { scene, mat };
    };
    this.#bake = full(BAKE_F, { uSeed: { value: 1 }, uAspect: { value: 16 / 9 } }, false);
    this.#show = full(SHOW_F, { tMap: { value: this.#map.texture }, uT: { value: 0 }, uAspect: { value: 16 / 9 }, uSeed: { value: 1 }, uCalm: { value: calm ? 1 : 0 } }, true);
  }

  /** `seed`: il numero dell'ondata, così ognuna è diversa ma uguale per tutta la squadra. */
  start(seed: number): void { this.#t = 0; this.#dirty = true; this.#bake.mat.uniforms.uSeed!.value = this.#show.mat.uniforms.uSeed!.value = 1 + (seed % 97); }
  stop(): void { this.#t = -1; }

  draw(renderer: WebGLRenderer, dt: number): void {
    if (this.#t < 0) return;
    if (this.#dirty) {
      this.#dirty = false;
      renderer.getSize(this.#size);
      this.#bake.mat.uniforms.uAspect!.value = this.#show.mat.uniforms.uAspect!.value = this.#size.x / Math.max(1, this.#size.y);
      renderer.setRenderTarget(this.#map); renderer.render(this.#bake.scene, this.#cam); renderer.setRenderTarget(null);
    } else this.#t += dt;
    if (this.#t >= PASSAGE_SECS) { this.#t = -1; return; }
    this.#show.mat.uniforms.uT!.value = this.#t;
    renderer.render(this.#show.scene, this.#cam);
  }
}
