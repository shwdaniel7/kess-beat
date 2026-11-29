import { fft } from './fft.ts';

export interface OnsetEnvelope {
  /** força de ataque por frame (≥ 0, média local removida) */
  env: Float64Array;
  /** quão agudo é o ataque em cada frame (0–1, escala log de frequência) */
  bright: Float64Array;
  /** segundos por frame */
  hop: number;
  /** tempo (s) do frame 0; frame i está em t0 + i*hop */
  t0: number;
}

/**
 * Envelope de onsets por fluxo espectral (log-magnitude, retificado).
 * Janela de 512 amostras e hop de 128 → ~5,8 ms de resolução a 22.050 Hz.
 * `band` (Hz) limita o fluxo a uma faixa: graves = bumbo, agudos = pratos (gerador de bateria).
 */
export function onsetEnvelope(
  samples: Float32Array,
  sampleRate: number,
  band?: [number, number],
): OnsetEnvelope {
  const N = 512;
  const H = 128;
  const frames = Math.max(0, Math.floor((samples.length - N) / H) + 1);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));

  const bins = N / 2;
  const binHz = sampleRate / N;
  const k0 = band ? Math.max(1, Math.floor(band[0] / binHz)) : 1;
  const k1 = band ? Math.min(bins - 1, Math.ceil(band[1] / binHz)) : bins - 1;
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const flux = new Float64Array(frames);
  const bright = new Float64Array(frames);
  // posição do bin em escala log (0–1): o "agudo" do ataque como o ouvido percebe
  const logk = Float64Array.from({ length: bins }, (_, k) =>
    k ? Math.log2(k) / Math.log2(bins) : 0,
  );

  for (let f = 0; f < frames; f++) {
    const off = f * H;
    for (let i = 0; i < N; i++) {
      re[i] = samples[off + i]! * win[i]!;
      im[i] = 0;
    }
    fft(re, im);
    let s = 0;
    let ks = 0;
    for (let k = k0; k <= k1; k++) {
      const m = Math.log1p(100 * Math.hypot(re[k]!, im[k]!));
      cur[k] = m;
      const d = m - prev[k]!;
      if (d > 0) {
        s += d;
        ks += d * logk[k]!;
      }
    }
    flux[f] = f === 0 ? 0 : s;
    bright[f] = s > 0 ? ks / s : 0;
    [prev, cur] = [cur, prev];
  }

  // remove a média local (~0,4 s) e retifica: sobra só o "pico" do ataque
  const half = Math.round(0.2 / (H / sampleRate));
  const env = new Float64Array(frames);
  let acc = 0;
  let lo = 0;
  let hi = -1;
  for (let f = 0; f < frames; f++) {
    while (hi < Math.min(frames - 1, f + half)) acc += flux[++hi]!;
    while (lo < f - half) acc -= flux[lo++]!;
    const mean = acc / (hi - lo + 1);
    env[f] = Math.max(0, flux[f]! - mean);
  }

  // O fluxo atinge o pico quando o ataque está a ~3/4 da janela (a janela de Hann
  // cresce mais rápido ali), não no centro. Medido em cliques sintéticos: usar N/2
  // adiantava a grade em ~5,3 ms; 3N/4 deixa o erro < 1 ms.
  return { env, bright, hop: H / sampleRate, t0: (0.75 * N) / sampleRate };
}

export interface Peak {
  /** tempo (s) */
  t: number;
  /** força bruta do envelope */
  raw: number;
  /** força relativa à vizinhança (0–1) */
  rel: number;
  /** quão agudo é o ataque (0–1) */
  bright: number;
}

/**
 * Picos do envelope: máximos locais separados por ≥ `minGap` s, acima de um piso
 * global (corta ruído em trechos silenciosos, onde a força relativa engana).
 */
export function findPeaks(o: OnsetEnvelope, minGap = 0.05, floorQuantile = 0.5): Peak[] {
  const rel = onsetStrength(o);
  const w = Math.max(1, Math.round(minGap / o.hop));
  const cand: number[] = [];
  for (let i = 1; i < o.env.length - 1; i++) {
    const v = o.env[i]!;
    if (v <= 0 || v < o.env[i - 1]! || v < o.env[i + 1]!) continue;
    let isMax = true;
    for (let k = Math.max(0, i - w); k <= Math.min(o.env.length - 1, i + w) && isMax; k++)
      if (o.env[k]! > v) isMax = false;
    if (isMax) cand.push(i);
  }
  const sorted = cand.map((i) => o.env[i]!).sort((a, b) => a - b);
  const floor = (sorted[Math.floor(sorted.length * floorQuantile)] ?? 0) * 0.35;
  return cand
    .filter((i) => o.env[i]! >= floor)
    .map((i) => {
      const t = o.t0 + i * o.hop;
      return { t, raw: o.env[i]!, rel: rel(t), bright: o.bright[i]! };
    });
}

/**
 * Força de ataque normalizada (0–1) em qualquer tempo: envelope suavizado e
 * dividido pelo máximo local (±0,5 s), para seções baixas e altas pesarem igual.
 */
export function onsetStrength(o: OnsetEnvelope): (t: number) => number {
  const n = o.env.length;
  const sm = new Float64Array(n);
  for (let i = 0; i < n; i++)
    sm[i] = ((o.env[i - 1] ?? 0) + 2 * o.env[i]! + (o.env[i + 1] ?? 0)) / 4;
  const half = Math.round(0.5 / o.hop);
  const norm = new Float64Array(n);
  // máximo deslizante por deque monotônico
  const dq: number[] = [];
  let hi = -1;
  for (let i = 0; i < n; i++) {
    while (hi < Math.min(n - 1, i + half)) {
      hi++;
      while (dq.length && sm[dq[dq.length - 1]!]! <= sm[hi]!) dq.pop();
      dq.push(hi);
    }
    while (dq[0]! < i - half) dq.shift();
    const m = sm[dq[0]!]!;
    norm[i] = m > 0 ? sm[i]! / m : 0;
  }
  return (t: number) => {
    const x = (t - o.t0) / o.hop;
    const i = Math.floor(x);
    if (i < 0 || i >= n - 1) return 0;
    const f = x - i;
    return norm[i]! * (1 - f) + norm[i + 1]! * f;
  };
}
