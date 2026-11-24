/** Ponto de mudança de BPM, a partir de um beat. */
export interface TimingPoint {
  beat: number;
  bpm: number;
}

interface Segment {
  beat: number;
  bpm: number;
  /** segundo (relativo ao beat 0) em que este segmento começa */
  sec: number;
}

/**
 * Converte beats ⇄ segundos com múltiplos BPMs.
 * Os tempos são relativos ao beat 0; o offset de áudio é aplicado fora daqui.
 */
export class TimingMap {
  private readonly segs: Segment[];

  constructor(points: TimingPoint[]) {
    if (points.length === 0) throw new Error('TimingMap precisa de ao menos um ponto');
    const sorted = [...points].sort((a, b) => a.beat - b.beat);
    if (sorted[0]!.beat !== 0) throw new Error('O primeiro timing point deve estar no beat 0');
    for (const p of sorted) {
      if (!(p.bpm > 0) || !Number.isFinite(p.bpm)) throw new Error(`BPM inválido: ${p.bpm}`);
    }

    this.segs = [];
    let sec = 0;
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i]!;
      if (i > 0) {
        const prev = this.segs[i - 1]!;
        sec = prev.sec + ((p.beat - prev.beat) * 60) / prev.bpm;
      }
      this.segs.push({ beat: p.beat, bpm: p.bpm, sec });
    }
  }

  beatToSec(beat: number): number {
    const s = this.findBy((x) => x.beat <= beat);
    return s.sec + ((beat - s.beat) * 60) / s.bpm;
  }

  secToBeat(sec: number): number {
    const s = this.findBy((x) => x.sec <= sec);
    return s.beat + ((sec - s.sec) * s.bpm) / 60;
  }

  bpmAt(beat: number): number {
    return this.findBy((x) => x.beat <= beat).bpm;
  }

  /** último segmento que satisfaz `pred` (segs ordenados); cai no primeiro se nenhum satisfizer */
  private findBy(pred: (s: Segment) => boolean): Segment {
    let lo = 0;
    let hi = this.segs.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (pred(this.segs[mid]!)) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return this.segs[ans]!;
  }
}
