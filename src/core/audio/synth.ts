/**
 * Efeitos sonoros sintetizados (sem arquivos): ataque imediato, sem silêncio
 * inicial — essencial para que o som de hit não atrase.
 */
export interface SynthSfx {
  hit: AudioBuffer;
  tick: AudioBuffer;
  tickAccent: AudioBuffer;
  miss: AudioBuffer;
}

function buffer(ctx: BaseAudioContext, seconds: number, fill: (t: number, i: number) => number) {
  const sr = ctx.sampleRate;
  const len = Math.ceil(seconds * sr);
  const b = ctx.createBuffer(1, len, sr);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = fill(i / sr, i);
  return b;
}

/** ruído determinístico (mesmo som toda vez) */
function noise(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x80000000 - 1;
  };
}

export function createSynthSfx(ctx: BaseAudioContext): SynthSfx {
  const n1 = noise(7);
  let lp = 0;
  // hit: "toc" curto — corpo senoidal descendente + estalo de ruído filtrado
  const hit = buffer(ctx, 0.09, (t) => {
    const f = 180 + 900 * Math.exp(-t * 90);
    const body = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 45);
    lp += 0.35 * (n1() - lp);
    const click = lp * Math.exp(-t * 260);
    return 0.55 * body + 0.6 * click;
  });

  const tone = (freq: number, decay: number, amp: number) =>
    buffer(ctx, 0.06, (t) => amp * Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * decay));

  const n2 = noise(3);
  const miss = buffer(ctx, 0.18, (t) => {
    const f = 140 - 60 * t;
    return (
      0.35 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 18) + 0.08 * n2() * Math.exp(-t * 30)
    );
  });

  return {
    hit,
    tick: tone(1800, 90, 0.45),
    tickAccent: tone(2600, 80, 0.6),
    miss,
  };
}
