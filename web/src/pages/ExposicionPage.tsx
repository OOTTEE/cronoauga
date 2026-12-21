import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Edition, EventDef, ResultRow } from '@auga/shared';
import { useApi, useLive } from '../api.ts';
import { allBoards, type Board } from '../boards.ts';
import { BoardTable } from './ResultadosPage.tsx';

interface DisplayCfg {
  rotateSeconds: number;
  rowsPerPage: number;
  title: string;
}

/** Pantalla de proxector: rota entre clasificacións e actualízase en directo (SSE). */
export default function ExposicionPage() {
  const results = useApi<{ events: EventDef[]; rows: ResultRow[] }>('/api/results');
  const { data: cfg } = useApi<DisplayCfg>('/api/settings/display');
  const { data: edition } = useApi<Edition>('/api/edition');
  const reload = results.reload;
  useLive(useCallback(() => reload(), [reload]));
  const [i, setI] = useState(0);

  const pages = useMemo(() => {
    if (!results.data || !cfg) return [];
    const out: Board[] = [];
    for (const b of allBoards(results.data.events, results.data.rows, false))
      for (let p = 0; p < b.rows.length; p += cfg.rowsPerPage)
        out.push({ ...b, key: `${b.key}-${p}`, rows: b.rows.slice(p, p + cfg.rowsPerPage) });
    return out;
  }, [results.data, cfg]);

  useEffect(() => {
    const t = setInterval(() => setI((x) => x + 1), (cfg?.rotateSeconds ?? 10) * 1000);
    return () => clearInterval(t);
  }, [cfg]);

  const page = pages.length ? pages[i % pages.length] : null;
  return (
    <div className="display" onDoubleClick={() => document.documentElement.requestFullscreen?.()}>
      <header>
        <span>{cfg?.title || edition?.name}</span>
        <span className="display-count">
          {pages.length ? `${(i % pages.length) + 1}/${pages.length}` : ''}
        </span>
      </header>
      {pages.length > 1 && pages.length <= 40 && (
        <div className="display-rope" aria-hidden="true">
          {pages.map((p, k) => (
            <span key={p.key} className={k === i % pages.length ? 'on' : ''} />
          ))}
        </div>
      )}
      {page ? <BoardTable b={page} /> : <p className="waiting">Agardando resultados…</p>}
    </div>
  );
}
