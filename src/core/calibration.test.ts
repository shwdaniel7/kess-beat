import { expect, it } from 'vitest';
import { tapOffset } from './calibration';

it('tapOffset: mediana do erro, ignorando um tap fora', () => {
  const taps = [0.53, 1.03, 1.52, 2.04, 2.53, 3.03, 3.51, 4.27, 4.53]; // 120 bpm, ~+30ms, um tap perdido
  const r = tapOffset(taps, 0.5)!;
  expect(r.offset).toBeCloseTo(0.03, 3);
  expect(tapOffset([0.5, 1], 0.5)).toBeNull();
  expect(tapOffset([0.48, 0.98, 1.48, 1.98, 2.48, 2.98, 3.48, 3.98], 0.5)!.offset).toBeCloseTo(
    -0.02,
  );
});
