import { describe, expect, it } from 'vitest';
import { DRUM, DRUM_BANDS, DRUM_DIFFICULTIES, drumchart } from './drumchart.ts';
import { findPeaks, onsetEnvelope } from './onset.ts';

const SR = 22050;

/** Groove sintético: bumbo nos tempos 1 e 3, caixa no 2 e 4, chimbal em colcheias. */
function groove(bpm: number, first: number, seconds: number) {
  const s = new Float32Array(Math.round(seconds * SR));
  const spb = 60 / bpm;
  let rng = 99;
  const noise = () => (rng = (rng * 1103515245 + 12345) >>> 0) / 0x80000000 - 1;
  const hit = (t: number, len: number, f: (i: number) => number) => {
    const start = Math.round(t * SR);
    for (let i = 0; i < len * SR && start + i < s.length; i++) s[start + i]! += f(i);
  };
  for (let k = 0; first + k * spb * 0.5 < seconds; k++) {
    const t = first + k * spb * 0.5;
    const beat = k / 2;
    // chimbal: ruído com sinal alternado = energia só perto de 11 kHz, bem curto
    hit(t, 0.03, (i) => (i % 2 ? -0.2 : 0.2) * Math.abs(noise()) * Math.exp(-i / (0.004 * SR)));
    if (!Number.isInteger(beat)) continue;
    if (beat % 2 === 0)
      // bumbo: seno grave que desce de 90 para 50 Hz
      hit(t, 0.25, (i) => {
        const x = i / SR;
        return 0.9 * Math.sin(2 * Math.PI * (50 + 40 * Math.exp(-x * 30)) * x) * Math.exp(-x * 12);
      });
    else hit(t, 0.12, (i) => 0.6 * noise() * Math.exp(-i / (0.03 * SR))); // caixa: ruído largo
  }
  return s;
}

describe('gerador de bateria', () => {
  const bpm = 150;
  const first = 0.5;
  const pcm = groove(bpm, first, 40);
  const peaks = {
    kick: findPeaks(onsetEnvelope(pcm, SR, [...DRUM_BANDS.kick])),
    snare: findPeaks(onsetEnvelope(pcm, SR, [...DRUM_BANDS.snare])),
    hat: findPeaks(onsetEnvelope(pcm, SR, [...DRUM_BANDS.hat])),
  };
  const notes = drumchart(peaks, bpm, first, { ...DRUM_DIFFICULTIES.hard, nps: 20 });
  const lane = (l: number) => notes.filter((n) => n.lane === l);

  it('põe o bumbo nos tempos 1 e 3 e a caixa no 2 e 4', () => {
    const kicks = lane(DRUM.kick);
    const snares = lane(DRUM.snare);
    expect(kicks.length).toBeGreaterThan(30);
    expect(snares.length).toBeGreaterThan(30);
    expect(kicks.filter((n) => n.beat % 2 === 0).length / kicks.length).toBeGreaterThan(0.9);
    expect(snares.filter((n) => n.beat % 2 === 1).length / snares.length).toBeGreaterThan(0.9);
  });

  it('acha o chimbal nas colcheias e respeita duas mãos por tempo', () => {
    expect(lane(DRUM.hihat).length).toBeGreaterThan(30);
    const hands = new Map<number, number>();
    for (const n of notes)
      if (n.lane !== DRUM.kick) hands.set(n.beat, (hands.get(n.beat) ?? 0) + 1);
    expect(Math.max(...hands.values())).toBeLessThanOrEqual(2);
  });

  it('o fácil não tem chimbal e respeita 1 beat entre notas da mesma peça', () => {
    const easy = drumchart(peaks, bpm, first, DRUM_DIFFICULTIES.easy);
    expect(easy.some((n) => n.lane === DRUM.hihat)).toBe(false);
    for (const l of [DRUM.kick, DRUM.snare]) {
      const b = easy.filter((n) => n.lane === l).map((n) => n.beat);
      for (let i = 1; i < b.length; i++) expect(b[i]! - b[i - 1]!).toBeGreaterThanOrEqual(1);
    }
  });
});
