import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classify } from '@auga/shared';
import { mapRegistrations, readTable } from './registrations.ts';

const EVENTS = ['50m Bolboreta', '50m Costas', '50m Braza', '50m Libres'];
// Export ficticio co mesmo formato ca o Google Form (xerado por scripts/make-fixture.ts).
const FIXTURE = new URL('../../../fixtures/inscricions-exemplo.xlsx', import.meta.url);

describe('importación de inscricións', () => {
  it('le o xlsx do formulario: nadadores, probas, marcas, avisos e categorías', async () => {
    const { rows, issues } = mapRegistrations(await readTable(readFileSync(FIXTURE), 'r.xlsx'), EVENTS, 100);
    expect(rows).toHaveLength(16);
    expect(rows.find((r) => r.name === 'Brais Otero Vidal')?.events).toEqual([
      { eventName: '50m Braza', seedCs: 5000 },
      { eventName: '50m Libres', seedCs: 5000 },
    ]);
    expect(issues.map((i) => i.message)).toEqual(
      expect.arrayContaining([expect.stringMatching(/díxitos/), expect.stringMatching(/email repetido/)]),
    );
    const ed = { seniorFromYear: 1987, eventDate: '2026-12-20' };
    const cat = (n: string) => {
      const r = rows.find((x) => x.name.startsWith(n))!;
      return classify(r.birthDate, r.collective, ed);
    };
    expect([
      cat('Iria').category,
      cat('Uxía').category,
      cat('Brais').category,
      cat('Antón').category,
    ]).toEqual(['Universidade de Vigo', 'Sénior', 'Máster', 'Infantil']);
  });

  it('le CSV con separador ; e datas dd/mm/aaaa', async () => {
    const csv =
      'Nome e apelidos;Data de nacemento;Sexo;Email de contacto;Colectivo;Nadarei os 50m Libres;Marca aproximada 50m Libres (En segundos)\n' +
      '"Ana, B";02/03/1990;Feminino;a@b.gl;Externo;Si;35,5\n';
    const { rows } = mapRegistrations(await readTable(Buffer.from(csv), 'x.csv'), ['50m Libres'], 100);
    expect(rows).toEqual([
      {
        name: 'Ana, B',
        birthDate: '1990-03-02',
        sex: 'F',
        email: 'a@b.gl',
        collective: 'Externo',
        events: [{ eventName: '50m Libres', seedCs: 3550 }],
      },
    ]);
  });

  it('informa de columnas obrigatorias que faltan', () => {
    const { rows, issues } = mapRegistrations([['Nome e apelidos']], EVENTS, 100);
    expect(rows).toEqual([]);
    expect(issues[0]).toMatchObject({ level: 'error', message: expect.stringMatching(/Falta a columna/) });
  });
});
