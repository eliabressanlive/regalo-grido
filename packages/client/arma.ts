// Le armi: forme originali fatte di pochi solidi, e il modo in cui si muovono in mano.
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Mesh, PerspectiveCamera, Scene, ShaderMaterial } from 'three';
import { P } from '../sim/sim.ts';

type Part = [shape: 'box' | 'tubo', color: string, size: [number, number, number], at: [number, number, number], tilt?: number];

/** Lungo -Z la canna, a y = 0 la linea di mira. Il colore può superare 1: brilla. */
const PARTS: Record<string, Part[]> = {
  // Pistola nata da un portafusibili: la cartuccia di vetro ambrato è il corpo dell'arma.
  fusibile: [
    ['tubo', '#ffb347', [0.026, 0.13, 0.026], [0, -0.032, -0.08]],
    ['tubo', '#b87333', [0.031, 0.03, 0.031], [0, -0.032, -0.155]],
    ['tubo', '#8a5a2c', [0.029, 0.03, 0.031], [0, -0.034, -0.005]],
    ['tubo', '#2a3138', [0.017, 0.008, 0.017], [0, -0.034, 0.012]],
    ['tubo', '#30383f', [0.012, 0.05, 0.012], [0, -0.032, -0.19]],
    ['box', '#e9e4d6', [0.03, 0.02, 0.2], [0, -0.068, -0.075]],
    ['box', '#e9e4d6', [0.032, 0.12, 0.045], [0, -0.13, 0.02], 0.25],
    ['box', '#30383f', [0.006, 0.014, 0.006], [0, -0.003, -0.165]],
    ['box', '#30383f', [0.006, 0.014, 0.01], [-0.011, -0.003, 0.01]],
    ['box', '#30383f', [0.006, 0.014, 0.01], [0.011, -0.003, 0.01]],
  ],
  // Doppietta con la mandibola di un soldatino di legno: si apre in due per ricaricare.
  schiaccianoci: [
    ['tubo', '#4a4f57', [0.021, 0.44, 0.021], [-0.022, -0.035, -0.3]],
    ['tubo', '#4a4f57', [0.021, 0.44, 0.021], [0.022, -0.035, -0.3]],
    ['box', '#c9a24a', [0.1, 0.05, 0.022], [0, -0.035, -0.46]],
    ['box', '#c9a24a', [0.1, 0.055, 0.03], [0, -0.037, -0.1]],
    ['box', '#a02c26', [0.075, 0.055, 0.17], [0, -0.075, -0.22]],
    ['box', '#f1ece0', [0.078, 0.016, 0.1], [0, -0.052, -0.2]],
    ['box', '#1e2a4a', [0.07, 0.085, 0.13], [0, -0.055, -0.01]],
    ['box', '#7a4a2a', [0.05, 0.075, 0.26], [0, -0.105, 0.16], 0.22],
    ['box', '#e9e4d6', [0.006, 0.012, 0.006], [0, -0.006, -0.5]],
  ],
};

function build(parts: Part[]): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (const [shape, color, size, at, tilt = 0] of parts) {
    const g = (shape === 'box' ? new BoxGeometry(...size) : new CylinderGeometry(size[0], size[2], size[1], 16).rotateX(Math.PI / 2)).rotateX(tilt).translate(...at).toNonIndexed();
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    const c = new Color(color).toArray();
    for (let i = 0; i < g.getAttribute('position').count; i++) col.push(...c);
    g.dispose();
  }
  const out = new BufferGeometry();
  for (const [name, data] of [['position', pos], ['normal', nor], ['color', col]] as const) out.setAttribute(name, new BufferAttribute(new Float32Array(data), 3));
  return out;
}

export const weaponGeometry = (id: string): BufferGeometry => build(PARTS[id]!);

const ease = (t: number) => t * t * (3 - 2 * t);

