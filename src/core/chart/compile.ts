import { TimingMap } from './timing';
import type { ChartV2, CompiledNote } from './types';

export interface CompiledChart {
  source: ChartV2;
  timing: TimingMap;
  lanes: number;
  /** ordenadas por tempo, depois lane */
  notes: CompiledNote[];
  /** total de objetos julgáveis (hold = cabeça + cauda; bend +1) */
  judgeCount: number;
  firstTime: number;
  /** maior `end` entre as notas */
  lastTime: number;
}

/** Converte beats → segundos do áudio e prepara a lista usada pelo jogo. */
export function compileChart(chart: ChartV2): CompiledChart {
  const timing = new TimingMap(chart.timing);
  const offset = chart.offsetMs / 1000;
  const toSec = (beat: number) => offset + timing.beatToSec(beat);

  const notes: CompiledNote[] = chart.notes
    .map((n) => {
      const isHold = (n.length ?? 0) > 0;
      const time = toSec(n.beat);
      return {
        id: 0,
        lane: n.lane,
        beat: n.beat,
        time,
        end: isHold ? toSec(n.beat + n.length!) : time,
        isHold,
        slideTo: isHold && n.slideTo !== undefined ? n.slideTo : null,
        bendTime: isHold && n.bend !== undefined ? toSec(n.beat + n.bend) : null,
      };
    })
    .sort((a, b) => a.time - b.time || a.lane - b.lane);
  notes.forEach((n, i) => (n.id = i));

  return {
    source: chart,
    timing,
    lanes: chart.lanes,
    notes,
    judgeCount: notes.reduce((s, n) => s + (n.isHold ? 2 : 1) + (n.bendTime !== null ? 1 : 0), 0),
    firstTime: notes[0]?.time ?? 0,
    lastTime: notes.reduce((m, n) => Math.max(m, n.end), 0),
  };
}
