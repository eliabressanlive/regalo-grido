// Musica di sottofondo: il player ufficiale di YouTube in un riquadro, comandato con i messaggi della sua API.
// Il brano non viene scaricato né copiato nel progetto. Le regole di YouTube vogliono il riquadro in vista e di almeno 200×200.

/** Guster, «Carol of the Meows». */
export const BRANO = 'WlZhZKaXvN0';
const HOST = 'https://www.youtube-nocookie.com';
const ID = /^[\w-]{11}$/;

/** Il codice del video da un link di YouTube (o dal codice stesso); null se non è un video. */
export function videoId(text: string): string | null {
  const s = text.trim();
  if (ID.test(s)) return s;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, ''), path = u.pathname.split('/');
  const id = host === 'youtu.be' ? path[1]
    : host !== 'youtube.com' && host !== 'youtube-nocookie.com' ? ''
    : u.searchParams.get('v') ?? (['embed', 'shorts', 'live'].includes(path[1]!) ? path[2] : '');
  return id && ID.test(id) ? id : null;
}

interface Info { volume?: number; muted?: boolean; playerState?: number; currentTime?: number; videoData?: { title?: string } }

export class Music {
  #frame: HTMLIFrameElement | null = null;
  #id = '';
  #ready = false;
  #timer = 0;
  #inMatch = false;
  #on = true;
  #track = BRANO;
  #volume = 0;
  /** Ultimo stato detto dal player. */
  #info: Info = {};
  readonly #note: (text: string) => void;

  constructor(note: (text: string) => void) {
    this.#note = note;
    addEventListener('message', (e) => {
      if (!this.#frame || e.source !== this.#frame.contentWindow || e.origin !== HOST) return;
      let m: { event?: string; info?: unknown };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.event === 'onReady') this.#start();
      else if (m.event === 'onError') this.#fail('YouTube non fa riprodurre questo video qui: prova un altro link.');
      else if (m.info && typeof m.info === 'object') {
        const before = this.#info.videoData?.title;
        this.#info = { ...this.#info, ...m.info };
        const title = this.#info.videoData?.title;
        if (title && title !== before) this.#note(`♪ ${title}`); // lo ripete di continuo: coprirebbe gli avvisi
      }
    });
  }

  /** `volume` da 0 a 1. */
  set(on: boolean, track: string, volume: number): void {
    this.#on = on;
    this.#track = track;
    this.#volume = Math.round(volume * 100);
    if (this.#ready) this.#send('setVolume', this.#volume);
    this.#sync();
  }
  /** Va chiamato dopo un clic, come per i suoni. Se la musica c'è già, continua. */
  play(): void { this.#inMatch = true; this.#sync(); }
  stop(): void { this.#inMatch = false; this.#sync(); }
  get state() { return { id: this.#id, pronta: this.#ready, suona: this.#info.playerState === 1, volume: this.#info.volume, muta: this.#info.muted, secondi: this.#info.currentTime }; }

  #sync(): void {
    const id = this.#inMatch && this.#on ? this.#track : '';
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
    document.body.append(f);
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
  /** `#id` resta: si riprova solo cambiando brano, spegnendo e riaccendendo, o rientrando in partita. */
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
