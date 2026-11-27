import { expect, it } from 'vitest';
import { validateChart } from '../../src/core/chart/validate.ts';
import { AUTO_DIFFICULTIES, addSustains, autochart } from './autochart.ts';
import type { Peak } from './onset.ts';

// 60 s de semicolcheias a 120 BPM; tempos fortes mais altos, timbre variando
const peaks: Peak[] = Array.from({ length: 480 }, (_, i) => ({
  t: 0.1 + i * 0.125,
  raw: i % 4 === 0 ? 1 : 0.4,
  rel: i % 4 === 0 ? 1 : i % 2 === 0 ? 0.7 : 0.4,
  bright: ((i * 37) % 100) / 100,
}));

it('autochart respeita densidade, espaçamento, jacks e gera chart válido', () => {
  for (const [key, p] of Object.entries(AUTO_DIFFICULTIES)) {
    const notes = autochart(peaks, 120, 0.1, p);
    const taps = [...new Set(notes.map((n) => n.beat))];
    expect(Math.abs(taps.length - p.nps * 60) / (p.nps * 60), key).toBeLessThan(0.1);
    for (let i = 1; i < taps.length; i++)
      expect(taps[i]! - taps[i - 1]!, key).toBeGreaterThanOrEqual(p.minGapBeats - 1e-6);
    // sem jack < 0,3 s na mesma lane
    const last = new Map<number, number>();
    for (const n of notes) {
      const prev = last.get(n.lane);
      if (prev !== undefined && prev !== n.beat)
        expect((n.beat - prev) * 0.5, key).toBeGreaterThanOrEqual(0.3);
      last.set(n.lane, n.beat);
    }
    validateChart({
      format: 'kessoku-chart',
      version: 2,
      song: 't',
      difficulty: { name: key, level: 1 },
      lanes: 4,
      offsetMs: 100,
      timing: [{ beat: 0, bpm: 120 }],
      notes,
    });
  }
  // holds/slides/bends gerados só onde há respiro e sempre válidos
  const sus = addSustains(
    [
      { beat: 0, lane: 0 },
      { beat: 4, lane: 2 },
      { beat: 8, lane: 1 },
      { beat: 12, lane: 3 },
      { beat: 16, lane: 0 },
    ],
    AUTO_DIFFICULTIES.hard,
  );
  expect(sus.filter((n) => n.length).length).toBe(4);
  expect(sus.some((n) => n.slideTo !== undefined)).toBe(true);
  expect(sus.some((n) => n.bend !== undefined)).toBe(true);
  validateChart({
    format: 'kessoku-chart',
    version: 2,
    song: 't',
    difficulty: { name: 'x', level: 1 },
    lanes: 4,
    offsetMs: 0,
    timing: [{ beat: 0, bpm: 120 }],
    notes: sus,
  });
  // easy só usa colcheias ou tempos
  expect(
    autochart(peaks, 120, 0.1, AUTO_DIFFICULTIES.easy).every((n) => Number.isInteger(n.beat * 2)),
  ).toBe(true);
});
