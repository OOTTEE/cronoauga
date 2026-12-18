import { useEffect, useState } from 'react';
import { type Edition, type EventDef, type TimingSheetConfig } from '@auga/shared';
import { api, useApi } from '../api.ts';
import { PrintButton } from '../components/PrintButton.tsx';
import type { Heat } from '../types.ts';

/** 8 octavillas A7 apaisadas (105×74,25 mm) por folla A4: 2 columnas × 4 filas. */
const PER_PAGE = 8;

interface Slip {
  heat: Heat;
  eventName: string;
  lane: number;
}

/**
 * Unha octavilla por serie e estaxe, ordenadas por estaxe e despois por serie. Cada estaxe empeza
 * folla nova: ao recortar, cada montón é dunha soa estaxe e entrégase ao seu cronometrador.
 */
function slipPages(heats: Heat[], events: EventDef[], lanes: number): Slip[][] {
  const name = new Map(events.map((e) => [e.id, e.name]));
  const pages: Slip[][] = [];
  for (let lane = 1; lane <= lanes; lane++) {
    const slips = heats.map((heat) => ({ heat, lane, eventName: name.get(heat.eventId) ?? '' }));
    for (let i = 0; i < slips.length; i += PER_PAGE) pages.push(slips.slice(i, i + PER_PAGE));
  }
  return pages;
}

export default function OctavillasPage() {
  const { data: heats } = useApi<Heat[]>('/api/heats');
  const { data: events } = useApi<EventDef[]>('/api/events');
  const { data: edition } = useApi<Edition>('/api/edition');
  const { data: saved } = useApi<TimingSheetConfig>('/api/settings/timingSheet');
  const [cfg, setCfg] = useState<TimingSheetConfig | null>(null);
  const [eventId, setEventId] = useState(0);
  const [status, setStatus] = useState('');
  useEffect(() => setCfg(saved), [saved]);

  // A4 sen marxes: as liñas de corte caen xusto nos bordos das A7.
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
  const lanes = edition?.lanes ?? 8;
  const pages = slipPages(list, events ?? [], lanes);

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
        {list.length * lanes} octavillas A7 (unha por serie e estaxe) en {pages.length} follas A4 (2×4),
        ordenadas por estaxe e despois por serie; cada estaxe empeza folla nova. Imprime a tamaño real (100 %,
        sen «axustar á páxina»), recorta polas liñas e entrega cada montón ao cronometrador da súa estaxe.
      </p>
      {!list.length && <p className="no-print">Non hai series. Xéraas primeiro en «Series».</p>}
      {pages.map((page, i) => (
        <div key={i} className="sheet-page a7">
          {Array.from({ length: PER_PAGE }, (_, k) =>
            page[k] ? (
              <TimingSlip key={`${page[k].heat.id}-${page[k].lane}`} slip={page[k]} cfg={cfg} />
            ) : (
              <div key={`empty-${k}`} className="octavilla empty" />
            ),
          )}
          {cfg.cutLines && (
            <>
              <span className="cut-v" aria-hidden />
              {[1, 2, 3].map((r) => (
                <span key={r} className="cut-h" style={{ top: `${r * 74.25}mm` }} aria-hidden />
              ))}
            </>
          )}
        </div>
      ))}
    </section>
  );
}

/** Octavilla A7 dunha estaxe nunha serie: proba, serie, estaxe, nadador/a e cadro para o tempo. */
function TimingSlip({ slip: { heat, eventName, lane }, cfg }: { slip: Slip; cfg: TimingSheetConfig }) {
  const swimmer = heat.lanes.find((l) => l.lane === lane);
  return (
    <div className="octavilla">
      {(cfg.logoUrl || cfg.header) && (
        <header>
          {cfg.logoUrl && <img src={cfg.logoUrl} alt="" className="logo" />}
          {cfg.header && <span className="octavilla-header">{cfg.header}</span>}
        </header>
      )}
      <div className="slip-head">
        <div className="slip-event">
          <span className="slip-label">Proba</span>
          <strong>{eventName}</strong>
        </div>
        <div className="slip-num">
          <span className="slip-label">Serie</span>
          <strong>{heat.number}</strong>
        </div>
        <div className="slip-num slip-lane">
          <span className="slip-label">Estaxe</span>
          <strong>{lane}</strong>
        </div>
      </div>
      <div className="slip-row">
        <span className="slip-label">Nadador/a</span>
        {/* baleira: liña para escribir a man */}
        <span className="slip-name">{swimmer?.name ?? ''}</span>
      </div>
      <div className="slip-row">
        <span className="slip-label">Tempo</span>
        <div className="time-box">
          <i />:<i />.<i />
        </div>
      </div>
    </div>
  );
}
