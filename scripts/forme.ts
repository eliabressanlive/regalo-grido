// Le otto armi di REGALO-GRIDO, disegnate qui: profili, smussi, parti mobili e ombre di contatto.
// Si calcola tutto quando si costruisce il gioco. Canna lungo -Z, linea di mira a y = 0, metri.
import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, BoxGeometry, CatmullRomCurve3, Color, ExtrudeGeometry, LatheGeometry, Matrix4, Shape, SphereGeometry, TubeGeometry, Vector2, Vector3 } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface ExtraGun { pos: Float32Array; nor: Float32Array; mat: Uint8Array }
function loadExtraGuns(): Map<string, ExtraGun> {
  const buf = readFileSync('assets/armi-extra.bin');
  const hlen = buf.readUInt32LE(0);
  const info = JSON.parse(buf.subarray(4, 4 + hlen).toString('utf8')) as { modelli: { nome: string; v: number }[] };
  let at = 4 + hlen;
  const skip = (bytes: number) => { const from = at; at += bytes + ((4 - (bytes % 4)) % 4); return from; };
  const map = new Map<string, ExtraGun>();
  for (const m of info.modelli) {
    const pAt = skip(m.v * 12), pos = new Float32Array(buf.buffer.slice(buf.byteOffset + pAt, buf.byteOffset + pAt + m.v * 12));
    const nAt = skip(m.v * 12), nor = new Float32Array(buf.buffer.slice(buf.byteOffset + nAt, buf.byteOffset + nAt + m.v * 12));
    const mAt = skip(m.v), mat = new Uint8Array(buf.buffer.slice(buf.byteOffset + mAt, buf.byteOffset + mAt + m.v));
    map.set(m.nome, { pos, nor, mat });
  }
  return map;
}
const EXTRA = loadExtraGuns();
/** Estrae i triangoli di un gruppo di materiali dal modello CC0 Quaternius, posizionati rispetto all'impugnatura. */
function extraPart(name: string, mats: number[], x: number, y: number, z: number, scale = 1, rot?: Turn): BufferGeometry {
  const m = EXTRA.get(name)!;
  const pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < m.mat.length; i += 3) {
    if (!mats.includes(m.mat[i]!)) continue;
    for (let k = 0; k < 3; k++) {
      const vi = (i + k) * 3;
      pos.push(m.pos[vi]! * scale, m.pos[vi + 1]! * scale, m.pos[vi + 2]! * scale);
      nor.push(m.nor[vi]!, m.nor[vi + 1]!, m.nor[vi + 2]!);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  if (rot?.rx) g.rotateX(rot.rx);
  if (rot?.ry) g.rotateY(rot.ry);
  if (rot?.rz) g.rotateZ(rot.rz);
  return g.translate(x, y, z);
}

/** Strati di `superfici.webp`, più due materiali senza trama. */
export const MAT = { acciaio: 0, nero: 1, rame: 2, vernice: 3, ruggine: 4, noce: 5, cuoio: 6, maglia: 7, vetro: 8, liscio: 9 } as const;
type Mat = keyof typeof MAT;
type P2 = [number, number];
type P3 = [number, number, number];
interface Turn { rx?: number; ry?: number; rz?: number }
/** `p`: parte mobile (0 ferma), `w`: quanto si consumano gli spigoli, `g`: quanto brilla. */
interface Look { p?: number; w?: number; g?: number }

const place = (g: BufferGeometry, x: number, y: number, z: number, o: Turn = {}) => g.rotateX(o.rx ?? 0).rotateY(o.ry ?? 0).rotateZ(o.rz ?? 0).translate(x, y, z);

/** Scatola con gli spigoli smussati, suddivisa perché le ombre abbiano dove cadere. */
function box(w: number, h: number, d: number, x: number, y: number, z: number, o: Turn & { r?: number } = {}): BufferGeometry {
  const r = Math.min(o.r ?? 0.0035, w * 0.45, h * 0.45, d * 0.45), half = [w / 2, h / 2, d / 2];
  const cuts = half.map((H) => { const n = Math.max(1, Math.round((H * 2) / 0.03)), a = H - r; return [-H, ...Array.from({ length: n + 1 }, (_, i) => -a + (2 * a * i) / n), H]; });
  const g = new BoxGeometry(1, 1, 1, cuts[0]!.length - 1, cuts[1]!.length - 1, cuts[2]!.length - 1), p = g.getAttribute('position'), n = g.getAttribute('normal');
  const v = new Vector3(), q = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (let k = 0; k < 3; k++) v.setComponent(k, cuts[k]![Math.round((v.getComponent(k) + 0.5) * (cuts[k]!.length - 1))]!);
    for (let k = 0; k < 3; k++) q.setComponent(k, Math.max(r - half[k]!, Math.min(half[k]! - r, v.getComponent(k))));
    v.sub(q).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    q.addScaledVector(v, r);
    p.setXYZ(i, q.x, q.y, q.z);
  }
  return place(g, x, y, z, o);
}
/** Solido tornito attorno all'asse Z: coppie [z, raggio], spigoli vivi dove il profilo gira. */
function turn(profile: P2[], x: number, y: number, o: { n?: number } = {}): BufferGeometry {
  const pts: P2[] = [];
  profile.forEach((a, i) => { const b = profile[i + 1]; pts.push(a); if (b) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.floor(L / 0.05); for (let j = 1; j <= k; j++) pts.push([a[0] + ((b[0] - a[0]) * j) / (k + 1), a[1] + ((b[1] - a[1]) * j) / (k + 1)]); } });
  const g = new LatheGeometry(pts.map(([z, r]) => new Vector2(Math.max(r, 1e-5), z)), o.n ?? 22).rotateX(Math.PI / 2);
  return toCreasedNormals(g, 0.7).translate(x, y, 0);
}
const rod = (r: number, z1: number, z2: number, x: number, y: number, n = 18, c = 0.0015) => turn([[z1, 0], [z1, r - c], [z1 + c, r], [z2 - c, r], [z2, r - c], [z2, 0]], x, y, { n });
/** Profilo laterale [z, y] estruso in larghezza, con bordo smussato. */
function side(pts: P2[], w: number, o: { x?: number; b?: number; soft?: boolean } = {}): BufferGeometry {
  const s = new Shape(), v = pts.map(([z, y]) => new Vector2(-z, y)), b = o.b ?? 0.004;
  if (o.soft) { const c = new CatmullRomCurve3(v.map((k) => new Vector3(k.x, k.y, 0)), true, 'centripetal').getPoints(v.length * 5); s.setFromPoints(c.slice(0, -1).map((k) => new Vector2(k.x, k.y))); } else s.setFromPoints(v);
  const g = new ExtrudeGeometry(s, { depth: Math.max(0.001, w - b * 2), bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 3, steps: Math.max(1, Math.round(w / 0.02)) });
  return toCreasedNormals(g.translate(0, 0, -(w - b * 2) / 2).rotateY(Math.PI / 2), 0.65).translate(o.x ?? 0, 0, 0);
}
const wire = (pts: P3[], r: number, n = 8) => new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), pts.length * 6, r, n, false);
const ball = (r: number, x: number, y: number, z: number, sy = 1) => new SphereGeometry(r, 14, 10).scale(1, sy, 1).translate(x, y, z);

class Forge {
  readonly pieces: { g: BufferGeometry; mat: Mat; color: Color; look: Look; inv: Matrix4; half: Vector3 }[] = [];
  add(mat: Mat, color: string, look: Look, ...list: BufferGeometry[]): this {
    for (const raw of list) {
      const g = raw.index ? raw.toNonIndexed() : raw;
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new Vector3()), half = g.boundingBox!.getSize(new Vector3()).multiplyScalar(0.46);
      this.pieces.push({ g, mat, color: new Color(color), look, inv: new Matrix4().makeTranslation(-c.x, -c.y, -c.z), half });
    }
    return this;
  }
}

const IVORY = '#d9d2c0', DARK = '#2b3036', STEEL = '#a9b0b6', BRASS = '#c79a45', COPPER = '#c07a4a', WALNUT = '#6d4526';
/** Ponticello e grilletto (parte 3), uguali per tutte tranne che nella posizione. */
const trigger = (f: Forge, y: number, z: number, color = STEEL) => f
  .add('acciaio', color, {}, wire([[0, y, z - 0.036], [0, y - 0.024, z - 0.036], [0, y - 0.034, z - 0.018], [0, y - 0.032, z + 0.004], [0, y - 0.016, z + 0.016]], 0.0028))
  .add('rame', COPPER, { p: 3 }, wire([[0, y + 0.002, z - 0.006], [0, y - 0.012, z - 0.004], [0, y - 0.023, z - 0.01]], 0.0026));

