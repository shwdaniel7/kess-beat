import type { Judgement } from '../judge/judge';
import { ACC_WEIGHT } from '../judge/score';

/** Efeitos de um personagem. Neutro = NO_BUFFS. */
export interface Buffs {
  /** multiplicador de ganho do Fever */
  feverGain: number;
  /** duração do Fever (s de música) */
  feverDuration: number;
  /** bônus passivo: fração do valor de cada acerto somada ao bônus */
  bonusRate: number;
  /** quantos misses são perdoados (não quebram combo nem tiram HP) */
  safetyMisses: number;
}

export const NO_BUFFS: Buffs = { feverGain: 1, feverDuration: 8, bonusRate: 0, safetyMisses: 0 };

export interface Mods {
  suddenDeath: boolean;
  /** autoplay nunca falha */
  noFail: boolean;
}

const HP_DELTA: Record<Judgement, number> = {
  kessoku: 2,
  perfect: 2,
  great: 1,
  good: 0,
  miss: -10,
};
const FEVER_DELTA: Record<Judgement, number> = {
  kessoku: 1,
  perfect: 1,
  great: 0.5,
  good: 0.25,
  miss: -10,
};
/**
 * No Fever cada acerto rende +25% do seu valor em bônus. Com a barra enchendo a ~100
 * acertos, uma partida perfeita fica com ~7–13% de bônus para qualquer personagem
 * (ver o teste de equilíbrio em rules.test.ts).
 */
export const FEVER_BONUS = 0.25;
/** todas as ghost notes da Ryo juntas valem 1% do score (mais que isso a Ryo passa de 2x a Nijika) */
export const GHOST_TOTAL = 10_000;
/** score de accuracy (900k) dividido pelos objetos: base do bônus por acerto */
const ACC_PART = 900_000;

/**
 * Regras de partida em cima do julgamento: HP, Fever, bônus e efeitos de personagem.
 * Pura (sem DOM/áudio); o tempo é o da música, então pausa congela o Fever sozinha.
 */
export class GameRules {
  hp = 100;
  /** 0–100 */
  fever = 0;
  feverUntil = -Infinity;
  /** pontos acima do score de accuracy (Fever, Ryo) */
  bonus = 0;
  failed: string | null = null;
  private safety: number;
  private readonly hitValue: number;

  constructor(
    totalObjects: number,
    readonly buffs: Buffs = NO_BUFFS,
    readonly mods: Mods = { suddenDeath: false, noFail: false },
  ) {
    this.safety = buffs.safetyMisses;
    this.hitValue = ACC_PART / Math.max(1, totalObjects);
  }

  isFever(t: number): boolean {
    return t < this.feverUntil;
  }

  get feverReady(): boolean {
    return this.fever >= 100;
  }

  /** Liga o Fever se a barra estiver cheia. */
  activateFever(t: number): boolean {
    if (!this.feverReady || this.isFever(t) || this.failed) return false;
    this.feverUntil = t + this.buffs.feverDuration;
    this.fever = 0;
    return true;
  }

  /** Aplica um julgamento. Retorna se o combo deve ser mantido apesar de um miss. */
  judge(j: Judgement, t: number): { keepCombo: boolean } {
    if (this.failed) return { keepCombo: false };
    const fever = this.isFever(t);

    if (j === 'miss') {
      if (this.mods.suddenDeath && !this.mods.noFail) {
        this.failed = 'SUDDEN DEATH';
        return { keepCombo: false };
      }
      if (this.safety > 0) {
        this.safety--;
        return { keepCombo: true };
      }
    } else {
      this.bonus +=
        this.hitValue * ACC_WEIGHT[j] * ((fever ? FEVER_BONUS : 0) + this.buffs.bonusRate);
    }

    this.hp = Math.min(100, this.hp + HP_DELTA[j]);
    if (!fever) {
      const d = FEVER_DELTA[j];
      this.fever = Math.max(0, Math.min(100, this.fever + (d > 0 ? d * this.buffs.feverGain : d)));
    }
    if (this.hp <= 0 && !this.mods.noFail) {
      this.hp = 0;
      this.failed = 'HP ESGOTADO';
    }
    return { keepCombo: false };
  }

  /**
   * Ghost note acertada (de `total` no chart): só soma bônus, sem mexer em HP, Fever,
   * combo nem accuracy. O Fácil tem mais ghosts (mais espaço entre notas), por isso o
   * valor é dividido pelo total.
   */
  ghostHit(total: number): void {
    if (!this.failed) this.bonus += GHOST_TOTAL / Math.max(1, total);
  }

  /** quantos misses de proteção ainda restam */
  get safetyLeft(): number {
    return this.safety;
  }
}
