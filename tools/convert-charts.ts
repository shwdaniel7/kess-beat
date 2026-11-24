#!/usr/bin/env node
/**
 * Converte os charts da v1 (segundos, gravados tocando ao vivo) para o formato v2:
 * mede o atraso de gravação contra os ataques do áudio e encaixa cada nota na
 * posição da grade de 1/4 de beat que tem ataque real por perto.
 * Saída: src/content/charts/<song>/<dif>-v1.json
 *
 *   node tools/convert-charts.ts
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { estimateLag, quantize, type V1Note } from './lib/quantize.ts';
import { ROOT, SONG_DEFS, analyzeSong, writeChart, writeIndex } from './lib/songs.ts';

const V1: Record<string, [file: string, key: string, name: string, level: number][]> = {
  'guitar-loneliness': [
    ['song1_easy', 'easy', 'EASY', 4],
    ['song1_hard', 'hard', 'HARD', 12],
  ],
  distortion: [['song2_medium', 'normal', 'NORMAL', 8]],
  karakara: [
    ['song3_easy', 'easy', 'EASY', 4],
    ['song3_medium', 'normal', 'NORMAL', 7],
  ],
  'seishun-complex': [
    ['song4_easy', 'easy', 'EASY', 4],
    ['song4_medium', 'normal', 'NORMAL', 7],
    ['song4_hard', 'hard', 'HARD', 11],
  ],
  'nani-ga-warui': [
    ['song5_easy', 'easy', 'EASY', 4],
    ['song5_medium', 'normal', 'NORMAL', 7],
    ['song5_hard', 'hard', 'HARD', 11],
  ],
};

for (const song of SONG_DEFS) {
  const a = await analyzeSong(song);
  const spb = 60 / a.bpm;
  console.log(`■ ${song.id}: ${a.bpm} BPM, drift máx. ${a.maxDriftMs.toFixed(0)} ms`);

  for (const [file, key, name, level] of V1[song.id] ?? []) {
    const raw = JSON.parse(
      await readFile(join(ROOT, 'assets-src/charts-v1', `${file}.json`), 'utf8'),
    );
    const v1: V1Note[] = raw.notes ?? [];
    if (v1.length === 0) continue;
    const lag = estimateLag(
      v1.map((n) => n.time),
      a.env,
      -0.1,
      0.25,
    );
    const minT = Math.min(...v1.map((n) => n.time)) - lag;
    let beatZero = a.phase;
    while (beatZero > minT - 0.001) beatZero -= spb;
    const q = quantize(v1, a.bpm, beatZero, lag, { guide: a.strength });

    await writeChart(
      {
        format: 'kessoku-chart',
        version: 2,
        song: song.id,
        difficulty: { name: `${name} (v1)`, level },
        lanes: 4,
        offsetMs: Math.round(beatZero * 100000) / 100,
        timing: [{ beat: 0, bpm: a.bpm }],
        notes: q.notes,
        meta: { source: `v1:${file}.json`, recordingLagMs: Math.round(lag * 1000) },
      },
      `${key}-v1`,
    );
    console.log(`  - ${key}-v1: ${q.notes.length} notas, lag ${Math.round(lag * 1000)} ms`);
  }
}
await writeIndex();
