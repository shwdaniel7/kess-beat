#!/usr/bin/env node
/**
 * Converte os assets originais (assets-src/) em versões otimizadas (public/assets/).
 * - Imagens → WebP, com tamanhos padronizados por categoria.
 * - Áudio → Opus (.ogg) + AAC (.m4a) como fallback para Safari antigo.
 * Incremental: pula saídas mais novas que a entrada. Use --force para refazer tudo.
 *
 *   npm run assets            # incremental
 *   npm run assets -- --force
 */
import { execFile } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';

const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src');
const OUT = join(ROOT, 'public', 'assets');
const FORCE = process.argv.includes('--force');

// ---------- manifesto: origem → destino ----------
const songs = [
  ['song1', 'guitar-loneliness', 'cover1.jpg'],
  ['song2', 'distortion', 'cover2.jpg'],
  ['song3', 'karakara', 'cover3.jpg'],
  ['song4', 'seishun-complex', 'cover4.jpg'],
  ['song5', 'nani-ga-warui', 'cover5.jpg'],
];
const chars = [
  ['bocchi', 'bg_bocchi.jpg'],
  ['nijika', 'bg_nijika.jpeg'],
  ['ryo', 'bg_ryo.png'],
  ['kita', 'bg_kita.jpg'],
];
const screens = ['menu', 'select', 'options', 'results', 'tutorial'];

/** @type {{src:string, out:string, kind:string}[]} */
const jobs = [];
const img = (src, out, kind) => jobs.push({ src: `images/${src}`, out, kind });
const aud = (src, out, kind = 'music') => jobs.push({ src: `audio/${src}`, out, kind });

for (const [old, id, cover] of songs) {
  aud(`${old}.mp3`, `songs/${id}/audio`);
  img(cover, `songs/${id}/cover.webp`, 'cover');
  img(cover, `songs/${id}/cover-thumb.webp`, 'cover-thumb');
}
aud('menu.mp3', 'bgm/menu');
for (const [id, bg] of chars) {
  img(`char_${id}.png`, `characters/${id}/sprite.webp`, 'sprite');
  img(bg, `characters/${id}/bg.webp`, 'bg');
  img(bg, `characters/${id}/bg-blur.webp`, 'bg-blur');
  aud(`voice_${id}.mp3`, `characters/${id}/voice`, 'voice');
}
for (const s of screens)
  img(`${s}_bg.${s === 'tutorial' ? 'jpg' : 'png'}`, `ui/bg-${s}.webp`, 'bg');
img('game_bg.jpg', 'ui/bg-game.webp', 'bg');
for (const r of ['ss', 's', 'a', 'b', 'c']) img(`sticker_${r}.png`, `ranks/${r}.webp`, 'sticker');
img('kita_fever.gif', 'fx/kita-fever.webp', 'anim');
for (const [src, id] of [
  ['note_default.png', 'default'],
  ['note_circle.png', 'circle'],
  ['note_pick.png', 'pick'],
  ['note_tsuchinoko2.png', 'tsuchinoko'],
  ['note_tsuchinoko.png', 'tsuchinoko-alt'],
])
  img(`shop/${src}`, `skins/notes/${id}.webp`, 'note');
for (const [src, id] of [
  ['lane_default.jpg', 'default'],
  ['lane_starry.png', 'starry'],
  ['lane_cyber.png', 'cyber'],
])
  img(`shop/${src}`, `skins/lanes/${id}.webp`, 'lane');
for (const [src, id] of [
  ['hover.mp3', 'hover'],
  ['confirm.mp3', 'confirm'],
  ['kita_aura.mp3', 'fever'],
  ['hit.mp3', 'hit-legacy'],
])
  aud(src, `sfx/${id}`, 'sfx');

