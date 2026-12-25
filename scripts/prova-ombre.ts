// Verifica automatica su frame WebGL reali della resa grafica:
// 1) Ombre prospettiche sui vetri esterni (scala esatta con la distanza dal vetro e dal faro, penombra progressiva, spostamento laterale, assenza dietro la luce)
// 2) Ombre prospettiche sui vetri interni (dal neon della stanza adiacente, accesa vs spenta)
// 3) Atmosfera più cupa ma giocabile, contrasto della torcia/faro interno e differenza di leggibilità tra Brinati e Deathmatch.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import ndc from 'node-datachannel';
import { LIFE, M, MAX_ENEMIES, P, PLAYER_WORDS, ST } from '../packages/sim/sim.ts';
import { startServer } from '../packages/server/server.ts';
import { CHROME, LAN_IP, Page, sleep } from './browser.ts';

const ok = (msg: string) => console.log(`  OK  ${msg}`);
assert.ok(CHROME && LAN_IP, 'servono Chrome e un IP locale attivo');

const PORT = 18_135;
const url = (q: string) => `http://${LAN_IP}:${PORT}/?${q}`;

interface FrameMetrics {
  w: number;
  h: number;
  meanLum: number;
  roiLum: number;
  darkArea: number;
  peakShadow: number;
  widthPx: number;
  heightPx: number;
  cx: number;
  cy: number;
  edgeGrad: number;
}

/** Cattura un frame WebGL reale come PNG e lo salva in pagina su un canvas 2D per analisi pixel esatte. */
async function grabPng(page: Page, saveJpg?: string): Promise<string> {
  const b64 = (await page.cmd('Page.captureScreenshot', { format: 'png' })).data as string;
  if (saveJpg) {
    const jpg = (await page.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).data as string;
    writeFileSync(saveJpg, Buffer.from(jpg, 'base64'));
  }
  return b64;
}

