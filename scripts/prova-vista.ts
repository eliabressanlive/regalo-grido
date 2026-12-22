// Le stanze disegnate sono tutte quelle che si vedono? Confronta la ricerca veloce del client con una completa, senza scorciatoie.
// Uso: node scripts/prova-vista.ts [viste]
import assert from 'node:assert/strict';
import { Sightlines } from '../packages/client/vista.ts';
import { buildMap } from '../packages/sim/mappa.ts';
import { loadConfig } from '../packages/server/config.ts';

const N = Number(process.argv[2] ?? 20_000), FULL = Math.PI * 2;
const map = buildMap(loadConfig().mappa), fast = new Sightlines(map), seen = new Uint8Array(map.rooms.length);
let pass = new Uint8Array(map.gates.length);

function look(room: number, x: number, z: number, from: number, to: number, depth: number): void {
  seen[room] = 1;
  if (depth > 8) return;
  for (const p of map.portals) {
    const next = p.a === room ? p.b : p.b === room ? p.a : -1;
    if (next < 0 || (p.gate >= 0 && !pass[p.gate])) continue;
    let a = from, b = to;
    if (x < p.x1 - 0.5 || x > p.x2 + 0.5 || z < p.z1 - 0.5 || z > p.z2 + 0.5) {
      const corners = [[p.x1, p.z1], [p.x2, p.z2], ...(p.up ? [[p.x1, p.z2], [p.x2, p.z1]] : [])] as [number, number][];
      const at = corners.map(([px, pz]) => Math.atan2(x - px, z - pz)), rel = at.map((q) => q - at[0]! - Math.round((q - at[0]!) / FULL) * FULL);
      const low = at[0]! + Math.min(...rel) - 0.02, high = at[0]! + Math.max(...rel) + 0.02;
      // Tutte le posizioni del varco che toccano il cono, un giro alla volta.
      const hits = [-2, -1, 0, 1, 2].map((k) => [Math.max(from, low + k * FULL), Math.min(to, high + k * FULL)] as const).filter(([p1, p2]) => p1 < p2);
      if (!hits.length) continue;
      a = Math.min(...hits.map((h) => h[0]));
      b = Math.max(...hits.map((h) => h[1]));
    }
    look(next, x, z, a, b, depth + 1);
  }
}

const live = map.rooms.map((r, i) => [r, i] as const).filter(([r]) => r.over < 0);
let missing = 0, extra = 0, all = 0;
for (let n = 0; n < N; n++) {
  if (n % 50 === 0) pass = pass.map(() => Number(Math.random() < (n % 100 ? 0.5 : 1)));
  const [r, i] = live[n % live.length]!, x = r.x1 + Math.random() * (r.x2 - r.x1), z = r.z1 + Math.random() * (r.z2 - r.z1);
  const yaw = Math.random() * 7 - 3.5, half = n % 5 ? 0.85 : Math.PI; // ogni tanto si guarda in su o in giù: si vede tutto intorno
  seen.fill(0);
  look(i, x, z, yaw - half, yaw + half, 0);
  fast.look(i, x, z, yaw - half, yaw + half, pass);
  for (let k = 0; k < seen.length; k++) { all += seen[k]!; if (seen[k]! > fast.seen[k]!) missing++; else if (seen[k]! < fast.seen[k]!) extra++; }
}
console.log(`${N} viste, ${all} stanze visibili: ${missing} mancanti, ${extra} di troppo`);
assert.ok(missing <= all / 10_000, 'stanze visibili non disegnate');
