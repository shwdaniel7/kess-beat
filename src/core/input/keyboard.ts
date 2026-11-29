export interface LaneInput {
  lane: number;
  down: boolean;
  /** performance.now() do evento (event.timeStamp), não do frame */
  perfMs: number;
}

export type ControlKey = 'pause' | 'restart' | 'fever';

/**
 * Teclado → eventos de lane com timestamp do próprio evento.
 * Os eventos são enfileirados e consumidos pelo loop do jogo a cada frame.
 */
export class KeyboardInput {
  private readonly queue: LaneInput[] = [];
  private readonly down = new Set<number>();
  private readonly codeToLane = new Map<string, number>();
  private readonly onControl: (k: ControlKey) => void;
  private attached = false;
  /** Espaço; Enter quando o Espaço é uma lane (o bumbo da Nijika) */
  readonly feverKey: string;

  constructor(keybinds: string[], onControl: (k: ControlKey) => void) {
    keybinds.forEach((code, lane) => this.codeToLane.set(code, lane));
    this.feverKey = this.codeToLane.has('Space') ? 'Enter' : 'Space';
    this.onControl = onControl;
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener('keydown', this.onDown, { capture: true });
    window.addEventListener('keyup', this.onUp, { capture: true });
    window.addEventListener('blur', this.releaseAll);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('keydown', this.onDown, { capture: true });
    window.removeEventListener('keyup', this.onUp, { capture: true });
    window.removeEventListener('blur', this.releaseAll);
    this.down.clear();
    this.queue.length = 0;
  }

  /** Eventos pendentes, em ordem de tempo. */
  drain(): LaneInput[] {
    if (this.queue.length === 0) return [];
    const out = this.queue.splice(0);
    out.sort((a, b) => a.perfMs - b.perfMs);
    return out;
  }

  isDown(lane: number): boolean {
    return this.down.has(lane);
  }

  private stamp(e: KeyboardEvent): number {
    // event.timeStamp compartilha a origem do performance.now() nos navegadores atuais;
    // se vier algo absurdo (ex.: epoch), cai para agora.
    const now = performance.now();
    const ts = e.timeStamp;
    return ts > 0 && ts <= now + 5 && now - ts < 1000 ? ts : now;
  }

  private onDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape') {
      e.preventDefault();
      this.onControl('pause');
      return;
    }
    if (e.code === 'Backquote') {
      e.preventDefault();
      this.onControl('restart');
      return;
    }
    if (e.code === this.feverKey) {
      e.preventDefault();
      if (!e.repeat) this.onControl('fever');
      return;
    }
    const lane = this.codeToLane.get(e.code);
    if (lane === undefined) return;
    e.preventDefault();
    if (e.repeat || this.down.has(lane)) return;
    this.down.add(lane);
    this.queue.push({ lane, down: true, perfMs: this.stamp(e) });
  };

  private onUp = (e: KeyboardEvent) => {
    const lane = this.codeToLane.get(e.code);
    if (lane === undefined || !this.down.has(lane)) return;
    e.preventDefault();
    this.down.delete(lane);
    this.queue.push({ lane, down: false, perfMs: this.stamp(e) });
  };

  private releaseAll = () => {
    const now = performance.now();
    for (const lane of this.down) this.queue.push({ lane, down: false, perfMs: now });
    this.down.clear();
  };
}
