// Interfaccia: tocca il DOM solo quando un valore cambia.
import type { Summary } from '../proto/proto.ts';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  #last = new Map<string, string>();
  #hitT = 0;
  #noteT = 0;
  #hurtT = 0;

  text(id: string, value: string): void {
    if (this.#last.get(id) === value) return;
    this.#last.set(id, value);
    $(id).textContent = value;
  }
  /** L'elemento è stato ricreato: quello che si ricordava non vale più. */
  forget(id: string): void { this.#last.delete(id); }
  show(id: string, on: boolean): void {
    const v = on ? '1' : '0';
    if (this.#last.get(`#${id}`) === v) return;
    this.#last.set(`#${id}`, v);
    $(id).hidden = !on;
  }
  style(id: string, prop: string, value: string): void {
    const k = `${id}.${prop}`;
    if (this.#last.get(k) === value) return;
    this.#last.set(k, value);
    $(id).style.setProperty(prop, value);
  }

  /** Conferma del colpo: la forma cambia, non solo il colore. */
  hit(kind: 'corpo' | 'testa' | 'uccisione'): void {
    const el = $('centro');
    if (kind !== 'uccisione' && this.#hitT > 0.12 && el.dataset.colpo === 'uccisione') return;
    el.dataset.colpo = kind;
    this.#hitT = kind === 'uccisione' ? 0.28 : 0.14;
  }
  /** `angle`: da dove arriva il colpo rispetto allo sguardo. */
  hurt(angle: number): void {
    this.#hurtT = 1.1;
    $('direzione').style.transform = `rotate(${(-angle * 180) / Math.PI}deg)`;
    $('direzione').hidden = false;
  }
  note(text: string, secs = 3): void { this.text('annuncio', text); this.#noteT = secs; this.show('annuncio', true); }

  gain(kwh: number): void {
    const li = document.createElement('li');
    li.textContent = `+${kwh}`;
    const ul = $('guadagni');
    ul.append(li);
    if (ul.childElementCount > 5) ul.firstElementChild!.remove();
    li.addEventListener('animationend', () => li.remove());
  }

  tick(dt: number): void {
    if (this.#hitT > 0 && (this.#hitT -= dt) <= 0) delete $('centro').dataset.colpo;
    if (this.#hurtT > 0 && (this.#hurtT -= dt) <= 0) $('direzione').hidden = true;
    if (this.#noteT > 0 && (this.#noteT -= dt) <= 0) this.show('annuncio', false);
  }

  summary(s: Summary, me: number): void {
    this.#hurtT = this.#noteT = 0;
    $('direzione').hidden = true;
    this.show('annuncio', false);
    $('fine-titolo').textContent = `Avete resistito fino all'ondata ${s.ondata}`;
    $('fine-righe').replaceChildren(...s.righe.map((r) => {
      const tr = document.createElement('tr');
      if (r.id === me) tr.className = 'io';
      for (const v of [r.nome, r.uccisioni, r.teste, `${r.colpi ? Math.round((r.centri / r.colpi) * 100) : 0}%`, r.pannelli, r.rialzi, r.spesi]) {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.append(td);
      }
      return tr;
    }));
    this.show('fine', true);
  }

  /** Pulisce stato e cache quando si esce da una stanza per tornare al menu. */
  reset(): void {
    this.#last.clear();
    this.#hitT = this.#noteT = this.#hurtT = 0;
    delete $('centro').dataset.colpo;
    for (const id of ['direzione', 'annuncio', 'fine', 'azione', 'terra', 'ottica', 'miccia', 'calore', 'batteria', 'perso']) $(id).hidden = true;
    $('perso').textContent = '';
    $('guadagni').replaceChildren();
    $('bonus').replaceChildren();
    $('pausa-squadra').replaceChildren();
    $('pausa-squadra-box').hidden = true;
  }
}
