import { useMemo, useState } from 'react';
import { CATEGORIES, SEX_LABEL, type Category, type EventDef, type Sex } from '@auga/shared';
import { api, useApi } from '../api.ts';
import { PrintButton } from '../components/PrintButton.tsx';
import { SwimmerForm } from '../components/SwimmerForm.tsx';
import type { Swimmer } from '../types.ts';
import { Icon } from '../components/Icon.tsx';
import { confirmDialog } from '../components/ConfirmDialog.tsx';

export default function InscritosPage() {
  const swimmers = useApi<Swimmer[]>('/api/swimmers');
  const { data: events } = useApi<EventDef[]>('/api/events');
  const [sex, setSex] = useState<Sex | ''>('');
  const [category, setCategory] = useState<Category | ''>('');
  const [eventId, setEventId] = useState(0);
  // undefined = sen formulario; null = alta; Swimmer = edición
  const [editing, setEditing] = useState<Swimmer | null | undefined>(undefined);

  const list = useMemo(
    () =>
      (swimmers.data ?? []).filter(
        (s) =>
          (!sex || s.sex === sex) &&
          (!category || s.category === category) &&
          (!eventId || s.entries.some((e) => e.eventId === eventId)),
      ),
    [swimmers.data, sex, category, eventId],
  );

  async function setCat(s: Swimmer, c: Category) {
    await api(`/api/swimmers/${s.id}`, { method: 'PATCH', json: { category: c } });
    swimmers.reload();
  }

  async function remove(s: Swimmer) {
    if (
      !(await confirmDialog(
        `Eliminar a ${s.name}? Bórranse tamén as súas inscricións, estaxes nas series e tempos.`,
        { confirmLabel: 'Eliminar', danger: true },
      ))
    )
      return;
    await api(`/api/swimmers/${s.id}`, { method: 'DELETE' });
    swimmers.reload();
  }

  async function removeAll() {
    const n = swimmers.data?.length ?? 0;
    const ok = await confirmDialog(
      `Vas eliminar as ${n} persoas inscritas, coas súas series e tempos. Non se pode desfacer.`,
      { confirmLabel: 'Eliminar todos', danger: true, typeToConfirm: 'BORRAR' },
    );
    if (!ok) return;
    await api('/api/swimmers?confirm=all', { method: 'DELETE' });
    setEditing(undefined);
    swimmers.reload();
  }

  return (
    <section>
      <h1 className="print-title">INSCRITOS/AS</h1>
      <div className="toolbar no-print">
        <select aria-label="Sexo" value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
          <option value="">Todos os sexos</option>
          <option value="F">Feminino</option>
          <option value="M">Masculino</option>
        </select>
        <select
          aria-label="Categoría"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
        >
          <option value="">Todas as categorías</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label="Proba" value={eventId} onChange={(e) => setEventId(Number(e.target.value))}>
          <option value={0}>Todas as probas</option>
          {events?.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <span className="count">{list.length} persoas</span>
        <PrintButton />
        <button className="primary" onClick={() => setEditing(null)}>
          <Icon name="plus" /> Engadir inscrito/a
        </button>
        <button className="danger" onClick={removeAll} disabled={!swimmers.data?.length}>
          Eliminar todos
        </button>
      </div>
      {editing !== undefined && events && (
        <SwimmerForm
          key={editing?.id ?? 'new'}
          swimmer={editing}
          events={events}
          onDone={(saved) => {
            setEditing(undefined);
            if (saved) swimmers.reload();
          }}
        />
      )}
      <div className="table-wrap">
        <table className="print-table">
          <thead>
            <tr>
              <th colSpan={4} className="print-caption">
                Listaxe de persoas inscritas
              </th>
              <th colSpan={(events?.length ?? 0) + 1} className="no-print" />
            </tr>
            <tr>
              <th>Nome</th>
              <th>Ano</th>
              <th>Sexo</th>
              <th>Categoría</th>
              {events?.map((e) => (
                <th key={e.id} className="no-print">
                  {e.name.replace('50m ', '')}
                </th>
              ))}
              <th className="no-print" />
            </tr>
          </thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.name}
                  {s.outOfCompetition && <span className="badge">fóra de concurso</span>}
                </td>
                <td className="center">{s.birthDate?.slice(0, 4) ?? ''}</td>
                <td>{SEX_LABEL[s.sex]}</td>
                <td>
                  <span className="only-print">{s.category}</span>
                  <select
                    className="no-print"
                    aria-label={`Categoría de ${s.name}`}
                    value={s.category}
                    onChange={(e) => setCat(s, e.target.value as Category)}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </td>
                {events?.map((e) => (
                  <td key={e.id} className="no-print center">
                    {s.entries.some((x) => x.eventId === e.id) && <Icon name="check" label="Inscrito/a" />}
                  </td>
                ))}
                <td className="no-print nowrap">
                  <button className="small" aria-label={`Editar ${s.name}`} onClick={() => setEditing(s)}>
                    Editar
                  </button>{' '}
                  <button
                    className="small danger"
                    aria-label={`Eliminar ${s.name}`}
                    onClick={() => remove(s)}
                  >
                    Eliminar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
