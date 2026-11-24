import { describe, expect, it } from 'vitest';
import { SongClock, type AudioTimeSource } from './clock';

/** Áudio fake: contextTime = perf/1000 − latência, com jitter opcional. */
function fakeSource(latency = 0.04) {
  const s = {
    perf: 1000,
    jitter: 0,
    now: () => s.perf,
    heard: () => ({ contextTime: s.perf / 1000 - latency + s.jitter, performanceTime: s.perf }),
  };
  return s satisfies AudioTimeSource;
}

describe('SongClock', () => {
  it('compensa a latência de saída', () => {
    const src = fakeSource(0.04);
    const c = new SongClock(src);
    c.start(1.0); // posição 0 toca em contextTime 1.0
    src.perf = 2000; // contextTime 2.0 agendado, mas ouvido 1.96
    c.sample();
    expect(c.now()).toBeCloseTo(0.96, 6);
  });

  it('é suave contra jitter pequeno', () => {
    const src = fakeSource(0);
    const c = new SongClock(src);
    c.start(0);
    let maxErr = 0;
    for (let f = 0; f < 600; f++) {
      src.perf += 16.667;
      src.jitter = (f % 2 ? 1 : -1) * 0.004; // ±4ms
      c.sample();
      maxErr = Math.max(maxErr, Math.abs(c.now() - src.perf / 1000));
    }
    expect(maxErr).toBeLessThan(0.0045);
  });

  it('salta quando o áudio pula muito', () => {
    const src = fakeSource(0);
    const c = new SongClock(src);
    c.start(0);
    src.perf += 16;
    c.sample();
    src.jitter = 0.2;
    c.sample();
    expect(c.now()).toBeCloseTo(src.perf / 1000 + 0.2, 6);
  });

  it('timeAt converte timestamps de input no passado', () => {
    const src = fakeSource(0);
    const c = new SongClock(src);
    c.start(0);
    src.perf = 5000;
    c.sample();
    expect(c.timeAt(4990)).toBeCloseTo(4.99, 6);
  });

  it('pausa congela a posição', () => {
    const src = fakeSource(0);
    const c = new SongClock(src);
    c.start(0);
    src.perf = 3000;
    c.sample();
    c.pause();
    src.perf = 9000;
    expect(c.now()).toBeCloseTo(3, 6);
  });
});
