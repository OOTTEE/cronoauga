import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatTime } from '@auga/shared';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';

interface Preview {
  rows: {
    name: string;
    birthDate: string | null;
    sex: string;
    email: string;
    collective: string;
    events: { eventName: string; seedCs: number | null }[];
  }[];
  issues: { row: number; level: 'warning' | 'error'; message: string }[];
}

export default function ImportPage() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<{ created: number; updated: number } | null>(null);
  const [error, setError] = useState('');

  async function upload(file: File) {
    setDone(null);
    setError('');
    const form = new FormData();
    form.append('file', file);
    try {
      setPreview(await api<Preview>('/api/import/preview', { method: 'POST', body: form }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function commit() {
    setDone(await api('/api/import/commit', { method: 'POST', json: { rows: preview!.rows } }));
    setPreview(null);
  }

  return (
    <section>
      <h1>Importar inscricións</h1>
      <p>
        Sube o export de <em>Formulario de inscricións (Respostas)</em> (.xlsx ou .csv). Reimportar actualiza
        os datos sen duplicar.
      </p>
      <input
        type="file"
        accept=".xlsx,.csv"
        aria-label="Ficheiro de inscricións"
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
      {error && <p className="error">{error}</p>}
      {done && (
        <p className="ok">
          Importación feita: {done.created} novos, {done.updated} actualizados.{' '}
          <Link to="/inscritos">Ver inscritos →</Link>
        </p>
      )}
      {preview && (
        <>
          <h2>Vista previa: {preview.rows.length} nadadores/as</h2>
          {preview.issues.length > 0 && (
            <ul className="issues">
              {preview.issues.map((i, k) => (
                <li key={k} className={i.level}>
                  <Icon
                    name={i.level === 'error' ? 'error' : 'warning'}
                    label={i.level === 'error' ? 'Erro' : 'Aviso'}
                  />{' '}
                  Fila {i.row}: {i.message}
                </li>
              ))}
            </ul>
          )}
          <button className="primary" disabled={!preview.rows.length} onClick={commit}>
            Confirmar importación
          </button>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Nacemento</th>
                  <th>Sexo</th>
                  <th>Colectivo</th>
                  <th>Probas (marca)</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.birthDate}</td>
                    <td>{r.sex}</td>
                    <td>{r.collective}</td>
                    <td>
                      {r.events
                        .map((e) => `${e.eventName}${e.seedCs ? ` (${formatTime(e.seedCs)})` : ''}`)
                        .join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
