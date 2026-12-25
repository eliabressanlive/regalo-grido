// Forme, superfici ed effetti delle armi: si caricano una volta e li usano le mani, le rastrelliere e il pacco.
import { BufferAttribute, BufferGeometry, Color, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, NoColorSpace, RepeatWrapping, RGBAFormat, ShaderMaterial, Sphere, Texture, Vector3, Vector4 } from 'three';

const LAYERS = 8, SIZE = 512;
/** Lato in metri di una ripetizione della trama, per strato (vedi MAT in scripts/forme.ts). */
const TILE = [0.22, 0.2, 0.2, 0.34, 0.3, 0.34, 0.13, 0.085, 1, 1];

export interface Art { forms: Map<string, BufferGeometry>; hands: BufferGeometry[]; color: DataArrayTexture; relief: DataArrayTexture; effects: Texture }

async function image(url: string): Promise<ImageBitmap> {
  return createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

export async function loadArt(): Promise<Art> {
  const [bin, sheet, fx] = await Promise.all([fetch('/armi.bin').then((r) => r.arrayBuffer()), image('/superfici.webp'), image('/effetti.webp')]);
  const head = new DataView(bin).getUint32(0, true), info = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, head))) as { forme: [string, number][]; mani: [string, number][] };
  let at = 4 + head;
  const geometry = (n: number, two: boolean) => {
    const g = new BufferGeometry(); g.boundingSphere = new Sphere(new Vector3(), 1.42); // coordinate entro ±0,82 m: ciò che è alle spalle non si disegna
    const add = (name: string, a: Int16Array | Int8Array | Uint8Array, normalized: boolean) => { g.setAttribute(name, new BufferAttribute(a, 4, normalized)); at += a.byteLength; };
    add('position', new Int16Array(bin, at, n * 4), true);
    add('normal', new Int8Array(bin, at, n * 4), true);
    add('tint', new Uint8Array(bin, at, n * 4), true);
    add('kind', new Uint8Array(bin, at, n * 4), false);
    if (two) { add('position2', new Int16Array(bin, at, n * 4), true); add('normal2', new Int8Array(bin, at, n * 4), true); }
    return g;
  };
  const forms = new Map(info.forme.map(([id, n]) => [id, geometry(n, false)])), hands = info.mani.map(([, n]) => geometry(n, true));

  // Il foglio ha una riga per strato e cinque colonne: colore, normale x, normale y, ruvidità, metallo nudo.
  const c = new OffscreenCanvas(SIZE * 5, SIZE), g = c.getContext('2d', { willReadFrequently: true })!;
  const col = new Uint8Array(SIZE * SIZE * LAYERS * 4), rel = new Uint8Array(col.length);
  for (let k = 0; k < LAYERS; k++) {
    g.drawImage(sheet, 0, -k * SIZE);
    const s = g.getImageData(0, 0, SIZE * 5, SIZE).data;
    let o = k * SIZE * SIZE * 4;
    for (let y = 0; y < SIZE; y++) for (let x = 0, i = y * SIZE * 5 * 4; x < SIZE; x++, i += 4, o += 4) {
      col[o] = s[i]!; col[o + 1] = s[i + 1]!; col[o + 2] = s[i + 2]!; col[o + 3] = s[i + SIZE * 16]!;
      rel[o] = s[i + SIZE * 4]!; rel[o + 1] = s[i + SIZE * 8]!; rel[o + 2] = s[i + SIZE * 12]!; rel[o + 3] = 255;
    }
  }
  sheet.close();
  const stack = (d: Uint8Array) => {
    const t = new DataArrayTexture(d as Uint8Array<ArrayBuffer>, SIZE, SIZE, LAYERS);
    t.format = RGBAFormat; t.colorSpace = NoColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null as never; }; // una volta sulla scheda grafica, la copia non serve più
    return t;
  };
  const effects = new Texture(fx);
  effects.colorSpace = NoColorSpace; effects.flipY = false; effects.generateMipmaps = true; effects.minFilter = LinearMipmapLinearFilter; effects.needsUpdate = true;
  return { forms, hands, color: stack(col), relief: stack(rel), effects };
}

