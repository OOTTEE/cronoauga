import type { Category, Edition } from './types.ts';

export const UVIGO = 'Universidade de Vigo';

/**
 * Regulamento: Membro da Universidade de Vigo (polo colectivo, ten prioridade), Infantil (menores de 18 o
 * día da proba), Sénior (nados desde 1 xan. do ano de corte) ou Máster (antes).
 * Os menores de 18 van sempre fóra de concurso.
 */
export function classify(
  birthDate: string | null,
  collective: string,
  edition: Pick<Edition, 'seniorFromYear' | 'eventDate'>,
): { category: Category; outOfCompetition: boolean } {
  const year = birthDate ? Number(birthDate.slice(0, 4)) : null;
  const outOfCompetition = birthDate ? ageOn(birthDate, edition.eventDate) < 18 : false;
  const category: Category =
    collective.trim().toLowerCase() === UVIGO.toLowerCase()
      ? 'Universidade de Vigo'
      : outOfCompetition
        ? 'Infantil'
        : year != null && year < edition.seniorFromYear
          ? 'Máster'
          : 'Sénior';
  return { category, outOfCompetition };
}

function ageOn(birthDate: string, on: string | null): number {
  const ref = on ? new Date(on) : new Date();
  const b = new Date(birthDate);
  let age = ref.getFullYear() - b.getFullYear();
  if (ref.getMonth() < b.getMonth() || (ref.getMonth() === b.getMonth() && ref.getDate() < b.getDate()))
    age--;
  return age;
}
