/** Infra compartilhada pelos scripts de chart: músicas, análise do áudio e escrita. */
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import { instrumentOf, type ChartV2 } from '../../src/core/chart/types.ts';
import { validateChart } from '../../src/core/chart/validate.ts';
import { onsetEnvelope, onsetStrength, type OnsetEnvelope } from './onset.ts';
import { estimateTempo, phaseDrift, pickTempo, type TempoCandidate } from './tempo.ts';

const run = promisify(execFile);
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const CHARTS = join(ROOT, 'src/content/charts');
export const SR = 22050;

export interface SongDef {
  id: string;
  /** nome do arquivo na v1 (song1…) */
  old: string;
  bpmHint: number;
  /** restringe a busca de BPM (para músicas com tempo ambíguo) */
  bpmRange?: [number, number];
  /** observação que vai para o meta/índice dos charts */
  note?: string;
}

export const SONG_DEFS: SongDef[] = [
  { id: 'guitar-loneliness', old: 'song1', bpmHint: 190 },
  { id: 'distortion', old: 'song2', bpmHint: 180 },
  { id: 'karakara', old: 'song3', bpmHint: 175 },
  { id: 'seishun-complex', old: 'song4', bpmHint: 190 },
  {
    id: 'nani-ga-warui',
    old: 'song5',
    bpmHint: 183,
    bpmRange: [178, 190],
    note: 'tempo não constante no áudio: as linhas de beat só batem nos ~30 s iniciais',
  },
];

export interface SongAnalysis {
  duration: number;
  /** áudio mono a SR Hz (o gerador de bateria analisa faixas de frequência) */
  pcm: Float32Array;
  env: OnsetEnvelope;
  strength: (t: number) => number;
  bpm: number;
  /** tempo (s) de um beat da grade */
  phase: number;
  maxDriftMs: number;
  candidates: TempoCandidate[];
}

export async function analyzeSong(song: SongDef): Promise<SongAnalysis> {
  const { stdout } = await run(
    ffmpegPath as unknown as string,
    ['-loglevel', 'error', '-i', join(ROOT, 'public/assets/songs', song.id, 'audio.ogg')].concat([
      '-ac',
      '1',
      '-ar',
      String(SR),
      '-f',
      'f32le',
      '-',
    ]),
    { encoding: 'buffer', maxBuffer: 1 << 30 },
  );
  const buf = stdout as Buffer;
  const pcm = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const env = onsetEnvelope(pcm, SR);
  const [lo, hi] = song.bpmRange ?? [70, 230];
  const candidates = estimateTempo(env, lo, hi);
  const tempo = pickTempo(candidates, song.bpmHint);
  const bpm = Math.round(tempo.bpm * 100) / 100;
  const maxDriftMs = Math.max(...phaseDrift(env, bpm).map((d) => Math.abs(d * 1000)));
  return {
    duration: pcm.length / SR,
    pcm,
    env,
    strength: onsetStrength(env),
    bpm,
    phase: tempo.phase,
    maxDriftMs,
    candidates,
  };
}

/** Valida e grava o chart em src/content/charts/<song>/<key>.json (uma nota por linha). */
export async function writeChart(chart: ChartV2, key: string): Promise<void> {
  validateChart(chart);
  const out = join(CHARTS, chart.song, `${key}.json`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(chart).replace(/\},\{"beat"/g, '},\n{"beat"') + '\n');
}

/** Regera src/content/charts/index.json a partir dos arquivos existentes. */
export async function writeIndex(): Promise<void> {
  const notes = Object.fromEntries(SONG_DEFS.map((s) => [s.id, s.note]));
  const index = [];
  for (const song of (await readdir(CHARTS, { withFileTypes: true })).filter((d) =>
    d.isDirectory(),
  )) {
    for (const file of (await readdir(join(CHARTS, song.name))).filter((f) =>
      f.endsWith('.json'),
    )) {
      const c = validateChart(JSON.parse(await readFile(join(CHARTS, song.name, file), 'utf8')));
      index.push({
        song: c.song,
        key: file.replace(/\.json$/, ''),
        name: c.difficulty.name,
        level: c.difficulty.level,
        lanes: c.lanes,
        instrument: instrumentOf(c),
        notes: c.notes.length,
        holds: c.notes.filter((n) => (n.length ?? 0) > 0).length,
        bpm: c.timing[0]!.bpm,
        ...(notes[c.song] ? { warning: notes[c.song] } : {}),
      });
    }
  }
  await writeFile(join(CHARTS, 'index.json'), JSON.stringify(index, null, 2) + '\n');
}
