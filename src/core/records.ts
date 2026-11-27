import type { Rank } from './judge/score';

/** Melhor resultado de um chart, salvo localmente. */
export interface Record {
  /** score total (accuracy + bônus) */
  score: number;
  accuracy: number;
  rank: Rank;
  fullCombo: boolean;
  allPerfect: boolean;
  character: string;
  date: string;
}

const KEY = 'kessoku-beat:records';
type Records = { [chart: string]: Record };

export const recordKey = (song: string, chart: string) => `${song}/${chart}`;

export function loadRecords(): Records {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Records;
  } catch {
    return {};
  }
}

/** Junta o resultado novo ao antigo: score maior vence, mas FC/AP nunca se perdem. */
export function mergeRecord(old: Record | undefined, next: Record): Record {
  if (!old) return next;
  const best = next.score > old.score ? next : old;
  return {
    ...best,
    fullCombo: old.fullCombo || next.fullCombo,
    allPerfect: old.allPerfect || next.allPerfect,
  };
}

/** Salva e devolve se foi recorde novo de score. */
export function saveRecord(song: string, chart: string, r: Record): boolean {
  const all = loadRecords();
  const k = recordKey(song, chart);
  const isNew = !all[k] || r.score > all[k].score;
  all[k] = mergeRecord(all[k], r);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* armazenamento indisponível: segue sem salvar */
  }
  return isNew;
}
