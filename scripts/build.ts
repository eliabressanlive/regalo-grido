// Costruisce dist/: core WASM ottimizzato, client in un solo file, pagina.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { build } from 'esbuild';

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

const kb = (f: string) => `${(statSync(f).size / 1024).toFixed(1)} KB`;
console.log(`sim.wasm ${kb('dist/sim.wasm')}, client.js ${kb('dist/client.js')}`);
