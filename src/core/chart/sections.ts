import type { CompiledChart } from './compile';

export interface TimeWindow {
  start: number;
  end: number;
}

/**
 * Trechos de solo em segundos do áudio. Usa os marcados no chart; se não houver,
 * cai no trecho de `fallbackSec` com mais notas, para toda música ter um solo.
 */
export function soloWindows(chart: CompiledChart, fallbackSec = 12): TimeWindow[] {
  const marked = chart.source.sections?.filter((s) => s.kind === 'solo') ?? [];
  const off = chart.source.offsetMs / 1000;
  if (marked.length)
    return marked.map((s) => ({
      start: off + chart.timing.beatToSec(s.beat),
      end: off + chart.timing.beatToSec(s.endBeat),
    }));
  const dense = densestWindow(
    chart.notes.map((n) => n.time),
    fallbackSec,
  );
  return dense ? [dense] : [];
}

/** Janela de `len` s com mais tempos dentro (tempos ordenados). */
export function densestWindow(times: number[], len: number): TimeWindow | null {
  let best: TimeWindow | null = null;
  let bestCount = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (j < times.length && times[j]! < times[i]! + len) j++;
    if (j - i > bestCount) {
      bestCount = j - i;
      best = { start: times[i]!, end: times[i]! + len };
    }
  }
  return best;
}
