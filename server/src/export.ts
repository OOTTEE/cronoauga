import ExcelJS from 'exceljs';
import { CATEGORIES, formatTime, formatTotal, rankEvent, rankTotal, SEX_LABEL, type Sex } from '@auga/shared';
import type { Db } from './db/index.ts';
import { listEvents, resultRows } from './db/repo.ts';

const SEXES: Sex[] = ['F', 'M'];

/** Resultados en XLSX: unha folla por proba (por sexo) e unha de TOTAL (por sexo e categoría). */
export async function resultsWorkbook(db: Db): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const rows = resultRows(db);
  const events = listEvents(db);
  for (const ev of events) {
    const ws = wb.addWorksheet(ev.name);
    ws.columns = [{ width: 8 }, { width: 40 }, { width: 12 }, { width: 22 }, { width: 12 }];
    for (const sex of SEXES) {
      ws.addRow([`${ev.name} - ${SEX_LABEL[sex]}`]).font = { bold: true };
      ws.addRow(['Posto', 'Nome', 'Sexo', 'Categoría', 'Marca']).font = { bold: true };
      for (const r of rankEvent(rows, ev.id, { sex }))
        ws.addRow([
          r.position ?? '',
          r.name,
          SEX_LABEL[r.sex],
          r.category,
          r.status === 'OK' ? formatTime(r.timeCs) : r.status,
        ]);
      ws.addRow([]);
    }
  }
  const ws = wb.addWorksheet('TOTAL');
  ws.columns = [{ width: 8 }, { width: 40 }, { width: 22 }, { width: 12 }];
  for (const sex of SEXES)
    for (const category of CATEGORIES) {
      ws.addRow([`TOTAL - ${SEX_LABEL[sex]} - ${category}`]).font = { bold: true };
      ws.addRow(['Posto', 'Nome', 'Categoría', 'TOTAL']).font = { bold: true };
      for (const r of rankTotal(
        rows,
        events.map((e) => e.id),
        { sex, category },
      ))
        ws.addRow([r.position ?? '', r.name, r.category, formatTotal(r.timeCs!)]);
      ws.addRow([]);
    }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
