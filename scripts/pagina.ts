// Il client in un solo file, due volte: quello che si gioca e quello delle prove, con i comandi per guidarlo da fuori.
// Con quei comandi si barerebbe dalla console del browser: il server dà il secondo solo con PROVE attivo.
import { build } from 'esbuild';

export async function buildClient(): Promise<void> {
  await Promise.all(([['dist/client.js', 'false'], ['dist/client-prove.js', 'true']] as const).map(([outfile, prove]) => build({
    entryPoints: ['packages/client/main.ts'], outfile, define: { PROVE: prove },
    bundle: true, minify: true, format: 'esm', target: 'es2023', legalComments: 'eof',
  })));
}