const DESIGN: Record<string, (f: Forge) => void> = {
  // Pistola nata da un portafusibili: la cartuccia di vetro ambrato è il corpo dell'arma.
  fusibile(f) {
    f.add('nero', IVORY, {}, side([[-0.182, -0.054], [-0.186, -0.066], [-0.176, -0.08], [-0.06, -0.084], [-0.02, -0.088], [-0.006, -0.1], [0.05, -0.1], [0.058, -0.084], [0.05, -0.054]], 0.03, { b: 0.005 }))
      .add('noce', WALNUT, { w: 0 }, side([[-0.01, -0.092], [0.04, -0.09], [0.052, -0.12], [0.076, -0.186], [0.068, -0.198], [0.026, -0.2], [0.016, -0.19], [0.006, -0.14]], 0.034, { soft: true, b: 0.008 }))
      .add('acciaio', BRASS, {}, ball(0.0045, 0.0165, -0.12, 0.028), ball(0.0045, -0.0165, -0.12, 0.028), ball(0.0045, 0.0165, -0.172, 0.046), ball(0.0045, -0.0165, -0.172, 0.046))
      .add('vetro', '#ffa63a', { g: 0.75 }, turn([[-0.138, 0], [-0.138, 0.0175], [-0.134, 0.019], [-0.03, 0.019], [-0.026, 0.0175], [-0.026, 0]], 0, -0.031))
      .add('rame', COPPER, {}, turn([[-0.17, 0.012], [-0.168, 0.0215], [-0.152, 0.0225], [-0.15, 0.0205], [-0.146, 0.0205], [-0.144, 0.0225], [-0.132, 0.0225], [-0.13, 0.019]], 0, -0.031), box(0.034, 0.014, 0.012, 0, -0.05, -0.112), box(0.034, 0.014, 0.012, 0, -0.05, -0.052))
      .add('acciaio', STEEL, {}, turn([[-0.206, 0.0075], [-0.212, 0.0085], [-0.212, 0.0115], [-0.208, 0.013], [-0.196, 0.013], [-0.194, 0.0105], [-0.166, 0.0105]], 0, -0.031))
      .add('liscio', '#050505', { w: 0 }, rod(0.0076, -0.2075, -0.19, 0, -0.031, 14, 0.0002))
      // Il carrello: il tappo posteriore con le due guide.
      .add('rame', COPPER, { p: 1 }, turn([[-0.032, 0.019], [-0.03, 0.0225], [-0.02, 0.0225], [-0.018, 0.0205], [-0.013, 0.0205], [-0.011, 0.0225], [0.02, 0.0225], [0.026, 0.019], [0.03, 0.012], [0.03, 0]], 0, -0.031))
      .add('acciaio', STEEL, { p: 1 }, box(0.004, 0.009, 0.15, 0.0225, -0.036, -0.055), box(0.004, 0.009, 0.15, -0.0225, -0.036, -0.055), ...[0, 1, 2, 3].map((k) => box(0.047, 0.018, 0.0022, 0, -0.03, 0.001 + k * 0.0055)))
      .add('nero', DARK, { p: 1 }, box(0.0075, 0.012, 0.007, -0.0095, -0.005, 0.012, { r: 0.001 }), box(0.0075, 0.012, 0.007, 0.0095, -0.005, 0.012, { r: 0.001 }), box(0.027, 0.004, 0.009, 0, -0.0098, 0.012, { r: 0.001 }))
      .add('nero', DARK, {}, box(0.0036, 0.012, 0.01, 0, -0.006, -0.158, { r: 0.0008 }))
      .add('vetro', '#ffd27a', { g: 1 }, ball(0.0017, 0, -0.0016, -0.1528))
      .add('nero', DARK, { p: 2 }, box(0.027, 0.011, 0.05, 0, -0.204, 0.05, { rx: 0.08 }))
      .add('rame', COPPER, { p: 2 }, box(0.019, 0.11, 0.03, 0, -0.148, 0.036, { rx: -0.27 }));
    trigger(f, -0.084, -0.03);
  },
  // Doppietta con la mandibola di un soldatino di legno: si apre in due per ricaricare.
  schiaccianoci(f) {
    const pipe = (x: number) => turn([[-0.52, 0.0125], [-0.524, 0.0145], [-0.524, 0.017], [-0.518, 0.0185], [-0.505, 0.0185], [-0.502, 0.0165], [-0.2, 0.0175], [-0.11, 0.021], [-0.1, 0.021], [-0.1, 0]], x, -0.034);
    f.add('acciaio', '#7f878f', { p: 2 }, pipe(-0.0195), pipe(0.0195), box(0.008, 0.007, 0.4, 0, -0.018, -0.31, { r: 0.0015 }))
      .add('liscio', '#040404', { p: 2, w: 0 }, rod(0.0126, -0.5205, -0.5, -0.0195, -0.034, 14, 0.0002), rod(0.0126, -0.5205, -0.5, 0.0195, -0.034, 14, 0.0002))
      .add('acciaio', BRASS, { p: 2 }, box(0.084, 0.044, 0.012, 0, -0.034, -0.47), box(0.09, 0.05, 0.012, 0, -0.036, -0.14), ball(0.0035, 0, -0.0095, -0.51))
      // Mandibola: mento rosso, denti bianchi, baffi neri.
      .add('vernice', '#a3261f', { p: 2 }, side([[-0.33, -0.058], [-0.336, -0.07], [-0.32, -0.088], [-0.24, -0.1], [-0.17, -0.1], [-0.13, -0.092], [-0.128, -0.056]], 0.062, { b: 0.009 }))
      .add('liscio', '#e9e4d8', { p: 2, w: 0 }, ...[-1, 1].flatMap((s) => [0, 1, 2, 3, 4, 5].map((k) => box(0.004, 0.013, 0.0135, s * 0.0315, -0.063, -0.305 + k * 0.0155, { r: 0.002 }))))
      .add('liscio', '#17120f', { p: 2, w: 0 }, wire([[0.034, -0.052, -0.32], [0.037, -0.046, -0.28], [0.036, -0.052, -0.24], [0.037, -0.046, -0.2], [0.033, -0.054, -0.16]], 0.005), wire([[-0.034, -0.052, -0.32], [-0.037, -0.046, -0.28], [-0.036, -0.052, -0.24], [-0.037, -0.046, -0.2], [-0.033, -0.054, -0.16]], 0.005))
      // Giubba blu: la bascula, con alamari e bottoni d'ottone.
      .add('vernice', '#27344f', {}, side([[-0.112, -0.012], [-0.112, -0.074], [-0.09, -0.092], [0.0, -0.094], [0.05, -0.086], [0.07, -0.05], [0.05, -0.02], [0.0, -0.01]], 0.062, { b: 0.01 }))
      .add('acciaio', BRASS, {}, ...[-1, 1].flatMap((s) => [-0.085, -0.05, -0.015].flatMap((z) => [box(0.003, 0.004, 0.026, s * 0.0318, -0.04, z, { r: 0.0012 }), ball(0.0052, s * 0.032, -0.04, z - 0.014), ball(0.0052, s * 0.032, -0.04, z + 0.014)])), turn([[-0.108, 0.006], [-0.108, 0.01], [-0.092, 0.01], [-0.092, 0.006]], 0, -0.082))
      // La leva sulla schiena del soldatino: è quella che apre.
      .add('vernice', '#a3261f', { p: 1 }, side([[-0.01, -0.008], [0.0, 0.0], [0.05, -0.006], [0.085, -0.022], [0.082, -0.03], [0.05, -0.02], [0.0, -0.014]], 0.018, { b: 0.004, soft: true }))
      .add('noce', WALNUT, { w: 0 }, side([[0.045, -0.034], [0.07, -0.044], [0.11, -0.072], [0.17, -0.088], [0.33, -0.096], [0.345, -0.106], [0.352, -0.2], [0.34, -0.212], [0.24, -0.176], [0.16, -0.146], [0.1, -0.138], [0.07, -0.12], [0.045, -0.088]], 0.046, { soft: true, b: 0.014 }))
      .add('cuoio', '#3a2a22', { w: 0 }, box(0.044, 0.112, 0.014, 0, -0.154, 0.352, { r: 0.006 }));
    trigger(f, -0.092, 0.03, BRASS);
  },
  // Carabina di chi doveva addobbare: calcio a sagoma d'abete, puntale di rame, tacche come rami.
  abete(f) {
    f.add('acciaio', '#6e767d', {}, turn([[-0.69, 0.0055], [-0.694, 0.0068], [-0.694, 0.0095], [-0.69, 0.011], [-0.5, 0.011], [-0.2, 0.0135], [-0.13, 0.017], [-0.1, 0.017], [-0.1, 0]], 0, -0.03))
      .add('liscio', '#040404', { w: 0 }, rod(0.0056, -0.6905, -0.67, 0, -0.03, 12, 0.0002))
      .add('rame', COPPER, {}, turn([[-0.68, 0.011], [-0.676, 0.016], [-0.655, 0.017], [-0.65, 0.014], [-0.644, 0.014], [-0.64, 0.017], [-0.625, 0.016], [-0.62, 0.011]], 0, -0.03), box(0.05, 0.02, 0.012, 0, -0.045, -0.43))
      // Asta: tre palchi di rami, sempre più larghi verso chi spara.
      .add('noce', '#35583f', { w: 0 }, side([[-0.45, -0.034], [-0.455, -0.05], [-0.36, -0.076], [-0.352, -0.062], [-0.26, -0.088], [-0.252, -0.072], [-0.15, -0.096], [-0.12, -0.086], [-0.1, -0.084], [-0.1, -0.034]], 0.046, { b: 0.011 }))
      .add('noce', '#3f6b4c', { w: 0 }, ...[-1, 1].flatMap((s) => [[-0.4, 0.05], [-0.3, 0.056], [-0.195, 0.062]].map(([z, w]) => box(0.006, 0.026, 0.075, s * (w! / 2 - 0.004), -0.056, z!, { r: 0.0028, rx: -0.28 }))))
      .add('acciaio', '#5d656c', {}, side([[-0.13, -0.012], [-0.13, -0.052], [-0.1, -0.062], [0.06, -0.062], [0.085, -0.045], [0.08, -0.02], [0.03, -0.012]], 0.04, { b: 0.007 }))
      .add('nero', DARK, {}, box(0.006, 0.012, 0.05, 0.0195, -0.026, -0.055, { r: 0.0015 }))
      .add('noce', WALNUT, { w: 0 }, side([[-0.1, -0.06], [0.07, -0.056], [0.1, -0.058], [0.13, -0.064], [0.17, -0.05], [0.34, -0.05], [0.352, -0.062], [0.356, -0.158], [0.346, -0.17], [0.25, -0.142], [0.17, -0.122], [0.13, -0.13], [0.104, -0.16], [0.076, -0.166], [0.066, -0.15], [0.062, -0.1], [0.03, -0.088], [-0.1, -0.088]], 0.04, { b: 0.011 }))
      .add('cuoio', '#33251e', { w: 0 }, box(0.038, 0.11, 0.013, 0, -0.109, 0.356, { r: 0.005 }))
      // Otturatore: pomello a pallina d'albero.
      .add('acciaio', STEEL, { p: 1 }, box(0.012, 0.014, 0.075, 0.018, -0.026, -0.05), wire([[0.02, -0.026, -0.025], [0.034, -0.028, -0.024], [0.046, -0.036, -0.022]], 0.0036))
      .add('vernice', '#b32a22', { p: 1, w: 0.4 }, ball(0.0098, 0.051, -0.041, -0.0215))
      .add('rame', BRASS, { p: 2 }, box(0.012, 0.06, 0.062, 0, -0.03, -0.055, { r: 0.002 }), ...[0, 1, 2, 3].map((k) => box(0.0145, 0.006, 0.058, 0, -0.008 - k * 0.0115, -0.055, { r: 0.0028 })))
      // Mirino: un raggio di stella. Tacca aperta dietro.
      .add('acciaio', '#e2b04a', {}, box(0.003, 0.026, 0.005, 0, -0.012, -0.665, { r: 0.0008 }), box(0.018, 0.003, 0.004, 0, -0.018, -0.665, { r: 0.0008 }), box(0.012, 0.003, 0.004, 0, -0.018, -0.665, { r: 0.0008, rz: 1 }), box(0.012, 0.003, 0.004, 0, -0.018, -0.665, { r: 0.0008, rz: -1 }))
      .add('nero', DARK, {}, box(0.009, 0.012, 0.006, -0.0085, -0.008, -0.118, { r: 0.001 }), box(0.009, 0.012, 0.006, 0.0085, -0.008, -0.118, { r: 0.001 }), box(0.026, 0.005, 0.01, 0, -0.013, -0.118, { r: 0.001 }));
    trigger(f, -0.086, 0.024);
  },
  // Mitraglietta con il tamburo fatto di sonagli: ogni colpo tintinna.
  sonaglio(f) {
    f.add('vernice', '#8f231b', {}, side([[-0.235, -0.018], [-0.235, -0.066], [-0.22, -0.074], [0.05, -0.074], [0.072, -0.06], [0.072, -0.026], [0.05, -0.016]], 0.046, { b: 0.008 }))
      .add('acciaio', '#6e767d', {}, turn([[-0.405, 0.006], [-0.41, 0.0075], [-0.41, 0.0125], [-0.4, 0.0135], [-0.235, 0.0135]], 0, -0.042))
      .add('liscio', '#040404', { w: 0 }, rod(0.0064, -0.4065, -0.39, 0, -0.042, 12, 0.0002))
      // Manicotto forato: anelli e listelli.
      .add('nero', DARK, {}, ...[-0.385, -0.352, -0.319, -0.286, -0.253].map((z) => turn([[z - 0.005, 0.0145], [z - 0.005, 0.0215], [z + 0.005, 0.0215], [z + 0.005, 0.0145]], 0, -0.042)), ...[0, 1, 2, 3, 4, 5].map((k) => box(0.006, 0.0035, 0.15, Math.cos((k * Math.PI) / 3) * 0.0195, -0.042 + Math.sin((k * Math.PI) / 3) * 0.0195, -0.318, { rz: (k * Math.PI) / 3 + Math.PI / 2, r: 0.001 })))
      .add('acciaio', BRASS, { p: 2 }, turn([[-0.182, 0], [-0.182, 0.046], [-0.176, 0.05], [-0.158, 0.05], [-0.156, 0.045], [-0.124, 0.045], [-0.122, 0.05], [-0.104, 0.05], [-0.098, 0.046], [-0.098, 0]], 0, -0.124, { n: 28 }), box(0.022, 0.03, 0.05, 0, -0.078, -0.14))
      .add('rame', '#e0b04e', { p: 2 }, ...Array.from({ length: 10 }, (_, k) => ball(0.0135, Math.cos((k * Math.PI) / 5) * 0.049, -0.124 + Math.sin((k * Math.PI) / 5) * 0.049, -0.14)))
      .add('liscio', '#120d08', { p: 2, w: 0 }, ...Array.from({ length: 10 }, (_, k) => box(0.0035, 0.004, 0.0245, Math.cos((k * Math.PI) / 5) * 0.061, -0.124 + Math.sin((k * Math.PI) / 5) * 0.061, -0.14, { rz: (k * Math.PI) / 5, r: 0.001 })))
      .add('noce', WALNUT, { w: 0 }, side([[0.008, -0.07], [0.054, -0.07], [0.062, -0.1], [0.08, -0.16], [0.07, -0.172], [0.034, -0.174], [0.024, -0.164], [0.014, -0.11]], 0.034, { soft: true, b: 0.009 }))
      .add('nero', DARK, {}, wire([[0.016, -0.04, 0.07], [0.016, -0.042, 0.2], [0.016, -0.05, 0.27]], 0.005), wire([[-0.016, -0.04, 0.07], [-0.016, -0.042, 0.2], [-0.016, -0.05, 0.27]], 0.005), box(0.044, 0.1, 0.012, 0, -0.082, 0.275, { r: 0.005 }), box(0.04, 0.01, 0.1, 0, -0.014, -0.08, { r: 0.002 }))
      .add('acciaio', STEEL, { p: 1 }, box(0.008, 0.013, 0.075, 0.0215, -0.036, -0.06), rod(0.0055, -0.03, -0.02, 0.034, -0.036, 12), box(0.02, 0.007, 0.008, 0.029, -0.036, -0.026))
      .add('nero', DARK, {}, box(0.0036, 0.022, 0.007, 0, -0.012, -0.385, { r: 0.0008 }), box(0.008, 0.014, 0.006, -0.0088, -0.007, 0.035, { r: 0.001 }), box(0.008, 0.014, 0.006, 0.0088, -0.007, 0.035, { r: 0.001 }), box(0.026, 0.005, 0.012, 0, -0.0135, 0.035, { r: 0.001 }))
      .add('vetro', '#fff0c0', { g: 1 }, ball(0.0018, 0, -0.002, -0.381));
    trigger(f, -0.074, -0.018);
  },
  // Tre canne isolate come i cavi di una linea trifase: marrone, nera e grigia.
  trifase(f) {
    const cable = (x: number, y: number, c: string) => { f.add('cuoio', c, { w: 0 }, turn([[-0.52, 0], [-0.52, 0.0118], [-0.517, 0.0132], [-0.19, 0.0132], [-0.18, 0.0132]], x, y)).add('rame', COPPER, {}, turn([[-0.55, 0.0055], [-0.553, 0.007], [-0.553, 0.0092], [-0.55, 0.0102], [-0.515, 0.0102]], x, y)).add('liscio', '#040404', { w: 0 }, rod(0.0056, -0.5495, -0.53, x, y, 10, 0.0002)); };
    cable(-0.0165, -0.054, '#7a4a2a'); cable(0.0165, -0.054, '#1c2024'); cable(0, -0.0265, '#8b949b');
    f.add('vernice', '#d3b22c', {}, ...[-0.495, -0.36, -0.225].map((z) => side([[z - 0.008, -0.012], [z - 0.008, -0.072], [z + 0.008, -0.072], [z + 0.008, -0.012]], 0.064, { b: 0.0035 })))
      .add('nero', IVORY, {}, side([[-0.2, -0.014], [-0.206, -0.074], [-0.19, -0.088], [-0.02, -0.09], [0.05, -0.084], [0.072, -0.06], [0.072, -0.03], [0.05, -0.014]], 0.056, { b: 0.008 }))
      .add('nero', DARK, {}, box(0.03, 0.007, 0.22, 0, -0.0125, -0.075, { r: 0.0015 }), ...Array.from({ length: 9 }, (_, k) => box(0.034, 0.005, 0.011, 0, -0.0105, -0.17 + k * 0.022, { r: 0.0012 })))
      // Contatore sul fianco: brilla finché c'è carica nel caricatore.
      .add('liscio', '#0b1418', { w: 0 }, box(0.004, 0.03, 0.062, -0.0285, -0.046, -0.12, { r: 0.0015 }))
      .add('vetro', '#5fe3ff', { g: 1, p: 4 }, ...[0, 1, 2, 3, 4].map((k) => box(0.003, 0.014, 0.0065, -0.031, -0.046, -0.142 + k * 0.011, { r: 0.001 })))
      .add('nero', DARK, { p: 2 }, side([[-0.128, -0.08], [-0.076, -0.08], [-0.084, -0.15], [-0.1, -0.205], [-0.106, -0.21], [-0.15, -0.196], [-0.152, -0.188], [-0.138, -0.14]], 0.03, { b: 0.004 }))
      .add('vernice', '#d3b22c', { p: 2 }, box(0.033, 0.01, 0.05, 0, -0.203, -0.126, { rx: 0.32 }))
      .add('nero', DARK, { w: 0.4 }, side([[0.002, -0.084], [0.05, -0.084], [0.058, -0.11], [0.078, -0.172], [0.068, -0.184], [0.032, -0.186], [0.022, -0.176], [0.01, -0.12]], 0.034, { soft: true, b: 0.009 }))
      .add('nero', DARK, {}, side([[0.05, -0.05], [0.05, -0.078], [0.12, -0.086], [0.2, -0.112], [0.29, -0.16], [0.3, -0.154], [0.3, -0.082], [0.29, -0.074], [0.12, -0.062]], 0.03, { b: 0.008 }))
      .add('cuoio', '#2a2420', { w: 0 }, box(0.034, 0.088, 0.012, 0, -0.116, 0.302, { r: 0.005 }))
      .add('acciaio', STEEL, { p: 1 }, box(0.007, 0.012, 0.06, 0.029, -0.034, -0.04), box(0.022, 0.009, 0.012, 0.036, -0.034, -0.062, { r: 0.003 }))
      .add('nero', DARK, {}, box(0.0036, 0.024, 0.008, 0, -0.012, -0.495, { r: 0.0008 }), box(0.007, 0.014, 0.007, -0.008, -0.005, 0.018, { r: 0.001 }), box(0.007, 0.014, 0.007, 0.008, -0.005, 0.018, { r: 0.001 }), box(0.023, 0.005, 0.012, 0, -0.0115, 0.018, { r: 0.001 }))
      .add('vetro', '#ff7a4a', { g: 1 }, ball(0.0018, 0, -0.001, -0.4905));
    trigger(f, -0.09, -0.02);
  },
  // Attrezzo da cantiere: corpo giallo, bobina di rivetti di lato, soffietto davanti.
  rivettatrice(f) {
    f.add('vernice', '#d3951c', {}, side([[-0.22, -0.026], [-0.226, -0.1], [-0.2, -0.118], [0.03, -0.122], [0.06, -0.11], [0.075, -0.07], [0.06, -0.034], [0.03, -0.022]], 0.074, { b: 0.014 }))
      .add('nero', DARK, {}, box(0.078, 0.012, 0.2, 0, -0.112, -0.08, { r: 0.004 }), ...[-0.17, -0.15, -0.13].map((z) => box(0.077, 0.035, 0.006, 0, -0.07, z, { r: 0.002 })), box(0.05, 0.008, 0.16, 0, -0.022, -0.06, { r: 0.002 }))
      // Soffietto: rientra a ogni colpo insieme alla bocca.
      .add('cuoio', '#2a2624', { p: 1, w: 0 }, turn(Array.from({ length: 11 }, (_, k): P2 => [-0.33 + k * 0.011, k % 2 ? 0.04 : 0.032]), 0, -0.062, { n: 26 }))
      .add('acciaio', STEEL, { p: 1 }, turn([[-0.468, 0.006], [-0.472, 0.0085], [-0.472, 0.013], [-0.462, 0.018], [-0.43, 0.019], [-0.424, 0.015], [-0.36, 0.015], [-0.352, 0.03], [-0.33, 0.034], [-0.328, 0.02]], 0, -0.052))
      .add('liscio', '#040404', { p: 1, w: 0 }, rod(0.0065, -0.4685, -0.45, 0, -0.052, 12, 0.0002))
      .add('acciaio', '#8f969b', { p: 2 }, place(turn([[-0.026, 0], [-0.026, 0.05], [-0.022, 0.052], [-0.018, 0.05], [-0.018, 0.03], [0.018, 0.03], [0.018, 0.05], [0.022, 0.052], [0.026, 0.05], [0.026, 0]], 0, 0, { n: 28 }), -0.068, -0.08, -0.09, { ry: Math.PI / 2 }))
      .add('rame', COPPER, { p: 2 }, ...Array.from({ length: 14 }, (_, k) => place(rod(0.0042, -0.015, 0.015, 0, 0, 8), -0.068, -0.08 + Math.sin((k * Math.PI) / 7) * 0.041, -0.09 + Math.cos((k * Math.PI) / 7) * 0.041, { ry: Math.PI / 2 })))
      // Manometro e tubo dell'aria.
      .add('acciaio', BRASS, {}, place(turn([[-0.008, 0], [-0.008, 0.019], [0.006, 0.019], [0.008, 0.017], [0.008, 0.015]], 0, 0), 0.022, -0.03, 0.045, { rx: -0.5 }))
      .add('vetro', '#dff6d8', { g: 0.5 }, place(rod(0.0155, 0.003, 0.0075, 0, 0, 20, 0.0005), 0.022, -0.03, 0.045, { rx: -0.5 }))
      .add('liscio', '#c22a1c', { w: 0 }, place(box(0.0016, 0.013, 0.001, 0, 0.004, 0.008, { rz: 0.6, r: 0.0003 }), 0.022, -0.03, 0.045, { rx: -0.5 }))
      .add('cuoio', '#1c1a1a', { w: 0 }, wire([[0.02, -0.105, 0.055], [0.03, -0.13, 0.11], [0.035, -0.2, 0.15], [0.05, -0.33, 0.16]], 0.0085, 10))
      .add('nero', DARK, { w: 0.5 }, side([[-0.024, -0.112], [0.034, -0.112], [0.044, -0.15], [0.052, -0.208], [0.042, -0.218], [-0.006, -0.218], [-0.014, -0.208], [-0.018, -0.15]], 0.04, { soft: true, b: 0.01 }))
      .add('nero', DARK, {}, box(0.0036, 0.028, 0.008, 0, -0.014, -0.205, { r: 0.0008 }), box(0.008, 0.016, 0.007, -0.0095, -0.007, 0.0, { r: 0.001 }), box(0.008, 0.016, 0.007, 0.0095, -0.007, 0.0, { r: 0.001 }), box(0.027, 0.006, 0.012, 0, -0.0145, 0, { r: 0.001 }))
      .add('vetro', '#ff7a4a', { g: 1 }, ball(0.0018, 0, -0.001, -0.2005));
    trigger(f, -0.118, -0.045, DARK);
  },
  // Balestra: per dardo il puntale dell'albero, per arco due sci accorciati.
  puntale(f) {
    f.add('noce', WALNUT, { w: 0 }, side([[-0.4, -0.038], [-0.405, -0.06], [-0.38, -0.074], [-0.1, -0.084], [0.03, -0.084], [0.06, -0.09], [0.066, -0.13], [0.084, -0.172], [0.074, -0.18], [0.112, -0.176], [0.12, -0.15], [0.12, -0.12], [0.16, -0.108], [0.3, -0.15], [0.312, -0.142], [0.31, -0.052], [0.3, -0.044], [0.12, -0.05], [0.04, -0.038]], 0.042, { b: 0.01 }))
      .add('acciaio', BRASS, {}, box(0.046, 0.034, 0.04, 0, -0.052, -0.385, { r: 0.006 }), box(0.012, 0.006, 0.32, 0, -0.0385, -0.2, { r: 0.0015 }))
      // Sci: legno rosso, soletta chiara, punte all'insù.
      .add('vernice', '#b32a22', {}, ...[-1, 1].map((s) => new TubeGeometry(new CatmullRomCurve3([[0.015, -0.05, -0.385], [0.1, -0.05, -0.392], [0.19, -0.049, -0.37], [0.25, -0.044, -0.335], [0.285, -0.03, -0.3]].map(([x, y, z]) => new Vector3(s * x!, y, z))), 26, 0.016, 10, false).translate(0, 0.05, 0).scale(1, 0.32, 1).translate(0, -0.05, 0)))
      .add('acciaio', STEEL, {}, ...[-1, 1].flatMap((s) => [box(0.014, 0.014, 0.036, s * 0.09, -0.05, -0.391, { r: 0.003 }), ball(0.007, s * 0.258, -0.036, -0.328)]))
      // Corda (parte 1): il vertice sta alla noce, i capi restano sugli sci.
      .add('liscio', '#dfe3e4', { p: 1, w: 0 }, wire([[-0.258, -0.036, -0.328], [-0.13, -0.034, -0.226], [0, -0.033, -0.13]], 0.0018, 6), wire([[0.258, -0.036, -0.328], [0.13, -0.034, -0.226], [0, -0.033, -0.13]], 0.0018, 6))
      // Dardo (parte 2): il puntale di vetro soffiato.
      .add('rame', BRASS, { p: 2 }, rod(0.0042, -0.36, -0.13, 0, -0.03, 10))
      .add('vetro', '#ffcf5a', { p: 2, g: 0.6 }, turn([[-0.52, 0], [-0.47, 0.004], [-0.45, 0.009], [-0.44, 0.016], [-0.425, 0.0195], [-0.41, 0.016], [-0.4, 0.008], [-0.392, 0.011], [-0.38, 0.0125], [-0.37, 0.009], [-0.36, 0.004]], 0, -0.03))
      .add('liscio', '#c33327', { p: 2, w: 0 }, ...[0, 1, 2].map((k) => box(0.0015, 0.014, 0.036, Math.sin((k * TAU) / 3) * 0.009, -0.03 + Math.cos((k * TAU) / 3) * 0.009, -0.155, { rz: (-k * TAU) / 3, r: 0.0004 })))
      .add('nero', DARK, {}, box(0.03, 0.02, 0.045, 0, -0.034, -0.105, { r: 0.004 }), box(0.0036, 0.02, 0.006, 0, -0.026, -0.402, { r: 0.0008 }), box(0.007, 0.024, 0.006, -0.0085, -0.012, -0.095, { r: 0.001 }), box(0.007, 0.024, 0.006, 0.0085, -0.012, -0.095, { r: 0.001 }))
      .add('cuoio', '#33251e', { w: 0 }, box(0.042, 0.1, 0.012, 0, -0.097, 0.314, { r: 0.005 }));
    trigger(f, -0.086, 0.035);
  },
  // Ciò che esce dall'arma dopo il colpo, più grande del vero perché si veda.
  'x-ottone'(f) { f.add('acciaio', BRASS, {}, turn([[-0.018, 0.003], [-0.018, 0.0036], [-0.012, 0.0042], [-0.01, 0.0052], [0.012, 0.0054], [0.0135, 0.0046], [0.015, 0.0056], [0.0175, 0.0056], [0.0175, 0]], 0, 0, { n: 12 })); },
  'x-fusibile'(f) { f.add('vetro', '#4a2a14', { g: 0.15 }, turn([[-0.011, 0.0052], [0.011, 0.0052]], 0, 0, { n: 12 })).add('rame', COPPER, {}, turn([[-0.018, 0], [-0.018, 0.0058], [-0.01, 0.0058]], 0, 0, { n: 12 }), turn([[0.01, 0.0058], [0.018, 0.0058], [0.018, 0]], 0, 0, { n: 12 })); },
  'x-noce'(f) { f.add('noce', '#8a5a30', { w: 0 }, ball(0.0145, 0, 0, 0, 1.15), turn([[-0.0165, 0.001], [-0.016, 0.0022], [0.016, 0.0022], [0.0165, 0.001]], 0, 0.0145, { n: 8 })); },
  // Torcia a manovella: si impugna e, all'occorrenza, si usa per colpire.
  'x-torcia'(f) { f.add('vernice', '#d3951c', {}, turn([[-0.1, 0.02], [-0.09, 0.0175], [0.075, 0.0175], [0.085, 0.014], [0.085, 0]], 0, 0)).add('nero', DARK, {}, turn([[-0.165, 0.026], [-0.168, 0.0315], [-0.135, 0.0315], [-0.1, 0.02]], 0, 0), box(0.012, 0.03, 0.012, 0, 0.026, 0.02)).add('vetro', '#fff2cc', { g: 1.4 }, rod(0.026, -0.1655, -0.15, 0, 0)).add('acciaio', STEEL, {}, wire([[0, 0.04, 0.02], [0.02, 0.043, 0.03], [0.035, 0.043, 0.02]], 0.003)); },
  // Pallina esplosiva: addobbo cremisi con fascetta d'ottone, condensatore di rame, anello luminoso e spoletta.
  'x-granata'(f) {
    f.add('vernice', '#b81f1a', { w: 0.3 }, ball(0.048, 0, 0, 0, 0.96))
      .add('acciaio', BRASS, {}, turn([[-0.008, 0.049], [0, 0.052], [0.008, 0.049]], 0, 0, { n: 22 }).rotateX(-Math.PI / 2))
      .add('rame', COPPER, {}, turn([[0.042, 0.02], [0.05, 0.022], [0.058, 0.018], [0.068, 0.018], [0.072, 0.012], [0.072, 0]], 0, 0, { n: 18 }).rotateX(-Math.PI / 2))
      .add('vetro', '#ffb845', { g: 1.2 }, turn([[0.051, 0.0225], [0.059, 0.0225]], 0, 0, { n: 18 }).rotateX(-Math.PI / 2))
      .add('acciaio', STEEL, {}, turn([[-0.044, 0.018], [-0.052, 0.014], [-0.058, 0.005], [-0.064, 0]], 0, 0, { n: 14 }).rotateX(-Math.PI / 2))
      .add('acciaio', BRASS, {}, wire([[0.014, 0.068, 0], [0.032, 0.076, 0], [0.038, 0.06, 0], [0.024, 0.05, 0], [0.014, 0.068, 0]], 0.0032, 8))
      .add('vernice', '#c79a45', {}, box(0.016, 0.055, 0.008, -0.046, 0.032, 0, { rz: -0.35, r: 0.002 }));
  },
  'x-rivetto'(f) { f.add('acciaio', STEEL, {}, turn([[-0.02, 0.0005], [-0.018, 0.0018], [0.012, 0.0018], [0.0125, 0.0034], [0.016, 0.0034], [0.0165, 0]], 0, 0, { n: 10 })); },
  // Il sole messo da parte: quattro celle a ventaglio attorno a una lente calda.
  mezzogiorno(f) {
    const cells = (s: number, p: number) => {
      f.add('vetro', '#16316b', { p, g: 0.06 }, box(0.15, 0.005, 0.088, s * 0.115, -0.034, -0.196, { r: 0.0015 }), box(0.15, 0.005, 0.088, s * 0.115, -0.034, -0.1, { r: 0.0015 }))
        .add('acciaio', '#c8ced2', { p }, box(0.158, 0.009, 0.006, s * 0.115, -0.0345, -0.148), box(0.158, 0.009, 0.006, s * 0.115, -0.0345, -0.243), box(0.158, 0.009, 0.006, s * 0.115, -0.0345, -0.053), box(0.006, 0.009, 0.195, s * 0.192, -0.0345, -0.148), box(0.006, 0.009, 0.195, s * 0.038, -0.0345, -0.148), ...[0.077, 0.115, 0.153].map((x) => box(0.0012, 0.0062, 0.19, s * x, -0.034, -0.148, { r: 0.0003 })));
    };
    cells(-1, 1); cells(1, 2);
    f.add('nero', IVORY, {}, side([[-0.245, -0.044], [-0.25, -0.098], [-0.23, -0.112], [0.03, -0.114], [0.07, -0.1], [0.078, -0.07], [0.06, -0.042]], 0.056, { b: 0.01 }))
      .add('rame', COPPER, {}, ...Array.from({ length: 9 }, (_, k) => turn([[-0.215 + k * 0.021, 0.02], [-0.213 + k * 0.021, 0.0235], [-0.206 + k * 0.021, 0.0235], [-0.204 + k * 0.021, 0.02]], 0, -0.034, { n: 20 })), turn([[-0.32, 0.05], [-0.322, 0.056], [-0.31, 0.058], [-0.27, 0.05], [-0.245, 0.034], [-0.24, 0.02]], 0, -0.07, { n: 32 }))
      .add('vetro', '#ff9a34', { g: 1 }, rod(0.018, -0.23, -0.02, 0, -0.034, 18))
      .add('vetro', '#ffdf9c', { g: 1.3 }, turn([[-0.334, 0], [-0.331, 0.018], [-0.324, 0.036], [-0.314, 0.05], [-0.31, 0]], 0, -0.07, { n: 28 }))
      .add('nero', DARK, { w: 0.5 }, side([[-0.004, -0.108], [0.044, -0.108], [0.054, -0.14], [0.072, -0.2], [0.062, -0.212], [0.026, -0.214], [0.016, -0.204], [0.004, -0.15]], 0.036, { soft: true, b: 0.01 }))
      .add('nero', DARK, {}, box(0.04, 0.026, 0.07, 0, -0.115, -0.19, { r: 0.008 }), box(0.004, 0.02, 0.007, 0, -0.012, -0.236, { r: 0.001 }))
      .add('cuoio', '#1c1a1a', { w: 0 }, wire([[0.024, -0.09, 0.05], [0.05, -0.1, 0.09], [0.06, -0.16, 0.1], [0.03, -0.24, 0.12]], 0.007, 10));
    trigger(f, -0.112, -0.028, DARK);
  },
  // Lanciarazzi fotovoltaico: corpo CC0 Quaternius Grenade_1 + condensatori solari + testata ambra.
  eliolancia(f) {
    const ox = 0, oy = -0.075, oz = -0.16;
    f.add('nero', '#252c33', {}, extraPart('eliolancia', [0], ox, oy, oz, 1.02))
      .add('acciaio', '#6c7680', {}, extraPart('eliolancia', [1], ox, oy, oz, 1.02))
      .add('vernice', '#d8dbe0', {}, extraPart('eliolancia', [2], ox, oy, oz, 1.02))
      .add('vernice', '#e07a1c', {}, extraPart('eliolancia', [3], ox, oy, oz, 1.02))
      // Pannelli fotovoltaici laterali con cornice alluminio.
      .add('vetro', '#16316b', { g: 0.14 }, box(0.012, 0.068, 0.24, -0.062, -0.045, -0.21, { r: 0.002 }), box(0.012, 0.068, 0.24, 0.062, -0.045, -0.21, { r: 0.002 }))
      .add('acciaio', '#c8ced2', {}, box(0.016, 0.074, 0.008, -0.062, -0.045, -0.33), box(0.016, 0.074, 0.008, -0.062, -0.045, -0.09), box(0.016, 0.074, 0.008, 0.062, -0.045, -0.33), box(0.016, 0.074, 0.008, 0.062, -0.045, -0.09))
      // Bobina di rame attorno al tubo di lancio e mirino ottico semplice.
      .add('rame', COPPER, {}, turn([[-0.44, 0.042], [-0.43, 0.05], [-0.415, 0.05], [-0.405, 0.042]], 0, -0.042, { n: 20 }), turn([[-0.38, 0.042], [-0.37, 0.05], [-0.355, 0.05], [-0.345, 0.042]], 0, -0.042, { n: 20 }))
      // Testata del razzo caricata nella volata (parte 2: scompare a caricatore vuoto / rientra in ricarica).
      .add('vetro', '#ff9824', { p: 2, g: 1.25 }, turn([[-0.56, 0], [-0.525, 0.022], [-0.49, 0.032], [-0.46, 0.032]], 0, -0.042, { n: 18 }))
      .add('nero', DARK, {}, box(0.004, 0.02, 0.008, 0, 0.002, -0.45, { r: 0.001 }), box(0.022, 0.005, 0.01, 0, -0.004, -0.08, { r: 0.001 }))
      .add('vetro', '#ffb840', { g: 1.1 }, ball(0.0025, 0, 0.01, -0.45));
  },
  // Razzo in volo dell'Eliolancia.
  'x-razzo'(f) {
    f.add('nero', '#252c33', {}, extraPart('x-razzo', [0], 0, 0, 0, 1.05))
      .add('acciaio', '#8f98a0', {}, extraPart('x-razzo', [1], 0, 0, 0, 1.05))
      .add('vernice', '#e07a1c', {}, extraPart('x-razzo', [2, 3], 0, 0, 0, 1.05))
      .add('vetro', '#ff9c2a', { g: 1.6 }, ball(0.028, 0, 0, 0.145, 1.0))
      .add('vetro', '#ffe07a', { g: 1.3 }, turn([[-0.18, 0], [-0.13, 0.02], [-0.08, 0.028]], 0, 0, { n: 14 }));
  },
  // Drop raro: Morte istantanea (teschio energetico cremisi/oro con saette incrociate).
  'd-morte'(f) {
    f.add('vetro', '#ffefe2', { g: 1.1 }, ball(0.095, 0, 0.035, 0, 1.05), box(0.11, 0.075, 0.11, 0, -0.055, 0.015, { r: 0.02 }))
      .add('nero', '#1c0508', {}, ball(0.028, -0.038, 0.032, 0.082), ball(0.028, 0.038, 0.032, 0.082), box(0.022, 0.032, 0.024, 0, -0.004, 0.092, { r: 0.004 }))
      .add('vetro', '#ff2b3a', { g: 1.5 }, ball(0.014, -0.038, 0.032, 0.096), ball(0.014, 0.038, 0.032, 0.096))
      .add('vetro', '#ffbe40', { g: 1.25 }, box(0.32, 0.028, 0.024, 0, -0.02, -0.055, { rz: 0.72, r: 0.006 }), box(0.32, 0.028, 0.024, 0, -0.02, -0.055, { rz: -0.72, r: 0.006 }))
      .add('acciaio', BRASS, {}, ...[-0.032, 0, 0.032].map((x) => box(0.018, 0.032, 0.018, x, -0.085, 0.064, { r: 0.004 })));
  },
  // Drop raro: Munizioni al massimo (cassa fotovoltaica verde/oro con tre cartucce d'ottone).
  'd-munizioni'(f) {
    f.add('vernice', '#145a38', { w: 0.25 }, box(0.24, 0.14, 0.15, 0, 0, 0, { r: 0.014 }))
      .add('acciaio', '#b8c4c8', {}, box(0.255, 0.024, 0.165, 0, 0.072, 0, { r: 0.006 }), box(0.09, 0.024, 0.032, 0, 0.092, 0, { r: 0.005 }))
      .add('vetro', '#38ff8a', { g: 1.35 }, box(0.2, 0.024, 0.156, 0, 0.01, 0, { r: 0.004 }), box(0.2, 0.024, 0.156, 0, -0.035, 0, { r: 0.004 }))
      .add('acciaio', BRASS, {}, ...[-0.055, 0, 0.055].map((x) => box(0.034, 0.06, 0.034, x, 0.112, 0, { r: 0.01 })))
      .add('vetro', '#ffd45a', { g: 1.2 }, ...[-0.055, 0, 0.055].map((x) => ball(0.016, x, 0.148, 0, 1.3)));
  },
  // Drop raro: Punti doppi (emblema x2 dorato dentro anello energetico).
  'd-doppi'(f) {
    f.add('vetro', '#ffc93c', { g: 1.4 }, ...Array.from({ length: 12 }, (_, k) => {
      const a = (k / 12) * TAU;
      return box(0.09, 0.026, 0.026, Math.cos(a) * 0.165, Math.sin(a) * 0.165, 0, { rz: a + Math.PI / 2, r: 0.005 });
    }))
      // Segno "x" a sinistra
      .add('vetro', '#fff0a0', { g: 1.35 }, box(0.11, 0.028, 0.032, -0.072, 0, 0, { rz: 0.78, r: 0.005 }), box(0.11, 0.028, 0.032, -0.072, 0, 0, { rz: -0.78, r: 0.005 }))
      // Cifra "2" a destra
      .add('vetro', '#fff0a0', { g: 1.35 },
        box(0.095, 0.026, 0.032, 0.058, 0.058, 0, { r: 0.005 }),
        box(0.026, 0.068, 0.032, 0.094, 0.026, 0, { r: 0.005 }),
        box(0.095, 0.026, 0.032, 0.058, 0, 0, { r: 0.005 }),
        box(0.026, 0.068, 0.032, 0.022, -0.028, 0, { r: 0.005 }),
        box(0.098, 0.026, 0.032, 0.058, -0.058, 0, { r: 0.005 }),
      );
  },
  // Pistola a raggi gamma fotovoltaica: base CC0 Quaternius Pistol_2 + celle tripla giunzione + nucleo verde gamma.
  fotone(f) {
    const ox = 0, oy = -0.078, oz = -0.1;
    f.add('nero', '#1f2826', {}, extraPart('fotone', [0], ox, oy, oz, 1.04))
      .add('acciaio', '#7e8c84', {}, extraPart('fotone', [1], ox, oy, oz, 1.04))
      .add('vernice', '#cfd6d2', {}, extraPart('fotone', [2], ox, oy, oz, 1.04))
      .add('vernice', '#22b85e', {}, extraPart('fotone', [3], ox, oy, oz, 1.04))
      // Nucleo gamma incandescente lungo la canna superiore.
      .add('vetro', '#38ff7a', { g: 1.3 }, turn([[-0.22, 0.015], [-0.21, 0.022], [-0.06, 0.022], [-0.05, 0.015]], 0, -0.032, { n: 16 }))
      // Anelli in rame di concentrazione gamma (parte 1: rinculo rapido).
      .add('rame', COPPER, { p: 1 }, ...[-0.2, -0.145, -0.09].map((z) => turn([[z - 0.008, 0.02], [z - 0.005, 0.027], [z + 0.005, 0.027], [z + 0.008, 0.02]], 0, -0.032, { n: 18 })))
      // Mini celle fotovoltaiche sui lati.
      .add('vetro', '#16316b', { g: 0.1 }, box(0.008, 0.022, 0.095, -0.03, -0.048, -0.11, { r: 0.001 }), box(0.008, 0.022, 0.095, 0.03, -0.048, -0.11, { r: 0.001 }))
      // Cella/batteria rimovibile sotto il calcio (parte 2).
      .add('vetro', '#44ff88', { p: 2, g: 1.1 }, box(0.022, 0.065, 0.028, 0, -0.138, 0.012, { r: 0.004, rx: -0.18 }))
      .add('vetro', '#78ffaa', { g: 1.1 }, ball(0.0022, 0, -0.002, -0.22));
  },
  // Fucile da cecchino a concentrazione solare: base CC0 Quaternius Sniper_1 + ottica solare + guide rame.
  eliostato(f) {
    const ox = 0, oy = -0.088, oz = -0.22;
    f.add('nero', '#222830', {}, extraPart('eliostato', [0], ox, oy, oz, 1.0))
      .add('acciaio', '#9098a0', {}, extraPart('eliostato', [1], ox, oy, oz, 1.0))
      .add('vernice', '#e4dfd2', {}, extraPart('eliostato', [2], ox, oy, oz, 1.0))
      .add('vernice', '#c89b2c', {}, extraPart('eliostato', [3], ox, oy, oz, 1.0))
      // Canna a concentrazione con anelli d'oro e nucleo solare.
      .add('vetro', '#ffdc6b', { g: 0.9 }, rod(0.009, -0.66, -0.22, 0, -0.035, 14))
      .add('rame', BRASS, {}, ...[-0.6, -0.49, -0.38].map((z) => turn([[z - 0.01, 0.013], [z - 0.006, 0.02], [z + 0.006, 0.02], [z + 0.01, 0.013]], 0, -0.035, { n: 16 })))
      // Specchi/celle fotovoltaiche lungo l'asta anteriore.
      .add('vetro', '#16316b', { g: 0.14 }, box(0.008, 0.038, 0.24, -0.032, -0.04, -0.36, { r: 0.001 }), box(0.008, 0.038, 0.24, 0.032, -0.04, -0.36, { r: 0.001 }))
      // Ottica parabolica solare superiore (lente azzurra brillante).
      .add('nero', DARK, {}, turn([[-0.24, 0.025], [-0.23, 0.028], [-0.04, 0.028], [-0.03, 0.022]], 0, 0.034, { n: 22 }))
      .add('vetro', '#5ce1ff', { g: 0.7 }, rod(0.022, -0.242, -0.232, 0, 0.034, 18))
      // Caricatore a cella solare (parte 2).
      .add('vetro', '#ffd466', { p: 2, g: 0.75 }, box(0.024, 0.075, 0.042, 0, -0.11, -0.12, { r: 0.004 }));
  },
  // Fucile ad arco voltaico 1500V DC: base CC0 Quaternius AR_5 + condensatori Tesla + bobine rame + arco ciano.
  arco(f) {
    const ox = 0, oy = -0.088, oz = -0.16;
    f.add('nero', '#1d242c', {}, extraPart('arco', [0], ox, oy, oz, 1.0))
      .add('acciaio', '#8a98a4', {}, extraPart('arco', [1], ox, oy, oz, 1.0))
      .add('vernice', '#d4e2ea', {}, extraPart('arco', [2], ox, oy, oz, 1.0))
      .add('vernice', '#1ea6d8', {}, extraPart('arco', [3], ox, oy, oz, 1.0))
      // Due rebbi emettitori anteriori e nucleo plasma ciano.
      .add('acciaio', STEEL, {}, box(0.01, 0.016, 0.16, -0.028, -0.036, -0.45, { r: 0.002 }), box(0.01, 0.016, 0.16, 0.028, -0.036, -0.45, { r: 0.002 }))
      .add('vetro', '#40e0ff', { g: 1.45 }, rod(0.011, -0.49, -0.22, 0, -0.036, 12))
      // Bobine Tesla di rame (parte 1: rinculo).
      .add('rame', COPPER, { p: 1 }, ...[-0.36, -0.31, -0.26].map((z) => turn([[z - 0.009, 0.022], [z - 0.005, 0.032], [z + 0.005, 0.032], [z + 0.009, 0.022]], 0, -0.036, { n: 18 })))
      // Pannelli fotovoltaici sui fianchi.
      .add('vetro', '#16316b', { g: 0.14 }, box(0.009, 0.044, 0.18, -0.034, -0.052, -0.15, { r: 0.001 }), box(0.009, 0.044, 0.18, 0.034, -0.052, -0.15, { r: 0.001 }))
      // Condensatore estraibile (parte 2).
      .add('vetro', '#56ebff', { p: 2, g: 1.0 }, box(0.028, 0.095, 0.038, 0, -0.125, -0.12, { r: 0.005, rx: 0.15 }))
      .add('vetro', '#78f0ff', { g: 1.2 }, ball(0.0024, 0, 0.002, -0.43));
  },
  // Mitragliatrice rotante a batterie BESS: base CC0 Quaternius AR_6 + 6 canne rotanti (parte 1) + pacco batterie.
  accumulatore(f) {
    const ox = 0, oy = -0.09, oz = -0.1;
    f.add('nero', '#24292e', {}, extraPart('accumulatore', [0], ox, oy, oz, 0.92))
      .add('acciaio', '#7a828a', {}, extraPart('accumulatore', [1], ox, oy, oz, 0.92))
      .add('vernice', '#cfd4d8', {}, extraPart('accumulatore', [2], ox, oy, oz, 0.92))
      .add('vernice', '#d49a20', {}, extraPart('accumulatore', [3], ox, oy, oz, 0.92))
      // Fascio di 6 canne rotanti attorno a (0, -0.042, z) -> parte 1!
      .add('acciaio', '#9ca4ac', { p: 1 }, ...Array.from({ length: 6 }, (_, k) => {
        const a = (k / 6) * TAU;
        return rod(0.0085, -0.58, -0.22, Math.cos(a) * 0.026, -0.042 + Math.sin(a) * 0.026, 10, 0.001);
      }))
      .add('rame', COPPER, { p: 1 }, turn([[-0.54, 0.036], [-0.525, 0.04], [-0.515, 0.036]], 0, -0.042, { n: 20 }), turn([[-0.37, 0.036], [-0.355, 0.04], [-0.345, 0.036]], 0, -0.042, { n: 20 }))
      // Pacco batterie BESS fotovoltaico laterale (parte 2: ricarica).
      .add('vetro', '#16316b', { p: 2, g: 0.14 }, box(0.038, 0.09, 0.15, -0.056, -0.09, -0.14, { r: 0.006 }))
      .add('vetro', '#ffc84a', { p: 2, g: 1.0 }, box(0.042, 0.016, 0.11, -0.056, -0.068, -0.14, { r: 0.003 }))
      .add('vetro', '#ffd468', { g: 1.1 }, ball(0.0024, 0, 0.002, -0.34));
  },
  // Motosega natalizia da potatura/cantiere: carter rosso compatto a destra, lunga barra d'acciaio a sinistra con catena animata (p1/p4), serbatoio (p2), nucleo termico incandescente.
  tagliabete(f) {
    // Carter motore principale (rosso festivo, profilo compatto spostato a +X per lasciare la lama bene in vista).
    f.add('vernice', '#b8241c', {},
      side([[-0.17, -0.042], [-0.18, -0.072], [-0.174, -0.132], [-0.145, -0.145], [0.025, -0.145], [0.048, -0.122], [0.05, -0.06], [0.02, -0.042]], 0.098, { x: 0.028, b: 0.011 }),
      box(0.066, 0.018, 0.145, 0.028, -0.036, -0.065, { r: 0.005 }),
    )
      // Fascia verde abete sul carter motore.
      .add('vernice', '#245a38', {},
        box(0.102, 0.022, 0.155, 0.028, -0.09, -0.068, { r: 0.004 }),
        box(0.052, 0.01, 0.115, 0.028, -0.025, -0.068, { r: 0.003 }),
      )
      .add('nero', DARK, {},
        box(0.104, 0.02, 0.2, 0.028, -0.143, -0.062, { r: 0.005 }),
        // Feritoie di raffreddamento laterali.
        ...[-0.132, -0.108, -0.084, -0.06].map((z) => box(0.106, 0.03, 0.007, 0.028, -0.062, z, { r: 0.0015 })),
        // Scudo freno catena anteriore (compatto, non copre la lama).
        box(0.094, 0.042, 0.011, 0.005, -0.008, -0.156, { rx: 0.34, r: 0.003 }),
        // Carter volano/avviamento a strappo sul lato sinistro del motore.
        place(turn([[-0.012, 0], [-0.012, 0.038], [0.01, 0.038], [0.012, 0.034], [0.012, 0]], 0, 0, { n: 20 }), -0.024, -0.092, -0.068, { ry: Math.PI / 2 }),
      )
      // Maniglia a T della cordicella di avviamento a strappo (sinistra).
      .add('nero', IVORY, {},
        box(0.014, 0.03, 0.011, -0.042, -0.068, -0.018, { rx: 0.25, r: 0.003 }),
        box(0.014, 0.008, 0.008, -0.032, -0.074, -0.028, { r: 0.002 }),
      )
      // Marmitta/scarico sul lato destro + feritoie incandescenti col calore.
      .add('acciaio', '#6c737a', {}, box(0.03, 0.048, 0.072, 0.082, -0.09, -0.132, { r: 0.005 }))
      .add('rame', COPPER, {}, ...[-0.154, -0.138, -0.122].map((z) => box(0.034, 0.006, 0.007, 0.084, -0.08, z, { r: 0.0015 })))
      .add('vetro', '#ff4818', { g: 1.5 },
        box(0.01, 0.032, 0.056, 0.095, -0.09, -0.132, { r: 0.002 }),
        // Indicatore termico superiore rivolto verso il giocatore.
        box(0.044, 0.008, 0.02, 0.028, -0.02, -0.014, { r: 0.002 }),
        // Solco termico lungo entrambi i lati della barra: si arroventa col calore!
        box(0.0175, 0.016, 0.48, -0.032, -0.062, -0.445, { r: 0.002 }),
      )
      // Impugnatura posteriore a D + guardia inferiore + sicura arancione.
      .add('nero', DARK, { w: 0.4 },
        side([[0.038, -0.062], [0.122, -0.066], [0.145, -0.082], [0.158, -0.148], [0.146, -0.168], [0.022, -0.162], [0.022, -0.144], [0.12, -0.146], [0.114, -0.088], [0.038, -0.084]], 0.032, { x: 0.024, b: 0.006 }),
      )
      .add('vernice', '#e07a1c', {}, box(0.022, 0.011, 0.052, 0.024, -0.063, 0.078, { r: 0.003 }))
      // Archetto tubolare anteriore per la mano sinistra (avvolge il lato sinistro e passa sopra il carter).
      .add('acciaio', '#8f98a0', {},
        wire([
          [-0.02, -0.138, -0.092],
          [-0.076, -0.112, -0.096],
          [-0.082, -0.035, -0.102],
          [-0.056, 0.006, -0.105],
          [0.028, 0.012, -0.108],
          [0.078, -0.006, -0.108],
          [0.082, -0.082, -0.104],
        ], 0.01, 10),
      )
      // Rivestimento gommato nero sulla presa della mano sinistra.
      .add('cuoio', '#1f2327', { w: 0 },
        wire([
          [-0.082, -0.052, -0.101],
          [-0.076, -0.012, -0.104],
          [-0.036, 0.009, -0.106],
          [0.036, 0.012, -0.108],
        ], 0.0124, 10),
      )
      // Rostri d'acciaio (denti d'appoggio sul muso attorno alla lama).
      .add('acciaio', STEEL, {},
        ...[-0.052, -0.012].flatMap((x) => [-0.034, -0.062, -0.09].map((y) => box(0.006, 0.013, 0.038, x, y, -0.188, { rx: 0.35, r: 0.001 }))),
      )
      // Barra guida lunga e ben visibile sul lato sinistro-interno (-X) con punta arrotondata e pignone in ottone.
      .add('acciaio', '#a6b0b8', {},
        side([[-0.16, -0.022], [-0.725, -0.028], [-0.752, -0.042], [-0.76, -0.062], [-0.752, -0.082], [-0.725, -0.096], [-0.16, -0.102]], 0.014, { x: -0.032, b: 0.002 }),
      )
      // Fascia rossa natalizia e rivetti sulla barra guida.
      .add('vernice', '#b8241c', {}, box(0.016, 0.03, 0.16, -0.032, -0.062, -0.275, { r: 0.0015 }))
      .add('acciaio', BRASS, {},
        place(rod(0.022, -0.009, 0.009, 0, 0, 14, 0.001), -0.032, -0.062, -0.726, { ry: Math.PI / 2 }),
        ball(0.008, 0.072, -0.044, -0.012),
      )
      // Catena superiore + punta arrotondata (parte 1: denti d'acciaio che scorrono velocemente in avanti verso -Z).
      .add('acciaio', '#dfe6ec', { p: 1 },
        ...Array.from({ length: 18 }, (_, k) => box(0.016, 0.016, 0.017, -0.032, -0.017 - (k === 17 ? 0.004 : 0), -0.185 - k * 0.032, { rx: -0.4, r: 0.0015 })),
        ...[0, 1, 2, 3, 4].map((k) => {
          const a = -1.15 + k * 0.575;
          return box(0.016, 0.016, 0.017, -0.032, -0.062 + Math.sin(a) * 0.037, -0.726 - Math.cos(a) * 0.038, { rx: a, r: 0.0015 });
        }),
      )
      // Catena inferiore (parte 4: ritorna indietro verso +Z).
      .add('acciaio', '#dfe6ec', { p: 4 },
        ...Array.from({ length: 18 }, (_, k) => box(0.016, 0.016, 0.017, -0.032, -0.107 + (k === 17 ? 0.004 : 0), -0.185 - k * 0.032, { rx: 0.4, r: 0.0015 })),
      )
      // Serbatoio carburante estraibile sul fianco sinistro posteriore (parte 2: si cambia in ricarica).
      .add('vernice', '#d6821c', { p: 2 },
        place(turn([[-0.036, 0], [-0.036, 0.023], [-0.032, 0.026], [0.032, 0.026], [0.036, 0.023], [0.036, 0]], 0, 0, { n: 18 }), -0.03, -0.114, 0.006, { rx: Math.PI / 2 }),
      )
      .add('acciaio', BRASS, { p: 2 },
        place(turn([[0.034, 0.012], [0.046, 0.014], [0.05, 0.01], [0.05, 0]], 0, 0, { n: 14 }), -0.03, -0.114, 0.006, { rx: Math.PI / 2 }),
      );
    trigger(f, -0.088, 0.066, COPPER);
  },
};
const TAU = Math.PI * 2;

