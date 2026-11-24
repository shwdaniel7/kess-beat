import type { CompiledNote } from '../chart/types';

export type Judgement = 'kessoku' | 'perfect' | 'great' | 'good' | 'miss';
export const JUDGEMENTS: readonly Judgement[] = ['kessoku', 'perfect', 'great', 'good', 'miss'];

/** Janelas em segundos (± em relação ao tempo da nota). */
export interface JudgeWindows {
  kessoku: number;
  perfect: number;
  great: number;
  good: number;
  /** quanto antes do fim do hold o jogador pode soltar sem perder a cauda */
  holdRelease: number;
}

export const DEFAULT_WINDOWS: JudgeWindows = {
  kessoku: 0.025,
  perfect: 0.05,
  great: 0.09,
  good: 0.13,
  holdRelease: 0.15,
};

/** Estado visual/lógico de cada nota (indexado por note.id). */
export const NoteState = {
  Pending: 0,
  Hit: 1,
  Missed: 2,
  Holding: 3,
  HoldDone: 4,
  HoldDropped: 5,
} as const;
export type NoteState = (typeof NoteState)[keyof typeof NoteState];

export type JudgeEvent =
  | {
      type: 'judge';
      note: CompiledNote;
      part: 'head' | 'tail';
      judgement: Judgement;
      /** tempo do input − tempo da nota (s); negativo = adiantado. null para misses/caudas */
      offset: number | null;
      time: number;
    }
  | { type: 'holdStart'; note: CompiledNote; time: number }
  | { type: 'ghost'; lane: number; time: number };

/**
 * Julgamento puro: recebe pressões/solturas com tempo de áudio e emite eventos.
 * Não sabe nada de DOM, áudio ou renderização. Os tempos devem chegar em ordem
 * não-decrescente (chame `advance` antes de cada input).
 */
export class Judge {
  readonly windows: JudgeWindows;
  readonly state: Uint8Array;
  private readonly lanes: CompiledNote[][];
  private readonly ptr: number[];
  private readonly holding: (CompiledNote | null)[];
  private readonly out: JudgeEvent[] = [];

  constructor(notes: CompiledNote[], laneCount: number, windows: JudgeWindows = DEFAULT_WINDOWS) {
    this.windows = windows;
    this.state = new Uint8Array(notes.length);
    this.lanes = Array.from({ length: laneCount }, () => []);
    for (const n of notes) this.lanes[n.lane]!.push(n);
    for (const l of this.lanes) l.sort((a, b) => a.time - b.time);
    this.ptr = new Array(laneCount).fill(0);
    this.holding = new Array(laneCount).fill(null);
  }

  /** Classifica um desvio absoluto (s). */
  classify(absOffset: number): Judgement {
    const w = this.windows;
    absOffset -= 1e-9; // bordas inclusivas apesar de erro de ponto flutuante
    if (absOffset <= w.kessoku) return 'kessoku';
    if (absOffset <= w.perfect) return 'perfect';
    if (absOffset <= w.great) return 'great';
    if (absOffset <= w.good) return 'good';
    return 'miss';
  }

  /** Processa misses tardios e caudas de hold completadas até `t`. */
  advance(t: number): void {
    const good = this.windows.good;
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const h = this.holding[lane];
      if (h && t >= h.end) this.finishHold(lane, h, true, h.end);

      const list = this.lanes[lane]!;
      let i = this.ptr[lane]!;
      while (i < list.length) {
        const n = list[i]!;
        if (this.state[n.id] !== NoteState.Pending) {
          i++;
          continue;
        }
        if (t - n.time <= good) break;
        this.state[n.id] = NoteState.Missed;
        this.emitJudge(n, 'head', 'miss', null, n.time + good);
        if (n.isHold) this.emitJudge(n, 'tail', 'miss', null, n.time + good);
        i++;
      }
      this.ptr[lane] = i;
    }
  }

  press(lane: number, t: number): void {
    if (lane < 0 || lane >= this.lanes.length || this.holding[lane]) return;
    this.advance(t);
    const list = this.lanes[lane]!;
    const n = list[this.ptr[lane]!];
    if (!n || n.time - t > this.windows.good) {
      this.out.push({ type: 'ghost', lane, time: t });
      return;
    }
    const offset = t - n.time;
    const j = this.classify(Math.abs(offset));
    this.ptr[lane]!++;
    this.emitJudge(n, 'head', j, offset, t);
    if (n.isHold) {
      this.state[n.id] = NoteState.Holding;
      this.holding[lane] = n;
      this.out.push({ type: 'holdStart', note: n, time: t });
    } else {
      this.state[n.id] = NoteState.Hit;
    }
  }

  release(lane: number, t: number): void {
    const h = this.holding[lane];
    if (!h) return;
    this.advance(t);
    if (this.holding[lane] !== h) return; // completou dentro do advance
    this.finishHold(lane, h, t >= h.end - this.windows.holdRelease, t);
  }

  /** Retira e devolve os eventos acumulados. */
  drain(): JudgeEvent[] {
    if (this.out.length === 0) return EMPTY;
    return this.out.splice(0);
  }

  /** true quando todas as notas foram resolvidas. */
  get done(): boolean {
    for (let lane = 0; lane < this.lanes.length; lane++) {
      if (this.holding[lane]) return false;
      if (this.ptr[lane]! < this.lanes[lane]!.length) return false;
    }
    return true;
  }

  isHolding(lane: number): boolean {
    return this.holding[lane] !== null;
  }

  private finishHold(lane: number, n: CompiledNote, ok: boolean, t: number) {
    this.holding[lane] = null;
    this.state[n.id] = ok ? NoteState.HoldDone : NoteState.HoldDropped;
    this.emitJudge(n, 'tail', ok ? 'perfect' : 'miss', null, t);
  }

  private emitJudge(
    note: CompiledNote,
    part: 'head' | 'tail',
    judgement: Judgement,
    offset: number | null,
    time: number,
  ) {
    this.out.push({ type: 'judge', note, part, judgement, offset, time });
  }
}

const EMPTY: JudgeEvent[] = [];