const VERT = /* glsl */ `
attribute vec4 tint, kind;
#ifdef MANO
attribute vec3 position2, normal2; uniform float uGrip;
#endif
uniform mat4 uPart[5];
varying vec3 vP, vN, vO; varying vec4 vT; varying vec3 vK; varying vec2 vUv2; varying float vPart;
const float TILE[10] = float[10](${TILE.map((v) => v.toFixed(3)).join()});
void main() {
  float axis = floor(kind.x / 16.), layer = kind.x - axis * 16.;
  vec3 p = position * .819175, n = normal; // 32767 / 40000: da intero a metri
  vO = p;
  vUv2 = (axis < .5 ? p.yz : axis < 1.5 ? p.xz : p.xy) / TILE[int(layer + .5)];
  #ifdef MANO
    p = mix(p, position2 * .819175, uGrip); n = mix(n, normal2, uGrip);
  #else
    mat4 m = uPart[int(kind.y + .5)]; p = (m * vec4(p, 1.)).xyz; n = mat3(m) * n;
  #endif
  #ifdef ISTANZE
    p = (instanceMatrix * vec4(p, 1.)).xyz; n = mat3(instanceMatrix) * n;
  #endif
  vec4 v = modelViewMatrix * vec4(p, 1.);
  vP = v.xyz; vN = normalMatrix * n; vT = vec4(tint.rgb * tint.rgb, tint.a); vK = vec3(layer, kind.z / 255., kind.w / 170.); vPart = kind.y;
  gl_Position = projectionMatrix * v;
}`;

