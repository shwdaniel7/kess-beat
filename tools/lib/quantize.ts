import type { OnsetEnvelope } from './onset.ts';

export interface V1Note {
  time: number;
  lane: number;
  duration?: number;
}

export interface QuantizedNote {
  beat: number;
  lane: number;
  length?: number;
}

/**
 * Atraso humano/sistema da gravação: correlação entre os tempos das notas e o
 * envelope de onsets do áudio, procurando o deslocamento que melhor alinha.
 * Retorna o lag (s) — positivo = notas gravadas depois do som.
 */
export function estimateLag(
  times: number[],
  o: OnsetEnvelope,
  minLag = -0.15,
  maxLag = 0.25,
): number {
  // suaviza o envelope levemente (±2 frames) para tolerar jitter de gravação
  const sm = new Float64Array(o.env.length);
  for (let i = 0; i < o.env.length; i++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) s += o.env[i + k] ?? 0;
    sm[i] = s;
  }
  const at = (t: number) => {
    const x = (t - o.t0) / o.hop;
    const i = Math.floor(x);
    const fr = x - i;
    return (sm[i] ?? 0) * (1 - fr) + (sm[i + 1] ?? 0) * fr;
  };
  const lags: number[] = [];
  const scores: number[] = [];
  let bi = 0;
  for (let lag = minLag; lag <= maxLag + 1e-9; lag += 0.001) {
    let s = 0;
    for (const t of times) s += at(t - lag);
    lags.push(lag);
    scores.push(s);
    if (s > scores[bi]!) bi = scores.length - 1;
  }
  // centroide do pico (±20 ms), não o máximo: o ataque no envelope é assimétrico,
  // e o centroide é a mesma referência usada pela fase da grade em tempo.ts
  const lo = Math.max(0, bi - 20);
  const hi = Math.min(scores.length - 1, bi + 20);
  let floor = Infinity;
  for (let i = lo; i <= hi; i++) floor = Math.min(floor, scores[i]!);
  let wsum = 0;
  let lsum = 0;
  for (let i = lo; i <= hi; i++) {
    const w = scores[i]! - floor;
    wsum += w;
    lsum += w * lags[i]!;
  }
  const lag = wsum > 0 ? lsum / wsum : lags[bi]!;
  return Math.round(lag * 1000) / 1000;
}

export interface QuantizeResult {
  notes: QuantizedNote[];
  /** erro (ms) de cada nota em relação à grade, depois de remover o lag */
  residualsMs: number[];
  merged: number;
  holdsKept: number;
  holdsToTaps: number;
}

/**
 * Converte notas em segundos (v1) para beats numa grade de 1/`division`.
 * `beatZero` = tempo (s) do beat 0; `lag` é subtraído dos tempos antes.
 */
export interface QuantizeOptions {
  division?: number;
  minHoldBeats?: number;
  /**
   * Força de ataque do áudio (0–1) por tempo. Se dada, cada nota vai para a
   * posição da grade próxima que tem ataque real no áudio, e não só a mais próxima.
   */
  guide?: (t: number) => number;
  /** desvio esperado da gravação (s), usado para pesar a distância */
  sigma?: number;
}

/** Escolhe o beat da grade para uma nota (exato = posição não arredondada em beats). */
function pickBeat(
  exact: number,
  spb: number,
  beatZero: number,
  o: Required<QuantizeOptions>,
): number {
  const div = o.division;
  const nearest = Math.round(exact * div) / div;
  if (!o.guide) return nearest;
  let best = nearest;
  let bestScore = -Infinity;
  const reach = Math.ceil((0.12 / spb) * div);
  for (let k = -reach; k <= reach; k++) {
    const b = nearest + k / div;
    if (b < 0) continue;
    const dSec = (b - exact) * spb;
    if (Math.abs(dSec) > 0.12) continue;
    const t = beatZero + b * spb;
    // leve preferência por tempos fortes (beat, colcheia)
    const metric = Number.isInteger(b) ? 1.1 : Number.isInteger(b * 2) ? 1.05 : 1;
    const score = (0.15 + o.guide(t)) * metric * Math.exp(-0.5 * (dSec / o.sigma) ** 2);
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

export function quantize(
  v1: V1Note[],
  bpm: number,
  beatZero: number,
  lag: number,
  opts: QuantizeOptions = {},
): QuantizeResult {
  const o: Required<QuantizeOptions> = {
    division: 4,
    minHoldBeats: 1,
    guide: undefined as unknown as (t: number) => number,
    sigma: 0.05,
    ...opts,
  };
  const division = o.division;
  const minHoldBeats = o.minHoldBeats;
  const spb = 60 / bpm;
  const snap = (beat: number) => Math.round(beat * division) / division;
  const residualsMs: number[] = [];
  let holdsKept = 0;
  let holdsToTaps = 0;

  const raw = v1.map((n) => {
    const exact = (n.time - lag - beatZero) / spb;
    const beat = pickBeat(exact, spb, beatZero, o);
    residualsMs.push((exact - beat) * spb * 1000);
    let length = n.duration ? snap(n.duration / spb) : 0;
    if (length > 0 && length < minHoldBeats) {
      length = 0;
      holdsToTaps++;
    }
    return { beat, lane: n.lane, length };
  });

  // ordena e resolve colisões por lane
  raw.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
  const out: { beat: number; lane: number; length: number }[] = [];
  const lastInLane = new Map<number, { beat: number; length: number }>();
  let merged = 0;
  for (const n of raw) {
    const prev = lastInLane.get(n.lane);
    if (prev) {
      if (n.beat === prev.beat) {
        merged++;
        continue;
      }
      if (prev.beat + prev.length >= n.beat) {
        // nota cai dentro do hold anterior: encurta o hold
        const newLen = n.beat - prev.beat - 1 / division;
        if (newLen >= minHoldBeats) prev.length = newLen;
        else {
          prev.length = 0;
          holdsToTaps++;
        }
      }
    }
    const q = { beat: n.beat, lane: n.lane, length: n.length };
    out.push(q);
    lastInLane.set(n.lane, q);
  }

  const notes = out.map((n) => {
    if (n.length > 0) holdsKept++;
    return n.length > 0
      ? { beat: n.beat, lane: n.lane, length: n.length }
      : { beat: n.beat, lane: n.lane };
  });
  return { notes, residualsMs, merged, holdsKept, holdsToTaps };
}
