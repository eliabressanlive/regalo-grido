// Solo client e sede, senza Rust né armi: per i ritocchi alla grafica bastano pochi secondi.
import { readFileSync, writeFileSync } from 'node:fs';
import { buildMap } from '../packages/sim/mappa.ts';
import { buildClient } from './pagina.ts';
import { buildRooms } from './stanze.ts';

await buildClient();
const { bytes, report } = buildRooms(buildMap(JSON.parse(readFileSync('config/mappa.json', 'utf8'))));
writeFileSync('dist/stanze.bin', bytes);
console.log(report.length ? report.join('\n') : `sede ${(bytes.length / 1e6).toFixed(1)} MB, arredi a posto`);
