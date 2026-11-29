/**
 * Efeitos sonoros sintetizados (sem arquivos): ataque imediato, sem silêncio
 * inicial — essencial para que o som de hit não atrase.
 */
export interface SynthSfx {
  hit: AudioBuffer;
  tick: AudioBuffer;
  tickAccent: AudioBuffer;
  miss: AudioBuffer;
  /** corda esticada (bend acertado) */
  bend: AudioBuffer;
  /** bateria da Nijika, na ordem das lanes: chimbal, caixa, tom, prato, bumbo */
  drums: AudioBuffer[];
  /** baixo da Ryo, uma corda por lane: Mi, Lá, Ré, Sol */
  bass: AudioBuffer[];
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

  // bend: nota de guitarra com drive subindo 1 tom (2 semitons) em 120 ms
  let phase = 0;
  const sr = ctx.sampleRate;
  const bend = buffer(ctx, 0.55, (t) => {
    const f = 330 * Math.pow(2, Math.min(1, t / 0.12) * (2 / 12));
    phase += (2 * Math.PI * f) / sr;
    let v = 0;
    for (let h = 1; h <= 5; h++) v += Math.sin(phase * h) / h; // timbre de corda
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 4);
    return 0.32 * Math.tanh(2.2 * v) * env; // tanh = distorção leve
  });

  return {
    hit,
    drums: drumKit(ctx),
    bass: bassStrings(ctx),
    tick: tone(1800, 90, 0.45),
    tickAccent: tone(2600, 80, 0.6),
    miss,
    bend,
  };
}

/**
 * Cordas de baixo dedilhadas (Mi Lá Ré Sol, uma oitava acima do baixo real para
 * aparecer em caixinha de notebook): fundamental forte, harmônicos que somem rápido.
 */
function bassStrings(ctx: BaseAudioContext): AudioBuffer[] {
  return [82.41, 110, 146.83, 196].map((f) =>
    buffer(ctx, 0.45, (t) => {
      let v = 0;
      for (let h = 1; h <= 4; h++) v += (Math.sin(2 * Math.PI * f * h * t) * Math.exp(-t * 6 * h)) / h;
      return 0.5 * Math.tanh(1.6 * v) * Math.min(1, t / 0.003) * Math.exp(-t * 5);
    }),
  );
}

/** Peças de bateria sintetizadas (ordem das lanes do modo da Nijika). */
function drumKit(ctx: BaseAudioContext): AudioBuffer[] {
  const sr = ctx.sampleRate;
  /** seno com frequência variando no tempo (fase acumulada) */
  const sweep = (f: (t: number) => number) => {
    let ph = 0;
    return (t: number) => {
      ph += (2 * Math.PI * f(t)) / sr;
      return Math.sin(ph);
    };
  };
  /** ruído só com os agudos: diferença entre amostras seguidas */
  const bright = (seed: number) => {
    const n = noise(seed);
    let last = 0;
    return () => {
      const v = n();
      const d = v - last;
      last = v;
      return d;
    };
  };

  const hh = bright(11);
  const hihat = buffer(ctx, 0.07, (t) => 0.35 * hh() * Math.exp(-t * 60));

  const sn = bright(5);
  const snBody = sweep((t) => 180 + 60 * Math.exp(-t * 40));
  const snare = buffer(
    ctx,
    0.22,
    (t) => 0.4 * snBody(t) * Math.exp(-t * 28) + 0.45 * sn() * Math.exp(-t * 16),
  );

  const tomBody = sweep((t) => 120 + 80 * Math.exp(-t * 18));
  const tm = noise(8);
  const tom = buffer(
    ctx,
    0.35,
    (t) => 0.7 * tomBody(t) * Math.exp(-t * 9) + 0.08 * tm() * Math.exp(-t * 60),
  );

  // prato: chiado + parciais desafinadas (o brilho metálico)
  const cr = bright(21);
  const parts = [337, 529, 781, 1163, 1607].map((f) => sweep(() => f));
  const crash = buffer(ctx, 1.4, (t) => {
    let m = 0;
    for (const p of parts) m += Math.sign(p(t));
    return (0.32 * cr() + 0.025 * m) * Math.min(1, t / 0.002) * Math.exp(-t * 2.6);
  });

  const kBody = sweep((t) => 48 + 110 * Math.exp(-t * 32));
  const kc = noise(4);
  const kick = buffer(
    ctx,
    0.4,
    (t) => 0.95 * kBody(t) * Math.exp(-t * 8) + 0.25 * kc() * Math.exp(-t * 500),
  );

  return [hihat, snare, tom, crash, kick];
}
