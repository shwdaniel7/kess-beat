import type { ChartNote } from '../../src/core/chart/types.ts';
import { fft } from './fft.ts';
import type { Peak } from './onset.ts';

/** Faixa (Hz) de onde saem os ataques do baixo no áudio mixado (o bumbo vaza aqui também). */
export const BASS_BAND: [number, number] = [40, 260];

export interface BassParams {
  /** subdivisão do beat (1 = semínima, 2 = colcheia, 4 = semicolcheia) */
  div: number;
  /** notas por segundo desejadas */
  nps: number;
  /** menor distância entre duas notas (beats); o baixo toca uma nota por vez */
  minGapBeats: number;
  /** slap (2 teclas) nos ataques mais fortes do 1º tempo do compasso */
  slaps: boolean;
}

export const BASS_DIFFICULTIES: Record<'easy' | 'normal' | 'hard', BassParams> = {
  easy: { div: 1, nps: 1.5, minGapBeats: 1, slaps: false },
  normal: { div: 2, nps: 2.6, minGapBeats: 0.5, slaps: true },
  hard: { div: 4, nps: 3.8, minGapBeats: 0.25, slaps: true },
};

export interface BassOnset extends Peak {
  /** frequência fundamental estimada (Hz) */
  pitch: number;
}

/**
 * Fundamental do baixo logo depois de um ataque: espectro de produto harmônico
 * (o 2º harmônico costuma ser mais forte que a fundamental no baixo mixado).
 */
export function bassPitch(pcm: Float32Array, sr: number, t: number): number {
  const N = 4096;
  const start = Math.round((t + 0.03) * sr); // pula o estalo do ataque
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N; i++)
    re[i] = (pcm[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  const mag = (k: number) => Math.hypot(re[k] ?? 0, im[k] ?? 0);
  const binHz = sr / N;
  let best = 0;
  let bestK = Math.round(BASS_BAND[0] / binHz);
  for (let k = bestK; k <= Math.round(BASS_BAND[1] / binHz); k++) {
    const v = mag(k) * mag(2 * k) * mag(3 * k);
    if (v > best) [best, bestK] = [v, k];
  }
  return bestK * binHz;
}

/**
 * Monta o chart de baixo: ataques na grade da dificuldade, uma nota por vez, e a corda
 * (lane) pela altura — o quarto mais grave das notas vai no D (Mi), o mais agudo no K (Sol).
 * Holds nas notas com 3 tempos ou mais até a próxima; slaps nos 1º tempos mais fortes.
 */
export function basschart(
  onsets: BassOnset[],
  bpm: number,
  beatZero: number,
  p: BassParams,
): ChartNote[] {
  const spb = 60 / bpm;
  /** encaixa na grade; ataques longe dela (mais de 30% do passo) são descartados */
  const slot = (t: number) => {
    const x = ((t - beatZero) / spb) * p.div;
    const r = Math.round(x);
    return Math.abs(x - r) <= 0.3 && r >= 0 ? r / p.div : null;
  };
  // tempo inteiro pesa mais que contratempo, que pesa mais que semicolcheia
  const weight = (b: number) => (Number.isInteger(b) ? 1.3 : Number.isInteger(b * 2) ? 1 : 0.75);
  const cand = new Map<number, { beat: number; w: number; o: BassOnset }>();
  for (const o of onsets) {
    const b = o.rel >= 0.4 ? slot(o.t) : null;
    if (b === null) continue;
    const w = o.rel * weight(b);
    if ((cand.get(b)?.w ?? -1) < w) cand.set(b, { beat: b, w, o });
  }

  const times = onsets.map((o) => o.t);
  const span = times.length ? Math.max(...times) - Math.min(...times) : 0;
  const budget = Math.round(p.nps * span);
  const picked: { beat: number; o: BassOnset }[] = [];
  for (const c of [...cand.values()].sort((a, b) => b.w - a.w)) {
    if (picked.length >= budget) break;
    if (picked.some((x) => Math.abs(x.beat - c.beat) < p.minGapBeats - 1e-6)) continue;
    picked.push(c);
  }
  picked.sort((a, b) => a.beat - b.beat);

  // corda pela altura (escala log): quartis das notas escolhidas
  const logs = picked.map((x) => Math.log2(x.o.pitch)).sort((a, b) => a - b);
  // limite = última nota de cada quarto (altura igual ao limite fica na corda de baixo)
  const q = [0.25, 0.5, 0.75].map((f) => logs[Math.max(0, Math.floor(logs.length * f) - 1)] ?? 0);
  const laneOf = (hz: number) => q.filter((v) => Math.log2(hz) > v).length;
  const raws = picked.map((x) => x.o.raw).sort((a, b) => a - b);
  const strong = raws[Math.floor(raws.length * 0.8)] ?? Infinity;

  const out: ChartNote[] = [];
  picked.forEach((x, i) => {
    const lane = laneOf(x.o.pitch);
    if (p.slaps && x.beat % 4 === 0 && x.o.raw >= strong) {
      const a = lane < 2 ? 0 : 2; // D+F ou J+K
      out.push({ beat: x.beat, lane: a }, { beat: x.beat, lane: a + 1 });
      return;
    }
    const gap = (picked[i + 1]?.beat ?? x.beat) - x.beat;
    out.push(gap >= 3 ? { beat: x.beat, lane, length: gap - 1 } : { beat: x.beat, lane });
  });
  return out;
}
