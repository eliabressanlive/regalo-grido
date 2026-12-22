# Risorse

Le armi, la mappa, i Brinati e la grafica sono disegni originali di questo progetto. Da fuori arrivano solo superfici, mani,
riprese sonore ed effetti, tutti **CC0** (uso libero, anche aziendale, senza obbligo di citazione). Nessun modello di arma vera.

`node scripts/risorse.ts <cartella dei materiali scaricati>` li riduce nei file di `assets/` (2,8 MB). Gli originali, 229 MB, non sono nel repository.

| File in `assets/` | Contiene | Origine, tutta CC0 |
|---|---|---|
| `superfici.webp` | Metalli e vernice | ambientCG: [Metal009](https://ambientcg.com/a/Metal009), [Metal027](https://ambientcg.com/a/Metal027), [Metal058A](https://ambientcg.com/a/Metal058A), [PaintedMetal004](https://ambientcg.com/a/PaintedMetal004) |
| | Cuoio, maglia, ruggine, noce | Poly Haven: [brown_leather](https://polyhaven.com/a/brown_leather) (Rob Tuytel), [knitted_fleece](https://polyhaven.com/a/knitted_fleece) (colormass, Rico Cilliers), [rusty_painted_metal](https://polyhaven.com/a/rusty_painted_metal) (Amal Kumar), [black_walnut_veneer_01](https://polyhaven.com/a/black_walnut_veneer_01) (Jenelle van Heerden) |
| `mani.bin` | Mani, rimesse in posa da `scripts/mani.ts` | OpenGameArt: [FPS arms, rigged only](https://opengameart.org/content/fps-arms-rigged-only) (para) |
| `effetti.webp` | Vampate, fumo, scintille | OpenGameArt: [Particle Pack](https://opengameart.org/content/particle-pack-80-sprites) (Kenney) |
| `suoni.bin` | Spari registrati dal vivo | OpenGameArt: [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) (Ben Jaszczak e altri) |
| | Ricariche e scatti | OpenGameArt: [Gun reload sounds](https://opengameart.org/content/gun-reload-sounds) (SpringySpringo), [Handgun reload](https://opengameart.org/content/handgun-reload-sound-effect) e [Shotgun reload](https://opengameart.org/content/shotgun-reload-sound-effects) (zer0_sol), [Equipment clicks III](https://opengameart.org/content/equipment-clicks-iii) (LFA) |

| Fatto dal codice | Dove |
|---|---|
| Forme delle otto armi, bossoli, torcia | `scripts/forme.ts` |
| Rinculo, ricariche e movimento delle mani | `packages/client/arma.ts` |
| Stanze, albero, Brinati, luminarie | `packages/client/scene.ts` |
| Gli altri suoni, e il timbro mescolato sotto ogni sparo | `packages/client/audio.ts`. Nessun brano esistente |

Caratteri: quelli del sistema operativo. Librerie: three (MIT), ws (MIT), node-datachannel (MPL-2.0), qrcode-terminal (Apache-2.0).

La piantina è un documento aziendale e non è nel repository.
