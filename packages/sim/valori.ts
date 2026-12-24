// Valori che un amministratore può cambiare a partita in corso: nomi, limiti e gruppi, uguali per server e console.
import type { Config } from './sim.ts';

export interface Valore { id: string; nome: string; min: number; max: number; passo: number }
/** `modo`: dove si vede. `deathmatch` sono Free for All e a squadre, `pvp` anche il Gioco delle armi. */
export interface Gruppo { nome: string; modo?: 'brinati' | 'pvp' | 'deathmatch' | 'gun_game'; valori: Valore[] }

type Riga = [chiave: string, nome: string, min: number, max: number, passo: number];
const righe = (parte: string, r: Riga[]): Valore[] => r.map(([k, nome, min, max, passo]) => ({ id: `gioco.${parte}.${k}`, nome, min, max, passo }));

/**
 * I limiti tengono in piedi la fisica: oltre 10 m/s, raddoppiati dalla macchina, si passerebbe attraverso i muri; oltre 1,5 m di salto si toccherebbe il solaio.
 * I prezzi scritti sulle targhe non ci sono: le targhe si disegnano una volta sola.
 */
export function gruppi(cfg: Config): Gruppo[] {
  return [
    { nome: 'Danno delle armi', modo: 'brinati', valori: [
      ...cfg.armi.map((a) => ({ id: `armi.${a.id}.danno`, nome: a.nome, min: 0, max: 5000, passo: 1 })),
      ...righe('giocatore', [['dannoTorcia', 'Colpo di torcia', 0, 5000, 1]]),
      ...righe('granate', [['danno', 'Pallina esplosiva', 0, 5000, 1], ['dannoGiocatore', 'Pallina esplosiva, su chi la lancia', 0, 500, 1]]),
    ] },
    { nome: 'Brinati', modo: 'brinati', valori: [
      ...righe('ondate', [['vitaIniziale', 'Salute alla prima ondata', 1, 10_000, 1], ['vitaPerOndata', 'Salute in più a ogni ondata', 0, 1000, 1]]),
      ...righe('nemici', [['danno', 'Danno di un colpo', 0, 500, 1], ['lento', 'Velocità dei Brinati lenti (m/s)', 0.2, 10, 0.1], ['corsa', 'Velocità dei Brinati veloci (m/s)', 0.2, 10, 0.1], ['quotaVeloci', 'Quota di veloci alla prima ondata (0–1)', 0, 1, 0.05], ['ondataVeloci', 'Ondata da cui sono tutti veloci', 1, 50, 1], ['zampognaro', 'Velocità dello Zampognaro (m/s)', 0.2, 10, 0.1], ['ritmo', 'Ritmo dei gesti (1 = pieno)', 0.3, 1.5, 0.05]]),
    ] },
    { nome: 'Ondate', modo: 'brinati', valori: righe('ondate', [
      ['base', 'Brinati di partenza', 0, 60, 1], ['perOndata', 'Brinati in più a ogni ondata', 0, 20, 0.1], ['intervallo', 'Secondi tra un Brinato e l\'altro', 0.1, 10, 0.1], ['pausa', 'Secondi di pausa tra le ondate', 1, 300, 1],
    ]) },
    { nome: 'Free for All', modo: 'deathmatch', valori: [
      ...righe('deathmatch', [
        ['durata', 'Durata partita (s)', 30, 600, 10],
        ['respawn', 'Attesa respawn (s)', 1, 15, 0.5],
        ['kColpo', 'Energia per colpo a segno (Wh)', 0, 500, 5],
        ['kUccisione', 'Energia per uccisione (Wh)', 0, 5000, 25],
        ['kTesta', 'Energia per uccisione alla testa (Wh)', 0, 5000, 25],
        ['dannoTorcia', 'Danno torcia PvP', 0, 500, 5],
        ['dannoGranata', 'Danno granata PvP', 0, 500, 5],
        ['dannoTrappola', 'Danno trappola al secondo', 0, 200, 2],
      ]),
      ...righe('granate', [['dannoGiocatore', 'Pallina esplosiva, su chi la lancia', 0, 500, 1]]),
      ...righe('sede', [['pacco', 'Prezzo del pacco di Natale (Wh)', 0, 60_000, 50]]),
    ] },
    { nome: 'Gioco delle armi', modo: 'gun_game', valori: righe('deathmatch', [
      ['durataArmi', 'Durata massima (s)', 60, 600, 10],
      ['respawn', 'Attesa respawn (s)', 1, 15, 0.5],
      ['dannoTorcia', 'Danno torcia PvP', 0, 500, 5],
    ]) },
    { nome: 'Danno delle armi (PvP)', modo: 'pvp', valori: [
      ...cfg.armi.map((a) => ({ id: `armi.${a.id}.dannoPvp`, nome: a.nome, min: 0, max: 500, passo: 1 })),
      ...righe('deathmatch', [['razzoDiretto', 'Eliolancia, razzo in pieno', 0, 500, 5]]),
    ] },
    { nome: 'Giocatori', valori: righe('giocatore', [
      ['vita', 'Salute', 1, 1000, 1], ['curaAlSecondo', 'Salute recuperata al secondo', 0, 500, 1], ['camminata', 'Velocità (m/s)', 1, 10, 0.1], ['scatto', 'Velocità in scatto (m/s)', 1, 10, 0.1], ['velocitaAccovacciato', 'Velocità da accovacciato (×)', 0.25, 1, 0.05], ['velocitaScivolata', 'Velocità scivolata (m/s)', 4, 10, 0.2], ['altezzaSalto', 'Altezza del salto (m)', 0, 1.5, 0.05],
    ]) },
    { nome: 'Energia', modo: 'brinati', valori: [
      ...righe('economia', [['iniziale', 'A inizio partita (Wh)', 0, 60_000, 50], ['colpo', 'Per un colpo a segno (Wh)', 0, 1000, 1], ['uccisione', 'Per un Brinato (Wh)', 0, 1000, 1], ['precisione', 'Per un Brinato alla testa (Wh)', 0, 1000, 1], ['pannello', 'Per un pannello montato (Wh)', 0, 1000, 1]]),
      ...righe('sede', [['pacco', 'Prezzo del pacco di Natale (Wh)', 0, 60_000, 50]]),
    ] },
  ];
}
