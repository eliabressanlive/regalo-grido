// Costruisce dist/: core WASM ottimizzato, client in un solo file, pagina.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { build } from 'esbuild';
import { buildMap } from '../packages/sim/mappa.ts';
import { forge, FORMS, glove } from './forme.ts';
import { buildRooms } from './stanze.ts';

process.chdir(join(import.meta.dirname, '..'));
mkdirSync('dist', { recursive: true });
// rustup aggiorna il PATH solo nei terminali nuovi: qui funziona anche in quelli già aperti.
const env = { ...process.env, PATH: `${process.env.PATH}${delimiter}${join(homedir(), '.cargo', 'bin')}` };

execFileSync('cargo', ['build', '--release', '--quiet', '--target', 'wasm32-unknown-unknown', '--manifest-path', 'crates/sim/Cargo.toml'], { stdio: 'inherit', env });
execFileSync(process.execPath, [
  'node_modules/binaryen/bin/wasm-opt', '-O3', '--strip-debug', '--strip-producers',
  'crates/sim/target/wasm32-unknown-unknown/release/sim.wasm', '-o', 'dist/sim.wasm',
], { stdio: 'inherit' });
await build({
  entryPoints: ['packages/client/main.ts'], outfile: 'dist/client.js',
  bundle: true, minify: true, format: 'esm', target: 'es2023', legalComments: 'eof',
});
copyFileSync('packages/client/index.html', 'dist/index.html');
for (const f of ['superfici.webp', 'effetti.webp', 'suoni.bin', 'brinati.bin', 'brinati.webp', 'skin.bin', 'skin.webp', 'stanze-0.webp', 'stanze-1.webp', 'oggetti.webp', 'ritagli.webp', 'menu-testata.webp', 'menu-brina.webp', 'menu-fine.webp']) copyFileSync(`assets/${f}`, `dist/${f}`);

// Armi e mani in un file solo: intestazione JSON, poi per ognuna posizioni, normali, tinta e materiale.
const raw = readFileSync('assets/mani.bin'), cut = (at: number, n: number) => new Int16Array(raw.buffer.slice(raw.byteOffset + at, raw.byteOffset + at + n * 2));
let at = 16;
const hands = [0, 1].map((k) => {
  const v = raw.readUInt32LE(k * 8) * 3, n = raw.readUInt32LE(k * 8 + 4);
  const take = (div: number) => { const a = Float32Array.from(cut(at, v), (q) => q / div); at += v * 2; return a; };
  const position = [take(65536), take(65536)], normal = [take(32767), take(32767)], rest = take(65536), index = new Uint16Array(cut(at, n).buffer);
  at += n * 2;
  return { nome: k ? 'sinistra' : 'destra', pack: glove({ position, normal, rest, index }, k ? [0.1, 0.12, 1] : [0.62, 0.05, 1]) };
});
const guns = FORMS.map((nome) => ({ nome, pack: forge(nome) }));
const head = Buffer.from(JSON.stringify({ forme: guns.map((g) => [g.nome, g.pack.n]), mani: hands.map((g) => [g.nome, g.pack.n]) }));
const size = Buffer.alloc(4), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
size.writeUInt32LE(head.length + pad.length);
const bytes = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
writeFileSync('dist/armi.bin', Buffer.concat([size, head, pad, ...guns.flatMap(({ pack: p }) => [p.position, p.normal, p.tint, p.kind].map(bytes)), ...hands.flatMap(({ pack: p }) => [p.position, p.normal, p.tint, p.kind, p.position2, p.normal2].map(bytes))]));

// La sede: muri, stanze, varchi e mappa del suolo, dalla stessa mappa che usa il gioco.
const { bytes: site, report } = buildRooms(buildMap(JSON.parse(readFileSync('config/mappa.json', 'utf8'))));
if (report.length) throw new Error(`arredi fuori posto:\n${report.join('\n')}`);
writeFileSync('dist/stanze.bin', site);

const kb = (f: string) => `${(statSync(f).size / 1024).toFixed(1)} KB`;
console.log(`sim.wasm ${kb('dist/sim.wasm')}, client.js ${kb('dist/client.js')}, armi.bin ${kb('dist/armi.bin')}, stanze.bin ${kb('dist/stanze.bin')}`);
