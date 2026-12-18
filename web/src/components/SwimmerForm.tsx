import { useState, type FormEvent } from 'react';
import { CATEGORIES, formatTime, parseTime, type Category, type EventDef, type Sex } from '@auga/shared';
import { api } from '../api.ts';
import type { Swimmer } from '../types.ts';

const COLLECTIVES = ['Universidade de Vigo', 'Externo'];

/** Alta (swimmer = null) ou edición dun inscrito, con todas as súas probas e marcas. */
export function SwimmerForm({
  swimmer,
  events,
  onDone,
}: {
  swimmer: Swimmer | null;
  events: EventDef[];
  onDone: (saved: boolean) => void;
}) {
  const [name, setName] = useState(swimmer?.name ?? '');
  const [birthDate, setBirthDate] = useState(swimmer?.birthDate ?? '');
  const [sex, setSex] = useState<Sex>(swimmer?.sex ?? 'F');
  const [email, setEmail] = useState(swimmer?.email ?? '');
  const [collective, setCollective] = useState(swimmer?.collective ?? 'Externo');
  const [category, setCategory] = useState<Category | ''>(swimmer?.categoryManual ? swimmer.category : '');
  // probas marcadas e marca escrita (texto, como na pantalla de tempos)
  const [marks, setMarks] = useState<Record<number, string | undefined>>(() =>
    Object.fromEntries(swimmer?.entries.map((e) => [e.eventId, e.seedCs ? formatTime(e.seedCs) : '']) ?? []),
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const entries = [];
    for (const e of events) {
      const text = marks[e.id];
      if (text == null) continue;
      const seedCs = text.trim() ? parseTime(text) : null;
      if (text.trim() && seedCs == null) return setError(`Marca non válida en ${e.name}`);
      entries.push({ eventId: e.id, seedCs });
    }
    const body = {
      name,
      birthDate: birthDate || null,
      sex,
      email,
      collective,
      category: category || null,
      entries,
    };
    try {
      await api(swimmer ? `/api/swimmers/${swimmer.id}` : '/api/swimmers', {
        method: swimmer ? 'PATCH' : 'POST',
        json: body,
      });
      onDone(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <form className="swimmer-form no-print" onSubmit={submit} aria-label="Datos do inscrito">
      <h2>{swimmer ? `Editar: ${swimmer.name}` : 'Novo inscrito/a'}</h2>
      <div className="config">
        <label>
          Nome e apelidos
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Data de nacemento
          <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
        </label>
        <label>
          Sexo
          <select value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
            <option value="F">Feminino</option>
            <option value="M">Masculino</option>
          </select>
        </label>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Colectivo
          <input list="collectives" value={collective} onChange={(e) => setCollective(e.target.value)} />
          <datalist id="collectives">
            {COLLECTIVES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label>
          Categoría
          <select value={category} onChange={(e) => setCategory(e.target.value as Category | '')}>
            <option value="">Automática</option>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="config">
        {events.map((e) => (
          <fieldset key={e.id} className="event-mark">
            <label className="inline">
              <input
                type="checkbox"
                checked={marks[e.id] != null}
                onChange={(x) => setMarks({ ...marks, [e.id]: x.target.checked ? '' : undefined })}
              />
              {e.name}
            </label>
            <input
              aria-label={`Marca ${e.name}`}
              placeholder="Marca (ex. 35.42)"
              disabled={marks[e.id] == null}
              value={marks[e.id] ?? ''}
              onChange={(x) => setMarks({ ...marks, [e.id]: x.target.value })}
            />
          </fieldset>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <button type="submit" className="primary">
          Gardar
        </button>
        <button type="button" onClick={() => onDone(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
