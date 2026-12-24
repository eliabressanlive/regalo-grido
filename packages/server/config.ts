import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from '../sim/sim.ts';

export const ROOT = join(import.meta.dirname, '..', '..');
export interface Role { id: string; nome: string; colore: string }
export interface SkinDef { id: string; nome: string; ruolo: string; nota: string; colore: string }

const read = (name: string) => JSON.parse(readFileSync(join(ROOT, 'config', `${name}.json`), 'utf8'));

export function loadConfig(): Config & { squadra: Role[]; skin: SkinDef[] } {
  return { gioco: read('gioco'), armi: read('armi'), scala: read('scala'), mappa: read('mappa'), squadra: read('squadra'), skin: read('skin') };
}