const FRAG = /* glsl */ `
varying vec3 vP, vN, vO; varying vec4 vT; varying vec3 vK; varying vec2 vUv2; varying float vPart;
uniform sampler2DArray tColor, tRelief;
uniform mat3 uToWorld; uniform float uLit, uWarm, uCharge, uGlow, uSkin, uUpgraded, uTime; uniform vec3 uWarmDir, uTeam, uFlashC; uniform vec4 uFlash;
const vec3 NEON = vec3(.74, .9, 1.), TREE = vec3(1., .5, .26);
// La sede vista di riflesso: pavimento scuro, vetri lattiginosi con i montanti, neon a soffitto.
vec3 room(vec3 d, float r) {
  float s = .05 + r * .8;
  vec3 c = mix(vec3(.035, .042, .052), vec3(.3, .41, .48), smoothstep(-s, s, d.y + .06));
  float a = abs(fract(atan(d.x, d.z) * 2.6) - .5);
  c *= 1. - .5 * (1. - r) * smoothstep(.05 + r * .1, 0., a) * smoothstep(.7, .3, abs(d.y));
  c = mix(c, vec3(.05, .062, .078), smoothstep(.5 - s * .3, .72 + s * .3, d.y));
  vec2 q = d.xz / max(d.y, .12);
  c += NEON * smoothstep(.0, .25, d.y) * smoothstep(.1 + s * .35, .02, abs(fract(q.x * .32 + .5) - .5)) * exp(-dot(q, q) * .06) * 2.2 / (1. + r * 7.);
  return c;
}
float ggx(vec3 n, vec3 v, vec3 l, float a) {
  vec3 h = normalize(v + l); float nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(dot(n, v), .05), a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  return min(a2 / (3.14 * d * d) * .25 / mix(nl * nv, 1., a * .5) * nl, 12.);
}
void main() {
  int L = int(vK.x + .5);
  vec3 n = normalize(vN), v = normalize(-vP), base = vT.rgb;
  float rough = .45, metal = 0., bare = 0.;
  if (L < 8) {
    vec4 c = texture(tColor, vec3(vUv2, float(L))), r = texture(tRelief, vec3(vUv2, float(L)));
    vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vUv2), uy = dFdy(vUv2);
    vec3 px = cross(dy, n), py = cross(n, dx), t = px * ux.x + py * uy.x, b = px * ux.y + py * uy.y;
    float k = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-12));
    vec2 m = (r.xy * 2. - 1.) * (L == 6 ? 1.5 : L == 7 ? 1.6 : L == 3 ? 1.2 : .8);
    n = normalize(n + (t * m.x + b * m.y) * k);
    vec3 d = c.rgb * 2.; d *= d;
    if (L == 6 && uSkin > 0.5) { // mani/guanti personalizzati per skin
      if (uSkin > 1.5 && uSkin < 2.5) base = vec3(.9, .92, .96); // Michael Jackson: guanto bianco scintillante
      else if (uSkin > 2.5 && uSkin < 3.5) base = vec3(.22, .27, .17); // Master Chief: guanto corazzato oliva
      else if (uSkin > 3.5 && uSkin < 4.5) base = vec3(.94, .94, .96); // Mario: guanti bianchi
      else if (uSkin > 4.5) base = vec3(.86, .78, .76); // Jinx: pelle chiara
    }
    if (L == 7) { // manica personalizzata per skin (Sandro: maglione natalizio del reparto)
      if (uSkin < 0.5) {
        vec2 g = floor(vec2(vPart / 255. * 32., vK.y * 72.)); float w = mod(g.y, 16.);
        base = mix(uTeam * .8, vec3(.78, .76, .7), (w < 1. || w == 10. || (w > 1. && w < 10. && abs(mod(g.x, 8.) - 4.) + abs(w - 5.5) < 3.)) ? 1. : 0.);
      } else if (uSkin < 1.5) {
        base = vec3(.05, .64, .68); // Steve: tunica turchese
      } else if (uSkin < 2.5) {
        base = vec3(.74, .08, .12); // Michael Jackson: giacca Thriller rossa
      } else if (uSkin < 3.5) {
        base = vec3(.24, .32, .18); // Master Chief: corazza Mjolnir verde oliva
      } else if (uSkin < 4.5) {
        base = vec3(.84, .11, .09); // Mario: manica rossa
      } else {
        base = vec3(.14, .11, .18); // Jinx: manicotto punk scuro
      }
    }
    base *= d;
    rough = r.z;
    if (L == 0) { metal = 1.; rough = .16 + r.z * .5; }
    else if (L == 1) { rough = .34 + r.z * .4; }
    else if (L == 2) { metal = 1.; rough = .14 + r.z * .5; }
    else if (L == 3) { bare = smoothstep(.25, .7, c.a); rough = .22 + r.z * .4; }
    else if (L == 5) { rough = .28 + r.z * .35; }
    else if (L == 6) { rough = .4 + r.z * .4; }
    else if (L == 7) { rough = .95; }
    if (vK.y > 0. && (L == 1 || L == 3 || L == 0)) {
      float wear = smoothstep(.42, .72, vK.y * (.55 + texture(tRelief, vec3(vUv2 * 1.7, 3.)).z * .8));
      if (L == 0) { base = mix(base, base * 1.5, wear); rough = mix(rough, .2, wear); } else bare = max(bare, wear);
    }
    base = mix(base, vec3(.52, .54, .56) * d, bare); metal = max(metal, bare); rough = mix(rough, .3, bare);
    // Brina sui piani rivolti in alto, a chiazze.
    float ice = smoothstep(.55, 1., normalize(uToWorld * vN).y) * smoothstep(.5, .75, c.g + r.z * .25) * (L >= 6 ? .1 : .3);
    base = mix(base, vec3(.62, .72, .8), ice); metal *= 1. - ice; rough = mix(rough, .75, ice);
  } else if (L == 8) { rough = .08; }
  float upFx = uUpgraded * (L < 6 || L == 8 ? 1. : 0.);
  vec3 N = uToWorld * n, V = uToWorld * v, R = reflect(-V, N);
  float nv = max(dot(N, V), 0.), ao = vT.a * vT.a;
  vec3 upEmit = vec3(0.);
  if (upFx > .5) {
    // Skin potenziata SNOCUTRICE: lega iridescente oro/ciano/viola con vene energetiche vive e scintillii.
    float wave = sin(vO.z * 32. - uTime * 5.2 + sin(vO.y * 24. + uTime * 2.1) * 1.4);
    float band = sin((vO.x + vO.y) * 44. + vO.z * 18. + uTime * 3.6);
    float vein = smoothstep(.74, .98, abs(wave * band)) + smoothstep(.86, 1., sin(vO.z * 54. - uTime * 8.5 + vO.x * 20.)) * .75;
    float fres = pow(1. - nv, 2.0);
    float phase = fract(uTime * .24 + (1. - nv) * .85 + vO.z * 2.4);
    vec3 gold = vec3(1., .8, .2), cyan = vec3(.12, .95, 1.), violet = vec3(.78, .25, 1.);
    vec3 irid = phase < .333 ? mix(gold, cyan, phase * 3.) : phase < .666 ? mix(cyan, violet, (phase - .333) * 3.) : mix(violet, gold, (phase - .666) * 3.);
    vec3 veinCol = phase < .333 ? cyan : phase < .666 ? gold : cyan;
    base = mix(base * .35 + vec3(.06, .08, .16), irid * .82, .6 + .25 * fres);
    metal = mix(metal, .96, .85);
    rough = mix(rough, .11, .8);
    // Scintillii mobili stile metallo cristallino vivo.
    vec3 cell = floor((vO * 145.) + N * 2.5);
    float h = fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))) * 43758.5453);
    float tw = pow(max(0., sin(uTime * (6. + h * 11.) + h * 42. + dot(V, N) * 14.)), 10.);
    float spark = step(.84, h) * tw;
    float pulse = .75 + .25 * sin(uTime * 4.5 + vO.z * 14.);
    upEmit = veinCol * (vein * 1.55 * pulse) + irid * (fres * .95) + mix(vec3(1., .98, .86), irid, .3) * spark * 2.9;
  }
  float a = max(rough * rough, .02);
  vec3 f0 = mix(vec3(.045), base, metal), dif = base * (1. - metal);
  vec3 sky = mix(vec3(.05, .058, .075), vec3(.3, .37, .42), N.y * .5 + .5) * uLit;
  vec3 key = normalize(vec3(.35, .86, .3)); float kl = max(dot(N, key), 0.);
  vec3 c = dif * (sky + NEON * kl * .5 * uLit) * ao;
  // Dalla parte di chi guarda c'è sempre un filo di luce: è la torcia riflessa.
  c += dif * vec3(.8, .9, 1.) * max(n.z, 0.) * .07 * ao;
  vec2 ab = vec2(-1.04, 1.04) * (min(1. - rough, exp2(-9.28 * nv)) * (1. - rough) + .0425 - .0275 * rough) + vec2(1.04 - .572 * rough, -.04 + .022 * rough);
  vec3 spec = f0 * clamp(ab.x, 0., 1.) + clamp(ab.y, 0., 1.);
  c += room(R, rough) * spec * (uLit * .95 + .05) * mix(1., ao, .75);
  c += f0 * NEON * ggx(N, V, key, a) * uLit * .9 * ao;
  c += base * metal * (sky * .55 + NEON * kl * .22 * uLit) * ao; // un metallo graffiato non è mai del tutto nero
  float wl = max(dot(N, uWarmDir), 0.);
  c += TREE * uWarm * (dif * (wl * .8 + .15) + f0 * ggx(N, V, uWarmDir, max(a, .06)) * 1.4) * ao;
  c += upEmit * mix(.55, 1., ao);
  if (uFlash.w > 0.) {
    vec3 l = uFlash.xyz - vP; float q = dot(l, l); l *= inversesqrt(q);
    c += uFlashC * uFlash.w * (dif * max(dot(n, l) * .7 + .3, 0.) + f0 * ggx(n, v, l, max(a, .08)) * 1.2) / (1. + q * 22.) * mix(1., ao, .5);
  }
  if (vK.z > 0.) {
    float g = vK.z * uGlow * (vPart > 3.5 ? (vO.z < uCharge * .056 - .1475 ? 1. : .03) : .3 + .7 * uCharge) * (upFx > .5 ? 1.45 : 1.);
    float core = pow(nv, 1.6);
    vec3 gc = upFx > .5 ? mix(vec3(.25, .95, 1.), vec3(1., .84, .32), .5 + .5 * sin(uTime * 5. + vO.z * 16.)) : vT.rgb;
    c = c * .6 + mix(gc, vec3(1., .96, .86), core * .45 * min(g, 1.)) * g * (.35 + core * 1.25);
  }
  gl_FragColor = vec4(c / (1. + .3 * c), 1.);
  #include <colorspace_fragment>
}`;

