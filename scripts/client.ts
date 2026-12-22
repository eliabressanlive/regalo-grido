// Solo client e sede, senza Rust né armi: per i ritocchi alla grafica bastano pochi secondi.
import { readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { buildMap } from '../packages/sim/mappa.ts';
import { buildRooms } from './stanze.ts';

await build({ entryPoints: ['packages/client/main.ts'], outfile: 'dist/client.js', bundle: true, minify: true, format: 'esm', target: 'es2023', legalComments: 'eof' });
const { bytes, report } = buildRooms(buildMap(JSON.parse(readFileSync('config/mappa.json', 'utf8'))));
writeFileSync('dist/stanze.bin', bytes);
console.log(report.length ? report.join('\n') : `sede ${(bytes.length / 1e6).toFixed(1)} MB, arredi a posto`);
