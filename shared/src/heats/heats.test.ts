import { describe, expect, it } from 'vitest';
import type { Category } from '../types.ts';
import { legacyStrategy, seededStrategy, type HeatEntry } from './index.ts';

const entries = (n: number, seed: (i: number) => number | null): HeatEntry[] =>
  Array.from({ length: n }, (_, i) => ({
    entryId: i + 1,
    eventId: 1,
    eventName: '50m Libres',
    sex: 'F',
    category: 'Sénior',
    seedCs: seed(i),
  }));

describe('seededStrategy', () => {
  it('fai series de 8 coa máis rápida ao final e a mellor marca na estaxe central', () => {
    const heats = seededStrategy.generate(
      entries(10, (i) => 3000 + i * 100),
      { lanes: 8 },
    );
    expect(heats.map((h) => [h.title, h.lanes.length])).toEqual([
      ['Serie 1 - 50m Libres - Feminino', 2],
      ['Serie 2 - 50m Libres - Feminino', 8],
    ]);
    expect(heats[1].lanes[0]).toEqual({ lane: 4, entryId: 1 });
  });

  it('pon a quen non ten marca nas primeiras series', () => {
    const heats = seededStrategy.generate(
      entries(9, (i) => (i === 0 ? null : 3000 + i)),
      { lanes: 8 },
    );
    expect(heats[0].lanes.map((l) => l.entryId)).toEqual([1]);
  });

  it('non reutiliza os números de series bloqueadas', () => {
    const heats = seededStrategy.generate(
      entries(3, () => 3000),
      { lanes: 8, usedNumbers: new Map([[1, new Set([1])]]) },
    );
    expect(heats[0].number).toBe(2);
  });
});

describe('legacyStrategy (Apps Script orixinal)', () => {
  it('ocupa as 4 estaxes centrais, reequilibra a serie sobrante e deixa sen marca na primeira', () => {
    const heats = legacyStrategy.generate(
      entries(5, (i) => (i === 4 ? null : 3000 + i * 100)),
      { lanes: 8 },
    );
    expect(heats.map((h) => [h.title, h.lanes])).toEqual([
      [
        'Serie 1: 50m Libres Feminino',
        [
          { lane: 4, entryId: 4 },
          { lane: 5, entryId: 5 },
        ],
      ],
      [
        'Serie 2: 50m Libres Feminino',
        [
          { lane: 4, entryId: 1 },
          { lane: 5, entryId: 2 },
          { lane: 3, entryId: 3 },
        ],
      ],
    ]);
  });

  it('numera seguido entre probas (feminino, masculino, infantil) saltando as bloqueadas', () => {
    const heats = legacyStrategy.generate(
      [e(1, 2, 'F'), e(2, 1, 'M'), e(3, 1, 'F'), e(4, 1, 'M', 'Infantil')],
      {
        lanes: 8,
        usedNumbers: new Map([[2, new Set([2])]]),
      },
    );
    expect(heats.map((h) => h.title)).toEqual([
      'Serie 1: Proba 1 Feminino',
      'Serie 3: Proba 1 Masculino',
      'Serie 4: Proba 1 Infantil Mixta',
      'Serie 5: Proba 2 Feminino',
    ]);
  });

  it('separa por categoría (primeiro por sexo) e fai mixtas as categorías indicadas', () => {
    const heats = legacyStrategy.generate(
      [e(1, 1, 'F', 'Máster'), e(2, 1, 'M', 'Máster'), e(3, 1, 'F'), e(4, 1, 'M'), e(5, 1, 'F', 'Infantil')],
      { lanes: 8, grouping: { byCategory: true, mixed: { Máster: true } } },
    );
    expect(heats.map((h) => [h.title, h.sex, h.category])).toEqual([
      ['Serie 1: Proba 1 Sénior Feminino', 'F', 'Sénior'],
      ['Serie 2: Proba 1 Sénior Masculino', 'M', 'Sénior'],
      ['Serie 3: Proba 1 Máster Mixta', 'X', 'Máster'],
      ['Serie 4: Proba 1 Infantil Feminino', 'F', 'Infantil'],
    ]);
  });
});

describe('estaxes por serie', () => {
  it('usa o número de estaxes configurado, do centro cara fóra', () => {
    const heats = legacyStrategy.generate(
      entries(6, (i) => 3000 + i),
      { lanes: 8, grouping: { byCategory: false, mixed: {}, lanesPerHeat: 6 } },
    );
    expect(heats.map((h) => h.lanes.map((l) => l.lane))).toEqual([[4, 5, 3, 6, 2, 7]]);
  });
});

function e(entryId: number, eventId: number, sex: 'F' | 'M', category: Category = 'Sénior'): HeatEntry {
  return { entryId, eventId, eventName: `Proba ${eventId}`, sex, category, seedCs: 3000 };
}
