// Riduce le superfici e gli oggetti CC0 delle stanze (elenco in ASSETS.md) ai file di assets/.
// Serve solo per rifarli: node scripts/risorse-stanze.ts <cartella stanze> <cartella armi>
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Matrix4, Quaternion, Vector3, Matrix3 } from 'three';
// @ts-expect-error senza dichiarazioni di tipo
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { CHROME, Page } from './browser.ts';

const [rooms, guns] = process.argv.slice(2) as [string, string];
const data = (p: string) => `data:image/${p.endsWith('png') ? 'png' : 'jpeg'};base64,${readFileSync(p).toString('base64')}`;
const acg = (n: string, d = rooms) => ({ colore: join(d, n, 'x', `${n}_1K-JPG_Color.jpg`), rilievo: join(d, n, 'x', `${n}_1K-JPG_NormalGL.jpg`), ruvido: join(d, n, 'x', `${n}_1K-JPG_Roughness.jpg`), canale: 0 });
const ph = (n: string, d = rooms) => ({ colore: join(d, n, 'Diffuse.jpg'), rilievo: join(d, n, 'nor_gl.jpg'), ruvido: join(d, n, 'arm.jpg'), canale: 1 });
const DIRT = 'SurfaceImperfections012/x/SurfaceImperfections012_1K-JPG_', SMEAR = 'Smear002/x/Smear002_1K-JPG_';
/** Nell'ordine degli strati `SUP` di scripts/pezzi.ts. */
const LAYERS = [
  acg('Carpet012'), acg('Carpet004'), acg('Terrazzo005'), acg('Tiles133D'), acg('OfficeCeiling001'), acg('Concrete034'), ph('worn_concrete_floor'), ph('worn_tile_floor'), ph('herringbone_parquet'),
  ph('old_linoleum_flooring_01'), ph('rubber_tiles'), ph('laminate_floor_02'), acg('DiamondPlate008C'), acg('Ice003'), acg('Cardboard004'), acg('Fabric028'), ph('pine_bark'), ph('snow_02'), ph('velour_velvet'),
  ph('quatrefoil_jacquard_fabric'), { colore: join(rooms, `${DIRT}Opacity.jpg`), rilievo: join(rooms, `${SMEAR}NormalGL.jpg`), ruvido: join(rooms, `${SMEAR}Roughness.jpg`), canale: 0 },
  acg('PaintedMetal004', guns), acg('Metal027', guns), ph('rusty_painted_metal', guns), ph('black_walnut_veneer_01', guns), ph('concrete_floor_worn_001'),
];
const N = 512, PER = 13;

const page = await new Page().open(CHROME!, 400, 300), blank = join(tmpdir(), 'regalo-grido-risorse.html');
writeFileSync(blank, '<script>window.prova={}</script>');
await page.load(`file:///${blank.replaceAll('\\', '/')}`);
await page.js(`window.N = ${N};
window.px = async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, N, N); return g.getImageData(0, 0, N, N).data; };
window.make = (w, h) => { window.sheet = new OffscreenCanvas(N * w, N * h); window.sg = sheet.getContext('2d'); return 0; };
window.put = (col, row, f) => { const o = new ImageData(N, N); for (let i = 0; i < o.data.length; i += 4) { const v = f(i); for (let j = 0; j < 3; j++) o.data[i + j] = Array.isArray(v) ? v[j] : v; o.data[i + 3] = 255; } sg.putImageData(o, col * N, row * N); };
window.b64 = async (q) => { const b = await sheet.convertToBlob({ type: 'image/webp', quality: q }), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 30000) s += String.fromCharCode(...u.subarray(i, i + 30000)); return btoa(s); }; 0`);

// ---- Superfici: colore, normale x, normale y, ruvidità, una colonna per ciascuna ----
for (let s = 0; s * PER < LAYERS.length; s++) {
  const list = LAYERS.slice(s * PER, (s + 1) * PER);
  await page.js(`make(4, ${list.length})`);
  for (const [k, l] of list.entries()) await page.js(`(async () => {
    const [c, r, q] = await Promise.all([px('${data(l.colore)}'), px('${data(l.rilievo)}'), px('${data(l.ruvido)}')]);
    put(0, ${k}, (i) => [c[i], c[i + 1], c[i + 2]]); put(1, ${k}, (i) => r[i]); put(2, ${k}, (i) => r[i + 1]); put(3, ${k}, (i) => q[i + ${l.canale}]);
  })()`);
  writeFileSync(`assets/stanze-${s}.webp`, Buffer.from(await page.js('b64(0.8)'), 'base64'));
}