/** Unità per metro nelle posizioni a 16 bit: 0,025 mm. Lo stesso numero è in `arma.ts`. */
export const UNITS = 40_000;
/** `kind`: strato + asse della trama × 16, parte mobile, consumo dello spigolo, luce propria. `tint`: colore in radice e ombra di contatto. */
export interface Pack { n: number; position: Int16Array; normal: Int8Array; tint: Uint8Array; kind: Uint8Array }
/** Mani: la seconda posa ha posizioni e normali sue. */
export interface HandPack extends Pack { position2: Int16Array; normal2: Int8Array }

/** La trama si proietta lungo l'asse dominante della faccia: 0 x, 1 y, 2 z. */
const axisOf = (n: Float32Array, i: number) => { const [x, y, z] = [0, 1, 2].map((k) => Math.abs(n[i * 3 + k]!)) as P3; return x >= y && x >= z ? 0 : y >= z ? 1 : 2; };

export function forge(id: string): Pack {
  const f = new Forge();
  DESIGN[id]!(f);
  const total = f.pieces.reduce((s, q) => s + q.g.getAttribute('position').count, 0);
  const out: Pack = { n: total, position: new Int16Array(total * 4), normal: new Int8Array(total * 4), tint: new Uint8Array(total * 4), kind: new Uint8Array(total * 4) };
  // Direzioni sparse sulla sfera: quelle dalla parte sbagliata si scartano.
  const rays = Array.from({ length: 56 }, (_, k) => { const y = 1 - (2 * (k + 0.5)) / 56, r = Math.sqrt(1 - y * y), a = k * 2.399963; return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r); });
  const REACH = 0.055, o = new Vector3(), cache = new Map<string, number>();
  let at = 0;
  f.pieces.forEach((q, me) => {
    const p = q.g.getAttribute('position').array as Float32Array, n = q.g.getAttribute('normal').array as Float32Array, layer = MAT[q.mat], c = p.length / 3;
    const face = new Float32Array(p.length), a = new Vector3(), b = new Vector3(), d = new Vector3();
    for (let t = 0; t < c; t += 3) { a.fromArray(p, t * 3); b.fromArray(p, t * 3 + 3).sub(a); d.fromArray(p, t * 3 + 6).sub(a); b.cross(d).normalize(); for (let k = 0; k < 3; k++) b.toArray(face, (t + k) * 3); }
    const near = f.pieces.filter((_, k) => k !== me);
    for (let i = 0; i < c; i++, at++) {
      const N = [n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!];
      const key = `${me}|${[0, 1, 2].map((k) => `${p[i * 3 + k]!.toFixed(4)},${N[k]!.toFixed(1)}`)}`;
      let light = cache.get(key);
      if (light === undefined) {
        let sum = 0, all = 0;
        for (const r of rays) {
          const w = r.x * N[0]! + r.y * N[1]! + r.z * N[2]!;
          if (w <= 0.05) continue;
          all += w;
          let hit = REACH;
          for (const s of near) {
            o.set(p[i * 3]! + N[0]! * 0.0008, p[i * 3 + 1]! + N[1]! * 0.0008, p[i * 3 + 2]! + N[2]! * 0.0008).applyMatrix4(s.inv);
            let t0 = 0, t1 = hit;
            for (let k = 0; k < 3 && t0 <= t1; k++) { const v = r.getComponent(k) || 1e-6, h = s.half.getComponent(k), e = o.getComponent(k), m = (-h - e) / v, M = (h - e) / v; t0 = Math.max(t0, Math.min(m, M)); t1 = Math.min(t1, Math.max(m, M)); }
            if (t0 <= t1) hit = Math.min(hit, t0);
          }
          sum += w * Math.min(1, hit / REACH);
        }
        cache.set(key, light = all ? sum / all : 1);
      }
      out.position.set([0, 1, 2].map((k) => Math.round(p[i * 3 + k]! * UNITS)), at * 4);
      out.normal.set(N.map((v) => Math.round(v * 127)), at * 4);
      out.tint.set([q.color.r, q.color.g, q.color.b].map((v) => Math.round(Math.sqrt(v) * 255)), at * 4);
      out.tint[at * 4 + 3] = Math.round(light * 255);
      // Spigolo: dove la normale morbida si stacca da quella della faccia.
      const edge = Math.min(1, (1 - Math.abs(N[0]! * face[i * 3]! + N[1]! * face[i * 3 + 1]! + N[2]! * face[i * 3 + 2]!)) * 14);
      out.kind.set([layer + axisOf(face, i) * 16, q.look.p ?? 0, Math.round(edge * (q.look.w ?? 1) * 255), Math.round(Math.min(1, (q.look.g ?? 0) / 1.5) * 255)], at * 4);
    }
  });
  return out;
}
export const FORMS = Object.keys(DESIGN);