/** Calcola la luminanza media su tutta l'immagine e in una ROI normalizzata `[x1, y1, x2, y2]`. */
async function measureLum(page: Page, pngB64: string, roi: [number, number, number, number]): Promise<{ mean: number; roi: number; center: number; edge: number }> {
  return page.js(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${pngB64}';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const lum = (i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    let sum = 0, n = c.width * c.height;
    for (let i = 0; i < d.length; i += 4) sum += lum(i);
    const [rx1, ry1, rx2, ry2] = ${JSON.stringify(roi)};
    const x1 = Math.floor(rx1 * c.width), y1 = Math.floor(ry1 * c.height), x2 = Math.floor(rx2 * c.width), y2 = Math.floor(ry2 * c.height);
    let rSum = 0, rN = 0, cSum = 0, cN = 0, eSum = 0, eN = 0;
    const cx = c.width * 0.5, cy = c.height * 0.5;
    for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) {
      const v = lum((y * c.width + x) * 4);
      rSum += v; rN++;
      const dist = Math.hypot((x - cx) / c.width, (y - cy) / c.height);
      if (dist < 0.09) { cSum += v; cN++; }
      else if (dist > 0.28 && dist < 0.42) { eSum += v; eN++; }
    }
    return { mean: sum / n, roi: rSum / Math.max(1, rN), center: cSum / Math.max(1, cN), edge: eSum / Math.max(1, eN) };
  })()`);
}

/** Confronta un frame con un riferimento senza sagoma nella ROI normalizzata e misura area, larghezza, altezza, centroide e nitidezza del bordo dell'ombra. */
async function measureShadow(page: Page, refB64: string, curB64: string, roi: [number, number, number, number]): Promise<FrameMetrics> {
  return page.js(`(async () => {
    const load = async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    };
    const [ref, cur] = await Promise.all([load(${JSON.stringify(refB64)}), load(${JSON.stringify(curB64)})]);
    const W = cur.w, H = cur.h;
    const lum = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    const [rx1, ry1, rx2, ry2] = ${JSON.stringify(roi)};
    const x1 = Math.floor(rx1 * W), y1 = Math.floor(ry1 * H), x2 = Math.floor(rx2 * W), y2 = Math.floor(ry2 * H);
    const rw = x2 - x1, rh = y2 - y1;
    const sh = new Float32Array(rw * rh), bright = new Float32Array(rw * rh);
    let meanLum = 0, roiLum = 0, darkArea = 0, peakShadow = 0;
    let sumW = 0, sumX = 0, sumY = 0;
    for (let i = 0; i < cur.data.length; i += 4) meanLum += lum(cur.data, i);
    meanLum /= (W * H);

    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const idx = ((y + y1) * W + (x + x1)) * 4;
        const lr = lum(ref.data, idx), lc = lum(cur.data, idx);
        roiLum += lc;
        // Oscuramento relativo robusto anche su vetri cupi
        const s = lr > 0.03 ? Math.max(0, Math.min(1, (lr - lc) / (lr + 0.015))) : 0;
        sh[y * rw + x] = s; bright[y * rw + x] = lr;
        if (s > peakShadow) peakShadow = s;
        if (s > 0.22) {
          darkArea++;
          sumW += s;
          sumX += (x + x1) * s;
          sumY += (y + y1) * s;
        }
      }
    }
    roiLum /= Math.max(1, rw * rh);

    // Larghezza: massimo span orizzontale su una singola riga nella fascia busto/spalle (tollerante a neve/rumore)
    const rowWidths = [];
    let minY = rh, maxY = -1;
    for (let y = 0; y < rh; y++) {
      let minX = rw, maxX = -1, cnt = 0;
      for (let x = 0; x < rw; x++) {
        if (sh[y * rw + x] > 0.22) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          cnt++;
        }
      }
      if (cnt >= 6) {
        rowWidths.push(maxX - minX + 1);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    rowWidths.sort((a, b) => a - b);
    // 80° percentile delle larghezze di riga: stabile rispetto a braccia o rumore isolato
    const widthPx = rowWidths.length ? rowWidths[Math.floor(rowWidths.length * 0.8)] : 0;
    const heightPx = maxY >= minY ? (maxY - minY + 1) : 0;

    // Nitidezza media del bordo orizzontale (gradiente |ds/dx| sui pixel di transizione 0.12..0.60)
    // Sui ferri della finestra l'ombra si interrompe di netto: si salta dove il riferimento ha già uno spigolo suo.
    const bar = (at) => { for (let d = -5; d <= 5; d++) if (Math.abs(bright[at + d + 1] - bright[at + d - 1]) > 0.035) return true; return false; };
    let gradSum = 0, gradN = 0;
    for (let y = 1; y < rh - 1; y++) {
      for (let x = 6; x < rw - 6; x++) {
        const v = sh[y * rw + x];
        if (v > 0.12 && v < 0.62) {
          const gx = Math.abs(sh[y * rw + (x + 2)] - sh[y * rw + (x - 2)]) * 0.25;
          if (gx > 0.004 && !bar(y * rw + x)) { gradSum += gx; gradN++; }
        }
      }
    }
    return {
      w: W, h: H, meanLum, roiLum, darkArea, peakShadow, widthPx, heightPx,
      cx: sumW > 0 ? sumX / sumW : 0,
      cy: sumW > 0 ? sumY / sumW : 0,
      edgeGrad: gradN > 0 ? gradSum / gradN : 0,
    };
  })()`);
}

const server = await startServer({ port: PORT, udpPort: PORT + 1 });
const page = new Page();
let failed = false;
let pinTimer: NodeJS.Timeout | null = null;
const stopPin = () => { if (pinTimer) { clearInterval(pinTimer); pinTimer = null; } };

try {
  await page.open(CHROME);
  // Disattiva lo sfarfallio casuale dei neon/lucine per misure ottiche deterministiche al pixel
  await page.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.enter(url('nome=Ottica&ruolo=prodotto&trasporto=ws'), { crea: true, nomeStanza: 'Test Ombre', modo: 'brinati' });
  await sleep(600);

  const sim = server.sim!;
  const me = await page.js('prova.stato().id');
  const bMe = me * PLAYER_WORDS;
  sim.match[M.god] = 1;
  sim.match[M.toSpawn] = 0;
  sim.matchF[M.timer] = 999; // resta in pausa senza far partire ondate casuali durante le misure ottiche
  // Apri tutta la sede e accendi le zone per poter testare vetri esterni (T5) e interni (T12 -> T4)
  sim.x.open_zones(0xffffffff, 0xffffffff);
  // Blocca il movimento dei nemici per misure ottiche deterministiche al millimetro
  sim.tune('gioco.nemici.lento', 0);
  sim.tune('gioco.nemici.zampognaro', 0);
  sim.tune('gioco.nemici.corsa', 0);

  // Nascondi HUD/pausa così non interferiscono con le misure dei pixel WebGL (usando .hidden si toglie anche #menu-scena)
  await page.js(`(() => {
    document.getElementById('pausa').hidden = true;
    document.getElementById('gioco').style.visibility = 'hidden';
  })()`);

  const clearEnemies = () => {
    stopPin();
    for (let e = 0; e < MAX_ENEMIES; e++) sim.enemies.state[e] = ST.FREE;
  };
  const placeEnemy = (x: number, z: number, kind = 0, state: number = ST.CHASE) => {
    clearEnemies();
    const gen = (sim.enemies.gen[0]! + 1) & 15;
    const apply = () => {
      sim.enemies.x[0] = x;
      sim.enemies.z[0] = z;
      sim.enemies.y[0] = 0;
      sim.enemies.yaw[0] = Math.PI;
      sim.enemies.hp[0] = 100;
      sim.enemies.max[0] = 100;
      sim.enemies.kind[0] = kind;
      sim.enemies.buff[0] = 0;
      sim.enemies.gen[0] = gen;
      sim.enemies.state[0] = state;
    };
    apply();
    pinTimer = setInterval(apply, 8);
  };
  const placeCam = async (x: number, z: number, yaw: number, pitch = 0) => {
    sim.players[bMe + P.x] = x;
    sim.players[bMe + P.z] = z;
    sim.players[bMe + P.y] = 0;
    sim.playersU[bMe + P.floor] = 0;
    sim.playersU[bMe + P.alive] = LIFE.UP;
    await page.js(`prova.vai(${x}, ${z}, 0); prova.guarda(${yaw}, ${pitch});`);
    await sleep(320);
  };

  // =========================================================================
  // 1. VETRO ESTERNO (T5 Nord, la finestra tra l'ingresso e lo spigolo: davanti cade il centro di un faro esterno, uno ogni 11 m)
  // =========================================================================
  console.log('1) Ombre prospettiche su vetro esterno (T5 Nord, faro esterno a 7,5 m)');
  clearEnemies();
  const faro = 38.5, vetro = sim.map.rooms.find((r) => r.id === 'T5')!.z1;
  await placeCam(faro, vetro + 3.0, 0, 0.02);
  const extRoi: [number, number, number, number] = [0.35, 0.24, 0.56, 0.82];
  const extRef = await grabPng(page);

  // Vicino al vetro: dB = 0.6 m (scala prospettica teorica = 7.5 / 6.9 = 1.09×)
  placeEnemy(faro, vetro - 0.6, 0);
  await sleep(320);
  const extClosePng = await grabPng(page, 'dist/ombre-vicino.jpg');
  const mClose = await measureShadow(page, extRef, extClosePng, extRoi);

  // Medio: dB = 2.5 m (scala prospettica teorica = 7.5 / 5.0 = 1.50×)
  placeEnemy(faro, vetro - 2.5, 0);
  await sleep(320);
  const extMidPng = await grabPng(page, 'dist/ombre-medio.jpg');
  const mMid = await measureShadow(page, extRef, extMidPng, extRoi);

  // Lontano verso il faro: dB = 4.2 m (scala prospettica teorica = 7.5 / 3.3 = 2.27×)
  placeEnemy(faro, vetro - 4.2, 0);
  await sleep(320);
  const extFarPng = await grabPng(page, 'dist/ombre-lontano.jpg');
  const mFar = await measureShadow(page, extRef, extFarPng, extRoi);

  console.table({
    'dB=0.6m (vicino)': { picco: +mClose.peakShadow.toFixed(2), area: mClose.darkArea, largPx: mClose.widthPx, altPx: mClose.heightPx, cx: +mClose.cx.toFixed(0), cy: +mClose.cy.toFixed(0), bordoGrad: +mClose.edgeGrad.toFixed(4) },
    'dB=2.5m (medio)':  { picco: +mMid.peakShadow.toFixed(2), area: mMid.darkArea, largPx: mMid.widthPx, altPx: mMid.heightPx, cx: +mMid.cx.toFixed(0), cy: +mMid.cy.toFixed(0), bordoGrad: +mMid.edgeGrad.toFixed(4) },
    'dB=4.2m (lontano)': { picco: +mFar.peakShadow.toFixed(2), area: mFar.darkArea, largPx: mFar.widthPx, altPx: mFar.heightPx, cx: +mFar.cx.toFixed(0), cy: +mFar.cy.toFixed(0), bordoGrad: +mFar.edgeGrad.toFixed(4) },
  });

  assert.ok(mClose.peakShadow > 0.35 && mClose.darkArea > 1500, `ombra vicina visibile: picco=${mClose.peakShadow}, area=${mClose.darkArea}`);
  assert.ok(mMid.widthPx > mClose.widthPx * 1.25 && mMid.darkArea > mClose.darkArea * 1.45, `prospettiva medio > vicino: larg=${mMid.widthPx} vs ${mClose.widthPx}, area=${mMid.darkArea} vs ${mClose.darkArea}`);
  assert.ok(mFar.widthPx > mMid.widthPx * 1.18 && mFar.darkArea > mMid.darkArea * 1.45, `prospettiva lontano > medio: larg=${mFar.widthPx} vs ${mMid.widthPx}, area=${mFar.darkArea} vs ${mMid.darkArea}`);
  assert.ok(mFar.widthPx > mClose.widthPx * 1.55, `prospettiva totale lontano/vicino: ${mFar.widthPx} vs ${mClose.widthPx}`);
  assert.ok(mMid.heightPx > mClose.heightPx * 1.04 && mFar.heightPx > mClose.heightPx * 1.22, `altezza prospettica crescente: ${mClose.heightPx} -> ${mMid.heightPx} -> ${mFar.heightPx}`);
  assert.ok(mClose.edgeGrad > mMid.edgeGrad * 1.35 && mMid.edgeGrad > mFar.edgeGrad * 1.35, `penombra progressivamente più morbida: ${mClose.edgeGrad.toFixed(4)} -> ${mMid.edgeGrad.toFixed(4)} -> ${mFar.edgeGrad.toFixed(4)}`);
  ok('scala prospettica (larghezza, altezza e area S²) e sfocatura penombra conformi alla distanza dal vetro e dal faro');

  // Spostamento laterale prospettico: Brinato 0,3 m a sinistra del faro, così anche l'ombra più grande resta dentro la finestra, larga 2 m.
  // A dB=0.6 m l'ombra cade a 0.3 * (7.5/6.9) = 0.33 m dal faro, a dB=3.0 m a 0.3 * (7.5/4.5) = 0.50 m: 24 px più a sinistra sullo schermo.
  placeEnemy(faro - 0.3, vetro - 0.6, 0);
  await sleep(320);
  const mOffNear = await measureShadow(page, extRef, await grabPng(page), extRoi);

  placeEnemy(faro - 0.3, vetro - 3.0, 0);
  await sleep(320);
  const mOffFar = await measureShadow(page, extRef, await grabPng(page, 'dist/ombre-spostata.jpg'), extRoi);

  console.log(`  Centroide X spostato (-0.3 m dal faro): dB=0.6m -> ${mOffNear.cx.toFixed(1)} px | dB=3.0m -> ${mOffFar.cx.toFixed(1)} px (delta ${(mOffFar.cx - mOffNear.cx).toFixed(1)} px)`);
  assert.ok(mOffFar.cx < mOffNear.cx - 15, `l'ombra deve spostarsi lontano dal faro al crescere di dB (${mOffNear.cx} -> ${mOffFar.cx})`);
  ok('spostamento prospettico laterale coerente con la posizione della sorgente luminosa');

  // Dietro il faro (dB = 8.2 m > 7.5 m): nessuna ombra proiettata
  placeEnemy(faro, vetro - 8.2, 0);
  await sleep(320);
  const mBehind = await measureShadow(page, extRef, await grabPng(page), extRoi);
  assert.ok(mBehind.darkArea < Math.max(250, mClose.darkArea * 0.03), `dietro la luce non deve proiettare ombra (area=${mBehind.darkArea} vs vicino=${mClose.darkArea})`);
  ok(`nessuna ombra proiettata oltre il punto luce (area=${mBehind.darkArea} vs ${mClose.darkArea})`);

  // Differenza proporzionale tra Folata (snella) e Zampognaro (massiccio) alla stessa distanza
  placeEnemy(faro, vetro - 1.2, 1); // Folata
  await sleep(320);
  const mFolata = await measureShadow(page, extRef, await grabPng(page), extRoi);
  placeEnemy(faro, vetro - 1.2, 2, ST.CHANT); // Zampognaro
  await sleep(320);
  const mZamp = await measureShadow(page, extRef, await grabPng(page), extRoi);
  console.log(`  Proporzioni tipo a dB=1.2m: Folata area=${mFolata.darkArea} larg=${mFolata.widthPx}px | Zampognaro area=${mZamp.darkArea} larg=${mZamp.widthPx}px`);
  assert.ok(mZamp.darkArea > mFolata.darkArea * 1.25 && mZamp.widthPx > mFolata.widthPx, 'lo Zampognaro proietta una sagoma nettamente più massiccia della Folata');
  ok('sagome proporzionate ai diversi tipi di Brinato (Folata vs Zampognaro)');

  // =========================================================================
  // 2. VETRO INTERNO (da T12 Atrio guardando Nord dentro T4 CEO attraverso z = 8.625, neon T4 a x=26.56, z=2.94)
  // =========================================================================
  console.log('2) Ombre prospettiche su vetro interno (T12 -> T4, neon di stanza a 5,69 m)');
  clearEnemies();
  await placeCam(24.8, 11.4, 0, 0.04); // a ovest del tavolo e dell'insegna, davanti a un tratto di vetro libero
  const intRoi: [number, number, number, number] = [0.22, 0.16, 0.78, 0.84];
  const intRef = await grabPng(page);

  // Brinato vicino al vetro interno (z = 8.0, dB = 0.625 m)
  placeEnemy(25.6, 8.0, 0, ST.CHASE);
  await sleep(320);
  const intNear = await measureShadow(page, intRef, await grabPng(page, 'dist/ombre-interna.jpg'), intRoi);

  // Brinato più indietro verso il neon di T4 (z = 6.5, dB = 2.125 m -> scala ~1.6×)
  placeEnemy(25.6, 6.5, 0, ST.CHASE);
  await sleep(320);
  const intFar = await measureShadow(page, intRef, await grabPng(page), intRoi);

  console.log(`  Vetro interno T12->T4: vicino area=${intNear.darkArea} larg=${intNear.widthPx}px picco=${intNear.peakShadow.toFixed(2)} | lontano area=${intFar.darkArea} larg=${intFar.widthPx}px picco=${intFar.peakShadow.toFixed(2)}`);
  assert.ok(intNear.peakShadow > 0.25 && intNear.darkArea > 800, `ombra su vetro interno visibile: picco=${intNear.peakShadow}, area=${intNear.darkArea}`);
  assert.ok(intFar.widthPx > intNear.widthPx * 1.18, `ombra su vetro interno cresce avvicinandosi al neon (${intNear.widthPx} -> ${intFar.widthPx})`);

  // Spegnendo le luci della stanza adiacente, il controluce si spegne e l'ombra sul vetro interno svanisce quasi del tutto
  clearEnemies();
  sim.x.open_zones(0xffffffff, 0);
  await sleep(750);
  const intOffRef = await grabPng(page);
  placeEnemy(25.6, 8.0, 0, ST.CHASE);
  await sleep(320);
  const intOffNear = await measureShadow(page, intOffRef, await grabPng(page), intRoi);
  console.log(`  Vetro interno T12->T4 (luci spente): area=${intOffNear.darkArea} vs accesa=${intNear.darkArea}`);
  assert.ok(intOffNear.darkArea < intNear.darkArea * 0.35, `con stanza adiacente al buio l'ombra sul vetro interno deve attenuarsi (${intOffNear.darkArea} vs ${intNear.darkArea})`);
  ok('ombra prospettica su vetro interno guidata dal neon della stanza adiacente (accesa vs spenta)');

  // =========================================================================
  // 3. ATMOSFERA PIÙ CUPA + CONTRASTO TORCIA/FARO INTERNO + CONFRONTO DEATHMATCH
  // =========================================================================
  console.log('3) Atmosfera cupa, contrasto fari/torcia e leggibilità Deathmatch');
  clearEnemies();
  // Guarda verso un angolo/parete in T10 (zona ovest) prima con luce spenta (test torcia) e poi accesa (test atmosfera cupa)
  sim.x.open_zones(0xffffffff, 0); // tutte le luci spente
  await placeCam(8.5, 13.2, 0, -0.05);
  await sleep(650); // attendi la dissolvenza completa delle luci di zona
  const darkPng = await grabPng(page, 'dist/torcia-buio.jpg');
  const darkLum = await measureLum(page, darkPng, [0.1, 0.1, 0.9, 0.9]);
  console.log(`  Stanza spenta (torcia): centro=${darkLum.center.toFixed(3)} bordo=${darkLum.edge.toFixed(3)} rapporto=${(darkLum.center / Math.max(1e-4, darkLum.edge)).toFixed(2)}×`);
  assert.ok(darkLum.center > darkLum.edge * 1.9, `la torcia deve creare un cono netto rispetto ai bordi (${darkLum.center.toFixed(3)} vs ${darkLum.edge.toFixed(3)})`);
  ok('torcia/faro frontale direzionale con contrasto netto centro/bordo');

  // Stanza accesa in Brinati: atmosfera più cupa ma giocabile (luminanza media tra 0.06 e 0.34)
  sim.x.open_zones(0xffffffff, 0xffffffff);
  await placeCam(21.5, 16.5, -0.35, -0.04); // vista sull'Atrio e corridoi illuminati
  await sleep(650); // attendi piena accensione delle luci di zona
  const sceneRoi: [number, number, number, number] = [0.05, 0.05, 0.80, 0.65]; // esclude l'arma in mano (in basso a destra)
  const brinatiLitPng = await grabPng(page, 'dist/luci-cupe.jpg');
  const brinatiLum = await measureLum(page, brinatiLitPng, sceneRoi);
  console.log(`  Atmosfera Brinati (accesa): luminanza media=${brinatiLum.mean.toFixed(3)}, scena=${brinatiLum.roi.toFixed(3)}`);
  assert.ok(brinatiLum.mean > 0.06 && brinatiLum.mean < 0.34, `luminanza Brinati cupa ma leggibile: ${brinatiLum.mean.toFixed(3)}`);

  // Verifica che in Deathmatch l'atmosfera sia leggermente più leggibile che in Brinati (a parità di scena)
  await page.js(`(() => {
    document.getElementById('gioco').style.visibility = '';
    document.getElementById('pausa').hidden = false;
    document.querySelector('#pausa-menu').click();
  })()`);
  await sleep(350);
  await page.enter(url('nome=DM&ruolo=it&trasporto=ws'), { crea: true, nomeStanza: 'Test Luce DM', modo: 'deathmatch' });
  await sleep(750);
  const dmInfo = await page.js('(() => { const s = prova.stato(); return { id: s.id, stanza: s.stanza }; })()');
  const dmSim = server.simOf(dmInfo.stanza)!;
  const bDm = dmInfo.id * PLAYER_WORDS;
  dmSim.players[bDm + P.x] = 21.5; dmSim.players[bDm + P.z] = 16.5; dmSim.players[bDm + P.y] = 0; dmSim.playersU[bDm + P.floor] = 0;
  await page.js(`(() => {
    document.getElementById('pausa').hidden = true;
    document.getElementById('gioco').style.visibility = 'hidden';
    prova.vai(21.5, 16.5, 0); prova.guarda(-0.35, -0.04);
  })()`);
  await sleep(500);
  const dmPng = await grabPng(page, 'dist/luci-dm.jpg');
  const dmLum = await measureLum(page, dmPng, sceneRoi);
  console.log(`  Atmosfera Deathmatch: luminanza media=${dmLum.mean.toFixed(3)}, scena=${dmLum.roi.toFixed(3)} (vs Brinati scena=${brinatiLum.roi.toFixed(3)})`);
  assert.ok(dmLum.roi > brinatiLum.roi * 1.03 && dmLum.roi < 0.40, `Deathmatch leggermente più leggibile ma cupo (scena ${dmLum.roi.toFixed(3)} vs ${brinatiLum.roi.toFixed(3)})`);
  ok('atmosfera più cupa in Brinati e leggermente più leggibile in Deathmatch');

  assert.deepEqual(page.errors, [], 'nessun errore WebGL/JS in console');
  console.log('PROVA RESA GRAFICA OMBRE E LUCI SUPERATA');
} catch (err) {
  failed = true;
  console.error('PROVA RESA GRAFICA FALLITA:', (err as Error).message);
}
stopPin();
await page.close();
server.close();
ndc.cleanup();
process.exit(failed ? 1 : 0);
