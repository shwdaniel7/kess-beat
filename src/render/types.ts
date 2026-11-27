import type { JudgeEvent } from '$core/judge/judge';

/** O que o GameView precisa de qualquer renderizador de gameplay (pista 2D ou modo 3D). */
export interface GameRenderer {
  combo: number;
  fever: boolean;
  /** energia dos graves (0–1) */
  energy: number;
  /** 0–1; só modos que usam (Bocchi) */
  anxiety?: number;
  update(
    time: number,
    state: Uint8Array,
    events: JudgeEvent[],
    lanesDown: (lane: number) => boolean,
  ): void;
  triggerCutin(): void;
  destroy(): void;
}
