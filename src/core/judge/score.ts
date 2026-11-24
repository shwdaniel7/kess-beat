import type { Judgement } from './judge';

/** Peso de cada julgamento na accuracy. */
export const ACC_WEIGHT: Record<Judgement, number> = {
  kessoku: 1,
  perfect: 1,
  great: 0.7,
  good: 0.4,
  miss: 0,
};

export type Rank = 'SS' | 'S' | 'A' | 'B' | 'C' | 'D';

export const MAX_SCORE = 1_000_000;
const ACC_PART = 900_000;
const COMBO_PART = 100_000;

/**
 * Score normalizado: 900k pela accuracy + 100k pelo maior combo.
 * All Perfect = 1.000.000 em qualquer chart, então dá para comparar músicas.
 */
export class ScoreTracker {
  readonly total: number;
  readonly counts: Record<Judgement, number> = {
    kessoku: 0,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
  };
  combo = 0;
  maxCombo = 0;
  judged = 0;
  private accSum = 0;

  constructor(totalObjects: number) {
    this.total = Math.max(1, totalObjects);
  }

  /** `keepCombo`: miss perdoado (ex.: proteção da Nijika) conta na accuracy mas não zera o combo */
  add(j: Judgement, keepCombo = false): void {
    this.counts[j]++;
    this.judged++;
    this.accSum += ACC_WEIGHT[j];
    if (j === 'miss') {
      if (!keepCombo) this.combo = 0;
    } else if (++this.combo > this.maxCombo) this.maxCombo = this.combo;
  }

  get score(): number {
    return Math.round(
      (ACC_PART * this.accSum) / this.total + (COMBO_PART * this.maxCombo) / this.total,
    );
  }

  /** Accuracy do que já foi julgado (0–1). Começa em 1. */
  get accuracy(): number {
    return this.judged === 0 ? 1 : this.accSum / this.judged;
  }

  get fullCombo(): boolean {
    return this.counts.miss === 0;
  }

  get allPerfect(): boolean {
    return this.counts.great + this.counts.good + this.counts.miss === 0;
  }

  get rank(): Rank {
    return rankFor(this.accuracy, this.allPerfect && this.judged > 0);
  }
}

export function rankFor(accuracy: number, allPerfect: boolean): Rank {
  if (allPerfect) return 'SS';
  if (accuracy >= 0.95) return 'S';
  if (accuracy >= 0.9) return 'A';
  if (accuracy >= 0.8) return 'B';
  if (accuracy >= 0.7) return 'C';
  return 'D';
}

/** Estatística de timing: média e desvio dos offsets de acerto (ms). */
export class OffsetStats {
  private n = 0;
  private mean = 0;
  private m2 = 0;
  readonly recent: number[] = [];

  add(offsetSec: number): void {
    const x = offsetSec * 1000;
    this.n++;
    const d = x - this.mean;
    this.mean += d / this.n;
    this.m2 += d * (x - this.mean);
    this.recent.push(x);
    if (this.recent.length > 64) this.recent.shift();
  }

  get count(): number {
    return this.n;
  }
  /** média (ms); positivo = atrasado */
  get meanMs(): number {
    return this.mean;
  }
  get stdMs(): number {
    return this.n > 1 ? Math.sqrt(this.m2 / (this.n - 1)) : 0;
  }
  /** "Unstable rate" estilo osu!: desvio × 10 */
  get unstableRate(): number {
    return this.stdMs * 10;
  }
}
