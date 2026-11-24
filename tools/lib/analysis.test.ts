import { describe, expect, it } from 'vitest';
import { onsetEnvelope } from './onset.ts';
import { estimateLag, quantize } from './quantize.ts';
import { estimateTempo, phaseDrift, pickTempo } from './tempo.ts';

const SR = 22050;

/** Faixa sintética: clique a cada beat (com acento a cada 4) + colcheias fracas. */
function clickTrack(bpm: number, firstBeat: number, seconds: number) {
  const s = new Float32Array(Math.round(seconds * SR));
  const spb = 60 / bpm;
  let rng = 12345;
  const noise = () => (rng = (rng * 1103515245 + 12345) >>> 0) / 0x80000000 - 1;
  for (let k = 0; firstBeat + k * spb * 0.5 < seconds; k++) {
    const t = firstBeat + k * spb * 0.5;
    const amp = k % 8 === 0 ? 1 : k % 2 === 0 ? 0.7 : 0.25;
    const start = Math.round(t * SR);
    for (let i = 0; i < 0.03 * SR && start + i < s.length; i++)
      s[start + i]! += amp * noise() * Math.exp(-i / (0.005 * SR));
  }
  return s;
}

describe('detecção de tempo', () => {
  const bpm = 174.5;
  const first = 0.37;
  const env = onsetEnvelope(clickTrack(bpm, first, 60), SR);

  it('acha o BPM com precisão de 0,02', () => {
    const pick = pickTempo(estimateTempo(env, 120, 220), 175);
    expect(Math.abs(pick.bpm - bpm)).toBeLessThan(0.02);
  });

  it('acha a fase com erro < 6 ms e sem drift', () => {
    const pick = pickTempo(estimateTempo(env, 120, 220), 175);
    const spb = 60 / bpm;
    let d = pick.phase - (first % spb);
    d -= Math.round(d / spb) * spb;
    expect(Math.abs(d)).toBeLessThan(0.006);
    for (const x of phaseDrift(env, pick.bpm)) expect(Math.abs(x)).toBeLessThan(0.006);
  });

  it('estima o atraso de gravação das notas', () => {
    const spb = 60 / bpm;
    const times = Array.from({ length: 100 }, (_, k) => first + 8 * spb + k * spb + 0.06);
    expect(estimateLag(times, env)).toBeCloseTo(0.06, 2);
  });
});

describe('quantize', () => {
  it('encaixa na grade, remove duplicatas e trata holds', () => {
    const spb = 0.5; // 120 bpm
    const r = quantize(
      [
        { time: 1.02 + 0.05, lane: 0 }, // beat 2 (+20ms de erro, +50ms de lag)
        { time: 1.06, lane: 0 }, // mesma posição → duplicata
        { time: 1.5 + 0.05, lane: 1, duration: 0.2 }, // hold curto → tap
        { time: 2.0 + 0.05, lane: 2, duration: 1.0 }, // hold de 2 beats
        { time: 2.5 + 0.05, lane: 2 }, // dentro do hold → encurta
      ],
      120,
      0,
      0.05,
    );
    expect(r.notes).toEqual([
      { beat: 2, lane: 0 },
      { beat: 3, lane: 1 },
      { beat: 4, lane: 2 },
      { beat: 5, lane: 2 },
    ]);
    expect(r.merged).toBe(1);
    expect(r.holdsToTaps).toBe(2);
    expect(Math.abs(r.residualsMs[0]!)).toBeCloseTo(20, 0);
    void spb;
  });
});
