import { useEffect, useState } from 'react';
import {
  formatTime,
  groupKeys,
  SEX_LABEL,
  type Edition,
  type EventDef,
  type GroupKey,
  type HeatGrouping,
} from '@auga/shared';
import { api, useApi } from '../api.ts';
import { PrintButton } from '../components/PrintButton.tsx';
import type { Heat, Lane } from '../types.ts';

/** Nadador collido para mover (arrastrando ou tocando o nome e despois o destino). */
interface Picked {
  entryId: number;
  eventId: number;
  lane: Lane;
}
type Notice = { kind: 'error' | 'warn' | 'info'; text: string } | null;

/** Aviso se o nadador non encaixa no grupo da serie (non impide o movemento). */
function mismatch(h: Heat, l: Lane): string | null {
  if (h.sex !== 'X' && l.sex !== h.sex)
    return `${l.name} (${SEX_LABEL[l.sex]}) está nunha serie ${SEX_LABEL[h.sex].toLowerCase()}.`;
  if (h.category && l.category !== h.category)
    return `${l.name} (${l.category}) está nunha serie de ${h.category}.`;
  return null;
}

export default function SeriesPage() {
  const heats = useApi<Heat[]>('/api/heats');
  const { data: events } = useApi<EventDef[]>('/api/events');
  const { data: edition } = useApi<Edition>('/api/edition');
  const { data: strategies } = useApi<{ id: string; name: string }[]>('/api/heat-strategies');
  const grouping = useApi<HeatGrouping>('/api/settings/heatGrouping');
  const [strategy, setStrategy] = useState('legacy');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPicked(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Chama á API de series e mostra o erro (p. ex. 409) como aviso. */
  async function edit(url: string, init: Parameters<typeof api>[1]) {
    try {
      const list = await api<Heat[]>(url, init);
      heats.setData(list);
      return list;
    } catch (e) {
      setNotice({ kind: 'error', text: (e as Error).message });
      return null;
    }
  }

  const generate = async (eventId?: number) => {
    if (
      heats.data?.some((h) => !h.locked && (!eventId || h.eventId === eventId)) &&
      !confirm('Rexenerar as series non bloqueadas?')
    )
      return;
    if (await edit('/api/heats/generate', { method: 'POST', json: { strategy, eventId } }))
      setNotice({ kind: 'info', text: 'Series xeradas. As bloqueadas 🔒 non se tocaron.' });
  };
  const toggleLock = async (h: Heat) => {
    await api(`/api/heats/${h.id}`, { method: 'PATCH', json: { locked: !h.locked } });
    heats.reload();
  };
  const saveGrouping = async (next: HeatGrouping) => {
    grouping.setData(next); // ao momento; o servidor confirma despois
    try {
      grouping.setData(await api('/api/settings/heatGrouping', { method: 'PUT', json: next }));
      setNotice({ kind: 'info', text: 'Agrupación gardada: aplícase ao xerar ou rexenerar as series.' });
    } catch (e) {
      grouping.reload();
      setNotice({ kind: 'error', text: (e as Error).message });
    }
  };

  /** Solta o nadador collido nunha serie (e rúa, se se indica). */
  async function dropOn(h: Heat, lane?: number) {
    const p = picked;
    setPicked(null);
    if (!p || (lane != null && h.lanes.some((l) => l.lane === lane && l.entryId === p.entryId))) return;
    if (p.eventId !== h.eventId)
      return setNotice({ kind: 'error', text: 'Só se pode mover a unha serie da mesma proba.' });
    const list = await edit('/api/heats/move', {
      method: 'POST',
      json: { entryId: p.entryId, heatId: h.id, lane: lane ?? null },
    });
    const target = list?.find((x) => x.id === h.id);
    const moved = target?.lanes.find((l) => l.entryId === p.entryId);
    if (target && moved)
      setNotice(
        mismatch(target, moved)
          ? { kind: 'warn', text: `${mismatch(target, moved)} As series editadas quedaron bloqueadas 🔒.` }
          : {
              kind: 'info',
              text: `${moved.name} → ${target.title}, rúa ${moved.lane}. Series bloqueadas 🔒.`,
            },
      );
  }

  const lanes = Array.from({ length: edition?.lanes ?? 8 }, (_, i) => i + 1);
  const g = grouping.data;
  // Rúas que usa cada estratexia se non se escolle outro número (legacy: metade da piscina).
  const defaultLanes = strategy === 'legacy' ? Math.floor(lanes.length / 2) : lanes.length;

  return (
    <section className={picked ? 'series picking' : 'series'}>
      <h1 className="print-title">SERIES</h1>
      <div className="series-bar no-print">
        <div className="toolbar">
          <select aria-label="Estratexia" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
            {strategies?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {g && (
            <label className="inline">
              Rúas por serie
              <select
                aria-label="Rúas por serie"
                value={g.lanesPerHeat ?? ''}
                onChange={(e) =>
                  saveGrouping({ ...g, lanesPerHeat: e.target.value ? Number(e.target.value) : null })
                }
              >
                <option value="">Por defecto ({defaultLanes})</option>
                {lanes.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="primary" onClick={() => generate()}>
            Xerar series
          </button>
          <PrintButton label="Imprimir táboa de saídas" />
        </div>
        {g && (
          <fieldset className="grouping">
            <legend>Agrupación das series</legend>
            <label className="inline">
              <input
                type="checkbox"
                checked={g.byCategory}
                onChange={(e) => saveGrouping({ ...g, byCategory: e.target.checked })}
              />
              Separar por categoría
            </label>
            {groupKeys(g.byCategory).map((k: GroupKey) => (
              <label key={k} className="inline">
                {k}
                <select
                  aria-label={`Series ${k}`}
                  value={g.mixed[k] ? 'mixed' : 'sex'}
                  onChange={(e) =>
                    saveGrouping({ ...g, mixed: { ...g.mixed, [k]: e.target.value === 'mixed' } })
                  }
                >
                  <option value="sex">Por sexo</option>
                  <option value="mixed">Mixta</option>
                </select>
              </label>
            ))}
          </fieldset>
        )}
        <p className="hint">
          Arrastra un nome (ou tócao e despois toca o destino) a unha rúa ou á cabeceira dunha serie da mesma
          proba. Nunha rúa ocupada intercámbianse. As series editadas bloquéanse 🔒 para que rexenerar non as
          desfaga.
          {picked && (
            <>
              {' '}
              <strong>Movendo {picked.lane.name}</strong>{' '}
              <button className="small" onClick={() => setPicked(null)}>
                Cancelar
              </button>
            </>
          )}
        </p>
        {notice && (
          <p className={`notice ${notice.kind}`} role="status">
            {notice.text}{' '}
            <button className="small" aria-label="Pechar aviso" onClick={() => setNotice(null)}>
              ×
            </button>
          </p>
        )}
      </div>
      {heats.data?.length === 0 && (
        <p>Aínda non hai series. Importa as inscricións e preme «Xerar series».</p>
      )}
      {events?.map((ev) => {
        const evHeats = heats.data?.filter((h) => h.eventId === ev.id) ?? [];
        if (!evHeats.length) return null;
        const allowed = !picked || picked.eventId === ev.id;
        return (
          <div key={ev.id} className="event-block">
            <h2 className="no-print">
              {ev.name}{' '}
              <button className="small" onClick={() => generate(ev.id)}>
                Rexenerar
              </button>{' '}
              <button
                className="small"
                onClick={() => edit('/api/heats', { method: 'POST', json: { eventId: ev.id } })}
              >
                + Serie baleira
              </button>
            </h2>
            <div className="heat-grid">
              {evHeats.map((h) => (
                <table
                  key={h.id}
                  className={`heat ${picked ? (allowed ? 'target' : 'blocked') : ''}`}
                  aria-label={h.title}
                  onDragOver={(e) => allowed && e.preventDefault()}
                  onDrop={() => dropOn(h)}
                >
                  <thead>
                    <tr>
                      <th colSpan={4} className="heat-title" onClick={() => picked && dropOn(h)}>
                        {h.title}
                        <span className="heat-actions no-print">
                          {!h.lanes.length && (
                            <button
                              className="small danger"
                              aria-label={`Borrar ${h.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                edit(`/api/heats/${h.id}`, { method: 'DELETE' });
                              }}
                            >
                              Borrar
                            </button>
                          )}
                          <button
                            className="small lock"
                            aria-label={h.locked ? `Desbloquear ${h.title}` : `Bloquear ${h.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLock(h);
                            }}
                          >
                            {h.locked ? '🔒' : '🔓'}
                          </button>
                        </span>
                      </th>
                    </tr>
                    <tr>
                      <th>Rúa</th>
                      <th>Nome do/a nadador/a</th>
                      <th>Ano</th>
                      <th>Marca</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lanes.map((n) => {
                      const l = h.lanes.find((x) => x.lane === n);
                      const warn = l && mismatch(h, l);
                      return (
                        <tr
                          key={n}
                          data-lane={n}
                          className={picked && allowed ? 'droppable' : ''}
                          onDragOver={(e) => allowed && e.preventDefault()}
                          onDrop={(e) => {
                            e.stopPropagation();
                            dropOn(h, n);
                          }}
                          onClick={() => picked && dropOn(h, n)}
                        >
                          <td className="center">{n}</td>
                          <td
                            draggable={!!l}
                            onDragStart={() =>
                              l && setPicked({ entryId: l.entryId, eventId: h.eventId, lane: l })
                            }
                            onDragEnd={() => setPicked(null)}
                            onClick={(e) => {
                              if (!l || picked) return;
                              e.stopPropagation();
                              setPicked({ entryId: l.entryId, eventId: h.eventId, lane: l });
                            }}
                            className={[
                              l ? 'draggable' : '',
                              picked?.entryId === l?.entryId && l ? 'picked' : '',
                            ].join(' ')}
                            title={warn || undefined}
                          >
                            {l?.name}
                            {l && (
                              <span className={`cat no-print ${warn ? 'mismatch' : ''}`}>
                                {l.category} · {l.sex}
                              </span>
                            )}
                          </td>
                          <td className="center">{l?.birthDate?.slice(0, 4)}</td>
                          <td className="center">{formatTime(l?.seedCs)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
