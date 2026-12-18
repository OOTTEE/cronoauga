import type { FinalTimeRule } from './types.ts';

/** Tempo final a partir das lecturas dos cronometradores. */
export function finalTime(readings: number[], rule: FinalTimeRule): number | null {
  const r = readings.filter((x) => Number.isFinite(x));
  if (!r.length) return null;
  if (rule === 'first') return r[0];
  if (rule === 'mean') return Math.round(r.reduce((a, b) => a + b, 0) / r.length);
  const s = [...r].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}
