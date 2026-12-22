// Scena di prova a blocchi grigi: disegna gli stessi volumi usati dalle collisioni.
import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, Fog, Mesh, MeshLambertMaterial,
  PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer,
} from 'three';
import { MAX_PLAYERS } from '../sim/sim.ts';

const EYE = 1.65;

export class View {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(80, 1, 0.05, 60);
  readonly #scene = new Scene();
  readonly #players: Mesh<BoxGeometry, MeshLambertMaterial>[] = [];

  constructor(canvas: HTMLCanvasElement, boxes: Float32Array) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.camera.rotation.order = 'YXZ';
    this.#scene.background = new Color('#0b1622');
    this.#scene.fog = new Fog('#0b1622', 10, 32);
    this.#scene.add(new AmbientLight('#9db8d6', 1.4));
    const key = new DirectionalLight('#ffd7a0', 1.8);
    key.position.set(4, 9, 6);
    this.#scene.add(key);

    const floor = new Mesh(new PlaneGeometry(17, 21), new MeshLambertMaterial({ color: '#2c3a47' }));
    floor.rotation.x = -Math.PI / 2;
    this.#scene.add(floor);
    const glass = new MeshLambertMaterial({ color: '#8fb0c4' });
    const desk = new MeshLambertMaterial({ color: '#7a5a3c' });
    for (let o = 0; o < boxes.length; o += 5) {
      const [x1, z1, x2, z2, h] = boxes.subarray(o, o + 5) as unknown as [number, number, number, number, number];
      const m = new Mesh(new BoxGeometry(x2 - x1, h, z2 - z1), h > 2 ? glass : desk);
      m.position.set((x1 + x2) / 2, h / 2, (z1 + z2) / 2);
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      this.#scene.add(m);
    }

    const body = new BoxGeometry(0.7, 1.7, 0.7);
    const face = new BoxGeometry(0.4, 0.2, 0.1);
    const light = new MeshLambertMaterial({ color: '#fff2c8', emissive: '#ffcf70' });
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const m = new Mesh(body, new MeshLambertMaterial({ color: '#ffffff' }));
      const f = new Mesh(face, light);
      f.position.set(0, 0.55, -0.38);
      m.add(f);
      m.visible = false;
      this.#players.push(m);
      this.#scene.add(m);
    }
    this.renderer.compile(this.#scene, this.camera);
  }

  color(i: number, css: string): void { this.#players[i]!.material.color.set(css); }
  hide(i: number): void { this.#players[i]!.visible = false; }
  place(i: number, x: number, z: number, yaw: number): void {
    const m = this.#players[i]!;
    m.visible = true;
    m.position.set(x, 0.85, z);
    m.rotation.y = yaw;
  }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  draw(x: number, z: number, yaw: number, pitch: number): void {
    this.camera.position.set(x, EYE, z);
    this.camera.rotation.set(pitch, yaw, 0);
    this.renderer.render(this.#scene, this.camera);
  }
}
