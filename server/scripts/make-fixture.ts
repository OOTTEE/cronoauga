/**
 * Xera fixtures/inscricions-exemplo.xlsx: un export FICTICIO do formulario de inscricións (mesmas columnas
 * ca o Google Form real) para os tests e para probar a app sen datos persoais.
 * Uso: npx tsx scripts/make-fixture.ts   (desde server/)
 */
import ExcelJS from 'exceljs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../../fixtures/inscricions-exemplo.xlsx', import.meta.url));
const EVENTS = ['Bolboreta', 'Costas', 'Braza', 'Libres'];
const U = 'Universidade de Vigo';
const E = 'Externo';
type Marks = [
  number | null | undefined,
  number | null | undefined,
  number | null | undefined,
  number | null | undefined,
];

// [nome, nacemento, sexo, email, colectivo, marcas por proba (undefined = non nada, null = nada sen marca)]
const PEOPLE: [string, string, 'Feminino' | 'Masculino', string, string, Marks][] = [
  ['Uxía Fernández Lago', '1995-04-12', 'Feminino', 'uxia@example.org', E, [38.5, 40, 45, 33]],
  ['Brais Otero Vidal', '1980-09-03', 'Masculino', 'brais@example.org', E, [undefined, undefined, 50, 50]],
  ['Iria Castro Méndez', '1975-01-20', 'Feminino', 'iria@example.org', U, [42, undefined, undefined, 36]],
  [
    'Antón Rivas Souto',
    '2012-06-30',
    'Masculino',
    'familia.rivas@example.org',
    E,
    [55, 60, undefined, undefined],
  ],
  [
    'Noa Rivas Souto',
    '2014-02-11',
    'Feminino',
    'familia.rivas@example.org',
    E,
    [null, undefined, undefined, 50],
  ],
  ['Martiño Silva Rey', '1990-11-05', 'Masculino', 'martino@example.org', E, [34, 37, 41, 29]],
  ['Sabela Domínguez Paz', '1960-07-22', 'Feminino', 'sabela@example.org', E, [undefined, 55, undefined, 45]],
  ['Xoán Lorenzo Varela', '1970-03-14', 'Masculino', 'xoan@example.org', U, [40, undefined, 48, undefined]],
  ['Carme Novo Ares', '1988-08-08', 'Feminino', 'carme@example.org', E, [36, 39, 44, 31]],
  ['Roi Barreiro Cid', '2001-12-01', 'Masculino', 'roi@example.org', E, [31, undefined, undefined, 27]],
  ['Lúa Ferreiro Lema', '1999-05-19', 'Feminino', 'lua@example.org', U, [undefined, undefined, 47, 35]],
  ['Breixo Calvo Tato', '1965-10-10', 'Masculino', 'breixo@example.org', E, [undefined, 45, undefined, 38]],
  ['Alba Rosales 2', '1992-02-29', 'Feminino', 'alba@example.org', E, [undefined, undefined, undefined, 40]],
  ['Olalla Vázquez Neira', '1983-06-06', 'Feminino', 'olalla@example.org', E, [41, 43, null, undefined]],
  [
    'Hugo Alonso Prieto',
    '2010-09-09',
    'Masculino',
    'hugo@example.org',
    E,
    [undefined, undefined, 52, undefined],
  ],
  ['Paula Gómez Sanz', '1986-12-31', 'Feminino', 'paula@example.org', E, [39, 42, 46, 34]],
];

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Respostas');
ws.addRow([
  '  ',
  'Nome e apelidos',
  'Data de nacemento',
  'Sexo',
  'Email de contacto',
  'Colectivo',
  ...EVENTS.flatMap((e) => [`Nadarei os 50m ${e}`, `Marca aproximada 50m ${e} (En segundos)`]),
]);
PEOPLE.forEach(([name, birth, sex, email, collective, marks], i) =>
  ws.addRow([
    new Date(Date.UTC(2026, 10, 1 + i, 10, 0)),
    name,
    new Date(`${birth}T00:00:00Z`),
    sex,
    email,
    collective,
    ...marks.flatMap((m) => (m === undefined ? [null, null] : ['Si', m])),
  ]),
);
await wb.xlsx.writeFile(OUT);
console.log(`${PEOPLE.length} inscricións ficticias → ${OUT}`);