// ---------- conversores ----------
async function image(job, input, output) {
  switch (job.kind) {
    // Capas 16:9 do repo são a arte quadrada do álbum com faixas laterais:
    // recorte central quadrado recupera a arte original.
    case 'cover':
      return sharp(input)
        .resize(1024, 1024, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
        .webp({ quality: 86 })
        .toFile(output);
    case 'cover-thumb':
      return sharp(input)
        .resize(256, 256, { fit: 'cover', position: 'centre' })
        .webp({ quality: 82 })
        .toFile(output);
    case 'bg':
      return sharp(input)
        .resize(1920, 1080, { fit: 'cover', position: sharp.strategy.attention })
        .webp({ quality: 80 })
        .toFile(output);
    // fundo da partida já desfocado e escurecido: filtro CSS em tela cheia custa caro na GPU
    case 'bg-blur':
      return sharp(input)
        .resize(960, 540, { fit: 'cover', position: sharp.strategy.attention })
        .blur(10)
        .modulate({ brightness: 0.4, saturation: 1.2 })
        .webp({ quality: 72 })
        .toFile(output);
    case 'sprite':
      return sharp(input)
        .resize({ height: 1000, withoutEnlargement: true })
        .webp({ quality: 92, alphaQuality: 100 })
        .toFile(output);
    case 'sticker':
      return sharp(input)
        .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 90 })
        .toFile(output);
    case 'note':
      return sharp(input)
        .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 90 })
        .toFile(output);
    case 'lane':
      return sharp(input).resize(512, 1024, { fit: 'cover' }).webp({ quality: 82 }).toFile(output);
    case 'anim':
      return sharp(input, { animated: true }).webp({ quality: 80, effort: 5 }).toFile(output);
    default:
      throw new Error(`kind desconhecido: ${job.kind}`);
  }
}

const AUDIO_BITRATE = { music: ['160k', '192k'], voice: ['96k', '128k'], sfx: ['128k', '160k'] };

async function audio(job, input, outBase) {
  const [opus, aac] = AUDIO_BITRATE[job.kind];
  const common = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    input,
    '-vn',
    '-map_metadata',
    '-1',
  ];
  await run(ffmpegPath, [
    ...common,
    '-c:a',
    'libopus',
    '-b:a',
    opus,
    '-ar',
    '48000',
    `${outBase}.ogg`,
  ]);
  await run(ffmpegPath, [
    ...common,
    '-c:a',
    'aac',
    '-b:a',
    aac,
    '-movflags',
    '+faststart',
    `${outBase}.m4a`,
  ]);
}

async function mtime(p) {
  try {
    return (await stat(p)).mtimeMs;
  } catch {
    return 0;
  }
}

// ---------- execução ----------
const manifest = {};
let inBytes = 0;
const countedSrc = new Set();
let outBytes = 0;
let done = 0;
let skipped = 0;
const failed = [];

const queue = [...jobs];
async function worker() {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const input = join(SRC, job.src);
    const isAudio = !job.out.includes('.');
    const outputs = isAudio ? [`${job.out}.ogg`, `${job.out}.m4a`] : [job.out];
    const absOut = outputs.map((o) => join(OUT, o));
    try {
      const srcTime = await mtime(input);
      if (!srcTime) throw new Error('arquivo de origem não existe');
      if (!countedSrc.has(input)) {
        countedSrc.add(input);
        inBytes += (await stat(input)).size;
      }
      const fresh = !FORCE && (await Promise.all(absOut.map(mtime))).every((t) => t > srcTime);
      if (fresh) skipped++;
      else {
        await mkdir(dirname(absOut[0]), { recursive: true });
        if (isAudio) await audio(job, input, join(OUT, job.out));
        else await image(job, input, absOut[0]);
        done++;
      }
      for (const o of absOut) outBytes += (await stat(o)).size;
      manifest[job.out] = { src: job.src, kind: job.kind };
    } catch (e) {
      failed.push(`${job.src} → ${job.out}: ${e.message ?? e}`);
    }
  }
}

const t0 = Date.now();
await Promise.all(Array.from({ length: 4 }, worker));
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

const mb = (b) => (b / 1024 / 1024).toFixed(1) + ' MB';
console.log(
  `Assets: ${done} gerados, ${skipped} já atualizados, ${failed.length} falhas (${((Date.now() - t0) / 1000).toFixed(1)} s)`,
);
console.log(`Tamanho: ${mb(inBytes)} → ${mb(outBytes)} (ogg + m4a contam juntos)`);
console.log(`Saída: ${relative(ROOT, OUT)}`);
if (failed.length) {
  console.error('\nFalhas:\n  ' + failed.join('\n  '));
  process.exitCode = 1;
}