/** Mano in guanto e manica di maglia, nelle due pose. `bend`: dove va l'avambraccio, nel sistema della mano. */
export function glove(h: { position: Float32Array[]; normal: Float32Array[]; rest: Float32Array; index: Uint16Array }, bend: P3): HandPack {
  // La manica: tubo a coste che parte dal polso e si allarga.
  const wrist = new Vector3(0, 0.036, 0.062), dir = new Vector3(...bend).normalize(), path = new CatmullRomCurve3([0, 0.05, 0.12, 0.22, 0.36, 0.5].map((d) => wrist.clone().addScaledVector(new Vector3(0, 0, 1).lerp(dir, Math.min(1, d / 0.12)).normalize(), d)));
  const RINGS = 60, SEG = 22, frames = path.computeFrenetFrames(RINGS, false), pts: Vector3[][] = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS, d = t * 0.5, c = path.getPointAt(t), cuff = d < 0.055 ? 1 : 0;
    const fold = 0.0022 * Math.sin(d * 150) * Math.exp(-Math.abs(d - 0.12) * 9);
    pts.push(Array.from({ length: SEG }, (_, k) => { const a = (k / SEG) * TAU, r = 0.0335 + d * 0.05 + (cuff ? 0.003 + 0.0011 * Math.cos(k * TAU / 2) : 0) + fold * (1 + Math.sin(a * 2)); return c.clone().addScaledVector(frames.normals[i]!, Math.cos(a) * r).addScaledVector(frames.binormals[i]!, Math.sin(a) * r * 0.92); }));
  }
  const tube: number[] = [], where: [number, number][] = [];
  for (let i = 0; i < RINGS; i++) for (let k = 0; k < SEG; k++) { const [a, b, c, d] = [pts[i]![k]!, pts[i]![(k + 1) % SEG]!, pts[i + 1]![k]!, pts[i + 1]![(k + 1) % SEG]!]; for (const v of [a, c, b, b, c, d]) tube.push(v.x, v.y, v.z); for (const [q, w] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) where.push([Math.round(((k + q!) / SEG) * 255), Math.round(((i + w!) / RINGS) * 255)]); }
  const sleeve = toCreasedNormals(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(tube), 3)), 1.2), sp = sleeve.getAttribute('position'), sn = sleeve.getAttribute('normal');
  // Se le facce guardano dentro, si girano.
  const out0 = new Vector3().fromBufferAttribute(sn, 0).dot(new Vector3().fromBufferAttribute(sp, 0).sub(path.getPointAt(0))) > 0 ? 1 : -1;
  const n = h.index.length + sp.count, o: HandPack = { n, position: new Int16Array(n * 4), normal: new Int8Array(n * 4), position2: new Int16Array(n * 4), normal2: new Int8Array(n * 4), tint: new Uint8Array(n * 4), kind: new Uint8Array(n * 4) };
  const face = new Float32Array(9), a = new Vector3(), b = new Vector3(), c = new Vector3(), S = (v: number) => Math.round(v * UNITS), N = (v: number) => Math.round(v * 127);
  for (let t = 0; t < h.index.length; t += 3) {
    [a, b, c].forEach((v, k) => v.fromArray(h.rest, h.index[t + k]! * 3));
    b.sub(a); c.sub(a); b.cross(c).toArray(face, 0);
    for (let k = 0; k < 3; k++) {
      const i = h.index[t + k]! * 3, at = (t + k) * 4;
      for (let j = 0; j < 3; j++) { o.position[at + j] = S(h.position[0]![i + j]!); o.position2[at + j] = S(h.position[1]![i + j]!); o.normal[at + j] = N(h.normal[0]![i + j]!); o.normal2[at + j] = N(h.normal[1]![i + j]!); }
      // Il palmo e l'interno delle dita prendono meno luce.
      o.tint.set([150, 124, 98, Math.round(255 * (0.62 + 0.38 * Math.min(1, Math.max(0, h.normal[0]![i + 1]! * 0.7 + 0.6))))], at);
      o.kind.set([MAT.cuoio + axisOf(face, 0) * 16, 0, 0, 0], at);
    }
  }
  for (let i = 0; i < sp.count; i++) {
    const t = i - (i % 3), at = (h.index.length + (out0 > 0 ? i : t + (2 - (i % 3)))) * 4;
    a.fromBufferAttribute(sp, t); b.fromBufferAttribute(sp, t + 1).sub(a); c.fromBufferAttribute(sp, t + 2).sub(a); b.cross(c).toArray(face, 0);
    for (let j = 0; j < 3; j++) { o.position[at + j] = o.position2[at + j] = S(sp.getComponent(i, j)); o.normal[at + j] = o.normal2[at + j] = N(sn.getComponent(i, j) * out0); }
    // Bianco: il colore della squadra arriva in gioco.
    o.tint.set([255, 255, 255, 235], at);
    o.kind.set([MAT.maglia + axisOf(face, 0) * 16, where[i]![0], where[i]![1], 0], at);
  }
  return o;
}