export interface GunUniforms { uPart: { value: Matrix4[] }; uGrip: { value: number }; uToWorld: { value: Matrix3 }; uLit: { value: number }; uWarm: { value: number }; uCharge: { value: number }; uGlow: { value: number }; uSkin: { value: number }; uUpgraded: { value: number }; uTime: { value: number }; uWarmDir: { value: Vector3 }; uTeam: { value: Color }; uFlashC: { value: Color }; uFlash: { value: Vector4 } }

/** Un materiale per uso: stesso programma, valori propri. `defines`: MANO, ISTANZE. */
export function gunMaterial(art: Art, defines: Record<string, number> = {}, shared: Partial<GunUniforms> = {}): ShaderMaterial & { uniforms: GunUniforms } {
  return new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines,
    uniforms: {
      tColor: { value: art.color }, tRelief: { value: art.relief }, uPart: { value: Array.from({ length: 5 }, () => new Matrix4()) }, uGrip: { value: 0 }, uToWorld: { value: new Matrix3() },
      uLit: { value: 0.7 }, uWarm: { value: 0 }, uCharge: { value: 1 }, uGlow: { value: 1 }, uSkin: { value: 0 }, uUpgraded: { value: 0 }, uTime: { value: 0 }, uWarmDir: { value: new Vector3(0, 1, 0) }, uTeam: { value: new Color('#b32a22') }, uFlashC: { value: new Color(1, 0.8, 0.5) }, uFlash: { value: new Vector4() }, ...shared,
    },
  }) as unknown as ShaderMaterial & { uniforms: GunUniforms };
}
