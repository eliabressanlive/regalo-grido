// Banco delle armi: le fotografa al fianco, in mira, allo sparo e lungo la ricarica, senza server né partita.
// Uso: node scripts/banco.ts <cartella> [arma ...]
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { CHROME, Page } from './browser.ts';

const out = process.argv[2] ?? 'dist/banco', only = process.argv.slice(3), PORT = 18_190;
mkdirSync(out, { recursive: true });
const armi = JSON.parse(readFileSync('config/armi.json', 'utf8')) as { id: string }[], ids = armi.map((a) => a.id);
const js = await build({
  stdin: { resolveDir: 'packages/client', loader: 'ts', contents: `
    import { Matrix4, Vector3, WebGLRenderer } from 'three';
    import { Hands } from './arma.ts';
    import { loadArt } from './materia.ts';
    import { P, PLAYER_WORDS } from '../sim/sim.ts';
    const armi = ${JSON.stringify(armi)}, W = 420, H = 300;
    const r = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W * 4, H * 3); r.autoClear = false; document.body.append(r.domElement); r.setScissorTest(true); r.setClearColor('#39444d');
    const art = await loadArt(), world = new Matrix4().makeRotationY(0.6), light = { level: 0.75, warm: 0.5, dir: new Vector3(-0.7, 0.3, -0.6).normalize() };
    window.prova = { foglio: (id) => {
      const k = armi.findIndex((a) => a.id === id), w = armi[k], buf = new ArrayBuffer(PLAYER_WORDS * 4), f = new Float32Array(buf), u = new Uint32Array(buf);
      const shots = [['fianco'], ['mira', 1], ['sparo', 0, 0.004], ['sparo +60 ms', 0, 0.06], ['mira, sparo', 1, 0.02], ...[0.14, 0.28, 0.44, 0.56, 0.68, 0.78, 0.9].map((t) => ['ricarica ' + t, 0, 0, t])];
      shots.forEach(([name, aim = 0, since = 0, rel = 0], i) => {
        const h = new Hands(armi.map((a) => a.id), false, art); h.camera.aspect = W / H; h.camera.updateProjectionMatrix();
        u[P.weapon] = k + 1; u[P.mag] = w.caricatore; f[P.aim] = aim; f[P.reload] = 0; u[P.alive] = 1;
        const go = (dt) => h.update(dt, f, u, 0, w, 0.7, 0, 0, light, world);
        for (let q = 0; q < 30; q++) go(1 / 60);
        if (since) { h.fired(k, aim); for (let t = 0; t < since - 1e-6; t += 0.004) go(Math.min(0.004, since - t)); }
        if (rel) for (let t = 0.001; t <= rel; t += 0.008) { f[P.reload] = w.ricarica * (1 - t); go(0.008 * w.ricarica); }
        const x = (i % 4) * W, y = (2 - Math.floor(i / 4)) * H; r.setViewport(x, y, W, H); r.setScissor(x, y, W, H); r.clear(); r.render(h.scene, h.camera);
        const d = document.createElement('div'); d.textContent = id + ', ' + name; d.className = 'n'; d.style.cssText = 'position:absolute;color:#fff;font:13px sans-serif;left:' + (x + 8) + 'px;top:' + (Math.floor(i / 4) * H + 6) + 'px'; document.body.append(d);
      });
    } };` },
  bundle: true, write: false, format: 'esm', target: 'es2023',
});
const http = createServer((q, s) => {
  const u = q.url ?? '/';
  if (u === '/') s.setHeader('content-type', 'text/html').end('<meta charset="utf-8"><body style="margin:0;background:#000"><script type="module" src="/banco.js"></script>');
  else if (u === '/banco.js') s.setHeader('content-type', 'text/javascript').end(js.outputFiles[0]!.contents);
  else if (/^\/[a-z]+\.(bin|webp)$/.test(u)) s.end(readFileSync(join('dist', u))); else s.writeHead(404).end();
}).listen(PORT, '127.0.0.1');
const page = await new Page().open(CHROME!, 1680, 900);
try {
  await page.load(`http://127.0.0.1:${PORT}/`);
  for (const id of only.length ? only : ids) {
    await page.js(`document.querySelectorAll('.n').forEach((n) => n.remove()); prova.foglio('${id}')`);
    await page.shot(join(out, `${id}.jpg`));
  }
  if (page.errors.length) console.log(page.errors.slice(0, 5)); else console.log('banco: nessun errore in console');
} finally { await page.close(); http.close(); http.closeAllConnections(); }
