import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import type { Edition, FinalTimeRule } from '@auga/shared';
import { api, useApi } from '../api.ts';
import { CronoToggle } from '../components/CronoToggle.tsx';
import { Icon } from '../components/Icon.tsx';
import { confirmDialog } from '../components/ConfirmDialog.tsx';

interface Timing {
  rule: FinalTimeRule;
  timers: number;
}
interface Display {
  rotateSeconds: number;
  rowsPerPage: number;
  title: string;
}

export default function AxustesPage() {
  const ed = useApi<Edition>('/api/edition');
  const tm = useApi<Timing>('/api/settings/timing');
  const ds = useApi<Display>('/api/settings/display');
  const pinApi = useApi<{ pin: string; version: number }>('/api/secretary/crono/pin');
  const [edition, setEdition] = useState<Edition | null>(null);
  const [timing, setTiming] = useState<Timing | null>(null);
  const [display, setDisplay] = useState<Display | null>(null);
  const [cronoPin, setCronoPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => setEdition(ed.data), [ed.data]);
  useEffect(() => setTiming(tm.data), [tm.data]);
  useEffect(() => setDisplay(ds.data), [ds.data]);
  useEffect(() => {
    if (pinApi.data) setCronoPin(pinApi.data.pin);
  }, [pinApi.data]);

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(''), 2500);
  };
  async function saveAll() {
    await api('/api/edition', { method: 'PUT', json: edition });
    await api('/api/settings/timing', { method: 'PUT', json: timing });
    await api('/api/settings/display', { method: 'PUT', json: display });
    flash('Axustes gardados (as categorías recalculáronse)');
  }
  async function restore(file: File) {
    if (
      !(await confirmDialog('Restaurar substitúe TODOS os datos actuais.', {
        confirmLabel: 'Restaurar',
        danger: true,
      }))
    )
      return;
    try {
      await api('/api/backup', { method: 'POST', json: JSON.parse(await file.text()) });
      flash('Copia restaurada');
      ed.reload();
      tm.reload();
      ds.reload();
    } catch (e) {
      flash(`Erro: ${(e as Error).message}`);
    }
  }
  async function savePin() {
    setPinMsg('');
    try {
      const updated = await api<{ pin: string; version: number }>('/api/secretary/crono/pin', {
        method: 'PUT',
        json: { pin: cronoPin.trim() },
      });
      setCronoPin(updated.pin);
      pinApi.reload();
      setPinMsg(`PIN actualizado (v${updated.version}). Os móbiles anteriores terán que volver introducilo.`);
    } catch (e) {
      setPinMsg(`Erro: ${(e as Error).message}`);
    }
  }
  if (!edition || !timing || !display) return null;

  return (
    <section className="settings">
      <h1>Axustes</h1>
      <fieldset>
        <legend>Edición</legend>
        <label>
          Nome
          <input value={edition.name} onChange={(e) => setEdition({ ...edition, name: e.target.value })} />
        </label>
        <label>
          Data da proba
          <input
            type="date"
            value={edition.eventDate ?? ''}
            onChange={(e) => setEdition({ ...edition, eventDate: e.target.value || null })}
          />
        </label>
        <label>
          Sénior: nados desde o ano
          <input
            type="number"
            value={edition.seniorFromYear}
            onChange={(e) => setEdition({ ...edition, seniorFromYear: Number(e.target.value) })}
          />
        </label>
        <label>
          Límite de inscritos
          <input
            type="number"
            value={edition.maxEntries}
            onChange={(e) => setEdition({ ...edition, maxEntries: Number(e.target.value) })}
          />
        </label>
        <label>
          Estaxes da piscina
          <input
            type="number"
            min={1}
            max={10}
            value={edition.lanes}
            onChange={(e) => setEdition({ ...edition, lanes: Number(e.target.value) })}
          />
        </label>
      </fieldset>
      <fieldset>
        <legend>Cronometraxe</legend>
        <label>
          Cronometradores por estaxe
          <input
            type="number"
            min={1}
            max={5}
            value={timing.timers}
            onChange={(e) => setTiming({ ...timing, timers: Number(e.target.value) })}
          />
        </label>
        <label>
          Tempo final
          <select
            value={timing.rule}
            onChange={(e) => setTiming({ ...timing, rule: e.target.value as FinalTimeRule })}
          >
            <option value="median">Mediana</option>
            <option value="mean">Media</option>
            <option value="first">Primeira lectura</option>
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>Pantalla de exposición</legend>
        <label>
          Título
          <input
            value={display.title}
            placeholder="(nome da edición)"
            onChange={(e) => setDisplay({ ...display, title: e.target.value })}
          />
        </label>
        <label>
          Segundos por pantalla
          <input
            type="number"
            min={3}
            value={display.rotateSeconds}
            onChange={(e) => setDisplay({ ...display, rotateSeconds: Number(e.target.value) })}
          />
        </label>
        <label>
          Filas por pantalla
          <input
            type="number"
            min={3}
            value={display.rowsPerPage}
            onChange={(e) => setDisplay({ ...display, rowsPerPage: Number(e.target.value) })}
          />
        </label>
      </fieldset>
      <button className="primary" onClick={saveAll}>
        Gardar axustes
      </button>
      <fieldset>
        <legend>PIN de cronometradores</legend>
        <CronoToggle />
        <p className="hint">
          PIN de 4 díxitos para acceder a <code>/crono</code> e <code>/crono/:estaxe</code>. Cambiar o PIN
          revoga todas as sesións de cronometradores anteriores.
        </p>
        <label>
          PIN do evento (4 díxitos)
          <input
            aria-label="PIN do evento"
            inputMode="numeric"
            maxLength={4}
            value={cronoPin}
            onChange={(e) => setCronoPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </label>
        <button type="button" onClick={savePin} disabled={cronoPin.length !== 4}>
          Cambiar PIN
        </button>
        {pinMsg && <p className={pinMsg.startsWith('Erro') ? 'error' : 'ok'}>{pinMsg}</p>}
        <p>
          <Link className="button" to="/qr-cronometradores">
            <Icon name="print" /> QR de acceso para cronometradores
          </Link>
        </p>
      </fieldset>
      <fieldset>
        <legend>Copia de seguridade</legend>
        <a className="button" href="/api/backup">
          <Icon name="download" /> Descargar copia (JSON)
        </a>
        <label>
          Restaurar copia
          <input
            type="file"
            accept=".json"
            onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])}
          />
        </label>
      </fieldset>
      <p className="ok">{msg}</p>
    </section>
  );
}
