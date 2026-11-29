import { describe, expect, it } from 'vitest';
import { BASS_DIFFICULTIES, basschart, bassPitch, type BassOnset } from './basschart.ts';

const SR = 22050;

describe('bassPitch', () => {
  it('acha a fundamental mesmo com o 2º harmônico mais forte', () => {
    const s = new Float32Array(SR);
    for (let i = 0; i < s.length; i++) {
      const x = i / SR;
      s[i] = 0.3 * Math.sin(2 * Math.PI * 55 * x) + 0.6 * Math.sin(2 * Math.PI * 110 * x);
    }
    expect(bassPitch(s, SR, 0.1)).toBeCloseTo(55, -1);
  });
});

describe('basschart', () => {
  // 120 BPM, um ataque por tempo; a altura sobe e desce a cada compasso
  const bpm = 120;
  const onsets: BassOnset[] = Array.from({ length: 32 }, (_, i) => ({
    t: i * 0.5,
    raw: i % 4 === 0 ? 2 : 1,
    rel: 1,
    bright: 0,
    pitch: [41, 55, 73, 98][i % 4]!,
  }));

  it('põe a nota mais grave no D e a mais aguda no K', () => {
    const notes = basschart(onsets, bpm, 0, { ...BASS_DIFFICULTIES.normal, slaps: false });
    expect(notes.slice(0, 4).map((n) => n.lane)).toEqual([0, 1, 2, 3]);
  });

  it('slap (2 teclas vizinhas) só no 1º tempo forte', () => {
    const notes = basschart(onsets, bpm, 0, BASS_DIFFICULTIES.normal);
    const atZero = notes.filter((n) => n.beat === 0).map((n) => n.lane);
    expect(atZero).toEqual([0, 1]);
    expect(notes.filter((n) => n.beat === 1)).toHaveLength(1);
  });

  it('uma nota por vez e hold quando a próxima está 3 tempos ou mais longe', () => {
    const sparse = onsets.filter((_, i) => i % 4 === 0); // um por compasso
    const notes = basschart(sparse, bpm, 0, BASS_DIFFICULTIES.easy);
    expect(notes[0]).toEqual({ beat: 0, lane: expect.any(Number), length: 3 });
    const beats = notes.map((n) => n.beat);
    expect(new Set(beats).size).toBe(beats.length);
  });
});
