// Interfaccia: tocca il DOM solo quando un valore cambia.
import { isDmMode, type Summary } from '../proto/proto.ts';
import { energia } from '../sim/energia.ts';
import { TEAM_COLORS, TEAM_NAMES } from '../sim/sim.ts';

const $ = (id: string) => document.getElementById(id)!;

const fmtDuration = (secs: number): string => {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const fmtKd = (kills: number, deaths: number): string => (deaths > 0 ? (kills / deaths).toFixed(2) : kills.toFixed(2));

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

  /** `scala`: nomi delle armi del Gioco delle armi, in ordine. */
  summary(s: Summary, me: number, scala: string[]): void {
    this.#hurtT = this.#noteT = 0;
    this.clearWaveScare();
    $('direzione').hidden = true;
    this.show('annuncio', false);
    const fine = $('fine');
    const dm = isDmMode(s.modo), tdm = s.modo === 'team_deathmatch';
    const dur = fmtDuration(s.durata ?? 300);
    fine.classList.toggle('dm', dm);
    fine.classList.toggle('tdm', tdm);
    $('rivedi-killcam').hidden = !dm || !s.killcam;
    $('fine-tdm-scontro').hidden = !tdm;
    $('fine-tdm-griglia').hidden = !tdm;
    $('fine-tabella-wrap').hidden = tdm;
    if (tdm) {
      const [s0, s1] = s.squadre ?? [0, 0];
      const myRow = s.righe.find((r) => r.id === me);
      const wt = s.squadraVincitrice;
      $('fine-pill').innerHTML = '<span class="led-ambra"></span>Gara conclusa';
      $('fine-v').textContent = `Deathmatch a squadre · ${dur}`;
      $('fine-badge').innerHTML = '<span class="led-ambra"></span>Deathmatch a squadre &middot; Classifica finale';
      $('fine-titolo').textContent = wt !== undefined
        ? myRow && myRow.squadra === wt
          ? `Vittoria ${TEAM_NAMES[wt]}! (${s0} – ${s1})`
          : `Vince la ${TEAM_NAMES[wt]}! (${s0} – ${s1})`
        : 'Partita terminata · Nessuna uccisione';

      const scontro = $('fine-tdm-scontro');
      const side = (team: 0 | 1, score: number) => {
        const el = document.createElement('div');
        el.className = `fine-tdm-lato ${team === 1 ? 'blu' : 'rossa'}${wt === team ? ' vince' : ''}`;
        el.style.setProperty('--tc', TEAM_COLORS[team]!);
        const name = document.createElement('span');
        name.className = 'fine-tdm-nome';
        name.textContent = wt === team ? `★ ${TEAM_NAMES[team]}` : TEAM_NAMES[team]!;
        const pts = document.createElement('span');
        pts.className = 'fine-tdm-punti';
        pts.textContent = String(score);
        el.append(name, pts);
        return el;
      };
      const vs = document.createElement('span');
      vs.className = 'fine-tdm-vs';
      vs.textContent = 'VS';
      scontro.replaceChildren(side(0, s0), vs, side(1, s1));

      const sortTeam = (list: Summary['righe']) => [...list].sort(
        (a, b) => ((b.punti ?? b.uccisioni) - (a.punti ?? a.uccisioni)) || ((a.morti ?? 0) - (b.morti ?? 0)),
      );
      const buildTeamCard = (team: 0 | 1, score: number) => {
        const box = document.createElement('section');
        box.className = `fine-tdm-box${wt === team ? ' vince' : ''}`;
        box.style.setProperty('--tc', TEAM_COLORS[team]!);
        const head = document.createElement('div');
        head.className = 'fine-tdm-box-testa';
        const label = document.createElement('span');
        label.textContent = `${TEAM_NAMES[team]}${wt === team ? ' · Vincitori' : ''}`;
        const tot = document.createElement('span');
        tot.textContent = `${score} ${score === 1 ? 'pt' : 'pt'}`;
        head.append(label, tot);
        box.append(head);

        const members = sortTeam(s.righe.filter((r) => (r.squadra ?? 0) === team));
        if (members.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'fine-tdm-vuota';
          empty.textContent = 'Nessun giocatore in squadra';
          box.append(empty);
          return box;
        }
        const wrap = document.createElement('div');
        wrap.className = 'fine-tdm-box-wrap';
        const tbl = document.createElement('table');
        const thead = document.createElement('thead');
        thead.innerHTML = '<tr><th class="col-nome">Nome</th><th>Pt</th><th>Morti</th><th>K/D</th><th>Testa</th><th>Prec.</th><th>Energia</th></tr>';
        const tbody = document.createElement('tbody');
        tbody.append(...members.map((r, idx) => {
          const tr = document.createElement('tr');
          if (r.id === me) tr.classList.add('io');
          if (idx === 0 && (r.punti ?? r.uccisioni) > 0 && wt === team) tr.classList.add('vincitore');
          const pts = r.punti ?? r.uccisioni, deaths = r.morti ?? 0;
          const acc = `${r.colpi ? Math.round((r.centri / r.colpi) * 100) : 0}%`;
          const cells: [string, string?][] = [
            [r.nome, 'col-nome'],
            [String(pts), 'col-punti'],
            [String(deaths)],
            [fmtKd(pts, deaths)],
            [String(r.teste)],
            [acc],
            [energia(r.spesi)],
          ];
          for (const [val, cls] of cells) {
            const td = document.createElement('td');
            if (cls) td.className = cls;
            td.textContent = val;
            tr.append(td);
          }
          return tr;
        }));
        tbl.append(thead, tbody);
        wrap.append(tbl);
        box.append(wrap);
        return box;
      };
      $('fine-tdm-griglia').replaceChildren(buildTeamCard(0, s0), buildTeamCard(1, s1));
      $('fine-righe').replaceChildren();
    } else if (dm) {
      const gun = s.modo === 'gun_game', mode = gun ? 'Gioco delle armi' : 'Free for All';
      const rung = (score: number) => (score >= scala.length ? 'Scala completa' : `${score + 1}/${scala.length} · ${scala[score]}`);
      $('fine-pill').innerHTML = '<span class="led-ambra"></span>Gara conclusa';
      $('fine-v').textContent = `${mode} · ${dur}`;
      $('fine-badge').innerHTML = `<span class="led-ambra"></span>${mode} &middot; Classifica finale`;
      const win = s.vincitore !== undefined ? s.righe.find((r) => r.id === s.vincitore) : undefined;
      $('fine-titolo').textContent = gun
        ? !win
          ? 'Tempo scaduto · Nessuno ha superato la prima arma'
          : (win.punti ?? 0) >= scala.length
            ? win.id === me ? 'Hai completato la scala!' : `${win.nome} ha completato la scala!`
            : `Tempo scaduto · ${win.id === me ? 'Vinci tu' : `Vince ${win.nome}`} con l'arma ${(win.punti ?? 0) + 1} di ${scala.length}`
        : win
        ? win.id === me
          ? `Hai vinto con ${win.punti ?? win.uccisioni} ${(win.punti ?? win.uccisioni) === 1 ? 'punto' : 'punti'}!`
          : `Vince ${win.nome} con ${win.punti ?? win.uccisioni} ${(win.punti ?? win.uccisioni) === 1 ? 'punto' : 'punti'}!`
        : 'Partita terminata · Nessuna uccisione';
      $('fine-testa').innerHTML = gun
        ? '<tr><th>#</th><th class="col-nome">Nome</th><th>Arma</th><th>Uccisioni</th><th>Morti</th><th>K/D</th><th>Testa</th><th>Precisione</th></tr>'
        : '<tr><th>#</th><th class="col-nome">Nome</th><th>Punti</th><th>Morti</th><th>K/D</th><th>Testa</th><th>Precisione</th><th>Energia spesa</th></tr>';
      $('fine-righe').replaceChildren(...s.righe.map((r, idx) => {
        const tr = document.createElement('tr');
        if (r.id === me) tr.classList.add('io');
        if (s.vincitore !== undefined && r.id === s.vincitore) tr.classList.add('vincitore');
        const tdRank = document.createElement('td');
        const pill = document.createElement('span');
        pill.className = `rank-pill${idx < 3 ? ` r${idx + 1}` : ''}`;
        pill.textContent = String(idx + 1);
        tdRank.append(pill);
        tr.append(tdRank);
        const pts = r.punti ?? r.uccisioni, deaths = r.morti ?? 0;
        const acc = `${r.colpi ? Math.round((r.centri / r.colpi) * 100) : 0}%`;
        const cells: [string, string?][] = gun
          ? [[r.nome, 'col-nome'], [rung(pts), 'col-punti'], [String(r.uccisioni)], [String(deaths)], [fmtKd(r.uccisioni, deaths)], [String(r.teste)], [acc]]
          : [[r.nome, 'col-nome'], [String(pts), 'col-punti'], [String(deaths)], [fmtKd(pts, deaths)], [String(r.teste)], [acc], [energia(r.spesi)]];
        for (const [val, cls] of cells) {
          const td = document.createElement('td');
          if (cls) td.className = cls;
          td.textContent = val;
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
    for (const id of ['direzione', 'annuncio', 'fine', 'azione', 'terra', 'dm-respawn', 'dm-timer', 'tdm-barra', 'dm-feed', 'dm-classifica', 'killcam', 'ottica', 'miccia', 'calore', 'batteria', 'perso', 'fine-tdm-scontro', 'fine-tdm-griglia', 'fine-attesa-host', 'radar']) $(id).hidden = true;
    $('fine').classList.remove('dm', 'tdm');
    $('fine-tabella-wrap').hidden = false;
    $('fine-tdm-scontro').replaceChildren();
    $('fine-tdm-griglia').replaceChildren();
    $('perso').textContent = '';
    $('guadagni').replaceChildren();
    $('dm-feed').replaceChildren();
    $('dm-classifica').replaceChildren();
    $('bonus').replaceChildren();
    $('pausa-squadra').replaceChildren();
    $('pausa-squadra-box').hidden = true;
  }
}
