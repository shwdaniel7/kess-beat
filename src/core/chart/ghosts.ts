import type { CompiledChart } from './compile';
import { soloWindows } from './sections';

/** Nota abafada da Ryo: opcional, só dá bônus (validado no protótipo `prototype/ryo-bass`, E5). */
export interface GhostNote {
  time: number;
  lane: number;
}

/** distância mínima de uma nota de verdade na mesma lane: o aperto não pode virar julgamento */
const CLEAR = 0.2;

/**
 * Ghost notes do Groove Zone (o trecho de solo do chart): em cada intervalo de 1 tempo ou
 * mais entre notas, uma no contratempo logo depois da nota (meio tempo depois, o "e"). Fica na lane da nota anterior ou numa vizinha livre.
 * Derivadas na hora (não ficam no arquivo), então valem para qualquer chart de baixo.
 */
export function ghostNotes(chart: CompiledChart): GhostNote[] {
  const notes = chart.notes;
  const off = chart.source.offsetMs / 1000;
  const free = (lane: number, t: number) =>
    !notes.some((n) => n.lane === lane && t >= n.time - CLEAR && t <= n.end + CLEAR);
  const out: GhostNote[] = [];
  for (const w of soloWindows(chart))
    for (let i = 0; i + 1 < notes.length; i++) {
      const a = notes[i]!;
      const b = notes[i + 1]!;
      if (a.time < w.start || b.time > w.end || b.beat - a.beat < 1) continue;
      const time = off + chart.timing.beatToSec(a.beat + 0.5);
      const lane = [a.lane, (a.lane + 1) % 4, (a.lane + 3) % 4].find((l) => free(l, time));
      if (lane !== undefined) out.push({ time, lane });
    }
  return out;
}
