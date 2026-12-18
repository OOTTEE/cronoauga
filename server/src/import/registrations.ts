import ExcelJS from 'exceljs';
import { parseTime, secondsToCs, type Sex } from '@auga/shared';
import type { ImportRow } from '../db/repo.ts';

export interface ImportIssue {
  row: number; // fila na folla (1 = cabeceira)
  level: 'warning' | 'error';
  message: string;
}

export interface ImportPreview {
  rows: ImportRow[];
  issues: ImportIssue[];
}

type Cell = string | number | Date | null;

const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Le .xlsx ou .csv e devolve unha matriz de celas (fila 0 = cabeceira). */
export async function readTable(buf: Buffer, filename: string): Promise<Cell[][]> {
  if (/\.csv$/i.test(filename)) return parseCsv(buf.toString('utf8'));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Respostas') ?? wb.worksheets[0];
  const out: Cell[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const vals: Cell[] = [];
    for (let c = 1; c <= ws.columnCount; c++) {
      const v = row.getCell(c).value as unknown;
      vals.push(
        v == null
          ? null
          : v instanceof Date || typeof v === 'number'
            ? v
            : typeof v === 'object' && v && 'result' in v
              ? ((v as { result: Cell }).result ?? null)
              : String(v),
      );
    }
    out[n - 1] = vals;
  });
  return Array.from(out, (r) => r ?? []);
}

function parseCsv(text: string): Cell[][] {
  const sep = text.split('\n')[0].includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => (c === '' ? null : c)));
}

/** Data de nacemento: Date, serie Excel ou texto dd/mm/aaaa ou aaaa-mm-dd. */
function toIsoDate(v: Cell): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number')
    return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
  const s = v.trim();
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? m[0] : null;
}

function toSeed(v: Cell): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return secondsToCs(v);
  return parseTime(String(v));
}

export function mapRegistrations(table: Cell[][], eventNames: string[], maxEntries: number): ImportPreview {
  const [header = [], ...body] = table;
  const h = header.map(norm);
  const col = (pred: (s: string) => boolean) => h.findIndex(pred);
  const cols = {
    name: col((s) => s.startsWith('nome e apelidos') || s === 'nome'),
    birth: col((s) => s.startsWith('data de nacemento')),
    sex: col((s) => s === 'sexo'),
    email: col((s) => s.startsWith('email') || s.startsWith('correo')),
    collective: col((s) => s.startsWith('colectivo')),
  };
  const issues: ImportIssue[] = [];
  for (const [k, i] of Object.entries(cols))
    if (i < 0) issues.push({ row: 1, level: 'error', message: `Falta a columna "${k}"` });
  const evCols = eventNames.map((name) => ({
    name,
    swim: col((s) => s === `nadarei os ${norm(name)}`),
    seed: col((s) => s.startsWith(`marca aproximada ${norm(name)}`)),
  }));
  for (const e of evCols)
    if (e.swim < 0) issues.push({ row: 1, level: 'error', message: `Falta a columna da proba "${e.name}"` });
  if (issues.length) return { rows: [], issues };

  const rows: ImportRow[] = [];
  const emails = new Map<string, number>();
  body.forEach((r, i) => {
    const line = i + 2;
    const name = String(r[cols.name] ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!name && r.every((c) => c == null)) return;
    const warn = (message: string) => issues.push({ row: line, level: 'warning', message });
    if (!name) return issues.push({ row: line, level: 'error', message: 'Sen nome: fila ignorada' });
    const sexRaw = norm(r[cols.sex]);
    const sex: Sex | null = sexRaw.startsWith('f') ? 'F' : sexRaw.startsWith('m') ? 'M' : null;
    if (!sex)
      return issues.push({
        row: line,
        level: 'error',
        message: `${name}: sexo "${r[cols.sex] ?? ''}" non válido`,
      });
    if (/\d/.test(name)) warn(`${name}: o nome contén díxitos`);
    const birthDate = toIsoDate(r[cols.birth]);
    if (!birthDate) warn(`${name}: data de nacemento non válida`);
    const email = String(r[cols.email] ?? '')
      .trim()
      .toLowerCase();
    if (emails.has(email)) warn(`${name}: email repetido (fila ${emails.get(email)})`);
    else emails.set(email, line);
    const events: ImportRow['events'] = [];
    for (const e of evCols) {
      if (norm(r[e.swim]) !== 'si') continue;
      const raw = e.seed >= 0 ? r[e.seed] : null;
      const seedCs = toSeed(raw);
      if (raw != null && seedCs == null) warn(`${name}: marca "${raw}" en ${e.name} non válida`);
      if (seedCs != null && (seedCs < 1500 || seedCs > 30000))
        warn(`${name}: marca ${seedCs / 100}s en ${e.name} fóra de rango`);
      events.push({ eventName: e.name, seedCs });
    }
    if (!events.length) warn(`${name}: non está inscrito/a en ningunha proba`);
    rows.push({ name, birthDate, sex, email, collective: String(r[cols.collective] ?? '').trim(), events });
  });
  if (rows.length > maxEntries)
    issues.push({
      row: 1,
      level: 'warning',
      message: `${rows.length} inscritos superan o límite de ${maxEntries}`,
    });
  return { rows, issues };
}
