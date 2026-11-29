import type { ChartNote } from '../../src/core/chart/types.ts';
import type { Peak } from './onset.ts';

/** Lanes do chart de bateria (5): 4 peças nas mãos + bumbo no pé. */
export const DRUM = { hihat: 0, snare: 1, tom: 2, crash: 3, kick: 4 } as const;

/** Faixas (Hz) de onde sai cada peça no áudio mixado. */
export const DRUM_BANDS = {
  kick: [30, 140],
  snare: [1500, 5000],
  hat: [7000, 11000],
} as const satisfies Record<string, [number, number]>;

export interface DrumParams {
  /** subdivisão do beat (1 = semínima, 2 = colcheia, 4 = semicolcheia) */
  div: number;
  /** notas por segundo desejadas */
  nps: number;
  /** menor distância entre duas notas da mesma peça (beats) */
  minGapBeats: number;
  hats: boolean;
  /** viradas (fim de frase e antes de prato): caixa e chimbal viram tom */
  toms: boolean;
  /** quantas peças das mãos ao mesmo tempo (o bumbo é o pé, não conta) */
  maxHands: number;
  /** fração máxima das notas no bumbo (o baixo vaza nos graves; sem teto vira só Espaço) */
  kickShare: number;
}

export const DRUM_DIFFICULTIES: Record<'easy' | 'normal' | 'hard', DrumParams> = {
  easy: {
    div: 1,
    nps: 1.8,
    minGapBeats: 1,
    hats: false,
    toms: false,
    maxHands: 1,
    kickShare: 0.45,
  },
  normal: {
    div: 2,
    nps: 3.2,
    minGapBeats: 0.5,
    hats: true,
    toms: true,
    maxHands: 2,
    kickShare: 0.35,
  },
  hard: { div: 4, nps: 5, minGapBeats: 0.25, hats: true, toms: true, maxHands: 2, kickShare: 0.3 },
};

export interface DrumPeaks {
  kick: Peak[];
  snare: Peak[];
  hat: Peak[];
}

/**
 * Monta um chart de bateria a partir dos ataques de cada faixa. O áudio é a mixagem
 * inteira (guitarra também cai nos médios), então um "jeito de rock" desempata:
 * bumbo pesa mais nos tempos 1 e 3, caixa nos tempos 2 e 4, prato abre compasso.
 */
export function drumchart(
  peaks: DrumPeaks,
  bpm: number,
  beatZero: number,
  p: DrumParams,
): ChartNote[] {
  const spb = 60 / bpm;
  const cand = new Map<string, { beat: number; lane: number; w: number }>();
  const add = (beat: number, lane: number, w: number) => {
    const k = `${beat}:${lane}`;
    if ((cand.get(k)?.w ?? -1) < w) cand.set(k, { beat, lane, w });
  };
  /** encaixa na grade; ataques longe dela (mais de 30% do passo) são descartados */
  const slot = (t: number) => {
    const x = ((t - beatZero) / spb) * p.div;
    const r = Math.round(x);
    return Math.abs(x - r) <= 0.3 && r >= 0 ? r / p.div : null;
  };
  const inBar = (b: number) => ((b % 4) + 4) % 4;
  // cada peça vaza nas faixas das outras com ~25–60% da força: abaixo disso é vazamento
  const MIN_REL = { kick: 0.7, snare: 0.5, hat: 0.3 };

  for (const k of peaks.kick) {
    const b = k.rel >= MIN_REL.kick ? slot(k.t) : null;
    if (b !== null) add(b, DRUM.kick, k.rel * (inBar(b) % 2 === 0 ? 1.3 : 1));
  }
  // a caixa é a pancada mais forte dos médios-agudos: ataques fracos ali são guitarra/chimbal
  const snareRaw = [...peaks.snare.map((s) => s.raw)].sort((a, b) => a - b);
  const snareTop = snareRaw[Math.floor(snareRaw.length * 0.9)] ?? 0;
  for (const s of peaks.snare) {
    const b = s.rel >= MIN_REL.snare && s.raw >= 0.6 * snareTop ? slot(s.t) : null;
    if (b === null) continue;
    // o estalo do bumbo também cai nesta faixa: caixa junto com bumbo só se for bem forte
    if (cand.has(`${b}:${DRUM.kick}`) && s.raw < 0.85 * snareTop) continue;
    // fora do 2 e do 4, só ataques que dominam a vizinhança (síncope de verdade)
    if (inBar(b) % 2 !== 1 && s.rel < 0.9) continue;
    add(b, DRUM.snare, s.rel * (inBar(b) % 2 === 1 ? 1.4 : 0.9));
  }
  const loud = [...peaks.hat.map((h) => h.raw)].sort((a, b) => a - b);
  const crashRaw = loud[Math.floor(loud.length * 0.9)] ?? Infinity;
  const crashes: number[] = [];
  for (const h of peaks.hat) {
    const b = h.rel >= MIN_REL.hat ? slot(h.t) : null;
    if (b === null) continue;
    if (inBar(b) === 0 && h.raw >= crashRaw && h.rel >= 0.8) {
      add(b, DRUM.crash, 1.5);
      crashes.push(b);
    } else if (p.hats) add(b, DRUM.hihat, h.rel * (Number.isInteger(b * 2) ? 0.8 : 0.6));
  }
  // viradas: nos 2 beats antes de um prato e no fim de cada frase de 8 compassos,
  // caixa e chimbal descem para o tom (fica a mais forte se as duas caem no mesmo tempo)
  if (p.toms) {
    const inFill = (b: number) =>
      crashes.some((x) => b >= x - 2 && b < x) || ((b % 32) + 32) % 32 >= 30;
    for (const [k, c] of [...cand]) {
      if ((c.lane !== DRUM.snare && c.lane !== DRUM.hihat) || !inFill(c.beat)) continue;
      cand.delete(k);
      add(c.beat, DRUM.tom, c.w);
    }
  }

  const times = [...peaks.kick, ...peaks.snare, ...peaks.hat].map((x) => x.t);
  const span = times.length ? Math.max(...times) - Math.min(...times) : 0;
  const budget = Math.round(p.nps * span);

  const byLane = new Map<number, number[]>();
  const hands = new Map<number, number>();
  const out: ChartNote[] = [];
  for (const c of [...cand.values()].sort((a, b) => b.w - a.w)) {
    if (out.length >= budget) break;
    if (c.lane === DRUM.kick && (byLane.get(DRUM.kick)?.length ?? 0) >= budget * p.kickShare)
      continue;
    const same = byLane.get(c.lane) ?? [];
    if (same.some((b) => Math.abs(b - c.beat) < p.minGapBeats - 1e-6)) continue;
    if (c.lane !== DRUM.kick && (hands.get(c.beat) ?? 0) >= p.maxHands) continue;
    // o prato já ocupa uma mão no mesmo tempo que o chimbal (e vice-versa): não os dois
    if (
      (c.lane === DRUM.crash || c.lane === DRUM.hihat) &&
      out.some(
        (n) => n.beat === c.beat && n.lane === (c.lane === DRUM.crash ? DRUM.hihat : DRUM.crash),
      )
    )
      continue;
    same.push(c.beat);
    byLane.set(c.lane, same);
    if (c.lane !== DRUM.kick) hands.set(c.beat, (hands.get(c.beat) ?? 0) + 1);
    out.push({ beat: c.beat, lane: c.lane });
  }
  return out.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
}
