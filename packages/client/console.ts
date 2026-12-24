// Console degli amministratori: riavvio, espulsioni e valori di gioco. Chi può usarla lo decide il server: qui ci sono solo i pulsanti.
import { isDmMode, type ClientJson, type GameMode, type RosterEntry } from '../proto/proto.ts';
import type { Config } from '../sim/sim.ts';
import { gruppi, type Gruppo } from '../sim/valori.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Resta nella scheda: chi ricarica la pagina o perde la rete non deve ridigitarlo. */
const KEY = 'regalo-grido-admin';

export class Console {
  readonly #send: (m: ClientJson) => void;
  readonly #fields = new Map<string, HTMLInputElement[]>();
  readonly #groups: { el: HTMLDetailsElement; modo?: Gruppo['modo']; summary: HTMLElement; dynamicDm?: boolean }[] = [];
  /** Valori dei file di configurazione: servono a mostrare che cosa è cambiato. */
  readonly #initial = new Map<string, number>();
  #tried = '';

  constructor(cfg: Config, read: (id: string) => number, send: (m: ClientJson) => void, onClose: () => void) {
    this.#send = send;
    $('admin-valori').append(...gruppi(cfg).map((g) => {
      const box = document.createElement('details'), title = document.createElement('summary');
      title.textContent = g.nome;
      box.append(title, ...g.valori.map((v) => {
        const row = document.createElement('label'), name = document.createElement('span'), field = document.createElement('input');
        row.className = 'admin-valore';
        this.#initial.set(v.id, read(v.id));
        name.textContent = v.nome;
        name.title = `All'inizio: ${read(v.id).toLocaleString('it')}`;
        Object.assign(field, { type: 'number', min: String(v.min), max: String(v.max), step: 'any', value: String(read(v.id)) });
        field.addEventListener('change', () => {
          if (Number.isFinite(field.valueAsNumber)) send({ t: 'valori', valori: { [v.id]: field.valueAsNumber } });
          else field.value = String(read(v.id));
        });
        const list = this.#fields.get(v.id) ?? [];
        list.push(field);
        this.#fields.set(v.id, list);
        row.append(name, field);
        return row;
      }));
      this.#groups.push({ el: box, modo: g.modo, summary: title, dynamicDm: g.nome === 'Free for All' });
      return box;
    }));
    $<HTMLFormElement>('admin-accesso').addEventListener('submit', (e) => {
      e.preventDefault();
      this.#try($<HTMLInputElement>('admin-codice').value);
    });
    this.#twice($<HTMLButtonElement>('admin-riavvia'), 'Riavvio per tutti?', () => { send({ t: 'riavvia' }); onClose(); });
    $('admin-ripristina').addEventListener('click', () => send({ t: 'valori', valori: null }));
    $('admin-chiudi').addEventListener('click', onClose);
    this.mode('brinati', false);
  }

  /** Mostra solo i gruppi di valori pertinenti alla modalità della stanza corrente. */
  mode(m: GameMode, inMatch = true): void {
    const key = m === 'team_deathmatch' ? 'deathmatch' : m;
    for (const g of this.#groups) {
      g.el.hidden = g.modo !== undefined && g.modo !== key && !(g.modo === 'pvp' && isDmMode(m));
      if (g.dynamicDm) g.summary.textContent = m === 'team_deathmatch' ? 'Deathmatch a squadre' : 'Free for All';
    }
    $<HTMLButtonElement>('admin-riavvia').disabled = !inMatch;
    const nota = document.getElementById('admin-valori-nota');
    if (nota) {
      nota.textContent = m === 'team_deathmatch'
        ? 'Valgono subito e per tutti nella stanza Deathmatch a squadre, finché resta aperta.'
        : m === 'deathmatch'
          ? 'Valgono subito e per tutti nella stanza Free for All, finché resta aperta.'
          : m === 'gun_game'
            ? 'Valgono subito e per tutti nella stanza Gioco delle armi, finché resta aperta.'
            : 'Valgono subito e per tutti, finché il server resta acceso. La salute dei Brinati cambia per quelli che devono ancora arrivare.';
    }
  }

  #try(codice: string): void {
    this.#tried = codice;
    this.#send({ t: 'admin', codice });
  }

  /** Il collegamento è nuovo: chi era amministratore lo ridiventa da solo. */
  welcome(): void {
    this.#unlock(false);
    const known = sessionStorage.getItem(KEY);
    if (known) this.#try(known);
  }

  answer(ok: boolean): void {
    if (ok) sessionStorage.setItem(KEY, this.#tried); else sessionStorage.removeItem(KEY);
    $('admin-esito').textContent = ok ? '' : 'Codice sbagliato: è quello scritto nel terminale di chi ospita.';
    this.#unlock(ok);
  }

  #unlock(on: boolean): void {
    $('admin-accesso').hidden = on;
    $('admin-comandi').hidden = !on;
  }

  /** I valori in vigore, appena arrivati dal server. */
  values(now: Record<string, number>): void {
    for (const [id, fields] of this.#fields) {
      const v = now[id];
      if (v === undefined) continue;
      for (const field of fields) {
        field.value = String(+v.toFixed(3));
        field.classList.toggle('cambiato', v !== this.#initial.get(id));
      }
    }
  }

  roster(list: RosterEntry[], me: number): void {
    const others = list.filter((g) => g.id !== me);
    $('admin-squadra').replaceChildren(...others.map((g) => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-secondario';
      b.textContent = 'Caccia';
      b.disabled = g.via === true; // è già fuori: il posto si libera da solo
      this.#twice(b, `Cacciare ${g.nome}?`, () => this.#send({ t: 'caccia', id: g.id }));
      li.append(g.via ? `${g.nome} (scollegato)` : g.nome, b);
      return li;
    }));
    $('admin-soli').hidden = others.length > 0;
  }

  /** Cose che non si annullano: il primo clic chiede conferma, il secondo fa. */
  #twice(b: HTMLButtonElement, ask: string, run: () => void): void {
    const label = b.textContent;
    let sure = false, timer = 0;
    const calm = () => { sure = false; b.textContent = label; b.classList.remove('conferma'); };
    b.addEventListener('click', () => {
      clearTimeout(timer);
      if (sure) { calm(); run(); return; }
      sure = true;
      b.textContent = ask;
      b.classList.add('conferma');
      timer = window.setTimeout(calm, 4000);
    });
  }
}