// ---- Oggetti: forme alleggerite, una pagina di trama per materiale ----
interface Want { id: string; tri: number; nodi?: RegExp; salta?: RegExp; file?: string }
const WANT: Want[] = [
  { id: 'SchoolChair_01', tri: 520 }, { id: 'modern_arm_chair_01', tri: 1100 }, { id: 'sofa_02', tri: 1500 }, { id: 'worn_metal_rack', tri: 760 }, { id: 'WetFloorSign_01', tri: 228 },
  { id: 'vintage_microwave', tri: 700, salta: /glass/ }, { id: 'trashbag', tri: 520 }, { id: 'garden_gnome', tri: 1100 }, { id: 'boombox', tri: 900 }, { id: 'valigia', file: 'vintage_suitcase', tri: 900 },
  { id: 'hand_truck', tri: 900 }, { id: 'wooden_crate_02', tri: 500 }, { id: 'metal_toolbox', tri: 1000 }, { id: 'retro_multimeter', tri: 700, salta: /glass/ }, { id: 'projector_screen', tri: 900 },
  { id: 'Rockingchair_01', tri: 1200 }, { id: 'cardboard_box_01', tri: 420 }, { id: 'korean_fire_extinguisher_01', tri: 800, salta: /glass|paper/ }, { id: 'industrial_storage_cart', tri: 1300 },
  { id: 'wooden_ladder', tri: 700 }, { id: 'rubber_boots', tri: 700, nodi: /boots_[lr]$/ }, { id: 'Television_01', tri: 700 }, { id: 'tea_set_01', tri: 1900 },
];
await MeshoptSimplifier.ready;
const skins: { colore: string; arm: string }[] = [], models: { id: string; v: number; t: number; pelle: number[]; parti: number[] }[] = [], chunks: Buffer[] = [];
for (const w of WANT) {
  const name = w.file ?? w.id, dir = join(rooms, name), g = JSON.parse(readFileSync(join(dir, `${name}.gltf`), 'utf8'));
  const bins = g.buffers.map((b: any) => readFileSync(join(dir, b.uri))) as Buffer[];
  const read = (n: number): Float32Array | Uint32Array => {
    const a = g.accessors[n], v = g.bufferViews[a.bufferView], size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as 'VEC3'], b = bins[v.buffer]!, at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const bytes = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType as 5126]!, step = v.byteStride ?? bytes * size, out = a.componentType === 5126 ? new Float32Array(a.count * size) : new Uint32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) { const o = at + i * step + k * bytes; out[i * size + k] = bytes === 4 ? (a.componentType === 5126 ? b.readFloatLE(o) : b.readUInt32LE(o)) : bytes === 2 ? b.readUInt16LE(o) : b[o]!; }
    return out;
  };
  // Per materiale: vertici saldati di tutti i nodi, già nella posizione finale.
  const mats = new Map<number, { pos: number[]; nor: number[]; uv: number[]; idx: number[]; seen: Map<string, number> }>();
  const walk = (n: number, up: Matrix4): void => {
    const q = g.nodes[n], m = up.clone().multiply(q.matrix ? new Matrix4().fromArray(q.matrix) : new Matrix4().compose(new Vector3(...(q.translation ?? [0, 0, 0])), new Quaternion(...(q.rotation ?? [0, 0, 0, 1])), new Vector3(...(q.scale ?? [1, 1, 1]))));
    if (q.mesh !== undefined && (!w.nodi || w.nodi.test(q.name))) for (const p of g.meshes[q.mesh].primitives) {
      if (w.salta?.test(g.materials[p.material].name)) continue;
      let o = mats.get(p.material); if (!o) mats.set(p.material, o = { pos: [], nor: [], uv: [], idx: [], seen: new Map() });
      const P = read(p.attributes.POSITION), Q = read(p.attributes.NORMAL), U = read(p.attributes.TEXCOORD_0), I = read(p.indices), nm = new Matrix3().getNormalMatrix(m), v = new Vector3(), k = new Vector3();
      for (const i of I) {
        v.fromArray(P, i * 3).applyMatrix4(m); k.fromArray(Q, i * 3).applyMatrix3(nm).normalize();
        const key = [v.x, v.y, v.z].map((c) => c.toFixed(4)).join() + '|' + [k.x, k.y, k.z].map((c) => c.toFixed(1)).join() + '|' + U[i * 2]!.toFixed(3) + ',' + U[i * 2 + 1]!.toFixed(3);
        let at = o.seen.get(key);
        if (at === undefined) { o.seen.set(key, at = o.pos.length / 3); o.pos.push(v.x, v.y, v.z); o.nor.push(k.x, k.y, k.z); o.uv.push(U[i * 2]!, U[i * 2 + 1]!); }
        o.idx.push(at);
      }
    }
    for (const c of q.children ?? []) walk(c, m);
  };
  for (const n of g.scenes[g.scene ?? 0].nodes) walk(n, new Matrix4());
  const all = [...mats.values()].reduce((s, o) => s + o.idx.length / 3, 0), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], pelle: number[] = [], parti: number[] = [];
  for (const [m, o] of mats) {
    const target = Math.max(60, Math.round((w.tri * o.idx.length) / 3 / all)) * 3, P = new Float32Array(o.pos), attr = new Float32Array(o.pos.length / 3 * 5);
    for (let i = 0; i < P.length / 3; i++) { attr.set(o.nor.slice(i * 3, i * 3 + 3), i * 5); attr.set(o.uv.slice(i * 2, i * 2 + 2), i * 5 + 3); }
    let I = new Uint32Array(o.idx);
    if (I.length > target) [I] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, attr, 5, [0.12, 0.12, 0.12, 0.6, 0.6], null, target, 0.2, []) as [Uint32Array<ArrayBuffer>, number];
    if (I.length > target * 1.5) [I] = MeshoptSimplifier.simplifySloppy(I, P, 3, null, Math.round(target * 1.2 / 3) * 3, 0.1) as [Uint32Array<ArrayBuffer>, number];
    const to = new Map<number, number>(), mat = g.materials[m], tex = (t: any) => join(dir, g.images[g.textures[t.index].source].uri), pbr = mat.pbrMetallicRoughness;
    for (const i of I) { let n = to.get(i); if (n === undefined) { to.set(i, n = pos.length / 3); pos.push(...P.subarray(i * 3, i * 3 + 3)); nor.push(...o.nor.slice(i * 3, i * 3 + 3)); uv.push(o.uv[i * 2]!, o.uv[i * 2 + 1]!); } idx.push(n); }
    pelle.push(skins.push({ colore: tex(pbr.baseColorTexture), arm: tex(pbr.metallicRoughnessTexture) }) - 1); parti.push(idx.length);
  }
  const lo = [0, 1, 2].map((k) => Math.min(...pos.filter((_, i) => i % 3 === k))), hi = [0, 1, 2].map((k) => Math.max(...pos.filter((_, i) => i % 3 === k)));
  // In piedi sul pavimento e centrato.
  for (let i = 0; i < pos.length; i += 3) { pos[i]! -= (lo[0]! + hi[0]!) / 2; pos[i + 1]! -= lo[1]!; pos[i + 2]! -= (lo[2]! + hi[2]!) / 2; }
  models.push({ id: w.id, v: pos.length / 3, t: idx.length / 3, pelle, parti });
  chunks.push(...[new Float32Array(pos), new Float32Array(nor), new Float32Array(uv), new Uint32Array(idx)].map((a) => Buffer.from(a.buffer)));
  console.log(w.id, `${all} → ${idx.length / 3} triangoli, ${pos.length / 3} vertici, ${[0, 1, 2].map((k) => (hi[k]! - lo[k]!).toFixed(2)).join(' × ')} m, uv ${Math.min(...uv).toFixed(2)}…${Math.max(...uv).toFixed(2)}`);
}
const head = Buffer.from(JSON.stringify(models)), size = Buffer.alloc(4), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
size.writeUInt32LE(head.length + pad.length);
writeFileSync('assets/oggetti.bin', Buffer.concat([size, head, pad, ...chunks]));
await page.js(`make(2, ${skins.length})`);
for (const [k, s] of skins.entries()) await page.js(`(async () => { const [c, a] = await Promise.all([px('${data(s.colore)}'), px('${data(s.arm)}')]); put(0, ${k}, (i) => [0, 1, 2].map((j) => c[i + j] * (.35 + .65 * a[i] / 255))); put(1, ${k}, (i) => a[i + 1] * (1 - .35 * a[i + 2] / 255)); })()`);
writeFileSync('assets/oggetti.webp', Buffer.from(await page.js('b64(0.8)'), 'base64'));
console.log(LAYERS.length, 'superfici,', skins.length, 'pagine di oggetti');
await page.close();
