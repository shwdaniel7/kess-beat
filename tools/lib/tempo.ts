import type { OnsetEnvelope } from './onset.ts';

export interface TempoCandidate {
  bpm: number;
  /** força normalizada da periodicidade (0–1) */
  strength: number;
  /** tempo (s) de um beat da grade, em [0, período) */
  phase: number;
}

/** Componente de Fourier do envelope na frequência do BPM: módulo e fase. */
function probe(o: OnsetEnvelope, bpm: number): { mag: number; phase: number } {
  const f = bpm / 60;
  const w = 2 * Math.PI * f;
  let cr = 0;
  let ci = 0;
  let sum = 0;
  const { env, hop, t0 } = o;
  for (let i = 0; i < env.length; i++) {
    const e = env[i]!;
    if (e === 0) continue;
    const a = w * (t0 + i * hop);
    cr += e * Math.cos(a);
    ci -= e * Math.sin(a);
    sum += e;
  }
  const period = 60 / bpm;
  let phase = (-Math.atan2(ci, cr) / w) % period;
  if (phase < 0) phase += period;
  return { mag: sum > 0 ? Math.hypot(cr, ci) / sum : 0, phase };
}

/**
 * Procura BPM constante em [min, max], refina até 0,001 BPM.
 * Retorna candidatos ordenados por força (picos locais distintos).
 */
export function estimateTempo(o: OnsetEnvelope, min = 70, max = 230): TempoCandidate[] {
  const coarse: { bpm: number; mag: number }[] = [];
  for (let b = min; b <= max; b += 0.05) coarse.push({ bpm: b, mag: probe(o, b).mag });

  const peaks: { bpm: number; mag: number }[] = [];
  for (let i = 1; i < coarse.length - 1; i++) {
    const c = coarse[i]!;
    if (c.mag >= coarse[i - 1]!.mag && c.mag > coarse[i + 1]!.mag) peaks.push(c);
  }
  peaks.sort((a, b) => b.mag - a.mag);

  const out: TempoCandidate[] = [];
  for (const p of peaks.slice(0, 8)) {
    let best = p.bpm;
    let bestMag = p.mag;
    for (const step of [0.01, 0.001]) {
      const c = best;
      for (let b = c - step * 10; b <= c + step * 10; b += step) {
        const m = probe(o, b).mag;
        if (m > bestMag) {
          bestMag = m;
          best = b;
        }
      }
    }
    const r = probe(o, best);
    if (!out.some((x) => Math.abs(x.bpm - best) < 0.5))
      out.push({ bpm: Math.round(best * 1000) / 1000, strength: r.mag, phase: r.phase });
  }
  return out.sort((a, b) => b.strength - a.strength);
}

/** Fase do BPM em janelas de `windowSec`: mede se a grade "escorrega" ao longo da música. */
export function phaseDrift(o: OnsetEnvelope, bpm: number, windowSec = 20): number[] {
  const per = Math.round(windowSec / o.hop);
  const ref = probe(o, bpm).phase;
  const period = 60 / bpm;
  const out: number[] = [];
  for (let s = 0; s + per <= o.env.length; s += per) {
    const part: OnsetEnvelope = { ...o, env: o.env.subarray(s, s + per), t0: o.t0 + s * o.hop };
    let d = probe(part, bpm).phase - ref;
    d -= Math.round(d / period) * period;
    out.push(d);
  }
  return out;
}

/** Ajusta a escolha de BPM com uma dica (ex.: metadado antigo), resolvendo dobro/metade. */
export function pickTempo(cands: TempoCandidate[], hint?: number): TempoCandidate {
  const best = cands[0];
  if (!best) throw new Error('nenhum candidato de tempo');
  if (!hint) return best;
  // o candidato mais próximo da dica (±4%), se não for fraco demais
  let pick = best;
  let pickErr = Infinity;
  for (const c of cands) {
    if (c.strength < best.strength * 0.35) continue;
    const err = Math.abs(c.bpm - hint) / hint;
    if (err < 0.04 && err < pickErr) {
      pick = c;
      pickErr = err;
    }
  }
  return pick;
}
