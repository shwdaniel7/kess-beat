import { describe, expect, it } from 'vitest';
import type { CompiledNote } from '../chart/types';
import { Judge, NoteState, type JudgeEvent } from './judge';
import { OffsetStats, ScoreTracker } from './score';

let nextId = 0;
const tap = (time: number, lane = 0): CompiledNote => ({
  id: nextId++,
  lane,
  beat: 0,
  time,
  end: time,
  isHold: false,
  slideTo: null,
  bendTime: null,
});
const hold = (time: number, end: number, lane = 0): CompiledNote => ({
  ...tap(time, lane),
  end,
  isHold: true,
});

function mk(notes: CompiledNote[]) {
  notes.forEach((n, i) => (n.id = i));
  return new Judge(notes, 4);
}
const judges = (ev: JudgeEvent[]) =>
  ev
    .filter((e) => e.type === 'judge')
    .map((e) => (e.type === 'judge' ? `${e.part}:${e.judgement}` : ''));

describe('Judge — notas simples', () => {
  it('classifica pelas janelas', () => {
    const j = mk([tap(1), tap(2), tap(3), tap(4), tap(5)]);
    j.press(0, 1.01); // 10ms
    j.press(0, 2.04); // 40ms
    j.press(0, 2.93); // -70ms
    j.press(0, 4.12); // 120ms
    j.advance(6);
    expect(judges(j.drain())).toEqual([
      'head:kessoku',
      'head:perfect',
      'head:great',
      'head:good',
      'head:miss',
    ]);
  });

  it('pressão cedo demais é ghost e não consome a nota', () => {
    const j = mk([tap(1)]);
    j.press(0, 0.5);
    j.press(0, 1.0);
    const ev = j.drain();
    expect(ev[0]!.type).toBe('ghost');
    expect(judges(ev)).toEqual(['head:kessoku']);
  });

  it('nota passada vira miss no advance', () => {
    const j = mk([tap(1)]);
    j.advance(1.13);
    expect(j.drain()).toHaveLength(0);
    j.advance(1.131);
    expect(judges(j.drain())).toEqual(['head:miss']);
    expect(j.state[0]).toBe(NoteState.Missed);
    expect(j.done).toBe(true);
  });

  it('notas próximas na mesma lane: pega a mais antiga primeiro', () => {
    const j = mk([tap(1), tap(1.1)]);
    j.press(0, 1.05);
    j.press(0, 1.1);
    const ev = j.drain();
    expect(judges(ev)).toEqual(['head:perfect', 'head:kessoku']);
    const first = ev[0]!;
    expect(first.type === 'judge' && first.note.time).toBe(1);
  });

  it('lanes são independentes', () => {
    const j = mk([tap(1, 0), tap(1, 3)]);
    j.press(3, 1.0);
    j.advance(2);
    expect(judges(j.drain())).toEqual(['head:kessoku', 'head:miss']);
  });

  it('offset tem sinal (negativo = adiantado)', () => {
    const j = mk([tap(1)]);
    j.press(0, 0.97);
    const e = j.drain()[0]!;
    expect(e.type === 'judge' && e.offset).toBeCloseTo(-0.03);
  });
});

describe('Judge — holds', () => {
  it('segurar até o fim completa a cauda sozinho', () => {
    const j = mk([hold(1, 2)]);
    j.press(0, 1);
    expect(j.state[0]).toBe(NoteState.Holding);
    j.advance(2);
    expect(judges(j.drain())).toEqual(['head:kessoku', 'tail:perfect']);
    expect(j.state[0]).toBe(NoteState.HoldDone);
    j.release(0, 2.1); // soltar depois não muda nada
    expect(j.drain()).toHaveLength(0);
  });

  it('soltar perto do fim (dentro da tolerância) conta', () => {
    const j = mk([hold(1, 2)]);
    j.press(0, 1);
    j.release(0, 1.9);
    expect(judges(j.drain())).toEqual(['head:kessoku', 'tail:perfect']);
  });

  it('soltar cedo perde a cauda', () => {
    const j = mk([hold(1, 2)]);
    j.press(0, 1);
    j.release(0, 1.5);
    expect(judges(j.drain())).toEqual(['head:kessoku', 'tail:miss']);
    expect(j.state[0]).toBe(NoteState.HoldDropped);
  });

  it('errar a cabeça perde cabeça e cauda', () => {
    const j = mk([hold(1, 2)]);
    j.advance(1.5);
    expect(judges(j.drain())).toEqual(['head:miss', 'tail:miss']);
  });

  it('pressionar a lane durante um hold é ignorado', () => {
    const j = mk([hold(1, 2), tap(1.5, 1)]);
    j.press(0, 1);
    j.press(0, 1.2);
    expect(judges(j.drain())).toEqual(['head:kessoku']);
  });
});

