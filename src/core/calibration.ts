/**
 * Offset de input a partir de taps num metrônomo com beats em k·period (k inteiro).
 * Usa a mediana do erro até o beat mais próximo: robusta a um ou outro tap errado.
 * Retorna null com menos de `minTaps` taps.
 */
export function tapOffset(
  taps: number[],
  period: number,
  minTaps = 8,
): { offset: number; spread: number } | null {
  if (taps.length < minTaps) return null;
  const err = taps.map((t) => t - Math.round(t / period) * period).sort((a, b) => a - b);
  const mid = err.length >> 1;
  const offset = err.length % 2 ? err[mid]! : (err[mid - 1]! + err[mid]!) / 2;
  const spread = Math.sqrt(err.reduce((s, e) => s + (e - offset) ** 2, 0) / err.length);
  return { offset, spread };
}
