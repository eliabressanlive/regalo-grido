// Mette in posa le mani CC0 e le riduce a due pose per mano, senza ossa: in gioco basta mescolarle.
import { readFileSync } from 'node:fs';
import { Bone, Matrix4, Quaternion, SkinnedMesh, Vector3 } from 'three';

/** Gradi di piega per falange (nocca, mezzo, punta) di indice, medio, anulare, mignolo; poi il pollice. */
interface Pose { dita: [number, number, number][]; pollice: { gira: number; chiudi: number; piega: number } }
export const POSES: Record<'grilletto' | 'premuto' | 'sostegno' | 'presa', Pose> = {
  // Destra: tre dita chiuse sul calcio, indice disteso lungo il ponticello.
  grilletto: { dita: [[22, 18, 10], [62, 62, 38], [66, 62, 38], [68, 60, 36]], pollice: { gira: 20, chiudi: 26, piega: 24 } },
  premuto: { dita: [[34, 52, 26], [64, 64, 40], [68, 64, 40], [70, 62, 38]], pollice: { gira: 20, chiudi: 28, piega: 28 } },
  // Sinistra: palmo in su sotto la canna, dita che risalgono di lato.
  sostegno: { dita: [[34, 40, 22], [38, 42, 24], [42, 44, 24], [46, 44, 24]], pollice: { gira: 6, chiudi: 4, piega: 10 } },
  presa: { dita: [[40, 30, 14], [44, 32, 16], [50, 36, 18], [56, 40, 20]], pollice: { gira: 34, chiudi: 24, piega: 14 } },
};
const FINGERS = ['index', 'middle', 'ring', 'pinky'];

export interface Hand { position: Float32Array[]; normal: Float32Array[]; rest: Float32Array; index: Uint16Array }

/** `side`: R o L. Sistema della mano: dita verso -Z, dorso verso +Y, origine al centro del pugno. Metri. */
export async function bakeHand(file: string, side: 'R' | 'L', poses: Pose[]): Promise<Hand> {
  Object.assign(globalThis, { window: globalThis, self: globalThis, document: { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) } });
  const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
  const b = readFileSync(file);
  const load = () => {
    const o = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
    o.updateMatrixWorld(true);
    let mesh!: SkinnedMesh;
    o.traverse((n) => { if (n instanceof SkinnedMesh) mesh = n; });
    const bones = new Map<string, Bone>();
    o.traverse((n) => { if (n instanceof Bone) bones.set(n.name, n); });
    return { o, mesh, bones };
  };
  const at = (n: Bone) => new Vector3().setFromMatrixPosition(n.matrixWorld);
  const frameOf = (bones: Map<string, Bone>) => {
    const w = at(bones.get(`hand${side}`)!), m = at(bones.get(`f_middle01${side}`)!), i = at(bones.get(`f_index01${side}`)!), p = at(bones.get(`f_pinky01${side}`)!);
    const z = w.clone().sub(m).normalize();
    const x = (side === 'R' ? p.clone().sub(i) : i.clone().sub(p)); x.addScaledVector(z, -x.dot(z)).normalize();
    const y = z.clone().cross(x);
    const o = w.clone().addScaledVector(z, -0.078).addScaledVector(y, -0.034);
    return { x, y, z, inv: new Matrix4().makeBasis(x, y, z).setPosition(o).invert() };
  };

  const first = load(), pos = first.mesh.geometry.getAttribute('position'), sIdx = first.mesh.geometry.getAttribute('skinIndex'), sW = first.mesh.geometry.getAttribute('skinWeight');
  const inHand = new Set<number>();
  first.mesh.skeleton.bones.forEach((n, k) => { for (let q: any = n; q; q = q.parent) if (q.name === `hand${side}`) inHand.add(k); });
  // I vertici ripetuti si fondono: normali morbide e metà dei dati.
  const ids = new Map<string, number>(), from: number[] = [], index: number[] = [];
  for (let t = 0; t < pos.count; t += 3) {
    let inside = true;
    for (let k = 0; k < 3; k++) { let s = 0; for (let j = 0; j < 4; j++) if (inHand.has(sIdx.getComponent(t + k, j))) s += sW.getComponent(t + k, j); if (s < 0.45) inside = false; }
    if (!inside) continue;
    for (let k = 0; k < 3; k++) {
      const key = [pos.getX(t + k), pos.getY(t + k), pos.getZ(t + k)].map((v) => v.toFixed(5)).join();
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, id = from.length); from.push(t + k); }
      index.push(id);
    }
  }
  const skin = (r: ReturnType<typeof load>, inv: Matrix4) => {
    r.o.updateMatrixWorld(true);
    r.mesh.skeleton.update();
    const out = new Float32Array(from.length * 3), v = new Vector3();
    from.forEach((src, k) => { v.fromBufferAttribute(pos, src); r.mesh.applyBoneTransform(src, v); v.applyMatrix4(r.mesh.matrixWorld).applyMatrix4(inv).toArray(out, k * 3); });
    return out;
  };
  const rest = skin(first, frameOf(first.bones).inv);
  const position: Float32Array[] = [], normal: Float32Array[] = [];
  for (const pose of poses) {
    const r = load(), f = frameOf(r.bones);
    const turn = (name: string, axis: Vector3, deg: number) => {
      const n = r.bones.get(name)!, q = new Quaternion().setFromAxisAngle(axis, (deg * Math.PI) / 180);
      const pq = n.parent!.getWorldQuaternion(new Quaternion());
      n.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
      n.updateMatrixWorld(true);
    };
    pose.dita.forEach((bend, i) => bend.forEach((deg, j) => turn(`f_${FINGERS[i]}0${j + 1}${side}`, f.x, -deg)));
    const s = side === 'R' ? 1 : -1, tip = at(r.bones.get(`thumb03${side}`)!).sub(at(r.bones.get(`thumb01${side}`)!)).normalize();
    turn(`thumb01${side}`, f.z, s * pose.pollice.gira);
    turn(`thumb01${side}`, f.y, -s * pose.pollice.chiudi);
    const hinge = tip.clone().cross(f.y).normalize().multiplyScalar(s);
    turn(`thumb02${side}`, hinge.cross(tip).normalize(), -s * pose.pollice.piega);
    turn(`thumb03${side}`, f.y, -s * pose.pollice.piega);
    const p = skin(r, f.inv), n = new Float32Array(p.length), a = new Vector3(), b2 = new Vector3(), c = new Vector3();
    for (let t = 0; t < index.length; t += 3) {
      const [i, j, k] = [index[t]! * 3, index[t + 1]! * 3, index[t + 2]! * 3];
      a.fromArray(p, i); b2.fromArray(p, j).sub(a); c.fromArray(p, k).sub(a); b2.cross(c);
      for (const q of [i, j, k]) { n[q]! += b2.x; n[q + 1]! += b2.y; n[q + 2]! += b2.z; }
    }
    for (let i = 0; i < n.length; i += 3) {
      a.fromArray(n, i).normalize().toArray(n, i);
      for (let k = 0; k < 3; k++) p[i + k]! += n[i + k]! * 0.0016; // spessore del guanto
    }
    position.push(p); normal.push(n);
  }
  return { position, normal, rest, index: new Uint16Array(index) };
}
