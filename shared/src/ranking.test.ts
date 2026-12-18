import { describe, expect, it } from 'vitest';
import { rankEvent, rankTotal } from './ranking.ts';
import type { ResultRow } from './types.ts';

let id = 0;
const row = (
  swimmerId: number,
  eventId: number,
  timeCs: number | null,
  extra: Partial<ResultRow> = {},
): ResultRow => ({
  entryId: ++id,
  swimmerId,
  name: `N${swimmerId}`,
  sex: 'F',
  category: 'Sénior',
  outOfCompetition: false,
  eventId,
  timeCs,
  status: 'OK',
  ...extra,
});

describe('rankEvent', () => {
  it('ordena por tempo e os empates comparten posto', () => {
    const r = rankEvent([row(1, 1, 3600), row(2, 1, 3500), row(3, 1, 3500)], 1);
    expect(r.map((x) => [x.swimmerId, x.position])).toEqual([
      [2, 1],
      [3, 1],
      [1, 3],
    ]);
  });

  it('deixa DNS/DSQ ao final sen posto', () => {
    const r = rankEvent([row(1, 1, null, { status: 'DNS' }), row(2, 1, 3500)], 1);
    expect(r.map((x) => [x.swimmerId, x.position])).toEqual([
      [2, 1],
      [1, null],
    ]);
  });

  it('non dá posto a quen está fóra de concurso', () => {
    const r = rankEvent([row(1, 1, 3000, { outOfCompetition: true }), row(2, 1, 3500)], 1);
    expect(r.map((x) => [x.swimmerId, x.position])).toEqual([
      [1, null],
      [2, 1],
    ]);
  });
});

describe('rankTotal', () => {
  it('suma as probas de quen as nadou todas', () => {
    const r = rankTotal([row(1, 1, 3000), row(1, 2, 4000)], [1, 2]);
    expect(r).toMatchObject([{ swimmerId: 1, timeCs: 7000, position: 1 }]);
  });

  it('exclúe a quen lle falta unha proba válida', () => {
    expect(rankTotal([row(1, 1, 3000), row(1, 2, null, { status: 'DSQ' })], [1, 2])).toEqual([]);
  });
});
