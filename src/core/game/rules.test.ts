import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '$content/characters';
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

  it('Fever: enche em 100 acertos, dura o tempo do personagem e dá +25% do acerto', () => {
    const r = new GameRules(1000, { ...NO_BUFFS, feverDuration: 15 });
    for (let i = 0; i < 100; i++) r.judge('perfect', i * 0.05);
    expect(r.feverReady).toBe(true);
    expect(r.activateFever(5)).toBe(true);
    expect(r.isFever(19.9)).toBe(true);
    expect(r.isFever(20)).toBe(false);
    r.judge('perfect', 6);
    expect(r.bonus).toBeCloseTo(225); // 900k / 1000 objetos × 25%
    r.judge('perfect', 21);
    expect(r.bonus).toBeCloseTo(225);
  });

  it('ganho de Fever multiplicado (Bocchi) e bônus passivo (Ryo)', () => {
    const b = new GameRules(100, { ...NO_BUFFS, feverGain: 1.5 });
    b.judge('perfect', 0);
    expect(b.fever).toBe(1.5);
    const r = new GameRules(100, { ...NO_BUFFS, bonusRate: 0.1 });
    r.judge('great', 0);
    expect(r.bonus).toBeCloseTo(9000 * 0.7 * 0.1);
  });

  it('ghost note (Ryo) só soma bônus', () => {
    const r = new GameRules(100);
    r.judge('miss', 0);
    const { hp, fever } = r;
    r.ghostHit(4);
    expect(r.bonus).toBeCloseTo(2500);
    expect([r.hp, r.fever]).toEqual([hp, fever]);
  });
});

describe('equilíbrio entre personagens', () => {
  // partida perfeita: 476 objetos a ~5 por segundo, Fever ligado assim que enche (autoplay)
  function perfectRunBonus(buffs: typeof NO_BUFFS, ghosts = 0) {
    const total = 476;
    const r = new GameRules(total, buffs);
    for (let i = 0; i < ghosts; i++) r.ghostHit(ghosts);
    for (let i = 0; i < total; i++) {
      const t = i * 0.19;
      if (r.feverReady) r.activateFever(t);
      r.judge('kessoku', t);
    }
    return r.bonus / 1_000_000;
  }

  it('bônus de uma partida perfeita fica entre 5% e 15% para todo mundo', () => {
    // a Ryo ainda acerta todas as ghost notes do Groove Zone (+1%)
    const ratios = CHARACTERS.map(
      (c) => [c.id, perfectRunBonus(c.buffs, c.id === 'ryo' ? 10 : 0)] as const,
    );
    for (const [id, ratio] of ratios) {
      expect(ratio, id).toBeGreaterThan(0.05);
      expect(ratio, id).toBeLessThan(0.15);
    }
    // e ninguém ganha do outro por mais de 2x
    const vals = ratios.map(([, v]) => v);
    expect(Math.max(...vals) / Math.min(...vals)).toBeLessThan(2);
  });
});
