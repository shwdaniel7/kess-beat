#!/usr/bin/env node
/**
 * Gera charts Easy/Normal/Hard direto dos ataques do áudio (rascunho para o editor).
 *
 *   node tools/autochart.ts [song-id…]
 */
import { AUTO_DIFFICULTIES, autochart } from './lib/autochart.ts';
import { findPeaks } from './lib/onset.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SONG_DEFS, analyzeSong, writeChart, writeIndex } from './lib/songs.ts';

const only = process.argv.slice(2);
const LEVEL = { easy: 3, normal: 6, hard: 9 };

for (const song of SONG_DEFS.filter((s) => !only.length || only.includes(s.id))) {
  const a = await analyzeSong(song);
  const spb = 60 / a.bpm;
  const peaks = findPeaks(a.env);
  let beatZero = a.phase;
  while (beatZero > (peaks[0]?.t ?? 0) - 0.001) beatZero -= spb;
  console.log(
    `■ ${song.id}: ${a.bpm} BPM · ${peaks.length} ataques · drift ${a.maxDriftMs.toFixed(0)} ms`,
  );

  for (const [key, p] of Object.entries(AUTO_DIFFICULTIES) as [
    keyof typeof LEVEL,
    typeof AUTO_DIFFICULTIES.easy,
  ][]) {
    // charts salvos no editor (meta.editedAt) são do usuário: nunca sobrescrever
    const existing = join(ROOT, 'src/content/charts', song.id, `${key}.json`);
    if (existsSync(existing) && JSON.parse(readFileSync(existing, 'utf8')).meta?.editedAt) {
      console.log(`  - ${key.padEnd(6)} editado à mão, mantido`);
      continue;
    }
    // grade instável (tempo variável): segue os ataques mesmo fora dela
    const notes = autochart(peaks, a.bpm, beatZero, {
      ...p,
      offGrid: p.offGrid || a.maxDriftMs > 20,
    });
    await writeChart(
      {
        format: 'kessoku-chart',
        version: 2,
        song: song.id,
        difficulty: { name: key.toUpperCase(), level: LEVEL[key] },
        lanes: 4,
        offsetMs: Math.round(beatZero * 100000) / 100,
        timing: [{ beat: 0, bpm: a.bpm }],
        notes,
        meta: { source: 'autochart', generatedAt: new Date().toISOString().slice(0, 10) },
      },
      key,
    );
    const offGrid = notes.filter((n) => !Number.isInteger(n.beat * 4)).length;
    const onset = notes.reduce((s, n) => s + a.strength(beatZero + n.beat * spb), 0) / notes.length;
    console.log(
      `  - ${key.padEnd(6)} ${notes.length} notas · fora da grade ${offGrid} · onset ${onset.toFixed(2)}`,
    );
  }
}
await writeIndex();
