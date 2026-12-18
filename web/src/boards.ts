import {
  CATEGORIES,
  rankEvent,
  rankTotal,
  SEX_LABEL,
  type Category,
  type EventDef,
  type RankedRow,
  type ResultRow,
  type Sex,
} from '@auga/shared';

export interface Board {
  key: string;
  title: string;
  total: boolean;
  rows: RankedRow[];
}

export const TOTAL = -1;

export function board(
  events: EventDef[],
  rows: ResultRow[],
  eventId: number,
  sex: Sex,
  category?: Category,
): Board {
  const total = eventId === TOTAL;
  const name = total ? 'TOTAL' : (events.find((e) => e.id === eventId)?.name ?? '');
  return {
    key: `${eventId}-${sex}-${category ?? ''}`,
    title: [name, SEX_LABEL[sex], category].filter(Boolean).join(' - '),
    total,
    rows: total
      ? rankTotal(
          rows,
          events.map((e) => e.id),
          { sex, category },
        )
      : rankEvent(rows, eventId, { sex, category }),
  };
}

/** Todas as clasificacións non baleiras: probas (por sexo, opcionalmente por categoría) e TOTAL por sexo e categoría. */
export function allBoards(events: EventDef[], rows: ResultRow[], byCategory: boolean): Board[] {
  const out: Board[] = [];
  const sexes: Sex[] = ['F', 'M'];
  for (const ev of events)
    for (const sex of sexes)
      if (byCategory) for (const c of CATEGORIES) out.push(board(events, rows, ev.id, sex, c));
      else out.push(board(events, rows, ev.id, sex));
  for (const sex of sexes) for (const c of CATEGORIES) out.push(board(events, rows, TOTAL, sex, c));
  return out.filter((b) => b.rows.length);
}
