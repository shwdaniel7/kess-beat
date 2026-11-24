/**
 * Fonte de tempo do áudio. Na prática é um AudioContext; nos testes, um fake.
 */
export interface AudioTimeSource {
  /** performance.now() em ms */
  now(): number;
  /**
   * Mapeia "o que está saindo no alto-falante agora": o contextTime sendo ouvido
   * no instante performanceTime (ms). Já inclui a latência de saída.
   */
  heard(): { contextTime: number; performanceTime: number };
}

/** Cria a fonte a partir de um AudioContext real. */
export function audioContextSource(ctx: AudioContext): AudioTimeSource {
  const hasTs = typeof ctx.getOutputTimestamp === 'function';
  return {
    now: () => performance.now(),
    heard: () => {
      if (hasTs) {
        const ts = ctx.getOutputTimestamp();
        // Alguns navegadores devolvem 0/undefined antes do primeiro quantum de áudio.
        if (ts.contextTime && ts.performanceTime)
          return { contextTime: ts.contextTime, performanceTime: ts.performanceTime };
      }
      const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
      return { contextTime: ctx.currentTime - latency, performanceTime: performance.now() };
    },
  };
}

/**
 * Relógio da música: converte instantes do performance.now() em posição (s) no
 * arquivo de áudio, *como ouvida*. Suavizado: o áudio avança em blocos e o
 * getOutputTimestamp oscila alguns ms; aqui o tempo é uma reta de inclinação 1
 * que é corrigida aos poucos, e só "salta" se o erro passar de `snapThreshold`.
 */
export class SongClock {
  private readonly src: AudioTimeSource;
  /** contextTime em que a posição 0 do áudio toca (pode estar no futuro). */
  private anchorCtx = 0;
  private running = false;
  private pausedPos = 0;

  /** modelo suavizado: pos(p) = basePos + (p − basePerf)/1000 */
  private basePos = 0;
  private basePerf = 0;
  private hasModel = false;

  /** fração do erro corrigida por amostra */
  smoothing = 0.08;
  /** erro (s) acima do qual o relógio salta em vez de deslizar */
  snapThreshold = 0.05;
  /** último erro medido entre o modelo e o áudio (s), para diagnóstico */
  lastDrift = 0;

  constructor(src: AudioTimeSource) {
    this.src = src;
  }

  /** Começa a contar: a posição 0 do áudio toca no contextTime `zeroAtCtx`. */
  start(zeroAtCtx: number): void {
    this.anchorCtx = zeroAtCtx;
    this.running = true;
    this.hasModel = false;
    this.sample();
  }

  pause(): void {
    if (!this.running) return;
    this.pausedPos = this.timeAt(this.src.now());
    this.running = false;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Posição bruta, sem suavização. */
  private rawAt(perfMs: number): number {
    const h = this.src.heard();
    const heardCtx = h.contextTime + (perfMs - h.performanceTime) / 1000;
    return heardCtx - this.anchorCtx;
  }

  /** Atualiza o modelo com uma nova amostra do áudio. Chame uma vez por frame. */
  sample(): void {
    if (!this.running) return;
    const p = this.src.now();
    const raw = this.rawAt(p);
    if (!this.hasModel) {
      this.basePos = raw;
      this.basePerf = p;
      this.hasModel = true;
      this.lastDrift = 0;
      return;
    }
    const predicted = this.basePos + (p - this.basePerf) / 1000;
    const err = raw - predicted;
    this.lastDrift = err;
    this.basePerf = p;
    this.basePos = Math.abs(err) > this.snapThreshold ? raw : predicted + err * this.smoothing;
  }

  /** Posição da música (s) no instante `perfMs` do performance.now(). */
  timeAt(perfMs: number): number {
    if (!this.running) return this.pausedPos;
    if (!this.hasModel) return this.rawAt(perfMs);
    return this.basePos + (perfMs - this.basePerf) / 1000;
  }

  now(): number {
    return this.timeAt(this.src.now());
  }
}
