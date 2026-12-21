import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { formatTotal, parseStrictCronoTime } from '@auga/shared';
import {
  confirmedText,
  photoUrl,
  STATUS_TEXT,
  type EnvioTipo,
  type InSituDraft,
  type LaneActions,
  type PanelData,
  type PanelLane,
} from '../live.ts';
import { Icon } from './Icon.tsx';

interface Props {
  data: PanelData;
  actions: LaneActions;
  onClose: () => void;
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');

/** Primeira estaxe sen validar, comezando despois de `from` (cíclico) e saltando `skip`. */
function nextOpen(lanes: PanelLane[], from: number, skip?: number): number | null {
  const n = lanes.length;
  const start = Math.max(
    0,
    lanes.findIndex((l) => l.estaxe === from),
  );
  for (let i = 1; i <= n; i++) {
    const l = lanes[(start + i) % n];
    if (l.status !== 'validado' && l.estaxe !== skip) return l.estaxe;
  }
  return null;
}

function firstToReview(lanes: PanelLane[]): number | null {
  return (
    lanes.find((l) => l.status === 'pendiente')?.estaxe ??
    lanes.find((l) => l.status !== 'validado')?.estaxe ??
    null
  );
}

/**
 * Asistente de revisión: percorre unha a unha as estaxes da serie en curso coa foto do crono a
 * pantalla completa. Tras validar ou rexeitar pasa soa á seguinte estaxe sen validar e, ao rematar,
 * ofrece aprobar a serie e continuar coa seguinte.
 */
export function ReviewWizard({ data, actions, onClose }: Props) {
  const lanes = data.lanes.filter((l) => l.swimmer);
  const heatId = data.heat?.id ?? null;
  const [current, setCurrent] = useState<number | null>(() => firstToReview(lanes));
  const [busy, setBusy] = useState(false);

  // Nova serie (tras aprobar): volver empezar pola primeira estaxe pendente.
  const lastHeat = useRef(heatId);
  useEffect(() => {
    if (lastHeat.current === heatId) return;
    lastHeat.current = heatId;
    setCurrent(firstToReview(data.lanes.filter((l) => l.swimmer)));
  }, [heatId, data.lanes]);

  const lane = lanes.find((l) => l.estaxe === current) ?? null;

  // Leva o foco ao diálogo para que os atallos non activen o botón que o abriu.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus(), []);

  const go = (estaxe: number | null) => {
    actions.setError('');
    setCurrent(estaxe);
  };
  const step = (dir: 1 | -1) => {
    if (!lanes.length) return;
    const i = lanes.findIndex((l) => l.estaxe === current);
    if (i < 0) return go(dir === 1 ? lanes[0].estaxe : lanes[lanes.length - 1].estaxe);
    const j = i + dir;
    go(j < 0 || j >= lanes.length ? null : lanes[j].estaxe);
  };
  const advance = (ok: boolean) => {
    if (ok && current != null) setCurrent(nextOpen(lanes, current, current));
  };
  const act = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    return ok;
  };

  const approve = async () => {
    if (data.canApprove) await act(actions.approve);
  };

