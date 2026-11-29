import { getAudio } from '$core/audio/engine';
import { NO_BUFFS, type Buffs } from '$core/game/rules';
import type { Instrument } from '$core/chart/types';

export interface Character {
  id: string;
  name: string;
  role: string;
  /** cor de tema (UI e pista) */
  color: number;
  perk: string;
  buffs: Buffs;
  /** charts que aparecem na seleção quando ela joga */
  instrument: Instrument;
  sprite: string;
  bg: string;
  /** fundo da partida, já desfocado no build */
  bgBlur: string;
  /** caminho do áudio sem extensão */
  voice: string;
}

const A = (id: string) => `/assets/characters/${id}`;
const char = (c: Omit<Character, 'sprite' | 'bg' | 'bgBlur' | 'voice'>): Character => ({
  ...c,
  sprite: `${A(c.id)}/sprite.webp`,
  bg: `${A(c.id)}/bg.webp`,
  bgBlur: `${A(c.id)}/bg-blur.webp`,
  voice: `${A(c.id)}/voice`,
});

export const CHARACTERS: Character[] = [
  char({
    id: 'bocchi',
    instrument: 'guitar',
    name: 'Hitori Gotoh',
    role: 'Guitarra',
    color: 0xe86ca6,
    perk: 'Fever enche 50% mais rápido',
    buffs: { ...NO_BUFFS, feverGain: 1.5 },
  }),
  char({
    id: 'nijika',
    instrument: 'drums',
    name: 'Nijika Ijichi',
    role: 'Bateria · Líder',
    color: 0xf2d64b,
    perk: 'Os 3 primeiros misses não quebram combo nem tiram HP',
    buffs: { ...NO_BUFFS, safetyMisses: 3 },
  }),
  char({
    id: 'ryo',
    instrument: 'bass',
    name: 'Ryo Yamada',
    role: 'Baixo',
    color: 0x3a8fd9,
    perk: '+5% de bônus em todo acerto',
    buffs: { ...NO_BUFFS, bonusRate: 0.05 },
  }),
  char({
    id: 'kita',
    instrument: 'guitar',
    name: 'Ikuyo Kita',
    role: 'Vocal · Guitarra',
    color: 0xe63e3e,
    perk: 'Fever dura 15 s (em vez de 8)',
    buffs: { ...NO_BUFFS, feverDuration: 15 },
  }),
];

export const characterById = (id: string) => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;

export const cssColor = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

// só uma fala por vez: a nova corta a anterior, e trocas rápidas só tocam a última
let voice: AudioBufferSourceNode | null = null;
let voiceReq = 0;
export async function playVoice(id: string): Promise<void> {
  const req = ++voiceReq;
  const audio = getAudio();
  voice?.stop();
  voice = null;
  await audio.unlock();
  const buf = await audio.load(characterById(id).voice).catch(() => null);
  if (buf && req === voiceReq) voice = audio.playSfx(buf);
}
