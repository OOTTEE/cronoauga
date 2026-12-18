import { useEffect, useState } from 'react';
import { formatTime, type Edition, type EventDef, type TimingSheetConfig } from '@auga/shared';
import { api, useApi } from '../api.ts';
import { PrintButton } from '../components/PrintButton.tsx';
import type { Heat } from '../types.ts';

const PER_PAGE = 4; // 4 octavillas A6 por folla A4 (2×2)

export default function OctavillasPage() {
  const { data: heats } = useApi<Heat[]>('/api/heats');
  const { data: events } = useApi<EventDef[]>('/api/events');
  const { data: edition } = useApi<Edition>('/api/edition');
  const { data: saved } = useApi<TimingSheetConfig>('/api/settings/timingSheet');
  const [cfg, setCfg] = useState<TimingSheetConfig | null>(null);
  const [eventId, setEventId] = useState(0);
  const [status, setStatus] = useState('');
  useEffect(() => setCfg(saved), [saved]);

  // A4 sen marxes: as liñas de corte caen xusto nos bordos das A6.
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = '@page { size: A4 portrait; margin: 0; }';
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  if (!cfg) return null;
  const set = <K extends keyof TimingSheetConfig>(k: K, v: TimingSheetConfig[K]) =>
    setCfg({ ...cfg, [k]: v });
  const save = async () => {
    await api('/api/settings/timingSheet', { method: 'PUT', json: cfg });
    setStatus('Gardado ✔');
    setTimeout(() => setStatus(''), 2000);
  };
  const list = (heats ?? []).filter((h) => !eventId || h.eventId === eventId);
  const pages: Heat[][] = [];
  for (let i = 0; i < list.length; i += PER_PAGE) pages.push(list.slice(i, i + PER_PAGE));
  const lanes = edition?.lanes ?? 8;

  return (
    <section>
      <h1 className="no-print">Octavillas de cronometraxe</h1>
      <div className="config no-print">
        <label>
          Proba
          <select value={eventId} onChange={(e) => setEventId(Number(e.target.value))}>
            <option value={0}>Todas</option>
            {events?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={cfg.showYear} onChange={(e) => set('showYear', e.target.checked)} />{' '}
          Ano de nacemento
        </label>
        <label>
          <input type="checkbox" checked={cfg.showSeed} onChange={(e) => set('showSeed', e.target.checked)} />{' '}
          Marca de inscrición
        </label>
        <label>
          <input type="checkbox" checked={cfg.cutLines} onChange={(e) => set('cutLines', e.target.checked)} />{' '}
          Liñas de corte
        </label>
        <label>
          Texto de cabeceira
          <input
            value={cfg.header}
            onChange={(e) => set('header', e.target.value)}
            placeholder="ex. Trofeo de natación 2026"
          />
        </label>
        <label>
          URL do logo
          <input
            value={cfg.logoUrl}
            onChange={(e) => set('logoUrl', e.target.value)}
            placeholder="https://…"
          />
        </label>
        <button onClick={save}>Gardar configuración</button> <span className="ok">{status}</span>
        <PrintButton />
      </div>
      <p className="hint no-print">
        {list.length} octavillas A6 en {pages.length} follas A4 (2×2). Imprime a tamaño real (100 %, sen
        «axustar á páxina») e recorta polas liñas.
      </p>
      {!list.length && <p className="no-print">Non hai series. Xéraas primeiro en «Series».</p>}
      {pages.map((page, i) => (
        <div key={i} className={`sheet-page ${cfg.cutLines ? 'cut' : ''}`}>
          {Array.from({ length: PER_PAGE }, (_, k) =>
            page[k] ? (
              <TimingSheet key={page[k].id} heat={page[k]} cfg={cfg} lanes={lanes} />
            ) : (
              <div key={`empty-${k}`} className="octavilla empty" />
            ),
          )}
          {cfg.cutLines && (
            <>
              <span className="cut-v" aria-hidden />
              <span className="cut-h" aria-hidden />
            </>
          )}
        </div>
      ))}
    </section>
  );
}

/** Octavilla A6 dunha serie: todas as rúas (ocupadas ou baleiras) cun cadro para anotar o tempo. */
export function TimingSheet({ heat, cfg, lanes }: { heat: Heat; cfg: TimingSheetConfig; lanes: number }) {
  return (
    <div className="octavilla">
      <header>
        {cfg.logoUrl && <img src={cfg.logoUrl} alt="" className="logo" />}
        {cfg.header && <span className="octavilla-header">{cfg.header}</span>}
        <strong className="octavilla-title">{heat.title}</strong>
      </header>
      <table>
        <thead>
          <tr>
            <th className="col-lane">Rúa</th>
            <th>Nadador/a</th>
            {cfg.showSeed && <th className="col-seed">Insc.</th>}
            <th className="col-time">Tempo</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: lanes }, (_, i) => {
            const l = heat.lanes.find((x) => x.lane === i + 1);
            return (
              <tr key={i} className={l ? '' : 'vacant'}>
                <td className="col-lane">{i + 1}</td>
                <td className="col-name">
                  {l ? (
                    <>
                      {l.name}
                      {cfg.showYear && l.birthDate && <small> ({l.birthDate.slice(0, 4)})</small>}
                    </>
                  ) : (
                    <span className="vacant-label">baleira</span>
                  )}
                </td>
                {cfg.showSeed && <td className="col-seed">{formatTime(l?.seedCs)}</td>}
                <td className="col-time">
                  <div className="time-box">
                    <i />:<i />.<i />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <footer>Anotou: ______________________</footer>
    </div>
  );
}
