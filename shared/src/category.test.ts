import { describe, expect, it } from 'vitest';
import { classify } from './category.ts';

const ed = { seniorFromYear: 1987, eventDate: '2026-12-20' };

describe('classify', () => {
  it('asigna Sénior, Máster ou Universidade de Vigo segundo o regulamento', () => {
    expect([
      classify('1987-01-01', 'Externo', ed).category,
      classify('1986-12-31', 'Externo', ed).category,
      classify('1960-05-05', 'Universidade de Vigo', ed).category,
    ]).toEqual(['Sénior', 'Máster', 'Universidade de Vigo']);
  });

  it('a quen non ten 18 anos o día da proba ponlle Infantil e fóra de concurso', () => {
    expect(classify('2008-12-21', 'Externo', ed)).toEqual({ category: 'Infantil', outOfCompetition: true });
  });
});
