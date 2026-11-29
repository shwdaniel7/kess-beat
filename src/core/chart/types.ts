import type { TimingPoint } from './timing';

export type { TimingPoint };

/** guitar = Bocchi/Kita, drums = Nijika, bass = Ryo */
export type Instrument = 'guitar' | 'drums' | 'bass';

/** Nota como escrita no arquivo: posição em beats. */
export interface ChartNote {
  beat: number;
  lane: number;
  /** comprimento do hold em beats; ausente/0 = nota simples */
  length?: number;
  /** slide: o hold termina nesta outra lane (exige length) */
  slideTo?: number;
  /** bend: beats depois do início em que se aperta a lane vizinha (exige length) */
  bend?: number;
}

/** Trecho especial da música (por enquanto só o solo, que muda a câmera da Bocchi). */
export interface ChartSection {
  kind: 'solo';
  beat: number;
  endBeat: number;
}

/** Formato de arquivo de chart, versão 2. */
export interface ChartV2 {
  format: 'kessoku-chart';
  version: 2;
  /** id da música em src/content/songs.ts */
  song: string;
  difficulty: { name: string; level: number };
  lanes: number;
  /** instrumento do chart; ausente = guitarra (4 lanes) ou bateria (5 lanes) */
  instrument?: Instrument;
  /** tempo (ms) no arquivo de áudio em que fica o beat 0 */
  offsetMs: number;
  timing: TimingPoint[];
  notes: ChartNote[];
  /** opcional; sem solo marcado, o jogo usa o trecho mais denso (ver soloWindows) */
  sections?: ChartSection[];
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
  /** lane onde o slide termina (null = não é slide) */
  slideTo: number | null;
  /** segundos do bend (null = sem bend) */
  bendTime: number | null;
}

/** Instrumento de um chart (ou da entrada do índice), com o padrão para charts antigos. */
export const instrumentOf = (c: { instrument?: Instrument; lanes: number }): Instrument =>
  c.instrument ?? (c.lanes === 5 ? 'drums' : 'guitar');
