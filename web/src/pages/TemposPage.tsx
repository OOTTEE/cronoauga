import { useEffect, useState, type KeyboardEvent } from 'react';
import {
  finalTime,
  formatTime,
  parseTime,
  type EventDef,
  type FinalTimeRule,
  type ResultStatus,
} from '@auga/shared';
import { api, useApi } from '../api.ts';
import type { Heat, TimingLane } from '../types.ts';
import { Icon } from '../components/Icon.tsx';

interface Draft {
  readings: string[];
  manual: string;
  status: ResultStatus;
}

const toDraft = (l: TimingLane, timers: number): Draft => ({
  readings: Array.from({ length: timers }, (_, i) =>
    formatTime(l.readings.find((r) => r.timer === i + 1)?.timeCs),
  ),
  manual: l.result?.source === 'manual' ? formatTime(l.result.timeCs) : '',
  status: l.result?.status ?? 'OK',
});

export default function TemposPage() {
  const heats = useApi<Heat[]>('/api/heats');
  const { data: events } = useApi<EventDef[]>('/api/events');
  const { data: timing } = useApi<{ rule: FinalTimeRule; timers: number }>('/api/settings/timing');
  const results = useApi<{ rows: { entryId: number; status: string | null }[] }>('/api/results');
  const [heatId, setHeatId] = useState<number | null>(null);
  const detail = useApi<Omit<Heat, 'lanes'> & { lanes: TimingLane[] }>(
    heatId ? `/api/heats/${heatId}/timing` : null,
  );
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [saved, setSaved] = useState<Record<number, 'ok' | 'error'>>({});
  const timers = timing?.timers ?? 3;

  useEffect(() => {
    if (!heatId && heats.data?.length) setHeatId(heats.data[0].id);
  }, [heats.data, heatId]);
  useEffect(() => {
    if (detail.data)
      setDrafts(Object.fromEntries(detail.data.lanes.map((l) => [l.entryId, toDraft(l, timers)])));
    setSaved({});
  }, [detail.data, timers]);

  const done = new Set(results.data?.rows.filter((r) => r.status).map((r) => r.entryId));
  const heatComplete = (h: Heat) => h.lanes.length > 0 && h.lanes.every((l) => done.has(l.entryId));

  const update = (entryId: number, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [entryId]: { ...d[entryId], ...patch } }));

  async function save(entryId: number, d: Draft = drafts[entryId]) {
    const readings = d.readings.map((r) => parseTime(r));
    if (
      d.readings.some((r, i) => r.trim() && readings[i] == null) ||
      (d.manual.trim() && parseTime(d.manual) == null)
    ) {
      setSaved((s) => ({ ...s, [entryId]: 'error' }));
      return;
    }
    await api(`/api/entries/${entryId}/timing`, {
      method: 'PUT',
      json: { readings, status: d.status, manualCs: d.manual.trim() ? parseTime(d.manual) : null },
    });
    setSaved((s) => ({ ...s, [entryId]: 'ok' }));
    results.reload();
  }

  const setStatus = (entryId: number, status: ResultStatus) => {
    const d = { ...drafts[entryId], status: drafts[entryId].status === status ? 'OK' : status } as Draft;
    update(entryId, d);
    save(entryId, d);
  };

  // Enter = seguinte campo (gárdase ao saír do campo).
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const inputs = [...document.querySelectorAll<HTMLInputElement>('input.time')];
    inputs[inputs.indexOf(e.currentTarget) + 1]?.focus();
  };

  const preview = (d: Draft) => {
    if (d.status !== 'OK') return d.status;
    if (d.manual.trim()) return formatTime(parseTime(d.manual));
    return formatTime(
      finalTime(
        d.readings.map(parseTime).filter((x): x is number => x != null),
        timing?.rule ?? 'median',
      ),
    );
  };

  return (
    <section className="tempos">
      <h1>Introdución de tempos</h1>
      <div className="split">
        <aside>
          {events?.map((ev) => (
            <div key={ev.id}>
              <h3>{ev.name}</h3>
              {heats.data
                ?.filter((h) => h.eventId === ev.id)
                .map((h) => (
                  <button
                    key={h.id}
                    className={`heat-link ${h.id === heatId ? 'active' : ''}`}
                    onClick={() => setHeatId(h.id)}
                  >
                    <span
                      className={`heat-done${heatComplete(h) ? ' on' : ''}`}
                      aria-label={heatComplete(h) ? 'Completa' : 'Pendente'}
                    >
                      {heatComplete(h) && <Icon name="check" />}
                    </span>{' '}
                    {h.title.replace(` - ${ev.name}`, '').replace(` ${ev.name}`, '')}
                  </button>
                ))}
            </div>
          ))}
        </aside>
        {detail.data && (
          <div>
            <h2>{detail.data.title}</h2>
            <p className="hint">
              Formatos: 35.42 · 35,42 · 1:05.3 · 10542. Enter pasa ao seguinte campo; gárdase automaticamente.
              Regra do tempo final:{' '}
              <b>
                {timing?.rule === 'mean'
                  ? 'media'
                  : timing?.rule === 'first'
                    ? 'primeira lectura'
                    : 'mediana'}
              </b>
              .
            </p>
            <div className="table-wrap">
              <table className="timing">
                <thead>
                  <tr>
                    <th>Estaxe</th>
                    <th>Nome</th>
                    {Array.from({ length: timers }, (_, i) => (
                      <th key={i}>Crono {i + 1}</th>
                    ))}
                    <th>Manual</th>
                    <th>Final</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {detail.data.lanes.map((l) => {
                    const d = drafts[l.entryId];
                    if (!d) return null;
                    return (
                      <tr key={l.entryId} className={d.status !== 'OK' ? 'dimmed' : ''}>
                        <td className="center">{l.lane}</td>
                        <td>{l.name}</td>
                        {d.readings.map((r, i) => (
                          <td key={i}>
                            <input
                              className="time"
                              aria-label={`Estaxe ${l.lane} crono ${i + 1}`}
                              value={r}
                              onChange={(e) =>
                                update(l.entryId, {
                                  readings: d.readings.map((x, j) => (j === i ? e.target.value : x)),
                                })
                              }
                              onBlur={() => save(l.entryId)}
                              onKeyDown={onKey}
                            />
                          </td>
                        ))}
                        <td>
                          <input
                            className="time manual"
                            aria-label={`Estaxe ${l.lane} manual`}
                            value={d.manual}
                            onChange={(e) => update(l.entryId, { manual: e.target.value })}
                            onBlur={() => save(l.entryId)}
                            onKeyDown={onKey}
                          />
                        </td>
                        <td className="final" data-testid={`final-${l.lane}`}>
                          {preview(d)}
                        </td>
                        <td className="nowrap">
                          <button
                            className={`small ${d.status === 'DNS' ? 'active' : ''}`}
                            onClick={() => setStatus(l.entryId, 'DNS')}
                          >
                            DNS
                          </button>
                          <button
                            className={`small ${d.status === 'DSQ' ? 'active' : ''}`}
                            onClick={() => setStatus(l.entryId, 'DSQ')}
                          >
                            DSQ
                          </button>
                          {saved[l.entryId] === 'ok' && (
                            <span className="ok" aria-label="Gardado">
                              {' '}
                              <Icon name="check" />
                            </span>
                          )}
                          {saved[l.entryId] === 'error' && <span className="error"> formato?</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
