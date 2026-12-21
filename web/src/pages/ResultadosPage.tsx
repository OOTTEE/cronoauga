import { useState } from 'react';
import {
  CATEGORIES,
  formatTime,
  formatTotal,
  type Category,
  type EventDef,
  type ResultRow,
  type Sex,
} from '@auga/shared';
import { useApi } from '../api.ts';
import { allBoards, board, TOTAL, type Board } from '../boards.ts';
import { PrintButton } from '../components/PrintButton.tsx';
import { Icon } from '../components/Icon.tsx';

export function BoardTable({ b, className = '' }: { b: Board; className?: string }) {
  return (
    <div className="table-wrap">
      <table className={`results ${className}`}>
        <thead>
          <tr>
            <th colSpan={3}>{b.title}</th>
          </tr>
          <tr>
            <th>Orde</th>
            <th>Nome do/a nadador/a</th>
            <th>Marca</th>
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r) => (
            <tr key={r.swimmerId}>
              <td className="center">
                {r.position ?? (r.outOfCompetition && r.status === 'OK' ? 'FC' : '')}
              </td>
              <td>{r.name}</td>
              <td className="center">
                {r.status !== 'OK' ? r.status : b.total ? formatTotal(r.timeCs!) : formatTime(r.timeCs)}
                {r.photoFilename && (
                  <a
                    href={`/api/secretary/crono/photos/${r.photoFilename}`}
                    target="_blank"
                    rel="noreferrer"
                    className="no-print photo-evidence-link"
                    title="Ver foto de evidencia"
                  >
                    {' '}
                    <Icon name="photo" label="Foto" />
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ResultadosPage() {
  const { data } = useApi<{ events: EventDef[]; rows: ResultRow[] }>('/api/results');
  const [eventId, setEventId] = useState(0);
  const [sex, setSex] = useState<Sex>('F');
  const [category, setCategory] = useState<Category | ''>('');
  const [printAll, setPrintAll] = useState(false);
  if (!data) return null;
  const ev = eventId || data.events[0]?.id;
  const current = board(data.events, data.rows, ev, sex, category || undefined);

  return (
    <section>
      <h1 className="no-print">Resultados</h1>
      <div className="toolbar no-print">
        <select aria-label="Proba" value={ev} onChange={(e) => setEventId(Number(e.target.value))}>
          {data.events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
          <option value={TOTAL}>TOTAL (4 probas)</option>
        </select>
        <select aria-label="Sexo" value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
          <option value="F">Feminino</option>
          <option value="M">Masculino</option>
        </select>
        <select
          aria-label="Categoría"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
        >
          <option value="">Todas as categorías</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={printAll} onChange={(e) => setPrintAll(e.target.checked)} />{' '}
          Imprimir todas as clasificacións
        </label>
        <PrintButton />
        <a className="button" href="/api/export/results.xlsx">
          <Icon name="download" /> Exportar XLSX
        </a>
      </div>
      <p className="hint no-print">
        FC = fóra de concurso. O TOTAL só inclúe a quen ten as catro probas válidas.
      </p>
      {printAll ? (
        allBoards(data.events, data.rows, true).map((b) => (
          <BoardTable key={b.key} b={b} className="page-break" />
        ))
      ) : current.rows.length ? (
        <BoardTable b={current} />
      ) : (
        <p>Sen resultados para este filtro.</p>
      )}
    </section>
  );
}
