// Due strade, una interfaccia: WebRTC quando si apre, WebSocket sempre.
import type { ClientJson, GameMode, ServerJson } from '../proto/proto.ts';

/** Appena avviato, il browser può metterci 3 s ad aprire il primo canale. Intanto si gioca su WebSocket. */
const RTC_TIMEOUT_MS = 15_000;

/** Rete peggiore del vero, per le prove: ritardo andata e ritorno e variazione in ms, perdita da 0 a 1. */
export interface BadNet { ritardo: number; jitter: number; perdita: number }

export class Net {
  onBinary: (v: DataView) => void = () => {};
  onJson: (m: ServerJson) => void = () => {};
  onClose: (code?: number) => void = () => {};
  /** Perché WebRTC non è in uso, se non lo è. */
  rtcNote = 'in apertura';
  #ws: WebSocket;
  #pc: RTCPeerConnection | null = null;
  #dc: RTCDataChannel | null = null;
  #signal: Promise<unknown> = Promise.resolve();
  readonly #bad: BadNet | null;
  /** Quando può arrivare il prossimo messaggio in ordine: in uscita e in entrata. */
  #due = [0, 0];

  constructor(url: string, bad: BadNet | null = null) {
    this.#bad = bad;
    this.#ws = new WebSocket(url);
    this.#ws.binaryType = 'arraybuffer';
    this.#ws.onmessage = (e) => {
      this.#ordered(1, () => this.#onWs(e.data));
    };
    this.#ws.onclose = (e) => { this.#dropRtc('connessione chiusa'); this.onClose(e.code); };
  }

  #onWs(data: string | ArrayBuffer): void {
    if (typeof data !== 'string') { this.onBinary(new DataView(data)); return; }
    const m = JSON.parse(data) as ServerJson;
    // In fila: un candidato non deve superare la descrizione a cui appartiene.
    if (m.t === 'sdp' || m.t === 'ice') this.#signal = this.#signal.then(() => this.#onSignal(m)).catch((err) => this.#dropRtc(String(err)));
    else this.onJson(m);
  }

  /** Canale veloce: un pacchetto perso è perso, gli altri possono sorpassarsi. */
  #lossy(run: () => void): void {
    const b = this.#bad;
    if (!b) run();
    else if (Math.random() >= b.perdita) setTimeout(run, b.ritardo / 2 + Math.random() * b.jitter);
  }
  /** Canale affidabile: una perdita diventa un ritardo in più, e chi segue aspetta. */
  #ordered(way: 0 | 1, run: () => void): void {
    const b = this.#bad;
    if (!b) { run(); return; }
    const again = Math.random() < b.perdita ? b.ritardo + 40 : 0;
    const at = this.#due[way] = Math.max(this.#due[way]!, performance.now() + b.ritardo / 2 + Math.random() * b.jitter + again);
    setTimeout(run, at - performance.now());
  }

  /** Smette di aspettare un collegamento muto: chiuderlo davvero può richiedere minuti. */
  abandon(): void {
    this.#ws.onclose = this.#ws.onmessage = null;
    this.#dropRtc('collegamento muto');
    this.#ws.close();
    this.onClose();
  }

  /** Chiude il collegamento volontariamente, senza far partire riconnessioni. */
  close(notifyLeave = false): void {
    this.#ws.onclose = this.#ws.onmessage = null;
    if (notifyLeave && this.#ws.readyState === WebSocket.OPEN) {
      try { this.#ws.send(JSON.stringify({ t: 'esci' })); } catch { /* già chiuso */ }
    }
    this.#dc = null;
    try { this.#pc?.close(); } catch { /* già chiuso */ }
    this.#pc = null;
    this.#ws.close();
  }

  get kind(): 'WebRTC' | 'WebSocket' { return this.#dc?.readyState === 'open' ? 'WebRTC' : 'WebSocket'; }

  hello(
    nome: string,
    ruolo: string,
    skin: string,
    wantRtc: boolean,
    opts: { chiave?: string; stanza?: string; crea?: boolean; nomeStanza?: string; modo?: GameMode; squadra?: 0 | 1 } = {},
  ): void {
    const rtc = wantRtc && 'RTCPeerConnection' in window;
    if (!rtc) this.rtcNote = wantRtc ? 'non supportato dal browser' : 'disattivato';
    const go = () => this.json({ t: 'ciao', nome, ruolo, skin, rtc, ...opts });
    if (this.#ws.readyState === WebSocket.OPEN) go();
    else this.#ws.addEventListener('open', go, { once: true });
    if (rtc) setTimeout(() => { if (this.kind !== 'WebRTC') this.#dropRtc('non aperto entro 15 s'); }, RTC_TIMEOUT_MS);
  }

  json(m: ClientJson): void { this.#ordered(0, () => { if (this.#ws.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(m)); }); }

  send(b: Uint8Array<ArrayBuffer>): void {
    const data = this.#bad ? b.slice() : b; // in ritardo: chi chiama riusa il suo
    if (this.#dc?.readyState === 'open') this.#lossy(() => { if (this.#dc?.readyState === 'open') this.#dc.send(data); });
    else this.#ordered(0, () => { if (this.#ws.readyState === WebSocket.OPEN) this.#ws.send(data); });
  }

  async #onSignal(m: Extract<ServerJson, { t: 'sdp' | 'ice' }>): Promise<void> {
    if (m.t === 'ice') { await this.#pc?.addIceCandidate({ candidate: m.c, sdpMid: m.mid }); return; }
    const pc = this.#pc = new RTCPeerConnection();
    pc.onicecandidate = (e) => { if (e.candidate?.candidate) this.json({ t: 'ice', c: e.candidate.candidate, mid: e.candidate.sdpMid ?? '0' }); };
    pc.ondatachannel = ({ channel }) => {
      channel.binaryType = 'arraybuffer';
      channel.onmessage = (e) => { if (typeof e.data !== 'string') this.#lossy(() => this.onBinary(new DataView(e.data))); };
      channel.onclose = () => { if (this.#dc === channel) { this.#dc = null; this.rtcNote = 'canale chiuso'; } };
      const ready = () => { this.#dc = channel; this.rtcNote = ''; };
      if (channel.readyState === 'open') ready(); else channel.onopen = ready;
    };
    await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
    await pc.setLocalDescription();
    this.json({ t: 'sdp', sdp: pc.localDescription!.sdp, tipo: 'answer' });
  }

  #dropRtc(why: string): void {
    if (!this.#pc && this.#dc) return;
    this.rtcNote = why;
    this.#dc = null;
    this.#pc?.close();
    this.#pc = null;
    this.json({ t: 'senza-rtc' });
  }
}
