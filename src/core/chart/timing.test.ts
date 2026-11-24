import { describe, expect, it } from 'vitest';
import { TimingMap } from './timing';

describe('TimingMap', () => {
  it('BPM constante: 120 bpm = 0,5 s por beat', () => {
    const t = new TimingMap([{ beat: 0, bpm: 120 }]);
    expect(t.beatToSec(4)).toBeCloseTo(2);
    expect(t.secToBeat(2)).toBeCloseTo(4);
  });

  it('mudança de BPM no meio', () => {
    // 8 beats a 120 (4 s), depois 60 bpm (1 s por beat)
    const t = new TimingMap([
      { beat: 8, bpm: 60 },
      { beat: 0, bpm: 120 },
    ]);
    expect(t.beatToSec(8)).toBeCloseTo(4);
    expect(t.beatToSec(10)).toBeCloseTo(6);
    expect(t.secToBeat(6)).toBeCloseTo(10);
    expect(t.bpmAt(7.99)).toBe(120);
    expect(t.bpmAt(8)).toBe(60);
  });

  it('ida e volta é estável', () => {
    const t = new TimingMap([
      { beat: 0, bpm: 190 },
      { beat: 64, bpm: 95 },
      { beat: 96, bpm: 190 },
    ]);
    for (const b of [0, 1.25, 63.9, 64, 80.5, 96, 200]) {
      expect(t.secToBeat(t.beatToSec(b))).toBeCloseTo(b, 9);
    }
  });

  it('valida entrada', () => {
    expect(() => new TimingMap([])).toThrow();
    expect(() => new TimingMap([{ beat: 1, bpm: 120 }])).toThrow();
    expect(() => new TimingMap([{ beat: 0, bpm: 0 }])).toThrow();
  });
});