export class Hands {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 1, 0.02, 5);
  readonly #root = new Group();
  readonly #guns: Mesh[];
  readonly #torch: Mesh;
  readonly #flash: Mesh;
  readonly #mat: ShaderMaterial;
  #kick = 0;
  #flashT = 0;
  #swayX = 0;
  #swayY = 0;
  #step = 0;
  #run = 0;
  readonly #calm: number;

  constructor(ids: string[], calm: boolean) {
    this.#calm = calm ? 0.35 : 1;
    this.#mat = new ShaderMaterial({
      uniforms: { uLit: { value: 0.6 }, uFlash: { value: 0 } },
      vertexColors: true,
      vertexShader: 'varying vec3 vC, vN; void main() { vC = color; vN = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vC, vN; uniform float uLit, uFlash;
        void main() { vec3 n = normalize(vN); float d = max(dot(n, normalize(vec3(-.4, .8, .45))), 0.), r = pow(1. - max(n.z, 0.), 3.);
          gl_FragColor = vec4(vC * (.16 + d * .85) * (uLit + uFlash * 1.6) + vec3(.2, .32, .5) * r * .18, 1.);
          #include <colorspace_fragment>
        }`,
    });
    const glove = (color: string): Part[] => [['box', color, [0.06, 0.06, 0.09], [0.004, -0.135, 0.035]], ['box', '#39434c', [0.07, 0.07, 0.3], [0.03, -0.175, 0.2], 0.2]];
    this.#guns = ids.map((id) => {
      const extra: Part[] = id === 'schiaccianoci' ? [['box', '#d8c9a8', [0.06, 0.05, 0.09], [-0.01, -0.12, -0.22]], ['box', '#39434c', [0.07, 0.07, 0.3], [-0.09, -0.18, -0.05], 0.3]] : [];
      const m = new Mesh(build([...PARTS[id]!, ...glove('#d8c9a8'), ...extra]), this.#mat);
      this.#root.add(m);
      return m;
    });
    // Torcia a manovella: illumina e, all'occorrenza, colpisce.
    this.#torch = new Mesh(build([['tubo', '#d9a52f', [0.022, 0.2, 0.022], [0, 0, 0]], ['tubo', '#e9e4d6', [0.034, 0.05, 0.034], [0, 0, -0.12]], ['box', '#d8c9a8', [0.065, 0.07, 0.08], [0, -0.01, 0.05]]]), this.#mat);
    this.#flash = new Mesh(build([['box', '#ffe2a8', [0.05, 0.05, 0.05], [0, 0, 0]], ['box', '#ffb347', [0.16, 0.014, 0.014], [0, 0, 0]], ['box', '#ffb347', [0.014, 0.16, 0.014], [0, 0, 0]]]), new ShaderMaterial({
      vertexColors: true, vertexShader: 'varying vec3 vC; void main() { vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC * 2., 1.);\n#include <colorspace_fragment>\n}',
    }));
    this.#root.add(this.#torch, this.#flash);
    this.scene.add(this.#root);
  }

  fired(kick: number): void { this.#kick = Math.min(1.4, this.#kick + 0.5 + kick * 9); this.#flashT = 0.045; }

  /** `f`/`u`: la memoria dei giocatori; `b`: dove comincia il mio. */
  update(dt: number, f: Float32Array, u: Uint32Array, b: number, reloadSecs: number, meleeSecs: number, turnX: number, turnY: number, lit: number): void {
    const aim = ease(f[b + P.aim]!), slot = u[b + P.slot]!, id = u[b + P.weapon + slot]! - 1;
    const speed = Math.hypot(f[b + P.vx]!, f[b + P.vz]!);
    this.#guns.forEach((g, i) => { g.visible = i === id; });
    this.#kick *= Math.exp(-dt * 11);
    this.#swayX += (Math.max(-0.05, Math.min(0.05, turnX * 0.5)) - this.#swayX) * Math.min(1, dt * 12);
    this.#swayY += (Math.max(-0.05, Math.min(0.05, turnY * 0.5)) - this.#swayY) * Math.min(1, dt * 12);
    this.#step += dt * speed * 1.75;
    this.#run += (u[b + P.running]! - this.#run) * Math.min(1, dt * 10);
    const free = 1 - aim, bob = Math.min(1, speed / 4) * this.#calm * (free * 0.9 + 0.1);
    const swap = f[b + P.swap]! / 0.45, dip = Math.sin(Math.PI * Math.min(1, Math.max(0, swap)));
    const r = f[b + P.reload]! > 0 ? 1 - f[b + P.reload]! / reloadSecs : 0, load = Math.sin(Math.PI * Math.min(1, r)) ** 0.6;

    this.#root.position.set(
      0.15 * free + this.#swayX * free + Math.cos(this.#step) * 0.011 * bob - 0.05 * this.#run,
      -0.125 * free - 0.002 - (id === 1 ? 0.03 * aim : 0) + this.#swayY * free - Math.abs(Math.sin(this.#step)) * 0.013 * bob - 0.32 * dip - 0.09 * (load || 0) - 0.05 * this.#run,
      -0.36 + (id === 1 ? -0.12 : 0.06) * aim + this.#kick * 0.055,
    );
    this.#root.rotation.set(this.#kick * 0.16 * (1 - aim * 0.6) - (load || 0) * 0.55 - this.#run * 0.35, this.#swayX * 1.4 * free + this.#run * 0.5, (load || 0) * 0.5 - this.#swayX);

    const m = f[b + P.melee]! > 0 ? 1 - f[b + P.melee]! / meleeSecs : 1;
    this.#torch.visible = m < 0.75;
    const jab = Math.sin(Math.PI * Math.min(1, m / 0.55));
    this.#torch.position.set(-0.26 + jab * 0.2, -0.05 + jab * 0.05, 0.12 - jab * 0.34);
    this.#torch.rotation.set(0.5 - jab * 0.7, -0.5 + jab * 0.6, 0);

    this.#flashT -= dt;
    this.#flash.visible = this.#flashT > 0;
    this.#flash.position.set(0, -0.032, id === 1 ? -0.58 : -0.26);
    this.#flash.rotation.z = this.#step * 7 + this.#kick * 9;
    this.#mat.uniforms.uFlash!.value = Math.max(0, this.#flashT / 0.045);
    this.#mat.uniforms.uLit!.value = lit;
  }
}
