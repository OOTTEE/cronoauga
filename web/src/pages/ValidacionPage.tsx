import { useCallback, useState } from 'react';
import {
  formatTotal,
  parseStrictCronoTime,
  type Category,
  type EventDef,
  type Sex,
} from '@auga/shared';
import { api, useApi, useLive } from '../api.ts';
import type { Heat } from '../types.ts';

interface EnvioView {
  id: number;
  heatId: number;
  estaxe: number;
  tipo: 'tiempo' | 'NP' | 'DQ';
  tiempoLeidoCs: number | null;
  confianza: number | null;
  tiempoConfirmadoCs: number | null;
  motivoDq: string;
  fotoPath: string | null;
  estado: 'pendiente' | 'validado' | 'rechazado';
}

interface PanelLane {
  estaxe: number;
  deviceConnected: boolean;
  lastSeenAt: string | null;
  status: 'vacio' | 'esperando' | 'pendiente' | 'validado';
  swimmer: {
    entryId: number;
    swimmerId: number;
    name: string;
    sex: Sex;
    category: Category;
    birthDate: string | null;
    insitu: boolean;
    insituConfirmed: boolean;
  } | null;
  envio: EnvioView | null;
}

interface PanelData {
  state: { eventId: number | null; heatId: number | null; updatedAt: string | null };
  events: EventDef[];
  heats: Heat[];
  event: EventDef | null;
  heat: Heat | null;
  lanes: PanelLane[];
  canApprove: boolean;
}

const STATUS_TEXT: Record<PanelLane['status'], string> = {
  vacio: 'Vacío',
  esperando: 'Esperando',
  pendiente: 'Pendiente',
  validado: 'Validado',
};