describe('ScoreTracker', () => {
  it('All Perfect = 1.000.000 e rank SS', () => {
    const s = new ScoreTracker(3);
    s.add('kessoku');
    s.add('perfect');
    s.add('kessoku');
    expect(s.score).toBe(1_000_000);
    expect(s.rank).toBe('SS');
    expect(s.fullCombo && s.allPerfect).toBe(true);
  });

  it('miss quebra combo e reduz score', () => {
    const s = new ScoreTracker(4);
    s.add('perfect');
    s.add('perfect');
    s.add('miss');
    s.add('great');
    expect(s.combo).toBe(1);
    expect(s.maxCombo).toBe(2);
    // acc: (1+1+0+0.7)/4 = 0.675 → 607.500 + combo 2/4 → 50.000
    expect(s.score).toBe(657_500);
    expect(s.accuracy).toBeCloseTo(0.675);
    expect(s.rank).toBe('D');
    expect(s.fullCombo).toBe(false);
  });
});

describe('OffsetStats', () => {
  it('média e desvio', () => {
    const o = new OffsetStats();
    [0.01, -0.01, 0.02, 0].forEach((x) => o.add(x));
    expect(o.meanMs).toBeCloseTo(5);
    expect(o.stdMs).toBeCloseTo(12.91, 1);
  });
});

describe('Judge — notas de guitarra', () => {
  const slide = (time: number, end: number, from: number, to: number) => ({
    ...hold(time, end, from),
    slideTo: to,
  });
  const bend = (time: number, end: number, at: number, lane = 1) => ({
    ...hold(time, end, lane),
    bendTime: at,
  });

  it('slide: apertar a lane de destino transfere o hold e completa', () => {
    const j = mk([slide(1, 2, 0, 2)]);
    j.press(0, 1);
    j.press(2, 1.8); // passa para a corda de destino
    j.release(0, 1.85); // soltar a de origem não quebra
    j.advance(2);
    expect(judges(j.drain())).toEqual(['head:kessoku', 'tail:perfect']);
    expect(j.hasSlid(0)).toBe(true);
  });

  it('slide: sem passar para o destino, a cauda falha', () => {
    const j = mk([slide(1, 2, 0, 2)]);
    j.press(0, 1);
    j.advance(2);
    expect(judges(j.drain())).toEqual(['head:kessoku', 'tail:miss']);
  });

  it('bend: apertar a vizinha na marca é julgado; sem apertar é miss', () => {
    const ok = mk([bend(1, 3, 2)]);
    ok.press(1, 1);
    ok.press(2, 2.02); // vizinha, 20 ms depois da marca
    ok.advance(3);
    expect(judges(ok.drain())).toEqual(['head:kessoku', 'bend:kessoku', 'tail:perfect']);

    const miss = mk([bend(1, 3, 2)]);
    miss.press(1, 1);
    miss.advance(3);
    expect(judges(miss.drain())).toEqual(['head:kessoku', 'bend:miss', 'tail:perfect']);
  });

  it('cabeça perdida resolve tudo (contagem de objetos fecha)', () => {
    const j = mk([bend(1, 3, 2)]);
    j.advance(4);
    expect(judges(j.drain())).toEqual(['head:miss', 'tail:miss', 'bend:miss']);
  });

  it('lane não vizinha não conta como bend', () => {
    const j = mk([bend(1, 3, 2, 0), tap(2, 3)]);
    j.press(0, 1);
    j.press(3, 2); // lane 3 não é vizinha da 0: vira a nota normal
    expect(judges(j.drain())).toEqual(['head:kessoku', 'head:kessoku']);
  });
});
