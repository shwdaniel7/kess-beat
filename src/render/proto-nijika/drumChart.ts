/**
 * PROTÓTIPO (descartável) — transforma um chart de 4 lanes num "chart de bateria" em memória:
 * lanes 0–3 = chimbal, caixa, tom, prato; lane 4 = bumbo (Espaço).
 * Holds viram batidas simples (bateria não segura nota).
 * shortcut: bumbo no 1º tempo de cada compasso quando há notas por perto; o gerador real usaria a banda grave do áudio.
 */
import type { ChartV2, ChartNote } from '$core/chart/types';

export const KICK = 4;

export function toDrumChart(chart: ChartV2): ChartV2 {
  const notes: ChartNote[] = chart.notes.map((n) => ({ beat: n.beat, lane: n.lane }));
  const beats = notes.map((n) => n.beat).sort((a, b) => a - b);
  const last = beats.at(-1) ?? 0;
  let j = 0;
  for (let b = 0; b <= last; b += 4) {
    while (j < beats.length && beats[j]! < b - 1.5) j++;
    if (j < beats.length && beats[j]! <= b + 1.5) notes.push({ beat: b, lane: KICK });
  }
  return { ...chart, lanes: 5, notes, sections: [] };
}
