// Musica di sottofondo: il player ufficiale di YouTube in un riquadro nel menu di pausa, comandato con i messaggi della sua API.
// Il brano non viene scaricato né copiato nel progetto.

/** Guster, «Carol of the Meows». */
export const BRANO = 'WlZhZKaXvN0';
const HOST = 'https://www.youtube-nocookie.com';

interface Info { volume?: number; muted?: boolean; playerState?: number; currentTime?: number; videoData?: { title?: string } }

export class Music {
  #frame: HTMLIFrameElement | null = null;
  #id = '';
  #ready = false;
  #timer = 0;
  #inMatch = false;
  #on = true;
  #volume = 0;
  /** Ultimo stato detto dal player. */
  #info: Info = {};
  readonly #host: HTMLElement;
  readonly #note: (text: string) => void;

  constructor(host: HTMLElement, note: (text: string) => void) {
    this.#host = host;
    this.#note = note;
    addEventListener('message', (e) => {
      if (!this.#frame || e.source !== this.#frame.contentWindow || e.origin !== HOST) return;
      let m: { event?: string; info?: unknown };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.event === 'onReady') this.#start();
      else if (m.event === 'onError') this.#fail('YouTube non fa riprodurre la musica qui. Il gioco continua.');
      else if (m.info && typeof m.info === 'object') {
        const before = this.#info.videoData?.title;
        this.#info = { ...this.#info, ...m.info };
        const title = this.#info.videoData?.title;
        if (title && title !== before) this.#note(`♪ ${title}`); // lo ripete di continuo: coprirebbe gli avvisi
      }
    });
  }

  /** `volume` da 0 a 1, indipendente dal volume degli effetti di gioco. */
  set(on: boolean, volume: number): void {
    this.#on = on;
    this.#volume = Math.max(0, Math.min(100, Math.round(volume * 100)));
    if (this.#ready) this.#send('setVolume', this.#volume);
    this.#sync();
  }
  /** Va chiamato dopo un clic, come per i suoni. Se la musica c'è già, continua. */
  play(): void { this.#inMatch = true; this.#sync(); }
  stop(): void { this.#inMatch = false; this.#sync(); }
  get state() { return { id: this.#id, pronta: this.#ready, suona: this.#info.playerState === 1, volume: this.#info.volume, muta: this.#info.muted, secondi: this.#info.currentTime }; }

  #sync(): void {
    const id = this.#inMatch && this.#on ? BRANO : '';
    if (id === this.#id) return;
    this.#close();
    this.#id = id;
    if (!id) return;
    const f = this.#frame = document.createElement('iframe');
    f.id = 'musica-riquadro';
    f.title = 'Musica';
    f.tabIndex = -1; // Tab durante la partita non deve portare lì la tastiera
    f.allow = 'autoplay; encrypted-media';
    f.src = `${HOST}/embed/${id}?${new URLSearchParams({ enablejsapi: '1', origin: location.origin, loop: '1', playlist: id, playsinline: '1', rel: '0', disablekb: '1' })}`;
    // Finché non risponde gli si dice che lo ascoltiamo; senza Internet, dopo 10 s si toglie il riquadro.
    let left = 40;
    this.#timer = window.setInterval(() => {
      if (--left < 0) this.#fail('YouTube non risponde: niente musica. Il gioco continua.');
      else f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), HOST);
    }, 250);
    this.#host.append(f);
  }
  /** Prima il volume e poi il brano: partirebbe al massimo. */
  #start(): void {
    if (this.#ready) return;
    this.#ready = true;
    clearInterval(this.#timer);
    this.#send('addEventListener', 'onError');
    this.#send('unMute');
    this.#send('setVolume', this.#volume);
    this.#send('playVideo');
  }
  #send(func: string, ...args: unknown[]): void {
    this.#frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), HOST);
  }
  /** `#id` resta: si riprova solo spegnendo e riaccendendo, o rientrando in partita. */
  #fail(text: string): void { this.#close(); this.#note(text); }
  #close(): void {
    clearInterval(this.#timer);
    this.#frame?.remove();
    this.#frame = null;
    this.#ready = false;
    this.#info = {};
    this.#note('');
  }
}
