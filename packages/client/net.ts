// Due strade, una interfaccia: WebRTC quando si apre, WebSocket sempre.
import type { ClientJson, ServerJson } from '../proto/proto.ts';

const RTC_TIMEOUT_MS = 3000;

export class Net {
  onBinary: (v: DataView) => void = () => {};
  onJson: (m: ServerJson) => void = () => {};
  onClose: () => void = () => {};
  /** Perché WebRTC non è in uso, se non lo è. */
  rtcNote = 'in apertura';
  #ws: WebSocket;
  #pc: RTCPeerConnection | null = null;
  #dc: RTCDataChannel | null = null;
  #signal: Promise<unknown> = Promise.resolve();

  constructor(url: string) {
    this.#ws = new WebSocket(url);
    this.#ws.binaryType = 'arraybuffer';
    this.#ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { this.onBinary(new DataView(e.data)); return; }
      const m = JSON.parse(e.data) as ServerJson;
      // In fila: un candidato non deve superare la descrizione a cui appartiene.
      if (m.t === 'sdp' || m.t === 'ice') this.#signal = this.#signal.then(() => this.#onSignal(m)).catch((err) => this.#dropRtc(String(err)));
      else this.onJson(m);
    };
    this.#ws.onclose = () => { this.#dropRtc('connessione chiusa'); this.onClose(); };
  }

  get kind(): 'WebRTC' | 'WebSocket' { return this.#dc?.readyState === 'open' ? 'WebRTC' : 'WebSocket'; }

  hello(nome: string, ruolo: string, wantRtc: boolean): void {
    const rtc = wantRtc && 'RTCPeerConnection' in window;
    if (!rtc) this.rtcNote = wantRtc ? 'non supportato dal browser' : 'disattivato';
    const go = () => this.json({ t: 'ciao', nome, ruolo, rtc });
    if (this.#ws.readyState === WebSocket.OPEN) go();
    else this.#ws.addEventListener('open', go, { once: true });
    if (rtc) setTimeout(() => { if (this.kind !== 'WebRTC') this.#dropRtc('non aperto entro 3 s'); }, RTC_TIMEOUT_MS);
  }

  json(m: ClientJson): void { if (this.#ws.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(m)); }

  send(b: Uint8Array<ArrayBuffer>): void {
    if (this.#dc?.readyState === 'open') this.#dc.send(b);
    else if (this.#ws.readyState === WebSocket.OPEN) this.#ws.send(b);
  }

  async #onSignal(m: Extract<ServerJson, { t: 'sdp' | 'ice' }>): Promise<void> {
    if (m.t === 'ice') { await this.#pc?.addIceCandidate({ candidate: m.c, sdpMid: m.mid }); return; }
    const pc = this.#pc = new RTCPeerConnection();
    pc.onicecandidate = (e) => { if (e.candidate?.candidate) this.json({ t: 'ice', c: e.candidate.candidate, mid: e.candidate.sdpMid ?? '0' }); };
    pc.ondatachannel = ({ channel }) => {
      channel.binaryType = 'arraybuffer';
      channel.onmessage = (e) => { if (typeof e.data !== 'string') this.onBinary(new DataView(e.data)); };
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