export default function ValidacionPage() {
  const panel = useApi<PanelData>('/api/secretary/live/panel');
  const reload = useCallback(() => panel.reload(), [panel.reload]);
  useLive(reload);

  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [photoModal, setPhotoModal] = useState<string | null>(null);
  const [editingLane, setEditingLane] = useState<number | null>(null);
  const [editTipo, setEditTipo] = useState<'tiempo' | 'NP' | 'DQ'>('tiempo');
  const [editTime, setEditTime] = useState('');
  const [editMotivo, setEditMotivo] = useState('');
  const [insituDraft, setInsituDraft] = useState<
    Record<number, { name: string; sex: Sex; birthYear: string }>
  >({});

  const flash = (text: string) => {
    setError('');
    setMsg(text);
    setTimeout(() => setMsg(''), 3000);
  };

  async function runAction(fn: () => Promise<unknown>, okMsg: string) {
    setError('');
    try {
      await fn();
      flash(okMsg);
      panel.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const data = panel.data;
  if (!data) return <p>Cargando panel de validación…</p>;

  const heatId = data.heat?.id ?? null;

  const startEdit = (lane: PanelLane) => {
    setEditingLane(lane.estaxe);
    setEditTipo(lane.envio?.tipo ?? 'tiempo');
    setEditTime(
      lane.envio?.tiempoConfirmadoCs != null ? formatTotal(lane.envio.tiempoConfirmadoCs) : '',
    );
    setEditMotivo(lane.envio?.motivoDq ?? '');
  };

  const submitCorrection = async (estaxe: number) => {
    if (!heatId) return;
    if (editTipo === 'tiempo' && parseStrictCronoTime(editTime) == null) {
      setError('Formato de tempo non válido. Usa obrigatoriamente 00:00.00.');
      return;
    }
    await runAction(
      () =>
        api(`/api/secretary/live/heats/${heatId}/lanes/${estaxe}/correct`, {
          method: 'POST',
          json: {
            tipo: editTipo,
            tiempo: editTipo === 'tiempo' ? editTime.trim() : undefined,
            motivoDq: editTipo === 'DQ' ? editMotivo : '',
          },
        }),
      `Estaxe ${estaxe} corrixida e validada`,
    );
    setEditingLane(null);
  };

  const getInSituForm = (lane: PanelLane) => {
    const existing = insituDraft[lane.estaxe];
    if (existing) return existing;
    return {
      name: lane.swimmer?.name ?? '',
      sex: lane.swimmer?.sex ?? ('F' as Sex),
      birthYear: lane.swimmer?.birthDate?.slice(0, 4) ?? '',
    };
  };

  return (
    <section className="validacion">
      <h1>Panel de validación · Toma de tempos</h1>

      <div className="toolbar">
        <label>
          Serie en curso:{' '}
          <select
            aria-label="Serie en curso"
            value={heatId ?? ''}
            onChange={(e) => {
              const val = e.target.value ? Number(e.target.value) : null;
              runAction(
                () => api('/api/secretary/live/heat', { method: 'PUT', json: { heatId: val } }),
                'Serie en curso actualizada',
              );
            }}
          >
            <option value="">-- Sen serie activa --</option>
            {data.events.map((ev) => (
              <optgroup key={ev.id} label={ev.name}>
                {data.heats
                  .filter((h) => h.eventId === ev.id)
                  .map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.title} ({h.lanes.length} nadadores)
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>

        {!heatId && data.heats.some((h) => h.lanes.length > 0) && (
          <button
            className="primary"
            onClick={() =>
              runAction(
                () => api('/api/secretary/live/advance', { method: 'POST' }),
                'Iniciada primeira serie con nadadores',
              )
            }
          >
            ▶ Iniciar primeira serie
          </button>
        )}

        {heatId && (
          <>
            <button
              className="primary"
              disabled={!data.canApprove}
              onClick={() =>
                runAction(
                  () => api(`/api/secretary/live/heats/${heatId}/approve`, { method: 'POST' }),
                  'Serie aprobada e avanzada á seguinte',
                )
              }
            >
              ✔ Aprobar serie
            </button>
            <button
              className="danger"
              onClick={() => {
                if (
                  !confirm(
                    'Forzar avance? As estaxes sen validar quedarán sen tempo nesta serie e pasarase á seguinte.',
                  )
                )
                  return;
                runAction(
                  () => api(`/api/secretary/live/heats/${heatId}/force-advance`, { method: 'POST' }),
                  'Avance forzado á seguinte serie',
                );
              }}
            >
              ⏭ Forzar avance
            </button>
          </>
        )}

        <button
          className="danger"
          onClick={() => {
            if (
              !confirm(
                'Reiniciar toda a toma de tempos? Borraranse todos os envíos, tempos, resultados, nadadores in situ e fotos, e volverase ao principio. Continuar?',
              )
            )
              return;
            runAction(
              () => api('/api/secretary/live/reset', { method: 'POST' }),
              'Toma de tempos reiniciada ao principio ✔',
            );
          }}
        >
          🔄 Reinicio
        </button>
      </div>

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {msg && <p className="notice info">{msg}</p>}

      {!data.heat ? (
        <p className="hint">
          Selecciona unha serie ou preme «Iniciar primeira serie» para activar a toma de tempos en directo.
        </p>
      ) : (
        <>
          <h2 data-testid="panel-heat-title">
            {data.event?.name} · {data.heat.title}
          </h2>
          <table className="validacion-table">
            <thead>
              <tr>
                <th>Estaxe</th>
                <th>Móbil</th>
                <th>Nadador/a</th>
                <th>Categoría</th>
                <th>Estado</th>
                <th>Foto</th>
                <th>Lectura IA</th>
                <th>Confirmado</th>
                <th>Accións</th>
              </tr>
            </thead>
            <tbody>
              {data.lanes.map((lane) => {
                const envio = lane.envio;
                const isEditing = editingLane === lane.estaxe;
                const draft = lane.swimmer?.insitu && !lane.swimmer.insituConfirmed ? getInSituForm(lane) : null;
                return (
                  <tr key={lane.estaxe} data-testid={`panel-lane-${lane.estaxe}`}>
                    <td className="center">
                      <strong>{lane.estaxe}</strong>
                    </td>
                    <td className="center" title={lane.lastSeenAt ?? 'Sen contacto'}>
                      <span
                        className={`device-dot ${lane.deviceConnected ? 'online' : 'offline'}`}
                        aria-label={lane.deviceConnected ? 'Conectado' : 'Desconectado'}
                      />
                    </td>
                    <td>
                      {lane.swimmer ? (
                        <div>
                          <strong>{lane.swimmer.name}</strong>
                          {lane.swimmer.insitu && !lane.swimmer.insituConfirmed && draft && (
                            <div className="insitu-review">
                              <span className="badge">In situ sen confirmar</span>
                              <div className="insitu-inline">
                                <input
                                  aria-label={`Nome in situ estaxe ${lane.estaxe}`}
                                  value={draft.name}
                                  onChange={(e) =>
                                    setInsituDraft((d) => ({
                                      ...d,
                                      [lane.estaxe]: { ...draft, name: e.target.value },
                                    }))
                                  }
                                />
                                <select
                                  aria-label={`Sexo in situ estaxe ${lane.estaxe}`}
                                  value={draft.sex}
                                  onChange={(e) =>
                                    setInsituDraft((d) => ({
                                      ...d,
                                      [lane.estaxe]: { ...draft, sex: e.target.value as Sex },
                                    }))
                                  }
                                >
                                  <option value="F">F</option>
                                  <option value="M">M</option>
                                </select>
                                <input
                                  aria-label={`Ano in situ estaxe ${lane.estaxe}`}
                                  type="number"
                                  style={{ width: '5rem' }}
                                  value={draft.birthYear}
                                  onChange={(e) =>
                                    setInsituDraft((d) => ({
                                      ...d,
                                      [lane.estaxe]: { ...draft, birthYear: e.target.value },
                                    }))
                                  }
                                />
                                <button
                                  type="button"
                                  className="small primary"
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        api(
                                          `/api/secretary/live/heats/${heatId}/lanes/${lane.estaxe}/confirm-insitu`,
                                          {
                                            method: 'POST',
                                            json: {
                                              name: draft.name,
                                              sex: draft.sex,
                                              birthYear: Number(draft.birthYear),
                                            },
                                          },
                                        ),
                                      `Nadador in situ da estaxe ${lane.estaxe} confirmado`,
                                    )
                                  }
                                >
                                  Confirmar in situ
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="hint">Vacío</span>
                      )}
                    </td>
                    <td>{lane.swimmer?.category ?? '—'}</td>
                    <td>
                      <span className={`panel-status ps-${lane.status}`}>
                        {STATUS_TEXT[lane.status]}
                      </span>
                    </td>
                    <td className="center">
                      {envio?.fotoPath ? (
                        <button
                          type="button"
                          className="photo-thumb-btn"
                          onClick={() =>
                            setPhotoModal(`/api/secretary/crono/photos/${envio.fotoPath}`)
                          }
                        >
                          <img
                            src={`/api/secretary/crono/photos/${envio.fotoPath}`}
                            alt={`Foto estaxe ${lane.estaxe}`}
                            className="photo-thumb"
                          />
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="center">
                      {envio?.tiempoLeidoCs != null ? (
                        <span>
                          {formatTotal(envio.tiempoLeidoCs)}
                          {envio.confianza != null && (
                            <small className="hint"> ({Math.round(envio.confianza * 100)}%)</small>
                          )}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="center">
                      {envio && envio.estado !== 'rechazado' ? (
                        <strong>
                          {envio.tipo === 'tiempo' && envio.tiempoConfirmadoCs != null
                            ? formatTotal(envio.tiempoConfirmadoCs)
                            : envio.tipo}
                          {envio.tipo === 'DQ' && envio.motivoDq ? ` (${envio.motivoDq})` : ''}
                        </strong>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="nowrap">
                      {lane.swimmer && !isEditing && (
                        <div className="panel-actions">
                          {lane.status === 'pendiente' && (
                            <button
                              type="button"
                              className="small primary"
                              onClick={() =>
                                runAction(
                                  () =>
                                    api(
                                      `/api/secretary/live/heats/${heatId}/lanes/${lane.estaxe}/accept`,
                                      { method: 'POST' },
                                    ),
                                  `Estaxe ${lane.estaxe} aceptada`,
                                )
                              }
                            >
                              Aceptar
                            </button>
                          )}
                          <button
                            type="button"
                            className="small"
                            onClick={() => startEdit(lane)}
                          >
                            Correxir
                          </button>
                          {lane.status === 'pendiente' && (
                            <button
                              type="button"
                              className="small danger"
                              onClick={() =>
                                runAction(
                                  () =>
                                    api(
                                      `/api/secretary/live/heats/${heatId}/lanes/${lane.estaxe}/reject`,
                                      { method: 'POST' },
                                    ),
                                  `Estaxe ${lane.estaxe} rexeitada (volve a esperando)`,
                                )
                              }
                            >
                              Rexeitar
                            </button>
                          )}
                          {lane.status === 'validado' && (
                            <button
                              type="button"
                              className="small"
                              onClick={() =>
                                runAction(
                                  () =>
                                    api(
                                      `/api/secretary/live/heats/${heatId}/lanes/${lane.estaxe}/unlock`,
                                      { method: 'POST' },
                                    ),
                                  `Estaxe ${lane.estaxe} desbloqueada`,
                                )
                              }
                            >
                              Desbloquear
                            </button>
                          )}
                        </div>
                      )}
                      {lane.swimmer && isEditing && (
                        <div className="panel-edit-inline">
                          <select
                            aria-label="Tipo corrección"
                            value={editTipo}
                            onChange={(e) => setEditTipo(e.target.value as 'tiempo' | 'NP' | 'DQ')}
                          >
                            <option value="tiempo">Tempo</option>
                            <option value="NP">NP</option>
                            <option value="DQ">DQ</option>
                          </select>
                          {editTipo === 'tiempo' && (
                            <input
                              aria-label="Tempo corrixido"
                              placeholder="00:00.00"
                              style={{ width: '6rem' }}
                              value={editTime}
                              onChange={(e) => setEditTime(e.target.value)}
                            />
                          )}
                          {editTipo === 'DQ' && (
                            <input
                              aria-label="Motivo DQ"
                              placeholder="Motivo"
                              style={{ width: '7rem' }}
                              value={editMotivo}
                              onChange={(e) => setEditMotivo(e.target.value)}
                            />
                          )}
                          <button
                            type="button"
                            className="small primary"
                            onClick={() => submitCorrection(lane.estaxe)}
                          >
                            Gardar
                          </button>
                          <button
                            type="button"
                            className="small"
                            onClick={() => setEditingLane(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      {photoModal && (
        <div className="photo-modal" onClick={() => setPhotoModal(null)} role="dialog">
          <div className="photo-modal-content" onClick={(e) => e.stopPropagation()}>
            <img src={photoModal} alt="Foto evidencia cronómetro" />
            <button type="button" onClick={() => setPhotoModal(null)}>
              Pechar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
