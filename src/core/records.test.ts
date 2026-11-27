import { expect, it } from 'vitest';
import { mergeRecord, type Record } from './records';

const r = (score: number, fc = false): Record => ({
  score,
  accuracy: 0.9,
  rank: 'A',
  fullCombo: fc,
  allPerfect: false,
  character: 'bocchi',
  date: '2026-11-24',
});

it('mergeRecord: score maior vence e o FC antigo não se perde', () => {
  expect(mergeRecord(undefined, r(5)).score).toBe(5);
  const m = mergeRecord(r(900, true), r(950, false));
  expect(m.score).toBe(950);
  expect(m.fullCombo).toBe(true);
  expect(mergeRecord(r(950), r(900)).score).toBe(950);
});
