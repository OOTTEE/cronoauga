import type { Category, ResultRow, Sex } from './types.ts';

export interface RankedRow {
  position: number | null; // null: DNS/DSQ ou fóra de concurso
  swimmerId: number;
  name: string;
  sex: Sex;
  category: Category;
  outOfCompetition: boolean;
  timeCs: number | null;
  status: string;
  photoFilename?: string | null;
}

export interface RankFilter {
  sex?: Sex;
  category?: Category;
}

const matches = (r: { sex: Sex; category: Category }, f: RankFilter) =>
  (!f.sex || r.sex === f.sex) && (!f.category || r.category === f.category);

function assignPositions(rows: Omit<RankedRow, 'position'>[]): RankedRow[] {
  const valid = rows.filter((r) => r.status === 'OK').sort((a, b) => a.timeCs! - b.timeCs!);
  const invalid = rows.filter((r) => r.status !== 'OK');
  let pos = 0;
  let prev: number | null = null;
  let counted = 0;
  const ranked = valid.map((r) => {
    if (r.outOfCompetition) return { ...r, position: null };
    counted++;
    if (r.timeCs !== prev) pos = counted; // empates comparten posto
    prev = r.timeCs;
    return { ...r, position: pos };
  });
  return [...ranked, ...invalid.map((r) => ({ ...r, position: null }))];
}

/** Clasificación dunha proba (só inscricións con resultado). */
export function rankEvent(rows: ResultRow[], eventId: number, f: RankFilter = {}): RankedRow[] {
  return assignPositions(
    rows
      .filter((r) => r.eventId === eventId && r.status && matches(r, f))
      .map((r) => ({
        swimmerId: r.swimmerId,
        name: r.name,
        sex: r.sex,
        category: r.category,
        outOfCompetition: r.outOfCompetition,
        timeCs: r.timeCs,
        status: r.status!,
        ...(r.photoFilename ? { photoFilename: r.photoFilename } : {}),
      })),
  );
}

/** TOTAL: suma das probas, só para quen ten todas as probas con estado OK (como Resumo). */
export function rankTotal(rows: ResultRow[], eventIds: number[], f: RankFilter = {}): RankedRow[] {
  const bySwimmer = new Map<number, ResultRow[]>();
  for (const r of rows)
    if (matches(r, f)) bySwimmer.set(r.swimmerId, [...(bySwimmer.get(r.swimmerId) ?? []), r]);
  const totals = [];
  for (const list of bySwimmer.values()) {
    const ok = eventIds.map((id) => list.find((r) => r.eventId === id && r.status === 'OK'));
    if (ok.some((r) => !r)) continue;
    const s = list[0];
    totals.push({
      swimmerId: s.swimmerId,
      name: s.name,
      sex: s.sex,
      category: s.category,
      outOfCompetition: s.outOfCompetition,
      timeCs: ok.reduce((a, r) => a + r!.timeCs!, 0),
      status: 'OK',
    });
  }
  return assignPositions(totals);
}