  // Atallos de teclado globais (fóra dos campos de texto, onde Enter xa envía o formulario).
  const keys = useRef({ step, approve, onClose, lane, current });
  keys.current = { step, approve, onClose, lane, current };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (e.key === 'Escape') return k.onClose();
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
      if (e.key === 'ArrowRight') k.step(1);
      else if (e.key === 'ArrowLeft') k.step(-1);
      else if (k.current == null && e.key === 'Enter') {
        e.preventDefault();
        k.approve();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!data.heat) {
    return (
      <div
        ref={root}
        tabIndex={-1}
        className="review"
        role="dialog"
        aria-modal="true"
        aria-label="Asistente de revisión"
      >
        <div className="review-empty">
          <h2>Non hai serie en curso</h2>
          <p>Xa se aprobaron todas as series ou non hai ningunha activa.</p>
          <button type="button" className="primary" onClick={onClose}>
            Pechar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="review"
      role="dialog"
      aria-modal="true"
      aria-label="Asistente de revisión"
    >
      <header className="review-head">
        <div className="review-title">
          <small>{data.event?.name}</small>
          <strong>{data.heat.title}</strong>
        </div>
        <ol className="review-steps" aria-label="Estaxes">
          {lanes.map((l) => (
            <li key={l.estaxe}>
              <button
                type="button"
                className={`review-step st-${l.status}${l.estaxe === current ? ' current' : ''}`}
                aria-current={l.estaxe === current ? 'step' : undefined}
                title={`Estaxe ${l.estaxe} · ${STATUS_TEXT[l.status]}`}
                onClick={() => go(l.estaxe)}
              >
                {l.estaxe}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className={`review-step st-summary${current == null ? ' current' : ''}`}
              title="Resumo da serie"
              aria-label="Resumo da serie"
              onClick={() => go(null)}
            >
              <Icon name="check" />
            </button>
          </li>
        </ol>
        <button type="button" className="ghost review-close" onClick={onClose} aria-label="Pechar (Esc)">
          <Icon name="close" />
        </button>
      </header>

      {actions.error && (
        <p className="notice error review-notice" role="alert">
          {actions.error}
        </p>
      )}

      {lane ? (
        <LaneReview
          key={`${heatId}-${lane.estaxe}-${lane.envio?.id ?? 'none'}-${lane.status}`}
          lane={lane}
          busy={busy}
          actions={actions}
          act={act}
          onDone={advance}
          onStep={step}
        />
      ) : (
        <Summary lanes={lanes} canApprove={data.canApprove} busy={busy} onApprove={approve} onPick={go} />
      )}
    </div>
  );
}

interface LaneReviewProps {
  lane: PanelLane;
  busy: boolean;
  actions: LaneActions;
  act: (fn: () => Promise<boolean>) => Promise<boolean>;
  onDone: (ok: boolean) => void;
  onStep: (dir: 1 | -1) => void;
}

function LaneReview({ lane, busy, actions, act, onDone, onStep }: LaneReviewProps) {
  const envio = lane.envio && lane.envio.estado !== 'rechazado' ? lane.envio : null;
  const swimmer = lane.swimmer!;
  const initialCs = envio?.tiempoConfirmadoCs ?? envio?.tiempoLeidoCs ?? null;
  const initialTime = initialCs != null ? formatTotal(initialCs) : '';
  const [tipo, setTipo] = useState<EnvioTipo>(envio?.tipo ?? 'tiempo');
  const [time, setTime] = useState(initialTime);
  const [motivo, setMotivo] = useState(envio?.motivoDq ?? '');
  const timeRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const needsInsitu = swimmer.insitu && !swimmer.insituConfirmed;
  const [insitu, setInsitu] = useState<InSituDraft>({
    name: swimmer.name,
    sex: swimmer.sex,
    birthYear: swimmer.birthDate?.slice(0, 4) ?? '',
  });
  const locked = lane.status === 'validado';
  const unchanged =
    envio != null && tipo === envio.tipo && time === initialTime && motivo === (envio.motivoDq ?? '');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (locked) return onStep(1);
    if (tipo === 'tiempo' && parseStrictCronoTime(time) == null) {
      actions.setError('Formato de tempo non válido. Usa obrigatoriamente 00:00.00.');
      timeRef.current?.focus();
      return;
    }
    // Sen cambios sobre un envío pendente → aceptar tal cal; se non, gardar como corrección.
    const ok = await act(() =>
      lane.status === 'pendiente' && unchanged
        ? actions.accept(lane.estaxe)
        : actions.correct(lane.estaxe, { tipo, tiempo: time, motivoDq: motivo }),
    );
    onDone(ok);
  };
  const reject = async () => {
    if (busy || lane.status !== 'pendiente') return;
    onDone(await act(() => actions.reject(lane.estaxe)));
  };

  // Atallos propios da estaxe: Enter valida, R rexeita, C corrixe (enfoca o tempo).
  const keys = useRef({ submit, reject });
  keys.current = { submit, reject };
  // (en estaxes xa validadas, Enter pasa á seguinte)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLButtonElement && e.key === 'Enter') return;
      const k = e.key.toLowerCase();
      if (k === 'enter') keys.current.submit();
      else if (k === 'r') keys.current.reject();
      else if (k === 'c') {
        timeRef.current?.focus();
        timeRef.current?.select();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="review-body">
      <div className="review-photo">
        {envio?.fotoPath ? (
          <ZoomPhoto src={photoUrl(envio.fotoPath)} alt={`Foto do crono da estaxe ${lane.estaxe}`} />
        ) : (
          <div className="review-photo-empty">
            {lane.status === 'esperando' ? (
              <>
                <span className="pulse" aria-hidden="true" />
                Esperando envío do cronometrador…
              </>
            ) : (
              'Envío sen foto'
            )}
          </div>
        )}
      </div>

      <aside className="review-side">
        <div className="review-lane">
          <span className="review-lane-num">
            Estaxe <strong>{lane.estaxe}</strong>
          </span>
          <span className={`panel-status ps-${lane.status}`}>{STATUS_TEXT[lane.status]}</span>
        </div>
        <h2 className="review-swimmer">{swimmer.name}</h2>
        <p className="review-meta">
          {swimmer.category} · {swimmer.sex}
          {swimmer.birthDate ? ` · ${swimmer.birthDate.slice(0, 4)}` : ''}
        </p>

        {needsInsitu && (
          <div className="review-insitu">
            <span className="badge">In situ sen confirmar</span>
            <input
              aria-label="Nome in situ"
              value={insitu.name}
              onChange={(e) => setInsitu({ ...insitu, name: e.target.value })}
            />
            <div className="row">
              <select
                aria-label="Sexo in situ"
                value={insitu.sex}
                onChange={(e) => setInsitu({ ...insitu, sex: e.target.value as InSituDraft['sex'] })}
              >
                <option value="F">F</option>
                <option value="M">M</option>
              </select>
              <input
                aria-label="Ano in situ"
                type="number"
                inputMode="numeric"
                value={insitu.birthYear}
                onChange={(e) => setInsitu({ ...insitu, birthYear: e.target.value })}
              />
              <button
                type="button"
                className="small"
                disabled={busy}
                onClick={() => act(() => actions.confirmInsitu(lane.estaxe, insitu))}
              >
                Confirmar
              </button>
            </div>
          </div>
        )}

        {envio?.tiempoLeidoCs != null && (
          <p className="review-ai">
            Lectura IA <strong>{formatTotal(envio.tiempoLeidoCs)}</strong>
            {envio.confianza != null && (
              <span className={`conf ${envio.confianza < 0.8 ? 'low' : ''}`}>
                {Math.round(envio.confianza * 100)}%
              </span>
            )}
          </p>
        )}

        {locked ? (
          <div className="review-locked">
            <p>
              Resultado validado: <strong>{confirmedText(lane.envio)}</strong>
            </p>
            <div className="review-actions">
              <button type="button" disabled={busy} onClick={() => act(() => actions.unlock(lane.estaxe))}>
                Desbloquear
              </button>
            </div>
          </div>
        ) : (
          <form ref={formRef} className="review-form" onSubmit={submit}>
            <div className="segmented" role="radiogroup" aria-label="Tipo de resultado">
              {(['tiempo', 'NP', 'DQ'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={tipo === t}
                  className={tipo === t ? 'on' : ''}
                  onClick={() => setTipo(t)}
                >
                  {t === 'tiempo' ? 'Tempo' : t}
                </button>
              ))}
            </div>
            {tipo === 'tiempo' && (
              <input
                ref={timeRef}
                className="review-time"
                aria-label="Tempo"
                placeholder="00:00.00"
                inputMode="decimal"
                autoComplete="off"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            )}
            {tipo === 'DQ' && (
              <input
                aria-label="Motivo DQ"
                placeholder="Motivo da descualificación"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            )}
            <div className="review-actions">
              <button type="submit" className="primary big" disabled={busy}>
                {lane.status === 'pendiente' && unchanged ? 'Aceptar' : 'Gardar e validar'}
                <kbd>Enter</kbd>
              </button>
              {lane.status === 'pendiente' && (
                <button type="button" className="danger" disabled={busy} onClick={reject}>
                  Rexeitar <kbd>R</kbd>
                </button>
              )}
            </div>
          </form>
        )}

        <div className="review-nav">
          <button type="button" className="ghost" onClick={() => onStep(-1)}>
            <Icon name="left" /> Anterior
          </button>
          <button type="button" className="ghost" onClick={() => onStep(1)}>
            Seguinte <Icon name="right" />
          </button>
        </div>
        <p className="review-keys">
          <kbd>Enter</kbd> validar · <kbd>C</kbd> corrixir · <kbd>R</kbd> rexeitar · <kbd>←</kbd>
          <kbd>→</kbd> moverse · <kbd>Esc</kbd> saír
        </p>
      </aside>
    </div>
  );
}

/** Foto a tamaño máximo; un clic amplía ×2.5 no punto sinalado e movendo o rato percórrese. */
function ZoomPhoto({ src, alt }: { src: string; alt: string }) {
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState('50% 50%');
  const place = (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
  };
  return (
    <button
      type="button"
      className={`zoom-photo${zoom ? ' zoomed' : ''}`}
      aria-label={zoom ? 'Reducir foto' : 'Ampliar foto'}
      aria-pressed={zoom}
      onClick={(e) => {
        place(e);
        setZoom((z) => !z);
      }}
      onMouseMove={(e) => zoom && place(e)}
    >
      <img src={src} alt={alt} style={{ transformOrigin: origin }} draggable={false} />
    </button>
  );
}

interface SummaryProps {
  lanes: PanelLane[];
  canApprove: boolean;
  busy: boolean;
  onApprove: () => void;
  onPick: (estaxe: number) => void;
}

function Summary({ lanes, canApprove, busy, onApprove, onPick }: SummaryProps) {
  return (
    <div className="review-summary">
      <h2>{canApprove ? 'Serie revisada' : 'Resumo da serie'}</h2>
      <ul className="summary-list">
        {lanes.map((l) => (
          <li key={l.estaxe}>
            <button type="button" onClick={() => onPick(l.estaxe)}>
              <span className="summary-lane">{l.estaxe}</span>
              <span className="summary-name">{l.swimmer?.name}</span>
              <span className={`summary-result st-${l.status}`}>
                {confirmedText(l.envio) ?? STATUS_TEXT[l.status]}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="primary big" disabled={!canApprove || busy} onClick={onApprove}>
        <Icon name="check" /> Aprobar serie e seguir <kbd>Enter</kbd>
      </button>
      {!canApprove && <p className="hint">Quedan estaxes sen validar.</p>}
    </div>
  );
}
