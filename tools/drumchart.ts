#!/usr/bin/env node
/**
 * Gera os charts de bateria da Nijika (5 lanes: D F J K + Espaço) pelas faixas de
 * frequência do áudio: graves = bumbo, médios-agudos = caixa, agudos = chimbal/prato.
 *
 *   node tools/drumchart.ts [song-id…]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRUM, DRUM_BANDS, DRUM_DIFFICULTIES, drumchart } from './lib/drumchart.ts';
import { findPeaks, onsetEnvelope } from './lib/onset.ts';
import { ROOT, SONG_DEFS, SR, analyzeSong, writeChart, writeIndex } from './lib/songs.ts';

const only = process.argv.slice(2);
const LEVEL = { easy: 3, normal: 6, hard: 9 };
const NAMES = ['chimbal', 'caixa', 'tom', 'prato', 'bumbo'];

for (const song of SONG_DEFS.filter((s) => !only.length || only.includes(s.id))) {
  const a = await analyzeSong(song);
  const spb = 60 / a.bpm;
  const band = (b: readonly [number, number]) => findPeaks(onsetEnvelope(a.pcm, SR, [...b]));
  const peaks = {
    kick: band(DRUM_BANDS.kick),
    snare: band(DRUM_BANDS.snare),
    hat: band(DRUM_BANDS.hat),
  };
  const first = Math.min(...[peaks.kick, peaks.snare, peaks.hat].map((p) => p[0]?.t ?? Infinity));
  let beatZero = a.phase;
  while (beatZero > first - 0.001) beatZero -= spb;
  console.log(`■ ${song.id}: ${a.bpm} BPM`);

  for (const [key, p] of Object.entries(DRUM_DIFFICULTIES) as [
    keyof typeof LEVEL,
    typeof DRUM_DIFFICULTIES.easy,
  ][]) {
    const file = `drums-${key}`;
    // charts salvos no editor (meta.editedAt) são do usuário: nunca sobrescrever
    const existing = join(ROOT, 'src/content/charts', song.id, `${file}.json`);
    if (existsSync(existing) && JSON.parse(readFileSync(existing, 'utf8')).meta?.editedAt) {
      console.log(`  - ${file} editado à mão, mantido`);
      continue;
    }
    const notes = drumchart(peaks, a.bpm, beatZero, p);
    await writeChart(
      {
        format: 'kessoku-chart',
        version: 2,
        song: song.id,
        difficulty: { name: `DRUMS ${key.toUpperCase()}`, level: LEVEL[key] },
        lanes: 5,
        offsetMs: Math.round(beatZero * 100000) / 100,
        timing: [{ beat: 0, bpm: a.bpm }],
        notes,
        meta: { source: 'drumchart', generatedAt: new Date().toISOString().slice(0, 10) },
      },
      file,
    );
    const per = Object.values(DRUM).map(
      (l) => `${NAMES[l]} ${notes.filter((n) => n.lane === l).length}`,
    );
    console.log(`  - ${file.padEnd(13)} ${notes.length} notas · ${per.join(' · ')}`);
  }
}
await writeIndex();
