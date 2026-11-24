import type { TimingPoint } from './timing';

export type { TimingPoint };

/** Nota como escrita no arquivo: posição em beats. */
export interface ChartNote {
  beat: number;
  lane: number;
  /** comprimento do hold em beats; ausente/0 = nota simples */
  length?: number;
}

/** Formato de arquivo de chart, versão 2. */
export interface ChartV2 {
  format: 'kessoku-chart';
  version: 2;
  /** id da música em src/content/songs.ts */
  song: string;
  difficulty: { name: string; level: number };
  lanes: number;
  /** tempo (ms) no arquivo de áudio em que fica o beat 0 */
  offsetMs: number;
  timing: TimingPoint[];
  notes: ChartNote[];
  meta?: {
    charter?: string;
    source?: string;
    createdAt?: string;
    [k: string]: unknown;
  };
}

/** Nota pronta para o jogo: tempos em segundos do áudio. */
export interface CompiledNote {
  /** índice estável na lista ordenada */
  id: number;
  lane: number;
  beat: number;
  /** segundos no áudio */
  time: number;
  /** fim do hold (== time em notas simples) */
  end: number;
  isHold: boolean;
}
