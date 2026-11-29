import { validateChart } from '$core/chart/validate';
import type { ChartV2, Instrument } from '$core/chart/types';
import chartIndex from './charts/index.json';

export interface SongInfo {
  id: string;
  title: string;
  artist: string;
  /** caminho do áudio sem extensão */
  audio: string;
  cover: string;
  thumb: string;
  /** início do trecho de prévia (s) */
  previewAt: number;
}

export interface ChartInfo {
  song: string;
  key: string;
  name: string;
  level: number;
  /** 4 = guitarra e baixo, 5 = bateria da Nijika */
  lanes: number;
  instrument: Instrument;
  notes: number;
  holds: number;
  bpm: number;
  warning?: string;
}

const A = (id: string) => `/assets/songs/${id}`;
const song = (id: string, title: string, previewAt: number): SongInfo => ({
  id,
  title,
  artist: 'Kessoku Band',
  audio: `${A(id)}/audio`,
  cover: `${A(id)}/cover.webp`,
  thumb: `${A(id)}/cover-thumb.webp`,
  previewAt,
});

export const SONGS: SongInfo[] = [
  song('guitar-loneliness', 'Guitar, Loneliness and Blue Planet', 60),
  song('distortion', 'Distortion!!', 50),
  song('karakara', 'Karakara', 60),
  song('seishun-complex', 'Seishun Complex (TV ver.)', 30),
  song('nani-ga-warui', 'Nani ga Warui (TV ver.)', 30),
];

export const CHARTS = chartIndex as ChartInfo[];

/** Charts da música; com `instrument`, só os daquele instrumento. */
export function chartsFor(songId: string, instrument?: Instrument): ChartInfo[] {
  return CHARTS.filter(
    (c) => c.song === songId && (instrument === undefined || c.instrument === instrument),
  ).sort(
    (a, b) => a.level - b.level,
  );
}

const files = import.meta.glob<{ default: unknown }>('./charts/*/*.json');

/** Versões salvas pelo editor nesta sessão (o import do arquivo fica em cache no navegador). */
const overrides = new Map<string, ChartV2>();

export function overrideChart(songId: string, key: string, chart: ChartV2): void {
  overrides.set(`${songId}/${key}`, structuredClone(chart));
}

export async function loadChart(songId: string, key: string): Promise<ChartV2> {
  const saved = overrides.get(`${songId}/${key}`);
  if (saved) return structuredClone(saved);
  const loader = files[`./charts/${songId}/${key}.json`];
  if (!loader) throw new Error(`Chart não encontrado: ${songId}/${key}`);
  return validateChart((await loader()).default);
}
