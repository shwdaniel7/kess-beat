#!/usr/bin/env node
/**
 * Gera os charts de baixo da Ryo (4 lanes = cordas Mi Lá Ré Sol) pelos graves do áudio:
 * ataques na faixa do baixo dão o tempo, e a altura de cada nota escolhe a corda.
 *
 *   node tools/basschart.ts [song-id…]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASS_BAND, BASS_DIFFICULTIES, basschart, bassPitch } from './lib/basschart.ts';
import { findPeaks, onsetEnvelope } from './lib/onset.ts';
import { ROOT, SONG_DEFS, SR, analyzeSong, writeChart, writeIndex } from './lib/songs.ts';

const only = process.argv.slice(2);
const LEVEL = { easy: 3, normal: 6, hard: 8 };

for (const song of SONG_DEFS.filter((s) => !only.length || only.includes(s.id))) {
  const a = await analyzeSong(song);
  const spb = 60 / a.bpm;
  const onsets = findPeaks(onsetEnvelope(a.pcm, SR, BASS_BAND)).map((p) => ({
    ...p,
    pitch: bassPitch(a.pcm, SR, p.t),
  }));
  let beatZero = a.phase;
  while (beatZero > (onsets[0]?.t ?? 0) - 0.001) beatZero -= spb;
  console.log(`■ ${song.id}: ${a.bpm} BPM, ${onsets.length} ataques graves`);

  for (const [key, p] of Object.entries(BASS_DIFFICULTIES) as [
    keyof typeof LEVEL,
    typeof BASS_DIFFICULTIES.easy,
  ][]) {
    const file = `bass-${key}`;
    // charts salvos no editor (meta.editedAt) são do usuário: nunca sobrescrever
    const existing = join(ROOT, 'src/content/charts', song.id, `${file}.json`);
    if (existsSync(existing) && JSON.parse(readFileSync(existing, 'utf8')).meta?.editedAt) {
      console.log(`  - ${file} editado à mão, mantido`);
      continue;
    }
    const notes = basschart(onsets, a.bpm, beatZero, p);
    await writeChart(
      {
        format: 'kessoku-chart',
        version: 2,
        song: song.id,
        difficulty: { name: `BASS ${key.toUpperCase()}`, level: LEVEL[key] },
        lanes: 4,
        instrument: 'bass',
        offsetMs: Math.round(beatZero * 100000) / 100,
        timing: [{ beat: 0, bpm: a.bpm }],
        notes,
        meta: { source: 'basschart', generatedAt: new Date().toISOString().slice(0, 10) },
      },
      file,
    );
    const per = [0, 1, 2, 3].map((l) => notes.filter((n) => n.lane === l).length).join('/');
    const slaps = notes.filter((n, i) => notes[i + 1]?.beat === n.beat).length;
    const holds = notes.filter((n) => n.length).length;
    console.log(
      `  - ${file.padEnd(12)} ${notes.length} notas · cordas ${per} · ${slaps} slaps · ${holds} holds`,
    );
  }
}
await writeIndex();
