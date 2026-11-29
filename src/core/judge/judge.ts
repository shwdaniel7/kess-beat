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

/** head = ataque; tail = fim do hold/slide; bend = a corda esticada no meio do hold */
export type JudgePart = 'head' | 'tail' | 'bend';

export type JudgeEvent =
  | {
      type: 'judge';
      note: CompiledNote;
      part: JudgePart;
      judgement: Judgement;
      /** tempo do input − tempo da nota (s); negativo = adiantado. null para misses/caudas */
      offset: number | null;
      time: number;
    }
  | { type: 'holdStart'; note: CompiledNote; time: number }
  | {
      type: 'ghost';
      lane: number;
      time: number;
      /** índice da ghost note da Ryo que este aperto acertou (preenchido pela sessão) */
      ghostNote?: number;
    };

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
  private readonly slid: Uint8Array;
  private readonly bendDone: Uint8Array;

  constructor(notes: CompiledNote[], laneCount: number, windows: JudgeWindows = DEFAULT_WINDOWS) {
    this.windows = windows;
    this.state = new Uint8Array(notes.length);
    this.slid = new Uint8Array(notes.length);
    this.bendDone = new Uint8Array(notes.length);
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
      if (h && h.bendTime !== null && !this.bendDone[h.id] && t - h.bendTime > good)
        this.resolveBend(h, 'miss', null, h.bendTime + good);
      // slide só completa se a nota passou para a lane de destino
      if (h && t >= h.end) this.finishHold(lane, h, h.slideTo === null || !!this.slid[h.id], h.end);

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
        if (n.bendTime !== null) this.resolveBend(n, 'miss', null, n.time + good);
        i++;
      }
      this.ptr[lane] = i;
    }
  }

  press(lane: number, t: number): void {
    if (lane < 0 || lane >= this.lanes.length || this.holding[lane]) return;
    this.advance(t);
    if (this.guitarPress(lane, t)) return;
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
    const slidOk = h.slideTo === null || !!this.slid[h.id];
    this.finishHold(lane, h, slidOk && t >= h.end - this.windows.holdRelease, t);
  }

  /**
   * Teclas que servem a um hold em andamento em outra lane:
   * - slide: apertar a lane de destino transfere o hold para ela;
   * - bend: apertar a lane vizinha perto da marca do bend.
   * Retorna true se a pressão foi usada assim (não é nota nova nem ghost).
   */
  private guitarPress(lane: number, t: number): boolean {
    for (let a = 0; a < this.lanes.length; a++) {
      const h = this.holding[a];
      if (!h || a === lane) continue;
      if (h.slideTo === lane && !this.slid[h.id]) {
        this.slid[h.id] = 1;
        this.holding[a] = null;
        this.holding[lane] = h;
        return true;
      }
      if (
        h.bendTime !== null &&
        !this.bendDone[h.id] &&
        Math.abs(lane - a) === 1 &&
        Math.abs(t - h.bendTime) <= this.windows.good
      ) {
        const off = t - h.bendTime;
        this.resolveBend(h, this.classify(Math.abs(off)), off, t);
        return true;
      }
    }
    return false;
  }

  private resolveBend(n: CompiledNote, j: Judgement, offset: number | null, t: number) {
    this.bendDone[n.id] = 1;
    this.emitJudge(n, 'bend', j, offset, t);
  }

  /** o slide desta nota já passou para a lane de destino? */
  hasSlid(id: number): boolean {
    return !!this.slid[id];
  }

  /** o bend desta nota já foi resolvido (acertado ou perdido)? */
  bendResolved(id: number): boolean {
    return !!this.bendDone[id];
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
    if (n.bendTime !== null && !this.bendDone[n.id]) this.resolveBend(n, 'miss', null, t);
    this.state[n.id] = ok ? NoteState.HoldDone : NoteState.HoldDropped;
    this.emitJudge(n, 'tail', ok ? 'perfect' : 'miss', null, t);
  }

  private emitJudge(
    note: CompiledNote,
    part: JudgePart,
    judgement: Judgement,
    offset: number | null,
    time: number,
  ) {
    this.out.push({ type: 'judge', note, part, judgement, offset, time });
  }
}

const EMPTY: JudgeEvent[] = [];
