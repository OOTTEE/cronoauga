import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatTotal, parseStrictCronoTime, type Category, type Sex } from '@auga/shared';
import { api } from '../api.ts';
import { compressImage } from '../utils/compressImage.ts';
import { CronoDisabled, isDisabledError } from '../components/CronoDisabled.tsx';
import { BrandMark } from '../components/BrandMark.tsx';
import { confirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';

interface CronoSessionState {
  authenticated: boolean;
  estaxe?: number;
  deviceId?: string;
}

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

interface OctavillaData {
  active: boolean;
  estaxe: number;
  event: { id: number; name: string } | null;
  heat: { id: number; number: number; title: string; sex: string; category: Category | null } | null;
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
  canSubmit: boolean;
  minConfidence?: number;
}

interface ReadResponse {
  time: string | null;
  confidence: number;
  raw: string;
  error?: string;
  photoFilename: string | null;
  lowConfidence: boolean;
}

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

const STATUS_LABEL: Record<string, string> = {
  sin_enviar: 'Sen enviar',
  pendiente: 'Pendente de validar',
  validado: 'Validado',
  rechazado: 'Esperando (rexeitado — reenviar)',
};

export default function CronoPage() {
  const params = useParams<{ estaxe: string }>();
  const navigate = useNavigate();
  const estaxe = Number(params.estaxe);
  const [lanes, setLanes] = useState<number | null>(null);
  const [session, setSession] = useState<CronoSessionState | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [submittingPin, setSubmittingPin] = useState(false);

  const [octavilla, setOctavilla] = useState<OctavillaData | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [savingEnvio, setSavingEnvio] = useState(false);

  // Estado da lectura de foto pendente de confirmación humana
  const [proposal, setProposal] = useState<ReadResponse | null>(null);
  const [timeInput, setTimeInput] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [showDqForm, setShowDqForm] = useState(false);
  const [dqReason, setDqReason] = useState('');

  // Formulario de nadador in situ
  const [showInSitu, setShowInSitu] = useState(false);
  const [inSituName, setInSituName] = useState('');
  const [inSituSex, setInSituSex] = useState<Sex>('F');
  const [inSituYear, setInSituYear] = useState('');
  const [savingInSitu, setSavingInSitu] = useState(false);

  const lastHeatIdRef = useRef<number | null>(null);

  const checkSession = useCallback(async () => {
    try {
      const [cfg, ses] = await Promise.all([
        api<{ lanes: number; enabled: boolean }>('/api/crono/config'),
        api<CronoSessionState>('/api/crono/session'),
      ]);
      setLanes(cfg.lanes);
      setDisabled(!cfg.enabled);
      setSession(ses);
    } catch (e) {
      setPinError((e as Error).message);
      setSession({ authenticated: false });
    }
  }, []);

  const loadOctavilla = useCallback(async () => {
    if (!Number.isInteger(estaxe) || estaxe < 1) return;
    try {
      const data = await api<OctavillaData>(`/api/crono/${estaxe}/octavilla`);
      setOctavilla(data);
      const nextHeatId = data.heat?.id ?? null;
      if (lastHeatIdRef.current !== nextHeatId) {
        lastHeatIdRef.current = nextHeatId;
        setProposal(null);
        setTimeInput('');
        setShowManual(false);
        setShowDqForm(false);
        setDqReason('');
        setShowInSitu(false);
        setActionError('');
        setActionMsg('');
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (isDisabledError(msg)) {
        setDisabled(true);
      } else if (/PIN|revogada|401/i.test(msg)) {
        setSession({ authenticated: false });
      } else {
        setActionError(msg);
      }
    }
  }, [estaxe]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const authorizedForEstaxe = !!(session?.authenticated && session.estaxe === estaxe);

  // Manifest PWA dinámico con start_url á estaxe actual
  useEffect(() => {
    if (!Number.isInteger(estaxe) || estaxe < 1) return;
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'manifest';
      document.head.appendChild(link);
    }
    link.href = `/api/crono/${estaxe}/manifest.webmanifest`;
  }, [estaxe]);

  // Wake Lock para evitar que se apague a pantalla mentres a octavilla está aberta
  useEffect(() => {
    if (!authorizedForEstaxe) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return;
    let sentinel: WakeLockSentinelLike | null = null;
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        // Ignorar se o navegador denega o wake lock
      }
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      document.removeEventListener('visibilitychange', acquire);
      sentinel?.release().catch(() => {});
    };
  }, [authorizedForEstaxe]);

  // Canal SSE en tempo real + reconexión automática
  useEffect(() => {
    if (!authorizedForEstaxe || disabled) return;
    loadOctavilla();
    const es = new EventSource('/api/crono/stream');
    es.onopen = () => loadOctavilla();
    es.onmessage = () => loadOctavilla();
    // se o servidor pecha o canal (p. ex. toma de tempos desactivada), a octavilla detecta o motivo
    es.onerror = () => loadOctavilla();
    return () => es.close();
  }, [authorizedForEstaxe, disabled, loadOctavilla]);

  async function onLogout() {
    if (!(await confirmDialog(`Saír da estaxe ${estaxe} para entrar noutra?`, { confirmLabel: 'Saír' })))
      return;
    try {
      await api('/api/crono/logout', { method: 'POST' });
    } catch {
      // aínda que falle a rede, saímos cara ao selector
    }
    setSession({ authenticated: false });
    navigate('/crono');
  }

  async function onSubmitPin(e: FormEvent) {
    e.preventDefault();
    setPinError('');
    setSubmittingPin(true);
    try {
      await api('/api/crono/pin', {
        method: 'POST',
        json: { pin: pin.trim(), estaxe },
      });
      setPin('');
      await checkSession();
    } catch (err) {
      const msg = (err as Error).message;
      if (isDisabledError(msg)) setDisabled(true);
      setPinError(msg);
    } finally {
      setSubmittingPin(false);
    }
  }

  async function onPhotoSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !octavilla?.heat) return;
    setActionError('');
    setActionMsg('');
    setReadingPhoto(true);
    try {
      const compressed = await compressImage(file, 1500, 0.82);
      const form = new FormData();
      form.append('file', compressed, 'crono.jpg');
      const res = await fetch(`/api/crono/${estaxe}/read`, { method: 'POST', body: form });
      const data = (await res.json()) as ReadResponse & { error?: string };
      if (!res.ok) throw new Error(data.error ?? res.statusText);
      setProposal(data);
      if (data.time) {
        setTimeInput(data.time);
        setShowManual(false);
      } else {
        setTimeInput('');
        setShowManual(true);
        setActionError(data.error ?? 'Non se puido ler o crono. Introduce o tempo a man.');
      }
    } catch (err) {
      setShowManual(true);
      setActionError((err as Error).message);
    } finally {
      setReadingPhoto(false);
    }
  }

  async function sendTimeEnvio(e: FormEvent) {
    e.preventDefault();
    if (!octavilla?.heat) return;
    setActionError('');
    setActionMsg('');
    const cs = parseStrictCronoTime(timeInput);
    if (cs == null) {
      setActionError('Formato non válido. Usa obrigatoriamente 00:00.00 (mm:ss.cc), p. ex. 00:34.56.');
      return;
    }
    setSavingEnvio(true);
    try {
      await api(`/api/crono/${estaxe}/envio`, {
        method: 'POST',
        json: {
          heatId: octavilla.heat.id,
          tipo: 'tiempo',
          tiempoConfirmado: timeInput.trim(),
          tiempoLeido: proposal?.time ?? null,
          confianza: proposal?.confidence ?? null,
          photoFilename: proposal?.photoFilename ?? null,
        },
      });
      setProposal(null);
      setShowManual(false);
      setActionMsg('Tempo enviado (pendente de validación)');
      await loadOctavilla();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSavingEnvio(false);
    }
  }

  async function sendStatusEnvio(tipo: 'NP' | 'DQ', motivoDq = '') {
    if (!octavilla?.heat) return;
    setActionError('');
    setActionMsg('');
    setSavingEnvio(true);
    try {
      await api(`/api/crono/${estaxe}/envio`, {
        method: 'POST',
        json: { heatId: octavilla.heat.id, tipo, motivoDq },
      });
      setShowDqForm(false);
      setDqReason('');
      setProposal(null);
      setActionMsg(`${tipo} enviado (pendente de validación)`);
      await loadOctavilla();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSavingEnvio(false);
    }
  }

  async function submitInSitu(e: FormEvent) {
    e.preventDefault();
    if (!octavilla?.heat) return;
    setActionError('');
    setActionMsg('');
    setSavingInSitu(true);
    try {
      await api(`/api/crono/${estaxe}/insitu`, {
        method: 'POST',
        json: {
          heatId: octavilla.heat.id,
          name: inSituName.trim(),
          sex: inSituSex,
          birthYear: Number(inSituYear),
        },
      });
      setShowInSitu(false);
      setInSituName('');
      setInSituYear('');
      setActionMsg('Nadador in situ engadido');
      await loadOctavilla();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSavingInSitu(false);
    }
  }

  if (!Number.isInteger(estaxe) || estaxe < 1 || (lanes != null && estaxe > lanes)) {
    return (
      <div className="crono-shell">
        <h1>Estaxe non válida</h1>
        <Link to="/crono" className="crono-btn primary">
          Volver ao selector de estaxes
        </Link>
      </div>
    );
  }

  if (disabled) return <CronoDisabled onRetry={checkSession} />;

  if (!session) {
    return (
      <div className="crono-shell">
        <p className="crono-subtitle">Cargando…</p>
      </div>
    );
  }

  if (!authorizedForEstaxe) {
    return (
      <div className="crono-shell">
        <header className="crono-header">
          <span className="crono-brand">
            <BrandMark /> Cronoauga
          </span>
          <h1>Estaxe {estaxe}</h1>
          <p className="crono-subtitle">Introduce o PIN do evento (4 díxitos)</p>
        </header>
        <form className="crono-pin-form" onSubmit={onSubmitPin}>
          <label htmlFor="crono-pin-input" className="crono-label">
            PIN do evento
          </label>
          <input
            id="crono-pin-input"
            className="crono-pin-input"
            type="password"
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="one-time-code"
            placeholder="••••"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            autoFocus
            required
          />
          {pinError && (
            <p className="crono-error" role="alert">
              {pinError}
            </p>
          )}
          <button type="submit" className="crono-btn primary" disabled={submittingPin || pin.length !== 4}>
            {submittingPin ? 'Comprobando…' : 'Entrar'}
          </button>
        </form>
      </div>
    );
  }

  const envio = octavilla?.envio ?? null;
  const estadoKey = envio ? envio.estado : 'sin_enviar';
  const locked = envio?.estado === 'validado';

  return (
    <div className="crono-shell">
      <header className="crono-header">
        <div className="crono-badge-estaxe">
          Estaxe <strong>{estaxe}</strong>
        </div>
        {octavilla?.active && octavilla.event && octavilla.heat ? (
          <>
            <h1 className="crono-event-title">{octavilla.event.name}</h1>
            <p className="crono-heat-title" data-testid="crono-heat-title">
              {octavilla.heat.title}
            </p>
          </>
        ) : (
          <p className="crono-subtitle">Agardando a serie en curso…</p>
        )}
      </header>

      {!octavilla?.active || !octavilla.heat ? (
        <div className="crono-card">
          <p className="crono-subtitle">
            O secretario aínda non activou ningunha serie. Esta pantalla actualizarase soa.
          </p>
        </div>
      ) : (
        <>
          <div className="crono-card">
            <div className="crono-status-row">
              <span>Estado</span>
              <strong className={`crono-status status-${estadoKey}`} data-testid="crono-status">
                {STATUS_LABEL[estadoKey]}
              </strong>
            </div>

            {octavilla.swimmer ? (
              <div className="crono-swimmer-box">
                <div className="crono-swimmer-name" data-testid="crono-swimmer-name">
                  {octavilla.swimmer.name}
                </div>
                <div className="crono-swimmer-meta">
                  <span>{octavilla.swimmer.category}</span>
                  {octavilla.swimmer.insitu && (
                    <span className="crono-pill">
                      In situ{octavilla.swimmer.insituConfirmed ? ' · confirmado' : ' · pendente'}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="crono-empty-lane">
                <p className="crono-empty-text">Sen nadador nesta serie</p>
                {!showInSitu ? (
                  <button type="button" className="crono-btn secondary" onClick={() => setShowInSitu(true)}>
                    <Icon name="plus" /> Engadir nadador in situ
                  </button>
                ) : (
                  <form className="crono-insitu-form" onSubmit={submitInSitu}>
                    <label className="crono-label">
                      Nome e apelidos
                      <input
                        className="crono-input"
                        value={inSituName}
                        onChange={(e) => setInSituName(e.target.value)}
                        required
                      />
                    </label>
                    <label className="crono-label">
                      Sexo
                      <select
                        className="crono-input"
                        value={inSituSex}
                        onChange={(e) => setInSituSex(e.target.value as Sex)}
                      >
                        <option value="F">Feminino</option>
                        <option value="M">Masculino</option>
                      </select>
                    </label>
                    <label className="crono-label">
                      Ano de nacemento
                      <input
                        className="crono-input"
                        type="number"
                        inputMode="numeric"
                        min={1920}
                        max={new Date().getFullYear()}
                        placeholder="p. ex. 1998"
                        value={inSituYear}
                        onChange={(e) => setInSituYear(e.target.value)}
                        required
                      />
                    </label>
                    <div className="crono-row">
                      <button type="submit" className="crono-btn primary" disabled={savingInSitu}>
                        {savingInSitu ? 'Gardando…' : 'Gardar nadador'}
                      </button>
                      <button type="button" className="crono-btn" onClick={() => setShowInSitu(false)}>
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {envio && (
              <div className="crono-last-envio" data-testid="crono-last-envio">
                <strong>Último envío:</strong>{' '}
                {envio.tipo === 'tiempo' && envio.tiempoConfirmadoCs != null
                  ? formatTotal(envio.tiempoConfirmadoCs)
                  : envio.tipo}
                {envio.tipo === 'DQ' && envio.motivoDq ? ` (${envio.motivoDq})` : ''}
              </div>
            )}
          </div>

          {actionError && (
            <p className="crono-error" role="alert">
              {actionError}
            </p>
          )}
          {actionMsg && <p className="crono-ok">{actionMsg}</p>}

          {octavilla.swimmer && locked && (
            <div className="crono-card crono-locked" data-testid="crono-locked">
              <strong>
                <Icon name="lock" /> Octavilla validada polo secretario
              </strong>
              <p className="crono-subtitle">
                Agarda á seguinte serie (ou a que o secretario desbloquee esta estaxe).
              </p>
            </div>
          )}

          {octavilla.swimmer && !locked && (
            <div className="crono-card">
              {/* Captura de foto do crono */}
              <label className="crono-btn primary crono-camera-btn">
                {readingPhoto ? (
                  'Lendo cronómetro…'
                ) : (
                  <>
                    <Icon name="camera" /> Facer foto ao crono
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={onPhotoSelected}
                  disabled={readingPhoto || savingEnvio}
                  className="crono-file-input"
                  data-testid="crono-photo-input"
                />
              </label>

              {/* Proposta lida por TimeReader (sempre require confirmación humana) */}
              {proposal && (
                <form className="crono-proposal" onSubmit={sendTimeEnvio}>
                  <div className="crono-proposal-head">
                    <span>Tempo proposto</span>
                    <span className="crono-conf">Confianza: {Math.round(proposal.confidence * 100)}%</span>
                  </div>
                  {proposal.lowConfidence && (
                    <p className="crono-warn" role="alert">
                      <Icon name="warning" /> Revisar: lectura con confianza baixa. Comproba o crono antes de
                      confirmar.
                    </p>
                  )}
                  <input
                    aria-label="Tempo confirmado (00:00.00)"
                    className="crono-time-input"
                    value={timeInput}
                    onChange={(e) => setTimeInput(e.target.value)}
                    placeholder="00:00.00"
                    required
                  />
                  <button type="submit" className="crono-btn success" disabled={savingEnvio}>
                    {savingEnvio ? 'Enviando…' : 'Confirmar e enviar'}
                  </button>
                </form>
              )}

              {/* Entrada manual sempre dispoñible */}
              {!proposal && (
                <>
                  {!showManual ? (
                    <button
                      type="button"
                      className="crono-btn secondary"
                      onClick={() => {
                        setShowManual(true);
                        if (!timeInput && envio?.tipo === 'tiempo' && envio.tiempoConfirmadoCs != null) {
                          setTimeInput(formatTotal(envio.tiempoConfirmadoCs));
                        }
                      }}
                    >
                      <Icon name="edit" /> Introducir tempo a man
                    </button>
                  ) : (
                    <form className="crono-manual-form" onSubmit={sendTimeEnvio}>
                      <label className="crono-label">
                        Tempo manual (formato 00:00.00)
                        <input
                          aria-label="Tempo manual"
                          className="crono-time-input"
                          value={timeInput}
                          onChange={(e) => setTimeInput(e.target.value)}
                          placeholder="00:34.56"
                          required
                        />
                      </label>
                      <div className="crono-row">
                        <button type="submit" className="crono-btn success" disabled={savingEnvio}>
                          {savingEnvio ? 'Enviando…' : 'Enviar tempo'}
                        </button>
                        <button type="button" className="crono-btn" onClick={() => setShowManual(false)}>
                          Cancelar
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}

              {/* Botóns NP / DQ */}
              <div className="crono-row">
                <button
                  type="button"
                  className="crono-btn warn"
                  disabled={savingEnvio}
                  onClick={() => sendStatusEnvio('NP')}
                >
                  NP (Non presentado)
                </button>
                <button
                  type="button"
                  className="crono-btn danger-btn"
                  disabled={savingEnvio}
                  onClick={() => setShowDqForm((v) => !v)}
                >
                  DQ (Descualificado)
                </button>
              </div>

              {showDqForm && (
                <div className="crono-dq-box">
                  <label className="crono-label">
                    Motivo DQ (opcional)
                    <input
                      className="crono-input"
                      value={dqReason}
                      onChange={(e) => setDqReason(e.target.value)}
                      placeholder="Saída nula, viraxe…"
                    />
                  </label>
                  <button
                    type="button"
                    className="crono-btn danger-btn"
                    disabled={savingEnvio}
                    onClick={() => sendStatusEnvio('DQ', dqReason)}
                  >
                    Confirmar DQ
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <footer className="crono-footer">
        <button type="button" className="crono-logout-btn" onClick={onLogout}>
          Saír (cambiar estaxe)
        </button>
      </footer>
    </div>
  );
}
