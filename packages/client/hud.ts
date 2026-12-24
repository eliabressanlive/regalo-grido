// Interfaccia: tocca il DOM solo quando un valore cambia.
import { isDmMode, type Summary } from '../proto/proto.ts';
import { energia } from '../sim/energia.ts';
import { TEAM_COLORS, TEAM_NAMES, TEAM_SHORT } from '../sim/sim.ts';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  #last = new Map<string, string>();
  #hitT = 0;
  #noteT = 0;
  #hurtT = 0;
  #scareT = 0;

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

  /** Jumpscare a tutto schermo trasparente per l'inizio di una nuova ondata in Brinati. */
  waveScare(wave: number): void {
    const el = $('ondata-scare');
    const num = $('scare-num');
    const label = String(wave);
    num.textContent = label;
    num.dataset.n = label;
    el.hidden = false;
    el.classList.remove('attivo');
    void el.offsetWidth;
    el.classList.add('attivo');
    const badge = $('ondata');
    badge.classList.remove('ondata-lampo');
    void badge.offsetWidth;
    badge.classList.add('ondata-lampo');
    this.#scareT = 1.9;
  }

  clearWaveScare(): void {
    this.#scareT = 0;
    const el = $('ondata-scare');
    el.classList.remove('attivo');
    el.hidden = true;
    $('ondata').classList.remove('ondata-lampo');
  }

  gain(kwh: number): void {
    const li = document.createElement('li');
    li.textContent = `+${energia(kwh)}`;
    const ul = $('guadagni');
    ul.append(li);
    if (ul.childElementCount > 5) ul.firstElementChild!.remove();
    li.addEventListener('animationend', () => li.remove());
  }

  feed(killer: string | null, weapon: string, victim: string, head: boolean, highlight: boolean, killerCol?: string, victimCol?: string): void {
    const li = document.createElement('li');
    if (highlight) li.className = 'io';
    if (killer) {
      const k = document.createElement('span');
      k.textContent = killer;
      if (killerCol) k.style.color = killerCol;
      const w = document.createElement('span');
      w.className = 'kf-arma';
      w.textContent = weapon;
      li.append(k, w);
      if (head) {
        const h = document.createElement('span');
        h.className = 'kf-testa';
        h.textContent = 'TESTA';
        li.append(h);
      }
      const v = document.createElement('span');
      v.textContent = victim;
      if (victimCol) v.style.color = victimCol;
      li.append(v);
    } else {
      const s = document.createElement('span');
      s.textContent = `${victim} si è eliminato`;
      if (victimCol) s.style.color = victimCol;
      li.append(s);
    }
    const ul = $('dm-feed');
    ul.append(li);
    if (ul.childElementCount > 5) ul.firstElementChild!.remove();
    li.addEventListener('animationend', () => li.remove());
  }

  tick(dt: number): void {
    if (this.#hitT > 0 && (this.#hitT -= dt) <= 0) delete $('centro').dataset.colpo;
    if (this.#hurtT > 0 && (this.#hurtT -= dt) <= 0) $('direzione').hidden = true;
    if (this.#noteT > 0 && (this.#noteT -= dt) <= 0) this.show('annuncio', false);
    if (this.#scareT > 0 && (this.#scareT -= dt) <= 0) this.clearWaveScare();
  }

  summary(s: Summary, me: number): void {
    this.#hurtT = this.#noteT = 0;
    this.clearWaveScare();
    $('direzione').hidden = true;
    this.show('annuncio', false);
    const fine = $('fine');
    const dm = isDmMode(s.modo), tdm = s.modo === 'team_deathmatch';
    fine.classList.toggle('dm', dm);
    $('rivedi-killcam').hidden = !dm || !s.killcam;
    if (tdm) {
      const [s0, s1] = s.squadre ?? [0, 0];
      const myRow = s.righe.find((r) => r.id === me);
      const wt = s.squadraVincitrice;
      $('fine-pill').innerHTML = '<span class="led-ambra"></span>Gara conclusa';
      $('fine-v').textContent = `Rossa ${s0} – ${s1} Blu · 5:00`;
      $('fine-badge').innerHTML = '<span class="led-ambra"></span>Deathmatch a squadre &middot; Classifica finale';
      $('fine-titolo').textContent = wt !== undefined
        ? myRow && myRow.squadra === wt
          ? `Vittoria ${TEAM_NAMES[wt]}! (${s0} – ${s1})`
          : `Vince la ${TEAM_NAMES[wt]}! (${s0} – ${s1})`
        : 'Partita terminata · Nessuna uccisione';
      $('fine-testa').innerHTML = '<tr><th>Squadra</th><th>Nome</th><th>Punti</th><th>Morti</th><th>Alla testa</th><th>Precisione</th><th>Energia spesa</th></tr>';
      const sorted = [...s.righe].sort((a, b) => {
        const wa = wt !== undefined ? (a.squadra === wt ? 0 : 1) : (a.squadra ?? 0);
        const wb = wt !== undefined ? (b.squadra === wt ? 0 : 1) : (b.squadra ?? 0);
        return (wa - wb) || ((b.punti ?? b.uccisioni) - (a.punti ?? a.uccisioni)) || ((a.morti ?? 0) - (b.morti ?? 0));
      });
      $('fine-righe').replaceChildren(...sorted.map((r) => {
        const tr = document.createElement('tr');
        if (r.id === me) tr.className = 'io';
        const sq = r.squadra ?? 0;
        const tdSq = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = 'tdm-pill';
        pill.style.setProperty('--tc', TEAM_COLORS[sq]!);
        pill.textContent = TEAM_SHORT[sq]!;
        tdSq.append(pill);
        tr.append(tdSq);
        for (const v of [r.nome, r.punti ?? r.uccisioni, r.morti ?? 0, r.teste, `${r.colpi ? Math.round((r.centri / r.colpi) * 100) : 0}%`, energia(r.spesi)]) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.append(td);
        }
        return tr;
      }));
    } else if (dm) {
      $('fine-pill').innerHTML = '<span class="led-ambra"></span>Gara conclusa';
      $('fine-v').textContent = 'Deathmatch · 5:00';
      $('fine-badge').innerHTML = '<span class="led-ambra"></span>Fine tempo &middot; Classifica finale';
      const win = s.vincitore !== undefined ? s.righe.find((r) => r.id === s.vincitore) : undefined;
      $('fine-titolo').textContent = win
        ? win.id === me
          ? `Hai vinto con ${win.punti ?? win.uccisioni} ${(win.punti ?? win.uccisioni) === 1 ? 'punto' : 'punti'}!`
          : `Vince ${win.nome} con ${win.punti ?? win.uccisioni} ${(win.punti ?? win.uccisioni) === 1 ? 'punto' : 'punti'}!`
        : 'Partita terminata · Nessuna uccisione';
      $('fine-testa').innerHTML = '<tr><th>#</th><th>Nome</th><th>Punti</th><th>Morti</th><th>Alla testa</th><th>Precisione</th><th>Energia spesa</th></tr>';
      $('fine-righe').replaceChildren(...s.righe.map((r, idx) => {
        const tr = document.createElement('tr');
        if (r.id === me) tr.className = 'io';
        for (const v of [idx + 1, r.nome, r.punti ?? r.uccisioni, r.morti ?? 0, r.teste, `${r.colpi ? Math.round((r.centri / r.colpi) * 100) : 0}%`, energia(r.spesi)]) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.append(td);
        }
        return tr;
      }));
    } else {
      $('fine-pill').innerHTML = '<span class="led-rosso"></span>Rete collassata';
      $('fine-v').textContent = '0 Wh residui';
      $('fine-badge').innerHTML = '<span class="led-rosso"></span>Batterie esaurite &middot; Blackout totale';
      $('fine-titolo').textContent = `Avete resistito fino all'ondata ${s.ondata}`;
      $('fine-testa').innerHTML = '<tr><th>Nome</th><th>Brinati</th><th>Alla testa</th><th>Precisione</th><th>Pannelli</th><th>Rialzi</th><th>Energia spesa</th></tr>';
      $('fine-righe').replaceChildren(...s.righe.map((r) => {
        const tr = document.createElement('tr');
        if (r.id === me) tr.className = 'io';
        for (const v of [r.nome, r.uccisioni, r.teste, `${r.colpi ? Math.round((r.centri / r.colpi) * 100) : 0}%`, r.pannelli, r.rialzi, energia(r.spesi)]) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.append(td);
        }
        return tr;
      }));
    }
    this.show('fine', true);
  }

  /** Pulisce stato e cache quando si esce da una stanza per tornare al menu. */
  reset(): void {
    this.#last.clear();
    this.#hitT = this.#noteT = this.#hurtT = 0;
    this.clearWaveScare();
    delete $('centro').dataset.colpo;
    for (const id of ['direzione', 'annuncio', 'fine', 'azione', 'terra', 'dm-respawn', 'dm-timer', 'tdm-barra', 'dm-feed', 'dm-classifica', 'killcam', 'ottica', 'miccia', 'calore', 'batteria', 'perso']) $(id).hidden = true;
    $('perso').textContent = '';
    $('guadagni').replaceChildren();
    $('dm-feed').replaceChildren();
    $('dm-classifica').replaceChildren();
    $('bonus').replaceChildren();
    $('pausa-squadra').replaceChildren();
    $('pausa-squadra-box').hidden = true;
  }
}
