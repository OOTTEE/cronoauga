import { useCallback, useState } from 'react';
import { formatTotal, parseStrictCronoTime, type Sex } from '@auga/shared';
import { api, useApi, useLive } from '../api.ts';
import {
  confirmedText,
  photoUrl,
  STATUS_TEXT,
  useLaneActions,
  type EnvioTipo,
  type InSituDraft,
  type PanelData,
  type PanelLane,
} from '../live.ts';
import { CronoToggle } from '../components/CronoToggle.tsx';
import { ReviewWizard } from '../components/ReviewWizard.tsx';
import { PhotoDialog } from '../components/PhotoDialog.tsx';
import { LaneRope } from '../components/LaneRope.tsx';
import { Icon } from '../components/Icon.tsx';
import { confirmDialog } from '../components/ConfirmDialog.tsx';

export default function ValidacionPage() {
  const panel = useApi<PanelData>('/api/secretary/live/panel');
  const reload = useCallback(() => panel.reload(), [panel.reload]);
  useLive(reload);

  const data = panel.data;
  const heatId = data?.heat?.id ?? null;
  const actions = useLaneActions(heatId, reload);
  const { error, msg, run, setError } = actions;

  const [reviewing, setReviewing] = useState(false);
  const [photoModal, setPhotoModal] = useState<string | null>(null);
  const [editingLane, setEditingLane] = useState<number | null>(null);
  const [editTipo, setEditTipo] = useState<EnvioTipo>('tiempo');
  const [editTime, setEditTime] = useState('');
  const [editMotivo, setEditMotivo] = useState('');
  const [insituDraft, setInsituDraft] = useState<Record<number, InSituDraft>>({});

  if (!data) return <p className="hint">Cargando panel de validación…</p>;

  const startEdit = (lane: PanelLane) => {
    setEditingLane(lane.estaxe);
    setEditTipo(lane.envio?.tipo ?? 'tiempo');
    setEditTime(lane.envio?.tiempoConfirmadoCs != null ? formatTotal(lane.envio.tiempoConfirmadoCs) : '');
    setEditMotivo(lane.envio?.motivoDq ?? '');
  };

  const submitCorrection = async (estaxe: number) => {
    if (editTipo === 'tiempo' && parseStrictCronoTime(editTime) == null) {
      setError('Formato de tempo non válido. Usa obrigatoriamente 00:00.00.');
      return;
    }
    if (await actions.correct(estaxe, { tipo: editTipo, tiempo: editTime, motivoDq: editMotivo }))
      setEditingLane(null);
  };

  const getInSituForm = (lane: PanelLane): InSituDraft =>
    insituDraft[lane.estaxe] ?? {
      name: lane.swimmer?.name ?? '',
      sex: lane.swimmer?.sex ?? ('F' as Sex),
      birthYear: lane.swimmer?.birthDate?.slice(0, 4) ?? '',
    };

  const setDraft = (estaxe: number, d: InSituDraft) => setInsituDraft((all) => ({ ...all, [estaxe]: d }));

  return (
    <section className="validacion">
      <header className="page-head">
        <div>
          <h1>Toma de tempos</h1>
          <p className="page-sub">Panel de validación en directo</p>
        </div>
        <CronoToggle />
      </header>

      <div className="toolbar card">
        <label className="field grow">
          <span>Serie en curso</span>
          <select
            aria-label="Serie en curso"
            value={heatId ?? ''}
            onChange={(e) => {
              const val = e.target.value ? Number(e.target.value) : null;
              run(
                () => api('/api/secretary/live/heat', { method: 'PUT', json: { heatId: val } }),
                'Serie en curso actualizada',
              );
            }}
          >
            <option value="">— Sen serie activa —</option>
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

        <div className="toolbar-actions">
          {!heatId && data.heats.some((h) => h.lanes.length > 0) && (
            <button
              className="primary"
              onClick={() =>
                run(
                  () => api('/api/secretary/live/advance', { method: 'POST' }),
                  'Iniciada primeira serie con nadadores',
                )
              }
            >
              <Icon name="play" /> Iniciar primeira serie
            </button>
          )}

          {heatId && (
            <>
              <button className="accent" onClick={() => setReviewing(true)}>
                <Icon name="photo" /> Revisar serie
              </button>
              <button className="primary" disabled={!data.canApprove} onClick={actions.approve}>
                <Icon name="check" /> Aprobar serie
              </button>
              <button
                className="danger ghost"
                onClick={async () => {
                  if (
                    await confirmDialog(
                      'Forzar avance? As estaxes sen validar quedarán sen tempo nesta serie e pasarase á seguinte.',
                      { confirmLabel: 'Forzar avance', danger: true },
                    )
                  )
                    actions.forceAdvance();
                }}
              >
                <Icon name="skip" /> Forzar avance
              </button>
            </>
          )}

          <button
            className="danger ghost"
            onClick={async () => {
              if (
                await confirmDialog(
                  'Reiniciar toda a toma de tempos? Borraranse todos os envíos, tempos, resultados, nadadores in situ e fotos, e volverase ao principio.',
                  { confirmLabel: 'Reiniciar todo', danger: true, typeToConfirm: 'REINICIAR' },
                )
              )
                run(
                  () => api('/api/secretary/live/reset', { method: 'POST' }),
                  'Toma de tempos reiniciada ao principio',
                );
            }}
          >
            <Icon name="reset" /> Reinicio
          </button>
        </div>
      </div>

      {error && !reviewing && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {msg && (
        <p className="notice info toast" role="status">
          {msg}
        </p>
      )}

      {!data.heat ? (
        <div className="empty-state card">
          <p>
            Selecciona unha serie ou preme «Iniciar primeira serie» para activar a toma de tempos en directo.
          </p>
        </div>
      ) : (
        <>
          <div className="heat-head">
            <h2 data-testid="panel-heat-title">
              {data.event?.name} · {data.heat.title}
            </h2>
          </div>
          <LaneRope lanes={data.lanes} />
          <div className="lane-grid">
            {data.lanes.map((lane) => {
              const envio = lane.envio;
              const isEditing = editingLane === lane.estaxe;
              const draft =
                lane.swimmer?.insitu && !lane.swimmer.insituConfirmed ? getInSituForm(lane) : null;
              const result = confirmedText(envio);
              return (
                <article
                  key={lane.estaxe}
                  className={`lane-card ls-${lane.status}`}
                  data-testid={`panel-lane-${lane.estaxe}`}
                >
                  <header className="lane-card-head">
                    <span className="lane-num">{lane.estaxe}</span>
                    <div className="lane-who">
                      {lane.swimmer ? (
                        <>
                          <strong>{lane.swimmer.name}</strong>
                          <small>{lane.swimmer.category}</small>
                        </>
                      ) : (
                        <span className="hint">Baleiro</span>
                      )}
                    </div>
                    <span
                      className={`device-dot ${lane.deviceConnected ? 'online' : 'offline'}`}
                      title={lane.lastSeenAt ?? 'Sen contacto'}
                      aria-label={lane.deviceConnected ? 'Móbil conectado' : 'Móbil desconectado'}
                    />
                    <span className={`panel-status ps-${lane.status}`}>{STATUS_TEXT[lane.status]}</span>
                  </header>

                  {draft && (
                    <div className="insitu-review">
                      <span className="badge">In situ sen confirmar</span>
                      <div className="insitu-inline">
                        <input
                          aria-label={`Nome in situ estaxe ${lane.estaxe}`}
                          value={draft.name}
                          onChange={(e) => setDraft(lane.estaxe, { ...draft, name: e.target.value })}
                        />
                        <select
                          aria-label={`Sexo in situ estaxe ${lane.estaxe}`}
                          value={draft.sex}
                          onChange={(e) => setDraft(lane.estaxe, { ...draft, sex: e.target.value as Sex })}
                        >
                          <option value="F">F</option>
                          <option value="M">M</option>
                        </select>
                        <input
                          aria-label={`Ano in situ estaxe ${lane.estaxe}`}
                          type="number"
                          className="year"
                          value={draft.birthYear}
                          onChange={(e) => setDraft(lane.estaxe, { ...draft, birthYear: e.target.value })}
                        />
                        <button
                          type="button"
                          className="small primary"
                          onClick={() => actions.confirmInsitu(lane.estaxe, draft)}
                        >
                          Confirmar in situ
                        </button>
                      </div>
                    </div>
                  )}

                  {lane.swimmer && (
                    <div className="lane-card-body">
                      {envio?.fotoPath ? (
                        <button
                          type="button"
                          className="photo-thumb-btn"
                          onClick={() => setPhotoModal(photoUrl(envio.fotoPath!))}
                        >
                          <img
                            src={photoUrl(envio.fotoPath)}
                            alt={`Foto estaxe ${lane.estaxe}`}
                            className="photo-thumb"
                          />
                        </button>
                      ) : (
                        <div className="photo-thumb placeholder" aria-hidden="true" />
                      )}
                      <dl className="lane-times">
                        <div>
                          <dt>Lectura IA</dt>
                          <dd>
                            {envio?.tiempoLeidoCs != null ? formatTotal(envio.tiempoLeidoCs) : '—'}
                            {envio?.confianza != null && (
                              <small className="hint"> ({Math.round(envio.confianza * 100)}%)</small>
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Confirmado</dt>
                          <dd className="lane-result">{result ?? '—'}</dd>
                        </div>
                      </dl>
                    </div>
                  )}

                  {lane.swimmer && !isEditing && (
                    <div className="panel-actions">
                      {lane.status === 'pendiente' && (
                        <button
                          type="button"
                          className="small primary"
                          onClick={() => actions.accept(lane.estaxe)}
                        >
                          Aceptar
                        </button>
                      )}
                      <button type="button" className="small" onClick={() => startEdit(lane)}>
                        Correxir
                      </button>
                      {lane.status === 'pendiente' && (
                        <button
                          type="button"
                          className="small danger"
                          onClick={() => actions.reject(lane.estaxe)}
                        >
                          Rexeitar
                        </button>
                      )}
                      {lane.status === 'validado' && (
                        <button type="button" className="small" onClick={() => actions.unlock(lane.estaxe)}>
                          Desbloquear
                        </button>
                      )}
                    </div>
                  )}
                  {lane.swimmer && isEditing && (
                    <form
                      className="panel-edit-inline"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitCorrection(lane.estaxe);
                      }}
                    >
                      <select
                        aria-label="Tipo corrección"
                        value={editTipo}
                        onChange={(e) => setEditTipo(e.target.value as EnvioTipo)}
                      >
                        <option value="tiempo">Tempo</option>
                        <option value="NP">NP</option>
                        <option value="DQ">DQ</option>
                      </select>
                      {editTipo === 'tiempo' && (
                        <input
                          aria-label="Tempo corrixido"
                          placeholder="00:00.00"
                          inputMode="decimal"
                          value={editTime}
                          onChange={(e) => setEditTime(e.target.value)}
                        />
                      )}
                      {editTipo === 'DQ' && (
                        <input
                          aria-label="Motivo DQ"
                          placeholder="Motivo"
                          value={editMotivo}
                          onChange={(e) => setEditMotivo(e.target.value)}
                        />
                      )}
                      <button type="submit" className="small primary">
                        Gardar
                      </button>
                      <button type="button" className="small" onClick={() => setEditingLane(null)}>
                        Cancelar
                      </button>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {reviewing && <ReviewWizard data={data} actions={actions} onClose={() => setReviewing(false)} />}

      {photoModal && <PhotoDialog src={photoModal} onClose={() => setPhotoModal(null)} />}
    </section>
  );
}
