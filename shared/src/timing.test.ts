import { describe, expect, it } from 'vitest';
import { finalTime } from './timing.ts';

describe('finalTime', () => {
  it('aplica a regra configurada (mediana, media, primeira)', () => {
    expect([
      finalTime([3500, 3420, 3460], 'median'),
      finalTime([3500, 3420], 'median'),
      finalTime([3500, 3421], 'mean'),
      finalTime([3500, 3420], 'first'),
    ]).toEqual([3460, 3460, 3461, 3500]);
  });

  it('devolve null sen lecturas', () => {
    expect(finalTime([], 'median')).toBeNull();
  });
});
