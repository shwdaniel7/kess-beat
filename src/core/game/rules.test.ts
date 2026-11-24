import { describe, expect, it } from 'vitest';
import { GameRules, NO_BUFFS } from './rules';

describe('GameRules', () => {
  it('HP cai com miss e falha em 0', () => {
    const r = new GameRules(100);
    for (let i = 0; i < 9; i++) r.judge('miss', i);
    expect(r.hp).toBe(10);
    expect(r.failed).toBeNull();
    r.judge('miss', 10);
    expect(r.failed).toBe('HP ESGOTADO');
  });

  it('noFail (autoplay) nunca falha', () => {
    const r = new GameRules(100, NO_BUFFS, { suddenDeath: true, noFail: true });
    for (let i = 0; i < 20; i++) r.judge('miss', i);
    expect(r.failed).toBeNull();
  });

  it('Sudden Death falha no primeiro miss, mesmo com proteção', () => {
    const r = new GameRules(
      100,
      { ...NO_BUFFS, safetyMisses: 3 },
      { suddenDeath: true, noFail: false },
    );
    r.judge('perfect', 0);
    r.judge('miss', 1);
    expect(r.failed).toBe('SUDDEN DEATH');
  });

  it('proteção (Nijika) perdoa os 3 primeiros misses', () => {
    const r = new GameRules(100, { ...NO_BUFFS, safetyMisses: 3 });
    expect([1, 2, 3, 4].map((t) => r.judge('miss', t).keepCombo)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(r.hp).toBe(90);
  });

  it('Fever: enche, ativa, dura o tempo do personagem e dá bônus igual ao valor do acerto', () => {
    const r = new GameRules(1000, { ...NO_BUFFS, feverDuration: 15 });
    for (let i = 0; i < 50; i++) r.judge('perfect', i * 0.1);
    expect(r.feverReady).toBe(true);
    expect(r.activateFever(5)).toBe(true);
    expect(r.isFever(19.9)).toBe(true);
    expect(r.isFever(20)).toBe(false);
    r.judge('perfect', 6);
    expect(r.bonus).toBeCloseTo(900); // 900k / 1000 objetos × peso 1
    r.judge('perfect', 21);
    expect(r.bonus).toBeCloseTo(900);
  });

  it('ganho de Fever multiplicado (Bocchi) e bônus passivo (Ryo)', () => {
    const b = new GameRules(100, { ...NO_BUFFS, feverGain: 1.5 });
    b.judge('perfect', 0);
    expect(b.fever).toBe(3);
    const r = new GameRules(100, { ...NO_BUFFS, bonusRate: 0.1 });
    r.judge('great', 0);
    expect(r.bonus).toBeCloseTo(9000 * 0.7 * 0.1);
  });
});
