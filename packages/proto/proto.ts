// Messaggi binari ad alta frequenza. Quelli rari (ingresso, squadra, segnalazione) sono JSON su WebSocket.

export const MSG = { INPUT: 1, PING: 2, SNAP: 3, PONG: 4 } as const;

/** Ogni pacchetto ripete gli ultimi comandi: perderne uno non si nota. */
export const INPUT_REPEAT = 4;
export const INPUT_BYTES = 6 + INPUT_REPEAT * 3;
export const SNAP_HEAD = 10;
/** M0: numeri interi a 32 bit per verificare la predizione bit per bit. Si quantizza in M1. */
export const SNAP_PLAYER = 23;

export interface RosterEntry { id: number; nome: string; ruolo: string }

export type ServerJson =
  | { t: 'benvenuto'; id: number }
  | { t: 'squadra'; giocatori: RosterEntry[] }
  | { t: 'pieno' }
  | { t: 'sdp'; sdp: string; tipo: string }
  | { t: 'ice'; c: string; mid: string };

export type ClientJson =
  | { t: 'ciao'; nome: string; ruolo: string; rtc: boolean }
  | { t: 'sdp'; sdp: string; tipo: string }
  | { t: 'ice'; c: string; mid: string }
  | { t: 'senza-rtc' };
