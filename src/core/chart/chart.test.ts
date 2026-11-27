import { describe, expect, it } from 'vitest';
import { compileChart } from './compile';
import { densestWindow, soloWindows } from './sections';
import type { ChartV2 } from './types';
import { ChartError, validateChart } from './validate';

const base = (): ChartV2 => ({
  format: 'kessoku-chart',
  version: 2,
  song: 'test',
  difficulty: { name: 'NORMAL', level: 5 },
  lanes: 4,
  offsetMs: 500,
  timing: [{ beat: 0, bpm: 120 }],
  notes: [
    { beat: 2, lane: 1 },
    { beat: 0, lane: 0 },
    { beat: 1, lane: 3, length: 2 },
  ],
});

describe('validateChart', () => {
  it('aceita chart válido', () => {
    expect(validateChart(base())).toBeTruthy();
  });

  it('lista todos os problemas', () => {
    const bad = { ...base(), version: 1, lanes: 0, timing: [] } as unknown;
    try {
      validateChart(bad);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ChartError);
      expect((e as ChartError).problems.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('detecta nota dentro de hold na mesma lane', () => {
    const c = base();
    c.notes.push({ beat: 2, lane: 3 });
    expect(() => validateChart(c)).toThrow(/colide/);
  });

  it('rejeita lane fora do intervalo', () => {
    const c = base();
    c.notes.push({ beat: 5, lane: 4 });
    expect(() => validateChart(c)).toThrow(/lane inválida/);
  });
});

describe('soloWindows', () => {
  it('usa a seção marcada, em segundos', () => {
    const c = base();
    c.sections = [{ kind: 'solo', beat: 2, endBeat: 6 }];
    expect(soloWindows(compileChart(validateChart(c)))).toEqual([{ start: 1.5, end: 3.5 }]);
  });

  it('sem marcação, pega o trecho mais denso', () => {
    expect(densestWindow([0, 5, 5.1, 5.2, 9], 1)).toEqual({ start: 5, end: 6 });
  });

  it('rejeita seção inválida', () => {
    const c = base();
    c.sections = [{ kind: 'solo', beat: 4, endBeat: 2 }];
    expect(() => validateChart(c)).toThrow(/sections/);
  });
});

describe('compileChart', () => {
  it('converte beats em segundos com offset e ordena', () => {
    const c = compileChart(base());
    expect(c.notes.map((n) => n.time)).toEqual([0.5, 1.0, 1.5]);
    expect(c.notes.map((n) => n.id)).toEqual([0, 1, 2]);
    const hold = c.notes[1]!;
    expect(hold.isHold).toBe(true);
    expect(hold.end).toBeCloseTo(2.0);
    expect(c.judgeCount).toBe(4);
    expect(c.lastTime).toBeCloseTo(2.0);
  });
});
