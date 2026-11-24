import type { ChartNote } from '../../src/core/chart/types.ts';
import type { Peak } from './onset.ts';

export interface AutoParams {
  /** notas por segundo desejadas (média no trecho com música) */
  nps: number;
  /** menor distância entre notas (beats) */
  minGapBeats: number;
  /** menor subdivisão permitida (2 = colcheia, 4 = semicolcheia) */
  maxDivision: number;
  /** aceita ataques fora da grade (síncopes, tempo variável) */
  offGrid: boolean;
  /** fração das notas que viram acorde (2 teclas) */
  chordRate: number;
}

export const AUTO_DIFFICULTIES: Record<'easy' | 'normal' | 'hard', AutoParams> = {
  easy: { nps: 1.7, minGapBeats: 1, maxDivision: 2, offGrid: false, chordRate: 0 },
  normal: { nps: 3.1, minGapBeats: 0.5, maxDivision: 4, offGrid: true, chordRate: 0.03 },
  hard: { nps: 4.8, minGapBeats: 0.25, maxDivision: 4, offGrid: true, chordRate: 0.07 },
};

/** repetir a mesma lane mais rápido que isso vira "jack" difícil */
const JACK_SEC = 0.3;
/** distância máxima (s) para um ataque ser considerado "na grade" */
const SNAP_SEC = 0.025;

interface Cand {
  beat: number;
  score: number;
  bright: number;
  strong: boolean;
}

/**
 * Gera notas a partir dos ataques do áudio: escolhe os mais fortes (pesando tempos
 * fortes) até a densidade alvo, respeitando o espaçamento mínimo, e distribui as
 * lanes pelo timbre (graves à esquerda, agudos à direita) sem jacks rápidos.
 * Determinístico: mesma música → mesmo chart.
 */
export function autochart(
  peaks: Peak[],
  bpm: number,
  beatZero: number,
  p: AutoParams,
): ChartNote[] {
  if (peaks.length === 0) return [];
  const spb = 60 / bpm;
  const raws = peaks.map((x) => x.raw).sort((a, b) => a - b);
  const loud = raws[Math.floor(raws.length * 0.95)] || 1;

  const cands: Cand[] = [];
  for (const pk of peaks) {
    const exact = (pk.t - beatZero) / spb;
    const snapped = Math.round(exact * 4) / 4;
    const onGrid = Math.abs(snapped - exact) * spb <= SNAP_SEC;
    if (!onGrid && !p.offGrid) continue;
    const beat = onGrid ? snapped : Math.round(exact * 48) / 48;
    if (beat < 0) continue;
    let metric = 0.5;
    if (onGrid) {
      if (Number.isInteger(beat)) metric = 1;
      else if (Number.isInteger(beat * 2)) metric = 0.85;
      else if (p.maxDivision >= 4) metric = 0.7;
      else continue;
    }
    const score = pk.rel * metric * (0.5 + 0.5 * Math.min(1, pk.raw / loud));
    cands.push({
      beat,
      score,
      bright: pk.bright,
      strong: onGrid && Number.isInteger(beat) && pk.rel > 0.85,
    });
  }

  // seleção gulosa pelos mais fortes, com espaçamento mínimo
  const span = peaks[peaks.length - 1]!.t - peaks[0]!.t || 1;
  const target = Math.round(p.nps * span);
  const order = [...cands].sort((a, b) => b.score - a.score || a.beat - b.beat);
  const chosen: Cand[] = [];
  const beats: number[] = []; // ordenado, para busca binária
  const EPS = 1e-6;
  for (const c of order) {
    if (chosen.length >= target) break;
    let lo = 0;
    let hi = beats.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (beats[mid]! < c.beat) lo = mid + 1;
      else hi = mid;
    }
    const prev = beats[lo - 1];
    const next = beats[lo];
    if (prev !== undefined && c.beat - prev < p.minGapBeats - EPS) continue;
    if (next !== undefined && next - c.beat < p.minGapBeats - EPS) continue;
    beats.splice(lo, 0, c.beat);
    chosen.push(c);
  }
  chosen.sort((a, b) => a.beat - b.beat);

  // lanes pelo timbre (posição no ranking de brilho), corrigindo jacks rápidos
  const ranks = [...chosen].sort((a, b) => a.bright - b.bright);
  const laneOf = new Map<Cand, number>();
  ranks.forEach((c, i) => laneOf.set(c, Math.min(3, Math.floor((i / ranks.length) * 4))));

  const chordCut = [...chosen]
    .filter((c) => c.strong)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.round(chosen.length * p.chordRate));
  const chords = new Set(chordCut);

  const notes: ChartNote[] = [];
  const lastBeat = [-Infinity, -Infinity, -Infinity, -Infinity];
  let prevLane = -1;
  let run = 0;
  for (const c of chosen) {
    let lane = laneOf.get(c)!;
    const tooFast = (l: number) => (c.beat - lastBeat[l]!) * spb < JACK_SEC;
    if (tooFast(lane) || (lane === prevLane && run >= 2)) {
      let best = -1;
      for (const l of [0, 1, 2, 3].sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane)))
        if (l !== prevLane && !tooFast(l)) {
          best = l;
          break;
        }
      if (best >= 0) lane = best;
    }
    run = lane === prevLane ? run + 1 : 1;
    prevLane = lane;
    lastBeat[lane] = c.beat;
    notes.push({ beat: c.beat, lane });
    if (chords.has(c)) {
      const mirror = 3 - lane;
      if (!tooFast(mirror)) {
        lastBeat[mirror] = c.beat;
        notes.push({ beat: c.beat, lane: mirror });
      }
    }
  }
  // shortcut: sem holds — detectar notas sustentadas no áudio é outro problema; o editor adiciona
  return notes;
}
